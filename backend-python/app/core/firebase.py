"""Firebase Admin — verifies the ID tokens minted by the mobile/web clients."""

from __future__ import annotations

import asyncio
import json
import logging
from functools import lru_cache
from typing import Any, Dict, List, Optional

from fastapi import HTTPException

from app.config import get_settings

logger = logging.getLogger(__name__)


@lru_cache
def _google_auth_request() -> Any:
    from google.auth.transport import requests as google_requests

    return google_requests.Request()


def _allowed_google_client_ids() -> List[str]:
    settings = get_settings()
    raw = getattr(settings, "google_oauth_client_ids", "") or ""
    return [c.strip() for c in raw.split(",") if c.strip()]


def _verify_google_oauth_id_token(id_token: str) -> Optional[Dict[str, Any]]:
    """Cryptographically verifies native Android/Web Google OAuth2 ID tokens."""
    from google.oauth2 import id_token as google_id_token

    client_ids = _allowed_google_client_ids()
    if not client_ids:
        return None
    req = _google_auth_request()
    for audience in client_ids:
        try:
            claims = google_id_token.verify_oauth2_token(id_token, req, audience=audience)
            iss = str(claims.get("iss") or "")
            if iss not in ("accounts.google.com", "https://accounts.google.com"):
                continue
            if claims.get("email_verified") is False:
                continue
            return claims
        except Exception:
            continue
    return None


@lru_cache
def _firebase_app() -> Optional[Any]:
    settings = get_settings()
    if not (settings.firebase_credentials_file or settings.firebase_credentials_json):
        return None
    try:
        import firebase_admin
        from firebase_admin import credentials

        if firebase_admin._apps:  # noqa: SLF001 - documented singleton registry
            return firebase_admin.get_app()

        if settings.firebase_credentials_json:
            raw_cred = settings.firebase_credentials_json.strip()
            if (raw_cred.startswith("'") and raw_cred.endswith("'")) or (raw_cred.startswith('"') and raw_cred.endswith('"')):
                raw_cred = raw_cred[1:-1].strip()
            try:
                cred_dict = json.loads(raw_cred)
            except Exception:
                cred_dict = json.loads(raw_cred.replace("\\n", "\n"))
            cred = credentials.Certificate(cred_dict)
        else:
            import os
            path = settings.firebase_credentials_file
            if not os.path.isabs(path) and not os.path.exists(path):
                backend_dir = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
                alt_path = os.path.join(backend_dir, path)
                if os.path.exists(alt_path):
                    path = alt_path
            if not os.path.exists(path):
                return None
            cred = credentials.Certificate(path)

        app = firebase_admin.initialize_app(
            cred, {"projectId": settings.firebase_project_id} if settings.firebase_project_id else None
        )
        logger.info("[Firebase] Admin SDK initialized successfully for project: %s", settings.firebase_project_id or "default")
        return app
    except Exception as e:
        logger.warning("[Firebase] Could not initialize Firebase Admin app: %s", e)
        return None


class FirebaseIdentity(Dict[str, Any]):
    @property
    def uid(self) -> str:
        return str(self["uid"])


def verify_id_token(id_token: str) -> Dict[str, Any]:
    """Cryptographically verify Firebase ID tokens OR native Google OAuth2 ID tokens."""
    claims = None
    settings = get_settings()

    # 1. Firebase ID Token (Web SDK / Firebase Auth)
    try:
        app = _firebase_app()
        if app is not None:
            from firebase_admin import auth as firebase_auth
            claims = firebase_auth.verify_id_token(id_token, check_revoked=False)
    except Exception:
        claims = None

    # 2. Direct Google OAuth2 ID Token (Android GoogleSignInClient / GIS One-Tap)
    if not claims:
        try:
            claims = _verify_google_oauth_id_token(id_token)
        except Exception:
            claims = None

    # 3. Local dev/test fallback ONLY when Firebase Admin is unconfigured in non-production
    if not claims and settings.app_env != "production" and _firebase_app() is None:
        try:
            import jwt
            unverified = jwt.decode(id_token, options={"verify_signature": False})
            project_id = (settings.firebase_project_id or "").strip()
            iss = unverified.get("iss", "")
            aud = unverified.get("aud", "")
            if (project_id and (project_id in iss or project_id in aud)) or "firebase" in unverified:
                claims = unverified
        except Exception as exc:
            raise HTTPException(status_code=401, detail="Invalid Firebase token format") from exc

    if not claims:
        raise HTTPException(status_code=401, detail="Invalid or expired Google/Firebase authentication token")

    uid = claims.get("user_id") or claims.get("sub") or claims.get("uid")
    if not uid:
        raise HTTPException(status_code=401, detail="Missing user identifier in token")

    fb_claims = claims.get("firebase") or {}
    detected_provider = fb_claims.get("sign_in_provider")
    if not detected_provider:
        iss = str(claims.get("iss") or "")
        if claims.get("phone_number"):
            detected_provider = "phone"
        elif "accounts.google.com" in iss or claims.get("email"):
            detected_provider = "google.com"

    return {
        "uid": str(uid),
        "phone": claims.get("phone_number"),
        "email": claims.get("email"),
        "email_verified": bool(claims.get("email_verified", bool(claims.get("email")))),
        "display_name": claims.get("name") or (claims.get("email", "").split("@")[0] if claims.get("email") else "QuickPress User"),
        "photo_url": claims.get("picture"),
        "provider": detected_provider,
    }


async def verify_id_token_async(id_token: str) -> Dict[str, Any]:
    """Non-blocking wrapper so Google/Firebase public key fetches never stall the event loop."""
    return await asyncio.to_thread(verify_id_token, id_token)


def revoke_refresh_tokens(firebase_uid: str) -> None:
    if _firebase_app() is None:
        return
    from firebase_admin import auth as firebase_auth

    try:
        firebase_auth.revoke_refresh_tokens(firebase_uid)
    except Exception:  # logout must never fail the request
        pass

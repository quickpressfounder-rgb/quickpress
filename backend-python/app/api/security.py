"""Mobile device integrity & Play Integrity verification endpoints."""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status

from app.config import get_settings
from app.core.deps import optional_user
from app.core.rate_limiter import resolve_trusted_client_ip
from app.db.client import database
from app.models.user import User

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/security", tags=["security"])


def _evaluate_client_signals(signals: dict[str, Any]) -> list[str]:
    warnings: list[str] = []
    if signals.get("isDebuggerAttached") is True:
        warnings.append("DEBUGGER_ATTACHED")
    if signals.get("isMockLocationEnabled") is True:
        warnings.append("MOCK_LOCATION_ENABLED")
    if signals.get("isRooted") is True:
        warnings.append("ROOT_INDICATORS_DETECTED")
    return warnings


@router.post("/play-integrity/verify")
async def verify_play_integrity(
    request: Request,
    body: dict,
    user: Optional[User] = Depends(optional_user),
) -> dict[str, Any]:
    """Receive & evaluate Android integrity signals / Play Integrity tokens.

    Ships in audit/warn mode when `PLAY_INTEGRITY_ENFORCE=false` (default) so
    sideloaded or developer APKs continue working while anomalies are audited.
    """
    settings = get_settings()
    enforce = bool(getattr(settings, "play_integrity_enforce", False))
    payload = body if isinstance(body, dict) else {}

    nonce = str(payload.get("nonce") or "").strip()
    app_role = str(payload.get("appRole") or payload.get("role") or "unknown").strip().lower()
    platform = str(payload.get("platform") or "android").strip().lower()
    integrity_token = str(payload.get("integrityToken") or "").strip()
    signals = payload.get("signals") if isinstance(payload.get("signals"), dict) else {}

    if nonce and len(nonce) < 16:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid integrity challenge nonce (minimum 16 characters required).",
        )

    warnings = _evaluate_client_signals(signals)
    is_release = bool(signals.get("isReleaseBuild", False))
    if not integrity_token:
        warnings.append("MISSING_INTEGRITY_TOKEN")

    peer_ip = request.client.host if request.client else "unknown"
    client_ip = resolve_trusted_client_ip(request.headers, peer_ip)
    now_iso = datetime.now(timezone.utc).isoformat()
    verdict = "AUDIT_FLAGGED" if warnings else "PASS"

    event_doc = {
        "_id": f"int_{uuid.uuid4().hex[:14]}",
        "userId": getattr(user, "id", "") if user else "",
        "role": getattr(user, "role", app_role) if user else app_role,
        "appRole": app_role,
        "platform": platform,
        "ipAddress": client_ip,
        "hasIntegrityToken": bool(integrity_token),
        "isReleaseBuild": is_release,
        "signals": {
            "isRooted": bool(signals.get("isRooted")),
            "isDebuggerAttached": bool(signals.get("isDebuggerAttached")),
            "isMockLocationEnabled": bool(signals.get("isMockLocationEnabled")),
            "installerPackage": str(signals.get("installerPackage") or ""),
        },
        "warnings": warnings,
        "verdict": verdict,
        "enforced": enforce,
        "createdAt": now_iso,
    }
    try:
        await database.insert("security_integrity_events", event_doc)
        if warnings:
            from app.db.admin_repositories import audit_repository

            await audit_repository.log(
                event_doc["userId"] or client_ip or "device",
                "security.mobile_integrity_flagged",
                app_role,
                meta={"warnings": warnings, "ipAddress": client_ip, "enforced": enforce},
            )
    except Exception as exc:
        logger.debug("Integrity event persistence skipped: %s", exc)

    if enforce:
        hard_fail_reasons = [
            w for w in warnings
            if w in ("DEBUGGER_ATTACHED", "MOCK_LOCATION_ENABLED", "ROOT_INDICATORS_DETECTED")
            or (w == "MISSING_INTEGRITY_TOKEN" and is_release)
        ]
        if hard_fail_reasons:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Device integrity policy blocked request ({', '.join(hard_fail_reasons)}).",
            )

    return {
        "ok": True,
        "enforced": enforce,
        "verdict": verdict,
        "warnings": warnings,
        "checkedAt": now_iso,
    }

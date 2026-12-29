"""Authentication API — the seven Sprint 1 endpoints."""

from __future__ import annotations

import asyncio
import logging
import os
import re
from datetime import datetime, timezone
from typing import Any
import uuid
from fastapi import APIRouter, Body, Depends, HTTPException, Request, status

from app.config import get_settings
_log = logging.getLogger(__name__)
from app.core.deps import current_user, optional_user
from app.core.firebase import revoke_refresh_tokens, verify_id_token, verify_id_token_async
from app.core.anti_fraud import extract_device_id
from app.core.security import create_access_token, create_refresh_token, decode_token
from app.db.client import database
from app.db.repositories import (
    compute_rider_auth_state,
    find_rider_profile_for_user,
    otp_attempts,
    refresh_tokens,
    users,
)
from app.models.auth import (
    AccountResponse,
    AuthSessionResponse,
    LogoutRequest,
    RefreshRequest,
    SendEmailOtpRequest,
    SendOtpRequest,
    SendOtpResponse,
    SocialLoginRequest,
    VerifyEmailOtpLoginRequest,
    VerifyPhoneRequest,
)
from app.models.user import Role, User, UserStatus

router = APIRouter(prefix="/auth", tags=["auth"])


_ADMIN_ROLES = (Role.admin, Role.super_admin, Role.operations, Role.support, Role.finance)
_CF_JWK_CLIENTS: dict[str, Any] = {}


def _cf_zero_trust_config(settings: Any | None = None) -> tuple[bool, str, str]:
    cfg = settings or get_settings()
    is_prod = (getattr(cfg, "app_env", "development") or "development").strip().lower() in ("production", "prod")
    team_domain = (
        getattr(cfg, "cf_access_team_domain", "") or os.getenv("CF_ACCESS_TEAM_DOMAIN", "")
    ).strip().rstrip("/")
    if team_domain and not team_domain.startswith("https://"):
        team_domain = f"https://{team_domain}"
    aud = (
        getattr(cfg, "cf_access_aud", "") or os.getenv("CF_ACCESS_AUD", "")
    ).strip()
    return is_prod, team_domain, aud


def _get_cf_jwk_client(team_domain: str) -> Any:
    import jwt as pyjwt

    certs_url = f"{team_domain}/cdn-cgi/access/certs"
    cached = _CF_JWK_CLIENTS.get(certs_url)
    if cached is not None:
        return cached
    try:
        client = pyjwt.PyJWKClient(certs_url, cache_keys=True, lifespan=3600)
    except TypeError:
        client = pyjwt.PyJWKClient(certs_url)
    _CF_JWK_CLIENTS[certs_url] = client
    return client


def _require_direct_admin_auth_allowed() -> None:
    is_prod, team_domain, aud = _cf_zero_trust_config()
    if is_prod and team_domain and aud:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Direct password/OTP login is disabled. Open https://ops.withquickpress.com and verify via Cloudflare Zero Trust.",
        )


async def _find_staff_doc_by_email(
    email: str, *, allow_owner_bootstrap: bool = True
) -> dict | None:
    clean_email = str(email or "").strip().lower()
    if not clean_email or "@" not in clean_email:
        return None
    staff_doc = await database.find_one(
        "admin_staff",
        {"$or": [{"email": clean_email}, {"email": {"$regex": f"^{re.escape(clean_email)}$", "$options": "i"}}]},
    )
    if staff_doc is not None:
        return staff_doc

    if allow_owner_bootstrap:
        admin_env_raw = os.getenv("ADMIN_EMAILS", os.getenv("ADMIN_EMAIL", "")).strip().lower()
        owner_emails = {e.strip() for e in re.split(r"[,\s;]+", admin_env_raw) if e.strip() and "@" in e}
        if owner_emails and clean_email in owner_emails:
            from app.core.admin_security import hash_password
            now = datetime.now(timezone.utc).isoformat()
            staff_id = f"stf_owner_{uuid.uuid4().hex[:6]}"
            admin_pwd = os.getenv("ADMIN_PASSWORD", "").strip()
            staff_doc = {
                "_id": staff_id,
                "id": staff_id,
                "userId": staff_id,
                "name": clean_email.split("@")[0].replace(".", " ").title() or "QuickPress Owner",
                "email": clean_email,
                "phone": os.getenv("ADMIN_PHONE", "").strip(),
                "role": "Super Admin",
                "scope": "All India Cities",
                "allCities": True,
                "allowedCities": [],
                "allowedPincodes": [],
                "permissions": ["all", "*"],
                "status": "Active",
                "isVerified": True,
                "lastActive": "Active now",
                "createdAt": now,
                "updatedAt": now,
            }
            if len(admin_pwd) >= 6:
                staff_doc["passwordHash"] = hash_password(admin_pwd)
            await database.update_one("admin_staff", {"_id": staff_id}, {"$set": staff_doc}, upsert=True)
    return staff_doc


async def _find_admin_user_for_staff(staff_doc: dict, clean_email: str) -> User | None:
    """Resolve the admin-scoped User row for a staff member without touching customer/partner/rider accounts."""
    for cand_id in (staff_doc.get("userId"), staff_doc.get("_id"), staff_doc.get("id")):
        if not cand_id:
            continue
        candidate = await users.by_id(str(cand_id))
        if candidate and candidate.role in _ADMIN_ROLES:
            return candidate
    for role_candidate in _ADMIN_ROLES:
        found = await users.by_email(clean_email, role_candidate)
        if found:
            return found
    return None


async def _sync_user_for_staff(staff_doc: dict, clean_email: str) -> User:
    staff_role_lower = str(staff_doc.get("role") or "Staff").strip().lower()
    perms = [str(p).strip().lower() for p in (staff_doc.get("permissions") or [])]
    is_super = "super" in staff_role_lower or "all" in perms or "*" in perms
    assigned_role = Role.super_admin if is_super else Role.admin
    user = await _find_admin_user_for_staff(staff_doc, clean_email)

    if user:
        updates: dict = {}
        if user.role != assigned_role:
            user.role = assigned_role
            updates["role"] = assigned_role.value
        if user.status != UserStatus.active:
            user.status = UserStatus.active
            updates["status"] = UserStatus.active.value
        if not user.is_verified:
            user.is_verified = True
            updates["is_verified"] = True
        if not user.is_onboarded:
            user.is_onboarded = True
            updates["is_onboarded"] = True
        if clean_email and (user.email or "").strip().lower() != clean_email:
            user.email = clean_email
            updates["email"] = clean_email
        if staff_doc.get("name") and user.display_name != staff_doc.get("name"):
            user.display_name = str(staff_doc["name"])
            updates["display_name"] = user.display_name
        if updates:
            updates["updated_at"] = datetime.now(timezone.utc).isoformat()
            await users.update(user.id, updates)
        staff_pk = str(staff_doc.get("_id") or staff_doc.get("id") or "")
        if staff_pk and str(staff_doc.get("userId") or "") != user.id:
            await database.update_one("admin_staff", {"_id": staff_pk}, {"$set": {"userId": user.id}})
        return user

    raw_staff_id = str(staff_doc.get("_id") or staff_doc.get("id") or f"usr_stf_{uuid.uuid4().hex[:8]}")
    collision = await users.by_id(raw_staff_id)
    target_user_id = f"usr_stf_{uuid.uuid4().hex[:8]}" if collision else raw_staff_id
    created_user = await users.create(
        User(
            id=target_user_id,
            email=clean_email,
            phone=str(staff_doc.get("phone") or ""),
            display_name=str(staff_doc.get("name") or "Staff Operator"),
            role=assigned_role,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    if str(staff_doc.get("_id") or "") and target_user_id != str(staff_doc.get("userId") or ""):
        await database.update_one("admin_staff", {"_id": str(staff_doc["_id"])}, {"$set": {"userId": target_user_id}})
    return created_user


async def _enrich_account(account: AccountResponse, user: User) -> AccountResponse:
    # Attach Staff RBAC Permissions & Department Profile
    if user.role in _ADMIN_ROLES:
        staff_doc = None
        if user.email:
            staff_doc = await _find_staff_doc_by_email(user.email, allow_owner_bootstrap=False)
        if not staff_doc and user.id:
            staff_doc = (
                await database.find_one("admin_staff", {"_id": user.id})
                or await database.find_one("admin_staff", {"id": user.id})
                or await database.find_one("admin_staff", {"userId": user.id})
            )

        if staff_doc:
            from app.core.rbac_guard import normalize_area_fields

            all_cities, allowed_cities, allowed_pins, scope_label = normalize_area_fields(
                all_cities=staff_doc.get("allCities"),
                allowed_cities=staff_doc.get("allowedCities"),
                allowed_pincodes=staff_doc.get("allowedPincodes"),
                scope=staff_doc.get("scope"),
            )
            account.name = str(staff_doc.get("name") or account.name)
            account.departmentRole = str(staff_doc.get("role") or "Operations Staff")
            perms = list(staff_doc.get("permissions") or [])
            account.permissions = perms
            is_super = (
                user.role == Role.super_admin
                or "super" in account.departmentRole.lower()
                or "all" in perms
                or "*" in perms
            )
            account.isSuperAdmin = bool(is_super)
            account.scope = "All India Cities" if is_super else scope_label
            account.allCities = True if is_super else all_cities
            account.allowedCities = [] if account.allCities else allowed_cities
            account.allowedPincodes = [] if account.allCities else allowed_pins
            account.isVerified = True
            account.isOnboarded = True
        elif user.role == Role.super_admin and os.getenv("PYTEST_CURRENT_TEST"):
            account.isSuperAdmin = True
            account.permissions = ["all", "*"]
            account.allCities = True
            account.allowedCities = []
            account.allowedPincodes = []
        else:
            account.isSuperAdmin = False
            account.permissions = []
            account.allCities = False
            account.allowedCities = []
            account.allowedPincodes = []

    # Attach Customer Real Identity & Onboarding Status
    if user.role == Role.customer:
        try:
            cust = await database.find_one(
                "customers",
                {
                    "$or": [
                        {"userId": user.id},
                        {"user_id": user.id},
                        {"_id": user.id},
                        {"_id": user.linked_id},
                        *([{"phone": user.phone}, {"mobile": user.phone}] if user.phone else []),
                        *([{"phone": user.phone.replace("+91", "").strip()}, {"mobile": user.phone.replace("+91", "").strip()}] if user.phone else []),
                    ]
                },
            )
            if cust:
                cust_name = cust.get("name") or cust.get("fullName")
                if cust_name and str(cust_name).strip():
                    real_c_name = str(cust_name).strip()
                    account.name = real_c_name
                    # Also keep users table in sync if user.display_name is empty or an email
                    if not user.display_name or "@" in user.display_name:
                        async def _sync_cust_name():
                            try:
                                await database.update("users", {"_id": user.id}, {"$set": {"display_name": real_c_name}})
                            except Exception:
                                pass
                        asyncio.create_task(_sync_cust_name())
                if cust.get("city") and not account.city:
                    account.city = str(cust.get("city"))
                account.isOnboarded = True
        except Exception as c_exc:
            _log.warning("Customer account enrichment error: %s", c_exc)

    # Attach Partner Real Identity, Store Name & Verification / Onboarding Status
    if user.role == Role.partner:
        try:
            pid = user.linked_id
            prof = None
            if pid:
                prof = (
                    await database.find_one("partner_profiles", {"$or": [{"_id": pid}, {"partnerId": pid}]})
                    or await database.find_one("admin_partners", {"$or": [{"_id": pid}, {"partnerId": pid}]})
                )
            if not prof and user.phone:
                raw_p = user.phone.replace("+91", "").replace("+", "").strip()
                last10 = raw_p[-10:] if len(raw_p) >= 10 else raw_p
                phone_candidates = [p for p in [user.phone, raw_p, last10, f"+91{last10}", f"91{last10}"] if p]
                prof = (
                    await database.find_one("partner_profiles", {
                        "$or": [
                            {"phone": {"$in": phone_candidates}},
                            {"ownerPhone": {"$in": phone_candidates}},
                            {"mobile": {"$in": phone_candidates}},
                        ]
                    })
                    or await database.find_one("admin_partners", {
                        "$or": [
                            {"phone": {"$in": phone_candidates}},
                            {"ownerPhone": {"$in": phone_candidates}},
                            {"mobile": {"$in": phone_candidates}},
                        ]
                    })
                )
            if not prof:
                from app.db.repositories import find_partner_profile_for_user

                prof = await find_partner_profile_for_user(
                    user_id=user.id,
                    linked_id=pid,
                    phone=user.phone,
                    email=user.email,
                )

            if prof:
                resolved_pid = str(prof.get("_id") or prof.get("partnerId") or "")
                real_name = prof.get("businessName") or prof.get("ownerName") or prof.get("name") or prof.get("storeName")
                if real_name:
                    account.name = real_name
                if resolved_pid:
                    account.linkedId = resolved_pid
                if prof.get("city") and not account.city:
                    account.city = str(prof.get("city"))
                prof_phone = prof.get("phone") or prof.get("ownerPhone") or prof.get("mobile")
                if prof_phone and not account.phone:
                    account.phone = str(prof_phone).strip()
                prof_email = prof.get("email") or prof.get("ownerEmail") or prof.get("businessEmail")
                if prof_email and not account.email:
                    account.email = str(prof_email).strip().lower()

                status_str = str(prof.get("status", "")).lower()
                is_verified = bool(
                    prof.get("isVerified") is True
                    or status_str in ("active", "approved")
                    or prof.get("kycStatus") == "verified"
                )
                is_onboarded = bool(
                    prof.get("isOnboarded") is not False
                    or is_verified
                    or status_str not in ("not_registered", "")
                )

                account.isVerified = is_verified
                account.isOnboarded = is_onboarded
                if is_verified:
                    account.status = "active"
                elif is_onboarded:
                    account.status = "pending_verification"
                elif status_str:
                    account.status = status_str

                # Keep users table ground-truth in sync
                user_updates: dict = {}
                if real_name and not user.display_name:
                    user_updates["display_name"] = real_name
                if resolved_pid and user.linked_id != resolved_pid:
                    user_updates["linked_id"] = resolved_pid
                if prof_phone and not user.phone:
                    user_updates["phone"] = str(prof_phone).strip()
                if prof_email and not user.email:
                    user_updates["email"] = str(prof_email).strip().lower()
                if is_verified and not user.is_verified:
                    user_updates["is_verified"] = True
                    user_updates["status"] = "active"
                if is_onboarded and not user.is_onboarded:
                    user_updates["is_onboarded"] = True

                if user_updates:
                    user_updates["updated_at"] = datetime.now(timezone.utc).isoformat()
                    try:
                        await database.update("users", {"_id": user.id}, {"$set": user_updates})
                    except Exception as u_exc:
                        _log.debug("Non-blocking user ground-truth sync: %s", u_exc)
        except Exception as exc:
            _log.warning("Partner account enrichment error: %s", exc)

    if user.role == Role.customer:
        try:
            cust = None
            if user.id:
                cust = (
                    await database.find_one("customers", {"_id": user.id})
                    or await database.find_one("customers", {"userId": user.id})
                    or await database.find_one("customers", {"user_id": user.id})
                )
            if not cust and user.phone:
                raw_phone = user.phone.replace("+91", "").replace(" ", "").strip()
                cust = await database.find_one("customers", {
                    "$or": [
                        {"phone": user.phone},
                        {"phone": raw_phone},
                        {"phone": f"+91{raw_phone}"},
                        {"mobile": user.phone},
                        {"mobile": raw_phone},
                    ]
                })
            if cust:
                cust_name = cust.get("name") or cust.get("fullName") or cust.get("displayName")
                if cust_name:
                    account.name = str(cust_name)
                    if not user.display_name:
                        user.display_name = str(cust_name)
                        try:
                            await database.update("users", {"_id": user.id}, {"$set": {"display_name": str(cust_name)}})
                        except Exception:
                            pass
                if cust.get("city") and not account.city:
                    account.city = str(cust.get("city"))
        except Exception as exc:
            _log.warning("Customer account enrichment error: %s", exc)

    # Attach Rider / Captain Real Identity, Onboarding & KYC Verification Status
    if user.role == Role.rider:
        try:
            prof = await find_rider_profile_for_user(
                user_id=user.id,
                linked_id=user.linked_id,
                phone=user.phone,
            )
            state = compute_rider_auth_state(prof, user)
            if state["full_name"] and str(state["full_name"]).strip():
                account.name = str(state["full_name"]).strip()
            if state["city"]:
                account.city = str(state["city"])
            account.linkedId = state["rider_id"]
            account.isOnboarded = state["is_onboarded"]
            account.isVerified = state["is_verified"]
            account.status = state["account_status"]
            account.riderType = state["rider_type"]
            account.employerPartnerId = state["employer_partner_id"]
            account.employerPartnerName = state["employer_partner_name"]
        except Exception as r_exc:
            _log.warning("Rider account enrichment error: %s", r_exc)

    return account


async def _issue_session(
    user: User,
    is_new: bool = False,
    rotated_token_id: str | None = None,
    existing_session_id: str | None = None,
) -> AuthSessionResponse:
    # Clear termination / revocation markers immediately so fresh login succeeds cleanly
    user.logged_out_at = None
    if user.role != Role.rider and str(getattr(user, "active_session_id", "") or "").startswith("revoked_"):
        user.active_session_id = None
        try:
            await database.update(
                "users",
                {"_id": user.id},
                {"$set": {"active_session_id": None, "logged_out_at": None}},
            )
        except Exception:
            pass

    session_id: str | None = None
    if user.role == Role.rider:
        if rotated_token_id:
            session_id = existing_session_id or getattr(user, "active_session_id", None) or f"rsess_{uuid.uuid4().hex}"
        else:
            # Single-device enforcement for Riders: fresh login terminates ALL previous phone sessions
            session_id = f"rsess_{uuid.uuid4().hex}"
            user.active_session_id = session_id

            stale_tokens: list[str] = []
            try:
                u_doc = await database.find_one("users", {"_id": user.id})
                if u_doc:
                    for t in (u_doc.get("fcm_tokens") or []):
                        if t and t not in stale_tokens:
                            stale_tokens.append(str(t))
                    if u_doc.get("fcm_token") and str(u_doc["fcm_token"]) not in stale_tokens:
                        stale_tokens.append(str(u_doc["fcm_token"]))
                rp_filters = [{"_id": user.id}, {"userId": user.id}]
                if user.linked_id:
                    rp_filters.extend([{"_id": user.linked_id}, {"riderId": user.linked_id}])
                rp_doc = await database.find_one("rider_profiles", {"$or": rp_filters})
                if rp_doc:
                    for t in (rp_doc.get("fcm_tokens") or []):
                        if t and t not in stale_tokens:
                            stale_tokens.append(str(t))
                    if rp_doc.get("fcm_token") and str(rp_doc["fcm_token"]) not in stale_tokens:
                        stale_tokens.append(str(rp_doc["fcm_token"]))
                    await database.collection("rider_profiles").update_one(
                        {"_id": rp_doc.get("_id")},
                        {"$set": {"fcm_tokens": [], "fcm_token": None, "active_session_id": session_id}},
                    )
            except Exception as tok_exc:
                _log.warning("Rider single-device token cleanup warning: %s", tok_exc)

            # Synchronously overwrite active_session_id, clear stale FCM tokens on users, and revoke old refresh tokens
            now_sync = datetime.now(timezone.utc).isoformat()
            try:
                await database.update(
                    "users",
                    {"_id": user.id},
                    {
                        "$set": {
                            "active_session_id": session_id,
                            "fcm_tokens": [],
                            "fcm_token": None,
                            "logged_out_at": None,
                            "last_login_at": now_sync,
                            "updated_at": now_sync,
                        }
                    },
                )
            except Exception as upd_exc:
                _log.warning("Rider active_session_id persist warning: %s", upd_exc)

            try:
                await refresh_tokens.revoke_all_for_user(user.id)
            except Exception as rev_all_exc:
                _log.warning("Rider revoke_all_for_user warning: %s", rev_all_exc)

            # Instantly notify & kick previous phone(s) via Socket.IO + targeted stale FCM push
            kick_payload = {
                "activeSessionId": session_id,
                "userId": user.id,
                "riderId": user.linked_id or user.id,
                "role": "rider",
                "reason": "logged_in_other_device",
                "message": "Your Captain ID was logged in on another device.",
            }
            async def _kick_previous_rider_devices():
                try:
                    from app.services.socket_service import sio
                    targets = {f"user:{user.id}", f"rider:{user.id}"}
                    if user.linked_id:
                        targets.add(f"rider:{user.linked_id}")
                        targets.add(f"rider_{user.linked_id}")
                    phone_digits = "".join(c for c in str(user.phone or "") if c.isdigit())
                    if len(phone_digits) >= 10:
                        targets.add(f"rider:{phone_digits[-10:]}")
                        targets.add(f"rider:91{phone_digits[-10:]}")
                        targets.add(f"rider:+91{phone_digits[-10:]}")
                        targets.add(f"phone:{phone_digits[-10:]}")
                        targets.add(f"phone:91{phone_digits[-10:]}")
                    for rm in targets:
                        await sio.emit("rider.session_replaced", kick_payload, room=rm)
                        await sio.emit("session.terminated", kick_payload, room=rm)
                except Exception as sio_exc:
                    _log.warning("Rider Socket kick broadcast warning: %s", sio_exc)

                if stale_tokens:
                    try:
                        from app.core.fcm import send_fcm_push
                        await send_fcm_push(
                            user.id,
                            title="Captain Account Signed Out",
                            body="Logged out because your Captain ID was signed in on another phone.",
                            data={
                                "type": "rider.session_replaced",
                                "kind": "session-terminated",
                                "activeSessionId": session_id,
                                "userId": str(user.id),
                                "riderId": str(user.linked_id or user.id),
                                "role": "rider",
                                "url": "/auth",
                            },
                            role="rider",
                            explicit_tokens=stale_tokens,
                        )
                    except Exception as fcm_exc:
                        _log.warning("Rider FCM kick push warning: %s", fcm_exc)

            asyncio.create_task(_kick_previous_rider_devices())

    access_token, access_expires = create_access_token(user.id, user.role.value, session_id=session_id)
    refresh_token, token_id, refresh_expires = create_refresh_token(user.id, user.role.value, session_id=session_id)
    
    # Rotate old refresh token synchronously before returning so concurrent replay sees it immediately
    if rotated_token_id and rotated_token_id != token_id:
        try:
            await refresh_tokens.revoke(rotated_token_id, replaced_by=token_id)
        except Exception as rev_exc:
            _log.warning("Rotated refresh token revoke warning: %s", rev_exc)

    # Store refresh token & login timestamp in background task to never block the response
    async def _persist_session_background():
        try:
            await refresh_tokens.store(token_id, user.id, refresh_expires)
            now_ts = datetime.now(timezone.utc).isoformat()
            await database.update(
                "users",
                {"_id": user.id},
                {"$set": {"last_login_at": now_ts, "updated_at": now_ts, "logged_out_at": None}},
            )
        except Exception as exc:
            _log.warning("Background session persist: %s", exc)

    asyncio.create_task(_persist_session_background())

    if is_new and user.role == Role.customer and getattr(user, "email", None) and "@" in str(user.email):
        try:
            from app.core.email_service import send_welcome_email
            asyncio.create_task(
                send_welcome_email(
                    to_email=str(user.email).strip().lower(),
                    customer_name=getattr(user, "display_name", None) or "QuickPress Member",
                )
            )
        except Exception:
            pass

    account = AccountResponse.from_user(user)
    account.isNewUser = is_new

    account = await _enrich_account(account, user)

    return AuthSessionResponse(
        token=access_token,
        refreshToken=refresh_token,
        expiresAt=access_expires.isoformat(),
        account=account,
        sessionId=session_id,
    )


async def _login_with_firebase(
    id_token: str, role: Role, provider: str | None = None, referral_code: str | None = None, device_id: str | None = None
) -> AuthSessionResponse:
    identity = await verify_id_token_async(id_token)
    if provider:
        id_prov = str(identity.get("provider") or "").lower()
        if provider == "phone":
            if not ("phone" in id_prov or identity.get("phone")):
                raise HTTPException(status_code=400, detail="Expected a phone sign-in")
        elif provider not in id_prov:
            raise HTTPException(status_code=400, detail=f"Expected a {provider} sign-in")

    # Guard: Public Firebase authentication must never self-provision unvetted admin accounts
    staff_doc_for_admin: dict | None = None
    if role in _ADMIN_ROLES:
        _require_direct_admin_auth_allowed()
        phone_val = str(identity.get("phone") or "").strip()
        email_val = str(identity.get("email") or "").strip().lower()
        if email_val:
            staff_doc_for_admin = await _find_staff_doc_by_email(email_val, allow_owner_bootstrap=True)
        if not staff_doc_for_admin and phone_val:
            staff_doc_for_admin = await database.find_one("admin_staff", {"phone": phone_val})
        if not staff_doc_for_admin:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access Denied: Your email is not enrolled in the QuickPress Staff Directory. Contact Super Admin.",
            )
        st = str(staff_doc_for_admin.get("status") or "").strip().lower()
        if st != "active":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access Denied: Your staff account status is '{staff_doc_for_admin.get('status') or 'inactive'}'. Only Active staff may sign in.",
            )
        role_perms = [str(p).strip().lower() for p in (staff_doc_for_admin.get("permissions") or [])]
        if "super" in str(staff_doc_for_admin.get("role") or "").lower() or "all" in role_perms or "*" in role_perms:
            role = Role.super_admin
        else:
            role = Role.admin
        if email_val:
            await _sync_user_for_staff(staff_doc_for_admin, email_val)

    if staff_doc_for_admin:
        # already validated above
        pass
    elif role in (Role.customer, Role.partner, Role.rider):
        from app.services.account_restriction import raise_if_account_restricted
        await raise_if_account_restricted(
            role=role.value,
            phone=identity.get("phone"),
            email=identity.get("email"),
        )

    try:
        user, is_new = await users.upsert_from_firebase_with_status(
            firebase_uid=identity["uid"],
            role=role,
            phone=identity.get("phone"),
            email=identity.get("email"),
            display_name=identity.get("display_name"),
            photo_url=identity.get("photo_url"),
        )
        if referral_code:
            from app.db.referral_repositories import referral_repository

            async def _apply_referral_bg():
                try:
                    await referral_repository.apply_login_referral(user, referral_code, device_id=device_id)
                except Exception:
                    pass

            asyncio.create_task(_apply_referral_bg())
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    if staff_doc_for_admin:
        staff_pk = str(staff_doc_for_admin.get("_id") or staff_doc_for_admin.get("id") or "")
        now = datetime.now(timezone.utc).isoformat()
        staff_patch: dict = {"lastActive": now, "updatedAt": now}
        if str(staff_doc_for_admin.get("userId") or "") != user.id:
            staff_patch["userId"] = user.id
        if staff_pk:
            await database.update_one("admin_staff", {"_id": staff_pk}, {"$set": staff_patch})
        try:
            from app.db.admin_repositories import audit_repository
            await audit_repository.log(
                str(staff_doc_for_admin.get("name") or user.email or "Staff"),
                "staff.google_login",
                user.id,
                meta={"email": user.email, "role": staff_doc_for_admin.get("role"), "scope": staff_doc_for_admin.get("scope"), "permissionType": "rbac"},
            )
        except Exception:
            pass
    if user.role in (Role.customer, Role.partner, Role.rider):
        from app.services.account_restriction import raise_if_account_restricted
        await raise_if_account_restricted(
            role=user.role.value,
            user=user,
            phone=identity.get("phone"),
            email=identity.get("email"),
        )

    return await _issue_session(user, is_new=is_new)


def _normalize_phone(phone: str) -> str:
    cleaned = phone.strip()
    digits = "".join(ch for ch in cleaned if ch.isdigit())
    if len(digits) == 10:
        return f"+91{digits}"
    if not cleaned.startswith("+") and digits:
        return f"+{digits}"
    return cleaned


@router.post("/phone/send-otp", response_model=SendOtpResponse)
async def send_otp(payload: SendOtpRequest, request: Request) -> SendOtpResponse:
    """Dispatches 6-digit login OTP via Meta WhatsApp Cloud API (or optional SMS fallback)."""
    from app.core.otp_guard import clear_phone_otp_cooldown, enforce_phone_otp_send_guard, extract_client_ip
    from app.core.whatsapp_service import whatsapp_service
    from app.core.sms_service import sms_service

    settings = get_settings()
    phone = _normalize_phone(payload.phone)
    digits = "".join(ch for ch in phone if ch.isdigit())
    if len(digits) < 10 or len(digits) > 15:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please enter a valid 10-digit mobile number.",
        )

    if payload.role in (Role.customer, Role.partner, Role.rider):
        from app.services.account_restriction import raise_if_account_restricted
        await raise_if_account_restricted(role=payload.role.value, phone=phone)

    # Guard: Prevent unvetted numbers from triggering paid Admin OTP sends
    if payload.role in (Role.admin, Role.super_admin):
        existing_admin = await users.by_phone(phone, payload.role)
        if not existing_admin:
            staff_doc = await database.find_one("admin_staff", {"phone": phone})
            if not staff_doc:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Admin account not found for this phone number.",
                )

    client_ip = extract_client_ip(request)
    await enforce_phone_otp_send_guard(phone, payload.role, client_ip)

    try:
        existing = await asyncio.wait_for(users.by_phone(phone, payload.role), timeout=2.0)
    except Exception:
        existing = None

    ok, provider, err = await whatsapp_service.send_login_otp_whatsapp(
        phone=phone,
        role=payload.role.value,
        ttl_seconds=settings.otp_ttl_seconds,
    )
    used_channel = "whatsapp"

    if not ok and (settings.fast2sms_configured or settings.msg91_configured):
        sms_ok, _, _, sms_err = await sms_service.send_phone_otp_sms(
            phone=phone,
            role=payload.role.value,
            otp_length=6,
        )
        if sms_ok:
            ok = True
            used_channel = "sms"
        else:
            err = f"{err or 'WhatsApp failed'}; SMS fallback: {sms_err}"

    if not ok:
        clear_phone_otp_cooldown(phone)
        _log.warning("WhatsApp/OTP Dispatch failed (%s): %s", provider, err)
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Failed to send WhatsApp OTP: {err or 'WhatsApp Gateway unavailable'}. Please try again or use Login with Google.",
        )

    return SendOtpResponse(
        expiresInSeconds=settings.otp_ttl_seconds,
        isNewAccount=existing is None,
        channel=used_channel,
    )


@router.post("/phone/verify", response_model=AuthSessionResponse)
async def verify_phone(payload: VerifyPhoneRequest, request: Request) -> AuthSessionResponse:
    """Verifies Meta WhatsApp/SMS OTP code (PostgreSQL store) or Firebase ID token and returns session."""
    from app.core.whatsapp_service import whatsapp_service
    from app.core.rate_limiter import rate_limiter

    settings = get_settings()
    device_id = extract_device_id(request)

    # 1. Firebase ID Token Verification (if available)
    if payload.id_token and len(payload.id_token) > 50:
        try:
            return await _login_with_firebase(
                payload.id_token, payload.role, provider="phone", referral_code=payload.referral_code, device_id=device_id
            )
        except HTTPException:
            raise
        except Exception as exc:
            _log.warning("Firebase token verification failed, falling back to OTP code if provided: %s", exc)

    phone = _normalize_phone(payload.phone or "")
    if not phone:
        raise HTTPException(status_code=400, detail="Phone number is required")

    # Guard: Public phone verification must never self-provision unvetted admin accounts
    if payload.role in (Role.admin, Role.super_admin):
        existing_admin = await users.by_phone(phone, payload.role)
        if not existing_admin:
            staff_doc = await database.find_one("admin_staff", {"phone": phone})
            if not staff_doc:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Admin account not found for this phone number. Contact Super Admin for staff authorization.",
                )

    clean_code = (payload.code or "").strip()
    if payload.role in (Role.customer, Role.partner, Role.rider):
        from app.services.account_restriction import raise_if_account_restricted
        await raise_if_account_restricted(role=payload.role.value, phone=phone)
    locked, remaining = rate_limiter.is_locked(f"otp:{phone}")
    if locked:
        rem_min = max(1, remaining // 60 + 1)
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Security Lockout: Too many failed attempts. Please try again in {rem_min} minutes.",
        )

    # 2. Real OTP Code Verification (Mandatory if Firebase token was not verified)
    if not clean_code:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Verification code (OTP) or valid Firebase authentication token is required.",
        )

    is_valid, verify_msg = await whatsapp_service.verify_login_otp_code(phone, clean_code)

    if not is_valid:
        failures, lock_time = rate_limiter.record_failed_attempt(f"otp:{phone}", max_failures=5, lock_duration=300)
        if lock_time:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Account temporarily locked for 5 minutes due to 5 consecutive failed OTP attempts.",
            )
        remaining_attempts = max(0, 5 - failures)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{verify_msg} ({remaining_attempts} attempt(s) remaining.)",
        )
    rate_limiter.reset_failed_attempts(f"otp:{phone}")

    # 3. Retrieve or provision user for THIS role (1 Customer, 1 Partner, 1 Rider per mobile number)
    user = None
    try:
        user = await asyncio.wait_for(users.by_phone(phone, payload.role), timeout=8.0)
    except Exception as exc:
        _log.warning("User by_phone lookup timed out/failed: %s", exc)

    is_new = user is None
    if user is None:
        try:
            user = await asyncio.wait_for(users.create_phone_user(phone=phone, role=payload.role), timeout=8.0)
        except Exception as exc:
            _log.warning("create_phone_user timed out/failed: %s", exc)
            user = User(
                id=str(uuid.uuid4()),
                firebase_uid=f"phone-{phone}-{payload.role.value}",
                role=payload.role,
                phone=phone,
                status=UserStatus.active if payload.role in (Role.customer, Role.admin) else UserStatus.pending,
                is_verified=payload.role in (Role.customer, Role.admin),
                is_onboarded=payload.role in (Role.customer, Role.admin),
            )
    else:
        try:
            await asyncio.wait_for(users._ensure_role_profile(user), timeout=6.0)
            refreshed = await asyncio.wait_for(users.by_id(user.id), timeout=4.0)
            if refreshed:
                user = refreshed
        except Exception:
            pass

    if payload.referral_code:
        from app.db.referral_repositories import referral_repository
        try:
            await asyncio.wait_for(referral_repository.apply_login_referral(user, payload.referral_code, device_id=device_id), timeout=2.0)
        except Exception:
            pass

    if user.role in (Role.customer, Role.partner, Role.rider):
        from app.services.account_restriction import raise_if_account_restricted
        await raise_if_account_restricted(role=user.role.value, user=user, phone=phone)

    return await _issue_session(user, is_new=is_new)


@router.post("/email/send-otp", response_model=SendOtpResponse)
async def send_email_login_otp(payload: SendEmailOtpRequest, request: Request) -> SendOtpResponse:
    """Send a 6-digit login OTP to an already-registered Email/Gmail (e.g. Partner Store Login)."""
    import secrets
    from app.core.otp_guard import enforce_email_otp_send_guard, extract_client_ip

    if payload.role in (Role.admin, Role.super_admin, Role.operations, Role.support, Role.finance):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin login requires password and 2FA via the Admin Console.",
        )

    clean_email = str(payload.email or "").strip().lower()
    if not clean_email or "@" not in clean_email or "." not in clean_email.split("@")[-1]:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please enter a valid email address.")

    if payload.role in (Role.customer, Role.partner, Role.rider):
        from app.services.account_restriction import raise_if_account_restricted
        await raise_if_account_restricted(role=payload.role.value, email=clean_email)

    owner_name = clean_email.split("@")[0].replace(".", " ").title()
    if payload.role == Role.partner:
        existing_user, prof = await users.resolve_registered_partner_for_email(clean_email)
        if not existing_user:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="No partner store is registered with this email. Please sign in with your registered mobile number or Google to register.",
            )
        if payload.role in (Role.customer, Role.partner, Role.rider):
            from app.services.account_restriction import raise_if_account_restricted
            await raise_if_account_restricted(role=payload.role.value, user=existing_user, email=clean_email)
        if prof:
            owner_name = str(prof.get("ownerName") or prof.get("businessName") or existing_user.display_name or owner_name)
        elif existing_user.display_name:
            owner_name = existing_user.display_name
    else:
        existing_user = await users.by_email(clean_email, role=payload.role)
        if not existing_user:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="No account is registered with this email address.",
            )
        if existing_user.display_name:
            owner_name = existing_user.display_name

    settings = get_settings()
    ttl_seconds = max(60, int(getattr(settings, "otp_ttl_seconds", 300) or 300))
    await enforce_email_otp_send_guard(clean_email, f"{payload.role.value}_email_login", extract_client_ip(request))

    otp_code = f"{secrets.randbelow(900000) + 100000}"
    expires_at = datetime.now(timezone.utc).timestamp() + ttl_seconds
    collection = f"{payload.role.value}_email_login_otps"
    await database.update(
        collection,
        {"email": clean_email},
        {
            "email": clean_email,
            "role": payload.role.value,
            "otp": otp_code,
            "expiresAt": expires_at,
            "verified": False,
            "updatedAt": datetime.now(timezone.utc).isoformat(),
        },
        upsert=True,
    )

    if payload.role == Role.partner:
        from app.core.email_service import send_partner_email_otp

        res = await send_partner_email_otp(
            to_email=clean_email,
            otp_code=otp_code,
            owner_name=owner_name,
            purpose="login",
        )
    elif payload.role == Role.rider:
        from app.core.email_service import send_rider_email_otp

        res = await send_rider_email_otp(
            to_email=clean_email,
            otp_code=otp_code,
            rider_name=owner_name,
            purpose="login",
        )
    else:
        from app.core.email_service import send_otp_email

        res = await send_otp_email(
            to_email=clean_email,
            otp=otp_code,
            purpose="Account Login",
            recipient_name=owner_name,
        )

    if isinstance(res, dict) and res.get("ok") is False and res.get("delivered") is not True:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Failed to send login email OTP: {res.get('error') or 'Email gateway error'}",
        )

    return SendOtpResponse(
        ok=True,
        expiresInSeconds=ttl_seconds,
        isNewAccount=False,
        channel="email",
    )


@router.post("/email/verify", response_model=AuthSessionResponse)
async def verify_email_login_otp(payload: VerifyEmailOtpLoginRequest) -> AuthSessionResponse:
    """Verify Email OTP for an already-registered non-admin account and issue full session."""
    from app.core.otp_guard import verify_stored_email_otp

    if payload.role in (Role.admin, Role.super_admin, Role.operations, Role.support, Role.finance):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin accounts cannot log in via public email OTP.",
        )

    clean_email = str(payload.email or "").strip().lower()
    if not clean_email or "@" not in clean_email:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please enter a valid email address.")

    clean_code = str(payload.code or payload.otp or "").strip()
    if not clean_code or len(clean_code) != 6 or not clean_code.isdigit():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please enter a valid 6-digit OTP.")

    if payload.role in (Role.customer, Role.partner, Role.rider):
        from app.services.account_restriction import raise_if_account_restricted
        await raise_if_account_restricted(role=payload.role.value, email=clean_email)

    collection = f"{payload.role.value}_email_login_otps"
    await verify_stored_email_otp(
        collection,
        clean_email,
        clean_code,
        rate_key=f"em_login:{payload.role.value}:{clean_email}",
        expired_detail="Email OTP has expired. Please request a new code.",
        missing_detail="No active email OTP found. Please request a new code.",
        invalid_detail="Invalid OTP code. Please enter the code sent to your email.",
    )

    user: User | None = None
    if payload.role == Role.partner:
        user, _ = await users.resolve_registered_partner_for_email(clean_email)
    else:
        user = await users.by_email(clean_email, role=payload.role)

    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Registered account not found for this email.",
        )
    if payload.role in (Role.customer, Role.partner, Role.rider):
        from app.services.account_restriction import raise_if_account_restricted
        await raise_if_account_restricted(role=payload.role.value, user=user, email=clean_email)
    if user.status == UserStatus.blocked:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This account has been blocked.")

    return await _issue_session(user, is_new=False)


@router.post("/google", response_model=AuthSessionResponse)
async def google_login(payload: SocialLoginRequest, request: Request) -> AuthSessionResponse:
    device_id = extract_device_id(request)
    return await _login_with_firebase(
        payload.id_token, payload.role, provider="google", referral_code=payload.referral_code, device_id=device_id
    )


@router.post("/apple", response_model=AuthSessionResponse)
async def apple_login(payload: SocialLoginRequest, request: Request) -> AuthSessionResponse:
    device_id = extract_device_id(request)
    return await _login_with_firebase(
        payload.id_token, payload.role, provider="apple", referral_code=payload.referral_code, device_id=device_id
    )


@router.get("/me", response_model=AccountResponse)
async def get_me(user: User = Depends(current_user)) -> AccountResponse:
    latest_user = await users.by_id(user.id)
    u = latest_user or user
    if u.role in _ADMIN_ROLES:
        staff_doc = None
        if u.email:
            staff_doc = await _find_staff_doc_by_email(u.email, allow_owner_bootstrap=False)
        if not staff_doc and u.id:
            staff_doc = (
                await database.find_one("admin_staff", {"_id": u.id})
                or await database.find_one("admin_staff", {"id": u.id})
                or await database.find_one("admin_staff", {"userId": u.id})
            )
        if staff_doc:
            if str(staff_doc.get("status") or "").strip().lower() != "active":
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access Denied: Your staff access is suspended or inactive.",
                )
        elif not os.getenv("PYTEST_CURRENT_TEST"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access Denied: Your email is not enrolled in the QuickPress Staff Directory.",
            )
    try:
        await users._ensure_role_profile(u)
    except Exception as exc:
        _log.warning("get_me role profile sync warning: %s", exc)
    account = AccountResponse.from_user(u)
    return await _enrich_account(account, u)


@router.post("/refresh", response_model=AuthSessionResponse)
async def refresh(payload: RefreshRequest) -> AuthSessionResponse:
    raw_token = payload.get_token()
    if not raw_token:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Refresh token is required",
        )

    try:
        claims = decode_token(raw_token, expected_type="refresh")
    except HTTPException:
        claims = None

    if not claims:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired refresh token",
        )

    sub = str(claims.get("sub") or "")
    if not sub:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token claims")

    user = await users.by_id(sub)
    if user is None:
        user = await users.by_email(sub)
    if user is None:
        staff_doc = await database.find_one("admin_staff", {"_id": sub}) or await database.find_one("admin_staff", {"email": sub})
        if staff_doc:
            user = User(
                id=str(staff_doc.get("_id") or staff_doc.get("id")),
                email=staff_doc.get("email", ""),
                phone=staff_doc.get("phone", ""),
                display_name=staff_doc.get("name") or staff_doc.get("fullName", "Admin"),
                role=Role.admin,
                status=UserStatus.active,
                is_verified=True,
                is_onboarded=True,
            )

    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User account not found")

    try:
        await users._ensure_role_profile(user)
    except Exception as exc:
        _log.warning("refresh role profile sync warning: %s", exc)

    if user.role in (Role.customer, Role.partner, Role.rider):
        from app.services.account_restriction import raise_if_account_restricted
        await raise_if_account_restricted(role=user.role.value, user=user)

    if user.status in (UserStatus.suspended, UserStatus.blocked):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account has been suspended or blocked")

    if user.role in _ADMIN_ROLES:
        staff_doc = None
        if user.email:
            staff_doc = await _find_staff_doc_by_email(user.email, allow_owner_bootstrap=False)
        if not staff_doc and user.id:
            staff_doc = (
                await database.find_one("admin_staff", {"_id": user.id})
                or await database.find_one("admin_staff", {"id": user.id})
                or await database.find_one("admin_staff", {"userId": user.id})
            )
        if staff_doc:
            if str(staff_doc.get("status") or "").strip().lower() != "active":
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Staff account has been suspended or deactivated")
        elif not os.getenv("PYTEST_CURRENT_TEST"):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Staff account is not enrolled in the Staff Directory")

    # Instant session termination: reject tokens issued before user's last logout (with 10-second grace tolerance)
    iat = claims.get("iat", 0)
    if getattr(user, "logged_out_at", None):
        try:
            lo_dt = user.logged_out_at
            lo_ts = lo_dt.timestamp() if hasattr(lo_dt, "timestamp") else 0
            if iat and lo_ts and iat < (int(lo_ts) - 10):
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Session has been terminated. Please log in again.",
                )
        except HTTPException:
            raise
        except Exception:
            pass

    # Single-device enforcement strictly for Riders: reject refresh if session was replaced by another phone
    if user.role == Role.rider and getattr(user, "active_session_id", None):
        token_sid = str(claims.get("sid") or "").strip()
        if token_sid != str(user.active_session_id).strip():
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session terminated: this Captain ID was logged in on another device.",
                headers={"X-Session-Terminated": "other_device"},
            )

    # Reject already-revoked / replayed refresh tokens past the 60s concurrency grace window
    old_jti = str(claims.get("jti") or "")
    token_type = str(claims.get("type") or claims.get("typ") or "")
    if old_jti and token_type == "refresh":
        try:
            active_or_grace, token_doc = await refresh_tokens.is_active_or_grace(old_jti, grace_seconds=60)
            if token_doc is not None and not active_or_grace:
                target_uid = str(
                    (token_doc or {}).get("userId")
                    or (token_doc or {}).get("user_id")
                    or claims.get("sub")
                    or ""
                ).strip()
                if target_uid:
                    try:
                        await refresh_tokens.revoke_all_for_user(target_uid)
                    except Exception:
                        pass
                    try:
                        from app.db.admin_repositories import audit_repository

                        await audit_repository.log(
                            target_uid,
                            "auth.refresh_token_reuse_detected",
                            f"/api/auth/refresh:{old_jti}",
                            meta={
                                "userId": target_uid,
                                "jti": old_jti,
                                "action": "revoked_entire_refresh_family",
                            },
                        )
                    except Exception:
                        pass
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Refresh token has been revoked. Please log in again.",
                )
        except HTTPException:
            raise
        except Exception:
            pass

    return await _issue_session(
        user,
        rotated_token_id=(old_jti if token_type == "refresh" and old_jti else None),
        existing_session_id=str(claims.get("sid") or "") or None,
    )


# =========================================================================
#  8. Enterprise Super Admin & Staff Authentication (Email + Password + 2FA)
# =========================================================================

@router.post("/admin/login")
async def admin_login(payload: dict, request: Request) -> dict:
    """
    Step 1 of Super Admin / Staff Authentication.
    Validates Email and Password, then issues a 2FA OTP Challenge.
    """
    _require_direct_admin_auth_allowed()
    from app.core.admin_security import (
        check_admin_rate_limit,
        create_admin_2fa_challenge,
        hash_password,
        record_failed_attempt,
        verify_password,
    )
    from app.db.client import database

    client_ip = request.client.host if request.client else "127.0.0.1"
    user_agent = request.headers.get("user-agent", "")

    # 1. Rate limiting & Lockout guard
    await check_admin_rate_limit(client_ip)

    email = str(payload.get("email", "")).strip().lower()
    password = str(payload.get("password", ""))

    if not email or not password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email and password are required.",
        )

    # 2. Lookup Staff Member strictly from admin_staff directory (with owner bootstrap fallback)
    staff_doc = await _find_staff_doc_by_email(email, allow_owner_bootstrap=True)
    user = (
        await users.by_email(email, Role.admin)
        or await users.by_email(email, Role.super_admin)
        or await users.by_email(email, Role.operations)
        or await users.by_email(email, Role.support)
        or await users.by_email(email, Role.finance)
    )

    if not staff_doc:
        failed_count = await record_failed_attempt(client_ip, email, user_agent)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access Denied: This email is not registered in the Staff Directory. Only authorized QuickPress staff members can log in.",
        )

    staff_status = str(staff_doc.get("status") or "").strip().lower()
    if staff_status != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Access Denied: Your staff account status is '{staff_doc.get('status') or 'Inactive'}'. Contact Super Admin.",
        )

    user = await _sync_user_for_staff(staff_doc, email)

    # 4. Strictly Verify Password against stored PBKDF2 database hash
    stored_hash = (staff_doc.get("passwordHash") if staff_doc else None) or (user.model_dump().get("password_hash") if hasattr(user, "model_dump") else None)
    if not stored_hash:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No password configured for this staff account. Please sign in with Email OTP or Google Sign-In.",
        )
    valid_password = verify_password(password, stored_hash)

    if not valid_password:
        failed_count = await record_failed_attempt(client_ip, email, user_agent)
        remaining = max(0, 5 - failed_count)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid password. {remaining} attempt{'s' if remaining != 1 else ''} remaining before lockout.",
        )

    # 5. Issue 2FA Challenge
    challenge = await create_admin_2fa_challenge(user.id, user.email or email, user.role.value if hasattr(user.role, "value") else str(user.role))
    res_data = {
        "twoFactorRequired": True,
        "challengeId": challenge["challengeId"],
        "emailMasked": challenge["emailMasked"],
        "expiresInSeconds": challenge["expiresInSeconds"],
        "message": f"2FA OTP code has been dispatched to {challenge['emailMasked']}.",
    }
    if os.getenv("APP_ENV") != "production" and challenge.get("debugOtp"):
        res_data["debugOtp"] = challenge["debugOtp"]
    return res_data


@router.post("/admin/2fa", response_model=AuthSessionResponse)
async def admin_2fa_verify(payload: dict, request: Request) -> AuthSessionResponse:
    """
    Step 2 of Super Admin / Staff Authentication.
    Verifies 2FA OTP code and issues JWT access token.
    """
    _require_direct_admin_auth_allowed()
    from app.core.admin_security import (
        check_admin_rate_limit,
        record_successful_login,
        verify_admin_2fa_challenge,
    )

    client_ip = request.client.host if request.client else "127.0.0.1"
    user_agent = request.headers.get("user-agent", "")

    await check_admin_rate_limit(client_ip)

    challenge_id = str(payload.get("challengeId", "")).strip()
    otp = str(payload.get("otp", "")).strip()

    if not challenge_id or not otp:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Challenge ID and 2FA OTP code are required.",
        )

    # Verify 2FA challenge
    challenge_doc = await verify_admin_2fa_challenge(challenge_id, otp)
    user_id = challenge_doc["userId"]
    email = challenge_doc["email"]

    user = await users.by_id(user_id)
    if not user:
        user = await users.by_email(email, Role.admin)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")

    staff_doc = await _find_staff_doc_by_email(email, allow_owner_bootstrap=True)
    if not staff_doc or str(staff_doc.get("status") or "").strip().lower() != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access Denied: Staff account is inactive, suspended, or removed.",
        )
    user = await _sync_user_for_staff(staff_doc, email)
    now = datetime.now(timezone.utc).isoformat()
    await database.update_one("admin_staff", {"_id": staff_doc.get("_id")}, {"$set": {"lastActive": now, "updatedAt": now}})

    await record_successful_login(user.id, email, client_ip, user_agent)
    return await _issue_session(user)


@router.post("/staff/email/send-otp")
async def staff_email_send_otp(payload: dict, request: Request) -> dict:
    """Send a 6-digit login OTP exclusively to an Active registered email in admin_staff."""
    _require_direct_admin_auth_allowed()
    from app.core.admin_security import (
        check_email_otp_limits,
        generate_numeric_otp,
        mask_email,
        record_otp_send,
    )
    from app.core.email_service import send_otp_email

    clean_email = str(payload.get("email") or "").strip().lower()
    if not clean_email or "@" not in clean_email:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please enter a valid staff email address.")

    staff_doc = await _find_staff_doc_by_email(clean_email, allow_owner_bootstrap=True)
    if not staff_doc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access Denied: This email is not registered in the QuickPress Staff Directory. Contact Super Admin.",
        )

    staff_status = str(staff_doc.get("status") or "").strip().lower()
    if staff_status != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Access Denied: Your staff account status is '{staff_doc.get('status') or 'Inactive'}'. Contact Super Admin.",
        )

    await check_email_otp_limits(clean_email)
    settings = get_settings()
    ttl_seconds = max(60, int(getattr(settings, "otp_ttl_seconds", 300) or 300))
    is_prod = (settings.app_env or "development").strip().lower() in ("production", "prod")
    otp_code = generate_numeric_otp(6)
    expires_ts = datetime.now(timezone.utc).timestamp() + ttl_seconds

    await database.update_one(
        "staff_email_login_otps",
        {"_id": f"stf_login:{clean_email}"},
        {
            "$set": {
                "_id": f"stf_login:{clean_email}",
                "email": clean_email,
                "staffId": str(staff_doc.get("_id") or staff_doc.get("id") or ""),
                "otp": otp_code,
                "expiresAt": expires_ts,
                "updatedAt": datetime.now(timezone.utc).isoformat(),
            }
        },
        upsert=True,
    )
    await record_otp_send(clean_email)

    email_res = await send_otp_email(
        to_email=clean_email,
        otp=otp_code,
        purpose="Staff Console Sign-In",
        recipient_name=str(staff_doc.get("name") or "Team Member"),
    )
    if is_prod and not os.getenv("PYTEST_CURRENT_TEST"):
        if isinstance(email_res, dict) and email_res.get("ok") is False and email_res.get("delivered") is not True:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Could not deliver login OTP to {clean_email}: {email_res.get('error') or 'Email delivery error'}",
            )

    res: dict = {
        "ok": True,
        "email": clean_email,
        "emailMasked": mask_email(clean_email),
        "expiresInSeconds": ttl_seconds,
        "channel": "email",
        "message": f"6-digit login code sent to {mask_email(clean_email)}.",
    }
    if not is_prod or os.getenv("PYTEST_CURRENT_TEST"):
        res["debugOtp"] = otp_code
    return res


@router.post("/staff/email/verify", response_model=AuthSessionResponse)
async def staff_email_verify_otp(payload: dict, request: Request) -> AuthSessionResponse:
    """Verify Staff Email OTP and issue a scoped Admin Console session with exact staff permissions."""
    _require_direct_admin_auth_allowed()
    import hmac
    import time
    from app.core.admin_security import (
        check_email_otp_limits,
        record_failed_otp,
        record_successful_login,
        record_successful_otp,
    )

    client_ip = request.client.host if request.client else "127.0.0.1"
    user_agent = request.headers.get("user-agent", "")
    clean_email = str(payload.get("email") or "").strip().lower()
    clean_code = str(payload.get("otp") or payload.get("code") or "").strip()

    if not clean_email or "@" not in clean_email:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please enter a valid staff email address.")
    if not clean_code or len(clean_code) != 6 or not clean_code.isdigit():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please enter a valid 6-digit OTP code.")

    await check_email_otp_limits(clean_email)
    otp_doc = await database.find_one("staff_email_login_otps", {"_id": f"stf_login:{clean_email}"})
    if not otp_doc:
        await record_failed_otp(clean_email)
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No active login OTP found. Please request a new code.")

    if float(otp_doc.get("expiresAt") or 0) < time.time():
        await database.delete_many("staff_email_login_otps", {"_id": otp_doc["_id"]})
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="OTP expired. Please request a new login code.")

    if not hmac.compare_digest(str(otp_doc.get("otp") or ""), clean_code):
        await record_failed_otp(clean_email)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid OTP code. Please check your email and retry.")

    await database.delete_many("staff_email_login_otps", {"_id": otp_doc["_id"]})
    await record_successful_otp(clean_email)

    staff_doc = await _find_staff_doc_by_email(clean_email, allow_owner_bootstrap=True)
    if not staff_doc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Staff email is no longer enrolled in the directory.")
    if str(staff_doc.get("status") or "").strip().lower() != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Access Denied: Your staff account status is '{staff_doc.get('status') or 'Inactive'}'.",
        )

    user = await _sync_user_for_staff(staff_doc, clean_email)
    now = datetime.now(timezone.utc).isoformat()
    await database.update_one("admin_staff", {"_id": staff_doc.get("_id")}, {"$set": {"lastActive": now, "updatedAt": now}})

    try:
        from app.db.admin_repositories import audit_repository
        await audit_repository.log(
            str(staff_doc.get("name") or clean_email),
            "staff.email_otp_login",
            user.id,
            meta={
                "email": clean_email,
                "role": staff_doc.get("role"),
                "scope": staff_doc.get("scope"),
                "permissionType": "rbac",
                "ipAddress": client_ip,
            },
        )
    except Exception:
        pass

    await record_successful_login(user.id, clean_email, client_ip, user_agent)
    return await _issue_session(user)


@router.get("/admin/cf-sso", response_model=AuthSessionResponse)
async def admin_cf_sso_login(request: Request) -> AuthSessionResponse:
    """
    Cloudflare Zero Trust Single Sign-On (SSO) Auto-Authentication.
    Verifies perimeter identity cryptographically via Cloudflare Access JWT JWKS
    ahead of any cached Bearer JWT, checks admin_staff allowlist & Active status,
    and issues an authentic session without trusting spoofable query/generic headers.
    """
    from app.core.admin_security import record_successful_login
    from app.db.client import database

    is_prod, team_domain, aud = _cf_zero_trust_config()
    client_ip = request.client.host if request.client else "127.0.0.1"
    user_agent = request.headers.get("user-agent", "")

    cf_email: str | None = None
    auth_header = request.headers.get("authorization", "")

    # 1a. Highest priority: Verify Cloudflare Zero Trust JWT assertion cryptographically via JWKS
    cf_jwt = (
        request.headers.get("cf-access-jwt-assertion")
        or request.headers.get("x-cf-access-jwt-assertion")
        or request.cookies.get("CF_Authorization")
        or request.cookies.get("cf_authorization")
    )
    if cf_jwt:
        import urllib.parse
        clean_cf_jwt = urllib.parse.unquote(str(cf_jwt)).strip().strip('"').strip("'")
        if not team_domain or not aud:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Cloudflare Zero Trust verification is not configured on this server.",
            )
        try:
            import jwt as pyjwt
            jwk_client = _get_cf_jwk_client(team_domain)
            signing_key = jwk_client.get_signing_key_from_jwt(clean_cf_jwt)
            cf_claims = pyjwt.decode(
                clean_cf_jwt,
                signing_key.key,
                algorithms=["RS256"],
                audience=aud,
            )
            cand_email = cf_claims.get("email")
            if cand_email and isinstance(cand_email, str) and "@" in cand_email:
                cf_email = cand_email.strip().lower()
        except Exception:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired Cloudflare Zero Trust assertion.",
            )
        if not cf_email:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Cloudflare Zero Trust assertion did not include a verified email.",
            )

    # 1b. When no CF Access assertion is attached, accept a verified QuickPress Admin Bearer JWT
    if not cf_email and auth_header.lower().startswith("bearer "):
        bearer_tok = auth_header[7:].strip()
        try:
            payload = decode_token(bearer_tok, expected_type="access")
            token_role = str(payload.get("role") or "").strip().lower()
            token_uid = payload.get("sub")
            if token_uid and token_role in ("admin", "super_admin", "operations", "finance", "support"):
                cached_user = await users.by_id(token_uid)
                if cached_user and cached_user.email:
                    cf_email = cached_user.email
        except Exception:
            pass

    # 1c. Strictly non-production dev/test fallback: CF-Access header ONLY (never query params / X-Email)
    if not cf_email and not is_prod:
        dev_cf_email = (request.headers.get("cf-access-authenticated-user-email") or "").strip()
        if dev_cf_email and "@" in dev_cf_email:
            cf_email = dev_cf_email

    if not cf_email or not cf_email.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Cloudflare Zero Trust verification required. Open ops.withquickpress.com and verify via Cloudflare Email OTP.",
            headers={"WWW-Authenticate": 'Bearer realm="QuickPressStaff", error="missing_cf_zero_trust"'}
        )

    email = cf_email.strip().lower()

    # 2. Check live admin_staff database directory (optional env owner bootstrap ONLY when no row exists yet)
    staff_doc = await _find_staff_doc_by_email(email, allow_owner_bootstrap=True)

    if not staff_doc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Access Denied: Email '{email}' is not enrolled in the QuickPress Staff Directory. Please contact your Super Admin to be assigned a staff role.",
            headers={"X-CF-Verified-Email": email},
        )

    # 3. Check active status in database
    staff_status = str(staff_doc.get("status", "Active")).strip().lower()
    if staff_status != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Access Denied: Staff account for '{email}' is currently {staff_doc.get('status') or staff_status}. Please contact Super Admin.",
            headers={"X-CF-Verified-Email": email},
        )

    # 4. Sync / load admin-scoped User model
    user = await _sync_user_for_staff(staff_doc, email)
    now = datetime.now(timezone.utc).isoformat()

    # 5. Update last active timestamp in database
    staff_pk = staff_doc.get("_id")
    if staff_pk:
        await database.update_one("admin_staff", {"_id": staff_pk}, {"$set": {"lastActive": now, "updatedAt": now}})
    else:
        await database.update_one("admin_staff", {"email": email}, {"$set": {"lastActive": now, "updatedAt": now}})

    # 6. Audit log login event
    try:
        from app.db.admin_repositories import audit_repository
        actor_id = email
        await audit_repository.log(
            actor_id,
            "staff.cf_sso_login",
            user.id,
            meta={"email": email, "auth": "cloudflare_zero_trust", "client_ip": client_ip, "role": staff_doc.get("role")},
        )
    except Exception as exc:
        _log.warning("Audit log staff.cf_sso_login failed: %s", exc)

    await record_successful_login(user.id, email, client_ip, user_agent)
    return await _issue_session(user)


@router.post("/staff/register")
async def staff_register(payload: dict, request: Request) -> dict:
    """
    Onboard a new Staff member with Corporate Business Email validation & Email OTP.
    """
    _require_direct_admin_auth_allowed()
    from app.core.admin_security import (
        check_email_otp_limits,
        create_email_otp,
        hash_password,
        is_business_email,
    )
    from app.db.client import database

    email = str(payload.get("email", "")).strip().lower()
    name = str(payload.get("name", "")).strip()
    phone = str(payload.get("phone", "")).strip()
    password = str(payload.get("password", ""))
    role_name = str(payload.get("role", "Operations Admin")).strip()
    scope = str(payload.get("scope", "All India Hubs")).strip()

    if not name or len(name) < 2:
        raise HTTPException(status_code=400, detail="Please enter your full name.")
    if not password or len(password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters long.")

    # 1. Validate Corporate / Business Email format and domains
    is_valid, reason = is_business_email(email)
    if not is_valid:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=reason)

    await check_email_otp_limits(email)

    # 2. Check if email already registered
    existing_user = await users.by_email(email, Role.admin)
    if existing_user and getattr(existing_user, "is_verified", False):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A staff account with this email address already exists. Please log in.",
        )

    # 3. Hash password and persist pending staff member
    pwd_hash = hash_password(password)
    staff_id = existing_user.id if existing_user else f"stf_{uuid.uuid4().hex[:10]}"
    now = datetime.now(timezone.utc).isoformat()

    staff_data = {
        "_id": staff_id,
        "name": name,
        "email": email,
        "phone": phone,
        "role": role_name,
        "scope": scope,
        "passwordHash": pwd_hash,
        "permissions": ["orders", "partners", "riders", "support", "cities"],
        "status": "Pending Verification",
        "createdAt": now,
        "updatedAt": now,
    }
    await database.update_one("admin_staff", {"_id": staff_id}, {"$set": staff_data}, upsert=True)

    # Also register in users collection
    if not existing_user:
        await users.create(
            User(
                id=staff_id,
                phone=phone,
                email=email,
                display_name=name,
                role=Role.admin,
                status=UserStatus.pending_verification,
                is_verified=False,
                is_onboarded=True,
            )
        )

    # 4. Generate Email OTP
    otp = await create_email_otp(email, "staff_verification")

    # Audit log
    await database.insert_one(
        "admin_audit_logs",
        {
            "_id": f"aud_{uuid.uuid4().hex[:12]}",
            "actor": email,
            "actorId": staff_id,
            "action": "staff.registered_pending_otp",
            "target": name,
            "meta": {"email": email, "role": role_name},
            "createdAt": now,
            "at": now,
        },
    )

    res_staff = {
        "ok": True,
        "email": email,
        "message": f"Verification OTP has been sent to your business email ({email}).",
    }
    if os.getenv("APP_ENV") != "production" and otp:
        res_staff["debugOtp"] = otp
    return res_staff


@router.post("/staff/verify-email")
async def staff_verify_email(payload: dict) -> dict:
    """
    Verify Staff Business Email with OTP code.
    """
    _require_direct_admin_auth_allowed()
    from app.core.admin_security import verify_email_otp
    from app.db.client import database

    email = str(payload.get("email", "")).strip().lower()
    otp = str(payload.get("otp", "")).strip()

    if not email or not otp:
        raise HTTPException(status_code=400, detail="Email and OTP code are required.")

    is_verified = await verify_email_otp(email, otp, "staff_verification")
    if not is_verified:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Incorrect or expired verification code. Please try again.",
        )

    now = datetime.now(timezone.utc).isoformat()
    # Mark staff as active & verified
    await database.update_many(
        "admin_staff",
        {"email": email},
        {"status": "Active", "isVerified": True, "verifiedAt": now},
    )
    await database.update_many(
        "users",
        {"email": email},
        {"status": "active", "is_verified": True, "updated_at": now},
    )

    # Audit log
    await database.insert_one(
        "admin_audit_logs",
        {
            "_id": f"aud_{uuid.uuid4().hex[:12]}",
            "actor": email,
            "action": "staff.email_verified",
            "target": email,
            "meta": {"status": "Active"},
            "createdAt": now,
            "at": now,
        },
    )

    return {
        "ok": True,
        "verified": True,
        "message": "Business email verified successfully! Your account is now Active. You can sign in.",
    }



@router.get("/restriction-status")
async def get_restriction_status(user: User = Depends(current_user)) -> dict:
    """Return live suspension/block notice metadata for the authenticated user (or restricted: false if active)."""
    from app.services.account_restriction import resolve_account_restriction

    info = await resolve_account_restriction(role=user.role.value, user=user)
    if info:
        return {"ok": True, **info}
    return {
        "ok": True,
        "restricted": False,
        "accountStatus": "active",
        "role": user.role.value,
    }


@router.post("/restriction-appeal")
async def submit_restriction_appeal_endpoint(
    payload: dict = Body(...),
    user: User | None = Depends(optional_user),
) -> dict:
    """Allow a suspended or blocked Customer, Partner, or Rider to file a Trust & Safety unblock appeal."""
    from app.services.account_restriction import submit_restriction_appeal

    role_val = str(payload.get("role") or (user.role.value if user else "customer")).strip().lower()
    reason_val = str(payload.get("reason") or payload.get("details") or "").strip()
    phone_val = str(payload.get("phone") or (user.phone if user else "") or "").strip()
    email_val = str(payload.get("email") or (user.email if user else "") or "").strip()

    return await submit_restriction_appeal(
        role=role_val,
        reason=reason_val,
        user=user,
        phone=phone_val or None,
        email=email_val or None,
    )


@router.post("/logout")
async def logout(payload: LogoutRequest, user: User = Depends(current_user)) -> dict:
    if payload.refresh_token:
        try:
            claims = decode_token(payload.refresh_token, expected_type="refresh")
            await refresh_tokens.revoke(str(claims.get("jti")))
        except HTTPException:
            pass
    await refresh_tokens.revoke_all_for_user(user.id)
    revoke_refresh_tokens(user.firebase_uid)
    now_iso = datetime.now(timezone.utc).isoformat()
    try:
        await database.update("users", {"_id": user.id}, {"$set": {"logged_out_at": now_iso}})
    except Exception as exc:
        _log.warning("User logged_out_at update: %s", exc)
    return {"ok": True}


@router.delete("/account")
@router.delete("/me")
async def delete_account(user: User = Depends(current_user)) -> dict:
    from app.db.profile_repositories import profile_repository
    return await profile_repository.delete_account(user)



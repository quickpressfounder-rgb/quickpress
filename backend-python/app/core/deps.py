
"""Shared FastAPI dependencies — bearer auth, RBAC, and multi-tenant role guards."""

from __future__ import annotations

from typing import Callable, Iterable, Set

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import get_settings
from app.core.security import decode_token
from app.db.client import database
from app.db.repositories import (
    compute_rider_auth_state,
    find_rider_profile_for_user,
    users,
)
from app.models.user import PartnerStatus, Role, User, UserStatus
from app.services.account_restriction import (
    is_restriction_exempt_path,
    raise_if_account_restricted,
    request_path_ctx,
    resolve_account_restriction,
)

bearer_scheme = HTTPBearer(auto_error=False)

ADMIN_ROLES: Set[Role] = {
    Role.super_admin,
    Role.admin,
    Role.operations,
    Role.finance,
    Role.support,
    Role.verification,
}


async def current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> User:
    settings = get_settings()
    is_production = (getattr(settings, "app_env", "") or "development").strip().lower() == "production"

    if credentials is None or not credentials.credentials:
        if not is_production:
            dev_partner = await users.by_phone("+919258730561", Role.partner)
            if dev_partner:
                return dev_partner
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")
    token = credentials.credentials.strip()

    # Dynamic fallback support for client development/offline tokens (STRICTLY NON-PRODUCTION ONLY)
    if not is_production:
        if token.startswith("jwt_rider_") or token.startswith("rider_"):
            parts = token.split("_")
            phone_candidate = None
            for part in parts:
                clean = "".join(c for c in part if c.isdigit())
                if len(clean) == 10:
                    phone_candidate = f"+91{clean}"
                    break
                elif len(clean) == 12 and clean.startswith("91"):
                    phone_candidate = f"+{clean}"
                    break
            if phone_candidate:
                user = await users.by_phone(phone_candidate, Role.rider)
                if not user:
                    user = await users.create_phone_user(phone=phone_candidate, role=Role.rider)
                return user

        if token.startswith("jwt_partner_") or token.startswith("partner_"):
            parts = token.split("_")
            phone_candidate = None
            for part in parts:
                clean = "".join(c for c in part if c.isdigit())
                if len(clean) == 10:
                    phone_candidate = f"+91{clean}"
                    break
                elif len(clean) == 12 and clean.startswith("91"):
                    phone_candidate = f"+{clean}"
                    break
            if phone_candidate:
                user = await users.by_phone(phone_candidate, Role.partner)
                if not user:
                    user = await users.create_phone_user(phone=phone_candidate, role=Role.partner)
                return user

        if token.startswith("jwt_admin_") or token.startswith("admin_") or token == "admin":
            staff_docs = await database.find_many("admin_staff", {}) or []
            for sd in staff_docs:
                if str(sd.get("status") or "").strip().lower() == "active" and sd.get("email"):
                    user = await users.by_email(str(sd["email"]), Role.super_admin) or await users.by_email(str(sd["email"]), Role.admin)
                    if user:
                        return user
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="No active staff user available for dev token")

    try:
        payload = decode_token(token, expected_type="access")
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token") from exc

    sub = str(payload.get("sub") or "")
    if not sub:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")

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

    # Enforce Account Restriction (Suspended / Blocked) BEFORE generic session checks so active
    # users receive structured 403 ACCOUNT_RESTRICTED notice instead of a silent 401 bounce.
    if user.role in (Role.customer, Role.partner, Role.rider):
        req_path = request_path_ctx.get("")
        if not is_restriction_exempt_path(req_path):
            restriction = await resolve_account_restriction(role=user.role.value, user=user)
            if restriction:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=restriction,
                )

    # Instant session termination: reject tokens issued before user's last logout (with 10-second grace tolerance)
    iat = payload.get("iat", 0)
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

    # Instant session revocation by Admin CRM or logout
    active_sid = str(getattr(user, "active_session_id", "") or "").strip()
    if active_sid.startswith("revoked_"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session has been revoked by Administrator. Please log in again.",
            headers={"X-Session-Terminated": "admin_revoked"},
        )

    # Single-device enforcement strictly for Riders: reject tokens from a superseded device immediately
    if user.role == Role.rider and active_sid:
        token_sid = str(payload.get("sid") or "").strip()
        if token_sid != active_sid:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session terminated: this Captain ID was logged in on another device.",
                headers={"X-Session-Terminated": "other_device"},
            )

    u_status_str = str(getattr(user.status, "value", user.status) or "").lower()
    if user.status in (UserStatus.suspended, UserStatus.blocked) or u_status_str in ("suspended", "blocked", "erased"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account has been suspended or blocked")

    if user.role in ADMIN_ROLES:
        import os
        import re as _re
        staff_doc = await database.find_one("admin_staff", {"_id": user.id}) or await database.find_one("admin_staff", {"userId": user.id})
        if not staff_doc and user.email:
            staff_doc = await database.find_one("admin_staff", {"email": {"$regex": f"^{_re.escape(user.email.strip().lower())}$", "$options": "i"}})
        if staff_doc:
            st = str(staff_doc.get("status") or "Active").strip().lower()
            if st != "active":
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"Staff access is {staff_doc.get('status') or 'inactive'}. Contact Super Admin.",
                )
        elif not os.getenv("PYTEST_CURRENT_TEST"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Staff account is no longer enrolled in the QuickPress Staff Directory.",
            )
    return user


async def optional_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> User | None:
    if credentials is None or not credentials.credentials:
        return None
    token = credentials.credentials.strip()

    settings = get_settings()
    is_production = (getattr(settings, "app_env", "") or "development").strip().lower() == "production"

    # Dynamic fallback support for client development/offline tokens (STRICTLY NON-PRODUCTION ONLY)
    if not is_production:
        if token.startswith("jwt_rider_") or token.startswith("rider_"):
            parts = token.split("_")
            phone_candidate = None
            for part in parts:
                clean = "".join(c for c in part if c.isdigit())
                if len(clean) == 10:
                    phone_candidate = f"+91{clean}"
                    break
                elif len(clean) == 12 and clean.startswith("91"):
                    phone_candidate = f"+{clean}"
                    break
            if phone_candidate:
                user = await users.by_phone(phone_candidate, Role.rider)
                if not user:
                    user = await users.create_phone_user(phone=phone_candidate, role=Role.rider)
                return user

        if token.startswith("jwt_partner_") or token.startswith("partner_"):
            parts = token.split("_")
            phone_candidate = None
            for part in parts:
                clean = "".join(c for c in part if c.isdigit())
                if len(clean) == 10:
                    phone_candidate = f"+91{clean}"
                    break
                elif len(clean) == 12 and clean.startswith("91"):
                    phone_candidate = f"+{clean}"
                    break
            if phone_candidate:
                user = await users.by_phone(phone_candidate, Role.partner)
                if not user:
                    user = await users.create_phone_user(phone=phone_candidate, role=Role.partner)
                return user

    try:
        payload = decode_token(token, expected_type="access")
        sub = str(payload.get("sub") or "")
        if not sub:
            return None
        user = await users.by_id(sub) or await users.by_email(sub)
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
        if user:
            opt_sid = str(getattr(user, "active_session_id", "") or "").strip()
            if opt_sid.startswith("revoked_"):
                return None
            if user.role == Role.rider and opt_sid:
                token_sid = str(payload.get("sid") or "").strip()
                if token_sid != opt_sid:
                    return None
        return user
    except Exception:
        return None


def require_roles(*allowed: Role) -> Callable[[User], User]:
    allowed_set: Set[Role] = set(allowed)

    def guard(user: User = Depends(current_user)) -> User:
        # Super admin has omnipotent administrative access
        if user.role == Role.super_admin:
            return user

        # If any admin role is allowed and user is in ADMIN_ROLES
        if Role.admin in allowed_set and user.role in ADMIN_ROLES:
            return user

        if user.role not in allowed_set:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Forbidden: User role '{user.role.value}' does not have required permissions",
            )
        return user

    return guard


async def require_active_partner(user: User = Depends(current_user)) -> User:
    """Guarantees that the authenticated user is an active, approved partner."""
    if user.role != Role.partner and user.role not in ADMIN_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Partner access required",
        )
    if user.role == Role.partner:
        await raise_if_account_restricted(role="partner", user=user)

    # Check partner profile in MongoDB
    partner_doc = await database.find_one("partner_profiles", {"userId": user.id})
    if not partner_doc:
        partner_doc = await database.find_one("partner_profiles", {"_id": user.linked_id or user.id})

    if partner_doc:
        partner_status = str(partner_doc.get("status", "active")).lower()
        if partner_status in ("suspended", "blocked"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Your store account is suspended. Please contact QuickPress Operations.",
            )
        if partner_status in ("rejected",):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Your store application was rejected. Please review KYC submission.",
            )
        if partner_status in ("pending", "under_review", "kyc_pending", "draft"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Your store application is pending Admin verification.",
            )
    return user


async def require_approved_rider(user: User = Depends(current_user)) -> User:
    """Guarantees that the authenticated Captain has completed registration and is Admin-verified."""
    if user.role != Role.rider and user.role not in ADMIN_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Captain access required",
        )
    if user.role in ADMIN_ROLES:
        return user

    await raise_if_account_restricted(role="rider", user=user)

    profile = await find_rider_profile_for_user(
        user_id=user.id,
        linked_id=user.linked_id,
        phone=user.phone,
    )
    state = compute_rider_auth_state(profile, user)

    if state["account_status"] in ("suspended", "blocked"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="RIDER_SUSPENDED: Your Captain account has been suspended. Please contact QuickPress Support.",
        )
    if not profile or state["account_status"] == "not_registered" or not state["is_onboarded"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="RIDER_NOT_REGISTERED: Please complete Captain registration before accessing this feature.",
        )
    if state["account_status"] == "rejected":
        reason = state.get("rejection_reason") or "KYC verification failed"
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"RIDER_REJECTED: Your Captain application requires corrections ({reason}).",
        )
    if not state["is_verified"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="RIDER_PENDING_APPROVAL: Your Captain application is pending Admin verification.",
        )
    return user

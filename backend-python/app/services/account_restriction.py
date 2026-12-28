"""Centralized Account Restriction (Suspended / Blocked) Enforcement & Notice Resolver.

Ensures that whenever Admin suspends or blocks a Customer, Partner, or Rider:
1. All login flows (Phone OTP send/verify, Email OTP send/verify, Google/Apple Social Login)
   and session refresh / `/api/auth/me` / operational APIs immediately block access until
   Admin explicitly unsuspends or unblocks the account.
2. Rejected requests return HTTP 403 with a structured `ACCOUNT_RESTRICTED` detail payload
   carrying `accountStatus` (`suspended` | `blocked`), `reason`, `restrictedAt`,
   `appealStatus`, and dynamic QuickPress Help Desk channels (`supportPhone`, `supportEmail`,
   `supportWhatsapp`) so all three apps render an authoritative Notice Page with Help + Logout.
"""

from __future__ import annotations

import logging
import re
from contextvars import ContextVar
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Sequence
from urllib.parse import quote_plus

from fastapi import HTTPException, status

from app.config import get_settings
from app.db.client import database

logger = logging.getLogger(__name__)

# Populated per HTTP request by ASGI middleware in main.py
request_path_ctx: ContextVar[str] = ContextVar("qp_request_path", default="")

SUSPENDED_STATUSES = {
    "suspended",
    "temporarily_suspended",
    "deactivated",
    "inactive",
    "disabled",
}
BLOCKED_STATUSES = {
    "blocked",
    "permanently_blocked",
    "banned",
    "removed",
}
RESTRICTED_STATUSES = SUSPENDED_STATUSES | BLOCKED_STATUSES

RESTRICTION_EXEMPT_PATHS = {
    "/api/auth/logout",
    "/api/auth/restriction-status",
    "/api/auth/restriction-appeal",
    "/api/partner/appeal",
    "/api/rider/appeal",
    "/partner/appeal",
    "/rider/appeal",
    "/api/public/support-contact",
}


def is_restriction_exempt_path(path: Optional[str]) -> bool:
    clean = str(path or "").rstrip("/") or "/"
    return clean in RESTRICTION_EXEMPT_PATHS


def classify_restriction_status(
    raw_status: Any,
    *,
    is_blocked: Optional[bool] = None,
    is_suspended: Optional[bool] = None,
) -> Optional[str]:
    if is_blocked is True:
        return "blocked"
    if is_suspended is True:
        return "suspended"
    st = str(raw_status or "").strip().lower()
    if st in BLOCKED_STATUSES:
        return "blocked"
    if st in SUSPENDED_STATUSES:
        return "suspended"
    return None


def _phone_variants(raw_phone: Optional[str]) -> List[str]:
    raw = str(raw_phone or "").strip()
    if not raw:
        return []
    digits = "".join(c for c in raw if c.isdigit())
    variants: List[str] = []
    for cand in (raw, digits):
        if cand and cand not in variants:
            variants.append(cand)
    if len(digits) == 10:
        for cand in (f"+91{digits}", f"91{digits}"):
            if cand not in variants:
                variants.append(cand)
    elif len(digits) == 12 and digits.startswith("91"):
        last10 = digits[2:]
        for cand in (last10, f"+{digits}", f"+91{last10}"):
            if cand not in variants:
                variants.append(cand)
    elif len(digits) > 10:
        last10 = digits[-10:]
        for cand in (last10, f"+91{last10}", f"+{digits}"):
            if cand not in variants:
                variants.append(cand)
    return variants


def _clean_email(raw_email: Optional[str]) -> str:
    return str(raw_email or "").strip().lower()


async def _resolve_support_channels() -> Dict[str, str]:
    settings = get_settings()
    phone = (settings.support_phone or settings.support_whatsapp or "").strip()
    email = (settings.notification_email or settings.smtp_user or "").strip()
    try:
        comp = await database.find_one("admin_settings", {"_id": "companyProfile"}) or {}
        plat = await database.find_one("admin_settings", {"_id": "platform"}) or {}
        phone = str(
            comp.get("supportPhone")
            or plat.get("supportPhone")
            or phone
            or "+91 9258730561"
        ).strip()
        email = str(
            comp.get("supportEmail")
            or plat.get("supportEmail")
            or email
            or "official.quickpress@gmail.com"
        ).strip()
    except Exception:
        phone = phone or "+91 9258730561"
        email = email or "official.quickpress@gmail.com"

    wa_digits = "".join(c for c in phone if c.isdigit())
    if len(wa_digits) == 10:
        wa_digits = f"91{wa_digits}"
    whatsapp_url = f"https://wa.me/{wa_digits}" if wa_digits else "https://wa.me/919258730561"
    return {
        "supportPhone": phone,
        "supportEmail": email,
        "supportWhatsapp": whatsapp_url,
    }


def _extract_reason(doc: Dict[str, Any], restr_status: str) -> str:
    for field in (
        "blockReason",
        "suspensionReason",
        "statusReason",
        "kycReason",
        "rejectionReason",
        "reason",
    ):
        val = str(doc.get(field) or "").strip()
        if val:
            return val
    if restr_status == "blocked":
        return "Your QuickPress account has been permanently blocked by Trust & Safety for policy violations."
    return "Your QuickPress account has been temporarily suspended pending verification/review by Trust & Safety."


def _extract_timestamp(doc: Dict[str, Any], restr_status: str) -> str:
    fields = (
        ("blockedAt", "statusUpdatedAt", "updatedAt", "updated_at")
        if restr_status == "blocked"
        else ("suspendedAt", "statusUpdatedAt", "updatedAt", "updated_at")
    )
    for f in fields:
        val = str(doc.get(f) or "").strip()
        if val:
            return val
    return ""


async def _find_matching_docs(
    collection: str,
    *,
    id_fields: Sequence[str],
    ids: List[str],
    phone_vars: List[str],
    email_lower: str,
    role_filter: Optional[str] = None,
) -> List[Dict[str, Any]]:
    or_branches: List[Dict[str, Any]] = []
    clean_ids = [i for i in ids if i]
    if clean_ids:
        for f in id_fields:
            or_branches.append({f: {"$in": clean_ids}})
    if phone_vars:
        or_branches.append({"phone": {"$in": phone_vars}})
        or_branches.append({"contactPhone": {"$in": phone_vars}})
    if email_lower:
        email_regex = f"^{re.escape(email_lower)}$"
        or_branches.append({"email": email_lower})
        or_branches.append({"email": {"$regex": email_regex, "$options": "i"}})
        or_branches.append({"contactEmail": {"$regex": email_regex, "$options": "i"}})
    if not or_branches:
        return []
    query: Dict[str, Any] = {"$or": or_branches}
    if role_filter:
        query = {"$and": [{"role": role_filter}, query]}
    try:
        return await database.find_many(collection, query)
    except Exception as exc:
        logger.debug("Restriction lookup failed on %s: %s", collection, exc)
        return []


def _normalize_role(raw_role: Optional[Any]) -> str:
    if raw_role is None:
        return "customer"
    val = raw_role.value if hasattr(raw_role, "value") else str(raw_role)
    return val.strip().lower() or "customer"


async def resolve_account_restriction(
    *,
    role: Optional[Any] = None,
    user: Optional[Any] = None,
    user_id: Optional[str] = None,
    phone: Optional[str] = None,
    email: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """Inspect user & role profile collections and return structured restriction notice if restricted."""
    norm_role = _normalize_role(getattr(user, "role", None) if user is not None else role)
    if norm_role not in ("customer", "partner", "rider"):
        # Staff / admin accounts are checked separately inside auth staff endpoints
        if user is None:
            return None

    ids: List[str] = []
    if user_id and str(user_id).strip():
        ids.append(str(user_id).strip())
    if user is not None:
        if isinstance(user, dict):
            u_id = str(user.get("id") or user.get("_id") or "").strip()
            l_id = str(user.get("linked_id") or user.get("linkedId") or "").strip()
            u_phone = user.get("phone")
            u_email = user.get("email")
        else:
            u_id = str(getattr(user, "id", "") or "").strip()
            l_id = str(getattr(user, "linked_id", "") or "").strip()
            u_phone = getattr(user, "phone", None)
            u_email = getattr(user, "email", None)
        if u_id and u_id not in ids:
            ids.append(u_id)
        if l_id and l_id not in ids:
            ids.append(l_id)
        phone = phone or u_phone
        email = email or u_email

    phone_vars = _phone_variants(phone)
    email_lower = _clean_email(email)

    candidate_docs: List[Dict[str, Any]] = []

    # 1. Inspect `users` collection for this role (or matching explicit user_id)
    user_docs = await _find_matching_docs(
        "users",
        id_fields=("_id", "id", "linked_id", "linked_partner_id"),
        ids=ids,
        phone_vars=phone_vars,
        email_lower=email_lower,
        role_filter=norm_role if norm_role in ("customer", "partner", "rider") else None,
    )
    candidate_docs.extend(user_docs)

    # Expand search IDs/phone/email from matched user docs so secondary profile lookup catches cross-linked docs
    for ud in user_docs:
        for cand_id in (ud.get("_id"), ud.get("id"), ud.get("linked_id"), ud.get("linked_partner_id")):
            cs = str(cand_id or "").strip()
            if cs and cs not in ids:
                ids.append(cs)
        for pv in _phone_variants(ud.get("phone")):
            if pv not in phone_vars:
                phone_vars.append(pv)
        if not email_lower and ud.get("email"):
            email_lower = _clean_email(ud.get("email"))

    # 2. Inspect role-specific profile collections
    if norm_role == "customer":
        cust_docs = await _find_matching_docs(
            "customers",
            id_fields=("_id", "id", "userId", "user_id"),
            ids=ids,
            phone_vars=phone_vars,
            email_lower=email_lower,
        )
        candidate_docs.extend(cust_docs)
    elif norm_role == "partner":
        for coll in ("partner_profiles", "partners", "admin_partners"):
            p_docs = await _find_matching_docs(
                coll,
                id_fields=("_id", "id", "partnerId", "partner_id", "userId", "user_id"),
                ids=ids,
                phone_vars=phone_vars,
                email_lower=email_lower,
            )
            candidate_docs.extend(p_docs)
    elif norm_role == "rider":
        for coll in ("rider_profiles", "riders", "admin_riders"):
            r_docs = await _find_matching_docs(
                coll,
                id_fields=("_id", "id", "riderId", "rider_id", "userId", "user_id"),
                ids=ids,
                phone_vars=phone_vars,
                email_lower=email_lower,
            )
            candidate_docs.extend(r_docs)

    # Also check in-memory User object passed directly (e.g. unit tests overriding current_user)
    if user is not None:
        if isinstance(user, dict):
            candidate_docs.append(user)
        else:
            raw_u_st = getattr(user.status, "value", user.status) if getattr(user, "status", None) else ""
            candidate_docs.append(
                {
                    "_id": getattr(user, "id", ""),
                    "status": raw_u_st,
                    "phone": getattr(user, "phone", ""),
                    "email": getattr(user, "email", ""),
                    "display_name": getattr(user, "display_name", ""),
                    "statusReason": getattr(user, "statusReason", None),
                    "suspensionReason": getattr(user, "suspensionReason", None),
                    "blockReason": getattr(user, "blockReason", None),
                }
            )

    restricted_matches: List[tuple[int, str, Dict[str, Any]]] = []
    for doc in candidate_docs:
        st = classify_restriction_status(
            doc.get("status"),
            is_blocked=doc.get("isBlocked") if isinstance(doc.get("isBlocked"), bool) else None,
            is_suspended=doc.get("isSuspended") if isinstance(doc.get("isSuspended"), bool) else None,
        )
        if not st:
            continue
        # Priority: blocked (2) > suspended (1), prefer profile docs containing specific reason fields
        has_reason = any(
            str(doc.get(k) or "").strip()
            for k in ("blockReason", "suspensionReason", "statusReason", "reason")
        )
        score = (20 if st == "blocked" else 10) + (5 if has_reason else 0)
        restricted_matches.append((score, st, doc))

    if not restricted_matches:
        return None

    restricted_matches.sort(key=lambda item: item[0], reverse=True)
    _, top_status, top_doc = restricted_matches[0]

    reason_text = ""
    restricted_at = ""
    appeal_status = "none"
    appeal_submitted_at = ""
    suspended_until = ""
    resolved_name = ""
    resolved_phone = str(phone or "")
    resolved_email = email_lower
    entity_id = ""
    resolved_uid = str(user_id or "")

    for _, _, doc in restricted_matches:
        if not reason_text:
            for field in ("blockReason", "suspensionReason", "statusReason", "reason", "kycReason", "rejectionReason"):
                val = str(doc.get(field) or "").strip()
                if val:
                    reason_text = val
                    break
        if not restricted_at:
            restricted_at = _extract_timestamp(doc, top_status)
        if appeal_status == "none" and doc.get("appealStatus"):
            appeal_status = str(doc.get("appealStatus") or "none").lower()
        if not appeal_submitted_at and doc.get("appealSubmittedAt"):
            appeal_submitted_at = str(doc.get("appealSubmittedAt") or "")
        if not suspended_until and doc.get("suspensionEndDate"):
            suspended_until = str(doc.get("suspensionEndDate") or "")
        if not resolved_name:
            resolved_name = str(
                doc.get("businessName")
                or doc.get("fullName")
                or doc.get("display_name")
                or doc.get("name")
                or ""
            ).strip()
        if not resolved_phone and doc.get("phone"):
            resolved_phone = str(doc.get("phone") or "").strip()
        if not resolved_email and doc.get("email"):
            resolved_email = _clean_email(doc.get("email"))
        if not entity_id:
            entity_id = str(
                doc.get("partnerId")
                or doc.get("riderId")
                or doc.get("_id")
                or doc.get("id")
                or ""
            ).strip()
        if not resolved_uid:
            resolved_uid = str(doc.get("userId") or doc.get("user_id") or "").strip()

    if not reason_text:
        reason_text = _extract_reason(top_doc, top_status)

    channels = await _resolve_support_channels()
    role_title = {
        "customer": "Customer Account",
        "partner": "Partner Store Account",
        "rider": "Delivery Captain Account",
    }.get(norm_role, "Account")

    action_word = "permanently blocked" if top_status == "blocked" else "temporarily suspended"
    message = (
        f"Your QuickPress {role_title} is {action_word}. "
        f"Reason: {reason_text} Please contact QuickPress Support until your account is reactivated."
    )

    pretext = quote_plus(
        f"Hello QuickPress Support, my {role_title} ({entity_id or resolved_phone or resolved_email}) "
        f"is {top_status}. Reason shown: {reason_text}. Please help review my account."
    )
    whatsapp_with_text = f"{channels['supportWhatsapp']}?text={pretext}"

    return {
        "code": "ACCOUNT_RESTRICTED",
        "restricted": True,
        "accountStatus": top_status,
        "role": norm_role,
        "entityId": entity_id or resolved_uid,
        "userId": resolved_uid,
        "name": resolved_name,
        "phone": resolved_phone,
        "email": resolved_email,
        "reason": reason_text,
        "restrictedAt": restricted_at,
        "suspendedUntil": suspended_until,
        "appealStatus": appeal_status,
        "appealSubmittedAt": appeal_submitted_at,
        "supportPhone": channels["supportPhone"],
        "supportEmail": channels["supportEmail"],
        "supportWhatsapp": whatsapp_with_text,
        "message": message,
    }


async def raise_if_account_restricted(
    *,
    role: Optional[Any] = None,
    user: Optional[Any] = None,
    user_id: Optional[str] = None,
    phone: Optional[str] = None,
    email: Optional[str] = None,
) -> None:
    info = await resolve_account_restriction(
        role=role,
        user=user,
        user_id=user_id,
        phone=phone,
        email=email,
    )
    if info:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=info,
        )


async def submit_restriction_appeal(
    *,
    role: str,
    reason: str,
    user: Optional[Any] = None,
    phone: Optional[str] = None,
    email: Optional[str] = None,
) -> Dict[str, Any]:
    """Allow a suspended/blocked user (with JWT or verified phone/email from login notice) to submit a support appeal."""
    info = await resolve_account_restriction(
        role=role,
        user=user,
        phone=phone,
        email=email,
    )
    if not info:
        raise HTTPException(status_code=404, detail="No restricted account found for these details.")

    clean_reason = str(reason or "").strip()
    if len(clean_reason) < 5:
        raise HTTPException(status_code=400, detail="Please explain your issue or appeal reason in at least 5 characters.")

    now_iso = datetime.now(timezone.utc).isoformat()
    norm_role = info["role"]
    entity_id = info["entityId"]
    user_id = info["userId"] or (getattr(user, "id", "") if user else "")
    phone_vars = _phone_variants(info.get("phone") or phone)

    appeal_patch = {
        "appealStatus": "pending",
        "appealDetails": clean_reason,
        "appealSubmittedAt": now_iso,
        "updatedAt": now_iso,
    }
    if norm_role == "partner":
        for coll in ("partner_profiles", "partners", "admin_partners"):
            await database.update(
                coll,
                {"$or": [{"_id": entity_id}, {"partnerId": entity_id}, {"userId": user_id}]},
                appeal_patch,
            )
    elif norm_role == "rider":
        for coll in ("rider_profiles", "riders", "admin_riders"):
            await database.update(
                coll,
                {"$or": [{"_id": entity_id}, {"riderId": entity_id}, {"userId": user_id}]},
                appeal_patch,
            )
    else:
        await database.update(
            "customers",
            {"$or": [{"_id": entity_id}, {"userId": user_id}]},
            appeal_patch,
        )

    if user_id:
        await database.update("users", {"_id": user_id}, appeal_patch)
    elif phone_vars:
        await database.update("users", {"phone": {"$in": phone_vars}, "role": norm_role}, appeal_patch)

    # Create a real Support Ticket in the right Admin Support Desk so Operations sees & resolves it
    desk = "fleet" if norm_role == "rider" else ("partner" if norm_role == "partner" else "customer")
    ticket_id = f"APL-{int(datetime.now(timezone.utc).timestamp() * 1000) % 10000000}"
    await database.insert(
        "support_tickets",
        {
            "_id": ticket_id,
            "id": ticket_id,
            "ticketNumber": ticket_id,
            "desk": desk,
            "userRole": norm_role,
            "role": norm_role,
            "category": "Account Unblock / Appeal",
            "subject": f"{norm_role.title()} Account {info['accountStatus'].title()} Appeal ({info.get('name') or entity_id})",
            "description": clean_reason,
            "message": clean_reason,
            "status": "open",
            "priority": "high",
            "userId": user_id or entity_id,
            "entityId": entity_id,
            "customerName": info.get("name") or f"QuickPress {norm_role.title()}",
            "customerPhone": info.get("phone") or "",
            "customerEmail": info.get("email") or "",
            "accountStatus": info["accountStatus"],
            "originalRestrictionReason": info["reason"],
            "createdAt": now_iso,
            "updatedAt": now_iso,
        },
    )

    try:
        from app.services.socket_service import sio
        await sio.emit(
            "support:ticket_created",
            {"id": ticket_id, "desk": desk, "role": norm_role, "entityId": entity_id},
            room="admins",
        )
    except Exception:
        pass

    return {
        "ok": True,
        "ticketId": ticket_id,
        "appealStatus": "pending",
        "appealSubmittedAt": now_iso,
        "message": "Your appeal has been registered with QuickPress Trust & Safety. We will review it shortly.",
    }


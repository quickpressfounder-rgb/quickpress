"""Repositories — the only place that knows about collection shapes."""

from __future__ import annotations

import random
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

from app.db.client import database
from app.models.user import ROLE_COLLECTIONS, Role, RoleProfile, User, UserStatus, utcnow


def build_phone_candidates(phone: Optional[str]) -> list[str]:
    raw = str(phone or "").strip()
    if not raw:
        return []
    digits = "".join(c for c in raw if c.isdigit())
    last10 = digits[-10:] if len(digits) >= 10 else digits
    candidates = [
        raw,
        digits,
        last10,
        f"+91{last10}" if last10 else "",
        f"91{last10}" if last10 else "",
        f"+91 {last10}" if last10 else "",
    ]
    seen: list[str] = []
    for item in candidates:
        if item and item not in seen:
            seen.append(item)
    return seen


def build_email_clauses(email: Optional[str]) -> list[Dict[str, Any]]:
    clean = str(email or "").strip().lower()
    if not clean or "@" not in clean:
        return []
    pattern = f"^{re.escape(clean)}$"
    return [
        {"email": {"$regex": pattern, "$options": "i"}},
        {"ownerEmail": {"$regex": pattern, "$options": "i"}},
        {"businessEmail": {"$regex": pattern, "$options": "i"}},
    ]


async def find_partner_profile_for_user(
    user_id: Optional[str] = None,
    linked_id: Optional[str] = None,
    phone: Optional[str] = None,
    email: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """Find authoritative partner KYC/store record across partner_profiles, admin_partners, and partners."""
    queries: list[Dict[str, Any]] = []
    if linked_id:
        queries.append({"$or": [{"_id": str(linked_id)}, {"partnerId": str(linked_id)}]})
    if user_id:
        queries.append({"$or": [{"userId": str(user_id)}, {"user_id": str(user_id)}]})
    phone_candidates = build_phone_candidates(phone)
    if phone_candidates:
        queries.append({
            "$or": [
                {"phone": {"$in": phone_candidates}},
                {"ownerPhone": {"$in": phone_candidates}},
                {"mobile": {"$in": phone_candidates}},
            ]
        })
    email_clauses = build_email_clauses(email)
    if email_clauses:
        queries.append({"$or": email_clauses})

    for query in queries:
        profile = await database.collection("partner_profiles").find_one(query)
        if profile:
            return profile
        admin_profile = await database.collection("admin_partners").find_one(query)
        if admin_profile:
            return admin_profile

    if user_id:
        partner_link = await database.collection("partners").find_one({"user_id": str(user_id)})
        if partner_link:
            pid = partner_link.get("partner_id") or partner_link.get("partnerId")
            if pid:
                pid_query = {"$or": [{"_id": str(pid)}, {"partnerId": str(pid)}]}
                profile = (
                    await database.collection("partner_profiles").find_one(pid_query)
                    or await database.collection("admin_partners").find_one(pid_query)
                )
                if profile:
                    return profile
    return None


def compute_partner_auth_state(profile: Optional[Dict[str, Any]], user: Optional[User] = None) -> Dict[str, Any]:
    """Compute canonical onboarding, verification, contact, and status flags for a partner."""
    raw_user_status = getattr(user, "status", None) if user else None
    user_status_str = str(getattr(raw_user_status, "value", raw_user_status) or "").strip().lower()

    if not profile:
        return {
            "partner_id": getattr(user, "linked_id", None) if user else None,
            "is_verified": False,
            "is_onboarded": False,
            "user_status": UserStatus.suspended if user_status_str == "suspended" else UserStatus.pending,
            "business_name": getattr(user, "display_name", None) if user else None,
            "city": getattr(user, "city", None) if user else None,
            "phone": getattr(user, "phone", None) if user else None,
            "email": getattr(user, "email", None) if user else None,
        }

    partner_id = str(profile.get("partnerId") or profile.get("_id") or (getattr(user, "linked_id", None) if user else "") or "")
    profile_status = str(profile.get("status") or "").strip().lower()
    kyc_status = str(profile.get("kycStatus") or "").strip().lower()
    is_suspended = profile_status == "suspended" or user_status_str == "suspended"
    is_verified = (
        profile.get("isVerified") is True
        or profile_status in ("active", "approved")
        or kyc_status in ("verified", "approved")
    )
    is_onboarded = bool(
        is_verified
        or (profile_status != "not_registered" and profile.get("isOnboarded") is not False)
    )
    if is_suspended:
        user_status = UserStatus.suspended
    elif is_verified:
        user_status = UserStatus.active
    else:
        user_status = UserStatus.pending

    prof_phone = profile.get("phone") or profile.get("ownerPhone") or profile.get("mobile")
    prof_email = profile.get("email") or profile.get("ownerEmail") or profile.get("businessEmail")
    return {
        "partner_id": partner_id,
        "is_verified": is_verified,
        "is_onboarded": is_onboarded,
        "user_status": user_status,
        "business_name": (
            profile.get("businessName")
            or profile.get("storeName")
            or profile.get("name")
            or profile.get("ownerName")
            or (getattr(user, "display_name", None) if user else None)
        ),
        "city": profile.get("city") or (getattr(user, "city", None) if user else None) or "Kasganj",
        "phone": str(prof_phone).strip() if prof_phone else (getattr(user, "phone", None) if user else None),
        "email": str(prof_email).strip().lower() if prof_email else (getattr(user, "email", None) if user else None),
    }


async def find_rider_profile_for_user(
    user_id: Optional[str] = None,
    linked_id: Optional[str] = None,
    phone: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """Find authoritative rider KYC/profile record across rider_profiles and admin_riders."""
    or_clauses: list[Dict[str, Any]] = []
    if user_id:
        or_clauses.extend([{"userId": user_id}, {"user_id": user_id}, {"_id": user_id}])
    if linked_id:
        or_clauses.extend([{"_id": linked_id}, {"id": linked_id}, {"riderId": linked_id}, {"rider_id": linked_id}])
    phone_candidates = build_phone_candidates(phone)
    if phone_candidates:
        or_clauses.extend([
            {"phone": {"$in": phone_candidates}},
            {"mobile": {"$in": phone_candidates}},
        ])
    if not or_clauses:
        return None
    query = {"$or": or_clauses}
    profile = await database.collection("rider_profiles").find_one(query)
    if not profile:
        profile = await database.collection("admin_riders").find_one(query)
    return profile


def compute_rider_auth_state(profile: Optional[Dict[str, Any]], user: Optional[User] = None) -> Dict[str, Any]:
    """Compute canonical onboarding, KYC verification, and status flags for a rider."""
    raw_user_status = getattr(user, "status", None) if user else None
    user_status_str = str(getattr(raw_user_status, "value", raw_user_status) or "").strip().lower()

    if not profile:
        if user_status_str in ("suspended", "blocked"):
            return {
                "rider_id": None,
                "is_onboarded": bool(getattr(user, "is_onboarded", False)),
                "is_verified": False,
                "account_status": user_status_str,
                "user_status": UserStatus.suspended if user_status_str == "suspended" else UserStatus.blocked,
                "kyc_status": "suspended",
                "rejection_reason": None,
                "full_name": getattr(user, "display_name", "") or "",
                "city": getattr(user, "city", "") or "",
                "rider_type": "quickpress_fleet",
                "employer_partner_id": None,
                "employer_partner_name": None,
            }
        return {
            "rider_id": None,
            "is_onboarded": False,
            "is_verified": False,
            "account_status": "not_registered",
            "user_status": UserStatus.pending,
            "kyc_status": "not_submitted",
            "rejection_reason": None,
            "full_name": getattr(user, "display_name", "") or "",
            "city": getattr(user, "city", "") or "",
            "rider_type": "quickpress_fleet",
            "employer_partner_id": None,
            "employer_partner_name": None,
        }

    rider_id = str(profile.get("riderId") or profile.get("_id") or profile.get("id") or "")
    rider_type = str(
        profile.get("riderType") or profile.get("employmentType") or "quickpress_fleet"
    ).strip().lower()
    if rider_type not in ("quickpress_fleet", "partner_own_fleet"):
        rider_type = "quickpress_fleet"
    employer_partner_id = (
        str(profile.get("employerPartnerId") or profile.get("partnerId") or "").strip() or None
        if rider_type == "partner_own_fleet"
        else None
    )
    employer_partner_name = (
        str(profile.get("employerPartnerName") or profile.get("partnerName") or "").strip() or None
        if rider_type == "partner_own_fleet"
        else None
    )

    profile_status = str(profile.get("status") or "").strip().lower()
    kyc_status = str(profile.get("kycStatus") or "").strip().lower()
    is_own_disabled = rider_type == "partner_own_fleet" and profile_status in (
        "disabled",
        "inactive",
        "removed",
        "suspended",
        "blocked",
    )
    is_suspended = (
        is_own_disabled
        or profile_status in ("suspended", "blocked")
        or user_status_str in ("suspended", "blocked")
    )
    is_rejected = (not is_suspended) and (profile_status == "rejected" or kyc_status == "rejected")
    if rider_type == "partner_own_fleet":
        is_verified = not is_suspended and not is_rejected
        is_onboarded = True
    else:
        is_verified = (not is_suspended) and (not is_rejected) and bool(
            profile.get("isVerified") is True
            or profile.get("isApproved") is True
            or kyc_status == "verified"
            or profile_status in ("active", "approved")
        )
        is_onboarded = profile_status != "not_registered" and profile.get("isOnboarded") is not False
        if is_verified:
            is_onboarded = True

    if is_suspended:
        account_status = "blocked" if (profile_status == "blocked" or user_status_str == "blocked") else "suspended"
        user_status = UserStatus.blocked if account_status == "blocked" else UserStatus.suspended
    elif is_rejected:
        account_status = "rejected"
        user_status = UserStatus.rejected
    elif is_verified:
        account_status = "active"
        user_status = UserStatus.active
    elif is_onboarded:
        account_status = "pending_verification"
        user_status = UserStatus.pending
    else:
        account_status = "not_registered"
        user_status = UserStatus.pending

    return {
        "rider_id": rider_id or None,
        "is_onboarded": is_onboarded,
        "is_verified": is_verified,
        "account_status": account_status,
        "user_status": user_status,
        "kyc_status": kyc_status or ("verified" if is_verified else ("rejected" if is_rejected else "pending")),
        "rejection_reason": profile.get("rejectionReason") or profile.get("kycReason"),
        "full_name": profile.get("fullName") or profile.get("name") or (getattr(user, "display_name", "") or ""),
        "city": profile.get("city") or (getattr(user, "city", "") or "Kasganj"),
        "rider_type": rider_type,
        "employer_partner_id": employer_partner_id,
        "employer_partner_name": employer_partner_name,
    }


class UserRepository:
    collection_name = "users"

    @property
    def _c(self):
        return database.collection(self.collection_name)

    async def by_firebase_uid(self, firebase_uid: str, role: Optional[Role] = None) -> Optional[User]:
        query: Dict[str, Any] = {"firebase_uid": firebase_uid}
        if role is not None:
            query["role"] = role.value
        doc = await self._c.find_one(query)
        return User.from_document(doc) if doc else None

    async def by_id(self, user_id: str) -> Optional[User]:
        doc = await self._c.find_one({"_id": user_id})
        return User.from_document(doc) if doc else None

    async def by_email(self, email: str, role: Optional[Role] = None) -> Optional[User]:
        clean = email.strip().lower()
        query: Dict[str, Any] = {"email": {"$regex": f"^{re.escape(clean)}$", "$options": "i"}}
        if role is not None:
            query["role"] = role.value
        doc = await self._c.find_one(query)
        return User.from_document(doc) if doc else None

    async def by_phone_any_role(self, phone: str) -> Optional[User]:
        if not phone:
            return None
        digits = "".join(ch for ch in str(phone) if ch.isdigit())
        ten_digits = digits[-10:] if len(digits) >= 10 else digits
        candidates = list({
            str(phone).strip(),
            ten_digits,
            f"+91{ten_digits}",
            f"+91 {ten_digits}",
            f"91{ten_digits}",
            f"0{ten_digits}",
        })
        doc = await self._c.find_one({"phone": {"$in": candidates}})
        if doc:
            return User.from_document(doc)
        return None

    async def by_phone(self, phone: str, role: Optional[Role] = None) -> Optional[User]:
        if not phone:
            return None
        digits = "".join(ch for ch in str(phone) if ch.isdigit())
        ten_digits = digits[-10:] if len(digits) >= 10 else digits
        candidates = list({
            str(phone).strip(),
            ten_digits,
            f"+91{ten_digits}",
            f"+91 {ten_digits}",
            f"91{ten_digits}",
            f"0{ten_digits}",
        })
        query: Dict[str, Any] = {"phone": {"$in": candidates}}
        if role is not None:
            query["role"] = role.value
        doc = await self._c.find_one(query)
        if doc:
            return User.from_document(doc)

        # Fallback check in customers collection
        if role in (Role.customer, None):
            cust = await database.collection("customers").find_one({"phone": {"$in": candidates}})
            if cust:
                user_id = cust.get("userId") or cust.get("user_id") or cust.get("_id")
                if user_id:
                    user_doc = await self._c.find_one({"_id": user_id, **({"role": "customer"} if role else {})})
                    if user_doc:
                        return User.from_document(user_doc)
        return None

    async def create(self, user: User) -> User:
        await self._c.insert_one(user.to_document())
        await self._ensure_role_profile(user)
        return user

    async def update(self, user_id: str, changes: Dict[str, Any]) -> None:
        changes = {**changes, "updated_at": utcnow().isoformat()}
        await self._c.update_one({"_id": user_id}, {"$set": changes})

    async def _ensure_role_profile(self, user: User) -> None:
        """Every authenticated user gets linked to their actual role profile document."""
        clean_phone = (user.phone or "").replace("+91", "").replace("+", "").strip()
        phone_candidates = [user.phone, clean_phone, f"+91{clean_phone}", f"+91 {clean_phone}"]

        if user.role == Role.rider:
            profile = await find_rider_profile_for_user(
                user_id=user.id,
                linked_id=user.linked_id,
                phone=user.phone,
            )
            state = compute_rider_auth_state(profile, user)
            rider_id = state["rider_id"]
            if profile and rider_id:
                full_name = state["full_name"] or user.display_name
                city = state["city"] or user.city or "Kasganj"
                is_verified = state["is_verified"]
                is_onboarded = state["is_onboarded"]

                await database.collection("rider_profiles").update_one(
                    {"_id": profile["_id"]},
                    {"$set": {"userId": user.id, "riderId": rider_id}},
                )
                await database.collection("riders").update_one(
                    {"user_id": user.id},
                    {
                        "$set": {
                            "rider_id": rider_id,
                            "user_id": user.id,
                            "status": state["account_status"],
                            "is_verified": is_verified,
                            "isOnboarded": is_onboarded,
                            "is_onboarded": is_onboarded,
                            "riderType": state["rider_type"],
                            "employerPartnerId": state["employer_partner_id"],
                            "employerPartnerName": state["employer_partner_name"],
                        }
                    },
                    upsert=True,
                )
                await self.update(user.id, {
                    "linked_id": rider_id,
                    "is_onboarded": is_onboarded,
                    "is_verified": is_verified,
                    "status": state["user_status"].value,
                    "display_name": full_name,
                    "city": city,
                })
                user.linked_id = rider_id
                user.is_onboarded = is_onboarded
                user.is_verified = is_verified
                user.status = state["user_status"]
                user.display_name = full_name
                user.city = city
                return
            else:
                # NO rider profile found in rider_profiles / admin_riders
                if user.status not in (UserStatus.suspended, UserStatus.blocked):
                    await self.update(user.id, {
                        "linked_id": None,
                        "is_onboarded": False,
                        "is_verified": False,
                        "status": "pending",
                    })
                    user.status = UserStatus.pending
                user.linked_id = None
                user.is_onboarded = False
                user.is_verified = False
                return

        elif user.role == Role.partner:
            # Look for existing partner profile by userId, linkedId, phone, OR registered email
            profile = await find_partner_profile_for_user(
                user_id=user.id,
                linked_id=user.linked_id,
                phone=user.phone,
                email=user.email,
            )
            state = compute_partner_auth_state(profile, user)
            partner_id = state["partner_id"]
            if profile and partner_id:
                is_verified = state["is_verified"]
                is_onboarded = state["is_onboarded"]
                business_name = state["business_name"] or user.display_name
                city = state["city"] or user.city or "Kasganj"
                resolved_phone = user.phone or state["phone"]
                resolved_email = user.email or state["email"]

                profile_patch: Dict[str, Any] = {"partnerId": str(partner_id)}
                if not profile.get("userId"):
                    profile_patch["userId"] = user.id
                await database.collection("partner_profiles").update_one(
                    {"_id": profile["_id"]},
                    {"$set": profile_patch},
                )
                await database.collection("partners").update_one(
                    {"user_id": user.id},
                    {"$set": {"partner_id": str(partner_id), "user_id": user.id}},
                    upsert=True,
                )
                user_patch: Dict[str, Any] = {
                    "linked_id": str(partner_id),
                    "linked_partner_id": str(partner_id),
                    "is_onboarded": is_onboarded,
                    "is_verified": is_verified,
                    "status": state["user_status"].value,
                    "display_name": business_name,
                    "city": city,
                }
                if resolved_phone and not user.phone:
                    user_patch["phone"] = resolved_phone
                if resolved_email and not user.email:
                    user_patch["email"] = resolved_email
                await self.update(user.id, user_patch)
                user.linked_id = str(partner_id)
                user.is_onboarded = is_onboarded
                user.is_verified = is_verified
                user.status = state["user_status"]
                user.display_name = business_name
                user.city = city
                if resolved_phone and not user.phone:
                    user.phone = resolved_phone
                if resolved_email and not user.email:
                    user.email = resolved_email
                return
            else:
                # NO partner profile found (user has not completed registration yet)
                if user.status not in (UserStatus.suspended, UserStatus.blocked):
                    await self.update(user.id, {
                        "linked_id": None,
                        "linked_partner_id": None,
                        "is_onboarded": False,
                        "is_verified": False,
                        "status": "pending",
                    })
                    user.status = UserStatus.pending
                user.linked_id = None
                user.is_onboarded = False
                user.is_verified = False
                return

        name = ROLE_COLLECTIONS[user.role]
        existing = await database.collection(name).find_one({"user_id": user.id})
        if existing:
            return
        if user.role == Role.rider:
            profile_id = f"RDR-{random.randint(100000, 999999)}"
        elif user.role == Role.partner:
            profile_id = f"PRT-{random.randint(100000, 999999)}"
        elif user.role == Role.customer:
            profile_id = f"CUST-{random.randint(100000, 999999)}"
        else:
            profile_id = str(uuid.uuid4())

        profile_doc = RoleProfile(
            id=profile_id,
            user_id=user.id,
            firebase_uid=user.firebase_uid,
            status=user.status,
        )
        await database.collection(name).insert_one(profile_doc.to_document())
        await self.update(user.id, {"linked_id": profile_doc.id})
        user.linked_id = profile_doc.id

    async def upsert_from_firebase_with_status(
        self,
        *,
        firebase_uid: str,
        role: Role,
        phone: Optional[str],
        email: Optional[str],
        display_name: Optional[str],
        photo_url: Optional[str],
    ) -> tuple[User, bool]:
        """Single-pass user lookup + upsert returning `(user, is_new)` without redundant re-fetches."""
        or_clauses: list[Dict[str, Any]] = []
        if firebase_uid:
            or_clauses.append({"firebase_uid": firebase_uid})
        if phone:
            digits = "".join(ch for ch in str(phone) if ch.isdigit())
            ten_digits = digits[-10:] if len(digits) >= 10 else digits
            candidates = list({
                str(phone).strip(),
                ten_digits,
                f"+91{ten_digits}",
                f"+91 {ten_digits}",
                f"91{ten_digits}",
                f"0{ten_digits}",
            })
            or_clauses.append({"phone": {"$in": candidates}})
        if email:
            clean_email = email.strip().lower()
            or_clauses.append({"email": {"$regex": f"^{re.escape(clean_email)}$", "$options": "i"}})

        existing: Optional[User] = None
        if or_clauses:
            admin_role_values = {
                Role.super_admin.value,
                Role.admin.value,
                Role.operations.value,
                Role.finance.value,
                Role.support.value,
                Role.verification.value,
            }
            if role.value in admin_role_values:
                doc = await self._c.find_one({"role": {"$in": list(admin_role_values)}, "$or": or_clauses})
            else:
                doc = await self._c.find_one({"role": role.value, "$or": or_clauses})
            if doc:
                existing = User.from_document(doc)
            elif phone:
                existing = await self.by_phone(phone, role=role)

        if not existing and role == Role.partner and (phone or email):
            prof = await find_partner_profile_for_user(phone=phone, email=email)
            if prof:
                prof_uid = prof.get("userId") or prof.get("user_id")
                if prof_uid:
                    by_uid_doc = await self._c.find_one({"_id": str(prof_uid), "role": role.value})
                    if by_uid_doc:
                        existing = User.from_document(by_uid_doc)
                if not existing:
                    prof_phone = prof.get("phone") or prof.get("ownerPhone") or prof.get("mobile")
                    if prof_phone:
                        existing = await self.by_phone(str(prof_phone), role=role)
                if not existing:
                    prof_email = prof.get("email") or prof.get("ownerEmail") or prof.get("businessEmail")
                    if prof_email:
                        existing = await self.by_email(str(prof_email), role=role)

        if existing:
            changes: Dict[str, Any] = {}
            if existing.role != role:
                changes["role"] = role.value
                existing.role = role
            if firebase_uid and firebase_uid != existing.firebase_uid and not str(existing.firebase_uid or "").startswith("phone-"):
                changes["firebase_uid"] = firebase_uid
                existing.firebase_uid = firebase_uid
            elif firebase_uid and not existing.firebase_uid:
                changes["firebase_uid"] = firebase_uid
                existing.firebase_uid = firebase_uid
            if phone and phone != existing.phone:
                changes["phone"] = phone
                existing.phone = phone
            clean_in_email = email.strip().lower() if email else None
            if clean_in_email and clean_in_email != (existing.email or "").strip().lower():
                changes["email"] = clean_in_email
                existing.email = clean_in_email
            if display_name and display_name != existing.display_name and (
                not existing.display_name or existing.display_name == "QuickPress User" or "@" in existing.display_name
            ):
                changes["display_name"] = display_name
                existing.display_name = display_name
            if photo_url and photo_url != existing.photo_url:
                changes["photo_url"] = photo_url
                existing.photo_url = photo_url
            if changes:
                await self.update(existing.id, changes)
            if not existing.linked_id or (role == Role.partner and not existing.is_onboarded):
                await self._ensure_role_profile(existing)
            return existing, False

        user = User(
            id=str(uuid.uuid4()),
            firebase_uid=firebase_uid,
            role=role,
            phone=phone,
            email=email,
            display_name=display_name,
            photo_url=photo_url,
            status=UserStatus.active if role in (Role.customer, Role.admin) else UserStatus.pending,
            is_verified=role in (Role.customer, Role.admin),
            is_onboarded=role in (Role.customer, Role.admin),
        )
        created = await self.create(user)
        return created, True

    async def upsert_from_firebase(
        self,
        *,
        firebase_uid: str,
        role: Role,
        phone: Optional[str],
        email: Optional[str],
        display_name: Optional[str],
        photo_url: Optional[str],
    ) -> User:
        user, _ = await self.upsert_from_firebase_with_status(
            firebase_uid=firebase_uid,
            role=role,
            phone=phone,
            email=email,
            display_name=display_name,
            photo_url=photo_url,
        )
        return user

    async def create_phone_user(self, *, phone: str, role: Role) -> User:
        # Exactly 1 account per role per mobile number (1 customer + 1 partner + 1 rider)
        existing_for_role = await self.by_phone(phone, role=role)
        if existing_for_role:
            await self._ensure_role_profile(existing_for_role)
            refreshed = await self.by_id(existing_for_role.id)
            return refreshed or existing_for_role

        user = User(
            id=str(uuid.uuid4()),
            firebase_uid=f"phone-{phone}-{role.value}",
            role=role,
            phone=phone,
            status=UserStatus.active if role in (Role.customer, Role.admin) else UserStatus.pending,
            is_verified=role in (Role.customer, Role.admin),
            is_onboarded=role in (Role.customer, Role.admin),
        )
        created = await self.create(user)
        await self._ensure_role_profile(created)
        refreshed = await self.by_id(created.id)
        return refreshed or created

    async def resolve_registered_partner_for_email(
        self, email: str
    ) -> tuple[Optional[User], Optional[Dict[str, Any]]]:
        """Resolve an already-registered Partner User + Store profile from an email address."""
        clean_email = str(email or "").strip().lower()
        if not clean_email or "@" not in clean_email:
            return None, None

        existing_user = await self.by_email(clean_email, role=Role.partner)
        prof = await find_partner_profile_for_user(
            user_id=existing_user.id if existing_user else None,
            linked_id=existing_user.linked_id if existing_user else None,
            phone=existing_user.phone if existing_user else None,
            email=clean_email,
        )
        if not prof:
            if existing_user and (
                existing_user.is_onboarded
                or existing_user.is_verified
                or existing_user.linked_id
            ):
                return existing_user, None
            return None, None

        canonical: Optional[User] = existing_user
        if not canonical:
            prof_uid = prof.get("userId") or prof.get("user_id")
            if prof_uid:
                by_uid = await self.by_id(str(prof_uid))
                if by_uid and by_uid.role == Role.partner:
                    canonical = by_uid
        if not canonical:
            prof_phone = prof.get("phone") or prof.get("ownerPhone") or prof.get("mobile")
            if prof_phone:
                canonical = await self.by_phone(str(prof_phone), role=Role.partner)

        state = compute_partner_auth_state(prof, canonical)
        if canonical:
            patch_data: Dict[str, Any] = {}
            if not canonical.email or canonical.email.strip().lower() != clean_email:
                patch_data["email"] = clean_email
                canonical.email = clean_email
            if patch_data:
                await self.update(canonical.id, patch_data)
            await self._ensure_role_profile(canonical)
            refreshed = await self.by_id(canonical.id)
            return (refreshed or canonical), prof

        # Admin-created or legacy profile without a users doc yet: create & link cleanly
        new_user = User(
            id=str(uuid.uuid4()),
            firebase_uid=f"email-{clean_email}-partner",
            role=Role.partner,
            phone=state["phone"],
            email=clean_email,
            display_name=state["business_name"] or clean_email.split("@")[0],
            city=state["city"],
            linked_id=state["partner_id"] or None,
            status=state["user_status"],
            is_verified=state["is_verified"],
            is_onboarded=state["is_onboarded"],
        )
        created = await self.create(new_user)
        await self._ensure_role_profile(created)
        refreshed = await self.by_id(created.id)
        return (refreshed or created), prof


class RefreshTokenRepository:
    collection_name = "refresh_tokens"
    max_active_per_user = 10

    @property
    def _c(self):
        return database.collection(self.collection_name)

    async def store(self, token_id: str, user_id: str, expires_at: datetime) -> None:
        await self._c.insert_one(
            {
                "_id": token_id,
                "token_id": token_id,
                "user_id": user_id,
                "expires_at": expires_at.isoformat(),
                "created_at": utcnow().isoformat(),
                "revoked": False,
                "revoked_at": None,
                "replaced_by": None,
            }
        )
        await self.prune_for_user(user_id, keep_latest=self.max_active_per_user)

    async def prune_for_user(self, user_id: str, keep_latest: int = 10) -> int:
        """Keep at most `keep_latest` active tokens per user; purge older/revoked bloat."""
        if not user_id or keep_latest < 1:
            return 0
        try:
            docs = await database.find_many(self.collection_name, {"user_id": user_id}, limit=250)
        except Exception:
            return 0
        if len(docs) <= keep_latest:
            return 0

        now = datetime.now(timezone.utc)
        delete_ids: List[str] = []
        active_docs: List[Dict[str, Any]] = []

        for d in docs:
            doc_id = str(d.get("_id") or d.get("token_id") or "")
            if not doc_id:
                continue
            if d.get("revoked"):
                # Retain recently revoked tokens briefly for 60s refresh-concurrency grace check
                rev_raw = str(d.get("revoked_at") or "")
                try:
                    rev_dt = datetime.fromisoformat(rev_raw.replace("Z", "+00:00"))
                    if rev_dt.tzinfo is None:
                        rev_dt = rev_dt.replace(tzinfo=timezone.utc)
                    if (now - rev_dt).total_seconds() > 300:
                        delete_ids.append(doc_id)
                        continue
                except Exception:
                    delete_ids.append(doc_id)
                    continue
            exp_raw = str(d.get("expires_at") or "")
            if exp_raw:
                try:
                    exp_dt = datetime.fromisoformat(exp_raw.replace("Z", "+00:00"))
                    if exp_dt.tzinfo is None:
                        exp_dt = exp_dt.replace(tzinfo=timezone.utc)
                    if exp_dt <= now:
                        delete_ids.append(doc_id)
                        continue
                except Exception:
                    pass
            active_docs.append(d)

        active_docs.sort(key=lambda item: str(item.get("created_at") or ""), reverse=True)
        for surplus in active_docs[keep_latest:]:
            sid = str(surplus.get("_id") or surplus.get("token_id") or "")
            if sid:
                delete_ids.append(sid)

        if not delete_ids:
            return 0
        try:
            return await database.delete_many(self.collection_name, {"_id": {"$in": delete_ids}})
        except Exception:
            return 0

    async def is_active(self, token_id: str) -> bool:
        doc = await self._c.find_one({"token_id": token_id})
        return bool(doc) and not doc.get("revoked", False)

    async def is_active_or_grace(self, token_id: str, grace_seconds: int = 30) -> tuple[bool, Optional[Dict[str, Any]]]:
        """
        Check if token is active OR rotated within the grace_seconds concurrency window.
        Explicit hard revocations (logout-all / reuse-family kill) reject immediately with zero grace.
        """
        doc = await self._c.find_one({"token_id": token_id})
        if not doc:
            return False, None
        if not doc.get("revoked", False):
            return True, doc
        if doc.get("hard_revoked", False):
            return False, doc
        # If rotated cleanly, allow brief concurrency grace window
        revoked_at = doc.get("revoked_at")
        if revoked_at:
            try:
                # Remove Z or parse isoformat
                clean_ts = revoked_at.replace("Z", "+00:00")
                rev_dt = datetime.fromisoformat(clean_ts)
                now_dt = datetime.now(timezone.utc)
                if rev_dt.tzinfo is None:
                    rev_dt = rev_dt.replace(tzinfo=timezone.utc)
                if (now_dt - rev_dt).total_seconds() <= grace_seconds:
                    return True, doc
            except Exception:
                pass
        return False, doc

    async def revoke(self, token_id: str, replaced_by: Optional[str] = None) -> None:
        now_iso = utcnow().isoformat()
        await self._c.update_one(
            {"token_id": token_id},
            {"$set": {"revoked": True, "revoked_at": now_iso, "replaced_by": replaced_by}},
        )

    async def revoke_all_for_user(self, user_id: str) -> None:
        now_iso = utcnow().isoformat()
        changes = {"$set": {"revoked": True, "hard_revoked": True, "revoked_at": now_iso}}
        try:
            await database.update_many(self.collection_name, {"user_id": user_id}, changes)
        except Exception:
            await self._c.update_one({"user_id": user_id}, changes)


class OtpAttemptRepository:
    """Server-side audit + rate limit. Firebase performs the actual SMS delivery."""

    collection_name = "otp_attempts"

    @property
    def _c(self):
        return database.collection(self.collection_name)

    async def record(self, phone: str, role: Role) -> None:
        await self._c.insert_one(
            {
                "_id": str(uuid.uuid4()),
                "phone": phone,
                "role": role.value,
                "created_at": utcnow().isoformat(),
            }
        )

    async def sends_in_last_hour(self, phone: str) -> int:
        cutoff = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
        return await self._c.count_documents({"phone": phone, "created_at": {"$gt": cutoff}})


users = UserRepository()
refresh_tokens = RefreshTokenRepository()
otp_attempts = OtpAttemptRepository()

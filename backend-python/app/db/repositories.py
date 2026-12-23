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
        }

    rider_id = str(profile.get("riderId") or profile.get("_id") or profile.get("id") or "")
    profile_status = str(profile.get("status") or "").strip().lower()
    kyc_status = str(profile.get("kycStatus") or "").strip().lower()
    is_suspended = profile_status in ("suspended", "blocked") or user_status_str in ("suspended", "blocked")
    is_rejected = (not is_suspended) and (profile_status == "rejected" or kyc_status == "rejected")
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
            # Look for existing partner profile by userId or phone
            profile = await database.collection("partner_profiles").find_one({
                "$or": [
                    {"userId": user.id},
                    {"phone": {"$in": phone_candidates}},
                    {"ownerPhone": {"$in": phone_candidates}},
                ]
            })
            if profile:
                partner_id = profile.get("partnerId") or profile.get("_id")
                is_verified = bool(profile.get("isVerified", False) or profile.get("status") == "active")
                business_name = profile.get("businessName") or profile.get("name") or user.display_name
                city = profile.get("city") or user.city or "Kasganj"

                await database.collection("partner_profiles").update_one(
                    {"_id": profile["_id"]},
                    {"$set": {"userId": user.id, "partnerId": str(partner_id)}}
                )
                await database.collection("partners").update_one(
                    {"user_id": user.id},
                    {"$set": {"partner_id": str(partner_id), "user_id": user.id}},
                    upsert=True
                )
                await self.update(user.id, {
                    "linked_id": str(partner_id),
                    "linked_partner_id": str(partner_id),
                    "is_onboarded": True,
                    "is_verified": is_verified,
                    "status": "active" if is_verified else "pending_verification",
                    "display_name": business_name,
                    "city": city,
                })
                user.linked_id = str(partner_id)
                user.is_onboarded = True
                user.is_verified = is_verified
                user.status = UserStatus.active if is_verified else UserStatus.pending
                user.display_name = business_name
                user.city = city
                return
            else:
                # NO partner profile found in partner_profiles (user has not completed registration yet)
                await self.update(user.id, {
                    "linked_id": None,
                    "linked_partner_id": None,
                    "is_onboarded": False,
                    "is_verified": False,
                    "status": "pending",
                })
                user.linked_id = None
                user.is_onboarded = False
                user.is_verified = False
                user.status = UserStatus.pending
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
            doc = await self._c.find_one({"role": role.value, "$or": or_clauses})
            if doc:
                existing = User.from_document(doc)
            elif phone:
                existing = await self.by_phone(phone, role=role)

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
            if email and email != existing.email:
                changes["email"] = email
                existing.email = email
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
            if not existing.linked_id:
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
        Check if token is active OR revoked within the grace_seconds window.
        Prevents race-condition logouts when concurrent requests refresh simultaneously.
        """
        doc = await self._c.find_one({"token_id": token_id})
        if not doc:
            return False, None
        if not doc.get("revoked", False):
            return True, doc
        # If revoked, check if still inside concurrency grace period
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
        changes = {"$set": {"revoked": True, "revoked_at": now_iso}}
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

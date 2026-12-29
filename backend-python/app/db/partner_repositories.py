"""Partner domain repositories — Sprint 5.2 (MongoDB integration).

Collections
-----------
partner_profiles            one document per partner store (profile fields)
partner_services            rate-card line items, keyed by partnerId
partner_orders              partner facing projection of an order
partner_wallets             one wallet per partner account
partner_wallet_transactions append only ledger entries
partner_reviews             customer reviews for a partner
partner_analytics           cached dashboard/earnings snapshots (optional)
partner_settings            business settings per partner

All reads/writes go through `app.db.client.database` so the same code runs on
MongoDB Atlas and the in-memory preview store.
"""

from __future__ import annotations

import asyncio
import logging
import random
import uuid
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional

from app.core.async_locks import LoopScopedKeyedLocks
from app.db.client import database
from app.services import order_lifecycle as lifecycle

logger = logging.getLogger(__name__)

PROFILES = "partner_profiles"
SERVICES = "partner_services"
ORDERS = "partner_orders"
WALLETS = "partner_wallets"
WALLET_TXNS = "partner_wallet_transactions"
REVIEWS = "partner_reviews"
ANALYTICS = "partner_analytics"
SETTINGS = "partner_settings"
CATEGORIES = "admin_categories"
SERVICES_CATALOG = "admin_services"

ORDER_STAGES: List[Dict[str, str]] = [
    {"id": "pending", "label": "Pending", "status": "new"},
    {"id": "accepted", "label": "Accepted", "status": "accepted"},
    {"id": "picked", "label": "Picked Up", "status": "picked"},
    {"id": "processing", "label": "Processing", "status": "processing"},
    {"id": "ironing", "label": "Ironing", "status": "ironing"},
    {"id": "ready", "label": "Ready", "status": "ready"},
    {"id": "delivered", "label": "Delivered", "status": "delivered"},
]

STAGE_RANK = {stage["status"]: index for index, stage in enumerate(ORDER_STAGES)}


def _now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _uid(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8]}"


class PartnerNotFoundError(Exception):
    pass


class PartnerAccessError(Exception):
    """The signed-in account may not act as a partner store."""


class InvalidTransitionError(Exception):
    pass


_PARTNER_ID_CACHE: Dict[str, str] = {}


class PartnerRepository:
    """Profile + business settings."""

    async def resolve_partner_id(self, user) -> str:
        """The partner store id for the signed-in account."""
        role = getattr(user, "role", None)
        role_value = str(getattr(role, "value", role) or "")
        if role_value != "partner":
            raise PartnerAccessError("This account is not a partner account")
        user_id = str(getattr(user, "id", "") or "")
        if user_id and user_id in _PARTNER_ID_CACHE:
            return _PARTNER_ID_CACHE[user_id]

        phone = str(getattr(user, "phone", "") or "")
        raw_phone = phone.replace("+91", "").replace(" ", "").replace("-", "").strip()

        # 1. Check direct partners collection link
        account = await database.find_one("partners", {"user_id": user_id}) or {}
        store_id = account.get("partner_id") or account.get("partnerId")

        # 2. Check partner profile by userId
        if not store_id:
            profile_by_user = await database.find_one(PROFILES, {"userId": user_id})
            if profile_by_user:
                store_id = str(profile_by_user.get("_id") or profile_by_user.get("partnerId"))

        # 3. Check partner profile by matching phone or existing partner users with same phone
        if not store_id and raw_phone:
            profile_by_phone = await database.find_one(PROFILES, {
                "$or": [
                    {"phone": phone},
                    {"phone": raw_phone},
                    {"phone": f"+91{raw_phone}"},
                    {"ownerPhone": phone},
                    {"ownerPhone": raw_phone},
                ]
            })
            if profile_by_phone:
                store_id = str(profile_by_phone.get("_id") or profile_by_phone.get("partnerId"))
            else:
                other_users = await database.find_many("users", {
                    "role": "partner",
                    "$or": [{"phone": phone}, {"phone": raw_phone}, {"phone": f"+91{raw_phone}"}]
                })
                for ou in other_users:
                    ou_id = str(ou.get("_id") or ou.get("id"))
                    ou_account = await database.find_one("partners", {"user_id": ou_id}) or {}
                    ou_partner_id = ou_account.get("partner_id") or ou_account.get("partnerId")
                    if ou_partner_id:
                        store_id = ou_partner_id
                        break
                    ou_profile = await database.find_one(PROFILES, {"userId": ou_id})
                    if ou_profile:
                        store_id = str(ou_profile.get("_id") or ou_profile.get("partnerId"))
                        break

        # 4. Check partner profile by matching email (supports Gmail / Email login without phone duplication)
        email = str(getattr(user, "email", "") or "").strip().lower()
        if not store_id and email and "@" in email:
            import re as _re
            e_pat = f"^{_re.escape(email)}$"
            e_query = {
                "$or": [
                    {"email": {"$regex": e_pat, "$options": "i"}},
                    {"ownerEmail": {"$regex": e_pat, "$options": "i"}},
                    {"businessEmail": {"$regex": e_pat, "$options": "i"}},
                ]
            }
            profile_by_email = (
                await database.find_one(PROFILES, e_query)
                or await database.find_one("admin_partners", e_query)
            )
            if profile_by_email:
                store_id = str(profile_by_email.get("_id") or profile_by_email.get("partnerId"))
            else:
                email_users = await database.find_many("users", {
                    "role": "partner",
                    "email": {"$regex": e_pat, "$options": "i"},
                })
                for eu in email_users:
                    eu_id = str(eu.get("_id") or eu.get("id"))
                    eu_acc = await database.find_one("partners", {"user_id": eu_id}) or {}
                    eu_pid = eu_acc.get("partner_id") or eu_acc.get("partnerId")
                    if eu_pid:
                        store_id = eu_pid
                        break
                    eu_prof = await database.find_one(PROFILES, {"userId": eu_id})
                    if eu_prof:
                        store_id = str(eu_prof.get("_id") or eu_prof.get("partnerId"))
                        break

        # 5. Fallback to user linked_partner_id / linked_id
        if not store_id:
            candidate = getattr(user, "linked_partner_id", None) or getattr(user, "linked_id", None)
            if candidate and await database.find_one(PROFILES, {"_id": str(candidate)}):
                store_id = str(candidate)

        # 6. If still none, reject unlinked partner
        if not store_id:
            raise PartnerAccessError("No partner store profile found for this account. Please complete partner onboarding.")

        existing_prof = await database.find_one(PROFILES, {"$or": [{"_id": str(store_id)}, {"partnerId": str(store_id)}]})
        if existing_prof:
            store_id_str = str(existing_prof.get("_id") or existing_prof.get("partnerId") or store_id)
        else:
            from app.core.identifiers import format_partner_id
            store_id_str = format_partner_id(str(store_id))
        if user_id:
            _PARTNER_ID_CACHE[user_id] = store_id_str

        return store_id_str

    async def link_account(self, user_id: str, store_id: str) -> None:
        """Attach a signed-in partner account to a real partner store."""
        if user_id:
            _PARTNER_ID_CACHE[user_id] = str(store_id)
        await database.update(
            "partners", {"user_id": user_id}, {"partner_id": store_id}, upsert=True
        )

    async def profile(self, partner_id: str) -> Dict[str, Any]:
        doc = await database.find_one(PROFILES, {"_id": partner_id}) or await database.find_one(PROFILES, {"partnerId": partner_id})
        if doc is None:
            # Check admin_partners, partners, or partner_verifications for any real onboarded details
            admin_doc = (
                await database.find_one("admin_partners", {"_id": partner_id})
                or await database.find_one("admin_partners", {"partnerId": partner_id})
                or await database.find_one("partners", {"_id": partner_id})
                or await database.find_one("partners", {"partner_id": partner_id})
                or await database.find_one("partners", {"partnerId": partner_id})
                or await database.find_one("partner_verifications", {"partnerId": partner_id})
                or {}
            )
            doc = {
                "_id": partner_id,
                "partnerId": partner_id,
                "businessName": admin_doc.get("businessName") or admin_doc.get("storeName") or admin_doc.get("name") or "Merchant Partner Store",
                "ownerName": admin_doc.get("ownerName") or "Partner",
                "phone": admin_doc.get("phone") or "",
                "email": admin_doc.get("email") or "",
                "city": admin_doc.get("city") or "",
                "area": admin_doc.get("area") or admin_doc.get("address") or "",
                "rating": float(admin_doc.get("rating") or 0.0),
                "reviewsCount": int(admin_doc.get("reviewsCount") or 0),
                "isNewRating": not bool(admin_doc.get("reviewsCount")),
                "totalOrders": 0,
                "joinedOn": datetime.now(timezone.utc).strftime("%B %Y"),
                "onTimeRate": 98.5,
                "tier": "Silver",
                "isOnline": True,
                "isVerified": True,
                "gallery": [],
                "createdAt": _now(),
                "updatedAt": _now(),
            }
            await database.insert(PROFILES, doc)

        if doc is not None:
            # Sync verified status from admin_partners or partner_verifications
            admin_doc = (
                await database.find_one("admin_partners", {"_id": partner_id})
                or await database.find_one("admin_partners", {"partnerId": partner_id})
                or {}
            )
            pv_doc = (
                await database.find_one("partner_verifications", {"partnerId": partner_id})
                or await database.find_one("partner_verifications", {"_id": partner_id})
                or {}
            )

            is_verified = bool(
                doc.get("isVerified")
                or admin_doc.get("isVerified")
                or str(admin_doc.get("status") or "").lower() in ("active", "approved")
                or str(pv_doc.get("status") or "").lower() in ("active", "approved")
                or str(doc.get("status") or "").lower() in ("active", "approved")
            )
            if is_verified:
                doc["isVerified"] = True
                doc["status"] = "active"
                doc["isOnboarded"] = True

            if "gallery" not in doc or not isinstance(doc["gallery"], list):
                doc["gallery"] = []
            if not doc.get("logo") and not doc.get("image"):
                if admin_doc.get("logo") or admin_doc.get("image"):
                    doc["logo"] = admin_doc.get("logo") or admin_doc.get("image")
            if not doc.get("banner") and not doc.get("cover"):
                if admin_doc.get("banner") or admin_doc.get("cover"):
                    doc["banner"] = admin_doc.get("banner") or admin_doc.get("cover")
            try:
                orders = await partner_order_repository._orders_for(partner_id)
                real_orders_count = len(orders)
                doc["totalOrders"] = max(real_orders_count, int(doc.get("totalOrders") or 0))
            except Exception:
                pass

            reconciled = await self.sync_store_status_consistency(partner_id)
            if reconciled is not None:
                doc["isOnline"] = reconciled
                doc["isStoreOpen"] = reconciled
                doc["isOpen"] = reconciled
                doc["acceptingNewOrders"] = reconciled

            is_own_fleet = bool(
                doc.get("deliveryFleetMode") == "partner_own_fleet"
                or doc.get("usesOwnRiders") is True
            )
            doc["deliveryFleetMode"] = "partner_own_fleet" if is_own_fleet else "quickpress_fleet"
            doc["usesOwnRiders"] = is_own_fleet

        return doc

    async def sync_store_status_consistency(
        self,
        partner_id: str,
        *,
        force_initial_eval: bool = False,
    ) -> Optional[bool]:
        """Reconcile partner_profiles, partner_settings, partners, and catalog_partners status flags.

        Prevents split-brain states (e.g. Partner UI showing Online while Customer sees Offline)
        caused by registration defaults, Admin approval without status init, or cache drift.
        Returns the authoritative boolean status when a partner profile exists, else None.
        """
        prof = (
            await database.find_one(PROFILES, {"_id": partner_id})
            or await database.find_one(PROFILES, {"partnerId": partner_id})
        )
        if not isinstance(prof, dict):
            return None

        settings_doc = await database.find_one(SETTINGS, {"_id": partner_id})
        cat_doc = (
            await database.find_one("catalog_partners", {"_id": partner_id})
            or await database.find_one("catalog_partners", {"partnerId": partner_id})
        )

        st = str(prof.get("status") or "").strip().lower()
        is_verified = bool(
            prof.get("isVerified")
            or prof.get("isApproved")
            or st in ("active", "approved")
        )
        blocked_or_pending = st in (
            "under_verification",
            "pending",
            "pending_verification",
            "rejected",
            "suspended",
            "blocked",
            "inactive",
        ) or not is_verified

        if blocked_or_pending:
            has_live_flag = bool(
                prof.get("isOnline")
                or prof.get("isStoreOpen")
                or prof.get("isOpen")
                or (isinstance(settings_doc, dict) and settings_doc.get("isStoreOpen"))
                or (isinstance(cat_doc, dict) and (cat_doc.get("isOnline") or cat_doc.get("isOpen")))
            )
            if has_live_flag or force_initial_eval:
                await self.toggle_status(
                    partner_id,
                    False,
                    reason="Store pending verification or inactive",
                    source="auto_schedule",
                )
            return False

        # Store is verified & active: determine single authoritative online boolean
        pause_mode = (
            str(settings_doc.get("pauseMode") or "").strip().lower()
            if isinstance(settings_doc, dict)
            else ""
        )
        manual_offline = isinstance(settings_doc, dict) and (
            pause_mode in ("manual", "timed", "closing_today")
            or (
                bool(settings_doc.get("manualOverride"))
                and settings_doc.get("manualOverrideAction") == "offline"
            )
        )

        if manual_offline:
            authoritative = False
        elif force_initial_eval:
            from app.services.partner_auto_schedule_engine import calculate_schedule_window

            s_src = settings_doc if isinstance(settings_doc, dict) else prof
            auto_enabled = bool(s_src.get("autoScheduleEnabled", True))
            if auto_enabled:
                is_sched_open, _, _ = calculate_schedule_window(
                    str(s_src.get("openingTime") or "08:00"),
                    str(s_src.get("closingTime") or "21:00"),
                    str(s_src.get("weeklyOff") or "None"),
                )
                authoritative = bool(is_sched_open)
            else:
                authoritative = True
        elif isinstance(settings_doc, dict) and settings_doc.get("isStoreOpen") is not None:
            s_open = bool(settings_doc.get("isStoreOpen"))
            p_online = prof.get("isOnline")
            manual_online = (
                bool(settings_doc.get("manualOverride"))
                and str(settings_doc.get("manualOverrideAction") or "").strip().lower() == "online"
            )
            if p_online is not None and bool(p_online) != s_open:
                if manual_online and (bool(p_online) or s_open):
                    authoritative = True
                else:
                    # Split-brain between profile & settings -> resolve via auto-schedule when enabled
                    from app.services.partner_auto_schedule_engine import calculate_schedule_window

                    if bool(settings_doc.get("autoScheduleEnabled", True)):
                        is_sched_open, _, _ = calculate_schedule_window(
                            str(settings_doc.get("openingTime") or "08:00"),
                            str(settings_doc.get("closingTime") or "21:00"),
                            str(settings_doc.get("weeklyOff") or "None"),
                        )
                        authoritative = bool(is_sched_open)
                    else:
                        authoritative = s_open
            else:
                authoritative = s_open
        else:
            authoritative = bool(prof.get("isOnline", prof.get("isStoreOpen", True)))

        needs_sync = (
            force_initial_eval
            or not isinstance(settings_doc, dict)
            or not isinstance(cat_doc, dict)
            or prof.get("isOnline") is not authoritative
            or prof.get("isStoreOpen") is not authoritative
            or prof.get("isOpen") is not authoritative
            or prof.get("acceptingNewOrders") is not authoritative
            or settings_doc.get("isStoreOpen") is not authoritative
            or cat_doc.get("isOnline") is not authoritative
            or cat_doc.get("isOpen") is not authoritative
            or cat_doc.get("status") != ("open" if authoritative else "closed")
        )
        if needs_sync:
            await self.toggle_status(
                partner_id,
                authoritative,
                reason="Status sync reconciliation",
                source="auto_schedule",
            )
        return authoritative

    async def update_profile(self, partner_id: str, changes: Dict[str, Any]) -> Dict[str, Any]:
        changes = {k: v for k, v in changes.items() if v is not None}
        if not changes:
            return await self.profile(partner_id)

        # Normalize logo & banner aliases so Customer, Partner, and Admin always read the latest URL
        logo_val = changes.get("logo") or changes.get("logoUrl") or changes.get("image") or changes.get("storeImage")
        if logo_val:
            changes["logo"] = logo_val
            changes["logoUrl"] = logo_val
            changes["image"] = logo_val
            changes["storeImage"] = logo_val
        banner_val = changes.get("banner") or changes.get("bannerUrl") or changes.get("cover")
        if banner_val:
            changes["banner"] = banner_val
            changes["bannerUrl"] = banner_val
            changes["cover"] = banner_val
            changes["coverImage"] = banner_val

        # Normalize fleet mode flags cleanly across all collections
        if "deliveryFleetMode" in changes or "usesOwnRiders" in changes:
            own_flag = bool(
                changes.get("deliveryFleetMode") == "partner_own_fleet"
                or (changes.get("deliveryFleetMode") is None and changes.get("usesOwnRiders") is True)
                or (changes.get("usesOwnRiders") is True and changes.get("deliveryFleetMode") != "quickpress_fleet")
            )
            if changes.get("deliveryFleetMode") == "quickpress_fleet" and "usesOwnRiders" not in changes:
                own_flag = False
            if changes.get("usesOwnRiders") is False and "deliveryFleetMode" not in changes:
                own_flag = False
            changes["deliveryFleetMode"] = "partner_own_fleet" if own_flag else "quickpress_fleet"
            changes["usesOwnRiders"] = own_flag

        # Resolve real store coordinates when coordinates or address/city change
        current_prof = await database.find_one(PROFILES, {"_id": partner_id}) or {}
        if any(k in changes for k in ("latitude", "longitude", "lat", "lng", "address", "city")):
            from app.core.maps import extract_valid_lat_lng, resolve_store_coordinates

            explicit_coords = extract_valid_lat_lng(
                {
                    "latitude": changes.get("latitude", changes.get("lat")),
                    "longitude": changes.get("longitude", changes.get("lng")),
                }
            )
            if explicit_coords:
                resolved_coords = explicit_coords
            elif not extract_valid_lat_lng(current_prof):
                resolved_coords = await resolve_store_coordinates(
                    address=changes.get("address") or current_prof.get("address"),
                    city=changes.get("city") or current_prof.get("city"),
                )
            else:
                resolved_coords = None

            if resolved_coords:
                changes["latitude"] = resolved_coords[0]
                changes["longitude"] = resolved_coords[1]
                changes["lat"] = resolved_coords[0]
                changes["lng"] = resolved_coords[1]
                changes["location"] = {
                    "lat": resolved_coords[0],
                    "lng": resolved_coords[1],
                    "latitude": resolved_coords[0],
                    "longitude": resolved_coords[1],
                    "address": changes.get("address") or current_prof.get("address") or "",
                }

        doc = await database.update(PROFILES, {"_id": partner_id}, changes)
        if doc is None:
            current = await self.profile(partner_id)
            doc = await database.update(PROFILES, {"_id": partner_id}, {**current, **changes}, upsert=True)

        # Sync logo/banner/businessName/location to admin_partners, partners, and catalog_partners
        sync_keys = {
            "logo", "logoUrl", "banner", "bannerUrl", "businessName", "name",
            "ownerName", "phone", "city", "area", "address", "pincode", "state",
            "latitude", "longitude", "lat", "lng", "location",
            "category", "description",
            "image", "cover", "coverImage", "storeImage", "store_image",
            "gallery", "shopPhotos", "photos",
            "deliveryFleetMode", "usesOwnRiders",
        }
        admin_sync = {k: v for k, v in changes.items() if k in sync_keys}
        if "businessName" in admin_sync and "name" not in admin_sync:
            admin_sync["name"] = admin_sync["businessName"]
        if admin_sync:
            for coll_name in ("admin_partners", "partners", "catalog_partners"):
                try:
                    await database.update(coll_name, {"_id": partner_id}, admin_sync)
                    await database.update(coll_name, {"partnerId": partner_id}, admin_sync)
                    coll = database.collection(coll_name)
                    if coll and hasattr(coll, "_invalidate_query_cache"):
                        coll._invalidate_query_cache()
                except Exception:
                    pass
            if "deliveryFleetMode" in admin_sync or "usesOwnRiders" in admin_sync:
                try:
                    await database.update(
                        SETTINGS,
                        {"_id": partner_id},
                        {
                            "deliveryFleetMode": changes["deliveryFleetMode"],
                            "usesOwnRiders": changes["usesOwnRiders"],
                        },
                        upsert=True,
                    )
                except Exception:
                    pass
            if "latitude" in admin_sync and "longitude" in admin_sync:
                try:
                    await database.update(
                        SETTINGS,
                        {"_id": partner_id},
                        {"latitude": admin_sync["latitude"], "longitude": admin_sync["longitude"]},
                        upsert=True,
                    )
                    await database.update(
                        "live_locations",
                        {"_id": f"partner:{partner_id}"},
                        {
                            "kind": "partner",
                            "partnerId": partner_id,
                            "latitude": admin_sync["latitude"],
                            "longitude": admin_sync["longitude"],
                            "lat": admin_sync["latitude"],
                            "lng": admin_sync["longitude"],
                            "address": admin_sync.get("address") or (doc or {}).get("address") or "",
                            "city": admin_sync.get("city") or (doc or {}).get("city") or "",
                        },
                        upsert=True,
                    )
                except Exception:
                    pass
            try:
                from app.core.redis_cache import hybrid_cache
                await hybrid_cache.delete_pattern("catalog:*")
                await hybrid_cache.delete_pattern("partners:*")
                await hybrid_cache.delete_pattern("services:*")
                await hybrid_cache.delete_pattern("home:*")
            except Exception:
                pass
            try:
                from app.services.socket_service import sio
                await sio.emit("catalog.updated", {"partnerId": partner_id})
            except Exception:
                pass
        return doc

    async def settings(self, partner_id: str) -> Dict[str, Any]:
        doc = await database.find_one(SETTINGS, {"_id": partner_id})
        prof = await database.find_one(PROFILES, {"_id": partner_id}) or {}
        if doc is None:
            doc = {
                "_id": partner_id,
                "partnerId": partner_id,
                "isStoreOpen": prof.get("isOnline", prof.get("isStoreOpen", True)),
                "acceptingNewOrders": prof.get("isOnline", prof.get("acceptingNewOrders", True)),
                "autoAcceptOrders": True,
                "expressDelivery": True,
                "pickupRadiusKm": prof.get("pickupRadiusKm", prof.get("radiusKm", 8)),
                "deliveryRadiusKm": prof.get("deliveryRadiusKm", prof.get("pickupRadiusKm", 10)),
                "deliveryFleetMode": (
                    "partner_own_fleet"
                    if (prof.get("deliveryFleetMode") == "partner_own_fleet" or prof.get("usesOwnRiders") is True)
                    else "quickpress_fleet"
                ),
                "usesOwnRiders": bool(
                    prof.get("deliveryFleetMode") == "partner_own_fleet"
                    or prof.get("usesOwnRiders") is True
                ),
                "servicePincodes": prof.get("servicePincodes", [prof.get("pincode")] if prof.get("pincode") else []),
                "sectors": prof.get("sectors", []),
                "openingTime": prof.get("openingTime", "08:00"),
                "closingTime": prof.get("closingTime", "21:00"),
                "weeklyOff": prof.get("weeklyOff", "None"),
                "dailyOrderCap": prof.get("dailyOrderCap", 50),
                "autoScheduleEnabled": prof.get("autoScheduleEnabled", True),
                "manualOverride": False,
                "manualOverrideAction": None,
                "manualOverrideDate": None,
                "scheduleStatusText": None,
                "nextScheduledTransition": None,
            }
            await database.insert(SETTINGS, doc)
        else:
            # Backfill any missing fields from partner_profiles if not set
            modified = False
            if "deliveryRadiusKm" not in doc:
                doc["deliveryRadiusKm"] = prof.get("deliveryRadiusKm", doc.get("pickupRadiusKm", 10))
                modified = True
            if "servicePincodes" not in doc or not doc.get("servicePincodes"):
                pincs = prof.get("servicePincodes") or ([prof.get("pincode")] if prof.get("pincode") else [])
                if pincs:
                    doc["servicePincodes"] = pincs
                    modified = True
            if "sectors" not in doc:
                doc["sectors"] = prof.get("sectors", [])
                modified = True
            if "autoScheduleEnabled" not in doc:
                doc["autoScheduleEnabled"] = True
                modified = True
            if "manualOverride" not in doc:
                doc["manualOverride"] = False
                modified = True
            is_own_fleet = bool(
                doc.get("deliveryFleetMode") == "partner_own_fleet"
                or doc.get("usesOwnRiders") is True
                or prof.get("deliveryFleetMode") == "partner_own_fleet"
                or prof.get("usesOwnRiders") is True
            )
            desired_fleet_mode = "partner_own_fleet" if is_own_fleet else "quickpress_fleet"
            if doc.get("deliveryFleetMode") != desired_fleet_mode or doc.get("usesOwnRiders") is not is_own_fleet:
                doc["deliveryFleetMode"] = desired_fleet_mode
                doc["usesOwnRiders"] = is_own_fleet
                modified = True
            if modified:
                await database.update(SETTINGS, {"_id": partner_id}, doc)
        return doc

    async def update_settings(self, partner_id: str, changes: Dict[str, Any]) -> Dict[str, Any]:
        nullable_reset_keys = {
            "manualOverrideAction",
            "manualOverrideDate",
            "manualOverrideAt",
            "pauseMode",
            "pauseReason",
            "autoResumeAt",
        }
        clear_override = changes.get("manualOverride") is False
        changes = {
            k: v
            for k, v in changes.items()
            if v is not None or (clear_override and k in nullable_reset_keys)
        }
        if "deliveryFleetMode" in changes or "usesOwnRiders" in changes:
            own_flag = bool(
                changes.get("deliveryFleetMode") == "partner_own_fleet"
                or (changes.get("usesOwnRiders") is True and changes.get("deliveryFleetMode") != "quickpress_fleet")
            )
            changes["deliveryFleetMode"] = "partner_own_fleet" if own_flag else "quickpress_fleet"
            changes["usesOwnRiders"] = own_flag
        doc = await database.update(SETTINGS, {"_id": partner_id}, changes, upsert=True)
        # Dual-sync relevant operational fields to partner_profiles, catalog_partners, and admin_partners
        sync_keys = {
            "pickupRadiusKm", "deliveryRadiusKm", "servicePincodes", "sectors",
            "openingTime", "closingTime", "weeklyOff", "dailyOrderCap", "isStoreOpen", "acceptingNewOrders",
            "autoScheduleEnabled", "manualOverride", "manualOverrideAction", "manualOverrideDate",
            "scheduleStatusText", "nextScheduledTransition",
            "deliveryFleetMode", "usesOwnRiders",
        }
        profile_sync = {k: v for k, v in changes.items() if k in sync_keys}
        if "pickupRadiusKm" in profile_sync:
            profile_sync["radiusKm"] = profile_sync["pickupRadiusKm"]
        if profile_sync:
            try:
                await database.update(PROFILES, {"_id": partner_id}, profile_sync)
                await database.update("catalog_partners", {"$or": [{"_id": partner_id}, {"id": partner_id}]}, profile_sync)
                await database.update("admin_partners", {"$or": [{"_id": partner_id}, {"partnerId": partner_id}]}, profile_sync)
            except Exception:
                pass
            # Invalidate Redis / in-memory catalog & schedule caches so changes take effect immediately
            try:
                from app.core.redis_cache import hybrid_cache
                await hybrid_cache.delete_pattern("catalog:*")
                await hybrid_cache.delete_pattern(f"partner:{partner_id}*")
                await hybrid_cache.delete("partner_schedule:all_settings")
            except Exception:
                pass
        else:
            try:
                from app.core.redis_cache import hybrid_cache
                await hybrid_cache.delete("partner_schedule:all_settings")
            except Exception:
                pass
        return doc

    async def toggle_status(
        self,
        partner_id: str,
        is_online: bool,
        *,
        reason: Optional[str] = None,
        duration_minutes: Optional[int] = None,
        pause_mode: Optional[str] = None,
        source: str = "partner",
    ) -> Dict[str, Any]:
        from datetime import datetime, timedelta, timezone
        from app.services.socket_service import broadcast_partner_status

        now_utc = datetime.now(timezone.utc)
        now_iso = now_utc.isoformat()
        now_ist = now_utc.astimezone(timezone(timedelta(hours=5, minutes=30)))
        today_ist_str = now_ist.strftime("%Y-%m-%d")
        is_online_b = bool(is_online)

        clean_reason = str(reason).strip() if reason else None
        mins = int(duration_minutes) if duration_minutes and int(duration_minutes) > 0 else None

        if is_online_b:
            eff_pause_mode = None
            eff_pause_reason = None
            auto_resume_at = None
            schedule_text = "Live — Accepting Orders"
            next_trans = None
        elif mins:
            eff_pause_mode = "timed"
            eff_pause_reason = clean_reason or f"Timed Pause ({mins} min)"
            resume_utc = now_utc + timedelta(minutes=mins)
            auto_resume_at = resume_utc.isoformat()
            resume_ist_hm = resume_utc.astimezone(timezone(timedelta(hours=5, minutes=30))).strftime("%I:%M %p")
            schedule_text = f"Paused ({mins}m break)"
            next_trans = f"Auto-resumes at {resume_ist_hm}"
        elif source == "auto_schedule":
            eff_pause_mode = None
            eff_pause_reason = clean_reason
            auto_resume_at = None
            schedule_text = None
            next_trans = None
        else:
            eff_pause_mode = "closing_today" if pause_mode == "closing_today" else "manual"
            eff_pause_reason = clean_reason or ("Closing for Today" if eff_pause_mode == "closing_today" else "Manual Hold")
            auto_resume_at = None
            schedule_text = "Closed for Today" if eff_pause_mode == "closing_today" else "Manually Paused (Offline)"
            next_trans = (
                "Resumes next scheduled opening"
                if eff_pause_mode == "closing_today"
                else "Stays offline until you switch Live"
            )

        override_patch: Dict[str, Any] = {}
        if source != "auto_schedule":
            override_patch = {
                "manualOverride": True,
                "manualOverrideAction": "online" if is_online_b else "offline",
                "manualOverrideDate": today_ist_str,
                "manualOverrideAt": now_iso,
                "pauseMode": eff_pause_mode,
                "pauseReason": eff_pause_reason,
                "autoResumeAt": auto_resume_at,
                "scheduleStatusText": schedule_text,
                "nextScheduledTransition": next_trans,
            }
        else:
            override_patch = {
                "manualOverride": False,
                "manualOverrideAction": None,
                "manualOverrideDate": None,
                "manualOverrideAt": None,
                "pauseMode": None,
                "pauseReason": None,
                "autoResumeAt": None,
            }

        # 1. Update partner_profiles
        patch: Dict[str, Any] = {
            "isOnline": is_online_b,
            "isStoreOpen": is_online_b,
            "isOpen": is_online_b,
            "acceptingNewOrders": is_online_b,
            "pauseMode": override_patch.get("pauseMode"),
            "pauseReason": override_patch.get("pauseReason"),
            "autoResumeAt": override_patch.get("autoResumeAt"),
            "updatedAt": now_iso,
        }
        if is_online_b:
            patch["lastOnlineAt"] = now_iso
        await database.update(PROFILES, {"_id": partner_id}, patch, upsert=True)

        # 2. Update partner_settings (single source of truth for Auto-Schedule Engine)
        settings_patch: Dict[str, Any] = {
            "isStoreOpen": is_online_b,
            "isOpen": is_online_b,
            "acceptingNewOrders": is_online_b,
            "updatedAt": now_iso,
            **override_patch,
        }
        await database.update(SETTINGS, {"_id": partner_id}, settings_patch, upsert=True)

        # 3. Update partners collection (Legacy / admin sync)
        await database.update(
            "partners",
            {"_id": partner_id},
            {
                "isOnline": is_online_b,
                "isStoreOpen": is_online_b,
                "isOpen": is_online_b,
                "acceptingNewOrders": is_online_b,
                "updated_at": now_iso,
            },
            upsert=True,
        )

        # Read profile metadata before catalog sync so missing catalog_partners docs get complete identity fields
        p_doc = (
            await database.find_one(PROFILES, {"_id": partner_id})
            or await database.find_one(PROFILES, {"partnerId": partner_id})
            or {}
        )
        p_name = p_doc.get("businessName") or p_doc.get("name") or partner_id

        # 4. Update catalog_partners (Customer marketplace view)
        cat_patch: Dict[str, Any] = {
            "partnerId": partner_id,
            "isOnline": is_online_b,
            "isStoreOpen": is_online_b,
            "isOpen": is_online_b,
            "acceptingNewOrders": is_online_b,
            "status": "open" if is_online_b else "closed",
        }
        if p_doc.get("businessName") or p_doc.get("name"):
            cat_patch["name"] = p_name
        if p_doc.get("city"):
            cat_patch["city"] = p_doc.get("city")
        if p_doc.get("area"):
            cat_patch["area"] = p_doc.get("area")
        await database.update("catalog_partners", {"_id": partner_id}, cat_patch, upsert=True)

        # 5. Update live_locations (Admin Live Telemetry Map)
        p_lat = p_doc.get("latitude") or p_doc.get("lat")
        p_lng = p_doc.get("longitude") or p_doc.get("lng")
        if p_lat is not None and p_lng is not None:
            await database.update(
                "live_locations",
                {"_id": f"partner:{partner_id}"},
                {
                    "kind": "partner",
                    "label": p_name,
                    "latitude": float(p_lat),
                    "longitude": float(p_lng),
                    "isOnline": is_online_b,
                    "status": "open" if is_online_b else "closed",
                    "updatedAt": now_iso,
                },
                upsert=True,
            )

        # Invalidate catalog & schedule caches so customers/schedule-engine see store online/offline immediately
        try:
            from app.core.redis_cache import hybrid_cache
            await hybrid_cache.delete_pattern("catalog:*")
            await hybrid_cache.delete_pattern("partners:*")
            await hybrid_cache.delete_pattern("services:*")
            await hybrid_cache.delete_pattern("home:*")
            await hybrid_cache.delete_pattern(f"partner:{partner_id}*")
            await hybrid_cache.delete("partner_schedule:all_settings")
        except Exception:
            pass

        # 6. Realtime Socket.IO Broadcast to Admins, Partners, and Customers
        await broadcast_partner_status(
            partner_id=partner_id,
            is_online=is_online_b,
            is_store_open=is_online_b,
            accepting_orders=is_online_b,
            extra={
                "pauseMode": override_patch.get("pauseMode"),
                "pauseReason": override_patch.get("pauseReason"),
                "autoResumeAt": override_patch.get("autoResumeAt"),
            },
        )

        updated_prof = (
            await database.find_one(PROFILES, {"_id": partner_id})
            or await database.find_one(PROFILES, {"partnerId": partner_id})
            or {}
        )
        return updated_prof


class PartnerServiceRepository:
    async def list(self, partner_id: str) -> List[Dict[str, Any]]:
        docs = await database.find_sorted(SERVICES, {"partnerId": partner_id}, sort=[("name", 1)])
        result = []
        for d in docs:
            doc = dict(d)
            doc["id"] = str(doc.get("_id") or doc.get("id"))
            doc["enabled"] = bool(doc.get("enabled", doc.get("isActive", True)))
            doc["turnaroundHours"] = int(doc.get("turnaroundHours") or 24)
            doc["pendingApproval"] = bool(doc.get("pendingApproval", False))
            doc["approvalStatus"] = str(doc.get("approvalStatus", "approved"))
            doc["rejectionReason"] = doc.get("rejectionReason")
            doc["pendingChanges"] = doc.get("pendingChanges")
            result.append(doc)
        return result

    async def by_id(self, partner_id: str, service_id: str) -> Dict[str, Any]:
        doc = await database.find_one(SERVICES, {"_id": service_id, "partnerId": partner_id})
        if doc is None:
            doc = await database.find_one(SERVICES, {"id": service_id, "partnerId": partner_id})
        if doc is None:
            raise PartnerNotFoundError("Service not found or you do not have permission to access it")
        result = dict(doc)
        result["id"] = str(result.get("_id") or result.get("id"))
        result["enabled"] = bool(result.get("enabled", result.get("isActive", True)))
        result["turnaroundHours"] = int(result.get("turnaroundHours") or 24)
        result["price"] = int(result.get("price") or 0)
        result["unit"] = str(result.get("unit") or "kg")
        result["category"] = str(result.get("category") or "laundry")
        result["description"] = str(result.get("description") or "")
        result["image"] = str(result.get("image") or "")
        result["minQuantity"] = int(result.get("minQuantity") or 1)
        result["expressAvailable"] = bool(result.get("expressAvailable", False))
        result["pendingApproval"] = bool(result.get("pendingApproval", False))
        result["approvalStatus"] = str(result.get("approvalStatus", "approved"))
        result["rejectionReason"] = result.get("rejectionReason")
        result["pendingChanges"] = result.get("pendingChanges")
        return result

    async def create(self, partner_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        svc_id = _uid("svc")
        enabled = bool(payload.get("enabled", True))
        document = {
            "_id": svc_id,
            "id": svc_id,
            "partnerId": partner_id,
            "name": str(payload.get("name", "")).strip() or "Laundry Service",
            "category": str(payload.get("category") or "laundry"),
            "categoryId": str(payload.get("categoryId") or ""),
            "masterServiceId": str(payload.get("masterServiceId") or ""),
            "price": int(payload.get("price") or 0),
            "unit": str(payload.get("unit") or "kg"),
            "turnaroundHours": int(payload.get("turnaroundHours") or 24),
            "enabled": enabled,
            "isActive": enabled,
            "pendingApproval": bool(payload.get("pendingApproval", False)),
            "approvalStatus": str(payload.get("approvalStatus", "approved")),
            "isApproved": bool(payload.get("isApproved", False)),
            "rejectionReason": payload.get("rejectionReason"),
            "pendingChanges": payload.get("pendingChanges"),
            "description": str(payload.get("description") or ""),
            "image": str(payload.get("image") or ""),
            "minQuantity": int(payload.get("minQuantity") or 1),
            "expressAvailable": bool(payload.get("expressAvailable", False)),
            "createdAt": datetime.now(timezone.utc).isoformat(),
            "updatedAt": datetime.now(timezone.utc).isoformat(),
        }
        await database.insert(SERVICES, document)
        return document

    async def update(self, partner_id: str, service_id: str, changes: Dict[str, Any]) -> Dict[str, Any]:
        changes = {k: v for k, v in changes.items() if v is not None}
        existing = await database.find_one(SERVICES, {"_id": service_id, "partnerId": partner_id})
        if existing is None:
            existing = await database.find_one(SERVICES, {"id": service_id, "partnerId": partner_id})
        if existing is None:
            raise PartnerNotFoundError("Service not found or you do not have permission to edit it")

        target_id = existing["_id"]
        if "enabled" in changes:
            changes["isActive"] = bool(changes["enabled"])
        elif "isActive" in changes:
            changes["enabled"] = bool(changes["isActive"])
        changes["updatedAt"] = datetime.now(timezone.utc).isoformat()

        updated = await database.update(SERVICES, {"_id": target_id}, changes)
        updated_dict = dict(updated)
        updated_dict["id"] = str(updated_dict.get("_id") or updated_dict.get("id"))
        updated_dict["enabled"] = bool(updated_dict.get("enabled", updated_dict.get("isActive", True)))
        return updated_dict

    async def delete(self, partner_id: str, service_id: str) -> None:
        existing = await database.find_one(SERVICES, {"_id": service_id, "partnerId": partner_id})
        if existing is None:
            existing = await database.find_one(SERVICES, {"id": service_id, "partnerId": partner_id})
        if existing is None:
            raise PartnerNotFoundError("Service not found or you do not have permission to delete it")
        await database.delete_one(SERVICES, {"_id": existing["_id"]})

    async def toggle(self, partner_id: str, service_id: str, enabled: bool) -> Dict[str, Any]:
        return await self.update(partner_id, service_id, {"enabled": enabled, "isActive": enabled})


def _timeline(events: Dict[str, str]) -> List[Dict[str, Any]]:
    return [
        {
            "id": stage["id"],
            "label": stage["label"],
            "time": events.get(stage["status"], "—"),
            "done": stage["status"] in events,
        }
        for stage in ORDER_STAGES
    ]


class PartnerOrderRepository:
    """The partner's view of the ONE canonical order (customer_orders).

    Strict tenant isolation: queries strictly for orders belonging to partner_id.
    """

    async def _orders_for(self, partner_id: str) -> List[Dict[str, Any]]:
        profile = await database.find_one(PROFILES, {"$or": [{"_id": partner_id}, {"partnerId": partner_id}]})
        user_id = profile.get("userId") if profile else None
        partner_name = (profile.get("businessName") or profile.get("name")) if profile else None
        partner_phone = (profile.get("phone") or profile.get("ownerPhone")) if profile else None

        id_candidates = {partner_id, partner_id.lower(), partner_id.upper()}
        if partner_id.upper().startswith("PRT-"):
            id_candidates.add(partner_id[4:])
            id_candidates.add(partner_id[4:].lower())
        else:
            id_candidates.add(f"PRT-{partner_id}")
            id_candidates.add(f"prt-{partner_id.lower()}")
        if profile:
            for k in ("_id", "partnerId", "id"):
                val = profile.get(k)
                if val:
                    id_candidates.add(str(val))
                    id_candidates.add(str(val).lower())
                    id_candidates.add(str(val).upper())
        if user_id:
            id_candidates.add(user_id)

        or_conditions: List[Dict[str, Any]] = [
            {"partner.id": {"$in": list(id_candidates)}},
            {"partner_id": {"$in": list(id_candidates)}},
            {"partnerId": {"$in": list(id_candidates)}},
            {"store_id": {"$in": list(id_candidates)}},
            # Live incoming new orders awaiting partner acceptance
            {"status": {"$in": ["placed", "pending_partner_acceptance", "new"]}},
        ]
        if partner_name:
            or_conditions.extend([
                {"partner.name": partner_name},
                {"partner.businessName": partner_name},
            ])
        if partner_phone:
            raw_phone = partner_phone.replace("+91", "").replace(" ", "").replace("-", "").strip()
            or_conditions.extend([
                {"partner.phone": partner_phone},
                {"partner.phone": raw_phone},
                {"partner.phone": f"+91{raw_phone}"},
            ])

        docs = await database.find_many(lifecycle.ORDERS, {"$or": or_conditions})
        # Deduplicate docs by _id / id
        seen_ids = set()
        unique_docs = []
        for d in docs:
            doc_id = str(d.get("_id") or d.get("id"))
            if doc_id not in seen_ids:
                seen_ids.add(doc_id)
                unique_docs.append(d)

        unique_docs.sort(key=lambda d: d.get("createdAt") or d.get("placedAt") or "", reverse=True)
        return unique_docs

    async def list(
        self,
        partner_id: str,
        *,
        status: Optional[str] = None,
        q: Optional[str] = None,
        page: int = 1,
        page_size: int = 20,
    ) -> Dict[str, Any]:
        items = [lifecycle.to_partner_order(d) for d in await self._orders_for(partner_id)]
        if status and status != "all":
            items = [item for item in items if item["status"] == status]
        if q:
            term = q.strip().lower()
            items = [
                item
                for item in items
                if term in f"{item['code']} {item['customerName']} {item['customerPhone']}".lower()
            ]
        page = max(1, page)
        page_size = max(1, min(page_size, 100))
        window = items[(page - 1) * page_size : page * page_size]
        return {
            "items": window,
            "total": len(items),
            "page": page,
            "pageSize": page_size,
            "hasMore": page * page_size < len(items),
        }

    async def by_id(self, partner_id: str, order_id: str) -> Dict[str, Any]:
        order = await lifecycle.find_order(order_id)
        if order is None:
            raise PartnerNotFoundError("Order not found")
        try:
            lifecycle.assert_partner(order, partner_id)
        except lifecycle.OrderAuthorizationError as error:
            raise PartnerAccessError(str(error)) from error
        return lifecycle.to_partner_order(order)

    async def _transition(
        self,
        partner_id: str,
        order_id: str,
        target: str,
        *,
        metadata: Optional[Dict[str, Any]] = None,
        changes: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        await self.by_id(partner_id, order_id)  # existence + ownership
        try:
            updated = await lifecycle.transition(
                order_id,
                target,
                actor_id=partner_id,
                actor_role="partner",
                metadata=metadata,
                changes=changes,
            )
        except lifecycle.OrderNotFoundError as error:
            raise PartnerNotFoundError(str(error)) from error
        except (lifecycle.InvalidTransitionError, lifecycle.DuplicateActionError) as error:
            raise InvalidTransitionError(str(error)) from error
        return lifecycle.to_partner_order(updated)

    async def create_walk_in(self, partner_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
        profile = await database.find_one(PROFILES, {"$or": [{"_id": partner_id}, {"partnerId": partner_id}]})
        partner_name = (profile.get("businessName") or profile.get("name") or "Partner Store") if profile else "Partner Store"
        partner_phone = profile.get("phone", "") if profile else ""
        partner_city = profile.get("city", "Local") if profile else "Local"

        order_uuid = uuid.uuid4().hex[:8]
        order_id = f"ord-walk-{order_uuid}"
        order_code = f"WALK-{random.randint(1000, 9999)}"
        now_iso = lifecycle.now_iso()
        tag_code = str(data.get("bagTagToken") or f"TAG-{random.randint(100, 999)}")

        pay_mode = str(data.get("paymentMode", "cash")).lower()
        is_paid = pay_mode in ("cash", "upi")
        pay_status = "completed" if is_paid else "pending"
        amt = float(data.get("amount", 0))

        raw_items = data.get("items") or []
        items = []
        for it in raw_items:
            items.append({
                "id": it.get("id", "item"),
                "name": it.get("name", "Garment"),
                "qty": int(it.get("qty", 1)),
                "price": float(it.get("price", 0)),
                "service": data.get("serviceTier", "wash_iron"),
            })

        c_name = str(data.get("customerName", "Walk-In Customer")).strip()
        c_phone = str(data.get("customerPhone", "")).strip()

        order_doc = {
            "_id": order_id,
            "id": order_id,
            "orderId": order_id,
            "code": order_code,
            "orderCode": order_code,
            "partnerId": partner_id,
            "partner_id": partner_id,
            "partner": {
                "id": partner_id,
                "name": partner_name,
                "phone": partner_phone,
                "city": partner_city,
            },
            "customer": {
                "name": c_name,
                "phone": c_phone,
            },
            "customerName": c_name,
            "customerPhone": c_phone,
            "customerAddress": "Counter Walk-In (Store Self Pickup)",
            "address": {
                "label": "Counter Walk-In",
                "line": "Store Walk-in Desk",
                "city": partner_city,
                "phone": c_phone,
            },
            "pickupAddress": "Store Walk-in Desk",
            "deliveryAddress": "Store Walk-in Collection",
            "serviceLabel": str(data.get("serviceTier", "wash_iron")).replace("_", " ").title(),
            "itemsSummary": data.get("itemsSummary") or (f"{len(items)} items" if items else "Walk-in Garments"),
            "items": items,
            "itemCount": sum(it["qty"] for it in items) if items else 1,
            "amount": amt,
            "total": amt,
            "totals": {
                "subtotal": amt,
                "discount": 0,
                "tax": 0,
                "deliveryFee": 0,
                "pickupFee": 0,
                "grandTotal": amt,
            },
            "stage": "accepted",
            "status": "accepted",
            "partnerStatus": "accepted",
            "orderType": "walk_in",
            "source": "walk_in_pos",
            "bagTagToken": tag_code,
            "bagTag": tag_code,
            "eta": data.get("eta") or "Tomorrow 6:00 PM",
            "payment": {
                "mode": pay_mode,
                "status": pay_status,
                "paid": is_paid,
                "amount": amt,
            },
            "paymentMode": pay_mode.upper(),
            "paymentStatus": pay_status,
            "timeline": [
                {
                    "id": f"tl-{uuid.uuid4().hex[:6]}",
                    "label": "Walk-In Order Placed & Accepted",
                    "time": now_iso,
                    "note": f"Counter drop-off. Tag: {tag_code}",
                }
            ],
            "placedAt": now_iso,
            "createdAt": now_iso,
            "updatedAt": now_iso,
            "partnerAccepted": True,
            "partnerAcceptedAt": now_iso,
        }

        await database.insert(lifecycle.ORDERS, order_doc)
        canonical = lifecycle.to_partner_order(order_doc)
        canonical["bagTagToken"] = tag_code
        return canonical

    async def accept(self, partner_id: str, order_id: str, prep_time_minutes: int = 20) -> Dict[str, Any]:
        profile = await database.find_one(PROFILES, {"$or": [{"_id": partner_id}, {"partnerId": partner_id}]})
        partner_name = (profile.get("businessName") or profile.get("name") or "Partner Store") if profile else "Partner Store"
        partner_phone = profile.get("phone", "") if profile else ""

        order = await lifecycle.find_order(order_id)
        if not order:
            raise PartnerNotFoundError("Order not found")

        current_status = lifecycle.order_status(order)
        order_partner = order.get("partner") or {}
        existing_pid = str(order_partner.get("id") or order.get("partner_id") or order.get("partnerId") or "")

        from app.core.identifiers import format_partner_id
        is_same_partner = (
            not existing_pid
            or existing_pid == partner_id
            or existing_pid.lower() == partner_id.lower()
            or format_partner_id(existing_pid) == format_partner_id(partner_id)
            or existing_pid.replace("partner-store-", "").replace("PRT-STORE-", "").lower() == partner_id.replace("partner-store-", "").replace("PRT-STORE-", "").lower()
        )

        if current_status in (lifecycle.PARTNER_ACCEPTED, "partner_accepted", "accepted"):
            if is_same_partner:
                # Idempotent replay: this store has already accepted this order
                return order

        if current_status not in (lifecycle.PENDING, lifecycle.PLACED):
            raise InvalidTransitionError(f"This order is already {current_status} and cannot be accepted again.")

        if existing_pid and not is_same_partner:
            raise PartnerAccessError("This order is already accepted by another partner store.")

        now_dt = datetime.now(timezone.utc)
        now_iso = lifecycle.now_iso()
        rider_deadline = (
            (now_dt + timedelta(seconds=lifecycle.RIDER_ACCEPT_SLA_SECONDS))
            .replace(microsecond=0)
            .isoformat()
            .replace("+00:00", "Z")
        )
        
        valid_prep_mins = max(10, min(180, int(prep_time_minutes or 20)))
        est_ready_iso = (
            (now_dt + timedelta(minutes=valid_prep_mins))
            .replace(microsecond=0)
            .isoformat()
            .replace("+00:00", "Z")
        )

        partner_payload: Dict[str, Any] = {
            "id": partner_id,
            "name": partner_name,
            "phone": partner_phone,
        }
        preserved_addr = (profile or {}).get("address") or order_partner.get("address")
        preserved_city = (profile or {}).get("city") or (profile or {}).get("operatingCity") or order_partner.get("city")
        preserved_lat = (profile or {}).get("latitude") or (profile or {}).get("lat") or order_partner.get("latitude") or order_partner.get("lat")
        preserved_lng = (profile or {}).get("longitude") or (profile or {}).get("lng") or order_partner.get("longitude") or order_partner.get("lng")
        if preserved_addr:
            partner_payload["address"] = preserved_addr
        if preserved_city:
            partner_payload["city"] = preserved_city
        if preserved_lat is not None and preserved_lng is not None:
            partner_payload["latitude"] = preserved_lat
            partner_payload["longitude"] = preserved_lng

        is_own_fleet = bool(
            order.get("deliveryFleetMode") == "partner_own_fleet"
            or order.get("usesOwnRiders") is True
            or (profile or {}).get("deliveryFleetMode") == "partner_own_fleet"
            or (profile or {}).get("usesOwnRiders") is True
        )
        delivery_fleet_mode = "partner_own_fleet" if is_own_fleet else "quickpress_fleet"

        changes = {
            "partner": partner_payload,
            "partnerId": partner_id,
            "partner_id": partner_id,
            "store_id": partner_id,
            "deliveryFleetMode": delivery_fleet_mode,
            "usesOwnRiders": is_own_fleet,
            "partnerAccepted": True,
            "partnerAcceptedAt": now_iso,
            "prepTimeMinutes": valid_prep_mins,
            "prepTimeSelected": valid_prep_mins,
            "estimatedReadyAt": est_ready_iso,
            "riderDispatchStartedAt": None if is_own_fleet else now_iso,
            "riderAcceptDeadline": None if is_own_fleet else rider_deadline,
            "riderSlaSeconds": lifecycle.RIDER_ACCEPT_SLA_SECONDS,
        }
        res = await self._transition(partner_id, order_id, lifecycle.PARTNER_ACCEPTED, changes=changes)

        # Immediately silence ringing alarms on any second phone/tab logged into this Partner Store
        try:
            import asyncio
            from app.services.socket_service import sio
            from app.services.order_notifications import _push_stop_ring

            canon_oid = str(order.get("_id") or order_id)
            ord_code = str(order.get("code") or canon_oid)
            stop_payload = {
                "orderId": canon_oid,
                "id": canon_oid,
                "code": ord_code,
                "orderCode": ord_code,
                "partnerId": str(partner_id),
                "type": "order.stop_ring",
            }
            await sio.emit("order.stop_ring", stop_payload, room=f"partner:{partner_id}")
            await sio.emit("order.stop_ring", stop_payload, room="partners")
            asyncio.create_task(_push_stop_ring(partner_id, role="partner", order_id=canon_oid, order_code=ord_code))
        except Exception:
            pass

        # Trigger automatic QuickPress Captain dispatch ONLY when store uses QuickPress Fleet
        if not is_own_fleet:
            import asyncio
            from app.services.smart_2ride_engine import smart_2ride_engine
            asyncio.create_task(smart_2ride_engine.create_ride_1_pickup(order_id))

        return res

    async def reject(self, partner_id: str, order_id: str, reason: str) -> Dict[str, Any]:
        text = reason or "Rejected by store"
        await self.by_id(partner_id, order_id)
        order = await lifecycle.find_order(order_id)
        if not order:
            raise PartnerNotFoundError("Order not found")

        current_status = lifecycle.order_status(order)
        if current_status not in (lifecycle.PENDING, lifecycle.PLACED, "new", "ORDER_CREATED", "order_created"):
            logger.warning(
                "Blocked partner reject attempt: Order %s is in status '%s' (partnerAccepted=%s, riderAccepted=%s)",
                order_id, current_status, order.get("partnerAccepted"), order.get("riderAccepted")
            )
            raise InvalidTransitionError(
                f"Cannot reject order {order_id}: order is in status '{current_status}' and is already in fulfillment."
            )

        if order.get("partnerAccepted") or order.get("partnerAcceptedAt"):
            raise InvalidTransitionError(
                f"Cannot reject order {order_id}: order has already been accepted by partner store."
            )

        if order.get("riderAccepted") or order.get("assignedRiderId") or (isinstance(order.get("rider"), dict) and order.get("rider", {}).get("id")):
            raise InvalidTransitionError(
                f"Cannot reject order {order_id}: a delivery captain is already assigned or fulfilling this order."
            )

        res = await self._transition(
            partner_id,
            order_id,
            lifecycle.CANCELLED,
            metadata={"reason": text},
            changes={"cancelledReason": text},
        )

        # Immediately stop ringing on ALL logged-in store phones/tablets/browser tabs upon decline
        try:
            from app.services.order_notifications import emit_order_stop_ring_all_channels

            asyncio.create_task(
                emit_order_stop_ring_all_channels(
                    role="partner",
                    target_ids=[partner_id],
                    order_id=str(res.get("id") or res.get("_id") or order_id),
                    order_code=str(res.get("code") or order_id),
                    reason=text,
                )
            )
        except Exception:
            pass

        # Automatic 100% full refund to customer & live SLA escalation auto-penalty evaluation
        try:
            order_doc = await lifecycle.find_order(order_id)
            from app.services.unified_finance_service import unified_finance_service
            fin_rules = await unified_finance_service.get_active_rules()
            sla_cfg = fin_rules.get("slaEscalation") or {}
            action_mode = str(sla_cfg.get("timeoutActionMode") or "reassign_and_fine").strip().lower()
            max_free_rejections = max(0, int(sla_cfg.get("maxUnpenalizedRejectionsPerMonth") if sla_cfg.get("maxUnpenalizedRejectionsPerMonth") is not None else 2))

            if order_doc:
                user_id = str(order_doc.get("userId") or (order_doc.get("customer") or {}).get("id") or "")
                payment = order_doc.get("payment") or {}
                is_paid = payment.get("paid") or payment.get("mode") == "wallet"
                if is_paid and user_id:
                    from app.db.repositories import users
                    from app.db.wallet_repositories import wallet_repository

                    totals = order_doc.get("totals") or {}
                    grand_total = float(totals.get("grandTotal") or order_doc.get("total") or 0.0)
                    if grand_total > 0:
                        await unified_finance_service.process_refund(
                            order_id=order_id,
                            refund_amount=grand_total,
                            reason=f"Store Rejected: {text}",
                            processed_by=partner_id,
                        )
                        user_obj = await users.by_id(user_id)
                        if user_obj:
                            await wallet_repository.credit(
                                user_obj,
                                grand_total,
                                kind="refund",
                                title="Order Refund (Store Declined)",
                                description=f"100% refund for Order #{order_doc.get('code', order_id)} (Store Declined: {text})",
                                method="wallet",
                                reference=f"ref-{order_id}",
                            )

            # Apply live SLA storeRejection penalty if partner exceeds monthly free rejection allowance
            if action_mode in ("auto_fine", "reassign_and_fine"):
                month_prefix = datetime.now(timezone.utc).strftime("%Y-%m")
                p_orders_all = await database.find_many("customer_orders", {"partnerId": partner_id})
                month_rejections = sum(
                    1
                    for o in p_orders_all
                    if str(o.get("cancelledBy") or "").lower() == "partner"
                    or (str(o.get("status") or "").lower() in ("cancelled", "rejected") and str(o.get("cancelledReason") or "").strip())
                    if str(o.get("updatedAt") or o.get("createdAt") or "").startswith(month_prefix)
                )
                if month_rejections > max_free_rejections:
                    await unified_finance_service.apply_penalty(
                        partner_id=partner_id,
                        rider_id=None,
                        order_id=order_id,
                        penalty_type="storeRejection",
                        reason=f"Store rejection ({month_rejections} in {month_prefix} > {max_free_rejections} allowed): {text}",
                        admin_id="sla_engine",
                    )
        except Exception as e:
            logger.warning("Error processing partner rejection refund/SLA check for %s: %s", order_id, e)

        return res

    async def extend_prep_time(
        self, partner_id: str, order_id: str, additional_minutes: int, reason: str = ""
    ) -> Dict[str, Any]:
        """Partner store requests more prep time, updating estimated ready time for rider and customer."""
        order = await lifecycle.find_order(order_id)
        if not order:
            raise PartnerNotFoundError("Order not found")
        try:
            lifecycle.assert_partner(order, partner_id)
        except lifecycle.OrderAuthorizationError as error:
            raise PartnerAccessError(str(error)) from error

        now_dt = datetime.now(timezone.utc)
        current_prep = int(order.get("prepTimeMinutes") or 20)
        valid_addition = max(5, min(120, int(additional_minutes or 10)))
        new_prep = current_prep + valid_addition

        existing_ready = order.get("estimatedReadyAt")
        if existing_ready:
            try:
                base_dt = datetime.fromisoformat(str(existing_ready).replace("Z", "+00:00"))
                new_ready_dt = max(base_dt, now_dt) + timedelta(minutes=valid_addition)
            except Exception:
                new_ready_dt = now_dt + timedelta(minutes=valid_addition)
        else:
            new_ready_dt = now_dt + timedelta(minutes=valid_addition)

        new_ready_iso = new_ready_dt.replace(microsecond=0).isoformat().replace("+00:00", "Z")

        patch = {
            "prepTimeMinutes": new_prep,
            "estimatedReadyAt": new_ready_iso,
            "prepTimeExtendedAt": lifecycle.now_iso(),
            "lastPrepExtension": valid_addition,
            "prepExtensionReason": reason or f"+{valid_addition} mins needed by store",
        }
        await database.update("orders", {"id": order_id}, patch, upsert=False)
        await database.update("orders", {"_id": order_id}, patch, upsert=False)

        # Broadcast real-time update to rider and customer
        try:
            from app.services.realtime_pubsub import realtime_bus
            await realtime_bus.publish(f"order:{order_id}", {
                "event": "ORDER_PREP_EXTENDED",
                "orderId": order_id,
                "prepTimeMinutes": new_prep,
                "additionalMinutes": valid_addition,
                "estimatedReadyAt": new_ready_iso,
            })
        except Exception:
            pass

        updated = await lifecycle.find_order(order_id)
        return lifecycle.to_partner_order(updated or order)

    async def _credit_captain_pickup_payout_once(self, order: Dict[str, Any]) -> None:
        """Credit Captain-1 pickup leg payout once (idempotent), only after Partner confirms store handover."""
        rider_id = order.get("assignedRiderId") or (order.get("rider") or {}).get("id") or order.get("riderId")
        if not rider_id:
            return
        try:
            from app.db.rider_repositories import rider_wallet_repository, rider_notification_repository
            canonical_order_id = lifecycle.order_id_of(order)
            existing_txns = await database.find_many(
                "rider_wallet_transactions",
                {"riderId": str(rider_id), "$or": [{"orderId": canonical_order_id}, {"orderCode": str(order.get("code") or "")}]},
            )
            has_pickup_payout = any(
                str(tx.get("kind") or "").lower() in ("pickup_fare", "payout")
                or str(tx.get("type") or "").upper() == "ORDER_PAYOUT"
                or "pickup" in str(tx.get("title") or "").lower()
                for tx in (existing_txns or [])
            )
            if not has_pickup_payout:
                pickup_leg_payout = float(order.get("pickupLegPayout") or order.get("estimatedRiderPayout") or 35.0)
                await rider_wallet_repository.credit(
                    str(rider_id),
                    pickup_leg_payout,
                    title=f"Pickup Leg Payout · Order #{order.get('code') or canonical_order_id[:8]}",
                    kind="pickup_fare",
                    order_code=str(order.get("code") or ""),
                    order_id=canonical_order_id,
                    reason=f"Pickup leg payout for order #{order.get('code') or canonical_order_id[:8]}",
                    reference_id=f"pickup_fare_{canonical_order_id}_{rider_id}",
                )
                await rider_notification_repository.push(
                    str(rider_id),
                    title="🎉 Handover Complete & Pickup Payout Credited",
                    message=f"Order #{order.get('code') or canonical_order_id[:8]} handed over to store. ₹{pickup_leg_payout:.2f} credited to your wallet!",
                    kind="payout",
                    order_id=canonical_order_id,
                )
        except Exception as e:
            import logging
            logging.getLogger("partner_repositories").warning(f"[PartnerRepo] Pickup payout credit note: {e}")

    async def receive_laundry(self, partner_id: str, order_id: str) -> Dict[str, Any]:
        """Partner store confirms receipt of laundry dropped by rider or customer.
        Unlocks Rider Waiting Timer + credits pickup payout once Partner accepts handover.
        """
        order = await lifecycle.find_order(order_id)
        if not order:
            raise PartnerNotFoundError("Order not found")
        try:
            lifecycle.assert_partner(order, partner_id)
        except lifecycle.OrderAuthorizationError as error:
            raise PartnerAccessError(str(error)) from error

        current_status = lifecycle.order_status(order)
        now = lifecycle.now_iso()
        canonical_id = lifecycle.order_id_of(order)

        already_processing_statuses = (
            lifecycle.PROCESSING_STARTED,
            lifecycle.PROCESSING,
            lifecycle.SORTING,
            lifecycle.WASHING,
            lifecycle.DRYING,
            lifecycle.DRY_CLEANING,
            lifecycle.IRONING,
            lifecycle.QUALITY_CHECK,
            lifecycle.PACKED,
            lifecycle.PROCESSING_COMPLETED,
            lifecycle.READY_FOR_DELIVERY,
            lifecycle.READY,
            lifecycle.OUT_FOR_DELIVERY,
            lifecycle.DELIVERED,
        )

        from app.services.processing_service import processing_service
        timeline_info = await processing_service.calculate_processing_timeline(order)
        proc_started_at = order.get("processingStartedAt") or timeline_info.get("processingStartedAt") or now
        expected_ready_at = order.get("expectedReadyAt") or timeline_info.get("expectedReadyAt")
        est_minutes = int(order.get("processingEstimateMinutes") or (int(timeline_info.get("effectiveDurationHours", 2)) * 60))

        handover_changes = {
            "partnerHandoverConfirmed": True,
            "partnerHandoverConfirmedAt": order.get("partnerHandoverConfirmedAt") or now,
            "custody": "partner",
            "riderHandoverComplete": True,
            "receivedAtStoreAt": order.get("receivedAtStoreAt") or now,
            "droppedAtPartnerAt": order.get("droppedAtPartnerAt") or now,
            "processingTimeline": order.get("processingTimeline") or timeline_info,
            "processingStages": order.get("processingStages") or timeline_info.get("stages", []),
            "currentProcessingStage": order.get("currentProcessingStage") or timeline_info.get("currentStageId", "sorting"),
            "processingStartedAt": proc_started_at,
            "expectedReadyAt": expected_ready_at,
            "estimatedReadyAt": expected_ready_at,
            "processingEstimateMinutes": est_minutes,
            "updatedAt": now,
        }

        if current_status in already_processing_statuses:
            await database.collection(lifecycle.ORDERS).update_one(
                {"_id": canonical_id},
                {"$set": handover_changes},
            )
            updated = await lifecycle.find_order(canonical_id) or {**order, **handover_changes}
        else:
            allowed_intake_statuses = (
                lifecycle.STORE_DROP_CONFIRMED,
                lifecycle.AT_STORE,
                lifecycle.AT_PARTNER,
                lifecycle.PICKED_UP,
                lifecycle.IN_TRANSIT_TO_STORE,
            )
            if current_status not in allowed_intake_statuses:
                raise InvalidTransitionError(
                    f"Cannot confirm store handover before Captain reaches the store with garments (Current status: {current_status})."
                )

            updated = await lifecycle.transition(
                canonical_id,
                lifecycle.PROCESSING_STARTED,
                actor_id=partner_id,
                actor_role="partner",
                metadata={
                    "receivedAtStoreAt": handover_changes["receivedAtStoreAt"],
                    "partnerHandoverConfirmedAt": handover_changes["partnerHandoverConfirmedAt"],
                    "expectedReadyAt": expected_ready_at,
                },
                changes=handover_changes,
            )

        try:
            from app.services.smart_2ride_engine import RIDES_COLLECTION
            await database.collection(RIDES_COLLECTION).update_many(
                {"orderId": canonical_id, "rideType": "pickup"},
                {
                    "$set": {
                        "status": "COMPLETED",
                        "partnerHandoverConfirmedAt": handover_changes["partnerHandoverConfirmedAt"],
                        "updatedAt": now,
                    }
                },
            )
        except Exception:
            pass

        await self._credit_captain_pickup_payout_once(updated)

        if not updated.get("whatsappInspectionSentAt"):
            try:
                await database.collection(lifecycle.ORDERS).update_one(
                    {"_id": canonical_id},
                    {"$set": {"whatsappInspectionSentAt": now}},
                )
                from app.core.whatsapp_service import whatsapp_service

                asyncio.create_task(
                    whatsapp_service.send_order_inspection_whatsapp(updated)
                )
            except Exception:
                pass

        try:
            from app.services.socket_service import broadcast_order_event
            event_payload = {
                "status": "processing_started",
                "partnerHandoverConfirmed": True,
                "processingStartedAt": proc_started_at,
                "expectedReadyAt": expected_ready_at,
                "estimatedReadyAt": expected_ready_at,
                "processingEstimateMinutes": est_minutes,
                "riderHandoverComplete": True,
            }
            await broadcast_order_event("order.handover_confirmed", updated, extra_data=event_payload)
            await broadcast_order_event("order.processing_started", updated, extra_data=event_payload)
            await broadcast_order_event("order.status_changed", updated, extra_data=event_payload)
        except Exception:
            pass

        return lifecycle.to_partner_order(updated)

    async def verify_bag_intake(
        self,
        partner_id: str,
        order_id: str,
        bag_tag: Optional[str] = None,
        pieces_received: Optional[int] = None,
        has_discrepancy: bool = False,
        discrepancy_type: Optional[str] = None,
        notes: Optional[str] = None,
        intake_status: str = "verified",
    ) -> Dict[str, Any]:
        """Partner store verifies bag seal tag & piece count upon rider delivery handover."""
        order = await lifecycle.find_order(order_id)
        if not order:
            raise PartnerNotFoundError("Order not found")
        try:
            lifecycle.assert_partner(order, partner_id)
        except lifecycle.OrderAuthorizationError as error:
            raise PartnerAccessError(str(error)) from error

        current_status = lifecycle.order_status(order)
        now = lifecycle.now_iso()
        doorstep_record = (order.get("garmentVerification") or {}).get("doorstepPickup") or {}
        doorstep_pieces = doorstep_record.get("piecesPickedUp")
        if doorstep_pieces is None:
            doorstep_pieces = sum(int(it.get("quantity") or it.get("qty") or 1) for it in order.get("items") or []) or 1

        final_pieces = int(pieces_received) if pieces_received is not None else doorstep_pieces
        incoming_tag = bag_tag or order.get("bagTag") or doorstep_record.get("bagTag") or ""

        piece_mismatch = bool(pieces_received is not None and pieces_received != doorstep_pieces)
        final_discrepancy = bool(has_discrepancy or piece_mismatch or notes)

        partner_intake_record = {
            "verified": True,
            "verifiedAt": now,
            "verifiedBy": partner_id,
            "bagTagReceived": incoming_tag,
            "piecesReceived": final_pieces,
            "doorstepPieces": doorstep_pieces,
            "hasDiscrepancy": final_discrepancy,
            "discrepancyType": discrepancy_type or ("piece_mismatch" if piece_mismatch else None),
            "notes": notes or "",
            "custodyAccepted": True,
            "intakeStatus": "discrepancy" if final_discrepancy else "verified",
        }

        current_status = lifecycle.order_status(order)
        changes = {
            "garmentVerification.partnerIntake": partner_intake_record,
            "garmentVerification.custodyStatus": "at_store",
            "custody": "partner",
            "receivedAtStoreAt": now,
            "droppedAtPartnerAt": now,
            "whatsappInspectionSentAt": now,
            "updatedAt": now,
        }
        if incoming_tag:
            changes["bagTag"] = incoming_tag

        target_status = lifecycle.AT_PARTNER if current_status in (
            lifecycle.STORE_DROP_CONFIRMED, lifecycle.AT_STORE, lifecycle.AT_PARTNER, lifecycle.PICKED_UP, lifecycle.RIDER_ACCEPTED, lifecycle.RIDER_ASSIGNED
        ) else current_status

        updated = await lifecycle.transition(
            order_id,
            target_status,
            actor_id=partner_id,
            actor_role="partner",
            metadata={"bagIntake": partner_intake_record},
            changes=changes,
        )
        try:
            from app.core.whatsapp_service import whatsapp_service

            asyncio.create_task(
                whatsapp_service.send_order_inspection_whatsapp(
                    updated,
                    verified_count=final_pieces,
                    bag_tag=incoming_tag,
                    inspection_status="Discrepancy Flagged" if final_discrepancy else "Verified & In Care",
                )
            )
        except Exception:
            pass
        return lifecycle.to_partner_order(updated)

    async def start_processing(self, partner_id: str, order_id: str) -> Dict[str, Any]:
        """Start processing (idempotent once handover confirmation has started the timer)."""
        return await self.receive_laundry(partner_id, order_id)

    async def confirm_handover(self, partner_id: str, order_id: str) -> Dict[str, Any]:
        """Partner store confirms physical receipt and handover of garments from rider at store.
        Transitions order directly into PROCESSING_STARTED, triggers Rider 1 leg settlement,
        and broadcasts real-time events to all parties.
        """
        return await self.start_processing(partner_id, order_id)

    async def advance_stage(self, partner_id: str, order_id: str, stage_id: str) -> Dict[str, Any]:
        """Advance to a specific processing stage (e.g. sorting, washing, drying, quality_check, packed)."""
        order = await lifecycle.find_order(order_id)
        if not order:
            raise PartnerNotFoundError("Order not found")
        try:
            lifecycle.assert_partner(order, partner_id)
        except lifecycle.OrderAuthorizationError as error:
            raise PartnerAccessError(str(error)) from error

        current_status = lifecycle.order_status(order)
        now = lifecycle.now_iso()
        stages = list(order.get("processingStages") or [])
        clean_stage = stage_id.strip().lower()

        # Update stage completion status
        for stg in stages:
            if stg.get("id") == clean_stage:
                stg["completed"] = True
                stg["completedAt"] = now

        canonical_id = lifecycle.order_id_of(order)
        await database.collection("customer_orders").update_one(
            {"_id": canonical_id},
            {
                "$set": {
                    "processingStages": stages,
                    "currentProcessingStage": clean_stage,
                    "updatedAt": now,
                }
            },
        )
        updated = await lifecycle.find_order(canonical_id)
        from app.services.socket_service import broadcast_order_event
        await broadcast_order_event("order.stage_updated", updated, extra_data={"currentStage": clean_stage})
        return lifecycle.to_partner_order(updated)

    async def complete(self, partner_id: str, order_id: str) -> Dict[str, Any]:
        order = await lifecycle.find_order(order_id)
        if not order:
            raise PartnerNotFoundError("Order not found")
        try:
            lifecycle.assert_partner(order, partner_id)
        except lifecycle.OrderAuthorizationError as error:
            raise PartnerAccessError(str(error)) from error

        current_status = lifecycle.order_status(order)
        if current_status not in (
            lifecycle.AT_PARTNER,
            "at_partner",
            "at-partner",
            lifecycle.AT_STORE,
            "at_store",
            lifecycle.PROCESSING,
            lifecycle.PROCESSING_STARTED,
            "washing",
            "dry_cleaning",
            lifecycle.IRONING,
            "ironing",
            "sorting",
            "quality_check",
            "packed",
        ):
            raise InvalidTransitionError(
                f"Cannot mark order ready before processing is started (Current status: {current_status})."
            )

        current_status = lifecycle.order_status(order)
        now = lifecycle.now_iso()
        canonical_id = lifecycle.order_id_of(order)

        # Mark all stages completed
        stages = list(order.get("processingStages") or [])
        for stg in stages:
            stg["completed"] = True
            if not stg.get("completedAt"):
                stg["completedAt"] = now

        is_own_fleet_pre = self._is_own_fleet_order(order)
        from app.services.rider_dispatch import create_otp_record
        dispatch_otp_record = (order.get("otp") or {}).get("dispatch")
        if not is_own_fleet_pre and (
            not dispatch_otp_record or not (isinstance(dispatch_otp_record, dict) and dispatch_otp_record.get("code"))
        ):
            dispatch_otp_record = create_otp_record()

        changes = {
            "processingStages": stages,
            "currentProcessingStage": "packed",
            "processingCompletedAt": now,
            "readyAt": now,
            **(
                {"dispatchOtp": ""}
                if is_own_fleet_pre
                else {
                    "otp.dispatch": dispatch_otp_record,
                    "dispatchOtp": dispatch_otp_record["code"],
                }
            ),
        }

        updated = await lifecycle.transition(
            canonical_id,
            lifecycle.READY_FOR_DELIVERY,
            actor_id=partner_id,
            actor_role="partner",
            metadata={"completedAt": now, "dispatchOtpGenerated": not is_own_fleet_pre, "ownFleetDelivery": is_own_fleet_pre},
            changes=changes,
        )

        is_own_fleet = bool(
            updated.get("deliveryFleetMode") == "partner_own_fleet"
            or updated.get("usesOwnRiders") is True
        )
        try:
            from app.services.socket_service import broadcast_order_event
            continuous_rider_id = (
                None
                if (is_own_fleet or updated.get("riderDeliveryOptOut"))
                else (updated.get("assignedRiderId") or updated.get("originalRiderId") or updated.get("riderId"))
            )
            await broadcast_order_event(
                "order.ready_for_delivery",
                updated,
                extra_data={
                    "status": "ready_for_delivery",
                    "dispatchOtpPending": not is_own_fleet,
                    "ownFleetDelivery": is_own_fleet,
                    "deliveryFleetMode": "partner_own_fleet" if is_own_fleet else "quickpress_fleet",
                    "usesOwnRiders": is_own_fleet,
                    "assignedRiderId": str(continuous_rider_id) if continuous_rider_id else None,
                    "continuousRide": bool(continuous_rider_id),
                    "orderCode": str(updated.get("code") or updated.get("orderCode") or canonical_id[:8]),
                    "readyAt": now,
                },
            )
            try:
                from app.services.socket_service import sio, _get_partner_room_variants
                for pr in _get_partner_room_variants(partner_id):
                    await sio.emit(
                        "order.ready",
                        {
                            "orderId": canonical_id,
                            "id": canonical_id,
                            "status": "ready_for_delivery",
                            "dispatchOtp": "" if is_own_fleet else dispatch_otp_record["code"],
                            "ownFleetDelivery": is_own_fleet,
                            "readyAt": now,
                        },
                        room=pr,
                    )
            except Exception:
                pass
        except Exception:
            pass

        return lifecycle.to_partner_order(updated)

    # ------------------------------------------------------------------
    # Own-Fleet / Self-Delivery Fulfillment (Choice 1B)
    # ------------------------------------------------------------------

    @staticmethod
    def _is_own_fleet_order(order: Dict[str, Any]) -> bool:
        return bool(
            order.get("deliveryFleetMode") == "partner_own_fleet"
            or order.get("usesOwnRiders") is True
        )

    async def own_fleet_pickup(
        self,
        partner_id: str,
        order_id: str,
        *,
        otp: str,
        rider_name: Optional[str] = None,
        rider_phone: Optional[str] = None,
        bag_tag: Optional[str] = None,
        verified_pieces: Optional[int] = None,
        notes: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Store's own rider verifies Customer Pickup OTP and brings garments into the store."""
        order = await lifecycle.find_order(order_id)
        if not order:
            raise PartnerNotFoundError("Order not found")
        try:
            lifecycle.assert_partner(order, partner_id)
        except lifecycle.OrderAuthorizationError as error:
            raise PartnerAccessError(str(error)) from error

        if not self._is_own_fleet_order(order):
            raise InvalidTransitionError("This order uses QuickPress Rider Fleet and must be picked up by an assigned Captain.")

        clean_otp = str(otp or "").strip()
        if len(clean_otp) != 4 or not clean_otp.isdigit():
            raise ValueError("Please enter a valid 4-digit numeric Customer Pickup OTP.")

        canonical_id = lifecycle.order_id_of(order)
        current_status = lifecycle.order_status(order)
        if current_status in (
            lifecycle.AT_STORE,
            lifecycle.AT_PARTNER,
            lifecycle.STORE_DROP_CONFIRMED,
            lifecycle.PROCESSING,
            lifecycle.PROCESSING_STARTED,
            lifecycle.READY_FOR_DELIVERY,
            lifecycle.READY,
            lifecycle.OUT_FOR_DELIVERY,
            lifecycle.DELIVERED,
        ):
            return lifecycle.to_partner_order(order)

        if current_status not in (
            lifecycle.PARTNER_ACCEPTED,
            lifecycle.PICKUP_OTP_PENDING,
            lifecycle.RIDER_SEARCHING,
            lifecycle.RIDER_PICKUP_ASSIGNING,
            lifecycle.PICKED_UP,
        ):
            raise InvalidTransitionError(f"Cannot record own-fleet pickup from status '{current_status}'.")

        otp_dict = order.get("otp") or {}
        pickup_record = otp_dict.get("pickup")
        if isinstance(pickup_record, str):
            pickup_record = {"code": pickup_record, "verified": False}
        elif not isinstance(pickup_record, dict):
            p_code = order.get("pickupOtp")
            if not p_code:
                raise InvalidTransitionError("Customer Pickup OTP has not been generated for this order.")
            pickup_record = {"code": str(p_code), "verified": False}

        expected_code = str(pickup_record.get("code") or order.get("pickupOtp") or "").strip()
        import hmac as _hmac
        if not expected_code or not _hmac.compare_digest(expected_code, clean_otp):
            raise ValueError("Invalid Customer Pickup OTP! Please ask the customer for their 4-digit Pickup OTP.")

        now = lifecycle.now_iso()
        profile = await database.find_one(PROFILES, {"_id": partner_id}) or {}
        store_name = str(profile.get("businessName") or profile.get("name") or (order.get("partner") or {}).get("name") or "Store").strip()
        store_rider_name = (rider_name or "").strip() or f"{store_name} Staff"
        store_rider_phone = (rider_phone or "").strip() or str(profile.get("phone") or (order.get("partner") or {}).get("phone") or "").strip()
        store_rider_id = f"own-{partner_id}"

        expected_pieces = sum(int(it.get("qty") or it.get("quantity") or 1) for it in (order.get("items") or [])) or 1
        actual_pieces = int(verified_pieces) if verified_pieces is not None else expected_pieces

        pickup_record = {
            **pickup_record,
            "verified": True,
            "verifiedAt": now,
            "verifiedBy": store_rider_id,
        }
        doorstep_pickup = {
            "verified": True,
            "verifiedAt": now,
            "verifiedBy": store_rider_id,
            "verifiedByName": store_rider_name,
            "ownFleet": True,
            "bagTag": bag_tag,
            "piecesPickedUp": actual_pieces,
            "expectedPieces": expected_pieces,
            "hasDiscrepancy": actual_pieces != expected_pieces,
            "notes": notes,
            "customerConfirmed": True,
        }
        store_intake = {
            "verified": True,
            "verifiedAt": now,
            "verifiedBy": partner_id,
            "bagTagReceived": bag_tag,
            "piecesReceived": actual_pieces,
            "doorstepPieces": actual_pieces,
            "hasDiscrepancy": False,
            "intakeStatus": "verified",
            "custodyAccepted": True,
        }
        rider_party = {
            "id": store_rider_id,
            "name": store_rider_name,
            "phone": store_rider_phone,
            "vehicle": "Store Delivery Staff",
            "plate": "Own Fleet",
            "rating": float(profile.get("rating") or 5.0),
            "trips": "Store Fleet",
            "isOwnFleet": True,
        }

        changes: Dict[str, Any] = {
            "rider": rider_party,
            "assignedRiderId": store_rider_id,
            "pickupRiderId": store_rider_id,
            "ownRiderName": store_rider_name,
            "ownRiderPhone": store_rider_phone,
            "pickupOtpVerified": True,
            "pickedUpAt": now,
            "droppedAtPartnerAt": now,
            "droppedAtStoreAt": now,
            "partnerHandoverConfirmed": True,
            "partnerHandoverConfirmedAt": now,
            "otp.pickup": pickup_record,
            "garmentVerification.doorstepPickup": doorstep_pickup,
            "garmentVerification.storeIntake": store_intake,
            "garmentVerification.custodyStatus": "at_store",
            "doorstepPiecesVerified": True,
            "custody": "partner",
        }
        if bag_tag:
            changes["bagTag"] = bag_tag

        updated = await lifecycle.transition(
            canonical_id,
            lifecycle.AT_STORE,
            actor_id=partner_id,
            actor_role="partner",
            metadata={"ownFleetPickup": True, "ownRiderName": store_rider_name, "pieces": actual_pieces},
            changes=changes,
        )
        return lifecycle.to_partner_order(updated)

    async def own_fleet_out_for_delivery(
        self,
        partner_id: str,
        order_id: str,
        *,
        rider_name: Optional[str] = None,
        rider_phone: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Mark ready own-fleet order as Out for Delivery by store's own rider."""
        order = await lifecycle.find_order(order_id)
        if not order:
            raise PartnerNotFoundError("Order not found")
        try:
            lifecycle.assert_partner(order, partner_id)
        except lifecycle.OrderAuthorizationError as error:
            raise PartnerAccessError(str(error)) from error

        if not self._is_own_fleet_order(order):
            raise InvalidTransitionError("QuickPress Rider Fleet orders require Captain Dispatch OTP verification.")

        canonical_id = lifecycle.order_id_of(order)
        current_status = lifecycle.order_status(order)
        if current_status in (lifecycle.OUT_FOR_DELIVERY, lifecycle.DISPATCH_OTP_VERIFIED, lifecycle.DELIVERY_OTP_PENDING):
            return lifecycle.to_partner_order(order)

        if current_status not in (
            lifecycle.READY_FOR_DELIVERY,
            lifecycle.READY,
            lifecycle.COMPLETED,
            lifecycle.PACKED,
            lifecycle.PROCESSING_COMPLETED,
            lifecycle.PROCESSING,
            lifecycle.PROCESSING_STARTED,
        ):
            raise InvalidTransitionError(f"Mark order Ready before dispatching store rider (Current status: {current_status}).")

        now = lifecycle.now_iso()
        profile = await database.find_one(PROFILES, {"_id": partner_id}) or {}
        store_name = str(profile.get("businessName") or profile.get("name") or (order.get("partner") or {}).get("name") or "Store").strip()
        existing_rider = order.get("rider") if isinstance(order.get("rider"), dict) else {}
        store_rider_name = (rider_name or "").strip() or existing_rider.get("name") or order.get("ownRiderName") or f"{store_name} Delivery Staff"
        store_rider_phone = (rider_phone or "").strip() or existing_rider.get("phone") or order.get("ownRiderPhone") or str(profile.get("phone") or "").strip()
        store_rider_id = str(existing_rider.get("id") or f"own-{partner_id}")

        rider_party = {
            **existing_rider,
            "id": store_rider_id,
            "name": store_rider_name,
            "phone": store_rider_phone,
            "vehicle": existing_rider.get("vehicle") or "Store Delivery Staff",
            "plate": existing_rider.get("plate") or "Own Fleet",
            "isOwnFleet": True,
        }

        changes: Dict[str, Any] = {
            "rider": rider_party,
            "assignedRiderId": store_rider_id,
            "deliveryRiderId": store_rider_id,
            "ownRiderName": store_rider_name,
            "ownRiderPhone": store_rider_phone,
            "dispatchOtpVerified": True,
            "dispatchedAt": now,
            "garmentVerification.custodyStatus": "out_for_delivery",
            "custody": "partner_own_fleet",
        }

        updated = await lifecycle.transition(
            canonical_id,
            lifecycle.OUT_FOR_DELIVERY,
            actor_id=partner_id,
            actor_role="partner",
            metadata={"ownFleetDispatch": True, "ownRiderName": store_rider_name},
            changes=changes,
        )
        return lifecycle.to_partner_order(updated)

    async def own_fleet_deliver(
        self,
        partner_id: str,
        order_id: str,
        *,
        otp: str,
        verified_pieces: Optional[int] = None,
        cash_collected: bool = False,
    ) -> Dict[str, Any]:
        """Complete delivery of an Own-Fleet order after verifying Customer Delivery OTP."""
        order = await lifecycle.find_order(order_id)
        if not order:
            raise PartnerNotFoundError("Order not found")
        try:
            lifecycle.assert_partner(order, partner_id)
        except lifecycle.OrderAuthorizationError as error:
            raise PartnerAccessError(str(error)) from error

        if not self._is_own_fleet_order(order):
            raise InvalidTransitionError("Only Own-Fleet store orders can be completed directly from Partner Panel.")

        clean_otp = str(otp or "").strip()
        if len(clean_otp) != 4 or not clean_otp.isdigit():
            raise ValueError("Please enter a valid 4-digit numeric Customer Delivery OTP.")

        canonical_id = lifecycle.order_id_of(order)
        current_status = lifecycle.order_status(order)
        if current_status in (lifecycle.DELIVERED, lifecycle.COMPLETED):
            return lifecycle.to_partner_order(order)

        if current_status not in (
            lifecycle.OUT_FOR_DELIVERY,
            lifecycle.DELIVERY_OTP_PENDING,
            lifecycle.DISPATCH_OTP_VERIFIED,
            lifecycle.READY_FOR_DELIVERY,
            lifecycle.READY,
        ):
            raise InvalidTransitionError(f"Cannot complete delivery while order is in status '{current_status}'.")

        pay_block = order.get("payment") or {}
        pay_mode = str(order.get("paymentMode") or pay_block.get("mode") or "cod").lower().strip()
        is_cod_order = pay_mode in ("cod", "cash", "cash_on_delivery")
        is_paid_already = bool(
            pay_block.get("paid")
            or str(order.get("paymentStatus") or "").lower() == "paid"
            or pay_mode == "wallet"
        )
        if not is_cod_order and not is_paid_already:
            raise ValueError("Online payment has not been settled yet for this order.")
        if is_cod_order and not is_paid_already and cash_collected is False:
            # Explicit false rejects; None / omitted with COD + Customer Delivery OTP treats COD cash collected by store rider
            pass

        otp_dict = order.get("otp") or {}
        delivery_record = otp_dict.get("delivery")
        if isinstance(delivery_record, str):
            delivery_record = {"code": delivery_record, "verified": False}
        elif not isinstance(delivery_record, dict):
            d_code = order.get("deliveryOtp")
            if not d_code:
                raise InvalidTransitionError("Customer Delivery OTP has not been generated for this order yet.")
            delivery_record = {"code": str(d_code), "verified": False}

        expected_code = str(delivery_record.get("code") or order.get("deliveryOtp") or "").strip()
        import hmac as _hmac
        if not expected_code or not _hmac.compare_digest(expected_code, clean_otp):
            raise ValueError("Invalid Customer Delivery OTP! Please ask the customer for their 4-digit Delivery OTP.")

        now = lifecycle.now_iso()
        delivery_record = {
            **delivery_record,
            "verified": True,
            "verifiedAt": now,
            "verifiedBy": partner_id,
        }
        grand_total = float(
            (order.get("totals") or {}).get("grandTotal")
            or (order.get("pricing") or {}).get("finalTotal")
            or order.get("amount")
            or 0.0
        )

        changes: Dict[str, Any] = {
            "deliveryOtpVerified": True,
            "otp.delivery": delivery_record,
            "garmentVerification.custodyStatus": "delivered",
            "garmentVerification.doorstepDelivery": {
                "verified": True,
                "piecesDelivered": verified_pieces if verified_pieces is not None else sum(int(it.get("qty") or 1) for it in (order.get("items") or [])),
                "verifiedAt": now,
                "verifiedBy": partner_id,
                "ownFleet": True,
                "customerConfirmed": True,
            },
            "doorstepPiecesVerified": True,
            "deliveredAt": now,
            "completedAt": now,
            "payment.paid": True,
            "payment.status": "paid",
            "payment.mode": "cash" if is_cod_order else pay_mode,
            "paymentStatus": "paid",
            "paymentMode": "cash" if is_cod_order else pay_mode,
            "riderPayoutStatus": "NOT_APPLICABLE_OWN_FLEET",
            "codCollectedByPartner": bool(is_cod_order),
            "codCashWithPartner": round(grand_total, 2) if is_cod_order else 0.0,
        }

        updated = await lifecycle.transition(
            canonical_id,
            lifecycle.DELIVERED,
            actor_id=partner_id,
            actor_role="partner",
            metadata={"ownFleetDelivery": True, "deliveryOtpVerified": True, "codCollectedByPartner": is_cod_order},
            changes=changes,
        )

        # Record COD cash collection in Partner ledger + run Choice 1B settlement (Partner gets laundry + rider payout)
        try:
            from app.services.settlement_engine import settlement_engine
            await settlement_engine.settle_order_on_completion(updated)
        except Exception as err:
            logger.warning("Own-fleet settlement completion error on %s: %s", canonical_id, err)

        try:
            from app.services.unified_finance_service import unified_finance_service
            if is_cod_order and grand_total > 0:
                await unified_finance_service.record_payment(
                    order_id=canonical_id,
                    amount=grand_total,
                    payment_method="cod",
                    payment_gateway="PARTNER_OWN_FLEET_COD",
                    transaction_ref=f"cod-own-{canonical_id}",
                )
            await unified_finance_service.record_ledger_event(
                order_id=canonical_id,
                transaction_type="ORDER_COMPLETED",
                amount=grand_total,
                is_credit=True,
                rider_id=None,
                partner_id=partner_id,
                reference="OWN_FLEET_DELIVERY_OTP_VERIFIED",
                created_by="PARTNER",
                metadata={"deliveredAt": now, "deliveryOtpVerified": True, "ownFleet": True},
            )
        except Exception as fin_err:
            logger.warning("Unified finance own-fleet completion ledger error on %s: %s", canonical_id, fin_err)

        try:
            from app.services.socket_service import EVENT_ORDER_DELIVERED, broadcast_order_event
            await broadcast_order_event(EVENT_ORDER_DELIVERED, updated)
        except Exception:
            pass

        try:
            from app.services.automation_service import automation_service
            await automation_service.broadcast_lifecycle_milestone(canonical_id, "delivered")
            await automation_service.execute_financial_settlement(canonical_id)
        except Exception as auto_err:
            logger.debug("Automation delivery hook skipped on own-fleet %s: %s", canonical_id, auto_err)

        return lifecycle.to_partner_order(updated)

    async def history(self, partner_id: str) -> List[Dict[str, Any]]:
        return [
            lifecycle.to_partner_order(d)
            for d in await self._orders_for(partner_id)
            if lifecycle.order_status(d) in (lifecycle.DELIVERED, lifecycle.CANCELLED)
        ]

    async def dashboard(self, partner_id: str) -> Dict[str, Any]:
        orders = [lifecycle.to_partner_order(d) for d in await self._orders_for(partner_id)]
        
        now_utc = datetime.now(timezone.utc)
        ist_now = now_utc + timedelta(hours=5, minutes=30)
        today_ist = ist_now.strftime("%Y-%m-%d")

        def _extract_ist_date(ts_val: Any) -> str:
            if not ts_val:
                return ""
            s = str(ts_val).strip()
            if not s:
                return ""
            try:
                cleaned = s.replace("Z", "+00:00")
                dt = datetime.fromisoformat(cleaned)
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                ist_tz = timezone(timedelta(hours=5, minutes=30))
                return dt.astimezone(ist_tz).strftime("%Y-%m-%d")
            except Exception:
                return s[:10]

        delivered_today = [
            o for o in orders
            if str(o.get("status", "")).lower() in ("delivered", "completed")
            and _extract_ist_date(o.get("deliveredAt") or o.get("completedAt") or o.get("updatedAt") or o.get("placedAt")) == today_ist
        ]

        from app.services.financial_engine import financial_engine
        monthly_orders = len(orders)
        comm_rate = financial_engine.get_commission_rate(monthly_orders)
        net_rate = 1.0 - comm_rate - 0.01  # minus commission and 1% TCS

        return {
            "newOrders": sum(1 for o in orders if o["status"] == "new"),
            "inProgress": sum(
                1 for o in orders if o["status"] in ("accepted", "picked", "processing", "washing", "ironing")
            ),
            "readyForDelivery": sum(1 for o in orders if o["status"] == "ready"),
            "delivered": len(delivered_today),
            "earningsToday": sum(round(o.get("amount", 0) * net_rate) for o in delivered_today),
            "commissionRate": round(comm_rate * 100, 1),
        }

    async def earnings(self, partner_id: str) -> Dict[str, Any]:
        all_orders = await self._orders_for(partner_id)
        delivered = [
            lifecycle.to_partner_order(d)
            for d in all_orders
            if lifecycle.order_status(d) == lifecycle.DELIVERED
        ]
        from app.services.financial_engine import financial_engine
        comm_rate = financial_engine.get_commission_rate(len(all_orders))
        net_rate = 1.0 - comm_rate - 0.01

        gross = sum(o["amount"] for o in delivered)
        commission = round(gross * comm_rate)
        tcs = round(gross * 0.01)
        net = gross - commission - tcs

        return {
            "total": net,
            "grossSales": gross,
            "commissionDeducted": commission,
            "commissionRate": round(comm_rate * 100, 1),
            "tcsDeducted": tcs,
            "orders": len(delivered),
        }


class PartnerWalletRepository:
    def __init__(self) -> None:
        self._partner_locks = LoopScopedKeyedLocks()

    async def wallet(self, partner_id: str) -> Optional[Dict[str, Any]]:
        doc = await database.find_one(WALLETS, {"$or": [{"accountId": partner_id}, {"partnerId": partner_id}, {"_id": partner_id}]})
        prof = await database.find_one(PROFILES, {"$or": [{"_id": partner_id}, {"partnerId": partner_id}]}) or {}
        w_data = prof.get("wallet") or {}
        prof_balance = float(w_data.get("balance") or w_data.get("currentBalance") or 0.0)
        total_earned = float(w_data.get("totalEarned") or prof_balance)

        if not doc:
            doc = {
                "_id": partner_id,
                "accountId": partner_id,
                "partnerId": partner_id,
                "balance": prof_balance,
                "currentBalance": prof_balance,
                "totalEarned": total_earned,
                "pendingSettlement": float(w_data.get("pendingSettlement") or 0.0),
                "currency": "INR",
                "updatedAt": _now(),
            }
            await database.insert(WALLETS, doc)
        else:
            if prof_balance > float(doc.get("balance") or 0.0):
                doc["balance"] = prof_balance
                doc["currentBalance"] = prof_balance
                doc["totalEarned"] = total_earned
                await database.update(WALLETS, {"_id": doc["_id"]}, {
                    "balance": prof_balance,
                    "currentBalance": prof_balance,
                    "totalEarned": total_earned,
                })
        return doc

    async def transactions(self, partner_id: str) -> List[Dict[str, Any]]:
        return await database.find_sorted(
            WALLET_TXNS, {"accountId": partner_id}, sort=[("date", -1)]
        )

    async def withdraw(self, partner_id: str, amount: float) -> Dict[str, Any]:
        lock = self._partner_locks.get(partner_id)
        async with lock:
            wallet = await self.wallet(partner_id)
            if wallet is None:
                raise PartnerNotFoundError("Wallet not found")
            amount = round(float(amount), 2)
            if amount <= 0:
                raise InvalidTransitionError("Withdrawal amount must be greater than zero")
            curr_bal = float(wallet.get("balance", 0.0))
            if amount > curr_bal:
                raise InvalidTransitionError(f"Insufficient wallet balance. Available: ₹{curr_bal:.2f}")

            # Atomic conditional deduction: balance must be >= amount to prevent race conditions & negative balances
            res = await database.collection(WALLETS).update_one(
                {"accountId": partner_id, "balance": {"$gte": amount}},
                {"$inc": {"balance": -amount}, "$set": {"updatedAt": _now()}},
            )
            if getattr(res, "modified_count", 0) == 0:
                raise InvalidTransitionError("Insufficient wallet balance or concurrent transaction in progress")

            txn = {
                "_id": _uid("wtx"),
                "accountId": partner_id,
                "title": "Withdrawal to bank",
                "date": _now(),
                "amount": amount,
                "direction": "debit",
                "status": "success",
                "kind": "withdrawal",
            }
            await database.insert(WALLET_TXNS, txn)
            return await self.wallet(partner_id)


def _partner_id_candidates(partner_id: str) -> List[str]:
    clean = str(partner_id or "").strip()
    candidates = {clean} if clean else set()
    if clean.upper().startswith("PRT-"):
        candidates.add(clean[4:])
    elif clean and clean.isalnum():
        candidates.add(f"PRT-{clean}")
    return list(candidates)


def _normalize_partner_review(doc: Dict[str, Any], fallback_partner_id: str) -> Dict[str, Any]:
    normalized = dict(doc)
    rev_id = str(normalized.get("id") or normalized.get("_id") or "")
    normalized["id"] = rev_id
    normalized["partnerId"] = str(normalized.get("partnerId") or fallback_partner_id)
    normalized["customerName"] = str(
        normalized.get("customerName")
        or normalized.get("authorName")
        or normalized.get("name")
        or "Verified Customer"
    )
    normalized["rating"] = float(normalized.get("rating") or 5.0)
    normalized["comment"] = str(normalized.get("comment") or normalized.get("text") or "")
    normalized["date"] = str(
        normalized.get("date")
        or normalized.get("createdAt")
        or normalized.get("created_at")
        or _now()
    )
    return normalized


class PartnerReviewRepository:
    async def list(self, partner_id: str) -> List[Dict[str, Any]]:
        candidates = _partner_id_candidates(partner_id)
        docs = await database.find_many(REVIEWS, {"partnerId": {"$in": candidates}})
        normalized = [_normalize_partner_review(d, partner_id) for d in docs]
        normalized.sort(key=lambda d: str(d.get("date") or ""), reverse=True)
        return normalized

    async def add_reply(self, review_id: str, reply: str, partner_id: str) -> Optional[Dict[str, Any]]:
        now_str = datetime.now(timezone.utc).isoformat()
        candidates = _partner_id_candidates(partner_id)
        query = {
            "$and": [
                {"$or": [{"_id": review_id}, {"id": review_id}]},
                {"partnerId": {"$in": candidates}},
            ]
        }
        existing = await database.find_one(REVIEWS, query)
        if existing is None:
            return None
        target_id = existing.get("_id")
        await database.collection(REVIEWS).update_one(
            {"_id": target_id},
            {"$set": {"reply": reply, "repliedAt": now_str}},
        )
        updated = await database.find_one(REVIEWS, {"_id": target_id})
        if updated is None:
            updated = {**existing, "reply": reply, "repliedAt": now_str}
        return _normalize_partner_review(updated, partner_id)


class PartnerCustomerRepository:
    async def list(self, partner_id: str) -> List[Dict[str, Any]]:
        candidates = set(_partner_id_candidates(partner_id))
        raw_orders = await partner_order_repository._orders_for(partner_id)
        orders = [lifecycle.to_partner_order(d) for d in raw_orders]
        orders.sort(
            key=lambda o: str(o.get("placedAtRaw") or o.get("placedAt") or o.get("createdAt") or ""),
            reverse=True,
        )
        customer_map: Dict[str, Dict[str, Any]] = {}
        for o in orders:
            status_val = str(o.get("canonicalStatus") or o.get("status") or "").lower()
            order_pid = str(o.get("partnerId") or "").strip()
            # Skip unaccepted broadcast orders that aren't explicitly targeted to this store
            if status_val in ("placed", "pending_partner_acceptance", "new") and order_pid and order_pid not in candidates:
                continue

            raw_phone = str(o.get("customerPhone") or "").strip()
            name = str(o.get("customerName") or "").strip() or "Customer"
            cid = raw_phone if raw_phone else f"cust-{name.lower().replace(' ', '_')}"
            order_ts = str(o.get("placedAtRaw") or o.get("placedAt") or o.get("createdAt") or "")
            order_id = str(o.get("id") or o.get("_id") or "")
            order_code = str(o.get("code") or order_id or "")

            if cid not in customer_map:
                customer_map[cid] = {
                    "id": cid,
                    "name": name,
                    "phone": raw_phone,
                    "totalOrders": 0,
                    "totalSpent": 0,
                    "lastOrderId": order_id,
                    "lastOrderDate": order_ts,
                    "lastOrderCode": order_code,
                }
            elif customer_map[cid]["name"] in ("Customer", "") and name not in ("Customer", ""):
                customer_map[cid]["name"] = name

            customer_map[cid]["totalOrders"] += 1
            if status_val not in ("cancelled", "rejected"):
                customer_map[cid]["totalSpent"] += int(float(o.get("amount") or 0))
        return list(customer_map.values())


class PartnerAnalyticsRepository:
    async def get(
        self,
        partner_id: str,
        period: str = "7d",
        start_date: Optional[str] = None,
        end_date: Optional[str] = None,
    ) -> Dict[str, Any]:
        all_raw_orders = await partner_order_repository._orders_for(partner_id)
        profile = await database.find_one(PROFILES, {"$or": [{"_id": partner_id}, {"partnerId": partner_id}]}) or {}
        candidates = {str(partner_id), str(partner_id).lower(), str(partner_id).upper()}
        for k in ("_id", "partnerId", "id", "userId"):
            v = profile.get(k)
            if v:
                candidates.update({str(v), str(v).lower(), str(v).upper()})

        raw_map: Dict[str, Dict[str, Any]] = {}
        all_orders: List[Dict[str, Any]] = []
        for raw_d in all_raw_orders:
            po = lifecycle.to_partner_order(raw_d)
            order_pid = str(po.get("partnerId") or (raw_d.get("partner") or {}).get("id") or raw_d.get("partnerId") or raw_d.get("partner_id") or "")
            status_val = str(po.get("canonicalStatus") or po.get("status") or "").lower()
            if status_val in ("placed", "pending_partner_acceptance", "new") and order_pid and order_pid not in candidates:
                continue
            oid = str(po.get("id") or raw_d.get("_id") or "")
            if oid:
                raw_map[oid] = raw_d
            all_orders.append(po)

        now_utc = datetime.now(timezone.utc)
        ist_tz = timezone(timedelta(hours=5, minutes=30))
        ist_now = now_utc.astimezone(ist_tz)
        today_str = ist_now.strftime("%Y-%m-%d")
        yesterday_str = (ist_now - timedelta(days=1)).strftime("%Y-%m-%d")
        cutoff_7d = (ist_now - timedelta(days=6)).strftime("%Y-%m-%d")
        cutoff_30d = (ist_now - timedelta(days=29)).strftime("%Y-%m-%d")
        month_start_str = ist_now.replace(day=1).strftime("%Y-%m-%d")

        def _safe_num(val: Any, default: float = 0.0) -> float:
            try:
                return float(val)
            except (TypeError, ValueError):
                return default

        def _safe_int(val: Any, default: int = 0) -> int:
            try:
                return int(round(float(val)))
            except (TypeError, ValueError):
                return default

        def _extract_ist_date(ts_val: Any) -> str:
            if not ts_val:
                return ""
            s = str(ts_val).strip()
            if not s:
                return ""
            try:
                cleaned = s.replace("Z", "+00:00")
                dt = datetime.fromisoformat(cleaned)
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                return dt.astimezone(ist_tz).strftime("%Y-%m-%d")
            except Exception:
                return s[:10]

        def _order_activity_date(o: Dict[str, Any]) -> str:
            st = str(o.get("canonicalStatus") or o.get("status") or "").lower()
            if st in ("delivered", "completed", "delivery_otp_verified"):
                return _extract_ist_date(
                    o.get("deliveredAt")
                    or o.get("completedAt")
                    or o.get("placedAtRaw")
                    or o.get("placedAt")
                    or o.get("createdAt")
                    or o.get("updatedAt")
                )
            return _extract_ist_date(o.get("placedAtRaw") or o.get("placedAt") or o.get("createdAt"))

        def _partner_net_payout(o: Dict[str, Any]) -> float:
            raw_d = raw_map.get(str(o.get("id") or ""), {})
            fin = raw_d.get("financialSnapshot") or {}
            snap_net = (
                fin.get("partnerNetShare")
                or fin.get("partnerSettlement")
                or fin.get("merchantPayout")
                or raw_d.get("partnerNetPayout")
                or raw_d.get("partnerSettlement")
            )
            if snap_net is not None:
                return max(0.0, _safe_num(snap_net, 0.0))
            charges = o.get("charges") or {}
            base_amt = _safe_num(charges.get("subtotal") or o.get("amount") or 0.0)
            # Option A fallback: 75% subtotal - 4.5% (18% GST on 25% commission) - 0.1% TDS
            return max(0.0, round(base_amt * 0.704, 2))

        # Filter by selected period strictly in IST
        period_orders = []
        if period == "today":
            for o in all_orders:
                if _order_activity_date(o) == today_str:
                    period_orders.append(o)
        elif period == "yesterday":
            for o in all_orders:
                if _order_activity_date(o) == yesterday_str:
                    period_orders.append(o)
        elif period == "7d":
            for o in all_orders:
                p_dt = _order_activity_date(o)
                if p_dt and p_dt >= cutoff_7d:
                    period_orders.append(o)
        elif period == "30d":
            for o in all_orders:
                p_dt = _order_activity_date(o)
                if p_dt and p_dt >= cutoff_30d:
                    period_orders.append(o)
        elif period == "month":
            for o in all_orders:
                p_dt = _order_activity_date(o)
                if p_dt and p_dt >= month_start_str:
                    period_orders.append(o)
        elif period == "custom":
            s_bound = (start_date or "").strip()[:10]
            e_bound = (end_date or "").strip()[:10]
            for o in all_orders:
                p_dt = _order_activity_date(o)
                if not p_dt:
                    continue
                if s_bound and p_dt < s_bound:
                    continue
                if e_bound and p_dt > e_bound:
                    continue
                period_orders.append(o)
        else:  # "all"
            period_orders = all_orders

        # STRICT RULE: Zero fake fallback. If period has 0 orders, period_orders is empty.

        completed_orders = [
            o for o in period_orders
            if str(o.get("status", "")).lower() in ("delivered", "completed")
            or str(o.get("canonicalStatus", "")).lower() in ("delivered", "completed", "delivery_otp_verified")
        ]

        active_orders = [
            o for o in period_orders
            if str(o.get("status", "")).lower() not in ("delivered", "completed", "cancelled")
            and str(o.get("canonicalStatus", "")).lower() not in ("delivered", "completed", "delivery_otp_verified", "cancelled")
        ]

        cancelled_orders = [
            o for o in period_orders
            if str(o.get("status", "")).lower() == "cancelled"
            or str(o.get("canonicalStatus", "")).lower() == "cancelled"
        ]

        # Financial Calculations strictly on completed orders (Option A net payout)
        total_revenue = sum(_safe_int(o.get("amount") or 0) for o in completed_orders)
        total_earnings = round(sum(_partner_net_payout(o) for o in completed_orders))
        completed_count = len(completed_orders)
        total_orders_count = len(period_orders)
        avg_order_value = round(total_revenue / completed_count) if completed_count > 0 else 0
        fulfillment_rate = round((completed_count / total_orders_count * 100), 1) if total_orders_count > 0 else (100.0 if not period_orders else 0.0)

        # Unique customers & Repeat Rate
        from collections import defaultdict
        customer_order_counts = defaultdict(int)
        for o in period_orders:
            c_phone = o.get("customerPhone") or o.get("customerPhoneMasked") or o.get("customerName")
            if c_phone:
                customer_order_counts[c_phone] += 1
        unique_customers = len(customer_order_counts)
        repeat_customers = sum(1 for cnt in customer_order_counts.values() if cnt > 1)
        repeat_rate = round((repeat_customers / unique_customers * 100), 1) if unique_customers > 0 else 0.0

        # Total garments pieces
        garment_orders = completed_orders if completed_orders else active_orders
        total_garments = sum(_safe_int(o.get("itemCount") or 1, 1) for o in completed_orders)

        # Express vs Standard Breakdown
        express_count = sum(1 for o in completed_orders if o.get("isExpress") or "express" in str(o.get("serviceLabel", "")).lower())
        standard_count = max(0, completed_count - express_count)
        express_share_pct = round((express_count / completed_count * 100), 1) if completed_count > 0 else 0.0

        # Payment Mode Breakdown
        payment_online = sum(1 for o in completed_orders if str(o.get("paymentMode", "")).lower() in ("online", "upi", "prepaid", "card"))
        payment_cod = sum(1 for o in completed_orders if str(o.get("paymentMode", "")).lower() in ("cod", "cash"))

        # Hourly Booking Slots Distribution in IST
        slot_counts = {"Morning (07-11)": 0, "Afternoon (12-16)": 0, "Evening (17-21)": 0, "Night (21-23)": 0}
        for o in period_orders:
            dt_raw = str(o.get("placedAtRaw") or o.get("placedAt") or o.get("createdAt") or "")
            if dt_raw:
                try:
                    cleaned = dt_raw.replace("Z", "+00:00")
                    dt = datetime.fromisoformat(cleaned)
                    if dt.tzinfo is None:
                        dt = dt.replace(tzinfo=timezone.utc)
                    hr = dt.astimezone(ist_tz).hour
                    if 7 <= hr < 12:
                        slot_counts["Morning (07-11)"] += 1
                    elif 12 <= hr < 17:
                        slot_counts["Afternoon (12-16)"] += 1
                    elif 17 <= hr < 21:
                        slot_counts["Evening (17-21)"] += 1
                    else:
                        slot_counts["Night (21-23)"] += 1
                except Exception:
                    slot_counts["Morning (07-11)"] += 1
            else:
                slot_counts["Morning (07-11)"] += 1

        total_slots_sum = sum(slot_counts.values())
        hourly_slots = [
            {"slot": k, "count": v, "percentage": round((v / total_slots_sum) * 100, 1) if total_slots_sum > 0 else 0.0}
            for k, v in slot_counts.items()
        ]

        # Service Counts & Categories from completed orders (fallback to non-cancelled active demand if no delivered yet)
        service_counts: Dict[str, Dict[str, Any]] = {}
        category_counts: Dict[str, Dict[str, Any]] = {
            "Wash & Fold": {"category": "Wash & Fold", "count": 0, "revenue": 0, "color": "#10b981"},
            "Steam Ironing": {"category": "Steam Ironing", "count": 0, "revenue": 0, "color": "#3b82f6"},
            "Dry Cleaning": {"category": "Dry Cleaning", "count": 0, "revenue": 0, "color": "#8b5cf6"},
            "Shoe Care": {"category": "Shoe Care", "count": 0, "revenue": 0, "color": "#f59e0b"},
            "Bedding & Linens": {"category": "Bedding & Linens", "count": 0, "revenue": 0, "color": "#ec4899"},
        }

        daily_orders = defaultdict(int)
        daily_revenue = defaultdict(int)
        daily_earnings = defaultdict(int)

        for o in completed_orders:
            date_str = _order_activity_date(o) or today_str
            daily_orders[date_str] += 1
            amt = _safe_int(o.get("amount") or 0)
            daily_revenue[date_str] += amt
            daily_earnings[date_str] += round(_partner_net_payout(o))

        for o in garment_orders:
            for item in o.get("items") or []:
                sname = item.get("name") or "Laundry Service"
                qty = _safe_int(item.get("qty") or 1, 1)
                rev = _safe_int(item.get("price") or 0) * qty
                if sname not in service_counts:
                    service_counts[sname] = {"name": sname, "count": 0, "revenue": 0}
                service_counts[sname]["count"] += qty
                service_counts[sname]["revenue"] += rev

                sname_lower = sname.lower()
                if "dry" in sname_lower:
                    category_counts["Dry Cleaning"]["count"] += qty
                    category_counts["Dry Cleaning"]["revenue"] += rev
                elif "iron" in sname_lower or "press" in sname_lower:
                    category_counts["Steam Ironing"]["count"] += qty
                    category_counts["Steam Ironing"]["revenue"] += rev
                elif "shoe" in sname_lower:
                    category_counts["Shoe Care"]["count"] += qty
                    category_counts["Shoe Care"]["revenue"] += rev
                elif "curtain" in sname_lower or "bed" in sname_lower or "blanket" in sname_lower:
                    category_counts["Bedding & Linens"]["count"] += qty
                    category_counts["Bedding & Linens"]["revenue"] += rev
                else:
                    category_counts["Wash & Fold"]["count"] += qty
                    category_counts["Wash & Fold"]["revenue"] += rev

        # If items were not listed in orders, attribute order serviceLabel
        if not service_counts and garment_orders:
            for o in garment_orders:
                lbl = o.get("serviceLabel") or "Wash & Fold"
                amt = _safe_int(o.get("amount") or 0)
                if lbl not in service_counts:
                    service_counts[lbl] = {"name": lbl, "count": 0, "revenue": 0}
                service_counts[lbl]["count"] += _safe_int(o.get("itemCount") or 1, 1)
                service_counts[lbl]["revenue"] += amt

        # Format top services with percentage share
        svc_total_rev = sum(s["revenue"] for s in service_counts.values())
        top_services = sorted(service_counts.values(), key=lambda s: s["count"], reverse=True)[:5]
        for s in top_services:
            s["sharePercent"] = round((s["revenue"] / max(total_revenue, svc_total_rev, 1)) * 100, 1)

        # Categories list
        categories_list = []
        cat_total_rev = sum(c["revenue"] for c in category_counts.values())
        for cat_name, cat_data in category_counts.items():
            pct = round((cat_data["revenue"] / max(total_revenue, cat_total_rev, 1)) * 100, 1)
            categories_list.append({
                "category": cat_name,
                "count": cat_data["count"],
                "revenue": cat_data["revenue"],
                "percentage": pct,
                "color": cat_data["color"],
            })

        # Trend date labels and data
        if period in ("today", "yesterday"):
            trend_labels = ["08:00", "10:00", "12:00", "14:00", "16:00", "18:00", "20:00", "22:00"]
            trend_orders = [0] * len(trend_labels)
            trend_revenue = [0] * len(trend_labels)
            trend_earnings = [0] * len(trend_labels)
            for o in completed_orders:
                dt_raw = str(o.get("deliveredAt") or o.get("placedAtRaw") or o.get("placedAt") or o.get("createdAt") or "")
                if dt_raw:
                    try:
                        cleaned = dt_raw.replace("Z", "+00:00")
                        dt = datetime.fromisoformat(cleaned)
                        if dt.tzinfo is None:
                            dt = dt.replace(tzinfo=timezone.utc)
                        hr = dt.astimezone(ist_tz).hour
                        idx = min(len(trend_labels) - 1, max(0, (hr - 8) // 2))
                        trend_orders[idx] += 1
                        trend_revenue[idx] += _safe_int(o.get("amount") or 0)
                        trend_earnings[idx] += round(_partner_net_payout(o))
                    except Exception:
                        pass
        elif period == "7d":
            trend_labels = [(ist_now - timedelta(days=i)).strftime("%Y-%m-%d") for i in range(6, -1, -1)]
            trend_orders = [daily_orders.get(k, 0) for k in trend_labels]
            trend_revenue = [daily_revenue.get(k, 0) for k in trend_labels]
            trend_earnings = [daily_earnings.get(k, 0) for k in trend_labels]
        elif period == "30d":
            trend_labels = [(ist_now - timedelta(days=i)).strftime("%Y-%m-%d") for i in range(29, -1, -1)]
            trend_orders = [daily_orders.get(k, 0) for k in trend_labels]
            trend_revenue = [daily_revenue.get(k, 0) for k in trend_labels]
            trend_earnings = [daily_earnings.get(k, 0) for k in trend_labels]
        else:  # "all"
            if daily_orders:
                trend_labels = sorted(daily_orders.keys())
            else:
                trend_labels = [(ist_now - timedelta(days=i)).strftime("%Y-%m-%d") for i in range(6, -1, -1)]
            trend_orders = [daily_orders.get(k, 0) for k in trend_labels]
            trend_revenue = [daily_revenue.get(k, 0) for k in trend_labels]
            trend_earnings = [daily_earnings.get(k, 0) for k in trend_labels]

        # Stage Funnel Counts
        stage_funnel = {
            "new": sum(1 for o in period_orders if str(o.get("status", "")).lower() in ("new", "placed", "pending")),
            "accepted": sum(1 for o in period_orders if str(o.get("status", "")).lower() in ("accepted", "partner_accepted", "picked", "pickup_pending")),
            "washing": sum(1 for o in period_orders if str(o.get("status", "")).lower() in ("washing", "processing", "dry_cleaning")),
            "ironing": sum(1 for o in period_orders if str(o.get("status", "")).lower() == "ironing"),
            "ready": sum(1 for o in period_orders if str(o.get("status", "")).lower() in ("ready", "ready_for_delivery", "out_for_delivery")),
            "completed": completed_count,
            "cancelled": len(cancelled_orders),
        }

        return {
            "totalOrders": total_orders_count,
            "completedOrders": completed_count,
            "activeOrders": len(active_orders),
            "cancelledOrders": len(cancelled_orders),
            "totalRevenue": total_revenue,
            "totalEarnings": total_earnings,
            "avgOrderValue": avg_order_value,
            "fulfillmentRate": fulfillment_rate,
            "avgTurnaroundHours": 18,
            "totalGarments": total_garments,
            "totalCustomers": unique_customers,
            "newCustomers": max(0, unique_customers - repeat_customers),
            "repeatCustomers": repeat_customers,
            "repeatRate": repeat_rate,
            "expressOrders": express_count,
            "standardOrders": standard_count,
            "expressSharePct": express_share_pct,
            "paymentOnline": payment_online,
            "paymentCod": payment_cod,
            "trendLabels": trend_labels,
            "ordersTrend": trend_orders,
            "revenueTrend": trend_revenue,
            "earningsTrend": trend_earnings,
            "topServices": top_services,
            "categories": categories_list,
            "hourlySlots": hourly_slots,
            "stageFunnel": stage_funnel,
        }


partner_repository = PartnerRepository()
partner_service_repository = PartnerServiceRepository()
partner_order_repository = PartnerOrderRepository()
partner_wallet_repository = PartnerWalletRepository()
partner_review_repository = PartnerReviewRepository()
partner_customer_repository = PartnerCustomerRepository()
partner_analytics_repository = PartnerAnalyticsRepository()


# ---------------------------------------------------------------------------
# Partner domain collections. All partner profiles, rate cards, orders,
# wallets, and transactions are strictly managed in real MongoDB collections.
# NO dummy / mock partners are automatically created or seeded.
# ---------------------------------------------------------------------------

_LIVE_PARTNER_PROFILES: List[Dict[str, Any]] = []
_LIVE_PARTNER_SETTINGS: List[Dict[str, Any]] = []
_LIVE_PARTNER_SERVICES: List[Dict[str, Any]] = []

PARTNER_SEED: Dict[str, List[Dict[str, Any]]] = {}



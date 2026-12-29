"""Rider repositories — Sprint 5.2 (Rider MongoDB integration).

Collections
    rider_profiles              one document per rider (profile + online state)
    rider_deliveries             the rider's view of orders (pickup/delivery tasks)
    rider_earnings               per-day earnings ledger used to compute totals
    rider_wallets                one wallet document per rider
    rider_wallet_transactions    wallet ledger entries
    rider_notifications          the rider's notification feed
    rider_analytics              per-day delivery/earnings analytics
    rider_settings               online/vehicle/notification preferences

Every reader falls back to the seeded demo rider (`rider-demo-1`) so the
preview app is never blank even before a real rider signs in.
"""

from __future__ import annotations

import asyncio
import random
import uuid
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional

from app.core.async_locks import LoopScopedKeyedLocks
from app.db.client import database
from app.services import order_lifecycle as lifecycle
from app.core.privacy import mask_phone

PROFILES = "rider_profiles"
DELIVERIES = "rider_deliveries"
EARNINGS = "rider_earnings"
WALLETS = "rider_wallets"
WALLET_TXNS = "rider_wallet_transactions"
NOTIFICATIONS = "rider_notifications"
ANALYTICS = "rider_analytics"
SETTINGS = "rider_settings"

IST_TZ = timezone(timedelta(hours=5, minutes=30))


def _ist_now() -> datetime:
    return datetime.now(IST_TZ)


def _ist_today_str() -> str:
    return _ist_now().strftime("%Y-%m-%d")


def _as_dict(value: Any) -> Dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _as_float(value: Any, default: float = 0.0) -> float:
    if value is None or isinstance(value, (bool, dict, list)):
        return default
    try:
        num = float(value)
        return num if num == num else default
    except (TypeError, ValueError):
        return default


def _as_int(value: Any, default: int = 0) -> int:
    if value is None or isinstance(value, (bool, dict, list)):
        return default
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return default


def _ist_date(ts_val: Any) -> str:
    if not ts_val:
        return ""
    s = str(ts_val).strip()
    if not s:
        return ""
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(IST_TZ).strftime("%Y-%m-%d")
    except Exception:
        return s[:10]

STATUS_LABEL = {
    "assigned": "Assigned",
    "accepted": "Accepted",
    "picked": "Picked up from customer",
    "at-partner": "Dropped at store",
    "ready-for-delivery": "Laundry completed",
    "delivered": "Delivered",
    "cancelled": "Cancelled",
    "failed": "Failed",
}


def _rider_id_variants(rider_id: str) -> set[str]:
    clean = str(rider_id or "").strip()
    if not clean:
        return set()
    target_ids = {clean, clean.lower(), clean.upper()}
    if clean.upper().startswith("CAP-"):
        suffix = clean[4:]
        target_ids.add(f"rdr-{suffix.lower()}")
        target_ids.add(f"rdr-{suffix}")
    elif clean.lower().startswith("rdr-"):
        suffix = clean[4:]
        target_ids.add(f"CAP-{suffix.upper()}")
        target_ids.add(f"cap-{suffix.lower()}")
    return target_ids


def _duration_minutes_from_order(document: Dict[str, Any], task: Dict[str, Any]) -> int:
    explicit = _as_int(task.get("durationMinutes") or document.get("durationMinutes"), 0)
    if explicit > 0:
        return explicit
    start_ts = document.get("acceptedAt") or document.get("pickedUpAt") or document.get("assignedAt") or document.get("createdAt")
    end_ts = (
        task.get("deliveredAt")
        or document.get("deliveredAt")
        or document.get("completedAt")
        or document.get("droppedAtPartnerAt")
        or document.get("droppedAtStoreAt")
    )
    if start_ts and end_ts:
        try:
            dt_s = datetime.fromisoformat(str(start_ts).replace("Z", "+00:00"))
            dt_e = datetime.fromisoformat(str(end_ts).replace("Z", "+00:00"))
            mins = round((dt_e - dt_s).total_seconds() / 60.0)
            if mins > 0:
                return min(mins, 480)
        except Exception:
            pass
    return 0


def _now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _public(document: Dict[str, Any], drop: tuple = ("_id",)) -> Dict[str, Any]:
    return {k: v for k, v in document.items() if k not in drop}


class RiderAccessError(Exception):
    """The signed-in account may not act as a rider."""


class RiderProfileRepository:
    async def get(self, rider_id: str) -> Optional[Dict[str, Any]]:
        return await database.find_one(
            PROFILES,
            {"$or": [{"_id": rider_id}, {"riderId": rider_id}, {"userId": rider_id}]},
        )

    async def resolve_rider_id(self, user, *, require_profile: bool = False) -> str:
        """The rider id for the signed-in account — enforces profile existence when require_profile=True."""
        role = getattr(user, "role", None)
        role_value = str(getattr(role, "value", role) or "")
        if role_value != "rider":
            raise RiderAccessError("This account is not a rider account")

        from app.db.repositories import find_rider_profile_for_user

        profile = await find_rider_profile_for_user(
            user_id=getattr(user, "id", None),
            linked_id=getattr(user, "linked_id", None),
            phone=getattr(user, "phone", None),
        )
        if profile:
            return str(profile.get("_id") or profile.get("riderId") or profile.get("id"))

        if require_profile:
            raise RiderAccessError("RIDER_NOT_REGISTERED: Captain profile does not exist. Please complete registration.")

        account = await database.find_one("riders", {"user_id": getattr(user, "id", "")}) or {}
        rider_id = account.get("rider_id") or account.get("riderId") or getattr(user, "linked_id", None) or getattr(user, "id", "")
        from app.core.identifiers import format_captain_id
        return format_captain_id(str(rider_id))

    async def link_account(self, user_id: str, rider_id: str) -> None:
        await database.update("riders", {"user_id": user_id}, {"rider_id": rider_id}, upsert=True)

    async def update(self, rider_id: str, changes: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        variants = list(_rider_id_variants(rider_id)) or [rider_id]
        return await database.update(
            PROFILES,
            {"$or": [{"_id": {"$in": variants}}, {"riderId": {"$in": variants}}, {"userId": rider_id}]},
            changes,
        )

    async def set_online(self, rider_id: str, is_online: Optional[bool]) -> Dict[str, Any]:
        from datetime import datetime, timezone
        from app.db.repositories import compute_rider_auth_state
        from app.services.socket_service import broadcast_rider_status

        profile = await database.find_one(PROFILES, {"$or": [{"_id": rider_id}, {"riderId": rider_id}]})
        if not profile:
            raise RiderAccessError("RIDER_NOT_REGISTERED: Complete Captain registration before going online.")

        state = compute_rider_auth_state(profile, None)
        if state["account_status"] in ("suspended", "blocked"):
            raise RiderAccessError("RIDER_SUSPENDED: Account is suspended.")
        if state["account_status"] == "rejected":
            raise RiderAccessError("RIDER_REJECTED: KYC application requires correction.")
        if not state["is_onboarded"] or not state["is_verified"]:
            raise RiderAccessError("RIDER_PENDING_APPROVAL: Admin approval is required before going online.")

        from app.core.identifiers import format_captain_id
        target_id = str(profile.get("_id") or rider_id)
        formatted_id = format_captain_id(str(profile.get("riderId") or target_id))
        current = bool(profile.get("isOnline", False))
        next_value = bool(is_online) if is_online is not None else (not current)
        now_iso = datetime.now(timezone.utc).isoformat()

        # 1. Update rider_profiles (preserve KYC/approval status = active; store duty state in isOnline / liveState)
        profile_patch: Dict[str, Any] = {
            "isOnline": next_value,
            "liveState": "online" if next_value else "offline",
            "status": "active",
            "lastActiveAt": now_iso,
            "updatedAt": now_iso,
        }
        if next_value:
            profile_patch["lastOnlineAt"] = now_iso
        id_candidates = list({cid for cid in (rider_id, target_id, formatted_id) if cid})
        await database.update(
            PROFILES,
            {"$or": [{"_id": {"$in": id_candidates}}, {"riderId": {"$in": id_candidates}}]},
            profile_patch,
        )

        # 2. Update riders & admin_riders collections (preserve approval status, sync duty state)
        await database.update(
            "riders",
            {"$or": [{"_id": {"$in": id_candidates}}, {"id": {"$in": id_candidates}}, {"rider_id": {"$in": id_candidates}}]},
            {
                "is_available": next_value,
                "isOnline": next_value,
                "liveState": "online" if next_value else "offline",
                "status": "active",
                "updated_at": now_iso,
            },
        )
        await database.update(
            "admin_riders",
            {"$or": [{"_id": {"$in": id_candidates}}, {"riderId": {"$in": id_candidates}}]},
            {
                "isOnline": next_value,
                "liveState": "online" if next_value else "offline",
                "updatedAt": now_iso,
            },
        )

        # 3. Update rider_settings
        await database.update(SETTINGS, {"_id": target_id}, {"isOnline": next_value, "updatedAt": now_iso}, upsert=True)

        # 4. Update live_locations (For Admin Live Map Telemetry)
        r_name = profile.get("fullName") or profile.get("name") or target_id
        r_lat = profile.get("lat") or profile.get("latitude")
        r_lng = profile.get("lng") or profile.get("longitude")
        await database.update(
            "live_locations",
            {"_id": f"rider:{target_id}"},
            {
                "kind": "rider",
                "label": r_name,
                "isOnline": next_value,
                "status": "online" if next_value else "offline",
                "latitude": float(r_lat) if r_lat is not None else 0.0,
                "longitude": float(r_lng) if r_lng is not None else 0.0,
                "updatedAt": now_iso,
            },
            upsert=True,
        )

        # 5. Broadcast real-time event scoped strictly to this rider + Admins
        await broadcast_rider_status(
            rider_id=formatted_id,
            is_online=next_value,
            status="online" if next_value else "offline",
            lat=float(r_lat) if r_lat is not None else None,
            lng=float(r_lng) if r_lng is not None else None,
            last_active_at=now_iso,
            extra={"rawRiderId": target_id},
        )

        return {
            "ok": True,
            "isOnline": next_value,
            "status": "online" if next_value else "offline",
            "lastActiveAt": now_iso,
        }


class RiderSettingsRepository:
    async def get(self, rider_id: str) -> Dict[str, Any]:
        settings = await database.find_one(SETTINGS, {"_id": rider_id})
        profile = await database.find_one(PROFILES, {"_id": rider_id}) or {}
        if settings is None:
            return {
                "isOnline": bool(profile.get("isOnline", False)),
                "vehicle": profile.get("vehicleType", ""),
                "plate": profile.get("vehicleNumber", ""),
                "notificationsEnabled": True,
            }
        return _public(settings)

    async def update(self, rider_id: str, changes: Dict[str, Any]) -> Dict[str, Any]:
        await database.update(SETTINGS, {"_id": rider_id}, changes, upsert=True)
        return await self.get(rider_id)


class RiderDeliveryRepository:
    """The rider's view of the ONE canonical order (customer_orders).

    Tasks are not a separate record: they are the same order document the
    customer, partner and admin see, projected into the rider vocabulary and
    mutated only through the shared lifecycle service.
    """

    async def _orders_for(self, rider_id: str) -> List[Dict[str, Any]]:
        target_ids = _rider_id_variants(rider_id)

        def _is_my_rider(val: Any) -> bool:
            return bool(val and str(val) in target_ids)

        # 1. Orders already assigned or claimed by this rider in customer_orders
        all_orders = await database.find_many(lifecycle.ORDERS, {})
        assigned_docs = [
            d
            for d in all_orders
            if _is_my_rider((d.get("rider") or {}).get("id"))
            or _is_my_rider((d.get("pickupRider") or {}).get("id"))
            or _is_my_rider(d.get("riderId"))
            or _is_my_rider(d.get("rider_id"))
            or _is_my_rider(d.get("assignedRiderId"))
            or _is_my_rider(d.get("pickupRiderId"))
            or _is_my_rider(d.get("deliveryRiderId"))
            or (_is_my_rider(d.get("originalRiderId")) and not d.get("riderDeliveryOptOut"))
            or (d.get("reassignment") and (_is_my_rider(d.get("reassignment", {}).get("assignedTransferRiderId")) or (_is_my_rider(d.get("reassignment", {}).get("originalRiderId")) and not d.get("riderDeliveryOptOut"))))
        ]
        assigned_ids = {str(d.get("_id") or "") for d in assigned_docs}

        # Also check rides assigned to this rider in rides collection
        try:
            assigned_rides = await database.find_many("rides", {"$or": [{"riderId": {"$in": list(target_ids)}}, {"assignedRiderId": {"$in": list(target_ids)}}]})
            for ar in (assigned_rides or []):
                roid = ar.get("orderId")
                if roid and roid not in assigned_ids:
                    ord_doc = await lifecycle.find_order(roid)
                    if ord_doc:
                        assigned_docs.append(ord_doc)
                        assigned_ids.add(roid)
        except Exception:
            pass

        # 2. Pending trip offers dispatched to this rider in rider_offers
        now_iso = lifecycle.now_iso()
        offers = await database.find_many(
            "rider_offers",
            {"riderId": {"$in": list(target_ids)}, "status": "pending"},
        )
        offer_order_ids = [
            str(o.get("orderId") or "")
            for o in offers
            if o.get("orderId")
            and str(o.get("orderId")) not in assigned_ids
            and str(o.get("expiresAt") or "9999") > now_iso
        ]

        offer_docs = []
        for oid in offer_order_ids:
            ord_doc = await lifecycle.find_order(oid)
            if ord_doc and ord_doc.get("status") in (
                lifecycle.PARTNER_ACCEPTED,
                lifecycle.RIDER_SEARCHING,
                lifecycle.PICKUP_RIDER_ASSIGNED,
                lifecycle.RIDER_ASSIGNED,
            ):
                doc_copy = dict(ord_doc)
                if not doc_copy.get("rider"):
                    doc_copy["rider"] = {"id": rider_id, "status": "assigned"}
                offer_docs.append(doc_copy)

        terminal_statuses = {
            lifecycle.DELIVERED,
            lifecycle.COMPLETED,
            lifecycle.CANCELLED,
            lifecycle.REFUNDED,
            lifecycle.PAYMENT_FAILED,
        }
        combined = offer_docs + assigned_docs
        combined.sort(key=lambda d: d.get("createdAt") or "", reverse=True)
        # Keep active, waiting/processing, and ready orders ahead of historical terminal orders so page 1 never hides them
        combined.sort(key=lambda d: 1 if lifecycle.order_status(d) in terminal_statuses else 0)
        return combined


    async def _enrich_real_locations(
        self, order: Dict[str, Any], task: Dict[str, Any]
    ) -> Dict[str, Any]:
        """Guarantee exact real Partner Store & Customer addresses and coords (never mixes them up)."""
        p_coords = task.get("partnerCoords") or {}
        c_coords = task.get("customerCoords") or {}
        p_lat_curr = float(p_coords.get("lat") or 0.0)
        p_lng_curr = float(p_coords.get("lng") or 0.0)
        c_lat_curr = float(c_coords.get("lat") or 0.0)
        c_lng_curr = float(c_coords.get("lng") or 0.0)

        is_partner_missing = abs(p_lat_curr) < 0.001 and abs(p_lng_curr) < 0.001
        is_partner_cloned_from_customer = (
            (abs(c_lat_curr) > 0.001 or abs(c_lng_curr) > 0.001)
            and abs(p_lat_curr - c_lat_curr) < 0.0001
            and abs(p_lng_curr - c_lng_curr) < 0.0001
        )
        cur_p_addr = str(task.get("partnerAddress") or "").strip()
        is_generic_partner_addr = cur_p_addr in ("", "QuickPress Partner Store Hub", "QuickPress Partner Store", "Partner Store", "Partner Store Location")

        if is_partner_missing or is_partner_cloned_from_customer or is_generic_partner_addr:
            partner_id = str(
                (order.get("partner") or {}).get("id")
                or order.get("partnerId")
                or order.get("partner_id")
                or ""
            ).strip()
            if partner_id:
                prof = await database.find_one(
                    "partner_profiles",
                    {"$or": [{"_id": partner_id}, {"partnerId": partner_id}]},
                ) or await database.find_one(
                    "partners",
                    {"$or": [{"_id": partner_id}, {"partner_id": partner_id}]},
                )
                if prof:
                    ploc = prof.get("location") if isinstance(prof.get("location"), dict) else {}
                    plat = prof.get("latitude") or prof.get("lat") or ploc.get("latitude") or ploc.get("lat")
                    plng = prof.get("longitude") or prof.get("lng") or ploc.get("longitude") or ploc.get("lng")
                    if plat is not None and plng is not None and (abs(float(plat)) > 0.001 or abs(float(plng)) > 0.001):
                        f_plat, f_plng = float(plat), float(plng)
                        task["partnerCoords"] = {"lat": f_plat, "lng": f_plng}
                        task["partnerLocation"] = {"latitude": f_plat, "longitude": f_plng}
                        if task.get("taskType") == "delivery":
                            task["pickupCoords"] = {"lat": f_plat, "lng": f_plng}
                            task["pickupLocation"] = {"latitude": f_plat, "longitude": f_plng}
                        else:
                            task["dropCoords"] = {"lat": f_plat, "lng": f_plng}
                    p_addr = prof.get("address") or prof.get("formattedAddress") or ploc.get("address")
                    if p_addr and (is_generic_partner_addr or len(str(p_addr).strip()) > len(cur_p_addr)):
                        task["partnerAddress"] = str(p_addr).strip()
                        if task.get("taskType") == "delivery":
                            task["pickupAddress"] = task["partnerAddress"]
                    p_name = prof.get("storeName") or prof.get("businessName") or prof.get("name")
                    if p_name and (not task.get("partnerName") or task.get("partnerName") == "QuickPress Laundry Store"):
                        task["partnerName"] = str(p_name).strip()

        # Geocode partnerAddress if coordinates remain empty
        p_coords_after = task.get("partnerCoords") or {}
        if abs(float(p_coords_after.get("lat") or 0.0)) < 0.001 and abs(float(p_coords_after.get("lng") or 0.0)) < 0.001:
            p_addr_text = str(task.get("partnerAddress") or "").strip()
            if p_addr_text and len(p_addr_text) >= 5 and p_addr_text not in (
                "QuickPress Partner Store Hub",
                "QuickPress Partner Store",
                "Partner Store",
                "Partner Store Location",
            ):
                try:
                    from app.core import maps as maps_svc

                    pgeo = await maps_svc.geocode(p_addr_text)
                    g_plat, g_plng = pgeo.get("latitude"), pgeo.get("longitude")
                    if g_plat is not None and g_plng is not None and (abs(float(g_plat)) > 0.001 or abs(float(g_plng)) > 0.001):
                        f_plat, f_plng = float(g_plat), float(g_plng)
                        task["partnerCoords"] = {"lat": f_plat, "lng": f_plng}
                        task["partnerLocation"] = {"latitude": f_plat, "longitude": f_plng}
                        if task.get("taskType") == "delivery":
                            task["pickupCoords"] = {"lat": f_plat, "lng": f_plng}
                            task["pickupLocation"] = {"latitude": f_plat, "longitude": f_plng}
                        else:
                            task["dropCoords"] = {"lat": f_plat, "lng": f_plng}
                except Exception:
                    pass

        c_coords = task.get("customerCoords") or {}
        if abs(float(c_coords.get("lat") or 0.0)) < 0.001 and abs(float(c_coords.get("lng") or 0.0)) < 0.001:
            cust_addr_text = str(task.get("customerAddress") or task.get("deliveryAddress") or task.get("pickupAddress") or "").strip()
            if cust_addr_text and len(cust_addr_text) >= 5 and cust_addr_text not in (
                "Customer Pickup Location",
                "Customer Delivery Address",
                "Customer Address",
            ):
                try:
                    from app.core import maps as maps_svc

                    geo = await maps_svc.geocode(cust_addr_text)
                    g_lat, g_lng = geo.get("latitude"), geo.get("longitude")
                    if g_lat is not None and g_lng is not None and (abs(float(g_lat)) > 0.001 or abs(float(g_lng)) > 0.001):
                        f_clat, f_clng = float(g_lat), float(g_lng)
                        task["customerCoords"] = {"lat": f_clat, "lng": f_clng}
                        task["deliveryLocation"] = {"latitude": f_clat, "longitude": f_clng}
                        if task.get("taskType") == "delivery":
                            task["dropCoords"] = {"lat": f_clat, "lng": f_clng}
                        else:
                            task["pickupCoords"] = {"lat": f_clat, "lng": f_clng}
                            task["pickupLocation"] = {"latitude": f_clat, "longitude": f_clng}
                except Exception:
                    pass
        return task

    async def list(
        self,
        rider_id: str,
        *,
        q: Optional[str] = None,
        status: Optional[str] = None,
        page: int = 1,
        page_size: int = 20,
    ) -> Dict[str, Any]:
        raw_orders = await self._orders_for(rider_id)
        items = [await self._enrich_real_locations(d, lifecycle.to_rider_delivery(d)) for d in raw_orders]
        if status and status != "all":
            items = [item for item in items if item["status"] == status]
        if q:
            term = q.strip().lower()
            items = [
                item
                for item in items
                if term
                in f"{item['code']} {item['customerName']} {item['partnerName']}".lower()
            ]
        page = max(1, page)
        page_size = max(1, min(page_size, 100))
        return {
            "items": items[(page - 1) * page_size : page * page_size],
            "total": len(items),
            "page": page,
            "pageSize": page_size,
            "hasMore": page * page_size < len(items),
        }

    async def all(self, rider_id: str) -> List[Dict[str, Any]]:
        return [lifecycle.to_rider_delivery(d) for d in await self._orders_for(rider_id)]

    async def by_id(self, order_id: str, rider_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
        order = await lifecycle.find_order(order_id)
        if order is None:
            return None
        if rider_id is not None:
            lifecycle.assert_rider(order, rider_id)
        task = lifecycle.to_rider_delivery(order)
        return await self._enrich_real_locations(order, task)

    async def _transition(
        self,
        order_id: str,
        rider_id: str,
        target: str,
        *,
        metadata: Optional[Dict[str, Any]] = None,
        changes: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        try:
            order = await lifecycle.get_order(order_id)
        except lifecycle.OrderNotFoundError as error:
            raise LookupError(str(error)) from error
        lifecycle.assert_rider(order, rider_id)
        try:
            updated = await lifecycle.transition(
                order_id,
                target,
                actor_id=rider_id,
                actor_role="rider",
                metadata=metadata,
                changes=changes,
            )
        except (lifecycle.InvalidTransitionError, lifecycle.DuplicateActionError) as error:
            raise ValueError(str(error)) from error
        return lifecycle.to_rider_delivery(updated)

    async def accept(self, order_id: str, rider_id: str) -> Dict[str, Any]:
        from app.services.rider_dispatch import rider_dispatch_engine
        updated = await rider_dispatch_engine.claim_rider_offer(order_id, rider_id)
        return lifecycle.to_rider_delivery(updated)

    async def reject(self, order_id: str, rider_id: str = "", reason: str = "Declined by rider") -> Dict[str, Any]:
        from app.services.rider_dispatch import rider_dispatch_engine
        try:
            return await rider_dispatch_engine.decline_rider_offer(order_id, rider_id)
        except Exception:
            return {"ok": True, "orderId": order_id}


    async def pickup(self, order_id: str, rider_id: str = "", otp: Optional[str] = None) -> Dict[str, Any]:
        from app.services.rider_dispatch import rider_dispatch_engine
        updated = await rider_dispatch_engine.verify_pickup_otp(order_id, rider_id, otp or "")
        return lifecycle.to_rider_delivery(updated)

    async def drop_at_partner(self, order_id: str, rider_id: str = "") -> Dict[str, Any]:
        from app.services.rider_dispatch import rider_dispatch_engine
        updated = await rider_dispatch_engine.rider_drop_at_partner(order_id, rider_id)
        return lifecycle.to_rider_delivery(updated)

    async def start_delivery(self, order_id: str, rider_id: str = "", otp: Optional[str] = None) -> Dict[str, Any]:
        from app.services.rider_dispatch import rider_dispatch_engine
        order = await lifecycle.get_order(order_id)
        dispatch_otp_obj = (order.get("otp") or {}).get("dispatch")
        
        # If dispatch OTP exists and code provided (or required), verify it
        if otp or dispatch_otp_obj:
            updated = await rider_dispatch_engine.verify_dispatch_otp(order_id, rider_id, otp or "")
        else:
            updated = await self._transition(order_id, rider_id, lifecycle.OUT_FOR_DELIVERY)
        return lifecycle.to_rider_delivery(updated)

    async def deliver(self, order_id: str, rider_id: str = "", otp: Optional[str] = None) -> Dict[str, Any]:
        from app.services.rider_dispatch import rider_dispatch_engine
        updated = await rider_dispatch_engine.verify_delivery_otp(order_id, rider_id, otp or "")
        return lifecycle.to_rider_delivery(updated)

    async def history(self, rider_id: str) -> List[Dict[str, Any]]:
        rows: List[Dict[str, Any]] = []
        seen_order_ids = set()
        target_ids = _rider_id_variants(rider_id)
        target_list = list(target_ids) or [rider_id]

        orders_docs = await self._orders_for(rider_id)
        candidate_ids = [
            str(d.get("id") or d.get("_id") or d.get("orderId") or "")
            for d in orders_docs
            if d.get("id") or d.get("_id") or d.get("orderId")
        ]

        # Real wallet credits for this rider grouped by orderId / orderCode
        credits_by_order: Dict[str, List[Dict[str, Any]]] = {}
        try:
            all_txns = await database.find_sorted(
                WALLET_TXNS,
                {"$or": [{"riderId": {"$in": target_list}}, {"rider_id": {"$in": target_list}}]},
                sort=[("date", -1)],
            ) or []
            for tx in all_txns:
                if tx.get("direction") != "credit":
                    continue
                k_id = str(tx.get("orderId") or "").strip()
                k_code = str(tx.get("orderCode") or "").strip()
                if k_id:
                    credits_by_order.setdefault(k_id, []).append(tx)
                if k_code and k_code != k_id:
                    credits_by_order.setdefault(k_code, []).append(tx)
        except Exception:
            pass

        reviews_by_oid: Dict[str, Dict[str, Any]] = {}
        if candidate_ids:
            try:
                rev_docs = await database.find_many(
                    "order_reviews",
                    {"orderId": {"$in": candidate_ids}},
                ) or []
                for rev in rev_docs:
                    oid_key = str(rev.get("orderId") or "")
                    if not oid_key:
                        continue
                    # Prefer rider-submitted review record when multiple exist, else store customer review too
                    if rev.get("sourceRole") == "rider" or oid_key not in reviews_by_oid:
                        reviews_by_oid[oid_key] = rev
            except Exception:
                pass

        for document in orders_docs:
            try:
                status = str(lifecycle.order_status(document)).lower()
                task = lifecycle.to_rider_delivery(document)
                order_id = str(task.get("id") or document.get("id") or document.get("_id") or "")
                order_code = str(task.get("code") or document.get("code") or (order_id[-6:].upper() if len(order_id) >= 6 else order_id))
                if not order_id:
                    continue
                seen_order_ids.add(order_id)

                matched_txns = credits_by_order.get(order_id) or credits_by_order.get(order_code) or []
                wallet_earned = round(sum(float(t.get("amount") or 0) for t in matched_txns), 2)

                fin = _as_dict(document.get("financialSnapshot") or task.get("financialSnapshot"))
                actual_payout = _as_float(
                    document.get("deliverySettlement")
                    or fin.get("actualDeliveryFee")
                    or fin.get("deliveryFee")
                    or task.get("estimatedEarning")
                    or document.get("estimatedEarning")
                    or document.get("fare"),
                    0.0,
                )

                from app.services.geofence_guard_service import is_ride_excluded_from_stats
                ride_excluded = is_ride_excluded_from_stats(document)

                # Determine whether this Captain completed their leg (full delivery OR settled pickup handover with opt-out/reassignment)
                pickup_rider_id = str(
                    document.get("pickupRiderId")
                    or (document.get("pickupRider") or {}).get("id")
                    or document.get("originalRiderId")
                    or ""
                ).strip()
                delivery_rider_id = str(
                    document.get("deliveryRiderId")
                    or (document.get("reassignment") or {}).get("assignedTransferRiderId")
                    or ""
                ).strip()
                is_pickup_rider = (not pickup_rider_id) or (pickup_rider_id in target_ids)
                is_delivery_rider = bool(delivery_rider_id and delivery_rider_id in target_ids)
                handed_over_at_store = bool(
                    document.get("pickupLegSettled")
                    or document.get("partnerHandoverConfirmed")
                    or document.get("droppedAtPartnerAt")
                    or document.get("droppedAtStoreAt")
                    or status in ("at_partner", "at_store", "store_drop_confirmed", "store_received", "processing", "washing", "ironing", "ready", "ready_for_delivery")
                )
                opted_out_or_transferred = bool(
                    document.get("riderDeliveryOptOut")
                    or (delivery_rider_id and delivery_rider_id not in target_ids)
                )

                if ride_excluded:
                    outcome = "excluded"
                    payout = 0.0
                elif status in (lifecycle.DELIVERED, "completed", "delivery_otp_verified"):
                    outcome = "completed"
                    if wallet_earned > 0:
                        payout = wallet_earned
                    elif opted_out_or_transferred and is_pickup_rider and not is_delivery_rider:
                        payout = _as_float(document.get("pickupLegPayout"), actual_payout)
                    else:
                        payout = actual_payout
                elif status in (lifecycle.CANCELLED, "cancelled"):
                    outcome = "cancelled"
                    payout = wallet_earned if wallet_earned > 0 else 0.0
                elif status in ("missed", "rejected", "declined", "expired", "claimed_by_other"):
                    outcome = "missed"
                    payout = 0.0
                elif handed_over_at_store and opted_out_or_transferred and is_pickup_rider and not is_delivery_rider:
                    outcome = "completed"
                    payout = wallet_earned if wallet_earned > 0 else _as_float(document.get("pickupLegPayout"), actual_payout)
                else:
                    outcome = "processing"
                    payout = wallet_earned if wallet_earned > 0 else actual_payout

                existing_rev = reviews_by_oid.get(order_id)

                dist = _as_float(task.get("distanceKm") or document.get("distanceKm") or document.get("pickupDistanceKm"), 0.0)
                dur = _duration_minutes_from_order(document, task)

                p_transit = max(4, round(dist * 1.5)) if dur > 0 else 0
                s_proc = max(8, round(dur * 0.35)) if dur > 0 else 0
                d_transit = max(4, dur - p_transit - s_proc) if dur > 0 else 0

                delivered_ts = (
                    task.get("deliveredAt")
                    or document.get("deliveredAt")
                    or document.get("completedAt")
                    or (document.get("droppedAtPartnerAt") if outcome == "completed" and opted_out_or_transferred else None)
                    or task.get("updatedAt")
                    or task.get("placedAt")
                    or _now()
                )
                p_date = task.get("placedAt") or document.get("createdAt") or delivered_ts
                raw_items = document.get("items")
                items_list = raw_items if isinstance(raw_items, list) else []
                totals = _as_dict(document.get("totals"))
                partner_doc = _as_dict(document.get("partner"))
                pickup_loc = _as_dict(document.get("pickupLocation"))
                drop_loc = _as_dict(document.get("dropLocation"))
                raw_addr = document.get("address")
                addr_dict = _as_dict(raw_addr)
                addr_fallback = raw_addr if isinstance(raw_addr, str) else ""

                txn_surge = round(sum(float(t.get("amount") or 0) for t in matched_txns if "surge" in (t.get("title") or "").lower() or t.get("kind") in ("surge", "express_bonus")), 2)
                txn_tip = round(sum(float(t.get("amount") or 0) for t in matched_txns if t.get("kind") == "tip"), 2)
                txn_dist = round(sum(float(t.get("amount") or 0) for t in matched_txns if t.get("kind") == "distance_bonus"), 2)

                dist_bonus_val = txn_dist if txn_dist > 0 else _as_float(document.get("distanceBonus"), 0.0)
                surge_bonus_val = txn_surge if txn_surge > 0 else _as_float(document.get("surgeBonus") or document.get("riderExpressBonus"), 0.0)
                bag_surcharge_val = _as_float(document.get("bagSurcharge"), 0.0)
                tip_val = txn_tip if txn_tip > 0 else _as_float(
                    document.get("tipAmount") or (existing_rev.get("tipAmount") if existing_rev else 0.0),
                    0.0,
                )
                base_fare_val = max(
                    0.0,
                    round(payout - dist_bonus_val - surge_bonus_val - bag_surcharge_val - tip_val, 2),
                ) if payout > 0 else 0.0

                rating_raw = (
                    document.get("riderRating")
                    or document.get("customerRatingToRider")
                    or (existing_rev.get("customerRating") if existing_rev else None)
                    or document.get("rating")
                )
                if isinstance(rating_raw, dict):
                    rating_raw = rating_raw.get("stars") or rating_raw.get("rating") or rating_raw.get("score")

                resolved_ride_type = (
                    "Pickup Leg"
                    if opted_out_or_transferred and is_pickup_rider and not is_delivery_rider
                    else ("Delivery Leg" if is_delivery_rider and not is_pickup_rider else str(task.get("rideType") or document.get("type") or "Round Trip"))
                )

                rows.append(
                    {
                        "id": order_id,
                        "code": order_code,
                        "customerName": task.get("customerName") or "Customer",
                        "customerPhone": mask_phone(task.get("customerPhone") or "") if task.get("customerPhone") else "",
                        "customerPhoneMasked": mask_phone(task.get("customerPhone") or "") if task.get("customerPhone") else "",
                        "isNumberMasked": True,
                        "partnerName": task.get("partnerName") or partner_doc.get("name") or "",
                        "partnerPhone": task.get("partnerPhone") or partner_doc.get("phone") or "",
                        "pickupAddress": task.get("pickupAddress") or pickup_loc.get("address") or "",
                        "pickupPhone": pickup_loc.get("phone") or task.get("partnerPhone") or "",
                        "pickupTime": task.get("pickedUpAt") or task.get("pickedAt") or document.get("pickedUpAt"),
                        "acceptedTime": document.get("acceptedAt") or document.get("assignedAt"),
                        "arrivedPickupTime": document.get("arrivedAtPickupAt"),
                        "pickupOtp": str(task.get("pickupOtp") or document.get("pickupOtp") or ""),
                        "storeName": task.get("partnerName") or partner_doc.get("name") or "",
                        "storeAddress": task.get("partnerAddress") or partner_doc.get("address") or "",
                        "storePhone": task.get("partnerPhone") or partner_doc.get("phone") or "",
                        "storeArrivalTime": document.get("droppedAtPartnerAt") or document.get("storeArrivalAt"),
                        "storeDispatchTime": document.get("dispatchedAt") or document.get("handedOverAt"),
                        "dispatchOtp": str(task.get("dispatchOtp") or document.get("dispatchOtp") or ""),
                        "bagCount": _as_int(document.get("bagCount") or document.get("packageCount"), len(items_list) or 1) or 1,
                        "itemSummary": document.get("itemSummary") or f"{len(items_list) or 1} Items",
                        "storeNotes": document.get("storeNotes") or "",
                        "dropAddress": task.get("dropAddress") or drop_loc.get("address") or addr_dict.get("line") or addr_fallback or "",
                        "deliveryArrivalTime": document.get("arrivedAtCustomerAt"),
                        "deliveredTime": delivered_ts,
                        "deliveryOtp": str(task.get("deliveryOtp") or ""),
                        "date": delivered_ts,
                        "placedAt": p_date,
                        "createdAt": p_date,
                        "amount": payout,
                        "pickupLegSettled": bool(document.get("pickupLegSettled") or handed_over_at_store),
                        "orderTotal": _as_float(task.get("amount") or totals.get("grandTotal") or document.get("total_amount"), 0.0),
                        "distanceKm": dist,
                        "durationMinutes": dur,
                        "pickupTransitMinutes": p_transit,
                        "storeProcessingMinutes": s_proc,
                        "deliveryTransitMinutes": d_transit,
                        "outcome": outcome,
                        "status": status,
                        "paymentType": task.get("paymentMode") or document.get("paymentMethod") or "Prepaid UPI",
                        "paymentStatus": "PAID" if task.get("paymentMode") != "cod" else ("COD COLLECTED" if outcome == "completed" else "COD PENDING"),
                        "rideType": resolved_ride_type,
                        "rating": _as_float(rating_raw, 0.0),
                        "feedback": (existing_rev.get("customerFeedback") if existing_rev else None) or document.get("feedback") or "",
                        "baseFare": base_fare_val,
                        "distanceBonus": dist_bonus_val,
                        "surgeBonus": surge_bonus_val,
                        "bagSurcharge": bag_surcharge_val,
                        "tipAmount": tip_val,
                        "serviceCharges": _as_float(totals.get("subtotal") or document.get("serviceCharges") or task.get("amount"), 0.0),
                        "customerDeliveryFee": _as_float(totals.get("deliveryFee") or totals.get("pickupFee") or document.get("customerDeliveryFee"), 0.0),
                        "customerGst": _as_float(totals.get("tax") or document.get("customerGst"), 0.0),
                        "reviewed": bool(existing_rev or document.get("isReviewed")),
                        "riderReview": {
                            "customerRating": existing_rev.get("customerRating", 5),
                            "customerFeedback": existing_rev.get("customerFeedback", ""),
                            "customerTags": existing_rev.get("customerTags", []),
                            "storeRating": existing_rev.get("storeRating", 5),
                            "storeFeedback": existing_rev.get("storeFeedback", ""),
                            "storeTags": existing_rev.get("storeTags", []),
                            "createdAt": existing_rev.get("createdAt"),
                        } if existing_rev else None,
                    }
                )
            except Exception as exc:
                import logging
                logging.getLogger(__name__).warning("Skipping malformed order in rider history (%s): %s", document.get("id") or document.get("_id"), exc)

        # Include missed/declined/expired offers for this rider from ride_assignments and rider_offers
        missed_candidates: List[Dict[str, Any]] = []
        try:
            missed_assigns = await database.find_many(
                "ride_assignments",
                {"riderId": {"$in": target_list}, "status": {"$in": ["rejected", "declined", "expired", "claimed_by_other", "missed"]}},
            ) or []
            missed_candidates.extend(missed_assigns)
        except Exception:
            pass
        try:
            missed_offers = await database.find_many(
                "rider_offers",
                {"riderId": {"$in": target_list}, "status": {"$in": ["rejected", "declined", "expired", "missed"]}},
            ) or []
            missed_candidates.extend(missed_offers)
        except Exception:
            pass

        for mdoc in missed_candidates:
            m_oid = str(mdoc.get("orderId") or mdoc.get("rideId") or "")
            if not m_oid or m_oid in seen_order_ids:
                continue
            seen_order_ids.add(m_oid)
            m_ts = mdoc.get("updatedAt") or mdoc.get("createdAt") or _now()
            rows.append(
                {
                    "id": m_oid,
                    "code": mdoc.get("orderCode") or (m_oid[-6:].upper() if len(m_oid) >= 6 else m_oid),
                    "customerName": mdoc.get("customerName") or "Customer",
                    "customerPhone": "",
                    "partnerName": mdoc.get("partnerName") or "Partner Store",
                    "pickupAddress": mdoc.get("pickupAddress") or "",
                    "dropAddress": mdoc.get("dropAddress") or "",
                    "date": m_ts,
                    "placedAt": mdoc.get("placedAt") or m_ts,
                    "createdAt": m_ts,
                    "amount": _as_float(mdoc.get("fare") or mdoc.get("estimatedEarning"), 0.0),
                    "orderTotal": _as_float(mdoc.get("amount"), 0.0),
                    "distanceKm": _as_float(mdoc.get("distanceKm") or mdoc.get("pickupDistanceKm"), 0.0),
                    "durationMinutes": 0,
                    "outcome": "missed",
                    "status": str(mdoc.get("status") or "missed"),
                    "paymentType": mdoc.get("paymentMode") or "cod",
                    "rideType": mdoc.get("rideType") or "Pickup",
                }
            )

        rows.sort(key=lambda x: str(x.get("date") or ""), reverse=True)
        return rows



    async def dashboard(self, rider_id: str) -> Dict[str, Any]:
        tasks = [lifecycle.to_rider_delivery(d) for d in await self._orders_for(rider_id)]
        today = _ist_today_str()
        completed_today = [
            t for t in tasks if t.get("status") in ("delivered", "completed") and _ist_date(t.get("deliveredAt") or t.get("updatedAt") or t.get("placedAt")) == today
        ]
        # Also check wallet transactions today for actual real earnings in IST
        txns = await database.find_sorted(
            WALLET_TXNS, {"$or": [{"riderId": rider_id}, {"rider_id": rider_id}]}, sort=[("date", -1)]
        ) or []
        today_credits = [
            t for t in txns
            if t.get("direction") == "credit" and _ist_date(t.get("date")) == today
        ]
        earnings_today = round(sum(float(t.get("amount") or 0) for t in today_credits), 2)
        if earnings_today == 0.0 and completed_today:
            earnings_today = round(sum(float(t.get("estimatedEarning") or 0) for t in completed_today), 2)

        return {
            "assigned": sum(1 for t in tasks if t["status"] == "assigned"),
            "active": sum(
                1
                for t in tasks
                if t["status"] in ("accepted", "picked", "at-partner", "ready-for-delivery")
            ),
            "completedToday": len(completed_today),
            "earningsToday": earnings_today,
        }


class RiderEarningsRepository:
    async def summary(self, rider_id: str) -> Dict[str, Any]:
        wallet_doc = await rider_wallet_repository.get(rider_id) or {}
        txns = await database.find_sorted(
            WALLET_TXNS, {"$or": [{"riderId": rider_id}, {"rider_id": rider_id}]}, sort=[("date", -1)]
        ) or []
        today_prefix = _ist_today_str()

        today_credits = [
            t for t in txns
            if t.get("direction") == "credit" and _ist_date(t.get("date")) == today_prefix
        ]
        today_amount = sum(float(t.get("amount") or 0) for t in today_credits)
        
        # Calculate category breakdown
        trip_fares = sum(float(t.get("amount") or 0) for t in today_credits if t.get("kind") == "trip")
        surge_pay = sum(float(t.get("amount") or 0) for t in today_credits if "surge" in (t.get("title") or "").lower())
        quest_bonus = sum(float(t.get("amount") or 0) for t in today_credits if t.get("kind") == "incentive" and "surge" not in (t.get("title") or "").lower())
        quality_bonus = sum(float(t.get("amount") or 0) for t in today_credits if t.get("kind") == "quality_bonus")
        tips = sum(float(t.get("amount") or 0) for t in today_credits if t.get("kind") == "tip")

        # Query all orders assigned/completed by this rider (exclude location-bypassed rides from ride counts)
        from app.services.geofence_guard_service import is_ride_excluded_from_stats
        all_orders = await rider_delivery_repository._orders_for(rider_id)
        completed_orders = [
            o for o in all_orders
            if o.get("status") in ("delivered", "completed") and not is_ride_excluded_from_stats(o)
        ]
        today_deliveries = [
            o for o in completed_orders
            if str(o.get("deliveredAt") or o.get("updatedAt") or o.get("createdAt") or "")[:10] == today_prefix
        ]
        
        # Calculate this week's earnings (last 7 days)
        now = datetime.now(timezone.utc)
        seven_days_ago = (now - timedelta(days=7)).isoformat()
        week_credits = [
            t for t in txns
            if t.get("direction") == "credit" and str(t.get("date") or "") >= seven_days_ago
        ]
        this_week = sum(float(t.get("amount") or 0) for t in week_credits)
        if this_week == 0 and wallet_doc.get("thisWeekEarned"):
            this_week = float(wallet_doc.get("thisWeekEarned", 0))

        lifetime = float(wallet_doc.get("lifetimeEarnings") or sum(float(t.get("amount") or 0) for t in txns if t.get("direction") == "credit"))

        # Generate real 7-day breakdown leading up to today
        weekly_days = []
        for i in range(6, -1, -1):
            day_dt = now - timedelta(days=i)
            day_str = day_dt.strftime("%Y-%m-%d")
            day_name = day_dt.strftime("%a")
            day_label = day_dt.strftime("%d %b")
            day_txns = [t for t in txns if t.get("direction") == "credit" and str(t.get("date") or "")[:10] == day_str]
            day_amount = sum(float(t.get("amount") or 0) for t in day_txns)
            day_trips = sum(1 for o in completed_orders if str(o.get("deliveredAt") or o.get("updatedAt") or o.get("createdAt") or "")[:10] == day_str)
            weekly_days.append({
                "day": day_name,
                "date": day_label,
                "amount": round(day_amount, 2),
                "trips": day_trips,
                "isToday": (i == 0),
            })

        completed_count = len(today_deliveries)

        return {
            "total": round(lifetime, 2),
            "today": round(today_amount, 2),
            "thisWeek": round(this_week, 2),
            "orders": len(completed_orders),
            "todayDeliveries": completed_count,
            "breakdown": {
                "tripFares": round(trip_fares, 2),
                "distancePay": 0.0,
                "surgePay": round(surge_pay, 2),
                "questBonus": round(quest_bonus, 2),
                "qualityBonus": round(quality_bonus, 2),
                "tipAmount": round(tips, 2),
            },
            "weeklyDays": weekly_days,
            "activeQuests": [
                {
                    "id": "quest-1",
                    "title": "Daily 10-Rides Milestone 🎯",
                    "reward": 150,
                    "target": 10,
                    "progress": min(10, completed_count),
                    "expiresIn": "Until midnight",
                    "completed": completed_count >= 10,
                },
                {
                    "id": "quest-2",
                    "title": "Kasganj Evening Peak Rush (6-9 PM) ⚡",
                    "reward": 100,
                    "target": 5,
                    "progress": min(5, completed_count),
                    "expiresIn": "2h 45m left",
                    "completed": completed_count >= 5,
                },
            ],
        }


class RiderWalletRepository:
    def __init__(self) -> None:
        self._rider_locks = LoopScopedKeyedLocks()

    async def get(self, rider_id: str) -> Optional[Dict[str, Any]]:
        document = await database.find_one(WALLETS, {"$or": [{"_id": rider_id}, {"riderId": rider_id}, {"rider_id": rider_id}]})
        
        if document is None:
            # Look up profile for real bank details if available
            prof = await database.find_one(PROFILES, {"$or": [{"_id": rider_id}, {"riderId": rider_id}]}) or {}
            base_doc = {
                "_id": rider_id,
                "rider_id": rider_id,
                "riderId": rider_id,
                "balance": 0.0,
                "pending": 0.0,
                "lifetimeEarnings": 0.0,
                "todayEarned": 0.0,
                "thisWeekEarned": 0.0,
                "totalWithdrawn": 0.0,
                "upiId": prof.get("upiId") or "",
                "bankName": prof.get("bankName") or "",
                "accountNumber": prof.get("accountNumber") or "",
                "accountHolder": prof.get("accountHolder") or prof.get("fullName") or "",
                "ifsc": prof.get("ifsc") or "",
                "createdAt": _now(),
                "updatedAt": _now(),
            }
            await database.insert(WALLETS, dict(base_doc))
            document = base_doc

        # Dynamically compute real today's and this week's earnings from credit transactions
        txns = await database.find_sorted(
            WALLET_TXNS, {"$or": [{"riderId": rider_id}, {"rider_id": rider_id}]}, sort=[("date", -1)]
        ) or []
        today_prefix = _ist_today_str()
        now_ist = _ist_now()
        seven_days_ago_str = (now_ist - timedelta(days=7)).strftime("%Y-%m-%d")

        today_credits = [
            t for t in txns
            if t.get("direction") == "credit" and _ist_date(t.get("date")) == today_prefix
        ]
        today_earned = round(sum(float(t.get("amount") or 0) for t in today_credits), 2)

        week_credits = [
            t for t in txns
            if t.get("direction") == "credit" and (_ist_date(t.get("date")) or "") >= seven_days_ago_str
        ]
        this_week_earned = round(sum(float(t.get("amount") or 0) for t in week_credits), 2)

        all_credits = [t for t in txns if t.get("direction") == "credit"]
        total_lifetime = round(sum(float(t.get("amount") or 0) for t in all_credits), 2)
        if total_lifetime == 0.0:
            total_lifetime = float(document.get("lifetimeEarnings") or document.get("balance") or 0.0)

        # Always enrich wallet payload with live bank details from bank accounts/profile/admin records
        bank_doc = await database.find_one("rider_bank_accounts", {"$or": [{"_id": rider_id}, {"riderId": rider_id}]}) or {}
        prof_doc = await database.find_one(PROFILES, {"$or": [{"_id": rider_id}, {"riderId": rider_id}]}) or {}
        admin_doc = await database.find_one("admin_riders", {"$or": [{"_id": rider_id}, {"riderId": rider_id}]}) or {}

        real_bank_name = str(
            bank_doc.get("bankName")
            or prof_doc.get("bankName")
            or admin_doc.get("bankName")
            or document.get("bankName")
            or ""
        ).strip()
        from app.core.field_crypto import decrypt_kyc_value, mask_kyc_value

        real_account = decrypt_kyc_value(
            bank_doc.get("accountNumber")
            or prof_doc.get("accountNumber")
            or admin_doc.get("accountNumber")
            or document.get("accountNumber")
            or ""
        )
        real_ifsc = str(
            bank_doc.get("ifsc")
            or prof_doc.get("ifsc")
            or admin_doc.get("ifsc")
            or document.get("ifsc")
            or ""
        ).strip()
        real_holder = str(
            bank_doc.get("accountHolder")
            or prof_doc.get("accountHolder")
            or admin_doc.get("accountHolder")
            or prof_doc.get("fullName")
            or document.get("accountHolder")
            or ""
        ).strip()
        real_upi = str(
            bank_doc.get("upiId")
            or prof_doc.get("upiId")
            or admin_doc.get("upiId")
            or document.get("upiId")
            or ""
        ).strip()
        acc_digits = "".join(ch for ch in real_account if ch.isdigit())
        real_last4 = acc_digits[-4:] if len(acc_digits) >= 4 else ""

        pub = _public(document)
        pub["bankName"] = real_bank_name
        pub["accountNumber"] = mask_kyc_value(real_account, 4) if real_account else ""
        pub["accountLast4"] = real_last4
        pub["bankAccountLast4"] = real_last4
        pub["ifsc"] = real_ifsc
        pub["accountHolder"] = real_holder
        pub["upiId"] = real_upi
        pub["todayEarned"] = today_earned
        pub["thisWeekEarned"] = this_week_earned
        pub["lifetimeEarnings"] = max(total_lifetime, float(document.get("balance") or 0.0))
        return pub

    async def withdraw(
        self,
        rider_id: str,
        amount: float,
        account_number: str = "",
        ifsc: str = "",
        bank_name: str = "",
        account_holder: str = "",
        upi_id: str = "",
    ) -> Dict[str, Any]:
        lock = self._rider_locks.get(rider_id)
        async with lock:
            wallet = await database.find_one(WALLETS, {"$or": [{"_id": rider_id}, {"riderId": rider_id}, {"rider_id": rider_id}]})
            if wallet is None:
                wallet = await self.get(rider_id)
            if wallet is None:
                raise LookupError("Wallet not found")
            if amount <= 0:
                raise ValueError("Enter a valid withdrawal amount (minimum ₹10)")
            curr_balance = float(wallet.get("balance", 0.0))
            if curr_balance < amount:
                raise ValueError(f"Insufficient wallet balance. Available: ₹{curr_balance:.2f}")

            # Fetch registered bank account details from rider_profiles (provided at registration)
            prof = await database.find_one("rider_profiles", {"$or": [{"_id": rider_id}, {"riderId": rider_id}]}) or {}
            bank_details = prof.get("bankDetails") or {}
            target_bank = bank_name or bank_details.get("bankName") or prof.get("bankName") or "Bank Account"
            from app.core.field_crypto import decrypt_kyc_value

            target_acc = decrypt_kyc_value(account_number or bank_details.get("accountNumber") or prof.get("accountNumber") or wallet.get("accountNumber") or "")
            target_ifsc = ifsc or bank_details.get("ifsc") or prof.get("ifsc") or wallet.get("ifsc") or ""
            target_holder = account_holder or bank_details.get("accountHolderName") or prof.get("accountHolder") or prof.get("fullName") or "Captain"
            target_last4 = target_acc[-4:] if len(target_acc) >= 4 else (target_acc or "Primary")
            
            now_iso = _now()
            wallet_id = wallet.get("_id") or rider_id
            res = await database.collection(WALLETS).update_one(
                {"_id": wallet_id, "balance": {"$gte": amount}},
                {
                    "$inc": {"balance": -amount, "totalWithdrawn": amount},
                    "$set": {"updatedAt": now_iso},
                },
            )
            if getattr(res, "modified_count", 0) == 0:
                raise ValueError("Insufficient wallet balance or concurrent transaction in progress")

            new_balance = round(curr_balance - amount, 2)
            new_withdrawn = round(float(wallet.get("totalWithdrawn", 0.0)) + amount, 2)
            
            now_ts = int(datetime.now(timezone.utc).timestamp())
            random_suffix = random.randint(1000, 9999)
            utr_number = f"BNK{now_ts}{random_suffix}"
            
            txn_doc = {
                "_id": f"rwtx-{rider_id}-{int(datetime.now(timezone.utc).timestamp() * 1000)}",
                "rider_id": rider_id,
                "riderId": rider_id,
                "title": f"Bank Withdrawal · {target_bank} (•••• {target_last4})",
                "date": now_iso,
                "amount": amount,
                "direction": "debit",
                "status": "pending",
                "kind": "withdrawal",
                "utr": utr_number,
                "bankName": target_bank,
                "accountNumberMasked": f"•••• •••• {target_last4}",
                "ifsc": target_ifsc,
                "accountHolder": target_holder,
                "method": "Direct Bank Account Transfer (IMPS/NEFT)",
            }
            await database.insert(WALLET_TXNS, txn_doc)
            
            return {
                "ok": True,
                "amount": amount,
                "balance": new_balance,
                "totalWithdrawn": new_withdrawn,
                "utr": utr_number,
                "bankName": target_bank,
                "accountNumberMasked": f"•••• •••• {target_last4}",
                "ifsc": target_ifsc,
                "message": f"Withdrawal request of ₹{amount:.2f} to {target_bank} (•••• {target_last4}) submitted successfully!",
            }

    async def credit(self, rider_id: str, amount: float, title: str = "Bonus Incentive Credit", kind: str = "incentive", order_code: str = "", order_id: str = "", **kwargs) -> Dict[str, Any]:
        wallet = await database.find_one(WALLETS, {"$or": [{"_id": rider_id}, {"riderId": rider_id}, {"rider_id": rider_id}]})
        if wallet is None:
            wallet = await self.get(rider_id)
        if wallet is None:
            wallet = {"_id": rider_id, "riderId": rider_id, "balance": 0.0, "lifetimeEarnings": 0.0, "todayEarned": 0.0}

        curr_balance = float(wallet.get("balance", 0.0))
        ord_id = str(order_id or kwargs.get("orderId") or "").strip()
        ref_id = str(kwargs.get("reference_id") or kwargs.get("referenceId") or "").strip()
        norm_kind = str(kind or "").lower()

        # Idempotency guard: prevent double/triple crediting same reference or same order leg payout
        if ref_id:
            dup_ref = await database.find_one(
                WALLET_TXNS,
                {"riderId": rider_id, "$or": [{"referenceId": ref_id}, {"reference_id": ref_id}]},
            )
            if dup_ref:
                return {"ok": True, "amount": 0.0, "balance": curr_balance, "duplicateSkipped": True}

        if norm_kind in ("pickup_fare", "delivery_fare", "payout", "trip") and (ord_id or order_code):
            id_clauses = []
            if ord_id:
                id_clauses.append({"orderId": ord_id})
            if order_code:
                id_clauses.append({"orderCode": order_code})
            existing_txns = await database.find_many(
                WALLET_TXNS,
                {"riderId": rider_id, "$or": id_clauses} if len(id_clauses) > 1 else {"riderId": rider_id, **id_clauses[0]},
            )
            for ex in existing_txns or []:
                ex_kind = str(ex.get("kind") or "").lower()
                ex_title = str(ex.get("title") or "").lower()
                is_ex_pickup = ex_kind == "pickup_fare" or "pickup" in ex_title
                is_ex_delivery = ex_kind == "delivery_fare" or "delivery leg" in ex_title or "delivery fare" in ex_title
                if norm_kind == "pickup_fare" and is_ex_pickup:
                    return {"ok": True, "amount": 0.0, "balance": curr_balance, "duplicateSkipped": True}
                if norm_kind == "delivery_fare" and is_ex_delivery:
                    return {"ok": True, "amount": 0.0, "balance": curr_balance, "duplicateSkipped": True}
                if norm_kind == "payout" and ("pickup" in (title or "").lower()) and is_ex_pickup:
                    return {"ok": True, "amount": 0.0, "balance": curr_balance, "duplicateSkipped": True}
                if norm_kind == "trip" and (is_ex_pickup or is_ex_delivery or ex_kind == "trip"):
                    return {"ok": True, "amount": 0.0, "balance": curr_balance, "duplicateSkipped": True}

        curr_lifetime = float(wallet.get("lifetimeEarnings", 0.0))
        curr_today = float(wallet.get("todayEarned", 0.0))
        
        new_balance = round(curr_balance + amount, 2)
        new_lifetime = round(curr_lifetime + amount, 2)
        new_today = round(curr_today + amount, 2)
        
        now_iso = _now()
        await database.update(
            WALLETS,
            {"$or": [{"_id": rider_id}, {"riderId": rider_id}, {"rider_id": rider_id}]},
            {
                "balance": new_balance,
                "lifetimeEarnings": new_lifetime,
                "todayEarned": new_today,
                "updatedAt": now_iso,
            },
            upsert=True,
        )
        
        txn_type = kwargs.get("type") or ("ORDER_PAYOUT" if norm_kind in ("payout", "pickup_fare", "delivery_fare") or ord_id else "CREDIT")
        txn_doc = {
            "_id": f"rwtx-{rider_id}-{int(datetime.now(timezone.utc).timestamp() * 1000)}",
            "rider_id": rider_id,
            "riderId": rider_id,
            "title": title or kwargs.get("reason") or "Wallet Credit",
            "date": now_iso,
            "amount": amount,
            "direction": "credit",
            "status": "success",
            "kind": kind,
            "type": txn_type,
            "orderCode": order_code,
            "orderId": ord_id,
            "referenceId": ref_id or None,
            "reason": kwargs.get("reason") or title,
        }
        await database.insert(WALLET_TXNS, txn_doc)
        return {"ok": True, "amount": amount, "balance": new_balance}

    async def debit(self, rider_id: str, amount: float, title: str = "Debit Adjustment", kind: str = "penalty", order_code: str = "") -> Dict[str, Any]:
        wallet = await database.find_one(WALLETS, {"$or": [{"_id": rider_id}, {"riderId": rider_id}, {"rider_id": rider_id}]})
        if wallet is None:
            wallet = await self.get(rider_id)
        if wallet is None:
            raise LookupError("Wallet not found")

        curr_balance = float(wallet.get("balance", 0.0))
        new_balance = round(max(0.0, curr_balance - amount), 2)
        now_iso = _now()

        await database.update(
            WALLETS,
            {"$or": [{"_id": rider_id}, {"riderId": rider_id}, {"rider_id": rider_id}]},
            {
                "balance": new_balance,
                "updatedAt": now_iso,
            },
            upsert=True,
        )

        txn_doc = {
            "_id": f"rwtx-{rider_id}-{int(datetime.now(timezone.utc).timestamp() * 1000)}",
            "rider_id": rider_id,
            "riderId": rider_id,
            "title": title,
            "date": now_iso,
            "amount": amount,
            "direction": "debit",
            "status": "success",
            "kind": kind,
            "orderCode": order_code,
        }
        await database.insert(WALLET_TXNS, txn_doc)
        return {"ok": True, "amount": amount, "balance": new_balance}

    async def transactions(self, rider_id: str) -> List[Dict[str, Any]]:
        # Ensure wallet/seed txns are loaded
        await self.get(rider_id)
        docs = await database.find_sorted(
            WALLET_TXNS, {"$or": [{"riderId": rider_id}, {"rider_id": rider_id}]}, sort=[("date", -1)]
        )
        return [_public(d) for d in docs]


class RiderNotificationRepository:
    async def list(self, rider_id: str) -> List[Dict[str, Any]]:
        possible_ids = {rider_id, str(rider_id)}
        try:
            profile = await rider_profile_repository.get(rider_id)
            if profile:
                for k in ("_id", "riderId", "userId", "phone", "mobile", "accountId"):
                    val = profile.get(k)
                    if val:
                        possible_ids.add(str(val))
        except Exception:
            pass
        possible_ids.discard("")

        id_clauses = []
        for pid in possible_ids:
            id_clauses.extend([
                {"accountId": pid},
                {"riderId": pid},
                {"user_id": pid},
                {"userId": pid},
            ])

        broadcast_clauses = [
            {"audience": {"$in": ["All", "all", "Riders", "riders", "all_rider", "Everyone", "everyone"]}},
            {"is_broadcast": True},
            {"accountId": "all"},
            {"riderId": "all"},
        ]

        query = {"$or": id_clauses + broadcast_clauses}
        docs = await database.find_sorted(NOTIFICATIONS, query, sort=[("date", -1), ("createdAt", -1), ("created_at", -1)])

        # Also pull any broadcast announcements from customer notifications collection
        try:
            extra_notifs = await database.find_sorted(
                "notifications",
                {"$or": [{"role": "rider"}, {"user_id": {"$in": list(possible_ids)}}]},
                sort=[("created_at", -1)],
                limit=25,
            )
            seen_ids = {d.get("_id") or d.get("id") for d in docs}
            for en in extra_notifs:
                eid = en.get("_id") or en.get("id")
                if eid and eid not in seen_ids:
                    seen_ids.add(eid)
                    docs.append({
                        "_id": eid,
                        "id": eid,
                        "title": en.get("title") or "Announcement",
                        "message": en.get("description") or en.get("message") or "",
                        "description": en.get("description") or en.get("message") or "",
                        "date": en.get("created_at") or en.get("createdAt") or _now(),
                        "time": "Just now",
                        "read": bool(en.get("read")),
                        "kind": en.get("kind") or en.get("category") or "system",
                        "category": en.get("category") or "system",
                        "orderId": en.get("orderId"),
                    })
        except Exception:
            pass

        if not docs:
            now = _now()
            welcome_docs = [
                {
                    "_id": f"rntf-welcome-{rider_id}",
                    "accountId": rider_id,
                    "riderId": rider_id,
                    "title": "Welcome to QuickPress Captain",
                    "message": "Your Captain profile is verified. Accept and complete delivery requests to earn instant incentives.",
                    "description": "Your Captain profile is verified. Accept and complete delivery requests to earn instant incentives.",
                    "date": now,
                    "time": "Just now",
                    "read": False,
                    "kind": "system",
                    "category": "system",
                },
                {
                    "_id": f"rntf-target-{rider_id}",
                    "accountId": rider_id,
                    "riderId": rider_id,
                    "title": "Kasganj Hub Surge Target Active",
                    "message": "Complete 6 deliveries in Kasganj Hub today to claim instant surge incentive bonus.",
                    "description": "Complete 6 deliveries in Kasganj Hub today to claim instant surge incentive bonus.",
                    "date": now,
                    "time": "1 hr ago",
                    "read": False,
                    "kind": "payment",
                    "category": "payment",
                },
                {
                    "_id": f"rntf-safety-{rider_id}",
                    "accountId": rider_id,
                    "riderId": rider_id,
                    "title": "Road Safety & Helmet Guidelines",
                    "message": "Always wear helmet and follow speed regulations. 24/7 SOS helpline is active in the menu.",
                    "description": "Always wear helmet and follow speed regulations. 24/7 SOS helpline is active in the menu.",
                    "date": now,
                    "time": "Today",
                    "read": True,
                    "kind": "system",
                    "category": "system",
                },
            ]
            for doc in welcome_docs:
                await database.insert(NOTIFICATIONS, doc)
            docs = welcome_docs
        return [_public(d) for d in docs]

    async def unread_count(self, rider_id: str) -> int:
        all_notifs = await self.list(rider_id)
        return sum(1 for d in all_notifs if not d.get("read"))

    async def mark_read(self, notification_id: str) -> Optional[Dict[str, Any]]:
        document = await database.find_one(NOTIFICATIONS, {"$or": [{"_id": notification_id}, {"id": notification_id}]})
        if document is not None:
            doc_id = document.get("_id") or notification_id
            await database.update(NOTIFICATIONS, {"_id": doc_id}, {"read": True})
            return await database.find_one(NOTIFICATIONS, {"_id": doc_id})
        doc2 = await database.find_one("notifications", {"$or": [{"_id": notification_id}, {"id": notification_id}]})
        if doc2 is not None:
            doc_id = doc2.get("_id") or notification_id
            await database.update("notifications", {"_id": doc_id}, {"read": True})
            return await database.find_one("notifications", {"_id": doc_id})
        return None

    async def mark_all_read(self, rider_id: str) -> int:
        all_notifs = await self.list(rider_id)
        count = 0
        for doc in all_notifs:
            if not doc.get("read"):
                nid = doc.get("_id") or doc.get("id")
                if nid:
                    await database.update(NOTIFICATIONS, {"_id": nid}, {"read": True})
                    await database.update("notifications", {"_id": nid}, {"read": True})
                    count += 1
        return count

    async def create(
        self,
        rider_id: str,
        title: str,
        message: str,
        kind: str = "system",
        order_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        now = _now()
        doc = {
            "_id": f"rntf-{uuid.uuid4().hex[:16]}",
            "accountId": rider_id,
            "riderId": rider_id,
            "user_id": rider_id,
            "title": title,
            "message": message,
            "description": message,
            "date": now,
            "time": "Just now",
            "read": False,
            "kind": kind,
            "category": kind,
            "orderId": order_id,
        }
        await database.insert(NOTIFICATIONS, doc)

        # Real-time Socket.IO emission to the rider's personal room & riders channel
        try:
            from app.services.socket_service import sio, EVENT_NOTIFICATION_CREATED
            notif_payload = _public(doc)
            await sio.emit(EVENT_NOTIFICATION_CREATED, notif_payload, room=f"rider:{rider_id}")
            await sio.emit(EVENT_NOTIFICATION_CREATED, notif_payload, room="riders")
        except Exception:
            pass

        return _public(doc)

    async def push(
        self,
        rider_id: str,
        title: str,
        message: str,
        kind: str = "system",
        order_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        return await self.create(
            rider_id=rider_id,
            title=title,
            message=message,
            kind=kind,
            order_id=order_id,
        )


class RiderAnalyticsRepository:
    async def list(self, rider_id: str, limit: int = 30) -> List[Dict[str, Any]]:
        docs = await database.find_sorted(
            ANALYTICS, {"riderId": rider_id}, sort=[("date", -1)], limit=limit
        )
        return [_public(d) for d in docs]

    async def summary(self, rider_id: str, period: str = "today") -> Dict[str, Any]:
        """Aggregate real-time metrics across customer_orders, rider_offers, reviews, and wallet txns in IST."""
        target_ids = _rider_id_variants(rider_id)
        target_list = list(target_ids) or [rider_id]
        all_orders = await rider_delivery_repository._orders_for(rider_id)

        now = _ist_now()
        today_str = now.strftime("%Y-%m-%d")

        if period == "today":
            start_date = today_str
            trend_days = 1
        elif period == "week":
            start_date = (now - timedelta(days=6)).strftime("%Y-%m-%d")
            trend_days = 7
        elif period == "month":
            start_date = (now - timedelta(days=29)).strftime("%Y-%m-%d")
            trend_days = 14
        else:  # all
            start_date = "1970-01-01"
            trend_days = 7

        def _order_ist_date(o: Dict[str, Any]) -> str:
            return _ist_date(o.get("deliveredAt") or o.get("completedAt") or o.get("droppedAtPartnerAt") or o.get("updatedAt") or o.get("createdAt"))

        from app.services.geofence_guard_service import is_ride_excluded_from_stats

        period_orders = [
            o for o in all_orders
            if (_order_ist_date(o) or "") >= start_date and not is_ride_excluded_from_stats(o)
        ]

        def _is_rider_leg_completed(o: Dict[str, Any]) -> bool:
            st = str(lifecycle.order_status(o) or o.get("status") or "").lower()
            if st in ("delivered", "completed", "delivery_otp_verified"):
                return True
            if o.get("riderDeliveryOptOut") and (
                o.get("pickupLegSettled")
                or o.get("partnerHandoverConfirmed")
                or o.get("droppedAtPartnerAt")
                or st in ("at_partner", "at_store", "store_drop_confirmed", "store_received", "processing", "washing", "ironing", "ready", "ready_for_delivery")
            ):
                return True
            delivery_rid = str(o.get("deliveryRiderId") or "").strip()
            if delivery_rid and delivery_rid not in target_ids and (o.get("pickupLegSettled") or o.get("droppedAtPartnerAt")):
                return True
            return False

        completed_orders = [o for o in period_orders if _is_rider_leg_completed(o)]
        cancelled_orders = [
            o for o in period_orders
            if str(lifecycle.order_status(o) or o.get("status") or "").lower() in ("cancelled", "rejected")
        ]
        completed_ids = {str(o.get("id") or o.get("_id") or "") for o in completed_orders}
        cancelled_ids = {str(o.get("id") or o.get("_id") or "") for o in cancelled_orders}
        in_process_orders = [
            o for o in period_orders
            if str(o.get("id") or o.get("_id") or "") not in completed_ids
            and str(o.get("id") or o.get("_id") or "") not in cancelled_ids
            and str(lifecycle.order_status(o) or o.get("status") or "").lower() not in ("missed", "rejected", "declined", "expired")
        ]

        txns = await database.find_sorted(
            WALLET_TXNS,
            {"$or": [{"riderId": {"$in": target_list}}, {"rider_id": {"$in": target_list}}]},
            sort=[("date", -1)],
        ) or []
        period_txns = [
            t for t in txns
            if (_ist_date(t.get("date")) or "") >= start_date
        ]
        credits = [t for t in period_txns if t.get("direction") == "credit"]

        # Real earnings strictly from wallet credits (or fallback only if wallet credits not logged for historical orders)
        total_earnings = sum(float(t.get("amount") or 0) for t in credits)
        if total_earnings == 0.0 and completed_orders:
            total_earnings = sum(float(o.get("deliverySettlement") or o.get("estimatedEarning") or o.get("fare") or 0.0) for o in completed_orders)

        total_distance_km = sum(float(o.get("distanceKm") or o.get("pickupDistanceKm") or 0.0) for o in completed_orders)

        durations = []
        on_time_count = 0
        for o in completed_orders:
            d_min = _duration_minutes_from_order(o, o)
            if d_min > 0:
                durations.append(float(d_min))
                if d_min <= 45:
                    on_time_count += 1
        avg_delivery_minutes = round(sum(durations) / len(durations), 1) if durations else 0.0
        on_time_rate = round((on_time_count / len(durations)) * 100, 1) if durations else 0.0

        total_attempted = len(completed_orders) + len(cancelled_orders)
        completion_rate = round((len(completed_orders) / total_attempted) * 100, 1) if total_attempted > 0 else 0.0

        # Real offer acceptance rate across rider_offers + ride_assignments
        missed_offer_ids = set()
        for coll_name in ("rider_offers", "ride_assignments"):
            try:
                docs = await database.find_many(
                    coll_name,
                    {"riderId": {"$in": target_list}, "status": {"$in": ["rejected", "declined", "expired", "missed"]}},
                ) or []
                for doc in docs:
                    if (_ist_date(doc.get("updatedAt") or doc.get("createdAt")) or "") >= start_date:
                        oid = str(doc.get("orderId") or doc.get("_id") or doc.get("id") or "")
                        if oid and oid not in completed_ids:
                            missed_offer_ids.add(oid)
            except Exception:
                pass
        trips_missed = len(missed_offer_ids)
        offers_accepted = total_attempted + len(in_process_orders)
        offers_total = offers_accepted + trips_missed
        acceptance_rate = round((offers_accepted / offers_total) * 100, 1) if offers_total > 0 else 0.0

        # Real customer ratings from order_reviews + embedded ratings on completed orders
        revs = await database.find_many(
            "order_reviews",
            {"$or": [{"riderId": {"$in": target_list}}, {"assignedRiderId": {"$in": target_list}}]},
        ) or []
        ratings: List[float] = []
        rated_order_ids = set()
        for r in revs:
            if r.get("sourceRole") == "rider":
                continue
            val = r.get("riderRating") or r.get("customerRating") or r.get("rating")
            if val is not None and float(val) > 0:
                ratings.append(float(val))
                if r.get("orderId"):
                    rated_order_ids.add(str(r.get("orderId")))
        for o in all_orders:
            oid = str(o.get("id") or o.get("_id") or "")
            if oid in rated_order_ids:
                continue
            val = o.get("riderRating") or o.get("customerRatingToRider")
            if isinstance(val, dict):
                val = val.get("stars") or val.get("rating")
            if val is not None and float(val) > 0:
                ratings.append(float(val))
        avg_rating = round(sum(ratings) / len(ratings), 1) if ratings else 0.0

        # Reconciled breakdown from wallet transactions (fallback to order-level split when txns empty)
        if credits:
            surge_bonus = sum(float(t.get("amount") or 0) for t in credits if "surge" in (t.get("title") or "").lower() or t.get("kind") in ("surge", "express_bonus"))
            quest_bonus = sum(float(t.get("amount") or 0) for t in credits if t.get("kind") == "incentive" and "surge" not in (t.get("title") or "").lower())
            quality_bonus = sum(float(t.get("amount") or 0) for t in credits if t.get("kind") == "quality_bonus")
            tips = sum(float(t.get("amount") or 0) for t in credits if t.get("kind") == "tip")
            distance_pay = sum(float(t.get("amount") or 0) for t in credits if t.get("kind") == "distance_bonus")
            non_base = surge_bonus + quest_bonus + quality_bonus + tips + distance_pay
            base_fares = max(0.0, round(total_earnings - non_base, 2))
        else:
            distance_pay = sum(float(o.get("distanceBonus") or 0.0) for o in completed_orders)
            surge_bonus = sum(float(o.get("surgeBonus") or o.get("riderExpressBonus") or 0.0) for o in completed_orders)
            tips = sum(float(o.get("tipAmount") or 0.0) for o in completed_orders)
            quest_bonus = 0.0
            quality_bonus = 0.0
            base_fares = max(0.0, round(total_earnings - distance_pay - surge_bonus - tips, 2))

        trends = []
        if period == "today":
            slots = [
                ("00", "11", "Morning"),
                ("12", "16", "Afternoon"),
                ("17", "20", "Evening"),
                ("21", "23", "Night"),
            ]
            def _ist_hour_str(ts_val: Any) -> int:
                try:
                    dt = datetime.fromisoformat(str(ts_val).replace("Z", "+00:00"))
                    if dt.tzinfo is None:
                        dt = dt.replace(tzinfo=timezone.utc)
                    return dt.astimezone(IST_TZ).hour
                except Exception:
                    return 12

            for h_start, h_end, label in slots:
                lo, hi = int(h_start), int(h_end)
                slot_credits = [t for t in credits if lo <= _ist_hour_str(t.get("date")) <= hi]
                slot_orders = [
                    o for o in completed_orders
                    if lo <= _ist_hour_str(o.get("deliveredAt") or o.get("completedAt") or o.get("droppedAtPartnerAt") or o.get("updatedAt") or o.get("createdAt")) <= hi
                ]
                s_amt = sum(float(t.get("amount") or 0) for t in slot_credits)
                if s_amt == 0 and slot_orders and not credits:
                    s_amt = sum(float(o.get("deliverySettlement") or o.get("estimatedEarning") or o.get("fare") or 0.0) for o in slot_orders)
                trends.append({
                    "date": f"{today_str} {h_start}:00",
                    "label": label,
                    "earnings": round(s_amt, 2),
                    "orders": len(slot_orders),
                    "distanceKm": round(sum(float(o.get("distanceKm") or o.get("pickupDistanceKm") or 0.0) for o in slot_orders), 1),
                })
        else:
            for i in range(trend_days - 1, -1, -1):
                dt = now - timedelta(days=i)
                d_str = dt.strftime("%Y-%m-%d")
                d_label = dt.strftime("%a") if trend_days <= 7 else dt.strftime("%d %b")
                d_credits = [t for t in txns if t.get("direction") == "credit" and _ist_date(t.get("date")) == d_str]
                d_amt = sum(float(t.get("amount") or 0) for t in d_credits)
                d_orders = [
                    o for o in all_orders
                    if _is_rider_leg_completed(o) and _order_ist_date(o) == d_str and not is_ride_excluded_from_stats(o)
                ]
                if d_amt == 0 and d_orders and not d_credits:
                    d_amt = sum(float(o.get("deliverySettlement") or o.get("estimatedEarning") or o.get("fare") or 0.0) for o in d_orders)
                trends.append({
                    "date": d_str,
                    "label": d_label,
                    "earnings": round(d_amt, 2),
                    "orders": len(d_orders),
                    "distanceKm": round(sum(float(o.get("distanceKm") or o.get("pickupDistanceKm") or 0.0) for o in d_orders), 1),
                })

        return {
            "period": period,
            "totalEarnings": round(total_earnings, 2),
            "tripsCompleted": len(completed_orders),
            "inProcessTrips": len(in_process_orders),
            "tripsCancelled": len(cancelled_orders),
            "tripsMissed": trips_missed,
            "offersAccepted": offers_accepted,
            "offersTotal": offers_total,
            "completionRate": completion_rate,
            "acceptanceRate": acceptance_rate,
            "onTimeRate": on_time_rate,
            "totalDistanceKm": round(total_distance_km, 1),
            "avgDeliveryMinutes": avg_delivery_minutes,
            "customerRating": avg_rating,
            "totalReviews": len(ratings),
            "breakdown": {
                "baseFare": round(base_fares, 2),
                "distancePay": round(distance_pay, 2),
                "surgeBonus": round(surge_bonus, 2),
                "questBonus": round(quest_bonus, 2),
                "qualityBonus": round(quality_bonus, 2),
                "tipAmount": round(tips, 2),
            },
            "trends": trends,
        }


rider_profile_repository = RiderProfileRepository()
rider_settings_repository = RiderSettingsRepository()
rider_delivery_repository = RiderDeliveryRepository()
rider_earnings_repository = RiderEarningsRepository()
rider_wallet_repository = RiderWalletRepository()
rider_notification_repository = RiderNotificationRepository()
rider_analytics_repository = RiderAnalyticsRepository()


# ---------------------------------------------------------------------------
# Rider domain collections. All rider profiles, work queues, wallets,
# earnings and notifications are strictly loaded and managed in real MongoDB.
# ---------------------------------------------------------------------------

RIDER_SEED: Dict[str, List[Dict[str, Any]]] = {}


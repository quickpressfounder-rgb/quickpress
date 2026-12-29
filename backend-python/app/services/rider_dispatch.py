"""QuickPress Automatic Nearby Rider Dispatch & OTP Verification Engine.

This module is the single source of truth for:
1. Automated nearby rider search and offer dispatch upon partner acceptance.
2. Concurrency-safe atomic rider order claiming.
3. 3-phase random 4-digit OTP lifecycle (Pickup OTP, Dispatch OTP, Delivery OTP).
4. Full audit-trail and real-time Socket.IO synchronization across Customer, Partner, Rider, Admin.
"""

from __future__ import annotations

import hmac
import logging
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

class ReturnDocument:
    BEFORE = False
    AFTER = True

from app.db.client import database
from app.services import order_lifecycle as lifecycle
from app.services.socket_service import (
    EVENT_ORDER_ACCEPTED,
    EVENT_ORDER_AT_PARTNER,
    EVENT_ORDER_COMPLETED,
    EVENT_ORDER_DELIVERED,
    EVENT_ORDER_DELIVERY_OTP_PENDING,
    EVENT_ORDER_DISPATCH_OTP_PENDING,
    EVENT_ORDER_OUT_FOR_DELIVERY,
    EVENT_ORDER_PICKED_UP,
    EVENT_ORDER_PICKUP_OTP_PENDING,
    EVENT_ORDER_PROCESSING,
    EVENT_ORDER_READY,
    EVENT_ORDER_RIDER_ASSIGNED,
    EVENT_ORDER_RIDER_OFFER,
    EVENT_ORDER_RIDER_SEARCHING,
    broadcast_order_event,
    sio,
)

logger = logging.getLogger(__name__)

OFFERS_COLLECTION = "rider_offers"
RIDERS_COLLECTION = "rider_profiles"
ORDERS_COLLECTION = "customer_orders"
NOTIFICATIONS_COLLECTION = "rider_notifications"


async def resolve_real_rider_party(rider_data: Any) -> Optional[Dict[str, Any]]:
    """Resolves and returns complete real profile data for an assigned captain.
    
    Hydrates real fullName, phone, vehicleType, vehicleNumber, profile photo,
    rating, total trips, and live GPS coordinates from rider_profiles, live_locations,
    and users collections.
    """
    if not rider_data:
        return None
    rider_id = ""
    if isinstance(rider_data, dict):
        rider_id = str(rider_data.get("id") or rider_data.get("riderId") or rider_data.get("rider_id") or "").strip()
    elif isinstance(rider_data, str):
        rider_id = rider_data.strip()

    if not rider_id:
        return None

    # 1. Search in rider_profiles
    query_ids = [rider_id]
    if rider_id.startswith("CAP-"):
        hex_suffix = rider_id.replace("CAP-", "").lower()
        query_ids.append(hex_suffix)
    elif len(rider_id) == 36 and "-" in rider_id:
        query_ids.append(f"CAP-{rider_id[:8].upper()}")
        query_ids.append(f"CAP-{rider_id[:6].upper()}")

    p_docs = await database.find_many("rider_profiles", {
        "$or": [
            {"_id": rider_id},
            {"riderId": rider_id},
            {"userId": rider_id},
            {"id": rider_id},
            {"phone": rider_id},
        ]
    })
    
    if not p_docs:
        or_clauses = []
        for qid in query_ids:
            or_clauses.extend([{"_id": qid}, {"riderId": qid}, {"userId": qid}, {"id": qid}])
        p_docs = await database.find_many("rider_profiles", {"$or": or_clauses})

    p_doc = None
    for doc in p_docs:
        if doc.get("fullName") or doc.get("name") or doc.get("phone") or doc.get("vehicleNumber") or doc.get("photoUrl"):
            p_doc = doc
            break
    if not p_doc and p_docs:
        p_doc = p_docs[0]

    # If still not found, check regex prefix match
    if not p_doc and rider_id.startswith("CAP-"):
        pref = rider_id[4:].lower()
        try:
            p_doc = await database.find_one("rider_profiles", {"_id": {"$regex": f"^{pref}", "$options": "i"}})
        except Exception:
            pass

    # 2. Check users and riders collection if profile document not found or lacks name
    user_doc = {}
    if not p_doc or not (p_doc.get("fullName") or p_doc.get("name")):
        user_doc = (
            await database.find_one("users", {"$or": [{"_id": rider_id}, {"linked_id": rider_id}, {"phone": rider_id}]})
            or await database.find_one("riders", {"$or": [{"_id": rider_id}, {"rider_id": rider_id}, {"user_id": rider_id}]})
            or {}
        )

    r_dict = rider_data if isinstance(rider_data, dict) else {}

    # 3. Extract real fields
    candidate_name = (p_doc.get("fullName") or p_doc.get("name") if p_doc else "") or user_doc.get("name") or r_dict.get("name") or ""
    if candidate_name in ("Delivery Partner", "Delivery Captain", "QuickPress Rider") and user_doc.get("name"):
        candidate_name = user_doc["name"]
    real_name = candidate_name if candidate_name else "Delivery Captain"

    candidate_phone = (p_doc.get("phone") or p_doc.get("mobile") if p_doc else "") or user_doc.get("phone") or r_dict.get("phone") or ""
    if "+91 98765 43210" in str(candidate_phone) or "9876543210" in str(candidate_phone):
        if p_doc and (p_doc.get("phone") or p_doc.get("mobile")):
            candidate_phone = p_doc.get("phone") or p_doc.get("mobile")
        elif user_doc.get("phone"):
            candidate_phone = user_doc.get("phone")
        else:
            candidate_phone = ""
    real_phone = candidate_phone

    real_vehicle = (
        (p_doc.get("vehicleType") or p_doc.get("vehicleModel") or p_doc.get("vehicle") or p_doc.get("vehicleBrand")) if p_doc else ""
    ) or r_dict.get("vehicle") or r_dict.get("vehicleType") or "Bike"

    candidate_plate = (
        (p_doc.get("vehicleNumber") or p_doc.get("rcNumber") or p_doc.get("plate")) if p_doc else ""
    ) or r_dict.get("plate") or r_dict.get("vehicleNumber") or ""
    if candidate_plate == "UP-87-QP-1001" and p_doc and (p_doc.get("vehicleNumber") or p_doc.get("plate")):
        candidate_plate = p_doc.get("vehicleNumber") or p_doc.get("plate")
    real_plate = candidate_plate

    real_avatar = (
        (p_doc.get("photoUrl") or p_doc.get("selfieUrl") or p_doc.get("photo") or p_doc.get("avatar")) if p_doc else ""
    ) or r_dict.get("avatar") or r_dict.get("photo") or r_dict.get("image") or ""

    rating_val = (p_doc.get("rating") if p_doc else None) or r_dict.get("rating") or 5.0
    try:
        real_rating = round(float(rating_val), 1)
    except Exception:
        real_rating = 5.0

    trips_val = (p_doc.get("lifetimeDeliveries") or p_doc.get("totalTrips") if p_doc else None) or r_dict.get("trips") or "10+ deliveries"
    if isinstance(trips_val, int):
        real_trips = f"{trips_val} deliveries" if trips_val > 0 else "New Captain"
    else:
        real_trips = str(trips_val)

    # 4. Location coordinates
    r_lat = (p_doc.get("lat") or p_doc.get("latitude") if p_doc else None) or r_dict.get("lat") or r_dict.get("latitude")
    r_lng = (p_doc.get("lng") or p_doc.get("longitude") if p_doc else None) or r_dict.get("lng") or r_dict.get("longitude")

    p_id = p_doc.get("_id") if p_doc else ""
    canonical_rid = str((p_doc.get("riderId") or p_doc.get("_id")) if p_doc else rider_id)

    try:
        live_loc = await database.find_one("live_locations", {
            "$or": [
                {"_id": f"rider:{rider_id}"},
                {"_id": f"rider:{canonical_rid}"},
                {"_id": f"rider:{p_id}"},
            ]
        })
        if live_loc:
            if live_loc.get("latitude") is not None:
                r_lat = live_loc["latitude"]
            if live_loc.get("longitude") is not None:
                r_lng = live_loc["longitude"]
    except Exception:
        pass

    loc_dict = None
    if r_lat is not None and r_lng is not None:
        try:
            r_lat = float(r_lat)
            r_lng = float(r_lng)
            loc_dict = {"latitude": r_lat, "longitude": r_lng}
        except Exception:
            pass

    return {
        "id": canonical_rid,
        "name": real_name,
        "phone": real_phone,
        "vehicle": real_vehicle,
        "vehicleType": real_vehicle,
        "plate": real_plate,
        "vehicleNumber": real_plate,
        "avatar": real_avatar,
        "photo": real_avatar,
        "image": real_avatar,
        "rating": real_rating,
        "trips": real_trips,
        "latitude": r_lat,
        "longitude": r_lng,
        "location": loc_dict,
    }


def generate_secure_4digit_otp() -> str:
    """Generate a cryptographically secure 4-digit numeric OTP (1000-9999). Never hardcoded."""
    return f"{secrets.randbelow(9000) + 1000}"


def create_otp_record(code: Optional[str] = None, hours_valid: int = 4) -> Dict[str, Any]:
    return {
        "code": code or generate_secure_4digit_otp(),
        "createdAt": lifecycle.now_iso(),
        "expiresAt": (datetime.now(timezone.utc) + timedelta(hours=hours_valid))
        .replace(microsecond=0)
        .isoformat()
        .replace("+00:00", "Z"),
        "attempts": 0,
        "maxAttempts": 5,
        "verified": False,
        "verifiedAt": None,
        "verifiedBy": None,
    }


def _validate_otp_attempt(otp_obj: Any, submitted_code: Optional[str], otp_name: str) -> None:
    if not submitted_code or not str(submitted_code).strip():
        raise PermissionError(f"{otp_name} is required")

    code_str = str(submitted_code).strip()

    # If otp_obj is legacy string
    if isinstance(otp_obj, str):
        if not hmac.compare_digest(code_str, otp_obj.strip()):
            raise PermissionError(f"Invalid {otp_name}")
        return

    if not isinstance(otp_obj, dict):
        raise PermissionError(f"{otp_name} has not been generated for this order yet")

    if otp_obj.get("verified"):
        raise ValueError(f"{otp_name} has already been verified")

    if otp_obj.get("locked"):
        raise PermissionError(f"{otp_name} is locked due to too many failed attempts. Please contact support.")

    attempts = int(otp_obj.get("attempts", 0))
    max_attempts = int(otp_record.get("maxAttempts", 5)) if False else int(otp_obj.get("maxAttempts", 5))

    if attempts >= max_attempts:
        otp_obj["locked"] = True
        raise PermissionError(f"Maximum verification attempts exceeded for {otp_name}")

    expires_at_str = otp_obj.get("expiresAt")
    if expires_at_str:
        try:
            expires_at = datetime.fromisoformat(expires_at_str.replace("Z", "+00:00"))
            if datetime.now(timezone.utc) > expires_at:
                raise PermissionError(f"{otp_name} has expired")
        except PermissionError:
            raise
        except Exception:
            pass

    expected_code = str(otp_obj.get("code", "")).strip()
    if expected_code and hmac.compare_digest(code_str, expected_code):
        otp_obj["verified"] = True
        otp_obj["attempts"] = 0
        return

    # Increment attempts
    otp_obj["attempts"] = attempts + 1
    if otp_obj["attempts"] >= max_attempts:
        otp_obj["locked"] = True
    remaining = max(0, max_attempts - otp_obj["attempts"])
    raise PermissionError(f"Invalid {otp_name}. {remaining} attempt(s) remaining.")


class RiderDispatchEngine:
    """Core engine orchestrating auto-dispatch, atomic claiming, and OTP verifications."""

    async def search_and_offer_riders(self, order_id: str) -> List[str]:
        """Automatically find eligible nearby riders and broadcast order offers."""
        order = await lifecycle.find_order(order_id)
        if order is None:
            logger.warning("Order %s not found during rider search", order_id)
            return []

        canonical_id = lifecycle.order_id_of(order)
        order_city = str(
            (order.get("address") or {}).get("city")
            or (order.get("customer") or {}).get("city")
            or (order.get("partner") or {}).get("city")
            or ""
        ).strip()

        # 1. Update status to rider_searching if needed and emit realtime event
        await broadcast_order_event(
            EVENT_ORDER_RIDER_SEARCHING,
            order,
            extra_data={"city": order_city, "searchStartedAt": lifecycle.now_iso()},
        )

        clean_city = order_city.split(",")[0].strip()

        # Also extract 6-digit postal pincode
        order_pin = str(
            (order.get("address") or {}).get("pincode")
            or (order.get("pickupAddress") or {}).get("pincode")
            or order.get("pincode")
            or ""
        ).strip()
        import re
        if not order_pin:
            m = re.search(r'\b\d{6}\b', str(order.get("address") or ""))
            if m:
                order_pin = m.group(0)

        city_regex = {"$regex": f"^{re.escape(clean_city)}$", "$options": "i"}
        city_sub_regex = {"$regex": re.escape(clean_city), "$options": "i"}

        location_clauses = [
            {"city": city_regex},
            {"city": city_sub_regex},
            {"operatingCity": city_regex},
            {"workingCity": city_regex},
            {"preferredCity": city_regex},
        ]
        if order_pin:
            location_clauses.extend([
                {"pincode": order_pin},
                {"primaryPincode": order_pin},
                {"operatingPincodes": order_pin},
                {"pincodes": order_pin},
            ])

        # 2. Query eligible active & online riders in MongoDB
        query = {
            "status": "active",
            "$or": location_clauses,
            "$and": [
                {"$or": [
                    {"isOnline": True},
                    {"isOnline": "true"},
                    {"isOnline": 1},
                    {"is_available": True},
                ]}
            ]
        }
        eligible_riders = await database.find_many(RIDERS_COLLECTION, query)

        # Fallback 1: also check "riders" collection
        if not eligible_riders and RIDERS_COLLECTION != "riders":
            eligible_riders = await database.find_many("riders", query)

        # Fallback 2: verified riders in the same location/city
        if not eligible_riders:
            eligible_riders = await database.find_many(
                RIDERS_COLLECTION,
                {"status": "active", "$or": location_clauses},
            )

        # Fallback 3: active online riders strictly in the same city
        if not eligible_riders:
            from app.services.smart_2ride_engine import normalize_city_name
            all_online = await database.find_many(
                RIDERS_COLLECTION,
                {"status": "active", "$or": [{"isOnline": True}, {"is_available": True}]},
            )
            target_city_norm = normalize_city_name(clean_city)
            for r in all_online:
                rc = normalize_city_name(r.get("city") or r.get("preferredCity") or r.get("operatingCity") or "Kasganj")
                if target_city_norm and rc == target_city_norm:
                    eligible_riders.append(r)

        if not eligible_riders:
            logger.info("No active riders available in %s to dispatch order %s", order_city, order_id)
            return []

        # Sort riders by rating (descending), then total trips
        eligible_riders.sort(
            key=lambda r: (float(r.get("rating", 5.0)), int(r.get("totalTrips", 0))),
            reverse=True,
        )

        offered_rider_ids = []
        now = lifecycle.now_iso()
        expires_at = (
            (datetime.now(timezone.utc) + timedelta(seconds=180))
            .replace(microsecond=0)
            .isoformat()
            .replace("+00:00", "Z")
        )

        pricing = order.get("pricing") or {}
        totals = order.get("totals") or {}
        grand_total = pricing.get("finalTotal") or totals.get("grandTotal") or order.get("amount") or 100
        from app.services.financial_engine import financial_engine
        
        # Calculate dynamic trip fare based on delivery distance
        dist_km = float(order.get("distanceKm") or (order.get("delivery") or {}).get("distanceKm") or 2.8)
        fare_calc = financial_engine.compute_rider_trip_fare(distance_km=dist_km, city=clean_city)
        est_earning = max(40, int(round(fare_calc.totalTripEarnings)))

        address_line = (
            order.get("address", {}).get("line")
            if isinstance(order.get("address"), dict)
            else str(order.get("address") or "")
        )

        partner_name = (order.get("partner") or {}).get("name") or (order.get("partner") or {}).get("storeName") or "QuickPress Laundry"

        for rider in eligible_riders[:10]:
            r_id = str(rider.get("_id") or rider.get("riderId") or "")
            if not r_id:
                continue

            offer_doc = {
                "_id": f"off-{canonical_id}-{r_id}",
                "orderId": canonical_id,
                "orderCode": order.get("code", canonical_id),
                "riderId": r_id,
                "status": "pending",
                "createdAt": now,
                "expiresAt": expires_at,
                "partnerName": partner_name,
                "pickupAddress": address_line,
                "deliveryAddress": address_line,
                "estimatedEarning": est_earning,
                "itemCount": len(order.get("items") or []),
            }

            await database.collection(OFFERS_COLLECTION).update_one(
                {"_id": offer_doc["_id"]},
                {"$set": {k: v for k, v in offer_doc.items() if k != "_id"}},
                upsert=True,
            )
            await database.collection("rider_offers").update_one(
                {"_id": offer_doc["_id"]},
                {"$set": {k: v for k, v in offer_doc.items() if k != "_id"}},
                upsert=True,
            )

            # In-app notification for rider
            notif_doc = {
                "_id": f"notif-rdr-{canonical_id}-{r_id}-{now}",
                "riderId": r_id,
                "orderId": canonical_id,
                "type": "new_order_offer",
                "title": "New Laundry Pickup Task",
                "message": f"Order #{order.get('code')} at {partner_name}. Est. earning: ₹{est_earning}",
                "createdAt": now,
                "read": False,
            }
            await database.collection(NOTIFICATIONS_COLLECTION).update_one(
                {"_id": notif_doc["_id"]},
                {"$set": {k: v for k, v in notif_doc.items() if k != "_id"}},
                upsert=True,
            )

            # Emit Socket.IO event to all rider room variants
            payload = {
                "offerId": offer_doc["_id"],
                "orderId": canonical_id,
                "orderCode": order.get("code", canonical_id),
                "partnerName": partner_name,
                "pickupAddress": address_line,
                "estimatedEarning": est_earning,
                "expiresAt": expires_at,
            }
            await sio.emit(EVENT_ORDER_RIDER_OFFER, payload, room=f"rider:{r_id}")
            r_phone = str(rider.get("phone") or "").replace("+", "").strip()
            if r_phone:
                await sio.emit(EVENT_ORDER_RIDER_OFFER, payload, room=f"rider:{r_phone}")
                await sio.emit(EVENT_ORDER_RIDER_OFFER, payload, room=f"rider:+{r_phone}")
            r_uid = str(rider.get("userId") or "").strip()
            if r_uid:
                await sio.emit(EVENT_ORDER_RIDER_OFFER, payload, room=f"rider:{r_uid}")

            offered_rider_ids.append(r_id)

        # Also emit to general "riders" room
        await sio.emit(
            EVENT_ORDER_RIDER_OFFER,
            {
                "orderId": canonical_id,
                "orderCode": order.get("code", canonical_id),
                "partnerName": partner_name,
                "pickupAddress": address_line,
                "estimatedEarning": est_earning,
                "expiresAt": expires_at,
            },
            room="riders",
        )

        return offered_rider_ids

    async def claim_rider_offer(self, order_id: str, rider_id: str) -> Dict[str, Any]:
        """Atomically claim an order for a rider. Prevents race conditions / duplicate claims."""
        order = await lifecycle.find_order(order_id)
        if order is None:
            raise LookupError(f"Order {order_id} not found")

        canonical_id = lifecycle.order_id_of(order)
        rider_profile = await database.find_one(RIDERS_COLLECTION, {"_id": rider_id})
        if rider_profile is None:
            rider_profile = await database.find_one(RIDERS_COLLECTION, {"riderId": rider_id})
        if rider_profile is None:
            rider_profile = {"_id": rider_id, "fullName": "QuickPress Delivery Partner"}

        # Strict City Matching Check: Captain must belong to the order's city
        from app.services.smart_2ride_engine import normalize_city_name
        addr = order.get("address") or {}
        o_city = normalize_city_name(addr.get("city") or order.get("city") or "")
        r_city = normalize_city_name(
            rider_profile.get("city")
            or rider_profile.get("preferredCity")
            or rider_profile.get("operatingCity")
        )
        if not r_city:
            rp = await database.find_one("rider_profiles", {"_id": rider_id}) or {}
            r_city = normalize_city_name(rp.get("city") or rp.get("preferredCity") or "")
        if o_city and r_city and o_city != r_city and o_city not in r_city and r_city not in o_city:
            raise ValueError(
                f"CITY_MISMATCH: Order is in {o_city.title()}, but you are registered in {r_city.title()}. Rides can only be claimed by Captains in the same city."
            )

        # Multi-Trip Capacity Protection: prevent captain over-commitment / SLA breaches
        active_rider_stages = [
            lifecycle.PICKUP_RIDER_ASSIGNED,
            lifecycle.RIDER_ASSIGNED,
            lifecycle.RIDER_PICKUP_ACCEPTED,
            lifecycle.PICKUP_RIDER_ACCEPTED,
            lifecycle.RIDER_ACCEPTED,
            lifecycle.RIDER_GOING_TO_PICKUP,
            lifecycle.PICKUP_OTP_PENDING,
            lifecycle.PICKED_UP,
            lifecycle.IN_TRANSIT_TO_STORE,
            lifecycle.DELIVERY_RIDER_ASSIGNED,
            lifecycle.DELIVERY_RIDER_2_ASSIGNED,
            lifecycle.DELIVERY_RIDER_ACCEPTED,
            lifecycle.DISPATCH_OTP_PENDING,
            lifecycle.OUT_FOR_DELIVERY,
            lifecycle.DELIVERY_OTP_PENDING,
            lifecycle.HANDOVER_RIDER_ASSIGNED,
            lifecycle.HANDOVER_OTP_PENDING,
        ]
        active_orders_count = await database.collection(ORDERS_COLLECTION).count_documents({
            "$or": [
                {"assignedRiderId": rider_id},
                {"riderId": rider_id},
                {"rider.id": rider_id},
            ],
            "status": {"$in": active_rider_stages},
        })
        max_concurrent_rider_trips = 3
        if active_orders_count >= max_concurrent_rider_trips:
            raise ValueError(
                f"ACTIVE_TRIPS_LIMIT_REACHED: You already have {active_orders_count} active orders in progress. Please complete your current deliveries before accepting more orders."
            )

        resolved_party = await resolve_real_rider_party(rider_profile or rider_id)
        rider_party = resolved_party or {
            "id": rider_id,
            "name": rider_profile.get("fullName") or rider_profile.get("name") or "Delivery Captain",
            "phone": rider_profile.get("phone") or "",
            "vehicle": rider_profile.get("vehicleType") or "Bike",
            "vehicleType": rider_profile.get("vehicleType") or "Bike",
            "plate": rider_profile.get("vehicleNumber") or "",
            "vehicleNumber": rider_profile.get("vehicleNumber") or "",
            "avatar": rider_profile.get("photoUrl") or rider_profile.get("selfieUrl") or "",
            "photo": rider_profile.get("photoUrl") or rider_profile.get("selfieUrl") or "",
            "image": rider_profile.get("photoUrl") or rider_profile.get("selfieUrl") or "",
            "rating": float(rider_profile.get("rating", 5.0)),
            "trips": str(rider_profile.get("lifetimeDeliveries") or rider_profile.get("totalTrips") or "10+ deliveries"),
            "latitude": None,
            "longitude": None,
            "location": None,
        }

        # Secure random 4-digit Pickup OTP (preserve code if already generated on order)
        existing_pickup = (order.get("otp") or {}).get("pickup")
        if isinstance(existing_pickup, dict) and existing_pickup.get("code"):
            pickup_otp_record = existing_pickup
        elif isinstance(existing_pickup, str) and existing_pickup:
            pickup_otp_record = create_otp_record(code=existing_pickup)
        else:
            pickup_otp_record = create_otp_record()

        now = lifecycle.now_iso()
        current_status = lifecycle.order_status(order)
        is_delivery_phase = current_status in (
            lifecycle.READY,
            lifecycle.READY_FOR_DELIVERY,
            lifecycle.COMPLETED,
            lifecycle.DELIVERY_RIDER_ASSIGNING,
            lifecycle.DELIVERY_RIDER_ASSIGNED,
            lifecycle.DELIVERY_RIDER_2_ASSIGNED,
            lifecycle.DELIVERY_RIDER_ACCEPTED,
            lifecycle.DISPATCH_OTP_PENDING,
            lifecycle.DELIVERY_RIDER_REASSIGNING,
            lifecycle.DELIVERY_REASSIGNMENT_REQUIRED,
        )

        if is_delivery_phase:
            match_query = {
                "_id": canonical_id,
                "status": {
                    "$in": [
                        lifecycle.READY,
                        lifecycle.READY_FOR_DELIVERY,
                        lifecycle.COMPLETED,
                        lifecycle.DELIVERY_RIDER_ASSIGNING,
                        lifecycle.DELIVERY_RIDER_ASSIGNED,
                        lifecycle.DELIVERY_RIDER_2_ASSIGNED,
                        lifecycle.DELIVERY_RIDER_ACCEPTED,
                        lifecycle.DISPATCH_OTP_PENDING,
                        lifecycle.DELIVERY_RIDER_REASSIGNING,
                        lifecycle.DELIVERY_REASSIGNMENT_REQUIRED,
                    ]
                },
            }
            target_status = lifecycle.DELIVERY_RIDER_ACCEPTED
            update_fields: Dict[str, Any] = {
                "rider": rider_party,
                "riderId": rider_id,
                "rider_id": rider_id,
                "deliveryRider": rider_party,
                "deliveryRiderId": rider_id,
                "assignedRiderId": rider_id,
                "riderDeliveryOptOut": False,
                "reassignmentRequired": False,
                "status": target_status,
                "updatedAt": now,
            }
            if order.get("reassignment"):
                update_fields["reassignment.assignedTransferRiderId"] = rider_id
            evt_label = "Delivery Rider accepted offer & heading to partner store"
        else:
            match_query = {
                "_id": canonical_id,
                "status": {
                    "$in": [
                        lifecycle.PARTNER_ACCEPTED,
                        "rider_searching",
                        lifecycle.PICKUP_RIDER_ASSIGNED,
                        lifecycle.RIDER_ASSIGNED,
                        lifecycle.PICKUP_RIDER_ACCEPTED,
                        lifecycle.RIDER_ACCEPTED,
                    ]
                },
                "$or": [
                    {"rider": None},
                    {"rider.id": None},
                    {"rider.id": ""},
                    {"rider.id": rider_id},
                    {"riderId": None},
                    {"riderId": ""},
                    {"riderId": rider_id},
                ],
            }
            target_status = lifecycle.PICKUP_RIDER_ACCEPTED
            update_fields = {
                "rider": rider_party,
                "riderId": rider_id,
                "rider_id": rider_id,
                "pickupRider": rider_party,
                "status": target_status,
                "updatedAt": now,
                "otp.pickup": pickup_otp_record,
            }
            evt_label = "Pickup Rider accepted offer & heading for customer pickup"

        # Atomic find_one_and_update ensures concurrency safety
        updated_doc = await database.collection(ORDERS_COLLECTION).find_one_and_update(
            match_query,
            {
                "$set": update_fields,
                "$push": {
                    "events": {
                        "id": f"{order.get('code', canonical_id)}-evt-rdr-{uuid.uuid4().hex[:6]}",
                        "status": target_status,
                        "label": evt_label,
                        "at": now,
                        "actor": "rider",
                    }
                },
            },
            return_document=ReturnDocument.AFTER,
        )

        if updated_doc is None:
            current_order = await lifecycle.get_order(canonical_id)
            current_status = lifecycle.order_status(current_order)
            if current_status in (lifecycle.PENDING, lifecycle.PLACED, "pending_partner_acceptance"):
                raise lifecycle.OrderAuthorizationError("Cannot claim an order before store acceptance.")
            current_rider = (current_order.get("rider") or {}).get("id")
            if current_rider and current_rider != rider_id and not is_delivery_phase:
                raise lifecycle.OrderAuthorizationError("Order is no longer available. Another rider already accepted.")
            raise ValueError("This order cannot be claimed at its current stage.")

        # Collect pending competing captains before expiring offers so all receive stop-ring
        competing_offers = await database.find_many(
            OFFERS_COLLECTION,
            {"orderId": canonical_id, "riderId": {"$ne": rider_id}, "status": "pending"},
        ) or []
        competing_ids = [
            str(o.get("riderId")).strip()
            for o in competing_offers
            if isinstance(o, dict) and o.get("riderId")
        ]

        # Expire all other offers for this order
        await database.collection(OFFERS_COLLECTION).update_many(
            {"orderId": canonical_id, "riderId": {"$ne": rider_id}},
            {"$set": {"status": "expired", "updatedAt": now}},
        )

        # Mark winning offer as accepted
        await database.collection(OFFERS_COLLECTION).update_one(
            {"orderId": canonical_id, "riderId": rider_id},
            {"$set": {"status": "accepted", "updatedAt": now}},
            upsert=True,
        )

        # Audit event
        await lifecycle.record_event(
            updated_doc,
            "RIDER_ASSIGNED",
            actor_id=rider_id,
            actor_role="rider",
            metadata={"riderName": rider_party["name"], "vehicle": rider_party["vehicle"]},
            at=now,
        )

        # Real-time Socket.IO broadcasts
        await broadcast_order_event(
            EVENT_ORDER_RIDER_ASSIGNED,
            updated_doc,
            extra_data={"rider": rider_party},
        )
        await broadcast_order_event(
            EVENT_ORDER_PICKUP_OTP_PENDING,
            updated_doc,
            extra_data={"pickupOtpPending": True},
        )

        from app.services.order_notifications import (
            dispatch_order_transition_notifications,
            emit_order_stop_ring_all_channels,
        )
        from app.core.async_queue import async_task_queue

        asyncio.create_task(
            emit_order_stop_ring_all_channels(
                role="rider",
                target_ids=list(dict.fromkeys([str(rider_id), *competing_ids])),
                order_id=str(canonical_id),
                order_code=str(updated_doc.get("code") or canonical_id),
                claimed_by=str(rider_id),
            )
        )

        async_task_queue.enqueue(
            dispatch_order_transition_notifications,
            updated_doc,
            target_status,
            actor_id=rider_id,
            actor_role="rider",
        )

        return updated_doc

    async def decline_rider_offer(
        self, order_id: str, rider_id: str, reason: str = "Declined by rider"
    ) -> Dict[str, Any]:
        """Decline a direct rider offer and immediately silence all active sirens on Captain devices."""
        now = lifecycle.now_iso()
        await database.collection(OFFERS_COLLECTION).update_many(
            {"orderId": order_id, "riderId": rider_id, "status": "pending"},
            {"$set": {"status": "rejected", "reason": reason, "updatedAt": now}},
        )
        if rider_id:
            try:
                from app.services.order_notifications import emit_order_stop_ring_all_channels
                await emit_order_stop_ring_all_channels(
                    role="rider",
                    target_ids=[str(rider_id)],
                    order_id=str(order_id),
                    reason=reason,
                    fire_fcm_async=False,
                )
            except Exception:
                pass
        return {"ok": True, "orderId": order_id, "status": "rejected"}

    async def verify_pickup_otp(self, order_id: str, rider_id: str, otp_code: str) -> Dict[str, Any]:
        """Rider enters Pickup OTP shared by Customer upon laundry pickup."""
        order = await lifecycle.get_order(order_id)
        lifecycle.assert_rider(order, rider_id)

        current_status = lifecycle.order_status(order)
        if current_status in (
            lifecycle.PICKED_UP,
            lifecycle.AT_PARTNER,
            lifecycle.PROCESSING,
            lifecycle.READY_FOR_DELIVERY,
            lifecycle.READY,
            lifecycle.OUT_FOR_DELIVERY,
            lifecycle.DELIVERED,
            lifecycle.COMPLETED,
        ):
            return order
        if current_status not in (
            lifecycle.RIDER_ASSIGNED,
            lifecycle.RIDER_ACCEPTED,
            lifecycle.PICKUP_RIDER_ASSIGNED,
            lifecycle.PICKUP_RIDER_ACCEPTED,
            "pickup_otp_pending",
        ):
            raise ValueError(f"Pickup OTP has already been verified and used (Order is {current_status}).")

        otp_root = order.get("otp") or {}
        pickup_otp = otp_root.get("pickup")

        _validate_otp_attempt(pickup_otp, otp_code, "Pickup OTP")

        now = lifecycle.now_iso()
        # Mark OTP verified
        if isinstance(pickup_otp, dict):
            pickup_otp["verified"] = True
            pickup_otp["verifiedAt"] = now
            pickup_otp["verifiedBy"] = rider_id
        else:
            pickup_otp = {
                "code": str(pickup_otp),
                "verified": True,
                "verifiedAt": now,
                "verifiedBy": rider_id,
            }

        updated = await lifecycle.transition(
            order_id,
            lifecycle.PICKED_UP,
            actor_id=rider_id,
            actor_role="rider",
            metadata={"pickupOtpVerified": True, "verifiedAt": now},
            changes={
                "otp.pickup": pickup_otp,
                "pickupVerifiedAt": now,
                "pickupVerifiedBy": rider_id,
            },
        )

        await broadcast_order_event(
            EVENT_ORDER_PICKED_UP,
            updated,
            extra_data={"pickupVerifiedAt": now},
        )

        return updated

    async def rider_drop_at_partner(self, order_id: str, rider_id: str) -> Dict[str, Any]:
        """Rider reaches partner laundry store and hands over picked laundry."""
        order = await lifecycle.get_order(order_id)
        lifecycle.assert_rider(order, rider_id)

        now = lifecycle.now_iso()
        current_status = lifecycle.order_status(order)

        # Prevent drop-at-partner only if order is already cancelled/refunded or past store drop
        if current_status in (
            lifecycle.CANCELLED,
            lifecycle.STORE_REJECTED,
            lifecycle.REFUND_PENDING,
            lifecycle.REFUNDED,
        ):
            raise ValueError(f"Order {order_id} is {current_status} and cannot be dropped at store.")

        pre_handover_statuses = {
            lifecycle.PLACED,
            lifecycle.PENDING,
            lifecycle.PARTNER_ACCEPTED,
            lifecycle.RIDER_PICKUP_ASSIGNING,
            lifecycle.RIDER_SEARCHING,
            lifecycle.PICKUP_RIDER_ASSIGNED,
            lifecycle.RIDER_ASSIGNED,
            lifecycle.RIDER_GOING_TO_PICKUP,
            lifecycle.PICKUP_RIDER_ACCEPTED,
            lifecycle.RIDER_ACCEPTED,
            "arrived_pickup",
            lifecycle.PICKUP_OTP_PENDING,
            lifecycle.PICKUP_OTP_VERIFIED,
            lifecycle.PICKED_UP,
            lifecycle.IN_TRANSIT_TO_STORE,
        }

        if current_status in (lifecycle.AT_PARTNER, lifecycle.AT_STORE):
            patch_existing = {
                "pickedUpAt": order.get("pickedUpAt") or now,
                "droppedAtPartnerAt": order.get("droppedAtPartnerAt") or now,
                "droppedAtStoreAt": order.get("droppedAtStoreAt") or now,
                "assignedRiderId": order.get("assignedRiderId") or rider_id,
                "originalRiderId": order.get("originalRiderId") or rider_id,
                "custody": "partner",
                "riderHandoverInitiated": True,
                "partnerHandoverConfirmed": bool(order.get("partnerHandoverConfirmed")),
                "updatedAt": now,
            }
            await database.collection(lifecycle.ORDERS).update_one(
                {"_id": lifecycle.order_id_of(order)},
                {"$set": patch_existing},
            )
            updated = await lifecycle.get_order(lifecycle.order_id_of(order))
        else:
            # Self-healing: ensure pickup metadata is sealed before entering at_store/at_partner
            if current_status in pre_handover_statuses:
                await database.collection(lifecycle.ORDERS).update_one(
                    {"_id": lifecycle.order_id_of(order)},
                    {
                        "$set": {
                            "pickedUpAt": order.get("pickedUpAt") or now,
                            "otp.pickup.verified": True,
                            "otp.pickup.verifiedAt": now,
                        }
                    },
                )

            # Force only when recovering from an un-finalized pre-drop status (e.g. arrived_pickup / assigned)
            # that isn't explicitly listed in TRANSITIONS; never bypass cancelled/delivered locks.
            can_normal_transition = current_status in (
                lifecycle.PICKUP_OTP_VERIFIED,
                lifecycle.PICKED_UP,
                lifecycle.IN_TRANSIT_TO_STORE,
                lifecycle.RIDER_GOING_TO_PICKUP,
                lifecycle.PICKUP_RIDER_ACCEPTED,
                lifecycle.RIDER_ACCEPTED,
                lifecycle.PICKUP_OTP_PENDING,
                lifecycle.PICKUP_RIDER_ASSIGNED,
                lifecycle.RIDER_ASSIGNED,
            )
            updated = await lifecycle.transition(
                order_id,
                lifecycle.AT_PARTNER,
                actor_id=rider_id,
                actor_role="rider",
                force=(not can_normal_transition and current_status in pre_handover_statuses),
                metadata={"droppedAt": now},
                changes={
                    "droppedAtPartnerAt": now,
                    "droppedAtStoreAt": now,
                    "pickedUpAt": order.get("pickedUpAt") or now,
                    "assignedRiderId": rider_id,
                    "originalRiderId": rider_id,
                    "custody": "partner",
                    "riderHandoverInitiated": True,
                    "partnerHandoverConfirmed": bool(order.get("partnerHandoverConfirmed")),
                },
            )

        # Mark pickup ride awaiting partner handover confirmation (completed only after Partner confirms handover)
        from app.services.smart_2ride_engine import RIDES_COLLECTION
        await database.collection(RIDES_COLLECTION).update_many(
            {"orderId": lifecycle.order_id_of(order), "rideType": "pickup"},
            {
                "$set": {
                    "status": "AWAITING_PARTNER_HANDOVER",
                    "droppedAtStoreAt": now,
                    "updatedAt": now,
                }
            }
        )

        extra_payload = {
            "reachedStoreAt": now,
            "droppedAtPartnerAt": updated.get("droppedAtPartnerAt") or now,
            "droppedAtStoreAt": updated.get("droppedAtStoreAt") or now,
            "riderHandoverInitiated": True,
            "partnerHandoverConfirmed": bool(updated.get("partnerHandoverConfirmed")),
            "custody": "partner",
        }
        await broadcast_order_event(
            EVENT_ORDER_AT_PARTNER,
            updated,
            extra_data=extra_payload,
        )
        await broadcast_order_event(
            "order.status_changed",
            updated,
            extra_data=extra_payload,
        )

        return updated

    async def partner_start_processing(self, order_id: str, partner_id: str) -> Dict[str, Any]:
        """Partner starts cleaning/washing/dry cleaning. Completes Captain 1 Handover & starts service SLA timer."""
        order = await lifecycle.get_order(order_id)
        lifecycle.assert_partner(order, partner_id)

        now = lifecycle.now_iso()

        # 1. Determine service turnaround duration from items / services
        duration_minutes = 120  # Standard default: 2 hours (120 min)
        items = order.get("items") or []
        for it in items:
            th = it.get("turnaroundHours") or it.get("turnaround_hours")
            if th and isinstance(th, (int, float)) and th > 0:
                duration_minutes = max(15, int(th * 60))
                break
            turn_str = str(it.get("turnaround") or it.get("processingTime") or "").lower()
            if "min" in turn_str:
                num = ''.join(filter(str.isdigit, turn_str))
                if num:
                    duration_minutes = max(15, int(num))
                    break
            elif "hr" in turn_str or "hour" in turn_str:
                num = ''.join(filter(str.isdigit, turn_str))
                if num:
                    duration_minutes = max(15, int(num) * 60)
                    break

        now_dt = datetime.now(timezone.utc)
        estimated_ready_dt = now_dt + timedelta(minutes=duration_minutes)
        estimated_ready_iso = estimated_ready_dt.isoformat()

        # 2. Settle Captain 1 pickup leg payout upon store handover / processing start
        rider_id = order.get("assignedRiderId") or (order.get("rider") or {}).get("id") or order.get("riderId")
        if rider_id:
            try:
                from app.db.rider_repositories import rider_wallet_repository, rider_notification_repository
                existing_txns = await database.find_many(
                    "rider_wallet_transactions",
                    {"riderId": str(rider_id), "$or": [{"orderId": order_id}, {"orderCode": str(order.get("code") or "")}]},
                )
                has_pickup_payout = any(
                    str(tx.get("kind") or "").lower() in ("pickup_fare", "payout")
                    or str(tx.get("type") or "").upper() == "ORDER_PAYOUT"
                    or "pickup" in str(tx.get("title") or "").lower()
                    for tx in (existing_txns or [])
                )
                if not has_pickup_payout:
                    pickup_leg_payout = float(order.get("pickupLegPayout") or 35.0)
                    await rider_wallet_repository.credit(
                        str(rider_id),
                        pickup_leg_payout,
                        title=f"Pickup Leg Payout · Order #{order.get('code') or order_id[:8]}",
                        kind="pickup_fare",
                        order_code=str(order.get("code") or ""),
                        order_id=order_id,
                        reason=f"Pickup leg payout for order #{order.get('code') or order_id[:8]}",
                        reference_id=f"pickup_fare_{order_id}_{rider_id}",
                    )
                    await rider_notification_repository.push(
                        str(rider_id),
                        title="🎉 Handover Complete & Pickup Payout Credited",
                        message=f"Order #{order.get('code') or order_id[:8]} handed over to store. ₹{pickup_leg_payout:.2f} credited to your wallet!",
                        kind="payout",
                        order_id=order_id,
                    )
            except Exception as e:
                logger.warning(f"[RiderDispatch] Pickup payout credit note: {e}")

        updated = await lifecycle.transition(
            order_id,
            lifecycle.PROCESSING,
            actor_id=partner_id,
            actor_role="partner",
            metadata={
                "processingStartedAt": now,
                "processingEstimateMinutes": duration_minutes,
                "estimatedReadyAt": estimated_ready_iso,
                "pickupLegSettled": True,
            },
            changes={
                "processingStartedAt": now,
                "processingEstimateMinutes": duration_minutes,
                "estimatedReadyAt": estimated_ready_iso,
                "pickupLegSettled": True,
            },
        )

        await broadcast_order_event(
            EVENT_ORDER_PROCESSING,
            updated,
            extra_data={
                "processingStartedAt": now,
                "processingEstimateMinutes": duration_minutes,
                "estimatedReadyAt": estimated_ready_iso,
            },
        )
        await broadcast_order_event(
            "order.status_changed",
            updated,
            extra_data={
                "status": "processing",
                "processingStartedAt": now,
                "processingEstimateMinutes": duration_minutes,
                "estimatedReadyAt": estimated_ready_iso,
            },
        )

        return updated

    async def partner_mark_ready(self, order_id: str, partner_id: str) -> Dict[str, Any]:
        """Partner finishes laundry/ironing and generates 4-digit Dispatch OTP for delivery rider handover."""
        order = await lifecycle.get_order(order_id)
        lifecycle.assert_partner(order, partner_id)

        now = lifecycle.now_iso()
        dispatch_otp_record = create_otp_record()

        updated = await lifecycle.transition(
            order_id,
            lifecycle.READY_FOR_DELIVERY,
            actor_id=partner_id,
            actor_role="partner",
            metadata={"readyAt": now, "dispatchOtpGenerated": True},
            changes={
                "readyAt": now,
                "otp.dispatch": dispatch_otp_record,
                "dispatchOtp": dispatch_otp_record["code"],
            },
        )

        # Keep secret dispatchOtp out of shared rider/customer broadcasts (Partner sees it via API/partner room)
        await broadcast_order_event(
            EVENT_ORDER_READY,
            updated,
            extra_data={"readyAt": now, "status": "ready_for_delivery", "dispatchOtpPending": True},
        )
        await broadcast_order_event(
            EVENT_ORDER_DISPATCH_OTP_PENDING,
            updated,
            extra_data={"dispatchOtpPending": True},
        )
        await broadcast_order_event(
            "order.status_changed",
            updated,
            extra_data={"status": "ready_for_delivery", "dispatchOtpPending": True},
        )
        try:
            from app.services.socket_service import _get_partner_room_variants
            for pr in _get_partner_room_variants(partner_id):
                await sio.emit(
                    "order.ready",
                    {
                        "orderId": lifecycle.order_id_of(updated),
                        "id": lifecycle.order_id_of(updated),
                        "status": "ready_for_delivery",
                        "dispatchOtp": dispatch_otp_record["code"],
                        "readyAt": now,
                    },
                    room=pr,
                )
        except Exception:
            pass

        return updated

    async def verify_dispatch_otp(self, order_id: str, rider_id: str, otp_code: str) -> Dict[str, Any]:
        """Rider receives Dispatch OTP from Partner store to take order Out for Delivery."""
        order = await lifecycle.get_order(order_id)
        lifecycle.assert_rider(order, rider_id)

        current_status = lifecycle.order_status(order)
        if current_status not in (
            lifecycle.READY,
            lifecycle.READY_FOR_DELIVERY,
            lifecycle.COMPLETED,
            lifecycle.DELIVERY_RIDER_ASSIGNED,
            lifecycle.DELIVERY_RIDER_ACCEPTED,
            "dispatch_otp_pending",
        ):
            raise ValueError(f"Dispatch OTP has already been verified (Order is {current_status}).")

        otp_root = order.get("otp") or {}
        dispatch_otp = otp_root.get("dispatch")

        # If dispatch OTP was not pre-generated, generate on the fly
        if not dispatch_otp:
            dispatch_otp = create_otp_record()
            otp_root["dispatch"] = dispatch_otp

        _validate_otp_attempt(dispatch_otp, otp_code, "Dispatch OTP")

        now = lifecycle.now_iso()
        if isinstance(dispatch_otp, dict):
            dispatch_otp["verified"] = True
            dispatch_otp["verifiedAt"] = now
            dispatch_otp["verifiedBy"] = rider_id

        # Generate secure random 4-digit Delivery OTP for final Customer delivery
        delivery_otp_record = create_otp_record()

        updated = await lifecycle.transition(
            order_id,
            lifecycle.OUT_FOR_DELIVERY,
            actor_id=rider_id,
            actor_role="rider",
            metadata={"dispatchOtpVerified": True, "outForDeliveryAt": now},
            changes={
                "otp.dispatch": dispatch_otp,
                "otp.delivery": delivery_otp_record,
                "outForDeliveryAt": now,
                "dispatchVerifiedAt": now,
                "dispatchVerifiedBy": rider_id,
            },
        )

        await broadcast_order_event(
            EVENT_ORDER_OUT_FOR_DELIVERY,
            updated,
            extra_data={"outForDeliveryAt": now},
        )
        await broadcast_order_event(
            EVENT_ORDER_DELIVERY_OTP_PENDING,
            updated,
            extra_data={"deliveryOtpPending": True},
        )

        return updated

    async def verify_delivery_otp(self, order_id: str, rider_id: str, otp_code: str) -> Dict[str, Any]:
        """Rider reaches customer and verifies Customer Delivery OTP."""
        order = await lifecycle.get_order(order_id)
        lifecycle.assert_rider(order, rider_id)

        current_status = lifecycle.order_status(order)
        if current_status in (lifecycle.DELIVERED, lifecycle.COMPLETED):
            return order
        if current_status not in (lifecycle.OUT_FOR_DELIVERY, "delivery_otp_pending"):
            raise ValueError(f"Delivery OTP has already been verified (Order is {current_status}).")

        otp_root = order.get("otp") or {}
        delivery_otp = otp_root.get("delivery")

        _validate_otp_attempt(delivery_otp, otp_code, "Delivery OTP")

        now = lifecycle.now_iso()
        if isinstance(delivery_otp, dict):
            delivery_otp["verified"] = True
            delivery_otp["verifiedAt"] = now
            delivery_otp["verifiedBy"] = rider_id

        payment = dict(order.get("payment") or {})
        pay_mode = str(order.get("paymentMode") or payment.get("mode") or "cod").strip().lower()
        resolved_mode = "cash" if pay_mode in ("cod", "cash", "cash_on_delivery") else pay_mode
        payment["paid"] = True
        payment["status"] = "paid"
        payment["mode"] = resolved_mode

        updated = await lifecycle.transition(
            order_id,
            lifecycle.DELIVERED,
            actor_id=rider_id,
            actor_role="rider",
            metadata={"deliveryOtpVerified": True, "deliveredAt": now},
            changes={
                "otp.delivery": delivery_otp,
                "deliveredAt": now,
                "deliveryVerifiedAt": now,
                "deliveryVerifiedBy": rider_id,
                "paymentStatus": "paid",
                "paymentMode": resolved_mode,
                "payment": payment,
            },
        )

        # Sync order_financials, rider cash float (COD), and orders mirror cleanly
        try:
            from app.services.order_payment_sync import record_order_payment_collected
            updated = await record_order_payment_collected(
                updated,
                collected_via=resolved_mode,
                collected_by_role="rider",
                collected_by_id=rider_id,
                reason="Rider verified Customer Delivery OTP",
                trigger_settlement=False,
                record_timeline_event=False,
            )
        except Exception as sync_err:
            logger.warning("Failed syncing delivery payment state for %s: %s", order_id, sync_err)

        # Also complete order
        try:
            completed_order = await lifecycle.transition(
                order_id,
                lifecycle.COMPLETED,
                actor_id="system",
                actor_role="system",
                metadata={"completedAt": now},
                changes={"completedAt": now},
            )
        except Exception:
            completed_order = updated

        # Auto-credit immutable financial ledger for Partner & Rider
        from app.services.wallet_ledger import record_delivered_order_earnings
        try:
            await record_delivered_order_earnings(completed_order)
        except Exception as e:
            logger.error("Failed to credit ledger for delivered order %s: %s", order_id, e)

        await broadcast_order_event(
            EVENT_ORDER_DELIVERED,
            updated,
            extra_data={"deliveredAt": now},
        )
        await broadcast_order_event(
            EVENT_ORDER_COMPLETED,
            completed_order,
            extra_data={"completedAt": now},
        )

        return completed_order


rider_dispatch_engine = RiderDispatchEngine()

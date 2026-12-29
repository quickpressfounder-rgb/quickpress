"""QuickPress Smart 2-Ride Auto Assignment Engine (Supabase PostgreSQL).

Production-ready implementation for:
- RIDE 1 (Pickup): Customer -> Partner (triggered upon Partner Acceptance)
- RIDE 2 (Delivery): Partner -> Customer (triggered upon Partner Marking Ready)
- Expanding search radius: 0-3km -> 3-5km -> 5-8km -> 8-12km
- Haversine distance ranking from rider live GPS to target point
- 1-by-1 Sequential offer dispatch with 30s response window
- Atomic concurrency-safe assignment claim (no two riders can accept)
- 3-Phase Server-Side Secure OTPs (Pickup OTP, Partner Handover OTP, Customer Delivery OTP)
- 100% Supabase PostgreSQL persistence (No MongoDB)
"""

from __future__ import annotations

import asyncio
import hmac
import logging
import math
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.core.async_locks import LoopScopedKeyedLocks
from app.db.client import database
from app.core.privacy import mask_phone
from app.services import order_lifecycle as lifecycle
from app.services.financial_engine import financial_engine
from app.services.processing_service import processing_service
from app.db.rider_earnings_ledger import rider_earnings_ledger
from app.services.socket_service import (
    EVENT_LOCATION_UPDATED,
    EVENT_ORDER_ACCEPTED,
    EVENT_ORDER_DELIVERED,
    EVENT_ORDER_DISPATCH_OTP_PENDING,
    EVENT_ORDER_OUT_FOR_DELIVERY,
    EVENT_ORDER_PICKED_UP,
    EVENT_ORDER_PICKUP_OTP_PENDING,
    EVENT_ORDER_READY,
    EVENT_ORDER_RIDER_ASSIGNED,
    EVENT_ORDER_RIDER_OFFER,
    EVENT_ORDER_RIDER_SEARCHING,
    broadcast_order_event,
    sio,
)

logger = logging.getLogger(__name__)

# Supabase document collections
RIDES_COLLECTION = "rides"
RIDE_ASSIGNMENTS_COLLECTION = "ride_assignments"
RIDERS_COLLECTION = "rider_profiles"
ORDERS_COLLECTION = "customer_orders"
NOTIFICATIONS_COLLECTION = "rider_notifications"

# Search radius expansion steps in KM
SEARCH_RADIUS_STAGES = [3.0, 5.0, 8.0, 12.0]
DEFAULT_OFFER_TIMEOUT_SECONDS = 30


def haversine_distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Compute spherical distance in km between two GPS coordinates."""
    r = 6371.0  # Earth's radius in km
    d_lat = math.radians(lat2 - lat1)
    d_lon = math.radians(lon2 - lon1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(d_lon / 2) ** 2
    )
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return round(r * c, 2)


def safe_trip_distance_km(
    lat1: float,
    lon1: float,
    lat2: float,
    lon2: float,
    *,
    order_doc: Optional[Dict[str, Any]] = None,
    default_km: float = 2.5,
) -> float:
    """Compute haversine distance only when both endpoints have valid non-zero GPS coordinates."""
    from app.core.maps import is_valid_lat_lng

    if is_valid_lat_lng(lat1, lon1) and is_valid_lat_lng(lat2, lon2):
        return max(0.5, min(50.0, haversine_distance_km(lat1, lon1, lat2, lon2)))
    fallback = float((order_doc or {}).get("distanceKm") or default_km or 2.5)
    return max(0.5, min(25.0, fallback))


KNOWN_CITIES = [
    "kasganj", "noida", "greater noida", "ghaziabad", "delhi", "gurugram", "faridabad",
    "agra", "aligarh", "bareilly", "mathura", "badaun", "soron", "sahawar", "ganjdundwara", "etah"
]


def extract_clean_city(text: Any) -> str:
    """Extract operational city name even from complex addresses like 'INTESRAIL ARRA, Kasganj 207123'."""
    if not text:
        return ""
    import re
    raw = str(text).lower()
    for kc in sorted(KNOWN_CITIES, key=len, reverse=True):
        if re.search(r'\b' + re.escape(kc) + r'\b', raw):
            return kc
    parts = re.split(r'[,/\-]', raw)
    for p in reversed(parts):
        clean_p = re.sub(r'\d+', '', p).strip()
        clean_p = re.sub(r'[^a-z\s]', '', clean_p).strip()
        clean_p = re.sub(r'\s+', ' ', clean_p)
        if clean_p and len(clean_p) >= 3 and clean_p not in ('up', 'uttar pradesh', 'india', 'delhi ncr', 'haryana'):
            return clean_p
    return ""


def is_city_match(rider_city: Any, trip_city: Any, full_trip_text: str = "", full_partner_text: str = "") -> bool:
    """Robust match between rider city and trip city or address text."""
    r_norm = extract_clean_city(rider_city) or normalize_city_name(rider_city)
    t_norm = extract_clean_city(trip_city) or normalize_city_name(trip_city)
    if not r_norm or not t_norm:
        return True
    if r_norm == t_norm or r_norm in t_norm or t_norm in r_norm:
        return True
    full_text = f"{full_trip_text} {full_partner_text}".lower()
    if r_norm in full_text:
        return True
    p_norm = extract_clean_city(full_partner_text)
    if p_norm and p_norm == r_norm:
        return True
    return False


def normalize_city_name(city: Any) -> str:
    """Normalize city name for matching."""
    if not city:
        return ""
    clean = extract_clean_city(city)
    if clean:
        return clean
    import re
    s = str(city).strip().lower()
    s = s.split(",")[0].split("-")[0].split("/")[0].strip()
    s = re.sub(r'\d+', '', s).strip()
    s = re.sub(r'[^a-z\s]', '', s).strip()
    return re.sub(r'\s+', ' ', s)



def generate_secure_4digit_otp() -> str:
    """Cryptographically random 4-digit OTP (1000-9999)."""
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


def check_geofence(
    rider_lat: Optional[float],
    rider_lng: Optional[float],
    target_lat: Optional[float],
    target_lng: Optional[float],
    max_radius_meters: float = 250.0,
) -> Dict[str, Any]:
    """Validates that rider GPS position is within geofence perimeter (default 250m)."""
    if rider_lat is None or rider_lng is None or target_lat is None or target_lng is None:
        return {"verified": True, "distanceMeters": 0.0, "anomaly": False, "note": "Coordinates missing - bypassed"}

    try:
        r_lat, r_lng = float(rider_lat), float(rider_lng)
        t_lat, t_lng = float(target_lat), float(target_lng)
    except (ValueError, TypeError):
        return {"verified": True, "distanceMeters": 0.0, "anomaly": False, "note": "Invalid coordinates - bypassed"}

    if (r_lat == 0.0 and r_lng == 0.0) and (t_lat != 0.0 or t_lng != 0.0):
        return {
            "verified": False,
            "distanceMeters": 999999.0,
            "anomaly": True,
            "allowedRadiusMeters": max_radius_meters,
            "note": "Zero rider coordinates rejected",
        }
    if t_lat == 0.0 and t_lng == 0.0:
        return {"verified": True, "distanceMeters": 0.0, "anomaly": False, "note": "Target coordinates missing"}

    dist_km = haversine_distance_km(r_lat, r_lng, t_lat, t_lng)
    dist_meters = round(dist_km * 1000, 1)
    is_within = dist_meters <= max_radius_meters

    return {
        "verified": is_within,
        "distanceMeters": dist_meters,
        "anomaly": not is_within,
        "allowedRadiusMeters": max_radius_meters,
    }


class Smart2RideEngine:
    """Unified 2-Ride Auto Assignment & OTP Engine."""

    def __init__(self) -> None:
        self._active_timers: Dict[str, asyncio.Task] = {}
        self._inflight_dispatches: set[str] = set()
        self._ride_locks = LoopScopedKeyedLocks()

    # -------------------------------------------------------------------------
    # 1. RIDE 1 CREATION (Pickup: Customer -> Partner)
    # -------------------------------------------------------------------------
    async def create_ride_1_pickup(self, order_id: Any) -> Optional[Dict[str, Any]]:
        """Triggered automatically when Partner ACCEPTS the order."""
        order = order_id if isinstance(order_id, dict) else await lifecycle.find_order(str(order_id))
        if not order:
            logger.error("Order %s not found for Ride 1 creation", order_id)
            return None

        canonical_id = lifecycle.order_id_of(order)
        if order.get("deliveryFleetMode") == "partner_own_fleet" or order.get("usesOwnRiders") is True:
            logger.info("Skipping Ride 1 dispatch for order %s — store handles pickup with own riders.", canonical_id)
            return None
        current_st = lifecycle.order_status(order)
        if current_st in (lifecycle.PENDING, lifecycle.PLACED, "pending_partner_acceptance"):
            logger.info("Order %s has not been accepted by partner yet (status=%s). Cannot create Ride 1.", canonical_id, current_st)
            return None

        ride_lock = self._ride_locks.get(canonical_id)
        async with ride_lock:
            existing_done = await database.find_one(RIDES_COLLECTION, {"orderId": canonical_id, "rideType": "pickup"})
            if existing_done and existing_done.get("status") != "NO_RIDER_FOUND":
                return existing_done
            return await self._create_ride_1_pickup_internal(canonical_id, order)

    async def _create_ride_1_pickup_internal(self, canonical_id: str, order: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        now = lifecycle.now_iso()

        # Idempotency check: verify Ride 1 does not already exist
        existing_ride = await database.find_one(
            RIDES_COLLECTION,
            {"orderId": canonical_id, "rideType": "pickup"},
        )
        if existing_ride:
            st = str(existing_ride.get("status") or "")
            if existing_ride.get("riderId") or st in ("ACCEPTED", "SEARCHING_RIDER", "OFFER_SENT", "IN_PROGRESS", "COMPLETED"):
                logger.info("Ride 1 (pickup) already active/dispatched (status=%s) for order %s", st, canonical_id)
                return existing_ride
            if st == "NO_RIDER_FOUND" and not existing_ride.get("riderId"):
                logger.info("Re-dispatching existing unassigned Ride 1 (status=%s) for order %s", st, canonical_id)
                await database.collection(RIDES_COLLECTION).update_one(
                    {"_id": existing_ride["_id"]},
                    {"$set": {"status": "SEARCHING_RIDER", "updatedAt": now, "attemptedRiderIds": []}},
                )
                asyncio.create_task(self.dispatch_next_offer(existing_ride["_id"]))
            return existing_ride

        # Extract Pickup (Customer) and Drop (Partner) Coordinates
        addr = order.get("address") or {}
        cust_lat = float(addr.get("latitude") or addr.get("lat") or 0.0)
        cust_lng = float(addr.get("longitude") or addr.get("lng") or 0.0)
        cust_name = (order.get("customer") or {}).get("name") or addr.get("name") or order.get("customerName") or "Customer"
        cust_phone = (order.get("customer") or {}).get("phone") or addr.get("phone") or order.get("customerPhone") or ""
        pickup_addr = addr.get("line") or addr.get("address") or addr.get("formattedAddress") or "Customer Pickup Location"

        partner = order.get("partner") or {}
        partner_id = order.get("partnerId") or order.get("partner_id")
        if partner_id and (not partner.get("address") or not partner.get("city") or not (partner.get("latitude") or partner.get("lat"))):
            db_partner = (
                await database.find_one("partners", {"_id": partner_id})
                or await database.find_one("partners", {"partner_id": partner_id})
                or await database.find_one("partner_profiles", {"_id": partner_id})
                or await database.find_one("partner_profiles", {"partnerId": partner_id})
                or await database.find_one("admin_partners", {"_id": partner_id})
                or await database.find_one("admin_partners", {"partnerId": partner_id})
            )
            if db_partner:
                pr_loc = db_partner.get("location") if isinstance(db_partner.get("location"), dict) else {}
                partner = {
                    "id": str(partner_id),
                    "name": db_partner.get("storeName") or db_partner.get("businessName") or db_partner.get("name") or partner.get("name") or "QuickPress Partner Store",
                    "phone": db_partner.get("phone") or partner.get("phone") or "",
                    "address": db_partner.get("address") or db_partner.get("formattedAddress") or pr_loc.get("address") or partner.get("address") or "Partner Store",
                    "city": db_partner.get("city") or partner.get("city") or "",
                    "latitude": db_partner.get("latitude") or db_partner.get("lat") or pr_loc.get("latitude") or pr_loc.get("lat") or 0.0,
                    "longitude": db_partner.get("longitude") or db_partner.get("lng") or pr_loc.get("longitude") or pr_loc.get("lng") or 0.0,
                }

        partner_city = str((partner or {}).get("city") or "").strip()
        p_lat = float(partner.get("latitude") or partner.get("lat") or 0.0)
        p_lng = float(partner.get("longitude") or partner.get("lng") or 0.0)
        partner_name = partner.get("name") or "QuickPress Partner Store"
        partner_phone = partner.get("phone") or ""
        drop_addr = partner.get("address") or order.get("partnerAddress") or "QuickPress Partner Store"
        if abs(p_lat) < 0.001 and abs(p_lng) < 0.001:
            try:
                from app.core.maps import resolve_store_coordinates
                resolved_p = await resolve_store_coordinates(
                    address=(None if drop_addr in ("Partner Store", "QuickPress Partner Store") else str(drop_addr)),
                    city=partner_city or str(addr.get("city") or order.get("city") or ""),
                )
                if resolved_p:
                    p_lat, p_lng = resolved_p
            except Exception:
                pass

        # Calculate trip distance and dynamic fare using Master Distance Rate Engine
        distance_km = safe_trip_distance_km(cust_lat, cust_lng, p_lat, p_lng, order_doc=order)
        city_raw = str(addr.get("city") or order.get("city") or partner_city or "")
        clean_city = extract_clean_city(city_raw) or extract_clean_city(partner_city) or normalize_city_name(city_raw) or normalize_city_name(partner_city) or ""
        
        from app.services.distance_rate_engine import distance_rate_engine
        rate_cfg = distance_rate_engine.get_config()
        global_single_rider_mode = bool(rate_cfg.get("singleRiderMode", True))

        # 2-Speed Captain Rule:
        # - Express (60m-4h / isExpress=True): Single-Rider Round-Trip Lock (100% unlocks on delivery OTP)
        # - Standard Wash (24-48h / non-express): Split-Leg Pickup Unlock (Leg 1 unlocks on store handover OTP)
        is_express = bool(order.get("isExpress") or (order.get("pickup") or {}).get("express"))
        single_rider_mode = (
            bool(order["singleRiderMode"])
            if order.get("singleRiderMode") is not None
            else bool(global_single_rider_mode and is_express)
        )
        express_fee = float(order.get("expressFee") or 0.0)
        rider_share_pct = float(order.get("expressRiderSharePercent") or 80.0)
        partner_share_pct = float(order.get("expressPartnerSharePercent") or 20.0)
        rider_express_bonus = float(order.get("riderExpressBonus") or (round(express_fee * (rider_share_pct / 100.0), 2) if is_express else 0.0))
        partner_express_bonus = float(order.get("partnerExpressBonus") or (round(express_fee * (partner_share_pct / 100.0), 2) if is_express else 0.0))

        fare_calc = distance_rate_engine.calculate_round_trip_fare(
            distance_km=distance_km,
            is_rain=bool(order.get("isRain")),
            is_express=False,
            city=clean_city.title(),
        )
        round_trip_total = round(float(fare_calc.totalFare) + rider_express_bonus, 2)
        opt_pk_pct = float(rate_cfg.get("optOutPickupSharePercent", 40.0))
        pickup_share = round(round_trip_total * (opt_pk_pct / 100.0), 2)
        delivery_share = round(round_trip_total - pickup_share, 2)
        if single_rider_mode:
            base_pickup_earning = int(round(float(fare_calc.totalFare)))
            pickup_earning = round_trip_total
        else:
            base_pickup_earning = max(20, int(round(pickup_share)))
            pickup_earning = pickup_share

        # Preserve existing order pickup OTP if already generated
        existing_pickup = (order.get("otp") or {}).get("pickup")
        if isinstance(existing_pickup, dict) and existing_pickup.get("code"):
            p_code = str(existing_pickup["code"])
            pickup_otp = dict(existing_pickup)
        elif isinstance(existing_pickup, dict):
            p_code = str(order.get("pickupOtp") or generate_secure_4digit_otp())
            pickup_otp = dict(existing_pickup)
            pickup_otp.setdefault("code", p_code)
        elif existing_pickup:
            p_code = str(existing_pickup)
            pickup_otp = create_otp_record(code=p_code)
        else:
            p_code = str(order.get("pickupOtp") or generate_secure_4digit_otp())
            pickup_otp = create_otp_record(code=p_code)

        existing_handover = (order.get("otp") or {}).get("handover")
        if isinstance(existing_handover, dict) and existing_handover.get("code"):
            h_code = str(existing_handover["code"])
            handover_otp = dict(existing_handover)
        elif existing_handover:
            h_code = str(existing_handover)
            handover_otp = create_otp_record(code=h_code)
        else:
            h_code = generate_secure_4digit_otp()
            while h_code == p_code:
                h_code = generate_secure_4digit_otp()
            handover_otp = create_otp_record(code=h_code)

        ride_doc = {
            "_id": f"ride-pk-{canonical_id}",
            "rideId": f"ride-pk-{canonical_id}",
            "orderId": canonical_id,
            "orderCode": order.get("code", canonical_id),
            "rideType": "pickup",
            "status": "SEARCHING_RIDER",
            "city": clean_city.title(),
            "pickupCity": clean_city.title(),
            "dropCity": clean_city.title(),
            "createdAt": now,
            "updatedAt": now,
            "isExpress": is_express,
            "expressFee": express_fee,
            "riderExpressBonus": rider_express_bonus,
            "partnerExpressBonus": partner_express_bonus,
            "expressRiderSharePercent": rider_share_pct,
            "expressPartnerSharePercent": partner_share_pct,
            "pickupLocation": {
                "address": pickup_addr,
                "latitude": cust_lat,
                "longitude": cust_lng,
                "contactName": cust_name,
                "contactPhone": cust_phone,
            },
            "dropLocation": {
                "address": drop_addr,
                "latitude": p_lat,
                "longitude": p_lng,
                "contactName": partner_name,
                "contactPhone": partner_phone,
            },
            "distanceKm": distance_km,
            "singleRiderMode": single_rider_mode,
            "payoutMode": "ON_ROUND_TRIP_COMPLETION" if single_rider_mode else "PER_LEG",
            "payoutStatus": "PENDING_DELIVERY" if single_rider_mode else "PENDING",
            "roundTripTotalFare": round_trip_total,
            "pickupLegPayout": pickup_share,
            "deliveryLegPayout": delivery_share,
            "estimatedEarning": pickup_earning,
            "fare": pickup_earning,
            "baseFare": base_pickup_earning,
            "fareBreakdown": fare_calc.to_dict(),
            "amount": float((order.get("pricing") or {}).get("finalTotal") or (order.get("totals") or {}).get("grandTotal") or order.get("total_amount") or order.get("totalAmount") or order.get("amount") or 0),
            "totalAmount": float((order.get("pricing") or {}).get("finalTotal") or (order.get("totals") or {}).get("grandTotal") or order.get("total_amount") or order.get("totalAmount") or order.get("amount") or 0),
            "payableAmount": float((order.get("pricing") or {}).get("finalTotal") or (order.get("totals") or {}).get("grandTotal") or order.get("total_amount") or order.get("totalAmount") or order.get("amount") or 0),
            "paymentMode": (order.get("payment") or {}).get("mode") or order.get("paymentMode") or "cod",
            "bagTag": order.get("bagTag") or "",
            "otp": {
                "pickup": pickup_otp,
                "handover": handover_otp,
            },
            "currentRadiusStage": 0,
            "riderId": None,
            "riderAcceptDeadline": (datetime.now(timezone.utc) + timedelta(seconds=lifecycle.RIDER_ACCEPT_SLA_SECONDS)).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
            "riderSlaSeconds": lifecycle.RIDER_ACCEPT_SLA_SECONDS,
            "attemptedRiderIds": [],
            "assignmentHistory": [],
        }

        await database.collection(RIDES_COLLECTION).update_one(
            {"_id": ride_doc["_id"]},
            {"$set": {k: v for k, v in ride_doc.items() if k != "_id"}},
            upsert=True,
        )

        # Update canonical order status (protect against race condition if rider already accepted)
        now_order = await lifecycle.find_order(canonical_id)
        current_status_now = lifecycle.order_status(now_order)
        # Preserve verified pickup OTP if rider has already verified it in concurrent thread
        now_otp = (now_order.get("otp") or {}) if isinstance(now_order, dict) else {}
        now_pickup = now_otp.get("pickup")
        if isinstance(now_pickup, dict) and now_pickup.get("verified"):
            pickup_otp = now_pickup

        order_set_fields: Dict[str, Any] = {
            "ride1Id": ride_doc["_id"],
            "updatedAt": now,
            "riderDispatchStartedAt": now,
            "riderAcceptDeadline": ride_doc["riderAcceptDeadline"],
            "riderSlaSeconds": lifecycle.RIDER_ACCEPT_SLA_SECONDS,
            "pickupOtp": str(pickup_otp.get("code") if isinstance(pickup_otp, dict) else pickup_otp),
            "otp.pickup": pickup_otp,
            "otp.handover": handover_otp,
            "singleRiderMode": single_rider_mode,
            "payoutMode": "ON_ROUND_TRIP_COMPLETION" if single_rider_mode else "PER_LEG",
            "riderPayoutStatus": "PENDING_DELIVERY" if single_rider_mode else "PENDING",
            "roundTripTotalFare": round_trip_total,
            "pickupLegPayout": pickup_share,
            "deliveryLegPayout": delivery_share,
        }
        if current_status_now not in (
            lifecycle.PICKUP_RIDER_ACCEPTED,
            lifecycle.RIDER_ACCEPTED,
            lifecycle.PICKUP_RIDER_ASSIGNED,
            lifecycle.RIDER_ASSIGNED,
            lifecycle.PICKED_UP,
            lifecycle.AT_PARTNER,
            lifecycle.PROCESSING,
            lifecycle.READY,
            lifecycle.READY_FOR_DELIVERY,
            lifecycle.OUT_FOR_DELIVERY,
            lifecycle.DELIVERED,
            lifecycle.COMPLETED,
        ):
            order_set_fields["status"] = lifecycle.RIDER_SEARCHING

        await database.collection(ORDERS_COLLECTION).update_one(
            {"_id": canonical_id},
            {"$set": order_set_fields},
        )

        # Broadcast event to rooms
        await broadcast_order_event(
            EVENT_ORDER_RIDER_SEARCHING,
            order,
            extra_data={"rideType": "pickup", "rideId": ride_doc["_id"]},
        )

        # Start instant broadcast auto-dispatch to online Captains
        try:
            await self.dispatch_next_offer(ride_doc["_id"])
        except Exception as e:
            logger.error("Immediate dispatch failed, retrying in background: %s", e)
            asyncio.create_task(self.dispatch_next_offer(ride_doc["_id"]))
        updated_ride = await database.find_one(RIDES_COLLECTION, {"_id": ride_doc["_id"]})
        return updated_ride or ride_doc

    # -------------------------------------------------------------------------
    # 2. RIDE 2 CREATION (Delivery: Partner -> Customer)
    # -------------------------------------------------------------------------
    async def create_ride_2_delivery(self, order_id: str) -> Optional[Dict[str, Any]]:
        """Triggered automatically when Partner marks order READY FOR DELIVERY."""
        order = await lifecycle.find_order(order_id)
        if not order:
            logger.error("Order %s not found for Ride 2 creation", order_id)
            return None

        canonical_id = lifecycle.order_id_of(order)
        if order.get("deliveryFleetMode") == "partner_own_fleet" or order.get("usesOwnRiders") is True:
            logger.info("Skipping Ride 2 dispatch for order %s — store handles delivery with own riders.", canonical_id)
            return None
        now = lifecycle.now_iso()

        # Never step back an order already past dispatch verification / out for delivery / delivered
        current_order_status = lifecycle.order_status(order)
        if lifecycle.status_forward_rank(current_order_status) >= lifecycle.status_forward_rank(lifecycle.OUT_FOR_DELIVERY):
            logger.info(
                "Skipping create_ride_2_delivery for order %s — already at downstream status '%s'",
                canonical_id,
                current_order_status,
            )
            existing_ride = await database.find_one(
                RIDES_COLLECTION,
                {"orderId": canonical_id, "rideType": "delivery"},
            )
            return existing_ride

        # Idempotency check: verify Ride 2 does not already exist
        existing_ride = await database.find_one(
            RIDES_COLLECTION,
            {"orderId": canonical_id, "rideType": "delivery"},
        )
        if existing_ride:
            if existing_ride.get("status") in ("OUT_FOR_DELIVERY", "COMPLETED", "PICKED_UP"):
                return existing_ride
            if existing_ride.get("status") in ("NO_RIDER_FOUND", "SEARCHING_RIDER") and not existing_ride.get("riderId"):
                logger.info("Re-dispatching existing unassigned Ride 2 (status=%s) for order %s", existing_ride.get("status"), canonical_id)
                await database.collection(RIDES_COLLECTION).update_one(
                    {"_id": existing_ride["_id"]},
                    {"$set": {"status": "SEARCHING_RIDER", "updatedAt": now, "attemptedRiderIds": []}},
                )
                asyncio.create_task(self.dispatch_next_offer(existing_ride["_id"]))
            else:
                logger.info("Ride 2 (delivery) already exists for order %s", canonical_id)
            return existing_ride

        # Pickup location for Ride 2 is PARTNER STORE
        # Drop location for Ride 2 is CUSTOMER ADDRESS
        raw_addr = order.get("address")
        addr = raw_addr if isinstance(raw_addr, dict) else {}
        cust_lat = float(addr.get("latitude") or addr.get("lat") or 0.0)
        cust_lng = float(addr.get("longitude") or addr.get("lng") or 0.0)
        cust_name = (order.get("customer") or {}).get("name") or addr.get("name") or order.get("customerName") or "Customer"
        cust_phone = (order.get("customer") or {}).get("phone") or addr.get("phone") or order.get("customerPhone") or ""
        drop_addr = (
            addr.get("line")
            or addr.get("address")
            or addr.get("formattedAddress")
            or (raw_addr if isinstance(raw_addr, str) and raw_addr.strip() else None)
            or order.get("deliveryAddress")
            or "Customer Delivery Location"
        )

        partner = order.get("partner") or {}
        partner_id = order.get("partnerId") or order.get("partner_id")
        if partner_id and (not partner.get("address") or not partner.get("city") or not (partner.get("latitude") or partner.get("lat"))):
            db_partner = (
                await database.find_one("partners", {"_id": partner_id})
                or await database.find_one("partners", {"partner_id": partner_id})
                or await database.find_one("partner_profiles", {"_id": partner_id})
                or await database.find_one("partner_profiles", {"partnerId": partner_id})
                or await database.find_one("admin_partners", {"_id": partner_id})
                or await database.find_one("admin_partners", {"partnerId": partner_id})
            )
            if db_partner:
                pr_loc = db_partner.get("location") if isinstance(db_partner.get("location"), dict) else {}
                partner = {
                    "id": str(partner_id),
                    "name": db_partner.get("storeName") or db_partner.get("businessName") or db_partner.get("name") or partner.get("name") or "QuickPress Partner Store",
                    "phone": db_partner.get("phone") or partner.get("phone") or "",
                    "address": db_partner.get("address") or db_partner.get("formattedAddress") or pr_loc.get("address") or partner.get("address") or "Partner Store",
                    "city": db_partner.get("city") or partner.get("city") or "",
                    "latitude": db_partner.get("latitude") or db_partner.get("lat") or pr_loc.get("latitude") or pr_loc.get("lat") or 0.0,
                    "longitude": db_partner.get("longitude") or db_partner.get("lng") or pr_loc.get("longitude") or pr_loc.get("lng") or 0.0,
                }

        partner_city = str((partner or {}).get("city") or "").strip()
        p_lat = float(partner.get("latitude") or partner.get("lat") or 0.0)
        p_lng = float(partner.get("longitude") or partner.get("lng") or 0.0)
        partner_name = partner.get("name") or "QuickPress Partner Store"
        partner_phone = partner.get("phone") or ""
        pickup_addr = partner.get("address") or order.get("partnerAddress") or "QuickPress Partner Store"
        if abs(p_lat) < 0.001 and abs(p_lng) < 0.001:
            try:
                from app.core.maps import resolve_store_coordinates
                resolved_p = await resolve_store_coordinates(
                    address=(None if pickup_addr in ("Partner Store", "QuickPress Partner Store") else str(pickup_addr)),
                    city=partner_city or str(addr.get("city") or order.get("city") or ""),
                )
                if resolved_p:
                    p_lat, p_lng = resolved_p
            except Exception:
                pass

        distance_km = safe_trip_distance_km(p_lat, p_lng, cust_lat, cust_lng, order_doc=order)
        city_raw = str(addr.get("city") or order.get("city") or partner_city or "")
        clean_city = extract_clean_city(city_raw) or extract_clean_city(partner_city) or normalize_city_name(city_raw) or normalize_city_name(partner_city) or ""
        
        from app.services.distance_rate_engine import distance_rate_engine
        rate_cfg = distance_rate_engine.get_config()
        single_rider_mode = bool(order.get("singleRiderMode") if order.get("singleRiderMode") is not None else rate_cfg.get("singleRiderMode", True))
        if single_rider_mode:
            fare_calc = distance_rate_engine.calculate_round_trip_fare(
                distance_km=distance_km,
                is_rain=bool(order.get("isRain")),
                is_express=False,
                city=clean_city.title(),
            )
            rider_express_bonus = float(order.get("riderExpressBonus") or 0.0)
            round_trip_total = float(order.get("roundTripTotalFare") or round(float(fare_calc.totalFare) + rider_express_bonus, 2))
            opt_pk_pct = float(rate_cfg.get("optOutPickupSharePercent", 40.0))
            pickup_share = float(order.get("pickupLegPayout") or round(round_trip_total * (opt_pk_pct / 100.0), 2))
            delivery_share = round(max(round_trip_total - pickup_share, 30.0), 2)
            delivery_earning = round_trip_total
        else:
            fare_calc = distance_rate_engine.calculate_trip_fare(
                distance_km=distance_km,
                is_rain=bool(order.get("isRain")),
                is_express=bool(order.get("isExpress")),
                city=clean_city.title(),
            )
            delivery_earning = max(30, int(round(fare_calc.totalFare)))
            round_trip_total = delivery_earning * 2.0
            pickup_share = delivery_earning
            delivery_share = delivery_earning

        # Preserve existing dispatch and delivery OTPs if already generated
        existing_dispatch = (order.get("otp") or {}).get("dispatch")
        if isinstance(existing_dispatch, dict) and existing_dispatch.get("code"):
            d_code = str(existing_dispatch["code"])
            dispatch_otp = dict(existing_dispatch)
        elif existing_dispatch:
            d_code = str(existing_dispatch)
            dispatch_otp = create_otp_record(code=d_code)
        else:
            d_code = str(order.get("dispatchOtp") or generate_secure_4digit_otp())
            dispatch_otp = create_otp_record(code=d_code)

        existing_delivery = (order.get("otp") or {}).get("delivery")
        if isinstance(existing_delivery, dict) and existing_delivery.get("code"):
            del_code = str(existing_delivery["code"])
            delivery_otp = dict(existing_delivery)
        elif existing_delivery:
            del_code = str(existing_delivery)
            delivery_otp = create_otp_record(code=del_code)
        else:
            del_code = str(order.get("deliveryOtp") or generate_secure_4digit_otp())
            while del_code == d_code:
                del_code = generate_secure_4digit_otp()
            delivery_otp = create_otp_record(code=del_code)

        # Check if original pickup rider opted out or is unable to deliver
        has_opted_out = bool(
            order.get("riderDeliveryOptOut")
            or order.get("reassignmentRequired")
            or (order.get("reassignment") and order.get("reassignment", {}).get("requested"))
        )

        ride_1 = await database.find_one(
            RIDES_COLLECTION,
            {"orderId": canonical_id, "rideType": "pickup"},
        )
        orig_rider_id = (ride_1.get("riderId") if ride_1 else None) or (order.get("reassignment") or {}).get("originalRiderId") or order.get("originalRiderId")

        extra_bonus_percent = 0
        extra_bonus_amount = 0.0
        is_reassigned = False

        orig_rider_profile: Dict[str, Any] = {}
        if orig_rider_id:
            orig_rider_profile = (
                await database.find_one(RIDERS_COLLECTION, {"$or": [{"_id": orig_rider_id}, {"riderId": orig_rider_id}, {"id": orig_rider_id}]})
                or await database.find_one("riders", {"$or": [{"_id": orig_rider_id}, {"riderId": orig_rider_id}, {"id": orig_rider_id}]})
                or {}
            )

        if has_opted_out or not orig_rider_id:
            preferred_rider_id = None
            attempted_rider_ids = [str(orig_rider_id)] if orig_rider_id else []
            if single_rider_mode:
                # Single-rider fixed pool split: Captain 2 gets max(60% share, ₹30.0 floor) so return leg is always accepted quickly
                extra_bonus_percent = 0
                extra_bonus_amount = 0.0
                delivery_earning = round(max(float(delivery_share or 0.0), 30.0), 2)
            else:
                extra_bonus_percent = 20
                extra_bonus_amount = round(delivery_earning * 0.20, 2)
                delivery_earning = round(delivery_earning + extra_bonus_amount, 2)
            is_reassigned = True
            ride_status = "SEARCHING_RIDER"
            assigned_rider_id = None
            assigned_rider_obj = None
        else:
            # Single Continuous Ride Flow: Captain 1 retains trip continuously from pickup to doorstep!
            preferred_rider_id = str(orig_rider_id)
            attempted_rider_ids = [str(orig_rider_id)]
            is_reassigned = False
            ride_status = "ACCEPTED"
            assigned_rider_id = str(orig_rider_id)
            assigned_rider_obj = {
                "id": str(orig_rider_id),
                "name": orig_rider_profile.get("fullName") or orig_rider_profile.get("name") or "Captain",
                "phone": orig_rider_profile.get("phone") or "",
                "vehicleNumber": orig_rider_profile.get("vehicleNumber") or "",
                "status": "accepted",
            }

        ride_doc = {
            "_id": f"ride-dl-{canonical_id}",
            "rideId": f"ride-dl-{canonical_id}",
            "orderId": canonical_id,
            "orderCode": order.get("code", canonical_id),
            "rideType": "delivery",
            "status": ride_status,
            "city": clean_city.title(),
            "pickupCity": clean_city.title(),
            "dropCity": clean_city.title(),
            "createdAt": now,
            "updatedAt": now,
            "pickupLocation": {
                "address": pickup_addr,
                "latitude": p_lat,
                "longitude": p_lng,
                "contactName": partner_name,
                "contactPhone": partner_phone,
            },
            "dropLocation": {
                "address": drop_addr,
                "latitude": cust_lat,
                "longitude": cust_lng,
                "contactName": cust_name,
                "contactPhone": cust_phone,
            },
            "distanceKm": distance_km,
            "singleRiderMode": single_rider_mode,
            "payoutMode": "ON_ROUND_TRIP_COMPLETION" if single_rider_mode else "PER_LEG",
            "roundTripTotalFare": round_trip_total,
            "pickupLegPayout": pickup_share,
            "deliveryLegPayout": delivery_share,
            "estimatedEarning": delivery_earning,
            "fare": delivery_earning,
            "baseFare": delivery_share if is_reassigned else delivery_earning,
            "fareBreakdown": fare_calc.to_dict(),
            "amount": float((order.get("pricing") or {}).get("finalTotal") or (order.get("totals") or {}).get("grandTotal") or order.get("total_amount") or order.get("totalAmount") or order.get("amount") or 0),
            "totalAmount": float((order.get("pricing") or {}).get("finalTotal") or (order.get("totals") or {}).get("grandTotal") or order.get("total_amount") or order.get("totalAmount") or order.get("amount") or 0),
            "payableAmount": float((order.get("pricing") or {}).get("finalTotal") or (order.get("totals") or {}).get("grandTotal") or order.get("total_amount") or order.get("totalAmount") or order.get("amount") or 0),
            "paymentMode": (order.get("payment") or {}).get("mode") or order.get("paymentMode") or "cod",
            "bagTag": order.get("bagTag") or "",
            "isReassigned": is_reassigned,
            "isReassignedBonus": has_opted_out,
            "extraBonusPercent": extra_bonus_percent,
            "extraBonusAmount": extra_bonus_amount,
            "otp": {
                "dispatch": dispatch_otp,
                "delivery": delivery_otp,
            },
            "preferredRiderId": preferred_rider_id,
            "currentRadiusStage": 0,
            "riderId": assigned_rider_id,
            "rider": assigned_rider_obj,
            "attemptedRiderIds": attempted_rider_ids,
            "assignmentHistory": (
                [{
                    "riderId": str(orig_rider_id),
                    "action": "continuous_ride_retained",
                    "timestamp": now,
                }]
                if not has_opted_out and orig_rider_id
                else []
            ),
        }

        await database.collection(RIDES_COLLECTION).update_one(
            {"_id": ride_doc["_id"]},
            {"$set": {k: v for k, v in ride_doc.items() if k != "_id"}},
            upsert=True,
        )

        # Update canonical order status (protect verified OTPs from being overwritten)
        now_order_2 = await lifecycle.find_order(canonical_id)
        now_otp_2 = (now_order_2.get("otp") or {}) if isinstance(now_order_2, dict) else {}
        if isinstance(now_otp_2.get("dispatch"), dict) and now_otp_2["dispatch"].get("verified"):
            dispatch_otp = now_otp_2["dispatch"]
        if isinstance(now_otp_2.get("delivery"), dict) and now_otp_2["delivery"].get("verified"):
            delivery_otp = now_otp_2["delivery"]

        now_dt = datetime.now(timezone.utc)
        delivery_sla_seconds = 900  # 15 minutes realistic store return & dispatch OTP window
        try:
            g_cfg = await database.find_one("admin_settings", {"_id": "global_settings"})
            if isinstance(g_cfg, dict) and isinstance(g_cfg.get("dispatch"), dict):
                cfg_sec = g_cfg["dispatch"].get("deliveryStoreReturnSlaSeconds")
                if cfg_sec is not None:
                    delivery_sla_seconds = max(300, int(cfg_sec))
        except Exception:
            delivery_sla_seconds = 900

        fresh_status = lifecycle.order_status(now_order_2) if isinstance(now_order_2, dict) else lifecycle.order_status(order)
        order_update: Dict[str, Any] = {
            "ride2Id": ride_doc["_id"],
            "updatedAt": now,
            "dispatchOtp": str(dispatch_otp.get("code") if isinstance(dispatch_otp, dict) else dispatch_otp),
            "deliveryOtp": str(delivery_otp.get("code") if isinstance(delivery_otp, dict) else delivery_otp),
            "otp.dispatch": dispatch_otp,
            "otp.delivery": delivery_otp,
        }
        if lifecycle.status_forward_rank(fresh_status) < lifecycle.status_forward_rank(lifecycle.READY_FOR_DELIVERY):
            order_update["status"] = lifecycle.READY_FOR_DELIVERY
        if not has_opted_out and orig_rider_id:
            order_update["assignedRiderId"] = str(orig_rider_id)
            order_update["deliveryRiderId"] = str(orig_rider_id)
            order_update["riderId"] = str(orig_rider_id)
            order_update["rider"] = assigned_rider_obj
            order_update["deliveryRider"] = assigned_rider_obj
            order_update["deliveryAcceptDeadline"] = (now_dt + timedelta(seconds=delivery_sla_seconds)).replace(microsecond=0).isoformat().replace("+00:00", "Z")
            order_update["deliverySlaSeconds"] = delivery_sla_seconds

        await database.collection(ORDERS_COLLECTION).update_one(
            {"_id": canonical_id},
            {"$set": order_update},
        )

        dispatch_otp_code = str(dispatch_otp.get("code") if isinstance(dispatch_otp, dict) else dispatch_otp or "")
        is_continuous = bool(not has_opted_out and orig_rider_id)

        ready_extra: Dict[str, Any] = {
            "status": "ready_for_delivery",
            "rideType": "delivery",
            "rideId": ride_doc["_id"],
            "assignedRiderId": assigned_rider_id,
            "autoAssignedRiderId": assigned_rider_id,
            "continuousRide": is_continuous,
            "deliverySlaSeconds": delivery_sla_seconds if is_continuous else 0,
            "orderCode": str(order.get("code") or order.get("orderCode") or canonical_id[:8]),
            "partnerName": partner_name or "QuickPress Partner Store",
            "partnerAddress": pickup_addr or "",
            "customerName": cust_name or "Customer",
            "pickupAddress": pickup_addr or "",
            "dropAddress": drop_addr or "",
            "fare": delivery_earning,
            "estimatedEarning": delivery_earning,
            "roundTripTotalFare": float(ride_doc.get("roundTripTotalFare") or delivery_earning),
            "singleRiderMode": bool(ride_doc.get("singleRiderMode", True)),
            "dispatchOtpPending": True,
        }

        await broadcast_order_event(
            EVENT_ORDER_READY,
            order,
            extra_data=ready_extra,
        )

        # Send secret dispatchOtp ONLY to Partner rooms so Rider/Customer cannot sniff it
        try:
            if partner_id and dispatch_otp_code:
                from app.services.socket_service import _get_partner_room_variants
                for pr in _get_partner_room_variants(str(partner_id)):
                    await sio.emit(
                        "order.ready",
                        {
                            "orderId": str(canonical_id),
                            "id": str(canonical_id),
                            "status": "ready_for_delivery",
                            "dispatchOtp": dispatch_otp_code,
                            "readyAt": now,
                        },
                        room=pr,
                    )
        except Exception:
            pass

        if is_continuous:
            # Start realistic Store Return & Acceptance SLA timer (default 900s = 15 min)
            self._schedule_delivery_store_sla_timer(canonical_id, str(orig_rider_id), seconds=delivery_sla_seconds)

            # Ring Captain-1 loudly via FCM push even if app is backgrounded/locked (NO secret code leaked)
            try:
                from app.core.fcm import send_fcm_push
                asyncio.create_task(
                    send_fcm_push(
                        [str(orig_rider_id)],
                        title="Clothes Ready for Delivery!",
                        body=f"Order #{order.get('code') or canonical_id[:8]} packed at {partner_name or 'Partner Store'}. Reach store and enter the 4-digit Dispatch Code shared by Partner.",
                        data={
                            "type": "order.ready_for_delivery",
                            "kind": "order-ready-dispatch",
                            "channel_id": "quickpress_urgent_dispatch_v2",
                            "ring_bell": "true",
                            "wake_screen": "true",
                            "orderId": str(canonical_id),
                            "rideId": str(ride_doc["_id"]),
                            "orderCode": str(order.get("code") or order.get("orderCode") or canonical_id[:8]),
                            "dispatchOtpPending": "true",
                            "amount": str(int(round(delivery_earning))),
                            "customerName": str(partner_name or "Partner Store"),
                            "pickupAddress": str(pickup_addr or "Partner Store"),
                            "role": "rider",
                        },
                        role="rider",
                    )
                )
            except Exception:
                pass

            # Send in-app notification to the original Captain (NO secret code leaked)
            try:
                from app.db.rider_repositories import rider_notification_repository
                await rider_notification_repository.create(
                    rider_id=str(orig_rider_id),
                    title="📦 Order Packed & Ready for Delivery!",
                    message=f"Order #{order.get('code') or canonical_id[:8]} packed by store. Collect at store & enter Partner's 4-digit Dispatch Code within {max(1, delivery_sla_seconds // 60)} minutes to start delivery.",
                    kind="order_ready",
                )
            except Exception:
                pass
            logger.info("Single Continuous Ride retained for Captain %s on order %s with %ds store SLA timer", orig_rider_id, canonical_id, delivery_sla_seconds)
        else:
            # Start sequential auto-dispatch for Captain 2 with +20% bonus
            asyncio.create_task(self.dispatch_next_offer(ride_doc["_id"]))

        return ride_doc

    def _schedule_delivery_store_sla_timer(self, order_id: str, rider_id: str, seconds: int = 900) -> None:
        """Starts realistic store return SLA timer (default 900s = 15 min) for continuous rider.
        Never yanks trip if Dispatch OTP is already verified or Captain has already arrived at store.
        """
        async def _timer():
            try:
                await asyncio.sleep(seconds)
                order = await lifecycle.find_order(order_id)
                if not order:
                    return
                current_st = lifecycle.order_status(order)
                if current_st in (
                    lifecycle.READY_FOR_DELIVERY,
                    lifecycle.READY,
                    lifecycle.DELIVERY_RIDER_ASSIGNED,
                    lifecycle.DELIVERY_RIDER_ACCEPTED,
                    lifecycle.DISPATCH_OTP_PENDING,
                    "dispatch_otp_pending",
                ):
                    if order.get("dispatchOtpVerified") or order.get("riderArrivedAtStore"):
                        logger.info(
                            "Skipping auto-reassignment on order %s — captain %s already at store or dispatch verified",
                            order_id, rider_id,
                        )
                        return
                    if not order.get("dispatchOtpVerified"):
                        logger.warning(
                            "⏱️ [DELIVERY SLA BREACH] Rider %s failed to report to store within %ds for order %s. Auto-reassigning Rider 2!",
                            rider_id, seconds, order_id
                        )
                        await self.handle_store_arrival_timeout(order_id, rider_id)
            except asyncio.CancelledError:
                pass
            except Exception as e:
                logger.error("Error in delivery store SLA timer for order %s: %s", order_id, e)

        timer_key = f"store_sla_{order_id}"
        if timer_key in self._active_timers:
            self._active_timers[timer_key].cancel()
        self._active_timers[timer_key] = asyncio.create_task(_timer())

    async def handle_store_arrival_timeout(self, order_id: str, rider_id: str) -> Dict[str, Any]:
        """Triggered when Rider 1 fails to report to the partner store within 2 minutes (120s).
        Enforces:
        - 20% deduction applied ONLY to the delivery leg fare.
        - Diverts 20% to reassignment_pool.
        - Immediately auto-assigns Rider 2 without waiting for admin.
        - Rider 1's Pickup leg payout is 100% safe.
        """
        order = await lifecycle.find_order(order_id)
        if not order:
            return {"ok": False, "error": "Order not found"}

        canonical_id = lifecycle.order_id_of(order)
        if order.get("deliveryFleetMode") == "partner_own_fleet" or order.get("usesOwnRiders") is True:
            logger.info("Skipping Ride 2 dispatch for order %s — store handles delivery with own riders.", canonical_id)
            return None
        now = lifecycle.now_iso()

        # Query delivery ride document for delivery fare
        ride_2 = await database.find_one(RIDES_COLLECTION, {"orderId": canonical_id, "rideType": "delivery"})
        base_delivery = float((ride_2 or {}).get("estimatedEarning") or (ride_2 or {}).get("fare") or 35.0)

        # 20% deduction from delivery earning
        deduction_20 = round(base_delivery * 0.20, 2)
        rider_1_delivery_net = round(base_delivery - deduction_20, 2)

        # Record Rider 1 deduction in rider_earnings_ledger
        await rider_earnings_ledger.record_entry(
            order_id=canonical_id,
            rider_id=rider_id,
            trip_type="DELIVERY",
            base_earning=base_delivery,
            deduction=deduction_20,
            deduction_percentage=20.0,
            transfer_amount=0.0,
            final_earning=rider_1_delivery_net,
            reason="Store arrival SLA (2 mins) breached — 20% diverted to reassignment pool",
            status="DEDUCTED",
            metadata={"slaSeconds": 120, "at": now},
        )

        # Update order with failure state and reassignment pool
        await database.collection(ORDERS_COLLECTION).update_one(
            {"_id": canonical_id},
            {
                "$set": {
                    "status": lifecycle.DELIVERY_FAILED,
                    "deliveryFailedReason": "Store arrival SLA (2 mins) breached",
                    "reassignmentPool": deduction_20,
                    "reassignmentRequired": True,
                    "riderDeliveryOptOut": True,
                    "originalRiderId": rider_id,
                    "assignedRiderId": None,
                    "deliveryRiderId": None,
                    "updatedAt": now,
                }
            },
        )

        await lifecycle.record_event(
            order,
            "DELIVERY_FAILED",
            actor_id=rider_id,
            actor_role="system",
            metadata={"reason": "Store arrival SLA (2 mins) breached", "reassignmentPool": deduction_20},
            at=now,
        )

        # Notify via Socket.IO
        await broadcast_order_event(
            "order.delivery_failed",
            order,
            extra_data={
                "reason": "Store arrival SLA (2 mins) breached",
                "reassignmentPool": deduction_20,
                "autoReassigning": True,
            },
        )

        # Now immediately trigger Rider 2 auto-assignment
        logger.info("Auto-reassigning delivery rider (Rider 2) for order %s...", canonical_id)
        await database.collection(ORDERS_COLLECTION).update_one(
            {"_id": canonical_id},
            {"$set": {"status": lifecycle.DELIVERY_RIDER_REASSIGNING, "updatedAt": now}},
        )

        # Re-dispatch Ride 2 with reassignment bonus
        asyncio.create_task(self.reassign_delivery_to_rider_2(canonical_id, bonus_amount=deduction_20))
        try:
            from app.core.email_service import send_admin_sla_breach_alert_email, send_dispatch_escalation_alert_email
            order_code_s = str(order.get("code") or order.get("orderCode") or canonical_id[:8])
            cust_obj = order.get("customer") if isinstance(order.get("customer"), dict) else {}
            asyncio.create_task(
                send_admin_sla_breach_alert_email(
                    order_id=canonical_id,
                    order_code=order_code_s,
                    breach_type="Rider Return SLA (2m)",
                    elapsed_seconds=120,
                    customer_info=cust_obj,
                )
            )
            asyncio.create_task(
                send_dispatch_escalation_alert_email(
                    order_id=canonical_id,
                    order_code=order_code_s,
                    stage="Delivery Leg Reassignment",
                    reason=f"Captain {rider_id} missed 2-min store pickup SLA; auto-reassigning Rider 2.",
                    partner_name=str((order.get("partner") or {}).get("name") or ""),
                    customer_phone=str(cust_obj.get("phone") or ""),
                )
            )
        except Exception:
            pass
        return {"ok": True, "reassignmentPool": deduction_20}

    async def reassign_delivery_to_rider_2(self, order_id: str, bonus_amount: float = 0.0) -> Optional[Dict[str, Any]]:
        """Automatically finds and dispatches Rider 2 for the delivery leg."""
        order = await lifecycle.find_order(order_id)
        if not order:
            return None

        canonical_id = lifecycle.order_id_of(order)
        if order.get("deliveryFleetMode") == "partner_own_fleet" or order.get("usesOwnRiders") is True:
            logger.info("Skipping Ride 2 dispatch for order %s — store handles delivery with own riders.", canonical_id)
            return None
        now = lifecycle.now_iso()

        # Update ride_2 in rides collection
        ride_2 = await database.find_one(RIDES_COLLECTION, {"orderId": canonical_id, "rideType": "delivery"})
        if not ride_2:
            return None

        orig_fare = float(ride_2.get("fare") or ride_2.get("estimatedEarning") or 35.0)
        pool = float(bonus_amount or order.get("reassignmentPool") or round(orig_fare * 0.20, 2))
        rider_2_fare = round(orig_fare + pool, 2)

        # Generate fresh Dispatch OTP for store handoff
        new_disp_code = generate_secure_4digit_otp()
        disp_rec = create_otp_record(new_disp_code)

        orig_rider_id = order.get("originalRiderId") or ride_2.get("riderId")
        attempted = [str(orig_rider_id)] if orig_rider_id else []

        await database.collection(RIDES_COLLECTION).update_one(
            {"_id": ride_2["_id"]},
            {
                "$set": {
                    "status": "SEARCHING_RIDER",
                    "baseFare": orig_fare,
                    "fare": rider_2_fare,
                    "estimatedEarning": rider_2_fare,
                    "isReassigned": True,
                    "isReassignedBonus": True,
                    "extraBonusAmount": pool,
                    "extraBonusPercent": 20,
                    "preferredRiderId": None,
                    "riderId": None,
                    "rider": None,
                    "offeredRiderId": None,
                    "attemptedRiderIds": attempted,
                    "otp.dispatch": disp_rec,
                    "updatedAt": now,
                }
            },
        )

        await database.collection(ORDERS_COLLECTION).update_one(
            {"_id": canonical_id},
            {
                "$set": {
                    "status": lifecycle.DELIVERY_RIDER_REASSIGNING,
                    "dispatchOtp": new_disp_code,
                    "otp.dispatch": disp_rec,
                    "reassignmentPool": pool,
                    "assignedRiderId": None,
                    "deliveryRiderId": None,
                    "deliveryRider": None,
                    "rider": None,
                    "updatedAt": now,
                }
            },
        )

        # Dispatch next offer to nearby eligible riders excluding original rider
        asyncio.create_task(self.dispatch_next_offer(ride_2["_id"]))
        return ride_2

    # -------------------------------------------------------------------------
    # 3. AREA & DISTANCE-BASED ELIGIBILITY AND RANKING
    # -------------------------------------------------------------------------
    async def find_ranked_eligible_riders(
        self,
        target_lat: float,
        target_lng: float,
        radius_km: float,
        city: str,
        excluded_rider_ids: List[str],
        preferred_rider_id: Optional[str] = None,
        enforce_cod_limit: bool = True,
    ) -> List[Tuple[Dict[str, Any], float]]:
        """Find ONLINE, AVAILABLE riders within radius, ranked by distance to target."""
        from app.services.unified_finance_service import unified_finance_service
        fin_rules = await unified_finance_service.get_active_rules()
        cod_float_cfg = fin_rules.get("codFloat") or {}
        rule_max_cod = float(cod_float_cfg.get("maxCodLimit") if cod_float_cfg.get("maxCodLimit") is not None else 3000.0)
        rule_auto_block_cod = bool(cod_float_cfg.get("autoBlockDispatchEnabled", True))

        target_city_norm = normalize_city_name(city)
        all_riders = await database.find_many(RIDERS_COLLECTION, {})
        if not all_riders:
            all_riders = await database.find_many("riders", {})
        eligible: List[Tuple[Dict[str, Any], float]] = []

        # Batch pre-query active/busy riders AND live GPS telemetry in 2 quick queries
        active_rides_list, live_locs_list = await asyncio.gather(
            database.find_many(
                RIDES_COLLECTION,
                {"status": {"$in": ["ACCEPTED", "PICKED_UP", "OUT_FOR_DELIVERY"]}},
            ),
            database.find_many("live_locations", {"kind": "rider"}),
            return_exceptions=True,
        )
        if isinstance(active_rides_list, Exception):
            active_rides_list = []
        if isinstance(live_locs_list, Exception):
            live_locs_list = []
        busy_rider_ids: set[str] = set()
        raw_busy_rides = [r for r in (active_rides_list or []) if r.get("riderId")]
        if raw_busy_rides:
            busy_order_ids = list({str(r.get("orderId")) for r in raw_busy_rides if r.get("orderId")})
            parent_orders_map: Dict[str, Dict[str, Any]] = {}
            if busy_order_ids:
                p_orders = await database.find_many(ORDERS_COLLECTION, {"_id": {"$in": busy_order_ids}})
                for po in p_orders or []:
                    for k in ("_id", "id"):
                        if po.get(k):
                            parent_orders_map[str(po[k])] = po
            for r in raw_busy_rides:
                b_rid = str(r.get("riderId") or "")
                b_oid = str(r.get("orderId") or "")
                r_type = str(r.get("rideType") or "pickup").lower()
                parent_ord = parent_orders_map.get(b_oid)
                if not parent_ord:
                    # Orphaned ride without an order -> auto-close stale ride instead of locking captain forever
                    await database.collection(RIDES_COLLECTION).update_one(
                        {"_id": r["_id"]},
                        {"$set": {"status": "CANCELLED", "updatedAt": lifecycle.now_iso()}},
                    )
                    continue
                ord_st = str(parent_ord.get("status") or "").lower()
                is_pickup_stale = r_type == "pickup" and ord_st not in (
                    "pickup_rider_assigned",
                    "rider_assigned",
                    "rider_going_to_pickup",
                    "pickup_rider_accepted",
                    "rider_accepted",
                    "pickup_otp_pending",
                    "pickup_otp_verified",
                    "picked_up",
                    "picked",
                    "in_transit_to_store",
                )
                is_delivery_stale = r_type == "delivery" and ord_st not in (
                    "ready",
                    "ready_for_delivery",
                    "delivery_rider_assigning",
                    "delivery_rider_assigned",
                    "delivery_rider_accepted",
                    "dispatch",
                    "dispatch_otp_pending",
                    "out_for_delivery",
                    "arrived_at_customer",
                    "delivery_otp_pending",
                )
                is_terminal_ord = ord_st in ("delivered", "completed", "cancelled", "rejected", "failed")
                if is_pickup_stale or is_delivery_stale or is_terminal_ord:
                    closed_status = (
                        "COMPLETED"
                        if (
                            ord_st in ("delivered", "completed")
                            or (is_pickup_stale and ord_st not in ("cancelled", "rejected", "failed"))
                        )
                        else "CANCELLED"
                    )
                    await database.collection(RIDES_COLLECTION).update_one(
                        {"_id": r["_id"]},
                        {"$set": {"status": closed_status, "updatedAt": lifecycle.now_iso()}},
                    )
                    continue
                # Expired / zombie ride guard: uncompleted rides untouched for >12 hours never deadlock a captain
                ride_ts_raw = r.get("updatedAt") or parent_ord.get("updatedAt") or r.get("createdAt") or parent_ord.get("createdAt")
                is_zombie_expired = False
                if ride_ts_raw:
                    try:
                        ts_dt = datetime.fromisoformat(str(ride_ts_raw).replace("Z", "+00:00"))
                        if ts_dt.tzinfo is None:
                            ts_dt = ts_dt.replace(tzinfo=timezone.utc)
                        if (datetime.now(timezone.utc) - ts_dt).total_seconds() > 43200:
                            is_zombie_expired = True
                    except Exception:
                        pass
                if is_zombie_expired:
                    await database.collection(RIDES_COLLECTION).update_one(
                        {"_id": r["_id"]},
                        {"$set": {"status": "CANCELLED", "expiredReason": "stale_abandoned_ride", "updatedAt": lifecycle.now_iso()}},
                    )
                    continue
                if b_rid:
                    busy_rider_ids.add(b_rid)
        live_coords_map: Dict[str, tuple[float, float]] = {}
        for loc_doc in live_locs_list or []:
            l_lat = loc_doc.get("latitude") or loc_doc.get("lat")
            l_lng = loc_doc.get("longitude") or loc_doc.get("lng")
            if l_lat is None or l_lng is None:
                continue
            try:
                f_lat, f_lng = float(l_lat), float(l_lng)
                if abs(f_lat) < 0.001 and abs(f_lng) < 0.001:
                    continue
            except (TypeError, ValueError):
                continue
            raw_loc_id = str(loc_doc.get("_id") or "")
            bare_id = raw_loc_id[6:] if raw_loc_id.startswith("rider:") else raw_loc_id
            if bare_id:
                live_coords_map[bare_id] = (f_lat, f_lng)

        has_target_gps = abs(float(target_lat or 0.0)) > 0.001 and abs(float(target_lng or 0.0)) > 0.001

        for rider in all_riders:
            is_online = rider.get("isOnline") or rider.get("is_available")
            if is_online not in (True, 1, "true", "True"):
                continue

            r_id = str(rider.get("_id") or rider.get("riderId") or rider.get("id") or "")
            if not r_id or r_id in excluded_rider_ids:
                continue

            if rider.get("isSuspended") or rider.get("isBlocked"):
                continue

            r_status = str(rider.get("status") or "").lower()
            if r_status in ("suspended", "blocked", "banned", "inactive", "offline"):
                continue

            # Strict City Matching: Captain must belong to the exact same city as the trip
            r_city_raw = (
                rider.get("city")
                or rider.get("preferredCity")
                or rider.get("operatingCity")
                or rider.get("serviceCity")
                or rider.get("workingCity")
            )
            if not r_city_raw:
                r_prof = await database.find_one("rider_profiles", {"_id": r_id}) or await database.find_one("rider_profiles", {"userId": r_id}) or {}
                r_city_raw = r_prof.get("city") or r_prof.get("preferredCity") or r_prof.get("operatingCity") or ""

            r_city_norm = normalize_city_name(r_city_raw)
            live_gps = (
                live_coords_map.get(r_id)
                or live_coords_map.get(str(rider.get("riderId") or ""))
                or live_coords_map.get(str(rider.get("userId") or ""))
            )
            rider_loc = rider.get("location") if isinstance(rider.get("location"), dict) else {}
            r_lat = live_gps[0] if live_gps else (rider.get("lat") or rider.get("latitude") or rider_loc.get("latitude") or rider_loc.get("lat"))
            r_lng = live_gps[1] if live_gps else (rider.get("lng") or rider.get("longitude") or rider_loc.get("longitude") or rider_loc.get("lng"))
            has_real_gps = False
            if r_lat is not None and r_lng is not None:
                try:
                    r_lat = float(r_lat)
                    r_lng = float(r_lng)
                    has_real_gps = abs(r_lat) > 0.001 and abs(r_lng) > 0.001
                except (TypeError, ValueError):
                    has_real_gps = False

            if has_real_gps and has_target_gps:
                dist = haversine_distance_km(float(r_lat), float(r_lng), float(target_lat), float(target_lng))
            else:
                # Without live GPS, push to Wave 3 fallback behind every real-GPS captain in Wave 0/1/2
                dist = max(4.5, min(float(radius_km or 8.0), 6.5))

            # Strict Same-City Lock: Order in City X must ONLY match Captains registered in City X
            from app.services.zomato_dispatch_engine import zomato_dispatch_engine
            enforce_city_lock = bool(getattr(zomato_dispatch_engine, "strict_city_lock", True))
            city_ok = is_city_match(r_city_norm, target_city_norm)
            if target_city_norm:
                if r_city_norm:
                    if not city_ok and (enforce_city_lock or not (has_real_gps and has_target_gps and dist <= radius_km)):
                        logger.info(
                            "Captain %s city '%s' does not match trip city '%s' (dist=%.2f km). Strict city skip.",
                            r_id,
                            r_city_norm,
                            target_city_norm,
                            dist,
                        )
                        continue
                elif not (has_real_gps and has_target_gps and dist <= min(radius_km, 5.0)):
                    continue

            if dist <= radius_km:
                if r_id in busy_rider_ids:
                    continue

                # Floating COD Cash Limit Check (Only applicable for Cash-on-Delivery Delivery Rides, NOT Pickup Rides)
                floating_cash = float(rider.get("floatingCash") or rider.get("cashInHand") or 0.0)
                max_cod_limit = float(rider.get("customMaxCodLimit") or rule_max_cod)
                if enforce_cod_limit and rule_auto_block_cod and floating_cash >= max_cod_limit:
                    logger.info(
                        "Captain %s floating COD cash (₹%.2f) reached limit (₹%.2f). Skipping new dispatch.",
                        r_id,
                        floating_cash,
                        max_cod_limit,
                    )
                    try:
                        r_email = str(rider.get("email") or "").strip().lower()
                        if r_email and "@" in r_email:
                            from app.core.email_service import send_rider_cod_limit_warning_email
                            asyncio.create_task(
                                send_rider_cod_limit_warning_email(
                                    rider_email=r_email,
                                    rider_name=str(rider.get("name") or rider.get("fullName") or "Captain"),
                                    cash_in_hand=floating_cash,
                                    threshold_limit=max_cod_limit,
                                )
                            )
                    except Exception:
                        pass
                    continue

                eligible.append((rider, dist))

        now_dt = datetime.now(timezone.utc)

        def _score_candidate(item: tuple[Dict[str, Any], float]) -> float:
            r_doc, d_km = item
            boost_until = str(r_doc.get("returnPriorityBoostUntil") or "")
            if boost_until:
                try:
                    dt_b = datetime.fromisoformat(boost_until.replace("Z", "+00:00"))
                    if dt_b > now_dt:
                        # Priority perk for Captain-1 who accepted return delivery <= 10 min
                        return max(0.0, d_km - 1.5)
                except Exception:
                    pass
            return d_km

        eligible.sort(key=_score_candidate)

        if preferred_rider_id:
            preferred_idx = next(
                (i for i, (r, _) in enumerate(eligible) if str(r.get("_id") or r.get("riderId")) == preferred_rider_id),
                None,
            )
            if preferred_idx is not None:
                fav = eligible.pop(preferred_idx)
                eligible.insert(0, fav)

        return eligible

    # -------------------------------------------------------------------------
    # 4. FLASH BROADCAST DISPATCH (FIRST-COME-FIRST-SERVE TO ALL NEARBY CAPTAINS)
    # -------------------------------------------------------------------------
    async def dispatch_next_offer(self, ride_id: str) -> None:
        """Flash Broadcast Dispatch: Send trip details instantly to ALL nearby online Captains.
        The first Captain to tap Accept locks and claims the trip.
        """
        ride = await database.find_one(RIDES_COLLECTION, {"_id": ride_id})
        if not ride or ride.get("status") in ("ACCEPTED", "COMPLETED", "CANCELLED"):
            return

        order_id = ride.get("orderId")
        ride_type = ride.get("rideType")
        target_loc = ride.get("pickupLocation") or {}
        drop_loc = ride.get("dropLocation") or {}
        t_lat = float(target_loc.get("latitude") or target_loc.get("lat") or 0.0)
        t_lng = float(target_loc.get("longitude") or target_loc.get("lng") or 0.0)
        if abs(t_lat) < 0.001 and abs(t_lng) < 0.001:
            t_lat = float(drop_loc.get("latitude") or drop_loc.get("lat") or 0.0)
            t_lng = float(drop_loc.get("longitude") or drop_loc.get("lng") or 0.0)
        now = lifecycle.now_iso()

        # Look for eligible riders within Zomato Wave 3 outer radius (or expanded city radius if needed)
        attempted = list(ride.get("attemptedRiderIds") or [])
        order = await database.find_one("customer_orders", {"_id": order_id}) or await database.find_one("orders", {"_id": order_id})
        if order:
            ride.setdefault("items", order.get("items") or [])
            ride.setdefault("paymentMode", order.get("paymentMode") or (order.get("payment") or {}).get("mode") or "cod")
            ride.setdefault("orderAmount", (order.get("pricing") or {}).get("finalTotal") or (order.get("totals") or {}).get("grandTotal") or order.get("amount") or ride.get("fare") or 45)
        target_city = str(ride.get("city") or (ride.get("pickupLocation") or {}).get("city") or "").strip()
        if (not target_city or len(target_city) < 3) and order:
            target_city = (
                extract_clean_city((order.get("address") or {}).get("city"))
                or extract_clean_city((order.get("partner") or {}).get("city"))
                or extract_clean_city((order.get("address") or {}).get("addressLine1"))
                or extract_clean_city((order.get("address") or {}).get("fullAddress"))
                or str((order.get("address") or {}).get("city") or (order.get("partner") or {}).get("city") or order.get("city") or "").strip()
            )

        clean_target_city = extract_clean_city(target_city) or normalize_city_name(target_city) or ""

        from app.services.zomato_dispatch_engine import zomato_dispatch_engine
        wave_max_km = max(8.0, float(zomato_dispatch_engine.wave_3_radius_km or 8.0))

        is_cod_delivery = (
            str(ride_type or "").lower() == "delivery"
            and str(ride.get("paymentMode") or "cod").lower() in ("cod", "cash")
        )

        ranked_riders = await self.find_ranked_eligible_riders(
            target_lat=t_lat,
            target_lng=t_lng,
            radius_km=wave_max_km,
            city=clean_target_city,
            excluded_rider_ids=attempted,
            preferred_rider_id=ride.get("preferredRiderId"),
            enforce_cod_limit=is_cod_delivery,
        )

        # If none found within Wave 3 radius, check same-city online riders without GPS or within extended 15 km
        if not ranked_riders:
            ranked_riders = await self.find_ranked_eligible_riders(
                target_lat=t_lat,
                target_lng=t_lng,
                radius_km=15.0,
                city=clean_target_city,
                excluded_rider_ids=attempted,
                preferred_rider_id=ride.get("preferredRiderId"),
                enforce_cod_limit=is_cod_delivery,
            )

        # Same-city online fallback when target or rider lacks GPS (never leak across unrelated cities)
        if not ranked_riders:
            all_riders = await database.find_many(RIDERS_COLLECTION, {})
            if not all_riders:
                all_riders = await database.find_many("riders", {})
            for rider in all_riders:
                is_online = rider.get("isOnline") or rider.get("is_available")
                if is_online in (True, 1, "true", "True") and not rider.get("isSuspended") and not rider.get("isBlocked"):
                    r_id = str(rider.get("_id") or rider.get("riderId") or rider.get("id") or "")
                    if not r_id or r_id in attempted:
                        continue
                    r_city = (
                        rider.get("city")
                        or rider.get("preferredCity")
                        or rider.get("operatingCity")
                        or rider.get("serviceCity")
                    )
                    if not r_city:
                        rp = await database.find_one("rider_profiles", {"_id": r_id}) or {}
                        r_city = rp.get("city") or rp.get("preferredCity") or ""
                    r_city_norm = normalize_city_name(r_city)
                    if clean_target_city:
                        if not r_city_norm or not is_city_match(r_city_norm, clean_target_city):
                            continue
                    if is_cod_delivery:
                        from app.services.unified_finance_service import unified_finance_service
                        cf_cfg = (await unified_finance_service.get_active_rules()).get("codFloat") or {}
                        r_auto_block = bool(cf_cfg.get("autoBlockDispatchEnabled", True))
                        r_max_cod = float(cf_cfg.get("maxCodLimit") if cf_cfg.get("maxCodLimit") is not None else 3000.0)
                        f_cash = float(rider.get("floatingCash") or rider.get("cashInHand") or 0.0)
                        m_cod = float(rider.get("customMaxCodLimit") or r_max_cod)
                        if r_auto_block and f_cash >= m_cod:
                            continue
                    ranked_riders.append((rider, 6.5))

        if not ranked_riders:
            await database.collection(RIDES_COLLECTION).update_one(
                {"_id": ride_id},
                {"$set": {"status": "NO_RIDER_FOUND", "updatedAt": now}},
            )
            logger.warning("No online captains available for Ride %s", ride_id)
            await sio.emit(
                "admin.no_rider_found",
                {"rideId": ride_id, "orderId": order_id, "rideType": ride_type},
                room="admins",
            )
            try:
                from app.core.email_service import send_dispatch_escalation_alert_email
                asyncio.create_task(
                    send_dispatch_escalation_alert_email(
                        order_id=str(order_id),
                        order_code=str(ride.get("orderCode") or order_id),
                        stage=f"Zero Online Captains ({ride_type})",
                        reason="No online Captain available within serviceable radius at dispatch.",
                        partner_name=str((ride.get("pickupLocation") or {}).get("contactName") or ""),
                        customer_phone=str((ride.get("pickupLocation") or {}).get("contactPhone") or ""),
                    )
                )
            except Exception:
                pass
            return

        timeout_sec = 900  # 15 minutes offer validity matching SLA
        expires_at = (
            (datetime.now(timezone.utc) + timedelta(seconds=timeout_sec))
            .replace(microsecond=0)
            .isoformat()
            .replace("+00:00", "Z")
        )

        # Delegate to Zomato-Style Concentric Wave Dispatch Engine
        from app.services.zomato_dispatch_engine import zomato_dispatch_engine
        await zomato_dispatch_engine.start_concentric_wave_dispatch(
            ride_id=ride_id,
            order_id=order_id,
            ride=ride,
            ranked_riders=ranked_riders,
        )

        # Update ride record state only if still searching/unclaimed (do not overwrite if already ACCEPTED)
        await database.collection(RIDES_COLLECTION).update_one(
            {"_id": ride_id, "status": {"$in": ["SEARCHING_RIDER", "SEARCHING", "OFFER_SENT"]}},
            {
                "$set": {
                    "status": "OFFER_SENT",
                    "offeredRiderId": ranked_riders[0][0].get("_id") if ranked_riders else None,
                    "dispatchedRidersCount": len(ranked_riders),
                    "updatedAt": now,
                }
            },
        )
        logger.info(
            "⚡ [Zomato Wave Dispatch] Initiated for %s Ride %s across %d eligible Captains.",
            ride_type,
            ride_id,
            len(ranked_riders),
        )

    # -------------------------------------------------------------------------
    # 5. ATOMIC ACCEPTANCE & REJECTION (FIRST-COME-FIRST-SERVE)
    # -------------------------------------------------------------------------
    async def handle_rider_accept(self, ride_id: str, rider_id: str) -> Dict[str, Any]:
        """Atomically claim the ride. Guarantees that only ONE rider can win the ride."""
        lock = self._ride_locks.get(ride_id)
        async with lock:
            ride = await database.find_one(RIDES_COLLECTION, {"_id": ride_id})
            if not ride:
                raise LookupError(f"Ride {ride_id} does not exist")

            ride_status_upper = str(ride.get("status") or "").upper()
            if ride_status_upper == "ACCEPTED":
                if ride.get("riderId") == rider_id:
                    return ride
                raise ValueError("RIDE_ALREADY_ASSIGNED: Another delivery partner has already accepted this trip.")

            if ride_status_upper in ("COMPLETED", "CANCELLED"):
                raise ValueError("This trip is no longer active.")

            order_id = ride.get("orderId")
            parent_order = await lifecycle.find_order(order_id) if order_id else None
            if parent_order:
                if (
                    parent_order.get("status") in (lifecycle.CANCELLED, lifecycle.REFUNDED)
                    or parent_order.get("autoCancelled")
                    or parent_order.get("cancelledBy")
                    or (parent_order.get("payment") or {}).get("status") == "refunded"
                ):
                    await database.collection(RIDES_COLLECTION).update_one(
                        {"_id": ride_id},
                        {"$set": {"status": "CANCELLED", "cancellationReason": parent_order.get("cancelledReason") or "Order already cancelled"}}
                    )
                    raise ValueError("ORDER_ALREADY_CANCELLED: This trip has been cancelled and cannot be claimed.")

            if ride_id in self._active_timers:
                self._active_timers[ride_id].cancel()
                self._active_timers.pop(ride_id, None)

            # Cancel any pending wave escalation timers immediately!
            from app.services.zomato_dispatch_engine import zomato_dispatch_engine
            zomato_dispatch_engine.cancel_dispatch(ride_id)

            now = lifecycle.now_iso()
            clean_r_id = rider_id.replace("CAP-", "").lower()
            candidate_ids = [rider_id, clean_r_id, f"rdr-{clean_r_id}", f"rdr_{clean_r_id}"]
            rider_profile = (
                await database.find_one(RIDERS_COLLECTION, {"$or": [{"_id": {"$in": candidate_ids}}, {"riderId": {"$in": candidate_ids}}]})
                or await database.find_one("riders", {"$or": [{"_id": {"$in": candidate_ids}}, {"riderId": {"$in": candidate_ids}}]})
                or {}
            )

            # Rider status validation (Fleet Safety & Anti-Fraud)
            r_status = str(rider_profile.get("status") or "").lower()
            if r_status in ("suspended", "blocked", "banned", "inactive", "blacklisted") or rider_profile.get("isSuspended"):
                raise ValueError("ACCOUNT_SUSPENDED: Your delivery partner account is currently suspended or inactive. Please contact QuickPress support.")

            is_assigned_to_this_rider = bool(
                parent_order
                and (
                    parent_order.get("assignedRiderId") in (rider_id, clean_r_id, f"rdr-{clean_r_id}", f"CAP-{clean_r_id.upper()}")
                    or parent_order.get("riderId") in (rider_id, clean_r_id, f"rdr-{clean_r_id}", f"CAP-{clean_r_id.upper()}")
                    or (isinstance(parent_order.get("rider"), dict) and parent_order.get("rider", {}).get("id") in (rider_id, clean_r_id, f"rdr-{clean_r_id}"))
                )
            )

            is_online = bool(rider_profile.get("isOnline") or rider_profile.get("is_available"))
            duty_status = str(rider_profile.get("dutyStatus") or "").upper()
            if not is_online and duty_status not in ("ON DUTY", "ONLINE", "ACTIVE") and r_status != "online" and not is_assigned_to_this_rider:
                raise ValueError("RIDER_OFFLINE: You are currently offline. Please go On Duty in the Captain app before accepting trips.")

            # Strict City Isolation Check: Captain must belong to the same city as the ride
            ride_city_raw = str(ride.get("city") or (ride.get("pickupLocation") or {}).get("city") or "").strip()
            if not ride_city_raw:
                ord_doc = parent_order or await database.find_one("customer_orders", {"_id": ride.get("orderId")}) or await database.find_one("orders", {"_id": ride.get("orderId")})
                if ord_doc:
                    ride_city_raw = str(
                        (ord_doc.get("address") or {}).get("city")
                        or (ord_doc.get("partner") or {}).get("city")
                        or ord_doc.get("city")
                        or ""
                    )

            rider_city_raw = (
                rider_profile.get("city")
                or rider_profile.get("preferredCity")
                or rider_profile.get("operatingCity")
                or rider_profile.get("serviceCity")
            )
            if not rider_city_raw:
                rp = await database.find_one("rider_profiles", {"_id": rider_id}) or {}
                rider_city_raw = rp.get("city") or rp.get("preferredCity") or rp.get("operatingCity")

            norm_ride_city = normalize_city_name(ride_city_raw)
            norm_rider_city = normalize_city_name(rider_city_raw)
            if norm_ride_city and norm_rider_city:
                if not is_city_match(norm_rider_city, norm_ride_city, ride_city_raw):
                    raise ValueError(
                        f"CITY_MISMATCH: Trip belongs to {norm_ride_city.title()}, but you are registered in {norm_rider_city.title()}. Rides can only be accepted by Captains in the same city."
                    )

            from app.services.rider_dispatch import resolve_real_rider_party
            resolved_party = await resolve_real_rider_party(rider_profile or rider_id)
            if resolved_party:
                rider_party = resolved_party
                r_name = rider_party.get("name") or "Delivery Captain"
                r_phone = rider_party.get("phone") or rider_profile.get("phone") or ""
                r_vehicle = rider_party.get("vehicle") or rider_profile.get("vehicleType") or "Bike"
                r_plate = rider_party.get("plate") or rider_profile.get("vehicleNumber") or ""
                r_avatar = rider_party.get("avatar") or rider_profile.get("photoUrl") or ""
                r_lat = float(rider_party.get("latitude") or 0.0)
                r_lng = float(rider_party.get("longitude") or 0.0)
            else:
                r_name = rider_profile.get("fullName") or rider_profile.get("name") or "Delivery Captain"
                r_phone = rider_profile.get("phone") or ""
                r_vehicle = rider_profile.get("vehicleType") or "Bike"
                r_plate = rider_profile.get("vehicleNumber") or ""
                r_avatar = rider_profile.get("photoUrl") or rider_profile.get("selfieUrl") or ""
                r_lat = float(rider_profile.get("lat") or rider_profile.get("latitude") or 0.0)
                r_lng = float(rider_profile.get("lng") or rider_profile.get("longitude") or 0.0)

                rider_party = {
                    "id": rider_id,
                    "name": r_name,
                    "phone": r_phone,
                    "vehicle": r_vehicle,
                    "vehicleType": r_vehicle,
                    "plate": r_plate,
                    "vehicleNumber": r_plate,
                    "avatar": r_avatar,
                    "photo": r_avatar,
                    "image": r_avatar,
                    "latitude": float(r_lat),
                    "longitude": float(r_lng),
                    "location": {"latitude": float(r_lat), "longitude": float(r_lng)},
                    "rating": float(rider_profile.get("rating", 5.0)),
                    "trips": str(rider_profile.get("lifetimeDeliveries") or rider_profile.get("totalTrips") or "10+ deliveries"),
                }

            # Atomic update on RIDES_COLLECTION with status check
            update_res = await database.collection(RIDES_COLLECTION).update_one(
                {"_id": ride_id, "status": {"$ne": "ACCEPTED"}},
                {
                    "$set": {
                        "status": "ACCEPTED",
                        "riderId": rider_id,
                        "rider": rider_party,
                        "acceptedAt": now,
                        "updatedAt": now,
                    },
                    "$push": {
                        "assignmentHistory": {
                            "riderId": rider_id,
                            "outcome": "accepted",
                            "at": now,
                        }
                    },
                },
            )
            if hasattr(update_res, "modified_count"):
                modified_cnt = getattr(update_res, "modified_count", None)
            elif isinstance(update_res, dict):
                modified_cnt = update_res.get("modified_count", update_res.get("modifiedCount"))
            elif update_res is None:
                modified_cnt = 0
            else:
                modified_cnt = 1
            if modified_cnt is not None and modified_cnt == 0:
                curr = await database.find_one(RIDES_COLLECTION, {"_id": ride_id})
                if curr and curr.get("riderId") == rider_id:
                    return curr
                raise ValueError("RIDE_ALREADY_ASSIGNED: Another delivery partner has already accepted this trip.")

            # Mark this rider's offer as accepted across both offer collections
            await asyncio.gather(
                database.collection(RIDE_ASSIGNMENTS_COLLECTION).update_one(
                    {"rideId": ride_id, "riderId": rider_id},
                    {"$set": {"status": "accepted", "updatedAt": now}},
                ),
                database.collection("rider_offers").update_one(
                    {"rideId": ride_id, "riderId": rider_id},
                    {"$set": {"status": "accepted", "updatedAt": now}},
                ),
                return_exceptions=True,
            )

            # Notify all competing pending wave captains via FCM to stop background alarm/overlay immediately
            competing_docs = await asyncio.gather(
                database.find_many(RIDE_ASSIGNMENTS_COLLECTION, {"rideId": ride_id, "riderId": {"$ne": rider_id}, "status": "pending"}),
                database.find_many("rider_offers", {"rideId": ride_id, "riderId": {"$ne": rider_id}, "status": "pending"}),
                return_exceptions=True,
            )
            competing_rider_ids = list({
                str(doc.get("riderId"))
                for batch in competing_docs
                if isinstance(batch, list)
                for doc in batch
                if doc.get("riderId") and str(doc.get("riderId")) != str(rider_id)
            })

            # Mark all other competing pending offers as claimed_by_other across both collections
            await asyncio.gather(
                database.collection(RIDE_ASSIGNMENTS_COLLECTION).update_many(
                    {"rideId": ride_id, "riderId": {"$ne": rider_id}, "status": "pending"},
                    {"$set": {"status": "claimed_by_other", "updatedAt": now}},
                ),
                database.collection("rider_offers").update_many(
                    {"rideId": ride_id, "riderId": {"$ne": rider_id}, "status": "pending"},
                    {"$set": {"status": "claimed_by_other", "updatedAt": now}},
                ),
                return_exceptions=True,
            )

            order_id = ride.get("orderId")
            stop_ring_targets = list(dict.fromkeys([str(rider_id)] + competing_rider_ids))
            if stop_ring_targets:
                try:
                    from app.core.fcm import send_fcm_push
                    asyncio.create_task(
                        send_fcm_push(
                            stop_ring_targets,
                            title="",
                            body="",
                            data={
                                "orderId": str(order_id or ""),
                                "orderCode": str(ride.get("orderCode") or ""),
                                "rideId": str(ride_id),
                                "claimedBy": str(rider_id),
                                "role": "rider",
                                "kind": "order-stop-ring",
                                "type": "order.stop_ring",
                            },
                            role="rider",
                        )
                    )
                except Exception:
                    pass
            if ride.get("rideType") == "handover_delivery":
                target_status = lifecycle.HANDOVER_RIDER_ASSIGNED
            elif ride.get("rideType") == "pickup":
                target_status = lifecycle.PICKUP_RIDER_ACCEPTED
            else:
                target_status = lifecycle.DELIVERY_RIDER_ACCEPTED

            existing_order = await lifecycle.find_order(order_id) or {}
            orig_r_id = rider_id if ride.get("rideType") == "pickup" else (existing_order.get("originalRiderId") or existing_order.get("assignedRiderId") or rider_id)

            # Red Flag 4 Perk: Captain-1 accepting return delivery within 10 min of dispatch earns priority boost (+ optional safe ₹5 bonus)
            on_time_return_bonus = 0.0
            if ride.get("rideType") == "delivery" and str(orig_r_id) == str(rider_id):
                dispatched_at_str = str(ride.get("createdAt") or "")
                within_10m = False
                if dispatched_at_str:
                    try:
                        disp_dt = datetime.fromisoformat(dispatched_at_str.replace("Z", "+00:00"))
                        if (datetime.now(timezone.utc) - disp_dt).total_seconds() <= 600:
                            within_10m = True
                    except Exception:
                        within_10m = False
                if within_10m:
                    boost_until_iso = (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()
                    await database.collection(RIDERS_COLLECTION).update_many(
                        {"$or": [{"_id": {"$in": candidate_ids}}, {"riderId": {"$in": candidate_ids}}]},
                        {"$set": {"returnPriorityBoostUntil": boost_until_iso, "updatedAt": now}},
                    )
                    try:
                        from app.services.margin_guard_service import margin_guard_service

                        econ = await margin_guard_service._resolve_actual_order_economics(existing_order)
                        if econ.get("hasRealEconomics") and float(econ.get("actualRealizedMargin") or 0.0) >= 55.0:
                            on_time_return_bonus = 5.0
                            await database.collection(RIDES_COLLECTION).update_one(
                                {"_id": ride_id},
                                {"$set": {"onTimeReturnBonus": 5.0, "onTimeReturnAccepted": True}},
                            )
                    except Exception:
                        pass

            is_deliv_leg = ride.get("rideType") in ("delivery", "handover_delivery")
            order_accept_patch: Dict[str, Any] = {
                "assignedRiderId": rider_id,
                "originalRiderId": orig_r_id,
                "transferRider": rider_party if ride.get("rideType") == "handover_delivery" else None,
                "transferRiderId": rider_id if ride.get("rideType") == "handover_delivery" else None,
                "rider": rider_party if ride.get("rideType") != "handover_delivery" else None,
                "riderId": rider_id if ride.get("rideType") != "handover_delivery" else None,
                "rider_id": rider_id if ride.get("rideType") != "handover_delivery" else None,
                "status": target_status,
                "updatedAt": now,
            }
            if is_deliv_leg:
                order_accept_patch["deliveryRiderId"] = rider_id
                order_accept_patch["deliveryRider"] = rider_party
                order_accept_patch["riderDeliveryOptOut"] = False
                order_accept_patch["reassignmentRequired"] = False
            else:
                order_accept_patch["pickupRiderId"] = rider_id
                order_accept_patch["pickupRider"] = rider_party

            await database.collection(ORDERS_COLLECTION).update_one(
                {"_id": order_id},
                {"$set": order_accept_patch},
            )

            order = await lifecycle.find_order(order_id)
            if order:
                event_type = (
                    "HANDOVER_RIDER_ACCEPTED"
                    if ride.get("rideType") == "handover_delivery"
                    else ("PICKUP_RIDER_ACCEPTED" if ride.get("rideType") == "pickup" else "DELIVERY_RIDER_ACCEPTED")
                )
                await lifecycle.record_event(
                    order,
                    event_type,
                    actor_id=rider_id,
                    actor_role="rider",
                    at=now,
                )

            # Broadcast that this ride is now assigned so all other captains & 2nd phone sessions dismiss/stop sirens immediately!
            stop_payload = {
                "rideId": ride_id,
                "claimedBy": rider_id,
                "orderId": order_id,
                "orderCode": str((order or {}).get("code") or ride.get("orderCode") or ""),
                "type": "order.stop_ring",
            }
            await sio.emit("ride.claimed", stop_payload, room="riders")
            await sio.emit("order.claimed", stop_payload, room="riders")
            await sio.emit("order.stop_ring", stop_payload, room=f"rider:{rider_id}")
            await sio.emit("order.stop_ring", stop_payload, room="riders")
            await broadcast_order_event(
                EVENT_ORDER_RIDER_ASSIGNED,
                order or {"_id": order_id, "rider": rider_party},
                extra_data={"rideId": ride_id, "riderId": rider_id, "riderName": r_name},
            )

            return await database.find_one(RIDES_COLLECTION, {"_id": ride_id}) or ride

    async def handle_rider_reject(
        self, ride_id: str, rider_id: str, reason: str = "Declined by rider"
    ) -> Dict[str, Any]:
        """Rider explicitly declined offer. Record attempt and advance wave without resetting ongoing waves."""
        ride = await database.find_one(RIDES_COLLECTION, {"_id": ride_id})
        if not ride:
            return {"ok": True}

        now = lifecycle.now_iso()
        await database.collection(RIDES_COLLECTION).update_one(
            {"_id": ride_id},
            {
                "$addToSet": {"attemptedRiderIds": rider_id},
                "$push": {
                    "assignmentHistory": {
                        "riderId": rider_id,
                        "outcome": "rejected",
                        "reason": reason,
                        "at": now,
                    }
                },
                "$set": {"updatedAt": now},
            },
        )

        from app.services.zomato_dispatch_engine import zomato_dispatch_engine
        managed_by_wave = await zomato_dispatch_engine.on_rider_rejected(ride_id, rider_id)
        if not managed_by_wave:
            try:
                from app.services.order_notifications import emit_order_stop_ring_all_channels
                asyncio.create_task(
                    emit_order_stop_ring_all_channels(
                        role="rider",
                        target_ids=[str(rider_id)],
                        order_id=str(ride.get("orderId") or ""),
                        order_code=str(ride.get("orderCode") or ""),
                        ride_id=str(ride_id),
                        reason=reason,
                    )
                )
            except Exception:
                pass
        if not managed_by_wave and str(ride.get("status") or "").upper() not in ("ACCEPTED", "COMPLETED", "CANCELLED"):
            logger.info("Rider %s rejected ride %s (no active wave task). Dispatching next eligible candidate...", rider_id, ride_id)
            asyncio.create_task(self.dispatch_next_offer(ride_id))
        else:
            logger.info("Rider %s rejected ride %s. Wave dispatch continues cleanly.", rider_id, ride_id)
        return {"ok": True, "rideId": ride_id, "status": "REJECTED"}

    async def cancel_ride_by_rider(
        self, ride_id: str, rider_id: str, reason: str = "Trip cancelled by rider"
    ) -> Dict[str, Any]:
        """Rider cancels an accepted trip before laundry pickup (e.g. breakdown, unreachable).

        Frees up the rider immediately, unassigns from the order, resets order to
        rider_searching, and triggers Zomato Concentric Wave re-dispatch for the next nearest captain.
        """
        ride = await database.find_one(RIDES_COLLECTION, {"_id": ride_id})
        if not ride:
            return {"ok": False, "error": "Ride not found"}

        now = lifecycle.now_iso()
        order_id = ride.get("orderId")
        order = await lifecycle.find_order(order_id) if order_id else None

        # Check if already picked up or beyond
        if order and order.get("status") in ("picked_up", "at_partner", "processing", "completed", "out_for_delivery", "delivered"):
            raise ValueError("Laundry has already been picked up. Please use emergency handover protocol.")

        # 1. Cancel any active timers for this ride
        if ride_id in self._active_timers:
            self._active_timers[ride_id].cancel()
            self._active_timers.pop(ride_id, None)

        # 2. Record rider cancellation in ride history and reset ride state
        await database.collection(RIDES_COLLECTION).update_one(
            {"_id": ride_id},
            {
                "$push": {
                    "assignmentHistory": {
                        "riderId": rider_id,
                        "outcome": "cancelled_by_rider",
                        "reason": reason,
                        "at": now,
                    }
                },
                "$set": {
                    "status": "SEARCHING_RIDER",
                    "riderId": None,
                    "rider": None,
                    "offeredRiderId": None,
                    "activeOfferId": None,
                    "updatedAt": now,
                    "lastCancelledByRider": {"riderId": rider_id, "reason": reason, "at": now},
                },
            },
        )

        # 3. Free up rider profile so they return to available/idle radar
        try:
            await database.update(
                RIDERS_COLLECTION,
                {"$or": [{"_id": rider_id}, {"riderId": rider_id}, {"id": rider_id}]},
                {"$set": {"status": "online", "currentOrderId": None, "currentRideId": None, "activeOrderId": None, "updatedAt": now}},
            )
        except Exception as err:
            logger.warning(f"Error resetting rider profile state: {err}")

        # 4. Unassign rider from canonical order and update status to rider_searching
        if order:
            await database.collection(ORDERS_COLLECTION).update_one(
                {"_id": order["_id"]},
                {
                    "$unset": {"riderId": "", "rider": "", "assignedRiderId": "", "pickupRider": ""},
                    "$set": {
                        "status": lifecycle.RIDER_SEARCHING,
                        "canonicalStatus": lifecycle.RIDER_SEARCHING,
                        "updatedAt": now,
                    },
                    "$push": {
                        "events": {
                            "id": f"{order.get('code')}-evt-unassigned-{int(datetime.now(timezone.utc).timestamp())}",
                            "status": lifecycle.RIDER_SEARCHING,
                            "label": "Captain Reassignment Required",
                            "at": now,
                            "actor": "rider",
                            "metadata": {"reason": reason, "unassignedRiderId": rider_id},
                        }
                    },
                },
            )

            # Broadcast real-time status update to Customer, Partner, and Fleet
            try:
                from app.services.socket_service import broadcast_order_event, sio

                payload = {
                    "orderId": order_id,
                    "id": order_id,
                    "code": order.get("code") or order_id,
                    "status": lifecycle.RIDER_SEARCHING,
                    "previousRiderId": rider_id,
                    "reason": reason,
                    "at": now,
                }
                asyncio.create_task(broadcast_order_event("order.status_changed", order, extra_data=payload))
                asyncio.create_task(broadcast_order_event("order.rider_unassigned", order, extra_data=payload))
                await sio.emit("order.rider_unassigned", payload, room=f"rider_{rider_id}")
            except Exception as exc:
                logger.warning("Error broadcasting rider unassignment socket: %s", exc)

            # Notifications to Customer and Partner
            try:
                from app.services.order_notifications import (
                    send_customer_notification,
                    send_partner_notification,
                    send_rider_notification,
                )
                user_id = str(order.get("userId") or (order.get("customer") or {}).get("id") or "")
                partner = order.get("partner") or {}
                partner_id = str(partner.get("id") or order.get("partner_id") or order.get("partnerId") or "")
                code = order.get("code", order_id[:8])

                if user_id:
                    asyncio.create_task(
                        send_customer_notification(
                            user_id,
                            kind="rider-reassigning",
                            title=f"Captain Reassigning for #{code}",
                            description=f"Your assigned Captain experienced an issue ({reason}). Locating your nearest available Captain now.",
                            order_id=order_id,
                            order_code=code,
                        )
                    )
                if partner_id:
                    asyncio.create_task(
                        send_partner_notification(
                            partner_id,
                            title=f"Order #{code} Captain Reassigned",
                            description=f"Delivery Captain unassigned ({reason}). Re-dispatching to nearby fleet.",
                            kind="order-update",
                            order_id=order_id,
                            order_code=code,
                        )
                    )
                asyncio.create_task(
                    send_rider_notification(
                        rider_id,
                        title=f"Trip Unassigned for #{code}",
                        message="Trip cancelled successfully. You are now available to receive new offers.",
                        order_id=order_id,
                    )
                )
            except Exception as exc:
                logger.warning("Error sending rider cancellation notifications: %s", exc)

        # 5. Automatically trigger Zomato Concentric Wave Re-Dispatch for next nearest captain!
        logger.info("⚡ [Smart2Ride] Re-dispatching order %s after rider %s cancellation...", order_id, rider_id)
        asyncio.create_task(self.dispatch_next_offer(ride_id))

        return {
            "ok": True,
            "rideId": ride_id,
            "orderId": order_id,
            "status": "REASSIGNING",
            "message": "Trip successfully cancelled and re-dispatched to nearby fleet.",
        }

    # -------------------------------------------------------------------------
    # 6. SECURE OTP VERIFICATION LIFECYCLE
    # -------------------------------------------------------------------------
    async def _verify_otp_record(
        self,
        order_id: str,
        otp_field: str,
        otp_record: Any,
        code: str,
        label: str,
    ) -> None:
        if not code or not str(code).strip():
            raise PermissionError(f"{label} is required.")
        if isinstance(otp_record, str):
            otp_record = {"code": otp_record, "verified": False, "attempts": 0, "maxAttempts": 5}
        if not isinstance(otp_record, dict):
            raise PermissionError(f"{label} has not been generated for this order yet.")
        if otp_record.get("verified"):
            raise ValueError(f"{label} has already been verified and used.")
        if otp_record.get("locked"):
            raise PermissionError(f"{label} is locked due to too many failed attempts (5/5). Please contact support.")

        actual_code = str(otp_record.get("code", "")).strip()
        user_code = str(code).strip()
        if actual_code and hmac.compare_digest(user_code, actual_code):
            otp_record["verified"] = True
            otp_record["attempts"] = 0
            otp_record["verifiedAt"] = lifecycle.now_iso()
            return

        attempts = int(otp_record.get("attempts", 0)) + 1
        max_attempts = int(otp_record.get("maxAttempts", 5))
        otp_record["attempts"] = attempts
        otp_record["lastFailedAttemptAt"] = lifecycle.now_iso()

        is_locked = attempts >= max_attempts
        if is_locked:
            otp_record["locked"] = True

        # Persist failed attempt immediately to database to stop brute-forcing
        try:
            await database.collection(ORDERS_COLLECTION).update_one(
                {"_id": order_id},
                {"$set": {f"otp.{otp_field}": otp_record, "updatedAt": lifecycle.now_iso()}},
            )
        except Exception as exc:
            logger.warning("Failed to persist failed OTP attempt for %s: %s", order_id, exc)

        if is_locked:
            raise PermissionError(f"Maximum verification attempts ({max_attempts}) exceeded for {label}. Account/order OTP is locked for security.")

        remaining = max(0, max_attempts - attempts)
        raise PermissionError(f"Invalid {label}. {remaining} attempt(s) remaining.")

    async def verify_pickup_otp(
        self,
        order_id: str,
        otp: str,
        rider_id: str,
        rider_lat: Optional[float] = None,
        rider_lng: Optional[float] = None,
        bag_tag: Optional[str] = None,
        verified_pieces: Optional[int] = None,
        notes: Optional[str] = None,
        bag_photo_url: Optional[str] = None,
        rider_is_mock: bool = False,
        rider_accuracy: Optional[float] = None,
        require_gps: bool = False,
    ) -> Dict[str, Any]:
        """Phase 1.5 OTP: Customer gives Pickup OTP to Rider upon clothes pickup."""
        order = await lifecycle.find_order(order_id)
        if not order:
            raise LookupError(f"Order {order_id} not found")

        try:
            lifecycle.assert_rider(order, rider_id)
        except lifecycle.OrderAuthorizationError as exc:
            raise PermissionError(str(exc)) from exc

        canonical_id = lifecycle.order_id_of(order)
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
            return {"ok": True, "status": "PICKED_UP", "orderId": canonical_id, "alreadyPickedUp": True}

        # Unified Zero-Bypass Geofence & Anti-Spoof Guard
        from app.services.geofence_guard_service import evaluate_and_enforce_geofence
        geofence_status = await evaluate_and_enforce_geofence(
            order=order,
            rider_id=rider_id,
            stage="PICKUP_OTP",
            target_kind="customer",
            rider_lat=rider_lat,
            rider_lng=rider_lng,
            is_mock=rider_is_mock,
            accuracy=rider_accuracy,
            require_gps=require_gps,
            default_radius_meters=250.0,
        )

        otp_dict = order.get("otp") or {}
        pickup_record = otp_dict.get("pickup")
        if not pickup_record:
            pickup_code = order.get("pickupOtp")
            if not pickup_code:
                raise PermissionError("Pickup OTP has not been generated for this order yet.")
            pickup_record = {"code": str(pickup_code), "attempts": 0, "verified": False}
        elif isinstance(pickup_record, str):
            pickup_record = {"code": pickup_record, "attempts": 0, "verified": False}
        await self._verify_otp_record(canonical_id, "pickup", pickup_record, otp, "Customer Pickup OTP")

        now = lifecycle.now_iso()
        order_set_updates: Dict[str, Any] = {
            "status": lifecycle.PICKED_UP,
            "pickupOtpVerified": True,
            "otp.pickup": pickup_record,
            "geofence.pickup": geofence_status,
            "pickedAt": now,
            "updatedAt": now,
        }

        # Option 4: Record Doorstep Item Count and Bag Seal Tag
        clean_tag = (bag_tag or "").strip().upper()
        if clean_tag or verified_pieces is not None:
            items = order.get("items") or []
            expected_pieces = sum(int(it.get("quantity") or it.get("qty") or 1) for it in items)
            final_pieces = int(verified_pieces) if verified_pieces is not None else expected_pieces
            doorstep_record = {
                "verified": True,
                "verifiedAt": now,
                "verifiedBy": rider_id,
                "bagTag": clean_tag,
                "piecesPickedUp": final_pieces,
                "expectedPieces": expected_pieces,
                "hasDiscrepancy": bool(final_pieces != expected_pieces or notes),
                "notes": notes or "",
                "bagPhotoUrl": bag_photo_url or "",
                "customerConfirmed": True,
            }
            order_set_updates["garmentVerification.doorstepPickup"] = doorstep_record
            order_set_updates["doorstepPiecesVerified"] = True
            if clean_tag:
                order_set_updates["bagTag"] = clean_tag

        await database.collection(ORDERS_COLLECTION).update_one(
            {"_id": canonical_id},
            {"$set": order_set_updates},
        )
        ride_updates: Dict[str, Any] = {"status": "PICKED_UP", "otp.pickup": pickup_record, "updatedAt": now}
        if clean_tag:
            ride_updates["bagTag"] = clean_tag
        await database.collection(RIDES_COLLECTION).update_one(
            {"orderId": canonical_id, "rideType": "pickup"},
            {"$set": ride_updates},
        )

        updated = await lifecycle.find_order(canonical_id)
        if updated:
            await lifecycle.record_event(
                updated,
                "PICKED_UP",
                actor_id=rider_id,
                actor_role="rider",
                metadata={"pickupOtpVerified": True},
                at=now,
            )
            await broadcast_order_event(EVENT_ORDER_PICKED_UP, updated)

            # Trigger Automations: Milestone Broadcast & Laundry SLA Calculation
            try:
                from app.services.automation_service import automation_service
                await automation_service.broadcast_lifecycle_milestone(canonical_id, "picked_up")
                await automation_service.schedule_laundry_sla(canonical_id)
            except Exception as auto_err:
                logger.debug(f"[Automation] Pickup hook error: {auto_err}")
        return {"ok": True, "status": "PICKED_UP", "orderId": canonical_id}

    async def verify_handover_otp(self, order_id: str, otp: str, partner_id: str) -> Dict[str, Any]:
        """Phase 2 OTP: Rider hands over laundry bag to Partner Store."""
        order = await lifecycle.find_order(order_id)
        if not order:
            raise LookupError(f"Order {order_id} not found")

        try:
            lifecycle.assert_partner(order, partner_id)
        except lifecycle.OrderAuthorizationError as exc:
            raise PermissionError(str(exc)) from exc

        canonical_id = lifecycle.order_id_of(order)
        otp_dict = order.get("otp") or {}
        handover_record = otp_dict.get("handover")
        if not handover_record:
            handover_code = order.get("handoverOtp")
            if not handover_code:
                raise PermissionError("Store Handover OTP has not been generated for this order yet.")
            handover_record = {"code": str(handover_code), "attempts": 0, "verified": False}
        await self._verify_otp_record(canonical_id, "handover", handover_record, otp, "Store Handover OTP")

        now = lifecycle.now_iso()

        # 1. Fetch Pickup Ride & resolve Payout Mode (Single-Rider Round-Trip vs Legacy Per-Leg)
        ride_1 = await database.find_one(RIDES_COLLECTION, {"orderId": canonical_id, "rideType": "pickup"})
        pickup_rider_id = str((ride_1 or {}).get("riderId") or order.get("assignedRiderId") or order.get("riderId") or "")
        from app.services.distance_rate_engine import distance_rate_engine
        rate_cfg = distance_rate_engine.get_config()
        is_express_order = bool(order.get("isExpress") or (order.get("pickup") or {}).get("express"))
        single_rider_mode = bool(
            order.get("singleRiderMode")
            if order.get("singleRiderMode") is not None
            else (
                (ride_1 or {}).get("singleRiderMode")
                if (ride_1 or {}).get("singleRiderMode") is not None
                else (rate_cfg.get("singleRiderMode", True) and is_express_order)
            )
        )
        round_trip_total = float(
            order.get("roundTripTotalFare")
            or (ride_1 or {}).get("roundTripTotalFare")
            or (ride_1 or {}).get("fare")
            or (ride_1 or {}).get("estimatedEarning")
            or 40.0
        )
        opt_pk_pct = float(rate_cfg.get("optOutPickupSharePercent", 40.0))
        pickup_leg_unlock_fare = float(
            order.get("pickupLegPayout")
            or (ride_1 or {}).get("pickupLegPayout")
            or round(round_trip_total * (opt_pk_pct / 100.0), 2)
        )
        pickup_fare = round_trip_total

        # 2. 2-Speed Payout Model:
        #    - Express Single-Rider Mode: lock 100% until Delivery OTP
        #    - Standard 24-48h Split-Leg Unlock: credit Leg 1 immediately at Handover OTP, remaining Leg 2 at Delivery OTP
        if pickup_rider_id:
            try:
                from app.db.rider_repositories import rider_wallet_repository, rider_notification_repository
                code_str = order.get("code") or canonical_id[:8]
                if single_rider_mode:
                    await rider_earnings_ledger.record_entry(
                        order_id=canonical_id,
                        rider_id=pickup_rider_id,
                        trip_type="ROUND_TRIP_PICKUP",
                        base_earning=pickup_fare,
                        deduction=0.0,
                        deduction_percentage=0.0,
                        transfer_amount=0.0,
                        final_earning=0.0,
                        reason="Store handover confirmed — full round-trip payout unlocks upon customer delivery",
                        status="PENDING_DELIVERY",
                        metadata={"handoverOtpVerified": True, "lockedRoundTripPayout": pickup_fare, "at": now},
                    )
                    await rider_notification_repository.create(
                        rider_id=pickup_rider_id,
                        title="📦 Store Drop Confirmed · Payout Locked",
                        message=f"Store handover for #{code_str} verified. Deliver clothes back to customer to unlock your full ₹{pickup_fare:.2f} payout.",
                        kind="order",
                    )
                else:
                    existing_credit = await database.find_one(
                        "rider_wallet_transactions",
                        {"$or": [{"riderId": pickup_rider_id}, {"rider_id": pickup_rider_id}], "orderCode": code_str, "kind": "pickup_fare"}
                    )
                    if not existing_credit and pickup_leg_unlock_fare > 0:
                        await rider_wallet_repository.credit(
                            rider_id=pickup_rider_id,
                            amount=pickup_leg_unlock_fare,
                            title=f"Pickup Leg 1 Unlocked · #{code_str}",
                            order_code=code_str,
                            kind="pickup_fare",
                        )
                    await rider_earnings_ledger.record_entry(
                        order_id=canonical_id,
                        rider_id=pickup_rider_id,
                        trip_type="PICKUP_LEG_1",
                        base_earning=pickup_leg_unlock_fare,
                        deduction=0.0,
                        deduction_percentage=0.0,
                        transfer_amount=0.0,
                        final_earning=pickup_leg_unlock_fare,
                        reason="Standard wash Pickup Leg 1 unlocked immediately on Store Handover OTP",
                        status="SETTLED",
                        metadata={"handoverOtpVerified": True, "pickupLegPayout": pickup_leg_unlock_fare, "at": now},
                    )
                    await rider_notification_repository.create(
                        rider_id=pickup_rider_id,
                        title="🎉 Pickup Leg 1 Credited",
                        message=f"Store handover for #{code_str} confirmed. ₹{pickup_leg_unlock_fare:.2f} unlocked now; remaining delivery leg unlocks on drop.",
                        kind="payment",
                    )
            except Exception as w_err:
                logger.error("Error settling pickup rider fare: %s", w_err)

        # 3. Dynamic Service Processing Timeline & Category Pipeline Calculation
        timeline_info = await processing_service.calculate_processing_timeline(order)

        await database.collection(ORDERS_COLLECTION).update_one(
            {"_id": canonical_id},
            {
                "$set": {
                    "status": lifecycle.PROCESSING_STARTED,
                    "previousStatus": lifecycle.STORE_DROP_CONFIRMED,
                    "storeDropConfirmed": True,
                    "storeDropConfirmedAt": now,
                    "receivedByPartnerAt": now,
                    "otp.handover": handover_record,
                    "processingTimeline": timeline_info,
                    "processingStages": timeline_info.get("stages", []),
                    "expectedReadyAt": timeline_info.get("expectedReadyAt"),
                    "processingCategory": timeline_info.get("category"),
                    "currentProcessingStage": timeline_info.get("currentStageId", "sorting"),
                    "singleRiderMode": single_rider_mode,
                    "payoutMode": "ON_ROUND_TRIP_COMPLETION" if single_rider_mode else "PER_LEG",
                    "riderPayoutStatus": "PENDING_DELIVERY" if single_rider_mode else "PICKUP_SETTLED",
                    "roundTripPendingPayout": pickup_fare if single_rider_mode else 0.0,
                    "roundTripTotalFare": pickup_fare,
                    "pickupLegSettled": not single_rider_mode,
                    "pickupLegEarning": 0.0 if single_rider_mode else pickup_fare,
                    "updatedAt": now,
                }
            },
        )
        await database.collection(RIDES_COLLECTION).update_one(
            {"orderId": canonical_id, "rideType": "pickup"},
            {
                "$set": {
                    "status": "COMPLETED",
                    "otp.handover": handover_record,
                    "droppedAtStoreAt": now,
                    "isSettled": not single_rider_mode,
                    "payoutStatus": "PENDING_DELIVERY" if single_rider_mode else "SETTLED",
                    "settledEarning": 0.0 if single_rider_mode else pickup_fare,
                    "updatedAt": now,
                }
            },
        )

        updated = await lifecycle.find_order(canonical_id)
        if updated:
            await lifecycle.record_event(
                updated,
                "STORE_DROP_CONFIRMED",
                actor_id=partner_id,
                actor_role="partner",
                metadata={"handoverOtpVerified": True, "pickupFare": pickup_fare},
                at=now,
            )
            await lifecycle.record_event(
                updated,
                "PROCESSING_STARTED",
                actor_id=partner_id,
                actor_role="partner",
                metadata={"expectedReadyAt": timeline_info.get("expectedReadyAt"), "category": timeline_info.get("category")},
                at=now,
            )
            await broadcast_order_event("STORE_DROP_CONFIRMED", updated)
            await broadcast_order_event(lifecycle.PROCESSING_STARTED, updated)
            await broadcast_order_event(
                "order.processing_started",
                updated,
                extra_data={
                    "processingTimeline": timeline_info,
                    "expectedReadyAt": timeline_info.get("expectedReadyAt"),
                },
            )
        return {"ok": True, "status": "STORE_DROP_CONFIRMED", "orderId": canonical_id, "processingTimeline": timeline_info}

    async def verify_dispatch_otp(
        self,
        order_id: str,
        otp: str,
        rider_id: str,
        rider_lat: Optional[float] = None,
        rider_lng: Optional[float] = None,
        rider_is_mock: bool = False,
        rider_accuracy: Optional[float] = None,
        require_gps: bool = False,
    ) -> Dict[str, Any]:
        """Phase 2.5 OTP: Delivery Captain enters the 4-digit Dispatch Code shared by Partner Store.
        Immediately transitions order to OUT_FOR_DELIVERY with custody transfer & Customer Delivery OTP."""
        clean_otp = str(otp or "").strip()
        if len(clean_otp) != 4 or not clean_otp.isdigit():
            raise ValueError("Please enter a valid 4-digit numeric Dispatch OTP.")

        order = await lifecycle.find_order(order_id)
        if not order:
            raise LookupError(f"Order {order_id} not found")

        try:
            lifecycle.assert_rider(order, rider_id)
        except lifecycle.OrderAuthorizationError as exc:
            raise PermissionError(str(exc)) from exc

        canonical_id = lifecycle.order_id_of(order)
        current_status = lifecycle.order_status(order)

        if current_status in (lifecycle.OUT_FOR_DELIVERY, lifecycle.DELIVERY_OTP_PENDING) and order.get("dispatchOtpVerified"):
            return {"ok": True, "status": "OUT_FOR_DELIVERY", "orderId": canonical_id, "alreadyDispatched": True}

        allowed_dispatch_statuses = {
            lifecycle.READY,
            lifecycle.READY_FOR_DELIVERY,
            lifecycle.COMPLETED,
            lifecycle.DELIVERY_RIDER_ASSIGNING,
            lifecycle.DELIVERY_RIDER_ASSIGNED,
            lifecycle.DELIVERY_RIDER_2_ASSIGNED,
            lifecycle.DELIVERY_RIDER_ACCEPTED,
            lifecycle.DISPATCH_OTP_PENDING,
            "dispatch_otp_pending",
        }
        if current_status not in allowed_dispatch_statuses:
            raise ValueError(f"Order cannot be dispatched right now (current stage: {current_status}).")

        otp_dict = dict(order.get("otp") or {})
        dispatch_record = otp_dict.get("dispatch")
        if not dispatch_record:
            dispatch_code = (
                order.get("dispatchOtp")
                or (order.get("reassignment") or {}).get("dispatchOtp")
                or (order.get("reassignment") or {}).get("handoverOtp")
            )
            if not dispatch_code:
                ride_doc = await database.find_one(
                    RIDES_COLLECTION,
                    {"orderId": canonical_id, "rideType": {"$in": ["delivery", "handover_delivery"]}},
                )
                if ride_doc:
                    disp_val = (ride_doc.get("otp") or {}).get("dispatch")
                    if isinstance(disp_val, dict):
                        dispatch_code = disp_val.get("code")
                    elif isinstance(disp_val, str) and disp_val.strip():
                        dispatch_code = disp_val.strip()
            if not dispatch_code:
                raise ValueError("Dispatch OTP has not been generated for this order yet. Ensure order is packed & ready for delivery.")
            dispatch_record = {"code": str(dispatch_code), "attempts": 0, "maxAttempts": 5, "verified": False}
        elif isinstance(dispatch_record, dict):
            dispatch_record = dict(dispatch_record)

        await self._verify_otp_record(canonical_id, "dispatch", dispatch_record, clean_otp, "Partner Dispatch OTP")
        now = lifecycle.now_iso()
        dispatch_record["verified"] = True
        dispatch_record["verifiedAt"] = now
        dispatch_record["verifiedBy"] = rider_id

        # Ensure Customer Delivery OTP exists cleanly before going Out for Delivery
        delivery_record = otp_dict.get("delivery")
        if not isinstance(delivery_record, dict) or not delivery_record.get("code"):
            d_code = str(order.get("deliveryOtp") or "").strip()
            if len(d_code) != 4 or not d_code.isdigit():
                delivery_record = create_otp_record()
            else:
                delivery_record = create_otp_record(code=d_code)

        # Unified Zero-Bypass Geofence check against Partner Store
        from app.services.geofence_guard_service import evaluate_and_enforce_geofence
        geo_dispatch = await evaluate_and_enforce_geofence(
            order=order,
            rider_id=rider_id,
            stage="DISPATCH_OTP",
            target_kind="partner",
            rider_lat=rider_lat,
            rider_lng=rider_lng,
            is_mock=rider_is_mock,
            accuracy=rider_accuracy,
            require_gps=require_gps,
            default_radius_meters=350.0,
        )
        proximity_meters = geo_dispatch.get("distanceMeters")
        proximity_verified = bool(geo_dispatch.get("verified", True))
        if not proximity_verified:
            logger.warning(
                "Dispatch custody note: Captain %s verified Dispatch OTP %s for order %s at %sm from store",
                rider_id, clean_otp, canonical_id, proximity_meters,
            )

        partner_id = str(
            (order.get("partner") or {}).get("id")
            or order.get("partnerId")
            or order.get("partner_id")
            or ""
        )
        custody_audit = {
            "handshakeType": "RIDER_ENTERED_STORE_DISPATCH_OTP",
            "dispatchOtpVerified": True,
            "proximityVerified": proximity_verified,
            "proximityMeters": proximity_meters,
            "verifiedAt": now,
            "riderId": rider_id,
            "partnerId": partner_id,
        }

        sla_timer = self._active_timers.pop(f"store_sla_{canonical_id}", None)
        if sla_timer:
            sla_timer.cancel()

        await database.collection(ORDERS_COLLECTION).update_one(
            {"_id": canonical_id},
            {
                "$set": {
                    "status": lifecycle.OUT_FOR_DELIVERY,
                    "otp.dispatch": dispatch_record,
                    "otp.delivery": delivery_record,
                    "deliveryOtp": str(delivery_record.get("code") or ""),
                    "dispatchOtpVerified": True,
                    "riderDeliveryOptOut": False,
                    "reassignmentRequired": False,
                    "custodyAudit": custody_audit,
                    "dispatchedAt": now,
                    "dispatchVerifiedAt": now,
                    "dispatchVerifiedBy": rider_id,
                    "custody": "rider",
                    "assignedRiderId": rider_id,
                    "deliveryRiderId": rider_id,
                    "riderId": rider_id,
                    "updatedAt": now,
                }
            },
        )
        await database.collection(RIDES_COLLECTION).update_one(
            {"orderId": canonical_id, "rideType": {"$in": ["delivery", "handover_delivery"]}},
            {
                "$set": {
                    "status": "OUT_FOR_DELIVERY",
                    "riderId": rider_id,
                    "otp.dispatch": dispatch_record,
                    "custodyAudit": custody_audit,
                    "updatedAt": now,
                }
            },
        )

        updated = await lifecycle.find_order(canonical_id)
        if updated:
            await lifecycle.record_event(
                updated,
                "OUT_FOR_DELIVERY",
                actor_id=rider_id,
                actor_role="rider",
                metadata={"dispatchOtpVerified": True, "proximityMeters": proximity_meters},
                at=now,
            )
            await broadcast_order_event(
                EVENT_ORDER_OUT_FOR_DELIVERY,
                updated,
                extra_data={"status": "out_for_delivery", "dispatchOtpVerified": True, "dispatchedAt": now},
            )
            await broadcast_order_event(
                "order.dispatch_verified",
                updated,
                extra_data={"status": "out_for_delivery", "dispatchOtpVerified": True, "dispatchedAt": now},
            )
            await broadcast_order_event(
                "order.status_changed",
                updated,
                extra_data={"status": "out_for_delivery", "dispatchOtpVerified": True, "dispatchedAt": now},
            )
        return {"ok": True, "status": "OUT_FOR_DELIVERY", "orderId": canonical_id}

    async def verify_partner_dispatch_otp(self, order_id: str, otp: str, partner_id: str) -> Dict[str, Any]:
        """Partner verifies the 4-digit Dispatch OTP told by Delivery Captain (Rider 2).
        Custody transfers from Partner Store to Captain, advancing order to OUT_FOR_DELIVERY.
        Without this verification, Partner CANNOT handover clean laundry to Captain.
        """
        clean_otp = str(otp or "").strip()
        if len(clean_otp) != 4 or not clean_otp.isdigit():
            raise ValueError("Please enter a valid 4-digit numeric Dispatch OTP.")

        order = await lifecycle.find_order(order_id)
        if not order:
            raise LookupError(f"Order {order_id} not found")

        try:
            lifecycle.assert_partner(order, partner_id)
        except lifecycle.OrderAuthorizationError as exc:
            raise PermissionError(str(exc)) from exc

        canonical_id = lifecycle.order_id_of(order)
        otp_dict = order.get("otp") or {}
        dispatch_record = otp_dict.get("dispatch")
        if not dispatch_record:
            dispatch_code = (
                order.get("dispatchOtp")
                or (order.get("reassignment") or {}).get("dispatchOtp")
                or (order.get("reassignment") or {}).get("handoverOtp")
            )
            if not dispatch_code:
                ride_doc = await database.find_one(
                    RIDES_COLLECTION,
                    {"orderId": canonical_id, "rideType": {"$in": ["delivery", "handover_delivery"]}},
                )
                if ride_doc:
                    disp_val = (ride_doc.get("otp") or {}).get("dispatch")
                    if isinstance(disp_val, dict):
                        dispatch_code = disp_val.get("code")
                    elif isinstance(disp_val, str) and disp_val.strip():
                        dispatch_code = disp_val.strip()
            if not dispatch_code:
                raise ValueError("Dispatch OTP has not been generated for this order yet. Ensure order is packed & ready for delivery.")
            dispatch_record = {"code": str(dispatch_code), "attempts": 0, "verified": False}

        await self._verify_otp_record(canonical_id, "dispatch", dispatch_record, clean_otp, "Partner Dispatch OTP")
        dispatch_record["verified"] = True

        now = lifecycle.now_iso()
        assigned_rider_id = order.get("assignedRiderId") or order.get("riderId") or order.get("deliveryRiderId")
        if not assigned_rider_id:
            dl_ride = await database.find_one(
                RIDES_COLLECTION,
                {"orderId": canonical_id, "rideType": {"$in": ["delivery", "handover_delivery"]}},
            )
            if dl_ride and dl_ride.get("riderId"):
                assigned_rider_id = dl_ride.get("riderId")
            elif not order.get("riderDeliveryOptOut") and not order.get("reassignmentRequired"):
                pk_ride = await database.find_one(
                    RIDES_COLLECTION,
                    {"orderId": canonical_id, "rideType": "pickup"},
                )
                if pk_ride and pk_ride.get("riderId"):
                    assigned_rider_id = pk_ride.get("riderId")
                elif order.get("originalRiderId"):
                    assigned_rider_id = str(order.get("originalRiderId"))

        # Point 4: Physical Garment Custody Security - GPS Proximity Check
        proximity_meters = None
        proximity_verified = True
        try:
            partner_profile = await database.find_one("partner_profiles", {"$or": [{"_id": partner_id}, {"partnerId": partner_id}]})
            store_lat = float((partner_profile or {}).get("latitude") or 0.0)
            store_lng = float((partner_profile or {}).get("longitude") or 0.0)

            rider_loc = None
            if assigned_rider_id:
                rider_loc = await database.find_one("rider_locations", {"$or": [{"rider_id": assigned_rider_id}, {"riderId": assigned_rider_id}]})
                if not rider_loc:
                    rider_loc = await database.find_one("riders", {"$or": [{"_id": assigned_rider_id}, {"rider_id": assigned_rider_id}]})

            rider_lat = float((rider_loc or {}).get("lat") or (rider_loc or {}).get("latitude") or 0.0)
            rider_lng = float((rider_loc or {}).get("lng") or (rider_loc or {}).get("longitude") or 0.0)

            if store_lat and store_lng and rider_lat and rider_lng:
                dist_km = haversine_distance_km(store_lat, store_lng, rider_lat, rider_lng)
                proximity_meters = round(dist_km * 1000.0, 1)
                proximity_verified = proximity_meters <= 350.0
                if not proximity_verified:
                    logger.warning(
                        "Garment custody warning: Dispatch OTP verified for order %s but Captain %s is %sm away from store %s",
                        canonical_id, assigned_rider_id, proximity_meters, partner_id,
                    )
        except Exception as exc:
            logger.warning("Proximity calculation fallback: %s", exc)

        custody_audit = {
            "handshakeType": "GEO_OTP_MUTUAL",
            "dispatchOtpVerified": True,
            "proximityVerified": proximity_verified,
            "proximityMeters": proximity_meters,
            "verifiedAt": now,
            "riderId": assigned_rider_id,
            "partnerId": partner_id,
        }

        sla_timer = self._active_timers.pop(f"store_sla_{canonical_id}", None)
        if sla_timer:
            sla_timer.cancel()

        # Update order status to OUT_FOR_DELIVERY and set custody & rider assignment
        order_update_fields: Dict[str, Any] = {
            "status": lifecycle.OUT_FOR_DELIVERY,
            "otp.dispatch": dispatch_record,
            "dispatchOtpVerified": True,
            "riderDeliveryOptOut": False,
            "reassignmentRequired": False,
            "custodyAudit": custody_audit,
            "dispatchedAt": now,
            "custody": "rider",
            "updatedAt": now,
        }
        if assigned_rider_id:
            order_update_fields["assignedRiderId"] = assigned_rider_id
            order_update_fields["deliveryRiderId"] = assigned_rider_id
            order_update_fields["riderId"] = assigned_rider_id
        await database.collection(ORDERS_COLLECTION).update_one(
            {"_id": canonical_id},
            {"$set": order_update_fields},
        )
        ride_update_fields: Dict[str, Any] = {
            "status": "OUT_FOR_DELIVERY",
            "otp.dispatch": dispatch_record,
            "custodyAudit": custody_audit,
            "updatedAt": now,
        }
        if assigned_rider_id:
            ride_update_fields["riderId"] = assigned_rider_id
        await database.collection(RIDES_COLLECTION).update_one(
            {"orderId": canonical_id, "rideType": {"$in": ["delivery", "handover_delivery"]}},
            {"$set": ride_update_fields},
        )

        updated = await lifecycle.find_order(canonical_id)
        if updated:
            await lifecycle.record_event(
                updated,
                "OUT_FOR_DELIVERY",
                actor_id=partner_id,
                actor_role="partner",
                metadata={"dispatchedToRider": assigned_rider_id, "dispatchOtpVerified": True},
                at=now,
            )
            await broadcast_order_event(EVENT_ORDER_OUT_FOR_DELIVERY, updated)
            await broadcast_order_event(
                "order.dispatch_verified",
                updated,
                extra_data={
                    "status": "out_for_delivery",
                    "dispatchOtpVerified": True,
                    "dispatchedToRider": assigned_rider_id,
                    "assignedRiderId": assigned_rider_id,
                },
            )
            await broadcast_order_event(
                "order.status_changed",
                updated,
                extra_data={
                    "status": "out_for_delivery",
                    "dispatchOtpVerified": True,
                    "assignedRiderId": assigned_rider_id,
                },
            )
            if assigned_rider_id:
                try:
                    from app.core.fcm import send_fcm_push
                    asyncio.create_task(
                        send_fcm_push(
                            [str(assigned_rider_id)],
                            title="",
                            body="",
                            data={
                                "orderId": str(canonical_id),
                                "orderCode": str(updated.get("code") or updated.get("orderCode") or canonical_id[:8]),
                                "role": "rider",
                                "kind": "order-stop-ring",
                                "type": "order.stop_ring",
                            },
                            role="rider",
                        )
                    )
                except Exception:
                    pass

            from app.services.partner_activity_logger import log_partner_activity
            import asyncio
            asyncio.create_task(
                log_partner_activity(
                    partner_id=partner_id,
                    category="orders",
                    event="OUT_FOR_DELIVERY",
                    title=f"Handover Complete #{order.get('code', canonical_id[:8])}",
                    description=f"Dispatch OTP verified. Laundry successfully handed over to Delivery Captain ({assigned_rider_id or 'Captain'}).",
                    actor="Partner",
                    order_id=canonical_id,
                    order_code=order.get("code"),
                    tone="success",
                )
            )

        return {
            "ok": True,
            "status": lifecycle.OUT_FOR_DELIVERY,
            "orderId": canonical_id,
            "dispatchedTo": assigned_rider_id,
            "custody": "rider",
            "dispatchOtpVerified": True,
            "message": "Dispatch OTP verified. Package custody transferred to Delivery Captain.",
        }

    async def verify_delivery_otp(
        self,
        order_id: str,
        otp: str,
        rider_id: str,
        rider_lat: Optional[float] = None,
        rider_lng: Optional[float] = None,
        garment_verified: bool = True,
        verified_pieces: Optional[int] = None,
        require_payment_confirmed: bool = False,
        cash_collected: bool = False,
        rider_is_mock: bool = False,
        rider_accuracy: Optional[float] = None,
        require_gps: bool = False,
    ) -> Dict[str, Any]:
        """Phase 3 OTP: Customer provides final Delivery OTP to Rider at doorstep."""
        clean_otp = str(otp or "").strip()
        if len(clean_otp) != 4 or not clean_otp.isdigit():
            raise ValueError("Please enter a valid 4-digit numeric Customer Delivery OTP.")

        order = await lifecycle.find_order(order_id)
        if not order:
            raise LookupError(f"Order {order_id} not found")

        try:
            lifecycle.assert_rider(order, rider_id)
        except lifecycle.OrderAuthorizationError as exc:
            raise PermissionError(str(exc)) from exc

        canonical_id = lifecycle.order_id_of(order)
        current_status = lifecycle.order_status(order)
        if current_status in (lifecycle.DELIVERED, lifecycle.COMPLETED):
            return {
                "ok": True,
                "status": "DELIVERED",
                "canonicalStatus": lifecycle.DELIVERED,
                "statusLabel": lifecycle.get_status_label(lifecycle.DELIVERED),
                "orderId": canonical_id,
                "alreadyDelivered": True,
            }

        # Security Gate: Order must have completed pickup, cleaning, and Store Dispatch OTP handover
        allowed_delivery_statuses = (
            lifecycle.OUT_FOR_DELIVERY,
            lifecycle.DELIVERY_OTP_PENDING,
            lifecycle.DISPATCH_OTP_VERIFIED,
            "arrived_at_customer",
        )
        if current_status not in allowed_delivery_statuses and not order.get("dispatchOtpVerified"):
            if current_status in (lifecycle.READY_FOR_DELIVERY, lifecycle.READY, "dispatch_otp_pending"):
                raise PermissionError("Cannot complete delivery: Order has not been handed over from partner store with Dispatch OTP.")
            raise ValueError(f"Cannot complete delivery while order is in stage '{current_status}'.")

        # Payment-First Gate: Online orders or explicit payment-gated calls must settle payment before Delivery OTP
        pay_block = order.get("payment") or {}
        pay_mode = str(order.get("paymentMode") or pay_block.get("mode") or "cod").lower().strip()
        is_paid_already = bool(
            pay_block.get("paid")
            or str(order.get("paymentStatus") or "").lower() == "paid"
            or order.get("cashCollectedByRider")
            or cash_collected
            or pay_mode == "wallet"
        )
        is_online_mode = pay_mode in ("online", "upi", "razorpay", "razorpay_qr", "razorpay_upi")
        if (require_payment_confirmed or is_online_mode) and not is_paid_already:
            raise ValueError("Payment pending! Collect Razorpay UPI or Cash before verifying Delivery OTP.")

        # Unified Zero-Bypass Geofence Guard at Customer Doorstep
        from app.services.geofence_guard_service import evaluate_and_enforce_geofence
        geofence_status = await evaluate_and_enforce_geofence(
            order=order,
            rider_id=rider_id,
            stage="DELIVERY_OTP",
            target_kind="customer",
            rider_lat=rider_lat,
            rider_lng=rider_lng,
            is_mock=rider_is_mock,
            accuracy=rider_accuracy,
            require_gps=require_gps,
            default_radius_meters=250.0,
        )

        otp_dict = order.get("otp") or {}
        delivery_record = otp_dict.get("delivery")
        if delivery_record and isinstance(delivery_record, dict) and delivery_record.get("verified"):
            return {
                "ok": True,
                "status": "DELIVERED",
                "canonicalStatus": lifecycle.DELIVERED,
                "statusLabel": lifecycle.get_status_label(lifecycle.DELIVERED),
                "orderId": canonical_id,
                "alreadyDelivered": True,
            }

        if not delivery_record:
            delivery_code = order.get("deliveryOtp")
            if not delivery_code:
                raise PermissionError("Customer Delivery OTP has not been generated for this order yet.")
            delivery_record = {"code": str(delivery_code), "attempts": 0, "verified": False}
        elif isinstance(delivery_record, str):
            delivery_record = {"code": delivery_record, "attempts": 0, "verified": False}

        await self._verify_otp_record(canonical_id, "delivery", delivery_record, clean_otp, "Customer Delivery OTP")

        now = lifecycle.now_iso()

        # Dual-Stage Garment Verification (Checkpoint 2: Doorstep Delivery)
        intake_info = (order.get("garmentVerification") or {}).get("storeIntake") or {}
        default_count = intake_info.get("totalReceivedPieces") or sum(
            int(it.get("quantity") or it.get("qty") or 1) for it in (order.get("items") or [])
        )
        delivered_count = verified_pieces if verified_pieces is not None else default_count

        doorstep_record = {
            "verified": bool(garment_verified),
            "piecesDelivered": delivered_count,
            "verifiedAt": now,
            "verifiedBy": rider_id,
            "customerConfirmed": True,
        }

        await database.collection(ORDERS_COLLECTION).update_one(
            {"_id": canonical_id},
            {
                "$set": {
                    "status": lifecycle.DELIVERED,
                    "deliveryRiderId": rider_id,
                    "deliveryOtpVerified": True,
                    "otp.delivery": delivery_record,
                    "geofence.delivery": geofence_status,
                    "garmentVerification.doorstepDelivery": doorstep_record,
                    "doorstepPiecesVerified": True,
                    "deliveredAt": now,
                    "completedAt": now,
                    "updatedAt": now,
                    "paymentStatus": "paid",
                    "payment.paid": True,
                    "payment.status": "paid",
                }
            },
        )
        await database.collection(RIDES_COLLECTION).update_one(
            {"orderId": canonical_id, "rideType": "delivery"},
            {
                "$set": {
                    "status": "COMPLETED",
                    "otp.delivery": delivery_record,
                    "completedAt": now,
                    "updatedAt": now,
                }
            },
        )

        # Record COD collected cash accurately:
        # Own-Fleet Store Staff COD stays in Partner shop settlement (never blocks rider floatingCash limit).
        is_own_fleet = bool(
            order.get("usesOwnRiders")
            or order.get("deliveryFleetMode") == "partner_own_fleet"
        )
        if not is_own_fleet and rider_id:
            r_prof = await database.find_one("rider_profiles", {"$or": [{"_id": rider_id}, {"riderId": rider_id}]}) or {}
            if str(r_prof.get("riderType") or "").lower() == "partner_own_fleet":
                is_own_fleet = True

        pay_mode = str(order.get("paymentMode") or (order.get("payment") or {}).get("mode") or "").lower()
        if pay_mode in ("cod", "cash", "cash_on_delivery") and rider_id and not order.get("cashCollectedByRider") and not order.get("codCollectedByPartner"):
            collected_amount = float(
                (order.get("totals") or {}).get("grandTotal")
                or (order.get("pricing") or {}).get("finalTotal")
                or order.get("total_amount")
                or order.get("amount")
                or 0.0
            )
            if collected_amount > 0:
                if is_own_fleet:
                    await database.collection(ORDERS_COLLECTION).update_one(
                        {"_id": canonical_id},
                        {
                            "$set": {
                                "codCollectedByPartner": True,
                                "codCashWithPartner": round(collected_amount, 2),
                                "ownRiderCashCollectedBy": rider_id,
                                "cashCollectedByRider": False,
                                "cashCollectedAmount": collected_amount,
                                "cashCollectedAt": now,
                                "paymentStatus": "paid",
                                "paymentMode": "cash",
                                "updatedAt": now,
                            }
                        },
                    )
                    logger.info("Own-Fleet Staff %s collected COD cash ₹%.2f (recorded to Partner settlement)", rider_id, collected_amount)
                else:
                    await database.collection(RIDERS_COLLECTION).update_one(
                        {"$or": [{"_id": rider_id}, {"riderId": rider_id}]},
                        {"$inc": {"floatingCash": collected_amount, "cashInHand": collected_amount}},
                    )
                    await database.collection(ORDERS_COLLECTION).update_one(
                        {"_id": canonical_id},
                        {
                            "$set": {
                                "cashCollectedByRider": True,
                                "cashCollectedAmount": collected_amount,
                                "cashCollectedAt": now,
                                "paymentStatus": "paid",
                                "paymentMode": "cash",
                                "updatedAt": now,
                            }
                        },
                    )
                    logger.info("Captain %s collected COD cash: ₹%.2f (added to floating cash)", rider_id, collected_amount)
            # Ensure unified order_financials reflects collected/paid state immediately
            try:
                from app.services.unified_finance_service import unified_finance_service
                fin_doc = await database.find_one("order_financials", {"_id": canonical_id})
                if fin_doc and str(fin_doc.get("paymentStatus") or "").upper() != "PAID":
                    await unified_finance_service.record_payment_received(
                        order_id=canonical_id,
                        payment_id=f"cod-deliv-{canonical_id[:12]}",
                        gateway=("PARTNER_OWN_FLEET_COD" if is_own_fleet else "cod"),
                        method="COD",
                        amount_paid=collected_amount,
                    )
            except Exception as sync_fin_err:
                logger.warning("Failed syncing order_financials payment on COD delivery for %s: %s", canonical_id, sync_fin_err)

        if is_own_fleet:
            await database.collection(ORDERS_COLLECTION).update_one(
                {"_id": canonical_id},
                {
                    "$set": {
                        "riderPayoutStatus": "NOT_APPLICABLE_OWN_FLEET",
                        "roundTripSettled": True,
                        "roundTripPendingPayout": 0.0,
                        "updatedAt": now,
                    }
                },
            )
        else:
            # Settle Full Round-Trip Payout (1-Rider Mode) or Reassigned Delivery Share
            ride_1 = await database.find_one(RIDES_COLLECTION, {"orderId": canonical_id, "rideType": "pickup"})
            ride_2 = await database.find_one(RIDES_COLLECTION, {"orderId": canonical_id, "rideType": {"$in": ["delivery", "handover_delivery"]}})
            from app.services.distance_rate_engine import distance_rate_engine
            rate_cfg = distance_rate_engine.get_config()
            single_rider_mode = bool(
                order.get("singleRiderMode")
                if order.get("singleRiderMode") is not None
                else ((ride_2 or {}).get("singleRiderMode") if (ride_2 or {}).get("singleRiderMode") is not None else rate_cfg.get("singleRiderMode", True))
            )

            reassignment_pool = float(order.get("reassignmentPool") or (ride_2 or {}).get("extraBonusAmount") or 0.0)
            is_reassigned_delivery = bool(
                reassignment_pool > 0
                or order.get("isReassigned")
                or order.get("riderDeliveryOptOut")
                or (ride_2 or {}).get("isReassigned")
            )

            stored_fare = float((ride_2 or {}).get("fare") or (ride_2 or {}).get("estimatedEarning") or order.get("roundTripTotalFare") or (ride_1 or {}).get("roundTripTotalFare") or 40.0)
            base_delivery = float((ride_2 or {}).get("baseFare") or (ride_2 or {}).get("baseDeliveryPayout") or (
                stored_fare - reassignment_pool if is_reassigned_delivery and reassignment_pool > 0 and stored_fare > reassignment_pool else stored_fare
            ))

            if is_reassigned_delivery:
                if single_rider_mode and reassignment_pool <= 0:
                    final_delivery_payout = float((ride_2 or {}).get("deliveryLegPayout") or stored_fare)
                    payout_title = f"Reassigned Delivery Share (60%) · #{order.get('code')}"
                    reason_str = "Reassigned delivery completed successfully (60% fixed pool share)"
                    transfer_amt = 0.0
                    payout_kind = "delivery_fare"
                    ref_id = f"delivery_fare_{canonical_id}_{rider_id}"
                else:
                    final_delivery_payout = round(base_delivery + reassignment_pool, 2)
                    payout_title = f"Delivery Fare + Reassignment Bonus (+₹{reassignment_pool:.2f}) · #{order.get('code')}"
                    reason_str = f"Reassigned delivery completed successfully (+20% bonus pool ₹{reassignment_pool:.2f} transferred)"
                    transfer_amt = reassignment_pool
                    payout_kind = "delivery_fare"
                    ref_id = f"delivery_fare_{canonical_id}_{rider_id}"
            elif single_rider_mode:
                round_trip_total = float(order.get("roundTripTotalFare") or (ride_1 or {}).get("roundTripTotalFare") or stored_fare)
                final_delivery_payout = round_trip_total
                payout_title = f"Full Round-Trip Fare (100%) · #{order.get('code')}"
                reason_str = "Complete pickup & doorstep delivery round-trip settled (100%)"
                transfer_amt = 0.0
                payout_kind = "round_trip_fare"
                ref_id = f"round_trip_fare_{canonical_id}_{rider_id}"
            else:
                round_trip_total = float(order.get("roundTripTotalFare") or (ride_1 or {}).get("roundTripTotalFare") or stored_fare or base_delivery)
                same_as_pickup = bool(
                    ride_1 and str((ride_1 or {}).get("riderId") or "") == str(rider_id or "")
                )
                if same_as_pickup and round_trip_total > 0:
                    final_delivery_payout = round_trip_total
                    payout_title = f"Delivery Leg 2 Settled · #{order.get('code')}"
                    reason_str = "Doorstep delivery Leg 2 completed successfully (remaining round-trip balance unlocked)"
                else:
                    final_delivery_payout = float(order.get("deliveryLegPayout") or (ride_2 or {}).get("deliveryLegPayout") or base_delivery)
                    payout_title = f"Delivery Leg Fare (100% full) · #{order.get('code')}"
                    reason_str = "Doorstep delivery completed successfully"
                transfer_amt = 0.0
                payout_kind = "delivery_fare"
                ref_id = f"delivery_fare_{canonical_id}_{rider_id}"

            if rider_id:
                try:
                    from app.db.rider_repositories import rider_wallet_repository, rider_notification_repository
                    code_str = order.get("code") or canonical_id[:8]
                    prior_txns = await database.find_many(
                        "rider_wallet_transactions",
                        {"$or": [{"riderId": rider_id}, {"rider_id": rider_id}], "$or": [{"orderId": canonical_id}, {"orderCode": code_str}]},
                    )
                    already_settled_rt = any(
                        str(tx.get("kind") or "").lower() == "round_trip_fare" or str(tx.get("referenceId") or "") == ref_id
                        for tx in (prior_txns or [])
                    )
                    prior_pickup_paid = sum(
                        float(tx.get("amount") or 0.0)
                        for tx in (prior_txns or [])
                        if str(tx.get("kind") or "").lower() == "pickup_fare"
                    )
                    net_credit_now = 0.0 if already_settled_rt else max(0.0, round(final_delivery_payout - prior_pickup_paid, 2))

                    if net_credit_now > 0:
                        await rider_wallet_repository.credit(
                            rider_id=rider_id,
                            amount=net_credit_now,
                            title=payout_title,
                            order_code=code_str,
                            order_id=canonical_id,
                            kind=payout_kind,
                            reference_id=ref_id,
                        )
                    ledger_base_earning = (
                        base_delivery
                        if (is_reassigned_delivery and transfer_amt > 0)
                        else final_delivery_payout
                    )
                    await rider_earnings_ledger.record_entry(
                        order_id=canonical_id,
                        rider_id=rider_id,
                        trip_type="ROUND_TRIP" if (single_rider_mode and not is_reassigned_delivery) else "DELIVERY",
                        base_earning=ledger_base_earning,
                        deduction=0.0,
                        deduction_percentage=0.0,
                        transfer_amount=transfer_amt,
                        final_earning=net_credit_now,
                        reason=reason_str,
                        status="SETTLED",
                        metadata={"deliveryOtpVerified": True, "singleRiderMode": single_rider_mode, "at": now},
                    )
                    await rider_notification_repository.create(
                        rider_id=rider_id,
                        title="🎉 Full Round-Trip Settled (100%)" if (single_rider_mode and not is_reassigned_delivery) else "🎉 Delivery Leg Settled",
                        message=(
                            f"Order #{code_str} delivered! Full round-trip payout ₹{final_delivery_payout:.2f} credited to your wallet."
                            if (single_rider_mode and not is_reassigned_delivery)
                            else f"Delivery for order #{code_str} completed. ₹{net_credit_now:.2f} credited to your wallet in full."
                        ),
                        kind="payment",
                    )
                    await database.collection(ORDERS_COLLECTION).update_one(
                        {"_id": canonical_id},
                        {"$set": {"riderPayoutStatus": "SETTLED", "roundTripSettled": True, "roundTripPendingPayout": 0.0, "updatedAt": now}},
                    )
                    await database.collection(RIDES_COLLECTION).update_many(
                        {"orderId": canonical_id},
                        {"$set": {"isSettled": True, "payoutStatus": "SETTLED", "updatedAt": now}},
                    )
                except Exception as r_payout_err:
                    logger.error("Error crediting delivery rider payout: %s", r_payout_err)

        # Settle partner, rider, and platform financials via settlement_engine and unified finance ledger
        fresh_for_settlement = await lifecycle.find_order(canonical_id) or order
        try:
            from app.services.settlement_engine import settlement_engine
            await settlement_engine.settle_order_on_completion(fresh_for_settlement)
        except Exception as err:
            logger.warning(f"Settlement completion hook error: {err}")

        try:
            from app.services.unified_finance_service import unified_finance_service
            p_id = str((order.get("partner") or {}).get("id") or order.get("partnerId") or order.get("partner_id") or "")
            await unified_finance_service.record_ledger_event(
                order_id=canonical_id,
                transaction_type="ORDER_COMPLETED",
                amount=float((order.get("totals") or {}).get("grandTotal") or 0.0),
                is_credit=True,
                rider_id=rider_id,
                partner_id=p_id or None,
                reference="DELIVERY_OTP_VERIFIED",
                created_by="RIDER",
                metadata={"deliveredAt": now, "deliveryOtpVerified": True},
            )
        except Exception as fin_err:
            logger.warning(f"Unified finance completion ledger hook error: {fin_err}")

        updated = await lifecycle.find_order(canonical_id)
        if updated:
            await lifecycle.record_event(
                updated,
                "DELIVERED",
                actor_id=rider_id,
                actor_role="rider",
                metadata={"deliveryOtpVerified": True},
                at=now,
            )
            await broadcast_order_event(EVENT_ORDER_DELIVERED, updated)

            # Trigger Automations: Lifecycle Broadcast & Financial P&L Settlement
            try:
                from app.services.automation_service import automation_service
                await automation_service.broadcast_lifecycle_milestone(canonical_id, "delivered")
                await automation_service.execute_financial_settlement(canonical_id)
            except Exception as auto_err:
                logger.debug(f"[Automation] Delivery settlement hook error: {auto_err}")

        return {
            "ok": True,
            "status": "DELIVERED",
            "canonicalStatus": lifecycle.DELIVERED,
            "statusLabel": lifecycle.get_status_label(lifecycle.DELIVERED),
            "orderId": canonical_id,
        }

    # -------------------------------------------------------------------------
    # 7. RIDER 1 UNABLE TO COMPLETE DELIVERY -> REASSIGNMENT & CUSTODY TRANSFER
    # -------------------------------------------------------------------------
    async def request_delivery_reassignment(
        self,
        order_id: str,
        rider_id: str,
        reason: str,
        location: Optional[Dict[str, Any]] = None,
        remarks: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Triggered when Rider 1 cannot complete delivery.
        Core QuickPress Rule: Package remains in Partner Store custody.
        Rider 1 is credited for Pickup Leg payout immediately and released.
        Rider 2 is assigned for Delivery Leg from Partner Store to Customer.
        """
        order = await lifecycle.find_order(order_id)
        if not order:
            raise LookupError(f"Order {order_id} not found")

        try:
            lifecycle.assert_rider(order, rider_id)
        except lifecycle.OrderAuthorizationError as exc:
            raise PermissionError(str(exc)) from exc

        canonical_id = lifecycle.order_id_of(order)
        if order.get("deliveryFleetMode") == "partner_own_fleet" or order.get("usesOwnRiders") is True:
            logger.info("Skipping Ride 2 dispatch for order %s — store handles delivery with own riders.", canonical_id)
            return None
        now = lifecycle.now_iso()

        # Check authorization
        curr_rider = order.get("assignedRiderId") or order.get("riderId")
        if curr_rider and rider_id and str(curr_rider) != str(rider_id):
            logger.info("Reassignment request from rider %s on order assigned to %s", rider_id, curr_rider)

        # Partner Store details (Package is stored safely in Partner custody)
        partner_info = order.get("partner") or {}
        partner_id = order.get("partnerId") or order.get("partner_id")
        if partner_id and not partner_info.get("address"):
            db_p = await database.find_one("partners", {"$or": [{"_id": partner_id}, {"partnerId": partner_id}]}) or {}
            if db_p:
                partner_info = {
                    "name": db_p.get("storeName") or db_p.get("name") or "QuickPress Partner Store",
                    "address": db_p.get("address") or "Partner Store",
                    "lat": float(db_p.get("lat") or db_p.get("latitude") or 0.0),
                    "lng": float(db_p.get("lng") or db_p.get("longitude") or 0.0),
                    "phone": db_p.get("phone") or "",
                }

        p_lat = float(partner_info.get("lat") or partner_info.get("latitude") or 0.0)
        p_lng = float(partner_info.get("lng") or partner_info.get("longitude") or 0.0)
        p_addr = str(partner_info.get("address") or "QuickPress Partner Store")
        p_name = str(partner_info.get("name") or order.get("partnerName") or "QuickPress Partner Store")
        if abs(p_lat) < 0.001 and abs(p_lng) < 0.001:
            try:
                from app.core.maps import resolve_store_coordinates
                resolved_p = await resolve_store_coordinates(
                    address=(None if p_addr in ("Partner Store", "QuickPress Partner Store") else p_addr),
                    city=str(partner_info.get("city") or order.get("city") or ""),
                )
                if resolved_p:
                    p_lat, p_lng = resolved_p
            except Exception:
                pass

        # Customer drop details
        drop_loc = order.get("deliveryLocation") or order.get("address") or order.get("customerAddress") or {}
        drop_lat = float(drop_loc.get("lat") or drop_loc.get("latitude") or 0.0)
        drop_lng = float(drop_loc.get("lng") or drop_loc.get("longitude") or 0.0)
        drop_addr = str(drop_loc.get("address") or drop_loc.get("line") or order.get("deliveryAddress") or "Customer Doorstep")

        # Resolve Single-Rider Round-Trip Pool vs Legacy 2-Leg Split
        ride_1 = await database.find_one(RIDES_COLLECTION, {"orderId": canonical_id, "rideType": "pickup"})
        from app.services.distance_rate_engine import distance_rate_engine
        rate_cfg = distance_rate_engine.get_config()
        single_rider_mode = bool(
            order.get("singleRiderMode")
            if order.get("singleRiderMode") is not None
            else ((ride_1 or {}).get("singleRiderMode") if (ride_1 or {}).get("singleRiderMode") is not None else rate_cfg.get("singleRiderMode", True))
        )

        cust_loc = order.get("pickupLocation") or order.get("customerLocation") or {}
        c_lat = float(cust_loc.get("lat") or cust_loc.get("latitude") or p_lat)
        c_lng = float(cust_loc.get("lng") or cust_loc.get("longitude") or p_lng)
        pickup_dist_km = safe_trip_distance_km(c_lat, c_lng, p_lat, p_lng, order_doc=order)
        delivery_dist_km = safe_trip_distance_km(p_lat, p_lng, drop_lat, drop_lng, order_doc=order)

        if single_rider_mode:
            rt_total = float(
                order.get("roundTripTotalFare")
                or (ride_1 or {}).get("roundTripTotalFare")
                or (ride_1 or {}).get("fare")
                or distance_rate_engine.calculate_round_trip_fare(distance_km=max(pickup_dist_km, delivery_dist_km)).totalFare
            )
            opt_pk_pct = float(rate_cfg.get("optOutPickupSharePercent", 40.0))
            pickup_gross_payout = round(rt_total * (opt_pk_pct / 100.0), 2)
            net_pickup_payout = pickup_gross_payout
            penalty_deduction = 0.0
            raw_del_share = round(rt_total - pickup_gross_payout, 2)
            base_delivery_payout = round(max(raw_del_share, 30.0), 2)
            delivery_deduction_20 = 0.0
            rider_1_delivery_payout = 0.0
            reassignment_pool = max(0.0, round(base_delivery_payout - raw_del_share, 2))
            new_rider_delivery_payout = base_delivery_payout
        else:
            calc_pickup = round(25.0 + max(0.0, pickup_dist_km * 8.0), 2)
            pickup_gross_payout = float((ride_1 or {}).get("estimatedEarning") or (ride_1 or {}).get("fare") or calc_pickup)
            net_pickup_payout = pickup_gross_payout
            penalty_deduction = 0.0

            base_delivery_payout = round(25.0 + max(0.0, delivery_dist_km * 8.0), 2)
            delivery_deduction_20 = round(base_delivery_payout * 0.20, 2)
            rider_1_delivery_payout = round(base_delivery_payout - delivery_deduction_20, 2)
            reassignment_pool = delivery_deduction_20
            new_rider_delivery_payout = round(base_delivery_payout + reassignment_pool, 2)

        # Generate secure 4-digit Dispatch OTP for Partner -> Rider 2 handover
        dispatch_otp = generate_secure_4digit_otp()
        dispatch_record = create_otp_record(dispatch_otp)

        # Record Rider 1 Delivery Deduction in immutable ledger
        if rider_id:
            try:
                code_str = order.get("code") or canonical_id[:8]
                from app.db.rider_repositories import rider_wallet_repository, rider_notification_repository

                # Ensure 100% pickup is credited if not already done
                existing_pickup = await database.find_one(
                    "rider_wallet_transactions",
                    {"$or": [{"riderId": rider_id}, {"rider_id": rider_id}], "orderCode": code_str, "kind": "pickup_fare"}
                )
                if not existing_pickup:
                    await rider_wallet_repository.credit(
                        rider_id=rider_id,
                        amount=pickup_gross_payout,
                        title=f"Pickup Leg Fare (100% full) · #{code_str}",
                        order_code=code_str,
                        kind="pickup_fare",
                    )

                # Record 20% delivery leg deduction in rider_earnings_ledger
                await rider_earnings_ledger.record_entry(
                    order_id=canonical_id,
                    rider_id=rider_id,
                    trip_type="DELIVERY",
                    base_earning=base_delivery_payout,
                    deduction=delivery_deduction_20,
                    deduction_percentage=20.0,
                    transfer_amount=0.0,
                    final_earning=rider_1_delivery_payout,
                    reason=f"Delivery unable ({reason}) — 20% diverted to reassignment pool",
                    status="DEDUCTED",
                    metadata={"at": now, "remarks": remarks or ""},
                )

                await rider_notification_repository.create(
                    rider_id=rider_id,
                    title="⚠️ Delivery Reassigned",
                    message=f"Delivery for order #{code_str} reassigned due to {reason.replace('_', ' ')}. ₹{rider_1_delivery_payout:.2f} delivery credit (20% pool ₹{delivery_deduction_20:.2f} diverted to Rider 2). Pickup earning is 100% safe.",
                    kind="payment",
                )
                if reason in ("vehicle_breakdown", "accident_health", "medical_emergency"):
                    await database.collection(RIDERS_COLLECTION).update_one(
                        {"$or": [{"_id": rider_id}, {"riderId": rider_id}]},
                        {"$set": {"isOnline": False, "dutyStatus": "OFF DUTY", "updatedAt": now}}
                    )
            except Exception as err:
                logger.error(f"Error recording Rider 1 delivery reassignment: {err}", exc_info=True)

        reassignment_data = {
            "requested": True,
            "requestedAt": now,
            "originalRiderId": rider_id,
            "reason": reason,
            "remarks": remarks or "",
            "custody": "partner",
            "dispatchOtp": dispatch_otp,
            "handoverOtp": dispatch_otp,
            "pickupGrossPayout": pickup_gross_payout,
            "pickupPenaltyDeduction": penalty_deduction,
            "pickupLegPayout": net_pickup_payout,
            "baseDeliveryPayout": base_delivery_payout,
            "deliveryLegPayout": new_rider_delivery_payout,
            "extraBonusPercent": 20,
            "extraBonusAmount": reassignment_pool,
            "reassignmentPool": reassignment_pool,
            "handoverCompleted": False,
            "assignedTransferRiderId": None,
            "storeLocation": {
                "name": p_name,
                "address": p_addr,
                "lat": p_lat,
                "lng": p_lng,
            },
        }

        # Update order document with Partner custody and Dispatch OTP
        await database.collection(ORDERS_COLLECTION).update_one(
            {"_id": canonical_id},
            {
                "$set": {
                    "status": lifecycle.DELIVERY_RIDER_REASSIGNING,
                    "previousStatus": lifecycle.DELIVERY_FAILED,
                    "riderDeliveryOptOut": True,
                    "reassignmentRequired": True,
                    "assignedRiderId": None,
                    "deliveryRiderId": None,
                    "originalRiderId": rider_id,
                    "pickupGrossPayout": pickup_gross_payout,
                    "pickupNetPayout": net_pickup_payout,
                    "deliveryReassignedBonusPercent": 20,
                    "deliveryReassignedBonusAmount": reassignment_pool,
                    "reassignmentPool": reassignment_pool,
                    "reassignment": reassignment_data,
                    "otp.dispatch": dispatch_record,
                    "otp.handover": dispatch_record,
                    "dispatchOtp": dispatch_otp,
                    "handoverOtp": dispatch_otp,
                    "custody": "partner",
                    "updatedAt": now,
                }
            },
        )

        # Update or create handover ride in rides collection
        handover_ride_id = f"ride-transfer-{canonical_id}"
        await database.collection(RIDES_COLLECTION).update_one(
            {"_id": handover_ride_id},
            {
                "$set": {
                    "_id": handover_ride_id,
                    "orderId": canonical_id,
                    "orderCode": order.get("code") or canonical_id[:8],
                    "rideType": "handover_delivery",
                    "status": "SEARCHING",
                    "pickupLocation": {
                        "name": f"Collect from Partner Store ({p_name})",
                        "address": p_addr,
                        "lat": p_lat,
                        "lng": p_lng,
                        "phone": partner_info.get("phone") or "",
                    },
                    "dropLocation": {
                        "name": order.get("customerName") or "Customer",
                        "address": drop_addr,
                        "lat": drop_lat,
                        "lng": drop_lng,
                        "phone": mask_phone(order.get("customerPhone") or ""),
                        "phoneMasked": mask_phone(order.get("customerPhone") or ""),
                    },
                    "fare": new_rider_delivery_payout,
                    "estimatedEarning": new_rider_delivery_payout,
                    "baseFare": base_delivery_payout,
                    "isReassigned": True,
                    "isReassignedBonus": True,
                    "extraBonusPercent": 20,
                    "extraBonusAmount": reassignment_pool,
                    "originalRiderId": rider_id,
                    "attemptedRiderIds": [rider_id],
                    "dispatchOtp": dispatch_otp,
                    "createdAt": now,
                    "updatedAt": now,
                }
            },
            upsert=True,
        )

        updated = await lifecycle.find_order(canonical_id)
        if updated:
            await lifecycle.record_event(
                updated,
                "DELIVERY_REASSIGNMENT_REQUIRED",
                actor_id=rider_id,
                actor_role="rider",
                metadata={"reason": reason, "custody": "partner", "storeLocation": p_addr},
                at=now,
            )
            # Notify Customer, Admin, and Partner
            await broadcast_order_event("order_reassignment_required", updated)

        # Send push & in-app notification to Customer
        try:
            from app.services.order_notifications import send_customer_notification
            customer_id = order.get("customerId") or order.get("userId")
            if customer_id:
                await send_customer_notification(
                    customer_id,
                    title="🛵 Delivery Partner Reassigned",
                    description="Your previous delivery partner reported an emergency issue. A replacement QuickPress Captain is picking up your package from the Partner store.",
                    kind="reassignment",
                    order_id=canonical_id,
                )
        except Exception as e:
            logger.warning(f"Customer notification error: {e}", exc_info=True)

        # Start search for Rider 2 from Partner Store location
        asyncio.create_task(self._search_transfer_riders(canonical_id, p_lat, p_lng, exclude_rider_id=rider_id))

        return {
            "ok": True,
            "requested": True,
            "reason": reason,
            "status": lifecycle.DELIVERY_REASSIGNMENT_REQUIRED,
            "orderId": canonical_id,
            "handoverOtp": dispatch_otp,
            "dispatchOtp": dispatch_otp,
            "custody": "partner",
            "storeLocation": {"lat": p_lat, "lng": p_lng, "address": p_addr},
            "pickupLegPayout": net_pickup_payout,
            "pickupGrossPayout": pickup_gross_payout,
            "pickupOptOutDeduction": penalty_deduction,
            "pickupPenaltyDeduction": penalty_deduction,
            "deliveryLegPayout": new_rider_delivery_payout,
            "extraBonusPercent": 20,
            "extraBonusAmount": reassignment_pool,
            "message": "Delivery opt-out confirmed. 75% net pickup pay credited to your wallet (25% fee deducted). Package remains in Partner store custody.",
        }

    async def _search_transfer_riders(
        self, order_id: str, handover_lat: float, handover_lng: float, exclude_rider_id: str
    ) -> None:
        """Finds nearby available online riders (excluding Rider 1) and broadcasts handover offer."""
        await asyncio.sleep(1.0)
        try:
            # Query online riders
            online_riders = await database.find_many(
                RIDERS_COLLECTION,
                {"$or": [{"isOnline": True}, {"status": "online"}, {"dutyStatus": "ON DUTY"}]}
            )
            candidates = []
            for r in online_riders:
                rid = r.get("riderId") or r.get("_id")
                if not rid or rid == exclude_rider_id:
                    continue
                loc = r.get("location") or r.get("lastLocation") or {}
                rlat = float(loc.get("lat") or loc.get("latitude") or 0.0)
                rlng = float(loc.get("lng") or loc.get("longitude") or 0.0)
                if rlat and rlng:
                    dist = haversine_distance_km(handover_lat, handover_lng, rlat, rlng)
                else:
                    dist = 2.0  # fallback nearby
                candidates.append((dist, rid, r))

            candidates.sort(key=lambda x: x[0])

            order = await lifecycle.find_order(order_id)
            if not order:
                return

            payout = float((order.get("reassignment") or {}).get("deliveryLegPayout") or 35.0)
            bonus_amt = float((order.get("reassignment") or {}).get("extraBonusAmount") or 0)

            # Broadcast offer to candidates
            for dist, rid, r in candidates[:5]:
                offer_payload = {
                    "offerId": f"offer-transfer-{order_id}-{rid}",
                    "id": f"offer-transfer-{order_id}-{rid}",
                    "orderId": order_id,
                    "rideId": f"ride-transfer-{order_id}",
                    "orderCode": order.get("code") or order_id[:8],
                    "type": "delivery",
                    "rideType": "delivery",
                    "isTransfer": True,
                    "isReassigned": True,
                    "isReassignedBonus": True,
                    "extraBonusPercent": 20,
                    "extraBonusAmount": bonus_amt,
                    "pickupTitle": "QuickPress Partner Store (Dispatch Handover)",
                    "pickupAddress": (order.get("reassignment") or {}).get("storeLocation", {}).get("address") or (order.get("partner") or {}).get("address") or "Partner Store Address",
                    "dropTitle": order.get("customerName") or "Customer Drop",
                    "dropAddress": order.get("deliveryAddress") or order.get("dropAddress") or "Customer Address",
                    "distanceKm": dist,
                    "fare": payout,
                    "estimatedEarning": payout,
                    "expiresInSeconds": 35,
                }
                await broadcast_order_event(f"rider_offer_{rid}", offer_payload)
                try:
                    from app.core.socketio import sio
                    await sio.emit("rider.new_offer", offer_payload, room=f"rider_{rid}")
                    await sio.emit("rider.new_offer", offer_payload, room="riders")
                except Exception:
                    pass

                # Send OneSignal notification to candidate rider
                try:
                    from app.core.onesignal import send_onesignal_notification
                    await send_onesignal_notification(
                        rid,
                        title="🛵 QuickPress Delivery Leg Available",
                        body=f"Collect ready laundry from Partner Store ({dist:.1f}km) & deliver to customer. Earn ₹{payout:.0f}!",
                        data={"orderId": order_id, "kind": "handover_delivery"},
                        url="/orders",
                    )
                except Exception:
                    pass

        except Exception as err:
            logger.warning(f"Error searching transfer riders: {err}")

    async def verify_handover_transfer(
        self, order_id: str, otp: str, new_rider_id: str
    ) -> Dict[str, Any]:
        """Invoked by Rider 2 when meeting Rider 1 to verify 4-digit Handover OTP.
        Transfers custody, credits Rider 1 wallet with pickup payout, releases Rider 1,
        and transitions order to OUT_FOR_DELIVERY for Rider 2.
        """
        order = await lifecycle.find_order(order_id)
        if not order:
            raise LookupError(f"Order {order_id} not found")

        canonical_id = lifecycle.order_id_of(order)
        reassignment = order.get("reassignment") or {}
        expected_otp = reassignment.get("handoverOtp")

        if not expected_otp or str(otp).strip() != str(expected_otp).strip():
            raise ValueError("Invalid Handover OTP. Please verify the 4-digit code provided by Captain.")

        now = lifecycle.now_iso()
        original_rider_id = reassignment.get("originalRiderId")
        pickup_payout = float(reassignment.get("pickupLegPayout") or 35.0)

        # 1. Credit Rider 1 wallet with pickup leg payout
        if original_rider_id:
            try:
                from app.db.rider_repositories import rider_wallet_repository, rider_notification_repository
                await rider_wallet_repository.credit(
                    rider_id=original_rider_id,
                    amount=pickup_payout,
                    title=f"Order Pickup Leg Payout (#{order.get('code') or canonical_id[:8]})",
                    order_code=order.get("code") or canonical_id[:8],
                    kind="transfer_pickup",
                )
                await rider_notification_repository.create(
                    rider_id=original_rider_id,
                    title="🎉 Handover Complete & Wallet Credited",
                    message=f"Custody of order #{order.get('code') or canonical_id[:8]} transferred. ₹{pickup_payout:.2f} credited to your wallet for pickup leg.",
                    kind="payment",
                )
                # If reason was medical or vehicle breakdown, set Rider 1 offline for safety
                reason = reassignment.get("reason")
                if reason in ("vehicle_breakdown", "accident_health", "medical_emergency"):
                    await database.collection(RIDERS_COLLECTION).update_one(
                        {"$or": [{"_id": original_rider_id}, {"riderId": original_rider_id}]},
                        {"$set": {"isOnline": False, "dutyStatus": "OFF DUTY", "updatedAt": now}}
                    )
            except Exception as e:
                logger.error(f"Error crediting Rider 1: {e}", exc_info=True)

        # 2. Update order with Rider 2 as the new assigned rider
        reassignment["handoverCompleted"] = True
        reassignment["handoverCompletedAt"] = now
        reassignment["assignedTransferRiderId"] = new_rider_id

        # Get Rider 2 profile info for Customer display
        r2_profile = await database.find_one(
            RIDERS_COLLECTION,
            {"$or": [{"_id": new_rider_id}, {"riderId": new_rider_id}]}
        ) or {}

        from app.services.rider_dispatch import resolve_real_rider_party
        resolved_r2 = await resolve_real_rider_party(r2_profile or new_rider_id)
        r2_party = resolved_r2 or {
            "id": new_rider_id,
            "name": r2_profile.get("fullName") or r2_profile.get("name") or "QuickPress Captain",
            "phone": r2_profile.get("phone") or "",
            "vehicle": r2_profile.get("vehicleType") or "Bike",
            "vehicleType": r2_profile.get("vehicleType") or "Bike",
            "plate": r2_profile.get("vehicleNumber") or "",
            "vehicleNumber": r2_profile.get("vehicleNumber") or "",
            "avatar": r2_profile.get("photoUrl") or r2_profile.get("selfieUrl") or "",
            "photo": r2_profile.get("photoUrl") or r2_profile.get("selfieUrl") or "",
            "image": r2_profile.get("photoUrl") or r2_profile.get("selfieUrl") or "",
            "rating": float(r2_profile.get("rating", 5.0)),
            "trips": str(r2_profile.get("lifetimeDeliveries") or r2_profile.get("totalTrips") or "10+ deliveries"),
        }

        await database.collection(ORDERS_COLLECTION).update_one(
            {"_id": canonical_id},
            {
                "$set": {
                    "status": lifecycle.OUT_FOR_DELIVERY,
                    "assignedRiderId": new_rider_id,
                    "riderId": new_rider_id,
                    "rider_id": new_rider_id,
                    "rider": r2_party,
                    "riderName": r2_party["name"],
                    "riderPhone": r2_party["phone"],
                    "reassignment": reassignment,
                    "updatedAt": now,
                }
            },
        )

        # Update handover ride in rides collection
        handover_ride_id = f"ride-transfer-{canonical_id}"
        await database.collection(RIDES_COLLECTION).update_one(
            {"_id": handover_ride_id},
            {
                "$set": {
                    "status": "COMPLETED",
                    "riderId": new_rider_id,
                    "handoverVerified": True,
                    "handoverVerifiedAt": now,
                    "updatedAt": now,
                }
            },
        )

        updated = await lifecycle.find_order(canonical_id)
        if updated:
            await lifecycle.record_event(
                updated,
                "HANDOVER_COMPLETED",
                actor_id=new_rider_id,
                actor_role="rider",
                metadata={
                    "transferredFrom": original_rider_id,
                    "transferredTo": new_rider_id,
                    "pickupPayoutCredited": pickup_payout,
                },
                at=now,
            )
            await broadcast_order_event(EVENT_ORDER_OUT_FOR_DELIVERY, updated)

        return {
            "ok": True,
            "status": lifecycle.OUT_FOR_DELIVERY,
            "orderId": canonical_id,
            "transferredTo": new_rider_id,
            "message": "Handover verified. You now have custody of this order.",
        }

    async def compute_pod_opt_out_rates(self, threshold_pct: float = 15.0) -> Dict[str, Any]:
        """Aggregate pod-wise Captain-1 return opt-out rates and raise fixed-slot alerts when >= 15%."""
        orders = await database.find_many(ORDERS_COLLECTION, {}) or []
        pods: Dict[str, Dict[str, Any]] = {}

        for o in orders:
            st = str(o.get("status") or "").lower()
            if st in ("cancelled", "rejected", "draft"):
                continue
            has_pickup_or_delivery = bool(
                o.get("riderId")
                or o.get("assignedRiderId")
                or o.get("originalRiderId")
                or o.get("reassignment")
                or st in ("ready_for_delivery", "out_for_delivery", "handover_rider_assigned", "delivered", "completed")
            )
            if not has_pickup_or_delivery:
                continue

            addr = o.get("address") or {}
            pod_name = str(
                o.get("podId")
                or o.get("zone")
                or addr.get("area")
                or addr.get("pincode")
                or addr.get("city")
                or (o.get("partner") or {}).get("city")
                or "Kasganj Core Pod"
            ).strip()
            city_name = str(addr.get("city") or (o.get("partner") or {}).get("city") or "Kasganj").strip()
            key = f"{city_name}::{pod_name}"
            bucket = pods.setdefault(
                key,
                {
                    "podId": pod_name,
                    "city": city_name,
                    "totalOrders": 0,
                    "optOutCount": 0,
                    "onTimeReturnCount": 0,
                },
            )
            bucket["totalOrders"] += 1
            if o.get("reassignment") or st == "handover_rider_assigned":
                bucket["optOutCount"] += 1

        rows: List[Dict[str, Any]] = []
        alerts: List[Dict[str, Any]] = []
        for _, item in pods.items():
            tot = max(1, item["totalOrders"])
            rate_pct = round((item["optOutCount"] / tot) * 100.0, 2)
            exceeded = rate_pct >= float(threshold_pct)
            row = {
                **item,
                "captainOptOutRatePct": rate_pct,
                "thresholdPct": float(threshold_pct),
                "alertTriggered": exceeded,
                "recommendedAction": (
                    "High opt-out (>= 15%): Enable fixed Morning/Evening return delivery slots for this pod."
                    if exceeded
                    else "Healthy single-captain return retention."
                ),
            }
            rows.append(row)
            if exceeded:
                alerts.append(row)

        rows.sort(key=lambda r: r["captainOptOutRatePct"], reverse=True)
        return {
            "ok": True,
            "thresholdPct": float(threshold_pct),
            "pods": rows,
            "alertsCount": len(alerts),
            "alerts": alerts,
        }


# Singleton export
smart_2ride_engine = Smart2RideEngine()

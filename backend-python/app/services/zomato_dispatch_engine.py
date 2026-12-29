"""Zomato-Style Micro-Zone (Pod) and Concentric Wave Dispatch Engine.

Implements the industry-standard dispatch architecture:
1. Micro-Zone (Pod) spatial partitioning.
2. Multi-factor rider priority scoring (Distance + Idle Time Fairness + Rating).
3. Concentric Wave Dispatch:
   - Wave 1 (Ultra-Local Pod: 0 - 1.8 km): 15-second exclusive priority window.
   - Wave 2 (Neighboring Pods: 1.8 - 4.0 km): Cascades if Wave 1 unclaimed.
   - Wave 3 (Outer Zone / Fleet Fallback: 4.0 - 8.0 km): Citywide fallback.
4. Auto-cancellation of pending wave timers the millisecond a rider accepts.
"""

from __future__ import annotations

import asyncio
import logging
import math
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.db.client import database
from app.core.privacy import mask_phone
from app.services import order_lifecycle as lifecycle
from app.services.socket_service import sio

logger = logging.getLogger("quickpress.zomato_dispatch")

RIDES_COLLECTION = "rides"
RIDE_ASSIGNMENTS_COLLECTION = "ride_assignments"
RIDERS_COLLECTION = "rider_profiles"
NOTIFICATIONS_COLLECTION = "rider_notifications"


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Compute spherical great-circle distance in kilometers."""
    r = 6371.0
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


class ZomatoDispatchEngine:
    def __init__(self) -> None:
        # Default Zomato Concentric Wave Thresholds (Option 3: Nearest-Pod Priority First + Concentric Fallback)
        self.nearest_pod_radius_km: float = 0.8    # Wave 0: Closest sub-pod head-start
        self.nearest_pod_top_k: int = 2            # Top K closest captains inside nearest pod
        self.nearest_pod_timeout_sec: int = 8      # Exclusive 8s priority window for nearest captains
        self.wave_1_radius_km: float = 1.8         # Ultra-Local Pod
        self.wave_2_radius_km: float = 4.0         # Neighboring Pods
        self.wave_3_radius_km: float = 8.0         # Citywide Fleet Fallback
        self.wave_1_timeout_sec: int = 15          # 15s priority window
        self.wave_2_timeout_sec: int = 15          # 15s window before citywide
        self.strict_city_lock: bool = True         # Hard X-city isolation

        # In-flight active wave tasks by ride_id
        self._active_wave_tasks: Dict[str, asyncio.Task] = {}
        self._active_wave_metadata: Dict[str, Dict[str, Any]] = {}
        self._wave_wake_events: Dict[str, asyncio.Event] = {}

    def is_dispatch_active(self, ride_id: str) -> bool:
        """Return True if a concentric wave escalation task is currently active for ride_id."""
        task = self._active_wave_tasks.get(ride_id)
        return bool(task and not task.done())

    def get_config(self) -> Dict[str, Any]:
        return {
            "nearestPodRadiusKm": self.nearest_pod_radius_km,
            "nearestPodTopK": self.nearest_pod_top_k,
            "nearestPodTimeoutSec": self.nearest_pod_timeout_sec,
            "wave1RadiusKm": self.wave_1_radius_km,
            "wave2RadiusKm": self.wave_2_radius_km,
            "wave3RadiusKm": self.wave_3_radius_km,
            "wave1TimeoutSec": self.wave_1_timeout_sec,
            "wave2TimeoutSec": self.wave_2_timeout_sec,
            "strictCityLock": self.strict_city_lock,
            "architecture": "Zomato Nearest-Pod Hybrid + Strict City Lock",
        }

    def update_config(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        if "nearestPodRadiusKm" in payload:
            self.nearest_pod_radius_km = float(payload["nearestPodRadiusKm"])
        if "nearestPodTopK" in payload:
            self.nearest_pod_top_k = max(1, int(payload["nearestPodTopK"]))
        if "nearestPodTimeoutSec" in payload:
            self.nearest_pod_timeout_sec = max(3, int(payload["nearestPodTimeoutSec"]))
        if "wave1RadiusKm" in payload:
            self.wave_1_radius_km = float(payload["wave1RadiusKm"])
        if "wave2RadiusKm" in payload:
            self.wave_2_radius_km = float(payload["wave2RadiusKm"])
        if "wave3RadiusKm" in payload:
            self.wave_3_radius_km = float(payload["wave3RadiusKm"])
        if "wave1TimeoutSec" in payload:
            self.wave_1_timeout_sec = int(payload["wave1TimeoutSec"])
        if "wave2TimeoutSec" in payload:
            self.wave_2_timeout_sec = int(payload["wave2TimeoutSec"])
        if "strictCityLock" in payload:
            self.strict_city_lock = bool(payload["strictCityLock"])
        return self.get_config()

    def compute_rider_priority_score(
        self, rider: Dict[str, Any], distance_km: float, now_dt: Optional[datetime] = None
    ) -> float:
        """Zomato Composite Ranking Formula:
        Score = (DistanceKm * 1.0) - (min(IdleMinutes, 60) * 0.15) - ((Rating - 4.0) * 0.5)
        Lower Score = Higher Dispatch Priority.
        """
        now = now_dt or datetime.now(timezone.utc)

        # 1. Idle time factor (riders waiting longer get a fairness boost)
        last_activity_str = (
            rider.get("lastAssignedAt")
            or rider.get("lastCompletedTripAt")
            or rider.get("lastLocationAt")
            or rider.get("updatedAt")
        )
        idle_minutes = 10.0
        if last_activity_str:
            try:
                last_dt = datetime.fromisoformat(str(last_activity_str).replace("Z", "+00:00"))
                idle_minutes = max(0.0, (now - last_dt).total_seconds() / 60.0)
            except Exception:
                idle_minutes = 10.0

        clamped_idle = min(60.0, idle_minutes)

        # 2. Rating & Tier Priority Boost
        from app.services.rating_metrics_engine import rating_metrics_engine
        rating = float(rider.get("rating") or 5.0)
        reviews_count = int(rider.get("totalReviews") or rider.get("ratingCount") or 0)
        completed_trips = int(rider.get("totalDeliveries") or rider.get("lifetimeDeliveries") or reviews_count)
        tier_boost = float(
            rider.get("dispatchBoost")
            if rider.get("dispatchBoost") is not None
            else rating_metrics_engine.compute_captain_tier(rating, reviews_count, completed_trips)["dispatchBoost"]
        )

        # Formula
        score = (distance_km * 1.0) - (clamped_idle * 0.15) - ((rating - 4.0) * 0.5) - tier_boost
        return round(score, 3)

    def classify_riders_into_waves(
        self, ranked_riders: List[Tuple[Dict[str, Any], float]]
    ) -> Dict[str, List[Tuple[Dict[str, Any], float]]]:
        """Classify candidate riders into Zomato concentric waves based on GPS distance."""
        w1: List[Tuple[Dict[str, Any], float]] = []
        w2: List[Tuple[Dict[str, Any], float]] = []
        w3: List[Tuple[Dict[str, Any], float]] = []

        now = datetime.now(timezone.utc)
        # Score each rider
        scored = []
        for rider, dist in ranked_riders:
            score = self.compute_rider_priority_score(rider, dist, now)
            scored.append((rider, dist, score))

        # Sort within each wave by composite score
        scored.sort(key=lambda item: item[2])

        for rider, dist, _score in scored:
            if dist <= self.wave_1_radius_km:
                w1.append((rider, dist))
            elif dist <= self.wave_2_radius_km:
                w2.append((rider, dist))
            elif dist <= self.wave_3_radius_km:
                w3.append((rider, dist))

        # Preserve extended same-city fallback riders (e.g., 8–15 km) if closer waves are empty
        if not w1 and not w2 and not w3 and scored:
            w3.extend((rider, dist) for rider, dist, _score in scored)

        return {"wave_1": w1, "wave_2": w2, "wave_3": w3}

    def split_wave1_nearest_pod(
        self, w1_riders: List[Tuple[Dict[str, Any], float]]
    ) -> Tuple[List[Tuple[Dict[str, Any], float]], List[Tuple[Dict[str, Any], float]]]:
        """Give closest riders within nearest_pod_radius_km (top K) an exclusive head-start when >1 captain is in Wave 1."""
        if len(w1_riders) <= 1:
            return w1_riders, []
        ordered = sorted(w1_riders, key=lambda item: item[1])
        eligible_nearest = [
            item
            for item in ordered
            if item[1] <= self.nearest_pod_radius_km and not bool(item[0].get("holdWave0"))
        ]
        nearest = eligible_nearest[: self.nearest_pod_top_k]
        if not nearest:
            fallback_pool = [item for item in ordered if not bool(item[0].get("holdWave0"))] or ordered
            nearest = fallback_pool[:1]
        nearest_ids = {
            str(r.get("_id") or r.get("riderId") or r.get("id") or idx)
            for idx, (r, _) in enumerate(nearest)
        }
        remaining = [
            item
            for idx, item in enumerate(ordered)
            if str(item[0].get("_id") or item[0].get("riderId") or item[0].get("id") or idx) not in nearest_ids
        ]
        return nearest, remaining

    async def start_concentric_wave_dispatch(
        self,
        ride_id: str,
        order_id: str,
        ride: Dict[str, Any],
        ranked_riders: List[Tuple[Dict[str, Any], float]],
    ) -> None:
        """Start the Zomato Nearest-Pod Hybrid Concentric Wave Dispatch process for a ride."""
        # Cancel any previous wave task for this ride
        self.cancel_dispatch(ride_id)

        waves = self.classify_riders_into_waves(ranked_riders)
        w1_riders = waves["wave_1"]
        w2_riders = waves["wave_2"]
        w3_riders = waves["wave_3"]
        w1_priority, w1_remaining = self.split_wave1_nearest_pod(w1_riders)

        logger.info(
            "⚡ [Zomato Dispatch] Ride %s candidate waves: Wave 1 Nearest=%d (+%d Pod), Wave 2=%d, Wave 3=%d",
            ride_id,
            len(w1_priority),
            len(w1_remaining),
            len(w2_riders),
            len(w3_riders),
        )

        # If Wave 1 has riders, ring nearest priority captains first (head-start), then remaining Wave 1 -> Wave 2 -> Wave 3
        if w1_priority:
            wake_event = asyncio.Event()
            self._wave_wake_events[ride_id] = wake_event
            is_sub_pod = len(w1_remaining) > 0
            await self._dispatch_single_wave(
                wave_num=1,
                tier_label="nearest_pod" if is_sub_pod else "ultra_local",
                badge_prefix="Nearest Priority" if is_sub_pod else "Ultra-Local",
                ride_id=ride_id,
                order_id=order_id,
                ride=ride,
                riders=w1_priority,
            )
            if w1_remaining or w2_riders or w3_riders:
                task = asyncio.create_task(
                    self._wave_escalation_loop(
                        ride_id=ride_id,
                        order_id=order_id,
                        ride=ride,
                        w1_remaining=w1_remaining,
                        w2_riders=w2_riders,
                        w3_riders=w3_riders,
                        wake_event=wake_event,
                    )
                )
                self._active_wave_tasks[ride_id] = task

        elif w2_riders:
            # No ultra-local riders currently online, jump straight to Wave 2 with zero delay
            logger.info("⚡ [Zomato Dispatch] No Wave 1 riders, instantly promoting to Wave 2 for Ride %s", ride_id)
            wake_event = asyncio.Event()
            self._wave_wake_events[ride_id] = wake_event
            await self._dispatch_single_wave(
                wave_num=2,
                tier_label="nearby_zone",
                badge_prefix="Nearby Zone",
                ride_id=ride_id,
                order_id=order_id,
                ride=ride,
                riders=w2_riders,
            )
            if w3_riders:
                task = asyncio.create_task(
                    self._wave_escalation_loop(
                        ride_id=ride_id,
                        order_id=order_id,
                        ride=ride,
                        w1_remaining=[],
                        w2_riders=[],  # already dispatched
                        w3_riders=w3_riders,
                        wake_event=wake_event,
                    )
                )
                self._active_wave_tasks[ride_id] = task

        elif w3_riders:
            # Fallback to citywide
            logger.info("⚡ [Zomato Dispatch] Promoting directly to Wave 3 (Citywide) for Ride %s", ride_id)
            await self._dispatch_single_wave(
                wave_num=3,
                tier_label="outer_city",
                badge_prefix="Citywide Fleet",
                ride_id=ride_id,
                order_id=order_id,
                ride=ride,
                riders=w3_riders,
            )
        else:
            # No eligible riders in any radius
            logger.warning("[Zomato Dispatch] No eligible online captains found in any wave for Ride %s", ride_id)

    async def _wait_for_wave_window(self, wake_event: Optional[asyncio.Event], timeout_sec: int) -> None:
        """Wait for wave window expiry or wake immediately if all captains in current wave declined."""
        if not wake_event:
            await asyncio.sleep(timeout_sec)
            return
        wake_event.clear()
        try:
            await asyncio.wait_for(wake_event.wait(), timeout=timeout_sec)
        except asyncio.TimeoutError:
            pass

    async def _wave_escalation_loop(
        self,
        ride_id: str,
        order_id: str,
        ride: Dict[str, Any],
        w1_remaining: List[Tuple[Dict[str, Any], float]] | None = None,
        w2_riders: List[Tuple[Dict[str, Any], float]] | None = None,
        w3_riders: List[Tuple[Dict[str, Any], float]] | None = None,
        wake_event: Optional[asyncio.Event] = None,
    ) -> None:
        """Background coroutine that progressively cascades offers from Nearest-Pod -> Wave 1 -> Wave 2 -> Wave 3."""
        try:
            w1_rem = w1_remaining or []
            w2_list = w2_riders or []
            w3_list = w3_riders or []

            # Wait Nearest-Pod head-start window before expanding to outer Wave 1 captains
            if w1_rem:
                await self._wait_for_wave_window(wake_event, self.nearest_pod_timeout_sec)

                current_ride = await database.find_one(RIDES_COLLECTION, {"_id": ride_id})
                if not current_ride or str(current_ride.get("status") or "").upper() in ("ACCEPTED", "PICKED_UP", "OUT_FOR_DELIVERY", "COMPLETED", "CANCELLED") or current_ride.get("riderId"):
                    logger.info("⚡ [Zomato Dispatch] Ride %s claimed in Nearest-Pod window. Halting escalation.", ride_id)
                    return

                logger.info(
                    "⚡ [Zomato Dispatch] Expanding Ride %s to remaining WAVE 1 (%d Ultra-Local Captains)",
                    ride_id,
                    len(w1_rem),
                )
                await self._dispatch_single_wave(
                    wave_num=1,
                    tier_label="ultra_local",
                    badge_prefix="Ultra-Local",
                    ride_id=ride_id,
                    order_id=order_id,
                    ride=current_ride,
                    riders=w1_rem,
                )

            # Wait for Wave 1 priority window (or immediate escalation if all W1 riders declined)
            if w2_list:
                await self._wait_for_wave_window(wake_event, self.wave_1_timeout_sec)

                # Check if ride was already accepted by a Wave 1 rider
                current_ride = await database.find_one(RIDES_COLLECTION, {"_id": ride_id})
                if not current_ride or str(current_ride.get("status") or "").upper() in ("ACCEPTED", "PICKED_UP", "OUT_FOR_DELIVERY", "COMPLETED", "CANCELLED") or current_ride.get("riderId"):
                    logger.info("⚡ [Zomato Dispatch] Ride %s was claimed in Wave 1. Halting wave escalation.", ride_id)
                    return

                # Escalate to Wave 2
                logger.info(
                    "⚡ [Zomato Dispatch] Escalating Ride %s to WAVE 2 (%d Neighboring Captains)",
                    ride_id,
                    len(w2_list),
                )
                await self._dispatch_single_wave(
                    wave_num=2,
                    tier_label="nearby_zone",
                    badge_prefix="Nearby Zone",
                    ride_id=ride_id,
                    order_id=order_id,
                    ride=current_ride,
                    riders=w2_list,
                )

            # Wait for Wave 2 window before cascading to Wave 3
            if w3_list:
                await self._wait_for_wave_window(wake_event, self.wave_2_timeout_sec)

                current_ride = await database.find_one(RIDES_COLLECTION, {"_id": ride_id})
                if not current_ride or str(current_ride.get("status") or "").upper() in ("ACCEPTED", "PICKED_UP", "OUT_FOR_DELIVERY", "COMPLETED", "CANCELLED") or current_ride.get("riderId"):
                    logger.info("⚡ [Zomato Dispatch] Ride %s was claimed in Wave 2. Halting wave escalation.", ride_id)
                    return

                # Escalate to Wave 3 (Citywide Fleet)
                logger.info(
                    "⚡ [Zomato Dispatch] Escalating Ride %s to WAVE 3 (%d Outer Captains)",
                    ride_id,
                    len(w3_list),
                )
                await self._dispatch_single_wave(
                    wave_num=3,
                    tier_label="outer_city",
                    badge_prefix="Citywide Fleet",
                    ride_id=ride_id,
                    order_id=order_id,
                    ride=current_ride,
                    riders=w3_list,
                )

        except asyncio.CancelledError:
            logger.info("⚡ [Zomato Dispatch] Wave escalation cancelled for Ride %s", ride_id)
        except Exception as err:
            logger.error("[Zomato Dispatch] Wave escalation error for Ride %s: %s", ride_id, err)
        finally:
            self._active_wave_tasks.pop(ride_id, None)
            self._wave_wake_events.pop(ride_id, None)

    async def _dispatch_single_wave(
        self,
        wave_num: int,
        tier_label: str,
        badge_prefix: str,
        ride_id: str,
        order_id: str,
        ride: Dict[str, Any],
        riders: List[Tuple[Dict[str, Any], float]],
    ) -> None:
        """Emit socket offers to all captains in this specific wave."""
        now = lifecycle.now_iso()
        ride_type = ride.get("rideType", "pickup")
        target_loc = ride.get("pickupLocation") or {}
        drop_loc = ride.get("dropLocation") or {}
        base_fare = ride.get("fare") or ride.get("estimatedEarning", 45)
        raw_base_fare = ride.get("baseFare") or base_fare
        is_express = bool(ride.get("isExpress"))
        rider_express_bonus = float(ride.get("riderExpressBonus") or 0.0)
        express_fee = float(ride.get("expressFee") or 0.0)
        express_share_pct = float(ride.get("expressRiderSharePercent") or 80.0)

        # Store active wave state for telemetry
        wave_rider_ids = [
            str(r.get("_id") or r.get("riderId") or r.get("id") or "")
            for r, _ in riders
            if r.get("_id") or r.get("riderId") or r.get("id")
        ]
        self._active_wave_metadata[ride_id] = {
            "orderId": order_id,
            "orderCode": ride.get("orderCode") or (order_id[-6:].upper() if order_id else ""),
            "currentWave": wave_num,
            "tierLabel": tier_label,
            "waveCaptainsCount": len(riders),
            "waveRiderIds": wave_rider_ids,
            "dispatchedAt": now,
        }

        pickup_coords = (
            {"latitude": target_loc.get("latitude"), "longitude": target_loc.get("longitude")}
            if target_loc.get("latitude") is not None and target_loc.get("longitude") is not None
            else None
        )
        drop_coords = (
            {"latitude": drop_loc.get("latitude"), "longitude": drop_loc.get("longitude")}
            if drop_loc.get("latitude") is not None and drop_loc.get("longitude") is not None
            else None
        )
        exp_iso = (
            (datetime.now(timezone.utc) + timedelta(minutes=15))
            .replace(microsecond=0)
            .isoformat()
            .replace("+00:00", "Z")
        )
        otp_bundle = ride.get("otp") or {}
        pickup_otp_code = (otp_bundle.get("pickup") or {}).get("code") if isinstance(otp_bundle.get("pickup"), dict) else otp_bundle.get("pickup")
        delivery_otp_code = (otp_bundle.get("delivery") or {}).get("code") if isinstance(otp_bundle.get("delivery"), dict) else otp_bundle.get("delivery")
        dispatch_otp_code = (otp_bundle.get("dispatch") or {}).get("code") if isinstance(otp_bundle.get("dispatch"), dict) else (
            (otp_bundle.get("handover") or {}).get("code") if isinstance(otp_bundle.get("handover"), dict) else None
        )

        # Strict Zomato targeted emissions: ring ONLY the captains belonging to this wave (NO global room="riders" broadcast)
        async def _notify_captain(c_rider: Dict[str, Any], dist_km: float) -> None:
            r_id = str(c_rider.get("_id") or c_rider.get("riderId") or c_rider.get("id") or "")
            if not r_id:
                return
            offer_id = f"off-{ride_id}-{r_id}"
            arrival_mins = max(2, int(round(dist_km * 2.8)))
            badge_text = f"{badge_prefix} • {round(dist_km, 1)} km (~{arrival_mins} min arrival)"

            offer_doc = {
                "_id": offer_id,
                "offerId": offer_id,
                "rideId": ride_id,
                "orderId": order_id,
                "orderCode": ride.get("orderCode"),
                "city": ride.get("city") or target_loc.get("city") or "",
                "rideType": ride_type,
                "type": ride_type,
                "riderId": r_id,
                "status": "pending",
                "distanceKm": round(dist_km, 1),
                "pickupDistanceKm": round(dist_km, 1),
                "estimatedArrivalMinutes": arrival_mins,
                "wave": wave_num,
                "proximityTier": tier_label,
                "proximityBadge": badge_text,
                "estimatedEarning": base_fare,
                "baseFare": raw_base_fare,
                "fare": base_fare,
                "isExpress": is_express,
                "expressFee": express_fee,
                "riderExpressBonus": rider_express_bonus,
                "expressRiderSharePercent": express_share_pct,
                "fareBreakdown": ride.get("fareBreakdown"),
                "fareBreakdownText": (ride.get("fareBreakdown") or {}).get("breakdownText"),
                "pickupTitle": target_loc.get("contactName") or ("Customer Pickup" if ride_type == "pickup" else "Partner Store Pickup"),
                "pickupAddress": target_loc.get("address") or "Customer Pickup Location",
                "dropTitle": drop_loc.get("contactName") or "QuickPress Store",
                "dropAddress": drop_loc.get("address") or "QuickPress Store",
                "pickupCoords": pickup_coords,
                "dropCoords": drop_coords,
                "customerCoords": pickup_coords if ride_type == "pickup" else drop_coords,
                "partnerCoords": drop_coords if ride_type == "pickup" else pickup_coords,
                "customerName": target_loc.get("contactName") or "Customer",
                "customerPhone": mask_phone(target_loc.get("contactPhone") or ""),
                "customerPhoneMasked": mask_phone(target_loc.get("contactPhone") or ""),
                "isNumberMasked": True,
                "partnerName": drop_loc.get("contactName") or "QuickPress Store",
                "partnerPhone": drop_loc.get("contactPhone") or "",
                "paymentMode": ride.get("paymentMode") or "cod",
                "amount": ride.get("orderAmount") or base_fare,
                "items": ride.get("items") or [],
                "placedAt": ride.get("createdAt") or now,
                "otp": otp_bundle,
                "pickupOtp": str(pickup_otp_code) if pickup_otp_code else None,
                "deliveryOtp": str(delivery_otp_code) if delivery_otp_code else None,
                "dispatchOtp": str(dispatch_otp_code) if dispatch_otp_code else None,
                "createdAt": now,
                "expiresAt": exp_iso,
                "waveTimeoutSeconds": (
                    self.nearest_pod_timeout_sec
                    if tier_label == "nearest_pod"
                    else (self.wave_1_timeout_sec if wave_num == 1 else self.wave_2_timeout_sec)
                ),
            }

            # Socket rooms strictly scoped to this captain's identity variants
            socket_rooms = {f"rider:{r_id}", f"rider_{r_id}"}
            for extra_rid in (c_rider.get("riderId"), c_rider.get("id"), c_rider.get("_id")):
                if extra_rid:
                    socket_rooms.add(f"rider:{extra_rid}")
                    socket_rooms.add(f"rider_{extra_rid}")
            r_phone = str(c_rider.get("phone") or "").replace("+", "").replace(" ", "").strip()
            if r_phone:
                socket_rooms.update({f"rider:{r_phone}", f"rider:+{r_phone}", f"rider_{r_phone}"})
                if len(r_phone) == 10:
                    socket_rooms.update({f"rider:91{r_phone}", f"rider:+91{r_phone}"})
                elif r_phone.startswith("91") and len(r_phone) == 12:
                    socket_rooms.update({f"rider:{r_phone[2:]}"})
            r_uid = str(c_rider.get("userId") or "").strip()
            if r_uid:
                socket_rooms.add(f"rider:{r_uid}")
                socket_rooms.add(f"rider_{r_uid}")

            # Persist offer docs before emitting so Accept tap finds pending row immediately
            await asyncio.gather(
                database.collection(RIDE_ASSIGNMENTS_COLLECTION).update_one(
                    {"_id": offer_id},
                    {"$set": {k: v for k, v in offer_doc.items() if k != "_id"}},
                    upsert=True,
                ),
                database.collection("rider_offers").update_one(
                    {"_id": offer_id},
                    {"$set": {k: v for k, v in offer_doc.items() if k != "_id"}},
                    upsert=True,
                ),
                return_exceptions=True,
            )

            for s_room in socket_rooms:
                await sio.emit("order.rider_offer", offer_doc, room=s_room)
                await sio.emit("new_order_offer", offer_doc, room=s_room)

            # Trigger real-time background FCM push notification to wake captain device in milliseconds
            target_uids = list(
                dict.fromkeys(
                    str(uid).strip()
                    for uid in (r_uid, r_id, c_rider.get("riderId"), c_rider.get("_id"))
                    if uid and str(uid).strip()
                )
            )
            if target_uids:
                try:
                    from app.core.fcm import send_fcm_push
                    fcm_data = {
                        "type": "new_order_offer",
                        "offerId": offer_id,
                        "rideId": ride_id,
                        "orderId": order_id,
                        "orderCode": str(ride.get("orderCode") or ""),
                        "amount": str(base_fare),
                        "payout": str(base_fare),
                        "distanceKm": str(round(dist_km, 1)),
                        "customerName": str(target_loc.get("contactName") or "Customer"),
                        "pickupAddress": str(target_loc.get("address") or ride.get("city") or "Customer Pickup"),
                        "dropAddress": str(drop_loc.get("address") or "QuickPress Store"),
                        "expiresAt": str(exp_iso),
                        "waveNumber": str(wave_num),
                        "role": "rider",
                        "url": f"/orders?tab=offers&offer={offer_id}",
                        "channel_id": "quickpress_urgent_dispatch_v2",
                        "wake_screen": "true",
                        "ring_bell": "true",
                    }
                    asyncio.create_task(
                        send_fcm_push(
                            target_uids,
                            title=f"New Order Offer: ₹{base_fare} ({round(dist_km, 1)} km)",
                            body=f"Pickup: {target_loc.get('address') or ride.get('city') or 'Your City'} • Tap to accept",
                            data=fcm_data,
                            role="rider",
                        )
                    )
                except Exception as fcm_err:
                    logger.debug("Failed triggering captain offer push: %s", fcm_err)

        if riders:
            await asyncio.gather(
                *[_notify_captain(c, d) for c, d in riders],
                return_exceptions=True,
            )

    async def on_rider_rejected(self, ride_id: str, rider_id: str) -> bool:
        """Mark captain's offer rejected and immediately escalate wave if no pending captains remain.

        Returns True if an active wave escalation loop is already managing cascade, False otherwise.
        """
        now = lifecycle.now_iso()
        await asyncio.gather(
            database.collection(RIDE_ASSIGNMENTS_COLLECTION).update_many(
                {"rideId": ride_id, "riderId": rider_id, "status": "pending"},
                {"$set": {"status": "rejected", "updatedAt": now}},
            ),
            database.collection("rider_offers").update_many(
                {"rideId": ride_id, "riderId": rider_id, "status": "pending"},
                {"$set": {"status": "rejected", "updatedAt": now}},
            ),
            return_exceptions=True,
        )

        if rider_id:
            try:
                from app.services.order_notifications import emit_order_stop_ring_all_channels
                asyncio.create_task(
                    emit_order_stop_ring_all_channels(
                        role="rider",
                        target_ids=[str(rider_id)],
                        ride_id=str(ride_id),
                        reason="declined",
                        fire_fcm_async=False,
                    )
                )
            except Exception:
                pass

        if not self.is_dispatch_active(ride_id):
            return False

        remaining = await database.find_many(
            RIDE_ASSIGNMENTS_COLLECTION,
            {"rideId": ride_id, "status": "pending"},
        )
        if not remaining:
            wake_event = self._wave_wake_events.get(ride_id)
            if wake_event:
                logger.info("⚡ [Zomato Dispatch] All Wave captains declined Ride %s; escalating immediately.", ride_id)
                wake_event.set()
        return True

    def cancel_dispatch(self, ride_id: str) -> None:
        """Cancel pending wave timers immediately when a ride is claimed."""
        task = self._active_wave_tasks.pop(ride_id, None)
        if task and not task.done():
            task.cancel()
        self._active_wave_metadata.pop(ride_id, None)
        self._wave_wake_events.pop(ride_id, None)

    def get_live_waves(self) -> Dict[str, Any]:
        """Telemetry of in-flight dispatch waves."""
        live_list = []
        for ride_id, meta in self._active_wave_metadata.items():
            live_list.append({
                "rideId": ride_id,
                "orderId": meta.get("orderId", ""),
                "orderCode": meta.get("orderCode", ""),
                "currentWave": meta.get("currentWave", 1),
                "tierLabel": meta.get("tierLabel", "ultra_local"),
                "waveCaptainsCount": meta.get("waveCaptainsCount", 0),
                "dispatchedAt": meta.get("dispatchedAt", datetime.now(timezone.utc).isoformat()),
            })

        return {
            "activeCount": len(self._active_wave_tasks),
            "activeDispatchesCount": len(self._active_wave_tasks),
            "inFlightRides": list(self._active_wave_tasks.keys()),
            "liveWaves": live_list,
            "metadata": self._active_wave_metadata,
        }


zomato_dispatch_engine = ZomatoDispatchEngine()

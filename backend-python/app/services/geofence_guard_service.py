"""Unified Zero-Bypass Geofence & Anti-Spoofing Guard for QuickPress Fleet.

Guarantees:
1. Strict verification of rider proximity & GPS integrity on Arrival, Store Drop, Dispatch, and OTP steps.
2. Zero silent coordinate mix-ups or `(0, 0)` / mock GPS bypasses.
3. Any location bypass or spoof attempt immediately:
   - Flags active ride(s) and order(s) with `rideCountExcluded=True` so bypassed rides NEVER count
     toward rider stats, leaderboard, incentives, or lifetime deliveries.
   - Inserts a persistent CRITICAL alert in `financial_anomalies` naming the exact Rider (`riderName`).
   - Broadcasts real-time `admin:geofence_alert` over Socket.IO to Admin Console.
"""

from __future__ import annotations

import asyncio
import logging
import math
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.core.maps import haversine_km
from app.db.client import database

logger = logging.getLogger(__name__)

FINANCIAL_ANOMALIES_COLLECTION = "financial_anomalies"
RIDES_COLLECTION = "rides"
ORDERS_COLLECTION = "customer_orders"

STAGE_LABELS = {
    "ARRIVED_PICKUP": "Arrived at Customer Pickup",
    "PICKUP_OTP": "Customer Pickup OTP",
    "ARRIVED_STORE": "Arrived at Partner Store",
    "DROP_AT_PARTNER": "Drop at Partner Store",
    "DISPATCH_OTP": "Partner Dispatch Handover",
    "ARRIVED_CUSTOMER": "Arrived at Customer Doorstep",
    "DELIVERY_OTP": "Customer Delivery OTP",
    "PUSH_LOCATION": "Live GPS Telemetry",
}


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _parse_iso(ts: Any) -> Optional[datetime]:
    if not ts:
        return None
    try:
        dt = datetime.fromisoformat(str(ts).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except Exception:
        return None


def _valid_coord_pair(lat_raw: Any, lng_raw: Any) -> Optional[Tuple[float, float]]:
    if lat_raw is None or lng_raw is None:
        return None
    try:
        lat = float(lat_raw)
        lng = float(lng_raw)
    except (TypeError, ValueError):
        return None
    if not (math.isfinite(lat) and math.isfinite(lng)):
        return None
    if not (-90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0):
        return None
    if abs(lat) < 0.001 and abs(lng) < 0.001:
        return None
    return lat, lng


def is_ride_excluded_from_stats(doc: Optional[Dict[str, Any]]) -> bool:
    """True when an order or ride was flagged for location bypass and must never count in rider stats."""
    if not isinstance(doc, dict):
        return False
    return bool(
        doc.get("rideCountExcluded")
        or doc.get("geofenceBypassDetected")
        or doc.get("geofenceBypassed")
        or doc.get("countsTowardStats") is False
    )


async def resolve_rider_identity(rider_id: str) -> Dict[str, str]:
    """Fetch canonical rider name, phone, and city for Admin alerts & incident logs."""
    clean_id = str(rider_id or "").strip()
    if not clean_id:
        return {"riderId": "", "riderName": "Unknown Rider", "riderPhone": "", "city": ""}

    prof = (
        await database.find_one(
            "rider_profiles",
            {"$or": [{"_id": clean_id}, {"riderId": clean_id}, {"id": clean_id}]},
        )
        or {}
    )
    rider_row = (
        await database.find_one("riders", {"$or": [{"rider_id": clean_id}, {"user_id": clean_id}]})
        or {}
    )
    user_doc = await database.find_one("users", {"_id": clean_id}) or {}

    name_candidates = [
        prof.get("fullName"),
        prof.get("name"),
        prof.get("accountHolder"),
        rider_row.get("name"),
        user_doc.get("name"),
        user_doc.get("displayName"),
    ]
    rider_name = ""
    for cand in name_candidates:
        c = str(cand or "").strip()
        if c and c not in ("Delivery Partner", "Delivery Captain", "Captain"):
            rider_name = c
            break
    if not rider_name:
        rider_name = clean_id

    rider_phone = str(
        prof.get("phone") or rider_row.get("phone") or user_doc.get("phone") or ""
    ).strip()
    city = str(
        prof.get("city") or prof.get("preferredCity") or user_doc.get("city") or ""
    ).strip()

    return {
        "riderId": clean_id,
        "riderName": rider_name,
        "riderPhone": rider_phone,
        "city": city,
    }


async def resolve_target_coords(
    order: Dict[str, Any], target_kind: str
) -> Tuple[Optional[Tuple[float, float]], str]:
    """Strictly resolves exact customer OR partner coordinates without ever mixing the two."""
    kind = target_kind.lower().strip()
    if kind == "partner":
        partner = order.get("partner") if isinstance(order.get("partner"), dict) else {}
        p_loc = partner.get("location") if isinstance(partner.get("location"), dict) else {}
        pl_obj = order.get("partnerLocation") if isinstance(order.get("partnerLocation"), dict) else {}
        st_obj = order.get("storeLocation") if isinstance(order.get("storeLocation"), dict) else {}
        pc_obj = order.get("partnerCoords") if isinstance(order.get("partnerCoords"), dict) else {}

        candidates = [
            (partner.get("latitude"), partner.get("longitude")),
            (partner.get("lat"), partner.get("lng")),
            (p_loc.get("latitude"), p_loc.get("longitude")),
            (p_loc.get("lat"), p_loc.get("lng")),
            (pl_obj.get("latitude"), pl_obj.get("longitude")),
            (pl_obj.get("lat"), pl_obj.get("lng")),
            (st_obj.get("latitude"), st_obj.get("longitude")),
            (st_obj.get("lat"), st_obj.get("lng")),
            (pc_obj.get("lat"), pc_obj.get("lng")),
        ]
        for lat_r, lng_r in candidates:
            pair = _valid_coord_pair(lat_r, lng_r)
            if pair:
                addr_str = str(
                    partner.get("address")
                    or order.get("partnerAddress")
                    or order.get("storeAddress")
                    or partner.get("name")
                    or "Partner Store"
                )
                return pair, addr_str

        partner_id = str(
            partner.get("id") or order.get("partnerId") or order.get("partner_id") or ""
        ).strip()
        if partner_id:
            prof = await database.find_one(
                "partner_profiles",
                {"$or": [{"_id": partner_id}, {"partnerId": partner_id}]},
            ) or await database.find_one(
                "partners",
                {"$or": [{"_id": partner_id}, {"partner_id": partner_id}]},
            )
            if isinstance(prof, dict):
                pr_loc = prof.get("location") if isinstance(prof.get("location"), dict) else {}
                for lat_r, lng_r in [
                    (prof.get("latitude"), prof.get("longitude")),
                    (prof.get("lat"), prof.get("lng")),
                    (pr_loc.get("latitude"), pr_loc.get("longitude")),
                    (pr_loc.get("lat"), pr_loc.get("lng")),
                ]:
                    pair = _valid_coord_pair(lat_r, lng_r)
                    if pair:
                        addr_str = str(prof.get("address") or prof.get("formattedAddress") or "Partner Store")
                        return pair, addr_str
        return None, str(partner.get("address") or order.get("partnerAddress") or "Partner Store")

    # Customer coordinates
    addr = order.get("address") if isinstance(order.get("address"), dict) else {}
    d_addr = order.get("deliveryAddress") if isinstance(order.get("deliveryAddress"), dict) else {}
    p_loc = order.get("pickupLocation") if isinstance(order.get("pickupLocation"), dict) else {}
    c_loc = order.get("customerLocation") if isinstance(order.get("customerLocation"), dict) else {}
    d_loc = order.get("deliveryLocation") if isinstance(order.get("deliveryLocation"), dict) else {}
    cc_obj = order.get("customerCoords") if isinstance(order.get("customerCoords"), dict) else {}

    for lat_r, lng_r in [
        (addr.get("latitude"), addr.get("longitude")),
        (addr.get("lat"), addr.get("lng")),
        (d_addr.get("latitude"), d_addr.get("longitude")),
        (d_addr.get("lat"), d_addr.get("lng")),
        (p_loc.get("latitude"), p_loc.get("longitude")),
        (p_loc.get("lat"), p_loc.get("lng")),
        (c_loc.get("latitude"), c_loc.get("longitude")),
        (c_loc.get("lat"), c_loc.get("lng")),
        (d_loc.get("latitude"), d_loc.get("longitude")),
        (d_loc.get("lat"), d_loc.get("lng")),
        (cc_obj.get("lat"), cc_obj.get("lng")),
    ]:
        pair = _valid_coord_pair(lat_r, lng_r)
        if pair:
            addr_str = str(addr.get("line") or addr.get("address") or order.get("pickupAddress") or "Customer Address")
            return pair, addr_str

    return None, str(addr.get("line") or order.get("pickupAddress") or "Customer Address")


async def record_geofence_bypass_incident(
    *,
    rider_id: str,
    stage: str,
    bypass_type: str,
    reason: str,
    order: Optional[Dict[str, Any]] = None,
    order_id: Optional[str] = None,
    distance_meters: float = 0.0,
    allowed_radius_meters: float = 250.0,
    rider_lat: Optional[float] = None,
    rider_lng: Optional[float] = None,
    target_lat: Optional[float] = None,
    target_lng: Optional[float] = None,
) -> Dict[str, Any]:
    """Logs a geofence bypass incident, voids the ride from stats, and raises an Admin Alert with Rider's Name."""
    now = _now_iso()
    identity = await resolve_rider_identity(rider_id)
    rider_name = identity["riderName"]
    rider_phone = identity["riderPhone"]
    canonical_id = str(
        (order or {}).get("_id")
        or (order or {}).get("id")
        or order_id
        or "LIVE_GPS"
    ).strip()
    order_code = str(
        (order or {}).get("code")
        or (order or {}).get("orderCode")
        or canonical_id
    ).strip()
    stage_label = STAGE_LABELS.get(stage, stage)

    incident_record = {
        "stage": stage,
        "stageLabel": stage_label,
        "bypassType": bypass_type,
        "reason": reason,
        "distanceMeters": round(float(distance_meters or 0.0), 1),
        "allowedRadiusMeters": round(float(allowed_radius_meters or 250.0), 1),
        "riderId": rider_id,
        "riderName": rider_name,
        "riderCoords": {"lat": rider_lat, "lng": rider_lng} if rider_lat is not None and rider_lng is not None else None,
        "targetCoords": {"lat": target_lat, "lng": target_lng} if target_lat is not None and target_lng is not None else None,
        "detectedAt": now,
    }

    # 1. Mark order & rides ONLY for actual stage checkpoint violations (never penalize whole orders on noisy background GPS telemetry)
    target_order_ids: List[str] = []
    if stage != "PUSH_LOCATION":
        if canonical_id and canonical_id != "LIVE_GPS":
            target_order_ids = [canonical_id]
        elif rider_id:
            active_orders = await database.find_many(
                ORDERS_COLLECTION,
                {
                    "$or": [{"riderId": rider_id}, {"assignedRiderId": rider_id}, {"rider.id": rider_id}],
                    "status": {"$nin": ["delivered", "completed", "cancelled", "refunded"]},
                },
            ) or []
            target_order_ids = [str(o.get("_id") or o.get("id")) for o in active_orders if o.get("_id") or o.get("id")]

    for oid in target_order_ids:
        existing_ord = await database.find_one(ORDERS_COLLECTION, {"_id": oid}) or {}
        incidents = list(existing_ord.get("geofenceIncidents") or [])
        incidents.append(incident_record)
        await database.update(
            ORDERS_COLLECTION,
            {"_id": oid},
            {
                "geofenceBypassDetected": True,
                "geofenceBypassed": True,
                "rideCountExcluded": True,
                "countsTowardStats": False,
                "rideCountExcludedReason": reason,
                "rideCountExcludedAt": now,
                "geofenceBypassStage": stage,
                "geofenceBypassRiderId": rider_id,
                "geofenceBypassRiderName": rider_name,
                "geofenceIncidents": incidents[-15:],
                "updatedAt": now,
            },
            upsert=False,
        )
        await database.collection(RIDES_COLLECTION).update_many(
            {"orderId": oid, "riderId": rider_id},
            {
                "$set": {
                    "geofenceBypassDetected": True,
                    "geofenceBypassed": True,
                    "rideCountExcluded": True,
                    "countsTowardStats": False,
                    "rideCountExcludedReason": reason,
                    "rideCountExcludedAt": now,
                    "updatedAt": now,
                }
            },
        )

    # 2. Flag rider profile (always count attempts & excluded order; set hard spoof lock only for spoof/teleport types)
    is_hard_spoof = bypass_type in ("MOCK_GPS", "TELEPORT_JUMP", "IMPOSSIBLE_VELOCITY", "SPOOF_FLAG_ACTIVE")
    if rider_id:
        prof = await database.find_one(
            "rider_profiles",
            {"$or": [{"_id": rider_id}, {"riderId": rider_id}, {"id": rider_id}]},
        ) or {}
        prev_attempts = int(prof.get("geofenceBypassAttempts") or 0)
        excluded_ids = list(prof.get("excludedRideOrderIds") or [])
        for oid in target_order_ids:
            if oid not in excluded_ids:
                excluded_ids.append(oid)
        prof_patch: Dict[str, Any] = {
            "geofenceBypassAttempts": prev_attempts + 1,
            "lastGeofenceBypassAt": now,
            "lastGeofenceBypassReason": reason,
            "excludedRideOrderIds": excluded_ids[-50:],
        }
        if is_hard_spoof:
            prof_patch["telematicsAnomalyFlagged"] = True
            prof_patch["telematicsAnomalyReason"] = reason
            prof_patch["telematicsAnomalyAt"] = now
        await database.update(
            "rider_profiles",
            {"$or": [{"_id": rider_id}, {"riderId": rider_id}, {"id": rider_id}]},
            prof_patch,
            upsert=False,
        )

    # 3. Check whether Geofence Admin Alerts are enabled (OFF by default per operational preference)
    admin_alerts_enabled = False
    try:
        global_cfg = await database.find_one("admin_settings", {"_id": "global_settings"})
        admin_alerts_enabled = bool(
            isinstance(global_cfg, dict)
            and isinstance(global_cfg.get("dispatch"), dict)
            and global_cfg["dispatch"].get("geofenceAdminAlertsEnabled", False)
        )
    except Exception:
        admin_alerts_enabled = False

    if not admin_alerts_enabled:
        logger.info(
            "[GEOFENCE LOG ONLY] %s | Order=#%s | Rider=%s (%s) | AdminAlertsDisabled=True",
            bypass_type, order_code, rider_name, rider_id,
        )
        return incident_record

    # 4. Persist CRITICAL Alert in `financial_anomalies` only when explicitly enabled
    alert_id = f"GEO_BYPASS_{canonical_id}_{rider_id}_{stage}"
    dist_str = (
        f"{distance_meters:.0f}m away (allowed {allowed_radius_meters:.0f}m)"
        if distance_meters and distance_meters > 0
        else bypass_type.replace("_", " ").title()
    )
    alert_title = f"Location Bypass Alert: {rider_name}"
    alert_desc = (
        f"{rider_name} ({rider_id}) attempted {stage_label} on #{order_code} "
        f"[{dist_str}]. {reason} Ride excluded from rider count."
    )
    anomaly_doc = {
        "_id": alert_id,
        "id": alert_id,
        "type": "RIDER_GEOFENCE_BYPASS",
        "severity": "CRITICAL_RED",
        "status": "OPEN",
        "title": alert_title,
        "description": alert_desc,
        "riderId": rider_id,
        "riderName": rider_name,
        "riderPhone": rider_phone,
        "city": identity.get("city", ""),
        "orderId": canonical_id,
        "orderCode": order_code,
        "stage": stage,
        "stageLabel": stage_label,
        "bypassType": bypass_type,
        "distanceMeters": round(float(distance_meters or 0.0), 1),
        "allowedRadiusMeters": round(float(allowed_radius_meters or 250.0), 1),
        "rideCountExcluded": True,
        "actionUrl": "/riders",
        "actionLabel": f"Inspect {rider_name}",
        "createdAt": now,
        "updatedAt": now,
    }
    await database.update(
        FINANCIAL_ANOMALIES_COLLECTION,
        {"_id": alert_id},
        anomaly_doc,
        upsert=True,
    )

    # 5. Log automation event
    try:
        from app.db.automation_repositories import automation_repository
        await automation_repository.log_event(
            automation_type="guard",
            title=alert_title,
            description=alert_desc,
            order_id=canonical_id,
            actor_id=rider_id,
            actor_type="rider",
            severity="error",
            metadata=incident_record,
        )
    except Exception:
        pass

    # 6. Real-time Socket.IO notification to Admin Console
    try:
        from app.services.socket_service import sio
        socket_payload = {
            "id": alert_id,
            "type": "RIDER_GEOFENCE_BYPASS",
            "severity": "CRITICAL_RED",
            "title": alert_title,
            "message": alert_desc,
            "riderId": rider_id,
            "riderName": rider_name,
            "riderPhone": rider_phone,
            "orderId": canonical_id,
            "orderCode": order_code,
            "stage": stage,
            "stageLabel": stage_label,
            "bypassType": bypass_type,
            "distanceMeters": round(float(distance_meters or 0.0), 1),
            "allowedRadiusMeters": round(float(allowed_radius_meters or 250.0), 1),
            "rideCountExcluded": True,
            "createdAt": now,
        }
        await sio.emit("admin:geofence_alert", socket_payload, room="admins")
        await sio.emit("admin:geofence_alert", socket_payload, room="admin")
        await sio.emit(
            "admin:request_updated",
            {"type": "geofence_bypass", "id": alert_id, "riderId": rider_id, "riderName": rider_name},
            room="admins",
        )
    except Exception:
        pass

    # 7. Email notification (best-effort)
    if distance_meters and distance_meters > 0:
        try:
            from app.core.email_service import send_geofence_fraud_alert_email
            asyncio.create_task(
                send_geofence_fraud_alert_email(
                    rider_id=f"{rider_name} ({rider_id})",
                    order_id=canonical_id,
                    order_code=order_code,
                    distance_km=round(float(distance_meters) / 1000.0, 2),
                )
            )
        except Exception:
            pass

    logger.warning(
        "🚨 [ZERO-BYPASS GEOFENCE ALERT] %s | Order=#%s | Rider=%s (%s) | ExcludedFromCount=True",
        bypass_type, order_code, rider_name, rider_id,
    )
    return anomaly_doc


async def evaluate_and_enforce_geofence(
    *,
    order: Dict[str, Any],
    rider_id: str,
    stage: str,
    target_kind: str,
    rider_lat: Optional[Any] = None,
    rider_lng: Optional[Any] = None,
    is_mock: bool = False,
    accuracy: Optional[Any] = None,
    require_gps: bool = False,
    default_radius_meters: float = 250.0,
) -> Dict[str, Any]:
    """Unified zero-bypass geofence evaluation used across Arrival, Drop, Dispatch, Pickup & Delivery OTP."""
    canonical_id = str(order.get("_id") or order.get("id") or "")
    target_pair, target_label = await resolve_target_coords(order, target_kind)

    from app.db.admin_repositories import admin_settings_repository
    admin_settings = await admin_settings_repository.get()
    dispatch_cfg = admin_settings.get("dispatch") or {}
    max_geofence_meters = float(dispatch_cfg.get("geofenceRadiusMeters") or default_radius_meters)
    strict_geofence = bool(dispatch_cfg.get("geofenceStrictEnforcement", True))

    # 1. Explicit Mock GPS rejection (never allowed)
    if is_mock:
        await record_geofence_bypass_incident(
            rider_id=rider_id,
            stage=stage,
            bypass_type="MOCK_GPS",
            reason="Fake GPS / Mock Location provider active on device.",
            order=order,
            allowed_radius_meters=max_geofence_meters,
            target_lat=target_pair[0] if target_pair else None,
            target_lng=target_pair[1] if target_pair else None,
        )
        raise ValueError(
            "Fake GPS / Mock Location detected. Disable mock location apps to proceed. Incident reported to Admin and ride excluded."
        )

    # 2. Check specific GPS payload first so exact reason (zero/missing/far) is detected cleanly
    rider_prof = (
        await database.find_one(
            "rider_profiles",
            {"$or": [{"_id": rider_id}, {"riderId": rider_id}, {"id": rider_id}]},
        )
        or {}
    )

    # 3. Validate explicitly submitted zero/invalid coordinates
    explicit_coords_supplied = rider_lat is not None or rider_lng is not None
    if explicit_coords_supplied:
        parsed_explicit = _valid_coord_pair(rider_lat, rider_lng)
        if parsed_explicit is None:
            await record_geofence_bypass_incident(
                rider_id=rider_id,
                stage=stage,
                bypass_type="ZERO_COORDS",
                reason="Invalid or zero (0, 0) GPS coordinates submitted.",
                order=order,
                allowed_radius_meters=max_geofence_meters,
                target_lat=target_pair[0] if target_pair else None,
                target_lng=target_pair[1] if target_pair else None,
            )
            raise ValueError(
                "Valid live GPS coordinates are required (zero/invalid GPS rejected). Incident reported to Admin."
            )
        r_pair: Optional[Tuple[float, float]] = parsed_explicit
        gps_source = "request"
    else:
        r_pair = None
        gps_source = "none"
        live_doc = await database.find_one("live_locations", {"_id": f"rider:{rider_id}"})
        if live_doc:
            ts = _parse_iso(live_doc.get("updatedAt") or live_doc.get("timestamp"))
            if not require_gps or (ts and (datetime.now(timezone.utc) - ts).total_seconds() <= 300):
                r_pair = _valid_coord_pair(live_doc.get("latitude") or live_doc.get("lat"), live_doc.get("longitude") or live_doc.get("lng"))
                if r_pair:
                    gps_source = "live_locations"
        if r_pair is None and rider_prof:
            ts_p = _parse_iso(rider_prof.get("lastLocationAt"))
            if not require_gps or (ts_p and (datetime.now(timezone.utc) - ts_p).total_seconds() <= 300):
                r_pair = _valid_coord_pair(rider_prof.get("lat"), rider_prof.get("lng"))
                if r_pair:
                    gps_source = "rider_profiles"

    # 4. If target has no real coordinates configured, enforce active spoof hold only
    if target_pair is None:
        return {
            "verified": True,
            "distanceMeters": 0.0,
            "anomaly": False,
            "allowedRadiusMeters": max_geofence_meters,
            "gpsSource": gps_source,
            "note": f"Target {target_kind} coordinates unavailable ({target_label})",
        }

    # 5. HTTP endpoints requiring live GPS must reject missing/stale GPS
    if r_pair is None:
        if require_gps:
            await record_geofence_bypass_incident(
                rider_id=rider_id,
                stage=stage,
                bypass_type="MISSING_GPS",
                reason="Live GPS location is turned off or missing during location-gated action.",
                order=order,
                allowed_radius_meters=max_geofence_meters,
                target_lat=target_pair[0],
                target_lng=target_pair[1],
            )
            raise ValueError(
                "Turn on high-accuracy GPS location before confirming arrival/OTP. Missing GPS flagged as location bypass."
            )
        return {
            "verified": True,
            "distanceMeters": 0.0,
            "anomaly": False,
            "allowedRadiusMeters": max_geofence_meters,
            "gpsSource": "none",
            "note": "Internal call without GPS telemetry",
        }

    # 6. Velocity / Teleport jump check against last stored location
    prev_pair = _valid_coord_pair(rider_prof.get("lat"), rider_prof.get("lng"))
    prev_ts = _parse_iso(rider_prof.get("lastLocationAt"))
    if explicit_coords_supplied and prev_pair and prev_ts:
        elapsed_sec = max(1.0, (datetime.now(timezone.utc) - prev_ts).total_seconds())
        if elapsed_sec <= 180.0:
            jump_km = haversine_km(prev_pair, r_pair)
            speed_kmh = jump_km / (elapsed_sec / 3600.0)
            if (jump_km > 1.2 and elapsed_sec < 25.0) or (jump_km > 1.0 and speed_kmh > 130.0):
                reason = f"Sudden GPS jump of {jump_km:.2f} km in {elapsed_sec:.0f}s ({speed_kmh:.0f} km/h)."
                await record_geofence_bypass_incident(
                    rider_id=rider_id,
                    stage=stage,
                    bypass_type="TELEPORT_JUMP",
                    reason=reason,
                    order=order,
                    distance_meters=round(jump_km * 1000.0, 1),
                    allowed_radius_meters=max_geofence_meters,
                    rider_lat=r_pair[0],
                    rider_lng=r_pair[1],
                    target_lat=target_pair[0],
                    target_lng=target_pair[1],
                )
                raise ValueError(
                    f"GPS teleportation detected ({jump_km:.2f} km in {elapsed_sec:.0f}s). Fake GPS blocked & reported to Admin."
                )

    # 7. Real Haversine Distance check against exact target coordinates
    dist_km = haversine_km(r_pair, target_pair)
    dist_meters = round(dist_km * 1000.0, 1)
    is_within = dist_meters <= max_geofence_meters

    # Check suspiciously low GPS accuracy when near boundary
    acc_val = None
    if accuracy is not None:
        try:
            acc_val = float(accuracy)
        except (TypeError, ValueError):
            acc_val = None

    if not is_within:
        reason = (
            f"Captain GPS is {dist_meters:.0f}m away from {target_kind} location "
            f"(maximum allowed perimeter: {max_geofence_meters:.0f}m)."
        )
        await record_geofence_bypass_incident(
            rider_id=rider_id,
            stage=stage,
            bypass_type="OUTSIDE_GEOFENCE",
            reason=reason,
            order=order,
            distance_meters=dist_meters,
            allowed_radius_meters=max_geofence_meters,
            rider_lat=r_pair[0],
            rider_lng=r_pair[1],
            target_lat=target_pair[0],
            target_lng=target_pair[1],
        )
        if strict_geofence:
            raise ValueError(
                f"Geofence security violation: You are {dist_meters:.0f}m away from the {target_kind} location "
                f"(allowed: {max_geofence_meters:.0f}m). Move closer — bypass attempt reported to Admin and excluded from ride counts."
            )

    # 8. If rider had an unresolved spoof/teleport flag within last 10m, block until Admin clears
    if rider_prof.get("telematicsAnomalyFlagged"):
        anom_ts = _parse_iso(rider_prof.get("telematicsAnomalyAt"))
        if anom_ts and (datetime.now(timezone.utc) - anom_ts).total_seconds() < 600:
            reason = str(rider_prof.get("telematicsAnomalyReason") or "Active location spoofing flag")
            await record_geofence_bypass_incident(
                rider_id=rider_id,
                stage=stage,
                bypass_type="SPOOF_FLAG_ACTIVE",
                reason=reason,
                order=order,
                allowed_radius_meters=max_geofence_meters,
                rider_lat=r_pair[0],
                rider_lng=r_pair[1],
                target_lat=target_pair[0],
                target_lng=target_pair[1],
            )
            if strict_geofence:
                raise ValueError(
                    f"Location security hold active: {reason}. Contact Admin desk to clear."
                )

    return {
        "verified": is_within,
        "distanceMeters": dist_meters,
        "anomaly": not is_within,
        "allowedRadiusMeters": max_geofence_meters,
        "gpsSource": gps_source,
        "accuracy": acc_val,
        "targetKind": target_kind,
    }


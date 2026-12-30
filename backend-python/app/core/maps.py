"""QuickPress Geospatial Core — 100% Ola Maps (Krutrim) Only.

Every server-side geospatial capability (geocoding, reverse geocoding, Places
autocomplete/details, two-wheeler routes, route matrix, live order ETA, and
store coordinate resolution) executes exclusively through Ola Maps Platform.
"""

from __future__ import annotations

import logging
import math
from typing import Any, Dict, List, Optional, Tuple

from app.core import ola_maps

logger = logging.getLogger(__name__)

_MAX_CACHE_ENTRIES = 1000
_GEOCODE_CACHE: Dict[str, Dict[str, Any]] = {}
_REVERSE_GEOCODE_CACHE: Dict[str, Dict[str, Any]] = {}
_AUTOCOMPLETE_CACHE: Dict[str, List[Dict[str, Any]]] = {}
_ORDER_ETA_CACHE: Dict[str, Dict[str, Any]] = {}


def maps_configured() -> bool:
    return ola_maps.is_configured()


def _cache_put(store: Dict[str, Any], key: str, value: Any) -> None:
    if len(store) >= _MAX_CACHE_ENTRIES:
        oldest_key = next(iter(store), None)
        if oldest_key is not None:
            store.pop(oldest_key, None)
    store[key] = value


async def geocode(address: str) -> Dict[str, Any]:
    clean = (address or "").strip()
    cache_key = clean.lower()
    if cache_key in _GEOCODE_CACHE:
        return dict(_GEOCODE_CACHE[cache_key])
    mapped = await ola_maps.geocode(clean)
    _cache_put(_GEOCODE_CACHE, cache_key, mapped)
    return dict(mapped)


async def reverse_geocode(latitude: float, longitude: float) -> Dict[str, Any]:
    cache_key = f"{round(latitude, 3)},{round(longitude, 3)}"
    if cache_key in _REVERSE_GEOCODE_CACHE:
        cached = dict(_REVERSE_GEOCODE_CACHE[cache_key])
        cached["latitude"] = latitude
        cached["longitude"] = longitude
        return cached
    mapped = await ola_maps.reverse_geocode(latitude, longitude)
    if mapped.get("city") or mapped.get("pincode"):
        _cache_put(_REVERSE_GEOCODE_CACHE, cache_key, mapped)
    return dict(mapped)


async def autocomplete(
    query: str,
    latitude: Optional[float] = None,
    longitude: Optional[float] = None,
    radius_meters: int = 30_000,
) -> List[Dict[str, Any]]:
    clean = (query or "").strip()
    cache_key = f"{clean.lower()}:{round(latitude, 2) if latitude is not None else 'none'}:{round(longitude, 2) if longitude is not None else 'none'}:{radius_meters}"
    if cache_key in _AUTOCOMPLETE_CACHE:
        return list(_AUTOCOMPLETE_CACHE[cache_key])
    suggestions = await ola_maps.autocomplete(clean, latitude, longitude, radius_meters)
    _cache_put(_AUTOCOMPLETE_CACHE, cache_key, suggestions)
    return list(suggestions)


async def place_details(place_id: str) -> Dict[str, Any]:
    return await ola_maps.place_details(place_id)


async def compute_route(
    origin: Tuple[float, float],
    destination: Tuple[float, float],
    travel_mode: str = "TWO_WHEELER",
) -> Dict[str, Any]:
    return await ola_maps.compute_route(origin, destination, travel_mode=travel_mode)


async def route_matrix(
    origins: List[Tuple[float, float]],
    destinations: List[Tuple[float, float]],
    travel_mode: str = "DRIVE",
) -> List[Dict[str, Any]]:
    return await ola_maps.route_matrix(origins, destinations, travel_mode=travel_mode)


# --------------------------------------------------------------------------
# Delivery radius & store coordinate resolution
# --------------------------------------------------------------------------


def haversine_km(a: Tuple[float, float], b: Tuple[float, float]) -> float:
    lat1, lon1 = math.radians(a[0]), math.radians(a[1])
    lat2, lon2 = math.radians(b[0]), math.radians(b[1])
    d_lat, d_lon = lat2 - lat1, lon2 - lon1
    h = math.sin(d_lat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(d_lon / 2) ** 2
    return round(2 * 6371.0088 * math.asin(math.sqrt(h)), 3)


def is_valid_lat_lng(lat: Any, lng: Any) -> bool:
    """Return True if lat/lng are finite terrestrial coordinates excluding (0.0, 0.0)."""
    try:
        if lat is None or lng is None or isinstance(lat, bool) or isinstance(lng, bool):
            return False
        la = float(lat)
        lo = float(lng)
    except (TypeError, ValueError):
        return False
    if not (math.isfinite(la) and math.isfinite(lo)):
        return False
    if abs(la) > 90.0 or abs(lo) > 180.0:
        return False
    return abs(la) > 0.01 or abs(lo) > 0.01


def extract_valid_lat_lng(doc: Any) -> Optional[Tuple[float, float]]:
    """Extract validated (lat, lng) from a dict or Pydantic/ORM object."""
    if not doc:
        return None
    if isinstance(doc, dict):
        loc = doc.get("location") if isinstance(doc.get("location"), dict) else {}
        center = doc.get("center") if isinstance(doc.get("center"), dict) else {}
        cand_lat = doc.get("latitude") if doc.get("latitude") is not None else doc.get("lat")
        if cand_lat is None:
            cand_lat = loc.get("latitude") if loc.get("latitude") is not None else loc.get("lat")
        if cand_lat is None:
            cand_lat = center.get("lat") if center.get("lat") is not None else center.get("latitude")
        cand_lng = doc.get("longitude") if doc.get("longitude") is not None else doc.get("lng")
        if cand_lng is None:
            cand_lng = loc.get("longitude") if loc.get("longitude") is not None else loc.get("lng")
        if cand_lng is None:
            cand_lng = center.get("lng") if center.get("lng") is not None else center.get("longitude")
    else:
        cand_lat = getattr(doc, "latitude", None)
        if cand_lat is None:
            cand_lat = getattr(doc, "lat", None)
        cand_lng = getattr(doc, "longitude", None)
        if cand_lng is None:
            cand_lng = getattr(doc, "lng", None)
    if is_valid_lat_lng(cand_lat, cand_lng):
        return (float(cand_lat), float(cand_lng))
    return None


async def resolve_store_coordinates(
    *,
    latitude: Any = None,
    longitude: Any = None,
    lat: Any = None,
    lng: Any = None,
    address: Optional[str] = None,
    city: Optional[str] = None,
) -> Optional[Tuple[float, float]]:
    """Resolve real store coordinates: explicit pin -> Ola address geocode -> active city DB hub -> city geocode."""
    import asyncio

    raw_lat = latitude if latitude is not None else lat
    raw_lng = longitude if longitude is not None else lng
    if is_valid_lat_lng(raw_lat, raw_lng):
        return (float(raw_lat), float(raw_lng))

    addr_str = ", ".join([p.strip() for p in (str(address or ""), str(city or "")) if p and p.strip()])
    if str(address or "").strip():
        try:
            geo = await asyncio.wait_for(geocode(addr_str), timeout=3.0)
            g_coords = extract_valid_lat_lng(geo)
            if g_coords:
                return g_coords
        except Exception:
            pass

    city_norm = str(city or "").strip().lower()
    if city_norm:
        try:
            from app.db.client import database

            all_cities = (await database.find_many("cities", {}) or []) + (
                await database.find_many("admin_cities", {}) or []
            )
            for cdoc in all_cities:
                cname = str(cdoc.get("city") or cdoc.get("name") or "").strip().lower()
                if cname and (cname == city_norm or cname in city_norm or city_norm in cname):
                    c_coords = extract_valid_lat_lng(cdoc)
                    if c_coords:
                        return c_coords
        except Exception:
            pass
        try:
            city_query = f"{str(city).strip()}, India"
            geo = await asyncio.wait_for(geocode(city_query), timeout=3.0)
            g_coords = extract_valid_lat_lng(geo)
            if g_coords:
                return g_coords
        except Exception:
            pass
    return None


def _extract_order_target_coords(order_doc: Dict[str, Any]) -> Optional[Tuple[float, float]]:
    """Resolve current leg target coordinates (customer address vs partner store) from order state."""
    st = str(order_doc.get("status") or "").lower()
    is_to_store = st in {"picked_up", "in_transit_store", "arriving_store", "at_partner"}
    if is_to_store:
        p = order_doc.get("partner") or {}
        lat = p.get("latitude") or p.get("lat") or order_doc.get("partnerLat")
        lng = p.get("longitude") or p.get("lng") or order_doc.get("partnerLng")
        if lat is not None and lng is not None:
            return (float(lat), float(lng))

    addr = (
        order_doc.get("deliveryAddress")
        if st in {"delivery_rider_assigned", "delivery_rider_accepted", "out_for_delivery"}
        else None
    )
    if not isinstance(addr, dict) or (addr.get("latitude") is None and addr.get("lat") is None):
        addr = order_doc.get("address") or order_doc.get("pickupAddress") or {}
    if isinstance(addr, dict):
        lat = addr.get("latitude") or addr.get("lat")
        lng = addr.get("longitude") or addr.get("lng")
        if lat is not None and lng is not None:
            return (float(lat), float(lng))
    lat = order_doc.get("customerLat") or order_doc.get("pickupLat")
    lng = order_doc.get("customerLng") or order_doc.get("pickupLng")
    if lat is not None and lng is not None:
        return (float(lat), float(lng))
    return None


async def compute_order_live_eta(
    order_doc: Dict[str, Any],
    rider_lat: float,
    rider_lng: float,
    *,
    supplied_eta_mins: Optional[int] = None,
    supplied_distance_km: Optional[float] = None,
) -> Optional[Dict[str, Any]]:
    """Compute throttled traffic-aware two-wheeler ETA and distance for an active rider leg."""
    import time

    target = _extract_order_target_coords(order_doc)
    if target is None:
        if supplied_eta_mins is not None:
            return {
                "etaMinutes": max(0, int(supplied_eta_mins)),
                "remainingDistanceKm": round(float(supplied_distance_km or 0.0), 2),
                "trafficDelayMinutes": 0,
                "etaSource": "rider_nav",
            }
        return None

    t_lat, t_lng = target
    order_key = str(order_doc.get("_id") or order_doc.get("id") or "ord")
    cache_key = f"{order_key}:{t_lat:.4f},{t_lng:.4f}"
    now_ts = time.monotonic()

    if supplied_eta_mins is not None and supplied_distance_km is not None:
        eta_val = max(0, int(supplied_eta_mins))
        dist_val = round(max(0.0, float(supplied_distance_km)), 2)
        _ORDER_ETA_CACHE[cache_key] = {
            "ts": now_ts,
            "origin": (rider_lat, rider_lng),
            "etaMinutes": eta_val,
            "remainingDistanceKm": dist_val,
            "trafficDelayMinutes": 0,
            "etaSource": "rider_nav",
        }
        return _ORDER_ETA_CACHE[cache_key]

    cached = _ORDER_ETA_CACHE.get(cache_key)
    if cached:
        moved_km = haversine_km(cached["origin"], (rider_lat, rider_lng))
        age_sec = now_ts - float(cached.get("ts") or 0)
        if age_sec < 20.0 and moved_km < 0.15:
            direct_km = haversine_km((rider_lat, rider_lng), target)
            return {
                "etaMinutes": (
                    max(1, min(int(cached["etaMinutes"]), max(1, round((direct_km / 24.0) * 60))))
                    if direct_km < float(cached["remainingDistanceKm"])
                    else int(cached["etaMinutes"])
                ),
                "remainingDistanceKm": round(min(float(cached["remainingDistanceKm"]), max(direct_km, 0.05)), 2),
                "trafficDelayMinutes": int(cached.get("trafficDelayMinutes") or 0),
                "etaSource": str(cached.get("etaSource") or "ola_routes"),
            }

    try:
        route_res = await compute_route((rider_lat, rider_lng), (t_lat, t_lng), travel_mode="TWO_WHEELER")
        dist_km = round(float(route_res.get("distanceKm") or haversine_km((rider_lat, rider_lng), target)), 2)
        eta_mins = 0 if dist_km <= 0.04 else max(1, int(route_res.get("etaMinutes") or 1))
        entry = {
            "ts": now_ts,
            "origin": (rider_lat, rider_lng),
            "etaMinutes": eta_mins,
            "remainingDistanceKm": dist_km,
            "trafficDelayMinutes": int(route_res.get("trafficDelayMinutes") or 0),
            "etaSource": "ola_routes",
        }
    except Exception:
        dist_km = round(haversine_km((rider_lat, rider_lng), target), 2)
        eta_mins = 0 if dist_km <= 0.04 else max(1, round((dist_km / 24.0) * 60))
        entry = {
            "ts": now_ts,
            "origin": (rider_lat, rider_lng),
            "etaMinutes": eta_mins,
            "remainingDistanceKm": dist_km,
            "trafficDelayMinutes": 0,
            "etaSource": "haversine",
        }

    _ORDER_ETA_CACHE[cache_key] = entry
    return entry

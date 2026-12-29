"""Google Maps Platform integration — 100% Google Maps Only & environment driven.

The server API key comes from GOOGLE_MAPS_SERVER_API_KEY (or legacy GOOGLE_API_KEY).
Every server-side map capability (geocoding, reverse geocoding, Places (New)
autocomplete/details, Routes v2, Route Matrix v2, delivery radius) exclusively
calls official Google Maps Platform APIs.

APIs used:
  • Geocoding API              maps.googleapis.com/maps/api/geocode/json
  • Places API (New)           places.googleapis.com/v1/places:autocomplete
  • Place Details (New)        places.googleapis.com/v1/places/{placeId}
  • Routes API v2              routes.googleapis.com/directions/v2:computeRoutes
  • Route Matrix API v2        routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix
"""

from __future__ import annotations

import json
import logging
import math
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional, Tuple

import anyio
from fastapi import HTTPException, status

from app.config import get_settings

logger = logging.getLogger(__name__)

GEOCODE_URL = "https://maps.googleapis.com/maps/api/geocode/json"
PLACES_AUTOCOMPLETE_URL = "https://places.googleapis.com/v1/places:autocomplete"
PLACES_DETAILS_URL = "https://places.googleapis.com/v1/places/"
ROUTES_URL = "https://routes.googleapis.com/directions/v2:computeRoutes"
ROUTE_MATRIX_URL = "https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix"

TIMEOUT_SECONDS = 12
_MAX_CACHE_ENTRIES = 1000


def maps_configured() -> bool:
    return bool(get_settings().maps_server_key)


def _require_key() -> str:
    key = get_settings().maps_server_key
    if not key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="GOOGLE_MAPS_SERVER_API_KEY is not configured",
        )
    return key


def _http(
    url: str,
    *,
    method: str = "GET",
    body: Optional[Dict[str, Any]] = None,
    headers: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    payload = None if body is None else json.dumps(body).encode("utf-8")
    request = urllib.request.Request(url, data=payload, method=method)
    request.add_header("Accept", "application/json")
    if payload is not None:
        request.add_header("Content-Type", "application/json")
    for name, value in (headers or {}).items():
        request.add_header(name, value)
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            return json.loads(response.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as error:  # surface Google's own message
        detail = error.read().decode("utf-8", "ignore")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Google Maps request failed [{error.code}]: {detail[:500]}",
        ) from error
    except urllib.error.URLError as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Google Maps unreachable: {error.reason}",
        ) from error


async def _call(
    url: str,
    *,
    method: str = "GET",
    body: Optional[Dict[str, Any]] = None,
    headers: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    return await anyio.to_thread.run_sync(
        lambda: _http(url, method=method, body=body, headers=headers)
    )


# --------------------------------------------------------------------------
# Geocoding / reverse geocoding
# --------------------------------------------------------------------------


def _component(components: List[Dict[str, Any]], *types: str) -> str:
    for wanted in types:
        for component in components:
            if wanted in component.get("types", []):
                return component.get("long_name", "")
    return ""


def _map_geocode_result(result: Dict[str, Any]) -> Dict[str, Any]:
    components = result.get("address_components", [])
    location = result.get("geometry", {}).get("location", {})

    premise = _component(components, "premise", "subpremise", "building")
    sublocality_2 = _component(components, "sublocality_level_2")
    sublocality_1 = _component(components, "sublocality_level_1")
    neighborhood = _component(components, "neighborhood", "sublocality")
    route = _component(components, "route", "street_address")
    poi = _component(components, "point_of_interest", "establishment", "landmark")

    # Construct rich, detailed locality without duplicate consecutive segments
    deep_locality: List[str] = []
    seen_parts = set()
    for p in (premise, sublocality_2, sublocality_1, neighborhood):
        clean_p = (p or "").strip()
        if clean_p and clean_p.lower() not in seen_parts:
            seen_parts.add(clean_p.lower())
            deep_locality.append(clean_p)
    if deep_locality:
        area = ", ".join(deep_locality)
        if route and route.lower() not in seen_parts:
            area = f"{area}, {route}"
    elif route:
        area = f"{poi}, {route}" if poi else route
    else:
        area = poi or ""

    formatted = result.get("formatted_address", "")
    if not area and formatted:
        # Fallback to the first non-country segment
        first_part = formatted.split(",")[0].strip()
        area = first_part

    city = _component(components, "locality", "administrative_area_level_3", "administrative_area_level_2")
    state = _component(components, "administrative_area_level_1")
    pincode = _component(components, "postal_code")
    country = _component(components, "country")

    return {
        "formattedAddress": formatted,
        "placeId": result.get("place_id", ""),
        "latitude": location.get("lat", 0.0),
        "longitude": location.get("lng", 0.0),
        "area": area or city or "Current Location",
        "street": route or premise or "",
        "landmark": poi or premise or "",
        "city": city,
        "state": state,
        "pincode": pincode,
        "country": country,
    }


_GEOCODE_CACHE: Dict[str, Dict[str, Any]] = {}
_REVERSE_GEOCODE_CACHE: Dict[str, Dict[str, Any]] = {}
_AUTOCOMPLETE_CACHE: Dict[str, List[Dict[str, Any]]] = {}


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

    key = _require_key()
    query = urllib.parse.urlencode({"address": clean, "region": "in", "language": "en", "key": key})
    data = await _call(f"{GEOCODE_URL}?{query}")
    status_str = str(data.get("status") or "")
    results = data.get("results") or []
    if status_str == "OK" and results:
        mapped = _map_geocode_result(results[0])
        _cache_put(_GEOCODE_CACHE, cache_key, mapped)
        return dict(mapped)
    if status_str == "ZERO_RESULTS" or not results:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Address not found on Google Maps")
    raise HTTPException(
        status_code=status.HTTP_502_BAD_GATEWAY,
        detail=f"Google Geocoding failed [{status_str}]: {data.get('error_message', '')[:200]}",
    )


async def reverse_geocode(latitude: float, longitude: float) -> Dict[str, Any]:
    # Round to ~100m bucket for 0ms repeat lookups
    cache_key = f"{round(latitude, 3)},{round(longitude, 3)}"
    if cache_key in _REVERSE_GEOCODE_CACHE:
        cached = dict(_REVERSE_GEOCODE_CACHE[cache_key])
        cached["latitude"] = latitude
        cached["longitude"] = longitude
        return cached

    key = _require_key()
    query = urllib.parse.urlencode(
        {"latlng": f"{latitude},{longitude}", "language": "en", "key": key}
    )
    data = await _call(f"{GEOCODE_URL}?{query}")
    status_str = str(data.get("status") or "")
    results = data.get("results") or []
    if status_str == "OK" and results:
        mapped = _map_geocode_result(results[0])
        mapped["latitude"] = latitude
        mapped["longitude"] = longitude
        _cache_put(_REVERSE_GEOCODE_CACHE, cache_key, mapped)
        return dict(mapped)
    if status_str == "ZERO_RESULTS":
        empty_pin = {
            "formattedAddress": f"Pinned Location ({latitude:.4f}, {longitude:.4f})",
            "placeId": f"pin_{latitude:.5f}_{longitude:.5f}",
            "latitude": latitude,
            "longitude": longitude,
            "area": "Pinned Location",
            "street": "",
            "landmark": "",
            "city": "",
            "state": "",
            "pincode": "",
            "country": "India",
        }
        return empty_pin
    raise HTTPException(
        status_code=status.HTTP_502_BAD_GATEWAY,
        detail=f"Google Reverse Geocoding failed [{status_str}]: {data.get('error_message', '')[:200]}",
    )


# --------------------------------------------------------------------------
# Places API (New) — autocomplete + details
# --------------------------------------------------------------------------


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

    key = _require_key()
    body: Dict[str, Any] = {
        "input": clean,
        "includedRegionCodes": ["IN"],
        "languageCode": "en",
    }
    if latitude is not None and longitude is not None:
        body["locationBias"] = {
            "circle": {
                "center": {"latitude": latitude, "longitude": longitude},
                "radius": float(radius_meters),
            }
        }
    data = await _call(
        PLACES_AUTOCOMPLETE_URL,
        method="POST",
        body=body,
        headers={"X-Goog-Api-Key": key},
    )
    suggestions: List[Dict[str, Any]] = []
    for item in data.get("suggestions", []):
        place = item.get("placePrediction")
        if not place:
            continue
        suggestions.append(
            {
                "placeId": place.get("placeId", ""),
                "primaryText": place.get("structuredFormat", {}).get("mainText", {}).get("text", ""),
                "secondaryText": place.get("structuredFormat", {})
                .get("secondaryText", {})
                .get("text", ""),
                "description": place.get("text", {}).get("text", ""),
            }
        )
    _cache_put(_AUTOCOMPLETE_CACHE, cache_key, suggestions)
    return suggestions


async def place_details(place_id: str) -> Dict[str, Any]:
    key = _require_key()
    data = await _call(
        f"{PLACES_DETAILS_URL}{urllib.parse.quote(place_id)}?languageCode=en",
        headers={
            "X-Goog-Api-Key": key,
            "X-Goog-FieldMask": "id,displayName,formattedAddress,location,addressComponents",
        },
    )
    location = data.get("location", {})
    components = [
        {"long_name": c.get("longText", ""), "types": c.get("types", [])}
        for c in data.get("addressComponents", [])
    ]
    return {
        "placeId": data.get("id", place_id),
        "name": data.get("displayName", {}).get("text", ""),
        "formattedAddress": data.get("formattedAddress", ""),
        "latitude": location.get("latitude", 0.0),
        "longitude": location.get("longitude", 0.0),
        "area": _component(components, "sublocality_level_1", "sublocality", "neighborhood", "route"),
        "city": _component(components, "locality", "administrative_area_level_3", "administrative_area_level_2"),
        "state": _component(components, "administrative_area_level_1"),
        "pincode": _component(components, "postal_code"),
    }


# --------------------------------------------------------------------------
# Routes API — route, polyline, distance, ETA, matrix
# --------------------------------------------------------------------------


def _waypoint(latitude: float, longitude: float) -> Dict[str, Any]:
    return {"location": {"latLng": {"latitude": latitude, "longitude": longitude}}}


def _seconds(value: Any) -> int:
    if isinstance(value, str) and value.endswith("s"):
        try:
            return int(float(value[:-1]))
        except ValueError:
            return 0
    if isinstance(value, (int, float)):
        return int(value)
    return 0


def _extract_street_name(instruction_text: str) -> str:
    text = (instruction_text or "").strip()
    if not text:
        return ""
    for sep in (" onto ", " on ", " toward ", " towards "):
        idx = text.lower().find(sep)
        if idx != -1:
            candidate = text[idx + len(sep) :].split("\n")[0].strip(" .,-")
            if candidate:
                return candidate[:90]
    return ""


async def compute_route(
    origin: Tuple[float, float],
    destination: Tuple[float, float],
    travel_mode: str = "TWO_WHEELER",
) -> Dict[str, Any]:
    key = _require_key()
    body: Dict[str, Any] = {
        "origin": _waypoint(*origin),
        "destination": _waypoint(*destination),
        "travelMode": travel_mode,
        "polylineQuality": "HIGH_QUALITY",
        "languageCode": "en",
        "units": "METRIC",
    }
    if travel_mode in {"DRIVE", "TWO_WHEELER"}:
        body["routingPreference"] = "TRAFFIC_AWARE"
    data = await _call(
        ROUTES_URL,
        method="POST",
        body=body,
        headers={
            "X-Goog-Api-Key": key,
            "X-Goog-FieldMask": (
                "routes.duration,routes.staticDuration,routes.distanceMeters,"
                "routes.polyline.encodedPolyline,routes.legs.steps.navigationInstruction,"
                "routes.legs.steps.distanceMeters,routes.legs.steps.startLocation,"
                "routes.legs.steps.endLocation,routes.legs.steps.polyline.encodedPolyline"
            ),
        },
    )
    routes = data.get("routes", [])
    if not routes:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No Google Maps route found between these coordinates",
        )
    route = routes[0]
    duration = _seconds(route.get("duration"))
    static_duration = _seconds(route.get("staticDuration")) or duration
    distance_meters = int(route.get("distanceMeters", 0))
    steps: List[Dict[str, Any]] = []
    for leg in route.get("legs", []):
        for step in leg.get("steps", []):
            instruction = step.get("navigationInstruction", {})
            if not instruction:
                continue
            instr_text = str(instruction.get("instructions", "") or "")
            start_ll = (step.get("startLocation") or {}).get("latLng") or {}
            end_ll = (step.get("endLocation") or {}).get("latLng") or {}
            step_item: Dict[str, Any] = {
                "instruction": instr_text,
                "maneuver": instruction.get("maneuver", ""),
                "distanceMeters": int(step.get("distanceMeters", 0)),
                "streetName": _extract_street_name(instr_text),
                "polyline": str(((step.get("polyline") or {}).get("encodedPolyline")) or ""),
            }
            if start_ll.get("latitude") is not None and start_ll.get("longitude") is not None:
                step_item["startLat"] = float(start_ll["latitude"])
                step_item["startLng"] = float(start_ll["longitude"])
            if end_ll.get("latitude") is not None and end_ll.get("longitude") is not None:
                step_item["endLat"] = float(end_ll["latitude"])
                step_item["endLng"] = float(end_ll["longitude"])
            steps.append(step_item)
    return {
        "polyline": route.get("polyline", {}).get("encodedPolyline", ""),
        "distanceMeters": distance_meters,
        "distanceKm": round(distance_meters / 1000, 2),
        "durationSeconds": duration,
        "etaMinutes": max(1, round(duration / 60)),
        "trafficDelayMinutes": max(0, round((duration - static_duration) / 60)),
        "steps": steps[:60],
    }


async def route_matrix(
    origins: List[Tuple[float, float]],
    destinations: List[Tuple[float, float]],
    travel_mode: str = "DRIVE",
) -> List[Dict[str, Any]]:
    key = _require_key()
    body = {
        "origins": [{"waypoint": _waypoint(*origin)} for origin in origins],
        "destinations": [{"waypoint": _waypoint(*destination)} for destination in destinations],
        "travelMode": travel_mode,
    }
    if travel_mode in {"DRIVE", "TWO_WHEELER"}:
        body["routingPreference"] = "TRAFFIC_AWARE"
    data = await _call(
        ROUTE_MATRIX_URL,
        method="POST",
        body=body,
        headers={
            "X-Goog-Api-Key": key,
            "X-Goog-FieldMask": (
                "originIndex,destinationIndex,duration,distanceMeters,condition"
            ),
        },
    )
    elements = data if isinstance(data, list) else data.get("elements", [])
    rows: List[Dict[str, Any]] = []
    for element in elements:
        distance_meters = int(element.get("distanceMeters", 0))
        duration = _seconds(element.get("duration"))
        rows.append(
            {
                "originIndex": int(element.get("originIndex", 0)),
                "destinationIndex": int(element.get("destinationIndex", 0)),
                "distanceMeters": distance_meters,
                "distanceKm": round(distance_meters / 1000, 2),
                "durationSeconds": duration,
                "etaMinutes": max(1, round(duration / 60)) if duration else 0,
                "reachable": element.get("condition", "ROUTE_EXISTS") == "ROUTE_EXISTS",
            }
        )
    return rows


# --------------------------------------------------------------------------
# Delivery radius validation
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
    """Resolve real store coordinates: explicit pin -> address geocode -> active city DB hub -> city geocode."""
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


_ORDER_ETA_CACHE: Dict[str, Dict[str, Any]] = {}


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

    addr = order_doc.get("deliveryAddress") if st in {"delivery_rider_assigned", "delivery_rider_accepted", "out_for_delivery"} else None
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
    """Compute throttled traffic-aware TWO_WHEELER ETA and distance for an active rider leg."""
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
                "etaMinutes": max(1, min(int(cached["etaMinutes"]), max(1, round((direct_km / 24.0) * 60)))) if direct_km < float(cached["remainingDistanceKm"]) else int(cached["etaMinutes"]),
                "remainingDistanceKm": round(min(float(cached["remainingDistanceKm"]), max(direct_km, 0.05)), 2),
                "trafficDelayMinutes": int(cached.get("trafficDelayMinutes") or 0),
                "etaSource": str(cached.get("etaSource") or "google_routes"),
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
            "etaSource": "google_routes",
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

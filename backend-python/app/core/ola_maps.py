"""Ola Maps (Krutrim) Platform client + Blinkit Vector Style/Tile Gateway.

Authenticates via official Ola Maps OAuth 2.0 (`client_credentials`) on the
backend so API secrets never touch browsers or Capacitor APKs, and serves
cached Blinkit-themed MapLibre vector styles and `.pbf` tiles cleanly across
every QuickPress web domain and native Android screen.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from typing import Any, Dict, List, Optional, Tuple

import anyio
from fastapi import HTTPException, status

from app.config import get_settings

logger = logging.getLogger(__name__)

OLA_OAUTH_TOKEN_URL = "https://account.olamaps.io/realms/olamaps/protocol/openid-connect/token"
OLA_API_BASE = "https://api.olamaps.io"
OLA_TILES_PREFIX = "https://api.olamaps.io/tiles/vector/v1/"

TIMEOUT_SECONDS = 12
_TOKEN_CACHE: Dict[str, Any] = {"access_token": "", "expires_at": 0.0}
_STYLE_CACHE: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_ASSET_CACHE: Dict[str, Tuple[float, bytes, str]] = {}
_MAX_ASSET_CACHE = 400
_STYLE_TTL_SECONDS = 3600
_ASSET_TTL_SECONDS = 86400

_SAFE_TILE_PATH_RE = re.compile(
    r"^(?:"
    r"styles/[a-zA-Z0-9_-]+/(?:style\.json|sprite(?:@2x)?\.(?:json|png))"
    r"|data/[a-zA-Z0-9_-]+\.json"
    r"|data/[a-zA-Z0-9_-]+/\d{1,2}/\d{1,7}/\d{1,7}\.pbf"
    r"|fonts/[^/?#\\]+/\d{1,6}-\d{1,6}\.pbf"
    r")$"
)

_POI_HIDE_LAYERS = {
    "poi",
    "ola-pois",
    "poi_tbt",
    "poi_traffic_signal",
}


def is_configured() -> bool:
    settings = get_settings()
    return bool(
        (settings.ola_maps_client_id.strip() and settings.ola_maps_client_secret.strip())
        or settings.ola_maps_api_key.strip()
    )


def _fetch_oauth_token_sync(client_id: str, client_secret: str) -> Tuple[str, float]:
    body = urllib.parse.urlencode(
        {
            "grant_type": "client_credentials",
            "scope": "openid",
            "client_id": client_id,
            "client_secret": client_secret,
        }
    ).encode("utf-8")
    req = urllib.request.Request(OLA_OAUTH_TOKEN_URL, data=body, method="POST")
    req.add_header("Content-Type", "application/x-www-form-urlencoded")
    req.add_header("Accept", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS) as resp:
            payload = json.loads(resp.read().decode("utf-8") or "{}")
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "ignore")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Ola Maps auth failed [{exc.code}]: {detail[:300]}",
        ) from exc
    except urllib.error.URLError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Ola Maps auth unreachable: {exc.reason}",
        ) from exc

    token = str(payload.get("access_token") or "").strip()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Ola Maps OAuth did not return an access token",
        )
    ttl = max(60, int(payload.get("expires_in") or 240) - 45)
    return token, time.monotonic() + ttl


async def get_access_token(force_refresh: bool = False) -> str:
    settings = get_settings()
    cid = settings.ola_maps_client_id.strip()
    sec = settings.ola_maps_client_secret.strip()
    if not (cid and sec):
        return ""
    now = time.monotonic()
    if not force_refresh and _TOKEN_CACHE["access_token"] and now < float(_TOKEN_CACHE["expires_at"]):
        return str(_TOKEN_CACHE["access_token"])
    token, expires_at = await anyio.to_thread.run_sync(
        lambda: _fetch_oauth_token_sync(cid, sec)
    )
    _TOKEN_CACHE["access_token"] = token
    _TOKEN_CACHE["expires_at"] = expires_at
    return token


def _http_bytes(
    url: str,
    *,
    method: str = "GET",
    body: Optional[Dict[str, Any]] = None,
    headers: Optional[Dict[str, str]] = None,
) -> Tuple[bytes, str]:
    payload = None if body is None else json.dumps(body).encode("utf-8")
    req = urllib.request.Request(url, data=payload, method=method)
    req.add_header("X-Request-Id", str(uuid.uuid4()))
    if payload is not None:
        req.add_header("Content-Type", "application/json")
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS) as resp:
            ctype = resp.headers.get("Content-Type") or "application/octet-stream"
            return resp.read(), ctype
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "ignore")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Ola Maps request failed [{exc.code}]: {detail[:400]}",
        ) from exc
    except urllib.error.URLError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Ola Maps unreachable: {exc.reason}",
        ) from exc


async def _request_raw(
    path_and_query: str,
    *,
    method: str = "GET",
    body: Optional[Dict[str, Any]] = None,
    accept: str = "application/json",
) -> Tuple[bytes, str]:
    settings = get_settings()
    token = await get_access_token()
    api_key = settings.ola_maps_api_key.strip()
    if not token and not api_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Ola Maps credentials are not configured",
        )

    base_url = path_and_query if path_and_query.startswith("http") else f"{OLA_API_BASE}{path_and_query}"
    headers: Dict[str, str] = {"Accept": accept}
    url = base_url
    if token:
        headers["Authorization"] = f"Bearer {token}"
    else:
        sep = "&" if "?" in url else "?"
        url = f"{url}{sep}api_key={urllib.parse.quote(api_key)}"
        headers["Origin"] = "https://withquickpress.com"
        headers["Referer"] = "https://withquickpress.com/"

    try:
        return await anyio.to_thread.run_sync(
            lambda: _http_bytes(url, method=method, body=body, headers=headers)
        )
    except HTTPException as exc:
        if token and "[401]" in str(exc.detail):
            refreshed = await get_access_token(force_refresh=True)
            if refreshed:
                headers["Authorization"] = f"Bearer {refreshed}"
                return await anyio.to_thread.run_sync(
                    lambda: _http_bytes(url, method=method, body=body, headers=headers)
                )
        raise


async def _request_json(
    path_and_query: str,
    *,
    method: str = "GET",
    body: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    raw, _ = await _request_raw(path_and_query, method=method, body=body, accept="application/json")
    return json.loads(raw.decode("utf-8") or "{}")


def _component(components: List[Dict[str, Any]], *types: str) -> str:
    for wanted in types:
        for comp in components:
            if wanted in (comp.get("types") or []):
                return str(comp.get("long_name") or "")
    return ""


def _map_place_result(result: Dict[str, Any]) -> Dict[str, Any]:
    components = result.get("address_components") or []
    location = (result.get("geometry") or {}).get("location") or {}

    premise = _component(components, "premise", "subpremise", "building")
    sublocality_2 = _component(components, "sublocality_level_2")
    sublocality_1 = _component(components, "sublocality_level_1")
    neighborhood = _component(components, "neighborhood", "sublocality")
    route = _component(components, "route", "street_address")
    poi = _component(components, "point_of_interest", "establishment", "landmark") or str(result.get("name") or "").strip()

    deep_locality: List[str] = []
    seen = set()
    for part in (premise, sublocality_2, sublocality_1, neighborhood):
        clean_p = (part or "").strip()
        if clean_p and clean_p.lower() not in seen:
            seen.add(clean_p.lower())
            deep_locality.append(clean_p)
    if deep_locality:
        area = ", ".join(deep_locality)
        if route and route.lower() not in seen:
            area = f"{area}, {route}"
    elif route:
        area = f"{poi}, {route}" if poi and poi.lower() != route.lower() else route
    else:
        area = poi or ""

    formatted = str(result.get("formatted_address") or "").strip()
    if not area and formatted:
        area = formatted.split(",")[0].strip()

    city = _component(components, "locality", "administrative_area_level_3", "administrative_area_level_2")
    state = _component(components, "administrative_area_level_1")
    pincode = _component(components, "postal_code")
    country = _component(components, "country") or "India"

    return {
        "formattedAddress": formatted,
        "placeId": str(result.get("place_id") or ""),
        "latitude": float(location.get("lat") or 0.0),
        "longitude": float(location.get("lng") or 0.0),
        "area": area or city or "Current Location",
        "street": route or premise or "",
        "landmark": poi or premise or "",
        "city": city,
        "state": state,
        "pincode": pincode,
        "country": country,
    }


async def geocode(address: str) -> Dict[str, Any]:
    clean = (address or "").strip()
    qs = urllib.parse.urlencode({"address": clean, "language": "en"})
    data = await _request_json(f"/places/v1/geocode?{qs}")
    results = data.get("geocodingResults") or data.get("results") or []
    if results:
        return _map_place_result(results[0])
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Address not found on Ola Maps")


async def reverse_geocode(latitude: float, longitude: float) -> Dict[str, Any]:
    qs = urllib.parse.urlencode({"latlng": f"{latitude},{longitude}"})
    data = await _request_json(f"/places/v1/reverse-geocode?{qs}")
    results = data.get("results") or []
    if results:
        mapped = _map_place_result(results[0])
        mapped["latitude"] = latitude
        mapped["longitude"] = longitude
        return mapped
    return {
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


async def autocomplete(
    query: str,
    latitude: Optional[float] = None,
    longitude: Optional[float] = None,
    radius_meters: int = 30_000,
) -> List[Dict[str, Any]]:
    params: Dict[str, str] = {"input": (query or "").strip()}
    if latitude is not None and longitude is not None:
        params["location"] = f"{latitude},{longitude}"
        params["radius"] = str(radius_meters)
    data = await _request_json(f"/places/v1/autocomplete?{urllib.parse.urlencode(params)}")
    out: List[Dict[str, Any]] = []
    for pred in data.get("predictions") or []:
        sf = pred.get("structured_formatting") or {}
        desc = str(pred.get("description") or "")
        primary = str(sf.get("main_text") or "").strip() or (desc.split(",")[0].strip() if desc else "")
        secondary = str(sf.get("secondary_text") or "").strip()
        out.append(
            {
                "placeId": str(pred.get("place_id") or ""),
                "primaryText": primary,
                "secondaryText": secondary,
                "description": desc or f"{primary}, {secondary}".strip(", "),
            }
        )
    return out


async def place_details(place_id: str) -> Dict[str, Any]:
    clean_id = (place_id or "").strip()
    qs = urllib.parse.urlencode({"place_id": clean_id})
    data = await _request_json(f"/places/v1/details?{qs}")
    res = data.get("result") or {}
    if not res:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Place details not found")
    mapped = _map_place_result(res)
    return {
        "placeId": mapped["placeId"] or clean_id,
        "name": str(res.get("name") or mapped["area"]),
        "formattedAddress": mapped["formattedAddress"],
        "latitude": mapped["latitude"],
        "longitude": mapped["longitude"],
        "area": mapped["area"],
        "city": mapped["city"],
        "state": mapped["state"],
        "pincode": mapped["pincode"],
    }


def _extract_street_name(instruction_text: str) -> str:
    text = (instruction_text or "").strip()
    if not text:
        return ""
    for marker in (" onto ", " on ", " toward ", " towards "):
        idx = text.lower().find(marker)
        if idx != -1:
            candidate = text[idx + len(marker) :].strip(" .,;")
            if candidate and len(candidate) > 1:
                return candidate[:90]
    return ""


async def compute_route(
    origin: Tuple[float, float],
    destination: Tuple[float, float],
    travel_mode: str = "TWO_WHEELER",
) -> Dict[str, Any]:
    mode_map = {
        "TWO_WHEELER": "two_wheeler",
        "DRIVE": "driving",
        "WALK": "walking",
        "BICYCLE": "two_wheeler",
    }
    ola_mode = mode_map.get((travel_mode or "TWO_WHEELER").upper(), "two_wheeler")
    qs = urllib.parse.urlencode(
        {
            "origin": f"{origin[0]},{origin[1]}",
            "destination": f"{destination[0]},{destination[1]}",
            "mode": ola_mode,
            "alternatives": "false",
            "steps": "true",
            "overview": "full",
            "traffic_metadata": "true",
        }
    )
    data = await _request_json(f"/routing/v1/directions?{qs}", method="POST", body={})
    routes = data.get("routes") or []
    if not routes:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No Ola Maps route found between these coordinates",
        )
    route = routes[0]
    legs = route.get("legs") or []
    total_dist = sum(int(leg.get("distance") or 0) for leg in legs)
    total_dur = sum(int(leg.get("duration") or 0) for leg in legs)
    steps: List[Dict[str, Any]] = []
    for leg in legs:
        for step in leg.get("steps") or []:
            instr = str(step.get("instructions") or "").strip()
            start_ll = step.get("start_location") or {}
            end_ll = step.get("end_location") or {}
            item: Dict[str, Any] = {
                "instruction": instr,
                "maneuver": str(step.get("maneuver") or ""),
                "distanceMeters": int(step.get("distance") or 0),
                "streetName": _extract_street_name(instr),
                "polyline": str(step.get("polyline") or ""),
            }
            if start_ll.get("lat") is not None and start_ll.get("lng") is not None:
                item["startLat"] = float(start_ll["lat"])
                item["startLng"] = float(start_ll["lng"])
            if end_ll.get("lat") is not None and end_ll.get("lng") is not None:
                item["endLat"] = float(end_ll["lat"])
                item["endLng"] = float(end_ll["lng"])
            steps.append(item)

    return {
        "polyline": str(route.get("overview_polyline") or ""),
        "distanceMeters": total_dist,
        "distanceKm": round(total_dist / 1000.0, 2),
        "durationSeconds": total_dur,
        "etaMinutes": max(1, round(total_dur / 60.0)) if total_dur else 1,
        "trafficDelayMinutes": 0,
        "steps": steps[:60],
    }


async def route_matrix(
    origins: List[Tuple[float, float]],
    destinations: List[Tuple[float, float]],
    travel_mode: str = "DRIVE",
) -> List[Dict[str, Any]]:
    mode_map = {"TWO_WHEELER": "two_wheeler", "DRIVE": "driving", "WALK": "walking"}
    ola_mode = mode_map.get((travel_mode or "DRIVE").upper(), "driving")
    qs = urllib.parse.urlencode(
        {
            "origins": "|".join(f"{lat},{lng}" for lat, lng in origins),
            "destinations": "|".join(f"{lat},{lng}" for lat, lng in destinations),
            "mode": ola_mode,
        }
    )
    data = await _request_json(f"/routing/v1/distanceMatrix/basic?{qs}", method="GET")
    rows_out: List[Dict[str, Any]] = []
    for o_idx, row in enumerate(data.get("rows") or []):
        for d_idx, elem in enumerate(row.get("elements") or []):
            dist = int(elem.get("distance") or 0)
            dur = int(elem.get("duration") or 0)
            ok = str(elem.get("status") or "").upper() == "OK"
            rows_out.append(
                {
                    "originIndex": o_idx,
                    "destinationIndex": d_idx,
                    "distanceMeters": dist,
                    "distanceKm": round(dist / 1000.0, 2),
                    "durationSeconds": dur,
                    "etaMinutes": max(1, round(dur / 60.0)) if dur else 0,
                    "reachable": ok,
                }
            )
    return rows_out


def _rewrite_ola_urls(node: Any, proxy_prefix: str) -> Any:
    if isinstance(node, dict):
        return {k: _rewrite_ola_urls(v, proxy_prefix) for k, v in node.items()}
    if isinstance(node, list):
        return [_rewrite_ola_urls(item, proxy_prefix) for item in node]
    if isinstance(node, str) and node.startswith(OLA_TILES_PREFIX):
        suffix = node[len(OLA_TILES_PREFIX) :]
        return f"{proxy_prefix}/{suffix}"
    return node


def _apply_blinkit_theme(style: Dict[str, Any], theme: str) -> Dict[str, Any]:
    is_night = (theme or "day").strip().lower() == "night"
    themed = json.loads(json.dumps(style))
    layers = themed.get("layers") or []
    for layer in layers:
        lid = str(layer.get("id") or "")
        paint = layer.get("paint")
        if lid in _POI_HIDE_LAYERS:
            layout = layer.setdefault("layout", {})
            layout["visibility"] = "none"
            continue
        if not isinstance(paint, dict):
            continue
        low = lid.lower()
        if low == "background" and "background-color" in paint:
            paint["background-color"] = "#0F172A" if is_night else "#F6F8FA"
        elif low in {"water", "waterway_river", "waterway_other"}:
            c = "#0B2447" if is_night else "#D7ECFC"
            if "fill-color" in paint:
                paint["fill-color"] = c
            if "line-color" in paint:
                paint["line-color"] = c
        elif low in {"park", "landcover_grass", "landuse_pitch", "landuse_stadium"}:
            if "fill-color" in paint:
                paint["fill-color"] = "#132A24" if is_night else "#E6F4EA"
        elif low == "building" and "fill-color" in paint:
            paint["fill-color"] = "#162033" if is_night else "#E9EEF4"
        elif low == "building-3d" and "fill-extrusion-color" in paint:
            paint["fill-extrusion-color"] = "#1E293B" if is_night else "#E2E8F0"
    return themed


async def get_blinkit_style_json(theme: str, public_api_base: str) -> Dict[str, Any]:
    is_night = (theme or "day").strip().lower() == "night"
    style_name = "default-dark-standard" if is_night else "default-light-standard"
    cache_key = f"{style_name}"
    now = time.monotonic()
    cached = _STYLE_CACHE.get(cache_key)
    if cached and now - cached[0] < _STYLE_TTL_SECONDS:
        base_style = cached[1]
    else:
        base_style = await _request_json(f"/tiles/vector/v1/styles/{style_name}/style.json")
        _STYLE_CACHE[cache_key] = (now, base_style)

    proxy_prefix = f"{public_api_base.rstrip('/')}/api/maps/ola/v1"
    themed = _apply_blinkit_theme(base_style, "night" if is_night else "day")
    return _rewrite_ola_urls(themed, proxy_prefix)


def validate_tile_asset_path(asset_path: str) -> str:
    clean = urllib.parse.unquote(asset_path or "").lstrip("/")
    if ".." in clean or "\\" in clean or not _SAFE_TILE_PATH_RE.match(clean):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid map tile path")
    return clean


async def fetch_vector_asset(asset_path: str, public_api_base: str) -> Tuple[bytes, str]:
    clean = validate_tile_asset_path(asset_path)
    now = time.monotonic()
    cache_key = f"{public_api_base.rstrip('/')}:{clean}"
    cached = _ASSET_CACHE.get(cache_key)
    if cached and now - cached[0] < _ASSET_TTL_SECONDS:
        return cached[1], cached[2]

    upstream_url = f"{OLA_TILES_PREFIX}{urllib.parse.quote(clean, safe='/,@')}"
    raw, ctype = await _request_raw(upstream_url, method="GET", accept="*/*")
    if clean.endswith(".json"):
        try:
            doc = json.loads(raw.decode("utf-8"))
            proxy_prefix = f"{public_api_base.rstrip('/')}/api/maps/ola/v1"
            rewritten = _rewrite_ola_urls(doc, proxy_prefix)
            raw = json.dumps(rewritten).encode("utf-8")
            ctype = "application/json"
        except Exception:
            pass
    elif clean.endswith(".pbf"):
        ctype = "application/x-protobuf"
    elif clean.endswith(".png"):
        ctype = "image/png"

    if len(_ASSET_CACHE) >= _MAX_ASSET_CACHE:
        oldest = next(iter(_ASSET_CACHE), None)
        if oldest is not None:
            _ASSET_CACHE.pop(oldest, None)
    _ASSET_CACHE[cache_key] = (now, raw, ctype)
    return raw, ctype


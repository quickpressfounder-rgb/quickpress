"""Strict 100% Ola Maps verification tests (zero Google / OSM / OSRM / Nominatim)."""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from httpx import ASGITransport, AsyncClient

from app.core import maps as maps_core
from app.core import ola_maps
from app.main import app


def test_core_maps_has_zero_google_or_osm_urls():
    for mod in (maps_core, ola_maps):
        source = Path(mod.__file__).read_text(encoding="utf-8").lower()
        for forbidden in (
            "maps.googleapis.com",
            "places.googleapis.com",
            "routes.googleapis.com",
            "openstreetmap",
            "nominatim",
            "photon.komoot",
            "bigdatacloud",
            "project-osrm",
            "openfreemap",
        ):
            assert forbidden not in source, f"Unexpected non-Ola URL reference {forbidden} in {mod.__file__}"


@pytest.mark.asyncio
async def test_maps_endpoints_require_ola_credentials_strictly():
    maps_core._GEOCODE_CACHE.clear()
    maps_core._REVERSE_GEOCODE_CACHE.clear()
    maps_core._AUTOCOMPLETE_CACHE.clear()

    empty_settings = SimpleNamespace(ola_maps_client_id="", ola_maps_client_secret="", ola_maps_api_key="")
    transport = ASGITransport(app=app)
    with patch("app.core.ola_maps.get_settings", return_value=empty_settings):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            r1 = await client.get("/api/maps/reverse-geocode?lat=27.813&lng=78.647")
            assert r1.status_code == 503

            r2 = await client.get("/api/maps/autocomplete?q=Kasganj")
            assert r2.status_code == 503

            r3 = await client.post(
                "/api/maps/route",
                json={
                    "origin": {"latitude": 27.810, "longitude": 78.640},
                    "destination": {"latitude": 27.820, "longitude": 78.650},
                    "travelMode": "TWO_WHEELER",
                },
            )
            assert r3.status_code == 503


@pytest.mark.asyncio
async def test_ola_endpoints_status_reverse_autocomplete_details_and_style():
    maps_core._REVERSE_GEOCODE_CACHE.clear()
    maps_core._AUTOCOMPLETE_CACHE.clear()
    ola_maps._STYLE_CACHE.clear()

    fake_rev = {
        "results": [
            {
                "place_id": "ola_test_kasganj",
                "formatted_address": "Soron Gate, Kasganj, Uttar Pradesh, 207123, India",
                "geometry": {"location": {"lat": 27.813, "lng": 78.647}},
                "address_components": [
                    {"long_name": "Soron Gate", "types": ["sublocality_level_1"]},
                    {"long_name": "Kasganj", "types": ["locality"]},
                    {"long_name": "Uttar Pradesh", "types": ["administrative_area_level_1"]},
                    {"long_name": "207123", "types": ["postal_code"]},
                    {"long_name": "India", "types": ["country"]},
                ],
            }
        ]
    }
    fake_auto = {
        "predictions": [
            {
                "place_id": "ola-platform:kasganj_market",
                "structured_formatting": {
                    "main_text": "Soron Gate Market",
                    "secondary_text": "Kasganj, Uttar Pradesh, India",
                },
                "description": "Soron Gate Market, Kasganj, Uttar Pradesh, India",
            }
        ]
    }
    fake_style = {
        "version": 8,
        "sources": {
            "openmaptiles": {
                "type": "vector",
                "url": "https://api.olamaps.io/tiles/vector/v1/data/planet.json",
            }
        },
        "sprite": "https://api.olamaps.io/tiles/vector/v1/styles/default-light-standard/sprite",
        "glyphs": "https://api.olamaps.io/tiles/vector/v1/fonts/{fontstack}/{range}.pbf",
        "layers": [
            {"id": "background", "type": "background", "paint": {"background-color": "#fff"}},
            {"id": "water", "type": "fill", "paint": {"fill-color": "#00f"}},
            {"id": "park", "type": "fill", "paint": {"fill-color": "#0f0"}},
            {"id": "ola-pois", "type": "symbol", "paint": {}},
        ],
    }

    transport = ASGITransport(app=app)
    with patch("app.core.ola_maps._request_json", new_callable=AsyncMock, side_effect=[fake_rev, fake_auto, fake_style]):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            st = await client.get("/api/maps/status")
            assert st.status_code == 200
            assert st.json()["provider"] == "ola"

            rev = await client.get("/api/maps/reverse-geocode?lat=27.8131&lng=78.6472")
            assert rev.status_code == 200
            assert rev.json()["city"] == "Kasganj"
            assert rev.json()["pincode"] == "207123"

            auto = await client.get("/api/maps/autocomplete?q=Soron")
            assert auto.status_code == 200
            assert auto.json()[0]["placeId"] == "ola-platform:kasganj_market"

            style_resp = await client.get(
                "/api/maps/ola/style.json?theme=day",
                headers={"host": "api.withquickpress.com", "x-forwarded-proto": "https"},
            )
            assert style_resp.status_code == 200
            sjson = style_resp.json()
            assert sjson["sources"]["openmaptiles"]["url"] == "https://api.withquickpress.com/api/maps/ola/v1/data/planet.json"
            assert sjson["sprite"] == "https://api.withquickpress.com/api/maps/ola/v1/styles/default-light-standard/sprite"
            assert "{fontstack}/{range}.pbf" in sjson["glyphs"]
            bg_layer = next(l for l in sjson["layers"] if l["id"] == "background")
            poi_layer = next(l for l in sjson["layers"] if l["id"] == "ola-pois")
            assert bg_layer["paint"]["background-color"] == "#F6F8FA"
            assert poi_layer["layout"]["visibility"] == "none"

            bad = await client.get("/api/maps/ola/v1/../../etc/passwd")
            assert bad.status_code in (400, 404)


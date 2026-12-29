"""Strict Google Maps Platform verification tests (zero OSM/OSRM/Photon/BigDataCloud)."""

from __future__ import annotations

from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException
from httpx import ASGITransport, AsyncClient

from app.core import maps as maps_core
from app.main import app


def test_core_maps_has_zero_non_google_urls():
    source = Path(maps_core.__file__).read_text(encoding="utf-8").lower()
    for forbidden in ("openstreetmap", "nominatim", "photon.komoot", "bigdatacloud", "project-osrm", "openfreemap"):
        assert forbidden not in source, f"Unexpected non-Google reference: {forbidden}"


@pytest.mark.asyncio
async def test_maps_endpoints_require_google_key_strictly():
    maps_core._GEOCODE_CACHE.clear()
    maps_core._REVERSE_GEOCODE_CACHE.clear()
    maps_core._AUTOCOMPLETE_CACHE.clear()

    transport = ASGITransport(app=app)
    with patch.object(maps_core, "_require_key", side_effect=HTTPException(status_code=503, detail="GOOGLE_MAPS_SERVER_API_KEY missing")):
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
async def test_reverse_geocode_and_autocomplete_mocked_google_only():
    maps_core._REVERSE_GEOCODE_CACHE.clear()
    maps_core._AUTOCOMPLETE_CACHE.clear()

    fake_rev = {
        "status": "OK",
        "results": [
            {
                "place_id": "ChIJ_test_kasganj",
                "formatted_address": "Soron Gate, Kasganj, Uttar Pradesh 207123, India",
                "geometry": {"location": {"lat": 27.813, "lng": 78.647}},
                "address_components": [
                    {"long_name": "Soron Gate", "types": ["sublocality_level_1", "sublocality"]},
                    {"long_name": "Kasganj", "types": ["locality"]},
                    {"long_name": "Uttar Pradesh", "types": ["administrative_area_level_1"]},
                    {"long_name": "207123", "types": ["postal_code"]},
                    {"long_name": "India", "types": ["country"]},
                ],
            }
        ],
    }

    fake_auto = {
        "suggestions": [
            {
                "placePrediction": {
                    "placeId": "ChIJ_auto_kasganj",
                    "structuredFormat": {
                        "mainText": {"text": "Soron Gate Market"},
                        "secondaryText": {"text": "Kasganj, Uttar Pradesh, India"},
                    },
                    "text": {"text": "Soron Gate Market, Kasganj, Uttar Pradesh, India"},
                }
            }
        ]
    }

    transport = ASGITransport(app=app)
    with patch("app.core.maps._require_key", return_value="test-google-key"), \
         patch("app.core.maps._call", new_callable=AsyncMock, side_effect=[fake_rev, fake_auto]) as mock_call:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            rev = await client.get("/api/maps/reverse-geocode?lat=27.8131&lng=78.6472")
            assert rev.status_code == 200
            body = rev.json()
            assert body["area"] == "Soron Gate"
            assert body["city"] == "Kasganj"
            assert body["pincode"] == "207123"

            auto = await client.get("/api/maps/autocomplete?q=Soron")
            assert auto.status_code == 200
            items = auto.json()
            assert len(items) == 1
            assert items[0]["placeId"] == "ChIJ_auto_kasganj"

        called_urls = [str(c.args[0]) for c in mock_call.await_args_list]
        assert any("maps.googleapis.com/maps/api/geocode/json" in u for u in called_urls)
        assert any("places.googleapis.com/v1/places:autocomplete" in u for u in called_urls)


@pytest.mark.asyncio
async def test_compute_route_no_osrm_fallback_when_empty():
    with patch("app.core.maps._require_key", return_value="test-google-key"), \
         patch("app.core.maps._call", new_callable=AsyncMock, return_value={"routes": []}):
        with pytest.raises(HTTPException) as exc:
            await maps_core.compute_route((27.810, 78.640), (27.820, 78.650), "TWO_WHEELER")
        assert exc.value.status_code == 404


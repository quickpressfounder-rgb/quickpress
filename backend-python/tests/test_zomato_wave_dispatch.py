"""Tests for Zomato Micro-Zone (Pod) and Concentric Wave Dispatch System.

Validates:
1. Haversine spatial distance calculations.
2. Zomato composite ranking score (Distance + Idle Time Fairness + Rating).
3. Micro-Zone concentric wave classification (Wave 1: 0-1.8km, Wave 2: 1.8-4.0km, Wave 3: 4.0-8.0km).
4. Auto-promotion if Wave 1 is empty.
5. In-flight task cancellation upon ride acceptance.
6. Admin config GET/PATCH and live-waves endpoints.
"""

import asyncio
from datetime import datetime, timedelta, timezone
import pytest

from app.services.zomato_dispatch_engine import (
    ZomatoDispatchEngine,
    zomato_dispatch_engine,
    haversine_km,
)


def test_haversine_distance():
    # Connaught Place, New Delhi to India Gate, New Delhi (~2.2 km)
    cp_lat, cp_lon = 28.6315, 77.2167
    ig_lat, ig_lon = 28.6129, 77.2295
    dist = haversine_km(cp_lat, cp_lon, ig_lat, ig_lon)
    assert 2.0 <= dist <= 2.6


def test_zomato_rider_priority_score_fairness():
    engine = ZomatoDispatchEngine()
    now = datetime.now(timezone.utc)

    # Rider A: 1.0 km away, idle for 50 minutes, rating 4.8
    rider_a = {
        "_id": "rdr-fair-1",
        "rating": 4.8,
        "lastCompletedTripAt": (now - timedelta(minutes=50)).isoformat(),
    }
    score_a = engine.compute_rider_priority_score(rider_a, distance_km=1.0, now_dt=now)

    # Rider B: 1.0 km away, idle for only 2 minutes (just finished a ride), rating 4.8
    rider_b = {
        "_id": "rdr-fair-2",
        "rating": 4.8,
        "lastCompletedTripAt": (now - timedelta(minutes=2)).isoformat(),
    }
    score_b = engine.compute_rider_priority_score(rider_b, distance_km=1.0, now_dt=now)

    # Rider A waited longer, so composite score must be lower (higher priority) than Rider B
    assert score_a < score_b


def test_zomato_rider_priority_score_rating():
    engine = ZomatoDispatchEngine()
    now = datetime.now(timezone.utc)

    # Rider High Rating (4.9), distance 1.0 km, same idle time
    rider_high = {
        "_id": "rdr-high",
        "rating": 4.9,
        "lastCompletedTripAt": (now - timedelta(minutes=20)).isoformat(),
    }
    score_high = engine.compute_rider_priority_score(rider_high, distance_km=1.0, now_dt=now)

    # Rider Lower Rating (4.1), distance 1.0 km, same idle time
    rider_low = {
        "_id": "rdr-low",
        "rating": 4.1,
        "lastCompletedTripAt": (now - timedelta(minutes=20)).isoformat(),
    }
    score_low = engine.compute_rider_priority_score(rider_low, distance_km=1.0, now_dt=now)

    # High rating gets a better score
    assert score_high < score_low


def test_classify_riders_into_concentric_waves():
    engine = ZomatoDispatchEngine()

    rider_w1 = {"_id": "rdr-pod-w1", "rating": 4.8}  # 0.9 km -> Wave 1
    rider_w2 = {"_id": "rdr-pod-w2", "rating": 4.5}  # 2.8 km -> Wave 2
    rider_w3 = {"_id": "rdr-pod-w3", "rating": 4.9}  # 5.5 km -> Wave 3
    rider_out = {"_id": "rdr-pod-out", "rating": 4.0}  # 12.0 km -> Beyond Wave 3

    candidates = [
        (rider_w3, 5.5),
        (rider_w1, 0.9),
        (rider_out, 12.0),
        (rider_w2, 2.8),
    ]

    classified = engine.classify_riders_into_waves(candidates)

    # Wave 1 (0 to 1.8 km)
    assert len(classified["wave_1"]) == 1
    assert classified["wave_1"][0][0]["_id"] == "rdr-pod-w1"
    assert classified["wave_1"][0][1] == 0.9

    # Wave 2 (1.8 to 4.0 km)
    assert len(classified["wave_2"]) == 1
    assert classified["wave_2"][0][0]["_id"] == "rdr-pod-w2"
    assert classified["wave_2"][0][1] == 2.8

    # Wave 3 (4.0 to 8.0 km)
    assert len(classified["wave_3"]) == 1
    assert classified["wave_3"][0][0]["_id"] == "rdr-pod-w3"
    assert classified["wave_3"][0][1] == 5.5


def test_dispatch_config_lifecycle():
    engine = ZomatoDispatchEngine()
    initial = engine.get_config()
    assert initial["wave1RadiusKm"] == 1.8
    assert initial["wave2RadiusKm"] == 4.0
    assert initial["wave3RadiusKm"] == 8.0
    assert initial["wave1TimeoutSec"] == 15

    updated = engine.update_config({
        "wave1RadiusKm": 2.2,
        "wave1TimeoutSec": 20,
        "wave2RadiusKm": 5.0,
    })
    assert updated["wave1RadiusKm"] == 2.2
    assert updated["wave1TimeoutSec"] == 20
    assert updated["wave2RadiusKm"] == 5.0

    # Clean up back to defaults
    engine.update_config({
        "wave1RadiusKm": 1.8,
        "wave1TimeoutSec": 15,
        "wave2RadiusKm": 4.0,
    })


@pytest.mark.asyncio
async def test_concentric_wave_dispatch_and_cancellation():
    engine = ZomatoDispatchEngine()
    ride_id = "test-ride-wave-cancel-01"
    order_id = "test-ord-wave-cancel-01"

    rider_w1 = {"_id": "rdr-c1", "rating": 5.0}
    rider_w2 = {"_id": "rdr-c2", "rating": 4.8}

    ride_doc = {
        "_id": ride_id,
        "orderCode": "QPTSTWAVE",
        "fare": 65,
        "pickupLocation": {"address": "Test Pickup Point", "contactName": "Customer"},
        "dropLocation": {"address": "Test Drop Point", "contactName": "Store"},
    }

    candidates = [(rider_w1, 1.2), (rider_w2, 3.1)]

    # Start dispatch
    await engine.start_concentric_wave_dispatch(
        ride_id=ride_id,
        order_id=order_id,
        ride=ride_doc,
        ranked_riders=candidates,
    )

    # Verify task is tracking in-flight
    assert ride_id in engine._active_wave_tasks
    live = engine.get_live_waves()
    assert live["activeCount"] >= 1
    found = any(item["rideId"] == ride_id for item in live["liveWaves"])
    assert found

    # Cancel dispatch (simulate acceptance by a rider)
    engine.cancel_dispatch(ride_id)
    assert ride_id not in engine._active_wave_tasks
    assert ride_id not in engine._active_wave_metadata


@pytest.mark.asyncio
async def test_auto_promotion_when_wave_1_empty():
    engine = ZomatoDispatchEngine()
    ride_id = "test-ride-auto-promote"
    order_id = "test-ord-auto-promote"

    # Only Wave 2 candidate (no nearby captain in Wave 1)
    rider_w2 = {"_id": "rdr-w2-only", "rating": 4.9}
    candidates = [(rider_w2, 3.2)]

    ride_doc = {
        "_id": ride_id,
        "orderCode": "QPPROMOT",
        "fare": 50,
        "pickupLocation": {"address": "Store Pickup"},
        "dropLocation": {"address": "Customer Drop"},
    }

    await engine.start_concentric_wave_dispatch(
        ride_id=ride_id,
        order_id=order_id,
        ride=ride_doc,
        ranked_riders=candidates,
    )

    # Verify metadata immediately shows Wave 2 (no waiting for Wave 1)
    meta = engine._active_wave_metadata.get(ride_id)
    assert meta is not None
    assert meta["currentWave"] == 2
    assert meta["tierLabel"] == "nearby_zone"

    engine.cancel_dispatch(ride_id)


@pytest.mark.asyncio
async def test_wave_dispatch_strict_targeted_no_global_riders_broadcast():
    """Wave 1 must emit ONLY to nearby Wave 1 captains' rooms — never to global room='riders' or Wave 2 captains."""
    from unittest.mock import AsyncMock, MagicMock, patch

    engine = ZomatoDispatchEngine()
    engine.wave_1_timeout_sec = 5
    ride_id = "test-ride-targeted-01"
    order_id = "test-ord-targeted-01"

    rider_w1 = {"_id": "cap-near-1", "riderId": "cap-near-1", "phone": "9000011111", "rating": 4.9}
    rider_w2 = {"_id": "cap-far-2", "riderId": "cap-far-2", "phone": "9000022222", "rating": 4.9}
    ride_doc = {
        "_id": ride_id,
        "orderCode": "QPTRGT01",
        "fare": 55,
        "pickupLocation": {"address": "Main Market", "contactName": "Customer"},
        "dropLocation": {"address": "Store", "contactName": "Partner Store"},
    }

    fake_col = MagicMock()
    fake_col.update_one = AsyncMock(return_value=MagicMock(modified_count=1))

    with (
        patch("app.services.zomato_dispatch_engine.sio.emit", new=AsyncMock()) as mock_emit,
        patch("app.services.zomato_dispatch_engine.database.collection", return_value=fake_col),
    ):
        await engine.start_concentric_wave_dispatch(
            ride_id=ride_id,
            order_id=order_id,
            ride=ride_doc,
            ranked_riders=[(rider_w1, 0.7), (rider_w2, 3.1)],
        )

        emitted_rooms = [call.kwargs.get("room") for call in mock_emit.await_args_list]
        assert "riders" not in emitted_rooms
        assert "rider:cap-near-1" in emitted_rooms
        assert "rider:cap-far-2" not in emitted_rooms

        meta = engine._active_wave_metadata[ride_id]
        assert meta["currentWave"] == 1
        assert meta["waveRiderIds"] == ["cap-near-1"]

    engine.cancel_dispatch(ride_id)


@pytest.mark.asyncio
async def test_wave_reject_escalates_immediately_without_waiting_full_timeout():
    """Declining all Wave 1 offers wakes escalation loop immediately so Wave 2 rings right away."""
    from unittest.mock import AsyncMock, MagicMock, patch

    engine = ZomatoDispatchEngine()
    engine.wave_1_timeout_sec = 30
    engine.wave_2_timeout_sec = 30
    ride_id = "test-ride-escalate-01"
    order_id = "test-ord-escalate-01"

    rider_w1 = {"_id": "cap-w1", "riderId": "cap-w1", "rating": 4.9}
    rider_w2 = {"_id": "cap-w2", "riderId": "cap-w2", "rating": 4.8}
    ride_doc = {
        "_id": ride_id,
        "orderCode": "QPESC01",
        "status": "OFFER_SENT",
        "fare": 60,
        "pickupLocation": {"address": "Awas Vikas", "contactName": "Customer"},
        "dropLocation": {"address": "Store", "contactName": "Partner"},
    }

    fake_col = MagicMock()
    fake_col.update_one = AsyncMock(return_value=MagicMock(modified_count=1))
    fake_col.update_many = AsyncMock(return_value=MagicMock(modified_count=1))

    with (
        patch("app.services.zomato_dispatch_engine.sio.emit", new=AsyncMock()) as mock_emit,
        patch("app.services.zomato_dispatch_engine.database.collection", return_value=fake_col),
        patch("app.services.zomato_dispatch_engine.database.find_one", new=AsyncMock(return_value=ride_doc)),
        patch("app.services.zomato_dispatch_engine.database.find_many", new=AsyncMock(return_value=[])),
    ):
        await engine.start_concentric_wave_dispatch(
            ride_id=ride_id,
            order_id=order_id,
            ride=ride_doc,
            ranked_riders=[(rider_w1, 0.9), (rider_w2, 2.9)],
        )
        assert engine._active_wave_metadata[ride_id]["currentWave"] == 1

        # Simulate cap-w1 explicitly rejecting; no pending offers left in Wave 1
        handled = await engine.on_rider_rejected(ride_id, "cap-w1")
        assert handled is True
        await asyncio.sleep(0.05)

        meta = engine._active_wave_metadata[ride_id]
        assert meta["currentWave"] == 2
        assert "rider:cap-w2" in [call.kwargs.get("room") for call in mock_emit.await_args_list]

    engine.cancel_dispatch(ride_id)


@pytest.mark.asyncio
async def test_offers_polling_respects_active_zomato_wave_and_rejections():
    """Outer Wave 2 captain polling /api/rider/orders/offers must NOT bypass Wave 1 priority window."""
    from types import SimpleNamespace
    from unittest.mock import AsyncMock, patch
    from app.api.rider import get_active_offers
    from app.services.zomato_dispatch_engine import zomato_dispatch_engine

    ride_id = "ride-pk-ord-wavepoll-1"
    order_id = "ord-wavepoll-1"
    outer_user = SimpleNamespace(id="usr-outer-2", role="rider")
    outer_profile = {"_id": "cap-outer-2", "riderId": "cap-outer-2", "city": "Kasganj", "isOnline": True, "status": "active"}

    pending_for_wave1_captain = [
        {"_id": f"off-{ride_id}-cap-w1", "rideId": ride_id, "orderId": order_id, "riderId": "cap-w1", "status": "pending"}
    ]
    open_ride = {
        "_id": ride_id,
        "orderId": order_id,
        "orderCode": "QPWV1",
        "status": "OFFER_SENT",
        "city": "Kasganj",
        "attemptedRiderIds": [],
    }

    async def fake_find_many(col, filt=None):
        f = filt or {}
        if col == "ride_assignments":
            if f == {"status": "pending"}:
                return pending_for_wave1_captain
            if isinstance(f.get("status"), dict) and "rejected" in f["status"].get("$in", []):
                return []
            return []
        if col == "rider_offers":
            return []
        if col == "rides":
            return [open_ride]
        if col == "customer_orders":
            return []
        return []

    with (
        patch("app.api.rider._rider_id", new=AsyncMock(return_value="cap-outer-2")),
        patch("app.api.rider.rider_profile_repository.get", new=AsyncMock(return_value=outer_profile)),
        patch("app.api.rider.database.find_many", side_effect=fake_find_many),
        patch.object(zomato_dispatch_engine, "is_dispatch_active", return_value=True),
    ):
        offers = await get_active_offers(user=outer_user)
        assert offers == []


@pytest.mark.asyncio
async def test_live_locations_gps_used_in_rider_ranking():
    """Captains whose GPS is stored in live_locations (not rider_profiles) are ranked by real GPS distance."""
    from unittest.mock import AsyncMock, patch
    from app.services.smart_2ride_engine import smart_2ride_engine

    store_lat, store_lng = 27.8118, 78.6477
    near_rider = {"_id": "cap-live-near", "city": "Kasganj", "isOnline": True, "status": "active"}
    far_rider = {"_id": "cap-live-far", "city": "Kasganj", "isOnline": True, "status": "active"}

    async def fake_find_many(col, filt=None):
        if col == "rider_profiles":
            return [near_rider, far_rider]
        if col == "rides":
            return []
        if col == "live_locations":
            return [
                {"_id": "rider:cap-live-near", "kind": "rider", "latitude": 27.8130, "longitude": 78.6490},  # ~0.18 km
                {"_id": "rider:cap-live-far", "kind": "rider", "latitude": 27.8480, "longitude": 78.6800},   # ~5.1 km
            ]
        return []

    with patch("app.services.smart_2ride_engine.database.find_many", side_effect=fake_find_many):
        ranked = await smart_2ride_engine.find_ranked_eligible_riders(
            target_lat=store_lat,
            target_lng=store_lng,
            radius_km=8.0,
            city="Kasganj",
            excluded_rider_ids=[],
        )

    assert len(ranked) == 2
    assert ranked[0][0]["_id"] == "cap-live-near"
    assert ranked[0][1] < 1.0
    assert ranked[1][0]["_id"] == "cap-live-far"
    assert ranked[1][1] > 4.0


@pytest.mark.asyncio
async def test_strict_same_city_lock_blocks_cross_city_even_within_radius():
    """Strict City X lock: Captain registered in City Y (Agra) must NEVER match City X (Kasganj) even if GPS is close."""
    from unittest.mock import AsyncMock, patch
    from app.services.smart_2ride_engine import smart_2ride_engine

    pickup_lat, pickup_lng = 27.8118, 78.6477
    agra_rider = {"_id": "cap-agra-close", "city": "Agra", "isOnline": True, "status": "active"}
    kasganj_near = {"_id": "cap-kasganj-near", "city": "Kasganj", "isOnline": True, "status": "active"}
    kasganj_mid = {"_id": "cap-kasganj-mid", "city": "Kasganj", "isOnline": True, "status": "active"}

    async def fake_find_many(col, filt=None):
        if col == "rider_profiles":
            return [agra_rider, kasganj_mid, kasganj_near]
        if col == "rides":
            return []
        if col == "live_locations":
            return [
                {"_id": "rider:cap-agra-close", "kind": "rider", "latitude": 27.8140, "longitude": 78.6500},
                {"_id": "rider:cap-kasganj-near", "kind": "rider", "latitude": 27.8150, "longitude": 78.6510},
                {"_id": "rider:cap-kasganj-mid", "kind": "rider", "latitude": 27.8320, "longitude": 78.6650},
            ]
        return []

    with (
        patch("app.services.smart_2ride_engine.database.find_many", side_effect=fake_find_many),
        patch("app.services.smart_2ride_engine.database.find_one", new=AsyncMock(return_value={})),
    ):
        ranked = await smart_2ride_engine.find_ranked_eligible_riders(
            target_lat=pickup_lat,
            target_lng=pickup_lng,
            radius_km=8.0,
            city="Kasganj",
            excluded_rider_ids=[],
        )

    ids = [r[0]["_id"] for r in ranked]
    assert "cap-agra-close" not in ids
    assert ids == ["cap-kasganj-near", "cap-kasganj-mid"]


@pytest.mark.asyncio
async def test_no_gps_captain_ranked_behind_real_gps_captains():
    """Live GPS captain at 2.4 km (Wave 2) must rank ahead of a no-GPS captain pushed to Wave 3 fallback."""
    from unittest.mock import AsyncMock, patch
    from app.services.smart_2ride_engine import smart_2ride_engine

    pickup_lat, pickup_lng = 27.8118, 78.6477
    no_gps_rider = {"_id": "cap-no-gps", "city": "Kasganj", "isOnline": True, "status": "active"}
    live_gps_rider = {"_id": "cap-real-gps", "city": "Kasganj", "isOnline": True, "status": "active"}

    async def fake_find_many(col, filt=None):
        if col == "rider_profiles":
            return [no_gps_rider, live_gps_rider]
        if col == "rides":
            return []
        if col == "live_locations":
            return [
                {"_id": "rider:cap-real-gps", "kind": "rider", "latitude": 27.8290, "longitude": 78.6610},
            ]
        return []

    with (
        patch("app.services.smart_2ride_engine.database.find_many", side_effect=fake_find_many),
        patch("app.services.smart_2ride_engine.database.find_one", new=AsyncMock(return_value={})),
    ):
        ranked = await smart_2ride_engine.find_ranked_eligible_riders(
            target_lat=pickup_lat,
            target_lng=pickup_lng,
            radius_km=8.0,
            city="Kasganj",
            excluded_rider_ids=[],
        )

    assert len(ranked) == 2
    assert ranked[0][0]["_id"] == "cap-real-gps"
    assert ranked[0][1] < 3.5
    assert ranked[1][0]["_id"] == "cap-no-gps"
    assert ranked[1][1] >= 4.5


@pytest.mark.asyncio
async def test_nearest_pod_wave_0_head_start_and_instant_cascade():
    """When multiple Wave 1 captains exist, Nearest Priority (<=0.8 km) rings first, then expands to Wave 1 on decline."""
    from unittest.mock import AsyncMock, MagicMock, patch

    engine = ZomatoDispatchEngine()
    engine.nearest_pod_timeout_sec = 20
    ride_id = "test-ride-nearest-pod-01"
    order_id = "test-ord-nearest-pod-01"

    near_04 = {"_id": "cap-04km", "riderId": "cap-04km", "rating": 4.9}
    wave1_15 = {"_id": "cap-15km", "riderId": "cap-15km", "rating": 4.9}
    ride_doc = {
        "_id": ride_id,
        "orderCode": "QPNPOD1",
        "city": "kasganj",
        "status": "OFFER_SENT",
        "fare": 60,
        "pickupLocation": {"address": "Main Market", "contactName": "Customer", "city": "Kasganj"},
        "dropLocation": {"address": "Store", "contactName": "Partner"},
    }

    fake_col = MagicMock()
    fake_col.update_one = AsyncMock(return_value=MagicMock(modified_count=1))
    fake_col.update_many = AsyncMock(return_value=MagicMock(modified_count=1))

    with (
        patch("app.services.zomato_dispatch_engine.sio.emit", new=AsyncMock()) as mock_emit,
        patch("app.services.zomato_dispatch_engine.database.collection", return_value=fake_col),
        patch("app.services.zomato_dispatch_engine.database.find_one", new=AsyncMock(return_value=ride_doc)),
        patch("app.services.zomato_dispatch_engine.database.find_many", new=AsyncMock(return_value=[])),
    ):
        await engine.start_concentric_wave_dispatch(
            ride_id=ride_id,
            order_id=order_id,
            ride=ride_doc,
            ranked_riders=[(near_04, 0.4), (wave1_15, 1.5)],
        )

        assert engine._active_wave_metadata[ride_id]["tierLabel"] == "nearest_pod"
        assert engine._active_wave_metadata[ride_id]["waveRiderIds"] == ["cap-04km"]

        handled = await engine.on_rider_rejected(ride_id, "cap-04km")
        assert handled is True
        await asyncio.sleep(0.05)

        meta = engine._active_wave_metadata[ride_id]
        assert meta["tierLabel"] == "ultra_local"
        assert "cap-15km" in meta["waveRiderIds"]
        assert "rider:cap-15km" in [call.kwargs.get("room") for call in mock_emit.await_args_list]

    engine.cancel_dispatch(ride_id)


@pytest.mark.asyncio
async def test_offers_polling_isolates_cities_without_kasganj_default():
    """Agra rider polling offers must NOT receive a Kasganj order even when pending offer exists."""
    from types import SimpleNamespace
    from unittest.mock import AsyncMock, patch
    from app.api.rider import get_active_offers

    agra_user = SimpleNamespace(id="usr-agra-1", role="rider", city="Agra")
    agra_profile = {"_id": "cap-agra-1", "riderId": "cap-agra-1", "city": "Agra", "isOnline": True, "status": "active"}

    kasganj_offer = {
        "_id": "off-kasganj-1",
        "rideId": "ride-pk-ord-kg-1",
        "orderId": "ord-kg-1",
        "riderId": "cap-agra-1",
        "status": "pending",
        "rideType": "pickup",
        "city": "Kasganj",
    }
    kasganj_order = {
        "_id": "ord-kg-1",
        "code": "QPKG1",
        "status": "rider_searching",
        "address": {"city": "Kasganj", "line": "Nadrai Gate"},
    }

    async def fake_find_many(col, filt=None):
        f = filt or {}
        if col == "ride_assignments":
            if isinstance(f.get("status"), dict):
                return []
            if f == {"status": "pending"}:
                return [kasganj_offer]
            return [kasganj_offer]
        if col == "rider_offers":
            return []
        if col == "customer_orders":
            return [kasganj_order] if isinstance(f.get("_id"), dict) else []
        if col == "rides":
            return []
        return []

    with (
        patch("app.api.rider._rider_id", new=AsyncMock(return_value="cap-agra-1")),
        patch("app.api.rider.rider_profile_repository.get", new=AsyncMock(return_value=agra_profile)),
        patch("app.api.rider.database.find_many", side_effect=fake_find_many),
    ):
        offers = await get_active_offers(user=agra_user)
        assert offers == []


@pytest.mark.asyncio
async def test_handle_rider_accept_blocks_cross_city_captain():
    """Attempting to accept a Kasganj ride from an Agra captain profile must raise CITY_MISMATCH."""
    from unittest.mock import AsyncMock, patch
    from app.services.smart_2ride_engine import smart_2ride_engine

    ride_id = "ride-pk-citylock-1"
    order_id = "ord-citylock-1"
    ride_doc = {"_id": ride_id, "orderId": order_id, "status": "OFFER_SENT", "city": "Kasganj"}
    order_doc = {"_id": order_id, "status": "rider_searching", "address": {"city": "Kasganj"}}
    agra_profile = {"_id": "cap-agra-9", "riderId": "cap-agra-9", "city": "Agra", "isOnline": True, "status": "active"}

    async def fake_find_one(col, filt=None):
        if col == "rides":
            return ride_doc
        if col in ("rider_profiles", "riders"):
            return agra_profile
        return None

    with (
        patch("app.services.smart_2ride_engine.database.find_one", side_effect=fake_find_one),
        patch("app.services.order_lifecycle.find_order", new=AsyncMock(return_value=order_doc)),
    ):
        with pytest.raises(ValueError, match="CITY_MISMATCH"):
            await smart_2ride_engine.handle_rider_accept(ride_id, "cap-agra-9")


@pytest.mark.asyncio
async def test_offers_polling_returns_partner_accepted_pickup_and_skips_at_partner():
    """partner_accepted orders must appear as valid pickup offers (must not match 'partner' store-drop check)."""
    from unittest.mock import AsyncMock, patch
    from app.api.rider import get_active_offers
    from app.models.user import User

    cap_user = User(id="cap-kas-01", phone="9258730561", role="rider", display_name="Rahul Kumar")
    cap_profile = {"_id": "cap-kas-01", "riderId": "cap-kas-01", "city": "Kasganj", "isOnline": True, "status": "active"}

    offer_accepted = {
        "_id": "asg-pk-accepted",
        "rideId": "ride-pk-ord-1055",
        "orderId": "ord-1055",
        "riderId": "cap-kas-01",
        "status": "pending",
        "rideType": "pickup",
        "city": "Kasganj",
    }
    offer_at_store = {
        "_id": "asg-pk-atstore",
        "rideId": "ride-pk-ord-1056",
        "orderId": "ord-1056",
        "riderId": "cap-kas-01",
        "status": "pending",
        "rideType": "pickup",
        "city": "Kasganj",
    }

    order_partner_accepted = {
        "_id": "ord-1055",
        "code": "QP1055",
        "status": "partner_accepted",
        "address": {"city": "Kasganj", "line": "Soron Gate"},
        "partner": {"id": "PRT-156115", "name": "LUNDARY KING", "city": "Kasganj"},
    }
    order_at_partner = {
        "_id": "ord-1056",
        "code": "QP1056",
        "status": "at_partner",
        "address": {"city": "Kasganj", "line": "Soron Gate"},
        "partner": {"id": "PRT-156115", "name": "LUNDARY KING", "city": "Kasganj"},
    }

    async def fake_find_many(col, filt=None):
        f = filt or {}
        if col == "ride_assignments":
            if isinstance(f.get("status"), dict):
                return []
            return [offer_accepted, offer_at_store]
        if col == "rider_offers":
            return []
        if col == "customer_orders":
            return [order_partner_accepted, order_at_partner] if isinstance(f.get("_id"), dict) else []
        if col == "rides":
            return []
        return []

    with (
        patch("app.api.rider._rider_id", new=AsyncMock(return_value="cap-kas-01")),
        patch("app.api.rider.rider_profile_repository.get", new=AsyncMock(return_value=cap_profile)),
        patch("app.api.rider.database.find_many", side_effect=fake_find_many),
    ):
        offers = await get_active_offers(user=cap_user)
        order_ids = [o["orderId"] for o in offers]
        assert order_ids == ["ord-1055"]


@pytest.mark.asyncio
async def test_stale_orphaned_ride_does_not_block_captain_dispatch():
    """Old PICKED_UP/ACCEPTED rides whose parent order is already delivered/cancelled must not mark a captain busy."""
    from unittest.mock import AsyncMock, MagicMock, patch
    from app.services.smart_2ride_engine import Smart2RideEngine

    engine = Smart2RideEngine()
    captain = {
        "_id": "cap-kas-01",
        "riderId": "cap-kas-01",
        "city": "Kasganj",
        "isOnline": True,
        "status": "active",
        "lat": 27.812,
        "lng": 78.646,
    }
    stale_ride_at_partner = {"_id": "ride-pk-ord-old1", "orderId": "ord-old1", "riderId": "cap-kas-01", "rideType": "pickup", "status": "PICKED_UP"}
    stale_ride_orphan = {"_id": "ride-pk-ord-old2", "orderId": "ord-missing", "riderId": "cap-kas-01", "rideType": "pickup", "status": "ACCEPTED"}

    async def fake_find_many(col, filt=None):
        if col == "rider_profiles":
            return [captain]
        if col == "rides":
            return [stale_ride_at_partner, stale_ride_orphan]
        if col == "customer_orders":
            return [{"_id": "ord-old1", "status": "at_partner"}]
        if col == "live_locations":
            return []
        return []

    mock_update = AsyncMock()
    mock_col = MagicMock()
    mock_col.update_one = mock_update

    with (
        patch("app.services.smart_2ride_engine.database.find_many", side_effect=fake_find_many),
        patch("app.services.smart_2ride_engine.database.collection", return_value=mock_col),
    ):
        ranked = await engine.find_ranked_eligible_riders(
            target_lat=27.8125,
            target_lng=78.6465,
            radius_km=8.0,
            city="Kasganj",
            excluded_rider_ids=[],
        )
        assert [r[0]["_id"] for r in ranked] == ["cap-kas-01"]
        assert mock_update.await_count == 2


def test_extended_15km_fallback_preserved_in_wave_3():
    """Captains returned by 15 km fallback search must be kept in wave_3 if closer waves (<=8 km) are empty."""
    from app.services.zomato_dispatch_engine import ZomatoDispatchEngine

    engine = ZomatoDispatchEngine()
    far_captain = {"_id": "cap-far-01", "city": "Kasganj", "isOnline": True, "rating": 5.0}
    waves = engine.classify_riders_into_waves([(far_captain, 11.2)])
    assert waves["wave_1"] == []
    assert waves["wave_2"] == []
    assert len(waves["wave_3"]) == 1
    assert waves["wave_3"][0][0]["_id"] == "cap-far-01"


@pytest.mark.asyncio
async def test_zombie_stale_active_ride_older_than_12h_does_not_block_captain():
    """Abandoned ACCEPTED rides untouched for >12 hours must auto-expire instead of blocking the captain forever."""
    from unittest.mock import AsyncMock, MagicMock, patch
    from app.services.smart_2ride_engine import Smart2RideEngine

    engine = Smart2RideEngine()
    captain = {
        "_id": "RDR-KAS-01",
        "riderId": "CAP-KAS-01",
        "city": "Kasganj",
        "isOnline": True,
        "status": "active",
        "lat": 27.812,
        "lng": 78.638,
    }
    zombie_ride = {
        "_id": "ride-pk-ord-QP1052",
        "orderId": "ord-QP1052",
        "riderId": "RDR-KAS-01",
        "rideType": "pickup",
        "status": "ACCEPTED",
        "updatedAt": "2026-11-25T16:00:00Z",
    }
    zombie_order = {
        "_id": "ord-QP1052",
        "status": "pickup_rider_accepted",
        "updatedAt": "2026-11-25T16:00:00Z",
    }

    async def fake_find_many(col, filt=None):
        if col == "rider_profiles":
            return [captain]
        if col == "rides":
            return [zombie_ride]
        if col == "customer_orders":
            return [zombie_order]
        if col == "live_locations":
            return []
        return []

    mock_update = AsyncMock()
    mock_col = MagicMock()
    mock_col.update_one = mock_update

    with (
        patch("app.services.smart_2ride_engine.database.find_many", side_effect=fake_find_many),
        patch("app.services.smart_2ride_engine.database.collection", return_value=mock_col),
    ):
        ranked = await engine.find_ranked_eligible_riders(
            target_lat=27.813,
            target_lng=78.639,
            radius_km=8.0,
            city="Kasganj",
            excluded_rider_ids=[],
        )
        assert [r[0]["_id"] for r in ranked] == ["RDR-KAS-01"]
        mock_update.assert_awaited()


@pytest.mark.asyncio
async def test_continuous_ride2_ready_for_delivery_not_marked_completed():
    """Verify freshly retained Ride 2 in ready_for_delivery keeps captain busy and is NEVER marked COMPLETED."""
    from datetime import datetime, timezone
    from unittest.mock import AsyncMock, MagicMock, patch
    from app.services.smart_2ride_engine import Smart2RideEngine

    engine = Smart2RideEngine()
    now_iso = datetime.now(timezone.utc).isoformat()
    captain = {
        "_id": "RDR-KAS-01",
        "riderId": "RDR-KAS-01",
        "name": "Rahul Kumar",
        "isOnline": True,
        "is_available": True,
        "city": "Kasganj",
        "lat": 27.812,
        "lng": 78.638,
    }
    fresh_ride2 = {
        "_id": "ride-dl-ord-QP1062",
        "orderId": "ord-QP1062",
        "riderId": "RDR-KAS-01",
        "rideType": "delivery",
        "status": "ACCEPTED",
        "updatedAt": now_iso,
    }
    ready_order = {
        "_id": "ord-QP1062",
        "status": "ready_for_delivery",
        "updatedAt": now_iso,
    }

    async def fake_find_many(col, filt=None):
        if col == "rider_profiles":
            return [captain]
        if col == "rides":
            return [fresh_ride2]
        if col == "customer_orders":
            return [ready_order]
        if col == "live_locations":
            return []
        return []

    mock_update = AsyncMock()
    mock_col = MagicMock()
    mock_col.update_one = mock_update

    with (
        patch("app.services.smart_2ride_engine.database.find_many", side_effect=fake_find_many),
        patch("app.services.smart_2ride_engine.database.collection", return_value=mock_col),
    ):
        ranked = await engine.find_ranked_eligible_riders(
            target_lat=27.813,
            target_lng=78.639,
            radius_km=8.0,
            city="Kasganj",
            excluded_rider_ids=[],
        )
        # Captain IS actively busy on Continuous Ride 2 and Ride 2 must NOT be overwritten to COMPLETED
        assert ranked == []
        mock_update.assert_not_awaited()





"""Tests for Real-Time Navigation ETA computation and multi-app Socket.IO sync."""

import uuid
from unittest.mock import AsyncMock, patch
import pytest

from app.api.maps import push_rider_location
from app.core.maps import compute_order_live_eta
from app.db.client import database
from app.models.maps import LiveLocationUpdate
from app.models.user import Role, User, UserStatus


@pytest.mark.asyncio
async def test_compute_order_live_eta_and_socket_sync():
    uid = f"usr-eta-{uuid.uuid4().hex[:6]}"
    rid = f"rdr-eta-{uuid.uuid4().hex[:6]}"
    oid = f"ord-eta-{uuid.uuid4().hex[:6]}"

    await database.insert(
        "rider_profiles",
        {"_id": rid, "riderId": rid, "userId": uid, "name": "Captain ETA", "lat": 27.810, "lng": 78.640},
    )
    await database.insert(
        "customer_orders",
        {
            "_id": oid,
            "id": oid,
            "code": "QP-9101",
            "userId": "cust-123",
            "partnerId": "prt-456",
            "riderId": rid,
            "status": "out_for_delivery",
            "address": {"latitude": 27.825, "longitude": 78.655},
        },
    )

    rider_user = User(
        id=uid,
        firebase_uid=f"fb-{uid}",
        role=Role.rider,
        phone="+919876540099",
        display_name="Captain ETA",
        status=UserStatus.active,
        is_verified=True,
    )

    mock_route = {
        "polyline": "abc",
        "distanceMeters": 2400,
        "distanceKm": 2.4,
        "durationSeconds": 420,
        "etaMinutes": 7,
        "trafficDelayMinutes": 1,
        "steps": [],
    }

    with patch("app.core.maps.compute_route", new_callable=AsyncMock, return_value=mock_route) as mock_cr, \
         patch("app.services.socket_service.broadcast_rider_location", new_callable=AsyncMock) as mock_bcast, \
         patch("app.services.socket_service.sio.emit", new_callable=AsyncMock) as mock_sio:
        res = await push_rider_location(
            LiveLocationUpdate(
                latitude=27.812,
                longitude=78.642,
                orderId=oid,
                riderId=rid,
                heading=90.0,
                speedKmph=32.0,
            ),
            user=rider_user,
        )

        assert res.etaMinutes == 7
        assert res.remainingDistanceKm == pytest.approx(2.4)
        mock_cr.assert_awaited_once()
        mock_bcast.assert_awaited_once()
        assert any(call.args[0] == "order:eta_updated" for call in mock_sio.await_args_list)

    saved_order = await database.find_one("customer_orders", {"_id": oid})
    assert saved_order is not None
    assert saved_order.get("etaMinutes") == 7
    assert saved_order.get("remainingDistanceKm") == pytest.approx(2.4)

    # Supplied active navigation ETA overrides cleanly
    nav_eta = await compute_order_live_eta(
        saved_order,
        27.820,
        78.650,
        supplied_eta_mins=3,
        supplied_distance_km=0.9,
    )
    assert nav_eta is not None
    assert nav_eta["etaMinutes"] == 3
    assert nav_eta["remainingDistanceKm"] == pytest.approx(0.9)


@pytest.mark.asyncio
async def test_compute_route_preserves_exact_turn_coordinates_and_street_names():
    from app.core import maps as maps_core
    from app.models.maps import RouteResult

    fake_google_resp = {
        "routes": [
            {
                "duration": "300s",
                "staticDuration": "240s",
                "distanceMeters": 1450,
                "polyline": {"encodedPolyline": "_p~iF~ps|U_ulLnnqC_mqNvxq`@"},
                "legs": [
                    {
                        "steps": [
                            {
                                "navigationInstruction": {
                                    "instructions": "Turn right onto Station Road",
                                    "maneuver": "TURN_RIGHT",
                                },
                                "distanceMeters": 620,
                                "startLocation": {"latLng": {"latitude": 27.8123, "longitude": 78.6411}},
                                "endLocation": {"latLng": {"latitude": 27.8155, "longitude": 78.6458}},
                                "polyline": {"encodedPolyline": "abc"},
                            }
                        ]
                    }
                ],
            }
        ]
    }

    with patch("app.core.maps._require_key", return_value="test-key"), patch(
        "app.core.maps._call", new_callable=AsyncMock, return_value=fake_google_resp
    ):
        res = await maps_core.compute_route((27.810, 78.640), (27.820, 78.650), "TWO_WHEELER")
        parsed = RouteResult(**res)

    assert len(parsed.steps) == 1
    st = parsed.steps[0]
    assert st.startLat == pytest.approx(27.8123)
    assert st.startLng == pytest.approx(78.6411)
    assert st.endLat == pytest.approx(27.8155)
    assert st.endLng == pytest.approx(78.6458)
    assert st.streetName == "Station Road"
    assert parsed.trafficDelayMinutes == 1


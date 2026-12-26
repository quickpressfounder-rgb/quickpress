"""Regression tests preventing mid-trip disappearance from the Rider panel."""

from __future__ import annotations

import pytest
from datetime import datetime, timezone

from app.api.rider import push_location
from app.models.user import Role, User, UserStatus
from app.db.client import database
from app.services import order_lifecycle as lifecycle
from app.services.geofence_guard_service import record_geofence_bypass_incident
from app.services.smart_2ride_engine import smart_2ride_engine


@pytest.mark.asyncio
async def test_to_rider_delivery_preserves_delivery_task_type_and_delivery_captain():
    """Delivery-phase orders must always report taskType='delivery' and delivery captain's ID."""
    for status in (
        lifecycle.DELIVERY_RIDER_ASSIGNING,
        lifecycle.DELIVERY_RIDER_ASSIGNED,
        lifecycle.DELIVERY_RIDER_2_ASSIGNED,
        lifecycle.DELIVERY_RIDER_ACCEPTED,
        lifecycle.DISPATCH_OTP_PENDING,
        lifecycle.DISPATCH_OTP_VERIFIED,
        lifecycle.HANDOVER_RIDER_ASSIGNED,
        lifecycle.HANDOVER_OTP_PENDING,
        lifecycle.OUT_FOR_DELIVERY,
    ):
        dto = lifecycle.to_rider_delivery(
            {
                "_id": "ord-midtrip-1",
                "code": "QP9901",
                "status": status,
                "rider": {"id": "RDR-PICKUP-1"},
                "pickupRiderId": "RDR-PICKUP-1",
                "deliveryRiderId": "RDR-DELIVERY-2",
                "assignedRiderId": "RDR-DELIVERY-2",
                "partnerHandoverConfirmed": True,
                "customer": {"name": "Cust", "phone": "+919999999999"},
                "partner": {"id": "PRT-1", "name": "Store"},
                "address": {"line": "Civil Lines", "city": "Kasganj"},
            }
        )
        assert dto["taskType"] == "delivery", f"Expected delivery taskType for {status}"
        assert dto["riderId"] == "RDR-DELIVERY-2", f"Expected delivery captain ID for {status}"
        assert dto["deliveryRiderId"] == "RDR-DELIVERY-2"
        assert dto["pickupRiderId"] == "RDR-PICKUP-1"
        assert dto["partnerHandoverConfirmed"] is True


@pytest.mark.asyncio
async def test_ready_for_delivery_uses_15min_sla_and_skips_timeout_when_captain_at_store(monkeypatch):
    """Store return SLA must default to >=900s (15m) instead of 2m yanking mid-drive."""
    await database.connect()

    scheduled: list[dict] = []
    order_doc = {
        "_id": "ord-sla-15m",
        "id": "ord-sla-15m",
        "code": "QP9902",
        "status": lifecycle.PROCESSING_STARTED,
        "partnerId": "PRT-1",
        "partner": {"id": "PRT-1", "name": "Store", "city": "Kasganj", "latitude": 27.8083, "longitude": 78.6477},
        "customer": {"id": "CUST-1", "name": "Cust", "phone": "+919999999999"},
        "address": {"line": "Civil Lines", "city": "Kasganj", "latitude": 27.812, "longitude": 78.65},
        "totals": {"grandTotal": 300},
        "otp": {"dispatch": {"code": "4321", "verified": False}},
    }

    async def fake_find_order(oid):
        return order_doc

    async def fake_find_one(col, query):
        if col == "admin_settings":
            return None
        if col == "rides":
            if query.get("rideType") == "pickup":
                return {"_id": "ride-pk-ord-sla-15m", "orderId": "ord-sla-15m", "rideType": "pickup", "riderId": "RDR-1"}
            return None
        if col == "rider_profiles":
            return {"_id": "RDR-1", "fullName": "Captain One", "phone": "9999999999"}
        if col == "customer_orders":
            return order_doc
        return None

    class FakeCollection:
        def __init__(self, name):
            self.name = name

        async def update_one(self, flt, upd, upsert=False):
            if self.name == "customer_orders":
                order_doc.update(upd.get("$set") or {})

    async def fake_noop(*args, **kwargs):
        return None

    def capture_timer(order_id: str, rider_id: str, seconds: int = 900):
        scheduled.append({"order_id": order_id, "rider_id": rider_id, "seconds": seconds})

    monkeypatch.setattr("app.services.order_lifecycle.find_order", fake_find_order)
    monkeypatch.setattr("app.services.order_lifecycle.record_event", fake_noop)
    monkeypatch.setattr(database, "find_one", fake_find_one)
    monkeypatch.setattr(database, "collection", lambda n: FakeCollection(n))
    monkeypatch.setattr("app.services.smart_2ride_engine.broadcast_order_event", fake_noop)
    monkeypatch.setattr("app.services.socket_service.sio.emit", fake_noop)
    monkeypatch.setattr("app.db.rider_repositories.rider_notification_repository.create", fake_noop)
    monkeypatch.setattr(smart_2ride_engine, "_schedule_delivery_store_sla_timer", capture_timer)

    ride_doc = await smart_2ride_engine.create_ride_2_delivery("ord-sla-15m")
    assert ride_doc is not None
    assert len(scheduled) == 1
    assert scheduled[0]["seconds"] >= 900
    assert order_doc["deliverySlaSeconds"] >= 900
    assert order_doc["deliveryRiderId"] == "RDR-1"


@pytest.mark.asyncio
async def test_push_location_coarse_gps_and_telemetry_never_exclude_completed_orders():
    """Coarse cell-tower GPS jitter (>250m) & background PUSH_LOCATION pings must never set rideCountExcluded."""
    await database.connect()

    rider_id = "RDR-GPS-TEST-1"
    order_id = "ord-gps-safe-1"
    await database.update(
        "customer_orders",
        {"_id": order_id},
        {
            "_id": order_id,
            "id": order_id,
            "code": "QP9903",
            "status": lifecycle.OUT_FOR_DELIVERY,
            "riderId": rider_id,
            "assignedRiderId": rider_id,
            "deliveryRiderId": rider_id,
            "rideCountExcluded": False,
            "countsTowardStats": True,
        },
        upsert=True,
    )
    await database.update(
        "rider_profiles",
        {"_id": rider_id},
        {
            "_id": rider_id,
            "riderId": rider_id,
            "userId": rider_id,
            "fullName": "GPS Safe Rider",
            "lat": 27.8088,
            "lng": 78.6424,
            "lastLocationAt": datetime.now(timezone.utc).isoformat(),
        },
        upsert=True,
    )

    rider_user = User(id=rider_id, firebase_uid=f"fb-{rider_id}", role=Role.rider, status=UserStatus.active)
    coarse_resp = await push_location({"lat": 27.8313, "lng": 78.6379, "accuracy": 480.0, "isMock": False}, user=rider_user)
    assert coarse_resp["ok"] is True
    assert coarse_resp.get("coarseIgnored") is True

    # Even if a background PUSH_LOCATION incident is recorded directly, the active order stays countable
    await record_geofence_bypass_incident(
        rider_id=rider_id,
        stage="PUSH_LOCATION",
        bypass_type="TELEPORT_JUMP",
        reason="Background tower jump",
        distance_meters=2500.0,
    )
    ord_after = await database.find_one("customer_orders", {"_id": order_id})
    assert ord_after.get("rideCountExcluded") is not True
    assert ord_after.get("countsTowardStats") is True

    await database.collection("customer_orders").delete_many({"_id": order_id})
    await database.collection("rider_profiles").delete_many({"_id": rider_id})


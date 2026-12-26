"""Tests for:
1. Admin Delivered COD/Paid order NOT misclassified under Refunded.
2. Admin manual order status update suppresses ringing bells & propagates suppressAlarm/adminOverride.
3. Multi-phone same Rider / same Partner acceptance emits order.stop_ring to all own-account devices.
"""

from unittest.mock import AsyncMock, patch
import pytest

from app.db.admin_repositories import to_admin_order_row, admin_order_repository
from app.db.client import database
from app.db.partner_repositories import partner_order_repository
from app.services.order_notifications import dispatch_order_transition_notifications
from app.services.smart_2ride_engine import smart_2ride_engine, RIDES_COLLECTION, RIDE_ASSIGNMENTS_COLLECTION


def test_to_admin_order_row_does_not_mark_delivered_cod_or_paid_as_refunded():
    delivered_cod = {
        "_id": "ord-1088",
        "code": "QP1088",
        "status": "delivered",
        "paymentStatus": "pending",
        "payment": {"mode": "cod", "status": "pending"},
        "customer": {"name": "Himanshu Pal"},
        "partner": {"name": "LUNDARY KING"},
        "rider": {"name": "Rahul Kumar"},
        "totals": {"grandTotal": 225.0},
    }
    row_cod = to_admin_order_row(delivered_cod)
    assert row_cod["status"] == "delivered"
    assert row_cod["refundStatus"] == ""
    assert row_cod["refundAmount"] == 0.0

    delivered_paid = {
        "_id": "ord-1089",
        "code": "QP1089",
        "status": "delivered",
        "paymentStatus": "paid",
        "payment": {"mode": "upi", "status": "paid"},
        "totals": {"grandTotal": 350.0},
    }
    row_paid = to_admin_order_row(delivered_paid)
    assert row_paid["status"] == "delivered"
    assert row_paid["refundStatus"] == ""

    actual_refund = {
        "_id": "ord-1090",
        "code": "QP1090",
        "status": "cancelled",
        "paymentStatus": "refunded",
        "payment": {"mode": "upi", "paid": True, "refundStatus": "refunded"},
        "refundAmount": 350.0,
        "totals": {"grandTotal": 350.0},
    }
    row_ref = to_admin_order_row(actual_refund)
    assert row_ref["refundStatus"] == "refunded"
    assert row_ref["refundAmount"] == 350.0


@pytest.mark.asyncio
async def test_admin_manual_status_update_suppresses_alarm_notifications():
    order_doc = {
        "_id": "ord-manual-bell-1",
        "code": "QP9001",
        "userId": "usr-cust-1",
        "status": "picked_up",
        "partnerId": "prt-1",
        "partner": {"id": "prt-1", "name": "Clean Store"},
        "rider": {"id": "rdr-1", "name": "Captain 1"},
        "customer": {"id": "usr-cust-1", "name": "Test Customer"},
        "totals": {"grandTotal": 250.0},
    }
    await database.collection("customer_orders").insert_one(order_doc)

    pushed_payloads = []
    emitted_events = []

    async def fake_push(recipient_id, *, title="", body="", data=None, role="customer", **kwargs):
        pushed_payloads.append({"recipient_id": recipient_id, "role": role, "data": data or {}})
        return 1

    async def fake_sio_emit(event, data, room=None):
        emitted_events.append((event, data, room))

    with (
        patch("app.core.fcm.send_fcm_push", side_effect=fake_push),
        patch("app.core.onesignal.send_onesignal_notification", new_callable=AsyncMock),
        patch("app.core.webpush.send_native_webpush", new_callable=AsyncMock),
        patch("app.services.socket_service.sio.emit", side_effect=fake_sio_emit),
    ):
        updated_row = await admin_order_repository.update_status(
            "ord-manual-bell-1", "ready_for_delivery", reason="Admin recovery test"
        )
        assert updated_row["status"] == "ready_for_delivery"

        await dispatch_order_transition_notifications(
            order_doc,
            "ready_for_delivery",
            actor_id="admin",
            actor_role="admin",
            metadata={"adminOverride": True, "suppressAlarm": True},
        )

    assert any(
        ev == "order.status_changed" and payload.get("suppressAlarm") is True and payload.get("adminOverride") is True
        for ev, payload, _ in emitted_events
    )
    stop_pushes = [p for p in pushed_payloads if p["data"].get("type") == "order.stop_ring"]
    assert len(stop_pushes) >= 1


@pytest.mark.asyncio
async def test_rider_accept_sends_stop_ring_to_own_second_phone_and_competing_riders():
    order_id = "ord-multiphone-1"
    ride_id = "ride-pk-ord-multiphone-1"
    await database.collection("rider_profiles").insert_one(
        {
            "_id": "rdr-main",
            "riderId": "rdr-main",
            "fullName": "Rahul Captain",
            "phone": "+919999888877",
            "status": "approved",
            "isOnline": True,
        }
    )
    await database.collection("customer_orders").insert_one(
        {
            "_id": order_id,
            "code": "QP7777",
            "status": "partner_accepted",
            "partnerId": "prt-shop-1",
            "partner": {"id": "prt-shop-1", "name": "Star Wash"},
            "customer": {"id": "usr-7", "name": "Anil"},
            "totals": {"grandTotal": 299.0},
        }
    )
    await database.collection(RIDES_COLLECTION).insert_one(
        {
            "_id": ride_id,
            "orderId": order_id,
            "orderCode": "QP7777",
            "rideType": "pickup",
            "status": "OFFER_SENT",
            "baseFare": 40.0,
            "estimatedEarning": 40.0,
            "pickupLocation": {"address": "Market Road"},
            "dropLocation": {"address": "Star Wash"},
        }
    )
    await database.collection(RIDE_ASSIGNMENTS_COLLECTION).insert_many(
        [
            {"_id": "asn-1", "rideId": ride_id, "orderId": order_id, "riderId": "rdr-main", "status": "pending"},
            {"_id": "asn-2", "rideId": ride_id, "orderId": order_id, "riderId": "rdr-other", "status": "pending"},
        ]
    )

    fcm_calls = []
    sio_emits = []

    async def fake_fcm(targets, *, title="", body="", data=None, role=None, **kwargs):
        fcm_calls.append({"targets": list(targets) if isinstance(targets, list) else [targets], "data": data or {}})
        return len(targets) if isinstance(targets, list) else 1

    async def fake_emit(event, data, room=None):
        sio_emits.append((event, data, room))

    with (
        patch("app.core.fcm.send_fcm_push", side_effect=fake_fcm),
        patch("app.services.socket_service.sio.emit", side_effect=fake_emit),
    ):
        await smart_2ride_engine.handle_rider_accept(ride_id, "rdr-main")
        import asyncio
        await asyncio.sleep(0.05)

    stop_fcm = [c for c in fcm_calls if c["data"].get("type") == "order.stop_ring"]
    assert len(stop_fcm) >= 1
    assert "rdr-main" in stop_fcm[0]["targets"]
    assert "rdr-other" in stop_fcm[0]["targets"]
    assert any(ev == "order.stop_ring" and room == "rider:rdr-main" for ev, _, room in sio_emits)


@pytest.mark.asyncio
async def test_partner_accept_emits_stop_ring_for_second_partner_device():
    await database.collection("partner_profiles").insert_one(
        {
            "_id": "prt-dual-1",
            "partnerId": "prt-dual-1",
            "businessName": "Dual Phone Laundry",
            "phone": "+919876500001",
            "status": "approved",
        }
    )
    await database.collection("customer_orders").insert_one(
        {
            "_id": "ord-prt-dual-1",
            "code": "QP8888",
            "userId": "usr-c8",
            "status": "pending_partner_acceptance",
            "partnerId": "prt-dual-1",
            "partner": {"id": "prt-dual-1", "name": "Dual Phone Laundry"},
            "customer": {"id": "usr-c8", "name": "Sohan"},
            "totals": {"grandTotal": 299.0},
        }
    )

    sio_emits = []
    fcm_calls = []

    async def fake_emit(event, data, room=None):
        sio_emits.append((event, data, room))

    async def fake_fcm(targets, *, title="", body="", data=None, role=None, **kwargs):
        fcm_calls.append({"targets": targets, "data": data or {}})
        return 1

    with (
        patch("app.core.fcm.send_fcm_push", side_effect=fake_fcm),
        patch("app.core.onesignal.send_onesignal_notification", new_callable=AsyncMock),
        patch("app.core.webpush.send_native_webpush", new_callable=AsyncMock),
        patch("app.services.socket_service.sio.emit", side_effect=fake_emit),
    ):
        await partner_order_repository.accept("prt-dual-1", "ord-prt-dual-1", prep_time_minutes=20)
        import asyncio
        await asyncio.sleep(0.05)

    assert any(ev == "order.stop_ring" and room == "partner:prt-dual-1" for ev, _, room in sio_emits)
    assert any(c["data"].get("type") == "order.stop_ring" for c in fcm_calls)


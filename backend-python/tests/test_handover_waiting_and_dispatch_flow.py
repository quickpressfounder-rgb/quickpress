"""Tests for Partner-gated handover -> waiting timer -> Ready Dispatch Code flow."""

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.db.client import database


@pytest.mark.asyncio
async def test_handover_gate_holds_payout_until_partner_confirms(monkeypatch):
    """Captain drop-at-partner sets at_partner with partnerHandoverConfirmed=False and holds pickup_fare until Partner confirms."""
    order_doc = {
        "_id": "ord-hg-1",
        "id": "ord-hg-1",
        "code": "QP-HG01",
        "partnerId": "prt-hg-1",
        "assignedRiderId": "rdr-hg-1",
        "riderId": "rdr-hg-1",
        "status": "picked",
        "canonicalStatus": "picked",
        "pickupLegPayout": 35.0,
        "estimatedRiderPayout": 35.0,
        "items": [{"id": "i1", "name": "Shirt", "qty": 2, "price": 40}],
        "otp": {
            "pickup": {"code": "1111", "verified": True},
            "dispatch": {"code": "4321", "verified": False},
            "delivery": {"code": "9876", "verified": False},
        },
    }
    wallet_credits = []

    async def fake_find_order(oid):
        return order_doc

    async def fake_get_order(oid):
        return order_doc

    async def fake_transition(order_id, to_status, **kwargs):
        order_doc["status"] = to_status
        order_doc["canonicalStatus"] = to_status
        for k, v in (kwargs.get("changes") or {}).items():
            order_doc[k] = v
        return order_doc

    async def fake_find_one(col, query):
        if col == "customer_orders":
            return order_doc
        return None

    async def fake_find_many(col, query):
        if col == "rider_wallet_transactions":
            return wallet_credits
        return []

    class FakeCollection:
        async def update_one(self, flt, upd, **kwargs):
            for k, v in (upd.get("$set") or {}).items():
                order_doc[k] = v

        async def update_many(self, flt, upd, **kwargs):
            return None

    async def fake_credit(rider_id, amount, **kwargs):
        wallet_credits.append({"riderId": rider_id, "amount": amount, **kwargs})

    monkeypatch.setattr("app.services.order_lifecycle.find_order", fake_find_order)
    monkeypatch.setattr("app.services.order_lifecycle.get_order", fake_get_order)
    monkeypatch.setattr("app.services.order_lifecycle.transition", fake_transition)
    monkeypatch.setattr(database, "find_one", fake_find_one)
    monkeypatch.setattr(database, "find_many", fake_find_many)
    monkeypatch.setattr(database, "collection", lambda _name: FakeCollection())
    monkeypatch.setattr("app.db.rider_repositories.rider_wallet_repository.credit", fake_credit)

    from app.services.rider_dispatch import rider_dispatch_engine
    from app.db.partner_repositories import PartnerOrderRepository
    from app.services import order_lifecycle as lifecycle

    # Step 1: Captain drops at partner store -> NOT yet confirmed, NO wallet credit yet
    dropped = await rider_dispatch_engine.rider_drop_at_partner("ord-hg-1", "rdr-hg-1")
    assert dropped["status"] == lifecycle.AT_PARTNER
    assert dropped["partnerHandoverConfirmed"] is False
    assert len(wallet_credits) == 0

    # Step 2: Partner clicks Accept Handover -> immediately enters PROCESSING_STARTED, sets SLA timer, credits pickup fare ONCE
    partner_repo = PartnerOrderRepository()
    confirmed = await partner_repo.receive_laundry("prt-hg-1", "ord-hg-1")
    assert confirmed["partnerHandoverConfirmed"] is True
    assert confirmed.get("canonicalStatus") == lifecycle.PROCESSING_STARTED
    assert confirmed.get("processingStartedAt")
    assert confirmed.get("expectedReadyAt")
    assert len(wallet_credits) == 1
    assert wallet_credits[0]["amount"] == 35.0

    # Step 3: Calling Start Wash afterwards is idempotent and MUST NOT double-credit pickup_fare
    started = await partner_repo.start_processing("prt-hg-1", "ord-hg-1")
    assert started.get("canonicalStatus") == lifecycle.PROCESSING_STARTED
    assert len(wallet_credits) == 1


@pytest.mark.asyncio
async def test_payment_first_gate_blocks_unpaid_delivery_otp(monkeypatch):
    """When require_payment_confirmed=True on an unpaid COD order, verify_delivery_otp rejects until payment settles."""
    from app.services.smart_2ride_engine import smart_2ride_engine

    unpaid_order = {
        "_id": "ord-pf-1",
        "id": "ord-pf-1",
        "code": "QP-PF01",
        "status": "out_for_delivery",
        "dispatchOtpVerified": True,
        "assignedRiderId": "rdr-pf-1",
        "paymentMode": "cod",
        "paymentStatus": "pending",
        "payment": {"mode": "cod", "paid": False},
        "otp": {"delivery": {"code": "6543", "verified": False, "attempts": 0, "maxAttempts": 5}},
        "totals": {"grandTotal": 299.0},
    }

    async def fake_find_order(oid):
        return unpaid_order

    async def fake_find_one(col, query):
        return None

    monkeypatch.setattr("app.services.order_lifecycle.find_order", fake_find_order)
    monkeypatch.setattr(database, "find_one", fake_find_one)

    with pytest.raises(ValueError, match="Payment pending"):
        await smart_2ride_engine.verify_delivery_otp(
            "ord-pf-1", "6543", "rdr-pf-1", require_payment_confirmed=True
        )


@pytest.mark.asyncio
async def test_continuous_ready_emits_dispatch_otp_and_fcm_and_verify_assigns_rider(monkeypatch):
    """Mark Ready creates continuous Ride 2 with dispatchOtp + urgent FCM ring, and Partner OTP assigns Captain & OUT_FOR_DELIVERY."""
    from app.services.smart_2ride_engine import smart_2ride_engine
    from app.services import order_lifecycle as lifecycle

    order_doc = {
        "_id": "ord-rd-1",
        "id": "ord-rd-1",
        "code": "QP-RD01",
        "partnerId": "prt-rd-1",
        "partnerName": "Soron Clean Hub",
        "partnerAddress": "Soron Gate, Kasganj",
        "customerName": "Rohan",
        "customerPhone": "9876543210",
        "address": "Civil Lines, Kasganj",
        "status": lifecycle.READY_FOR_DELIVERY,
        "canonicalStatus": lifecycle.READY_FOR_DELIVERY,
        "assignedRiderId": "rdr-cont-1",
        "originalRiderId": "rdr-cont-1",
        "riderId": "rdr-cont-1",
        "riderDeliveryOptOut": False,
        "roundTripTotalFare": 50.0,
        "pickupLegPayout": 20.0,
        "deliveryLegPayout": 30.0,
        "otp": {
            "dispatch": {"code": "7788", "verified": False, "attempts": 0, "maxAttempts": 5},
            "delivery": {"code": "2211", "verified": False, "attempts": 0, "maxAttempts": 5},
        },
        "totals": {"grandTotal": 299.0},
    }
    rides_store = {}
    broadcasts = []
    fcm_calls = []

    class FakeCollection:
        def __init__(self, name):
            self.name = name

        async def update_one(self, flt, upd, **kwargs):
            sets = upd.get("$set") or {}
            if self.name == "customer_orders":
                for k, v in sets.items():
                    if k == "otp.dispatch":
                        order_doc.setdefault("otp", {})["dispatch"] = v
                    elif k == "otp.delivery":
                        order_doc.setdefault("otp", {})["delivery"] = v
                    else:
                        order_doc[k] = v
            elif self.name == "rides":
                rid = flt.get("_id") or f"ride-dl-{order_doc['_id']}"
                doc = rides_store.setdefault(rid, {"_id": rid})
                doc.update(sets)

    async def fake_find_order(oid):
        return order_doc

    async def fake_find_one(col, query):
        if col == "customer_orders":
            return order_doc
        if col == "rides":
            return next(iter(rides_store.values()), None)
        return None

    async def fake_broadcast(ev, ord_obj, extra_data=None):
        broadcasts.append({"event": ev, "extra": extra_data or {}})

    async def fake_record_event(*args, **kwargs):
        return None

    async def fake_notif(**kwargs):
        return None

    async def fake_send_fcm(user_ids, title="", body="", data=None, role="rider", **kwargs):
        fcm_calls.append({"user_ids": user_ids, "title": title, "data": data or {}})

    monkeypatch.setattr("app.services.order_lifecycle.find_order", fake_find_order)
    monkeypatch.setattr("app.services.order_lifecycle.record_event", fake_record_event)
    monkeypatch.setattr(database, "find_one", fake_find_one)
    monkeypatch.setattr(database, "collection", lambda name: FakeCollection(name))
    monkeypatch.setattr("app.services.smart_2ride_engine.broadcast_order_event", fake_broadcast)
    monkeypatch.setattr("app.services.socket_service.broadcast_order_event", fake_broadcast)
    monkeypatch.setattr("app.db.rider_repositories.rider_notification_repository.create", fake_notif)
    monkeypatch.setattr("app.core.fcm.send_fcm_push", fake_send_fcm)
    monkeypatch.setattr(smart_2ride_engine, "_schedule_delivery_store_sla_timer", lambda *a, **kw: None)

    ride_doc = await smart_2ride_engine.create_ride_2_delivery("ord-rd-1")
    assert ride_doc is not None
    assert ride_doc["status"] == "ACCEPTED"
    assert ride_doc["riderId"] == "rdr-cont-1"

    ready_ev = next(b for b in broadcasts if b["event"] == "order.ready")
    assert "dispatchOtp" not in ready_ev["extra"]
    assert ready_ev["extra"].get("dispatchOtpPending") in (True, "true")
    assert ready_ev["extra"]["assignedRiderId"] == "rdr-cont-1"
    assert ready_ev["extra"]["continuousRide"] is True

    # Allow scheduled FCM asyncio task to run
    import asyncio
    await asyncio.sleep(0.05)
    assert len(fcm_calls) >= 1
    assert fcm_calls[0]["user_ids"] == ["rdr-cont-1"]
    assert fcm_calls[0]["data"]["ring_bell"] == "true"
    assert "dispatchOtp" not in fcm_calls[0]["data"]
    assert fcm_calls[0]["data"].get("dispatchOtpPending") == "true"

    # Partner verifies Dispatch OTP -> rider stays assigned & status flips OUT_FOR_DELIVERY
    verified = await smart_2ride_engine.verify_partner_dispatch_otp("ord-rd-1", "7788", "prt-rd-1")
    assert verified["status"] == lifecycle.OUT_FOR_DELIVERY
    assert verified["dispatchOtpVerified"] is True
    assert order_doc["assignedRiderId"] == "rdr-cont-1"
    assert order_doc["deliveryRiderId"] == "rdr-cont-1"


def test_partner_order_response_preserves_handover_fields():
    """Ensure PartnerOrderResponse never strips custody/handover timestamps needed by Handover UI."""
    from app.api.partner import _order_response

    dto = _order_response({
        "_id": "ord-dto-1",
        "code": "QP-DTO1",
        "status": "at_partner",
        "canonicalStatus": "at_partner",
        "riderHandoverInitiated": True,
        "partnerHandoverConfirmed": False,
        "droppedAtPartnerAt": "2026-12-26T08:00:00Z",
        "droppedAtStoreAt": "2026-12-26T08:00:00Z",
        "receivedAtStoreAt": "2026-12-26T08:05:00Z",
        "estimatedReadyAt": "2026-12-26T10:05:00Z",
        "custody": "partner",
    })
    dumped = dto.model_dump()
    assert dumped["riderHandoverInitiated"] is True
    assert dumped["partnerHandoverConfirmed"] is False
    assert dumped["droppedAtPartnerAt"] == "2026-12-26T08:00:00Z"
    assert dumped["droppedAtStoreAt"] == "2026-12-26T08:00:00Z"
    assert dumped["receivedAtStoreAt"] == "2026-12-26T08:05:00Z"
    assert dumped["estimatedReadyAt"] == "2026-12-26T10:05:00Z"
    assert dumped["custody"] == "partner"


@pytest.mark.asyncio
async def test_partner_status_socket_never_broadcasts_to_other_partners(monkeypatch):
    """Store online/offline socket events must NEVER leak to shared 'partners' room or global sockets."""
    from app.services import socket_service

    emits = []

    async def fake_emit(event, payload, room=None, **kwargs):
        emits.append({"event": event, "room": room, "partnerId": payload.get("partnerId")})

    monkeypatch.setattr(socket_service.sio, "emit", fake_emit)

    await socket_service.broadcast_partner_status("PRT-999", False, is_store_open=False, accepting_orders=False)

    status_emits = [e for e in emits if e["event"] in ("partner.status_changed", "partner.online_status")]
    assert len(status_emits) >= 3
    for em in status_emits:
        assert em["room"] is not None, f"Global broadcast leaked partner status: {em}"
        assert em["room"] != "partners", f"Shared 'partners' room leaked partner status: {em}"
        assert em["room"] in ("admins", "customers", "partner:PRT-999", "partner:999")




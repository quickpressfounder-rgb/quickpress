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

    # Step 2: Partner clicks Accept Handover -> confirms handover, sets SLA timer, credits pickup fare ONCE
    partner_repo = PartnerOrderRepository()
    confirmed = await partner_repo.receive_laundry("prt-hg-1", "ord-hg-1")
    assert confirmed["partnerHandoverConfirmed"] is True
    assert confirmed.get("processingStartedAt")
    assert confirmed.get("expectedReadyAt")
    assert len(wallet_credits) == 1
    assert wallet_credits[0]["amount"] == 35.0

    # Step 3: Partner clicks Start Wash -> MUST NOT double-credit pickup_fare
    await partner_repo.start_processing("prt-hg-1", "ord-hg-1")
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



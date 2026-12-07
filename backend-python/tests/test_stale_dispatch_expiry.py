"""Regression tests ensuring old/abandoned orders expire after 2h instead of ringing endlessly."""
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

import pytest


@pytest.mark.asyncio
async def test_timeline_engine_expires_stale_rider_search_after_2h():
    from app.services.order_timeline_engine import OrderTimelineEngine

    stale_ts = (datetime.now(timezone.utc) - timedelta(days=5)).isoformat().replace("+00:00", "Z")
    stale_order = {
        "_id": "ord-QP-STALE-1",
        "code": "QP-STALE-1",
        "status": "rider_searching",
        "partnerAcceptedAt": stale_ts,
        "riderDispatchStartedAt": stale_ts,
    }

    async def fake_find_many(col, filt=None):
        if col == "customer_orders":
            status_in = (filt or {}).get("status", {}).get("$in", [])
            if "rider_searching" in status_in:
                return [stale_order]
        return []

    rides_col = AsyncMock()
    offers_col = AsyncMock()
    assignments_col = AsyncMock()
    orders_col = AsyncMock()

    def fake_collection(name):
        return {
            "rides": rides_col,
            "rider_offers": offers_col,
            "ride_assignments": assignments_col,
            "customer_orders": orders_col,
        }.get(name, AsyncMock())

    with (
        patch("app.services.order_timeline_engine.database.find_many", side_effect=fake_find_many),
        patch("app.services.order_timeline_engine.database.collection", side_effect=fake_collection),
        patch("app.services.smart_2ride_engine.smart_2ride_engine.dispatch_next_offer", new=AsyncMock()) as mock_dispatch,
    ):
        engine = OrderTimelineEngine()
        await engine.check_and_expire_sla_timeouts()

    mock_dispatch.assert_not_awaited()
    rides_col.update_many.assert_awaited()
    offers_col.update_many.assert_awaited()
    assignments_col.update_many.assert_awaited()
    orders_col.update_one.assert_awaited()


@pytest.mark.asyncio
async def test_partner_2min_sla_expiry_emits_partner_rooms_and_refunds():
    """Orders unaccepted by partner after 120s auto-cancel, refund, and notify partner room variants."""
    from app.services.order_timeline_engine import OrderTimelineEngine

    stale_ts = (datetime.now(timezone.utc) - timedelta(seconds=150)).isoformat().replace("+00:00", "Z")
    placed_order = {
        "_id": "ord-sla-p-1",
        "code": "QP-SLAP-1",
        "status": "placed",
        "userId": "usr-cust-1",
        "partnerId": "PRT-4242",
        "placedAt": stale_ts,
        "createdAt": stale_ts,
        "payment": {"mode": "wallet", "status": "paid", "paid": True},
        "totals": {"grandTotal": 250.0},
    }

    async def fake_find_many(col, filt=None):
        if col == "customer_orders":
            return [placed_order]
        return []

    transitioned = {**placed_order, "status": "cancelled", "autoCancelled": True}

    with (
        patch("app.services.order_timeline_engine.database.find_many", side_effect=fake_find_many),
        patch("app.services.order_timeline_engine.lifecycle.transition", new=AsyncMock(return_value=transitioned)) as mock_trans,
        patch.object(OrderTimelineEngine, "_process_auto_refund", new=AsyncMock()) as mock_refund,
        patch("app.services.order_timeline_engine.broadcast_order_event", new=AsyncMock()) as mock_bcast,
        patch("app.services.order_timeline_engine.sio.emit", new=AsyncMock()) as mock_emit,
    ):
        engine = OrderTimelineEngine()
        res = await engine.check_and_expire_sla_timeouts()

    assert "ord-sla-p-1" in res["expiredPartnerOrders"]
    mock_trans.assert_awaited_once()
    mock_refund.assert_awaited_once()
    mock_bcast.assert_awaited_once()
    emitted_events = [c.args[0] for c in mock_emit.await_args_list]
    assert "partner.order_expired" in emitted_events
    assert "order.expired" in emitted_events


@pytest.mark.asyncio
async def test_dispatch_2h_expiry_cancels_wave_refunds_and_notifies_all():
    """After 2h without a rider, order expires to no_rider_found, halts Zomato waves, refunds, and alerts apps."""
    from app.services.order_timeline_engine import OrderTimelineEngine

    old_ts = (datetime.now(timezone.utc) - timedelta(hours=3)).isoformat().replace("+00:00", "Z")
    stuck_order = {
        "_id": "ord-2h-exp-1",
        "code": "QP-2HEXP",
        "status": "rider_searching",
        "userId": "usr-cust-2",
        "partnerAcceptedAt": old_ts,
        "riderDispatchStartedAt": old_ts,
        "payment": {"mode": "online", "status": "paid"},
        "totals": {"grandTotal": 180.0},
    }

    async def fake_find_many(col, filt=None):
        if col == "customer_orders":
            return [stuck_order]
        if col == "rides":
            return [{"_id": "ride-pk-ord-2h-exp-1", "orderId": "ord-2h-exp-1", "status": "OFFER_SENT"}]
        return []

    fake_col = AsyncMock()
    with (
        patch("app.services.order_timeline_engine.database.find_many", side_effect=fake_find_many),
        patch("app.services.order_timeline_engine.database.collection", return_value=fake_col),
        patch("app.services.zomato_dispatch_engine.zomato_dispatch_engine.cancel_dispatch") as mock_cancel_wave,
        patch.object(OrderTimelineEngine, "_process_auto_refund", new=AsyncMock()) as mock_refund,
        patch("app.services.order_timeline_engine.broadcast_order_event", new=AsyncMock()) as mock_bcast,
        patch("app.services.order_timeline_engine.sio.emit", new=AsyncMock()) as mock_emit,
    ):
        engine = OrderTimelineEngine()
        res = await engine.check_and_expire_sla_timeouts()

    assert "ord-2h-exp-1" in res["expiredRiderOrders"]
    mock_cancel_wave.assert_any_call("ride-pk-ord-2h-exp-1")
    mock_refund.assert_awaited_once()
    mock_bcast.assert_awaited_once()
    assert any(c.args[0] == "order.expired" for c in mock_emit.await_args_list)
    assert any(c.args[0] == "ride.cancelled" for c in mock_emit.await_args_list)


@pytest.mark.asyncio
async def test_get_active_offers_filters_expired_offer_timestamp():
    """Expired individual offer (expiresAt in the past) must NOT be returned or auto-extended."""
    from types import SimpleNamespace
    from app.api.rider import get_active_offers

    past_iso = (datetime.now(timezone.utc) - timedelta(minutes=2)).isoformat()
    rider_user = SimpleNamespace(id="usr-rdr-exp", role="rider")
    rider_profile = {"_id": "cap-exp-1", "riderId": "cap-exp-1", "city": "Kasganj", "isOnline": True, "status": "active"}

    expired_offer = {
        "_id": "off-ride-1-cap-exp-1",
        "offerId": "off-ride-1-cap-exp-1",
        "rideId": "ride-1",
        "orderId": "ord-exp-live-1",
        "riderId": "cap-exp-1",
        "status": "pending",
        "expiresAt": past_iso,
    }
    real_order = {
        "_id": "ord-exp-live-1",
        "status": "rider_searching",
        "address": {"city": "Kasganj"},
    }

    async def fake_find_many(col, filt=None):
        f = filt or {}
        if col == "ride_assignments":
            if f.get("riderId") and f.get("status") == "pending":
                return [expired_offer]
            if f == {"status": "pending"}:
                return [expired_offer]
            return []
        if col == "customer_orders":
            if isinstance(f.get("_id"), dict):
                return [real_order]
            return []
        return []

    with (
        patch("app.api.rider._rider_id", new=AsyncMock(return_value="cap-exp-1")),
        patch("app.api.rider.rider_profile_repository.get", new=AsyncMock(return_value=rider_profile)),
        patch("app.api.rider.database.find_many", side_effect=fake_find_many),
    ):
        offers = await get_active_offers(user=rider_user)
        assert offers == []

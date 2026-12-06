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

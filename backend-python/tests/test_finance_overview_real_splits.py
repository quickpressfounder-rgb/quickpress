"""Regression tests for real per-order financial splits in Admin Orders & Finance Overview."""

from __future__ import annotations

import uuid
import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import create_access_token
from app.db.admin_repositories import _compute_real_order_financials
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus


async def _create_admin_headers() -> dict[str, str]:
    admin = await user_repository.create(
        User(
            id=f"adm-{uuid.uuid4().hex[:8]}",
            firebase_uid=f"uid-{uuid.uuid4().hex[:8]}",
            role=Role.admin,
            phone=f"+9191{uuid.uuid4().int % 100_000_000:08d}",
            email=f"admin-{uuid.uuid4().hex[:6]}@withquickpress.com",
            display_name="Finance Audit Admin",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    token, _ = create_access_token(admin.id, admin.role.value)
    return {"Authorization": f"Bearer {token}"}


def test_quickpress_fleet_225_order_payouts_never_exceed_gmv():
    """#QP1088 repro: 225 GMV (175 items + 35 delivery + 15 fee) must not show 229 payouts."""
    order = {
        "_id": "ord-qp1088",
        "code": "QP1088",
        "status": "delivered",
        "partnerId": "prt-lundary-king",
        "partner": {"id": "prt-lundary-king", "name": "LUNDARY KING"},
        "totals": {
            "itemsTotal": 175.0,
            "delivery": 35.0,
            "handling": 15.0,
            "gst": 0.0,
            "discount": 0.0,
            "grandTotal": 225.0,
        },
        "pricing": {
            "itemsSubtotal": 175.0,
            "deliveryFee": 35.0,
            "platformFee": 15.0,
            "grandTotal": 225.0,
        },
    }
    fin = _compute_real_order_financials(order)

    assert fin["grandTotal"] == 225.0
    assert fin["itemsSubtotal"] == 175.0
    assert fin["usesOwnRiders"] is False
    # 18% commission on 175 items = 31.5, never 41 on total or 184 + 45 = 229
    assert fin["commissionRatePct"] == 18.0
    assert fin["platformCommission"] == pytest.approx(31.5, abs=0.01)
    assert fin["partnerPayout"] + fin["riderPayout"] <= fin["grandTotal"]
    assert fin["riderPayout"] <= 35.0


def test_own_fleet_and_cancelled_order_real_financial_splits():
    own_fleet_order = {
        "_id": "ord-own-1",
        "code": "QP2001",
        "status": "delivered",
        "partnerId": "prt-own-1",
        "usesOwnRiders": False,
        "totals": {
            "itemsTotal": 300.0,
            "delivery": 0.0,
            "handling": 15.0,
            "grandTotal": 315.0,
        },
    }
    partner_doc = {
        "_id": "prt-own-1",
        "usesOwnRiders": True,
        "commissionRate": 15.0,
    }
    own_fin = _compute_real_order_financials(own_fleet_order, partner_doc=partner_doc)
    assert own_fin["usesOwnRiders"] is True
    assert own_fin["riderPayout"] == 0.0
    assert own_fin["commissionRatePct"] == 15.0
    assert own_fin["platformCommission"] == pytest.approx(45.0, abs=0.01)

    cancelled_order = {
        "_id": "ord-cancel-1",
        "code": "QP2002",
        "status": "cancelled",
        "totals": {"itemsTotal": 400.0, "delivery": 35.0, "handling": 15.0, "grandTotal": 450.0},
    }
    cancel_fin = _compute_real_order_financials(cancelled_order)
    assert cancel_fin["partnerPayout"] == 0.0
    assert cancel_fin["riderPayout"] == 0.0
    assert cancel_fin["platformCommission"] == 0.0
    assert cancel_fin["netRevenue"] == 0.0


@pytest.mark.asyncio
async def test_admin_orders_api_merges_real_financials_settlements_and_rides():
    oid = f"ord-api-{uuid.uuid4().hex[:8]}"
    oid_ride = f"ord-ride-{uuid.uuid4().hex[:8]}"
    pid = f"PRT-{uuid.uuid4().hex[:6].upper()}"

    await database.collection("customer_orders").insert_one(
        {
            "_id": oid,
            "code": f"QP{uuid.uuid4().hex[:4].upper()}",
            "status": "delivered",
            "partnerId": pid,
            "partner": {"id": pid, "name": "Metro Collab"},
            "customer": {"name": "Anil Sharma"},
            "city": "Kasganj",
            "totals": {"itemsTotal": 500.0, "delivery": 35.0, "handling": 15.0, "grandTotal": 550.0},
            "payment": {"mode": "upi", "status": "paid"},
            "createdAt": "2026-12-26T10:00:00+00:00",
        }
    )
    # Insert partner keyed only by partnerId (not _id) to verify $or lookup works
    await database.collection("partner_profiles").insert_one(
        {
            "_id": f"doc-{uuid.uuid4().hex[:8]}",
            "partnerId": pid,
            "usesOwnRiders": False,
            "commissionRate": 14.0,
        }
    )
    await database.collection("order_financials").insert_one(
        {
            "_id": f"fin-{oid}",
            "orderId": oid,
            "customerPayable": 550.0,
            "laundryServiceAmount": 500.0,
            "commissionRate": 0.14,
            "quickpressCommission": 70.0,
            "platformFee": 15.0,
            "totalGst": 12.6,
            "customerDeliveryFee": 35.0,
            "deliverySettlement": 40.0,
            "partnerSettlement": 417.4,
            "quickpressNetRevenue": 72.4,
            "gatewayFee": 11.0,
            "deliverySubsidy": 5.0,
        }
    )
    await database.collection("order_settlements").insert_one(
        {
            "_id": f"stl-{oid}",
            "orderId": oid,
            "partnerNetShare": 417.4,
            "riderNetEarnings": 40.0,
            "platformCommission": 70.0,
            "commissionRate": 0.14,
        }
    )

    # Order 2: verifies rides fallback when no explicit rider override exists in settlements/financials
    await database.collection("customer_orders").insert_one(
        {
            "_id": oid_ride,
            "code": f"QP{uuid.uuid4().hex[:4].upper()}",
            "status": "out_for_delivery",
            "partnerId": pid,
            "partner": {"id": pid, "name": "Metro Collab"},
            "customer": {"name": "Rajesh Kumar"},
            "city": "Kasganj",
            "totals": {"itemsTotal": 300.0, "delivery": 35.0, "handling": 15.0, "grandTotal": 350.0},
            "payment": {"mode": "cod", "status": "pending"},
            "createdAt": "2026-12-26T10:05:00+00:00",
        }
    )
    await database.collection("rides").insert_one(
        {
            "_id": f"ride-{oid_ride}",
            "orderId": oid_ride,
            "status": "COMPLETED",
            "riderTotalEarnings": 48.0,
        }
    )

    headers = await _create_admin_headers()
    async with AsyncClient(transport=ASGITransport(app=create_app()), base_url="http://test") as client:
        resp = await client.get("/api/admin/orders", headers=headers)
        assert resp.status_code == 200
        rows = resp.json()

    matched = [r for r in rows if r.get("id") == oid]
    assert len(matched) == 1
    row = matched[0]
    assert "financials" in row
    fin = row["financials"]
    assert fin["commissionRatePct"] == pytest.approx(14.0, abs=0.01)
    assert fin["platformCommission"] == pytest.approx(70.0, abs=0.01)
    assert fin["partnerPayout"] == pytest.approx(417.4, abs=0.01)
    assert fin["riderPayout"] == pytest.approx(40.0, abs=0.01)
    assert fin["netRevenue"] == pytest.approx(72.4, abs=0.01)
    assert fin["deliverySubsidy"] == pytest.approx(5.0, abs=0.01)
    assert fin["gatewayFee"] == pytest.approx(11.0, abs=0.01)

    matched_ride = [r for r in rows if r.get("id") == oid_ride]
    assert len(matched_ride) == 1
    ride_fin = matched_ride[0]["financials"]
    assert ride_fin["commissionRatePct"] == pytest.approx(14.0, abs=0.01)
    assert ride_fin["riderPayout"] == pytest.approx(48.0, abs=0.01)
    assert ride_fin["deliverySubsidy"] == pytest.approx(13.0, abs=0.01)

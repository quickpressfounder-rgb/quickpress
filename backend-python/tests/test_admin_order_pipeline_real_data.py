"""Regression tests for Admin Orders Pipeline & Order 360 real-data integrity."""

from __future__ import annotations

import uuid
import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import create_access_token
from app.db.admin_repositories import ORDER_STATUS_LABEL, to_admin_order_row
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus


async def _make_admin_headers() -> dict[str, str]:
    admin = await user_repository.create(
        User(
            id=f"adm-{uuid.uuid4().hex[:8]}",
            firebase_uid=f"uid-{uuid.uuid4().hex[:8]}",
            role=Role.admin,
            phone=f"+9191{uuid.uuid4().int % 100_000_000:08d}",
            email=f"orders-admin-{uuid.uuid4().hex[:6]}@withquickpress.com",
            display_name="Orders Audit Admin",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    token, _ = create_access_token(admin.id, admin.role.value)
    return {"Authorization": f"Bearer {token}"}


def test_order_status_labels_cover_all_pipeline_stages():
    expected = {
        "pending_partner_acceptance": "Order placed",
        "partner_accepted": "Accepted by store",
        "pickup_rider_assigning": "Assigning pickup captain",
        "pickup_rider_assigned": "Pickup captain assigned",
        "picked_up": "Picked up",
        "store_drop_confirmed": "Store handover confirmed",
        "processing": "In cleaning",
        "ready_for_delivery": "Ready for delivery",
        "delivery_rider_assigning": "Assigning delivery captain",
        "delivery_rider_reassigning": "Reassigning delivery captain",
        "delivery_reassignment_required": "Delivery captain reassignment required",
        "out_for_delivery": "Out for delivery",
        "delivered": "Delivered",
        "cancelled": "Cancelled",
        "refunded": "Refunded",
    }
    for slug, label in expected.items():
        assert ORDER_STATUS_LABEL.get(slug) == label


def test_to_admin_order_row_never_uses_raw_status_as_service():
    doc = {
        "_id": "ord-qp1091-test",
        "code": "QP1091",
        "status": "delivery_rider_reassigning",
        "customerName": "Prempal Singh",
        "partnerId": "prt-156115",
        "partner": {"id": "prt-156115", "name": "LUNDARY KING", "city": "Kasganj"},
        "items": [{"name": "Shirt hai", "serviceName": "Wash & Iron", "qty": 17, "price": 29}],
        "totals": {
            "itemsTotal": 493.0,
            "delivery": 0.0,
            "handling": 15.0,
            "gst": 3.0,
            "discount": 0.0,
            "grandTotal": 511.0,
        },
        "payment": {"mode": "cod", "status": "pending"},
        "bagTag": "QP-BAG-1091",
    }
    row = to_admin_order_row(doc)
    assert row["service"] == "Wash & Iron"
    assert row["service"] != "delivery_rider_reassigning"
    assert row["status"] == "delivery_rider_reassigning"
    assert row["statusLabel"] == "Reassigning delivery captain"
    assert row["amount"] == 511.0
    assert row["bagTag"] == "QP-BAG-1091"
    assert row["financials"]["itemsSubtotal"] == 493.0
    assert row["financials"]["deliveryFee"] == 0.0
    assert row["financials"]["platformFee"] == 15.0
    assert row["financials"]["gstAmount"] == 3.0
    assert row["financials"]["isRealizedRevenue"] is False


@pytest.mark.asyncio
async def test_admin_get_order_360_returns_real_financials_and_otps():
    headers = await _make_admin_headers()
    oid = f"ord-{uuid.uuid4().hex[:8]}"
    await database.insert(
        "customer_orders",
        {
            "_id": oid,
            "code": f"QP{oid[-4:].upper()}",
            "status": "delivery_rider_reassigning",
            "customerName": "Prempal Singh",
            "customerPhone": "+919999000011",
            "partnerId": "prt-156115",
            "partner": {"id": "prt-156115", "name": "LUNDARY KING", "city": "Kasganj"},
            "rider": {"id": "rdr-1", "name": "Rahul Kumar"},
            "items": [{"name": "Shirt hai", "serviceName": "Steam Press", "qty": 17, "price": 29}],
            "totals": {
                "itemsTotal": 493.0,
                "delivery": 0.0,
                "handling": 15.0,
                "gst": 3.0,
                "discount": 0.0,
                "grandTotal": 511.0,
            },
            "financialSnapshot": {
                "itemsSubtotal": 493.0,
                "deliveryFee": 0.0,
                "platformFee": 15.0,
                "totalGst": 3.0,
                "grandTotal": 511.0,
                "commissionRate": 0.18,
                "commission": 88.74,
                "commissionGst": 15.97,
                "partnerAmount": 388.29,
                "riderAmount": 35.0,
            },
            "otp": {"pickup": {"code": "2970"}, "dispatch": {"code": "5524"}},
            "reassignment": {
                "requested": True,
                "originalRiderId": "rdr-1",
                "pickupLegPayout": 25.0,
                "deliveryLegPayout": 30.0,
                "dispatchOtp": "5524",
            },
            "payment": {"mode": "cod", "status": "pending"},
            "bagTag": "QP-BAG-1091",
            "createdAt": "2026-12-26T13:33:00Z",
        },
    )

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get(f"/api/admin/orders/{oid}", headers=headers)
        assert resp.status_code == 200
        body = resp.json()
        assert body["serviceLabel"] == "Steam Press"
        assert body["pickupOtp"] == "2970"
        assert body["dispatchOtp"] == "5524"
        assert body["bagTag"] == "QP-BAG-1091"
        assert body["financials"]["itemsSubtotal"] == 493.0
        assert body["financials"]["deliveryFee"] == 0.0
        assert body["financials"]["platformFee"] == 15.0
        assert body["financials"]["gstAmount"] == 3.0
        assert body["financials"]["partnerPayout"] == pytest.approx(388.29, abs=0.01)
        # Never construct synthetic 70% settlement when settlement doc does not exist
        assert body["settlement"] is None
        assert body["rider1"]["payout"] == 25.0


@pytest.mark.asyncio
async def test_dashboard_pipeline_11_stages_mutually_exclusive():
    from app.db.admin_repositories import admin_dashboard_repository, classify_order_stage

    headers = await _make_admin_headers()
    base_date = "2026-12-26T10:00:00Z"
    sample_statuses = [
        ("pending_partner_acceptance", 1),
        ("partner_accepted", 2),
        ("pickup_rider_assigning", 3),
        ("picked_up", 4),
        ("processing", 5),
        ("ready_for_delivery", 6),
        ("delivery_rider_assigning", 7),
        ("out_for_delivery", 8),
        ("delivered", 9),
        ("cancelled", 10),
        ("refunded", 11),
    ]
    for status_slug, expected_stage in sample_statuses:
        oid = f"ord-pipe-{expected_stage}-{uuid.uuid4().hex[:6]}"
        doc = {
            "_id": oid,
            "code": f"QP{expected_stage:02d}",
            "status": status_slug,
            "customerName": "Test User",
            "partner": {"id": "prt-t1", "name": "Test Hub", "city": "Kasganj"},
            "city": "Kasganj",
            "totals": {"grandTotal": 300.0},
            "payment": {"mode": "online", "status": "refunded" if expected_stage == 11 else "paid"},
            "createdAt": base_date,
        }
        assert classify_order_stage(doc) == expected_stage
        await database.insert("customer_orders", doc)

    summary = await admin_dashboard_repository.summary(date_filter="all", city="Kasganj")
    pipeline = summary["pipeline"]
    assert len(pipeline) == 11
    assert [p["stageId"] for p in pipeline] == list(range(1, 12))
    assert sum(p["count"] for p in pipeline) == summary["periodOrders"]

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/api/admin/dashboard?date=all&city=Kasganj", headers=headers)
        assert resp.status_code == 200
        body = resp.json()
        assert len(body["pipeline"]) == 11
        assert sum(p["count"] for p in body["pipeline"]) == body["periodOrders"]


@pytest.mark.asyncio
async def test_latest_orders_sorted_by_created_at_ignoring_null_and_bulk_updated_at():
    headers = await _make_admin_headers()

    await database.insert("customer_orders", {
        "_id": "ord-old-null",
        "code": "QP-614766",
        "status": "delivered",
        "customerName": "Himanshu Pal",
        "city": "Kasganj",
        "partner": {"id": "prt-t1", "name": "Star White Laundry", "city": "Kasganj"},
        "totals": {"grandTotal": 0.0},
        "createdAt": "2026-11-25T10:00:00Z",
        # updatedAt intentionally omitted (NULLS FIRST trap in raw SQL JSONB DESC sort)
    })
    await database.insert("customer_orders", {
        "_id": "ord-old-bumped",
        "code": "QP1055",
        "status": "cancelled",
        "customerName": "Himanshu Pal",
        "city": "Kasganj",
        "partner": {"id": "prt-t1", "name": "LUNDARY KING", "city": "Kasganj"},
        "totals": {"grandTotal": 507.0},
        "createdAt": "2026-12-10T10:00:00Z",
        "updatedAt": "2026-12-27T09:00:00Z",
    })
    await database.insert("customer_orders", {
        "_id": "ord-test-cust",
        "code": "QP-8BD3",
        "status": "cancelled",
        "customerName": "Test Customer",
        "city": "Kasganj",
        "totals": {"grandTotal": 100.0},
        "createdAt": "2026-12-27T11:00:00Z",
    })
    await database.insert("customer_orders", {
        "_id": "ord-newest-1",
        "code": "QP1090",
        "status": "cancelled",
        "customerName": "Prempal Singh",
        "city": "Aligarh",
        "partner": {"id": "prt-t2", "name": "QuickPress Express", "city": "Aligarh"},
        "totals": {"grandTotal": 255.0},
        "createdAt": "2026-12-26T18:00:00Z",
    })
    await database.insert("customer_orders", {
        "_id": "ord-newest-2",
        "code": "QP1091",
        "status": "delivered",
        "customerName": "Prempal Singh",
        "city": "Kasganj",
        "partner": {"id": "prt-t1", "name": "LUNDARY KING", "city": "Kasganj"},
        "totals": {"grandTotal": 511.0},
        "createdAt": "2026-12-26T19:00:00Z",
    })

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r_all = await client.get("/api/admin/dashboard/latest-orders", headers=headers)
        assert r_all.status_code == 200
        rows_all = r_all.json()
        codes_all = [r["code"] for r in rows_all]
        assert "QP-8BD3" not in codes_all
        assert "QP-614766" not in codes_all
        assert "QP1055" not in codes_all
        assert codes_all[0] == "QP1091"
        assert codes_all[1] == "QP1090"

        r_wide = await client.get("/api/admin/dashboard/latest-orders?limit=25", headers=headers)
        assert r_wide.status_code == 200
        codes_wide = [r["code"] for r in r_wide.json()]
        assert codes_wide.index("QP1091") == 0
        assert codes_wide.index("QP1090") == 1
        assert codes_wide.index("QP1090") < codes_wide.index("QP1055")
        assert codes_wide.index("QP1055") < codes_wide.index("QP-614766")

        r_kg = await client.get("/api/admin/dashboard/latest-orders?city=Kasganj", headers=headers)
        assert r_kg.status_code == 200
        rows_kg = r_kg.json()
        assert all(r["city"] == "Kasganj" for r in rows_kg)
        assert rows_kg[0]["code"] == "QP1091"



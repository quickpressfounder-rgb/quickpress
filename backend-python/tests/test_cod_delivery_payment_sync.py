"""Regression tests for COD payment synchronization on Delivered transitions & reconciliation."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus
from app.services.rider_dispatch import rider_dispatch_engine


async def _make_admin_headers() -> dict[str, str]:
    admin = await user_repository.create(
        User(
            id=f"adm-{uuid.uuid4().hex[:8]}",
            firebase_uid=f"uid-{uuid.uuid4().hex[:8]}",
            role=Role.admin,
            phone=f"+9191{uuid.uuid4().int % 100_000_000:08d}",
            email=f"cod-sync-admin-{uuid.uuid4().hex[:6]}@withquickpress.com",
            display_name="COD Audit Admin",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    token, _ = create_access_token(admin.id, admin.role.value)
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_admin_delivered_cod_marks_paid_and_prevents_null_payment():
    headers = await _make_admin_headers()
    now_iso = datetime.now(timezone.utc).isoformat()

    await database.insert_one("partner_profiles", {
        "_id": "prt-cod-1",
        "businessName": "Kasganj Store",
        "city": "Kasganj",
        "usesOwnRiders": False,
    })
    await database.insert_one("rider_profiles", {
        "_id": "RDR-COD-1",
        "fullName": "Captain Test",
        "city": "Kasganj",
        "floatingCash": 0.0,
        "cashInHand": 0.0,
    })

    # Order 1: Admin marks Delivered -> defaults COD payment to paid & syncs rider float + order_financials
    await database.insert_one("customer_orders", {
        "_id": "ord-cod-auto-1",
        "code": "QPCOD1",
        "status": "out_for_delivery",
        "createdAt": now_iso,
        "partnerId": "prt-cod-1",
        "partner": {"id": "prt-cod-1", "name": "Kasganj Store", "city": "Kasganj"},
        "riderId": "RDR-COD-1",
        "rider": {"id": "RDR-COD-1", "name": "Captain Test"},
        "paymentMode": None,
        "paymentStatus": None,
        "payment": {"mode": "cod", "paid": False},
        "totals": {"itemsTotal": 400.0, "delivery": 0.0, "handling": 15.0, "gst": 2.7, "grandTotal": 487.7},
    })
    await database.insert_one("order_financials", {
        "_id": "ord-cod-auto-1",
        "orderId": "ord-cod-auto-1",
        "partnerId": "prt-cod-1",
        "customerId": "cust-1",
        "customerPayable": 487.7,
        "partnerSettlement": 316.17,
        "quickpressCommission": 110.45,
        "commissionGst": 19.88,
        "tdsAmount": 23.5,
        "platformFee": 15.0,
        "platformFeeGst": 2.7,
        "serviceGst": 2.7,
        "totalGst": 2.7,
        "paymentStatus": "PAYMENT_PENDING",
        "usesOwnRiders": False,
    })

    # Order 2: Admin explicitly marks Delivered with markPaymentPaid=False (stays unpaid), then reconciles later
    await database.insert_one("customer_orders", {
        "_id": "ord-cod-later-2",
        "code": "QPCOD2",
        "status": "out_for_delivery",
        "createdAt": now_iso,
        "partnerId": "prt-cod-1",
        "partner": {"id": "prt-cod-1", "name": "Kasganj Store", "city": "Kasganj"},
        "riderId": "RDR-COD-1",
        "rider": {"id": "RDR-COD-1", "name": "Captain Test"},
        "paymentMode": "cod",
        "paymentStatus": None,
        "payment": {"mode": "cod", "paid": False},
        "totals": {"itemsTotal": 200.0, "grandTotal": 215.0},
    })
    await database.insert_one("order_financials", {
        "_id": "ord-cod-later-2",
        "orderId": "ord-cod-later-2",
        "partnerId": "prt-cod-1",
        "customerId": "cust-2",
        "customerPayable": 215.0,
        "partnerSettlement": 150.0,
        "quickpressCommission": 45.0,
        "platformFee": 15.0,
        "paymentStatus": "PAYMENT_PENDING",
        "usesOwnRiders": False,
    })

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r1 = await client.post(
            "/api/admin/orders/ord-cod-auto-1/status",
            headers=headers,
            json={"status": "delivered", "reason": "Updated to delivered by admin"},
        )
        assert r1.status_code == 200
        body1 = r1.json()
        assert body1["paymentStatus"] == "paid"
        assert body1["paymentReceived"] is True
        assert body1["paymentMode"] == "cash"

        ord1 = await database.find_one("customer_orders", {"_id": "ord-cod-auto-1"})
        assert ord1 is not None
        assert ord1["paymentStatus"] == "paid"
        assert ord1["payment"]["paid"] is True
        assert ord1["payment"]["status"] == "paid"
        assert ord1["cashCollectedByRider"] is True

        fin1 = await database.find_one("order_financials", {"_id": "ord-cod-auto-1"})
        assert fin1 is not None
        assert fin1["paymentStatus"] == "PAID"

        rider_after_1 = await database.find_one("rider_profiles", {"_id": "RDR-COD-1"})
        assert rider_after_1 is not None
        assert round(float(rider_after_1["floatingCash"]), 2) == 487.7

        # Explicit unpaid Delivered keeps paymentStatus pending until reconciled
        r2 = await client.post(
            "/api/admin/orders/ord-cod-later-2/status",
            headers=headers,
            json={"status": "delivered", "markPaymentPaid": False},
        )
        assert r2.status_code == 200
        ord2_unpaid = await database.find_one("customer_orders", {"_id": "ord-cod-later-2"})
        assert ord2_unpaid["payment"]["paid"] is False

        # Reconcile later via /mark-payment-paid twice -> credits float strictly once
        r2_paid = await client.post(
            "/api/admin/orders/QPCOD2/mark-payment-paid",
            headers=headers,
            json={"paymentMethod": "cash", "collectedBy": "rider", "reason": "Cash confirmed"},
        )
        assert r2_paid.status_code == 200
        assert r2_paid.json()["paymentReceived"] is True
        assert r2_paid.json()["paymentStatus"] == "paid"

        r2_repeat = await client.post(
            "/api/admin/orders/ord-cod-later-2/mark-payment-paid",
            headers=headers,
            json={"paymentMethod": "cash", "collectedBy": "rider"},
        )
        assert r2_repeat.status_code == 200

        rider_after_2 = await database.find_one("rider_profiles", {"_id": "RDR-COD-1"})
        assert round(float(rider_after_2["floatingCash"]), 2) == round(487.7 + 215.0, 2)


@pytest.mark.asyncio
async def test_rider_dispatch_verify_delivery_otp_syncs_cod_paid_and_financials():
    now_iso = datetime.now(timezone.utc).isoformat()
    await database.insert_one("rider_profiles", {
        "_id": "RDR-OTP-1",
        "fullName": "Captain OTP",
        "city": "Kasganj",
        "floatingCash": 0.0,
        "cashInHand": 0.0,
    })
    await database.insert_one("customer_orders", {
        "_id": "ord-otp-cod-1",
        "code": "QPOTPCOD",
        "status": "out_for_delivery",
        "createdAt": now_iso,
        "partnerId": "prt-1",
        "partner": {"id": "prt-1", "name": "Test Store", "city": "Kasganj"},
        "riderId": "RDR-OTP-1",
        "rider": {"id": "RDR-OTP-1", "name": "Captain OTP"},
        "paymentMode": "cod",
        "paymentStatus": "pending",
        "payment": {"mode": "cod", "paid": False},
        "otp": {"delivery": {"code": "4321", "verified": False, "attempts": 0}},
        "totals": {"itemsTotal": 300.0, "grandTotal": 315.0},
    })
    await database.insert_one("order_financials", {
        "_id": "ord-otp-cod-1",
        "orderId": "ord-otp-cod-1",
        "partnerId": "prt-1",
        "customerId": "cust-otp-1",
        "customerPayable": 315.0,
        "partnerSettlement": 225.0,
        "quickpressCommission": 75.0,
        "platformFee": 15.0,
        "paymentStatus": "PAYMENT_PENDING",
        "usesOwnRiders": False,
    })

    completed = await rider_dispatch_engine.verify_delivery_otp("ord-otp-cod-1", "RDR-OTP-1", "4321")
    assert completed["paymentStatus"] == "paid"
    assert completed["payment"]["paid"] is True
    assert completed["payment"]["status"] == "paid"
    assert completed["paymentMode"] == "cash"
    assert completed["cashCollectedByRider"] is True

    fin = await database.find_one("order_financials", {"_id": "ord-otp-cod-1"})
    assert fin["paymentStatus"] == "PAID"
    rdr = await database.find_one("rider_profiles", {"_id": "RDR-OTP-1"})
    assert round(float(rdr["floatingCash"]), 2) == 315.0


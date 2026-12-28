"""Verification tests for integer-paise zero-sum reconciliation, Area/PIN filters, and Tax split."""

from __future__ import annotations

from datetime import datetime, timezone
import uuid

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus
from app.services.finance_precision import build_zero_sum_order_breakdown, to_paise


def test_integer_paise_zero_sum_proof_precision() -> None:
    # Unregistered partner, odd paisa math, coupon split + delivery subsidy
    res_unreg = build_zero_sum_order_breakdown(
        items_subtotal=333.33,
        delivery_fee=25.00,
        platform_fee=15.00,
        laundry_gst=16.67,
        delivery_gst=4.50,
        platform_fee_gst=2.70,
        coupon_discount=50.00,
        member_discount=0.0,
        instant_discount=0.0,
        grand_total=347.20,
        platform_commission=60.00,
        commission_gst=10.80,
        tcs_deduction=1.67,
        tds_deduction=3.33,
        partner_payout=237.53,  # 333.33 - 60 - 10.80 - 1.67 - 3.33 - 20(partner coupon)
        partner_coupon_burn=20.00,
        partner_delivery_subsidy=0.0,
        own_fleet_delivery_payout=0.0,
        is_gst_registered_partner=False,
        is_own_fleet=False,
        rider_payout=40.00,
        gateway_fee=6.94,
        is_realized=True,
    )
    assert res_unreg["isBalanced"] is True
    assert res_unreg["reconciliationVariance"] == 0.0
    assert res_unreg["partnerPassThroughGst"] == 0.0
    assert res_unreg["quickpressServiceGst"] == 16.67
    assert to_paise(res_unreg["quickpressTaxHeld"]) == to_paise(16.67 + 4.50 + 2.70 + 10.80 + 1.67 + 3.33)
    assert res_unreg["snapshotVariance"] == 0.0

    # GST-registered partner receives laundry_gst pass-through into partner payout
    res_reg = build_zero_sum_order_breakdown(
        items_subtotal=500.00,
        delivery_fee=0.00,
        platform_fee=15.00,
        laundry_gst=25.00,
        delivery_gst=0.00,
        platform_fee_gst=2.70,
        coupon_discount=0.00,
        member_discount=0.00,
        instant_discount=0.00,
        grand_total=542.70,
        platform_commission=90.00,
        commission_gst=16.20,
        tcs_deduction=2.50,
        tds_deduction=5.00,
        partner_payout=411.30,  # 500 + 25 - 90 - 16.20 - 2.50 - 5.00
        partner_coupon_burn=0.00,
        partner_delivery_subsidy=0.00,
        own_fleet_delivery_payout=0.00,
        is_gst_registered_partner=True,
        is_own_fleet=False,
        rider_payout=35.00,
        gateway_fee=0.00,
        is_realized=True,
    )
    assert res_reg["isBalanced"] is True
    assert res_reg["reconciliationVariance"] == 0.0
    assert res_reg["partnerPassThroughGst"] == 25.00
    assert res_reg["quickpressServiceGst"] == 0.0
    assert to_paise(res_reg["quickpressTaxHeld"]) == to_paise(2.70 + 16.20 + 2.50 + 5.00)
    assert res_reg["snapshotVariance"] == 0.0


@pytest.mark.asyncio
async def test_finance_v2_area_pincode_filters_and_tax_separation() -> None:
    for col in (
        "users",
        "admin_staff",
        "customer_orders",
        "order_financials",
        "order_settlements",
        "partner_profiles",
        "stores",
        "rider_profiles",
        "financial_expenses",
        "gst_challan_payments",
    ):
        await database.delete_many(col, {})

    uid = uuid.uuid4().hex[:8]
    admin = await user_repository.create(
        User(
            id=f"fin-admin-{uid}",
            firebase_uid=f"fb-{uid}",
            role=Role.super_admin,
            phone="+919900112233",
            email=f"fin-{uid}@withquickpress.com",
            display_name="Super Finance",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    token, _ = create_access_token(admin.id, admin.role.value)
    headers = {"Authorization": f"Bearer {token}"}

    now = datetime.now(timezone.utc).isoformat()
    # Two partners: Unregistered in Soron Gate (207123) and GST-Registered in Civil Lines (207124)
    await database.insert_one(
        "partner_profiles",
        {
            "_id": "prt-soron",
            "id": "prt-soron",
            "businessName": "Soron Wash Hub",
            "city": "Kasganj",
            "area": "Soron Gate",
            "pincode": "207123",
            "gstRegistrationType": "unregistered",
        },
    )
    await database.insert_one(
        "partner_profiles",
        {
            "_id": "prt-civil",
            "id": "prt-civil",
            "businessName": "Civil Lines Cleaners",
            "city": "Kasganj",
            "area": "Civil Lines",
            "pincode": "207124",
            "gstRegistrationType": "regular",
            "gstin": "09AAACC1234F1Z2",
        },
    )

    # Order 1: Soron Gate (207123), Unregistered store, paid online
    await database.insert_one(
        "customer_orders",
        {
            "_id": "ord-soron-1",
            "id": "ord-soron-1",
            "code": "QP2001",
            "status": "delivered",
            "paymentMode": "online",
            "paymentStatus": "paid",
            "createdAt": now,
            "partnerId": "prt-soron",
            "partner": {"id": "prt-soron", "name": "Soron Wash Hub", "city": "Kasganj", "area": "Soron Gate", "pincode": "207123"},
            "address": {"city": "Kasganj", "area": "Soron Gate", "pincode": "207123"},
            "deliveryRider": {"id": "rdr-1", "name": "Ramesh Captain"},
            "financialSnapshot": {
                "grandTotal": 229.70,
                "itemsSubtotal": 200.0,
                "deliveryFee": 10.0,
                "platformFee": 15.0,
                "laundryGst": 0.0,
                "platformFeeGst": 2.70,
                "deliveryGst": 2.0,
                "totalGst": 4.70,
                "commission": 36.0,
                "commissionGst": 6.48,
                "tcsDeduction": 1.0,
                "tdsDeduction": 2.0,
                "partnerAmount": 154.52,
                "riderAmount": 30.0,
                "deliverySubsidy": 20.0,
                "gatewayFee": 4.0,
            },
        },
    )

    # Order 2: Civil Lines (207124), GST-Registered store, paid COD
    await database.insert_one(
        "customer_orders",
        {
            "_id": "ord-civil-2",
            "id": "ord-civil-2",
            "code": "QP2002",
            "status": "delivered",
            "paymentMode": "cod",
            "paymentStatus": "paid",
            "createdAt": now,
            "partnerId": "prt-civil",
            "partner": {"id": "prt-civil", "name": "Civil Lines Cleaners", "city": "Kasganj", "area": "Civil Lines", "pincode": "207124"},
            "address": {"city": "Kasganj", "area": "Civil Lines", "pincode": "207124"},
            "deliveryRider": {"id": "rdr-2", "name": "Suresh Captain"},
            "financialSnapshot": {
                "grandTotal": 542.70,
                "itemsSubtotal": 500.0,
                "deliveryFee": 0.0,
                "platformFee": 15.0,
                "laundryGst": 25.0,
                "platformFeeGst": 2.70,
                "deliveryGst": 0.0,
                "totalGst": 27.70,
                "commission": 90.0,
                "commissionGst": 16.20,
                "tcsDeduction": 2.50,
                "tdsDeduction": 5.00,
                "partnerAmount": 411.30,
                "riderAmount": 35.0,
                "deliverySubsidy": 35.0,
                "gatewayFee": 0.0,
            },
        },
    )

    # Log OPEX Expense with ITC
    await database.insert_one(
        "financial_expenses",
        {
            "_id": "exp-1",
            "title": "Printer Thermal Rolls",
            "category": "OPERATIONS",
            "baseAmount": 100.0,
            "taxAmount": 18.0,
            "totalAmount": 118.0,
            "itcEligible": True,
            "city": "Kasganj",
            "date": now[:10],
        },
    )

    app = create_app()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Full overview across Kasganj
        res_all = await client.get("/api/finance-v2/overview", headers=headers)
        assert res_all.status_code == 200
        body = res_all.json()
        assert body["orderAuditSummary"]["balancedOrdersCount"] == 2
        assert body["orderAuditSummary"]["unbalancedOrdersCount"] == 0
        assert body["orderAuditSummary"]["totalVariance"] == 0.0
        assert "Soron Gate" in body["availableAreas"]
        assert "207124" in body["availablePincodes"]
        assert len(body["areaWise"]) == 2
        # Partner Pass-Through GST (25.0) separated cleanly from QuickPress tax liability
        assert body["kpis"]["tax"]["partnerPassThroughGst"] == 25.0
        assert body["kpis"]["tax"]["expenseItc"] == 18.0

        # 2. Area filter (Soron Gate only) & Pincode filter (207124 only)
        res_soron = await client.get("/api/finance-v2/order-audit?area=Soron%20Gate", headers=headers)
        assert res_soron.status_code == 200
        assert res_soron.json()["totalRows"] == 1
        assert res_soron.json()["rows"][0]["orderCode"] == "QP2001"
        assert res_soron.json()["rows"][0]["isBalanced"] is True

        res_pin = await client.get("/api/finance-v2/order-audit?pincode=207124", headers=headers)
        assert res_pin.status_code == 200
        assert res_pin.json()["totalRows"] == 1
        assert res_pin.json()["rows"][0]["orderCode"] == "QP2002"
        assert res_pin.json()["rows"][0]["partnerPassThroughGst"] == 25.0
        assert res_pin.json()["rows"][0]["reconciliationVariance"] == 0.0

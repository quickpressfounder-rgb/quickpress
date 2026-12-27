"""Tests for Delivery Kits Command Center, Weekly EMI Recovery, Status Transitions & Live Rate Sync."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import uuid

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus
from app.services.delivery_kits_analytics_service import (
    DELIVERY_KITS_KPI_META,
    build_delivery_kits_command_dataset,
    get_delivery_kits_kpi_drilldown,
)
from app.services.unified_finance_service import unified_finance_service

IST = timezone(timedelta(hours=5, minutes=30))


async def _admin_headers() -> dict[str, str]:
    admin = await user_repository.create(
        User(
            id=f"kit-adm-{uuid.uuid4().hex[:8]}",
            firebase_uid=f"uid-{uuid.uuid4().hex[:8]}",
            role=Role.admin,
            phone=f"+9194{uuid.uuid4().int % 100_000_000:08d}",
            email=f"kit-admin-{uuid.uuid4().hex[:6]}@withquickpress.com",
            display_name="Kit Ops Admin",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    token, _ = create_access_token(admin.id, admin.role.value)
    return {"Authorization": f"Bearer {token}"}


async def _clear_kit_collections():
    for col in (
        "rider_delivery_kits",
        "rider_kit_pending_orders",
        "rider_profiles",
        "rider_wallets",
        "rider_wallet_transactions",
        "financial_rules",
        "financial_audit_logs",
        "admin_audit_logs",
        "users",
    ):
        await database.delete_many(col, {})
    unified_finance_service._rules_cache = None
    unified_finance_service._cache_time = 0.0


async def _seed_kits():
    await _clear_kit_collections()
    now_ist = datetime.now(IST)
    monday_ist = (now_ist - timedelta(days=now_ist.weekday())).replace(hour=10, minute=0, second=0, microsecond=0)
    # 7 days prior so Week 1 installment falls on Monday of THIS IST week!
    last_week_iso = (monday_ist - timedelta(days=7)).isoformat()
    today_iso = now_ist.isoformat()

    await database.insert_one("rider_profiles", {
        "_id": "RDR-EMI-01",
        "riderId": "RDR-EMI-01",
        "fullName": "Vikram EMI",
        "phone": "9811111111",
        "city": "Kasganj",
    })
    await database.insert_one("rider_profiles", {
        "_id": "RDR-FULL-02",
        "riderId": "RDR-FULL-02",
        "fullName": "Suresh Full",
        "phone": "9822222222",
        "city": "Etah",
    })
    await database.insert_one("rider_wallets", {
        "_id": "RDR-EMI-01",
        "riderId": "RDR-EMI-01",
        "balance": 1000.0,
    })

    # 1. EMI Kit Order placed 7 days before Monday -> Week 1 installment due THIS IST week
    await database.insert_one("rider_delivery_kits", {
        "_id": "kit-ord-emi-1",
        "id": "kit-ord-emi-1",
        "riderId": "RDR-EMI-01",
        "riderName": "Vikram EMI",
        "riderPhone": "9811111111",
        "city": "Kasganj",
        "kitId": "kit_standard",
        "kitName": "Standard Captain Starter Kit",
        "tshirtSize": "L",
        "deliveryPreference": "home_delivery",
        "shippingAddress": {
            "receiverName": "Vikram EMI",
            "receiverPhone": "9811111111",
            "addressLine": "Near Bus Stand, Kasganj",
            "city": "Kasganj",
            "state": "Uttar Pradesh",
            "pincode": "207123",
        },
        "pricing": {
            "totalKitPrice": 1200.0,
            "paymentType": "PART_PAYMENT",
            "amountPaid": 300.0,
            "remainingBalance": 900.0,
            "upfrontPaid": 300.0,
            "installmentWeeklyDeduction": 300.0,
            "installmentWeeks": 3,
            "installmentsRecovered": 0.0,
            "fullySettled": False,
        },
        "payment": {"status": "PARTIALLY_PAID", "paidAt": last_week_iso},
        "fulfillment": {"status": "PENDING_DISPATCH", "courierName": "", "trackingNumber": ""},
        "createdAt": last_week_iso,
    })

    # 2. Full Payment Kit Order
    await database.insert_one("rider_delivery_kits", {
        "_id": "kit-ord-full-2",
        "id": "kit-ord-full-2",
        "riderId": "RDR-FULL-02",
        "riderName": "Suresh Full",
        "riderPhone": "9822222222",
        "city": "Etah",
        "kitId": "kit_standard",
        "kitName": "Standard Captain Starter Kit",
        "tshirtSize": "XL",
        "deliveryPreference": "hub_pickup",
        "pricing": {
            "totalKitPrice": 999.0,
            "paymentType": "FULL_PAYMENT",
            "amountPaid": 999.0,
            "remainingBalance": 0.0,
            "upfrontPaid": 999.0,
            "installmentWeeklyDeduction": 0.0,
            "installmentWeeks": 0,
            "installmentsRecovered": 0.0,
            "fullySettled": True,
        },
        "payment": {"status": "PAID", "paidAt": today_iso},
        "fulfillment": {"status": "DELIVERED", "courierName": "Direct Hub", "trackingNumber": "HUB-01"},
        "createdAt": today_iso,
    })


@pytest.mark.asyncio
async def test_delivery_kits_emi_full_split_weekly_due_and_all_kpis():
    await _seed_kits()
    cmd = await build_delivery_kits_command_dataset()
    sm = cmd["summary"]

    assert sm["totalOrders"] == 2
    assert sm["emiOrdersCount"] == 1
    assert sm["fullPaymentOrdersCount"] == 1
    assert sm["totalKitAmount"] == 2199.0
    assert sm["totalReceived"] == 1299.0
    assert sm["totalReceivable"] == 900.0
    assert sm["weeklyEmiDueThisWeek"] == 300.0
    assert sm["weeklyEmiRunRate"] == 300.0

    for k in DELIVERY_KITS_KPI_META:
        drill = await get_delivery_kits_kpi_drilldown(k)
        assert drill["ok"] is True
        assert drill["kpiKey"] == k

    # Filter paymentType=PART_PAYMENT + city=Kasganj
    filtered = await build_delivery_kits_command_dataset(payment_type="PART_PAYMENT", city="Kasganj")
    assert len(filtered["items"]) == 1
    assert "Near Bus Stand" in filtered["items"][0]["formattedAddress"]


@pytest.mark.asyncio
async def test_delivery_kits_status_payment_whatsapp_and_live_pricing_sync(monkeypatch):
    from app.core.whatsapp_service import whatsapp_service

    sent_wa: list[dict] = []

    async def _fake_send_admin_message(**kwargs):
        sent_wa.append(kwargs)
        return True, "wamid.test_001", None

    monkeypatch.setattr(whatsapp_service, "send_admin_message", _fake_send_admin_message)

    await _seed_kits()
    headers = await _admin_headers()
    app = create_app()

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Update status PENDING_DISPATCH -> PACKED -> DISPATCHED
        res_st = await client.patch(
            "/api/admin/delivery-kits/kit-ord-emi-1/status",
            headers=headers,
            json={"status": "PACKED", "notes": "Box packed with XL rain jacket"},
        )
        assert res_st.status_code == 200
        assert res_st.json()["kitOrder"]["fulfillment"]["status"] == "PACKED"

        res_st2 = await client.patch(
            "/api/admin/delivery-kits/kit-ord-emi-1/status",
            headers=headers,
            json={"status": "DISPATCHED", "courierName": "DTDC Express", "trackingNumber": "DTDC-9988"},
        )
        assert res_st2.status_code == 200
        assert res_st2.json()["kitOrder"]["fulfillment"]["trackingNumber"] == "DTDC-9988"

        # 2. Collect Week 1 EMI (₹300) via wallet_deduction -> Receivable drops ₹900 -> ₹600 & weekly due becomes ₹0
        res_pay = await client.post(
            "/api/admin/delivery-kits/kit-ord-emi-1/record-payment",
            headers=headers,
            json={"amount": 300.0, "mode": "wallet_deduction", "note": "Week 1 EMI", "sendWhatsapp": True},
        )
        assert res_pay.status_code == 200
        assert res_pay.json()["kitOrder"]["pricing"]["amountPaid"] == 600.0
        assert res_pay.json()["kitOrder"]["pricing"]["remainingBalance"] == 600.0

        cmd_after = await build_delivery_kits_command_dataset()
        assert cmd_after["summary"]["totalReceived"] == 1599.0
        assert cmd_after["summary"]["totalReceivable"] == 600.0
        assert cmd_after["summary"]["weeklyEmiDueThisWeek"] == 0.0

        # 3. Send manual WhatsApp message
        res_wa = await client.post(
            "/api/admin/delivery-kits/kit-ord-emi-1/send-whatsapp",
            headers=headers,
            json={"message": "Reminder: Aapka delivery kit DTDC-9988 track karein."},
        )
        assert res_wa.status_code == 200
        assert res_wa.json()["ok"] is True
        assert len(sent_wa) == 2  # receipt + manual reminder

        # 4. Update Delivery Kit Rates in Admin -> verify Rider /config reflects new rates immediately!
        res_rate = await client.put(
            "/api/admin/delivery-kits/pricing",
            headers=headers,
            json={
                "enabled": True,
                "mandatoryForOnboarding": True,
                "items": ["2x T-Shirts", "1x Insulated Bag", "1x Raincoat"],
                "standardKit": {
                    "id": "kit_standard",
                    "name": "Standard Captain Kit Updated",
                    "totalPrice": 1099.0,
                    "allowPartPayment": True,
                    "partPaymentTotalPrice": 1300.0,
                    "partPaymentUpfront": 400.0,
                    "deductionWeekly": 300.0,
                    "deductionWeeks": 3,
                    "active": True,
                },
                "proKit": {
                    "id": "kit_pro",
                    "name": "Pro Captain Kit Updated",
                    "totalPrice": 1599.0,
                    "allowPartPayment": True,
                    "partPaymentTotalPrice": 1900.0,
                    "partPaymentUpfront": 500.0,
                    "deductionWeekly": 350.0,
                    "deductionWeeks": 4,
                    "active": True,
                },
            },
        )
        assert res_rate.status_code == 200

        res_rider_cfg = await client.get("/api/rider/delivery-kit/config")
        assert res_rider_cfg.status_code == 200
        cfg = res_rider_cfg.json()
        assert cfg["standardKit"]["totalPrice"] == 1099.0
        assert cfg["standardKit"]["partPaymentUpfront"] == 400.0
        assert cfg["proKit"]["totalPrice"] == 1599.0
        assert len(cfg["items"]) == 3

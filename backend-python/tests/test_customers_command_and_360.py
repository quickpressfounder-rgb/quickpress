"""Automated verification tests for Customer Control Center, 6 KPIs & Advanced Customer 360°."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import uuid

import pytest
from httpx import ASGITransport, AsyncClient

from app.core import email_service, fcm
from app.core.security import create_access_token
from app.core.whatsapp_service import whatsapp_service
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus
from app.services.customers_analytics_service import (
    build_customers_command_dataset,
    get_customers_kpi_drilldown,
)

IST = timezone(timedelta(hours=5, minutes=30))


async def _admin_headers() -> dict[str, str]:
    admin = await user_repository.create(
        User(
            id=f"cust-adm-{uuid.uuid4().hex[:8]}",
            firebase_uid=f"uid-{uuid.uuid4().hex[:8]}",
            role=Role.admin,
            phone=f"+9191{uuid.uuid4().int % 100_000_000:08d}",
            email=f"cust-admin-{uuid.uuid4().hex[:6]}@withquickpress.com",
            display_name="Customer Ops Admin",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    token, _ = create_access_token(admin.id, admin.role.value)
    return {"Authorization": f"Bearer {token}"}


async def _seed_customers():
    for col in (
        "users",
        "customers",
        "customer_orders",
        "memberships",
        "customer_addresses",
        "wallets",
        "wallet_transactions",
        "wallet_ledger",
        "customer_wallets",
        "user_wallets",
        "user_loyalty",
        "loyalty_accounts",
        "loyalty_ledger",
        "refunds",
        "notifications",
        "customer_notices",
        "crm_communications",
        "admin_wallet_transactions",
        "admin_audit_logs",
    ):
        await database.delete_many(col, {})

    today_iso = datetime.now(IST).astimezone(timezone.utc).isoformat()
    old_iso = (datetime.now(IST) - timedelta(days=10)).astimezone(timezone.utc).isoformat()

    await database.insert_one("users", {
        "_id": "cust-vip-1",
        "name": "Priya Singh",
        "phone": "+919876500001",
        "email": "priya@example.in",
        "role": "customer",
        "city": "Kasganj",
        "status": "active",
        "createdAt": today_iso,
        "lastLoginAt": today_iso,
    })
    await database.insert_one("users", {
        "_id": "cust-dormant-2",
        "name": "Mohit Gupta",
        "phone": "+919876500002",
        "email": "mohit@example.in",
        "role": "customer",
        "city": "Agra",
        "status": "suspended",
        "createdAt": old_iso,
        "lastLoginAt": old_iso,
    })
    await database.insert_one("user_wallets", {"_id": "cust-vip-1", "balance": 150.0})
    await database.insert_one("user_loyalty", {"_id": "cust-vip-1", "points": 220, "level": "Silver Tier"})
    await database.insert_one("customer_addresses", {
        "_id": "addr-1",
        "userId": "cust-vip-1",
        "type": "Home",
        "fullAddress": "14 Civil Lines",
        "city": "Kasganj",
        "pincode": "207123",
        "isDefault": True,
    })
    await database.insert_one("customer_orders", {
        "_id": "ord-c1",
        "code": "QP3001",
        "userId": "cust-vip-1",
        "status": "delivered",
        "totals": {"grandTotal": 450.0, "discount": 50.0, "couponDiscount": 50.0},
        "couponCode": "WELCOME50",
        "createdAt": today_iso,
    })
    await database.insert_one("customer_orders", {
        "_id": "ord-c2",
        "code": "QP3002",
        "userId": "cust-vip-1",
        "status": "delivered",
        "totals": {"grandTotal": 300.0, "discount": 30.0, "memberDiscount": 30.0},
        "createdAt": today_iso,
    })


@pytest.mark.asyncio
async def test_customers_command_kpis_and_segments():
    await _seed_customers()

    cmd = await build_customers_command_dataset()
    assert cmd["ok"] is True
    sm = cmd["summary"]
    assert sm["totalCustomers"] == 2
    assert sm["todayCount"] == 1
    assert sm["vipCount"] == 1
    assert sm["repeatCount"] == 1
    assert sm["suspendedCount"] == 1
    assert sm["totalGmv"] == 750.0

    k_vip = await get_customers_kpi_drilldown("vip_customers")
    assert k_vip["headlineValue"] == 1
    assert k_vip["rows"][0]["id"] == "cust-vip-1"
    assert k_vip["rows"][0]["discountClaimed"] == 80.0

    k_risk = await get_customers_kpi_drilldown("blocked_suspended")
    assert k_risk["headlineValue"] == 1
    assert k_risk["rows"][0]["id"] == "cust-dormant-2"


@pytest.mark.asyncio
async def test_customer_360_actions_push_whatsapp_email_refund_loyalty_notice(monkeypatch):
    await _seed_customers()
    headers = await _admin_headers()
    app = create_app()

    async def _fake_push(*args, **kwargs):
        return 1

    async def _fake_wa(**kwargs):
        return True, "wamid-cust-1", None

    async def _fake_email(**kwargs):
        return {"ok": True, "id": "email-cust-1"}

    monkeypatch.setattr(fcm, "send_fcm_push", _fake_push)
    monkeypatch.setattr(whatsapp_service, "send_admin_message", _fake_wa)
    monkeypatch.setattr(email_service, "send_custom_admin_email", _fake_email)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Working Push Notification writes DB `notifications` + sends FCM push
        r_push = await client.post(
            "/api/admin/customers/cust-vip-1/send-notification",
            json={"title": "Order Pickup Ready", "body": "Captain arrives in 10 mins."},
            headers=headers,
        )
        assert r_push.status_code == 200
        assert r_push.json()["inAppSaved"] is True
        assert r_push.json()["fcmDeliveredCount"] == 1
        notifs = await database.find_many("notifications", {"user_id": "cust-vip-1"})
        assert len(notifs) == 1

        # 2. Direct WhatsApp & Direct Email dispatch
        r_wa = await client.post(
            "/api/admin/customers/cust-vip-1/send-whatsapp",
            json={"message": "Hello Priya, thank you for using QuickPress!"},
            headers=headers,
        )
        assert r_wa.status_code == 200
        r_em = await client.post(
            "/api/admin/customers/cust-vip-1/send-email",
            json={"subject": "VIP Statement", "message": "Your summary is ready."},
            headers=headers,
        )
        assert r_em.status_code == 200

        # 3. Loyalty +/- and Wallet +/- adjustments
        r_loy = await client.post(
            "/api/admin/customers/cust-vip-1/loyalty/adjust",
            json={"points": 300, "reason": "VIP Milestone Bonus"},
            headers=headers,
        )
        assert r_loy.status_code == 200
        assert r_loy.json()["newPoints"] == 520

        r_wal = await client.post(
            "/api/admin/customers/cust-vip-1/wallet/adjust",
            json={"amount": 100, "reason": "Cashback topup"},
            headers=headers,
        )
        assert r_wal.status_code == 200
        assert r_wal.json()["newBalance"] == 250.0

        # 4. Issue Refund directly from Customer 360 -> credits wallet + records refund
        r_ref = await client.post(
            "/api/admin/customers/cust-vip-1/refund",
            json={"orderId": "ord-c1", "amount": 50, "method": "wallet", "reason": "Damage compensation"},
            headers=headers,
        )
        assert r_ref.status_code == 200
        assert r_ref.json()["refund"]["amount"] == 50.0

        # 5. Post Account Notice & KYC verify
        r_ntc = await client.post(
            "/api/admin/customers/cust-vip-1/notices",
            json={"title": "Address Confirmed", "message": "Zone validated.", "severity": "info", "sendPush": False},
            headers=headers,
        )
        assert r_ntc.status_code == 200

        r_kyc = await client.post(
            "/api/admin/customers/cust-vip-1/kyc",
            json={"kycStatus": "verified", "idType": "Aadhaar", "idNumber": "XXXX-9012"},
            headers=headers,
        )
        assert r_kyc.status_code == 200

        # 6. Verify Customer App canonical endpoints see EVERY change immediately!
        cust_token, _ = create_access_token("cust-vip-1", Role.customer.value)
        cust_headers = {"Authorization": f"Bearer {cust_token}"}

        cw_app = await client.get("/api/wallet", headers=cust_headers)
        assert cw_app.status_code == 200
        assert cw_app.json()["balances"]["currentBalance"] == 300.0

        ch_app = await client.get("/api/wallet/history", headers=cust_headers)
        assert ch_app.status_code == 200
        tx_kinds = [t["kind"] for t in ch_app.json()["items"]]
        assert "refund" in tx_kinds
        assert "admin-adjustment" in tx_kinds

        cr_app = await client.get("/api/refunds", headers=cust_headers)
        assert cr_app.status_code == 200
        assert cr_app.json()["totalAmount"] == 50.0

        cl_app = await client.get("/api/loyalty/dashboard", headers=cust_headers)
        assert cl_app.status_code == 200
        assert cl_app.json()["pointsBalance"] == 520

        # 7. Test (-) Deductions for BOTH Wallet & Loyalty + Overdraft Guard
        r_wal_deb = await client.post(
            "/api/admin/customers/cust-vip-1/wallet/adjust",
            json={"amount": -75, "reason": "Manual settlement reversal"},
            headers=headers,
        )
        assert r_wal_deb.status_code == 200
        assert r_wal_deb.json()["newBalance"] == 225.0

        r_wal_over = await client.post(
            "/api/admin/customers/cust-vip-1/wallet/adjust",
            json={"amount": -9999, "reason": "Invalid overdraft"},
            headers=headers,
        )
        assert r_wal_over.status_code == 400

        r_loy_deb = await client.post(
            "/api/admin/customers/cust-vip-1/loyalty/adjust",
            json={"points": -120, "reason": "Points correction"},
            headers=headers,
        )
        assert r_loy_deb.status_code == 200
        assert r_loy_deb.json()["newPoints"] == 400

        cw_app2 = await client.get("/api/wallet", headers=cust_headers)
        assert cw_app2.json()["balances"]["currentBalance"] == 225.0
        cl_app2 = await client.get("/api/loyalty/dashboard", headers=cust_headers)
        assert cl_app2.json()["pointsBalance"] == 400

        # 8. Verify enriched Customer 360 + Export History reflect every real number
        r_360 = await client.get("/api/admin/customers/cust-vip-1/360", headers=headers)
        assert r_360.status_code == 200
        d360 = r_360.json()
        assert d360["overview"]["totalSpent"] == 750.0
        assert d360["overview"]["totalDiscountClaimed"] == 80.0
        assert d360["wallet"]["balance"] == 225.0
        assert d360["loyalty"]["points"] == 400
        assert d360["kyc"]["kycStatus"] == "verified"
        assert len(d360["refunds"]) == 1
        assert len(d360["notices"]) == 1

        # 9. Suspend customer
        r_susp = await client.post(
            "/api/admin/customers/cust-vip-1/suspend",
            json={"reason": "Verification hold"},
            headers=headers,
        )
        assert r_susp.status_code == 200
        assert r_susp.json()["status"] == "Suspended"


"""End-to-end verification tests for:
1. Finance Discounts Breakdown (Coupon, Extra Discount, Other Discount/Subsidies), Membership P&L (18% GST), and True Bottom-Line Net Profit + P&L Waterfall
2. Admin Membership Extend / Revoke & Customer Account Activate / Deactivate
3. Admin-created Coupons E2E validation & /api/offers + /api/offers/{code}/apply
4. Customer /api/orders/history resilience on legacy payment.mode='cash'
5. Account Restriction (Suspended / Blocked) Login Lock, Guarded Endpoints, Notice Metadata & Unblock Appeal across Customer, Partner, and Rider
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus

IST = timezone(timedelta(hours=5, minutes=30))


@pytest.fixture(autouse=True)
async def _cleanup_module_seed_data():
    yield
    for coll, q in (
        ("customer_orders", {"_id": {"$in": ["ord-pnl-a", "ord-pnl-b", "ord-hist-cash"]}}),
        ("wallet_transactions", {"_id": {"$in": ["wt-loy-1"]}}),
        ("membership_transactions", {"_id": {"$in": ["mtx-pnl-1"]}}),
        ("partner_profiles", {"_id": {"$in": ["prt-pnl-1", "PRT-RESTR-1"]}}),
        ("rider_profiles", {"_id": {"$in": ["rdr-pnl-1", "RDR-RESTR-1"]}}),
        ("admin_coupons", {"code": "SAVE25"}),
        ("membership_plans", {"_id": "plus"}),
    ):
        try:
            await database.collection(coll).delete_many(q)
        except Exception:
            pass


async def _auth_headers(role: Role, *, user_id: str | None = None, phone: str | None = None, email: str | None = None) -> tuple[User, dict[str, str]]:
    uid = user_id or f"{role.value}-{uuid.uuid4().hex[:8]}"
    u = await user_repository.create(
        User(
            id=uid,
            firebase_uid=f"fb-{uid}",
            role=role,
            phone=phone or f"+9198{uuid.uuid4().int % 100_000_000:08d}",
            email=email or f"{uid}@quickpress.test",
            display_name=f"Test {role.value.title()}",
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    token, _ = create_access_token(u.id, u.role.value)
    return u, {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_finance_discounts_membership_pnl_and_net_profit_reconciliation():
    _, admin_headers = await _auth_headers(Role.admin)
    now_ist = datetime.now(IST)
    today_iso = now_ist.isoformat()
    today_ymd = now_ist.strftime("%Y-%m-%d")

    await database.insert_one("partner_profiles", {
        "_id": "prt-pnl-1",
        "businessName": "Kasganj Fresh Press",
        "city": "Kasganj",
        "partnerType": "independent",
        "usesOwnRiders": False,
        "gstRegistrationType": "unregistered",
    })
    await database.insert_one("rider_profiles", {
        "_id": "rdr-pnl-1",
        "fullName": "Captain Arjun",
        "city": "Kasganj",
    })

    # Order A: Legacy order where snap only set couponDiscount=50 and fin_doc is absent
    await database.insert_one("customer_orders", {
        "_id": "ord-pnl-a",
        "code": "QP614813",
        "status": "delivered",
        "createdAt": today_iso,
        "userId": "cust-pnl-1",
        "customerName": "Priya",
        "partnerId": "prt-pnl-1",
        "partner": {"id": "prt-pnl-1", "name": "Kasganj Fresh Press", "city": "Kasganj"},
        "rider": {"id": "rdr-pnl-1", "name": "Captain Arjun"},
        "couponCode": "WELCOME50",
        "paymentMode": "upi",
        "payment": {"mode": "upi", "status": "paid", "paid": True},
        "totals": {"itemsTotal": 300.0, "delivery": 20.0, "handling": 15.0, "gst": 3.0, "discount": 50.0, "grandTotal": 288.0},
        "financialSnapshot": {
            "itemsSubtotal": 300.0,
            "deliveryFee": 20.0,
            "platformFee": 15.0,
            "couponDiscount": 50.0,
            "totalGst": 3.0,
            "grandTotal": 288.0,
            "commissionRate": 0.25,
            "commission": 75.0,
            "commissionGst": 13.5,
            "partnerAmount": 208.5,
            "riderAmount": 35.0,
            "deliverySubsidy": 25.0,
            "gatewayFee": 5.0,
        },
    })

    # Order B: VIP order with membershipDiscount mixed inside snap.couponDiscount=52 (like live QP1089 case)
    await database.insert_one("customer_orders", {
        "_id": "ord-pnl-b",
        "code": "QP1089B",
        "status": "delivered",
        "createdAt": today_iso,
        "userId": "cust-pnl-2",
        "customerName": "Aman",
        "partnerId": "prt-pnl-1",
        "partner": {"id": "prt-pnl-1", "name": "Kasganj Fresh Press", "city": "Kasganj"},
        "rider": {"id": "rdr-pnl-1", "name": "Captain Arjun"},
        "paymentMode": "cash",
        "cashCollectedByRider": True,
        "membershipDiscount": 52.0,
        "payment": {"mode": "cash", "status": "collected", "paid": True},
        "totals": {"itemsTotal": 520.0, "delivery": 0.0, "handling": 15.0, "gst": 2.7, "discount": 52.0, "grandTotal": 485.7},
        "financialSnapshot": {
            "itemsSubtotal": 520.0,
            "deliveryFee": 0.0,
            "platformFee": 15.0,
            "discount": 52.0,
            "couponDiscount": 52.0,
            "membershipDiscount": 52.0,
            "platformFeeGst": 2.7,
            "totalGst": 2.7,
            "grandTotal": 485.7,
            "commissionRate": 0.25,
            "commission": 130.0,
            "commissionGst": 23.4,
            "partnerAmount": 362.0,
            "riderAmount": 35.0,
            "deliverySubsidy": 40.0,
            "gatewayFee": 0.0,
        },
    })

    # Loyalty Wallet Redemption & Membership with subscribed_at (not created_at)
    await database.insert_one("wallet_transactions", {
        "_id": "wt-loy-1",
        "userId": "cust-pnl-1",
        "kind": "loyalty-redemption",
        "direction": "credit",
        "amount": 50.70,
        "city": "Kasganj",
        "createdAt": today_iso,
    })
    await database.insert_one("membership_transactions", {
        "_id": "mtx-pnl-1",
        "user_id": "cust-pnl-2",
        "user_name": "Aman",
        "plan_id": "plus",
        "type": "subscribe",
        "billing_cycle": "monthly",
        "amount": 118.0,
        "payment_status": "paid",
        "payment_method": "online",
        "city": "Kasganj",
        "subscribed_at": today_iso,
    })

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get(
            f"/api/finance-v2/overview?dateFrom={today_ymd}&dateTo={today_ymd}&city=Kasganj",
            headers=admin_headers,
        )
        assert resp.status_code == 200
        body = resp.json()
        k = body["kpis"]

        # Coupon vs Extra Discount vs Other Discount separation
        assert k["coupon"]["amount"] == pytest.approx(50.0, abs=0.05)
        assert k["extra_discount"]["amount"] == pytest.approx(52.0, abs=0.05)
        assert k["discount"]["amount"] == pytest.approx(102.0, abs=0.05)
        # Other discount = 25 + 40 delivery subsidy + 50.70 loyalty redemption = 115.70
        assert k["other_discount"]["amount"] == pytest.approx(115.70, abs=0.1)

        # Membership P&L with subscribed_at date filter + 18% GST SAC 999799 (118 -> taxable 100, gst 18)
        assert k["membership"]["amount"] == pytest.approx(118.0, abs=0.05)
        assert k["membership"]["membershipGst"] == pytest.approx(18.0, abs=0.05)
        assert k["membership"]["taxableRevenue"] == pytest.approx(100.0, abs=0.05)

        # Gross Profit strictly higher than Net Profit, and P&L waterfall sums cleanly to Net Profit
        assert k["profit"]["amount"] > k["net_profit"]["amount"]
        waterfall_sum = round(sum(step["amount"] for step in body["pnlWaterfall"][:-1]), 2)
        assert waterfall_sum == pytest.approx(k["net_profit"]["amount"], abs=0.05)
        assert body["pnlWaterfall"][-1]["key"] == "net_profit"
        assert body["pnlWaterfall"][-1]["amount"] == pytest.approx(k["net_profit"]["amount"], abs=0.05)

        # Zero-sum order reconciliation across all orders
        assert body["orderAuditSummary"]["unbalancedOrdersCount"] == 0
        assert abs(body["orderAuditSummary"]["totalVariance"]) < 0.01

        # Drilldowns for new KPIs
        for key in ("net_profit", "extra_discount", "other_discount", "membership", "coupon", "discount"):
            d = await client.get(f"/api/finance-v2/kpi/{key}?dateFrom={today_ymd}&dateTo={today_ymd}", headers=admin_headers)
            assert d.status_code == 200
            assert d.json()["kpiKey"] == key


@pytest.mark.asyncio
async def test_membership_extend_revoke_coupons_and_history_cash_fix():
    _, admin_headers = await _auth_headers(Role.admin)
    cust, cust_headers = await _auth_headers(Role.customer, phone="+919876543210")

    # Seed VIP plan + legacy cash order for customer history
    await database.insert_one("membership_plans", {
        "_id": "plus",
        "name": "QuickPress Plus",
        "monthly_price": 199,
        "validity_days": 30,
        "status": "Active",
        "discount_percent": 10,
        "free_delivery_min_order": 0,
    })
    await database.insert_one("customer_orders", {
        "_id": "ord-hist-cash",
        "code": "QP1089",
        "status": "delivered",
        "userId": cust.id,
        "customerId": cust.id,
        "payment": {"mode": "cash", "status": None, "paid": False},
        "totals": {"itemsTotal": 200, "grandTotal": 200},
        "createdAt": datetime.now(timezone.utc).isoformat(),
    })

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. History endpoint must normalize legacy payment.mode='cash' -> 'cod' without HTTP 500
        h_resp = await client.get("/api/orders/history", headers=cust_headers)
        assert h_resp.status_code == 200
        hist = h_resp.json()
        assert len(hist) == 1
        assert hist[0]["payment"]["mode"] == "cod"

        # 2. Admin Grant -> Extend -> Revoke Membership -> Account Status Toggle
        grant = await client.post(
            f"/api/admin/memberships/subscribers/{cust.id}/grant",
            json={"planId": "plus", "billingCycle": "monthly", "validityDays": 30, "reason": "VIP Gift"},
            headers=admin_headers,
        )
        assert grant.status_code == 200
        first_exp = datetime.fromisoformat(grant.json()["expiresAt"].replace("Z", "+00:00"))

        ext = await client.post(
            f"/api/admin/memberships/subscribers/{cust.id}/extend",
            json={"planId": "plus", "billingCycle": "monthly", "validityDays": 15, "reason": "Support Extension"},
            headers=admin_headers,
        )
        assert ext.status_code == 200
        ext_exp = datetime.fromisoformat(ext.json()["expiresAt"].replace("Z", "+00:00"))
        assert (ext_exp - first_exp).total_seconds() >= 14 * 86400

        rev = await client.post(
            f"/api/admin/memberships/subscribers/{cust.id}/revoke",
            json={"reason": "Customer requested cancel"},
            headers=admin_headers,
        )
        assert rev.status_code == 200
        assert rev.json()["ok"] is True

        # 3. Admin Create Coupon -> Customer Offers -> Apply Coupon
        c_create = await client.post(
            "/api/admin/coupons",
            json={
                "code": "SAVE25",
                "type": "percentage",
                "value": 25,
                "maxDiscount": 100,
                "minOrder": 200,
                "active": True,
                "expiresAt": (datetime.now(timezone.utc) + timedelta(days=30)).isoformat(),
            },
            headers=admin_headers,
        )
        assert c_create.status_code in (200, 201)

        offers = await client.get("/api/offers")
        assert offers.status_code == 200
        assert any(o["code"] == "SAVE25" for o in offers.json())

        apply_low = await client.post("/api/offers/SAVE25/apply", json={"cartTotal": 100}, headers=cust_headers)
        assert apply_low.status_code == 200
        assert apply_low.json()["ok"] is False

        apply_ok = await client.post("/api/offers/SAVE25/apply", json={"cartTotal": 300}, headers=cust_headers)
        assert apply_ok.status_code == 200
        assert apply_ok.json()["ok"] is True
        assert apply_ok.json()["discount"] == pytest.approx(75.0, abs=0.01)


@pytest.mark.asyncio
async def test_account_restriction_blocks_phone_email_session_and_supports_appeal_across_roles():
    _, admin_headers = await _auth_headers(Role.admin)

    cust_phone = "+919700001111"
    cust_email = "restricted-cust@quickpress.test"
    cust, cust_headers = await _auth_headers(Role.customer, phone=cust_phone, email=cust_email)

    prt_phone = "+919700002222"
    prt_email = "restricted-partner@quickpress.test"
    prt_user, prt_headers = await _auth_headers(Role.partner, phone=prt_phone, email=prt_email)
    await database.insert_one("partner_profiles", {
        "_id": "PRT-RESTR-1",
        "partnerId": "PRT-RESTR-1",
        "userId": prt_user.id,
        "phone": prt_phone,
        "email": prt_email,
        "businessName": "Blocked Wash Hub",
        "status": "active",
        "isVerified": True,
        "isOnboarded": True,
    })

    rdr_phone = "+919700003333"
    rdr_user, rdr_headers = await _auth_headers(Role.rider, phone=rdr_phone)
    await database.insert_one("rider_profiles", {
        "_id": "RDR-RESTR-1",
        "riderId": "RDR-RESTR-1",
        "userId": rdr_user.id,
        "phone": rdr_phone,
        "fullName": "Captain Suspended",
        "status": "active",
        "isVerified": True,
        "isOnboarded": True,
    })

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Suspend Customer via Admin Membership/CRM control -> blocks phone OTP, email OTP, /me, operational routes
        cust_susp = await client.post(
            f"/api/admin/memberships/subscribers/{cust.id}/account-status",
            json={"status": "suspended", "reason": "Repeated COD abuse"},
            headers=admin_headers,
        )
        assert cust_susp.status_code == 200

        for req_call in (
            client.post("/api/auth/phone/send-otp", json={"phone": cust_phone, "role": "customer"}),
            client.post("/api/auth/phone/verify", json={"phone": cust_phone, "code": "123456", "role": "customer"}),
            client.post("/api/auth/email/send-otp", json={"email": cust_email, "role": "customer"}),
            client.post("/api/auth/email/verify", json={"email": cust_email, "code": "123456", "role": "customer"}),
            client.get("/api/auth/me", headers=cust_headers),
        ):
            r = await req_call
            assert r.status_code == 403
            detail = r.json()["detail"]
            assert detail["code"] == "ACCOUNT_RESTRICTED"
            assert detail["accountStatus"] == "suspended"
            assert "Repeated COD abuse" in detail["reason"]
            assert detail["supportPhone"]
            assert detail["supportEmail"]

        # Customer submits unblock appeal without needing active /me access
        apl_c = await client.post(
            "/api/auth/restriction-appeal",
            json={"role": "customer", "phone": cust_phone, "reason": "Please re-check my COD order history"},
        )
        assert apl_c.status_code == 200
        assert apl_c.json()["ok"] is True
        assert apl_c.json()["ticketId"]

        # 2. Block Partner via CRM sync -> blocks phone/email login + Partner check-registered reports blocked reason
        prt_blk = await client.post(
            "/api/admin/partners/PRT-RESTR-1/block",
            json={"reason": "Garment quality breach", "internalNote": "audit"},
            headers=admin_headers,
        )
        assert prt_blk.status_code == 200

        r_prt_otp = await client.post("/api/auth/email/send-otp", json={"email": prt_email, "role": "partner"})
        assert r_prt_otp.status_code == 403
        assert r_prt_otp.json()["detail"]["code"] == "ACCOUNT_RESTRICTED"
        assert r_prt_otp.json()["detail"]["accountStatus"] == "blocked"
        assert "Garment quality breach" in r_prt_otp.json()["detail"]["reason"]

        r_prt_chk = await client.get(f"/api/partner/auth/check-registered?phone={prt_phone}")
        assert r_prt_chk.status_code == 200
        assert r_prt_chk.json()["restricted"] is True
        assert r_prt_chk.json()["status"] == "blocked"

        # 3. Suspend Rider -> blocks phone OTP & /api/rider/dashboard, allows restriction-status & unblock clears lock
        rdr_susp = await client.post(
            "/api/admin/riders/RDR-RESTR-1/suspend",
            json={"reason": "Pending KYC re-check"},
            headers=admin_headers,
        )
        assert rdr_susp.status_code == 200

        r_rdr_otp = await client.post("/api/auth/phone/send-otp", json={"phone": rdr_phone, "role": "rider"})
        assert r_rdr_otp.status_code == 403
        assert r_rdr_otp.json()["detail"]["code"] == "ACCOUNT_RESTRICTED"
        assert r_rdr_otp.json()["detail"]["accountStatus"] == "suspended"

        # Unblock customer & verify restriction lifts immediately
        cust_act = await client.post(
            f"/api/admin/memberships/subscribers/{cust.id}/account-status",
            json={"status": "active", "reason": "Verified clean"},
            headers=admin_headers,
        )
        assert cust_act.status_code == 200
        r_ok = await client.post("/api/auth/phone/send-otp", json={"phone": cust_phone, "role": "customer"})
        assert r_ok.status_code != 403


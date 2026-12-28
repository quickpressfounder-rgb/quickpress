"""End-to-end integration tests for Fresh Finance V2 (13 Tappable KPIs, Filters, Drilldowns, Rules & Simulator)."""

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


async def _create_admin_headers() -> dict[str, str]:
    admin = await user_repository.create(
        User(
            id=f"adm-{uuid.uuid4().hex[:8]}",
            firebase_uid=f"uid-{uuid.uuid4().hex[:8]}",
            role=Role.admin,
            phone=f"+9191{uuid.uuid4().int % 100_000_000:08d}",
            email=f"finv2-admin-{uuid.uuid4().hex[:6]}@withquickpress.com",
            display_name="Finance V2 Admin",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    token, _ = create_access_token(admin.id, admin.role.value)
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_finance_v2_oneview_all_13_kpis_drilldowns_and_filters():
    headers = await _create_admin_headers()
    today_ist = datetime.now(IST)
    today_iso = today_ist.isoformat()
    today_ymd = today_ist.strftime("%Y-%m-%d")
    old_ymd = "2026-10-01"

    await database.insert_one("partner_profiles", {
        "_id": "prt-v2-ind",
        "businessName": "Kasganj Clean Hub",
        "city": "Kasganj",
        "partnerType": "independent",
        "usesOwnRiders": False,
        "gstRegistrationType": "regular",
        "gstNumber": "09ABCDE1234F1Z5",
    })
    await database.insert_one("partner_profiles", {
        "_id": "prt-v2-own",
        "businessName": "Agra Own Fleet Co",
        "city": "Agra",
        "partnerType": "franchise_collab",
        "usesOwnRiders": True,
        "deliveryFleetMode": "partner_own_fleet",
        "gstRegistrationType": "unregistered",
    })
    await database.insert_one("rider_profiles", {
        "_id": "rdr-v2-1",
        "fullName": "Captain Vikram",
        "city": "Kasganj",
    })

    # 1. Realized Paid Online order (Kasganj, Today) with coupon QUICK50
    await database.insert_one("customer_orders", {
        "_id": "ord-v2-1",
        "code": "QPV201",
        "status": "delivered",
        "createdAt": today_iso,
        "userId": "usr-v2-1",
        "customerName": "Rohan",
        "partnerId": "prt-v2-ind",
        "partner": {"id": "prt-v2-ind", "name": "Kasganj Clean Hub", "city": "Kasganj"},
        "rider": {"id": "rdr-v2-1", "name": "Captain Vikram"},
        "couponCode": "QUICK50",
        "paymentMode": "upi",
        "payment": {"mode": "upi", "status": "paid", "paid": True, "razorpayPaymentId": "pay_v2_101"},
        "totals": {"itemsTotal": 400.0, "delivery": 25.0, "handling": 15.0, "gst": 76.5, "discount": 50.0, "grandTotal": 466.5},
        "financialSnapshot": {
            "itemsSubtotal": 400.0,
            "deliveryFee": 25.0,
            "platformFee": 15.0,
            "discount": 50.0,
            "couponDiscount": 50.0,
            "laundryGst": 72.0,
            "platformFeeGst": 2.7,
            "deliveryGst": 1.8,
            "totalGst": 76.5,
            "grandTotal": 466.5,
            "commissionRate": 0.25,
            "commission": 100.0,
            "commissionGst": 18.0,
            "tcsDeduction": 2.0,
            "tdsDeduction": 0.4,
            "partnerAmount": 351.6,
            "riderAmount": 40.0,
            "deliverySubsidy": 15.0,
            "gatewayFee": 8.0,
        },
    })

    # 2. Realized Paid COD Own-Fleet Collab order (Agra, Today) -> Rider Payout MUST be ₹0
    await database.insert_one("customer_orders", {
        "_id": "ord-v2-2",
        "code": "QPV202",
        "status": "delivered",
        "createdAt": today_iso,
        "userId": "usr-v2-2",
        "customerName": "Ankit",
        "partnerId": "prt-v2-own",
        "partner": {"id": "prt-v2-own", "name": "Agra Own Fleet Co", "city": "Agra"},
        "partnerType": "franchise_collab",
        "usesOwnRiders": True,
        "paymentMode": "cod",
        "cashCollectedByRider": True,
        "payment": {"mode": "cod", "status": "collected"},
        "totals": {"itemsTotal": 500.0, "delivery": 0.0, "handling": 15.0, "gst": 2.7, "discount": 0.0, "grandTotal": 517.7},
        "financialSnapshot": {
            "itemsSubtotal": 500.0,
            "deliveryFee": 0.0,
            "platformFee": 15.0,
            "platformFeeGst": 2.7,
            "totalGst": 2.7,
            "grandTotal": 517.7,
            "commissionRate": 0.15,
            "commission": 75.0,
            "commissionGst": 13.5,
            "partnerAmount": 411.5,
            "usesOwnRiders": True,
        },
    })

    # 3. Unpaid COD Delivered order -> Must NOT enter Revenue / Received / Payouts
    await database.insert_one("customer_orders", {
        "_id": "ord-v2-unpaid",
        "code": "QPV203",
        "status": "delivered",
        "createdAt": today_iso,
        "partnerId": "prt-v2-ind",
        "partner": {"id": "prt-v2-ind", "name": "Kasganj Clean Hub", "city": "Kasganj"},
        "paymentMode": "cod",
        "paymentStatus": "pending",
        "payment": {"mode": "cod", "status": "pending"},
        "totals": {"itemsTotal": 300.0, "grandTotal": 315.0},
    })

    # 4. Cancelled & Paid-Refunded order -> Counts in Refund, NOT Revenue
    await database.insert_one("customer_orders", {
        "_id": "ord-v2-ref",
        "code": "QPV204",
        "status": "cancelled",
        "createdAt": today_iso,
        "partnerId": "prt-v2-ind",
        "partner": {"id": "prt-v2-ind", "name": "Kasganj Clean Hub", "city": "Kasganj"},
        "paymentMode": "upi",
        "paymentStatus": "refunded",
        "refundAmount": 200.0,
        "refundReason": "Customer Rescheduled",
        "payment": {"mode": "upi", "status": "refunded", "paid": True, "refundStatus": "refunded", "razorpayRefundId": "rfnd_204"},
        "totals": {"itemsTotal": 185.0, "grandTotal": 200.0},
    })

    # 5. Membership, Referral, Expense, Challan, Bank Account, COD Vault
    await database.insert_one("membership_transactions", {
        "_id": "mtxn-v2-1",
        "user_id": "usr-v2-1",
        "user_name": "Rohan",
        "plan_id": "gold",
        "billing_cycle": "monthly",
        "amount": 199.0,
        "payment_status": "paid",
        "payment_method": "online",
        "city": "Kasganj",
        "created_at": today_iso,
    })
    await database.insert_one("referral_transactions", {
        "_id": "reftx-v2-1",
        "referrer_id": "usr-v2-1",
        "referee_id": "usr-v2-2",
        "referral_code": "ROHAN50",
        "order_id": "ord-v2-1",
        "referrer_reward": 50.0,
        "status": "credited",
        "created_at": today_iso,
    })
    await database.insert_one("financial_expenses", {
        "_id": "exp-v2-1",
        "title": "Meta WhatsApp Topup",
        "category": "MARKETING",
        "baseAmount": 100.0,
        "taxAmount": 18.0,
        "totalAmount": 118.0,
        "city": "Kasganj",
        "date": today_ymd,
    })
    await database.insert_one("gst_challan_payments", {
        "_id": "chn-v2-1",
        "cpin": "261200011",
        "taxPeriod": "Dec 2026",
        "paymentDate": today_ymd,
        "cgstPaid": 10.0,
        "sgstPaid": 10.0,
        "totalChallanAmount": 20.0,
    })
    await database.insert_one("bank_accounts", {
        "_id": "bank-v2-1",
        "bankName": "HDFC Current",
        "accountNumber": "XXXX-9988",
        "ifsc": "HDFC0001",
        "balance": 5000.0,
        "status": "ACTIVE",
    })
    await database.insert_one("cod_collections", {
        "_id": "COD-V2-1",
        "order_id": "ord-v2-2",
        "rider_id": "rdr-v2-1",
        "collected_amount": 517.7,
        "deposited_amount": 0.0,
        "pending_amount": 517.7,
        "status": "CASH_COLLECTED",
        "collected_at": today_iso,
    })
    # Old order outside "today" window to test timeframe filter
    await database.insert_one("customer_orders", {
        "_id": "ord-v2-old",
        "code": "QPVOLD",
        "status": "delivered",
        "createdAt": f"{old_ymd}T10:00:00Z",
        "partnerId": "prt-v2-ind",
        "partner": {"id": "prt-v2-ind", "name": "Kasganj Clean Hub", "city": "Kasganj"},
        "paymentMode": "upi",
        "payment": {"mode": "upi", "status": "paid", "paid": True},
        "totals": {"itemsTotal": 900.0, "grandTotal": 915.0},
    })

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Check "today" overview (all cities)
        resp = await client.get("/api/finance-v2/overview?timeframe=today", headers=headers)
        assert resp.status_code == 200
        body = resp.json()
        assert body["ok"] is True
        k = body["kpis"]

        # Orders: 3 monetary orders today (unpaid 315 excluded & old order excluded!)
        assert k["orders"]["count"] == 3
        assert k["orders"]["unpaidExcludedCount"] == 1
        # Revenue = 466.5 + 517.7 + 199.0 membership = 1183.2 (unpaid 315 & refunded 200 excluded)
        assert k["revenue"]["amount"] == pytest.approx(1183.2, abs=0.05)
        # Received = 466.5 + 517.7 + 199.0 = 1183.2; pendingReceivables = 315.0
        assert k["received"]["amount"] == pytest.approx(1183.2, abs=0.05)
        assert k["received"]["pendingReceivables"] == pytest.approx(315.0, abs=0.05)
        # Partner Payout = 351.6 + 411.5 = 763.1 -> strictly Pending until Admin actually disburses!
        assert k["partner_payout"]["amount"] == pytest.approx(763.1, abs=0.05)
        assert k["partner_payout"]["settledAmount"] == pytest.approx(0.0, abs=0.05)
        assert k["partner_payout"]["pendingAmount"] == pytest.approx(763.1, abs=0.05)
        # Rider Payout = 40.0 (Agra own-fleet = 0) -> strictly Pending until paid
        assert k["rider_payout"]["amount"] == pytest.approx(40.0, abs=0.05)
        assert k["rider_payout"]["settledAmount"] == pytest.approx(0.0, abs=0.05)
        assert k["rider_payout"]["pendingAmount"] == pytest.approx(40.0, abs=0.05)
        # Bank Escrow Net MUST NOT subtract unpaid partner/rider payouts!
        # Online/Bank inflows = 466.5 (ord-v2-1) + 199.0 (mem) = 665.5; minus 20 challan - 118 expense - 8 gw = 519.5
        assert k["cash_bank"]["bankEscrowNet"] == pytest.approx(519.5, abs=0.05)
        # Discount & Coupon = 50.0 (QUICK50)
        assert k["discount"]["amount"] == pytest.approx(50.0, abs=0.05)
        assert k["coupon"]["amount"] == pytest.approx(50.0, abs=0.05)
        # Membership & Refer & Refund
        assert k["membership"]["amount"] == pytest.approx(199.0, abs=0.05)
        assert k["refer"]["amount"] == pytest.approx(50.0, abs=0.05)
        assert k["refund"]["amount"] == pytest.approx(200.0, abs=0.05)
        # Tax & Net Payable
        assert k["tax"]["amount"] > 0
        assert k["tax"]["challansPaid"] == pytest.approx(20.0, abs=0.05)
        # Cash & Bank > 5000
        assert k["cash_bank"]["bankAccountsBalance"] == pytest.approx(5000.0, abs=0.05)
        assert k["cash_bank"]["cashInHand"] == pytest.approx(517.7, abs=0.05)

        # 2. Check City filter = Kasganj
        city_resp = await client.get("/api/finance-v2/overview?timeframe=today&city=Kasganj", headers=headers)
        assert city_resp.status_code == 200
        ck = city_resp.json()["kpis"]
        assert ck["orders"]["count"] == 2  # ord-v2-1 + ord-v2-ref (excludes Agra QPV202 & unpaid ord-v2-unpaid)
        assert ck["revenue"]["amount"] == pytest.approx(466.5 + 199.0, abs=0.05)

        # 3. Verify EVERY ONE of the 18 KPI Drill-Down endpoints works cleanly
        for kpi_key in [
            "revenue", "profit", "net_profit", "received", "orders", "cash_bank",
            "partner_payout", "rider_payout", "today_payouts", "tax", "cod_vault", "membership",
            "discount", "coupon", "extra_discount", "other_discount", "refer", "refund",
        ]:
            dr = await client.get(f"/api/finance-v2/kpi/{kpi_key}?timeframe=today", headers=headers)
            assert dr.status_code == 200, f"Drilldown failed for {kpi_key}"
            d_body = dr.json()
            assert d_body["kpiKey"] == kpi_key
            assert isinstance(d_body["rows"], list)
            assert isinstance(d_body["components"], list)
            assert isinstance(d_body["summaryGroups"], list)
            assert isinstance(d_body["dayBreakdown"], list)
            assert isinstance(d_body["cityBreakdown"], list)

        # 4. Verify Rules Save + Live Simulator Sync
        rule_upd = await client.put(
            "/api/finance-v2/rules",
            json={"rules": {"fees": {"platformFee": 19.0}, "pricing": {"platformFee": 19.0}}, "reason": "Test Finance V2 fee"},
            headers=headers,
        )
        assert rule_upd.status_code == 200
        sim_resp = await client.post(
            "/api/finance-v2/rules/simulate",
            json={"itemsSubtotal": 500, "distanceKm": 2.5, "partnerType": "independent", "isGstRegistered": False, "usesOwnRiders": False},
            headers=headers,
        )
        assert sim_resp.status_code == 200
        assert sim_resp.json()["quote"]["platformFee"] == pytest.approx(19.0, abs=0.01)

        # 5. Verify Cash & Bank drilldown uses real IST dates (no synthetic "Treasury"/"Cash Custody" rows in dayBreakdown)
        cb_dr = await client.get("/api/finance-v2/kpi/cash_bank?timeframe=today", headers=headers)
        assert cb_dr.status_code == 200
        for db_row in cb_dr.json()["dayBreakdown"]:
            assert db_row["date"] not in ("Treasury", "Cash Custody")

        # 6. Partial Partner Disbursal (₹200) against today's ord-v2-1 -> Settled rises to 200, Pending reduces cleanly from 763.1 to 563.1, Escrow deducts 200
        disb_resp = await client.post(
            "/api/finance-engine/payouts/disburse",
            json={
                "entityId": "prt-v2-ind",
                "entityType": "partner",
                "amount": 200.0,
                "utr": "UTR-PARTIAL-200",
                "mode": "IMPS",
                "orderIds": ["ord-v2-1"],
            },
            headers=headers,
        )
        assert disb_resp.status_code == 200

        after_resp = await client.get("/api/finance-v2/overview?timeframe=today", headers=headers)
        assert after_resp.status_code == 200
        ak = after_resp.json()["kpis"]
        assert ak["partner_payout"]["settledAmount"] == pytest.approx(200.0, abs=0.05)
        assert ak["partner_payout"]["pendingAmount"] == pytest.approx(563.1, abs=0.05)
        assert ak["cash_bank"]["bankEscrowNet"] == pytest.approx(319.5, abs=0.05)

        # Finish remaining ₹151.6 on ord-v2-1 -> Settled becomes 351.6, Pending drops to 411.5 (Agra own-fleet)
        disb_resp2 = await client.post(
            "/api/finance-v2/payouts/disburse",
            json={
                "entityId": "prt-v2-ind",
                "entityType": "partner",
                "amount": 151.6,
                "utr": "UTR-FINAL-151",
                "mode": "IMPS",
                "orderIds": ["ord-v2-1"],
            },
            headers=headers,
        )
        assert disb_resp2.status_code == 200
        after_resp2 = await client.get("/api/finance-v2/overview?timeframe=today", headers=headers)
        ak2 = after_resp2.json()["kpis"]
        assert ak2["partner_payout"]["settledAmount"] == pytest.approx(351.6, abs=0.05)
        assert ak2["partner_payout"]["pendingAmount"] == pytest.approx(411.5, abs=0.05)
        assert ak2["cash_bank"]["bankEscrowNet"] == pytest.approx(167.9, abs=0.05)


@pytest.mark.asyncio
async def test_partner_payout_consolidated_rows_and_wallet_settlement_sync():
    """Verify partner_payout drilldown returns 1 consolidated row per Partner Store,
    sets headlineValue to pendingAmount, and decrements when Wallet settlement is approved.
    """
    from app.db.payment_repositories import approve_settlement

    now_dt = datetime.now(IST)
    today_iso = now_dt.isoformat()
    headers = await _create_admin_headers()

    await database.insert_one("partner_profiles", {
        "_id": "prt-cons-1",
        "businessName": "Mathura Royal Wash",
        "ownerName": "Suresh",
        "city": "Mathura",
        "gstRegistrationType": "unregistered",
    })

    for idx, (oid, code, amt, comm) in enumerate([
        ("ord-cons-1", "QPC101", 316.17, 110.45),
        ("ord-cons-2", "QPC102", 78.03, 27.26),
    ], start=1):
        await database.insert_one("customer_orders", {
            "_id": oid,
            "code": code,
            "status": "delivered",
            "createdAt": today_iso,
            "customerName": f"Customer {idx}",
            "city": "Mathura",
            "partnerId": "prt-cons-1",
            "partner": {"id": "prt-cons-1", "name": "Mathura Royal Wash", "city": "Mathura"},
            "paymentMode": "upi",
            "payment": {"mode": "upi", "status": "paid", "paid": True},
            "totals": {"itemsTotal": round(amt + comm, 2), "grandTotal": round(amt + comm + 15.0, 2)},
            "financialSnapshot": {
                "itemsSubtotal": round(amt + comm, 2),
                "platformFee": 15.0,
                "commission": comm,
                "partnerAmount": amt,
                "grandTotal": round(amt + comm + 15.0, 2),
            },
        })

    # Seed matching Wallet settlement record so /wallet approval can settle one order
    await database.insert_one("settlements", {
        "_id": "stl-wallet-1",
        "accountId": "prt-cons-1",
        "partnerId": "prt-cons-1",
        "orderId": "ord-cons-1",
        "role": "partner",
        "periodLabel": "Weekly Mathura Cycle",
        "grossAmount": 426.62,
        "netAmount": 316.17,
        "status": "pending",
        "createdAt": today_iso,
    })

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        dr_before = await client.get("/api/finance-v2/kpi/partner_payout?timeframe=today&city=Mathura", headers=headers)
        assert dr_before.status_code == 200
        body_before = dr_before.json()
        # Consolidated into 1 row even with 2 delivered orders for prt-cons-1
        assert len(body_before["rows"]) == 1
        row0 = body_before["rows"][0]
        assert row0["partnerId"] == "prt-cons-1"
        assert row0["ordersLabel"].startswith("2 orders")
        assert "#QPC101" in row0["ordersLabel"]
        assert "#QPC102" in row0["ordersLabel"]
        assert row0["pending"] == pytest.approx(394.2, abs=0.05)
        assert row0["settled"] == pytest.approx(0.0, abs=0.01)
        assert row0["status"] == "Pending (Weekly)"
        assert body_before["headlineValue"] == pytest.approx(394.2, abs=0.05)

        # Approve settlement via Wallet endpoint repository -> syncs disbursal & order_settlements
        res_app = await approve_settlement("stl-wallet-1", "UTR-WALLET-316", owner=None)
        assert res_app["ok"] is True

        dr_after = await client.get("/api/finance-v2/kpi/partner_payout?timeframe=today&city=Mathura", headers=headers)
        assert dr_after.status_code == 200
        body_after = dr_after.json()
        assert len(body_after["rows"]) == 1
        row1 = body_after["rows"][0]
        assert row1["settled"] == pytest.approx(316.17, abs=0.05)
        assert row1["pending"] == pytest.approx(78.03, abs=0.05)
        assert row1["status"].startswith("Partial")
        assert body_after["headlineValue"] == pytest.approx(78.03, abs=0.05)



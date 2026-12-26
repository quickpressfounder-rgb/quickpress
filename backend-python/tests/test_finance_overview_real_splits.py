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
    assert ride_fin["paymentReceived"] is False
    assert ride_fin["isRealizedRevenue"] is False


@pytest.mark.asyncio
async def test_unpaid_cod_sla_autocancel_never_marks_refunded_and_zeros_financials():
    """#QP1090 repro: Auto-cancelled unpaid COD order must have ₹0 refundAmount and zeroed financials."""
    from datetime import datetime, timedelta, timezone
    from app.services.order_timeline_engine import OrderTimelineEngine

    oid = f"ord-cod-cancel-{uuid.uuid4().hex[:8]}"
    pid = f"PRT-{uuid.uuid4().hex[:6].upper()}"
    stale_ts = (datetime.now(timezone.utc) - timedelta(seconds=180)).isoformat().replace("+00:00", "Z")
    cod_order = {
        "_id": oid,
        "code": f"QP{uuid.uuid4().hex[:4].upper()}",
        "status": "placed",
        "userId": f"usr-{uuid.uuid4().hex[:6]}",
        "partnerId": pid,
        "partner": {"id": pid, "name": "QuickPress Express Cleaners"},
        "placedAt": stale_ts,
        "createdAt": stale_ts,
        "payment": {"mode": "cod", "status": "pending", "paid": False},
        "totals": {"itemsTotal": 174.0, "delivery": 54.0, "handling": 15.0, "gst": 12.0, "grandTotal": 255.0},
    }
    await database.collection("customer_orders").insert_one(cod_order)
    await database.collection("order_financials").insert_one(
        {
            "_id": oid,
            "orderId": oid,
            "customerPayable": 255.0,
            "quickpressCommission": 40.89,
            "partnerSettlement": 117.05,
            "deliverySettlement": 59.0,
            "deliverySubsidy": 0.0,
            "paymentStatus": "PAYMENT_PENDING",
        }
    )

    engine = OrderTimelineEngine()
    await engine._process_auto_refund(cod_order, "Store did not accept in 2 min")

    refreshed_order = await database.find_one("customer_orders", {"_id": oid})
    assert refreshed_order["paymentStatus"] == "cancelled_unpaid"
    assert float(refreshed_order.get("refundAmount") or 0.0) == 0.0

    refreshed_fin = await database.find_one("order_financials", {"_id": oid})
    assert refreshed_fin["settlementStatus"] == "CANCELLED"
    assert float(refreshed_fin["partnerSettlement"]) == 0.0
    assert float(refreshed_fin["deliverySettlement"]) == 0.0
    assert float(refreshed_fin["quickpressCommission"]) == 0.0

    # _compute_real_order_financials on refunded order must also zero everything
    refunded_online = {
        "_id": "ord-ref-online-1",
        "status": "refunded",
        "payment": {"mode": "upi", "paid": True, "status": "refunded"},
        "refundStatus": "APPROVED",
        "refundAmount": 350.0,
        "totals": {"itemsTotal": 300.0, "delivery": 35.0, "handling": 15.0, "grandTotal": 350.0},
    }
    ref_split = _compute_real_order_financials(refunded_online)
    assert ref_split["isRefunded"] is True
    assert ref_split["paymentReceived"] is False
    assert ref_split["isRealizedRevenue"] is False
    assert ref_split["partnerPayout"] == 0.0
    assert ref_split["riderPayout"] == 0.0
    assert ref_split["platformCommission"] == 0.0
    assert ref_split["deliverySubsidy"] == 0.0
    assert ref_split["netRevenue"] == 0.0


@pytest.mark.asyncio
async def test_unpaid_delivered_order_excluded_and_full_refund_reverses_settlement_wallet():
    """#QP1089 repro + Refund Reversal: Unpaid COD delivered cannot settle/count revenue; full refund reverses partner wallet & payout."""
    from app.services.settlement_engine import settlement_engine
    from app.services.unified_finance_service import unified_finance_service
    from app.api.finance_engine import get_payouts_overview

    suffix = uuid.uuid4().hex[:6]
    pid = f"PRT-REV-{suffix}"
    uid = f"usr-rev-{suffix}"
    oid_unpaid = f"ord-unpaid-{suffix}"
    oid_paid_ref = f"ord-paidref-{suffix}"
    now_iso = "2026-12-26T10:00:00+00:00"

    await database.collection("partner_profiles").insert_one(
        {
            "_id": pid,
            "partnerId": pid,
            "businessName": f"Reversal Laundry {suffix}",
            "gstRegistrationType": "unregistered",
            "pan": "ABCDE1234F",
            "wallet": {"balance": 100.0, "currentBalance": 100.0, "totalEarned": 100.0},
        }
    )
    await database.collection("partner_wallets").insert_one(
        {"_id": pid, "partnerId": pid, "accountId": pid, "balance": 100.0, "currentBalance": 100.0, "totalEarned": 100.0}
    )

    summary_before = await unified_finance_service.get_financial_summary()
    try:
        # 1. Delivered COD order where customer payment was NEVER marked received
        unpaid_order = {
            "_id": oid_unpaid,
            "code": f"QPU{suffix.upper()}",
            "status": "delivered",
            "partnerId": pid,
            "partner": {"id": pid, "name": "Reversal Laundry"},
            "userId": uid,
            "payment": {"mode": "cod", "paid": False},
            "totals": {"itemsTotal": 522.0, "delivery": 0.0, "handling": 15.0, "discount": 52.0, "grandTotal": 488.0},
            "createdAt": now_iso,
            "deliveredAt": now_iso,
        }
        await database.collection("customer_orders").insert_one(unpaid_order)
        await database.collection("order_financials").insert_one(
            {
                "_id": oid_unpaid,
                "orderId": oid_unpaid,
                "customerId": uid,
                "partnerId": pid,
                "customerPayable": 488.0,
                "laundryServiceAmount": 522.0,
                "partnerSettlement": 316.17,
                "deliverySettlement": 44.0,
                "deliverySubsidy": 28.5,
                "quickpressCommission": 110.45,
                "paymentStatus": "PAYMENT_PENDING",
            }
        )

        # Unpaid COD must NOT create settlement or wallet credit
        stl_res = await settlement_engine.settle_order_on_completion(unpaid_order)
        assert stl_res == {}
        unpaid_fin = _compute_real_order_financials(unpaid_order, fin_doc=await database.find_one("order_financials", {"_id": oid_unpaid}))
        assert unpaid_fin["paymentReceived"] is False
        assert unpaid_fin["isRealizedRevenue"] is False

        # 2. Online Paid order -> Delivered & Settled -> Then Fully Refunded
        paid_order = {
            "_id": oid_paid_ref,
            "code": f"QPR{suffix.upper()}",
            "status": "delivered",
            "partnerId": pid,
            "partner": {"id": pid, "name": "Reversal Laundry"},
            "userId": uid,
            "payment": {"mode": "upi", "paid": True, "status": "paid"},
            "paymentStatus": "paid",
            "totals": {"itemsTotal": 200.0, "delivery": 35.0, "handling": 15.0, "grandTotal": 250.0},
            "financialSnapshot": {
                "itemsSubtotal": 200.0,
                "deliveryFee": 35.0,
                "platformFee": 15.0,
                "grandTotal": 250.0,
                "commission": 36.0,
                "commissionRate": 0.18,
                "commissionGst": 6.48,
                "tdsDeduction": 0.2,
                "partnerAmount": 157.32,
                "riderAmount": 35.0,
            },
            "createdAt": now_iso,
            "deliveredAt": now_iso,
        }
        await database.collection("customer_orders").insert_one(paid_order)
        await database.collection("order_financials").insert_one(
            {
                "_id": oid_paid_ref,
                "orderId": oid_paid_ref,
                "customerId": uid,
                "partnerId": pid,
                "customerPayable": 250.0,
                "laundryServiceAmount": 200.0,
                "customerDeliveryFee": 35.0,
                "platformFee": 15.0,
                "quickpressCommission": 36.0,
                "commissionGst": 6.48,
                "tdsAmount": 0.2,
                "partnerSettlement": 157.32,
                "deliverySettlement": 35.0,
                "quickpressNetRevenue": 51.0,
                "paymentStatus": "PAID",
            }
        )

        stl_paid = await settlement_engine.settle_order_on_completion(paid_order)
        assert float(stl_paid["partnerNetEarning"]) == pytest.approx(157.32, abs=0.01)

        prof_after_settle = await database.find_one("partner_profiles", {"_id": pid})
        assert float(prof_after_settle["wallet"]["balance"]) == pytest.approx(257.32, abs=0.01)

        # Full refund (partner fault) must reverse order_financials, order_settlements, AND partner wallet
        await unified_finance_service.process_refund(
            order_id=oid_paid_ref,
            refund_amount=250.0,
            reason="Quality issue full refund",
            refund_attribution="partner_fault",
            admin_id="adm-test",
        )
        await database.collection("customer_orders").update_one(
            {"_id": oid_paid_ref},
            {"$set": {"status": "refunded", "paymentStatus": "refunded", "refundStatus": "APPROVED", "refundAmount": 250.0}},
        )

        prof_after_refund = await database.find_one("partner_profiles", {"_id": pid})
        pw_after_refund = await database.find_one("partner_wallets", {"_id": pid})
        assert float(prof_after_refund["wallet"]["balance"]) == pytest.approx(100.0, abs=0.01)
        assert float(pw_after_refund["balance"]) == pytest.approx(100.0, abs=0.01)

        stl_after_refund = await database.find_one("order_settlements", {"orderId": oid_paid_ref})
        assert stl_after_refund["status"] == "REVERSED"
        assert float(stl_after_refund["partnerNetEarning"]) == 0.0

        fin_after_refund = await database.find_one("order_financials", {"_id": oid_paid_ref})
        assert fin_after_refund["settlementStatus"] == "REFUND_REVERSED"
        assert float(fin_after_refund["partnerSettlement"]) == 0.0
        assert float(fin_after_refund["deliverySettlement"]) == 0.0
        assert float(fin_after_refund["quickpressCommission"]) == 0.0
        assert float(fin_after_refund["quickpressNetRevenue"]) == 0.0

        # Neither unpaid order nor refunded order appears in payouts overview or summary delta
        payouts = await get_payouts_overview()
        p_row = next((p for p in payouts["partners"] if p["partnerId"] == pid), None)
        assert p_row is not None
        assert p_row["orderCount"] == 0
        assert p_row["netPayable"] == 0.0

        summary = await unified_finance_service.get_financial_summary()
        assert summary["quickpressCommission"] == pytest.approx(summary_before["quickpressCommission"], abs=0.01)
        assert summary["partnerPayables"] == pytest.approx(summary_before["partnerPayables"], abs=0.01)

        # Clean DB collections must not auto-seed fake expenses or bank accounts
        await database.collection("financial_expenses").delete_many({})
        await database.collection("bank_accounts").delete_many({})
        exps = await unified_finance_service.get_expenses()
        assert exps["totalOpex"] == 0.0
        assert exps["expenses"] == []
        treasury = await unified_finance_service.get_treasury_center()
        assert treasury["liquidity"]["totalBankBalance"] == 0.0
    finally:
        await database.collection("customer_orders").delete_many({"_id": {"$in": [oid_unpaid, oid_paid_ref]}})
        await database.collection("order_financials").delete_many({"_id": {"$in": [oid_unpaid, oid_paid_ref]}})
        await database.collection("order_settlements").delete_many({"orderId": {"$in": [oid_unpaid, oid_paid_ref]}})
        await database.collection("settlements").delete_many({"orderId": {"$in": [oid_unpaid, oid_paid_ref]}})
        await database.collection("partner_profiles").delete_many({"_id": pid})
        await database.collection("partner_wallets").delete_many({"_id": pid})

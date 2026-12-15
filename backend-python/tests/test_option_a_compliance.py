"""Comprehensive Option A Marketplace Compliance, Tax, Guard & Ledger Test Suite.

Covers all 8 safeguards + Captain-2 floor:
1. Partner gstRegistrationType: "unregistered" | "regular" | "composition" (0% vs 18% GST, 0% vs 0.5% TCS, SAC 9997)
2. Valid PAN (0.1% Sec 194-O TDS) vs missing/invalid PAN (5% Sec 206AA fallback) & 18% Commission GST
3. Kasganj ₹249 order under Unregistered vs Regular Partner & unified settlement fallback path
4. QuickPress Plus tiered MOV (0-5 km -> ₹249+, 5-8 km -> ₹399+) & Elite VIP fair-use cap = 50
5. Captain-2 minimum ₹30 floor on Captain-1 emergency opt-out
6. QuickPress Plus 18% GST Subscription Tax Invoice breakdown & PDF generation
7. Pre-delivery invoice gate + Post-delivery Sec 34 Credit Note proportional GST/TCS/TDS reversal
8. Double-entry Total Debit == Total Credit exact-paisa invariant & anomaly logging
9. Annual ₹20 Lakh GST threshold alert monitor (₹15L warning / ₹18L critical / ₹20L breached)
10. Monthly GSTR-8 & Form 26Q CSV/JSON report generation + idempotent DB sync script
11. Zero margin-guard leakage across Customer Checkout, Cart, Order & Partner/Rider DTOs
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Dict

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.general_ledger_repository import general_ledger_repository
from app.db.invoice_repositories import InvoiceError, invoice_repository
from app.db.membership_repositories import MEMBERSHIPS, PLANS, TRANSACTIONS, membership_repository
from app.main import app
from app.models.user import Role, User
from app.services.general_ledger_service import general_ledger_service
from app.services.invoice_pdf_generator import generate_subscription_invoice_pdf
from app.services.marketplace_tax_service import (
    SAC_LAUNDRY_PRIMARY,
    compute_option_a_tax_and_settlement,
    compute_partner_fy_gmv_status,
    compute_subscription_gst_breakdown,
    evaluate_fy_gmv_threshold,
)
from app.services.settlement_engine import settlement_engine
from app.services.smart_2ride_engine import smart_2ride_engine
from app.services.unified_finance_service import unified_finance_service
from scripts.sync_marketplace_tax_and_guard import run_marketplace_sync


FORBIDDEN_MARGIN_KEYS = (
    "marginGuardSnapshot",
    "margin_guard_snapshot",
    "marginProtectionEnabled",
    "targetPlatformProfit",
    "minPlatformNetEarningInr",
    "shortfallDelta",
    "marginShortfall",
    "actualRealizedMargin",
    "floorInr",
    "est2RideCost",
)


def _assert_zero_leak(obj: Any) -> None:
    if isinstance(obj, list):
        for x in obj:
            _assert_zero_leak(x)
        return
    if isinstance(obj, dict):
        for k, v in obj.items():
            assert k not in FORBIDDEN_MARGIN_KEYS, f"Leaked internal key {k!r}"
            _assert_zero_leak(v)


@pytest.fixture(autouse=True)
async def reset_option_a_collections():
    await database.connect()
    cols = (
        "customer_orders",
        "order_financials",
        "order_settlements",
        "financial_ledger",
        "general_ledger",
        "financial_anomalies",
        "financial_rules",
        "partner_profiles",
        "partners",
        "rider_profiles",
        "rider_wallets",
        "rider_wallet_transactions",
        "rides",
        "invoices",
        "credit_notes",
        "users",
        MEMBERSHIPS,
        PLANS,
        TRANSACTIONS,
    )
    for c in cols:
        await database.collection(c).delete_many({})
    unified_finance_service._rules_cache = None
    unified_finance_service._cache_time = 0.0
    yield
    for c in cols:
        await database.collection(c).delete_many({})
    unified_finance_service._rules_cache = None
    unified_finance_service._cache_time = 0.0


@pytest.mark.asyncio
async def test_kasganj_249_unregistered_regular_composition_and_pan_tds():
    """Verify Option A GST (0% vs 18%), Sec 52 TCS (0% vs 0.5%), and Sec 194-O TDS (0.1% vs 5%)."""
    unreg_pan = {
        "_id": "prt-unreg",
        "gstRegistrationType": "unregistered",
        "pan": "ABCDE1234F",
    }
    res_unreg = compute_option_a_tax_and_settlement(
        items_subtotal=249.0,
        customer_delivery_fee=0.0,
        customer_platform_fee=15.0,
        commission_rate=0.25,
        partner_doc=unreg_pan,
    )
    assert res_unreg["sacCode"] == SAC_LAUNDRY_PRIMARY == "9997"
    assert res_unreg["itemGstRate"] == 0.0
    assert res_unreg["laundryGst"] == 0.0
    assert res_unreg["serviceGst"] == round(15.0 * 0.18, 2)  # ₹2.70 GST only on QuickPress platform fee
    assert res_unreg["tcsRate"] == 0.0
    assert res_unreg["tcsDeduction"] == 0.0
    assert res_unreg["tdsRate"] == 0.001
    assert res_unreg["tdsDeduction"] == round(249.0 * 0.001, 2)  # ₹0.25
    assert res_unreg["platformCommission"] == 62.25
    assert res_unreg["commissionGst"] == round(62.25 * 0.18, 2)  # ₹11.21

    # Composition dealer also cannot charge item GST or Sec 52 TCS
    comp_doc = {
        "_id": "prt-comp",
        "gstRegistrationType": "composition",
        "gstin": "09ABCDE1234F1Z5",
        "pan": "ABCDE1234F",
    }
    res_comp = compute_option_a_tax_and_settlement(
        items_subtotal=249.0,
        customer_delivery_fee=0.0,
        customer_platform_fee=15.0,
        commission_rate=0.25,
        partner_doc=comp_doc,
    )
    assert res_comp["itemGstRate"] == 0.0
    assert res_comp["laundryGst"] == 0.0
    assert res_comp["tcsDeduction"] == 0.0
    assert res_comp["tdsDeduction"] == 0.25

    # Regular GST-registered partner charges 18% GST & attracts 0.5% Sec 52 TCS
    reg_doc = {
        "_id": "prt-reg",
        "gstRegistrationType": "regular",
        "gstin": "09ABCDE1234F1Z5",
        "pan": "ABCDE1234F",
    }
    res_reg = compute_option_a_tax_and_settlement(
        items_subtotal=249.0,
        customer_delivery_fee=0.0,
        customer_platform_fee=15.0,
        commission_rate=0.25,
        partner_doc=reg_doc,
    )
    assert res_reg["itemGstRate"] == 0.18
    assert res_reg["laundryGst"] == round(249.0 * 0.18, 2)  # ₹44.82
    assert res_reg["tcsRate"] == 0.005
    assert res_reg["tcsDeduction"] == round(249.0 * 0.005, 2)  # ₹1.25
    assert res_reg["tdsRate"] == 0.001
    assert res_reg["tdsDeduction"] == 0.25

    # Missing PAN triggers 5% Sec 206AA TDS fallback
    no_pan_doc = {"_id": "prt-nopan", "gstRegistrationType": "unregistered"}
    res_nopan = compute_option_a_tax_and_settlement(
        items_subtotal=249.0,
        customer_platform_fee=15.0,
        commission_rate=0.25,
        partner_doc=no_pan_doc,
    )
    assert res_nopan["tdsRate"] == 0.05
    assert res_nopan["tdsDeduction"] == round(249.0 * 0.05, 2)  # ₹12.45


@pytest.mark.asyncio
async def test_plus_tiered_mov_5km_vs_8km_and_elite_50_cap():
    """0-5 km -> ₹249+ free; 5-8 km -> ₹399+ MOV; Elite fair-use cap == 50."""
    plans_res = await membership_repository.plans(None)
    elite_plan = next(p for p in plans_res.plans if p.id == "elite")
    assert elite_plan.monthlyOrderLimit == 50

    now_iso = datetime.now(timezone.utc).isoformat()
    exp_iso = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()
    await database.collection(MEMBERSHIPS).insert_one(
        {
            "_id": "mbs-tier-1",
            "user_id": "cust-tier-1",
            "plan_id": "gold",
            "status": "active",
            "started_at": now_iso,
            "expires_at": exp_iso,
        }
    )

    # 3.5 km (0-5 km band): ₹249 qualifies for ₹0 delivery
    q_4km_249 = await unified_finance_service.calculate_checkout_price(
        items=[{"price": 249.0, "quantity": 1}],
        distance_km=3.5,
        is_member=True,
        plus_quota_remaining=5,
    )
    _assert_zero_leak(q_4km_249)
    assert q_4km_249["isFreeDelivery"] is True
    assert q_4km_249["customerDeliveryFee"] == 0.0
    assert q_4km_249["freeDeliveryMinOrder"] == 249.0

    # 6.5 km (5-8 km band): ₹249 is blocked from free delivery; ₹399+ unlocks ₹0 delivery
    q_7km_249 = await unified_finance_service.calculate_checkout_price(
        items=[{"price": 249.0, "quantity": 1}],
        distance_km=6.5,
        is_member=True,
        plus_quota_remaining=5,
    )
    _assert_zero_leak(q_7km_249)
    assert q_7km_249["isFreeDelivery"] is False
    assert q_7km_249["customerDeliveryFee"] > 0
    assert q_7km_249["freeDeliveryMinOrder"] == 399.0

    q_7km_399 = await unified_finance_service.calculate_checkout_price(
        items=[{"price": 399.0, "quantity": 1}],
        distance_km=6.5,
        is_member=True,
        plus_quota_remaining=5,
    )
    assert q_7km_399["isFreeDelivery"] is True
    assert q_7km_399["customerDeliveryFee"] == 0.0


@pytest.mark.asyncio
async def test_captain_2_minimum_30_inr_floor_on_opt_out():
    """When Captain 1 opts out on a ₹40 round trip (40%/60%), Captain 2 gets max(60%, ₹30) == ₹30."""
    await database.collection("rider_profiles").insert_one(
        {"_id": "cap-opt-1", "riderId": "cap-opt-1", "fullName": "Cap 1", "walletBalance": 0.0}
    )
    order_doc = {
        "_id": "ord-opt-30",
        "code": "QPOPT30",
        "userId": "cust-opt",
        "partnerId": "prt-opt",
        "assignedRiderId": "cap-opt-1",
        "riderId": "cap-opt-1",
        "singleRiderMode": True,
        "roundTripTotalFare": 40.0,
        "partner": {"id": "prt-opt", "name": "Opt Store", "lat": 27.808, "lng": 78.646},
        "address": {"lat": 27.810, "lng": 78.648},
        "status": "out_for_delivery",
    }
    await database.collection("customer_orders").insert_one(order_doc)
    await database.collection("rides").insert_one(
        {
            "_id": "ride-pk-ord-opt-30",
            "orderId": "ord-opt-30",
            "rideType": "pickup",
            "riderId": "cap-opt-1",
            "singleRiderMode": True,
            "roundTripTotalFare": 40.0,
        }
    )

    res = await smart_2ride_engine.request_delivery_reassignment(
        order_id="ord-opt-30",
        rider_id="cap-opt-1",
        reason="vehicle_breakdown",
    )
    # 40% of ₹40 = ₹16 for Captain 1; 60% = ₹24 -> boosted to ₹30.0 minimum floor for Captain 2!
    assert float(res.get("pickupLegPayout") or 0.0) == 16.0
    assert float(res.get("deliveryLegPayout") or 0.0) >= 30.0


@pytest.mark.asyncio
async def test_plus_subscription_18_gst_breakdown_and_invoice_pdf():
    """Verify Plus plan tax decomposition (18% inclusive GST) and valid downloadable PDF bytes."""
    sub_tax = compute_subscription_gst_breakdown(599.0)
    assert sub_tax["sacCode"] == "999799"
    assert sub_tax["taxableValue"] == round(599.0 / 1.18, 2)  # ₹507.63
    assert sub_tax["totalGst"] == round(599.0 - sub_tax["taxableValue"], 2)  # ₹91.37
    assert round(sub_tax["cgst"] + sub_tax["sgst"], 2) == sub_tax["totalGst"]

    user = User(id="cust-sub-1", display_name="Ananya", phone="+919900001111", role=Role.customer)
    await database.collection("users").insert_one(
        {"_id": user.id, "name": user.display_name, "display_name": user.display_name, "phone": user.phone, "role": "customer"}
    )
    sub_res = await membership_repository.subscribe(user, "gold", "monthly", payment_reference="pay_sub_001")
    tx_doc = await database.find_one(TRANSACTIONS, {"_id": sub_res.transaction.id})
    assert tx_doc is not None
    assert float(tx_doc["gst_amount"]) > 0
    assert round(float(tx_doc["taxable_value"]) + float(tx_doc["gst_amount"]), 2) == float(tx_doc["amount"])

    pdf_bytes = generate_subscription_invoice_pdf(tx_doc, {"name": user.display_name, "phone": user.phone})
    assert pdf_bytes.startswith(b"%PDF-")

    token, _ = create_access_token(user_id=user.id, role=Role.customer.value)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get(
            f"/api/membership/transactions/{sub_res.transaction.id}/invoice/pdf",
            headers={"Authorization": f"Bearer {token}"},
        )
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("application/pdf")


@pytest.mark.asyncio
async def test_invoice_completion_gate_and_sec34_credit_note_reversal_and_ledger_balance():
    """Pre-delivery invoice blocked; delivered invoice splits Section A/B; partial refund issues Sec 34 Credit Note."""
    await database.collection("partner_profiles").insert_one(
        {
            "_id": "prt-cn-1",
            "businessName": "Royal Wash Regular",
            "gstRegistrationType": "regular",
            "gstin": "09ABCDE1234F1Z5",
            "pan": "ABCDE1234F",
            "state": "Uttar Pradesh",
        }
    )
    user = User(id="cust-cn-1", display_name="Rohan", phone="+919900002222", role=Role.customer)
    pricing = await unified_finance_service.calculate_checkout_price(
        items=[{"price": 500.0, "quantity": 1}],
        distance_km=2.0,
        partner_id="prt-cn-1",
    )
    order_id = "ord-cn-101"
    order_doc = {
        "_id": order_id,
        "code": "QPCN101",
        "userId": user.id,
        "partnerId": "prt-cn-1",
        "partner": {"id": "prt-cn-1", "name": "Royal Wash Regular"},
        "customer": {"id": user.id, "name": user.display_name, "phone": user.phone},
        "address": {"line": "Kasganj", "city": "Kasganj", "state": "Uttar Pradesh"},
        "status": "placed",
        "items": [{"id": "it-1", "name": "Dry Clean", "qty": 1, "price": 500}],
        "totals": {
            "itemsTotal": 500,
            "delivery": round(pricing["customerDeliveryFee"]),
            "handling": round(pricing["platformFee"]),
            "gst": round(pricing["totalGst"]),
            "grandTotal": round(pricing["customerPayable"]),
        },
        "financialSnapshot": pricing,
        "payment": {"mode": "online", "paid": True},
        "createdAt": datetime.now(timezone.utc).isoformat(),
    }
    await database.collection("customer_orders").insert_one(order_doc)
    await unified_finance_service.initialize_order_financials(
        order_id=order_id,
        customer_id=user.id,
        pricing_data=pricing,
        partner_id="prt-cn-1",
    )
    await unified_finance_service.record_payment_received(order_id=order_id, payment_id="pay_cn_1")

    # Pre-delivery: Tax Invoice must NOT be generated
    with pytest.raises(InvoiceError) as exc_info:
        await invoice_repository.for_order(user, order_id)
    assert exc_info.value.status_code == 409

    # Mark delivered -> Tax Invoice generated with Section A (SAC 9997, 18%) & Section B (QuickPress 18%)
    await database.collection("customer_orders").update_one(
        {"_id": order_id},
        {"$set": {"status": "delivered", "deliveredAt": datetime.now(timezone.utc).isoformat()}},
    )
    inv = await invoice_repository.for_order(user, order_id)
    assert inv.sectionA["sacCode"] == "9997"
    assert inv.sectionA["gstRate"] == 18.0
    assert inv.sectionB["sacCode"] == "9983"
    assert inv.sectionB["gstRate"] == 18.0

    # Settle order (also verify fallback path parity)
    stl = await settlement_engine.settle_order_on_completion(order_id)
    assert float(stl["tdsDeduction"]) == round(500.0 * 0.001, 2)
    assert float(stl["tcsDeduction"]) == round(500.0 * 0.005, 2)

    # Partial 50% refund triggers Sec 34 Credit Note + GL reversal
    half_refund = round(pricing["customerPayable"] * 0.5, 2)
    ref_res = await unified_finance_service.process_refund(
        order_id=order_id,
        refund_amount=half_refund,
        reason="Stain re-wash partial adjustment",
    )
    cn = ref_res.get("creditNote")
    assert cn is not None
    assert cn["section"] == "Section 34 CGST Act"
    assert cn["reversedTotalGst"] > 0
    assert cn["reversedTcs"] > 0

    # Strict Total Debit == Total Credit invariant across order ledger
    gl_check = await general_ledger_service.verify_order_ledger_balance(order_id)
    assert gl_check["balanced"] is True
    assert gl_check["totalDebit"] == gl_check["totalCredit"]

    # Unbalanced batch triggers ValueError + LEDGER_DRIFT_MISMATCH anomaly
    with pytest.raises(ValueError):
        await general_ledger_repository.post_journal_batch(
            reference_type="DRIFT_TEST",
            reference_id="ord-drift-1",
            lines=[
                {"account_code": 1020, "debit": 100.00, "credit": 0.0},
                {"account_code": 4010, "debit": 0.0, "credit": 99.50},
            ],
            description="Intentional penny drift check",
        )
    anom = await database.find_one("financial_anomalies", {"type": "LEDGER_DRIFT_MISMATCH"})
    assert anom is not None


@pytest.mark.asyncio
async def test_settlement_fallback_parity_without_snapshot():
    """Fallback path when financialSnapshot is absent uses exact 0.1%/5% TDS, 0.5%/0% TCS & 18% Comm GST."""
    await database.collection("partner_profiles").insert_one(
        {
            "_id": "prt-fb-1",
            "businessName": "Fallback Regular Hub",
            "gstRegistrationType": "regular",
            "gstin": "09ABCDE1234F1Z5",
            "pan": "ABCDE1234F",
            "state": "Uttar Pradesh",
        }
    )
    await database.collection("customer_orders").insert_one(
        {
            "_id": "ord-fb-1",
            "code": "QPFB01",
            "userId": "cust-fb",
            "partnerId": "prt-fb-1",
            "partner": {"id": "prt-fb-1", "name": "Fallback Regular Hub"},
            "subtotal": 400.0,
            "total": 487.0,
            "status": "delivered",
        }
    )
    stl = await settlement_engine.settle_order_on_completion("ord-fb-1")
    assert float(stl["platformCommission"]) == 100.0  # 25% of 400
    assert float(stl["commissionGst"]) == 18.0        # 18% of 100
    assert float(stl["tdsDeduction"]) == 0.40         # 0.1% of 400
    assert float(stl["tcsDeduction"]) == 2.00         # 0.5% of 400


@pytest.mark.asyncio
async def test_fy_20l_gmv_monitor_and_gstr8_26q_exports_and_db_sync():
    """Verify ₹15L/₹18L/₹20L alerts, Monthly GSTR-8 & Form 26Q CSV/JSON exports, and DB sync script."""
    assert evaluate_fy_gmv_threshold(1_400_000.0, "unregistered")["alertLevel"] == "none"
    assert evaluate_fy_gmv_threshold(1_550_000.0, "unregistered")["alertLevel"] == "warning"
    assert evaluate_fy_gmv_threshold(1_850_000.0, "unregistered")["alertLevel"] == "critical"
    assert evaluate_fy_gmv_threshold(2_050_000.0, "unregistered")["alertLevel"] == "breached"
    assert evaluate_fy_gmv_threshold(2_050_000.0, "regular")["alertLevel"] == "none"

    month_prefix = datetime.now(timezone.utc).strftime("%Y-%m")
    await database.collection("partner_profiles").insert_one(
        {
            "_id": "prt-reg-exp",
            "businessName": "Sparkle GST Store",
            "gstRegistrationType": "regular",
            "gstin": "09ABCDE1234F1Z5",
            "pan": "ABCDE1234F",
        }
    )
    await database.collection("customer_orders").insert_one(
        {
            "_id": "ord-exp-1",
            "code": "QPEXP1",
            "partnerId": "prt-reg-exp",
            "status": "delivered",
            "deliveredAt": f"{month_prefix}-10T10:00:00Z",
            "totals": {"itemsTotal": 1000, "grandTotal": 1198},
            "financialSnapshot": {
                "itemsSubtotal": 1000.0,
                "taxableLaundrySubtotal": 1000.0,
                "tcsDeduction": 5.0,
                "tdsDeduction": 1.0,
                "tdsRate": 0.001,
            },
        }
    )

    gstr8 = await unified_finance_service.generate_gstr8_report(period=month_prefix)
    assert gstr8["totalTcsPayable"] == 5.0
    assert "09ABCDE1234F1Z5" in gstr8["csvData"]

    form26q = await unified_finance_service.generate_form26q_report(period=month_prefix)
    assert form26q["totalTdsPayable"] == 1.0
    assert "ABCDE1234F" in form26q["csvData"]

    # Run idempotent migration script
    sync_res = await run_marketplace_sync("pytest")
    assert sync_res["ok"] is True
    active_rules = await unified_finance_service.get_active_rules()
    assert active_rules["gst"]["sacCode"] == "9997"
    assert active_rules["gst"]["tcsRate"] == 0.005
    assert active_rules["gst"]["tdsRate"] == 0.001
    assert active_rules["pricing"]["platformFee"] == 15.0
    assert active_rules["fees"]["handlingFee"] == 0.0
    assert active_rules["delivery"]["plusFreeDelivery8KmMinOrder"] == 399.0


@pytest.mark.asyncio
async def test_pan_mandatory_admin_approve_and_entity_type_5l_exemption():
    """Verify PAN is mandatory on Admin approve, and Individual/HUF ₹5L exemption auto-switches at >₹5L."""
    from app.db.admin_repositories import admin_partner_repository
    from app.services.commission_engine import commission_engine
    from app.services.marketplace_tax_service import resolve_partner_tax_profile

    await database.collection("partner_profiles").insert_one(
        {
            "_id": "prt-nopan",
            "partnerId": "prt-nopan",
            "businessName": "No PAN Store",
            "status": "pending",
        }
    )
    with pytest.raises(ValueError, match="PAN"):
        await admin_partner_repository.approve("prt-nopan", "admin-1")

    # Individual/HUF with valid PAN & toggle ON -> 0% TDS <= ₹5L, 0.1% > ₹5L
    ind_doc = {"entityType": "individual_huf", "pan": "ABCDE1234F", "gstRegistrationType": "unregistered"}
    p_under = resolve_partner_tax_profile(ind_doc, fy_cumulative_gmv=400_000.0, enable_individual_5l_exemption=True)
    assert p_under["tdsRate"] == 0.0
    assert p_under["tdsExemptUnder5Lakh"] is True

    p_over = resolve_partner_tax_profile(ind_doc, fy_cumulative_gmv=525_000.0, enable_individual_5l_exemption=True)
    assert p_over["tdsRate"] == 0.001
    assert p_over["tdsExemptUnder5Lakh"] is False

    # Company/LLP/Firm pays 0.1% from ₹1 even when exemption toggle ON
    comp_doc = {"entityType": "company_llp_firm", "pan": "AABCC1234F", "gstRegistrationType": "regular"}
    p_comp = resolve_partner_tax_profile(comp_doc, fy_cumulative_gmv=10_000.0, enable_individual_5l_exemption=True)
    assert p_comp["tdsRate"] == 0.001

    # Kasganj intro rate applies when enabled and monthly orders < introMaxOrders
    intro_tier = commission_engine.calculate_partner_tier(
        12,
        rules={"commission": {"standardRate": 0.25, "introCommissionEnabled": True, "introCommissionRate": 0.21, "introMaxOrders": 50}},
    )
    assert intro_tier["commissionRate"] == 0.21


@pytest.mark.asyncio
async def test_commission_gst_strict_gl_split_and_2bucket_partial_refund_attribution():
    """Verify Commission (4010) vs 18% GST Output Liability (2040) separation + partner_fault vs platform_goodwill."""
    order_id = "ord-gl-split-1"
    await database.collection("partner_profiles").insert_one(
        {"_id": "prt-gl-1", "businessName": "Kasganj Wash", "gstRegistrationType": "unregistered", "pan": "ABCDE1234F"}
    )
    await database.collection("customer_orders").insert_one(
        {
            "_id": order_id,
            "code": "QPGL01",
            "userId": "cust-gl-1",
            "partnerId": "prt-gl-1",
            "status": "delivered",
            "totals": {"itemsTotal": 249.0, "delivery": 0.0, "handling": 15.0, "grandTotal": 266.70},
            "financialSnapshot": {
                "itemsSubtotal": 249.0,
                "taxableLaundrySubtotal": 249.0,
                "laundryGst": 0.0,
                "serviceGst": 2.70,
                "commission": 62.25,
                "commissionGst": 11.21,
                "tdsDeduction": 0.25,
                "tcsDeduction": 0.0,
                "partnerAmount": 175.29,
                "grandTotal": 266.70,
            },
        }
    )
    await database.collection("order_financials").insert_one(
        {
            "_id": order_id,
            "orderId": order_id,
            "customerId": "cust-gl-1",
            "partnerId": "prt-gl-1",
            "customerPayable": 266.70,
            "partnerSettlement": 175.29,
            "quickpressCommission": 62.25,
            "commissionGst": 11.21,
            "tdsAmount": 0.25,
            "tcsAmount": 0.0,
            "customerDeliveryFee": 0.0,
            "platformFee": 15.0,
            "handlingFee": 0.0,
            "laundryGst": 0.0,
            "serviceGst": 2.70,
            "totalGst": 2.70,
            "deliverySubsidy": 0.0,
            "couponDiscount": 0.0,
        }
    )
    await unified_finance_service.record_payment_received(order_id=order_id, payment_id="pay_gl_1")
    gl_lines = await database.find_many("general_ledger", {"reference_id": order_id})

    comm_4010 = round(sum(float(l.get("credit") or 0) for l in gl_lines if l.get("account_code") == 4010), 2)
    gst_2040_comm = round(
        sum(float(l.get("credit") or 0) for l in gl_lines if l.get("account_code") == 2040 and l.get("party_id") == "GSTIN_UP_COMM"),
        2,
    )
    assert comm_4010 == 62.25
    assert gst_2040_comm == 11.21
    bal = await general_ledger_service.verify_order_ledger_balance(order_id)
    assert bal["balanced"] is True

    # Goodwill partial refund must protect Partner payout (0 deduction on order_settlements)
    await database.collection("order_settlements").insert_one(
        {
            "_id": f"stl-{order_id}",
            "orderId": order_id,
            "partnerId": "prt-gl-1",
            "partnerNetEarning": 175.29,
            "platformCommission": 62.25,
            "commissionGst": 11.21,
            "tdsDeduction": 0.25,
            "tcsDeduction": 0.0,
        }
    )
    gw_res = await unified_finance_service.process_refund(
        order_id=order_id,
        refund_amount=50.0,
        reason="Late delivery courtesy credit",
        refund_attribution="platform_goodwill",
        admin_id="admin-1",
    )
    assert gw_res["refundAttribution"] == "platform_goodwill"
    assert gw_res["creditNote"]["reversedPartnerNet"] == 0.0
    assert gw_res["creditNote"]["partnerPayoutProtected"] is True
    stl_after_gw = await database.find_one("order_settlements", {"orderId": order_id})
    assert float(stl_after_gw["partnerNetEarning"]) == 175.29
    bal_after = await general_ledger_service.verify_order_ledger_balance(order_id)
    assert bal_after["balanced"] is True


@pytest.mark.asyncio
async def test_loyalty_below_5_inr_ineligible_and_plus_savings_banner_zero_leak():
    """Never issue ₹0 / sub-₹5 scratch card; return positive Plus delivery savings banner cleanly."""
    from app.db.loyalty_repositories import LOYALTY_CAMPAIGN, LOYALTY_SCRATCH_CARDS, loyalty_repository

    await database.collection(LOYALTY_CAMPAIGN).delete_many({})
    await database.collection(LOYALTY_SCRATCH_CARDS).delete_many({})
    await database.collection(LOYALTY_CAMPAIGN).insert_one(
        {
            "_id": "global_loyalty_campaign",
            "isActive": True,
            "totalBudgetRupees": 5000.0,
            "committedBudgetRupees": 0.0,
            "pointsPerRupee": 10,
            "minPointsPerCard": 50,
            "maxPointsPerCard": 150,
            "rewardMode": "fixed",
            "fixedPointsPerCard": 100,
            "issueTrigger": "on_delivered",
        }
    )

    cust = User(
        id="cust-plus-sav",
        email="plus@quickpress.in",
        phone="+919999990011",
        display_name="Plus User",
        role=Role.customer,
    )
    await database.collection("users").insert_one({"_id": cust.id, **cust.model_dump()})

    # Realized margin = ₹53 -> max_safe_loyalty_inr = ₹3 (< ₹5 threshold) -> ineligible, no scratch card
    await database.collection("customer_orders").insert_one(
        {
            "_id": "ord-plus-sav-1",
            "code": "QPPLUS5",
            "userId": cust.id,
            "status": "delivered",
            "totals": {"itemsTotal": 249.0, "delivery": 0.0, "handling": 0.0, "grandTotal": 249.0},
            "payment": {"mode": "upi", "paid": True},
            "pricing": {"actualDeliveryFee": 40.0, "deliverySubsidy": 40.0, "isFreeDelivery": True},
            "financialSnapshot": {
                "itemsSubtotal": 249.0,
                "commission": 78.0,
                "deliveryFee": 0.0,
                "platformFee": 0.0,
                "handlingFee": 0.0,
                "deliverySubsidy": 40.0,
                "isFreeDelivery": True,
                "grandTotal": 249.0,
            },
        }
    )
    await database.collection("rides").insert_one(
        {
            "_id": "ride-ps-1",
            "orderId": "ord-plus-sav-1",
            "rideType": "round_trip",
            "singleRiderMode": True,
            "riderEarning": 20.0,
            "roundTripTotalFare": 20.0,
        }
    )
    order_doc = await database.find_one("customer_orders", {"_id": "ord-plus-sav-1"})
    card = await loyalty_repository.issue_order_scratch_card(order_doc, trigger_source="on_delivered")
    assert card is None

    token, _ = create_access_token(user_id=cust.id, role=Role.customer.value)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/api/loyalty/order-card/ord-plus-sav-1", headers={"Authorization": f"Bearer {token}"})
        assert resp.status_code == 200
        body = resp.json()
        _assert_zero_leak(body)
        assert body["eligible"] is False
        assert body["card"] is None
        assert "saved ₹40 on Delivery with QuickPress Plus" in body["plusSavingsBanner"]


@pytest.mark.asyncio
async def test_captain_return_priority_and_pod_opt_out_15pct_alert():
    """Verify 10-min Captain-1 return acceptance boosts priority & pod opt-out >=15% raises Ops alert."""
    now_iso = datetime.now(timezone.utc).isoformat()
    await database.collection("rider_profiles").insert_many(
        [
            {
                "_id": "cap-fast",
                "riderId": "cap-fast",
                "name": "Fast Captain",
                "city": "Kasganj",
                "isOnline": True,
                "status": "active",
                "latitude": 27.8065,
                "longitude": 78.6455,
            },
            {
                "_id": "cap-other",
                "riderId": "cap-other",
                "name": "Closer Captain",
                "city": "Kasganj",
                "isOnline": True,
                "status": "active",
                "latitude": 27.8060,
                "longitude": 78.6450,
            },
        ]
    )
    await database.collection("customer_orders").insert_many(
        [
            {
                "_id": "ord-ret-1",
                "code": "QPRET1",
                "city": "Kasganj",
                "podId": "Soron Gate",
                "status": "ready_for_delivery",
                "originalRiderId": "cap-fast",
                "assignedRiderId": "cap-fast",
                "financialSnapshot": {
                    "itemsSubtotal": 300.0,
                    "commission": 75.0,
                    "platformFee": 15.0,
                    "deliveryFee": 10.0,
                    "riderAmount": 40.0,
                },
            },
            {
                "_id": "ord-opt-alert-2",
                "code": "QPOPT2",
                "city": "Kasganj",
                "podId": "Soron Gate",
                "status": "handover_rider_assigned",
                "originalRiderId": "cap-other",
                "reassignment": {"requestedBy": "cap-other"},
            },
        ]
    )
    await database.collection("rides").insert_one(
        {
            "_id": "ride-ret-1",
            "orderId": "ord-ret-1",
            "orderCode": "QPRET1",
            "rideType": "delivery",
            "status": "DISPATCHED",
            "city": "Kasganj",
            "createdAt": now_iso,
        }
    )

    accepted = await smart_2ride_engine.handle_rider_accept("ride-ret-1", "cap-fast")
    assert float(accepted.get("onTimeReturnBonus") or 0.0) == 5.0

    # Pod opt-out rate for Soron Gate is 1/2 = 50% (>= 15% threshold -> alertTriggered = True)
    pod_report = await smart_2ride_engine.compute_pod_opt_out_rates(threshold_pct=15.0)
    assert pod_report["alertsCount"] >= 1
    assert pod_report["alerts"][0]["podId"] == "Soron Gate"
    assert pod_report["alerts"][0]["alertTriggered"] is True

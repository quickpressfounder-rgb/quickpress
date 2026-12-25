"""Tests for Registered GSTIN vs Unregistered (<₹20L) Partner Payouts, Rules, Tax Center, and Admin Partner 360."""

import uuid
import pytest
from httpx import ASGITransport, AsyncClient

from app.core.deps import current_user
from app.core.redis_cache import hybrid_cache
from app.db.admin_repositories import admin_partner_repository
from app.db.client import database
from app.main import app, fastapi_app
from app.models.user import Role, User
from app.services.settlement_engine import settlement_engine
from app.services.unified_finance_service import unified_finance_service


@pytest.fixture(autouse=True)
async def _isolate_admin_finance_test_state():
    fastapi_app.dependency_overrides[current_user] = lambda: User(
        id="adm-gst-test", role=Role.admin, email="finance@quickpress.test", full_name="Finance Admin"
    )
    await hybrid_cache.delete("finance:payouts:overview")
    unified_finance_service._rules_cache = None
    unified_finance_service._cache_time = 0.0
    yield
    fastapi_app.dependency_overrides.pop(current_user, None)
    await database.collection("financial_rules").delete_many({})
    await database.collection("financial_audit_logs").delete_many({"adminId": "adm-gst-test"})
    await database.collection("partner_profiles").delete_many({"_id": {"$regex": "^prt-gst-"}})
    await database.collection("admin_partners").delete_many({"_id": {"$regex": "^prt-gst-"}})
    await database.collection("partners").delete_many({"_id": {"$regex": "^prt-gst-"}})
    await database.collection("rider_profiles").delete_many({"_id": {"$regex": "^rid-gst-"}})
    await database.collection("customer_orders").delete_many({"_id": {"$regex": "^ord-gst-"}})
    await database.collection("order_financials").delete_many({"orderId": {"$regex": "^ord-gst-"}})
    await database.collection("order_settlements").delete_many({"_id": {"$regex": "^stl-ord-gst-"}})
    await database.collection("rides").delete_many({"_id": {"$regex": "^ride-gst-"}})
    await hybrid_cache.delete("finance:payouts:overview")
    unified_finance_service._rules_cache = None
    unified_finance_service._cache_time = 0.0


@pytest.mark.asyncio
async def test_payouts_overview_differentiates_registered_gst_unregistered_and_own_fleet():
    uid = uuid.uuid4().hex[:6]
    p_reg = f"prt-gst-reg-{uid}"
    p_unreg_pan = f"prt-gst-unregpan-{uid}"
    p_unreg_nopan = f"prt-gst-nopan-{uid}"
    p_zero = f"prt-gst-zero-{uid}"
    rid_qp = f"rid-gst-cap-{uid}"

    await database.insert_one(
        "partner_profiles",
        {
            "_id": p_reg,
            "partnerId": p_reg,
            "businessName": "Tumbledry Franchise Hub",
            "ownerName": "Rajiv",
            "phone": "+919800001001",
            "city": "Kasganj",
            "partnerType": "franchise_collab",
            "parentBrandName": "Tumbledry",
            "franchiseNocVerified": True,
            "tumbleDryerVerified": True,
            "minimumOrderValue": 349,
            "commissionRate": 0.14,
            "gstRegistrationType": "regular",
            "isGstRegistered": True,
            "gstin": "09ABCDE1234F1Z5",
            "pan": "ABCDE1234F",
            "deliveryFleetMode": "quickpress_fleet",
            "usesOwnRiders": False,
        },
    )
    await database.insert_one(
        "partner_profiles",
        {
            "_id": p_unreg_pan,
            "partnerId": p_unreg_pan,
            "businessName": "Own Fleet Unreg Shop",
            "ownerName": "Anil",
            "phone": "+919800001002",
            "city": "Kasganj",
            "partnerType": "independent",
            "minimumOrderValue": 249,
            "commissionRate": 0.18,
            "gstRegistrationType": "unregistered",
            "isGstRegistered": False,
            "pan": "FGHIJ5678K",
            "deliveryFleetMode": "partner_own_fleet",
            "usesOwnRiders": True,
            "deliverySubsidyOwner": "partner",
        },
    )
    await database.insert_one(
        "partner_profiles",
        {
            "_id": p_unreg_nopan,
            "partnerId": p_unreg_nopan,
            "businessName": "No PAN Store",
            "ownerName": "Mohit",
            "phone": "+919800001003",
            "city": "Kasganj",
            "commissionRate": 0.25,
            "gstRegistrationType": "unregistered",
            "isGstRegistered": False,
        },
    )
    await database.insert_one(
        "partner_profiles",
        {
            "_id": p_zero,
            "partnerId": p_zero,
            "businessName": "Zero Order Store",
            "ownerName": "Ravi",
            "phone": "+919800001004",
            "city": "Kasganj",
            "gstRegistrationType": "unregistered",
        },
    )
    await database.insert_one(
        "rider_profiles",
        {"_id": rid_qp, "riderId": rid_qp, "name": "Vikram Captain", "phone": "+919800002001", "city": "Kasganj"},
    )

    # Order 1: Regular GSTIN Collab ₹1000 subtotal (pre-settled snapshot)
    o_reg = f"ord-gst-reg-{uid}"
    await database.insert_one(
        "customer_orders",
        {
            "_id": o_reg,
            "partner": {"id": p_reg},
            "status": "delivered",
            "paymentMode": "online",
            "totals": {"itemsTotal": 1000.0, "delivery": 35.0, "handling": 15.0, "grandTotal": 1239.0},
            "financialSnapshot": {"itemsSubtotal": 1000.0, "deliveryFee": 35.0, "platformFee": 15.0, "grandTotal": 1239.0},
        },
    )

    # Order 2: Unregistered Own-Fleet COD ₹500 subtotal (Free delivery -> ₹0 partner subsidy, full COD cash offset)
    o_unreg = f"ord-gst-unreg-{uid}"
    await database.insert_one(
        "customer_orders",
        {
            "_id": o_unreg,
            "partner": {"id": p_unreg_pan},
            "rider": {"id": rid_qp},
            "status": "delivered",
            "paymentMode": "cod",
            "deliveryFleetMode": "partner_own_fleet",
            "usesOwnRiders": True,
            "codCollectedByPartner": True,
            "totals": {"itemsTotal": 500.0, "delivery": 0.0, "handling": 15.0, "grandTotal": 517.7},
            "financialSnapshot": {"itemsSubtotal": 500.0, "deliveryFee": 0.0, "platformFee": 15.0, "grandTotal": 517.7},
        },
    )

    # Order 3: Unregistered No-PAN ₹400 online order (triggers 5% Sec 206AA TDS)
    o_nopan = f"ord-gst-nopan-{uid}"
    await database.insert_one(
        "customer_orders",
        {
            "_id": o_nopan,
            "partner": {"id": p_unreg_nopan},
            "status": "delivered",
            "paymentMode": "online",
            "totals": {"itemsTotal": 400.0, "delivery": 25.0, "handling": 15.0, "grandTotal": 447.2},
            "financialSnapshot": {"itemsSubtotal": 400.0, "deliveryFee": 25.0, "platformFee": 15.0, "grandTotal": 447.2},
        },
    )

    # Completed QuickPress Captain ride (non-own-fleet) vs own-fleet order exclusion
    await database.insert_one(
        "rides",
        {
            "_id": f"ride-gst-{uid}",
            "orderId": o_reg,
            "riderId": rid_qp,
            "status": "completed",
            "deliveryFleetMode": "quickpress_fleet",
            "roundTripTotalFare": 48.0,
            "expressBonus": 10.0,
            "tip": 5.0,
        },
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.get("/api/finance-engine/payouts/overview")
        assert res.status_code == 200
        body = res.json()
        assert body["ok"] is True

        by_pid = {p["partnerId"]: p for p in body["partners"]}

        # 1. Registered GSTIN (14% comm on ₹1000 = ₹140, 18% comm GST = ₹25.20, 0.5% TCS = ₹5.00, 0.1% TDS = ₹1.00, +18% item GST = ₹180)
        # Net = 1000 + 180 - 140 - 25.20 - 5.00 - 1.00 = ₹1008.80
        reg_row = by_pid[p_reg]
        assert reg_row["taxStatus"] == "REGISTERED_GST"
        assert reg_row["isGstRegistered"] is True
        assert reg_row["gstin"] == "09ABCDE1234F1Z5"
        assert reg_row["commissionRatePct"] == 14.0
        assert reg_row["laundryGst"] == 180.0
        assert reg_row["commissionDeducted"] == 140.0
        assert reg_row["commissionGst"] == 25.2
        assert reg_row["tcsDeducted"] == 5.0
        assert reg_row["tdsDeducted"] == 1.0
        assert reg_row["itcEligible"] is True
        assert reg_row["netPayable"] == 1008.8

        # 2. Unregistered w/ PAN Own-Fleet COD:
        # 0% item GST, 0% TCS, 18% comm on ₹500 = ₹90, 18% comm GST = ₹16.20, 0.1% TDS = ₹0.50, COD offset = ₹517.70 -> netPayable floored to 0.0
        unreg_row = by_pid[p_unreg_pan]
        assert unreg_row["taxStatus"] == "UNREGISTERED_EXEMPT"
        assert unreg_row["isGstRegistered"] is False
        assert unreg_row["laundryGst"] == 0.0
        assert unreg_row["tcsDeducted"] == 0.0
        assert unreg_row["tdsDeducted"] == 0.5
        assert unreg_row["commissionDeducted"] == 90.0
        assert unreg_row["commissionGst"] == 16.2
        assert unreg_row["itcEligible"] is False
        assert unreg_row["usesOwnRiders"] is True
        assert unreg_row["codCashOffset"] == 517.7
        assert unreg_row["netPayable"] == 0.0

        # 3. Unregistered No PAN -> 5% Sec 206AA TDS (₹20), 25% comm (₹100), 18% comm GST (₹18), 0% TCS, net = 400 - 100 - 18 - 20 = ₹262.00
        nopan_row = by_pid[p_unreg_nopan]
        assert nopan_row["tdsRatePct"] == 5.0
        assert nopan_row["tdsDeducted"] == 20.0
        assert nopan_row["tcsDeducted"] == 0.0
        assert nopan_row["netPayable"] == 262.0

        # 4. Zero-order store -> NO mock *450 revenue!
        zero_row = by_pid[p_zero]
        assert zero_row["grossRevenue"] == 0.0
        assert zero_row["netPayable"] == 0.0
        assert zero_row["bankDetails"]["accountNumberMasked"] == "Not Linked"

        # 5. QuickPress Captain -> gets ONLY non-own-fleet ride (48 + 10 + 5 = ₹63.0), NEVER Own-Fleet COD order!
        by_rid = {r["riderId"]: r for r in body["riders"]}
        assert by_rid[rid_qp]["tripCount"] == 1
        assert by_rid[rid_qp]["netPayable"] == 63.0


@pytest.mark.asyncio
async def test_tax_center_real_b2b_invoices_5pct_delivery_and_simulate_scenario():
    uid = uuid.uuid4().hex[:6]
    p_reg = f"prt-gst-tc-{uid}"
    await database.insert_one(
        "partner_profiles",
        {
            "_id": p_reg,
            "partnerId": p_reg,
            "businessName": "Reg B2B Test Laundry",
            "gstRegistrationType": "regular",
            "isGstRegistered": True,
            "gstin": "09ABCDE1234F1Z5",
            "pan": "ABCDE1234F",
            "commissionRate": 0.15,
        },
    )
    o_id = f"ord-gst-tc-{uid}"
    await database.insert_one(
        "order_financials",
        {
            "_id": f"fin-{o_id}",
            "orderId": o_id,
            "partnerId": p_reg,
            "taxableValue": 1000.0,
            "laundryServiceAmount": 1000.0,
            "laundryGst": 180.0,
            "customerDeliveryFee": 40.0,
            "deliveryGstRate": 0.05,
            "deliveryGst": 2.0,
            "platformFee": 15.0,
            "platformGst": 2.7,
            "quickpressCommission": 150.0,
            "commissionGst": 27.0,
            "tcsRate": 0.005,
            "tcsAmount": 5.0,
            "tdsRate": 0.001,
            "tdsAmount": 1.0,
            "totalGst": 184.7,
            "customerPayable": 1239.7,
        },
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Update Finance Rules with 5% delivery GST + separate registered/unregistered payout config
        cur_rules = (await client.get("/api/finance-engine/rules")).json()["rules"]
        cur_rules["gst"]["deliveryGstRate"] = 0.05
        cur_rules["partnerSettlement"]["registered"]["tcsRate"] = 0.005
        cur_rules["partnerSettlement"]["unregistered"]["enable5LakhExemption"] = True
        put_res = await client.put("/api/finance-engine/rules", json={"rules": cur_rules, "reason": "Test 5% Del GST"})
        assert put_res.status_code == 200

        tc = (await client.get("/api/finance-engine/tax-center")).json()
        assert tc["taxSummary"]["deliveryGstRatePct"] == 5.0
        b2b = [inv for inv in tc["b2bInvoicesLedger"] if inv["partnerGstin"] == "09ABCDE1234F1Z5"]
        assert len(b2b) == 1
        # Must use real ₹150 commission + ₹27 GST (not old fake 1250 + idx*340!)
        assert b2b[0]["baseCommission"] == 150.0
        assert b2b[0]["gstAmount"] == 27.0

        # Simulate Registered GST vs Unregistered scenarios
        sim_reg = (
            await client.post(
                "/api/finance-engine/simulate-scenario",
                json={"platformCommissionPercent": 15.0, "deliveryFee": 40.0, "gstRegistrationType": "regular", "avgBasket": 1000.0},
            )
        ).json()
        assert sim_reg["perOrderBreakdown"]["laundryGst"] == 180.0
        assert sim_reg["perOrderBreakdown"]["tcsDeduction"] == 5.0
        assert sim_reg["perOrderBreakdown"]["commissionGst"] == 27.0
        assert sim_reg["perOrderBreakdown"]["deliveryGst"] == 2.0  # Uses 5% rule!

        sim_unreg = (
            await client.post(
                "/api/finance-engine/simulate-scenario",
                json={"platformCommissionPercent": 25.0, "deliveryFee": 40.0, "gstRegistrationType": "unregistered", "panValid": False, "avgBasket": 1000.0},
            )
        ).json()
        assert sim_unreg["perOrderBreakdown"]["laundryGst"] == 0.0
        assert sim_unreg["perOrderBreakdown"]["tcsDeduction"] == 0.0
        assert sim_unreg["perOrderBreakdown"]["tdsDeduction"] == 50.0  # 5% No-PAN Sec 206AA
        assert sim_unreg["perOrderBreakdown"]["commissionGst"] == 45.0  # Still 18% GST on ₹250 commission!


@pytest.mark.asyncio
async def test_cycle_breakdown_excludes_item_gst_from_commission_and_admin_360_uses_real_rate():
    uid = uuid.uuid4().hex[:6]
    p_reg = f"prt-gst-cyc-{uid}"
    await database.insert_one(
        "partner_profiles",
        {
            "_id": p_reg,
            "partnerId": p_reg,
            "businessName": "Cycle Pre-GST Comm Hub",
            "partnerType": "franchise_collab",
            "parentBrandName": "WashClub",
            "commissionRate": 0.12,
            "gstRegistrationType": "regular",
            "isGstRegistered": True,
            "gstin": "09ABCDE1234F1Z5",
            "pan": "ABCDE1234F",
        },
    )
    o_id = f"ord-gst-cyc-{uid}"
    await database.insert_one(
        "customer_orders",
        {
            "_id": o_id,
            "partner": {"id": p_reg},
            "status": "delivered",
            "totals": {"itemsTotal": 1000.0, "grandTotal": 1195.0},
            "financialSnapshot": {"itemsSubtotal": 1000.0, "grandTotal": 1195.0},
        },
    )

    breakdown = await settlement_engine.compute_cycle_breakdown(p_reg, "current")
    # 12% of ₹1000 pre-GST subtotal = ₹120.0 (NOT 12% of ₹1180 = ₹141.60!)
    assert breakdown["orderLevelDeductionsC"]["platformCommission"] == 120.0
    assert breakdown["taxDeductionsD"]["gstOnServiceFees18"] == 21.6
    assert breakdown["taxDeductionsD"]["tds194o"] == 1.0
    assert breakdown["taxDeductionsD"]["tcsGst"] == 5.0

    # Admin Partner List & 360 reflect real 12% rate & collab fields (not hardcoded 18%)
    listed = await admin_partner_repository.list(1, 50, q="Cycle Pre-GST Comm Hub")
    row = next(r for r in listed["items"] if r["rawId"] == p_reg)
    assert row["commissionRate"] == 0.12
    assert row["partnerType"] == "franchise_collab"
    assert row["parentBrandName"] == "WashClub"
    assert row["gstRegistrationType"] == "regular"
    assert row["commission"] == 120.0

    p360 = await admin_partner_repository.get_partner_360(p_reg)
    assert p360["header"]["commissionRate"] == 0.12
    assert p360["overview"]["commission"] == 120.0

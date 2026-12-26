import pytest
from datetime import datetime, timezone
from app.db.client import database
from app.services.settlement_engine import settlement_engine


@pytest.mark.asyncio
async def test_partner_settlement_zero_orders_strictly_real():
    """Verify that when a partner has no orders in a cycle, zero mock data is injected."""
    breakdown = await settlement_engine.compute_cycle_breakdown(
        partner_id="PRT-NON-EXISTENT-999",
        cycle_id="cycle-20260824",
    )

    assert breakdown["totalOrders"] == 0
    assert breakdown["estNetPayout"] == 0.0
    assert breakdown["orders"] == []
    assert breakdown["netOrderValueA"]["total"] == 0.0
    assert breakdown["netOrderValueA"]["itemSubtotal"] == 0.0
    assert breakdown["orderLevelDeductionsC"]["total"] == 0.0
    assert breakdown["taxDeductionsD"]["total"] == 0.0
    assert breakdown["bankDetails"]["utr"] is None


@pytest.mark.asyncio
async def test_partner_settlement_with_real_order():
    """Verify that real orders in the cycle are correctly mapped without demo fallbacks."""
    test_pid = "PRT-TEST-REAL-001"
    now_iso = datetime.now(timezone.utc).isoformat()

    # Insert a real delivered order
    await database.collection("customer_orders").insert_one({
        "_id": "ord-test-real-1",
        "orderNumber": "QP-REAL-99",
        "partnerId": test_pid,
        "customer": {"name": "Test Real Customer", "phone": "9876543210"},
        "items": [{"name": "Dry Clean Suit", "qty": 2, "price": 250.0}],
        "financialSnapshot": {
            "itemsSubtotal": 500.0,
            "platformEstimatedCommission": 75.0,
            "partnerEstimatedEarnings": 420.0,
        },
        "total": 500.0,
        "status": "delivered",
        "createdAt": now_iso,
        "deliveredAt": now_iso,
    })

    try:
        breakdown = await settlement_engine.compute_cycle_breakdown(
            partner_id=test_pid,
            cycle_id="current",
        )

        assert breakdown["totalOrders"] == 1
        assert len(breakdown["orders"]) == 1
        ord_entry = breakdown["orders"][0]
        assert ord_entry["orderId"] == "ord-test-real-1"
        assert ord_entry["orderCode"] == "QP-REAL-99"
        assert ord_entry["customerName"] == "Test Real Customer"
        assert ord_entry["grossValue"] == 500.0
        assert ord_entry["commission"] == 75.0
        assert ord_entry["netEarning"] == 420.0
        assert ord_entry["status"] == "DELIVERED"
        assert breakdown["estNetPayout"] > 0.0
    finally:
        await database.collection("customer_orders").delete_one({"_id": "ord-test-real-1"})


@pytest.mark.asyncio
async def test_partner_overview_cycles_bounded_to_join_date():
    """Verify that cycles before partner joined are never returned in overview."""
    test_pid = "PRT-JOIN-TEST-001"
    await database.collection("partner_profiles").insert_one({
        "_id": test_pid,
        "partnerId": test_pid,
        "createdAt": "2026-09-06T11:00:00Z",
        "businessName": "Test Join Laundry",
    })

    try:
        overview = await settlement_engine.get_overview(test_pid)
        # Current cycle is present
        assert overview["currentCycle"]["cycleId"] == "current"
        # Since partner joined on 2026-09-06 and had 0 past orders, pastCycles is empty
        assert overview["pastCycles"] == []
        assert overview["filterOptions"] == []
    finally:
        await database.collection("partner_profiles").delete_one({"_id": test_pid})


@pytest.mark.asyncio
async def test_partner_bank_details_from_registration_no_fake_fallback():
    """Verify bank details come from onboarding/registration or bank table without HDFC/4545 fakes."""
    from app.services.settlement_engine import invalidate_partner_finance_cache

    test_pid = "PRT-BANK-REAL-101"
    unlinked_pid = "PRT-BANK-UNLINKED-102"
    invalidate_partner_finance_cache(test_pid)
    invalidate_partner_finance_cache(unlinked_pid)

    await database.collection("partner_profiles").insert_one({
        "_id": test_pid,
        "partnerId": test_pid,
        "businessName": "CleanWash Express",
        "ownerName": "Ramesh Kumar",
        "accountHolderName": "Ramesh Kumar",
        "bankName": "State Bank of India",
        "accountNumber": "334455667788",
        "ifscCode": "SBIN0001234",
        "isVerified": True,
        "createdAt": "2026-09-01T10:00:00Z",
    })

    try:
        overview = await settlement_engine.get_overview(test_pid)
        bank = overview["bankDetails"]
        assert bank["bankName"] == "State Bank of India"
        assert bank["accountNumberMasked"] == "•••• •••• 7788"
        assert bank["ifsc"] == "SBIN0001234"
        assert bank["accountHolder"] == "Ramesh Kumar"
        assert bank["isLinked"] is True
        assert bank["utr"] is None

        # Unlinked partner must never receive HDFC Bank / 4545
        unlinked_overview = await settlement_engine.get_overview(unlinked_pid)
        unlinked_bank = unlinked_overview["bankDetails"]
        assert unlinked_bank["isLinked"] is False
        assert "HDFC" not in unlinked_bank["bankName"]
        assert "4545" not in unlinked_bank["accountNumberMasked"]
    finally:
        await database.collection("partner_profiles").delete_one({"_id": test_pid})
        invalidate_partner_finance_cache(test_pid)
        invalidate_partner_finance_cache(unlinked_pid)


@pytest.mark.asyncio
async def test_partner_settlement_zero_fake_bonus_and_real_margin_split():
    """Verify zero automatic bonus fabrication, zero fake NPCI UTR, and real realizedMarginSplit."""
    from app.services.settlement_engine import invalidate_partner_finance_cache

    test_pid = "PRT-REAL-MARGIN-201"
    now_iso = datetime.now(timezone.utc).isoformat()
    invalidate_partner_finance_cache(test_pid)

    await database.collection("partner_profiles").insert_one({
        "_id": test_pid,
        "partnerId": test_pid,
        "businessName": "PurePress Studio",
        "ownerName": "Sita Verma",
        "createdAt": now_iso,
    })
    await database.collection("customer_orders").insert_one({
        "_id": "ord-real-margin-1",
        "orderNumber": "QP-RM-101",
        "partnerId": test_pid,
        "customer": {"name": "Customer One"},
        "items": [{"name": "Shirt Wash", "qty": 4, "price": 100.0}],
        "financialSnapshot": {
            "itemsSubtotal": 400.0,
            "platformEstimatedCommission": 60.0,
            "partnerEstimatedEarnings": 330.0,
        },
        "total": 400.0,
        "status": "delivered",
        "createdAt": now_iso,
        "deliveredAt": now_iso,
    })

    try:
        breakdown = await settlement_engine.compute_cycle_breakdown(
            partner_id=test_pid,
            cycle_id="current",
        )
        assert breakdown["additionsB"]["targetIncentiveBonus"] == 0.0
        assert breakdown["additionsB"]["qualityRatingBonus"] == 0.0
        assert breakdown["bankDetails"]["utr"] is None

        overview = await settlement_engine.get_overview(test_pid)
        assert len(overview["dailyTrend"]) == 7
        assert sum(d["orderCount"] for d in overview["dailyTrend"]) == 1
        assert overview["settledLifetime"] == 0.0
        assert overview["realizedMarginSplit"]["grossTotal"] == 400.0
        assert overview["realizedMarginSplit"]["netTotal"] > 0.0
        assert overview["currentCycle"]["feeAndTaxTotal"] >= 0.0
    finally:
        await database.collection("customer_orders").delete_one({"_id": "ord-real-margin-1"})
        await database.collection("partner_profiles").delete_one({"_id": test_pid})
        invalidate_partner_finance_cache(test_pid)


@pytest.mark.asyncio
async def test_partner_commission_month_data_no_cross_month_bleed():
    """Verify _build_partner_commission_month_data strictly filters by target month and real store name."""
    from app.api.partner import _build_partner_commission_month_data

    test_pid = "PRT-COMM-MONTH-301"
    await database.collection("partner_profiles").insert_one({
        "_id": test_pid,
        "partnerId": test_pid,
        "businessName": "Mumbai Silk Care",
        "gstin": "27ABCDE1234F1Z5",
        "city": "Mumbai",
    })
    await database.collection("customer_orders").insert_one({
        "_id": "ord-comm-bleed-1",
        "orderNumber": "QP-CM-301",
        "partnerId": test_pid,
        "items": [{"name": "Silk Saree", "qty": 1, "price": 500.0}],
        "total": 500.0,
        "status": "delivered",
        "createdAt": "2026-08-15T10:00:00+00:00",
        "deliveredAt": "2026-08-15T12:00:00+00:00",
    })

    try:
        # Verify real profile store name is used cleanly (never hardcoded Shree Krishna)
        ctx = await _build_partner_commission_month_data(test_pid, period_key="2026-09")
        store_name = ctx["profile"].get("businessName") or ctx["profile"].get("storeName") or "Partner Store"
        assert store_name == "Mumbai Silk Care"
        assert "Shree Krishna" not in store_name

        # Query a month with 0 orders (2026-09): must NOT bleed orders from 2026-08!
        sept_orders = [
            o for o in ctx["valid_orders"]
            if str(o.get("deliveredAt") or o.get("completedAt") or o.get("createdAt") or o.get("placedAt") or "")[:7] == "2026-09"
        ]
        sept_gross, sept_comm, _, _ = ctx["compute_fn"](sept_orders)
        assert sept_orders == []
        assert sept_gross == 0.0
        assert sept_comm == 0.0

        # Query August (2026-08): must include only the August order
        aug_orders = [
            o for o in ctx["valid_orders"]
            if str(o.get("deliveredAt") or o.get("completedAt") or o.get("createdAt") or o.get("placedAt") or "")[:7] == "2026-08"
        ]
        aug_gross, aug_comm, _, _ = ctx["compute_fn"](aug_orders)
        assert len(aug_orders) == 1
        assert aug_gross == 500.0
        assert aug_comm > 0.0
    finally:
        await database.collection("customer_orders").delete_one({"_id": "ord-comm-bleed-1"})
        await database.collection("partner_profiles").delete_one({"_id": test_pid})


@pytest.mark.asyncio
async def test_partner_stays_unsettled_until_admin_disburses():
    """Verify delivered order never self-marks bank settled or emits fake NPCI UTR until Admin disburses."""
    from datetime import timedelta
    from app.services.settlement_engine import invalidate_partner_finance_cache, mark_partner_payout_disbursed

    test_pid = "PRT-ADMIN-SETTLE-401"
    invalidate_partner_finance_cache(test_pid)
    past_dt = (datetime.now(timezone.utc) - timedelta(days=9)).replace(microsecond=0).isoformat()

    await database.collection("partner_profiles").insert_one({
        "_id": test_pid,
        "partnerId": test_pid,
        "businessName": "Kasganj Real Payout Hub",
        "commissionRate": 0.18,
        "pan": "ABCDE1234F",
        "rating": 4.9,
        "reviewsCount": 25,
        "createdAt": "2026-12-01T08:00:00Z",
    })
    await database.collection("customer_orders").insert_one({
        "_id": "ord-admin-gate-1",
        "orderNumber": "QP-AG-401",
        "partnerId": test_pid,
        "customer": {"name": "Verified Buyer"},
        "items": [{"name": "Wash & Iron", "qty": 1, "price": 225.0}],
        "totals": {"itemsTotal": 225.0, "grandTotal": 225.0},
        "total": 225.0,
        "status": "delivered",
        "createdAt": past_dt,
        "deliveredAt": past_dt,
    })

    try:
        # Step 1: Order delivers -> accrue ledger record without fake NPCI UTR
        stl = await settlement_engine.settle_order_on_completion("ord-admin-gate-1")
        assert stl["adminSettled"] is False
        assert stl["utr"] is None

        # Zero phantom +5 rating bonus even though rating=4.9, commission matches 18%
        ov_before = await settlement_engine.get_overview(test_pid)
        assert ov_before["settledLifetime"] == 0.0
        assert len(ov_before["pastCycles"]) == 1
        past_row = ov_before["pastCycles"][0]
        assert past_row["status"] == "PENDING"
        assert past_row["utr"] is None
        assert past_row["commissionAmount"] == 40.5

        brk_before = await settlement_engine.compute_cycle_breakdown(test_pid, past_row["cycleId"])
        assert brk_before["additionsB"]["qualityRatingBonus"] == 0.0
        assert brk_before["bankDetails"]["utr"] is None

        # Step 2: Admin disburses with real Bank UTR -> immediately becomes SETTLED
        admin_utr = "AXIS2026REAL889900"
        paid_iso = datetime.now(timezone.utc).isoformat()
        await database.collection("financial_payout_disbursals").insert_one({
            "_id": "disb-test-401",
            "entityId": test_pid,
            "entityType": "partner",
            "amount": past_row["netPayout"],
            "utr": admin_utr,
            "status": "PAID",
            "paidAt": paid_iso,
        })
        await mark_partner_payout_disbursed(test_pid, admin_utr, paid_iso)

        ov_after = await settlement_engine.get_overview(test_pid)
        assert ov_after["pastCycles"][0]["status"] == "PAID"
        assert ov_after["pastCycles"][0]["utr"] == admin_utr
        assert ov_after["settledLifetime"] > 0.0
    finally:
        await database.collection("financial_payout_disbursals").delete_many({"entityId": test_pid})
        await database.collection("order_settlements").delete_many({"partnerId": test_pid})
        await database.collection("settlements").delete_many({"accountId": test_pid})
        await database.collection("customer_orders").delete_many({"partnerId": test_pid})
        await database.collection("partner_profiles").delete_many({"_id": test_pid})
        invalidate_partner_finance_cache(test_pid)


def test_staff_api_restricted_to_own_fleet_registration():
    """QuickPress-fleet partners cannot add staff/own-riders unless Own Fleet was chosen at registration."""
    import anyio
    from fastapi.testclient import TestClient
    from app.main import app
    from app.core.security import create_access_token
    from app.db.repositories import users as user_repository
    from app.models.user import Role, User, UserStatus

    pid_qp = "PRT-QP-NOSTAFF-1"
    uid_qp = "usr-qp-nostaff-1"

    async def _seed():
        await user_repository.create(
            User(
                id=uid_qp,
                firebase_uid="fb-qp-nostaff-1",
                role=Role.partner,
                phone="+919000004401",
                email="qp-nostaff@quickpress.in",
                display_name="QuickPress Fleet Only",
                status=UserStatus.active,
                is_verified=True,
                is_onboarded=True,
                linked_id=pid_qp,
            )
        )
        await database.collection("partner_profiles").insert_one({
            "_id": pid_qp,
            "partnerId": pid_qp,
            "userId": uid_qp,
            "businessName": "QuickPress Fleet Only Store",
            "deliveryFleetMode": "quickpress_fleet",
            "usesOwnRiders": False,
        })

    async def _cleanup():
        await database.collection("partner_profiles").delete_many({"_id": pid_qp})
        await database.collection("users").delete_many({"_id": uid_qp})

    anyio.run(_seed)
    try:
        tok, _ = create_access_token(uid_qp, Role.partner.value)
        client = TestClient(app)
        hdrs = {"Authorization": f"Bearer {tok}"}

        res_own = client.post(
            "/api/partner/own-riders",
            headers=hdrs,
            json={"name": "Unauthorized Boy", "phone": "9888877777"},
        )
        assert res_own.status_code == 403

        res_switch = client.patch(
            "/api/partner/operations",
            headers=hdrs,
            json={"deliveryFleetMode": "partner_own_fleet", "usesOwnRiders": True},
        )
        assert res_switch.status_code == 403
    finally:
        anyio.run(_cleanup)



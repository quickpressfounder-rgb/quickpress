"""End-to-end integration tests for Unified Finance Rules modules #1, #2, #3, #4, and #6."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.order_repositories import order_repository
from app.db.partner_repositories import partner_order_repository
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus
from app.services.commission_engine import commission_engine
from app.services.marketplace_tax_service import (
    compute_option_a_tax_and_settlement,
    resolve_new_store_reserve_hold,
    resolve_own_fleet_delivery_payout,
)
from app.services.settlement_engine import invalidate_partner_finance_cache, settlement_engine
from app.services.smart_2ride_engine import smart_2ride_engine
from app.services.unified_finance_service import unified_finance_service


def _auth(user: User) -> dict[str, str]:
    token, _ = create_access_token(user.id, user.role.value)
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture()
def client():
    with TestClient(create_app()) as test_client:
        yield test_client


@pytest.fixture()
def preserve_rules_snapshot(client):
    """Snapshot live unified rules & admin_settings.platform and restore cleanly after each test."""
    orig_rules = client.portal.call(unified_finance_service.get_active_rules, True)
    orig_admin_settings = client.portal.call(database.find_one, "admin_settings", {"_id": "platform"})
    yield orig_rules
    client.portal.call(
        unified_finance_service.update_rules,
        orig_rules,
        "test_teardown",
        "Restore rules after finance wiring test",
    )
    if isinstance(orig_admin_settings, dict):
        restore_doc = {k: v for k, v in orig_admin_settings.items() if k != "_id"}
        client.portal.call(
            database.collection("admin_settings").update_one,
            {"_id": "platform"},
            {"$set": restore_doc},
            True,
        )


def test_cod_float_persistence_sync_and_dispatch_block(client, preserve_rules_snapshot):
    adm_headers = _auth(
        client.portal.call(
            user_repository.create,
            User(
                id=f"adm-fw-{uuid.uuid4().hex[:6]}",
                firebase_uid=f"fb-adm-fw-{uuid.uuid4().hex[:6]}",
                role=Role.admin,
                phone=f"+9191{uuid.uuid4().int % 10**8:08d}",
                email=f"adm-fw-{uuid.uuid4().hex[:6]}@quickpress.in",
                display_name="Finance Wiring Admin",
                status=UserStatus.active,
                is_verified=True,
                is_onboarded=True,
            ),
        )
    )
    suffix = uuid.uuid4().hex[:6]
    rider_id = f"rid-fw-{suffix}"
    rider_user = client.portal.call(
        user_repository.create,
        User(
            id=rider_id,
            firebase_uid=f"fb-rid-fw-{suffix}",
            role=Role.rider,
            phone=f"+9193{uuid.uuid4().int % 10**8:08d}",
            email=f"rid-fw-{suffix}@quickpress.in",
            display_name="Float Test Captain",
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        ),
    )
    rider_headers = _auth(rider_user)

    async def _seed_rider(floating_cash: float):
        await database.collection("rider_profiles").update_one(
            {"_id": rider_id},
            {
                "$set": {
                    "_id": rider_id,
                    "id": rider_id,
                    "riderId": rider_id,
                    "userId": rider_id,
                    "fullName": "Float Test Captain",
                    "phone": rider_user.phone,
                    "city": "Kasganj",
                    "status": "approved",
                    "isVerified": True,
                    "isOnline": True,
                    "lat": 27.8083,
                    "lng": 78.6477,
                    "floatingCash": floating_cash,
                    "cashInHand": floating_cash,
                }
            },
            upsert=True,
        )

    try:
        # 1. Update finance rules via live Admin HTTP endpoint & check round-trip GET + admin_settings sync
        put_res = client.put(
            "/api/finance-engine/rules",
            headers=adm_headers,
            json={
                "codFloat": {
                    "maxCodLimit": 2500.0,
                    "warningThresholdPercent": 80.0,
                    "autoBlockDispatchEnabled": True,
                    "settlementAutoRecoveryEnabled": True,
                    "depositGraceHours": 12,
                },
                "slaEscalation": {
                    "storeAcceptTimeoutMinutes": 10,
                    "autoReassignOnTimeout": True,
                    "timeoutActionMode": "reassign_and_fine",
                    "readyHandoverSlaHours": 18,
                    "expressReadySlaHours": 4,
                    "autoDeductLatePenaltyInSettlement": True,
                    "maxUnpenalizedRejectionsPerMonth": 1,
                },
                "ownFleet": {
                    "paidDeliveryPartnerPassThroughPercent": 80.0,
                    "freeDeliveryMaxSubsidyCapInr": 40.0,
                    "commissionAppliesOnDeliveryFee": False,
                    "autoDeductCodCollectedByOwnRider": True,
                },
                "discount": {
                    "couponFundingSource": "SHARED_SPLIT",
                    "platformCouponSharePercent": 60.0,
                    "maxPromoDiscountCapPerOrder": 150.0,
                    "collabMaxPromoDiscountCap": 120.0,
                    "referralRewardSponsor": "SHARED_SPLIT",
                },
                "partnerSettlement": {
                    "newStoreReserve": {
                        "enabled": False,
                        "reservePercent": 12.0,
                        "holdDays": 4,
                        "applyForFirstOrders": 10,
                        "minCompletedOrdersToUnlock": 10,
                    }
                },
            },
        )
        assert put_res.status_code == 200, put_res.text

        get_res = client.get("/api/finance-engine/rules", headers=adm_headers)
        assert get_res.status_code == 200
        rules = get_res.json().get("rules") or get_res.json()
        assert rules["codFloat"]["maxCodLimit"] == 2500.0
        assert rules["codFloat"]["depositGraceHours"] == 12
        assert rules["slaEscalation"]["maxUnpenalizedRejectionsPerMonth"] == 1
        assert rules["ownFleet"]["paidDeliveryPartnerPassThroughPercent"] == 80.0
        assert rules["discount"]["couponFundingSource"] == "SHARED_SPLIT"
        assert rules["discount"]["platformCouponSharePercent"] == 60.0
        assert rules["partnerSettlement"]["newStoreReserve"]["reservePercent"] == 12.0

        adm_set = client.portal.call(database.find_one, "admin_settings", {"_id": "platform"})
        assert float(adm_set["maxCodLimit"]) == 2500.0
        assert float(adm_set["codWarningThresholdPercent"]) == 80.0
        assert adm_set["codAutoBlockDispatch"] is True
        assert int(adm_set["codDepositGraceHours"]) == 12

        # 2. Rider at ₹2100 (>= 80% of ₹2500 = ₹2000) gets near-limit warning, still dispatch-eligible
        client.portal.call(_seed_rider, 2100.0)
        fc_near = client.get("/api/rider/floating-cash", headers=rider_headers)
        assert fc_near.status_code == 200
        fc_near_json = fc_near.json()
        assert fc_near_json["isNearLimit"] is True
        assert fc_near_json["isBlocked"] is False
        assert fc_near_json["warningThresholdAmount"] == 2000.0
        assert fc_near_json["depositGraceHours"] == 12

        eligible_near = client.portal.call(
            smart_2ride_engine.find_ranked_eligible_riders,
            27.8083,
            78.6477,
            10.0,
            "Kasganj",
            [],
            None,
            True,
        )
        assert any(str(r.get("_id")) == rider_id for r, _ in eligible_near)

        # 3. Rider hits ₹2600 (>= ₹2500 cap) -> blocked in /floating-cash AND excluded from dispatch
        client.portal.call(_seed_rider, 2600.0)
        fc_blocked = client.get("/api/rider/floating-cash", headers=rider_headers).json()
        assert fc_blocked["isBlocked"] is True
        assert fc_blocked["remainingLimit"] == 0.0

        eligible_blocked = client.portal.call(
            smart_2ride_engine.find_ranked_eligible_riders,
            27.8083,
            78.6477,
            10.0,
            "Kasganj",
            [],
            None,
            True,
        )
        assert not any(str(r.get("_id")) == rider_id for r, _ in eligible_blocked)

        # 4. Disabling autoBlockDispatchEnabled permits dispatch & clears isBlocked
        client.put(
            "/api/finance-engine/rules",
            headers=adm_headers,
            json={"codFloat": {"autoBlockDispatchEnabled": False}},
        )
        fc_unblocked = client.get("/api/rider/floating-cash", headers=rider_headers).json()
        assert fc_unblocked["isBlocked"] is False
        eligible_unblocked = client.portal.call(
            smart_2ride_engine.find_ranked_eligible_riders,
            27.8083,
            78.6477,
            10.0,
            "Kasganj",
            [],
            None,
            True,
        )
        assert any(str(r.get("_id")) == rider_id for r, _ in eligible_unblocked)
    finally:
        async def _cleanup():
            await database.collection("rider_profiles").delete_many({"_id": rider_id})
            await database.collection("users").delete_many({"_id": rider_id})

        client.portal.call(_cleanup)


def test_sla_rejection_threshold_and_settlement_auto_deduction(client, preserve_rules_snapshot):
    suffix = uuid.uuid4().hex[:6]
    pid = f"prt-sla-{suffix}"
    o_rej_1 = f"ord-rej1-{suffix}"
    o_rej_2 = f"ord-rej2-{suffix}"
    o_deliv = f"ord-deliv-{suffix}"
    now_iso = datetime.now(timezone.utc).isoformat()

    async def _run():
        await unified_finance_service.update_rules(
            {
                "slaEscalation": {
                    "timeoutActionMode": "reassign_and_fine",
                    "maxUnpenalizedRejectionsPerMonth": 1,
                    "autoDeductLatePenaltyInSettlement": True,
                },
                "penalties": {"storeRejection": 50.0, "orderRejection": 50.0},
            },
            admin_id="test_sla",
        )
        await database.collection("partner_profiles").insert_one(
            {"_id": pid, "partnerId": pid, "businessName": "SLA Store", "gstRegistrationType": "unregistered"}
        )
        for oid in (o_rej_1, o_rej_2):
            await database.collection("customer_orders").insert_one(
                {
                    "_id": oid,
                    "code": oid.upper(),
                    "partnerId": pid,
                    "partner": {"id": pid, "name": "SLA Store"},
                    "status": "pending_partner_acceptance",
                    "payment": {"mode": "cod", "paid": False},
                    "totals": {"itemsTotal": 250.0, "grandTotal": 250.0},
                    "createdAt": now_iso,
                    "updatedAt": now_iso,
                }
            )
        await database.collection("customer_orders").insert_one(
            {
                "_id": o_deliv,
                "code": o_deliv.upper(),
                "partnerId": pid,
                "partner": {"id": pid, "name": "SLA Store"},
                "status": "delivered",
                "items": [{"name": "Suit Dry Clean", "qty": 1, "price": 500.0}],
                "totals": {"itemsTotal": 500.0, "grandTotal": 500.0},
                "createdAt": now_iso,
                "deliveredAt": now_iso,
            }
        )

        # Rejection #1 within allowance (1 <= 1) -> zero penalty
        await partner_order_repository.reject(pid, o_rej_1, "Machine maintenance")
        pens_after_1 = await database.find_many("financial_penalties", {"partnerId": pid})
        assert len(pens_after_1) == 0

        # Rejection #2 exceeds monthly allowance (2 > 1) -> auto-penalty created
        await partner_order_repository.reject(pid, o_rej_2, "Staff unavailable")
        pens_after_2 = await database.find_many("financial_penalties", {"partnerId": pid})
        assert len(pens_after_2) == 1
        assert float(pens_after_2[0]["amount"]) == 50.0
        assert pens_after_2[0]["penaltyType"] == "storeRejection"

        # Settlement automatically deducts penalty when autoDeductLatePenaltyInSettlement=True
        invalidate_partner_finance_cache(pid)
        cycle_with_fine = await settlement_engine.compute_cycle_breakdown(pid, "current")
        assert cycle_with_fine["orderLevelDeductionsC"]["damagePenalty"] == 50.0

        # Toggle autoDeductLatePenaltyInSettlement=False -> damagePenalty excluded from payout deductions
        await unified_finance_service.update_rules(
            {"slaEscalation": {"autoDeductLatePenaltyInSettlement": False}},
            admin_id="test_sla",
        )
        cycle_without_fine = await settlement_engine.compute_cycle_breakdown(pid, "current")
        assert cycle_without_fine["orderLevelDeductionsC"]["damagePenalty"] == 0.0
        assert cycle_without_fine["estNetPayout"] == pytest.approx(cycle_with_fine["estNetPayout"] + 50.0, abs=0.01)

    async def _cleanup():
        await database.collection("financial_penalties").delete_many({"partnerId": pid})
        await database.collection("customer_orders").delete_many({"_id": {"$in": [o_rej_1, o_rej_2, o_deliv]}})
        await database.collection("partner_profiles").delete_many({"_id": pid})

    try:
        client.portal.call(_run)
    finally:
        client.portal.call(_cleanup)


def test_own_fleet_passthrough_subsidy_cap_and_cod_toggle(client, preserve_rules_snapshot):
    # 1. Pure formula unit checks for Own-Fleet pass-through % & free delivery cap
    paid_80 = resolve_own_fleet_delivery_payout(
        partner_self_delivery=True,
        customer_delivery_fee=35.0,
        round_trip_fare=48.0,
        delivery_subsidy_owner="partner",
        own_fleet_rules={"paidDeliveryPartnerPassThroughPercent": 80.0, "freeDeliveryMaxSubsidyCapInr": 40.0},
    )
    assert paid_80 == 28.0  # 80% of ₹35 = ₹28

    free_capped = resolve_own_fleet_delivery_payout(
        partner_self_delivery=True,
        customer_delivery_fee=0.0,
        round_trip_fare=64.0,
        delivery_subsidy_owner="platform",
        own_fleet_rules={"paidDeliveryPartnerPassThroughPercent": 100.0, "freeDeliveryMaxSubsidyCapInr": 40.0},
    )
    assert free_capped == 40.0  # Capped at ₹40 despite ₹64 round trip

    # Commission applies on items only (False) vs includes delivery fee (True)
    opt_items_only = compute_option_a_tax_and_settlement(
        items_subtotal=500.0,
        customer_delivery_fee=40.0,
        commission_rate=0.20,
        partner_doc={"gstRegistrationType": "unregistered", "pan": "ABCDE1234F", "deliveryFleetMode": "partner_own_fleet"},
        partner_self_delivery=True,
        own_fleet_delivery_payout=40.0,
        commission_applies_on_delivery_fee=False,
    )
    opt_with_del = compute_option_a_tax_and_settlement(
        items_subtotal=500.0,
        customer_delivery_fee=40.0,
        commission_rate=0.20,
        partner_doc={"gstRegistrationType": "unregistered", "pan": "ABCDE1234F", "deliveryFleetMode": "partner_own_fleet"},
        partner_self_delivery=True,
        own_fleet_delivery_payout=40.0,
        commission_applies_on_delivery_fee=True,
    )
    assert opt_items_only["platformCommission"] == 100.0
    assert opt_with_del["platformCommission"] == 108.0

    # 2. Settlement autoDeductCodCollectedByOwnRider toggle verification
    suffix = uuid.uuid4().hex[:6]
    pid = f"prt-own-{suffix}"
    oid_cod_on = f"ord-cod-on-{suffix}"
    oid_cod_off = f"ord-cod-off-{suffix}"
    now_iso = datetime.now(timezone.utc).isoformat()

    async def _run():
        await database.collection("partner_profiles").insert_one(
            {
                "_id": pid,
                "partnerId": pid,
                "businessName": "OwnFleet Hub",
                "gstRegistrationType": "unregistered",
                "pan": "ABCDE1234F",
                "deliveryFleetMode": "partner_own_fleet",
                "usesOwnRiders": True,
                "commissionRate": 0.15,
            }
        )
        base_ord = {
            "partnerId": pid,
            "partner": {"id": pid, "name": "OwnFleet Hub"},
            "deliveryFleetMode": "partner_own_fleet",
            "paymentMode": "cod",
            "payment": {"mode": "cod"},
            "codCollectedByPartner": True,
            "codCashWithPartner": 515.0,
            "totals": {"itemsTotal": 500.0, "delivery": 0.0, "handling": 15.0, "grandTotal": 515.0},
            "status": "delivered",
            "createdAt": now_iso,
        }
        await database.collection("customer_orders").insert_many(
            [{**base_ord, "_id": oid_cod_on}, {**base_ord, "_id": oid_cod_off}]
        )

        # Case A: autoDeductCodCollectedByOwnRider = True (offsets ₹515 COD)
        await unified_finance_service.update_rules(
            {"ownFleet": {"autoDeductCodCollectedByOwnRider": True}, "partnerSettlement": {"newStoreReserve": {"enabled": False}}},
            admin_id="test_own_fleet",
        )
        settle_on = await settlement_engine.settle_order_on_completion({**base_ord, "_id": oid_cod_on})
        assert settle_on["codCollectedByPartner"] is True
        assert settle_on["codCashWithPartner"] == 515.0
        assert settle_on["partnerWalletDelta"] == pytest.approx(settle_on["partnerNetEarning"] - 515.0, abs=0.01)

        # Case B: autoDeductCodCollectedByOwnRider = False (zero COD offset)
        await unified_finance_service.update_rules(
            {"ownFleet": {"autoDeductCodCollectedByOwnRider": False}},
            admin_id="test_own_fleet",
        )
        settle_off = await settlement_engine.settle_order_on_completion({**base_ord, "_id": oid_cod_off})
        assert settle_off["codCollectedByPartner"] is False
        assert settle_off["codCashWithPartner"] == 0.0
        assert settle_off["partnerWalletDelta"] == pytest.approx(settle_off["partnerNetEarning"], abs=0.01)

    async def _cleanup():
        await database.collection("order_settlements").delete_many({"orderId": {"$in": [oid_cod_on, oid_cod_off]}})
        await database.collection("customer_orders").delete_many({"_id": {"$in": [oid_cod_on, oid_cod_off]}})
        await database.collection("partner_profiles").delete_many({"_id": pid})
        await database.collection("partner_wallets").delete_many({"partnerId": pid})

    try:
        client.portal.call(_run)
    finally:
        client.portal.call(_cleanup)


def test_coupon_cost_sharing_caps_and_settlement_impact(client, preserve_rules_snapshot):
    suffix = uuid.uuid4().hex[:6]
    pid_std = f"prt-cpn-std-{suffix}"
    pid_col = f"prt-cpn-col-{suffix}"
    coupon_code = f"BIG50_{suffix}".upper()
    oid = f"ord-cpn-{suffix}"
    now_iso = datetime.now(timezone.utc).isoformat()

    async def _run():
        await unified_finance_service.update_rules(
            {
                "discount": {
                    "couponFundingSource": "SHARED_SPLIT",
                    "platformCouponSharePercent": 60.0,
                    "maxPromoDiscountCapPerOrder": 150.0,
                    "collabMaxPromoDiscountCap": 120.0,
                    "referralRewardSponsor": "SHARED_SPLIT",
                }
            },
            admin_id="test_coupon",
        )
        await database.collection("partner_profiles").insert_many(
            [
                {"_id": pid_std, "partnerId": pid_std, "partnerType": "independent", "gstRegistrationType": "unregistered", "pan": "ABCDE1234F"},
                {"_id": pid_col, "partnerId": pid_col, "partnerType": "franchise_collab", "gstRegistrationType": "regular", "pan": "ABCDE1234F"},
            ]
        )
        await database.collection("admin_coupons").insert_one(
            {
                "_id": f"cpn-{suffix}",
                "code": coupon_code,
                "discountType": "percentage",
                "discountValue": 50,
                "maxDiscount": 500,
                "status": "Active",
            }
        )

        # Standard store clamped at maxPromoDiscountCapPerOrder = ₹150
        disc_std, code_std = await order_repository._validate_and_compute_coupon(
            coupon_code,
            300,
            [SimpleNamespace(id="i1", price=600, qty=1, partnerId=pid_std)],
            user_id=None,
        )
        assert code_std == coupon_code
        assert disc_std == 150

        # Collab store clamped tighter at collabMaxPromoDiscountCap = ₹120
        disc_col, _ = await order_repository._validate_and_compute_coupon(
            coupon_code,
            300,
            [SimpleNamespace(id="i2", price=600, qty=1, partnerId=pid_col)],
            user_id=None,
        )
        assert disc_col == 120

        # Option A promo attribution (no double deduction from items subtotal)
        opt_shared = compute_option_a_tax_and_settlement(
            items_subtotal=500.0,
            discount_amount=100.0,
            commission_rate=0.20,
            partner_doc={"gstRegistrationType": "unregistered", "pan": "ABCDE1234F"},
            coupon_funding_source="SHARED_SPLIT",
            platform_coupon_share_percent=60.0,
        )
        assert opt_shared["couponFundingSource"] == "SHARED_SPLIT"
        assert opt_shared["platformPromoCost"] == 60.0
        assert opt_shared["partnerPromoCost"] == 40.0

        # Settlement cycle breakdown uses partnerPromoCost instead of blind total discount
        await database.collection("customer_orders").insert_one(
            {
                "_id": oid,
                "code": oid.upper(),
                "partnerId": pid_std,
                "partner": {"id": pid_std, "name": "Std Promo Store"},
                "status": "delivered",
                "totals": {"itemsTotal": 500.0, "discount": 100.0, "grandTotal": 400.0},
                "financialSnapshot": {
                    "itemsSubtotal": 500.0,
                    "discount": 100.0,
                    "couponFundingSource": "SHARED_SPLIT",
                    "platformCouponSharePercent": 60.0,
                    "platformPromoCost": 60.0,
                    "partnerPromoCost": 40.0,
                },
                "createdAt": now_iso,
                "deliveredAt": now_iso,
            }
        )
        invalidate_partner_finance_cache(pid_std)
        cycle_shared = await settlement_engine.compute_cycle_breakdown(pid_std, "current")
        assert cycle_shared["netOrderValueA"]["restaurantDiscountPromos"] == 40.0

    async def _cleanup():
        await database.collection("admin_coupons").delete_many({"code": coupon_code})
        await database.collection("customer_orders").delete_many({"_id": oid})
        await database.collection("partner_profiles").delete_many({"_id": {"$in": [pid_std, pid_col]}})

    try:
        client.portal.call(_run)
    finally:
        client.portal.call(_cleanup)


def test_new_store_rolling_reserve_hold_and_unlock(client, preserve_rules_snapshot):
    # 1. Pure helper checks
    r_cfg = {"enabled": True, "reservePercent": 10.0, "holdDays": 3, "applyForFirstOrders": 15, "minCompletedOrdersToUnlock": 15}
    hold_res = resolve_new_store_reserve_hold(completed_orders_count=4, gross_net_payout=1000.0, reserve_rules=r_cfg)
    assert hold_res["reserveStatus"] == "HELD"
    assert hold_res["rollingReserveHold"] == 100.0
    assert hold_res["netDisbursableAfterReserve"] == 900.0
    assert hold_res["ordersRemainingToUnlock"] == 11

    unlock_res = resolve_new_store_reserve_hold(completed_orders_count=15, gross_net_payout=1000.0, reserve_rules=r_cfg)
    assert unlock_res["reserveStatus"] == "UNLOCKED"
    assert unlock_res["rollingReserveHold"] == 0.0
    assert unlock_res["netDisbursableAfterReserve"] == 1000.0

    # 2. Live cycle + settle_order_on_completion integration when enabled vs unlocked
    suffix = uuid.uuid4().hex[:6]
    pid = f"prt-rsv-{suffix}"
    oid_list = [f"ord-rsv-{suffix}-{i}" for i in range(15)]
    now_iso = datetime.now(timezone.utc).isoformat()

    async def _run():
        await unified_finance_service.update_rules(
            {
                "partnerSettlement": {
                    "newStoreReserve": {
                        "enabled": True,
                        "reservePercent": 10.0,
                        "holdDays": 3,
                        "applyForFirstOrders": 15,
                        "minCompletedOrdersToUnlock": 15,
                    }
                }
            },
            admin_id="test_reserve",
        )
        await database.collection("partner_profiles").insert_one(
            {"_id": pid, "partnerId": pid, "businessName": "Brand New Store", "gstRegistrationType": "unregistered", "pan": "ABCDE1234F", "commissionRate": 0.20}
        )
        first_ord = {
            "_id": oid_list[0],
            "code": oid_list[0].upper(),
            "partnerId": pid,
            "partner": {"id": pid, "name": "Brand New Store"},
            "status": "delivered",
            "paymentMode": "online",
            "payment": {"mode": "online", "paid": True},
            "totals": {"itemsTotal": 500.0, "delivery": 0.0, "handling": 15.0, "grandTotal": 515.0},
            "createdAt": now_iso,
            "deliveredAt": now_iso,
        }
        await database.collection("customer_orders").insert_one(first_ord)

        # With 1 completed order (< 15): settlement holds 10% rolling reserve
        settle_hold = await settlement_engine.settle_order_on_completion(first_ord)
        assert settle_hold["reserveStatus"] == "HELD"
        expected_hold = round(settle_hold["partnerNetEarning"] * 0.10, 2)
        assert settle_hold["rollingReserveHold"] == pytest.approx(expected_hold, abs=0.01)
        assert settle_hold["partnerWalletDelta"] == pytest.approx(round(settle_hold["partnerNetEarning"] - expected_hold, 2), abs=0.01)

        invalidate_partner_finance_cache(pid)
        cycle_hold = await settlement_engine.compute_cycle_breakdown(pid, "current")
        assert cycle_hold["rollingReserve"]["reserveStatus"] == "HELD"
        assert cycle_hold["rollingReserveHold"] > 0.0

        # Insert 14 more delivered orders (total = 15 >= 15 unlock threshold) -> reserve unlocks to ₹0
        await database.collection("customer_orders").insert_many(
            [{**first_ord, "_id": oid, "code": oid.upper()} for oid in oid_list[1:]]
        )
        invalidate_partner_finance_cache(pid)
        cycle_unlocked = await settlement_engine.compute_cycle_breakdown(pid, "current")
        assert cycle_unlocked["rollingReserve"]["reserveStatus"] == "UNLOCKED"
        assert cycle_unlocked["rollingReserveHold"] == 0.0

    async def _cleanup():
        await database.collection("order_settlements").delete_many({"orderId": {"$in": oid_list}})
        await database.collection("customer_orders").delete_many({"_id": {"$in": oid_list}})
        await database.collection("partner_profiles").delete_many({"_id": pid})
        await database.collection("partner_wallets").delete_many({"partnerId": pid})

    try:
        client.portal.call(_run)
    finally:
        client.portal.call(_cleanup)

"""Comprehensive verification suite for the Silent Backend-Only Platform Margin Guard.

Covers:
1. Low-AOV retail orders (₹250–₹400) maintaining >= ₹50.0 net contribution margin.
2. Gold tier (12% commission) order protection while keeping Partner tier payout exact.
3. QuickPress Plus free-delivery MOV guard (small orders blocked silently; high-AOV waived).
4. Post-delivery Loyalty Scratch Card margin cap (respecting 10 pts = ₹1 and ₹50 floor).
5. Post-settlement MARGIN_FLOOR_BREACH anomaly logging with ZERO retroactive deductions.
6. B2B commercial order exclusion.
7. Zero-leak schema/DTO checks across Customer, Partner, Rider, Cart, Checkout, Order, and Loyalty APIs.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.privacy import sanitize_order_for_partner, sanitize_order_for_rider
from app.db.cart_repositories import cart_repository
from app.db.client import database
from app.db.loyalty_repositories import LOYALTY_CAMPAIGN, LOYALTY_SCRATCH_CARDS, loyalty_repository
from app.db.membership_repositories import MEMBERSHIPS, PLANS, membership_repository
from app.db.order_repositories import order_repository
from app.main import app
from app.models.order import OrderAddress, OrderPaymentPayload, OrderPickup, PlaceOrderPayload
from app.models.user import User
from app.services.financial_anomaly_service import financial_anomaly_service
from app.services.margin_guard_service import (
    FINANCIAL_ANOMALIES_COLLECTION,
    INTERNAL_MARGIN_KEYS,
    MIN_PLATFORM_NET_EARNING_INR,
    ORDER_MARGIN_AUDITS_COLLECTION,
    margin_guard_service,
)
from app.services.order_lifecycle import to_partner_order
from app.services.settlement_engine import settlement_engine
from app.services.unified_finance_service import unified_finance_service

FORBIDDEN_LEAK_SUBSTRINGS = (
    "marginguard",
    "margin_guard",
    "marginprotection",
    "targetplatformprofit",
    "platformprofitfloor",
    "minplatformnetearning",
    "shortfalldelta",
    "marginshortfall",
    "internalplatformnetearning",
    "actualrealizedmargin",
    "maxsafeloyaltyinr",
    "floorinr",
    "est2ridecost",
    "requiredinflow",
)


def _assert_zero_margin_leak(payload: Any, path: str = "root") -> None:
    """Recursively verify zero internal margin-guard keys/substrings appear in public payloads."""
    if hasattr(payload, "model_dump"):
        payload = payload.model_dump()
    if isinstance(payload, list):
        for idx, item in enumerate(payload):
            _assert_zero_margin_leak(item, f"{path}[{idx}]")
        return
    if isinstance(payload, dict):
        for k, v in payload.items():
            key_lower = str(k).lower()
            assert k not in INTERNAL_MARGIN_KEYS, f"Leaked key {k!r} at {path}.{k}"
            for bad in FORBIDDEN_LEAK_SUBSTRINGS:
                assert bad not in key_lower, f"Leaked key pattern {bad!r} in {path}.{k}"
            _assert_zero_margin_leak(v, f"{path}.{k}")


async def _reset_db() -> None:
    await database.connect()
    for coll in (
        "customer_carts",
        "customer_orders",
        "orders",
        "order_financials",
        "order_settlements",
        "financial_ledger",
        "partner_profiles",
        "rider_profiles",
        "partner_wallets",
        "rider_wallets",
        "rider_wallet_transactions",
        "rides",
        "users",
        MEMBERSHIPS,
        PLANS,
        LOYALTY_CAMPAIGN,
        LOYALTY_SCRATCH_CARDS,
        ORDER_MARGIN_AUDITS_COLLECTION,
        FINANCIAL_ANOMALIES_COLLECTION,
    ):
        await database.collection(coll).delete_many({})


@pytest.mark.asyncio
async def test_low_aov_orders_protect_50_inr_floor_without_leaking():
    """Orders in ₹250–₹400 range maintain >= ₹50 projected net contribution margin."""
    await _reset_db()

    for subtotal in (250.0, 320.0, 400.0):
        res = margin_guard_service.evaluate_quote_margin(
            items_subtotal=subtotal,
            distance_km=2.0,
            base_delivery_fee=30.0,
            base_platform_fee=5.0,
            base_handling_fee=15.0,
            payment_mode="upi",
            partner_commission_rate=0.25,
            is_member=False,
            eligible_for_free_delivery=False,
        )
        assert res["b2bExcluded"] is False
        assert res["projectedNetMargin"] >= MIN_PLATFORM_NET_EARNING_INR
        # Natural split into standard delivery + platform + handling
        assert res["customerDeliveryFee"] >= 0.0
        assert res["platformFee"] == 5.0
        assert res["handlingFee"] == 15.0

        # Via unified_finance_service (public quote): must protect margin & leak nothing
        quote = await unified_finance_service.calculate_checkout_price(
            items=[{"price": subtotal, "quantity": 1, "name": "Wash & Fold"}],
            distance_km=2.0,
            is_member=False,
            payment_mode="upi",
        )
        _assert_zero_margin_leak(quote)
        inflow = quote["commission"] + quote["customerDeliveryFee"] + quote["platformFee"] + quote["handlingFee"]
        # Default 2km single-rider round-trip = ₹40 + ~2% PG
        pg_est = round(quote["customerPayable"] * 0.02, 2)
        assert round(inflow - 40.0 - pg_est, 2) >= MIN_PLATFORM_NET_EARNING_INR


@pytest.mark.asyncio
async def test_gold_tier_12_percent_order_keeps_partner_payout_and_protects_margin():
    """Gold tier (12% commission) protects ₹50 margin silently while keeping partner 12% commission intact."""
    await _reset_db()

    quote = await unified_finance_service.calculate_checkout_price(
        items=[{"price": 500.0, "quantity": 1, "name": "Silk Dry Clean"}],
        distance_km=3.0,
        is_member=False,
        payment_mode="upi",
        partner_commission_rate=0.12,
        include_internal_guard=False,
    )
    _assert_zero_margin_leak(quote)

    # Partner sees exact 12% commission (₹60 on ₹500 subtotal)
    assert quote["commission"] == 60.0
    # Single-rider 3km round-trip = 40 + 8 = ₹48 + ~2% PG (~₹12.80) + ₹50 floor = ~₹110.80 required.
    total_cust_fees = quote["customerDeliveryFee"] + quote["platformFee"] + quote["handlingFee"]
    assert quote["commission"] + total_cust_fees >= 48.0 + round(quote["customerPayable"] * 0.02, 2) + 50.0 - 0.05


@pytest.mark.asyncio
async def test_quickpress_plus_free_delivery_mov_guard_blocks_low_aov_and_allows_249_up_to_8km():
    """QuickPress Plus grants ₹0 delivery for ₹249+ within 8km, and blocks < ₹249 or > 8km."""
    await _reset_db()
    now_iso = datetime.now(timezone.utc).isoformat()
    exp_iso = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()

    await database.collection(PLANS).insert_one(
        {
            "_id": "qp-plus",
            "name": "QuickPress Plus",
            "price": 249,
            "duration_days": 30,
            "monthly_order_limit": 5,
            "discount_percent": 15,
            "free_pickup": True,
            "free_delivery_min_order": 249,
            "priority_processing": True,
        }
    )
    await database.collection(MEMBERSHIPS).insert_one(
        {
            "_id": "mem-plus-1",
            "user_id": "cust-plus-1",
            "plan_id": "qp-plus",
            "status": "active",
            "started_at": now_iso,
            "expires_at": exp_iso,
        }
    )

    # 1. Below ₹249 MOV (e.g. ₹149): Free delivery is BLOCKED
    perks_too_small = await membership_repository.get_user_membership_perks("cust-plus-1", cart_subtotal=149.0, distance_km=2.0)
    _assert_zero_margin_leak(perks_too_small)
    assert perks_too_small["active"] is True
    assert perks_too_small["free_delivery_min"] == 249
    charges_too_small = await cart_repository.charges("cust-plus-1", items_subtotal=149, distance_km=2.0)
    assert charges_too_small.delivery > 0

    # 2. ₹249 order within 0-5 km (e.g. 4.5 km): ₹0 Free Delivery UNLOCKED + no extra % discount below ₹499
    perks_249 = await membership_repository.get_user_membership_perks("cust-plus-1", cart_subtotal=249.0, distance_km=4.5)
    _assert_zero_margin_leak(perks_249)
    assert perks_249["free_delivery_min"] == 249
    assert perks_249["discount_percent"] == 0  # Extra % discount withheld below ₹499 to prevent double loss
    charges_249 = await cart_repository.charges("cust-plus-1", items_subtotal=249, distance_km=4.5)
    _assert_zero_margin_leak(charges_249)
    assert charges_249.delivery == 0

    # 2b. 5-8 km band requires ₹399+ MOV (₹249 blocked; ₹399 unlocks ₹0 delivery)
    charges_8km_249 = await cart_repository.charges("cust-plus-1", items_subtotal=249, distance_km=7.5)
    assert charges_8km_249.delivery > 0
    assert charges_8km_249.freeDeliveryMinOrder == 399
    charges_8km_399 = await cart_repository.charges("cust-plus-1", items_subtotal=399, distance_km=7.5)
    assert charges_8km_399.delivery == 0

    # 3. ₹249 order BEYOND 8 km (e.g. 10km): Free delivery blocked cleanly by Margin Guard
    charges_far = await cart_repository.charges("cust-plus-1", items_subtotal=249, distance_km=10.0)
    assert charges_far.delivery > 0

    # 4. ₹600 order (>= ₹499) unlocks both Free Delivery AND 15% member discount
    perks_high = await membership_repository.get_user_membership_perks("cust-plus-1", cart_subtotal=600.0, distance_km=5.0)
    assert perks_high["discount_percent"] == 15
    charges_high = await cart_repository.charges("cust-plus-1", items_subtotal=600, distance_km=5.0)
    assert charges_high.delivery == 0


@pytest.mark.asyncio
async def test_single_rider_full_round_trip_payout_on_delivery_only():
    """1-Rider mode: ₹0 credited at store handover OTP; 100% full payout credited once on delivery OTP."""
    await _reset_db()
    from app.services.smart_2ride_engine import RIDES_COLLECTION, create_otp_record, smart_2ride_engine

    await database.collection("rider_profiles").insert_one(
        {"_id": "cap-rt-1", "riderId": "cap-rt-1", "fullName": "Ravi Captain", "phone": "+919911223344", "walletBalance": 0.0}
    )
    await database.collection("partner_profiles").insert_one(
        {
            "_id": "prt-rt-1",
            "partnerId": "prt-rt-1",
            "businessName": "CleanPro Hub",
            "address": "MG Road",
            "latitude": 27.808,
            "longitude": 78.646,
            "verified": True,
        }
    )
    order_doc = {
        "_id": "ord-rt-1",
        "code": "QPRT01",
        "userId": "cust-rt-1",
        "partnerId": "prt-rt-1",
        "partner": {"id": "prt-rt-1", "name": "CleanPro Hub", "latitude": 27.808, "longitude": 78.646, "address": "MG Road"},
        "address": {"line": "Civil Lines", "latitude": 27.810, "longitude": 78.648, "city": "Kasganj"},
        "status": "picked_up",
        "singleRiderMode": True,
        "roundTripTotalFare": 40.0,
        "pickupLegPayout": 16.0,
        "deliveryLegPayout": 24.0,
        "riderId": "cap-rt-1",
        "assignedRiderId": "cap-rt-1",
        "rider": {"id": "cap-rt-1", "name": "Ravi Captain"},
        "otp": {"handover": create_otp_record("1111"), "delivery": create_otp_record("2222")},
        "totals": {"itemsTotal": 249, "delivery": 0, "handling": 25, "grandTotal": 289},
        "financialSnapshot": {"itemsSubtotal": 249.0, "commission": 62.25, "platformFee": 10.0, "handlingFee": 15.0, "grandTotal": 289.0},
    }
    await database.collection("customer_orders").insert_one(dict(order_doc))
    await database.collection(RIDES_COLLECTION).insert_one(
        {
            "_id": "ride-pk-ord-rt-1",
            "orderId": "ord-rt-1",
            "rideType": "pickup",
            "riderId": "cap-rt-1",
            "singleRiderMode": True,
            "roundTripTotalFare": 40.0,
            "fare": 40.0,
            "estimatedEarning": 40.0,
            "status": "IN_PROGRESS",
        }
    )

    # 1. Handover at Partner Store -> ZERO wallet credit yet!
    await smart_2ride_engine.verify_handover_otp("ord-rt-1", "1111", "prt-rt-1")
    txns_after_handover = await database.find_many("rider_wallet_transactions", {"riderId": "cap-rt-1"})
    assert len(txns_after_handover) == 0

    # 2. Partner marks ready & dispatches clothes back -> Delivery OTP credits 100% Full ₹40.00 ONCE!
    await database.collection(RIDES_COLLECTION).insert_one(
        {
            "_id": "ride-dl-ord-rt-1",
            "orderId": "ord-rt-1",
            "rideType": "delivery",
            "riderId": "cap-rt-1",
            "singleRiderMode": True,
            "roundTripTotalFare": 40.0,
            "fare": 40.0,
            "estimatedEarning": 40.0,
            "status": "ACCEPTED",
        }
    )
    await database.collection("customer_orders").update_one(
        {"_id": "ord-rt-1"},
        {"$set": {"status": "out_for_delivery", "dispatchOtpVerified": True}},
    )
    await smart_2ride_engine.verify_delivery_otp("ord-rt-1", "2222", "cap-rt-1")
    txns_after_delivery = await database.find_many("rider_wallet_transactions", {"riderId": "cap-rt-1"})
    assert len(txns_after_delivery) == 1
    assert txns_after_delivery[0]["kind"] == "round_trip_fare"
    assert float(txns_after_delivery[0]["amount"]) == 40.0

    # 3. Emergency opt-out uses fixed 40%/60% pool split (NO double payout!)
    opt_order = {
        "_id": "ord-rt-opt",
        "code": "QPRT02",
        "userId": "cust-rt-2",
        "partnerId": "prt-rt-1",
        "partner": {"id": "prt-rt-1", "name": "CleanPro Hub", "latitude": 27.808, "longitude": 78.646, "address": "MG Road"},
        "address": {"line": "Civil Lines", "latitude": 27.810, "longitude": 78.648, "city": "Kasganj"},
        "status": "processing_started",
        "singleRiderMode": True,
        "roundTripTotalFare": 50.0,
        "riderId": "cap-rt-opt-1",
        "assignedRiderId": "cap-rt-opt-1",
    }
    await database.collection("customer_orders").insert_one(dict(opt_order))
    await database.collection(RIDES_COLLECTION).insert_one(
        {"_id": "ride-pk-ord-rt-opt", "orderId": "ord-rt-opt", "rideType": "pickup", "riderId": "cap-rt-opt-1", "singleRiderMode": True, "roundTripTotalFare": 50.0, "fare": 50.0, "status": "COMPLETED"}
    )
    re_res = await smart_2ride_engine.request_delivery_reassignment("ord-rt-opt", "cap-rt-opt-1", "vehicle_breakdown")
    assert re_res["ok"] is True
    assert float(re_res["pickupLegPayout"]) == 20.0   # 40% of ₹50
    assert float(re_res["deliveryLegPayout"]) == 30.0 # 60% of ₹50 (fixed total = ₹50)


@pytest.mark.asyncio
async def test_loyalty_scratch_card_margin_cap_respects_50_inr_floor():
    """Scratch card points (10 pts = ₹1) are capped to max_safe_loyalty_inr = max(0, actual_margin - 50)."""
    await _reset_db()

    await database.collection(LOYALTY_CAMPAIGN).insert_one(
        {
            "_id": "global_loyalty_campaign",
            "isActive": True,
            "title": "Spin & Wash",
            "totalBudgetRupees": 10000.0,
            "targetOrdersCount": 500,
            "pointsPerRupee": 10,
            "minPointsPerCard": 10,
            "maxPointsPerCard": 500,
            "rewardMode": "fixed",
            "fixedPointsPerCard": 200,  # Wants ₹20 worth of points (200 pts)
            "minOrderValueRupees": 100.0,
            "unlockPolicy": "instant_with_cancel_clawback",
            "issueTrigger": "on_delivered",
        }
    )

    # Order with commission ₹80 + customer fees ₹45 - 2-ride payout ₹70 - PG ₹0 = ₹55 realized margin
    # Max safe loyalty = ₹55 - ₹50 = ₹5.00 = max 50 points!
    tight_order = {
        "_id": "ord-tight-1",
        "code": "QP9001",
        "userId": "cust-loy-1",
        "status": "delivered",
        "totals": {"itemsTotal": 320, "delivery": 30, "handling": 15, "grandTotal": 365},
        "payment": {"mode": "cod"},
        "financialSnapshot": {
            "itemsSubtotal": 320.0,
            "commission": 80.0,
            "deliveryFee": 30.0,
            "handlingFee": 15.0,
            "platformFee": 0.0,
            "riderAmount": 70.0,
            "grandTotal": 365.0,
        },
    }
    await database.collection("rides").insert_many(
        [
            {"_id": "ride-t1", "orderId": "ord-tight-1", "rideType": "pickup", "riderEarning": 35.0},
            {"_id": "ride-t2", "orderId": "ord-tight-1", "rideType": "delivery", "riderEarning": 35.0},
        ]
    )

    card = await loyalty_repository.issue_order_scratch_card(tight_order, trigger_source="on_delivered")
    assert card is not None
    _assert_zero_margin_leak(card)
    assert card["points"] == 50  # Capped from 200 -> 50 (₹5.00 max headroom above ₹50)

    # Order with realized margin <= ₹50 -> max_safe_loyalty_inr = ₹0 -> skipped (0 pts)
    zero_headroom_order = {
        "_id": "ord-zero-1",
        "code": "QP9002",
        "userId": "cust-loy-2",
        "status": "delivered",
        "totals": {"itemsTotal": 300, "delivery": 20, "handling": 10, "grandTotal": 330},
        "payment": {"mode": "cod"},
        "financialSnapshot": {
            "itemsSubtotal": 300.0,
            "commission": 75.0,
            "deliveryFee": 20.0,
            "handlingFee": 10.0,
            "platformFee": 0.0,
            "grandTotal": 330.0,
        },
    }
    await database.collection("rides").insert_many(
        [
            {"_id": "ride-z1", "orderId": "ord-zero-1", "rideType": "pickup", "riderEarning": 40.0},
            {"_id": "ride-z2", "orderId": "ord-zero-1", "rideType": "delivery", "riderEarning": 40.0},
        ]
    )
    skipped_card = await loyalty_repository.issue_order_scratch_card(zero_headroom_order, trigger_source="on_delivered")
    assert skipped_card is None


@pytest.mark.asyncio
async def test_settlement_logs_margin_floor_breach_without_retroactive_deduction():
    """When real-time surge increases 2-ride cost post-order, log MARGIN_FLOOR_BREACH & keep Partner/Rider payouts intact."""
    await _reset_db()

    await database.collection("partner_profiles").insert_one(
        {
            "_id": "partner-stl-1",
            "partnerId": "partner-stl-1",
            "businessName": "Sparkle Hub",
            "wallet": {"balance": 100.0, "totalEarned": 100.0},
        }
    )
    await database.collection("rider_profiles").insert_one(
        {
            "_id": "rider-stl-1",
            "riderId": "rider-stl-1",
            "walletBalance": 0.0,
            "totalEarnings": 0.0,
        }
    )

    order_doc = {
        "_id": "ord-breach-1",
        "code": "QP9101",
        "userId": "cust-breach-1",
        "partnerId": "partner-stl-1",
        "partner": {"id": "partner-stl-1", "name": "Sparkle Hub"},
        "status": "delivered",
        "payment": {"mode": "upi"},
        "totals": {"itemsTotal": 400, "delivery": 35, "handling": 20, "grandTotal": 475},
        "financialSnapshot": {
            "itemsSubtotal": 400.0,
            "platformEstimatedCommission": 100.0,  # 25%
            "partnerEstimatedEarnings": 296.0,    # 400 - 100 - 4 TCS
            "deliveryFee": 35.0,
            "handlingFee": 15.0,
            "platformFee": 5.0,
            "grandTotal": 475.0,
        },
    }
    # Surge inflated actual 2-ride payouts to ₹100 + ₹110 = ₹210 -> realized margin = 100 + 55 - 210 - 9.50 = -64.50 (< 50)
    await database.collection("rides").insert_many(
        [
            {"_id": "r-b1", "orderId": "ord-breach-1", "riderId": "rider-stl-1", "rideType": "pickup", "estimatedEarning": 100.0},
            {"_id": "r-b2", "orderId": "ord-breach-1", "riderId": "rider-stl-1", "rideType": "delivery", "estimatedEarning": 110.0},
        ]
    )

    settlement = await settlement_engine.settle_order_on_completion(order_doc)
    assert settlement["status"] == "SETTLED"
    # Partner & Rider payouts remain 100% untouched (NO retroactive deduction)
    assert settlement["partnerNetEarning"] == 296.0
    assert settlement["totalRiderPayout"] == 210.0
    partner_prof = await database.find_one("partner_profiles", {"_id": "partner-stl-1"})
    assert partner_prof["wallet"]["balance"] == 396.0

    # Internal anomaly recorded & exposed in internal Admin Anomaly Summary
    anom = await database.find_one(FINANCIAL_ANOMALIES_COLLECTION, {"orderId": "ord-breach-1"})
    assert anom is not None
    assert anom["type"] == "MARGIN_FLOOR_BREACH"
    assert anom["actualRealizedMargin"] < 50.0

    summary = await financial_anomaly_service.get_active_anomalies_summary()
    assert any(a["type"] == "MARGIN_FLOOR_BREACH" for a in summary["anomalies"])


@pytest.mark.asyncio
async def test_b2b_order_excluded_from_retail_margin_guard():
    """B2B commercial quotes bypass retail 2-ride shortfall surcharge completely."""
    await _reset_db()

    res = margin_guard_service.evaluate_quote_margin(
        items_subtotal=200.0,
        distance_km=5.0,
        base_delivery_fee=0.0,
        base_platform_fee=0.0,
        base_handling_fee=0.0,
        is_b2b=True,
        eligible_for_free_delivery=True,
    )
    assert res["b2bExcluded"] is True
    assert res["customerDeliveryFee"] == 0.0
    assert res["shortfall"] == 0.0

    quote = await unified_finance_service.calculate_checkout_price(
        items=[{"price": 200.0, "quantity": 1, "name": "B2B Hotel Linen"}],
        distance_km=5.0,
        is_member=False,
        is_b2b=True,
        order_type="b2b",
    )
    _assert_zero_margin_leak(quote)
    assert quote["customerDeliveryFee"] == 50.0  # Standard 5-8km slab untouched by retail surcharge


@pytest.mark.asyncio
async def test_end_to_end_order_snapshot_internal_only_and_zero_dto_leaks():
    """Order placement persists snapshot ONLY internally and leaks ZERO margin fields to Customer/Partner/Rider DTOs."""
    await _reset_db()

    cust = User(
        id="cust-e2e-mg",
        phone="+919900001122",
        role="customer",
        displayName="Aarav Customer",
        email="aarav@example.com",
    )
    await database.collection("users").insert_one(
        {"_id": cust.id, "phone": cust.phone, "role": "customer", "displayName": cust.display_name}
    )
    await database.collection("partner_profiles").insert_one(
        {
            "_id": "partner-mg-1",
            "partnerId": "partner-mg-1",
            "businessName": "PureWash Studios",
            "address": "12 MG Road, Kasganj",
            "latitude": 27.808,
            "longitude": 78.646,
            "verified": True,
            "isOpen": True,
        }
    )
    await database.collection("customer_carts").insert_one(
        {
            "_id": f"{cust.id}:svc-shirt",
            "userId": cust.id,
            "itemId": "svc-shirt",
            "serviceId": "svc-shirt",
            "partnerId": "partner-mg-1",
            "name": "Cotton Shirt Wash",
            "price": 250,
            "unit": "order",
            "qty": 1,
        }
    )

    payload = PlaceOrderPayload(
        serviceLabel="Cotton Shirt Wash",
        address=OrderAddress(
            id="addr-1",
            label="Home",
            line="44 Civil Lines",
            cityLine="Kasganj, Uttar Pradesh",
            phone="+919900001122",
            latitude=27.818,
            longitude=78.656,
        ),
        pickup=OrderPickup(date="Today", slot="4 PM - 6 PM", express=False),
        payment=OrderPaymentPayload(mode="online", label="UPI"),
        partnerId="partner-mg-1",
    )

    order_resp = await order_repository.create(cust, payload)
    _assert_zero_margin_leak(order_resp)

    # Check Cart, Summary, Customer by_id, Partner serialization, Rider sanitization, and Public Price API
    cart_resp = await cart_repository.cart(cust.id)
    summary_resp = await cart_repository.summary(cust.id)
    by_id_resp = await order_repository.by_id(cust.id, order_resp.id)
    raw_order_doc = await database.find_one("customer_orders", {"code": order_resp.code})
    assert raw_order_doc is not None
    _assert_zero_margin_leak(raw_order_doc)
    _assert_zero_margin_leak(to_partner_order(dict(raw_order_doc)))
    _assert_zero_margin_leak(sanitize_order_for_partner(dict(raw_order_doc)))
    _assert_zero_margin_leak(sanitize_order_for_rider(dict(raw_order_doc)))
    _assert_zero_margin_leak(cart_resp)
    _assert_zero_margin_leak(summary_resp)
    _assert_zero_margin_leak(by_id_resp)

    # Verify HTTP /api/finance-engine/price/calculate leaks ZERO internal margin fields
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        api_res = await client.post(
            "/api/finance-engine/price/calculate",
            json={
                "items": [{"price": 250, "quantity": 1, "name": "Cotton Shirt"}],
                "distanceKm": 2.0,
                "isMember": False,
            },
        )
        assert api_res.status_code == 200
        _assert_zero_margin_leak(api_res.json())

    # Verify internal snapshot WAS stored safely inside internal DB audit & ledger collections
    margin_audit = await database.find_one(ORDER_MARGIN_AUDITS_COLLECTION, {"orderCode": order_resp.code})
    assert margin_audit is not None
    assert margin_audit["floorInr"] == MIN_PLATFORM_NET_EARNING_INR
    assert margin_audit["projectedNetMargin"] >= MIN_PLATFORM_NET_EARNING_INR

    order_fin = await database.find_one("order_financials", {"_id": raw_order_doc["_id"]})
    assert order_fin is not None
    assert "marginGuardSnapshot" in order_fin
    assert order_fin["marginGuardSnapshot"]["floorInr"] == MIN_PLATFORM_NET_EARNING_INR

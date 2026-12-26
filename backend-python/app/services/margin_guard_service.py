"""Silent Platform Margin Guard Service (100% Backend-Only).

Enforces a minimum per-order Net Contribution Margin floor (default ₹50.0 INR,
configured purely via backend Settings / env `MIN_PLATFORM_NET_EARNING_INR`).

STRICT SECURITY & VISIBILITY INVARIANTS:
- Never return, serialize, or expose margin-guard constants (`₹50` floor),
  shortfall deltas, direct 2-ride cost estimates, PG fee estimates, or internal
  realized platform net margins inside Customer, Partner, or Rider APIs, DTOs,
  or WebSocket/SSE broadcasts.
- Customer APIs only receive standard fields (`deliveryFee`, `delivery`,
  `platformFee`, `handlingFee`, `handling`, `freeDeliveryMinOrder`).
- Partner commission stays strictly on `commission_engine` standard/tier/custom
  rates with normal `(A + B) - (C + D + E + F)` settlements.
- Rider earnings stay at 0% commission (100% net fare + 100% tips).
- B2B commercial orders are excluded from retail 2-ride shortfall surcharges.
"""

from __future__ import annotations

import logging
import math
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.config import get_settings
from app.db.client import database
from app.services.commission_engine import commission_engine
from app.services.distance_rate_engine import distance_rate_engine

logger = logging.getLogger(__name__)

# Configurable backend-only constant default; runtime reads Settings.min_platform_net_earning_inr
MIN_PLATFORM_NET_EARNING_INR: float = 50.0

ORDER_MARGIN_AUDITS_COLLECTION = "order_margin_audits"
FINANCIAL_ANOMALIES_COLLECTION = "financial_anomalies"

# Defense-in-depth key blocklist stripped from all non-admin DTOs & broadcasts
INTERNAL_MARGIN_KEYS: Tuple[str, ...] = (
    "marginGuardSnapshot",
    "margin_guard_snapshot",
    "marginGuard",
    "margin_guard",
    "marginProtectionEnabled",
    "targetPlatformProfit",
    "platformProfitFloor",
    "minPlatformNetEarningInr",
    "shortfallDelta",
    "marginShortfall",
    "internalPlatformNetEarning",
    "actualRealizedMargin",
    "maxSafeLoyaltyInr",
    "membershipSubsidyUsed",
    "plusFreeDeliveryRadiusApplied",
)

_NON_PG_MODES = frozenset({"cod", "cash", "wallet", "qp_wallet", "cash_on_delivery"})


def get_min_platform_net_earning_inr(override_floor: Optional[float] = None) -> float:
    """Resolve backend-only per-order net margin floor (INR), honoring live Finance Rules cache."""
    if override_floor is not None:
        return max(0.0, float(override_floor))
    try:
        from app.services.unified_finance_service import unified_finance_service
        cached_rules = getattr(unified_finance_service, "_rules_cache", None)
        if isinstance(cached_rules, dict):
            d_cfg = cached_rules.get("delivery") or {}
            if d_cfg.get("marginProtectionEnabled") is False:
                return 0.0
            if d_cfg.get("targetPlatformProfit") is not None:
                return max(0.0, float(d_cfg["targetPlatformProfit"]))
    except Exception:
        pass
    try:
        val = float(getattr(get_settings(), "min_platform_net_earning_inr", MIN_PLATFORM_NET_EARNING_INR))
        return max(0.0, val)
    except Exception:
        return MIN_PLATFORM_NET_EARNING_INR


async def get_live_margin_guard_settings(
    city: Optional[str] = None,
    area: Optional[str] = None,
    *,
    rules: Optional[Dict[str, Any]] = None,
) -> Tuple[bool, float]:
    """Fetch live (marginProtectionEnabled, targetPlatformProfit) from active financial_rules."""
    try:
        from app.services.unified_finance_service import resolve_area_rule_override, unified_finance_service
        eff_rules = rules if isinstance(rules, dict) else await unified_finance_service.get_active_rules()
        d_cfg = eff_rules.get("delivery") or {}
        enabled = bool(d_cfg.get("marginProtectionEnabled", True))
        area_ov = resolve_area_rule_override(eff_rules, city, area) if (city or area) else None
        raw_floor = (
            area_ov.get("targetPlatformProfit")
            if (area_ov and area_ov.get("targetPlatformProfit") is not None)
            else d_cfg.get("targetPlatformProfit")
        )
        floor_val = max(0.0, float(raw_floor)) if raw_floor is not None else get_min_platform_net_earning_inr()
        return enabled, (floor_val if enabled else 0.0)
    except Exception:
        return True, get_min_platform_net_earning_inr()


def is_b2b_order(order_or_flags: Any) -> bool:
    """Detect whether an order or quote context is B2B commercial (excluded from retail 2-ride guard)."""
    if isinstance(order_or_flags, bool):
        return order_or_flags
    if not isinstance(order_or_flags, dict):
        return False
    if bool(order_or_flags.get("isB2B") or order_or_flags.get("is_b2b") or order_or_flags.get("b2bClientId")):
        return True
    order_type = str(order_or_flags.get("orderType") or order_or_flags.get("order_type") or order_or_flags.get("channel") or "").strip().lower()
    if order_type == "b2b" or order_type.startswith("b2b_"):
        return True
    oid = str(order_or_flags.get("_id") or order_or_flags.get("id") or order_or_flags.get("code") or "").strip().upper()
    return oid.startswith("B2B")


def strip_internal_margin_fields(payload: Any) -> Any:
    """Recursively strip any internal margin-guard keys from customer/partner/rider payloads."""
    if isinstance(payload, list):
        for item in payload:
            strip_internal_margin_fields(item)
        return payload
    if not isinstance(payload, dict):
        return payload

    for k in INTERNAL_MARGIN_KEYS:
        payload.pop(k, None)

    for nested_key in ("financialSnapshot", "pricingSnapshot", "pricing", "totals", "settlement", "membership", "card"):
        nested = payload.get(nested_key)
        if isinstance(nested, dict):
            strip_internal_margin_fields(nested)
    return payload


def estimate_2_ride_cost(
    distance_km: float = 2.0,
    *,
    pickup_fare: Optional[float] = None,
    dropoff_fare: Optional[float] = None,
    rider_express_bonus: float = 0.0,
    is_rain: bool = False,
    city: Optional[str] = None,
    single_rider_mode: Optional[bool] = None,
) -> Dict[str, Any]:
    """Estimate total fleet payout using live DistanceRateEngine (0% rider commission).

    When `single_rider_mode` is True (and no separate pickup/dropoff overrides were passed),
    uses the unified 1-Rider Round-Trip fare (`calculate_round_trip_fare`, e.g. ₹40 base + ₹8/km).
    """
    dist = max(0.1, float(distance_km or 2.0))
    cfg = distance_rate_engine.get_config()
    eff_single_rider = (
        bool(single_rider_mode)
        if single_rider_mode is not None
        else (pickup_fare is None and dropoff_fare is None and bool(cfg.get("singleRiderMode", True)))
    )
    bonus = round(max(0.0, float(rider_express_bonus or 0.0)), 2)

    if eff_single_rider and pickup_fare is None and dropoff_fare is None:
        rt_total = round(
            float(
                distance_rate_engine.calculate_round_trip_fare(
                    distance_km=dist,
                    is_rain=is_rain,
                    is_express=False,
                    city=city,
                ).totalFare
            ),
            2,
        )
        opt_pk_pct = float(cfg.get("optOutPickupSharePercent", 40.0))
        est_pickup = round(rt_total * (opt_pk_pct / 100.0), 2)
        est_dropoff = round(rt_total - est_pickup, 2)
        total = round(rt_total + bonus, 2)
        return {
            "singleRiderMode": True,
            "estPickupFare": est_pickup,
            "estDropoffFare": est_dropoff,
            "estExpressRiderBonus": bonus,
            "est2RideCost": total,
        }

    if pickup_fare is not None:
        est_pickup = round(max(0.0, float(pickup_fare)), 2)
    else:
        est_pickup = round(
            float(
                distance_rate_engine.calculate_trip_fare(
                    distance_km=dist,
                    is_rain=is_rain,
                    is_express=False,
                    city=city,
                ).totalFare
            ),
            2,
        )

    if dropoff_fare is not None:
        est_dropoff = round(max(0.0, float(dropoff_fare)), 2)
    else:
        est_dropoff = round(
            float(
                distance_rate_engine.calculate_trip_fare(
                    distance_km=dist,
                    is_rain=is_rain,
                    is_express=False,
                    city=city,
                ).totalFare
            ),
            2,
        )

    total = round(est_pickup + est_dropoff + bonus, 2)
    return {
        "singleRiderMode": False,
        "estPickupFare": est_pickup,
        "estDropoffFare": est_dropoff,
        "estExpressRiderBonus": bonus,
        "est2RideCost": total,
    }


def _estimate_pg_fee(payable_inr: float, payment_mode: str = "upi", pg_fee_rate: float = 0.02) -> float:
    mode = str(payment_mode or "upi").strip().lower()
    if mode in _NON_PG_MODES:
        return 0.0
    rate = max(0.0, float(pg_fee_rate or 0.0))
    return round(max(0.0, float(payable_inr)) * rate, 2)


class MarginGuardService:
    """Backend-only contribution margin guard across quote, snapshot, loyalty, and settlement."""

    def evaluate_quote_margin(
        self,
        *,
        items_subtotal: float,
        distance_km: float = 2.0,
        base_delivery_fee: float = 30.0,
        base_platform_fee: float = 5.0,
        base_handling_fee: float = 15.0,
        other_service_fees: float = 0.0,
        discount_amount: float = 0.0,
        payment_mode: str = "upi",
        pg_fee_rate: float = 0.02,
        min_loyalty_reserve: float = 0.0,
        partner_commission_rate: Optional[float] = None,
        partner_monthly_orders: int = 0,
        partner_rating: Optional[float] = None,
        base_commission_rate: Optional[float] = None,
        tier_rules: Optional[Dict[str, Any]] = None,
        commission_base_amount: Optional[float] = None,
        partner_doc: Optional[Dict[str, Any]] = None,
        commission_gst_rate: float = 0.18,
        commission_gst_exclusive: bool = True,
        is_member: bool = False,
        eligible_for_free_delivery: bool = False,
        configured_free_delivery_min: float = 499.0,
        plus_free_delivery_min_order: float = 249.0,
        plus_free_delivery_base_max_km: float = 5.0,
        plus_free_delivery_8km_min_order: float = 399.0,
        plus_free_delivery_max_km: float = 8.0,
        plus_quota_remaining: int = 5,
        single_rider_mode: Optional[bool] = None,
        is_b2b: bool = False,
        order_type: str = "retail",
        pickup_fare: Optional[float] = None,
        dropoff_fare: Optional[float] = None,
        rider_express_bonus: float = 0.0,
        is_rain: bool = False,
        city: Optional[str] = None,
        laundry_gst: Optional[float] = None,
        service_gst_rate: float = 0.18,
        delivery_gst_rate: Optional[float] = None,
        delivery_subsidy_owner: Optional[str] = None,
        gst_enabled: bool = True,
        gst_inclusive: bool = False,
        floor_inr: Optional[float] = None,
        margin_protection_enabled: bool = True,
    ) -> Dict[str, Any]:
        """Compute silent quote adjustments so projected net contribution margin >= ₹50.

        Returns internal evaluation details including standard fee outputs
        (`customerDeliveryFee`, `platformFee`, `handlingFee`, `isFreeDelivery`,
        `dynamicFreeDeliveryMinOrder`) AND `marginGuardSnapshot` for internal
        backend persistence ONLY.
        """
        from app.services.marketplace_tax_service import (
            resolve_delivery_subsidy_owner,
            resolve_partner_tax_profile,
        )

        eff_guard_enabled = bool(margin_protection_enabled)
        floor = 0.0 if not eff_guard_enabled else get_min_platform_net_earning_inr(floor_inr)
        subtotal = max(0.0, float(items_subtotal or 0.0))
        taxable_laundry = max(0.0, round(subtotal - max(0.0, float(discount_amount or 0.0)), 2))
        comm_base = max(0.0, float(commission_base_amount)) if commission_base_amount is not None else taxable_laundry

        p_tax = resolve_partner_tax_profile(partner_doc)
        if laundry_gst is not None:
            eff_laundry_gst = float(laundry_gst)
        elif gst_enabled and float(p_tax["itemGstRate"]) > 0.0:
            item_rate = float(p_tax["itemGstRate"])
            eff_laundry_gst = (
                round(taxable_laundry - (taxable_laundry / (1.0 + item_rate)), 2)
                if gst_inclusive
                else round(taxable_laundry * item_rate, 2)
            )
        else:
            eff_laundry_gst = 0.0

        if partner_commission_rate is not None:
            raw_r = float(partner_commission_rate)
            effective_comm_rate = (raw_r / 100.0) if raw_r > 1.0 else raw_r
            tier_name = "Custom"
        else:
            merged_comm_cfg: Dict[str, Any] = {}
            if isinstance(tier_rules, dict):
                merged_comm_cfg.update(tier_rules)
            if base_commission_rate is not None:
                br = float(base_commission_rate)
                br_dec = (br / 100.0) if br > 1.0 else br
                merged_comm_cfg.setdefault("standardRate", br_dec)
            tier_eval = commission_engine.calculate_partner_tier(
                int(partner_monthly_orders or 0),
                rules={"commission": merged_comm_cfg} if merged_comm_cfg else None,
                partner_rating=float(partner_rating or 0.0),
            )
            effective_comm_rate = float(tier_eval["commissionRate"])
            tier_name = str(tier_eval.get("tier") or "Standard")
        expected_commission = round(comm_base * effective_comm_rate, 2)
        eff_comm_gst_rate = float(commission_gst_rate or 0.0) if gst_enabled else 0.0
        # Under Option A Exclusive: Partner is billed 18% GST on top of commission; QuickPress retains ex-GST commission.
        # Under Inclusive: commission contains GST, so true ex-GST platform commission is divided by (1 + rate).
        expected_commission_ex_gst = (
            expected_commission
            if (commission_gst_exclusive or eff_comm_gst_rate <= 0.0)
            else round(expected_commission / (1.0 + eff_comm_gst_rate), 2)
        )
        comm_eval = {"commissionRate": effective_comm_rate, "commissionAmount": expected_commission, "tier": tier_name}

        b_del = round(max(0.0, float(base_delivery_fee or 0.0)), 2)
        b_plat = round(max(0.0, float(base_platform_fee or 0.0)), 2)
        b_hand = round(max(0.0, float(base_handling_fee or 0.0)), 2)
        loyalty_res = round(max(0.0, float(min_loyalty_reserve or 0.0)), 2)
        other_fees = round(max(0.0, float(other_service_fees or 0.0)), 2)

        # B2B commercial exclusion: never apply retail 2-ride shortfall surcharge
        if is_b2b_order({"isB2B": is_b2b, "orderType": order_type}):
            applied_del = 0.0 if eligible_for_free_delivery else b_del
            return {
                "customerDeliveryFee": applied_del,
                "platformFee": b_plat,
                "handlingFee": b_hand,
                "deliveryAndHandlingFee": round(applied_del + b_plat + b_hand, 2),
                "isFreeDelivery": bool(eligible_for_free_delivery),
                "deliverySubsidy": b_del if eligible_for_free_delivery else 0.0,
                "dynamicFreeDeliveryMinOrder": float(configured_free_delivery_min or 0.0),
                "freeDeliveryBlockedByGuard": False,
                "expectedPartnerCommission": expected_commission,
                "expectedPartnerCommissionExGst": expected_commission_ex_gst,
                "effectiveCommissionRate": effective_comm_rate,
                "partnerTier": comm_eval.get("tier"),
                "estPgFee": 0.0,
                "est2RideCost": 0.0,
                "totalDirectCost": 0.0,
                "requiredInflow": 0.0,
                "shortfall": 0.0,
                "projectedNetMargin": expected_commission_ex_gst,
                "b2bExcluded": True,
                "marginGuardSnapshot": {
                    "b2bExcluded": True,
                    "floorInr": floor,
                    "expectedPartnerCommission": expected_commission,
                    "expectedPartnerCommissionExGst": expected_commission_ex_gst,
                    "effectiveCommissionRate": effective_comm_rate,
                    "evaluatedAt": datetime.now(timezone.utc).isoformat(),
                },
            }

        ride_est = estimate_2_ride_cost(
            distance_km=distance_km,
            pickup_fare=pickup_fare,
            dropoff_fare=dropoff_fare,
            rider_express_bonus=rider_express_bonus,
            is_rain=is_rain,
            city=city,
            single_rider_mode=single_rider_mode,
        )
        is_own_fleet = bool(
            isinstance(partner_doc, dict)
            and (
                partner_doc.get("deliveryFleetMode") == "partner_own_fleet"
                or partner_doc.get("usesOwnRiders") is True
            )
        )
        eff_subsidy_owner = (
            str(delivery_subsidy_owner).strip().lower()
            if str(delivery_subsidy_owner or "").strip().lower() in ("partner", "platform")
            else resolve_delivery_subsidy_owner(partner_doc, commission_rate=effective_comm_rate)
        )
        # For QuickPress Fleet OR platform-funded Choice 1B Own-Fleet, QuickPress bears ride cost;
        # For partner-funded Own-Fleet, QuickPress rider outlay is ₹0 and delivery fee passes through to Partner.
        own_fleet_partner_funded = bool(is_own_fleet and eff_subsidy_owner == "partner")
        est_2_ride_cost = 0.0 if own_fleet_partner_funded else float(ride_est["est2RideCost"])

        eff_del_gst_rate = float(delivery_gst_rate) if delivery_gst_rate is not None else float(service_gst_rate or 0.0)
        eff_plat_gst_rate = float(service_gst_rate or 0.0)

        # Split QuickPress Plus Free-Delivery MOV Rule:
        # 0.0–5.0 km -> ₹249+ MOV; 5.0–8.0 km -> ₹399+ MOV; > 8.0 km -> Margin Guard enforces full floor.
        dist_val = max(0.0, float(distance_km or 2.0))
        plus_base_max = float(plus_free_delivery_base_max_km or 5.0)
        plus_max = float(plus_free_delivery_max_km or 8.0)
        plus_mov_5km = float(plus_free_delivery_min_order or 249.0)
        plus_mov_8km = float(plus_free_delivery_8km_min_order or 399.0)
        effective_plus_mov = plus_mov_8km if dist_val > plus_base_max else plus_mov_5km

        plus_radius_eligible = (
            bool(is_member)
            and bool(eligible_for_free_delivery)
            and subtotal >= effective_plus_mov
            and dist_val <= plus_max
            and int(plus_quota_remaining or 0) > 0
        )

        # Converge PG fee + fee shortfall over 3 fixed-point passes so PG fee on
        # the post-tax customer payable (0% or 18% laundry GST + 5%/18% fee GST) never erodes ₹50 net profit.
        cand_del = 0.0 if eligible_for_free_delivery else b_del
        platform_fee = b_plat
        handling_fee = b_hand
        is_free_delivery = bool(eligible_for_free_delivery)
        free_blocked = False
        est_pg_fee = 0.0
        total_direct_cost = round(est_2_ride_cost + loyalty_res, 2)
        required_inflow = round(total_direct_cost + floor, 2)
        shortfall = 0.0

        for _ in range(3):
            plat_and_other = platform_fee + handling_fee + other_fees
            prelim_service_fees = cand_del + plat_and_other
            prelim_svc_gst = (
                round((cand_del * eff_del_gst_rate) + (plat_and_other * eff_plat_gst_rate), 2)
                if (gst_enabled and not gst_inclusive)
                else 0.0
            )
            prelim_payable = taxable_laundry + eff_laundry_gst + prelim_service_fees + prelim_svc_gst
            new_pg_fee = _estimate_pg_fee(prelim_payable, payment_mode=payment_mode, pg_fee_rate=pg_fee_rate)
            est_pg_fee = new_pg_fee

            total_direct_cost = round(est_2_ride_cost + est_pg_fee + loyalty_res, 2)
            required_inflow = round(total_direct_cost + floor, 2)
            shortfall = max(0.0, round(required_inflow - expected_commission_ex_gst, 2))

            if not eff_guard_enabled:
                is_free_delivery = bool(eligible_for_free_delivery)
                free_blocked = False
                platform_fee = b_plat
                handling_fee = b_hand
                new_del = 0.0 if eligible_for_free_delivery else b_del
                if abs(new_del - cand_del) < 0.01:
                    cand_del = new_del
                    break
                cand_del = new_del
                continue

            if own_fleet_partner_funded:
                # Partner pays their own delivery subsidy & gets paid-delivery pass-through.
                # QuickPress platform revenue on this leg comes from commission + platform_fee + handling_fee.
                new_del = 0.0 if eligible_for_free_delivery else b_del
                is_free_delivery = bool(eligible_for_free_delivery)
                free_blocked = False
                platform_fee = b_plat
                req_plat_plus_hand = float(math.ceil(shortfall))
                handling_fee = max(b_hand, max(0.0, round(req_plat_plus_hand - platform_fee, 2)))
                if abs(new_del - cand_del) < 0.01:
                    cand_del = new_del
                    break
                cand_del = new_del
                continue

            # QuickPress Plus / Free Delivery Guard:
            # 1) Plus member within 8km & tiered MOV (₹249 <=5km, ₹399 5–8km) unlocks ₹0 delivery.
            # 2) Otherwise waive only if post-tax ex-GST commission - total_direct_cost >= floor.
            can_waive_delivery = bool(eligible_for_free_delivery) and (
                plus_radius_eligible or (expected_commission_ex_gst - total_direct_cost) >= floor
            )

            if can_waive_delivery:
                is_free_delivery = True
                free_blocked = False
                new_del = 0.0
                platform_fee = b_plat
                handling_fee = b_hand
            else:
                is_free_delivery = False
                free_blocked = bool(eligible_for_free_delivery)
                base_combined = round(b_del + b_plat + b_hand, 2)
                required_customer_fees = float(math.ceil(shortfall))
                target_combined = max(base_combined, required_customer_fees)
                platform_fee = b_plat
                handling_fee = b_hand
                new_del = max(0.0, round(target_combined - platform_fee - handling_fee, 2))

            if abs(new_del - cand_del) < 0.01:
                cand_del = new_del
                break
            cand_del = new_del

        customer_delivery_fee = round(cand_del, 2)
        delivery_and_handling_fee = round(customer_delivery_fee + platform_fee + handling_fee, 2)
        delivery_subsidy = b_del if (is_free_delivery and not own_fleet_partner_funded) else 0.0

        # Compute dynamic safe free-delivery MOV at the active post-tax commission rate
        safe_comm_rate = effective_comm_rate if (commission_gst_exclusive or eff_comm_gst_rate <= 0.0) else (effective_comm_rate / (1.0 + eff_comm_gst_rate))
        safe_rate = max(0.01, safe_comm_rate)
        safe_mov_exact = math.ceil((total_direct_cost + floor) / safe_rate) if comm_base >= 0 else 0
        baseline_cfg_mov = float(configured_free_delivery_min or 0.0)
        dynamic_free_mov = float(max(baseline_cfg_mov, float(safe_mov_exact)))
        if is_member and dist_val <= plus_max and int(plus_quota_remaining or 0) > 0:
            dynamic_free_mov = float(effective_plus_mov)
        elif eligible_for_free_delivery and is_free_delivery and is_member:
            dynamic_free_mov = 0.0

        qp_retained_fees = (platform_fee + handling_fee) if own_fleet_partner_funded else delivery_and_handling_fee
        total_inflow = round(expected_commission_ex_gst + qp_retained_fees, 2)
        projected_net_margin = round(total_inflow - total_direct_cost, 2)
        membership_subsidy_used = (
            max(0.0, round(floor - projected_net_margin, 2))
            if (is_free_delivery and plus_radius_eligible and projected_net_margin < floor)
            else 0.0
        )

        snapshot = {
            "floorInr": floor,
            "b2bExcluded": False,
            "singleRiderMode": bool(ride_est.get("singleRiderMode")),
            "plusFreeDeliveryRadiusApplied": bool(is_free_delivery and plus_radius_eligible),
            "membershipSubsidyUsed": membership_subsidy_used,
            "paymentMode": str(payment_mode or "upi").lower(),
            "itemsSubtotal": round(subtotal, 2),
            "commissionBase": round(comm_base, 2),
            "effectiveCommissionRate": round(effective_comm_rate, 4),
            "partnerTier": comm_eval.get("tier"),
            "expectedPartnerCommission": round(expected_commission, 2),
            "expectedPartnerCommissionExGst": round(expected_commission_ex_gst, 2),
            "partnerGstRegistrationType": p_tax["gstRegistrationType"],
            "estLaundryGst": eff_laundry_gst,
            "estPickupFare": ride_est["estPickupFare"],
            "estDropoffFare": ride_est["estDropoffFare"],
            "estExpressRiderBonus": ride_est["estExpressRiderBonus"],
            "est2RideCost": est_2_ride_cost,
            "estPgFee": est_pg_fee,
            "minLoyaltyReserve": loyalty_res,
            "totalDirectCost": total_direct_cost,
            "requiredInflow": required_inflow,
            "shortfall": shortfall,
            "appliedCustomerDeliveryFee": customer_delivery_fee,
            "appliedPlatformFee": platform_fee,
            "appliedHandlingFee": handling_fee,
            "deliveryAndHandlingFee": delivery_and_handling_fee,
            "freeDeliveryRequested": bool(eligible_for_free_delivery),
            "freeDeliveryGranted": bool(is_free_delivery),
            "freeDeliveryBlockedByGuard": bool(free_blocked),
            "dynamicFreeDeliveryMinOrder": dynamic_free_mov,
            "projectedNetMargin": projected_net_margin,
            "evaluatedAt": datetime.now(timezone.utc).isoformat(),
        }

        return {
            "customerDeliveryFee": customer_delivery_fee,
            "platformFee": platform_fee,
            "handlingFee": handling_fee,
            "deliveryAndHandlingFee": delivery_and_handling_fee,
            "isFreeDelivery": is_free_delivery,
            "deliverySubsidy": delivery_subsidy,
            "dynamicFreeDeliveryMinOrder": dynamic_free_mov,
            "freeDeliveryDistanceBand": ("5–8 km" if (is_member and dist_val > plus_base_max and dist_val <= plus_max) else "0–5 km"),
            "freeDeliveryBlockedByGuard": free_blocked,
            "expectedPartnerCommission": round(expected_commission, 2),
            "expectedPartnerCommissionExGst": round(expected_commission_ex_gst, 2),
            "effectiveCommissionRate": round(effective_comm_rate, 4),
            "partnerTier": comm_eval.get("tier"),
            "estPgFee": est_pg_fee,
            "est2RideCost": est_2_ride_cost,
            "totalDirectCost": total_direct_cost,
            "requiredInflow": required_inflow,
            "shortfall": shortfall,
            "projectedNetMargin": projected_net_margin,
            "b2bExcluded": False,
            "marginGuardSnapshot": snapshot,
        }

    async def persist_order_margin_audit(
        self,
        order_id: str,
        order_code: str,
        snapshot: Dict[str, Any],
        *,
        user_id: Optional[str] = None,
        partner_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Persist margin-guard snapshot strictly in internal DB collections (never on public order DTOs)."""
        now_iso = datetime.now(timezone.utc).isoformat()
        audit_doc = {
            "_id": f"mg-{order_id}",
            "orderId": str(order_id),
            "orderCode": str(order_code or order_id),
            "userId": str(user_id or ""),
            "partnerId": str(partner_id or ""),
            **(snapshot or {}),
            "updatedAt": now_iso,
        }
        try:
            await database.update_one(
                ORDER_MARGIN_AUDITS_COLLECTION,
                {"_id": audit_doc["_id"]},
                {"$set": audit_doc, "$setOnInsert": {"createdAt": now_iso}},
                upsert=True,
            )
        except Exception as err:
            logger.warning("Margin audit persist failed for order %s: %s", order_id, err)
        return audit_doc

    async def _resolve_actual_order_economics(
        self,
        order: Dict[str, Any],
        *,
        settlement_doc: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """Compute actual realized inflows & direct outflows from live order, rides, and settlement docs."""
        order_id = str(order.get("_id") or order.get("id") or "").strip()
        snap = order.get("financialSnapshot") or {}
        totals = order.get("totals") or {}
        pricing = order.get("pricing") or {}

        fin_doc = await database.find_one("order_financials", {"_id": order_id}) if order_id else None
        stl_doc = settlement_doc or (await database.find_one("order_settlements", {"orderId": order_id}) if order_id else None)
        audit_doc = await database.find_one(ORDER_MARGIN_AUDITS_COLLECTION, {"orderId": order_id}) if order_id else None

        # 1. Actual Partner Commission
        actual_commission: Optional[float] = None
        for src, key in (
            (stl_doc, "platformCommission"),
            (fin_doc, "quickpressCommission"),
            (snap, "commission"),
            (snap, "platformEstimatedCommission"),
            (audit_doc, "expectedPartnerCommission"),
        ):
            if isinstance(src, dict) and src.get(key) is not None:
                actual_commission = float(src[key])
                break
        if actual_commission is None:
            items_sub = float(snap.get("itemsSubtotal") or totals.get("itemsTotal") or order.get("subtotal") or order.get("total") or 0.0)
            comm_rate = float(snap.get("commissionRate") or (audit_doc or {}).get("effectiveCommissionRate") or 0.25)
            actual_commission = round(items_sub * comm_rate, 2)

        # 2. Actual Customer Fees collected by QuickPress (delivery + platform + handling + extras)
        cust_del = float(
            snap.get("deliveryFee")
            if snap.get("deliveryFee") is not None
            else (totals.get("delivery") if totals.get("delivery") is not None else pricing.get("deliveryFee", 0.0))
        )
        cust_plat = float(snap.get("platformFee") or 0.0)
        cust_hand = float(snap.get("handlingFee") if snap.get("handlingFee") is not None else totals.get("handling", 0.0))
        # Guard against double-counting if totals.handling combined platformFee + handlingFee when snap didn't
        if snap.get("handlingFee") is None and snap.get("platformFee") is None and totals.get("handling") is not None:
            cust_plat = 0.0
            cust_hand = float(totals.get("handling") or 0.0)
        cust_extra = float(snap.get("convenienceFee") or 0.0) + float(snap.get("packagingFee") or 0.0) + float(snap.get("serviceCharge") or 0.0)
        actual_customer_fees = round(max(0.0, cust_del + cust_plat + cust_hand + cust_extra), 2)

        # 3. Actual Rider Payout (respects Single-Rider Round-Trip vs 2-Ride)
        rides: List[Dict[str, Any]] = []
        if order_id:
            rides = await database.find_many("rides", {"orderId": order_id}) or []

        is_single_rider_rt = bool(
            order.get("singleRiderMode")
            or (audit_doc or {}).get("singleRiderMode")
            or any(r.get("singleRiderMode") for r in rides)
        ) and not bool(order.get("isReassigned") or order.get("riderDeliveryOptOut"))

        if isinstance(stl_doc, dict) and stl_doc.get("totalRiderPayout") is not None:
            actual_2_ride_payout = round(float(stl_doc["totalRiderPayout"]), 2)
        elif rides:
            if is_single_rider_rt:
                actual_2_ride_payout = round(
                    max(
                        float(
                            r.get("roundTripTotalFare")
                            or r.get("actualFare")
                            or r.get("finalFare")
                            or r.get("riderEarning")
                            or r.get("estimatedEarning")
                            or 0.0
                        )
                        for r in rides
                    ),
                    2,
                )
            else:
                actual_2_ride_payout = round(
                    sum(
                        float(
                            r.get("actualFare")
                            or r.get("finalFare")
                            or r.get("riderEarning")
                            or r.get("estimatedEarning")
                            or 0.0
                        )
                        for r in rides
                    ),
                    2,
                )
        elif snap.get("actualRiderPayout") is not None:
            actual_2_ride_payout = round(float(snap["actualRiderPayout"]), 2)
        elif audit_doc and audit_doc.get("est2RideCost") is not None:
            actual_2_ride_payout = round(float(audit_doc["est2RideCost"]), 2)
        else:
            actual_2_ride_payout = float(snap.get("riderAmount") or snap.get("estimatedRiderPayout") or 40.0)

        # 4. Actual PG Fee
        pay_obj = order.get("payment") or {}
        pay_mode = str(pay_obj.get("mode") or order.get("paymentMethod") or "upi").strip().lower()
        grand_total = float(snap.get("grandTotal") or totals.get("grandTotal") or order.get("grand_total") or order.get("total") or 0.0)
        recorded_pg = None
        for src, key in ((fin_doc, "gatewayFee"), (snap, "gatewayFee"), (audit_doc, "estPgFee")):
            if isinstance(src, dict) and src.get(key) is not None and float(src[key]) > 0:
                recorded_pg = float(src[key])
                break
        if pay_mode in _NON_PG_MODES:
            actual_pg_fee = 0.0
        elif recorded_pg is not None:
            actual_pg_fee = round(recorded_pg, 2)
        else:
            actual_pg_fee = _estimate_pg_fee(grand_total, payment_mode=pay_mode)

        # Resolve if order has real financial / fulfillment records vs bare pre-placement stub
        has_real_economics = bool(
            fin_doc
            or stl_doc
            or audit_doc
            or rides
            or (isinstance(snap, dict) and any(k in snap for k in ("commission", "platformEstimatedCommission", "deliveryFee", "handlingFee", "riderAmount")))
        )

        actual_realized_margin = round(
            actual_commission + actual_customer_fees - actual_2_ride_payout - actual_pg_fee,
            2,
        )
        return {
            "orderId": order_id,
            "hasRealEconomics": has_real_economics,
            "actualCommission": round(actual_commission, 2),
            "actualCustomerFees": actual_customer_fees,
            "actual2RidePayout": actual_2_ride_payout,
            "actualPgFee": actual_pg_fee,
            "actualRealizedMargin": actual_realized_margin,
        }

    async def cap_loyalty_reward_points(
        self,
        *,
        points: int,
        points_per_rupee: int,
        order: Dict[str, Any],
        trigger_source: str = "on_delivered",
        floor_inr: Optional[float] = None,
    ) -> Dict[str, Any]:
        """Cap loyalty scratch card points so reward INR never pushes order net margin below ₹50."""
        raw_pts = max(0, int(points or 0))
        rate = max(1, int(points_per_rupee or 10))
        floor = get_min_platform_net_earning_inr(floor_inr)

        if raw_pts <= 0 or is_b2b_order(order):
            return {
                "cappedPoints": raw_pts,
                "originalPoints": raw_pts,
                "maxSafeLoyaltyInr": None,
                "actualRealizedMargin": None,
                "wasCapped": False,
                "eligibleForScratchCard": True,
            }

        econ = await self._resolve_actual_order_economics(order)
        order_status = str(order.get("status") or "").strip().lower()
        is_delivered_stage = trigger_source == "on_delivered" or order_status in ("delivered", "completed")
        if not econ["hasRealEconomics"] and not is_delivered_stage:
            return {
                "cappedPoints": raw_pts,
                "originalPoints": raw_pts,
                "maxSafeLoyaltyInr": None,
                "actualRealizedMargin": None,
                "wasCapped": False,
                "eligibleForScratchCard": True,
            }

        actual_realized_margin = float(econ["actualRealizedMargin"])
        max_safe_loyalty_inr = max(0.0, round(actual_realized_margin - floor, 2))
        if max_safe_loyalty_inr < 5.0:
            # Red Flag 5 Safeguard: Never issue ₹0 or sub-₹5 scratch cards when safe reward headroom < ₹5
            return {
                "cappedPoints": 0,
                "originalPoints": raw_pts,
                "maxSafeLoyaltyInr": max_safe_loyalty_inr,
                "actualRealizedMargin": actual_realized_margin,
                "wasCapped": True,
                "eligibleForScratchCard": False,
            }

        max_safe_points = int(math.floor(max_safe_loyalty_inr * rate))
        capped_points = max(0, min(raw_pts, max_safe_points))
        eligible = capped_points >= (rate * 5)

        return {
            "cappedPoints": capped_points if eligible else 0,
            "originalPoints": raw_pts,
            "maxSafeLoyaltyInr": max_safe_loyalty_inr,
            "actualRealizedMargin": actual_realized_margin,
            "wasCapped": capped_points < raw_pts or not eligible,
            "eligibleForScratchCard": eligible,
        }

    async def audit_settlement_margin(
        self,
        order: Dict[str, Any],
        settlement_doc: Dict[str, Any],
        *,
        floor_inr: Optional[float] = None,
    ) -> Optional[Dict[str, Any]]:
        """Audit post-delivery settlement margin; log internal MARGIN_FLOOR_BREACH anomaly if < ₹50.

        NEVER deducts retroactively from Partner, Rider, or Customer.
        """
        if is_b2b_order(order):
            return None

        floor = get_min_platform_net_earning_inr(floor_inr)
        if floor_inr is None:
            enabled_cfg, cfg_floor = await get_live_margin_guard_settings(
                city=str((order.get("address") or {}).get("city") or order.get("city") or "") or None,
            )
            if not enabled_cfg:
                return None
            floor = cfg_floor
        econ = await self._resolve_actual_order_economics(order, settlement_doc=settlement_doc)
        actual_realized_margin = float(econ["actualRealizedMargin"])
        order_id = str(order.get("_id") or order.get("id") or econ.get("orderId") or "")
        order_code = str(order.get("code") or settlement_doc.get("orderCode") or order_id[:8].upper())

        now_iso = datetime.now(timezone.utc).isoformat()
        # Update internal margin audit doc with post-settlement realized margin
        if order_id:
            try:
                await database.update_one(
                    ORDER_MARGIN_AUDITS_COLLECTION,
                    {"_id": f"mg-{order_id}"},
                    {
                        "$set": {
                            "orderId": order_id,
                            "orderCode": order_code,
                            "actualCommission": econ["actualCommission"],
                            "actualCustomerFees": econ["actualCustomerFees"],
                            "actual2RidePayout": econ["actual2RidePayout"],
                            "actualPgFee": econ["actualPgFee"],
                            "actualRealizedMargin": actual_realized_margin,
                            "floorBreached": actual_realized_margin < floor,
                            "auditedAt": now_iso,
                        }
                    },
                    upsert=True,
                )
            except Exception as err:
                logger.warning("Post-settlement audit update failed for %s: %s", order_id, err)

        if actual_realized_margin >= floor:
            return None

        shortfall = round(floor - actual_realized_margin, 2)
        anomaly_doc = {
            "_id": f"anom-mfb-{order_id}",
            "type": "MARGIN_FLOOR_BREACH",
            "severity": "HIGH" if actual_realized_margin < 0 else "MEDIUM",
            "orderId": order_id,
            "orderCode": order_code,
            "partnerId": str(settlement_doc.get("partnerId") or order.get("partnerId") or ""),
            "floorInr": floor,
            "actualRealizedMargin": actual_realized_margin,
            "shortfallInr": shortfall,
            "actualCommission": econ["actualCommission"],
            "actualCustomerFees": econ["actualCustomerFees"],
            "actual2RidePayout": econ["actual2RidePayout"],
            "actualPgFee": econ["actualPgFee"],
            "status": "OPEN",
            "title": "MARGIN_FLOOR_BREACH",
            "message": (
                f"Order #{order_code} realized margin ₹{actual_realized_margin:.2f} "
                f"fell below ₹{floor:.2f} floor (2-ride payout ₹{econ['actual2RidePayout']:.2f})."
            ),
            "createdAt": now_iso,
            "updatedAt": now_iso,
        }
        try:
            await database.update_one(
                FINANCIAL_ANOMALIES_COLLECTION,
                {"_id": anomaly_doc["_id"]},
                {"$set": anomaly_doc},
                upsert=True,
            )
            logger.warning(
                "[MarginGuard] MARGIN_FLOOR_BREACH logged for order %s: margin=₹%.2f < ₹%.2f",
                order_code,
                actual_realized_margin,
                floor,
            )
        except Exception as err:
            logger.error("Failed to record MARGIN_FLOOR_BREACH anomaly for %s: %s", order_id, err)

        return anomaly_doc


margin_guard_service = MarginGuardService()

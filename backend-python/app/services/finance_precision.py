"""Integer-paise financial calculation and zero-sum reconciliation helpers.

All monetary figures pass through Decimal -> integer paise (1 INR = 100 paise)
so sub-step totals never drift by Rs 0.01-0.05 under floating-point arithmetic.
"""

from __future__ import annotations

from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, Dict, Iterable, Optional

_HUNDRED = Decimal("100")


def to_paise(value: Any) -> int:
    """Convert any numeric rupee input into exact rounded integer paise."""
    if value is None or value == "":
        return 0
    if isinstance(value, bool):
        return 0
    try:
        dec = Decimal(str(value).strip())
        if not dec.is_finite():
            return 0
        return int((dec * _HUNDRED).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    except (InvalidOperation, ValueError, TypeError):
        return 0


def paise_to_inr(paise: int) -> float:
    """Convert integer paise cleanly back to 2-decimal INR float."""
    return float(Decimal(int(paise)) / _HUNDRED)


def sum_paise(values: Iterable[Any]) -> int:
    """Sum arbitrary rupee values accurately in integer paise."""
    return sum(to_paise(v) for v in values)


def build_zero_sum_order_breakdown(
    *,
    items_subtotal: float,
    delivery_fee: float,
    platform_fee: float,
    laundry_gst: float,
    delivery_gst: float,
    platform_fee_gst: float,
    coupon_discount: float,
    member_discount: float,
    instant_discount: float,
    grand_total: float,
    platform_commission: float,
    commission_gst: float,
    tcs_deduction: float,
    tds_deduction: float,
    partner_payout: float,
    partner_coupon_burn: float,
    partner_delivery_subsidy: float,
    own_fleet_delivery_payout: float,
    is_gst_registered_partner: bool,
    is_own_fleet: bool,
    rider_payout: float,
    gateway_fee: float,
    is_realized: bool,
    retained_fee: float = 0.0,
    platform_delivery_subsidy: float = 0.0,
    platform_extra_discount: Optional[float] = None,
) -> Dict[str, Any]:
    """Compute paisa-exact zero-sum equation + Gross-to-Net P&L order waterfall:

    customerPaid == partnerPayout + riderPayout + quickpressTaxHeld + gatewayFee + platformNetMargin
    """
    if not is_realized:
        ret_p = max(0, to_paise(retained_fee))
        return {
            "customerPaidPaise": ret_p,
            "customerPaid": paise_to_inr(ret_p),
            "partnerPayoutPaise": 0,
            "partnerPayout": 0.0,
            "riderPayoutPaise": 0,
            "riderPayout": 0.0,
            "quickpressTaxHeldPaise": 0,
            "quickpressTaxHeld": 0.0,
            "quickpressServiceGst": 0.0,
            "partnerPassThroughGst": 0.0,
            "platformFeeGst": 0.0,
            "deliveryGst": 0.0,
            "commissionGst": 0.0,
            "tcs": 0.0,
            "tds": 0.0,
            "gatewayFeePaise": 0,
            "gatewayFee": 0.0,
            "platformGrossMarginPaise": ret_p,
            "platformGrossMargin": paise_to_inr(ret_p),
            "platformNetMarginPaise": ret_p,
            "platformNetMargin": paise_to_inr(ret_p),
            "componentMargin": paise_to_inr(ret_p),
            "snapshotVariance": 0.0,
            "reconciliationVariance": 0.0,
            "isBalanced": True,
        }

    cust_paid_p = to_paise(grand_total)
    partner_p = to_paise(partner_payout)
    rider_p = 0 if is_own_fleet else to_paise(rider_payout)
    gw_p = to_paise(gateway_fee)

    laundry_gst_p = to_paise(laundry_gst)
    del_gst_p = to_paise(delivery_gst)
    pf_gst_p = to_paise(platform_fee_gst)
    comm_gst_p = to_paise(commission_gst)
    tcs_p = to_paise(tcs_deduction)
    tds_p = to_paise(tds_deduction)

    partner_pass_gst_p = laundry_gst_p if is_gst_registered_partner else 0
    qp_service_gst_p = 0 if is_gst_registered_partner else laundry_gst_p
    qp_tax_held_p = qp_service_gst_p + pf_gst_p + del_gst_p + comm_gst_p + tcs_p + tds_p

    # Exact balancing residual guarantees zero-sum across the transaction
    platform_net_p = cust_paid_p - partner_p - rider_p - qp_tax_held_p - gw_p

    # Component margin check (detects manual settlement overrides or snapshot drift on legacy orders)
    items_p = to_paise(items_subtotal)
    del_fee_p = to_paise(delivery_fee)
    pf_fee_p = to_paise(platform_fee)
    comm_p = to_paise(platform_commission)
    cpn_p = to_paise(coupon_discount)
    mem_p = to_paise(member_discount)
    inst_p = to_paise(instant_discount)
    tot_disc_p = cpn_p + mem_p + inst_p
    prt_coupon_p = to_paise(partner_coupon_burn)
    plat_coupon_p = max(0, cpn_p - prt_coupon_p)
    plat_extra_p = to_paise(platform_extra_discount) if platform_extra_discount is not None else (mem_p + inst_p)
    plat_del_sub_p = max(0, to_paise(platform_delivery_subsidy))
    prt_del_sub_p = to_paise(partner_delivery_subsidy)
    own_del_p = to_paise(own_fleet_delivery_payout) if is_own_fleet else 0

    # Gross Operational Margin BEFORE QuickPress promos/subsidies & PG fee
    platform_gross_p = platform_net_p + plat_coupon_p + plat_extra_p + plat_del_sub_p + gw_p

    expected_component_p = (
        comm_p
        + pf_fee_p
        + (del_fee_p - rider_p - own_del_p + prt_del_sub_p)
        - (tot_disc_p - prt_coupon_p)
        - gw_p
    )
    # Include unattributed customer bill diff (e.g., bag/tip/custom surcharge) if snapshot items != billed items
    snapshot_gap_p = (
        cust_paid_p
        - (items_p + del_fee_p + pf_fee_p + laundry_gst_p + del_gst_p + pf_gst_p - tot_disc_p)
    )
    expected_with_bill_p = expected_component_p + snapshot_gap_p
    snapshot_variance_p = platform_net_p - expected_with_bill_p

    # Final invariant: cust_paid_p == partner_p + rider_p + qp_tax_held_p + gw_p + platform_net_p
    reconciled_sum_p = partner_p + rider_p + qp_tax_held_p + gw_p + platform_net_p
    variance_p = cust_paid_p - reconciled_sum_p

    return {
        "customerPaidPaise": cust_paid_p,
        "customerPaid": paise_to_inr(cust_paid_p),
        "partnerPayoutPaise": partner_p,
        "partnerPayout": paise_to_inr(partner_p),
        "riderPayoutPaise": rider_p,
        "riderPayout": paise_to_inr(rider_p),
        "quickpressTaxHeldPaise": qp_tax_held_p,
        "quickpressTaxHeld": paise_to_inr(qp_tax_held_p),
        "quickpressServiceGst": paise_to_inr(qp_service_gst_p),
        "partnerPassThroughGst": paise_to_inr(partner_pass_gst_p),
        "platformFeeGst": paise_to_inr(pf_gst_p),
        "deliveryGst": paise_to_inr(del_gst_p),
        "commissionGst": paise_to_inr(comm_gst_p),
        "tcs": paise_to_inr(tcs_p),
        "tds": paise_to_inr(tds_p),
        "gatewayFeePaise": gw_p,
        "gatewayFee": paise_to_inr(gw_p),
        "platformGrossMarginPaise": platform_gross_p,
        "platformGrossMargin": paise_to_inr(platform_gross_p),
        "platformNetMarginPaise": platform_net_p,
        "platformNetMargin": paise_to_inr(platform_net_p),
        "componentMargin": paise_to_inr(expected_with_bill_p),
        "snapshotVariance": paise_to_inr(snapshot_variance_p),
        "reconciliationVariance": paise_to_inr(variance_p),
        "isBalanced": variance_p == 0,
    }


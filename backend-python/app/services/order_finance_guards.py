"""Shared authoritative order payment-realization and cancellation/refund guards.

Ensures every Finance Overview, Payouts, Settlements, and Admin Dashboard calculation
follows one strict accounting rule:
1. Cancelled, rejected, expired (`no_rider_found`), or refunded orders have ₹0 revenue,
   ₹0 commission, ₹0 partner payout, ₹0 rider payout, and ₹0 subsidy/OPEX attribution
   (unless a partial post-delivery `platform_goodwill` refund explicitly protects partner share).
2. Unpaid / uncollected orders (`PAYMENT_PENDING`, uncollected COD, pending online checkouts)
   are NEVER recognized as realized GMV, revenue, cash vault, commission, or payable payouts
   until payment/cash is confirmed received.
"""

from __future__ import annotations

from typing import Any, Dict, Optional

_TERMINAL_VOID_STATUSES = {
    "cancelled",
    "canceled",
    "rejected",
    "refunded",
    "no_rider_found",
    "failed",
}

_PAID_PAYMENT_STATUSES = {
    "paid",
    "completed",
    "captured",
    "settled",
    "collected",
    "success",
}

_UNPAID_PAYMENT_STATUSES = {
    "pending",
    "unpaid",
    "payment_pending",
    "failed",
    "initiated",
    "created",
    "awaiting_payment",
    "cancelled",
    "cancelled_unpaid",
    "refunded",
    "voided",
}

_VOID_PAYMENT_STATUSES = {
    "refunded",
    "cancelled",
    "cancelled_unpaid",
    "voided",
}


def resolve_order_grand_total(
    order: Optional[Dict[str, Any]],
    fin_doc: Optional[Dict[str, Any]] = None,
) -> float:
    o = order or {}
    fin = fin_doc or {}
    snap = o.get("financialSnapshot") or o.get("pricingSnapshot") or {}
    totals = o.get("totals") or {}
    raw = (
        fin.get("customerPayable")
        if fin.get("customerPayable") is not None
        else (snap.get("grandTotal") or totals.get("grandTotal") or totals.get("total") or o.get("grandTotal") or o.get("total") or o.get("amount") or 0.0)
    )
    try:
        return round(max(0.0, float(raw or 0.0)), 2)
    except (TypeError, ValueError):
        return 0.0


def is_order_cancelled_or_refunded(
    order: Optional[Dict[str, Any]],
    fin_doc: Optional[Dict[str, Any]] = None,
    stl_doc: Optional[Dict[str, Any]] = None,
) -> bool:
    """True when an order was cancelled/rejected/expired or fully refunded."""
    o = order or {}
    fin = fin_doc or {}
    stl = stl_doc or {}
    pay = o.get("payment") if isinstance(o.get("payment"), dict) else {}

    for raw_st in (o.get("status"), o.get("stage"), o.get("canonicalStatus")):
        if str(raw_st or "").strip().lower() in _TERMINAL_VOID_STATUSES:
            return True

    if str(stl.get("status") or "").strip().upper() in ("REVERSED", "CANCELLED", "VOIDED"):
        return True

    for raw_ps in (
        o.get("paymentStatus"),
        pay.get("status"),
        fin.get("settlementStatus"),
    ):
        if str(raw_ps or "").strip().lower() in _VOID_PAYMENT_STATUSES:
            return True

    if str(fin.get("refundStatus") or "").strip().upper() == "REFUNDED":
        return True

    for raw_rs in (o.get("refundStatus"), pay.get("refundStatus")):
        rs = str(raw_rs or "").strip().lower()
        if rs in ("approved", "refunded", "completed", "processed") or "refund" in rs:
            # Allow partial post-delivery goodwill/partial refund only when explicitly partial
            grand = resolve_order_grand_total(o, fin)
            ref_amt = float(o.get("refundAmount") or fin.get("refundAmount") or 0.0)
            if grand > 0 and 0.0 < ref_amt < grand and str(o.get("status") or "").strip().lower() in ("delivered", "completed"):
                return False
            return True

    grand = resolve_order_grand_total(o, fin)
    ref_amt = float(o.get("refundAmount") or fin.get("refundAmount") or 0.0)
    if ref_amt > 0.0:
        # Full refund -> completely voided; if unpaid COD accidentally had refundAmount stamped -> already caught by payment check,
        # and if delivered partial refund -> keep only if strictly less than grand total.
        if grand <= 0.0 or ref_amt >= grand - 0.01:
            return True
        if str(o.get("status") or "").strip().lower() not in ("delivered", "completed"):
            return True

    return False


def is_order_refunded_paid(
    order: Optional[Dict[str, Any]],
    fin_doc: Optional[Dict[str, Any]] = None,
) -> bool:
    """True only when a genuine monetary refund happened on an order where money was actually paid."""
    o = order or {}
    fin = fin_doc or {}
    pay = o.get("payment") if isinstance(o.get("payment"), dict) else {}

    ref_amt = float(o.get("refundAmount") or fin.get("refundAmount") or 0.0)
    has_refund_marker = (
        ref_amt > 0.0
        or "refund" in str(o.get("paymentStatus") or pay.get("status") or "").strip().lower()
        or "refund" in str(o.get("refundStatus") or pay.get("refundStatus") or "").strip().lower()
        or str(fin.get("refundStatus") or "").strip().upper() in ("REFUNDED", "PARTIALLY_REFUNDED")
        or str(o.get("status") or "").strip().lower() == "refunded"
    )
    if not has_refund_marker:
        return False

    # Never report a phantom refund on an unpaid COD order or uncaptured online checkout
    mode = str(o.get("paymentMode") or pay.get("mode") or pay.get("method") or "").strip().lower()
    was_paid = bool(
        pay.get("paid") is True
        or str(fin.get("paymentStatus") or "").strip().upper() == "PAID"
        or bool(o.get("cashCollectedByRider") or o.get("codCollectedByPartner") or o.get("codCollected") or o.get("cashCollectedAt"))
        or bool(pay.get("gatewayPaymentId") or pay.get("razorpayPaymentId"))
        or (mode == "wallet" and str(o.get("paymentStatus") or pay.get("status") or "").strip().lower() not in ("pending", "failed", "unpaid", "payment_pending", "initiated"))
    )
    return was_paid


def is_order_payment_received(
    order: Optional[Dict[str, Any]],
    fin_doc: Optional[Dict[str, Any]] = None,
    stl_doc: Optional[Dict[str, Any]] = None,
) -> bool:
    """True ONLY when customer payment/cash was actually received AND order is not cancelled/refunded."""
    o = order or {}
    fin = fin_doc or {}
    if is_order_cancelled_or_refunded(o, fin_doc=fin, stl_doc=stl_doc):
        return False

    pay = o.get("payment") if isinstance(o.get("payment"), dict) else {}

    if pay.get("paid") is True:
        return True
    if bool(o.get("cashCollectedByRider") or o.get("codCollectedByPartner") or o.get("codCollected") or o.get("cashCollectedAt")):
        return True
    if str(fin.get("paymentStatus") or "").strip().upper() == "PAID":
        return True

    top_ps = str(o.get("paymentStatus") or "").strip().lower()
    nested_ps = str(pay.get("status") or "").strip().lower()
    if top_ps in _PAID_PAYMENT_STATUSES or nested_ps in _PAID_PAYMENT_STATUSES:
        return True

    # Explicitly pending/unpaid markers (including COD delivered without payment confirmation like PAYMENT_PENDING)
    if fin and str(fin.get("paymentStatus") or "").strip().upper() != "PAID":
        return False
    if top_ps in _UNPAID_PAYMENT_STATUSES or nested_ps in _UNPAID_PAYMENT_STATUSES:
        return False

    # Backward-compatible guard strictly for legacy/minimal delivered records with zero pending/unpaid markers
    pay_mode = str(o.get("paymentMode") or pay.get("mode") or pay.get("method") or "").strip().lower()
    status_lower = str(o.get("status") or o.get("stage") or "").strip().lower()
    if status_lower in ("delivered", "completed"):
        if pay_mode in ("online", "upi", "razorpay", "card", "wallet") and pay.get("paid") is not False and not top_ps and not nested_ps and not fin:
            return True
        has_any_payment_hint = bool(pay) or ("paymentStatus" in o) or ("paymentMode" in o) or bool(fin)
        if not has_any_payment_hint:
            return True

    return False

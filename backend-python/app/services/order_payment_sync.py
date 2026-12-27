"""Shared Order Payment Collection & Financial Sync Helper.

Single source of truth for marking an order's payment as collected/paid across:
- Admin manual status transitions to Delivered (`AdminOrderRepository.update_status`)
- Admin explicit COD / UPI payment reconciliation (`AdminOrderRepository.mark_payment_paid`)
- Captain Delivery OTP / fallback dispatch engine (`RiderDispatchEngine.verify_delivery_otp`)

Keeps `customer_orders`, `orders`, `rider_profiles.floatingCash`,
`order_financials`, `general_ledger`, `order_settlements`, and real-time events
consistent without duplicating payment/custody logic across routes or services.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from app.db.client import database
from app.services import order_lifecycle as lifecycle
from app.services.order_finance_guards import (
    is_order_cancelled_or_refunded,
    is_order_payment_received,
)

logger = logging.getLogger(__name__)


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _extract_order_grand_total(
    order: Dict[str, Any],
    fin_doc: Optional[Dict[str, Any]] = None,
) -> float:
    totals = order.get("totals") or {}
    pricing = order.get("pricing") or {}
    snap = order.get("financialSnapshot") or order.get("pricingSnapshot") or {}
    fin = fin_doc or {}
    raw = (
        totals.get("grandTotal")
        if totals.get("grandTotal") is not None
        else (
            pricing.get("finalTotal")
            if pricing.get("finalTotal") is not None
            else (
                fin.get("customerPayable")
                if fin.get("customerPayable") is not None
                else (
                    snap.get("grandTotal")
                    if snap.get("grandTotal") is not None
                    else (
                        order.get("total_amount")
                        if order.get("total_amount") is not None
                        else (order.get("amount") or order.get("total") or 0.0)
                    )
                )
            )
        )
    )
    try:
        return round(float(raw or 0.0), 2)
    except (TypeError, ValueError):
        return 0.0


async def _resolve_rider_profile_id(
    order: Dict[str, Any],
    canonical_id: str,
    explicit_rider_id: Optional[str] = None,
) -> Optional[str]:
    candidates: list[str] = []
    for raw_id in (
        explicit_rider_id,
        order.get("deliveryRiderId"),
        order.get("riderId"),
        (order.get("deliveryRider") or {}).get("id") if isinstance(order.get("deliveryRider"), dict) else None,
        (order.get("rider") or {}).get("id") if isinstance(order.get("rider"), dict) else None,
    ):
        clean = str(raw_id or "").strip()
        if clean and clean not in candidates:
            candidates.append(clean)

    # Also inspect active/completed delivery or pickup ride docs (handles CAP-* vs RDR-* aliases)
    try:
        rides = await database.find_many("rides", {"orderId": canonical_id})
        for ride in sorted(
            rides or [],
            key=lambda r: 0 if str(r.get("rideType") or "") == "delivery" else 1,
        ):
            r_id = str(ride.get("riderId") or "").strip()
            if r_id and r_id not in candidates:
                candidates.append(r_id)
    except Exception:
        pass

    for cid in candidates:
        prof = await database.find_one(
            "rider_profiles",
            {"$or": [{"_id": cid}, {"riderId": cid}, {"id": cid}]},
        )
        if prof:
            return str(prof.get("_id") or prof.get("riderId") or cid)
    return candidates[0] if candidates else None


async def record_order_payment_collected(
    order: Dict[str, Any],
    *,
    collected_via: Optional[str] = None,
    collected_by_role: str = "admin",
    collected_by_id: Optional[str] = None,
    transaction_ref: Optional[str] = None,
    reason: Optional[str] = None,
    trigger_settlement: bool = True,
    record_timeline_event: bool = True,
) -> Dict[str, Any]:
    """Mark an order paid across order docs, rider cash float, order_financials, GL, and settlements."""
    if not order:
        raise LookupError("Order not found")

    canonical_id = str(order.get("_id") or order.get("id") or "")
    if not canonical_id:
        raise LookupError("Order ID missing")

    fin_doc = await database.find_one("order_financials", {"_id": canonical_id})
    if not fin_doc:
        fin_doc = await database.find_one("order_financials", {"orderId": canonical_id})

    if is_order_cancelled_or_refunded(order, fin_doc=fin_doc):
        raise ValueError("Cancelled or refunded orders cannot be marked as paid")

    now = _now_iso()
    existing_pay = dict(order.get("payment") or {}) if isinstance(order.get("payment"), dict) else {}
    orig_mode = str(
        order.get("paymentMode")
        or existing_pay.get("mode")
        or existing_pay.get("method")
        or "cod"
    ).strip().lower()

    raw_via = str(collected_via or ("cash" if orig_mode in ("cod", "cash", "cash_on_delivery") else orig_mode)).strip().lower()
    if raw_via in ("cod", "cash_on_delivery", "cash"):
        normalized_mode = "cash"
        fin_method = "COD"
    elif raw_via in ("razorpay_qr", "upi", "qr", "online", "razorpay", "wallet"):
        normalized_mode = "upi" if raw_via in ("upi", "qr") else raw_via
        fin_method = "UPI"
    else:
        normalized_mode = raw_via or "cash"
        fin_method = "COD" if normalized_mode == "cash" else "UPI"

    partner_obj = order.get("partner") if isinstance(order.get("partner"), dict) else {}
    partner_id = str(
        partner_obj.get("id")
        or order.get("partnerId")
        or order.get("partner_id")
        or ""
    ).strip()
    is_own_fleet = bool(
        order.get("usesOwnRiders") is True
        or order.get("deliveryFleetMode") == "partner_own_fleet"
        or (fin_doc or {}).get("usesOwnRiders") is True
    )

    resolved_rider_id = await _resolve_rider_profile_id(
        order,
        canonical_id,
        explicit_rider_id=collected_by_id if collected_by_role == "rider" else None,
    )

    if not is_own_fleet and resolved_rider_id:
        r_prof = await database.find_one(
            "rider_profiles",
            {"$or": [{"_id": resolved_rider_id}, {"riderId": resolved_rider_id}, {"id": resolved_rider_id}]},
        ) or {}
        if str(r_prof.get("riderType") or "").lower() == "partner_own_fleet":
            is_own_fleet = True

    role_clean = str(collected_by_role or "admin").strip().lower()
    if role_clean == "rider" and is_own_fleet:
        holder = "partner"
    elif role_clean in ("rider", "partner", "admin"):
        holder = role_clean
    else:
        holder = "partner" if is_own_fleet else ("rider" if resolved_rider_id else "admin")

    if holder == "rider" and not resolved_rider_id:
        holder = "admin"

    grand_total = _extract_order_grand_total(order, fin_doc=fin_doc)
    already_cash_custody = bool(order.get("cashCollectedByRider") or order.get("codCollectedByPartner"))
    already_paid = is_order_payment_received(order, fin_doc=fin_doc)

    collector_actor_id = (
        collected_by_id
        or (resolved_rider_id if holder == "rider" else (partner_id if holder == "partner" else "admin"))
    )

    updated_payment_block: Dict[str, Any] = {
        **existing_pay,
        "paid": True,
        "status": "paid",
        "mode": normalized_mode,
        "method": normalized_mode,
        "amount": grand_total,
        "paidAt": existing_pay.get("paidAt") or now,
        "collectedBy": holder,
    }
    if collector_actor_id:
        updated_payment_block["collectedById"] = collector_actor_id
        if holder == "rider":
            updated_payment_block["collectedByRiderId"] = collector_actor_id
    if transaction_ref:
        updated_payment_block["transactionId"] = transaction_ref

    order_patch: Dict[str, Any] = {
        "paymentStatus": "paid",
        "paymentMode": normalized_mode,
        "payment": updated_payment_block,
        "paidAt": order.get("paidAt") or now,
        "updatedAt": now,
    }

    if normalized_mode == "cash":
        order_patch["cashCollectedAt"] = order.get("cashCollectedAt") or now
        order_patch["cashCollectedAmount"] = grand_total
        if holder == "partner":
            order_patch["codCollectedByPartner"] = True
            order_patch["codCashWithPartner"] = grand_total
            order_patch["cashCollectedByRider"] = False
            if collected_by_id:
                order_patch["ownRiderCashCollectedBy"] = collected_by_id
        elif holder == "rider":
            order_patch["cashCollectedByRider"] = True
            order_patch["codCollectedByPartner"] = False
        else:
            order_patch["cashCollectedByRider"] = False
            order_patch["codCollectedByPartner"] = False
            order_patch["adminMarkedPaid"] = True
            order_patch["adminPaymentCollectedBy"] = collector_actor_id
            if reason:
                order_patch["adminPaymentNote"] = reason
    else:
        order_patch["adminMarkedPaid"] = holder == "admin"
        order_patch["cashCollectedByRider"] = False
        order_patch["codCollectedByPartner"] = False
        if transaction_ref:
            order_patch["transactionId"] = transaction_ref
        if reason:
            order_patch["adminPaymentNote"] = reason

    await database.update("customer_orders", {"_id": canonical_id}, order_patch, upsert=False)
    await database.update(
        "orders",
        {"$or": [{"_id": canonical_id}, {"id": canonical_id}]},
        order_patch,
        upsert=False,
    )

    # Credit QuickPress Captain COD float strictly once when cash is in rider custody
    if (
        normalized_mode == "cash"
        and holder == "rider"
        and resolved_rider_id
        and grand_total > 0
        and not already_cash_custody
    ):
        await database.collection("rider_profiles").update_one(
            {"$or": [{"_id": resolved_rider_id}, {"riderId": resolved_rider_id}, {"id": resolved_rider_id}]},
            {"$inc": {"floatingCash": grand_total, "cashInHand": grand_total}},
        )

    # Synchronize order_financials & double-entry General Ledger
    gateway_label = (
        "PARTNER_OWN_FLEET_COD"
        if (normalized_mode == "cash" and holder == "partner")
        else (
            "ADMIN_COD_MARKED_PAID"
            if (normalized_mode == "cash" and holder == "admin")
            else ("cod" if normalized_mode == "cash" else "ADMIN_DIRECT_UPI")
        )
    )
    payment_ref = transaction_ref or f"{holder}-{normalized_mode}-{canonical_id[:12]}"

    try:
        from app.services.unified_finance_service import unified_finance_service

        if fin_doc:
            # Backfill riderId on order_financials if unassigned so GL Rider Cash (1030) hits the right rider
            fin_meta_set: Dict[str, Any] = {
                "collectedAt": fin_doc.get("collectedAt") or now,
                "cashCollectedBy": collector_actor_id,
                "updatedAt": now,
            }
            if resolved_rider_id and not fin_doc.get("riderId") and not is_own_fleet:
                fin_meta_set["riderId"] = resolved_rider_id
            await database.collection("order_financials").update_one(
                {"_id": fin_doc.get("_id") or canonical_id},
                {"$set": fin_meta_set},
                upsert=False,
            )
            if str(fin_doc.get("paymentStatus") or "").strip().upper() != "PAID":
                await unified_finance_service.record_payment_received(
                    order_id=str(fin_doc.get("_id") or canonical_id),
                    payment_id=payment_ref,
                    gateway=gateway_label,
                    method=fin_method,
                    amount_paid=grand_total,
                )
    except Exception as fin_err:
        logger.warning("Failed syncing order_financials on payment confirm for %s: %s", canonical_id, fin_err)

    fresh_order = await database.find_one("customer_orders", {"_id": canonical_id}) or {**order, **order_patch}

    if record_timeline_event and not already_paid:
        try:
            await lifecycle.record_event(
                fresh_order,
                "PAYMENT_CONFIRMED",
                actor_id=str(collector_actor_id or role_clean),
                actor_role=role_clean if role_clean in ("customer", "partner", "rider", "admin") else "admin",
                metadata={
                    "paymentMode": normalized_mode,
                    "collectedBy": holder,
                    "collectedById": collector_actor_id,
                    "amount": grand_total,
                    "transactionRef": payment_ref,
                    "reason": reason or f"Payment marked paid ({normalized_mode})",
                },
                at=now,
            )
        except Exception as evt_err:
            logger.debug("Payment event log skip on %s: %s", canonical_id, evt_err)

    # Trigger completion settlement if the order is already delivered/completed and unsettled
    order_st = lifecycle.order_status(fresh_order)
    if trigger_settlement and order_st in (lifecycle.DELIVERED, lifecycle.COMPLETED, "delivered", "completed", "delivery_otp_verified"):
        try:
            from app.services.settlement_engine import settlement_engine
            await settlement_engine.settle_order_on_completion(fresh_order)
        except Exception as stl_err:
            logger.warning("Settlement trigger warning on payment confirm for %s: %s", canonical_id, stl_err)

    try:
        from app.services.socket_service import sio
        payload = {
            "orderId": canonical_id,
            "orderCode": fresh_order.get("code"),
            "riderId": resolved_rider_id,
            "paid": True,
            "method": normalized_mode,
            "paymentMode": normalized_mode,
            "paymentStatus": "paid",
            "amount": grand_total,
            "collectedBy": holder,
            "paidAt": now,
        }
        await sio.emit("order.payment_confirmed", payload, room=f"order:{canonical_id}")
        if resolved_rider_id:
            await sio.emit("order.payment_confirmed", payload, room=f"rider:{resolved_rider_id}")
            await sio.emit("order.payment_confirmed", payload, room=f"rider_{resolved_rider_id}")
        customer_id = fresh_order.get("customerId")
        if customer_id:
            await sio.emit("order.payment_confirmed", payload, room=f"customer:{customer_id}")
        await sio.emit("order.payment_confirmed", payload, room="admins")
    except Exception:
        pass

    return fresh_order

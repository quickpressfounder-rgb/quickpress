"""Admin Delivery Kits Management API.

Allows operations managers to inspect Captain Delivery Kit orders & EMI recovery,
track Total Kit Billed / Received / Receivable / Weekly EMI Due, update fulfillment
statuses cleanly, record EMI installment collections, send WhatsApp reminders,
and configure live Standard & Pro kit rates synchronized with the Rider App.
"""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app.core.deps import require_roles
from app.core.whatsapp_service import whatsapp_service
from app.db.client import database
from app.models.user import Role, User
from app.services.delivery_kits_analytics_service import (
    build_delivery_kits_command_dataset,
    get_delivery_kits_kpi_drilldown,
    normalize_kit_record,
    resolve_kit_package_from_rules,
)
from app.services.unified_finance_service import unified_finance_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/admin/delivery-kits", tags=["admin-delivery-kits"])

DELIVERY_KITS_COLLECTION = "rider_delivery_kits"
RIDERS_COLLECTION = "rider_profiles"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


async def _emit_kit_event(kit_id: str, action: str, extra: Optional[Dict[str, Any]] = None) -> None:
    try:
        from app.services.socket_service import sio

        await sio.emit(
            "delivery_kit:updated",
            {"kitOrderId": kit_id, "action": action, **(extra or {})},
            room="admins",
        )
    except Exception:
        pass


class DispatchKitPayload(BaseModel):
    courierName: str = Field(..., description="Name of courier (e.g. DTDC, Blue Dart) or Hub Direct")
    trackingNumber: str = Field(..., description="Tracking number or delivery challan ID")
    notes: Optional[str] = Field("", description="Optional dispatch remarks")


class MarkDeliveredPayload(BaseModel):
    deliveredBy: Optional[str] = Field("Hub Dispatcher", description="Staff member who confirmed handover")
    notes: Optional[str] = Field("", description="Optional remarks upon delivery")


class UpdateKitStatusPayload(BaseModel):
    status: str = Field(..., description="PENDING_DISPATCH | PACKED | DISPATCHED | DELIVERED | CANCELLED")
    courierName: Optional[str] = Field("", description="Courier provider or Hub Direct")
    trackingNumber: Optional[str] = Field("", description="AWB / Challan number")
    deliveredBy: Optional[str] = Field("", description="Handover staff name")
    notes: Optional[str] = Field("", description="Audit remarks")


class RecordKitPaymentPayload(BaseModel):
    amount: float = Field(..., gt=0, description="Amount collected in INR")
    mode: str = Field("cash", description="cash | upi | wallet_deduction | razorpay | bank")
    reference: Optional[str] = Field("", description="UTR / Receipt / Transaction reference")
    note: Optional[str] = Field("", description="Collection note / Week installment number")
    sendWhatsapp: bool = Field(False, description="Send WhatsApp receipt after recording")


class SendKitWhatsappPayload(BaseModel):
    message: str = Field(..., min_length=3, description="Message text to send on WhatsApp")
    title: Optional[str] = Field("QuickPress Delivery Kit Update", description="Optional announcement header")


class KitPackageRatePayload(BaseModel):
    id: str
    name: str
    totalPrice: float = Field(..., ge=0)
    allowPartPayment: bool = True
    partPaymentTotalPrice: float = Field(..., ge=0)
    partPaymentUpfront: float = Field(..., ge=0)
    deductionWeekly: float = Field(..., ge=0)
    deductionWeeks: int = Field(3, ge=0, le=52)
    active: bool = True


class UpdateKitPricingPayload(BaseModel):
    enabled: bool = True
    mandatoryForOnboarding: bool = True
    items: Optional[List[str]] = None
    standardKit: KitPackageRatePayload
    proKit: Optional[KitPackageRatePayload] = None
    reason: Optional[str] = "Admin updated delivery kit rates"


class CreateManualKitOrderPayload(BaseModel):
    riderPhone: str
    riderName: str
    city: str = "Kasganj"
    kitId: str = "kit_standard"
    paymentType: str = "PART_PAYMENT"
    tshirtSize: str = "L"
    amountPaid: float = Field(0.0, ge=0)
    totalKitPrice: Optional[float] = None
    installmentWeeks: Optional[int] = None
    weeklyDeduction: Optional[float] = None
    paymentMode: str = "cash"
    fulfillmentStatus: str = "PENDING_DISPATCH"
    addressLine: Optional[str] = ""
    landmark: Optional[str] = ""
    pincode: Optional[str] = ""
    notes: Optional[str] = "Assigned via Admin Console"


@router.get("/command")
async def get_delivery_kits_command(
    timeframe: str = Query("all"),
    dateFrom: Optional[str] = Query(None),
    dateTo: Optional[str] = Query(None),
    city: str = Query("all"),
    paymentType: str = Query("all"),
    fulfillmentStatus: str = Query("all"),
    kitId: str = Query("all"),
    q: str = Query(""),
    user: User = Depends(require_roles(Role.admin, Role.super_admin)),
) -> Dict[str, Any]:
    return await build_delivery_kits_command_dataset(
        timeframe=timeframe,
        date_from=dateFrom,
        date_to=dateTo,
        city=city,
        payment_type=paymentType,
        fulfillment_status=fulfillmentStatus,
        kit_id=kitId,
        q=q,
    )


@router.get("/kpi/{kpi_key}")
async def get_delivery_kits_kpi(
    kpi_key: str,
    timeframe: str = Query("all"),
    dateFrom: Optional[str] = Query(None),
    dateTo: Optional[str] = Query(None),
    city: str = Query("all"),
    paymentType: str = Query("all"),
    fulfillmentStatus: str = Query("all"),
    kitId: str = Query("all"),
    search: str = Query(""),
    limit: int = Query(300, ge=1, le=1000),
    user: User = Depends(require_roles(Role.admin, Role.super_admin)),
) -> Dict[str, Any]:
    return await get_delivery_kits_kpi_drilldown(
        kpi_key,
        timeframe=timeframe,
        date_from=dateFrom,
        date_to=dateTo,
        city=city,
        payment_type=paymentType,
        fulfillment_status=fulfillmentStatus,
        kit_id=kitId,
        search=search,
        limit=limit,
    )


@router.get("/pricing")
async def get_delivery_kit_pricing(
    user: User = Depends(require_roles(Role.admin, Role.super_admin)),
) -> Dict[str, Any]:
    rules = await unified_finance_service.get_active_rules(force_refresh=True)
    kit_cfg = rules.get("deliveryKit") or {}
    return {
        "ok": True,
        "enabled": bool(kit_cfg.get("enabled", True)),
        "mandatoryForOnboarding": bool(kit_cfg.get("mandatoryForOnboarding", True)),
        "items": list(kit_cfg.get("items") or []),
        "standardKit": resolve_kit_package_from_rules(rules, "kit_standard"),
        "proKit": resolve_kit_package_from_rules(rules, "kit_pro"),
    }


@router.put("/pricing")
async def update_delivery_kit_pricing(
    payload: UpdateKitPricingPayload,
    user: User = Depends(require_roles(Role.admin, Role.super_admin)),
) -> Dict[str, Any]:
    def _pack_dict(p: KitPackageRatePayload) -> Dict[str, Any]:
        bal = round(max(0.0, float(p.partPaymentTotalPrice) - float(p.partPaymentUpfront)), 2)
        weekly = float(p.deductionWeekly)
        if p.deductionWeeks > 0 and weekly <= 0 and bal > 0:
            weekly = round(bal / p.deductionWeeks, 2)
        return {
            "id": p.id,
            "name": p.name.strip(),
            "totalPrice": round(float(p.totalPrice), 2),
            "allowPartPayment": bool(p.allowPartPayment),
            "partPaymentTotalPrice": round(float(p.partPaymentTotalPrice), 2),
            "partPaymentUpfront": round(float(p.partPaymentUpfront), 2),
            "remainingBalance": bal,
            "deductionWeekly": round(weekly, 2),
            "deductionWeeks": int(p.deductionWeeks),
            "active": bool(p.active),
        }

    current_rules = await unified_finance_service.get_active_rules(force_refresh=True)
    existing_kit = current_rules.get("deliveryKit") or {}
    next_kit: Dict[str, Any] = {
        "enabled": payload.enabled,
        "mandatoryForOnboarding": payload.mandatoryForOnboarding,
        "items": [i.strip() for i in (payload.items if payload.items is not None else existing_kit.get("items") or []) if i.strip()],
        "standardKit": _pack_dict(payload.standardKit),
        "proKit": _pack_dict(payload.proKit) if payload.proKit else existing_kit.get("proKit") or resolve_kit_package_from_rules(current_rules, "kit_pro"),
    }
    updated = await unified_finance_service.update_rules(
        {"deliveryKit": next_kit},
        admin_id=user.display_name or user.email or user.id,
        reason=payload.reason or "Updated delivery kit rates from Admin Console",
    )
    await _emit_kit_event("pricing", "pricing_updated", {"deliveryKit": updated.get("deliveryKit")})
    return {"ok": True, "deliveryKit": updated.get("deliveryKit")}


@router.get("/stats")
async def get_delivery_kits_stats(
    user: User = Depends(require_roles(Role.admin, Role.super_admin)),
) -> Dict[str, Any]:
    """Backwards-compatible summary endpoint reconciled with the Command Center."""
    cmd = await build_delivery_kits_command_dataset()
    sm = cmd["summary"]
    return {
        "ok": True,
        "totalOrders": sm["totalOrders"],
        "pendingDispatch": sm["pendingDispatchCount"],
        "packed": sm["packedCount"],
        "dispatched": sm["dispatchedCount"],
        "delivered": sm["deliveredCount"],
        "cancelled": sm["cancelledCount"],
        "emiOrdersCount": sm["emiOrdersCount"],
        "fullPaymentOrdersCount": sm["fullPaymentOrdersCount"],
        "totalKitAmount": sm["totalKitAmount"],
        "totalRevenueCollected": sm["totalReceived"],
        "outstandingInstallments": sm["totalReceivable"],
        "weeklyEmiDueThisWeek": sm["weeklyEmiDueThisWeek"],
        "weeklyEmiRunRate": sm["weeklyEmiRunRate"],
        "currency": "INR",
    }


@router.get("")
async def list_delivery_kits(
    status_filter: Optional[str] = Query(None, alias="status", description="Filter by fulfillment status or payment status"),
    search: Optional[str] = Query(None, description="Search rider name, phone, or tracking number"),
    limit: int = Query(50, ge=1, le=200),
    user: User = Depends(require_roles(Role.admin, Role.super_admin)),
) -> Dict[str, Any]:
    """List delivery kit orders with search and status filtering."""
    pt = "all"
    fs = "all"
    if status_filter and status_filter.upper() != "ALL":
        cs = status_filter.upper()
        if cs in ("FULL_PAYMENT", "PART_PAYMENT", "BALANCE_DUE"):
            pt = cs
        else:
            fs = cs
    cmd = await build_delivery_kits_command_dataset(payment_type=pt, fulfillment_status=fs, q=search or "")
    items = cmd["items"]
    return {"ok": True, "items": items[:limit], "total": len(items)}


async def _find_kit_by_id(kit_order_id: str) -> Dict[str, Any]:
    kit = await database.find_one(
        DELIVERY_KITS_COLLECTION,
        {"$or": [{"_id": kit_order_id}, {"id": kit_order_id}]},
    )
    if not kit:
        raise HTTPException(status_code=404, detail="Delivery kit order not found")
    return kit


async def _sync_rider_kit_fields(kit: Dict[str, Any], updates: Dict[str, Any]) -> None:
    rider_phone = kit.get("riderPhone")
    rider_id = kit.get("riderId")
    clauses: List[Dict[str, Any]] = []
    if rider_phone:
        clean_ph = "".join(c for c in str(rider_phone) if c.isdigit())[-10:]
        clauses.extend([
            {"phone": rider_phone},
            {"phone": clean_ph},
            {"phone": f"+91{clean_ph}"},
            {"phoneNumber": rider_phone},
            {"phoneNumber": clean_ph},
        ])
    if rider_id:
        clauses.extend([{"_id": rider_id}, {"riderId": rider_id}, {"id": rider_id}])
    if clauses:
        try:
            await database.update(RIDERS_COLLECTION, {"$or": clauses}, updates)
        except Exception as exc:
            logger.warning("Could not sync rider profile kit fields: %s", exc)


async def _update_kit_fulfillment_internal(
    kit: Dict[str, Any],
    *,
    target_status: str,
    actor: str,
    courier_name: str = "",
    tracking_number: str = "",
    delivered_by: str = "",
    notes: str = "",
) -> Dict[str, Any]:
    now_str = _now_iso()
    clean_status = target_status.strip().upper()
    allowed = {"PENDING_DISPATCH", "PACKED", "DISPATCHED", "DELIVERED", "CANCELLED"}
    if clean_status not in allowed:
        raise HTTPException(status_code=400, detail=f"Unsupported status: {target_status}")

    cur_ful = dict(kit.get("fulfillment") or {})
    prev_status = cur_ful.get("status") or "PENDING_DISPATCH"

    next_ful = {
        **cur_ful,
        "status": clean_status,
        "courierName": courier_name.strip() if courier_name.strip() else cur_ful.get("courierName", ""),
        "trackingNumber": tracking_number.strip() if tracking_number.strip() else cur_ful.get("trackingNumber", ""),
        "notes": notes.strip() if notes.strip() else cur_ful.get("notes", ""),
    }
    if clean_status == "DISPATCHED":
        next_ful["dispatchedAt"] = cur_ful.get("dispatchedAt") or now_str
        next_ful["dispatchedBy"] = actor
    elif clean_status == "DELIVERED":
        next_ful["deliveredAt"] = now_str
        next_ful["deliveredBy"] = delivered_by.strip() or cur_ful.get("deliveredBy") or actor
        if not next_ful.get("dispatchedAt"):
            next_ful["dispatchedAt"] = now_str
    elif clean_status == "PACKED":
        next_ful["packedAt"] = cur_ful.get("packedAt") or now_str
    elif clean_status == "CANCELLED":
        next_ful["cancelledAt"] = now_str
        next_ful["cancelledBy"] = actor

    history = list(kit.get("statusHistory") or [])
    history.insert(0, {
        "id": f"kst-{uuid.uuid4().hex[:8]}",
        "fromStatus": prev_status,
        "toStatus": clean_status,
        "courierName": next_ful.get("courierName", ""),
        "trackingNumber": next_ful.get("trackingNumber", ""),
        "notes": notes.strip(),
        "actor": actor,
        "at": now_str,
    })

    await database.update(
        DELIVERY_KITS_COLLECTION,
        {"_id": kit["_id"]},
        {
            "fulfillment": next_ful,
            "statusHistory": history[:40],
            "updatedAt": now_str,
        },
    )

    rider_sync: Dict[str, Any] = {
        "kitFulfillmentStatus": clean_status,
        "kitTrackingNumber": next_ful.get("trackingNumber", ""),
        "updatedAt": now_str,
    }
    if clean_status == "DELIVERED":
        rider_sync["kitDeliveredAt"] = now_str
    await _sync_rider_kit_fields(kit, rider_sync)

    try:
        await database.insert_one("admin_audit_logs", {
            "_id": f"aud-{uuid.uuid4().hex[:10]}",
            "actor": actor,
            "action": "delivery_kit.status_update",
            "entityType": "delivery_kit",
            "entityId": str(kit.get("id") or kit["_id"]),
            "metadata": {"fromStatus": prev_status, "toStatus": clean_status, "trackingNumber": next_ful.get("trackingNumber", "")},
            "createdAt": now_str,
        })
    except Exception:
        pass

    await _emit_kit_event(str(kit.get("id") or kit["_id"]), "status_updated", {"status": clean_status})
    updated = await database.find_one(DELIVERY_KITS_COLLECTION, {"_id": kit["_id"]})
    return updated or kit


@router.patch("/{kit_order_id}/status")
async def update_kit_fulfillment_status(
    kit_order_id: str,
    payload: UpdateKitStatusPayload,
    user: User = Depends(require_roles(Role.admin, Role.super_admin)),
) -> Dict[str, Any]:
    kit = await _find_kit_by_id(kit_order_id)
    actor = user.display_name or user.email or user.id
    updated = await _update_kit_fulfillment_internal(
        kit,
        target_status=payload.status,
        actor=actor,
        courier_name=payload.courierName or "",
        tracking_number=payload.trackingNumber or "",
        delivered_by=payload.deliveredBy or "",
        notes=payload.notes or "",
    )
    return {"ok": True, "message": f"Kit status updated to {payload.status}", "kitOrder": updated}


@router.patch("/{kit_order_id}/dispatch")
async def dispatch_delivery_kit(
    kit_order_id: str,
    payload: DispatchKitPayload,
    user: User = Depends(require_roles(Role.admin, Role.super_admin)),
) -> Dict[str, Any]:
    """Marks a delivery kit as dispatched with courier partner and tracking details."""
    kit = await _find_kit_by_id(kit_order_id)
    actor = user.display_name or user.email or user.id
    updated = await _update_kit_fulfillment_internal(
        kit,
        target_status="DISPATCHED",
        actor=actor,
        courier_name=payload.courierName,
        tracking_number=payload.trackingNumber,
        notes=payload.notes or "",
    )
    return {"ok": True, "message": "Delivery kit marked as dispatched", "kitOrder": updated}


@router.patch("/{kit_order_id}/deliver")
async def mark_kit_delivered(
    kit_order_id: str,
    payload: MarkDeliveredPayload,
    user: User = Depends(require_roles(Role.admin, Role.super_admin)),
) -> Dict[str, Any]:
    """Marks a delivery kit as delivered / physically handed over to the captain."""
    kit = await _find_kit_by_id(kit_order_id)
    actor = user.display_name or user.email or user.id
    updated = await _update_kit_fulfillment_internal(
        kit,
        target_status="DELIVERED",
        actor=actor,
        delivered_by=payload.deliveredBy or actor,
        notes=payload.notes or "",
    )
    return {"ok": True, "message": "Delivery kit marked as delivered to Captain", "kitOrder": updated}


@router.post("/{kit_order_id}/record-payment")
async def record_kit_emi_or_balance_payment(
    kit_order_id: str,
    payload: RecordKitPaymentPayload,
    user: User = Depends(require_roles(Role.admin, Role.super_admin)),
) -> Dict[str, Any]:
    """Record a weekly EMI collection or balance settlement on a delivery kit order."""
    kit = await _find_kit_by_id(kit_order_id)
    actor = user.display_name or user.email or user.id
    now_str = _now_iso()

    pricing = dict(kit.get("pricing") or {})
    payment = dict(kit.get("payment") or {})

    total_price = float(pricing.get("totalKitPrice") or 0.0)
    prev_paid = float(pricing.get("amountPaid") or 0.0)
    prev_rem = float(pricing.get("remainingBalance") or max(0.0, total_price - prev_paid))
    collect_amt = round(float(payload.amount), 2)
    applied_amt = round(min(collect_amt, prev_rem) if prev_rem > 0 else collect_amt, 2)

    new_paid = round(prev_paid + applied_amt, 2)
    new_rem = round(max(0.0, prev_rem - applied_amt), 2)
    prev_rec = float(pricing.get("installmentsRecovered") or 0.0)
    new_rec = round(prev_rec + applied_amt, 2)
    fully_settled = new_rem <= 0.01

    new_pay_status = "PAID" if fully_settled else "PARTIALLY_PAID"
    pricing.update({
        "amountPaid": new_paid,
        "remainingBalance": new_rem,
        "installmentsRecovered": new_rec,
        "fullySettled": fully_settled,
    })
    payment.update({
        "status": new_pay_status,
        "lastInstallmentAt": now_str,
        "lastInstallmentMode": payload.mode,
    })

    pay_hist = list(kit.get("paymentHistory") or [])
    pay_hist.insert(0, {
        "id": f"kpay-{uuid.uuid4().hex[:8]}",
        "amount": applied_amt,
        "mode": payload.mode,
        "reference": payload.reference or "",
        "note": payload.note or "EMI / Kit Payment Collected",
        "collectedBy": actor,
        "balanceAfter": new_rem,
        "at": now_str,
    })

    await database.update(
        DELIVERY_KITS_COLLECTION,
        {"_id": kit["_id"]},
        {
            "pricing": pricing,
            "payment": payment,
            "paymentHistory": pay_hist[:50],
            "updatedAt": now_str,
        },
    )

    await _sync_rider_kit_fields(kit, {
        "kitPaymentStatus": new_pay_status,
        "kitAmountPaid": new_paid,
        "kitBalanceRemaining": new_rem,
        "updatedAt": now_str,
    })

    # Optional wallet deduction sync if mode == wallet_deduction
    if payload.mode == "wallet_deduction" and kit.get("riderId"):
        rid = str(kit["riderId"])
        wdoc = await database.find_one("rider_wallets", {"$or": [{"_id": rid}, {"riderId": rid}]})
        if wdoc:
            bal_before = float(wdoc.get("balance") or 0.0)
            bal_after = round(bal_before - applied_amt, 2)
            await database.update("rider_wallets", {"_id": wdoc["_id"]}, {"balance": bal_after, "updatedAt": now_str})
            await database.insert_one("rider_wallet_transactions", {
                "_id": f"wtx-{uuid.uuid4().hex[:10]}",
                "riderId": rid,
                "type": "debit",
                "direction": "debit",
                "amount": applied_amt,
                "balanceBefore": bal_before,
                "balanceAfter": bal_after,
                "reason": payload.note or f"Delivery Kit EMI Deduction ({kit.get('id') or kit['_id']})",
                "createdAt": now_str,
            })

    if payload.sendWhatsapp and kit.get("riderPhone"):
        msg = (
            f"Namaste {kit.get('riderName') or 'Captain'}, aapki Delivery Kit EMI payment ₹{applied_amt:,.0f} "
            f"({payload.mode.upper()}) receive ho chuki hai. Remaining Balance: ₹{new_rem:,.0f}."
        )
        try:
            await whatsapp_service.send_admin_message(
                phone=str(kit["riderPhone"]),
                recipient_name=str(kit.get("riderName") or "Captain"),
                template_name="quickpress_announcement",
                message_body=msg,
                order_id=str(kit.get("id") or kit["_id"]),
                title="Delivery Kit Payment Receipt",
            )
        except Exception as exc:
            logger.warning("WhatsApp kit receipt warning: %s", exc)

    await _emit_kit_event(str(kit.get("id") or kit["_id"]), "payment_recorded", {"amountPaid": new_paid, "remainingBalance": new_rem})
    updated = await database.find_one(DELIVERY_KITS_COLLECTION, {"_id": kit["_id"]})
    return {
        "ok": True,
        "message": f"Recorded ₹{applied_amt:,.2f} kit payment (Balance ₹{new_rem:,.2f})",
        "kitOrder": updated,
    }


@router.post("/{kit_order_id}/send-whatsapp")
async def send_kit_whatsapp_message(
    kit_order_id: str,
    payload: SendKitWhatsappPayload,
    user: User = Depends(require_roles(Role.admin, Role.super_admin)),
) -> Dict[str, Any]:
    """Send a delivery kit status / EMI reminder message to the rider via QuickPress WhatsApp."""
    kit = await _find_kit_by_id(kit_order_id)
    phone = str(kit.get("riderPhone") or (kit.get("shippingAddress") or {}).get("recipientPhone") or "").strip()
    if not phone:
        raise HTTPException(status_code=400, detail="Rider mobile number missing on this kit order")

    ok, msg_id, err = await whatsapp_service.send_admin_message(
        phone=phone,
        recipient_name=str(kit.get("riderName") or "Captain"),
        template_name="quickpress_announcement",
        message_body=payload.message.strip(),
        order_id=str(kit.get("id") or kit["_id"]),
        title=payload.title or "QuickPress Delivery Kit Update",
    )
    if not ok:
        raise HTTPException(status_code=502, detail=err or "WhatsApp dispatch failed")
    return {"ok": True, "messageId": msg_id, "phone": phone}


@router.post("/manual-order")
async def create_manual_kit_order(
    payload: CreateManualKitOrderPayload,
    user: User = Depends(require_roles(Role.admin, Role.super_admin)),
) -> Dict[str, Any]:
    """Create or assign a delivery kit order manually from Admin Console (e.g. Hub cash/UPI purchase)."""
    clean_ph = "".join(c for c in payload.riderPhone if c.isdigit())[-10:]
    if len(clean_ph) != 10:
        raise HTTPException(status_code=400, detail="Enter valid 10-digit rider mobile number")

    rules = await unified_finance_service.get_active_rules()
    pkg = resolve_kit_package_from_rules(rules, payload.kitId)
    is_part = payload.paymentType.upper() in ("PART_PAYMENT", "PART", "EMI", "INSTALLMENT")

    default_total = float(pkg.get("partPaymentTotalPrice") if is_part else pkg.get("totalPrice") or (1200.0 if is_part else 999.0))
    total_price = round(float(payload.totalKitPrice if payload.totalKitPrice is not None else default_total), 2)
    default_upfront = float(pkg.get("partPaymentUpfront") or 300.0) if is_part else total_price
    paid_now = round(float(payload.amountPaid if payload.amountPaid > 0 or not is_part else default_upfront), 2)
    rem_bal = round(max(0.0, total_price - paid_now), 2)

    weeks = int(payload.installmentWeeks if payload.installmentWeeks is not None else (pkg.get("deductionWeeks") or 3 if is_part else 0))
    weekly = round(float(payload.weeklyDeduction if payload.weeklyDeduction is not None else (pkg.get("deductionWeekly") or (round(rem_bal / weeks, 2) if weeks > 0 else 0.0))), 2) if is_part else 0.0

    now_str = _now_iso()
    actor = user.display_name or user.email or user.id
    kit_order_id = f"kit-adm-{clean_ph}-{uuid.uuid4().hex[:6]}"
    rider_prof = await database.find_one(RIDERS_COLLECTION, {"$or": [{"phone": clean_ph}, {"phone": f"+91{clean_ph}"}]})
    rider_id = str((rider_prof or {}).get("_id") or f"rdr-{clean_ph}")

    pay_status = "PAID" if rem_bal <= 0.01 else ("PARTIALLY_PAID" if paid_now > 0 else "UNPAID")
    norm_status = payload.fulfillmentStatus.upper() if payload.fulfillmentStatus.upper() in {"PENDING_DISPATCH", "PACKED", "DISPATCHED", "DELIVERED"} else "PENDING_DISPATCH"

    doc = {
        "_id": kit_order_id,
        "id": kit_order_id,
        "riderPhone": clean_ph,
        "riderName": payload.riderName.strip() or (rider_prof or {}).get("fullName") or "Captain",
        "riderId": rider_id,
        "city": payload.city.strip() or "Kasganj",
        "kitId": pkg.get("id") or payload.kitId,
        "kitName": pkg.get("name") or "Standard Captain Starter Kit",
        "tshirtSize": payload.tshirtSize or "L",
        "deliveryPreference": "home_delivery" if payload.addressLine else "hub_pickup",
        "shippingAddress": {
            "recipientName": payload.riderName.strip() or "Captain",
            "recipientPhone": clean_ph,
            "addressLine": payload.addressLine or "",
            "landmark": payload.landmark or "",
            "city": payload.city.strip() or "Kasganj",
            "state": "Uttar Pradesh",
            "pincode": payload.pincode or "",
        },
        "pricing": {
            "totalKitPrice": total_price,
            "paymentType": "PART_PAYMENT" if is_part else "FULL_PAYMENT",
            "amountPaid": paid_now,
            "remainingBalance": rem_bal,
            "upfrontPaid": paid_now,
            "installmentWeeklyDeduction": weekly,
            "installmentWeeks": weeks,
            "installmentsRecovered": 0.0,
            "fullySettled": rem_bal <= 0.01,
        },
        "payment": {
            "gateway": f"admin_{payload.paymentMode}",
            "status": pay_status,
            "razorpayOrderId": f"manual_{uuid.uuid4().hex[:8]}",
            "razorpayPaymentId": f"manual_pay_{uuid.uuid4().hex[:8]}",
            "paidAt": now_str,
            "signatureVerified": True,
        },
        "fulfillment": {
            "status": norm_status,
            "courierName": "Direct Hub Handover" if norm_status == "DELIVERED" else "",
            "trackingNumber": "",
            "dispatchedAt": now_str if norm_status in ("DISPATCHED", "DELIVERED") else None,
            "deliveredAt": now_str if norm_status == "DELIVERED" else None,
            "deliveredBy": actor if norm_status == "DELIVERED" else None,
            "notes": payload.notes or "",
        },
        "statusHistory": [{
            "id": f"kst-{uuid.uuid4().hex[:8]}",
            "fromStatus": "NEW",
            "toStatus": norm_status,
            "notes": payload.notes or "Created from Admin Console",
            "actor": actor,
            "at": now_str,
        }],
        "paymentHistory": [{
            "id": f"kpay-{uuid.uuid4().hex[:8]}",
            "amount": paid_now,
            "mode": payload.paymentMode,
            "note": "Initial Admin Entry",
            "collectedBy": actor,
            "balanceAfter": rem_bal,
            "at": now_str,
        }] if paid_now > 0 else [],
        "createdAt": now_str,
        "updatedAt": now_str,
    }

    await database.insert_one(DELIVERY_KITS_COLLECTION, doc)
    await _sync_rider_kit_fields(doc, {
        "kitOrderId": kit_order_id,
        "kitPaymentStatus": pay_status,
        "kitPaymentType": doc["pricing"]["paymentType"],
        "kitAmountPaid": paid_now,
        "kitBalanceRemaining": rem_bal,
        "kitTshirtSize": payload.tshirtSize or "L",
        "kitFulfillmentStatus": norm_status,
        "updatedAt": now_str,
    })
    await _emit_kit_event(kit_order_id, "created", {"riderPhone": clean_ph})
    return {"ok": True, "kitOrder": normalize_kit_record(doc, {}, datetime.now(timezone.utc))}

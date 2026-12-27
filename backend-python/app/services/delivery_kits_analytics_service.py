"""Delivery Kits Analytics, Weekly EMI Schedule & KPI Engine.

Powers:
- `GET /api/admin/delivery-kits/command`
- `GET /api/admin/delivery-kits/kpi/{kpi_key}`

Zero fake seed numbers: aggregates directly from `rider_delivery_kits`, `rider_profiles`,
and live `unified_finance_service` deliveryKit rules.
"""

from __future__ import annotations

import asyncio
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Set
from urllib.parse import quote

from app.core.identifiers import format_captain_id
from app.db.client import database
from app.services.finance_v2_overview import (
    FinanceV2Filters,
    date_in_range,
    resolve_date_bounds,
    to_ist_date_str,
)
from app.services.unified_finance_service import unified_finance_service

IST = timezone(timedelta(hours=5, minutes=30))

DELIVERY_KITS_KPI_META: Dict[str, Dict[str, Any]] = {
    "total_kits": {
        "title": "Total Delivery Kits Ordered",
        "formula": "All captain kit orders across Full Payment, EMI & Hub Manual entries",
        "isCount": True,
    },
    "emi_vs_full": {
        "title": "EMI vs Full Payment Buyers",
        "formula": "Captains on Part-Payment Weekly EMI plan vs One-Time Full Payment buyers",
        "isCount": True,
    },
    "weekly_emi_due": {
        "title": "This Week EMI Collectible",
        "formula": "Unpaid weekly installments due within current IST Mon-Sun week (+ overdue balance)",
        "isCount": False,
    },
    "total_kit_amount": {
        "title": "Total Kit Value (Gross Billed)",
        "formula": "Cumulative kit order value across Standard & Pro packages",
        "isCount": False,
    },
    "total_received": {
        "title": "Total Amount Received",
        "formula": "Full payments + EMI upfront down-payments + recovered weekly installments",
        "isCount": False,
    },
    "total_receivable": {
        "title": "Pending Kit Receivable",
        "formula": "Outstanding EMI & unpaid kit balance pending recovery from captains",
        "isCount": False,
    },
}


def _safe_str(v: Any) -> str:
    return str(v or "").strip()


def _clean_phone10(raw: Any) -> str:
    digits = "".join(c for c in _safe_str(raw) if c.isdigit())
    return digits[-10:] if len(digits) >= 10 else digits


def resolve_kit_package_from_rules(rules: Optional[Dict[str, Any]], kit_id: Optional[str]) -> Dict[str, Any]:
    """Resolve live Standard or Pro kit configuration from unified financial rules."""
    kit_cfg = (rules or {}).get("deliveryKit") or {}
    std = kit_cfg.get("standardKit") or {}
    pro = kit_cfg.get("proKit") or {}
    kid = _safe_str(kit_id).lower()
    if kid in ("kit_pro", "pro", "pro_kit") and isinstance(pro, dict) and pro:
        return dict(pro)
    return dict(std) if isinstance(std, dict) and std else {
        "id": "kit_standard",
        "name": "Standard Captain Starter Kit",
        "totalPrice": 999.0,
        "allowPartPayment": True,
        "partPaymentTotalPrice": 1200.0,
        "partPaymentUpfront": 300.0,
        "remainingBalance": 900.0,
        "deductionWeekly": 300.0,
        "deductionWeeks": 3,
        "active": True,
    }


def _normalize_fulfillment_status(raw_status: Any) -> str:
    st = _safe_str(raw_status).upper()
    if not st or st in ("PENDING", "CONFIRMED", "PENDING_DISPATCH"):
        return "PENDING_DISPATCH"
    if st in ("PACKED", "READY"):
        return "PACKED"
    if st in ("DISPATCHED", "SHIPPED", "IN_TRANSIT"):
        return "DISPATCHED"
    if st in ("DELIVERED", "HANDED_OVER", "COMPLETED", "TEST_APPROVED"):
        return "DELIVERED"
    if st in ("CANCELLED", "RETURNED"):
        return "CANCELLED"
    return st


def _build_formatted_address(kit: Dict[str, Any]) -> Dict[str, str]:
    addr = kit.get("shippingAddress") if isinstance(kit.get("shippingAddress"), dict) else {}
    pref = _safe_str(kit.get("deliveryPreference") or addr.get("deliveryPreference") or "home_delivery").lower()
    recipient_name = _safe_str(addr.get("recipientName") or addr.get("receiverName") or kit.get("riderName") or "Captain")
    recipient_phone = _clean_phone10(addr.get("recipientPhone") or addr.get("receiverPhone") or kit.get("riderPhone"))
    line = _safe_str(addr.get("addressLine") or addr.get("street") or addr.get("line"))
    landmark = _safe_str(addr.get("landmark"))
    city = _safe_str(addr.get("city") or kit.get("city") or "Kasganj")
    state = _safe_str(addr.get("state") or "Uttar Pradesh")
    pincode = _safe_str(addr.get("pincode") or addr.get("pin"))

    parts = [p for p in [recipient_name, recipient_phone, line, f"Near {landmark}" if landmark else "", city, state, pincode] if p]
    if pref == "hub_pickup" and not line:
        parts = [p for p in [f"Hub Pickup - {recipient_name}", recipient_phone, city, state] if p]

    return {
        "recipientName": recipient_name,
        "recipientPhone": recipient_phone,
        "addressLine": line,
        "landmark": landmark,
        "city": city,
        "state": state,
        "pincode": pincode,
        "formattedAddress": ", ".join(parts) if parts else f"{recipient_name} ({city})",
    }


def _ist_week_bounds(now_ist: Optional[datetime] = None) -> tuple[str, str, str]:
    cur = now_ist or datetime.now(IST)
    monday = (cur - timedelta(days=cur.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
    sunday = monday + timedelta(days=6)
    return (
        monday.strftime("%Y-%m-%d"),
        sunday.strftime("%Y-%m-%d"),
        f"{monday.strftime('%d %b')} - {sunday.strftime('%d %b')}",
    )


def _compute_emi_schedule(kit: Dict[str, Any], now_ist: datetime) -> Dict[str, Any]:
    pricing = kit.get("pricing") if isinstance(kit.get("pricing"), dict) else {}
    payment = kit.get("payment") if isinstance(kit.get("payment"), dict) else {}
    fulfillment = kit.get("fulfillment") if isinstance(kit.get("fulfillment"), dict) else {}

    norm_status = _normalize_fulfillment_status(fulfillment.get("status"))
    pay_type = _safe_str(pricing.get("paymentType") or "FULL_PAYMENT").upper()
    if pay_type in ("PART", "INSTALLMENT"):
        pay_type = "PART_PAYMENT"

    total_price = round(float(pricing.get("totalKitPrice") or 0.0), 2)
    amount_paid = round(float(pricing.get("amountPaid") or 0.0), 2)
    remaining_bal = round(float(pricing.get("remainingBalance") or max(0.0, total_price - amount_paid)), 2)

    is_test_mode = bool(payment.get("testMode")) or _safe_str(fulfillment.get("status")).upper() == "TEST_APPROVED"
    if norm_status == "CANCELLED":
        remaining_bal = 0.0
    if is_test_mode and amount_paid == 0.0:
        remaining_bal = round(float(pricing.get("remainingBalance") or 0.0), 2)

    upfront_paid = round(float(pricing.get("upfrontPaid") or (amount_paid if pay_type == "PART_PAYMENT" else total_price)), 2)
    installment_weeks = int(pricing.get("installmentWeeks") or (3 if pay_type == "PART_PAYMENT" else 0))
    weekly_deduction = round(float(pricing.get("installmentWeeklyDeduction") or 0.0), 2)

    financed_principal = round(max(0.0, total_price - upfront_paid), 2)
    if pay_type == "PART_PAYMENT" and installment_weeks > 0 and weekly_deduction <= 0 and financed_principal > 0:
        weekly_deduction = round(financed_principal / installment_weeks, 2)

    recovered = round(max(0.0, amount_paid - upfront_paid, float(pricing.get("installmentsRecovered") or 0.0)), 2)
    if recovered > financed_principal and financed_principal > 0:
        recovered = financed_principal

    monday_ymd, sunday_ymd, _ = _ist_week_bounds(now_ist)
    today_ymd = now_ist.strftime("%Y-%m-%d")

    anchor_ymd = to_ist_date_str(payment.get("paidAt") or kit.get("createdAt")) or today_ymd
    try:
        anchor_dt = datetime.strptime(anchor_ymd, "%Y-%m-%d").replace(tzinfo=IST)
    except Exception:
        anchor_dt = now_ist

    schedule: List[Dict[str, Any]] = []
    due_this_week = 0.0
    overdue_amt = 0.0
    next_due_date = ""
    paid_weeks = 0

    if pay_type == "PART_PAYMENT" and norm_status != "CANCELLED" and installment_weeks > 0:
        rem_to_cover = recovered
        rem_principal = financed_principal
        for idx in range(1, installment_weeks + 1):
            due_dt = anchor_dt + timedelta(days=7 * idx)
            due_ymd = due_dt.strftime("%Y-%m-%d")
            inst_amt = (
                round(rem_principal, 2)
                if idx == installment_weeks
                else round(min(weekly_deduction, rem_principal), 2)
            )
            rem_principal = round(max(0.0, rem_principal - inst_amt), 2)

            if inst_amt <= 0:
                continue

            if remaining_bal <= 0.01 or rem_to_cover >= inst_amt - 0.01:
                inst_status = "PAID"
                paid_weeks += 1
                rem_to_cover = round(max(0.0, rem_to_cover - inst_amt), 2)
                unpaid_part = 0.0
            else:
                unpaid_part = round(min(remaining_bal, max(0.0, inst_amt - rem_to_cover)), 2)
                rem_to_cover = 0.0
                if due_ymd < monday_ymd:
                    inst_status = "OVERDUE"
                    overdue_amt = round(overdue_amt + unpaid_part, 2)
                    due_this_week = round(due_this_week + unpaid_part, 2)
                elif due_ymd <= sunday_ymd:
                    inst_status = "DUE_THIS_WEEK"
                    due_this_week = round(due_this_week + unpaid_part, 2)
                else:
                    inst_status = "UPCOMING"
                if not next_due_date:
                    next_due_date = due_ymd

            schedule.append({
                "weekNumber": idx,
                "dueDate": due_ymd,
                "amount": inst_amt,
                "status": inst_status,
                "unpaidAmount": unpaid_part,
            })
    elif remaining_bal > 0 and norm_status != "CANCELLED":
        due_this_week = remaining_bal
        next_due_date = today_ymd

    due_this_week = round(min(remaining_bal, due_this_week), 2)
    overdue_amt = round(min(remaining_bal, overdue_amt), 2)
    weekly_run_rate = round(min(remaining_bal, weekly_deduction if weekly_deduction > 0 else remaining_bal), 2) if remaining_bal > 0 and pay_type == "PART_PAYMENT" else 0.0

    return {
        "paymentType": pay_type,
        "totalKitPrice": total_price,
        "amountPaid": amount_paid,
        "remainingBalance": remaining_bal,
        "upfrontPaid": upfront_paid,
        "installmentWeeklyDeduction": weekly_deduction,
        "installmentWeeks": installment_weeks,
        "installmentsRecovered": recovered,
        "paidInstallmentsCount": paid_weeks,
        "totalInstallmentsCount": installment_weeks,
        "dueThisWeekAmount": due_this_week,
        "overdueAmount": overdue_amt,
        "weeklyRunRate": weekly_run_rate,
        "nextDueDate": next_due_date,
        "emiSchedule": schedule,
        "isTestMode": is_test_mode,
        "waivedAmount": round(max(0.0, total_price - amount_paid - remaining_bal), 2) if is_test_mode or norm_status == "CANCELLED" else 0.0,
    }


def build_default_whatsapp_message(item: Dict[str, Any]) -> str:
    name = _safe_str(item.get("riderName") or "Captain")
    kit_name = _safe_str(item.get("kitName") or "QuickPress Captain Starter Kit")
    order_id = _safe_str(item.get("id") or item.get("_id"))
    status = _safe_str(item.get("normalizedStatus") or "PENDING_DISPATCH")
    pricing = item.get("pricing") or {}
    fulfill = item.get("fulfillment") or {}

    if pricing.get("paymentType") == "PART_PAYMENT" and float(pricing.get("remainingBalance") or 0) > 0:
        bal = float(pricing.get("remainingBalance") or 0)
        weekly = float(pricing.get("installmentWeeklyDeduction") or 0)
        due_dt = _safe_str(item.get("nextDueDate"))
        if status == "DISPATCHED" and fulfill.get("trackingNumber"):
            return (
                f"Namaste {name}, aapka QuickPress {kit_name} ({order_id}) dispatch ho gaya hai via "
                f"{fulfill.get('courierName') or 'Courier'} (Tracking: {fulfill.get('trackingNumber')}). "
                f"Kit EMI weekly installment ₹{weekly:,.0f} (Next Due: {due_dt or 'This Week'}), Total Remaining Balance: ₹{bal:,.0f}."
            )
        return (
            f"Namaste {name}, QuickPress Delivery Kit ({order_id}) update: Status {status.replace('_', ' ')}. "
            f"Aapki ₹{weekly:,.0f} weekly EMI due hai ({due_dt or 'Active Weekly'}). Total Balance: ₹{bal:,.0f}."
        )

    if status == "DISPATCHED" and fulfill.get("trackingNumber"):
        return (
            f"Namaste {name}, aapka QuickPress {kit_name} ({order_id}) dispatch ho chuka hai via "
            f"{fulfill.get('courierName') or 'Courier'} (Tracking ID: {fulfill.get('trackingNumber')})."
        )
    if status == "DELIVERED":
        return f"Namaste {name}, aapka QuickPress {kit_name} ({order_id}) successfully deliver ho chuka hai. Welcome to QuickPress Fleet!"
    return (
        f"Namaste {name}, aapka QuickPress {kit_name} ({order_id}) confirm ho chuka hai "
        f"(Status: {status.replace('_', ' ')}). Jaldi hi dispatch update share kiya jayega."
    )


def normalize_kit_record(kit: Dict[str, Any], rider_lookup: Dict[str, Dict[str, Any]], now_ist: datetime) -> Dict[str, Any]:
    raw_id = _safe_str(kit.get("_id") or kit.get("id"))
    clean_ph = _clean_phone10(kit.get("riderPhone"))
    rider_prof = rider_lookup.get(clean_ph) or rider_lookup.get(_safe_str(kit.get("riderId"))) or {}

    addr_info = _build_formatted_address(kit)
    emi_info = _compute_emi_schedule(kit, now_ist)
    fulfill = kit.get("fulfillment") if isinstance(kit.get("fulfillment"), dict) else {}
    payment = kit.get("payment") if isinstance(kit.get("payment"), dict) else {}
    norm_status = _normalize_fulfillment_status(fulfill.get("status"))
    created_ymd = to_ist_date_str(payment.get("paidAt") or kit.get("createdAt")) or now_ist.strftime("%Y-%m-%d")

    rid_val = _safe_str(kit.get("riderId") or rider_prof.get("riderId") or rider_prof.get("_id") or f"rdr-{clean_ph}")
    display_rider_id = format_captain_id(rid_val) if rid_val and not rid_val.startswith(("own-", "CAP-")) else (rid_val or format_captain_id(f"rdr-{clean_ph}"))

    merged_pricing = {
        **(kit.get("pricing") if isinstance(kit.get("pricing"), dict) else {}),
        "paymentType": emi_info["paymentType"],
        "totalKitPrice": emi_info["totalKitPrice"],
        "amountPaid": emi_info["amountPaid"],
        "remainingBalance": emi_info["remainingBalance"],
        "upfrontPaid": emi_info["upfrontPaid"],
        "installmentWeeklyDeduction": emi_info["installmentWeeklyDeduction"],
        "installmentWeeks": emi_info["installmentWeeks"],
        "installmentsRecovered": emi_info["installmentsRecovered"],
        "fullySettled": emi_info["remainingBalance"] <= 0.01,
    }

    enriched = {
        **kit,
        "_id": raw_id,
        "id": _safe_str(kit.get("id") or raw_id),
        "riderId": rid_val,
        "captainCode": display_rider_id,
        "riderName": _safe_str(kit.get("riderName") or rider_prof.get("fullName") or rider_prof.get("name") or "Captain"),
        "riderPhone": clean_ph or _safe_str(kit.get("riderPhone")),
        "city": addr_info["city"],
        "kitId": _safe_str(kit.get("kitId") or "kit_standard"),
        "kitName": _safe_str(kit.get("kitName") or "Standard Captain Starter Kit"),
        "tshirtSize": _safe_str(kit.get("tshirtSize") or "L"),
        "deliveryPreference": _safe_str(kit.get("deliveryPreference") or "home_delivery"),
        "shippingAddress": {
            **(kit.get("shippingAddress") if isinstance(kit.get("shippingAddress"), dict) else {}),
            **addr_info,
        },
        "formattedAddress": addr_info["formattedAddress"],
        "pricing": merged_pricing,
        "payment": payment,
        "fulfillment": {
            **fulfill,
            "status": norm_status,
            "rawStatus": _safe_str(fulfill.get("status") or norm_status),
        },
        "normalizedStatus": norm_status,
        "isTestMode": emi_info["isTestMode"],
        "waivedAmount": emi_info["waivedAmount"],
        "dueThisWeekAmount": emi_info["dueThisWeekAmount"],
        "overdueAmount": emi_info["overdueAmount"],
        "weeklyRunRate": emi_info["weeklyRunRate"],
        "paidInstallmentsCount": emi_info["paidInstallmentsCount"],
        "totalInstallmentsCount": emi_info["totalInstallmentsCount"],
        "nextDueDate": emi_info["nextDueDate"],
        "emiSchedule": emi_info["emiSchedule"],
        "createdYmd": created_ymd,
        "statusHistory": list(kit.get("statusHistory") or []),
        "paymentHistory": list(kit.get("paymentHistory") or []),
    }
    enriched["whatsappDefaultText"] = build_default_whatsapp_message(enriched)
    enriched["whatsappUrl"] = f"https://wa.me/91{clean_ph}?text={quote(enriched['whatsappDefaultText'])}" if len(clean_ph) == 10 else ""
    return enriched


async def build_delivery_kits_command_dataset(
    *,
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    city: str = "all",
    payment_type: str = "all",
    fulfillment_status: str = "all",
    kit_id: str = "all",
    q: str = "",
) -> Dict[str, Any]:
    raw_kits, profiles_raw, rules = await asyncio.gather(
        database.find_many("rider_delivery_kits", {}),
        database.find_many("rider_profiles", {}),
        unified_finance_service.get_active_rules(),
    )

    rider_lookup: Dict[str, Dict[str, Any]] = {}
    for prof in (profiles_raw or []):
        ph = _clean_phone10(prof.get("phone") or prof.get("phoneNumber"))
        if ph:
            rider_lookup[ph] = prof
        rid = _safe_str(prof.get("_id") or prof.get("riderId"))
        if rid:
            rider_lookup[rid] = prof

    now_ist = datetime.now(IST)
    monday_ymd, sunday_ymd, week_label = _ist_week_bounds(now_ist)

    filters = FinanceV2Filters(timeframe=timeframe or "all", date_from=date_from, date_to=date_to)
    start_ymd, end_ymd = resolve_date_bounds(filters)

    all_cities_set: Set[str] = set()
    normalized_all = [normalize_kit_record(k, rider_lookup, now_ist) for k in (raw_kits or [])]
    for it in normalized_all:
        if it["city"]:
            all_cities_set.add(it["city"])

    city_l = _safe_str(city).lower()
    pt_u = _safe_str(payment_type).upper()
    st_u = _safe_str(fulfillment_status).upper()
    kit_l = _safe_str(kit_id).lower()
    ql = _safe_str(q).lower()

    filtered: List[Dict[str, Any]] = []
    for it in normalized_all:
        if not date_in_range(it["createdYmd"], start_ymd, end_ymd):
            continue
        if city_l and city_l != "all" and it["city"].lower() != city_l:
            continue
        if pt_u and pt_u != "ALL":
            if pt_u == "BALANCE_DUE":
                if float(it["pricing"].get("remainingBalance") or 0) <= 0.01:
                    continue
            elif pt_u in ("PART_PAYMENT", "EMI"):
                if it["pricing"].get("paymentType") != "PART_PAYMENT":
                    continue
            elif pt_u == "FULL_PAYMENT":
                if it["pricing"].get("paymentType") != "FULL_PAYMENT":
                    continue
        if st_u and st_u != "ALL" and it["normalizedStatus"] != st_u:
            continue
        if kit_l and kit_l != "all" and it["kitId"].lower() != kit_l:
            continue
        if ql:
            hay = (
                f"{it['id']} {it['captainCode']} {it['riderName']} {it['riderPhone']} "
                f"{it['city']} {it['formattedAddress']} {it['kitName']} "
                f"{it['fulfillment'].get('trackingNumber', '')} {it['fulfillment'].get('courierName', '')}"
            ).lower()
            if ql not in hay:
                continue
        filtered.append(it)

    filtered.sort(key=lambda x: str(x.get("createdAt") or ""), reverse=True)

    unique_riders = {it["riderPhone"] or it["riderId"] for it in filtered if it["riderPhone"] or it["riderId"]}
    emi_items = [it for it in filtered if it["pricing"]["paymentType"] == "PART_PAYMENT"]
    full_items = [it for it in filtered if it["pricing"]["paymentType"] == "FULL_PAYMENT"]
    due_items = [it for it in filtered if float(it["pricing"]["remainingBalance"] or 0) > 0.01 and it["normalizedStatus"] != "CANCELLED"]
    due_this_week_items = [it for it in due_items if float(it["dueThisWeekAmount"] or 0) > 0.01]

    total_kit_amount = round(sum(float(it["pricing"]["totalKitPrice"] or 0.0) for it in filtered), 2)
    total_received = round(sum(float(it["pricing"]["amountPaid"] or 0.0) for it in filtered), 2)
    total_receivable = round(sum(float(it["pricing"]["remainingBalance"] or 0.0) for it in filtered), 2)
    weekly_emi_due = round(sum(float(it["dueThisWeekAmount"] or 0.0) for it in filtered), 2)
    weekly_emi_run_rate = round(sum(float(it["weeklyRunRate"] or 0.0) for it in filtered), 2)
    overdue_emi_amt = round(sum(float(it["overdueAmount"] or 0.0) for it in filtered), 2)
    waived_amt = round(sum(float(it["waivedAmount"] or 0.0) for it in filtered), 2)
    collection_pct = round((total_received / total_kit_amount) * 100, 1) if total_kit_amount > 0 else 100.0

    # Daily & City breakdowns for Eyris Charts & KPI drilldowns
    daily_map: Dict[str, Dict[str, Any]] = {}
    city_map: Dict[str, Dict[str, Any]] = {}
    for it in filtered:
        ymd = it["createdYmd"]
        dpt = daily_map.setdefault(ymd, {"date": ymd, "orders": 0, "revenue": 0.0, "receivable": 0.0, "billed": 0.0})
        dpt["orders"] += 1
        dpt["revenue"] = round(dpt["revenue"] + float(it["pricing"]["amountPaid"] or 0), 2)
        dpt["receivable"] = round(dpt["receivable"] + float(it["pricing"]["remainingBalance"] or 0), 2)
        dpt["billed"] = round(dpt["billed"] + float(it["pricing"]["totalKitPrice"] or 0), 2)

        ct = it["city"] or "Kasganj"
        cpt = city_map.setdefault(ct, {"city": ct, "orders": 0, "emiCount": 0, "fullCount": 0, "received": 0.0, "receivable": 0.0, "billed": 0.0, "weeklyDue": 0.0})
        cpt["orders"] += 1
        if it["pricing"]["paymentType"] == "PART_PAYMENT":
            cpt["emiCount"] += 1
        else:
            cpt["fullCount"] += 1
        cpt["received"] = round(cpt["received"] + float(it["pricing"]["amountPaid"] or 0), 2)
        cpt["receivable"] = round(cpt["receivable"] + float(it["pricing"]["remainingBalance"] or 0), 2)
        cpt["billed"] = round(cpt["billed"] + float(it["pricing"]["totalKitPrice"] or 0), 2)
        cpt["weeklyDue"] = round(cpt["weeklyDue"] + float(it["dueThisWeekAmount"] or 0), 2)

    kit_cfg = rules.get("deliveryKit") or {}
    std_pkg = resolve_kit_package_from_rules(rules, "kit_standard")
    pro_pkg = resolve_kit_package_from_rules(rules, "kit_pro")

    summary = {
        "totalOrders": len(filtered),
        "uniqueRidersCount": len(unique_riders),
        "emiOrdersCount": len(emi_items),
        "fullPaymentOrdersCount": len(full_items),
        "pendingBalanceCount": len(due_items),
        "weeklyDueRidersCount": len(due_this_week_items),
        "totalKitAmount": total_kit_amount,
        "totalReceived": total_received,
        "totalReceivable": total_receivable,
        "waivedTestAmount": waived_amt,
        "weeklyEmiDueThisWeek": weekly_emi_due,
        "weeklyEmiRunRate": weekly_emi_run_rate,
        "overdueEmiAmount": overdue_emi_amt,
        "collectionPct": collection_pct,
        "pendingDispatchCount": sum(1 for it in filtered if it["normalizedStatus"] == "PENDING_DISPATCH"),
        "packedCount": sum(1 for it in filtered if it["normalizedStatus"] == "PACKED"),
        "dispatchedCount": sum(1 for it in filtered if it["normalizedStatus"] == "DISPATCHED"),
        "deliveredCount": sum(1 for it in filtered if it["normalizedStatus"] == "DELIVERED"),
        "cancelledCount": sum(1 for it in filtered if it["normalizedStatus"] == "CANCELLED"),
    }

    return {
        "ok": True,
        "filtersApplied": {
            "timeframe": timeframe,
            "dateFrom": date_from or "",
            "dateTo": date_to or "",
            "city": city,
            "paymentType": payment_type,
            "fulfillmentStatus": fulfillment_status,
            "kitId": kit_id,
            "q": q,
        },
        "thisWeekRange": {
            "startYmd": monday_ymd,
            "endYmd": sunday_ymd,
            "label": week_label,
        },
        "summary": summary,
        "charts": {
            "dailyTrend": sorted(daily_map.values(), key=lambda x: x["date"]),
            "cityBreakdown": sorted(city_map.values(), key=lambda x: (x["received"], x["orders"]), reverse=True),
            "paymentSplit": [
                {"label": "EMI / Part Pay", "value": len(emi_items), "amount": round(sum(float(x["pricing"]["totalKitPrice"] or 0) for x in emi_items), 2)},
                {"label": "Full Payment", "value": len(full_items), "amount": round(sum(float(x["pricing"]["totalKitPrice"] or 0) for x in full_items), 2)},
            ],
            "fulfillmentBreakdown": [
                {"label": "Pending Dispatch", "value": summary["pendingDispatchCount"]},
                {"label": "Packed / Ready", "value": summary["packedCount"]},
                {"label": "Dispatched", "value": summary["dispatchedCount"]},
                {"label": "Delivered", "value": summary["deliveredCount"]},
                {"label": "Cancelled", "value": summary["cancelledCount"]},
            ],
        },
        "items": filtered,
        "pricingConfig": {
            "enabled": bool(kit_cfg.get("enabled", True)),
            "mandatoryForOnboarding": bool(kit_cfg.get("mandatoryForOnboarding", True)),
            "items": list(kit_cfg.get("items") or []),
            "standardKit": std_pkg,
            "proKit": pro_pkg,
        },
        "facets": {
            "cities": sorted(all_cities_set),
            "kitPackages": [
                {"id": std_pkg.get("id", "kit_standard"), "name": std_pkg.get("name", "Standard Captain Starter Kit")},
                {"id": pro_pkg.get("id", "kit_pro"), "name": pro_pkg.get("name", "Pro All-Weather Armor Kit")},
            ],
        },
    }


async def get_delivery_kits_kpi_drilldown(
    kpi_key: str,
    *,
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    city: str = "all",
    payment_type: str = "all",
    fulfillment_status: str = "all",
    kit_id: str = "all",
    search: str = "",
    limit: int = 300,
) -> Dict[str, Any]:
    key = kpi_key if kpi_key in DELIVERY_KITS_KPI_META else "total_kits"
    meta = DELIVERY_KITS_KPI_META[key]
    cmd = await build_delivery_kits_command_dataset(
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        city=city,
        payment_type=payment_type,
        fulfillment_status=fulfillment_status,
        kit_id=kit_id,
        q=search,
    )
    sm = cmd["summary"]
    items = cmd["items"]
    is_count = bool(meta["isCount"])

    headline_val: Any = sm["totalOrders"]
    headline_label = ""
    sub_stats: List[Dict[str, Any]] = []
    summary_groups: List[Dict[str, Any]] = []
    rows_out: List[Dict[str, Any]] = items[:limit]

    if key == "total_kits":
        headline_val = sm["totalOrders"]
        headline_label = f"{sm['emiOrdersCount']} EMI · {sm['fullPaymentOrdersCount']} Full Payment · {sm['deliveredCount']} Delivered"
        sub_stats = [
            {"label": "Total Riders", "value": sm["uniqueRidersCount"]},
            {"label": "EMI Plan Buyers", "value": sm["emiOrdersCount"]},
            {"label": "Full Payment Buyers", "value": sm["fullPaymentOrdersCount"]},
            {"label": "Pending Dispatch", "value": sm["pendingDispatchCount"] + sm["packedCount"]},
        ]
        summary_groups = [
            {"group": "Pending Dispatch", "count": sm["pendingDispatchCount"], "amount": 0},
            {"group": "Packed / Ready", "count": sm["packedCount"], "amount": 0},
            {"group": "Dispatched", "count": sm["dispatchedCount"], "amount": 0},
            {"group": "Delivered", "count": sm["deliveredCount"], "amount": 0},
        ]
    elif key == "emi_vs_full":
        headline_val = sm["emiOrdersCount"]
        headline_label = f"{sm['emiOrdersCount']} EMI vs {sm['fullPaymentOrdersCount']} Full Payment Buyers"
        sub_stats = [
            {"label": "EMI Plan Buyers", "value": sm["emiOrdersCount"]},
            {"label": "Full Payment Buyers", "value": sm["fullPaymentOrdersCount"]},
            {"label": "Active EMI Balance Pending", "value": sm["pendingBalanceCount"]},
            {"label": "Active Weekly Rate", "value": f"₹{sm['weeklyEmiRunRate']:,.0f}/wk"},
        ]
        summary_groups = [
            {"group": ps["label"], "count": ps["value"], "amount": ps["amount"]}
            for ps in cmd["charts"]["paymentSplit"]
        ]
        rows_out = sorted(items, key=lambda x: (1 if x["pricing"]["paymentType"] == "PART_PAYMENT" else 0, x["pricing"]["remainingBalance"]), reverse=True)[:limit]
    elif key == "weekly_emi_due":
        headline_val = sm["weeklyEmiDueThisWeek"]
        headline_label = f"IST Week ({cmd['thisWeekRange']['label']}): {sm['weeklyDueRidersCount']} due · Active rate ₹{sm['weeklyEmiRunRate']:,.0f}/wk"
        sub_stats = [
            {"label": "Due This IST Week", "value": f"₹{sm['weeklyEmiDueThisWeek']:,.2f}"},
            {"label": "Active Weekly Run-Rate", "value": f"₹{sm['weeklyEmiRunRate']:,.2f}"},
            {"label": "Overdue EMI", "value": f"₹{sm['overdueEmiAmount']:,.2f}"},
            {"label": "Riders Due / Pending", "value": f"{sm['weeklyDueRidersCount']} / {sm['pendingBalanceCount']}"},
        ]
        summary_groups = [
            {"group": c["city"], "count": c["emiCount"], "amount": c["weeklyDue"]}
            for c in cmd["charts"]["cityBreakdown"]
        ]
        rows_out = [x for x in items if x["pricing"]["paymentType"] == "PART_PAYMENT" or x["dueThisWeekAmount"] > 0][:limit]
    elif key == "total_kit_amount":
        headline_val = sm["totalKitAmount"]
        headline_label = f"Collected ₹{sm['totalReceived']:,.2f} · Receivable ₹{sm['totalReceivable']:,.2f}"
        sub_stats = [
            {"label": "Gross Kit Amount", "value": f"₹{sm['totalKitAmount']:,.2f}"},
            {"label": "Total Received", "value": f"₹{sm['totalReceived']:,.2f}"},
            {"label": "Pending Receivable", "value": f"₹{sm['totalReceivable']:,.2f}"},
            {"label": "Test/Waived Value", "value": f"₹{sm['waivedTestAmount']:,.2f}"},
        ]
        summary_groups = [
            {"group": ps["label"], "count": ps["value"], "amount": ps["amount"]}
            for ps in cmd["charts"]["paymentSplit"]
        ]
    elif key == "total_received":
        headline_val = sm["totalReceived"]
        headline_label = f"{sm['collectionPct']}% collected across {sm['totalOrders']} kit orders"
        sub_stats = [
            {"label": "Total Received", "value": f"₹{sm['totalReceived']:,.2f}"},
            {"label": "Collection Rate", "value": f"{sm['collectionPct']}%"},
            {"label": "Full Payment Value", "value": f"₹{sum(float(x['pricing']['amountPaid'] or 0) for x in items if x['pricing']['paymentType']=='FULL_PAYMENT'):,.2f}"},
            {"label": "EMI Recovered + Upfront", "value": f"₹{sum(float(x['pricing']['amountPaid'] or 0) for x in items if x['pricing']['paymentType']=='PART_PAYMENT'):,.2f}"},
        ]
        summary_groups = [
            {"group": c["city"], "count": c["orders"], "amount": c["received"]}
            for c in cmd["charts"]["cityBreakdown"]
        ]
        rows_out = sorted(items, key=lambda x: float(x["pricing"]["amountPaid"] or 0), reverse=True)[:limit]
    else:  # total_receivable
        headline_val = sm["totalReceivable"]
        headline_label = f"{sm['pendingBalanceCount']} riders with remaining EMI balance · Weekly Rate ₹{sm['weeklyEmiRunRate']:,.0f}/wk"
        sub_stats = [
            {"label": "Total Receivable", "value": f"₹{sm['totalReceivable']:,.2f}"},
            {"label": "Riders Pending", "value": sm["pendingBalanceCount"]},
            {"label": "Due This Week", "value": f"₹{sm['weeklyEmiDueThisWeek']:,.2f}"},
            {"label": "Overdue Balance", "value": f"₹{sm['overdueEmiAmount']:,.2f}"},
        ]
        summary_groups = [
            {"group": c["city"], "count": c["emiCount"], "amount": c["receivable"]}
            for c in cmd["charts"]["cityBreakdown"]
        ]
        rows_out = sorted(
            [x for x in items if float(x["pricing"]["remainingBalance"] or 0) > 0 or x["pricing"]["paymentType"] == "PART_PAYMENT"],
            key=lambda x: float(x["pricing"]["remainingBalance"] or 0),
            reverse=True,
        )[:limit]

    day_breakdown = [
        {"date": d["date"], "count": int(d["orders"]), "amount": round(float(d["revenue"] if not is_count else d["orders"]), 2)}
        for d in cmd["charts"]["dailyTrend"]
    ]
    city_breakdown = [
        {
            "group": c["city"],
            "count": int(c["orders"]),
            "amount": round(float(c["receivable"] if key == "total_receivable" else (c["weeklyDue"] if key == "weekly_emi_due" else (c["billed"] if key == "total_kit_amount" else c["received"]))), 2),
        }
        for c in cmd["charts"]["cityBreakdown"]
    ]

    return {
        "ok": True,
        "kpiKey": key,
        "meta": meta,
        "filtersApplied": cmd["filtersApplied"],
        "thisWeekRange": cmd["thisWeekRange"],
        "headlineValue": headline_val,
        "headlineLabel": headline_label,
        "isCountHeadline": is_count,
        "subStats": sub_stats,
        "summaryGroups": summary_groups,
        "dayBreakdown": day_breakdown,
        "cityBreakdown": city_breakdown,
        "rows": rows_out,
        "facets": cmd["facets"],
    }


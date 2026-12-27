"""Orders Operational Analytics, SLA Radar & 8-KPI Drilldown Engine.

Powers Orders Command Center (`/orders`) and dedicated `/orders/kpi/$kpiKey`
breakdown pages from live Supabase/PostgreSQL collections (zero fake/seed data).
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from app.db.admin_repositories import (
    _compute_real_order_financials,
    sanitize_service_label,
    status_label,
    to_admin_order_row,
)
from app.db.client import database
from app.services.finance_v2_overview import (
    FinanceV2Filters,
    date_in_range,
    normalize_payment_mode,
    resolve_date_bounds,
    resolve_partner_track,
    to_ist_date_str,
)
from app.services.order_finance_guards import (
    is_order_cancelled_or_refunded,
    is_order_payment_received,
    is_order_refunded_paid,
)

IST = timezone(timedelta(hours=5, minutes=30))

ORDERS_KPI_META: Dict[str, Dict[str, Any]] = {
    "total_orders": {
        "title": "Total Platform Orders",
        "formula": "All non-synthetic orders across active, delivered, cancelled & refunded stages",
        "isCount": True,
    },
    "gross_gmv": {
        "title": "Reconciled Sales GMV",
        "formula": "Realized non-cancelled, non-refunded paid/COD order GMV",
        "isCount": False,
    },
    "delivered": {
        "title": "Delivered Fulfillment Volume",
        "formula": "Completed doorstep deliveries with customer handover verified",
        "isCount": True,
    },
    "in_flight": {
        "title": "Live In-Flight Pipeline",
        "formula": "Orders currently in pickup, store wash/ironing, or doorstep delivery dispatch",
        "isCount": True,
    },
    "sla_watch": {
        "title": "SLA & Stuck Order Radar",
        "formula": "Pending acceptance >5m, unassigned rider, reassignment, COD overdue, or custody alert",
        "isCount": True,
    },
    "cod_pending": {
        "title": "COD Uncollected Exposure",
        "formula": "Active or delivered COD orders awaiting payment confirmation",
        "isCount": False,
    },
    "cancelled": {
        "title": "Cancelled Orders",
        "formula": "Orders terminated by customer, store, system timeout, or no-rider",
        "isCount": True,
    },
    "refunds": {
        "title": "Refund Cases & Reversals",
        "formula": "Approved & credited refunds settled via credit note / gateway",
        "isCount": False,
    },
}


def _parse_iso_dt(ts: Any) -> Optional[datetime]:
    if not ts:
        return None
    if isinstance(ts, datetime):
        return ts if ts.tzinfo else ts.replace(tzinfo=timezone.utc)
    try:
        dt = datetime.fromisoformat(str(ts).strip().replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except Exception:
        return None


def compute_order_sla_flags(order: Dict[str, Any], row: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    raw_st = str(order.get("status") or "").strip().lower()
    now_utc = datetime.now(timezone.utc)
    created_dt = _parse_iso_dt(order.get("createdAt") or order.get("created_at") or order.get("placedAt"))
    age_mins = int(max(0, (now_utc - created_dt).total_seconds() // 60)) if created_dt else 0

    fin = (row or {}).get("financials") or {}
    uses_own = bool(fin.get("usesOwnRiders") or order.get("usesOwnRiders"))
    rider_name = str((row or {}).get("rider") or (order.get("rider") or {}).get("name") or "").strip()
    unassigned_rider = (not rider_name or rider_name.lower() == "unassigned") and not uses_own

    is_terminal = raw_st in ("delivered", "delivery_otp_verified", "cancelled", "canceled", "rejected", "no_rider_found", "refunded")
    needs_store = raw_st in ("placed", "pending", "pending_partner_acceptance", "new", "order_created") and age_mins >= 5
    is_reassigning = raw_st in ("delivery_rider_reassigning", "delivery_reassignment_required", "delivery_failed")
    needs_rider = (
        not is_terminal
        and (
            is_reassigning
            or (
                raw_st
                in (
                    "partner_accepted",
                    "accepted",
                    "store_accepted",
                    "rider_searching",
                    "pickup_rider_assigning",
                    "rider_pickup_assigning",
                    "ready_for_delivery",
                    "ready",
                    "processing_completed",
                    "delivery_rider_assigning",
                )
                and unassigned_rider
            )
        )
    )

    pay_mode = normalize_payment_mode((row or {}).get("paymentMode") or order.get("paymentMode"))
    pay_received = bool((row or {}).get("paymentReceived") or fin.get("paymentReceived"))
    cod_overdue = pay_mode == "cod" and not pay_received and raw_st in ("delivered", "delivery_otp_verified", "out_for_delivery")

    gv = order.get("garmentVerification") or {}
    doorstep_pieces = (gv.get("doorstepPickup") or {}).get("piecesPickedUp")
    intake_pieces = (gv.get("partnerIntake") or {}).get("piecesReceived")
    custody_mismatch = bool(
        (gv.get("doorstepPickup") or {}).get("hasDiscrepancy")
        or (gv.get("partnerIntake") or {}).get("hasDiscrepancy")
        or (doorstep_pieces and intake_pieces and int(doorstep_pieces) != int(intake_pieces))
    )
    has_defects = bool(order.get("hasDefectsReported") or order.get("garment_defects") or order.get("garmentDefects"))

    reasons: List[str] = []
    if needs_store:
        reasons.append(f"Pending acceptance ({age_mins}m)")
    if is_reassigning:
        reasons.append("Delivery reassignment needed")
    elif needs_rider:
        reasons.append("Unassigned rider")
    if cod_overdue:
        reasons.append("COD payment unconfirmed")
    if custody_mismatch:
        reasons.append("Bag custody discrepancy")
    if has_defects:
        reasons.append("Garment defect tagged")
    if order.get("slaBreached"):
        reasons.append("SLA breached")

    return {
        "ageMinutes": age_mins,
        "needsStoreAcceptance": needs_store,
        "needsRider": needs_rider,
        "isReassigning": is_reassigning,
        "codOverdue": cod_overdue,
        "hasCustodyDiscrepancy": custody_mismatch,
        "hasDefects": has_defects,
        "isSlaAtRisk": bool(reasons),
        "reasons": reasons,
        "primaryReason": reasons[0] if reasons else "",
    }


def format_order_audit_events(raw_events: List[Dict[str, Any]], fallback_order: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
    """Convert raw lifecycle event docs to UI-friendly `{actor, action, details, at}` while retaining raw keys."""
    out: List[Dict[str, Any]] = []
    for ev in raw_events or []:
        meta = ev.get("metadata") if isinstance(ev.get("metadata"), dict) else {}
        actor_role = str(ev.get("actorRole") or ev.get("actor_role") or "system").strip()
        actor_id = str(ev.get("actorId") or ev.get("actor_id") or "").strip()
        actor = str(
            ev.get("actor")
            or meta.get("adminActor")
            or (f"{actor_role.title()} ({actor_id})" if actor_id and actor_id.lower() != actor_role.lower() else actor_role.title())
        )
        action = str(ev.get("event") or ev.get("action") or "LIFECYCLE_EVENT")
        details = str(
            ev.get("details")
            or meta.get("note")
            or meta.get("reason")
            or (f"Rider {meta['riderName']} assigned" if meta.get("riderName") else "")
            or (f"Partner {meta['partnerName']} assigned" if meta.get("partnerName") else "")
            or meta.get("message")
            or action.replace("_", " ").title()
        )
        ts_raw = ev.get("at") or ev.get("timestamp") or ev.get("createdAt") or ""
        at_fmt = str(ts_raw)
        dt = _parse_iso_dt(ts_raw)
        if dt:
            at_fmt = dt.astimezone(IST).strftime("%d %b, %I:%M %p")
        out.append({
            **ev,
            "actor": actor,
            "action": action,
            "details": details,
            "at": at_fmt or "—",
        })
    if not out and fallback_order:
        created_at = fallback_order.get("createdAt") or fallback_order.get("placedAt") or ""
        dt = _parse_iso_dt(created_at)
        out.append({
            "actor": "Customer App",
            "action": "ORDER_CREATED",
            "details": "Booked via QuickPress Consumer Client",
            "at": dt.astimezone(IST).strftime("%d %b, %I:%M %p") if dt else "—",
        })
    return out


def _matches_service(row_service: str, filter_service: str) -> bool:
    sf = (filter_service or "all").strip().lower()
    if sf == "all":
        return True
    s = (row_service or "").lower()
    if sf == "wash":
        return "wash" in s or "fold" in s or "laundry" in s
    if sf == "dry":
        return "dry" in s
    if sf == "iron":
        return "iron" in s or "steam" in s or "press" in s
    if sf == "shoe":
        return "shoe" in s or "sneaker" in s
    return sf in s


def _matches_fleet_track(order: Dict[str, Any], partner_doc: Dict[str, Any], fleet_track: str) -> bool:
    ft = (fleet_track or "all").strip().lower()
    if ft == "all":
        return True
    ptype, uses_own = resolve_partner_track(order, partner_doc)
    is_two_way = bool(order.get("reassignment") or order.get("isReassigned"))
    if ft == "own_fleet":
        return uses_own
    if ft == "quickpress_fleet":
        return not uses_own
    if ft == "two_way":
        return is_two_way
    return ptype == ft


async def build_orders_kpi_dataset(
    *,
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    city: str = "all",
    service: str = "all",
    fleet_track: str = "all",
    payment_mode: str = "all",
) -> Dict[str, Any]:
    orders_raw, fin_raw, stl_raw, rides_raw, partners_raw = await asyncio.gather(
        database.find_sorted("customer_orders", {}, sort=[("createdAt", -1)]),
        database.find_many("order_financials"),
        database.find_many("order_settlements"),
        database.find_many("rides"),
        database.find_many("partner_profiles"),
    )
    if not orders_raw:
        orders_raw = await database.find_sorted("orders", {}, sort=[("createdAt", -1)])

    fin_by_oid: Dict[str, Dict[str, Any]] = {
        str(f.get("orderId") or f.get("_id")): f for f in (fin_raw or []) if (f.get("orderId") or f.get("_id"))
    }
    stl_by_oid: Dict[str, Dict[str, Any]] = {
        str(s.get("orderId")): s for s in (stl_raw or []) if s.get("orderId")
    }
    partner_by_id: Dict[str, Dict[str, Any]] = {}
    for p in (partners_raw or []):
        for k in (p.get("_id"), p.get("partnerId"), p.get("id")):
            ks = str(k or "").strip()
            if ks:
                partner_by_id[ks] = p

    ride_fare_by_oid: Dict[str, float] = {}
    for r in (rides_raw or []):
        if str(r.get("status") or "").upper() in ("CANCELLED", "EXPIRED", "NO_RIDER_FOUND"):
            continue
        oid = str(r.get("orderId") or "")
        if not oid:
            continue
        fare = float(
            r.get("riderTotalEarnings")
            or r.get("estimatedEarning")
            or r.get("roundTripTotalFare")
            or r.get("baseFare")
            or 0.0
        )
        if fare > 0:
            ride_fare_by_oid[oid] = round(ride_fare_by_oid.get(oid, 0.0) + fare, 2)

    start_ymd, end_ymd = resolve_date_bounds(
        FinanceV2Filters(timeframe=timeframe, date_from=date_from, date_to=date_to)
    )
    city_low = (city or "all").strip().lower()
    pm_low = (payment_mode or "all").strip().lower()

    matched: List[Dict[str, Any]] = []
    day_map: Dict[str, Dict[str, Any]] = {}
    city_map: Dict[str, Dict[str, Any]] = {}

    for o in orders_raw or []:
        cust_name = str((o.get("customer") or {}).get("name") or o.get("customerName") or "")
        code = str(o.get("code") or o.get("_id") or "")
        if cust_name.strip() == "Test Customer" or code.strip() == "QP-8BD3":
            continue

        oid = str(o.get("_id") or o.get("id") or "")
        pid = str((o.get("partner") or {}).get("id") or o.get("partnerId") or o.get("partner_id") or "").strip()
        p_doc = partner_by_id.get(pid) or {}

        row = to_admin_order_row(
            o,
            fin_doc=fin_by_oid.get(oid),
            settlement_doc=stl_by_oid.get(oid),
            partner_doc=p_doc,
            ride_fare=ride_fare_by_oid.get(oid),
        )
        row["service"] = sanitize_service_label(row.get("service"), order=o)
        row["slaFlags"] = compute_order_sla_flags(o, row)

        o_city = str(row.get("city") or "Kasganj").strip()
        if city_low != "all" and o_city.lower() != city_low:
            continue

        ymd = to_ist_date_str(o.get("createdAt") or o.get("created_at") or row.get("placedAt"))
        if not date_in_range(ymd, start_ymd, end_ymd):
            continue

        if not _matches_service(row["service"], service):
            continue

        if not _matches_fleet_track(o, p_doc, fleet_track):
            continue

        fin = row.get("financials") or {}
        pm_norm = normalize_payment_mode(row.get("paymentMode"))
        pay_received = bool(row.get("paymentReceived") or fin.get("paymentReceived"))
        is_ref = bool(fin.get("isRefunded"))
        if pm_low != "all":
            if pm_low == "cod_pending":
                if not (pm_norm == "cod" and not pay_received and not fin.get("isCancelled") and not is_ref):
                    continue
            elif pm_low == "refunded":
                if not is_ref:
                    continue
            elif pm_norm != pm_low:
                continue

        row["ymd"] = ymd or "Unknown"
        row["rawDoc"] = o
        matched.append(row)

        d_key = ymd or "Unknown"
        d_ent = day_map.setdefault(d_key, {"date": d_key, "count": 0, "amount": 0.0, "delivered": 0, "cancelled": 0, "refunds": 0.0})
        d_ent["count"] += 1
        c_ent = city_map.setdefault(o_city or "Kasganj", {"city": o_city or "Kasganj", "count": 0, "amount": 0.0, "delivered": 0, "slaCount": 0})
        c_ent["count"] += 1

        raw_st = str(row.get("status") or "").lower()
        if raw_st in ("delivered", "delivery_otp_verified"):
            d_ent["delivered"] += 1
            c_ent["delivered"] += 1
        if raw_st in ("cancelled", "canceled", "rejected", "no_rider_found"):
            d_ent["cancelled"] += 1
        if fin.get("isRealizedRevenue"):
            amt = float(fin.get("grandTotal") or row.get("amount") or 0.0)
            d_ent["amount"] = round(d_ent["amount"] + amt, 2)
            c_ent["amount"] = round(c_ent["amount"] + amt, 2)
        if is_ref:
            d_ent["refunds"] = round(d_ent["refunds"] + float(row.get("refundAmount") or fin.get("grandTotal") or 0.0), 2)
        if row["slaFlags"]["isSlaAtRisk"]:
            c_ent["slaCount"] += 1

    return {
        "rows": matched,
        "dayBreakdown": sorted(day_map.values(), key=lambda x: str(x["date"]), reverse=True),
        "cityBreakdown": sorted(city_map.values(), key=lambda x: float(x["amount"]), reverse=True),
    }


async def get_orders_kpi_drilldown(
    kpi_key: str,
    *,
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    city: str = "all",
    service: str = "all",
    fleet_track: str = "all",
    payment_mode: str = "all",
    search: str = "",
    limit: int = 300,
) -> Dict[str, Any]:
    key = kpi_key.strip().lower()
    if key not in ORDERS_KPI_META:
        key = "total_orders"

    meta = ORDERS_KPI_META[key]
    ds = await build_orders_kpi_dataset(
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        city=city,
        service=service,
        fleet_track=fleet_track,
        payment_mode=payment_mode,
    )
    all_rows = ds["rows"]

    delivered_rows = [r for r in all_rows if str(r.get("status") or "").lower() in ("delivered", "delivery_otp_verified")]
    cancelled_rows = [r for r in all_rows if str(r.get("status") or "").lower() in ("cancelled", "canceled", "rejected", "no_rider_found")]
    refund_rows = [r for r in all_rows if (r.get("financials") or {}).get("isRefunded")]
    in_flight_rows = [
        r for r in all_rows
        if r not in delivered_rows and r not in cancelled_rows and r not in refund_rows
    ]
    realized_rows = [r for r in all_rows if (r.get("financials") or {}).get("isRealizedRevenue")]
    sla_rows = [r for r in all_rows if r["slaFlags"]["isSlaAtRisk"]]
    cod_pending_rows = [
        r for r in all_rows
        if normalize_payment_mode(r.get("paymentMode")) == "cod"
        and not (r.get("paymentReceived") or (r.get("financials") or {}).get("paymentReceived"))
        and r not in cancelled_rows
        and r not in refund_rows
    ]

    total_gmv = round(sum(float((r.get("financials") or {}).get("grandTotal") or 0.0) for r in realized_rows), 2)
    aov = round(total_gmv / len(realized_rows), 2) if realized_rows else 0.0
    total_partner_share = round(sum(float((r.get("financials") or {}).get("partnerPayout") or 0.0) for r in realized_rows), 2)
    total_comm = round(sum(float((r.get("financials") or {}).get("platformCommission") or 0.0) for r in realized_rows), 2)
    cod_pending_amt = round(sum(float((r.get("financials") or {}).get("grandTotal") or r.get("amount") or 0.0) for r in cod_pending_rows), 2)
    refunds_amt = round(sum(float(r.get("refundAmount") or (r.get("financials") or {}).get("grandTotal") or 0.0) for r in refund_rows), 2)

    components: List[Dict[str, Any]] = []
    target_rows: List[Dict[str, Any]] = all_rows
    headline_value: float = float(len(all_rows))

    if key == "total_orders":
        headline_value = len(all_rows)
        components = [
            {"label": "Active In-Flight", "amount": len(in_flight_rows), "isCount": True, "tone": "neutral"},
            {"label": "Delivered", "amount": len(delivered_rows), "isCount": True, "tone": "positive"},
            {"label": "Cancelled", "amount": len(cancelled_rows), "isCount": True, "tone": "negative"},
            {"label": "Refund Cases", "amount": len(refund_rows), "isCount": True, "tone": "negative"},
        ]
    elif key == "gross_gmv":
        headline_value = total_gmv
        target_rows = realized_rows
        components = [
            {"label": "Realized GMV", "amount": total_gmv, "tone": "positive"},
            {"label": "Avg Order Value", "amount": aov, "tone": "neutral"},
            {"label": "Partner Share", "amount": total_partner_share, "tone": "neutral"},
            {"label": "Platform Comm.", "amount": total_comm, "tone": "positive"},
        ]
    elif key == "delivered":
        headline_value = len(delivered_rows)
        target_rows = delivered_rows
        pct = round((len(delivered_rows) / len(all_rows) * 100.0), 1) if all_rows else 0.0
        components = [
            {"label": "Delivered Count", "amount": len(delivered_rows), "isCount": True, "tone": "positive"},
            {"label": "Fulfillment Rate (%)", "amount": pct, "isCount": True, "tone": "positive"},
            {"label": "COD Collected", "amount": sum(1 for r in delivered_rows if normalize_payment_mode(r.get("paymentMode")) == "cod" and r.get("paymentReceived")), "isCount": True, "tone": "neutral"},
        ]
    elif key == "in_flight":
        headline_value = len(in_flight_rows)
        target_rows = in_flight_rows
        components = [
            {"label": "In-Flight Total", "amount": len(in_flight_rows), "isCount": True, "tone": "neutral"},
            {"label": "Unassigned Rider", "amount": sum(1 for r in in_flight_rows if r["slaFlags"]["needsRider"]), "isCount": True, "tone": "negative"},
            {"label": "Own-Fleet Stores", "amount": sum(1 for r in in_flight_rows if (r.get("financials") or {}).get("usesOwnRiders")), "isCount": True, "tone": "neutral"},
        ]
    elif key == "sla_watch":
        headline_value = len(sla_rows)
        target_rows = sla_rows
        components = [
            {"label": "Total SLA Risks", "amount": len(sla_rows), "isCount": True, "tone": "negative"},
            {"label": "Needs Rider", "amount": sum(1 for r in sla_rows if r["slaFlags"]["needsRider"]), "isCount": True, "tone": "negative"},
            {"label": "Custody / Defects", "amount": sum(1 for r in sla_rows if r["slaFlags"]["hasCustodyDiscrepancy"] or r["slaFlags"]["hasDefects"]), "isCount": True, "tone": "negative"},
            {"label": "COD Unpaid Delivered", "amount": sum(1 for r in sla_rows if r["slaFlags"]["codOverdue"]), "isCount": True, "tone": "negative"},
        ]
    elif key == "cod_pending":
        headline_value = cod_pending_amt
        target_rows = cod_pending_rows
        components = [
            {"label": "Pending COD Exposure", "amount": cod_pending_amt, "tone": "negative"},
            {"label": "Pending Orders", "amount": len(cod_pending_rows), "isCount": True, "tone": "neutral"},
        ]
    elif key == "cancelled":
        headline_value = len(cancelled_rows)
        target_rows = cancelled_rows
        components = [
            {"label": "Cancelled Orders", "amount": len(cancelled_rows), "isCount": True, "tone": "negative"},
            {"label": "Auto / SLA Timeout", "amount": sum(1 for r in cancelled_rows if r.get("autoCancelled") or "sla" in str(r.get("cancellationReason") or "").lower()), "isCount": True, "tone": "neutral"},
        ]
    elif key == "refunds":
        headline_value = refunds_amt
        target_rows = refund_rows
        components = [
            {"label": "Refunded Value", "amount": refunds_amt, "tone": "negative"},
            {"label": "Refund Count", "amount": len(refund_rows), "isCount": True, "tone": "neutral"},
        ]

    columns = [
        {"key": "ymd", "label": "Date"},
        {"key": "orderCode", "label": "Order"},
        {"key": "customer", "label": "Customer"},
        {"key": "partner", "label": "Partner Store"},
        {"key": "rider", "label": "Captain / Fleet"},
        {"key": "city", "label": "City"},
        {"key": "statusLabel", "label": "Stage"},
        {"key": "slaOrReason", "label": "Notes / SLA"},
        {"key": "amount", "label": "Order Value"},
    ]

    formatted_rows = []
    for r in target_rows:
        fin = r.get("financials") or {}
        amt = float(r.get("refundAmount") or fin.get("grandTotal") or r.get("amount") or 0.0) if key == "refunds" else float(fin.get("grandTotal") or r.get("amount") or 0.0)
        sla_text = (
            r["slaFlags"]["primaryReason"]
            or r.get("cancellationReason")
            or r.get("refundStatus")
            or ("Own Fleet" if fin.get("usesOwnRiders") else "Standard Dispatch")
        )
        formatted_rows.append({
            "id": str(r.get("id") or ""),
            "orderId": str(r.get("id") or ""),
            "orderCode": str(r.get("code") or r.get("id") or ""),
            "ymd": r.get("ymd") or str(r.get("placedOn") or ""),
            "customer": r.get("customer") or "Customer",
            "partner": r.get("partner") or "Partner Store",
            "rider": "Own Fleet" if fin.get("usesOwnRiders") else (r.get("rider") or "Unassigned"),
            "city": r.get("city") or "Kasganj",
            "statusLabel": r.get("statusLabel") or str(r.get("status") or ""),
            "slaOrReason": sla_text,
            "amount": round(amt, 2),
        })

    q = search.strip().lower()
    if q:
        formatted_rows = [
            row for row in formatted_rows
            if q in " ".join(str(v or "") for v in row.values()).lower()
        ]

    # City & Day charts synced dynamically for targeted KPI
    kpi_day_map: Dict[str, Dict[str, Any]] = {}
    kpi_city_map: Dict[str, Dict[str, Any]] = {}
    for row in formatted_rows:
        dk = str(row["ymd"] or "Unknown")
        ck = str(row["city"] or "Kasganj")
        de = kpi_day_map.setdefault(dk, {"date": dk, "count": 0, "amount": 0.0})
        de["count"] += 1
        de["amount"] = round(de["amount"] + float(row["amount"] or 0.0), 2)
        ce = kpi_city_map.setdefault(ck, {"city": ck, "count": 0, "amount": 0.0})
        ce["count"] += 1
        ce["amount"] = round(ce["amount"] + float(row["amount"] or 0.0), 2)

    return {
        "ok": True,
        "kpiKey": key,
        "title": meta["title"],
        "headlineValue": headline_value,
        "isCountHeadline": bool(meta.get("isCount")),
        "formulaText": meta["formula"],
        "components": components,
        "summaryGroups": [],
        "dayBreakdown": sorted(kpi_day_map.values(), key=lambda x: str(x["date"]), reverse=True),
        "cityBreakdown": sorted(kpi_city_map.values(), key=lambda x: float(x["amount"]), reverse=True),
        "columns": columns,
        "rows": formatted_rows[: max(1, min(limit, 500))],
        "totalRows": len(formatted_rows),
    }

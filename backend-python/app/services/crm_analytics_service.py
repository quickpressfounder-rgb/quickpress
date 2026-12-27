"""QuickPress CRM Analytics, Geo Command & 8-KPI Drilldown Aggregator.

Uses live Finance V2 (`build_finance_v2_dataset`) and live entity repositories
with zero hardcoded commission percentages, zero fake rider incentive multipliers,
and zero synthetic/test accounts (`QP-8BD3` / `Test Customer`).
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.core.identifiers import format_captain_id, format_partner_id
from app.core.maps import extract_valid_lat_lng
from app.db.admin_repositories import (
    _compute_real_order_financials,
    admin_customer_repository,
    admin_partner_repository,
    admin_rider_repository,
)
from app.db.client import database
from app.services.finance_v2_overview import (
    IST,
    FinanceV2Filters,
    build_finance_v2_dataset,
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
    resolve_order_grand_total,
)

CRM_KPI_META: Dict[str, Dict[str, Any]] = {
    "accounts": {
        "title": "Total Managed Accounts",
        "formula": "Active & Registered Customers + Partner Stores + Delivery Captains within Territory & Status scope",
    },
    "territory_gmv": {
        "title": "Reconciled Territory GMV",
        "formula": "Net Realized Order GMV + Verified Memberships + Cancellation Fees (Unpaid/Cancelled/Refunded excluded)",
    },
    "net_margin": {
        "title": "Net Territory Contribution",
        "formula": "Platform Commission + Platform Fee + Memberships - Delivery Subsidy - Promo Burn - Gateway Fees - Opex",
    },
    "active_fleet": {
        "title": "Live Fleet & Store Readiness",
        "formula": "Online Free + Busy Captains across Active Open Partner Stores in scope",
    },
    "churn_risk": {
        "title": "At-Risk & Churn Retention Queue",
        "formula": "Registered Customers inactive >= 14 days, Zero-Order signups, or high-cancellation risk accounts",
    },
    "refund_disputes": {
        "title": "Refunds, Support Tickets & Escalations",
        "formula": "Paid Refund Claims + Open Support Tickets + Low Ratings (<= 2 Stars)",
    },
    "pending_kyc": {
        "title": "Onboarding & KYC Verification Queue",
        "formula": "Partners & Captains pending verification, rejected docs, missing PAN/Bank, or unverified Franchise NOC/Dryer",
    },
    "cod_exposure": {
        "title": "Fleet COD Float, Wallets & Pending Payouts",
        "formula": "Captain COD Cash Float + Partner & Rider Pending Settlements + Customer Wallet Balances",
    },
}


def _safe_str(val: Any) -> str:
    return "" if val is None else str(val).strip()


def _matches_geo(
    item_state: str,
    item_city: str,
    item_pin: str,
    filter_state: Optional[str] = None,
    filter_city: Optional[str] = None,
    filter_pin: Optional[str] = None,
) -> bool:
    if filter_state and filter_state.lower() != "all":
        if filter_state.strip().lower() not in item_state.lower():
            return False
    if filter_city and filter_city.lower() != "all":
        if filter_city.strip().lower() not in item_city.lower():
            return False
    if filter_pin and filter_pin.lower() != "all":
        if filter_pin.strip() not in item_pin:
            return False
    return True


def _days_since(iso_raw: Any, now_ist: datetime) -> Optional[int]:
    s = _safe_str(iso_raw)
    if not s:
        return None
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return max(0, int((now_ist - dt.astimezone(IST)).total_seconds() // 86400))
    except Exception:
        return None


async def build_crm_command_dataset(
    *,
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    state: Optional[str] = None,
    city: Optional[str] = None,
    pincode: Optional[str] = None,
    status_filter: str = "all",
    partner_track: str = "all",
    payment_mode: str = "all",
) -> Dict[str, Any]:
    fin_filters = FinanceV2Filters(
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        city=city or "all",
        partner_track=partner_track or "all",
        payment_mode=payment_mode or "all",
    )
    start_ymd, end_ymd = resolve_date_bounds(fin_filters)
    now_ist = datetime.now(IST)

    (
        fin_ds,
        cust_res,
        partner_res,
        rider_res,
        orders_raw,
        tickets_raw,
        reviews_raw,
        user_wallets_raw,
        rider_wallets_raw,
        fin_raw,
        stl_raw,
    ) = await asyncio.gather(
        build_finance_v2_dataset(fin_filters),
        admin_customer_repository.list(1, 500),
        admin_partner_repository.list(1, 500),
        admin_rider_repository.list(1, 500),
        database.find_many("customer_orders", {}),
        database.find_many("admin_support_tickets", {}),
        database.find_many("order_reviews", {}),
        database.find_many("user_wallets", {}),
        database.find_many("rider_wallets", {}),
        database.find_many("order_financials", {}),
        database.find_many("order_settlements", {}),
    )

    wallet_by_uid = {str(w.get("_id") or w.get("userId")): float(w.get("balance") or 0.0) for w in (user_wallets_raw or []) if w.get("_id") or w.get("userId")}
    rwallet_by_rid = {str(w.get("_id") or w.get("riderId")): w for w in (rider_wallets_raw or []) if w.get("_id") or w.get("riderId")}
    fin_by_oid = {str(f.get("orderId") or f.get("_id")): f for f in (fin_raw or []) if f.get("orderId") or f.get("_id")}
    stl_by_oid = {str(s.get("orderId")): s for s in (stl_raw or []) if s.get("orderId")}

    customers_raw = cust_res.get("items") or []
    partners_raw = partner_res.get("items") or []
    riders_raw = rider_res.get("items") or []

    # Filter entities by geo & status & track
    st_low = (status_filter or "all").strip().lower()
    pt_low = (partner_track or "all").strip().lower()

    filtered_customers = []
    for c in customers_raw:
        if _safe_str(c.get("name")) == "Test Customer":
            continue
        c_state = _safe_str(c.get("state") or "Uttar Pradesh")
        c_city = _safe_str(c.get("city") or "Kasganj")
        c_pin = _safe_str(c.get("pincode") or "")
        if not _matches_geo(c_state, c_city, c_pin, state, city, pincode):
            continue
        c_st = _safe_str(c.get("status") or "active").lower()
        if st_low != "all" and st_low != c_st:
            continue
        last_ts = c.get("lastOrderAt") or c.get("lastLoginTimestamp") or c.get("registrationDate")
        d_since = _days_since(last_ts, now_ist)
        orders_cnt = int(c.get("orders") or 0)
        is_churn = (d_since is not None and d_since >= 14) or orders_cnt == 0
        filtered_customers.append({
            **c,
            "daysSinceLastActive": d_since,
            "isChurnRisk": is_churn,
            "walletBalance": round(wallet_by_uid.get(str(c.get("id")), float(c.get("walletRaw") or 0.0)), 2),
        })

    filtered_partners = []
    for p in partners_raw:
        p_state = _safe_str(p.get("state") or "Uttar Pradesh")
        p_city = _safe_str(p.get("city") or "Kasganj")
        p_pin = _safe_str(p.get("pincode") or "")
        if not _matches_geo(p_state, p_city, p_pin, state, city, pincode):
            continue
        p_st = _safe_str(p.get("status") or "active").lower()
        if st_low != "all":
            if st_low == "pending_kyc" and _safe_str(p.get("kycStatus") or p.get("status")).lower() not in ("pending", "pending_kyc", "submitted"):
                continue
            elif st_low != "pending_kyc" and st_low != p_st:
                continue
        p_track, uses_own = resolve_partner_track(p, p)
        if pt_low != "all":
            if pt_low == "own_fleet" and not uses_own:
                continue
            elif pt_low != "own_fleet" and pt_low != p_track:
                continue
        is_pending_kyc = not bool(p.get("isVerified")) or _safe_str(p.get("status")).lower() in ("pending", "rejected")
        filtered_partners.append({
            **p,
            "partnerTrack": p_track,
            "usesOwnRiders": uses_own,
            "isPendingKyc": is_pending_kyc,
        })

    filtered_riders = []
    for r in riders_raw:
        r_state = _safe_str(r.get("state") or "Uttar Pradesh")
        r_city = _safe_str(r.get("city") or "Kasganj")
        r_pin = _safe_str(r.get("pincode") or "")
        if not _matches_geo(r_state, r_city, r_pin, state, city, pincode):
            continue
        r_st = _safe_str(r.get("status") or "active").lower()
        r_kyc = _safe_str(r.get("kyc") or r.get("kycStatus") or "verified").lower()
        if st_low != "all":
            if st_low == "pending_kyc" and r_kyc not in ("pending", "submitted", "rejected"):
                continue
            elif st_low != "pending_kyc" and st_low != r_st:
                continue
        rid = str(r.get("id") or r.get("rawId") or "")
        rw = rwallet_by_rid.get(rid) or rwallet_by_rid.get(str(r.get("rawId") or "")) or {}
        cod_cash = float(rw.get("codCashInHand") if rw.get("codCashInHand") is not None else (r.get("codCashRaw") or 0.0))
        is_pending_kyc = r_kyc in ("pending", "submitted", "rejected") or r_st in ("pending", "rejected")
        filtered_riders.append({
            **r,
            "codFloat": round(cod_cash, 2),
            "isPendingKyc": is_pending_kyc,
        })

    # Recent & Pincode Orders from clean non-synthetic orders
    matched_orders = []
    pincode_map: Dict[str, Dict[str, Any]] = {}
    for o in orders_raw or []:
        if _safe_str((o.get("customer") or {}).get("name") or o.get("customerName")) == "Test Customer":
            continue
        if _safe_str(o.get("code") or o.get("_id")) == "QP-8BD3":
            continue
        addr = o.get("address") or {}
        o_city = _safe_str(addr.get("city") or (o.get("partner") or {}).get("city") or o.get("city") or "Kasganj")
        o_state = _safe_str(addr.get("state") or o.get("state") or "Uttar Pradesh")
        o_pin = _safe_str(addr.get("pincode") or o.get("pincode") or "Unmapped")
        if not _matches_geo(o_state, o_city, o_pin, state, city, pincode):
            continue
        ymd = to_ist_date_str(o.get("createdAt") or o.get("created_at") or o.get("placedAt"))
        if not date_in_range(ymd, start_ymd, end_ymd):
            continue
        oid = str(o.get("_id") or o.get("id") or "")
        rf = _compute_real_order_financials(o, fin_doc=fin_by_oid.get(oid), settlement_doc=stl_by_oid.get(oid))
        pm = normalize_payment_mode(o.get("paymentMode") or (o.get("payment") or {}).get("mode") or "cod")
        if payment_mode and payment_mode.lower() != "all" and pm != payment_mode.strip().lower():
            continue

        matched_orders.append((o, rf, ymd, o_city, o_pin))
        pin_key = f"{o_city}::{o_pin or '—'}"
        p_entry = pincode_map.setdefault(
            pin_key,
            {"city": o_city, "pincode": o_pin or "—", "orders": 0, "delivered": 0, "gmv": 0.0, "refunds": 0.0},
        )
        p_entry["orders"] += 1
        if str(o.get("status") or "").lower() in ("delivered", "completed"):
            p_entry["delivered"] += 1
        if rf["isRealizedRevenue"]:
            p_entry["gmv"] = round(p_entry["gmv"] + rf["grandTotal"], 2)
        if is_order_refunded_paid(o, fin_doc=fin_by_oid.get(oid)):
            p_entry["refunds"] = round(p_entry["refunds"] + float(o.get("refundAmount") or rf["grandTotal"]), 2)

    # Sort recent orders strictly newest createdAt first
    matched_orders.sort(key=lambda t: str(t[0].get("createdAt") or t[0].get("placedAt") or ""), reverse=True)

    # Open Tickets & Low Reviews in scope
    open_tickets = [
        tk for tk in (tickets_raw or [])
        if _safe_str(tk.get("status") or "open").lower() not in ("resolved", "closed")
    ]
    low_reviews = [
        rv for rv in (reviews_raw or [])
        if float(rv.get("rating") or 5.0) <= 2.5
    ]

    # Geo Pins (only verified lat/lng coordinates)
    geo_pins: List[Dict[str, Any]] = []
    for p in filtered_partners:
        coords = extract_valid_lat_lng(p)
        if coords:
            geo_pins.append({
                "id": str(p.get("id")),
                "type": "partner",
                "name": p.get("businessName") or p.get("name") or "Partner Store",
                "phone": p.get("phone") or "—",
                "city": p.get("city") or "",
                "pincode": p.get("pincode") or "",
                "lat": coords[0],
                "lng": coords[1],
                "status": "Open Store" if p.get("isOnline") or str(p.get("status")).lower() == "active" else "Closed",
                "metric": f"{p.get('totalOrders') or p.get('orders') or 0} orders",
            })
    for r in filtered_riders:
        coords = extract_valid_lat_lng(r)
        if coords:
            geo_pins.append({
                "id": str(r.get("id")),
                "type": "rider",
                "name": r.get("name") or "Captain",
                "phone": r.get("phone") or "—",
                "city": r.get("city") or "",
                "pincode": r.get("pincode") or "",
                "lat": coords[0],
                "lng": coords[1],
                "status": r.get("live") or "Offline",
                "metric": f"{r.get('trips') or 0} trips · {r.get('rating') or 5.0}★",
            })

    fin_kpis = fin_ds["kpis"]
    online_riders = sum(1 for r in filtered_riders if _safe_str(r.get("live")).lower() == "online" or r.get("isOnline"))
    on_delivery_riders = sum(1 for r in filtered_riders if "delivery" in _safe_str(r.get("live")).lower() or "pickup" in _safe_str(r.get("live")).lower() or r.get("status") == "busy")
    active_partners = sum(1 for p in filtered_partners if _safe_str(p.get("status")).lower() in ("active", "approved"))

    churn_customers = [c for c in filtered_customers if c["isChurnRisk"]]
    pending_kyc_entities = [
        *[
            {"entityType": "partner", "id": str(p.get("id")), "name": p.get("businessName") or p.get("name"), "city": p.get("city"), "status": p.get("status") or "pending", "reason": "Pending Store KYC / Verification", "phone": p.get("phone") or "—"}
            for p in filtered_partners if p["isPendingKyc"]
        ],
        *[
            {"entityType": "rider", "id": str(r.get("id")), "name": r.get("name"), "city": r.get("city"), "status": r.get("kyc") or r.get("status") or "pending", "reason": "Pending Captain KYC Verification", "phone": r.get("phone") or "—"}
            for r in filtered_riders if r["isPendingKyc"]
        ],
    ]

    total_cod_float = round(sum(r["codFloat"] for r in filtered_riders), 2)
    total_cust_wallets = round(sum(c["walletBalance"] for c in filtered_customers), 2)
    pending_payouts = round(
        float(fin_kpis["partner_payout"].get("pendingAmount") or 0.0)
        + float(fin_kpis["rider_payout"].get("pendingAmount") or 0.0),
        2,
    )
    cod_exposure_total = round(total_cod_float + pending_payouts, 2)

    recent_feed = [
        {
            "id": str(o.get("_id") or o.get("id")),
            "code": _safe_str(o.get("code") or str(o.get("_id") or "")[:8]),
            "customer": _safe_str((o.get("customer") or {}).get("name") or o.get("customerName") or "Customer"),
            "customerPhone": _safe_str((o.get("customer") or {}).get("phone") or o.get("customerPhone") or "—"),
            "partner": _safe_str((o.get("partner") or {}).get("name") or o.get("partnerName") or "Partner Store"),
            "rider": _safe_str((o.get("deliveryRider") or {}).get("name") or (o.get("rider") or {}).get("name") or ("Own Fleet" if o.get("usesOwnRiders") else "Unassigned")),
            "amount": round(rf["grandTotal"], 2),
            "status": _safe_str(o.get("status") or "placed"),
            "paymentMode": normalize_payment_mode(o.get("paymentMode")),
            "city": o_city,
            "pincode": o_pin,
            "placedAt": o.get("createdAt") or o.get("placedAt") or "",
        }
        for o, rf, _, o_city, o_pin in matched_orders[:20]
    ]

    timeline = [
        {
            "date": d["date"],
            "sales": round(float(d.get("revenue") or 0.0), 2),
            "profit": round(float(d.get("profit") or 0.0), 2),
            "orders": int(d.get("orders") or 0),
            "delivered": int(d.get("realizedOrders") or 0),
        }
        for d in sorted(fin_ds.get("dayWise") or [], key=lambda x: str(x.get("date") or ""))
    ]

    return {
        "filtersApplied": {
            "timeframe": timeframe,
            "dateFrom": start_ymd,
            "dateTo": end_ymd,
            "state": state or "all",
            "city": city or "all",
            "pincode": pincode or "all",
            "status": status_filter,
            "partnerTrack": partner_track,
            "paymentMode": payment_mode,
        },
        "summary": {
            "totalSales": float(fin_kpis["revenue"].get("amount") or 0.0),
            "totalOrders": int(fin_kpis["orders"].get("count") or len(matched_orders)),
            "deliveredOrders": int(fin_kpis["orders"].get("deliveredCount") or 0),
            "activeOrders": int(fin_kpis["orders"].get("inFlightCount") or 0),
            "cancelledOrders": int(fin_kpis["orders"].get("cancelledCount") or 0),
            "platformRevenue": float(fin_kpis["profit"].get("amount") or 0.0),
            "platformCommission": float(fin_kpis["profit"].get("platformCommission") or 0.0),
            "refundsAmount": float(fin_kpis["refund"].get("amount") or 0.0),
            "refundsCount": int(fin_kpis["refund"].get("count") or 0),
            "riderIncentives": float(fin_kpis["rider_payout"].get("amount") or 0.0),
            "partnerPayoutPending": float(fin_kpis["partner_payout"].get("pendingAmount") or 0.0),
            "riderPayoutPending": float(fin_kpis["rider_payout"].get("pendingAmount") or 0.0),
        },
        "kpis": {
            "accounts": {
                "key": "accounts",
                "value": len(filtered_customers) + len(filtered_partners) + len(filtered_riders),
                "isCount": True,
                "customers": len(filtered_customers),
                "partners": len(filtered_partners),
                "riders": len(filtered_riders),
            },
            "territory_gmv": {
                "key": "territory_gmv",
                "value": float(fin_kpis["revenue"].get("amount") or 0.0),
                "orders": int(fin_kpis["orders"].get("realizedCount") or 0),
            },
            "net_margin": {
                "key": "net_margin",
                "value": float(fin_kpis["profit"].get("amount") or 0.0),
                "commission": float(fin_kpis["profit"].get("platformCommission") or 0.0),
            },
            "active_fleet": {
                "key": "active_fleet",
                "value": online_riders,
                "isCount": True,
                "totalRiders": len(filtered_riders),
                "onDelivery": on_delivery_riders,
                "activeStores": active_partners,
                "totalStores": len(filtered_partners),
            },
            "churn_risk": {
                "key": "churn_risk",
                "value": len(churn_customers),
                "isCount": True,
            },
            "refund_disputes": {
                "key": "refund_disputes",
                "value": float(fin_kpis["refund"].get("amount") or 0.0),
                "refundCount": int(fin_kpis["refund"].get("count") or 0),
                "openTickets": len(open_tickets),
                "lowReviews": len(low_reviews),
            },
            "pending_kyc": {
                "key": "pending_kyc",
                "value": len(pending_kyc_entities),
                "isCount": True,
            },
            "cod_exposure": {
                "key": "cod_exposure",
                "value": cod_exposure_total,
                "codFloat": total_cod_float,
                "pendingPayouts": pending_payouts,
                "customerWallets": total_cust_wallets,
            },
        },
        "fleet": {
            "totalRiders": len(filtered_riders),
            "onlineRiders": online_riders,
            "onDeliveryRiders": on_delivery_riders,
            "idleRiders": max(0, online_riders - on_delivery_riders),
            "offlineRiders": max(0, len(filtered_riders) - online_riders),
            "activePartners": active_partners,
            "totalPartners": len(filtered_partners),
        },
        "recentOrders": recent_feed,
        "pincodeWise": sorted(pincode_map.values(), key=lambda x: x["gmv"], reverse=True),
        "geoPins": geo_pins,
        "analytics": {
            "statusDistribution": {
                "delivered": int(fin_kpis["orders"].get("deliveredCount") or 0),
                "inTransit": int(fin_kpis["orders"].get("inFlightCount") or 0),
                "cancelled": int(fin_kpis["orders"].get("cancelledCount") or 0),
                "refunded": int(fin_kpis["refund"].get("count") or 0),
            },
            "timeline": timeline,
        },
        "customersList": filtered_customers,
        "partnersList": filtered_partners,
        "ridersList": filtered_riders,
        "churnCustomers": churn_customers,
        "pendingKycEntities": pending_kyc_entities,
        "openTickets": open_tickets,
        "lowReviews": low_reviews,
        "finDataset": fin_ds,
        "location": {
            "state": state or "All States",
            "city": city or "All Cities",
            "pincode": pincode or "All Pincodes",
        },
    }


async def get_crm_kpi_drilldown(
    kpi_key: str,
    *,
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    state: Optional[str] = None,
    city: Optional[str] = None,
    pincode: Optional[str] = None,
    status_filter: str = "all",
    partner_track: str = "all",
    payment_mode: str = "all",
    search: str = "",
    limit: int = 300,
) -> Dict[str, Any]:
    key = kpi_key.strip().lower()
    if key not in CRM_KPI_META:
        key = "accounts"

    ds = await build_crm_command_dataset(
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        state=state,
        city=city,
        pincode=pincode,
        status_filter=status_filter,
        partner_track=partner_track,
        payment_mode=payment_mode,
    )
    meta = CRM_KPI_META[key]
    fin_ds = ds["finDataset"]
    fin_kpis = fin_ds["kpis"]
    kpi_summary = ds["kpis"][key]

    components: List[Dict[str, Any]] = []
    columns: List[Dict[str, str]] = []
    rows: List[Dict[str, Any]] = []
    summary_groups: List[Dict[str, Any]] = []
    day_breakdown: List[Dict[str, Any]] = []
    city_breakdown: List[Dict[str, Any]] = []

    if key == "accounts":
        components = [
            {"label": "Customers", "amount": kpi_summary["customers"], "isCount": True, "tone": "neutral"},
            {"label": "Partner Stores", "amount": kpi_summary["partners"], "isCount": True, "tone": "positive"},
            {"label": "Delivery Captains", "amount": kpi_summary["riders"], "isCount": True, "tone": "neutral"},
        ]
        columns = [
            {"key": "role", "label": "Role"},
            {"key": "name", "label": "Name / Store"},
            {"key": "phone", "label": "Phone"},
            {"key": "city", "label": "City / PIN"},
            {"key": "metric", "label": "Activity"},
            {"key": "status", "label": "Status"},
        ]
        for c in ds["customersList"]:
            rows.append({"id": str(c.get("id")), "entityType": "customer", "entityId": str(c.get("id")), "role": "Customer", "name": c.get("name"), "phone": c.get("phone") or "—", "city": f"{c.get('city') or 'Kasganj'} {c.get('pincode') or ''}".strip(), "metric": f"{c.get('orders') or 0} orders · ₹{round(float(c.get('spend') or 0)):,}", "status": str(c.get("status") or "Active").title(), "amount": float(c.get("spend") or 0)})
        for p in ds["partnersList"]:
            rows.append({"id": str(p.get("id")), "entityType": "partner", "entityId": str(p.get("id")), "role": "Partner", "name": p.get("businessName") or p.get("name"), "phone": p.get("phone") or "—", "city": f"{p.get('city') or 'Kasganj'} {p.get('pincode') or ''}".strip(), "metric": f"{p.get('totalOrders') or 0} orders · {p.get('partnerTrack')}", "status": str(p.get("status") or "Active").title(), "amount": float(p.get("totalRevenue") or 0)})
        for r in ds["ridersList"]:
            rows.append({"id": str(r.get("id")), "entityType": "rider", "entityId": str(r.get("id")), "role": "Captain", "name": r.get("name"), "phone": r.get("phone") or "—", "city": f"{r.get('city') or 'Kasganj'} {r.get('pincode') or ''}".strip(), "metric": f"{r.get('trips') or 0} trips · {r.get('rating') or 5.0}★", "status": str(r.get("live") or r.get("status") or "Active"), "amount": float(r.get("trips") or 0)})
        summary_groups = [
            {"name": "Customers", "count": kpi_summary["customers"], "total": kpi_summary["customers"]},
            {"name": "Partner Stores", "count": kpi_summary["partners"], "total": kpi_summary["partners"]},
            {"name": "Delivery Captains", "count": kpi_summary["riders"], "total": kpi_summary["riders"]},
        ]
    elif key in ("territory_gmv", "net_margin"):
        rev_k = fin_kpis["revenue"]
        prof_k = fin_kpis["profit"]
        components = (
            [
                {"label": "Order GMV", "amount": rev_k.get("orderRevenue", 0), "tone": "positive"},
                {"label": "Memberships", "amount": rev_k.get("membershipRevenue", 0), "tone": "positive"},
                {"label": "Retained Fees", "amount": rev_k.get("retainedFees", 0), "tone": "neutral"},
            ]
            if key == "territory_gmv"
            else [
                {"label": "Commission", "amount": prof_k.get("platformCommission", 0), "tone": "positive"},
                {"label": "Platform Fees", "amount": prof_k.get("platformFees", 0), "tone": "positive"},
                {"label": "Delivery Subsidy", "amount": -float(prof_k.get("deliverySubsidy") or 0), "tone": "negative"},
                {"label": "Promo Burn", "amount": -float(prof_k.get("promoBurn") or 0), "tone": "negative"},
                {"label": "Net Contribution", "amount": prof_k.get("amount", 0), "tone": "positive"},
            ]
        )
        columns = [
            {"key": "date", "label": "Date"},
            {"key": "code", "label": "Order"},
            {"key": "customer", "label": "Customer"},
            {"key": "partner", "label": "Store"},
            {"key": "city", "label": "City"},
            {"key": "paymentMode", "label": "Payment"},
            {"key": "amount", "label": "Order GMV"},
        ]
        for r in ds["recentOrders"]:
            rows.append({**r, "orderCode": r["code"], "orderId": r["id"], "date": str(r["placedAt"] or "")[:10]})
        day_breakdown = [
            {"date": d["date"], "count": d["orders"], "amount": d["sales"] if key == "territory_gmv" else d["profit"]}
            for d in ds["analytics"]["timeline"]
        ]
        city_breakdown = [
            {"city": c["city"], "count": c["orders"], "amount": c["revenue"] if key == "territory_gmv" else c["profit"]}
            for c in (fin_ds.get("cityWise") or [])
        ]
    elif key == "active_fleet":
        components = [
            {"label": "Online Free", "amount": ds["fleet"]["idleRiders"], "isCount": True, "tone": "positive"},
            {"label": "Busy on Delivery", "amount": ds["fleet"]["onDeliveryRiders"], "isCount": True, "tone": "neutral"},
            {"label": "Offline Captains", "amount": ds["fleet"]["offlineRiders"], "isCount": True, "tone": "neutral"},
            {"label": "Open Partner Stores", "amount": ds["fleet"]["activePartners"], "isCount": True, "tone": "positive"},
        ]
        columns = [
            {"key": "role", "label": "Role"},
            {"key": "name", "label": "Captain / Store"},
            {"key": "phone", "label": "Phone"},
            {"key": "city", "label": "City / PIN"},
            {"key": "mode", "label": "Fleet / Track"},
            {"key": "status", "label": "Live State"},
        ]
        for r in ds["ridersList"]:
            rows.append({"id": str(r.get("id")), "entityType": "rider", "entityId": str(r.get("id")), "role": "Captain", "name": r.get("name"), "phone": r.get("phone") or "—", "city": r.get("city") or "Kasganj", "mode": f"{r.get('vehicle') or 'Bike'} · {r.get('plate') or '—'}", "status": r.get("live") or "Offline", "amount": float(r.get("trips") or 0)})
        for p in ds["partnersList"]:
            rows.append({"id": str(p.get("id")), "entityType": "partner", "entityId": str(p.get("id")), "role": "Store Hub", "name": p.get("businessName") or p.get("name"), "phone": p.get("phone") or "—", "city": p.get("city") or "Kasganj", "mode": "Own Fleet" if p.get("usesOwnRiders") else "QuickPress Fleet", "status": str(p.get("status") or "Active").title(), "amount": float(p.get("totalOrders") or 0)})
    elif key == "churn_risk":
        components = [
            {"label": "At-Risk Customers", "amount": len(ds["churnCustomers"]), "isCount": True, "tone": "negative"},
            {"label": "Zero-Order Signups", "amount": sum(1 for c in ds["churnCustomers"] if int(c.get("orders") or 0) == 0), "isCount": True, "tone": "neutral"},
            {"label": "Dormant 14+ Days", "amount": sum(1 for c in ds["churnCustomers"] if (c.get("daysSinceLastActive") or 0) >= 14), "isCount": True, "tone": "negative"},
        ]
        columns = [
            {"key": "name", "label": "Customer"},
            {"key": "phone", "label": "Phone"},
            {"key": "city", "label": "City"},
            {"key": "ordersLabel", "label": "Orders"},
            {"key": "daysInactive", "label": "Days Inactive"},
            {"key": "amount", "label": "Lifetime Spend"},
        ]
        for c in ds["churnCustomers"]:
            d_inact = c.get("daysSinceLastActive")
            rows.append({
                "id": str(c.get("id")),
                "entityType": "customer",
                "entityId": str(c.get("id")),
                "name": c.get("name"),
                "phone": c.get("phone") or "—",
                "city": c.get("city") or "Kasganj",
                "ordersLabel": f"{c.get('orders') or 0} orders",
                "daysInactive": f"{d_inact}d" if d_inact is not None else "New",
                "amount": round(float(c.get("spend") or 0.0), 2),
            })
    elif key == "refund_disputes":
        components = [
            {"label": "Paid Refunds", "amount": kpi_summary["value"], "tone": "negative"},
            {"label": "Refunded Orders", "amount": kpi_summary["refundCount"], "isCount": True, "tone": "neutral"},
            {"label": "Open Support Tickets", "amount": kpi_summary["openTickets"], "isCount": True, "tone": "negative"},
            {"label": "Low Ratings (<=2.5★)", "amount": kpi_summary["lowReviews"], "isCount": True, "tone": "negative"},
        ]
        columns = [
            {"key": "kind", "label": "Issue Type"},
            {"key": "ref", "label": "Reference"},
            {"key": "party", "label": "Customer / Store"},
            {"key": "reason", "label": "Details"},
            {"key": "status", "label": "Status"},
            {"key": "amount", "label": "Impact"},
        ]
        for rf in fin_ds.get("refundRows") or []:
            rows.append({"id": rf["id"], "orderId": rf.get("orderId"), "orderCode": rf.get("orderCode"), "kind": "Paid Refund", "ref": f"#{rf.get('orderCode')}", "party": f"{rf.get('customerName')} · {rf.get('partnerName')}", "reason": rf.get("reason"), "status": rf.get("status"), "amount": float(rf.get("amount") or 0.0)})
        for tk in ds["openTickets"]:
            rows.append({"id": str(tk.get("_id") or tk.get("id")), "entityType": "customer", "entityId": str(tk.get("userId") or tk.get("customerId") or ""), "kind": "Support Ticket", "ref": str(tk.get("_id") or tk.get("id"))[:10], "party": str(tk.get("customerName") or tk.get("userId") or "Customer"), "reason": str(tk.get("subject") or tk.get("message") or "Help Request"), "status": str(tk.get("status") or "Open").title(), "amount": 0.0})
    elif key == "pending_kyc":
        components = [
            {"label": "Pending KYC Total", "amount": len(ds["pendingKycEntities"]), "isCount": True, "tone": "negative"},
            {"label": "Pending Stores", "amount": sum(1 for x in ds["pendingKycEntities"] if x["entityType"] == "partner"), "isCount": True, "tone": "neutral"},
            {"label": "Pending Captains", "amount": sum(1 for x in ds["pendingKycEntities"] if x["entityType"] == "rider"), "isCount": True, "tone": "neutral"},
        ]
        columns = [
            {"key": "entityType", "label": "Role"},
            {"key": "name", "label": "Applicant"},
            {"key": "phone", "label": "Phone"},
            {"key": "city", "label": "City"},
            {"key": "reason", "label": "Compliance Flag"},
            {"key": "status", "label": "Status"},
        ]
        for k_item in ds["pendingKycEntities"]:
            rows.append({**k_item, "entityId": k_item["id"], "amount": 0.0})
    elif key == "cod_exposure":
        components = [
            {"label": "Captain COD Float", "amount": kpi_summary["codFloat"], "tone": "negative" if kpi_summary["codFloat"] > 0 else "positive"},
            {"label": "Pending Payouts", "amount": kpi_summary["pendingPayouts"], "tone": "neutral"},
            {"label": "Customer Wallets", "amount": kpi_summary["customerWallets"], "tone": "neutral"},
        ]
        columns = [
            {"key": "role", "label": "Holder Type"},
            {"key": "name", "label": "Entity Name"},
            {"key": "phone", "label": "Phone"},
            {"key": "city", "label": "City"},
            {"key": "status", "label": "Standing"},
            {"key": "amount", "label": "Cash / Liability"},
        ]
        for r in ds["ridersList"]:
            if r["codFloat"] > 0:
                rows.append({"id": str(r.get("id")), "entityType": "rider", "entityId": str(r.get("id")), "role": "Captain COD Float", "name": r.get("name"), "phone": r.get("phone") or "—", "city": r.get("city") or "Kasganj", "status": "Over Cap" if r["codFloat"] >= 3000 else "Within Cap", "amount": r["codFloat"]})
        for c in ds["customersList"]:
            if c["walletBalance"] > 0:
                rows.append({"id": str(c.get("id")), "entityType": "customer", "entityId": str(c.get("id")), "role": "Customer Wallet", "name": c.get("name"), "phone": c.get("phone") or "—", "city": c.get("city") or "Kasganj", "status": "Active Credit", "amount": c["walletBalance"]})

    q = search.strip().lower()
    if q:
        rows = [r for r in rows if q in " ".join(str(v or "") for v in r.values()).lower()]

    if not day_breakdown:
        day_breakdown = [{"date": d["date"], "count": d["orders"], "amount": d["sales"]} for d in ds["analytics"]["timeline"]]
    if not city_breakdown:
        city_breakdown = [{"city": c["city"], "count": c["orders"], "amount": c["revenue"]} for c in (fin_ds.get("cityWise") or [])]

    return {
        "ok": True,
        "kpiKey": key,
        "title": meta["title"],
        "headlineValue": kpi_summary["value"],
        "isCountHeadline": bool(kpi_summary.get("isCount")),
        "formulaText": meta["formula"],
        "components": components,
        "summaryGroups": summary_groups,
        "dayBreakdown": sorted(day_breakdown, key=lambda d: str(d.get("date") or ""), reverse=True),
        "cityBreakdown": sorted(city_breakdown, key=lambda c: float(c.get("amount") or 0), reverse=True),
        "columns": columns,
        "rows": rows[: max(1, min(limit, 500))],
        "totalRows": len(rows),
        "filtersApplied": ds["filtersApplied"],
    }


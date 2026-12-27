"""Cities, States & Pincode Hierarchy Analytics Engine.

Powers Pan-India Cities Command Center (`/cities`), City 360° (`/cities/$cityId`),
Instant Pincode Locator (`PIN -> Sectors -> City -> State`), Top Partner/Captain/Customer
Leaderboards, and 6 Tappable Cities KPI Drilldown Pages (`/cities/kpi/$kpiKey`).

Zero synthetic/mock numbers: reconciles directly with `_compute_real_order_financials`
and live Supabase/PostgreSQL collections while excluding synthetic test rows.
"""

from __future__ import annotations

import asyncio
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

from app.db.admin_repositories import (
    _compute_real_order_financials,
    city_repository,
    state_repository,
)
from app.db.client import database
from app.services.finance_v2_overview import (
    FinanceV2Filters,
    date_in_range,
    resolve_date_bounds,
    resolve_partner_track,
    to_ist_date_str,
)

CITIES_KPI_META: Dict[str, Dict[str, Any]] = {
    "operating_states_cities": {
        "title": "Operating States & City Hubs",
        "formula": "Active States & City Hubs registered across QuickPress territory network",
        "isCount": True,
    },
    "serviceable_pincodes": {
        "title": "Serviceable Pincodes & Sectors",
        "formula": "Verified 6-digit postal zones mapped to active Cities & Partner hubs",
        "isCount": True,
    },
    "city_gmv": {
        "title": "Reconciled City Territory GMV",
        "formula": "Paid & COD-realized non-cancelled, non-refunded order value across Cities",
        "isCount": False,
    },
    "city_margin": {
        "title": "Territory Platform Commission",
        "formula": "Realized platform commission & fees across operating City hubs",
        "isCount": False,
    },
    "city_partners": {
        "title": "Partner Laundromat Hubs",
        "formula": "Verified laundromats across Independent, Regional Chain & Collab tracks",
        "isCount": True,
    },
    "city_fleet": {
        "title": "Stationed Delivery Fleet",
        "formula": "Assigned Captains across serviceable pincodes & city zones",
        "isCount": True,
    },
}


def _safe_str(v: Any) -> str:
    return str(v or "").strip()


def _extract_order_pin(order: Dict[str, Any]) -> str:
    addr = order.get("address") if isinstance(order.get("address"), dict) else {}
    return str(
        order.get("pincode")
        or addr.get("pincode")
        or addr.get("zip")
        or (order.get("pickupAddress") or {}).get("pincode")
        or (order.get("deliveryAddress") or {}).get("pincode")
        or ""
    ).strip()


def _extract_order_city(order: Dict[str, Any]) -> str:
    addr = order.get("address") if isinstance(order.get("address"), dict) else {}
    prt = order.get("partner") if isinstance(order.get("partner"), dict) else {}
    return str(prt.get("city") or addr.get("city") or order.get("city") or "").strip()


def _match_order_to_city(order: Dict[str, Any], city_name: str, city_pins: List[str]) -> bool:
    c_low = city_name.strip().lower()
    o_city = _extract_order_city(order).lower()
    if c_low and o_city and (o_city == c_low or c_low in o_city):
        return True
    o_pin = _extract_order_pin(order)
    if o_pin and o_pin in city_pins:
        return True
    addr_raw = str(order.get("address") or "")
    return any(pin in addr_raw for pin in city_pins)


def _rank_leaderboards(
    *,
    partners_list: List[Dict[str, Any]],
    riders_list: List[Dict[str, Any]],
    customers_list: List[Dict[str, Any]],
    realized_orders: List[Tuple[Dict[str, Any], Dict[str, Any]]],
    all_scoped_orders: List[Tuple[Dict[str, Any], Dict[str, Any]]],
) -> Dict[str, List[Dict[str, Any]]]:
    p_stats: Dict[str, Dict[str, Any]] = {}
    for o, rf in realized_orders:
        pid = str((o.get("partner") or {}).get("id") or o.get("partnerId") or o.get("partner_id") or "").strip()
        if not pid:
            continue
        ent = p_stats.setdefault(pid, {"gmv": 0.0, "orders": 0, "payout": 0.0})
        ent["gmv"] = round(ent["gmv"] + float(rf.get("grandTotal") or 0.0), 2)
        ent["payout"] = round(ent["payout"] + float(rf.get("partnerPayout") or 0.0), 2)
        ent["orders"] += 1

    p_cancel: Dict[str, int] = {}
    p_total: Dict[str, int] = {}
    for o, _ in all_scoped_orders:
        pid = str((o.get("partner") or {}).get("id") or o.get("partnerId") or o.get("partner_id") or "").strip()
        if not pid:
            continue
        p_total[pid] = p_total.get(pid, 0) + 1
        if str(o.get("status") or "").lower() in ("cancelled", "canceled", "rejected"):
            p_cancel[pid] = p_cancel.get(pid, 0) + 1

    r_stats: Dict[str, Dict[str, Any]] = {}
    for o, rf in realized_orders:
        rid = str((o.get("deliveryRider") or {}).get("id") or (o.get("rider") or {}).get("id") or o.get("deliveryRiderId") or o.get("riderId") or "").strip()
        if not rid:
            continue
        ent = r_stats.setdefault(rid, {"earnings": 0.0, "deliveries": 0})
        ent["earnings"] = round(ent["earnings"] + float(rf.get("riderPayout") or 0.0), 2)
        ent["deliveries"] += 1

    c_stats: Dict[str, Dict[str, Any]] = {}
    for o, rf in realized_orders:
        uid = str(o.get("userId") or o.get("user_id") or (o.get("customer") or {}).get("id") or "").strip()
        phone = str((o.get("customer") or {}).get("phone") or o.get("customerPhone") or "").strip()
        key = uid or phone
        if not key:
            continue
        ent = c_stats.setdefault(key, {"spend": 0.0, "orders": 0, "pincode": _extract_order_pin(o), "name": str((o.get("customer") or {}).get("name") or o.get("customerName") or "Customer"), "phone": phone, "city": _extract_order_city(o), "id": uid or key})
        ent["spend"] = round(ent["spend"] + float(rf.get("grandTotal") or 0.0), 2)
        ent["orders"] += 1
        if not ent["pincode"]:
            ent["pincode"] = _extract_order_pin(o)

    top_partners = []
    for p in partners_list:
        pid = str(p.get("id") or "")
        st = p_stats.get(pid, {"gmv": 0.0, "orders": 0, "payout": 0.0})
        tot = max(p_total.get(pid, 0), st["orders"])
        canc_pct = round((p_cancel.get(pid, 0) / tot) * 100.0, 1) if tot > 0 else 0.0
        top_partners.append({
            "id": pid,
            "name": p.get("name") or p.get("storeName") or "Partner Store",
            "city": p.get("city") or "",
            "state": p.get("state") or "",
            "pincode": p.get("pincode") or ((p.get("servicePincodes") or [""])[0]),
            "servicePincodes": p.get("servicePincodes") or [],
            "phone": p.get("phone") or "",
            "rating": float(p.get("rating") or 5.0),
            "partnerTrack": p.get("partnerTrack") or "independent",
            "usesOwnRiders": bool(p.get("usesOwnRiders")),
            "gmv": round(st["gmv"], 2),
            "payout": round(st["payout"], 2),
            "orders": st["orders"],
            "cancellationRate": canc_pct,
        })
    top_partners.sort(key=lambda x: (x["gmv"], x["orders"], x["rating"]), reverse=True)
    for idx, p in enumerate(top_partners, start=1):
        p["rank"] = idx

    top_riders = []
    for r in riders_list:
        rid = str(r.get("riderId") or r.get("id") or "")
        st = r_stats.get(rid, {"earnings": float(r.get("earnings") or 0.0), "deliveries": int(r.get("trips") or 0)})
        deliveries = max(st["deliveries"], int(r.get("trips") or 0))
        earnings = max(st["earnings"], float(r.get("earnings") or 0.0))
        top_riders.append({
            "id": rid,
            "riderId": rid,
            "name": r.get("name") or "Delivery Captain",
            "city": r.get("city") or "",
            "state": r.get("state") or "",
            "pincode": r.get("pincode") or ((r.get("pincodes") or [""])[0]),
            "pincodes": r.get("pincodes") or [],
            "phone": r.get("phone") or "",
            "vehicle": r.get("vehicle") or "Bike",
            "plate": r.get("plate") or "—",
            "liveState": r.get("liveState") or "Offline",
            "rating": float(r.get("rating") or 5.0),
            "deliveries": deliveries,
            "earnings": round(earnings, 2),
        })
    top_riders.sort(key=lambda x: (x["deliveries"], x["earnings"], x["rating"]), reverse=True)
    for idx, r in enumerate(top_riders, start=1):
        r["rank"] = idx

    seen_cids = set()
    top_customers = []
    for c in customers_list:
        cid = str(c.get("id") or c.get("_id") or "")
        phone = str(c.get("phone") or "")
        st = c_stats.get(cid) or c_stats.get(phone) or {"spend": 0.0, "orders": 0, "pincode": str(c.get("pincode") or "")}
        if cid in seen_cids:
            continue
        seen_cids.add(cid)
        top_customers.append({
            "id": cid,
            "name": c.get("name") or c.get("display_name") or st.get("name") or "Customer",
            "phone": phone,
            "city": c.get("city") or st.get("city") or "",
            "state": c.get("state") or "",
            "pincode": c.get("pincode") or st.get("pincode") or "",
            "spend": round(float(st["spend"]), 2),
            "orders": int(st["orders"]),
            "isVip": bool(c.get("isVip")),
        })
    for ck, st in c_stats.items():
        if ck not in seen_cids and st["orders"] > 0:
            top_customers.append({
                "id": st["id"],
                "name": st["name"],
                "phone": st["phone"],
                "city": st["city"],
                "state": "",
                "pincode": st["pincode"],
                "spend": round(float(st["spend"]), 2),
                "orders": int(st["orders"]),
                "isVip": False,
            })
    top_customers.sort(key=lambda x: (x["spend"], x["orders"]), reverse=True)
    for idx, c in enumerate(top_customers, start=1):
        c["rank"] = idx

    return {
        "partners": top_partners,
        "riders": top_riders,
        "customers": top_customers,
    }


async def build_cities_command_dataset(
    *,
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    state: str = "all",
    tier: str = "all",
    status_filter: str = "all",
    q: str = "",
) -> Dict[str, Any]:
    (
        states_raw,
        cities_docs,
        areas_raw,
        orders_raw,
        fin_raw,
        stl_raw,
        partners_raw,
        riders_tbl,
        rider_profiles,
        users_raw,
    ) = await asyncio.gather(
        state_repository.list(),
        database.find_many("admin_cities"),
        database.find_many("admin_areas"),
        database.find_sorted("customer_orders", {}, sort=[("createdAt", -1)]),
        database.find_many("order_financials"),
        database.find_many("order_settlements"),
        database.find_many("partner_profiles"),
        database.find_many("riders"),
        database.find_many("rider_profiles"),
        database.find_many("users"),
    )

    fin_by_oid = {str(f.get("orderId") or f.get("_id")): f for f in (fin_raw or []) if (f.get("orderId") or f.get("_id"))}
    stl_by_oid = {str(s.get("orderId")): s for s in (stl_raw or []) if s.get("orderId")}
    partner_by_id: Dict[str, Dict[str, Any]] = {}
    for p in (partners_raw or []):
        for k in (p.get("_id"), p.get("partnerId"), p.get("id")):
            ks = _safe_str(k)
            if ks:
                partner_by_id[ks] = p

    start_ymd, end_ymd = resolve_date_bounds(
        FinanceV2Filters(timeframe=timeframe, date_from=date_from, date_to=date_to)
    )

    # Clean orders filtered by date range & non-synthetic rule
    scoped_orders: List[Tuple[Dict[str, Any], Dict[str, Any], str]] = []
    for o in (orders_raw or []):
        if _safe_str((o.get("customer") or {}).get("name") or o.get("customerName")) == "Test Customer":
            continue
        if _safe_str(o.get("code") or o.get("_id")) == "QP-8BD3":
            continue
        ymd = to_ist_date_str(o.get("createdAt") or o.get("created_at") or o.get("placedAt"))
        if not date_in_range(ymd, start_ymd, end_ymd):
            continue
        oid = str(o.get("_id") or o.get("id") or "")
        pid = _safe_str((o.get("partner") or {}).get("id") or o.get("partnerId") or o.get("partner_id"))
        rf = _compute_real_order_financials(
            o,
            fin_doc=fin_by_oid.get(oid),
            settlement_doc=stl_by_oid.get(oid),
            partner_doc=partner_by_id.get(pid),
        )
        scoped_orders.append((o, rf, ymd or "Unknown"))

    # Deduplicate riders cleanly
    all_riders_map: Dict[str, Dict[str, Any]] = {}
    phone_to_rid: Dict[str, str] = {}
    for r in list(rider_profiles or []) + list(riders_tbl or []) + [u for u in (users_raw or []) if u.get("role") == "rider"]:
        rid = _safe_str(r.get("riderId") or r.get("id") or r.get("_id"))
        phone = _safe_str(r.get("phone") or r.get("mobile"))
        canon = rid if (rid and rid in all_riders_map) else (phone_to_rid.get(phone) if phone else rid)
        if not canon:
            continue
        ent = all_riders_map.setdefault(
            canon,
            {
                "id": canon,
                "riderId": canon,
                "name": "Delivery Captain",
                "phone": phone,
                "vehicle": "Motorcycle",
                "plate": "—",
                "rating": 5.0,
                "liveState": "Offline",
                "status": "active",
                "state": "",
                "city": "",
                "pincode": "",
                "pincodes": [],
                "trips": 0,
                "earnings": 0.0,
            },
        )
        if phone:
            phone_to_rid[phone] = canon
            if not ent["phone"]:
                ent["phone"] = phone
        nm = r.get("fullName") or r.get("display_name") or r.get("name")
        if nm and ent["name"] == "Delivery Captain":
            ent["name"] = str(nm)
        rp = _safe_str(r.get("pincode") or r.get("primaryPincode"))
        rps = [_safe_str(x) for x in (r.get("operatingPincodes") or r.get("pincodes") or r.get("servicePincodes") or []) if _safe_str(x)]
        if rp and not ent["pincode"]:
            ent["pincode"] = rp
        if rps or rp:
            ent["pincodes"] = list(dict.fromkeys(ent["pincodes"] + rps + ([rp] if rp else [])))
        if r.get("isOnline") or r.get("is_available"):
            ent["liveState"] = "Online"
        if r.get("city") or r.get("preferredCity"):
            ent["city"] = _safe_str(r.get("city") or r.get("preferredCity"))
        if r.get("state"):
            ent["state"] = _safe_str(r.get("state"))
        if r.get("vehicle") or r.get("vehicleType"):
            ent["vehicle"] = str(r.get("vehicle") or r.get("vehicleType"))
        if r.get("vehicleNumber") or r.get("plate"):
            ent["plate"] = str(r.get("vehicleNumber") or r.get("plate"))
        if r.get("rating") is not None:
            ent["rating"] = float(r.get("rating") or 5.0)
        if r.get("trips") or r.get("totalTrips"):
            ent["trips"] = max(ent["trips"], int(r.get("trips") or r.get("totalTrips") or 0))
        if r.get("earnings"):
            ent["earnings"] = max(ent["earnings"], float(r.get("earnings") or 0.0))

    # Deduplicate cities cleanly
    dedup_cities: Dict[str, Dict[str, Any]] = {}
    for c in (cities_docs or []):
        cname = _safe_str(c.get("city") or c.get("name"))
        if cname and cname.lower() not in dedup_cities:
            dedup_cities[cname.lower()] = c

    customers_raw = [u for u in (users_raw or []) if str(u.get("role") or "customer").lower() in ("customer", "user", "none") and _safe_str(u.get("display_name") or u.get("name")) != "Test Customer"]

    state_filter_low = (state or "all").strip().lower()
    tier_filter_low = (tier or "all").strip().lower()
    st_filter_low = (status_filter or "all").strip().lower()
    q_low = (q or "").strip().lower()

    cities_out: List[Dict[str, Any]] = []
    pincode_hierarchy: List[Dict[str, Any]] = []
    daily_trend_map: Dict[str, Dict[str, Any]] = {}
    state_agg: Dict[str, Dict[str, Any]] = {}

    # Seed state_agg with all registered admin_states so empty/newly-added states show cleanly
    for s_doc in (states_raw or []):
        s_name = _safe_str(s_doc.get("state") or s_doc.get("name"))
        if not s_name:
            continue
        state_agg[s_name.lower()] = {
            "id": str(s_doc.get("_id") or s_doc.get("id") or s_name),
            "state": s_name,
            "code": s_doc.get("code") or "",
            "region": s_doc.get("region") or "India",
            "tier": s_doc.get("tier") or "Tier-2",
            "status": s_doc.get("status") or "Live",
            "capital": s_doc.get("capital") or "",
            "citiesCount": 0,
            "liveCities": 0,
            "pincodesCount": 0,
            "partners": 0,
            "riders": 0,
            "customers": 0,
            "orders": 0,
            "deliveredOrders": 0,
            "gmv": 0.0,
            "commission": 0.0,
            "partnerPayout": 0.0,
            "riderPayout": 0.0,
        }

    all_matched_realized_pairs: List[Tuple[Dict[str, Any], Dict[str, Any]]] = []
    all_matched_order_pairs: List[Tuple[Dict[str, Any], Dict[str, Any]]] = []
    all_matched_partners: List[Dict[str, Any]] = []
    all_matched_riders: List[Dict[str, Any]] = []
    all_matched_customers: List[Dict[str, Any]] = []

    for c in dedup_cities.values():
        cid = str(c.get("_id") or c.get("id"))
        c_name = _safe_str(c.get("city") or c.get("name"))
        c_low = c_name.lower()
        c_state = _safe_str(c.get("state") or "Uttar Pradesh")
        c_tier = _safe_str(c.get("tier") or "Tier-2")
        c_status = _safe_str(c.get("status") or "Live")
        c_pins = [_safe_str(p) for p in (c.get("pincodes") or []) if _safe_str(p)]
        pin_details_map = {_safe_str(d.get("pincode")): d for d in (c.get("pincodeDetails") or []) if d.get("pincode")}
        city_areas = [a for a in (areas_raw or []) if _safe_str(a.get("city")).lower() == c_low or _safe_str(a.get("cityId")) == cid]

        if state_filter_low not in ("all", "all states", "") and c_state.lower() != state_filter_low:
            continue
        if tier_filter_low != "all" and c_tier.lower() != tier_filter_low:
            continue
        if st_filter_low != "all" and c_status.lower() != st_filter_low:
            continue
        if q_low:
            pin_match = any(q_low in p.lower() for p in c_pins) or any(q_low in _safe_str(d.get("areaName")).lower() for d in pin_details_map.values())
            if q_low not in c_low and q_low not in c_state.lower() and not pin_match:
                continue

        # Match orders for this city
        city_order_tuples = [(o, rf, ymd) for (o, rf, ymd) in scoped_orders if _match_order_to_city(o, c_name, c_pins)]
        realized_tuples = [(o, rf) for (o, rf, _) in city_order_tuples if rf.get("isRealizedRevenue")]
        delivered_tuples = [(o, rf) for (o, rf, _) in city_order_tuples if str(o.get("status") or "").lower() in ("delivered", "delivery_otp_verified")]
        cancelled_tuples = [(o, rf) for (o, rf, _) in city_order_tuples if rf.get("isCancelled")]
        refund_tuples = [(o, rf) for (o, rf, _) in city_order_tuples if rf.get("isRefunded")]
        live_tuples = [
            (o, rf) for (o, rf, _) in city_order_tuples
            if not rf.get("isCancelled") and not rf.get("isRefunded") and str(o.get("status") or "").lower() not in ("delivered", "delivery_otp_verified")
        ]

        gross_rev = round(sum(float(rf.get("grandTotal") or 0.0) for _, rf in realized_tuples), 2)
        platform_comm = round(sum(float(rf.get("platformCommission") or 0.0) for _, rf in realized_tuples), 2)
        platform_fees = round(sum(float(rf.get("platformFee") or 0.0) for _, rf in realized_tuples), 2)
        partner_earn = round(sum(float(rf.get("partnerPayout") or 0.0) for _, rf in realized_tuples), 2)
        rider_earn = round(sum(float(rf.get("riderPayout") or 0.0) for _, rf in realized_tuples), 2)
        net_profit = round(sum(float(rf.get("netRevenue") or 0.0) for _, rf in realized_tuples), 2)
        refunds_amt = round(sum(float(o.get("refundAmount") or rf.get("grandTotal") or 0.0) for o, rf in refund_tuples), 2)
        aov = round(gross_rev / len(realized_tuples), 2) if realized_tuples else 0.0

        all_matched_realized_pairs.extend(realized_tuples)
        all_matched_order_pairs.extend([(o, rf) for (o, rf, _) in city_order_tuples])

        for o, rf, ymd in city_order_tuples:
            dt_ent = daily_trend_map.setdefault(ymd, {"date": ymd, "sales": 0.0, "commission": 0.0, "orders": 0, "delivered": 0})
            dt_ent["orders"] += 1
            if str(o.get("status") or "").lower() in ("delivered", "delivery_otp_verified"):
                dt_ent["delivered"] += 1
            if rf.get("isRealizedRevenue"):
                dt_ent["sales"] = round(dt_ent["sales"] + float(rf.get("grandTotal") or 0.0), 2)
                dt_ent["commission"] = round(dt_ent["commission"] + float(rf.get("platformCommission") or 0.0), 2)

        # Match partners
        city_partners = []
        for p in (partners_raw or []):
            p_city = _safe_str(p.get("city") or (p.get("address") if isinstance(p.get("address"), dict) else {}).get("city")).lower()
            p_pins = [_safe_str(x) for x in (p.get("servicePincodes") or p.get("pincodes") or []) if _safe_str(x)]
            p_pin = _safe_str(p.get("pincode") or (p.get("address") if isinstance(p.get("address"), dict) else {}).get("pincode"))
            if p_city == c_low or any(pin in c_pins for pin in p_pins) or (p_pin and p_pin in c_pins):
                p_track, uses_own = resolve_partner_track(p, p)
                p_item = {
                    "id": str(p.get("_id") or p.get("id")),
                    "name": p.get("businessName") or p.get("storeName") or p.get("name") or "Partner Store",
                    "storeName": p.get("businessName") or p.get("storeName") or p.get("name") or "Partner Store",
                    "address": str(p.get("address") if isinstance(p.get("address"), str) else (p.get("address") or {}).get("formatted") or c_name),
                    "phone": p.get("phone") or "",
                    "state": c_state,
                    "city": c_name,
                    "pincode": p_pin,
                    "servicePincodes": p_pins or ([p_pin] if p_pin else []),
                    "partnerTrack": p_track,
                    "usesOwnRiders": uses_own,
                    "rating": float(p.get("rating") or 5.0),
                    "status": p.get("status", "active"),
                    "enabled": p.get("enabled", True),
                }
                city_partners.append(p_item)
                all_matched_partners.append(p_item)

        city_riders = [
            {**r, "state": c_state, "city": r.get("city") or c_name}
            for r in all_riders_map.values()
            if _safe_str(r.get("city")).lower() == c_low or any(pin in c_pins for pin in r.get("pincodes", [])) or (_safe_str(r.get("pincode")) in c_pins)
        ]
        all_matched_riders.extend(city_riders)

        city_customers = [
            {
                "id": str(u.get("_id") or u.get("id")),
                "name": u.get("display_name") or u.get("name") or "Customer",
                "phone": _safe_str(u.get("phone")),
                "city": c_name,
                "state": c_state,
                "pincode": _safe_str(u.get("pincode")),
                "isVip": bool(u.get("isVip")),
            }
            for u in customers_raw
            if c_low in _safe_str(u.get("city")).lower()
            or any(p in _safe_str(u.get("pincode")) or p in _safe_str(u.get("address")) for p in c_pins)
        ]
        all_matched_customers.extend(city_customers)

        lb = _rank_leaderboards(
            partners_list=city_partners,
            riders_list=city_riders,
            customers_list=city_customers,
            realized_orders=realized_tuples,
            all_scoped_orders=[(o, rf) for (o, rf, _) in city_order_tuples],
        )

        # Build flat pincode hierarchy rows for this city
        for pin in sorted(c_pins):
            pd = pin_details_map.get(pin) or {}
            extra_area_names = [a.get("area") for a in city_areas if _safe_str(a.get("pincode")) == pin and a.get("area")]
            area_name = _safe_str(pd.get("areaName")) or (", ".join(extra_area_names) if extra_area_names else f"{c_name} ({pin})")
            pin_orders_t = [(o, rf, ymd) for (o, rf, ymd) in city_order_tuples if _extract_order_pin(o) == pin or pin in str(o.get("address") or "")]
            pin_realized_t = [(o, rf) for (o, rf, _) in pin_orders_t if rf.get("isRealizedRevenue")]
            pin_gmv = round(sum(float(rf.get("grandTotal") or 0.0) for _, rf in pin_realized_t), 2)
            pin_partners = [p for p in city_partners if pin == p.get("pincode") or pin in (p.get("servicePincodes") or [])]
            pin_riders = [r for r in city_riders if pin == r.get("pincode") or pin in (r.get("pincodes") or []) or (not r.get("pincode") and _safe_str(r.get("city")).lower() == c_low)]
            pin_customers = [cu for cu in city_customers if pin == cu.get("pincode")]
            pin_lb = _rank_leaderboards(
                partners_list=pin_partners,
                riders_list=pin_riders,
                customers_list=pin_customers,
                realized_orders=pin_realized_t,
                all_scoped_orders=[(o, rf) for (o, rf, _) in pin_orders_t],
            )
            pincode_hierarchy.append({
                "pincode": pin,
                "areaName": area_name,
                "district": pd.get("district") or c.get("district") or c_name,
                "cityId": cid,
                "city": c_name,
                "state": c_state,
                "tier": c_tier,
                "status": pd.get("status") or "Active",
                "baseFee": float(pd.get("baseFee") or c.get("baseDeliveryFee") or 20.0),
                "surgeMultiplier": float(pd.get("surgeMultiplier") or c.get("surgeMultiplier") or 1.0),
                "partnersCount": len(pin_partners),
                "ridersCount": len(pin_riders),
                "onlineRidersCount": len([r for r in pin_riders if r.get("liveState") == "Online"]),
                "customersCount": max(len(pin_customers), len(pin_lb["customers"])),
                "orders": len(pin_orders_t),
                "delivered": len([1 for o, _, _ in pin_orders_t if str(o.get("status") or "").lower() in ("delivered", "delivery_otp_verified")]),
                "gmv": pin_gmv,
                "topPartner": pin_lb["partners"][0] if pin_lb["partners"] else None,
                "topRider": pin_lb["riders"][0] if pin_lb["riders"] else None,
                "topCustomer": pin_lb["customers"][0] if pin_lb["customers"] else None,
            })

        city_obj = {
            "_id": cid,
            "id": cid,
            "city": c_name,
            "name": c_name,
            "state": c_state,
            "district": c.get("district") or c_name,
            "country": c.get("country") or "India",
            "tier": c_tier,
            "status": c_status,
            "deliveryRadiusKm": float(c.get("deliveryRadiusKm") or 15.0),
            "pickupRadius": f"{int(float(c.get('deliveryRadiusKm') or 15.0))} km",
            "baseDeliveryFee": float(c.get("baseDeliveryFee") or 20.0),
            "perKmFee": float(c.get("perKmFee") or 5.0),
            "freeDeliveryAbove": float(c.get("freeDeliveryAbove") or 199.0),
            "minOrderValue": float(c.get("minOrderValue") or 99.0),
            "surgeMultiplier": float(c.get("surgeMultiplier") or 1.0),
            "center": c.get("center") or {"lat": 27.8083, "lng": 78.6473},
            "pincodes": c_pins,
            "pincodeDetails": c.get("pincodeDetails") or [],
            "zones": c.get("zones") or [],
            "totalZones": len(c.get("zones") or []),
            "financials": {
                "grossRevenue": gross_rev,
                "netProfit": net_profit,
                "platformCommission": platform_comm,
                "platformFees": platform_fees,
                "partnerEarnings": partner_earn,
                "riderEarnings": rider_earn,
                "refundsAmount": refunds_amt,
                "refundCount": len(refund_tuples),
                "totalOrders": len(city_order_tuples),
                "deliveredOrders": len(delivered_tuples),
                "liveOrders": len(live_tuples),
                "cancelledOrders": len(cancelled_tuples),
                "aov": aov,
            },
            "totalCustomers": max(len(city_customers), len(lb["customers"])),
            "totalPartners": len(city_partners),
            "activePartners": len([p for p in city_partners if p.get("status") == "active" or p.get("enabled", True)]),
            "totalRiders": len(city_riders),
            "onlineRiders": len([r for r in city_riders if r.get("liveState") == "Online"]),
            "topPartners": lb["partners"][:5],
            "topRiders": lb["riders"][:5],
            "topCustomers": lb["customers"][:5],
            "partnerList": city_partners,
            "riderList": city_riders,
            "customerList": lb["customers"][:25],
            "recentOrders": [
                {
                    "id": str(o.get("_id") or o.get("id")),
                    "code": o.get("code") or str(o.get("_id") or "")[:8],
                    "customer": (o.get("customer") or {}).get("name") or o.get("customerName") or "Customer",
                    "partner": (o.get("partner") or {}).get("name") or o.get("partnerName") or "Partner Store",
                    "rider": (o.get("deliveryRider") or {}).get("name") or (o.get("rider") or {}).get("name") or ("Own Fleet" if rf.get("usesOwnRiders") else "Unassigned"),
                    "amount": float(rf.get("grandTotal") or 0.0),
                    "status": str(o.get("status") or "placed"),
                    "placedAt": o.get("createdAt") or o.get("created_at") or "",
                }
                for o, rf, _ in city_order_tuples[:12]
            ],
        }
        cities_out.append(city_obj)

        st_ent = state_agg.setdefault(
            c_state.lower(),
            {
                "id": c_state,
                "state": c_state,
                "code": "",
                "region": "India",
                "tier": c_tier,
                "status": "Live",
                "capital": c_name,
                "citiesCount": 0,
                "liveCities": 0,
                "pincodesCount": 0,
                "partners": 0,
                "riders": 0,
                "customers": 0,
                "orders": 0,
                "deliveredOrders": 0,
                "gmv": 0.0,
                "commission": 0.0,
                "partnerPayout": 0.0,
                "riderPayout": 0.0,
            },
        )
        st_ent["citiesCount"] += 1
        if c_status == "Live":
            st_ent["liveCities"] += 1
        st_ent["pincodesCount"] += len(c_pins)
        st_ent["partners"] += len(city_partners)
        st_ent["riders"] += len(city_riders)
        st_ent["customers"] += city_obj["totalCustomers"]
        st_ent["orders"] += len(city_order_tuples)
        st_ent["deliveredOrders"] += len(delivered_tuples)
        st_ent["gmv"] = round(st_ent["gmv"] + gross_rev, 2)
        st_ent["commission"] = round(st_ent["commission"] + platform_comm, 2)
        st_ent["partnerPayout"] = round(st_ent["partnerPayout"] + partner_earn, 2)
        st_ent["riderPayout"] = round(st_ent["riderPayout"] + rider_earn, 2)

    states_out = list(state_agg.values())
    if state_filter_low not in ("all", "all states", ""):
        states_out = [s for s in states_out if s["state"].lower() == state_filter_low]
    states_out.sort(key=lambda x: (x["gmv"], x["citiesCount"]), reverse=True)

    # Global leaderboards for matched scope
    global_lb = _rank_leaderboards(
        partners_list=all_matched_partners,
        riders_list=all_matched_riders,
        customers_list=all_matched_customers,
        realized_orders=all_matched_realized_pairs,
        all_scoped_orders=all_matched_order_pairs,
    )

    total_gmv = round(sum(c["financials"]["grossRevenue"] for c in cities_out), 2)
    total_comm = round(sum(c["financials"]["platformCommission"] for c in cities_out), 2)
    total_pins = sum(len(c["pincodes"]) for c in cities_out)
    total_partners = sum(c["totalPartners"] for c in cities_out)
    total_active_partners = sum(c["activePartners"] for c in cities_out)
    total_riders = sum(c["totalRiders"] for c in cities_out)
    total_online_riders = sum(c["onlineRiders"] for c in cities_out)
    total_orders = sum(c["financials"]["totalOrders"] for c in cities_out)
    total_delivered = sum(c["financials"]["deliveredOrders"] for c in cities_out)

    kpis = {
        "operating_states_cities": {
            "value": len(cities_out),
            "isCount": True,
            "statesCount": len(states_out),
            "liveCities": sum(1 for c in cities_out if c["status"] == "Live"),
        },
        "serviceable_pincodes": {
            "value": total_pins,
            "isCount": True,
            "activePincodes": len([p for p in pincode_hierarchy if p["status"] == "Active"]),
        },
        "city_gmv": {
            "value": total_gmv,
            "isCount": False,
            "orders": total_orders,
            "delivered": total_delivered,
        },
        "city_margin": {
            "value": total_comm,
            "isCount": False,
            "netProfit": round(sum(c["financials"]["netProfit"] for c in cities_out), 2),
        },
        "city_partners": {
            "value": total_partners,
            "isCount": True,
            "activePartners": total_active_partners,
        },
        "city_fleet": {
            "value": total_riders,
            "isCount": True,
            "onlineRiders": total_online_riders,
        },
    }

    city_comparison = sorted(
        [
            {
                "id": c["id"],
                "city": c["city"],
                "state": c["state"],
                "gmv": c["financials"]["grossRevenue"],
                "commission": c["financials"]["platformCommission"],
                "orders": c["financials"]["totalOrders"],
                "delivered": c["financials"]["deliveredOrders"],
                "pincodes": len(c["pincodes"]),
            }
            for c in cities_out
        ],
        key=lambda x: (x["gmv"], x["orders"]),
        reverse=True,
    )

    return {
        "filtersApplied": {
            "timeframe": timeframe,
            "dateFrom": start_ymd,
            "dateTo": end_ymd,
            "state": state,
            "tier": tier,
            "status": status_filter,
            "q": q,
        },
        "kpis": kpis,
        "states": states_out,
        "cities": cities_out,
        "pincodeHierarchy": pincode_hierarchy,
        "charts": {
            "cityComparison": city_comparison,
            "dailyTrend": sorted(daily_trend_map.values(), key=lambda d: str(d["date"])),
            "stateShare": [{"label": s["state"], "value": s["gmv"], "orders": s["orders"]} for s in states_out if s["gmv"] > 0]
            or [{"label": s["state"], "value": s["citiesCount"], "orders": s["orders"]} for s in states_out],
        },
        "leaderboards": {
            "partners": global_lb["partners"][:25],
            "riders": global_lb["riders"][:25],
            "customers": global_lb["customers"][:25],
        },
    }


async def lookup_pincode_hierarchy(pincode: str) -> Dict[str, Any]:
    clean_pin = str(pincode or "").strip()
    ds = await build_cities_command_dataset()
    exact = next((row for row in ds["pincodeHierarchy"] if row["pincode"] == clean_pin), None)
    if exact:
        return {"found": True, **exact}
    return {
        "found": False,
        "pincode": clean_pin,
        "message": f"Pincode {clean_pin} is not currently mapped to any QuickPress City or State.",
    }


async def get_city_deep_dashboard(
    city_id: str,
    *,
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
) -> Dict[str, Any]:
    ds = await build_cities_command_dataset(timeframe=timeframe, date_from=date_from, date_to=date_to)
    target = next(
        (
            c for c in ds["cities"]
            if c["id"] == city_id or c["city"].lower() == city_id.strip().lower() or c["name"].lower() == city_id.strip().lower()
        ),
        None,
    )
    if not target:
        raise LookupError(f"City {city_id} not found")

    pin_rows = [p for p in ds["pincodeHierarchy"] if p["cityId"] == target["id"]]
    # Recompute city-scoped daily trend & full leaderboards cleanly
    orders_raw = await database.find_sorted("customer_orders", {}, sort=[("createdAt", -1)])
    fin_raw = await database.find_many("order_financials")
    stl_raw = await database.find_many("order_settlements")
    fin_by_oid = {str(f.get("orderId") or f.get("_id")): f for f in (fin_raw or []) if (f.get("orderId") or f.get("_id"))}
    stl_by_oid = {str(s.get("orderId")): s for s in (stl_raw or []) if s.get("orderId")}

    start_ymd, end_ymd = resolve_date_bounds(FinanceV2Filters(timeframe=timeframe, date_from=date_from, date_to=date_to))
    daily_map: Dict[str, Dict[str, Any]] = {}
    city_realized_pairs: List[Tuple[Dict[str, Any], Dict[str, Any]]] = []
    city_all_pairs: List[Tuple[Dict[str, Any], Dict[str, Any]]] = []
    c_pins = target["pincodes"]

    for o in (orders_raw or []):
        if _safe_str((o.get("customer") or {}).get("name") or o.get("customerName")) == "Test Customer":
            continue
        if _safe_str(o.get("code") or o.get("_id")) == "QP-8BD3":
            continue
        if not _match_order_to_city(o, target["city"], c_pins):
            continue
        ymd = to_ist_date_str(o.get("createdAt") or o.get("created_at") or o.get("placedAt"))
        if not date_in_range(ymd, start_ymd, end_ymd):
            continue
        oid = str(o.get("_id") or o.get("id") or "")
        rf = _compute_real_order_financials(o, fin_doc=fin_by_oid.get(oid), settlement_doc=stl_by_oid.get(oid))
        city_all_pairs.append((o, rf))
        if rf.get("isRealizedRevenue"):
            city_realized_pairs.append((o, rf))
        dk = ymd or "Unknown"
        ent = daily_map.setdefault(dk, {"date": dk, "sales": 0.0, "commission": 0.0, "orders": 0, "delivered": 0})
        ent["orders"] += 1
        if str(o.get("status") or "").lower() in ("delivered", "delivery_otp_verified"):
            ent["delivered"] += 1
        if rf.get("isRealizedRevenue"):
            ent["sales"] = round(ent["sales"] + float(rf.get("grandTotal") or 0.0), 2)
            ent["commission"] = round(ent["commission"] + float(rf.get("platformCommission") or 0.0), 2)

    lb = _rank_leaderboards(
        partners_list=target["partnerList"],
        riders_list=target["riderList"],
        customers_list=target["customerList"],
        realized_orders=city_realized_pairs,
        all_scoped_orders=city_all_pairs,
    )

    return {
        "city": target,
        "pincodes": pin_rows,
        "charts": {
            "dailyTrend": sorted(daily_map.values(), key=lambda x: str(x["date"])),
            "pincodeComparison": sorted(
                [{"pincode": p["pincode"], "areaName": p["areaName"], "gmv": p["gmv"], "orders": p["orders"], "stores": p["partnersCount"], "riders": p["ridersCount"]} for p in pin_rows],
                key=lambda x: (x["gmv"], x["orders"]),
                reverse=True,
            ),
        },
        "leaderboards": lb,
    }


async def get_cities_kpi_drilldown(
    kpi_key: str,
    *,
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    state: str = "all",
    tier: str = "all",
    status_filter: str = "all",
    search: str = "",
    limit: int = 300,
) -> Dict[str, Any]:
    key = kpi_key.strip().lower()
    if key not in CITIES_KPI_META:
        key = "city_gmv"
    meta = CITIES_KPI_META[key]
    ds = await build_cities_command_dataset(
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        state=state,
        tier=tier,
        status_filter=status_filter,
        q="",
    )
    kpi_info = ds["kpis"][key]
    cities = ds["cities"]
    states = ds["states"]
    pins = ds["pincodeHierarchy"]

    components: List[Dict[str, Any]] = []
    columns: List[Dict[str, str]] = []
    rows: List[Dict[str, Any]] = []

    if key == "operating_states_cities":
        components = [
            {"label": "Registered States", "amount": len(states), "isCount": True, "tone": "neutral"},
            {"label": "Operating Cities", "amount": len(cities), "isCount": True, "tone": "positive"},
            {"label": "Live Hubs", "amount": kpi_info["liveCities"], "isCount": True, "tone": "positive"},
        ]
        columns = [
            {"key": "city", "label": "City Hub"},
            {"key": "state", "label": "Parent State"},
            {"key": "tier", "label": "Tier"},
            {"key": "pincodesCount", "label": "Pincodes"},
            {"key": "partnersCount", "label": "Stores"},
            {"key": "ridersCount", "label": "Captains"},
            {"key": "status", "label": "Status"},
            {"key": "amount", "label": "City GMV"},
        ]
        for c in cities:
            rows.append({
                "id": c["id"],
                "cityId": c["id"],
                "city": c["city"],
                "state": c["state"],
                "tier": c["tier"],
                "pincodesCount": len(c["pincodes"]),
                "partnersCount": c["totalPartners"],
                "ridersCount": c["totalRiders"],
                "status": c["status"],
                "amount": c["financials"]["grossRevenue"],
            })
    elif key == "serviceable_pincodes":
        components = [
            {"label": "Total Pincodes", "amount": len(pins), "isCount": True, "tone": "neutral"},
            {"label": "Active Zones", "amount": kpi_info["activePincodes"], "isCount": True, "tone": "positive"},
            {"label": "Total States", "amount": len(states), "isCount": True, "tone": "neutral"},
        ]
        columns = [
            {"key": "pincode", "label": "Postal Code"},
            {"key": "areaName", "label": "Sectors / Localities"},
            {"key": "city", "label": "City"},
            {"key": "state", "label": "State"},
            {"key": "partnersCount", "label": "Stores"},
            {"key": "ridersCount", "label": "Fleet"},
            {"key": "orders", "label": "Orders"},
            {"key": "amount", "label": "GMV"},
        ]
        for p in pins:
            rows.append({**p, "id": f"{p['cityId']}-{p['pincode']}", "amount": p["gmv"]})
    elif key in ("city_gmv", "city_margin"):
        components = [
            {"label": "Reconciled GMV", "amount": ds["kpis"]["city_gmv"]["value"], "tone": "positive"},
            {"label": "Platform Comm.", "amount": ds["kpis"]["city_margin"]["value"], "tone": "positive"},
            {"label": "Total Orders", "amount": ds["kpis"]["city_gmv"]["orders"], "isCount": True, "tone": "neutral"},
            {"label": "Delivered", "amount": ds["kpis"]["city_gmv"]["delivered"], "isCount": True, "tone": "positive"},
        ]
        columns = [
            {"key": "city", "label": "City Hub"},
            {"key": "state", "label": "State"},
            {"key": "orders", "label": "Orders"},
            {"key": "delivered", "label": "Delivered"},
            {"key": "commission", "label": "Commission"},
            {"key": "partnerEarnings", "label": "Partner Share"},
            {"key": "amount", "label": "City GMV" if key == "city_gmv" else "Net Commission"},
        ]
        for c in cities:
            fin = c["financials"]
            rows.append({
                "id": c["id"],
                "cityId": c["id"],
                "city": c["city"],
                "state": c["state"],
                "orders": fin["totalOrders"],
                "delivered": fin["deliveredOrders"],
                "commission": f"₹{round(fin['platformCommission']):,}",
                "partnerEarnings": f"₹{round(fin['partnerEarnings']):,}",
                "amount": fin["grossRevenue"] if key == "city_gmv" else fin["platformCommission"],
            })
    elif key == "city_partners":
        components = [
            {"label": "Total Stores", "amount": kpi_info["value"], "isCount": True, "tone": "neutral"},
            {"label": "Active Hubs", "amount": kpi_info["activePartners"], "isCount": True, "tone": "positive"},
        ]
        columns = [
            {"key": "rank", "label": "#"},
            {"key": "name", "label": "Partner Store"},
            {"key": "city", "label": "City"},
            {"key": "state", "label": "State"},
            {"key": "pincode", "label": "Primary PIN"},
            {"key": "partnerTrack", "label": "Track"},
            {"key": "orders", "label": "Orders"},
            {"key": "amount", "label": "Reconciled GMV"},
        ]
        for p in ds["leaderboards"]["partners"]:
            rows.append({"id": p["id"], "entityType": "partner", "entityId": p["id"], **p, "amount": p["gmv"]})
    elif key == "city_fleet":
        components = [
            {"label": "Stationed Captains", "amount": kpi_info["value"], "isCount": True, "tone": "neutral"},
            {"label": "Online Now", "amount": kpi_info["onlineRiders"], "isCount": True, "tone": "positive"},
        ]
        columns = [
            {"key": "rank", "label": "#"},
            {"key": "name", "label": "Captain"},
            {"key": "city", "label": "City"},
            {"key": "state", "label": "State"},
            {"key": "pincode", "label": "Primary PIN"},
            {"key": "liveState", "label": "Duty"},
            {"key": "deliveries", "label": "Trips"},
            {"key": "amount", "label": "Earnings"},
        ]
        for r in ds["leaderboards"]["riders"]:
            rows.append({"id": r["id"], "entityType": "rider", "entityId": r["id"], **r, "amount": r["earnings"]})

    q = search.strip().lower()
    if q:
        rows = [r for r in rows if q in " ".join(str(v or "") for v in r.values()).lower()]

    city_breakdown = [
        {
            "city": c["city"],
            "count": c["financials"]["totalOrders"] if key != "serviceable_pincodes" else len(c["pincodes"]),
            "amount": c["financials"]["grossRevenue"] if not meta.get("isCount") else (c["totalPartners"] if key == "city_partners" else c["totalRiders"] if key == "city_fleet" else len(c["pincodes"])),
        }
        for c in cities
    ]
    day_breakdown = [
        {
            "date": d["date"],
            "count": d["orders"],
            "amount": d["commission"] if key == "city_margin" else d["sales"],
        }
        for d in reversed(ds["charts"]["dailyTrend"])
    ]

    return {
        "ok": True,
        "kpiKey": key,
        "title": meta["title"],
        "headlineValue": kpi_info["value"],
        "isCountHeadline": bool(meta.get("isCount")),
        "formulaText": meta["formula"],
        "components": components,
        "dayBreakdown": day_breakdown,
        "cityBreakdown": sorted(city_breakdown, key=lambda x: float(x["amount"] or 0.0), reverse=True),
        "columns": columns,
        "rows": rows[: max(1, min(limit, 500))],
        "totalRows": len(rows),
    }


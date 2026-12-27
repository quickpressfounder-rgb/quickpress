"""QuickPress Enterprise CRM & Geo-Intelligence Router.

Upgraded to single-source-of-truth across Customer, Partner, Captain, Finance, and Auth:
- Unified filtering (State/City/Pincode, Timeframe/Dates, Entity, Status, Partner Track, Cohort)
- 8 Tappable CRM KPI endpoints (/api/admin/crm/kpi/{kpi_key})
- Live Geo Operations Pulse backed by `build_finance_v2_dataset` + verified GPS pins
- Full-Page 360° Dossier with real Tickets, Reviews, Sessions, Loyalty, Wallets, DPDP
- "Edit Anywhere -> Sync Everywhere" mutations via `crm_sync_service`
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from pydantic import BaseModel

from app.core.deps import current_user, require_roles
from app.core.identifiers import format_captain_id
from app.db.admin_repositories import (
    admin_customer_repository,
    admin_partner_repository,
    admin_rider_repository,
    area_repository,
    city_repository,
)
from app.db.client import database
from app.models.user import Role, User
from app.services.crm_analytics_service import (
    build_crm_command_dataset,
    get_crm_kpi_drilldown,
)
from app.services.crm_sync_service import (
    anonymize_dpdp_entity,
    invalidate_crm_and_admin_caches,
    resolve_entity_records,
    revoke_entity_sessions,
    sync_customer_profile,
    sync_entity_status,
    sync_kyc_review,
    sync_loyalty_adjustment,
    sync_partner_profile,
    sync_rider_profile,
    sync_wallet_adjustment,
)
from app.services.finance_v2_overview import (
    FinanceV2Filters,
    date_in_range,
    normalize_payment_mode,
    resolve_date_bounds,
    resolve_partner_track,
    to_ist_date_str,
)
from app.services.order_finance_guards import is_order_cancelled_or_refunded, is_order_payment_received

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/admin/crm",
    tags=["admin-crm"],
    dependencies=[Depends(require_roles(Role.admin))],
)


def _safe_str(val: Any) -> str:
    return "" if val is None else str(val).strip()


def _clean_param(val: Any) -> Optional[str]:
    if isinstance(val, str):
        s = val.strip()
        return s if s else None
    return None


def _matches_geo(
    item_state: str,
    item_city: str,
    item_pin: str,
    filter_state: Any = None,
    filter_city: Any = None,
    filter_pin: Any = None,
) -> bool:
    fs = _clean_param(filter_state)
    fc = _clean_param(filter_city)
    fp = _clean_param(filter_pin)
    if fs and fs.lower() != "all" and fs.lower() not in item_state.lower():
        return False
    if fc and fc.lower() != "all" and fc.lower() not in item_city.lower():
        return False
    if fp and fp.lower() != "all" and fp not in item_pin:
        return False
    return True


def _actor_name(user: User) -> str:
    return str(getattr(user, "display_name", None) or getattr(user, "name", None) or getattr(user, "email", None) or "Admin Staff")


@router.get("/locations")
async def get_crm_locations(
    refresh: bool = Query(False),
    user: User = Depends(current_user),
):
    """Return available states, cities, and pincodes for cascading dropdowns."""
    from app.core.redis_cache import hybrid_cache

    cache_key = "crm:locations"
    if not refresh:
        cached = await hybrid_cache.get(cache_key)
        if cached is not None:
            return cached

    try:
        cities_intel = await city_repository.get_intelligence()
    except Exception:
        cities_intel = []

    areas = await area_repository.list()
    states_set = set()
    cities_map: Dict[str, Dict[str, Any]] = {}

    for c in cities_intel or []:
        c_name = c.get("city") or c.get("name") or ""
        s_name = c.get("state") or "Uttar Pradesh"
        states_set.add(s_name)
        if c_name:
            entry = cities_map.setdefault(
                c_name, {"city": c_name, "state": s_name, "pincodes": []}
            )
            pins = {str(p) for p in entry["pincodes"]}
            for p in c.get("pincodes") or []:
                pins.add(str(p))
            entry["pincodes"] = sorted(pins)

    for a in areas or []:
        c_name = a.get("city") or ""
        p_code = str(a.get("pincode") or "").strip()
        if c_name and p_code:
            if c_name in cities_map:
                if p_code not in cities_map[c_name]["pincodes"]:
                    cities_map[c_name]["pincodes"].append(p_code)
            else:
                cities_map[c_name] = {
                    "city": c_name,
                    "state": a.get("state") or "Uttar Pradesh",
                    "pincodes": [p_code],
                }
                states_set.add(cities_map[c_name]["state"])

    if "Kasganj" not in cities_map:
        cities_map["Kasganj"] = {
            "city": "Kasganj",
            "state": "Uttar Pradesh",
            "pincodes": ["207123", "207124", "207125"],
        }
        states_set.add("Uttar Pradesh")

    res_loc = {
        "states": sorted(states_set),
        "cities": sorted(cities_map.values(), key=lambda x: x["city"]),
    }
    await hybrid_cache.set(cache_key, res_loc, ttl_seconds=600)
    return res_loc


@router.get("/search")
async def search_crm_entities(
    q: Optional[str] = Query(None),
    entity_type: str = Query("all"),
    state: Optional[str] = Query(None),
    city: Optional[str] = Query(None),
    pincode: Optional[str] = Query(None),
    status_filter: str = Query("all", alias="status"),
    partner_track: str = Query("all"),
    cohort: str = Query("all"),
    timeframe: str = Query("all"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    limit: int = Query(100, le=300),
    refresh: bool = Query(False),
    user: User = Depends(current_user),
):
    """Universal multi-entity search across Customers, Riders, and Partners."""
    q_val = _clean_param(q) or ""
    query_str = q_val.lower()
    entity_val = (_clean_param(entity_type) or "all").lower()
    state_val = _clean_param(state)
    city_val = _clean_param(city)
    pin_val = _clean_param(pincode)
    st_low = (status_filter or "all").strip().lower()
    pt_low = (partner_track or "all").strip().lower()
    cohort_low = (cohort or "all").strip().lower()

    start_ymd, end_ymd = resolve_date_bounds(
        FinanceV2Filters(timeframe=timeframe, date_from=date_from, date_to=date_to)
    )

    results: List[Dict[str, Any]] = []

    if entity_val in ("all", "customer"):
        cust_res = await admin_customer_repository.list(1, 500)
        for c in cust_res.get("items") or []:
            c_name = _safe_str(c.get("name") or "QuickPress Customer")
            if c_name == "Test Customer":
                continue
            c_id = str(c.get("id") or "")
            c_phone = _safe_str(c.get("phone"))
            c_email = _safe_str(c.get("email"))
            c_city = _safe_str(c.get("city") or "Kasganj")
            c_state = _safe_str(c.get("state") or "Uttar Pradesh")
            c_pin = _safe_str(c.get("pincode") or "")
            joined_ymd = to_ist_date_str(c.get("registrationDate") or c.get("registrationTimestamp"))

            if (start_ymd or end_ymd) and not date_in_range(joined_ymd, start_ymd, end_ymd):
                continue
            if not _matches_geo(c_state, c_city, c_pin, state_val, city_val, pin_val):
                continue
            c_status = str(c.get("status") or "Active").capitalize()
            if st_low != "all" and c_status.lower() != st_low:
                continue
            if query_str and not any(
                query_str in fld.lower() for fld in (c_name, c_phone, c_email, c_id, c_city, c_pin)
            ):
                continue

            spend = float(c.get("spend") or c.get("spendRaw") or 0.0)
            orders_count = int(c.get("orders") or 0)
            status_color = "rose" if c_status.lower() in ("blocked", "suspended", "erased") else ("emerald" if orders_count > 0 else "zinc")

            row_item = {
                "id": c_id,
                "entityType": "customer",
                "name": c_name,
                "phone": c_phone or "—",
                "email": c_email or "—",
                "city": c_city,
                "state": c_state,
                "pincode": c_pin or "—",
                "status": c_status,
                "statusColor": status_color,
                "primaryMetric": {"label": "Orders Placed", "value": f"{orders_count} orders"},
                "secondaryMetric": {"label": "Lifetime Spend", "value": f"₹{spend:,.0f}"},
                "ordersCount": orders_count,
                "spend": spend,
                "avatar": c_name[:2].upper() if c_name else "CU",
                "joinedAt": str(c.get("registrationDate") or "")[:10],
                "lastActive": str(c.get("lastActive") or "")[:10],
                "tags": c.get("tags") or ["Customer", c_city],
            }
            if _matches_cohort(row_item, cohort_low):
                results.append(row_item)

    if entity_val in ("all", "rider"):
        rider_res = await admin_rider_repository.list(1, 500)
        for r in rider_res.get("items") or []:
            r_id = str(r.get("id") or r.get("code") or r.get("rawId") or "")
            r_name = _safe_str(r.get("name") or "Captain Partner")
            r_phone = _safe_str(r.get("phone"))
            r_email = _safe_str(r.get("email") if r.get("email") != "—" else "")
            r_city = _safe_str(r.get("city") or "Kasganj")
            r_state = _safe_str(r.get("state") or "Uttar Pradesh")
            r_pin = _safe_str(r.get("pincode") or "")
            r_veh = _safe_str(r.get("plate") or r.get("vehicle") or "")
            joined_ymd = to_ist_date_str(r.get("joinedOn") or r.get("registrationTimestamp"))

            if (start_ymd or end_ymd) and not date_in_range(joined_ymd, start_ymd, end_ymd):
                continue
            if not _matches_geo(r_state, r_city, r_pin, state_val, city_val, pin_val):
                continue

            r_acc_st = _safe_str(r.get("status") or "active").lower()
            r_kyc_st = _safe_str(r.get("kyc") or "verified").lower()
            if st_low != "all":
                if st_low == "pending_kyc" and r_kyc_st not in ("pending", "submitted", "rejected"):
                    continue
                elif st_low != "pending_kyc" and r_acc_st != st_low:
                    continue

            if query_str and not any(
                query_str in fld.lower() for fld in (r_name, r_phone, r_email, r_id, r_city, r_pin, r_veh)
            ):
                continue

            live_state = r.get("live") or r.get("liveState") or ("Online" if r.get("isOnline") else "Offline")
            status_color = "rose" if r_acc_st in ("blocked", "suspended") else ("emerald" if live_state == "Online" else ("amber" if "Delivery" in str(live_state) else "zinc"))
            completed = int(r.get("trips") or r.get("completedOrders") or 0)
            rating = float(r.get("rating") or 5.0)
            cod_cash = float(r.get("codCashRaw") or 0.0)

            row_item = {
                "id": r_id,
                "rawId": str(r.get("rawId") or r_id),
                "entityType": "rider",
                "name": r_name,
                "phone": r_phone or "—",
                "email": r_email or "—",
                "city": r_city,
                "state": r_state,
                "pincode": r_pin or "—",
                "status": live_state if r_acc_st == "active" else r_acc_st.title(),
                "accountStatus": r_acc_st,
                "kycStatus": r_kyc_st,
                "statusColor": status_color,
                "primaryMetric": {"label": "Deliveries", "value": f"{completed} orders"},
                "secondaryMetric": {"label": "Rating / COD", "value": f"{rating:.1f}★ · ₹{cod_cash:,.0f} cash"},
                "ordersCount": completed,
                "spend": cod_cash,
                "avatar": r_name[:2].upper() if r_name else "CP",
                "joinedAt": str(r.get("joinedOn") or "")[:10],
                "lastActive": str(r.get("lastActive") or "")[:10],
                "tags": r.get("tags") or [r.get("vehicle") or "Motorbike", f"{rating:.1f}★ Pilot"],
            }
            if _matches_cohort(row_item, cohort_low):
                results.append(row_item)

    if entity_val in ("all", "partner"):
        partner_res = await admin_partner_repository.list(1, 500)
        for p in partner_res.get("items") or []:
            p_id = str(p.get("id") or p.get("code") or p.get("rawId") or "")
            p_name = _safe_str(p.get("name") or p.get("businessName") or p.get("storeName") or "Partner Hub")
            p_owner = _safe_str(p.get("ownerName") or p.get("owner") or "")
            p_phone = _safe_str(p.get("phone"))
            p_email = _safe_str(p.get("email"))
            p_city = _safe_str(p.get("city") or "Kasganj")
            p_state = _safe_str(p.get("state") or "Uttar Pradesh")
            p_pin = _safe_str(p.get("pincode") or "")
            p_gstin = _safe_str(p.get("gstin") or "")
            joined_ymd = to_ist_date_str(p.get("joined") or p.get("createdAt"))

            if (start_ymd or end_ymd) and not date_in_range(joined_ymd, start_ymd, end_ymd):
                continue
            if not _matches_geo(p_state, p_city, p_pin, state_val, city_val, pin_val):
                continue

            p_track, uses_own = resolve_partner_track(p, p)
            if pt_low != "all":
                if pt_low == "own_fleet" and not uses_own:
                    continue
                elif pt_low != "own_fleet" and p_track != pt_low:
                    continue

            st_raw = str(p.get("status") or "active").lower()
            if st_low != "all":
                if st_low == "pending_kyc" and st_raw not in ("pending", "rejected") and bool(p.get("isVerified")):
                    continue
                elif st_low != "pending_kyc" and st_raw != st_low:
                    continue

            if query_str and not any(
                query_str in fld.lower() for fld in (p_name, p_owner, p_phone, p_email, p_id, p_city, p_pin, p_gstin)
            ):
                continue

            gmv = float(p.get("totalRevenue") or p.get("revenue") or p.get("gmv") or 0.0)
            p_orders = int(p.get("totalOrders") or p.get("orders") or 0)
            is_active = st_raw in ("active", "approved", "online")
            status_val = "Active Hub" if is_active else st_raw.title()
            status_color = "emerald" if is_active else ("rose" if st_raw in ("blocked", "suspended") else "zinc")

            row_item = {
                "id": p_id,
                "entityType": "partner",
                "name": p_name,
                "phone": p_phone or "—",
                "email": p_email or "—",
                "city": p_city,
                "state": p_state,
                "pincode": p_pin or "—",
                "status": status_val,
                "accountStatus": st_raw,
                "kycStatus": "verified" if p.get("isVerified") else "pending",
                "partnerTrack": p_track,
                "usesOwnRiders": uses_own,
                "statusColor": status_color,
                "primaryMetric": {"label": "Orders Fulfilled", "value": f"{p_orders} orders"},
                "secondaryMetric": {"label": "Total GMV", "value": f"₹{gmv:,.0f}"},
                "ordersCount": p_orders,
                "spend": gmv,
                "avatar": p_name[:2].upper() if p_name else "PR",
                "joinedAt": str(p.get("joined") or p.get("createdAt") or "")[:10],
                "lastActive": str(p.get("lastActive") or p.get("lastOrderAt") or "")[:10],
                "tags": p.get("tags") or ([p_city, "Own Fleet"] if uses_own else [p.get("category") or "Laundry Store", p_city]),
            }
            if _matches_cohort(row_item, cohort_low):
                results.append(row_item)

    return {
        "items": results[: max(1, min(limit, 300))],
        "total": len(results),
        "query": query_str,
    }


def _matches_cohort(item: Dict[str, Any], cohort: str) -> bool:
    if not cohort or cohort == "all":
        return True
    tags = [str(t).lower() for t in (item.get("tags") or [])]
    orders = int(item.get("ordersCount") or 0)
    spend = float(item.get("spend") or 0.0)
    st = str(item.get("status") or "").lower()
    acc_st = str(item.get("accountStatus") or st).lower()
    kyc_st = str(item.get("kycStatus") or "").lower()

    if cohort == "champions":
        return any("vip" in t for t in tags) or spend >= 2000
    if cohort == "loyal":
        return orders >= 3
    if cohort == "zero_orders":
        return orders == 0
    if cohort == "churn_risk":
        return any("churn" in t for t in tags) or (item.get("entityType") == "customer" and orders == 0)
    if cohort == "pending_kyc":
        return kyc_st in ("pending", "submitted", "rejected") or acc_st == "pending"
    if cohort == "suspended":
        return acc_st in ("blocked", "suspended", "erased")
    if cohort == "own_fleet":
        return bool(item.get("usesOwnRiders"))
    if cohort == "collab":
        return str(item.get("partnerTrack") or "") in ("regional_chain", "franchise_collab")
    return True


@router.get("/geo-pulse")
async def get_crm_geo_pulse(
    state: Optional[str] = Query(None),
    city: Optional[str] = Query(None),
    pincode: Optional[str] = Query(None),
    timeframe: str = Query("all"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    status_filter: str = Query("all", alias="status"),
    partner_track: str = Query("all"),
    payment_mode: str = Query("all"),
    user: User = Depends(current_user),
):
    """Return live reconciled CRM command KPIs, fleet telemetry, GPS pins, and pincode analytics."""
    return await build_crm_command_dataset(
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


@router.get("/kpi/{kpi_key}")
async def get_crm_kpi_detail(
    kpi_key: str,
    timeframe: str = Query("all"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    state: Optional[str] = Query(None),
    city: Optional[str] = Query(None),
    pincode: Optional[str] = Query(None),
    status_filter: str = Query("all", alias="status"),
    partner_track: str = Query("all"),
    payment_mode: str = Query("all"),
    search: str = Query(""),
    limit: int = Query(300, le=500),
    user: User = Depends(current_user),
):
    """Dedicated full-page CRM KPI breakdown endpoint."""
    return await get_crm_kpi_drilldown(
        kpi_key,
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        state=state,
        city=city,
        pincode=pincode,
        status_filter=status_filter,
        partner_track=partner_track,
        payment_mode=payment_mode,
        search=search,
        limit=limit,
    )


@router.get("/leaderboard")
async def get_crm_leaderboard(
    state: Optional[str] = Query(None),
    city: Optional[str] = Query(None),
    pincode: Optional[str] = Query(None),
    timeframe: str = Query("all"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    partner_track: str = Query("all"),
    payment_mode: str = Query("all"),
    user: User = Depends(current_user),
):
    """Return top Partners, Riders, and Customers using real reconciled orders only."""
    start_ymd, end_ymd = resolve_date_bounds(
        FinanceV2Filters(timeframe=timeframe, date_from=date_from, date_to=date_to)
    )
    orders, partners, riders, users, fin_docs, stl_docs = await asyncio.gather(
        database.find_many("customer_orders", {}),
        database.find_many("partner_profiles", {}),
        database.find_many("rider_profiles", {}),
        database.find_many("users", {}),
        database.find_many("order_financials", {}),
        database.find_many("order_settlements", {}),
    )
    fin_by = {str(f.get("orderId") or f.get("_id")): f for f in (fin_docs or []) if f.get("orderId") or f.get("_id")}
    stl_by = {str(s.get("orderId")): s for s in (stl_docs or []) if s.get("orderId")}

    partner_stats: Dict[str, Dict[str, Any]] = {}
    for p in partners or []:
        p_id = str(p.get("_id") or p.get("id") or p.get("partnerId") or "")
        p_city = _safe_str(p.get("city") or "Kasganj")
        p_state = _safe_str(p.get("state") or "Uttar Pradesh")
        p_pin = _safe_str(p.get("pincode") or "")
        if not _matches_geo(p_state, p_city, p_pin, state, city, pincode):
            continue
        track, uses_own = resolve_partner_track(p, p)
        if partner_track != "all":
            if partner_track == "own_fleet" and not uses_own:
                continue
            elif partner_track != "own_fleet" and track != partner_track:
                continue
        partner_stats[p_id] = {
            "id": p_id,
            "name": p.get("businessName") or p.get("storeName") or p.get("name") or "Partner Hub",
            "city": p_city,
            "pincode": p_pin or "—",
            "rating": float(p.get("rating") or 5.0),
            "gmv": 0.0,
            "orders": 0,
            "cancelled": 0,
            "cancellationRate": 0.0,
        }

    rider_stats: Dict[str, Dict[str, Any]] = {}
    for r in riders or []:
        r_id = str(r.get("_id") or r.get("id") or r.get("riderId") or "")
        r_city = _safe_str(r.get("city") or "Kasganj")
        r_state = _safe_str(r.get("state") or "Uttar Pradesh")
        r_pin = _safe_str(r.get("pincode") or r.get("zonePincode") or "")
        if not _matches_geo(r_state, r_city, r_pin, state, city, pincode):
            continue
        rider_stats[r_id] = {
            "id": r_id,
            "name": r.get("fullName") or r.get("name") or "Captain Pilot",
            "city": r_city,
            "pincode": r_pin or "—",
            "rating": float(r.get("rating") or 5.0),
            "deliveries": 0,
            "earnings": 0.0,
            "onTimeRate": float(r.get("onTimeRate") or 100.0),
        }

    customer_stats: Dict[str, Dict[str, Any]] = {}
    for u in users or []:
        if _safe_str(u.get("role") or "customer").lower() != "customer":
            continue
        if _safe_str(u.get("display_name") or u.get("name")) == "Test Customer":
            continue
        u_id = str(u.get("_id") or u.get("id"))
        u_city = _safe_str(u.get("city") or "Kasganj")
        u_state = _safe_str(u.get("state") or "Uttar Pradesh")
        u_pin = _safe_str(u.get("pincode") or "")
        if not _matches_geo(u_state, u_city, u_pin, state, city, pincode):
            continue
        customer_stats[u_id] = {
            "id": u_id,
            "name": u.get("display_name") or u.get("name") or "Customer",
            "city": u_city,
            "pincode": u_pin or "—",
            "spend": 0.0,
            "orders": 0,
            "membership": "VIP" if u.get("isVip") else "Standard",
            "loyaltyPoints": int(u.get("loyaltyPoints") or 0),
        }

    for o in orders or []:
        if _safe_str((o.get("customer") or {}).get("name") or o.get("customerName")) == "Test Customer":
            continue
        ymd = to_ist_date_str(o.get("createdAt") or o.get("placedAt"))
        if not date_in_range(ymd, start_ymd, end_ymd):
            continue
        pm = normalize_payment_mode(o.get("paymentMode") or (o.get("payment") or {}).get("mode") or "cod")
        if payment_mode != "all" and pm != payment_mode:
            continue
        oid = str(o.get("_id") or o.get("id") or "")
        fin_doc = fin_by.get(oid)
        stl_doc = stl_by.get(oid)
        st = str(o.get("status") or "").lower()
        p_id = str(o.get("partnerId") or (o.get("partner") or {}).get("id") or "")
        r_id = str(o.get("riderId") or (o.get("rider") or {}).get("id") or "")
        u_id = str(o.get("userId") or o.get("user_id") or (o.get("customer") or {}).get("id") or "")

        is_canc = is_order_cancelled_or_refunded(o, fin_doc=fin_doc, stl_doc=stl_doc)
        is_paid = is_order_payment_received(o, fin_doc=fin_doc, stl_doc=stl_doc)
        amt = float((o.get("financialSnapshot") or {}).get("grandTotal") or (o.get("totals") or {}).get("grandTotal") or 0.0)
        rider_pay = float((stl_doc or {}).get("riderPayout") or (o.get("financialSnapshot") or {}).get("riderAmount") or o.get("riderEarnings") or 0.0)

        if p_id in partner_stats:
            if is_canc:
                partner_stats[p_id]["cancelled"] += 1
            elif is_paid:
                partner_stats[p_id]["gmv"] = round(partner_stats[p_id]["gmv"] + amt, 2)
                partner_stats[p_id]["orders"] += 1
        if r_id in rider_stats and st in ("delivered", "completed") and not is_canc:
            rider_stats[r_id]["deliveries"] += 1
            rider_stats[r_id]["earnings"] = round(rider_stats[r_id]["earnings"] + rider_pay, 2)
        if u_id in customer_stats and is_paid and not is_canc:
            customer_stats[u_id]["spend"] = round(customer_stats[u_id]["spend"] + amt, 2)
            customer_stats[u_id]["orders"] += 1

    for p in partner_stats.values():
        tot_p = p["orders"] + p["cancelled"]
        p["cancellationRate"] = round((p["cancelled"] / tot_p) * 100, 1) if tot_p > 0 else 0.0

    top_partners = sorted(partner_stats.values(), key=lambda x: (x["gmv"], x["orders"]), reverse=True)[:15]
    top_riders = sorted(rider_stats.values(), key=lambda x: (x["deliveries"], x["earnings"]), reverse=True)[:15]
    top_customers = sorted(customer_stats.values(), key=lambda x: (x["spend"], x["orders"]), reverse=True)[:15]
    for arr in (top_partners, top_riders, top_customers):
        for idx, item in enumerate(arr, start=1):
            item["rank"] = idx

    return {
        "partners": top_partners,
        "riders": top_riders,
        "customers": top_customers,
        "timeframe": timeframe,
        "filters": {"state": state or "All", "city": city or "All", "pincode": pincode or "All"},
    }


@router.get("/profile/{entity_type}/{entity_id}")
async def get_crm_deep_profile(
    entity_type: str,
    entity_id: str,
    user: User = Depends(current_user),
):
    """Return complete zero-mock 360-degree dossier with real sessions, reviews, tickets, wallets & DPDP."""
    e_type = entity_type.lower().strip()
    cid, primary_raw, linked_uids = await resolve_entity_records(e_type, entity_id)
    id_set = list({cid, entity_id, *linked_uids})

    try:
        if e_type == "customer":
            data = await admin_customer_repository.get_customer_360(cid)
            profile_dict = {**data.get("profile", {}), **data}
        elif e_type == "rider":
            data = await admin_rider_repository.get_rider_360(cid)
            p_sub = data.get("profile") or {}
            pers = data.get("personal") or {}
            payouts = data.get("payouts") or {}
            kyc_obj = data.get("kyc") or {}
            veh = data.get("vehicle") or {}
            wlt = data.get("wallet") or {}
            ovw = data.get("overview") or {}
            c_id = p_sub.get("code") or p_sub.get("id") or format_captain_id(cid)
            profile_dict = {
                **p_sub,
                **data,
                "id": c_id,
                "rawId": cid,
                "name": pers.get("fullName") or p_sub.get("fullName") or p_sub.get("name") or "Captain Partner",
                "fullName": pers.get("fullName") or p_sub.get("fullName") or p_sub.get("name") or "Captain Partner",
                "phone": pers.get("phone") or p_sub.get("phone") or "—",
                "email": pers.get("email") or p_sub.get("email") or "—",
                "city": pers.get("city") or p_sub.get("city") or "—",
                "state": pers.get("state") or p_sub.get("state") or "—",
                "pincode": pers.get("pincode") or p_sub.get("pincode") or "—",
                "bankDetails": payouts if isinstance(payouts, dict) else {},
                "personalDetails": pers,
                "vehicleDetails": veh,
                "documentsList": kyc_obj.get("documents", []),
                "kycStatus": kyc_obj.get("status", "Pending"),
                "tripsList": data.get("trips", []),
                "ordersList": data.get("trips", []),
                "totalEarnings": wlt.get("totalEarnings", 0.0),
                "wallet": wlt.get("balance", 0.0),
                "codCash": wlt.get("codCashInHand", 0.0),
                "rating": ovw.get("averageRating", 5.0),
            }
        elif e_type == "partner":
            data = await admin_partner_repository.get_partner_360(cid)
            hdr = data.get("header") or {}
            profile_dict = {
                **hdr,
                **data,
                "id": cid,
                "rawId": cid,
                "name": hdr.get("businessName") or hdr.get("name") or "Partner Store",
                "ordersList": data.get("orders", []),
            }
        else:
            raise HTTPException(status_code=400, detail=f"Unsupported entity type: {e_type}")
    except LookupError as err:
        raise HTTPException(status_code=404, detail=str(err))

    wallet_coll = f"{e_type}_wallets" if e_type in ("customer", "partner", "rider") else "user_wallets"
    (
        u_docs,
        uw_doc,
        rw_doc,
        loy_doc,
        tickets_docs,
        reviews_docs,
        refresh_docs,
        erasure_docs,
        audit_docs,
    ) = await asyncio.gather(
        database.find_many("users", {"$or": [{"_id": {"$in": id_set}}, {"id": {"$in": id_set}}, {"linked_id": cid}]}),
        database.find_one("user_wallets", {"$or": [{"_id": {"$in": id_set}}, {"userId": {"$in": id_set}}]}),
        database.find_one(wallet_coll, {"$or": [{"_id": {"$in": id_set}}, {"userId": {"$in": id_set}}, {"partnerId": {"$in": id_set}}, {"riderId": {"$in": id_set}}]}),
        database.find_one("user_loyalty", {"_id": {"$in": id_set}}),
        database.find_many("admin_support_tickets", {"$or": [{"userId": {"$in": id_set}}, {"customerId": {"$in": id_set}}, {"partnerId": {"$in": id_set}}, {"riderId": {"$in": id_set}}]}),
        database.find_many("order_reviews", {"$or": [{"customerId": {"$in": id_set}}, {"userId": {"$in": id_set}}, {"partnerId": {"$in": id_set}}, {"riderId": {"$in": id_set}}]}),
        database.find_many("refresh_tokens", {"user_id": {"$in": id_set}}),
        database.find_many("dpdp_erasure_logs", {"entityId": {"$in": id_set}}),
        database.find_many("admin_audit_logs", {"entityId": {"$in": id_set}}),
    )

    real_balance = float((rw_doc or {}).get("balance") if (rw_doc or {}).get("balance") is not None else ((uw_doc or {}).get("balance") or profile_dict.get("wallet") or 0.0))
    real_loyalty_pts = int((loy_doc or {}).get("points") if (loy_doc or {}).get("points") is not None else (primary_raw.get("loyaltyPoints") or 0))
    real_loyalty_lvl = str((loy_doc or {}).get("level") or primary_raw.get("loyaltyLevel") or ("Gold Tier" if real_loyalty_pts >= 500 else ("Silver Tier" if real_loyalty_pts >= 200 else "Bronze Tier")))

    active_tokens = [t for t in (refresh_docs or []) if not t.get("revoked_at") and not t.get("revoked")]
    fcm_count = sum(len(u.get("fcm_tokens") or []) + (1 if u.get("fcm_token") else 0) for u in (u_docs or []))
    latest_u = u_docs[0] if u_docs else {}
    active_sid = _safe_str(latest_u.get("active_session_id") or primary_raw.get("activeSessionId"))

    profile_dict["wallet"] = round(real_balance, 2)
    profile_dict["loyaltyPoints"] = real_loyalty_pts
    profile_dict["loyaltyLevel"] = real_loyalty_lvl
    profile_dict["supportTickets"] = tickets_docs or []
    profile_dict["reviewsList"] = reviews_docs or []
    profile_dict["auditLogs"] = sorted(audit_docs or [], key=lambda x: str(x.get("createdAt") or ""), reverse=True)[:30]
    profile_dict["sessionsSummary"] = {
        "activeRefreshTokens": len(active_tokens),
        "totalTokensIssued": len(refresh_docs or []),
        "fcmDeviceCount": fcm_count,
        "sessionState": "Revoked by Admin" if active_sid.startswith("revoked_") else ("Active" if (active_tokens or active_sid) else "No Active Token"),
        "activeSessionId": active_sid or None,
        "lastLoginAt": latest_u.get("last_login_at") or profile_dict.get("lastLoginTimestamp") or None,
        "loggedOutAt": latest_u.get("logged_out_at") or None,
        "loginHistory": primary_raw.get("loginHistory") if isinstance(primary_raw.get("loginHistory"), list) else [],
    }
    profile_dict["dpdp"] = {
        "dpdpErased": bool(primary_raw.get("dpdpErased") or latest_u.get("dpdpErased") or erasure_docs),
        "dpdpErasedAt": primary_raw.get("dpdpErasedAt") or (erasure_docs[0].get("executedAt") if erasure_docs else None),
        "nomineeName": primary_raw.get("nomineeName") or latest_u.get("nomineeName") or None,
        "nomineeRelation": primary_raw.get("nomineeRelation") or latest_u.get("nomineeRelation") or None,
        "nomineePhone": primary_raw.get("nomineePhone") or latest_u.get("nomineePhone") or None,
        "consents": primary_raw.get("consents") or {
            "essentialLogistics": True,
            "whatsappNotifications": bool(primary_raw.get("whatsappOptIn", True)),
            "marketingSms": bool(primary_raw.get("smsOptIn", True)),
        },
    }
    profile_dict["canonicalId"] = cid

    return {"entityType": e_type, "profile": profile_dict}


@router.put("/profile/{entity_type}/{entity_id}")
async def update_crm_entity_profile(
    entity_type: str,
    entity_id: str,
    patch: Dict[str, Any] = Body(...),
    user: User = Depends(current_user),
):
    """Edit Customer, Partner, or Captain globally from CRM and sync everywhere."""
    e_type = entity_type.lower().strip()
    actor_nm = _actor_name(user)
    if e_type == "customer":
        updated = await sync_customer_profile(entity_id, patch, admin_id=str(user.id), admin_name=actor_nm)
    elif e_type == "partner":
        updated = await sync_partner_profile(entity_id, patch, admin_id=str(user.id), admin_name=actor_nm)
    elif e_type == "rider":
        updated = await sync_rider_profile(entity_id, patch, admin_id=str(user.id), admin_name=actor_nm)
    else:
        raise HTTPException(status_code=400, detail=f"Unsupported entity type: {e_type}")
    return {"ok": True, "entityType": e_type, "entityId": entity_id, "profile": updated}


@router.post("/kyc/{entity_type}/{entity_id}/review")
async def review_crm_kyc(
    entity_type: str,
    entity_id: str,
    body: Dict[str, Any] = Body(...),
    user: User = Depends(current_user),
):
    """Approve or Reject Partner / Captain KYC directly from CRM 360° Dossier."""
    return await sync_kyc_review(
        entity_type,
        entity_id,
        str(body.get("decision") or body.get("status") or "verified"),
        reason=body.get("reason"),
        rejected_documents=body.get("rejectedDocuments"),
        admin_id=str(user.id),
        admin_name=_actor_name(user),
    )


@router.post("/profile/{entity_type}/{entity_id}/revoke-sessions")
async def revoke_crm_sessions(
    entity_type: str,
    entity_id: str,
    user: User = Depends(current_user),
):
    """Force terminate all active mobile/web login sessions for Customer, Partner, or Captain."""
    return await revoke_entity_sessions(
        entity_type, entity_id, admin_id=str(user.id), admin_name=_actor_name(user)
    )


@router.post("/dpdp/{entity_type}/{entity_id}/erase")
async def erase_crm_dpdp_entity(
    entity_type: str,
    entity_id: str,
    body: Dict[str, Any] = Body(default={}),
    user: User = Depends(current_user),
):
    """Execute DPDP Act 2023 Section 12 Statutory PII Erasure (retains anonymized financial ledger refs)."""
    return await anonymize_dpdp_entity(
        entity_type,
        entity_id,
        reason=str(body.get("reason") or "DPDP Section 12 Statutory Request"),
        admin_id=str(user.id),
        admin_name=_actor_name(user),
    )


class CrmNoteCreateRequest(BaseModel):
    note: str
    priority: str = "normal"
    followUpDate: Optional[str] = None
    category: Optional[str] = "general"


class CrmTagsUpdateRequest(BaseModel):
    tags: List[str]


class CrmWalletAdjustRequest(BaseModel):
    entityType: str
    entityId: str
    amount: float
    type: str = "credit"
    reason: str


class CrmLoyaltyAdjustRequest(BaseModel):
    entityId: str
    points: int
    reason: str = "Admin CRM Loyalty Adjustment"


class CrmStatusUpdateRequest(BaseModel):
    entityType: str
    entityId: str
    status: str
    reason: Optional[str] = None


class CrmCommunicationRequest(BaseModel):
    entityType: str
    entityId: str
    channel: str
    title: str
    message: str
    couponCode: Optional[str] = None


class CrmBulkActionRequest(BaseModel):
    action: str
    entityType: str
    ids: List[str]
    payload: Dict[str, Any]


@router.get("/notes/{entity_type}/{entity_id}")
async def get_crm_notes(
    entity_type: str,
    entity_id: str,
    user: User = Depends(current_user),
):
    cid, _, linked_uids = await resolve_entity_records(entity_type, entity_id)
    id_set = list({cid, entity_id, *linked_uids})
    notes = await database.find_many(
        "crm_notes",
        {"entityType": entity_type.lower(), "entityId": {"$in": id_set}},
    )
    notes.sort(key=lambda x: str(x.get("createdAt") or ""), reverse=True)
    return {"notes": notes}


@router.post("/notes/{entity_type}/{entity_id}")
async def create_crm_note(
    entity_type: str,
    entity_id: str,
    req: CrmNoteCreateRequest,
    user: User = Depends(current_user),
):
    if not req.note.strip():
        raise HTTPException(status_code=400, detail="Note content cannot be empty.")

    cid, _, _ = await resolve_entity_records(entity_type, entity_id)
    note_id = f"note_{uuid.uuid4().hex[:10]}"
    now_str = datetime.now(timezone.utc).isoformat()
    note_doc = {
        "id": note_id,
        "_id": note_id,
        "entityType": entity_type.lower(),
        "entityId": cid,
        "note": req.note.strip(),
        "priority": req.priority or "normal",
        "followUpDate": req.followUpDate,
        "category": req.category or "general",
        "author": _actor_name(user),
        "authorId": str(user.id),
        "createdAt": now_str,
    }
    await database.insert("crm_notes", note_doc)
    await database.insert("admin_audit_logs", {
        "id": f"audit_{uuid.uuid4().hex[:10]}",
        "action": "crm_note_added",
        "adminId": str(user.id),
        "adminName": _actor_name(user),
        "entityType": entity_type,
        "entityId": cid,
        "noteId": note_id,
        "createdAt": now_str,
    })
    await invalidate_crm_and_admin_caches(cid)
    return {"status": "ok", "note": note_doc}


@router.delete("/notes/{note_id}")
async def delete_crm_note(note_id: str, user: User = Depends(current_user)):
    col = database.collection("crm_notes")
    if hasattr(col, "delete_one"):
        await col.delete_one({"$or": [{"id": note_id}, {"_id": note_id}]})
    await invalidate_crm_and_admin_caches()
    return {"status": "ok", "deleted": note_id}


@router.post("/tags/{entity_type}/{entity_id}")
async def update_crm_tags(
    entity_type: str,
    entity_id: str,
    req: CrmTagsUpdateRequest,
    user: User = Depends(current_user),
):
    clean_tags = [t.strip() for t in req.tags if t.strip()]
    e_type = entity_type.lower()
    cid, _, linked_uids = await resolve_entity_records(e_type, entity_id)
    id_set = list({cid, entity_id, *linked_uids})

    if e_type == "customer":
        await database.update("users", {"_id": {"$in": id_set}}, {"tags": clean_tags})
        await database.update("customers", {"$or": [{"_id": {"$in": id_set}}, {"user_id": {"$in": id_set}}]}, {"tags": clean_tags})
        await database.update("admin_customers", {"_id": {"$in": id_set}}, {"tags": clean_tags})
    elif e_type == "rider":
        await database.update("rider_profiles", {"$or": [{"_id": {"$in": id_set}}, {"riderId": {"$in": id_set}}]}, {"tags": clean_tags})
        await database.update("admin_riders", {"$or": [{"_id": {"$in": id_set}}, {"riderId": {"$in": id_set}}]}, {"tags": clean_tags})
    elif e_type == "partner":
        id_filter = {"$or": [{"_id": cid}, {"id": cid}, {"partnerId": cid}]}
        await database.update("partner_profiles", id_filter, {"tags": clean_tags})
        await database.update("partners", id_filter, {"tags": clean_tags})
        await database.update("admin_partners", id_filter, {"tags": clean_tags})

    await invalidate_crm_and_admin_caches(cid)
    return {"status": "ok", "tags": clean_tags}


@router.post("/wallet-adjust")
async def adjust_crm_wallet(req: CrmWalletAdjustRequest, user: User = Depends(current_user)):
    return await sync_wallet_adjustment(
        req.entityType,
        req.entityId,
        req.amount,
        req.type,
        req.reason,
        admin_id=str(user.id),
        admin_name=_actor_name(user),
    )


@router.post("/loyalty-adjust")
async def adjust_crm_loyalty(req: CrmLoyaltyAdjustRequest, user: User = Depends(current_user)):
    return await sync_loyalty_adjustment(
        req.entityId,
        req.points,
        req.reason,
        admin_id=str(user.id),
        admin_name=_actor_name(user),
    )


@router.post("/update-status")
async def update_crm_status(req: CrmStatusUpdateRequest, user: User = Depends(current_user)):
    return await sync_entity_status(
        req.entityType,
        req.entityId,
        req.status,
        reason=req.reason,
        admin_id=str(user.id),
        admin_name=_actor_name(user),
    )


async def _resolve_entity_contact(entity_type: str, entity_id: str):
    cid, primary, _ = await resolve_entity_records(entity_type, entity_id)
    phone = str(primary.get("phone") or primary.get("ownerPhone") or "").strip()
    name = str(
        primary.get("businessName")
        or primary.get("fullName")
        or primary.get("display_name")
        or primary.get("name")
        or primary.get("ownerName")
        or "Valued User"
    ).strip()
    return cid, phone, name


@router.post("/send-communication")
async def send_crm_communication(req: CrmCommunicationRequest, user: User = Depends(current_user)):
    now_str = datetime.now(timezone.utc).isoformat()
    comm_id = f"comm_{uuid.uuid4().hex[:10]}"
    channel_lower = req.channel.lower().strip()
    cid, phone, name = await _resolve_entity_contact(req.entityType, req.entityId)

    delivery_status = "dispatched"
    wa_message_id: Optional[str] = None
    wa_error: Optional[str] = None

    if channel_lower == "whatsapp":
        from app.config import get_settings
        from app.core.whatsapp_service import whatsapp_service

        settings = get_settings()
        if phone:
            tpl_name = settings.whatsapp_promo_template if req.couponCode else settings.whatsapp_broadcast_template
            ok, msg_id, err = await whatsapp_service.send_admin_message(
                phone=phone,
                recipient_name=name,
                template_name=tpl_name,
                message_body=req.message,
                title=req.title or "QuickPress Update",
                coupon_code=req.couponCode,
                mode="template" if settings.whatsapp_use_templates else "text",
            )
            delivery_status = "sent" if ok else "failed"
            wa_message_id = msg_id or None
            wa_error = err
        else:
            delivery_status = "failed"
            wa_error = "Target user phone number not found."
    elif channel_lower == "push":
        try:
            await database.insert_one("user_notifications", {
                "_id": f"unotif_{uuid.uuid4().hex[:8]}",
                "userId": cid,
                "role": req.entityType.lower(),
                "title": req.title,
                "body": req.message,
                "read": False,
                "createdAt": now_str,
            })
        except Exception:
            pass

    await database.insert("crm_communications", {
        "id": comm_id,
        "_id": comm_id,
        "entityType": req.entityType.lower(),
        "entityId": cid,
        "channel": channel_lower,
        "title": req.title,
        "message": req.message,
        "couponCode": req.couponCode,
        "sentBy": _actor_name(user),
        "sentById": str(user.id),
        "createdAt": now_str,
        "deliveryStatus": delivery_status,
        "messageId": wa_message_id,
        "error": wa_error,
    })

    return {
        "status": "ok" if delivery_status != "failed" else "failed",
        "communicationId": comm_id,
        "deliveryStatus": delivery_status,
        "messageId": wa_message_id,
        "error": wa_error,
    }


@router.get("/timeline/{entity_type}/{entity_id}")
async def get_crm_timeline(entity_type: str, entity_id: str, user: User = Depends(current_user)):
    e_type = entity_type.lower().strip()
    cid, _, linked_uids = await resolve_entity_records(e_type, entity_id)
    id_set = list({cid, entity_id, *linked_uids})

    orders_query = (
        {"$or": [{"userId": {"$in": id_set}}, {"user_id": {"$in": id_set}}, {"customer.id": {"$in": id_set}}]}
        if e_type == "customer"
        else {"$or": [{"riderId": {"$in": id_set}}, {"rider.id": {"$in": id_set}}, {"deliveryRider.id": {"$in": id_set}}]}
        if e_type == "rider"
        else {"$or": [{"partnerId": {"$in": id_set}}, {"partner.id": {"$in": id_set}}]}
    )
    orders, txs, notes, comms, tickets, audits = await asyncio.gather(
        database.find_many("customer_orders", orders_query),
        database.find_many("admin_wallet_transactions", {"$or": [{"userId": {"$in": id_set}}, {"accountId": {"$in": id_set}}, {"targetId": {"$in": id_set}}]}),
        database.find_many("crm_notes", {"entityId": {"$in": id_set}}),
        database.find_many("crm_communications", {"entityId": {"$in": id_set}}),
        database.find_many("admin_support_tickets", {"$or": [{"userId": {"$in": id_set}}, {"customerId": {"$in": id_set}}, {"partnerId": {"$in": id_set}}, {"riderId": {"$in": id_set}}]}),
        database.find_many("admin_audit_logs", {"entityId": {"$in": id_set}}),
    )

    timeline_items: List[Dict[str, Any]] = []
    for o in (orders or [])[:50]:
        timeline_items.append({
            "id": f"order_{str(o.get('_id') or o.get('id'))}",
            "type": "order",
            "title": f"Order #{o.get('code') or str(o.get('_id', ''))[:8]} - {str(o.get('status') or 'Placed').replace('_', ' ').title()}",
            "description": f"Amount: ₹{(o.get('totals') or {}).get('grandTotal', 0)} | Items: {len(o.get('items') or [])}",
            "status": o.get("status"),
            "timestamp": o.get("createdAt") or o.get("placedAt") or "",
            "badgeColor": "emerald" if o.get("status") == "delivered" else "blue",
            "icon": "ShoppingBag",
        })
    for tx in txs or []:
        amt = tx.get("amount", 0)
        is_credit = str(tx.get("type") or "").lower() == "credit"
        timeline_items.append({
            "id": f"tx_{str(tx.get('_id') or tx.get('id'))}",
            "type": "wallet",
            "title": f"Wallet {'Credit (+)' if is_credit else 'Debit (-)'} ₹{amt}",
            "description": f"Reason: {tx.get('reason', 'Adjustment')} | By: {tx.get('adminName', 'Admin')}",
            "timestamp": tx.get("createdAt") or "",
            "badgeColor": "emerald" if is_credit else "rose",
            "icon": "Wallet",
        })
    for n in notes or []:
        timeline_items.append({
            "id": f"note_{str(n.get('_id') or n.get('id'))}",
            "type": "note",
            "title": f"CRM Staff Note ({str(n.get('priority', 'normal')).upper()})",
            "description": n.get("note", ""),
            "timestamp": n.get("createdAt") or "",
            "badgeColor": "amber" if n.get("priority") == "urgent" else "purple",
            "icon": "FileText",
            "author": n.get("author", "Staff"),
        })
    for c in comms or []:
        timeline_items.append({
            "id": f"comm_{str(c.get('_id') or c.get('id'))}",
            "type": "communication",
            "title": f"Direct {str(c.get('channel', 'Push')).upper()}: {c.get('title', 'Outreach')}",
            "description": c.get("message", ""),
            "timestamp": c.get("createdAt") or "",
            "badgeColor": "cyan",
            "icon": "MessageSquare",
        })
    for tk in tickets or []:
        timeline_items.append({
            "id": f"ticket_{str(tk.get('_id') or tk.get('id'))}",
            "type": "support",
            "title": f"Support Ticket #{str(tk.get('id') or tk.get('_id') or '')[:8]} - {tk.get('subject', 'Help')}",
            "description": f"Status: {tk.get('status', 'Open')} | Priority: {tk.get('priority', 'Normal')}",
            "timestamp": tk.get("createdAt") or "",
            "badgeColor": "rose",
            "icon": "AlertCircle",
        })
    for au in (audits or [])[:25]:
        timeline_items.append({
            "id": f"audit_{str(au.get('id') or au.get('_id'))}",
            "type": "audit",
            "title": str(au.get("action") or "ADMIN_EDIT").replace("_", " ").title(),
            "description": str(au.get("reason") or "Synchronized update applied across platform."),
            "timestamp": au.get("createdAt") or "",
            "badgeColor": "blue",
            "icon": "ShieldCheck",
            "author": au.get("adminName") or au.get("adminId") or "Admin",
        })

    timeline_items.sort(key=lambda x: str(x.get("timestamp") or ""), reverse=True)
    return {"timeline": timeline_items}


@router.post("/bulk-action")
async def perform_crm_bulk_action(req: CrmBulkActionRequest, user: User = Depends(current_user)):
    now_str = datetime.now(timezone.utc).isoformat()
    affected_count = 0
    actor_nm = _actor_name(user)

    if req.action == "notify":
        title = req.payload.get("title", "Update from QuickPress")
        message = req.payload.get("message", "")
        channel = str(req.payload.get("channel", "push")).lower()
        coupon_code = req.payload.get("couponCode")
        if channel == "whatsapp":
            from app.config import get_settings
            from app.core.whatsapp_service import whatsapp_service

            settings = get_settings()
            recipients = []
            for eid in req.ids:
                _, ph, nm = await _resolve_entity_contact(req.entityType, eid)
                if ph:
                    recipients.append({"phone": ph, "name": nm})
            if recipients:
                await whatsapp_service.send_bulk_whatsapp(
                    recipients=recipients,
                    template_name=settings.whatsapp_promo_template if coupon_code else settings.whatsapp_broadcast_template,
                    title=title,
                    message_body=message,
                    coupon_code=coupon_code,
                    mode="template" if settings.whatsapp_use_templates else "text",
                )
        for eid in req.ids:
            await database.insert("crm_communications", {
                "id": f"comm_{uuid.uuid4().hex[:10]}",
                "entityType": req.entityType,
                "entityId": eid,
                "channel": channel,
                "title": title,
                "message": message,
                "couponCode": coupon_code,
                "sentBy": actor_nm,
                "createdAt": now_str,
            })
            affected_count += 1
    elif req.action == "tag":
        tag_to_add = str(req.payload.get("tag") or "").strip()
        if tag_to_add:
            for eid in req.ids:
                cid, primary, _ = await resolve_entity_records(req.entityType, eid)
                existing_tags = list(primary.get("tags") or [])
                if tag_to_add not in existing_tags:
                    existing_tags.append(tag_to_add)
                await update_crm_tags(req.entityType, cid, CrmTagsUpdateRequest(tags=existing_tags), user)
                affected_count += 1
    elif req.action == "status":
        new_status = str(req.payload.get("status") or "active")
        reason = str(req.payload.get("reason") or "Bulk status update via Admin CRM")
        for eid in req.ids:
            await sync_entity_status(req.entityType, eid, new_status, reason=reason, admin_id=str(user.id), admin_name=actor_nm)
            affected_count += 1

    await invalidate_crm_and_admin_caches()
    return {"status": "ok", "action": req.action, "affectedCount": affected_count}

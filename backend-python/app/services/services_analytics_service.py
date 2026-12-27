"""Services Command Center, Full Recorded Catalog Reconciliation & Service 360° Engine.

Powers:
- `GET /api/admin/services/command` (Full recorded service catalog + real order line-item reconciliation +
  Top Selling Services, Top Selling Area & Pincode, Top Partner in Services, Top Service Captain/Rider,
  Top Customer Reach + Eyris charts & global filters)
- `GET /api/admin/services/kpi/{kpi_key}` (8 Tappable Services KPI drilldown analytics pages)
- `GET /api/admin/services/{service_id}/360` (Complete Service 360° Workspace metrics, leaderboards,
  customers list, area/pincode breakdown, pickup+delivery riders, partner rate cards, reviews & orders)
- `POST /api/admin/services/promote-recorded` (Promote any store-custom / order-recorded item into Master Catalog)

Zero fake/seed numbers: all revenue, commission, partner share, units, and rider trips reconcile
strictly against live Supabase/PostgreSQL collections and `_compute_real_order_financials`.
"""

from __future__ import annotations

import asyncio
import re
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

from app.core.identifiers import format_partner_id
from app.db.admin_repositories import (
    _compute_real_order_financials,
    _parse_sla_hours,
    admin_partner_repository,
    admin_partner_service_repository,
    category_repository,
    now_iso,
    resolve_own_rider_staff,
    sanitize_service_label,
    service_repository,
)
from app.db.client import database
from app.services.finance_v2_overview import (
    FinanceV2Filters,
    date_in_range,
    resolve_date_bounds,
    resolve_partner_track,
    to_ist_date_str,
)
from app.services.partners_analytics_service import partner_id_variants

IST = timezone(timedelta(hours=5, minutes=30))
_PIN_RE = re.compile(r"\b([1-9]\d{5})\b")

SERVICES_KPI_META: Dict[str, Dict[str, Any]] = {
    "total_services": {
        "title": "Recorded Services & Catalog Coverage",
        "formula": "Master Catalog + Partner Store Custom + Order-Recorded services across active & paused states",
        "isCount": True,
    },
    "service_gmv": {
        "title": "Realized Service GMV & Margin",
        "formula": "Proportional realized item GMV across paid & COD orders (excluding cancelled/refunded)",
        "isCount": False,
    },
    "units_sold": {
        "title": "Total Garments / Units Sold",
        "formula": "Sum of line-item quantities (pcs, kg, pairs, sets) across non-cancelled/non-refunded orders",
        "isCount": True,
    },
    "unique_customers": {
        "title": "Customer Reach & Repeat Buyers",
        "formula": "Unique customer accounts ordering services + repeat buyers (2+ orders) share",
        "isCount": True,
    },
    "best_service": {
        "title": "Best & Top Selling Services",
        "formula": "Ranked service performance combining Realized GMV, Orders, Units Sold & Star Rating",
        "isCount": False,
    },
    "top_area_pin": {
        "title": "Top Selling Area & Pincode Demand",
        "formula": "Highest grossing delivery Pincodes, Localities/Sectors & City hubs across services",
        "isCount": False,
    },
    "top_partner": {
        "title": "Top Partner Stores in Services",
        "formula": "Partner hubs ranked by service GMV, units fulfilled, rate cards active & rating",
        "isCount": False,
    },
    "top_rider": {
        "title": "Top Service Captains & Fleet",
        "formula": "Pickup + Delivery leg Captains & Own-Fleet staff ranked by unique orders handled",
        "isCount": True,
    },
}


def _safe_str(v: Any) -> str:
    return str(v or "").strip()


def _fold_token(raw: Any) -> str:
    txt = _safe_str(raw).lower()
    if not txt:
        return ""
    return re.sub(r"[-_\s]+", "-", txt).strip("-")


def _clean_icon(raw_icon: Any, fallback: str = "layers") -> str:
    ic = _safe_str(raw_icon) or fallback
    return "layers" if ic.lower() == "sparkles" else ic


def _is_synthetic_order(order: Dict[str, Any]) -> bool:
    cust_name = _safe_str((order.get("customer") or {}).get("name") or order.get("customerName"))
    code = _safe_str(order.get("code") or order.get("_id"))
    return cust_name == "Test Customer" or code == "QP-8BD3"


def _extract_order_partner_id(order: Dict[str, Any]) -> str:
    return _safe_str(
        (order.get("partner") or {}).get("id")
        or order.get("partnerId")
        or order.get("partner_id")
    )


def _extract_order_customer(order: Dict[str, Any]) -> Tuple[str, str, str]:
    c_obj = order.get("customer") if isinstance(order.get("customer"), dict) else {}
    phone = _safe_str(c_obj.get("phone") or order.get("customerPhone") or order.get("phone"))
    name = _safe_str(c_obj.get("name") or order.get("customerName") or phone or "Customer")
    cid = _safe_str(
        c_obj.get("id")
        or c_obj.get("_id")
        or order.get("customerId")
        or order.get("userId")
        or phone
        or name.lower()
    )
    return cid or f"anon-{name.lower()}", name, phone


def _extract_order_area_and_pin(
    order: Dict[str, Any],
    partner_doc: Optional[Dict[str, Any]] = None,
) -> Tuple[str, str, str, str]:
    """Return (city, pincode, area_label, pin_source)."""
    addr = order.get("address") if isinstance(order.get("address"), dict) else {}
    p_addr = order.get("pickupAddress") if isinstance(order.get("pickupAddress"), dict) else {}
    d_addr = order.get("deliveryAddress") if isinstance(order.get("deliveryAddress"), dict) else {}
    prt_obj = order.get("partner") if isinstance(order.get("partner"), dict) else {}
    p_doc = partner_doc or {}

    city = _safe_str(
        order.get("city")
        or addr.get("city")
        or p_addr.get("city")
        or d_addr.get("city")
        or prt_obj.get("city")
        or p_doc.get("city")
        or "Unknown"
    )

    pin = ""
    pin_source = "unmapped"
    for cand in (
        order.get("pincode"),
        addr.get("pincode"),
        addr.get("zip"),
        p_addr.get("pincode"),
        d_addr.get("pincode"),
    ):
        s = _safe_str(cand)
        if re.fullmatch(r"[1-9]\d{5}", s):
            pin = s
            pin_source = "order_address"
            break

    if not pin:
        for txt_cand in (
            addr.get("line"),
            p_addr.get("line"),
            d_addr.get("line"),
            order.get("address") if isinstance(order.get("address"), str) else "",
        ):
            m = _PIN_RE.search(_safe_str(txt_cand))
            if m:
                pin = m.group(1)
                pin_source = "order_address"
                break

    if not pin:
        p_pin = _safe_str(p_doc.get("pincode") or prt_obj.get("pincode"))
        if re.fullmatch(r"[1-9]\d{5}", p_pin):
            pin = p_pin
            pin_source = "partner_hub"

    area_label = _safe_str(
        addr.get("sector")
        or addr.get("area")
        or addr.get("locality")
        or p_addr.get("sector")
        or p_addr.get("area")
        or addr.get("line")
        or p_addr.get("line")
        or d_addr.get("line")
        or (order.get("address") if isinstance(order.get("address"), str) else "")
        or city
    )

    return city or "Unknown", pin or "Unmapped PIN", area_label or city, pin_source


def _build_rider_lookup(
    rider_profiles: List[Dict[str, Any]],
    riders_tbl: List[Dict[str, Any]],
    rider_users: List[Dict[str, Any]],
) -> Dict[str, Dict[str, Any]]:
    """Map every rider ID/code/phone/name variant to a canonical Rider identity."""
    by_canonical: Dict[str, Dict[str, Any]] = {}
    lookup: Dict[str, Dict[str, Any]] = {}

    for raw in list(rider_users or []) + list(riders_tbl or []) + list(rider_profiles or []):
        keys = [
            _safe_str(raw.get("id")),
            _safe_str(raw.get("_id")),
            _safe_str(raw.get("riderId")),
            _safe_str(raw.get("code")),
            _safe_str(raw.get("phone")),
        ]
        keys = [k for k in keys if k]
        canonical_key = next((lookup[k.lower()]["canonicalId"] for k in keys if k.lower() in lookup), None)
        if not canonical_key:
            canonical_key = _safe_str(raw.get("id") or raw.get("_id") or raw.get("riderId") or raw.get("code") or raw.get("phone"))
        if not canonical_key:
            continue

        existing = by_canonical.get(canonical_key) or {
            "canonicalId": canonical_key,
            "riderId": _safe_str(raw.get("id") or raw.get("_id") or raw.get("riderId") or canonical_key),
            "name": _safe_str(raw.get("name") or raw.get("display_name") or raw.get("fullName") or "QuickPress Captain"),
            "phone": _safe_str(raw.get("phone")),
            "vehicle": _safe_str(raw.get("vehicle") or raw.get("vehicleType") or "Motorcycle"),
            "plate": _safe_str(raw.get("plate") or raw.get("vehicleNumber") or raw.get("vehicle_number") or "—"),
            "rating": float(raw.get("rating") or 5.0),
            "liveState": (
                "On delivery"
                if _safe_str(raw.get("activeOrderId") or raw.get("currentOrderId"))
                else ("Online" if (raw.get("isOnline") or raw.get("is_available")) else "Offline")
            ),
            "fleetType": (
                "Partner Own Fleet"
                if _safe_str(raw.get("riderType")).lower() == "partner_own_fleet"
                else "QuickPress Captain"
            ),
            "employerPartnerId": _safe_str(raw.get("employerPartnerId")),
        }

        # Prefer non-empty richer metadata from rider_profiles over sparse users rows
        pref_name = _safe_str(raw.get("name") or raw.get("display_name") or raw.get("fullName"))
        if pref_name and (existing["name"] in ("QuickPress Captain", "") or "(" not in existing["name"] and len(pref_name) >= 3):
            if existing["name"] == "QuickPress Captain" or raw.get("vehicleNumber") or raw.get("riderId"):
                existing["name"] = pref_name
        if raw.get("phone"):
            existing["phone"] = _safe_str(raw.get("phone"))
        if raw.get("vehicleType") or raw.get("vehicle"):
            existing["vehicle"] = _safe_str(raw.get("vehicleType") or raw.get("vehicle"))
        if raw.get("vehicleNumber") or raw.get("vehicle_number") or raw.get("plate"):
            existing["plate"] = _safe_str(raw.get("vehicleNumber") or raw.get("vehicle_number") or raw.get("plate"))
        if raw.get("rating") is not None:
            existing["rating"] = float(raw.get("rating") or existing["rating"])
        if raw.get("isOnline") or raw.get("is_available"):
            existing["liveState"] = "Online"
        if _safe_str(raw.get("id")).startswith("RDR-"):
            existing["riderId"] = _safe_str(raw.get("id"))
        if _safe_str(raw.get("riderType")).lower() == "partner_own_fleet":
            existing["fleetType"] = "Partner Own Fleet"
            existing["employerPartnerId"] = _safe_str(raw.get("employerPartnerId"))

        by_canonical[canonical_key] = existing
        for k in keys:
            lookup[k.lower()] = existing
        if existing["name"]:
            lookup.setdefault(existing["name"].lower(), existing)

    return lookup


def _extract_order_rider_legs(
    order: Dict[str, Any],
    order_rides: List[Dict[str, Any]],
    rider_lookup: Dict[str, Dict[str, Any]],
    partner_doc: Optional[Dict[str, Any]],
    rf: Dict[str, Any],
) -> List[Dict[str, Any]]:
    """Collect deduplicated Rider/Own-Fleet participants on an order across Pickup & Delivery legs."""
    resolved: Dict[str, Dict[str, Any]] = {}

    def _register(
        *,
        rid: str,
        name: str,
        phone: str,
        vehicle: str,
        plate: str,
        leg: str,  # "pickup" | "delivery" | "own_fleet" | "assigned"
        fleet_type: str,
        fare_val: float,
    ) -> None:
        if not name and not rid and not phone:
            return
        if name.lower() == "unassigned":
            return
        matched = (
            rider_lookup.get(rid.lower())
            or rider_lookup.get(phone.lower())
            or rider_lookup.get(name.lower())
        )
        canonical_id = matched["canonicalId"] if matched else (rid or phone or name.lower())
        entry = resolved.setdefault(
            canonical_id,
            {
                "canonicalId": canonical_id,
                "riderId": matched["riderId"] if matched else (rid or canonical_id),
                "name": matched["name"] if matched else (name or "Delivery Captain"),
                "phone": matched["phone"] if matched else phone,
                "vehicle": matched["vehicle"] if matched else (vehicle or "Motorcycle"),
                "plate": matched["plate"] if matched else (plate or "—"),
                "rating": matched["rating"] if matched else 5.0,
                "liveState": matched["liveState"] if matched else "Online",
                "fleetType": fleet_type or (matched["fleetType"] if matched else "QuickPress Captain"),
                "employerPartnerId": (
                    _safe_str((partner_doc or {}).get("id") or (partner_doc or {}).get("_id") or _extract_order_partner_id(order))
                    if fleet_type == "Partner Own Fleet"
                    else (matched.get("employerPartnerId", "") if matched else "")
                ),
                "employerPartnerName": _safe_str((partner_doc or {}).get("businessName") or (partner_doc or {}).get("name")),
                "pickupLeg": False,
                "deliveryLeg": False,
                "earning": 0.0,
            },
        )
        if leg == "pickup":
            entry["pickupLeg"] = True
        elif leg in ("delivery", "own_fleet"):
            entry["deliveryLeg"] = True
        else:
            entry["pickupLeg"] = True
        entry["earning"] = round(entry["earning"] + max(0.0, fare_val), 2)

    # 1. Explicit rides rows for this order (accurately captures Leg 1 Pickup vs Leg 2 Delivery)
    seen_ride_ids: Set[str] = set()
    valid_rides: List[Dict[str, Any]] = []
    for r in order_rides:
        rd_id = _safe_str(r.get("_id") or r.get("id") or r.get("rideId"))
        if rd_id and rd_id in seen_ride_ids:
            continue
        if _safe_str(r.get("status")).upper() in ("EXPIRED", "SEARCHING", "FAILED"):
            continue
        if not (r.get("riderId") or (isinstance(r.get("rider"), dict) and (r["rider"].get("id") or r["rider"].get("name")))):
            continue
        if rd_id:
            seen_ride_ids.add(rd_id)
        valid_rides.append(r)
    for rd in valid_rides:
        r_obj = rd.get("rider") if isinstance(rd.get("rider"), dict) else {}
        rid = _safe_str(rd.get("riderId") or r_obj.get("id") or rd.get("driverId"))
        r_name = _safe_str(r_obj.get("name") or rd.get("riderName"))
        if not r_name and not rid:
            continue
        r_phone = _safe_str(r_obj.get("phone") or rd.get("riderPhone"))
        r_type = _safe_str(rd.get("rideType") or rd.get("legType") or rd.get("type") or rd.get("id")).lower()
        leg = "delivery" if ("dl" in r_type or "deliv" in r_type) else "pickup"
        leg_fare = 0.0
        if rf.get("isRealizedRevenue") and not rf.get("usesOwnRiders"):
            leg_fare = float(rd.get("payableAmount") or rd.get("fare") or rd.get("totalAmount") or 0.0)
        _register(
            rid=rid,
            name=r_name,
            phone=r_phone,
            vehicle=_safe_str(r_obj.get("vehicle") or r_obj.get("vehicleType")),
            plate=_safe_str(r_obj.get("plate") or r_obj.get("vehicleNumber")),
            leg=leg,
            fleet_type="QuickPress Captain",
            fare_val=leg_fare,
        )

    # 2. Order-level pickupRider / deliveryRider / rider fields (fallback or supplemental)
    for field_name, leg_kind in (
        ("pickupRider", "pickup"),
        ("deliveryRider", "delivery"),
        ("rider", "assigned"),
    ):
        r_obj = order.get(field_name)
        if not isinstance(r_obj, dict):
            continue
        rid = _safe_str(r_obj.get("id") or r_obj.get("_id") or r_obj.get("riderId"))
        r_name = _safe_str(r_obj.get("name") or (order.get("riderName") if field_name == "rider" else ""))
        r_phone = _safe_str(r_obj.get("phone"))
        if r_name or rid:
            _register(
                rid=rid,
                name=r_name,
                phone=r_phone,
                vehicle=_safe_str(r_obj.get("vehicle") or r_obj.get("vehicleType")),
                plate=_safe_str(r_obj.get("plate") or r_obj.get("vehicleNumber")),
                leg=leg_kind,
                fleet_type="Partner Own Fleet" if rf.get("usesOwnRiders") else "QuickPress Captain",
                fare_val=0.0,
            )

    # 3. Order string-only riderId fallback
    if not resolved:
        rid_str = _safe_str(order.get("riderId") or order.get("rider_id"))
        rname_str = _safe_str(order.get("riderName"))
        if rid_str or rname_str:
            _register(
                rid=rid_str,
                name=rname_str,
                phone="",
                vehicle="",
                plate="",
                leg="assigned",
                fleet_type="Partner Own Fleet" if rf.get("usesOwnRiders") else "QuickPress Captain",
                fare_val=0.0,
            )

    # 4. Own-Fleet staff attribution
    own_staff = resolve_own_rider_staff(order)
    if own_staff:
        _register(
            rid=_safe_str(own_staff.get("id")),
            name=_safe_str(own_staff.get("name")),
            phone=_safe_str(own_staff.get("phone")),
            vehicle="Store Staff",
            plate="Own Fleet",
            leg="own_fleet",
            fleet_type="Partner Own Fleet",
            fare_val=0.0,
        )

    # If no explicit ride fare was recorded on a realized captain order, split rf["riderPayout"] evenly
    realized_captains = [v for v in resolved.values() if v["fleetType"] == "QuickPress Captain"]
    if realized_captains and rf.get("isRealizedRevenue") and float(rf.get("riderPayout") or 0) > 0:
        if sum(v["earning"] for v in realized_captains) <= 0:
            share = round(float(rf.get("riderPayout") or 0) / len(realized_captains), 2)
            for v in realized_captains:
                v["earning"] = share

    return list(resolved.values())


def _canonicalize_services_and_allocations(
    *,
    master_services: List[Dict[str, Any]],
    categories: List[Dict[str, Any]],
    partner_services: List[Dict[str, Any]],
    deleted_docs: List[Dict[str, Any]],
    orders_with_fin: List[Tuple[Dict[str, Any], Dict[str, Any], str, bool]],
    partner_lookup: Dict[str, Dict[str, Any]],
) -> Tuple[Dict[str, Dict[str, Any]], Dict[str, List[Dict[str, Any]]], Dict[str, Dict[str, Any]]]:
    """Unify Master Catalog + Partner Custom Rate Cards + Order-Recorded Line Items."""
    deleted_tokens: Set[str] = set()
    for d in deleted_docs:
        for val in (d.get("_id"), d.get("serviceId"), d.get("nameLower")):
            tok = _fold_token(val)
            if tok:
                deleted_tokens.add(tok)

    cat_by_token: Dict[str, Dict[str, Any]] = {}
    for c in categories:
        cid = _safe_str(c.get("_id") or c.get("id"))
        cname = _safe_str(c.get("name") or c.get("title") or "Laundry")
        meta = {"id": cid, "name": cname, "icon": _clean_icon(c.get("icon"))}
        if cid:
            cat_by_token[cid.lower()] = meta
            cat_by_token[_fold_token(cid)] = meta
        if cname:
            cat_by_token[cname.lower()] = meta
            cat_by_token[_fold_token(cname)] = meta

    registry: Dict[str, Dict[str, Any]] = {}
    key_index: Dict[str, str] = {}

    def _register_keys(canonical_id: str, *raw_keys: Any) -> None:
        for rk in raw_keys:
            s = _safe_str(rk)
            if not s:
                continue
            key_index[s.lower()] = canonical_id
            folded = _fold_token(s)
            if folded:
                key_index[folded] = canonical_id

    # 1. Seed canonical entries from Master Services (`admin_services`)
    for srv in master_services:
        sid = _safe_str(srv.get("_id") or srv.get("id"))
        sname = _safe_str(srv.get("name") or "Service")
        if _fold_token(sid) in deleted_tokens or _fold_token(sname) in deleted_tokens:
            continue
        cat_id = _safe_str(srv.get("categoryId") or "general")
        cat_meta = cat_by_token.get(cat_id.lower()) or cat_by_token.get(_fold_token(srv.get("category")))
        cat_name = _safe_str(srv.get("category") or (cat_meta["name"] if cat_meta else "Laundry"))
        t_hrs = _parse_sla_hours(srv.get("turnaroundHours") or srv.get("sla"), 24)
        registry[sid] = {
            "id": sid,
            "name": sname,
            "category": cat_name,
            "categoryId": cat_id,
            "unit": _safe_str(srv.get("unit") or "pc"),
            "basePrice": float(srv.get("price") or 0.0),
            "expressPrice": float(srv.get("expressPrice") or 0.0),
            "description": _safe_str(srv.get("description")),
            "turnaroundHours": t_hrs,
            "sla": f"{t_hrs} hrs",
            "status": _safe_str(srv.get("status") or "Active"),
            "image": _safe_str(srv.get("image")),
            "icon": _clean_icon(srv.get("icon"), cat_meta["icon"] if cat_meta else "layers"),
            "popular": bool(srv.get("popular", False)),
            "minQuantity": int(srv.get("minQuantity") or 1),
            "expressAvailable": bool(srv.get("expressAvailable", False)),
            "sourceType": "Master Catalog",
            "canPromoteToMaster": False,
        }
        _register_keys(sid, sid, sname)

    # 2. Index Partner Services (`partner_services`), linking to master or registering Store Custom
    ps_by_canonical: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for ps in partner_services:
        ps_id = _safe_str(ps.get("_id") or ps.get("id"))
        ms_id = _safe_str(ps.get("masterServiceId") or ps.get("serviceId"))
        ps_name = _safe_str(ps.get("name") or "Store Service")
        canon = (
            key_index.get(ms_id.lower())
            or key_index.get(_fold_token(ms_id))
            or key_index.get(ps_name.lower())
            or key_index.get(_fold_token(ps_name))
        )
        if not canon:
            if _fold_token(ps_id) in deleted_tokens or _fold_token(ps_name) in deleted_tokens:
                continue
            canon = ms_id or f"rec-{_fold_token(ps_name) or ps_id}"
            cat_meta = cat_by_token.get(_fold_token(ps.get("categoryId"))) or cat_by_token.get(_fold_token(ps.get("category")))
            cat_name = cat_meta["name"] if cat_meta else (_safe_str(ps.get("category")).replace("-", " ").title() or "Laundry")
            t_hrs = int(ps.get("turnaroundHours") or 24)
            registry[canon] = {
                "id": canon,
                "name": ps_name,
                "category": cat_name,
                "categoryId": _safe_str(ps.get("categoryId") or (cat_meta["id"] if cat_meta else "store-custom")),
                "unit": _safe_str(ps.get("unit") or "pc"),
                "basePrice": float(ps.get("price") or 0.0),
                "expressPrice": 0.0,
                "description": _safe_str(ps.get("description") or f"Partner store rate card item for {ps_name}"),
                "turnaroundHours": t_hrs,
                "sla": f"{t_hrs} hrs",
                "status": "Active" if ps.get("enabled", True) is not False else "Inactive",
                "image": _safe_str(ps.get("image")),
                "icon": cat_meta["icon"] if cat_meta else "layers",
                "popular": False,
                "minQuantity": int(ps.get("minQuantity") or 1),
                "expressAvailable": bool(ps.get("expressAvailable", False)),
                "sourceType": "Store Custom",
                "canPromoteToMaster": True,
            }
        _register_keys(canon, ps_id, ms_id, ps_name)
        ps_by_canonical[canon].append(ps)

    # 3. Walk all orders and allocate each line item cleanly to a canonical service
    order_allocations: Dict[str, List[Dict[str, Any]]] = {}

    for o, rf, _, _ in orders_with_fin:
        oid = _safe_str(o.get("_id") or o.get("id") or o.get("code"))
        raw_items = [it for it in (o.get("items") or []) if isinstance(it, dict)]
        s_label = sanitize_service_label(order=o)

        if not raw_items:
            raw_items = [{
                "name": s_label,
                "qty": 1,
                "unit": "order",
                "price": float(rf.get("grandTotal") or 0.0),
                "subtotal": float(rf.get("grandTotal") or 0.0),
            }]

        # Pre-calculate item subtotals to distribute realized financials without double-counting
        item_subs: List[Tuple[Dict[str, Any], float, float]] = []
        for it in raw_items:
            qty = max(1.0, float(it.get("qty") or it.get("quantity") or 1.0))
            unit_p = float(it.get("price") or it.get("unitPrice") or 0.0)
            sub = float(it.get("subtotal") or it.get("total") or (unit_p * qty))
            item_subs.append((it, qty, max(0.0, sub)))

        basket_sum = sum(sub for _, _, sub in item_subs)
        allocs_by_canon: Dict[str, Dict[str, Any]] = {}

        for idx, (it, qty, sub) in enumerate(item_subs):
            item_name = _safe_str(it.get("name") or it.get("serviceName") or it.get("service") or s_label)
            if not item_name:
                item_name = "Standard Laundry"
            cand_keys = [
                it.get("masterServiceId"),
                it.get("serviceId"),
                it.get("partnerServiceId"),
                it.get("id"),
                item_name,
            ]
            canon = next(
                (
                    key_index.get(_safe_str(ck).lower()) or key_index.get(_fold_token(ck))
                    for ck in cand_keys
                    if _safe_str(ck) and (key_index.get(_safe_str(ck).lower()) or key_index.get(_fold_token(ck)))
                ),
                None,
            )

            if not canon:
                folded_name = _fold_token(item_name) or f"item-{idx}"
                raw_id = _safe_str(it.get("masterServiceId") or it.get("serviceId") or it.get("id"))
                canon = f"rec-{folded_name}"
                # Ensure unique slug even if numeric ids existed earlier
                if canon not in registry:
                    cat_cand = _safe_str(it.get("categoryName") or it.get("category") or it.get("categoryId"))
                    cat_meta = cat_by_token.get(cat_cand.lower()) or cat_by_token.get(_fold_token(cat_cand))
                    cat_name = cat_meta["name"] if cat_meta else (cat_cand or s_label or "Garment Care")
                    unit_val = _safe_str(it.get("unit") or "pc").replace("per ", "")
                    sample_p = float(it.get("price") or 0.0)
                    registry[canon] = {
                        "id": canon,
                        "name": item_name,
                        "category": cat_name,
                        "categoryId": _safe_str(it.get("categoryId") or (cat_meta["id"] if cat_meta else "order-recorded")),
                        "unit": unit_val or "pc",
                        "basePrice": sample_p,
                        "expressPrice": 0.0,
                        "description": f"Recorded live from customer orders ({item_name}). Promote to Master Catalog to configure store sync.",
                        "turnaroundHours": 24,
                        "sla": "24 hrs",
                        "status": "Active",
                        "image": "",
                        "icon": cat_meta["icon"] if cat_meta else "layers",
                        "popular": False,
                        "minQuantity": 1,
                        "expressAvailable": False,
                        "sourceType": "Order Recorded",
                        "canPromoteToMaster": True,
                    }
                _register_keys(canon, item_name, raw_id)

            share = (sub / basket_sum) if basket_sum > 0 else (1.0 / len(item_subs))
            bucket = allocs_by_canon.setdefault(
                canon,
                {
                    "serviceId": canon,
                    "qty": 0.0,
                    "itemSubtotal": 0.0,
                    "gmv": 0.0,
                    "commission": 0.0,
                    "partnerPayout": 0.0,
                    "riderPayout": 0.0,
                    "prices": [],
                },
            )
            bucket["qty"] += qty
            bucket["itemSubtotal"] += sub
            if float(it.get("price") or 0) > 0:
                bucket["prices"].append(float(it.get("price")))
            if rf.get("isRealizedRevenue"):
                bucket["gmv"] = round(bucket["gmv"] + float(rf.get("grandTotal") or 0.0) * share, 2)
                bucket["commission"] = round(bucket["commission"] + float(rf.get("platformCommission") or 0.0) * share, 2)
                bucket["partnerPayout"] = round(bucket["partnerPayout"] + float(rf.get("partnerPayout") or 0.0) * share, 2)
                bucket["riderPayout"] = round(bucket["riderPayout"] + float(rf.get("riderPayout") or 0.0) * share, 2)

        order_allocations[oid] = list(allocs_by_canon.values())

    return registry, ps_by_canonical, order_allocations


async def build_services_command_dataset(
    *,
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    city: str = "all",
    pincode: str = "all",
    category: str = "all",
    partner_id: str = "all",
    source: str = "all",
    status_filter: str = "all",
    q: str = "",
) -> Dict[str, Any]:
    (
        master_services_raw,
        categories_raw,
        partner_services_raw,
        deleted_docs_raw,
        orders_raw,
        fin_raw,
        stl_raw,
        partners_raw,
        cities_raw,
        rides_raw,
        rider_profiles_raw,
        riders_tbl_raw,
        rider_users_raw,
        order_reviews_raw,
        partner_reviews_raw,
    ) = await asyncio.gather(
        database.find_many("admin_services"),
        category_repository.list(),
        database.find_many("partner_services"),
        database.find_many("admin_deleted_services"),
        database.find_sorted("customer_orders", {}, sort=[("createdAt", -1)]),
        database.find_many("order_financials"),
        database.find_many("order_settlements"),
        admin_partner_repository._get_raw_partners(),
        database.find_many("admin_cities"),
        database.find_many("rides"),
        database.find_many("rider_profiles"),
        database.find_many("riders"),
        database.find_many("users", {"role": "rider"}),
        database.find_many("order_reviews"),
        database.find_many("partner_reviews"),
    )

    fin_by_oid = {str(f.get("orderId") or f.get("_id")): f for f in (fin_raw or []) if (f.get("orderId") or f.get("_id"))}
    stl_by_oid = {str(s.get("orderId")): s for s in (stl_raw or []) if s.get("orderId")}

    partner_lookup: Dict[str, Dict[str, Any]] = {}
    unique_partners: Dict[str, Dict[str, Any]] = {}
    for p in (partners_raw or []):
        pid = _safe_str(p.get("partnerId") or p.get("id") or p.get("_id"))
        if pid:
            unique_partners[pid] = p
        for var in partner_id_variants(p):
            partner_lookup[var] = p
            partner_lookup[var.upper()] = p

    rides_by_oid: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for rd in (rides_raw or []):
        for key in (_safe_str(rd.get("orderId")), _safe_str(rd.get("orderCode"))):
            if key:
                rides_by_oid[key].append(rd)
                rides_by_oid[key.lower()].append(rd)

    rider_lookup = _build_rider_lookup(rider_profiles_raw or [], riders_tbl_raw or [], rider_users_raw or [])

    # Review index by orderId/orderCode
    reviews_by_oid: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for rv in list(order_reviews_raw or []) + list(partner_reviews_raw or []):
        rating_val = rv.get("serviceRating") or rv.get("storeRating") or rv.get("rating") or rv.get("customerRating")
        if rating_val is None:
            continue
        review_item = {
            "id": _safe_str(rv.get("_id") or rv.get("id")),
            "orderId": _safe_str(rv.get("orderId")),
            "orderCode": _safe_str(rv.get("orderCode")),
            "rating": float(rating_val),
            "comment": _safe_str(rv.get("storeFeedback") or rv.get("comment") or rv.get("customerFeedback")),
            "tags": list(rv.get("storeTags") or rv.get("tags") or []),
            "author": _safe_str(rv.get("authorName") or rv.get("riderName") or "Verified User"),
            "role": _safe_str(rv.get("sourceRole") or rv.get("authorRole") or "customer"),
            "createdAt": _safe_str(rv.get("createdAt")),
        }
        for k in (review_item["orderId"], review_item["orderCode"]):
            if k:
                reviews_by_oid[k.lower()].append(review_item)

    start_ymd, end_ymd = resolve_date_bounds(
        FinanceV2Filters(timeframe=timeframe, date_from=date_from, date_to=date_to)
    )

    orders_with_fin: List[Tuple[Dict[str, Any], Dict[str, Any], str, bool]] = []
    all_cities_set: Set[str] = {
        _safe_str(c.get("name")) for c in (cities_raw or []) if _safe_str(c.get("name"))
    }
    all_pins_set: Set[str] = set()
    for c in (cities_raw or []):
        for pin_val in (c.get("pincodes") or c.get("serviceablePincodes") or []):
            s = _safe_str(pin_val)
            if s:
                all_pins_set.add(s)

    seen_orders: Set[str] = set()
    for o in (orders_raw or []):
        if _is_synthetic_order(o):
            continue
        oid = _safe_str(o.get("_id") or o.get("id") or o.get("code"))
        if not oid or oid in seen_orders:
            continue
        seen_orders.add(oid)
        opid = _extract_order_partner_id(o)
        p_doc = partner_lookup.get(opid) or partner_lookup.get(opid.upper())
        rf = _compute_real_order_financials(
            o,
            fin_doc=fin_by_oid.get(oid),
            settlement_doc=stl_by_oid.get(oid),
            partner_doc=p_doc,
        )
        ymd = to_ist_date_str(o.get("createdAt") or o.get("created_at") or o.get("placedAt")) or ""
        o_city, o_pin, _, _ = _extract_order_area_and_pin(o, p_doc)
        if o_city and o_city != "Unknown":
            all_cities_set.add(o_city)
        if re.fullmatch(r"[1-9]\d{5}", o_pin):
            all_pins_set.add(o_pin)
        in_window = date_in_range(ymd or None, start_ymd, end_ymd)
        orders_with_fin.append((o, rf, ymd, in_window))

    registry, ps_by_canonical, order_allocations = _canonicalize_services_and_allocations(
        master_services=list(master_services_raw or []),
        categories=list(categories_raw or []),
        partner_services=list(partner_services_raw or []),
        deleted_docs=list(deleted_docs_raw or []),
        orders_with_fin=orders_with_fin,
        partner_lookup=partner_lookup,
    )

    # Filter predicates on orders
    city_filter_low = _safe_str(city).lower()
    pin_filter_low = _safe_str(pincode).lower()
    partner_filter_vars = set()
    if partner_id and partner_id.lower() != "all":
        p_match = partner_lookup.get(partner_id) or partner_lookup.get(partner_id.upper()) or {}
        partner_filter_vars = {v.lower() for v in partner_id_variants(p_match, partner_id)}

    scoped_orders: List[Tuple[Dict[str, Any], Dict[str, Any], str, Optional[Dict[str, Any]], str, str, str, str]] = []
    for o, rf, ymd, in_window in orders_with_fin:
        if not in_window:
            continue
        opid = _extract_order_partner_id(o)
        p_doc = partner_lookup.get(opid) or partner_lookup.get(opid.upper())
        o_city, o_pin, o_area, pin_src = _extract_order_area_and_pin(o, p_doc)
        if city_filter_low and city_filter_low != "all" and o_city.lower() != city_filter_low:
            continue
        if pin_filter_low and pin_filter_low != "all" and o_pin.lower() != pin_filter_low:
            continue
        if partner_filter_vars and opid.lower() not in partner_filter_vars:
            continue
        scoped_orders.append((o, rf, ymd, p_doc, o_city, o_pin, o_area, pin_src))

    cat_filter_low = _safe_str(category).lower()
    source_filter_low = _safe_str(source).lower()
    status_filter_low = _safe_str(status_filter).lower()
    q_low = _safe_str(q).lower()

    # Global accumulators across matching service allocations
    global_daily: Dict[str, Dict[str, Any]] = {}
    global_category_rev: Dict[str, Dict[str, Any]] = {}
    global_areas: Dict[Tuple[str, str], Dict[str, Any]] = {}
    global_partners: Dict[str, Dict[str, Any]] = {}
    global_riders: Dict[str, Dict[str, Any]] = {}
    global_customers: Dict[str, Dict[str, Any]] = {}

    total_realized_gmv = 0.0
    total_commission = 0.0
    total_units_sold = 0.0
    total_orders_seen: Set[str] = set()
    delivered_orders_seen: Set[str] = set()
    seen_scoped_orders_for_customer: Set[Tuple[str, str]] = set()

    # Per-service accumulators
    svc_acc: Dict[str, Dict[str, Any]] = {
        sid: {
            "gmv": 0.0,
            "commission": 0.0,
            "partnerEarnings": 0.0,
            "riderEarnings": 0.0,
            "unitsSold": 0.0,
            "deliveredUnits": 0.0,
            "inFlightUnits": 0.0,
            "totalOrders": 0,
            "completedOrders": 0,
            "inProgressOrders": 0,
            "cancelledOrders": 0,
            "refundedOrders": 0,
            "stageFunnel": {"placed": 0, "pickedUp": 0, "processing": 0, "delivered": 0, "cancelled": 0, "refunded": 0},
            "areas": {},
            "customers": {},
            "riders": {},
            "partners": {},
            "daily": {},
            "reviews": [],
            "reviewSeen": set(),
            "recentOrders": [],
            "observedPrices": [],
        }
        for sid in registry
    }

    total_partners_count = len(unique_partners)

    for o, rf, ymd, p_doc, o_city, o_pin, o_area, pin_src in scoped_orders:
        oid = _safe_str(o.get("_id") or o.get("id") or o.get("code"))
        ocode = _safe_str(o.get("code") or f"QP-{oid[:6]}")
        raw_st = _safe_str(o.get("status")).lower()
        allocs = order_allocations.get(oid) or []
        cust_id, cust_name, cust_phone = _extract_order_customer(o)
        opid = _extract_order_partner_id(o)
        canon_pid = _safe_str((p_doc or {}).get("partnerId") or (p_doc or {}).get("id") or (p_doc or {}).get("_id") or opid)
        pname = _safe_str((p_doc or {}).get("businessName") or (p_doc or {}).get("name") or (o.get("partner") or {}).get("name") or "Partner Store")
        ptrack, uses_own = resolve_partner_track(o, p_doc or {})

        order_rides = rides_by_oid.get(oid) or rides_by_oid.get(ocode) or rides_by_oid.get(oid.lower()) or []
        rider_legs = _extract_order_rider_legs(o, order_rides, rider_lookup, p_doc, rf)
        order_reviews = reviews_by_oid.get(oid.lower()) or reviews_by_oid.get(ocode.lower()) or []

        is_delivered = raw_st in ("delivered", "delivery_otp_verified")
        is_cancelled = bool(rf.get("isCancelled"))
        is_refunded = bool(rf.get("isRefunded"))
        is_live = not is_delivered and not is_cancelled and not is_refunded
        is_realized = bool(rf.get("isRealizedRevenue"))

        matching_order_allocs: List[Dict[str, Any]] = []
        for al in allocs:
            s_meta = registry.get(al["serviceId"])
            if not s_meta:
                continue
            if cat_filter_low and cat_filter_low != "all":
                if s_meta["category"].lower() != cat_filter_low and s_meta["categoryId"].lower() != cat_filter_low:
                    continue
            if source_filter_low and source_filter_low != "all":
                norm_src = _fold_token(s_meta["sourceType"])
                if source_filter_low not in (norm_src, s_meta["sourceType"].lower()):
                    if not (source_filter_low == "master" and norm_src == "master-catalog"):
                        if not (source_filter_low == "store_custom" and norm_src == "store-custom"):
                            if not (source_filter_low == "order_recorded" and norm_src == "order-recorded"):
                                continue
            if status_filter_low and status_filter_low != "all" and s_meta["status"].lower() != status_filter_low:
                continue
            if q_low:
                hay = f"{s_meta['id']} {s_meta['name']} {s_meta['category']} {s_meta['unit']} {o_city} {o_pin} {o_area} {pname}".lower()
                if q_low not in hay:
                    continue
            matching_order_allocs.append(al)

        if not matching_order_allocs:
            continue

        total_orders_seen.add(oid)
        if is_delivered:
            delivered_orders_seen.add(oid)

        order_units_in_scope = sum(float(a["qty"]) for a in matching_order_allocs)
        order_gmv_in_scope = round(sum(float(a["gmv"]) for a in matching_order_allocs), 2)
        order_comm_in_scope = round(sum(float(a["commission"]) for a in matching_order_allocs), 2)
        order_prt_in_scope = round(sum(float(a["partnerPayout"]) for a in matching_order_allocs), 2)

        total_realized_gmv = round(total_realized_gmv + order_gmv_in_scope, 2)
        total_commission = round(total_commission + order_comm_in_scope, 2)
        if not is_cancelled and not is_refunded:
            total_units_sold = round(total_units_sold + order_units_in_scope, 2)

        # Daily global chart point
        if ymd:
            dp = global_daily.setdefault(ymd, {"date": ymd, "orders": 0, "revenue": 0.0, "units": 0.0, "customers": set()})
            dp["orders"] += 1
            dp["revenue"] = round(dp["revenue"] + order_gmv_in_scope, 2)
            if not is_cancelled and not is_refunded:
                dp["units"] = round(dp["units"] + order_units_in_scope, 2)
            dp["customers"].add(cust_id)

        # Global customer aggregation
        if (cust_id, oid) not in seen_scoped_orders_for_customer:
            seen_scoped_orders_for_customer.add((cust_id, oid))
            g_cust = global_customers.setdefault(
                cust_id,
                {
                    "customerId": cust_id,
                    "name": cust_name,
                    "phone": cust_phone,
                    "city": o_city,
                    "pincode": o_pin,
                    "ordersCount": 0,
                    "unitsBought": 0.0,
                    "gmv": 0.0,
                    "lastOrderAt": _safe_str(o.get("createdAt") or o.get("created_at")),
                    "serviceCounts": defaultdict(int),
                },
            )
            g_cust["ordersCount"] += 1
            if not is_cancelled and not is_refunded:
                g_cust["unitsBought"] = round(g_cust["unitsBought"] + order_units_in_scope, 2)
            g_cust["gmv"] = round(g_cust["gmv"] + order_gmv_in_scope, 2)
            for al in matching_order_allocs:
                g_cust["serviceCounts"][registry[al["serviceId"]]["name"]] += 1

        # Global area / pincode aggregation
        area_key = (o_pin, o_city)
        g_area = global_areas.setdefault(
            area_key,
            {
                "pincode": o_pin,
                "city": o_city,
                "areaLabel": o_area,
                "pinSource": pin_src,
                "unitsSold": 0.0,
                "ordersCount": 0,
                "deliveredOrders": 0,
                "gmv": 0.0,
                "commission": 0.0,
                "customers": set(),
                "partners": set(),
                "serviceScores": defaultdict(float),
            },
        )
        g_area["ordersCount"] += 1
        if is_delivered:
            g_area["deliveredOrders"] += 1
        if not is_cancelled and not is_refunded:
            g_area["unitsSold"] = round(g_area["unitsSold"] + order_units_in_scope, 2)
        g_area["gmv"] = round(g_area["gmv"] + order_gmv_in_scope, 2)
        g_area["commission"] = round(g_area["commission"] + order_comm_in_scope, 2)
        g_area["customers"].add(cust_id)
        if canon_pid:
            g_area["partners"].add(canon_pid)

        # Global partner aggregation
        if canon_pid:
            g_prt = global_partners.setdefault(
                canon_pid,
                {
                    "partnerId": format_partner_id(canon_pid) if not canon_pid.startswith("PRT-") else canon_pid,
                    "rawPartnerId": canon_pid,
                    "businessName": pname,
                    "city": _safe_str((p_doc or {}).get("city") or o_city),
                    "pincode": _safe_str((p_doc or {}).get("pincode") or o_pin),
                    "track": ptrack,
                    "fleetMode": "Partner Own Fleet" if uses_own else "QuickPress Fleet",
                    "unitsSold": 0.0,
                    "ordersCount": 0,
                    "deliveredOrders": 0,
                    "gmv": 0.0,
                    "partnerEarnings": 0.0,
                    "commission": 0.0,
                    "rating": float((p_doc or {}).get("rating") or 4.9),
                    "servicesSold": set(),
                    "serviceScores": defaultdict(float),
                },
            )
            g_prt["ordersCount"] += 1
            if is_delivered:
                g_prt["deliveredOrders"] += 1
            if not is_cancelled and not is_refunded:
                g_prt["unitsSold"] = round(g_prt["unitsSold"] + order_units_in_scope, 2)
            g_prt["gmv"] = round(g_prt["gmv"] + order_gmv_in_scope, 2)
            g_prt["partnerEarnings"] = round(g_prt["partnerEarnings"] + order_prt_in_scope, 2)
            g_prt["commission"] = round(g_prt["commission"] + order_comm_in_scope, 2)
            for al in matching_order_allocs:
                s_nm = registry[al["serviceId"]]["name"]
                g_prt["servicesSold"].add(al["serviceId"])
                g_prt["serviceScores"][s_nm] += float(al["gmv"]) + float(al["qty"]) * 0.01

        # Global rider aggregation
        for rl in rider_legs:
            cid = rl["canonicalId"]
            g_rdr = global_riders.setdefault(
                cid,
                {
                    "riderId": rl["riderId"],
                    "name": rl["name"],
                    "phone": rl["phone"],
                    "fleetType": rl["fleetType"],
                    "employerPartnerName": rl["employerPartnerName"],
                    "vehicle": rl["vehicle"],
                    "plate": rl["plate"],
                    "rating": rl["rating"],
                    "liveState": rl["liveState"],
                    "ordersHandled": 0,
                    "deliveredOrders": 0,
                    "pickupLegs": 0,
                    "deliveryLegs": 0,
                    "unitsCarried": 0.0,
                    "earnings": 0.0,
                    "serviceCounts": defaultdict(int),
                },
            )
            g_rdr["ordersHandled"] += 1
            if is_delivered:
                g_rdr["deliveredOrders"] += 1
            if rl["pickupLeg"]:
                g_rdr["pickupLegs"] += 1
            if rl["deliveryLeg"]:
                g_rdr["deliveryLegs"] += 1
            if not is_cancelled and not is_refunded:
                g_rdr["unitsCarried"] = round(g_rdr["unitsCarried"] + order_units_in_scope, 2)
            g_rdr["earnings"] = round(g_rdr["earnings"] + float(rl["earning"] or 0.0), 2)
            for al in matching_order_allocs:
                g_rdr["serviceCounts"][registry[al["serviceId"]]["name"]] += 1

        # Per-service exact attribution
        for al in matching_order_allocs:
            sid = al["serviceId"]
            s_meta = registry[sid]
            acc = svc_acc[sid]

            acc["totalOrders"] += 1
            acc["observedPrices"].extend(al["prices"])
            if is_delivered:
                acc["completedOrders"] += 1
            elif is_cancelled:
                acc["cancelledOrders"] += 1
            elif is_refunded:
                acc["refundedOrders"] += 1
            else:
                acc["inProgressOrders"] += 1

            if is_realized:
                acc["gmv"] = round(acc["gmv"] + float(al["gmv"]), 2)
                acc["commission"] = round(acc["commission"] + float(al["commission"]), 2)
                acc["partnerEarnings"] = round(acc["partnerEarnings"] + float(al["partnerPayout"]), 2)
                acc["riderEarnings"] = round(acc["riderEarnings"] + float(al["riderPayout"]), 2)

            if not is_cancelled and not is_refunded:
                acc["unitsSold"] = round(acc["unitsSold"] + float(al["qty"]), 2)
                if is_delivered:
                    acc["deliveredUnits"] = round(acc["deliveredUnits"] + float(al["qty"]), 2)
                else:
                    acc["inFlightUnits"] = round(acc["inFlightUnits"] + float(al["qty"]), 2)

            # Stage funnel
            if raw_st in ("placed", "pending", "pending_partner_acceptance", "partner_accepted", "rider_searching", "rider_assigned", "pickup_rider_assigning"):
                acc["stageFunnel"]["placed"] += 1
            elif raw_st in ("picked_up", "pickup_otp_verified", "at_store"):
                acc["stageFunnel"]["pickedUp"] += 1
            elif raw_st in ("processing", "washing", "dry_cleaning", "ironing", "ready", "ready_for_delivery", "dispatch_otp_verified", "out_for_delivery", "delivery_otp_pending", "delivery_rider_reassigning"):
                acc["stageFunnel"]["processing"] += 1
            elif is_delivered:
                acc["stageFunnel"]["delivered"] += 1
            elif is_refunded:
                acc["stageFunnel"]["refunded"] += 1
            elif is_cancelled:
                acc["stageFunnel"]["cancelled"] += 1

            # Category donut accumulation
            g_cat = global_category_rev.setdefault(
                s_meta["category"],
                {"label": s_meta["category"], "value": 0.0, "orders": 0, "units": 0.0},
            )
            g_cat["orders"] += 1
            g_cat["value"] = round(g_cat["value"] + float(al["gmv"]), 2)
            if not is_cancelled and not is_refunded:
                g_cat["units"] = round(g_cat["units"] + float(al["qty"]), 2)

            # Service area score
            g_area["serviceScores"][s_meta["name"]] += float(al["gmv"]) + float(al["qty"]) * 0.01

            # Per-service area & pin
            s_area = acc["areas"].setdefault(
                (o_pin, o_city),
                {
                    "pincode": o_pin,
                    "city": o_city,
                    "areaLabel": o_area,
                    "pinSource": pin_src,
                    "totalOrders": 0,
                    "completedOrders": 0,
                    "unitsSold": 0.0,
                    "grossRevenue": 0.0,
                    "customers": set(),
                },
            )
            s_area["totalOrders"] += 1
            if is_delivered:
                s_area["completedOrders"] += 1
            if not is_cancelled and not is_refunded:
                s_area["unitsSold"] = round(s_area["unitsSold"] + float(al["qty"]), 2)
            s_area["grossRevenue"] = round(s_area["grossRevenue"] + float(al["gmv"]), 2)
            s_area["customers"].add(cust_id)

            # Per-service customer reach ("Kitne logo ne liya")
            s_cust = acc["customers"].setdefault(
                cust_id,
                {
                    "customerId": cust_id,
                    "name": cust_name,
                    "phone": cust_phone,
                    "city": o_city,
                    "pincode": o_pin,
                    "ordersCount": 0,
                    "unitsBought": 0.0,
                    "totalSpent": 0.0,
                    "lastOrderAt": _safe_str(o.get("createdAt") or o.get("created_at")),
                },
            )
            s_cust["ordersCount"] += 1
            if not is_cancelled and not is_refunded:
                s_cust["unitsBought"] = round(s_cust["unitsBought"] + float(al["qty"]), 2)
            s_cust["totalSpent"] = round(s_cust["totalSpent"] + float(al["gmv"]), 2)

            # Per-service rider attribution ("Kis rider ne sabse jada order liye")
            for rl in rider_legs:
                cid = rl["canonicalId"]
                s_rdr = acc["riders"].setdefault(
                    cid,
                    {
                        "riderId": rl["riderId"],
                        "name": rl["name"],
                        "phone": rl["phone"],
                        "fleetType": rl["fleetType"],
                        "employerPartnerName": rl["employerPartnerName"],
                        "vehicle": rl["vehicle"],
                        "plate": rl["plate"],
                        "rating": rl["rating"],
                        "liveState": rl["liveState"],
                        "tripsForThisService": 0,
                        "deliveredOrders": 0,
                        "pickupLegs": 0,
                        "deliveryLegs": 0,
                        "unitsCarried": 0.0,
                        "earningsForThisService": 0.0,
                    },
                )
                s_rdr["tripsForThisService"] += 1
                if is_delivered:
                    s_rdr["deliveredOrders"] += 1
                if rl["pickupLeg"]:
                    s_rdr["pickupLegs"] += 1
                if rl["deliveryLeg"]:
                    s_rdr["deliveryLegs"] += 1
                if not is_cancelled and not is_refunded:
                    s_rdr["unitsCarried"] = round(s_rdr["unitsCarried"] + float(al["qty"]), 2)
                if al["gmv"] > 0 and rf.get("grandTotal", 0) > 0:
                    prop = float(al["gmv"]) / float(rf["grandTotal"])
                    s_rdr["earningsForThisService"] = round(s_rdr["earningsForThisService"] + float(rl["earning"] or 0.0) * prop, 2)

            # Per-service partner breakdown
            if canon_pid:
                s_prt = acc["partners"].setdefault(
                    canon_pid,
                    {
                        "partnerId": format_partner_id(canon_pid) if not canon_pid.startswith("PRT-") else canon_pid,
                        "partnerName": pname,
                        "city": _safe_str((p_doc or {}).get("city") or o_city),
                        "ordersCount": 0,
                        "deliveredOrders": 0,
                        "unitsSold": 0.0,
                        "revenue": 0.0,
                        "commission": 0.0,
                    },
                )
                s_prt["ordersCount"] += 1
                if is_delivered:
                    s_prt["deliveredOrders"] += 1
                if not is_cancelled and not is_refunded:
                    s_prt["unitsSold"] = round(s_prt["unitsSold"] + float(al["qty"]), 2)
                s_prt["revenue"] = round(s_prt["revenue"] + float(al["gmv"]), 2)
                s_prt["commission"] = round(s_prt["commission"] + float(al["commission"]), 2)

            # Per-service daily trajectory
            if ymd:
                s_dp = acc["daily"].setdefault(ymd, {"date": ymd, "orders": 0, "revenue": 0.0, "units": 0.0})
                s_dp["orders"] += 1
                s_dp["revenue"] = round(s_dp["revenue"] + float(al["gmv"]), 2)
                if not is_cancelled and not is_refunded:
                    s_dp["units"] = round(s_dp["units"] + float(al["qty"]), 2)

            # Reviews & recent orders
            for rv in order_reviews:
                rkey = rv["id"] or f"{ocode}:{rv['author']}"
                if rkey not in acc["reviewSeen"]:
                    acc["reviewSeen"].add(rkey)
                    acc["reviews"].append({**rv, "customer": cust_name, "partner": pname})

            if len(acc["recentOrders"]) < 60:
                acc["recentOrders"].append({
                    "id": oid,
                    "code": ocode,
                    "customer": cust_name,
                    "customerId": cust_id,
                    "partner": pname,
                    "partnerId": format_partner_id(canon_pid) if canon_pid and not canon_pid.startswith("PRT-") else canon_pid,
                    "rider": rider_legs[0]["name"] if rider_legs else "Unassigned",
                    "riderId": rider_legs[0]["riderId"] if rider_legs else "",
                    "city": o_city,
                    "pincode": o_pin,
                    "units": round(float(al["qty"]), 2),
                    "amount": round(float(al["gmv"] if is_realized else rf.get("grandTotal") or al["itemSubtotal"]), 2),
                    "status": raw_st,
                    "placedAt": _safe_str(o.get("createdAt") or o.get("created_at")),
                })

    # Assemble enriched ServiceIntelligence objects for all matching catalog/recorded items
    services_rows: List[Dict[str, Any]] = []
    for sid, s_meta in registry.items():
        if cat_filter_low and cat_filter_low != "all":
            if s_meta["category"].lower() != cat_filter_low and s_meta["categoryId"].lower() != cat_filter_low:
                continue
        if source_filter_low and source_filter_low != "all":
            norm_src = _fold_token(s_meta["sourceType"])
            if source_filter_low not in (norm_src, s_meta["sourceType"].lower()):
                if not (source_filter_low == "master" and norm_src == "master-catalog"):
                    if not (source_filter_low == "store_custom" and norm_src == "store-custom"):
                        if not (source_filter_low == "order_recorded" and norm_src == "order-recorded"):
                            continue
        if status_filter_low and status_filter_low != "all" and s_meta["status"].lower() != status_filter_low:
            continue
        acc = svc_acc[sid]
        if q_low:
            hay = f"{s_meta['id']} {s_meta['name']} {s_meta['category']} {s_meta['unit']} {s_meta['sourceType']}".lower()
            if q_low not in hay and acc["totalOrders"] == 0:
                continue

        # Merge partner_services + partner orders for offeringPartners
        offering_by_pid: Dict[str, Dict[str, Any]] = {}
        for ps in ps_by_canonical.get(sid, []):
            raw_pid = _safe_str(ps.get("partnerId"))
            p_doc = partner_lookup.get(raw_pid) or partner_lookup.get(raw_pid.upper()) or {}
            canon_pid = _safe_str(p_doc.get("partnerId") or p_doc.get("id") or raw_pid)
            if not canon_pid:
                continue
            p_ord_stat = acc["partners"].get(canon_pid) or {}
            offering_by_pid[canon_pid] = {
                "id": _safe_str(ps.get("_id") or ps.get("id")),
                "partnerId": format_partner_id(canon_pid) if not canon_pid.startswith("PRT-") else canon_pid,
                "partnerName": _safe_str(p_doc.get("businessName") or p_doc.get("name") or ps.get("partnerName") or "Partner Store"),
                "city": _safe_str(p_doc.get("city") or ps.get("city") or "—"),
                "price": float(ps.get("price") or s_meta["basePrice"]),
                "basePrice": float(s_meta["basePrice"]),
                "turnaroundHours": int(ps.get("turnaroundHours") or s_meta["turnaroundHours"]),
                "expressAvailable": bool(ps.get("expressAvailable", False)),
                "status": _safe_str(ps.get("status") or ("Active" if ps.get("enabled", True) else "Disabled")),
                "enabled": bool(ps.get("enabled", True)),
                "ordersCount": int(p_ord_stat.get("ordersCount") or 0),
                "unitsSold": round(float(p_ord_stat.get("unitsSold") or 0.0), 2),
                "revenue": round(float(p_ord_stat.get("revenue") or 0.0), 2),
                "commission": round(float(p_ord_stat.get("commission") or 0.0), 2),
            }
        for canon_pid, p_stat in acc["partners"].items():
            if canon_pid not in offering_by_pid:
                offering_by_pid[canon_pid] = {
                    "id": "",
                    "partnerId": p_stat["partnerId"],
                    "partnerName": p_stat["partnerName"],
                    "city": p_stat["city"] or "—",
                    "price": round(float(acc["observedPrices"][0]) if acc["observedPrices"] else float(s_meta["basePrice"]), 2),
                    "basePrice": float(s_meta["basePrice"]),
                    "turnaroundHours": int(s_meta["turnaroundHours"]),
                    "expressAvailable": bool(s_meta["expressAvailable"]),
                    "status": "Active",
                    "enabled": True,
                    "ordersCount": int(p_stat["ordersCount"]),
                    "unitsSold": round(float(p_stat["unitsSold"]), 2),
                    "revenue": round(float(p_stat["revenue"]), 2),
                    "commission": round(float(p_stat["commission"]), 2),
                }

        offering_partners = sorted(
            offering_by_pid.values(),
            key=lambda x: (x["revenue"], x["ordersCount"], x["unitsSold"]),
            reverse=True,
        )

        price_vals = [float(op["price"]) for op in offering_partners if float(op["price"]) > 0]
        if not price_vals:
            price_vals = [float(p) for p in acc["observedPrices"] if float(p) > 0]
        price_spread = {
            "min": round(min(price_vals), 2) if price_vals else float(s_meta["basePrice"]),
            "avg": round(sum(price_vals) / len(price_vals), 2) if price_vals else float(s_meta["basePrice"]),
            "max": round(max(price_vals), 2) if price_vals else float(s_meta["basePrice"]),
        }

        customers_list = sorted(
            [
                {
                    **c,
                    "unitsBought": round(float(c["unitsBought"]), 2),
                    "totalSpent": round(float(c["totalSpent"]), 2),
                    "isRepeat": int(c["ordersCount"]) >= 2,
                }
                for c in acc["customers"].values()
            ],
            key=lambda x: (x["totalSpent"], x["ordersCount"], x["unitsBought"]),
            reverse=True,
        )
        unique_cust_cnt = len(customers_list)
        repeat_cust_cnt = sum(1 for c in customers_list if c["isRepeat"])
        repeat_rate_pct = round((repeat_cust_cnt / unique_cust_cnt) * 100.0, 1) if unique_cust_cnt > 0 else 0.0

        riders_list = sorted(
            list(acc["riders"].values()),
            key=lambda x: (x["tripsForThisService"], x["deliveredOrders"], x["unitsCarried"], x["earningsForThisService"]),
            reverse=True,
        )

        area_pins_list = sorted(
            [
                {
                    "pincode": a["pincode"],
                    "city": a["city"],
                    "areaLabel": a["areaLabel"],
                    "pinSource": a["pinSource"],
                    "totalOrders": a["totalOrders"],
                    "completedOrders": a["completedOrders"],
                    "unitsSold": round(float(a["unitsSold"]), 2),
                    "grossRevenue": round(float(a["grossRevenue"]), 2),
                    "uniqueCustomers": len(a["customers"]),
                }
                for a in acc["areas"].values()
            ],
            key=lambda x: (x["grossRevenue"], x["unitsSold"], x["totalOrders"]),
            reverse=True,
        )

        # Compatibility summary grouped by city
        city_rollups: Dict[str, Dict[str, Any]] = {}
        for ap in area_pins_list:
            cr = city_rollups.setdefault(ap["city"], {"city": ap["city"], "totalOrders": 0, "completedOrders": 0, "grossRevenue": 0.0})
            cr["totalOrders"] += ap["totalOrders"]
            cr["completedOrders"] += ap["completedOrders"]
            cr["grossRevenue"] = round(cr["grossRevenue"] + ap["grossRevenue"], 2)

        reviews_sorted = sorted(acc["reviews"], key=lambda r: r.get("createdAt") or "", reverse=True)
        avg_rating = (
            round(sum(float(r["rating"]) for r in reviews_sorted) / len(reviews_sorted), 2)
            if reviews_sorted
            else 5.0
        )

        delivered_count = acc["completedOrders"]
        aov = round(acc["gmv"] / delivered_count, 2) if delivered_count > 0 else round(price_spread["avg"], 2)
        partner_stores_cnt = len(offering_partners)
        adoption_pct = round((partner_stores_cnt / total_partners_count) * 100.0, 1) if total_partners_count > 0 else 0.0

        top_pin_row = area_pins_list[0] if area_pins_list else None
        top_prt_row = offering_partners[0] if offering_partners else None
        top_rdr_row = riders_list[0] if riders_list else None

        daily_trend = sorted(acc["daily"].values(), key=lambda x: x["date"])

        services_rows.append({
            **s_meta,
            "priceSpread": price_spread,
            "stageFunnel": acc["stageFunnel"],
            "areaStats": sorted(city_rollups.values(), key=lambda x: x["grossRevenue"], reverse=True),
            "areaPincodes": area_pins_list,
            "syncHealth": {
                "inAdminDb": s_meta["sourceType"] == "Master Catalog",
                "inPublicCatalog": s_meta["status"].lower() == "active",
                "partnerRateCardsCount": len(ps_by_canonical.get(sid, [])),
            },
            "financials": {
                "grossRevenue": round(acc["gmv"], 2),
                "platformCommission": round(acc["commission"], 2),
                "partnerEarnings": round(acc["partnerEarnings"], 2),
                "riderEarnings": round(acc["riderEarnings"], 2),
                "totalOrders": acc["totalOrders"],
                "completedOrders": delivered_count,
                "inProgressOrders": acc["inProgressOrders"],
                "cancelledOrders": acc["cancelledOrders"],
                "refundedOrders": acc["refundedOrders"],
                "aov": aov,
            },
            "unitsSold": round(acc["unitsSold"], 2),
            "deliveredUnits": round(acc["deliveredUnits"], 2),
            "inFlightUnits": round(acc["inFlightUnits"], 2),
            "uniqueCustomersCount": unique_cust_cnt,
            "repeatCustomersCount": repeat_cust_cnt,
            "repeatRatePct": repeat_rate_pct,
            "avgRating": avg_rating,
            "reviewsCount": len(reviews_sorted),
            "topAreaPin": f"{top_pin_row['pincode']} · {top_pin_row['city']}" if top_pin_row else "—",
            "topAreaLocality": top_pin_row["areaLabel"] if top_pin_row else "—",
            "topPartnerId": top_prt_row["partnerId"] if top_prt_row else "",
            "topPartnerName": top_prt_row["partnerName"] if top_prt_row else "—",
            "topRiderId": top_rdr_row["riderId"] if top_rdr_row else "",
            "topRiderName": top_rdr_row["name"] if top_rdr_row else "—",
            "topRiderOrders": int(top_rdr_row["tripsForThisService"]) if top_rdr_row else 0,
            "partnerStoresCount": partner_stores_cnt,
            "totalPartnerStores": total_partners_count,
            "partnerAdoptionRate": adoption_pct,
            "assignedRiders": riders_list,
            "offeringPartners": offering_partners,
            "customerLeaderboard": customers_list,
            "dailyTrend": daily_trend,
            "reviews": reviews_sorted[:30],
            "recentOrders": sorted(acc["recentOrders"], key=lambda x: x.get("placedAt") or "", reverse=True)[:40],
        })

    services_rows.sort(
        key=lambda s: (s["financials"]["grossRevenue"], s["unitsSold"], s["financials"]["totalOrders"]),
        reverse=True,
    )

    # Finalize Leaderboards
    area_leaderboard: List[Dict[str, Any]] = []
    for a in global_areas.values():
        top_svc = max(a["serviceScores"].items(), key=lambda kv: kv[1])[0] if a["serviceScores"] else "—"
        area_leaderboard.append({
            "pincode": a["pincode"],
            "city": a["city"],
            "areaLabel": a["areaLabel"],
            "pinSource": a["pinSource"],
            "unitsSold": round(float(a["unitsSold"]), 2),
            "ordersCount": a["ordersCount"],
            "deliveredOrders": a["deliveredOrders"],
            "uniqueCustomers": len(a["customers"]),
            "partnerCount": len(a["partners"]),
            "gmv": round(float(a["gmv"]), 2),
            "commission": round(float(a["commission"]), 2),
            "topServiceName": top_svc,
        })
    area_leaderboard.sort(key=lambda x: (x["gmv"], x["unitsSold"], x["ordersCount"]), reverse=True)

    partner_leaderboard: List[Dict[str, Any]] = []
    for p in global_partners.values():
        top_svc = max(p["serviceScores"].items(), key=lambda kv: kv[1])[0] if p["serviceScores"] else "—"
        partner_leaderboard.append({
            "partnerId": p["partnerId"],
            "businessName": p["businessName"],
            "city": p["city"],
            "pincode": p["pincode"] or "—",
            "track": p["track"],
            "fleetMode": p["fleetMode"],
            "servicesCount": len(p["servicesSold"]),
            "unitsSold": round(float(p["unitsSold"]), 2),
            "ordersCount": p["ordersCount"],
            "deliveredOrders": p["deliveredOrders"],
            "gmv": round(float(p["gmv"]), 2),
            "partnerEarnings": round(float(p["partnerEarnings"]), 2),
            "commission": round(float(p["commission"]), 2),
            "rating": round(float(p["rating"]), 2),
            "topServiceName": top_svc,
        })
    partner_leaderboard.sort(key=lambda x: (x["gmv"], x["ordersCount"], x["unitsSold"]), reverse=True)

    rider_leaderboard: List[Dict[str, Any]] = []
    for r in global_riders.values():
        top_svc = max(r["serviceCounts"].items(), key=lambda kv: kv[1])[0] if r["serviceCounts"] else "—"
        rider_leaderboard.append({
            "riderId": r["riderId"],
            "name": r["name"],
            "phone": r["phone"],
            "fleetType": r["fleetType"],
            "employerPartnerName": r["employerPartnerName"],
            "vehicle": r["vehicle"],
            "plate": r["plate"],
            "rating": round(float(r["rating"]), 2),
            "liveState": r["liveState"],
            "ordersHandled": r["ordersHandled"],
            "deliveredOrders": r["deliveredOrders"],
            "pickupLegs": r["pickupLegs"],
            "deliveryLegs": r["deliveryLegs"],
            "unitsCarried": round(float(r["unitsCarried"]), 2),
            "earnings": round(float(r["earnings"]), 2),
            "topServiceName": top_svc,
        })
    rider_leaderboard.sort(key=lambda x: (x["ordersHandled"], x["deliveredOrders"], x["unitsCarried"], x["earnings"]), reverse=True)

    customer_leaderboard: List[Dict[str, Any]] = []
    for c in global_customers.values():
        top_svc = max(c["serviceCounts"].items(), key=lambda kv: kv[1])[0] if c["serviceCounts"] else "—"
        customer_leaderboard.append({
            "customerId": c["customerId"],
            "name": c["name"],
            "phone": c["phone"],
            "city": c["city"],
            "pincode": c["pincode"],
            "ordersCount": c["ordersCount"],
            "unitsBought": round(float(c["unitsBought"]), 2),
            "gmv": round(float(c["gmv"]), 2),
            "isRepeat": int(c["ordersCount"]) >= 2,
            "topServiceName": top_svc,
            "lastOrderAt": c["lastOrderAt"],
        })
    customer_leaderboard.sort(key=lambda x: (x["gmv"], x["ordersCount"], x["unitsBought"]), reverse=True)

    daily_series = [
        {
            "date": dp["date"],
            "orders": dp["orders"],
            "revenue": dp["revenue"],
            "units": dp["units"],
            "customers": len(dp["customers"]),
        }
        for dp in sorted(global_daily.values(), key=lambda x: x["date"])
    ]
    category_donut = sorted(global_category_rev.values(), key=lambda x: (x["value"], x["orders"]), reverse=True)

    best_svc = services_rows[0] if services_rows else None
    top_area = area_leaderboard[0] if area_leaderboard else None
    top_prt = partner_leaderboard[0] if partner_leaderboard else None
    top_rdr = rider_leaderboard[0] if rider_leaderboard else None
    unique_cust_total = len(customer_leaderboard)
    repeat_cust_total = sum(1 for c in customer_leaderboard if c["isRepeat"])
    repeat_rate_global = round((repeat_cust_total / unique_cust_total) * 100.0, 1) if unique_cust_total > 0 else 0.0

    active_cnt = sum(1 for s in services_rows if s["status"].lower() == "active")
    master_cnt = sum(1 for s in services_rows if s["sourceType"] == "Master Catalog")
    recorded_cnt = len(services_rows) - master_cnt
    avg_adoption = (
        round(sum(float(s["partnerAdoptionRate"]) for s in services_rows) / len(services_rows), 1)
        if services_rows
        else 0.0
    )

    return {
        "ok": True,
        "filtersApplied": {
            "timeframe": timeframe,
            "dateFrom": date_from or "",
            "dateTo": date_to or "",
            "resolvedStart": start_ymd or "",
            "resolvedEnd": end_ymd or "",
            "city": city,
            "pincode": pincode,
            "category": category,
            "partnerId": partner_id,
            "source": source,
            "status": status_filter,
            "q": q,
        },
        "summary": {
            "totalServices": len(services_rows),
            "masterServices": master_cnt,
            "recordedUnlinkedServices": recorded_cnt,
            "activeServices": active_cnt,
            "pausedServices": len(services_rows) - active_cnt,
            "totalCategories": len(categories_raw or []),
            "totalPartnerStores": total_partners_count,
            "partnerRateCards": len(partner_services_raw or []),
            "averageAdoptionRate": avg_adoption,
            "serviceGmv": round(total_realized_gmv, 2),
            "platformCommission": round(total_commission, 2),
            "marginPct": round((total_commission / total_realized_gmv) * 100.0, 1) if total_realized_gmv > 0 else 0.0,
            "totalOrders": len(total_orders_seen),
            "deliveredOrders": len(delivered_orders_seen),
            "aov": round(total_realized_gmv / len(delivered_orders_seen), 2) if delivered_orders_seen else 0.0,
            "unitsSold": round(total_units_sold, 2),
            "uniqueCustomers": unique_cust_total,
            "repeatCustomers": repeat_cust_total,
            "repeatRatePct": repeat_rate_global,
            "bestServiceId": best_svc["id"] if best_svc else "",
            "bestServiceName": best_svc["name"] if best_svc else "—",
            "bestServiceGmv": best_svc["financials"]["grossRevenue"] if best_svc else 0.0,
            "bestServiceUnits": best_svc["unitsSold"] if best_svc else 0.0,
            "topAreaLabel": f"{top_area['pincode']} · {top_area['city']}" if top_area else "—",
            "topAreaLocality": top_area["areaLabel"] if top_area else "—",
            "topAreaGmv": top_area["gmv"] if top_area else 0.0,
            "topAreaOrders": top_area["ordersCount"] if top_area else 0,
            "topPartnerId": top_prt["partnerId"] if top_prt else "",
            "topPartnerName": top_prt["businessName"] if top_prt else "—",
            "topPartnerGmv": top_prt["gmv"] if top_prt else 0.0,
            "topPartnerOrders": top_prt["ordersCount"] if top_prt else 0,
            "topRiderId": top_rdr["riderId"] if top_rdr else "",
            "topRiderName": top_rdr["name"] if top_rdr else "—",
            "topRiderOrders": top_rdr["ordersHandled"] if top_rdr else 0,
            "topRiderUnits": top_rdr["unitsCarried"] if top_rdr else 0.0,
            "topRiderCountTotal": len(rider_leaderboard),
            "areaPinCountTotal": len(area_leaderboard),
        },
        "charts": {
            "dailySeries": daily_series,
            "categoryDonut": category_donut,
            "sourceBreakdown": [
                {"label": "Master Catalog", "count": sum(1 for s in services_rows if s["sourceType"] == "Master Catalog")},
                {"label": "Store Custom", "count": sum(1 for s in services_rows if s["sourceType"] == "Store Custom")},
                {"label": "Order Recorded", "count": sum(1 for s in services_rows if s["sourceType"] == "Order Recorded")},
            ],
        },
        "leaderboards": {
            "bestServices": services_rows[:12],
            "topAreasPincodes": area_leaderboard[:20],
            "topPartners": partner_leaderboard[:20],
            "topRiders": rider_leaderboard[:20],
            "topCustomers": customer_leaderboard[:30],
        },
        "services": services_rows,
        "facets": {
            "cities": sorted(all_cities_set),
            "pincodes": sorted(all_pins_set),
            "categories": sorted({s["category"] for s in registry.values() if s.get("category")}),
            "partners": [
                {"id": format_partner_id(pid) if not pid.startswith("PRT-") else pid, "name": _safe_str(p.get("businessName") or p.get("name") or pid)}
                for pid, p in sorted(unique_partners.items(), key=lambda kv: _safe_str(kv[1].get("businessName") or kv[0]))
            ],
        },
    }


async def get_services_kpi_drilldown(
    kpi_key: str,
    *,
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    city: str = "all",
    pincode: str = "all",
    category: str = "all",
    partner_id: str = "all",
    source: str = "all",
    status_filter: str = "all",
    q: str = "",
    limit: int = 300,
) -> Dict[str, Any]:
    key = kpi_key if kpi_key in SERVICES_KPI_META else "service_gmv"
    meta = SERVICES_KPI_META[key]
    cmd = await build_services_command_dataset(
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        city=city,
        pincode=pincode,
        category=category,
        partner_id=partner_id,
        source=source,
        status_filter=status_filter,
        q=q,
    )

    sm = cmd["summary"]
    svcs = cmd["services"]
    lbs = cmd["leaderboards"]
    daily = cmd["charts"]["dailySeries"]

    headline_val: Any = 0
    headline_label = ""
    sub_stats: List[Dict[str, Any]] = []
    components: List[Dict[str, Any]] = []
    summary_groups: List[Dict[str, Any]] = []
    rows: List[Dict[str, Any]] = []

    day_breakdown = [
        {
            "date": d["date"],
            "count": int(d["units"] if key in ("units_sold",) else (d["customers"] if key == "unique_customers" else d["orders"])),
            "amount": round(float(d["revenue"]), 2),
        }
        for d in daily
    ]

    area_breakdown = [
        {
            "group": f"{a['pincode']} · {a['city']}",
            "sub": a["areaLabel"],
            "count": int(a["unitsSold"] if key == "units_sold" else a["ordersCount"]),
            "amount": round(float(a["gmv"]), 2),
        }
        for a in lbs["topAreasPincodes"][:12]
    ]

    if key == "total_services":
        headline_val = sm["totalServices"]
        headline_label = f"{sm['activeServices']} Active · {sm['recordedUnlinkedServices']} Unlinked Order Services"
        sub_stats = [
            {"label": "Master Catalog", "value": sm["masterServices"]},
            {"label": "Order / Custom Recorded", "value": sm["recordedUnlinkedServices"]},
            {"label": "Active Categories", "value": sm["totalCategories"]},
            {"label": "Partner Rate Cards", "value": sm["partnerRateCards"]},
        ]
        summary_groups = [
            {"group": c["label"], "count": c["orders"], "amount": c["value"]}
            for c in cmd["charts"]["categoryDonut"]
        ]
        rows = [
            {
                "id": s["id"],
                "service": s["name"],
                "category": s["category"],
                "sourceType": s["sourceType"],
                "unit": s["unit"],
                "rateSpread": f"₹{s['priceSpread']['min']}–₹{s['priceSpread']['max']}",
                "unitsSold": s["unitsSold"],
                "ordersCount": s["financials"]["totalOrders"],
                "gmv": s["financials"]["grossRevenue"],
                "status": s["status"],
            }
            for s in svcs[:limit]
        ]
    elif key in ("service_gmv", "best_service"):
        headline_val = sm["bestServiceGmv"] if key == "best_service" else sm["serviceGmv"]
        headline_label = (
            f"#1 {sm['bestServiceName']} ({sm['bestServiceUnits']} units)"
            if key == "best_service"
            else f"{sm['deliveredOrders']} Delivered / {sm['totalOrders']} Total Orders · Commission ₹{sm['platformCommission']:,.2f}"
        )
        sub_stats = [
            {"label": "Total Realized GMV", "value": f"₹{sm['serviceGmv']:,.2f}"},
            {"label": "Platform Commission", "value": f"₹{sm['platformCommission']:,.2f}"},
            {"label": "Margin %", "value": f"{sm['marginPct']}%"},
            {"label": "Avg Order Value", "value": f"₹{sm['aov']:,.2f}"},
        ]
        summary_groups = [
            {"group": c["label"], "count": int(c["units"]), "amount": c["value"]}
            for c in cmd["charts"]["categoryDonut"]
        ]
        rows = [
            {
                "id": s["id"],
                "service": s["name"],
                "category": s["category"],
                "sourceType": s["sourceType"],
                "unitsSold": s["unitsSold"],
                "uniqueCustomers": s["uniqueCustomersCount"],
                "ordersCount": s["financials"]["totalOrders"],
                "deliveredOrders": s["financials"]["completedOrders"],
                "gmv": s["financials"]["grossRevenue"],
                "commission": s["financials"]["platformCommission"],
                "topAreaPin": s["topAreaPin"],
                "topPartnerName": s["topPartnerName"],
                "topRiderName": s["topRiderName"],
                "rating": s["avgRating"],
            }
            for s in svcs[:limit]
        ]
    elif key == "units_sold":
        headline_val = sm["unitsSold"]
        headline_label = f"Across {sm['totalOrders']} orders in {sm['totalServices']} recorded services"
        sub_stats = [
            {"label": "Delivered Units", "value": round(sum(s["deliveredUnits"] for s in svcs), 2)},
            {"label": "In-Flight Units", "value": round(sum(s["inFlightUnits"] for s in svcs), 2)},
            {"label": "Top Unit Service", "value": max(svcs, key=lambda s: s["unitsSold"])["name"] if svcs else "—"},
            {"label": "Realized GMV", "value": f"₹{sm['serviceGmv']:,.2f}"},
        ]
        summary_groups = [
            {"group": s["name"], "count": int(s["unitsSold"]), "amount": s["financials"]["grossRevenue"]}
            for s in sorted(svcs, key=lambda x: x["unitsSold"], reverse=True)[:10]
        ]
        rows = [
            {
                "id": s["id"],
                "service": s["name"],
                "category": s["category"],
                "unit": s["unit"],
                "unitsSold": s["unitsSold"],
                "deliveredUnits": s["deliveredUnits"],
                "inFlightUnits": s["inFlightUnits"],
                "ordersCount": s["financials"]["totalOrders"],
                "gmv": s["financials"]["grossRevenue"],
                "topAreaPin": s["topAreaPin"],
            }
            for s in sorted(svcs, key=lambda x: x["unitsSold"], reverse=True)[:limit]
        ]
    elif key == "unique_customers":
        headline_val = sm["uniqueCustomers"]
        headline_label = f"{sm['repeatCustomers']} Repeat Customers ({sm['repeatRatePct']}% repeat rate)"
        sub_stats = [
            {"label": "Unique Buyers", "value": sm["uniqueCustomers"]},
            {"label": "Repeat Buyers (2+)", "value": sm["repeatCustomers"]},
            {"label": "Repeat Rate", "value": f"{sm['repeatRatePct']}%"},
            {"label": "Total Orders", "value": sm["totalOrders"]},
        ]
        summary_groups = [
            {"group": s["name"], "count": s["uniqueCustomersCount"], "amount": s["financials"]["grossRevenue"]}
            for s in sorted(svcs, key=lambda x: x["uniqueCustomersCount"], reverse=True)[:10]
        ]
        rows = lbs["topCustomers"][:limit]
    elif key == "top_area_pin":
        headline_val = sm["topAreaGmv"]
        headline_label = f"#1 {sm['topAreaLabel']} ({sm['topAreaLocality']})"
        sub_stats = [
            {"label": "Active PIN Zones", "value": sm["areaPinCountTotal"]},
            {"label": "Top Zone Orders", "value": sm["topAreaOrders"]},
            {"label": "Top Zone GMV", "value": f"₹{sm['topAreaGmv']:,.2f}"},
            {"label": "Cities Active", "value": len(cmd["facets"]["cities"])},
        ]
        summary_groups = area_breakdown
        rows = lbs["topAreasPincodes"][:limit]
    elif key == "top_partner":
        headline_val = sm["topPartnerGmv"]
        headline_label = f"#1 {sm['topPartnerName']} ({sm['topPartnerOrders']} orders)"
        sub_stats = [
            {"label": "Active Partner Stores", "value": sm["totalPartnerStores"]},
            {"label": "Avg Catalog Adoption", "value": f"{sm['averageAdoptionRate']}%"},
            {"label": "Partner Rate Cards", "value": sm["partnerRateCards"]},
            {"label": "Top Partner GMV", "value": f"₹{sm['topPartnerGmv']:,.2f}"},
        ]
        summary_groups = [
            {"group": p["businessName"], "count": p["ordersCount"], "amount": p["gmv"]}
            for p in lbs["topPartners"][:10]
        ]
        rows = lbs["topPartners"][:limit]
    elif key == "top_rider":
        headline_val = sm["topRiderOrders"]
        headline_label = f"#1 {sm['topRiderName']} ({sm['topRiderUnits']} units across {sm['topRiderCountTotal']} active fleet)"
        sub_stats = [
            {"label": "Service Dispatch Fleet", "value": sm["topRiderCountTotal"]},
            {"label": "Top Captain Orders", "value": sm["topRiderOrders"]},
            {"label": "Top Captain Units", "value": sm["topRiderUnits"]},
            {"label": "Total Orders Covered", "value": sm["totalOrders"]},
        ]
        summary_groups = [
            {"group": r["name"], "count": r["ordersHandled"], "amount": r["earnings"]}
            for r in lbs["topRiders"][:10]
        ]
        rows = lbs["topRiders"][:limit]

    return {
        "ok": True,
        "kpiKey": key,
        "meta": meta,
        "filtersApplied": cmd["filtersApplied"],
        "headlineValue": headline_val,
        "headlineLabel": headline_label,
        "isCountHeadline": bool(meta.get("isCount")),
        "subStats": sub_stats,
        "components": components,
        "summaryGroups": summary_groups,
        "dayBreakdown": day_breakdown,
        "cityBreakdown": area_breakdown,
        "rows": rows,
        "facets": cmd["facets"],
    }


async def get_service_360_detail(
    service_id: str,
    *,
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    city: str = "all",
) -> Dict[str, Any]:
    cmd = await build_services_command_dataset(
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        city=city,
    )
    target = _safe_str(service_id)
    target_folded = _fold_token(target)
    for srv in cmd["services"]:
        if (
            srv["id"] == target
            or srv["id"].lower() == target.lower()
            or srv["name"].lower() == target.lower()
            or _fold_token(srv["id"]) == target_folded
            or _fold_token(srv["name"]) == target_folded
        ):
            return {
                **srv,
                "facets": cmd["facets"],
                "filtersApplied": cmd["filtersApplied"],
            }
    raise LookupError(f"Service {service_id} not found")


async def promote_recorded_service_to_master(
    *,
    name: str,
    category: str = "Garment Care",
    unit: str = "pc",
    price: float = 0.0,
    turnaround_hours: int = 24,
    sync_to_partners: bool = False,
) -> Dict[str, Any]:
    clean_name = _safe_str(name)
    if not clean_name:
        raise ValueError("Service name is required")

    # Avoid duplicating existing master service
    existing_svcs = await service_repository.list()
    for ex in existing_svcs:
        if _fold_token(ex.get("name")) == _fold_token(clean_name):
            return {
                "ok": True,
                "alreadyMaster": True,
                "service": ex,
                "synced": None,
            }

    cats = await category_repository.list()
    matched_cat = next(
        (
            c
            for c in cats
            if _fold_token(c.get("name") or c.get("title")) == _fold_token(category)
            or _safe_str(c.get("_id") or c.get("id")).lower() == _safe_str(category).lower()
        ),
        None,
    )
    if not matched_cat:
        matched_cat = await category_repository.create({
            "name": _safe_str(category) or "Garment Care",
            "description": f"{clean_name} garment care category",
            "icon": "layers",
            "status": "Active",
        })

    created = await service_repository.create({
        "name": clean_name,
        "categoryId": matched_cat.get("_id") or matched_cat.get("id"),
        "category": matched_cat.get("name") or category,
        "unit": _safe_str(unit) or "pc",
        "price": max(0.0, float(price or 0.0)),
        "turnaroundHours": int(turnaround_hours or 24),
        "status": "Active",
        "partnerManaged": True,
        "expressAvailable": True,
    })

    synced = None
    if sync_to_partners and created.get("_id"):
        synced = await admin_partner_service_repository.sync_master_to_partners(
            master_service_id=str(created["_id"]),
            override_price=False,
        )

    return {
        "ok": True,
        "alreadyMaster": False,
        "service": created,
        "synced": synced,
    }


async def get_categories_intelligence_dataset() -> List[Dict[str, Any]]:
    categories, cmd = await asyncio.gather(
        category_repository.list(),
        build_services_command_dataset(),
    )
    svcs = cmd["services"]
    total_partners = int(cmd["summary"].get("totalPartnerStores") or 0)

    by_cat: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for s in svcs:
        cid = _safe_str(s.get("categoryId")).lower()
        cname = _safe_str(s.get("category")).lower()
        if cid:
            by_cat[f"id:{cid}"].append(s)
        if cname:
            by_cat[f"name:{cname}"].append(s)

    result: List[Dict[str, Any]] = []
    for c in (categories or []):
        cid = _safe_str(c.get("_id") or c.get("id"))
        cname = _safe_str(c.get("name") or c.get("title") or "Category")
        matched = by_cat.get(f"id:{cid.lower()}") or by_cat.get(f"name:{cname.lower()}") or []
        seen_ids: Set[str] = set()
        unique_svcs: List[Dict[str, Any]] = []
        for ms in matched:
            if ms["id"] not in seen_ids:
                seen_ids.add(ms["id"])
                unique_svcs.append(ms)

        total_svcs = len(unique_svcs)
        active_svcs = sum(1 for s in unique_svcs if _safe_str(s.get("status") or "Active").lower() == "active")
        total_orders = sum(int(s["financials"]["totalOrders"]) for s in unique_svcs)
        completed_orders = sum(int(s["financials"]["completedOrders"]) for s in unique_svcs)
        gross_rev = round(sum(float(s["financials"]["grossRevenue"]) for s in unique_svcs), 2)
        units_sold = round(sum(float(s.get("unitsSold") or 0.0) for s in unique_svcs), 2)
        prices = [float(s["priceSpread"]["avg"] or s["basePrice"]) for s in unique_svcs if float(s["priceSpread"]["avg"] or s["basePrice"]) > 0]
        slas = [int(s.get("turnaroundHours") or 24) for s in unique_svcs]
        offering_pids = {
            _safe_str(op.get("partnerId"))
            for s in unique_svcs
            for op in (s.get("offeringPartners") or [])
            if op.get("partnerId")
        }
        top_srv = max(unique_svcs, key=lambda s: (s["financials"]["grossRevenue"], s["unitsSold"]), default=None)
        result.append({
            "id": cid,
            "name": cname,
            "slug": c.get("slug") or "-".join(cname.lower().split()),
            "description": c.get("description") or "",
            "icon": _clean_icon(c.get("icon"), "crown"),
            "status": c.get("status") or "Active",
            "sortOrder": int(c.get("sortOrder") or 99),
            "totalServices": total_svcs,
            "activeServices": active_svcs,
            "inactiveServices": total_svcs - active_svcs,
            "totalOrders": total_orders,
            "completedOrders": completed_orders,
            "unitsSold": units_sold,
            "grossRevenue": gross_rev,
            "avgBasePrice": round(sum(prices) / len(prices), 2) if prices else 0.0,
            "avgSlaHours": round(sum(slas) / len(slas)) if slas else 24,
            "offeringPartnersCount": len(offering_pids),
            "totalPartnerStores": total_partners,
            "partnerAdoptionRate": round((len(offering_pids) / total_partners) * 100.0, 1) if total_partners > 0 else 0.0,
            "topServiceName": top_srv["name"] if top_srv else "—",
        })
    return result

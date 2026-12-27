"""Partners Command Center, Cohorts, KPI Drilldowns & Request Approval History Engine.

Powers:
- `GET /api/admin/partners/command` (Filterable partner directory + Cohort splits for Registered GST vs Unregistered,
  Independent vs Chain vs Franchise Collab, Own Fleet vs QuickPress Fleet + Today vs Lifetime earnings + Recharts series)
- `GET /api/admin/partners/kpi/{kpi_key}` (6 Tappable KPI drilldown analytics pages)
- `GET /api/admin/partners/requests-history` (Unified Partner Change Requests + Onboarding/KYC Approval History)

All revenue/commission/payout math reconciles strictly via `_compute_real_order_financials`,
excluding synthetic test records (`Test Customer`, `QP-8BD3`), and uses real wallet/settlement ledgers.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

from app.core.identifiers import format_partner_id
from app.db.admin_repositories import (
    _compute_real_order_financials,
    admin_partner_repository,
    now_iso,
)
from app.db.client import database
from app.services.finance_v2_overview import (
    FinanceV2Filters,
    date_in_range,
    resolve_date_bounds,
    resolve_partner_track,
    to_ist_date_str,
)
from app.services.marketplace_tax_service import (
    current_indian_fy_window,
    evaluate_fy_gmv_threshold,
    resolve_partner_effective_mov,
    resolve_partner_tax_profile,
)

IST = timezone(timedelta(hours=5, minutes=30))

PARTNERS_KPI_META: Dict[str, Dict[str, Any]] = {
    "total_partners": {
        "title": "Total Registered Store Hubs",
        "formula": "Deduplicated verified & pending laundry stores across Independent, Chain & Collab tracks",
        "isCount": True,
    },
    "partner_gmv": {
        "title": "Reconciled Partner Territory GMV",
        "formula": "Paid & COD-realized non-cancelled, non-refunded order value across stores in scope",
        "isCount": False,
    },
    "partner_lifetime_payout": {
        "title": "Lifetime Partner Net Payout",
        "formula": "Net partner share after commission, TCS & TDS across realized orders + settled bank transfers",
        "isCount": False,
    },
    "partner_today_earnings": {
        "title": "Today's Store Partner Earnings",
        "formula": "IST Today realized partner store earnings & today active delivery throughput",
        "isCount": False,
    },
    "partner_requests_queue": {
        "title": "Approvals & Partner Request Box",
        "formula": "Pending onboarding verifications, KYC/Bank/PAN/Service change requests & approval audit trail",
        "isCount": True,
    },
    "partner_sla_compliance": {
        "title": "GST Threshold, Complaints & SLA Watch",
        "formula": "Unregistered ₹15L-₹20L GST alerts, open complaints, suspended/blocked & low-rating hubs",
        "isCount": True,
    },
}


def _safe_str(v: Any) -> str:
    return str(v or "").strip()


def partner_id_variants(doc: Dict[str, Any], primary_id: Optional[str] = None) -> Set[str]:
    variants: Set[str] = set()
    for cand in (
        primary_id,
        doc.get("_id"),
        doc.get("id"),
        doc.get("partnerId"),
        doc.get("partner_id"),
        doc.get("code"),
        doc.get("userId"),
        doc.get("user_id"),
    ):
        s = _safe_str(cand)
        if not s:
            continue
        variants.add(s)
        variants.add(s.upper())
        variants.add(s.lower())
        up = s.upper()
        if up.startswith("PRT-"):
            raw = s[4:]
            variants.add(raw)
            variants.add(raw.upper())
            variants.add(raw.lower())
        elif len(s) >= 4:
            fmt = format_partner_id(s)
            variants.add(fmt)
            variants.add(fmt.upper())
    return {v for v in variants if v}


def _normalize_partner_status(doc: Dict[str, Any]) -> str:
    raw = _safe_str(doc.get("status") or "active").lower()
    if raw in ("pending_verification", "pending", "under_review"):
        return "PENDING_APPROVAL"
    if raw in ("suspended", "temporarily_suspended"):
        return "TEMPORARILY_SUSPENDED"
    if raw in ("blocked", "permanently_blocked"):
        return "PERMANENTLY_BLOCKED"
    if raw == "rejected":
        return "REJECTED"
    if raw == "inactive":
        return "INACTIVE"
    return "ACTIVE"


def _extract_order_partner_id(order: Dict[str, Any]) -> str:
    return _safe_str(
        (order.get("partner") or {}).get("id")
        or order.get("partnerId")
        or order.get("partner_id")
    )


def _norm_comm_dec(raw_rate: Any, partner_type: str = "independent") -> float:
    if raw_rate is None:
        if partner_type == "franchise_collab":
            return 0.15
        if partner_type == "regional_chain":
            return 0.18
        return 0.25
    val = float(raw_rate)
    return round(val / 100.0 if val > 1.0 else val, 4)


def _empty_cohort_bucket(key: str, label: str) -> Dict[str, Any]:
    return {
        "key": key,
        "label": label,
        "count": 0,
        "activeCount": 0,
        "onlineCount": 0,
        "orders": 0,
        "gmv": 0.0,
        "lifetimeEarnings": 0.0,
        "todayEarnings": 0.0,
        "commission": 0.0,
        "walletBalance": 0.0,
        "pendingSettlement": 0.0,
        "commPctSum": 0.0,
        "avgCommissionPct": 0.0,
    }


async def build_partners_command_dataset(
    *,
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    city: str = "all",
    pincode: str = "all",
    track: str = "all",
    gst_type: str = "all",
    fleet: str = "all",
    status_filter: str = "all",
    kyc_status: str = "all",
    q: str = "",
) -> Dict[str, Any]:
    today_ymd = datetime.now(IST).strftime("%Y-%m-%d")
    _, fy_start, fy_end = current_indian_fy_window()

    (
        raw_partners,
        orders_raw,
        fin_raw,
        stl_raw,
        payouts_raw,
        partner_wallets_raw,
        user_wallets_raw,
        partner_reviews_raw,
        order_reviews_raw,
        admin_tickets_raw,
        partner_tickets_raw,
        support_tickets_raw,
        approval_requests_raw,
        rider_profiles_raw,
        audit_logs_raw,
    ) = await asyncio.gather(
        admin_partner_repository._get_raw_partners(),
        database.find_sorted("customer_orders", {}, sort=[("createdAt", -1)]),
        database.find_many("order_financials"),
        database.find_many("order_settlements"),
        database.find_many("admin_payouts"),
        database.find_many("partner_wallets"),
        database.find_many("user_wallets"),
        database.find_many("partner_reviews"),
        database.find_many("order_reviews"),
        database.find_many("admin_support_tickets"),
        database.find_many("partner_support_tickets"),
        database.find_many("support_tickets"),
        database.find_many("partner_approval_requests"),
        database.find_many("rider_profiles"),
        database.find_many("admin_audit_logs"),
    )

    fin_by_oid = {str(f.get("orderId") or f.get("_id")): f for f in (fin_raw or []) if (f.get("orderId") or f.get("_id"))}
    stl_by_oid = {str(s.get("orderId")): s for s in (stl_raw or []) if s.get("orderId")}

    # Map every partner ID variant -> partner doc for accurate financial overrides
    partner_lookup: Dict[str, Dict[str, Any]] = {}
    for p in (raw_partners or []):
        for v in partner_id_variants(p):
            partner_lookup[v] = p

    # Map wallets cleanly
    pw_by_key: Dict[str, Dict[str, Any]] = {}
    for w in (partner_wallets_raw or []):
        for k in (w.get("_id"), w.get("partnerId"), w.get("accountId")):
            ks = _safe_str(k)
            if ks:
                pw_by_key[ks] = w
                pw_by_key[ks.upper()] = w
    uw_by_key: Dict[str, Dict[str, Any]] = {}
    for w in (user_wallets_raw or []):
        for k in (w.get("_id"), w.get("userId")):
            ks = _safe_str(k)
            if ks:
                uw_by_key[ks] = w
                uw_by_key[ks.upper()] = w

    start_ymd, end_ymd = resolve_date_bounds(
        FinanceV2Filters(timeframe=timeframe, date_from=date_from, date_to=date_to)
    )

    # Pre-index non-synthetic orders per partner (both all-time & filtered window)
    orders_by_pvar: Dict[str, List[Tuple[Dict[str, Any], Dict[str, Any], str, bool]]] = {}
    seen_order_ids_per_partner: Dict[str, Set[str]] = {}

    for o in (orders_raw or []):
        cust_name = _safe_str((o.get("customer") or {}).get("name") or o.get("customerName"))
        code = _safe_str(o.get("code") or o.get("_id"))
        if cust_name == "Test Customer" or code == "QP-8BD3":
            continue
        opid = _extract_order_partner_id(o)
        if not opid:
            continue
        p_doc = partner_lookup.get(opid) or partner_lookup.get(opid.upper())
        oid = str(o.get("_id") or o.get("id") or code)
        rf = _compute_real_order_financials(
            o,
            fin_doc=fin_by_oid.get(oid),
            settlement_doc=stl_by_oid.get(oid),
            partner_doc=p_doc,
        )
        ymd = to_ist_date_str(o.get("createdAt") or o.get("created_at") or o.get("placedAt")) or "Unknown"
        in_window = date_in_range(ymd, start_ymd, end_ymd)
        bucket_key = opid.upper()
        seen = seen_order_ids_per_partner.setdefault(bucket_key, set())
        if oid in seen:
            continue
        seen.add(oid)
        orders_by_pvar.setdefault(bucket_key, []).append((o, rf, ymd, in_window))

    # Index reviews (partner_reviews + order_reviews)
    reviews_by_pvar: Dict[str, List[float]] = {}
    for rev in list(partner_reviews_raw or []) + list(order_reviews_raw or []):
        rpid = _safe_str(rev.get("partnerId") or rev.get("partner_id"))
        if rpid and rev.get("rating") is not None:
            reviews_by_pvar.setdefault(rpid.upper(), []).append(float(rev.get("rating") or 5.0))

    # Index complaints (admin_support_tickets + partner_support_tickets + support_tickets)
    complaints_by_pvar: Dict[str, Tuple[int, int]] = {}
    seen_tkts: Set[str] = set()
    for t in list(admin_tickets_raw or []) + list(partner_tickets_raw or []) + list(support_tickets_raw or []):
        tid = _safe_str(t.get("_id") or t.get("id") or t.get("ticketId"))
        if tid and tid in seen_tkts:
            continue
        tpid = _safe_str(t.get("partnerId") or t.get("partner_id"))
        if not tpid:
            continue
        if tid:
            seen_tkts.add(tid)
        tot_c, open_c = complaints_by_pvar.get(tpid.upper(), (0, 0))
        st_low = _safe_str(t.get("status")).lower()
        is_open = st_low not in ("resolved", "closed", "completed")
        complaints_by_pvar[tpid.upper()] = (tot_c + 1, open_c + (1 if is_open else 0))

    # Index payouts
    settled_by_pvar: Dict[str, float] = {}
    pending_payout_rec_by_pvar: Dict[str, float] = {}
    for po in (payouts_raw or []):
        ppid = _safe_str(po.get("partnerId") or po.get("partner_id"))
        if not ppid:
            continue
        amt = float(po.get("amount") or 0.0)
        pst = _safe_str(po.get("status")).lower()
        if pst in ("completed", "paid", "settled"):
            settled_by_pvar[ppid.upper()] = round(settled_by_pvar.get(ppid.upper(), 0.0) + amt, 2)
        elif pst == "pending":
            pending_payout_rec_by_pvar[ppid.upper()] = round(pending_payout_rec_by_pvar.get(ppid.upper(), 0.0) + amt, 2)

    # Own-fleet staff riders count per partner
    own_staff_count: Dict[str, int] = {}
    for rdoc in (rider_profiles_raw or []):
        emp = _safe_str(rdoc.get("employerPartnerId"))
        if emp:
            own_staff_count[emp.upper()] = own_staff_count.get(emp.upper(), 0) + 1

    # Pending change requests count per partner
    pending_req_by_pvar: Dict[str, int] = {}
    for ar in (approval_requests_raw or []):
        if _safe_str(ar.get("status")).lower() == "pending":
            apid = _safe_str(ar.get("partnerId")).upper()
            if apid:
                pending_req_by_pvar[apid] = pending_req_by_pvar.get(apid, 0) + 1

    city_low = (city or "all").strip().lower()
    pin_clean = (pincode or "all").strip()
    track_low = (track or "all").strip().lower()
    gst_low = (gst_type or "all").strip().lower()
    fleet_low = (fleet or "all").strip().lower()
    status_low = (status_filter or "all").strip().lower()
    kyc_low = (kyc_status or "all").strip().lower()
    q_low = (q or "").strip().lower()

    partners_out: List[Dict[str, Any]] = []
    all_cities_set: Set[str] = set()
    all_pincodes_set: Set[str] = set()

    # Cohort buckets across matched scope
    gst_cohorts = {
        "regular": _empty_cohort_bucket("regular", "Regular GSTIN (18% GST + 0.5% TCS)"),
        "unregistered": _empty_cohort_bucket("unregistered", "Unregistered (<₹20L · 0% GST/TCS)"),
    }
    track_cohorts = {
        "independent": _empty_cohort_bucket("independent", "Independent Laundromat"),
        "regional_chain": _empty_cohort_bucket("regional_chain", "Regional Multi-Hub Chain"),
        "franchise_collab": _empty_cohort_bucket("franchise_collab", "Franchise Collab Store"),
    }
    fleet_cohorts = {
        "quickpress_fleet": _empty_cohort_bucket("quickpress_fleet", "QuickPress Captain Fleet"),
        "partner_own_fleet": _empty_cohort_bucket("partner_own_fleet", "Own Store Riders Fleet"),
    }

    daily_trend_map: Dict[str, Dict[str, Any]] = {}
    city_share_map: Dict[str, Dict[str, Any]] = {}

    for doc in (raw_partners or []):
        raw_pid = _safe_str(doc.get("_id") or doc.get("id") or doc.get("partnerId"))
        if not raw_pid:
            continue
        code_id = format_partner_id(raw_pid)
        vars_set = partner_id_variants(doc, raw_pid)

        p_city = _safe_str(doc.get("city") or "Kasganj")
        p_pin = _safe_str(doc.get("pincode"))
        svc_pins = [_safe_str(x) for x in (doc.get("servicePincodes") or doc.get("pincodes") or []) if _safe_str(x)]
        if p_pin and p_pin not in svc_pins:
            svc_pins.insert(0, p_pin)
        if p_city:
            all_cities_set.add(p_city)
        for sp in svc_pins:
            all_pincodes_set.add(sp)

        p_track, uses_own = resolve_partner_track(doc, doc)
        p_tax = resolve_partner_tax_profile(doc)
        p_gst_type = p_tax["gstRegistrationType"]
        p_fleet_mode = "partner_own_fleet" if uses_own else "quickpress_fleet"
        p_status = _normalize_partner_status(doc)
        is_verified = bool(doc.get("isVerified") or _safe_str(doc.get("kycStatus")).lower() == "verified")
        kyc_st = "Verified" if is_verified else ("Rejected" if _safe_str(doc.get("kycStatus")).lower() == "rejected" else "Pending")
        is_online = bool(doc.get("isOnline", doc.get("isOpen", True))) and p_status == "ACTIVE"
        is_resub = bool(doc.get("resubmitted"))

        comm_dec = _norm_comm_dec(doc.get("commissionRate"), p_track)
        comm_pct = round(comm_dec * 100.0, 2)
        eff_mov = resolve_partner_effective_mov(doc)

        # Gather all orders matching any ID variant
        p_orders_all: List[Tuple[Dict[str, Any], Dict[str, Any], str, bool]] = []
        seen_oids: Set[str] = set()
        for v in vars_set:
            for item in orders_by_pvar.get(v.upper(), []):
                oid = str(item[0].get("_id") or item[0].get("code") or id(item[0]))
                if oid not in seen_oids:
                    seen_oids.add(oid)
                    p_orders_all.append(item)

        # Apply filters before aggregating charts/cohorts
        if city_low != "all" and p_city.lower() != city_low:
            continue
        if pin_clean != "all" and pin_clean != p_pin and pin_clean not in svc_pins:
            continue
        if track_low != "all" and p_track != track_low:
            continue
        if gst_low != "all" and p_gst_type != gst_low:
            continue
        if fleet_low != "all" and p_fleet_mode != fleet_low:
            continue
        if status_low != "all":
            if status_low == "live_online":
                if not is_online:
                    continue
            elif status_low == "resubmitted":
                if not is_resub:
                    continue
            elif status_low == "pending_review":
                if p_status not in ("PENDING_APPROVAL", "UNDER_REVIEW"):
                    continue
            elif status_low == "suspended":
                if p_status != "TEMPORARILY_SUSPENDED":
                    continue
            elif status_low == "blocked":
                if p_status != "PERMANENTLY_BLOCKED":
                    continue
            elif status_low != p_status.lower():
                continue
        if kyc_low != "all":
            if kyc_low == "resubmitted":
                if not is_resub:
                    continue
            elif kyc_st.lower() != kyc_low:
                continue

        name = doc.get("businessName") or doc.get("name") or doc.get("storeName") or f"Partner Store #{raw_pid[:6].upper()}"
        owner = doc.get("ownerName") or doc.get("fullName") or doc.get("contactPerson") or "Authorized Partner"
        phone = _safe_str(doc.get("phone") or doc.get("ownerPhone") or doc.get("mobile"))
        email = _safe_str(doc.get("email"))
        area = _safe_str(doc.get("area") or doc.get("zone"))
        parent_brand = _safe_str(doc.get("parentBrandName"))

        if q_low:
            hay = f"{code_id} {raw_pid} {name} {owner} {phone} {email} {p_city} {area} {p_pin} {' '.join(svc_pins)} {p_tax['gstin']} {p_tax['pan']} {parent_brand}".lower()
            if q_low not in hay:
                continue

        # Aggregate lifetime, scoped & today stats strictly via _compute_real_order_financials
        lt_realized = [(o, rf, ymd) for (o, rf, ymd, _) in p_orders_all if rf.get("isRealizedRevenue")]
        scoped_all = [(o, rf, ymd) for (o, rf, ymd, in_win) in p_orders_all if in_win]
        scoped_realized = [(o, rf, ymd) for (o, rf, ymd) in scoped_all if rf.get("isRealizedRevenue")]
        today_realized = [(o, rf, ymd) for (o, rf, ymd, _) in p_orders_all if ymd == today_ymd and rf.get("isRealizedRevenue")]

        lt_gmv = round(sum(float(rf.get("grandTotal") or 0.0) for _, rf, _ in lt_realized), 2)
        lt_earnings = round(sum(float(rf.get("partnerPayout") or 0.0) for _, rf, _ in lt_realized), 2)
        lt_comm = round(sum(float(rf.get("platformCommission") or 0.0) for _, rf, _ in lt_realized), 2)

        sc_gmv = round(sum(float(rf.get("grandTotal") or 0.0) for _, rf, _ in scoped_realized), 2)
        sc_earnings = round(sum(float(rf.get("partnerPayout") or 0.0) for _, rf, _ in scoped_realized), 2)
        sc_comm = round(sum(float(rf.get("platformCommission") or 0.0) for _, rf, _ in scoped_realized), 2)

        td_gmv = round(sum(float(rf.get("grandTotal") or 0.0) for _, rf, _ in today_realized), 2)
        td_earnings = round(sum(float(rf.get("partnerPayout") or 0.0) for _, rf, _ in today_realized), 2)
        td_orders = len([1 for o, _, ymd, _ in p_orders_all if ymd == today_ymd])

        # Pending vs settled payouts across order_settlements & admin_payouts
        settled_amt = 0.0
        pending_rec_amt = 0.0
        for v in vars_set:
            settled_amt = max(settled_amt, settled_by_pvar.get(v.upper(), 0.0))
            pending_rec_amt = max(pending_payout_rec_by_pvar.get(v.upper(), 0.0), pending_rec_amt)

        # Sum unsettled earnings directly from order_settlements when present, otherwise lifetime minus settled
        order_settled_sum = 0.0
        order_pending_sum = 0.0
        for o, rf, _ in lt_realized:
            st_lower = _safe_str(rf.get("settlementStatus") or "").lower()
            pe = float(rf.get("partnerPayout") or 0.0)
            if st_lower in ("settled", "paid", "completed"):
                order_settled_sum += pe
            else:
                order_pending_sum += pe
        settled_payout = round(max(settled_amt, order_settled_sum), 2)
        pending_settlement = round(max(0.0, lt_earnings - settled_payout), 2)

        # Live wallet balance from partner_wallets -> user_wallets
        wallet_bal = 0.0
        for v in vars_set:
            pw = pw_by_key.get(v) or pw_by_key.get(v.upper())
            uw = uw_by_key.get(v) or uw_by_key.get(v.upper())
            if pw and pw.get("balance") is not None:
                wallet_bal = float(pw.get("balance") or 0.0)
                break
            if uw and uw.get("balance") is not None:
                wallet_bal = float(uw.get("balance") or 0.0)
                break

        # FY ₹20L GMV compliance alert
        fy_gmv = round(
            sum(
                float(rf.get("itemsSubtotal") or 0.0)
                for _, rf, ymd in lt_realized
                if not ymd or (fy_start <= ymd <= fy_end)
            ),
            2,
        )
        gmv_alert = evaluate_fy_gmv_threshold(fy_gmv, p_gst_type)

        # Reviews & Complaints
        rev_scores: List[float] = []
        tot_comp = 0
        open_comp = 0
        own_staff = 0
        pend_reqs = 0
        for v in vars_set:
            rev_scores.extend(reviews_by_pvar.get(v.upper(), []))
            c_tot, c_op = complaints_by_pvar.get(v.upper(), (0, 0))
            tot_comp = max(tot_comp, c_tot)
            open_comp = max(open_comp, c_op)
            own_staff = max(own_staff, own_staff_count.get(v.upper(), 0))
            pend_reqs = max(pend_reqs, pending_req_by_pvar.get(v.upper(), 0))

        avg_rating = round(sum(rev_scores) / len(rev_scores), 1) if rev_scores else float(doc.get("rating") or 5.0)
        delivered_count = len([1 for o, rf, _ in scoped_all if _safe_str(o.get("status")).lower() in ("delivered", "delivery_otp_verified")])
        cancelled_count = len([1 for o, rf, _ in scoped_all if rf.get("isCancelled")])

        is_sla_watch = bool(
            gmv_alert.get("alertLevel") in ("warning", "critical", "breached")
            or open_comp > 0
            or p_status in ("TEMPORARILY_SUSPENDED", "PERMANENTLY_BLOCKED", "REJECTED")
            or (0 < avg_rating < 3.8)
            or pend_reqs > 0
        )

        # Update Daily & City charts
        for _, rf, ymd in scoped_realized:
            d_ent = daily_trend_map.setdefault(ymd, {"date": ymd, "gmv": 0.0, "earnings": 0.0, "commission": 0.0, "orders": 0})
            d_ent["gmv"] = round(d_ent["gmv"] + float(rf.get("grandTotal") or 0.0), 2)
            d_ent["earnings"] = round(d_ent["earnings"] + float(rf.get("partnerPayout") or 0.0), 2)
            d_ent["commission"] = round(d_ent["commission"] + float(rf.get("platformCommission") or 0.0), 2)
            d_ent["orders"] += 1

        c_ent = city_share_map.setdefault(p_city or "Kasganj", {"label": p_city or "Kasganj", "value": 0.0, "count": 0})
        c_ent["value"] = round(c_ent["value"] + sc_gmv, 2)
        c_ent["count"] += 1

        # Populate Cohorts
        for bucket in (gst_cohorts[p_gst_type], track_cohorts[p_track], fleet_cohorts[p_fleet_mode]):
            bucket["count"] += 1
            if p_status == "ACTIVE":
                bucket["activeCount"] += 1
            if is_online:
                bucket["onlineCount"] += 1
            bucket["orders"] += len(scoped_all)
            bucket["gmv"] = round(bucket["gmv"] + sc_gmv, 2)
            bucket["lifetimeEarnings"] = round(bucket["lifetimeEarnings"] + lt_earnings, 2)
            bucket["todayEarnings"] = round(bucket["todayEarnings"] + td_earnings, 2)
            bucket["commission"] = round(bucket["commission"] + sc_comm, 2)
            bucket["walletBalance"] = round(bucket["walletBalance"] + wallet_bal, 2)
            bucket["pendingSettlement"] = round(bucket["pendingSettlement"] + pending_settlement, 2)
            bucket["commPctSum"] += comm_pct

        partners_out.append({
            "id": code_id,
            "rawId": raw_pid,
            "partnerId": code_id,
            "code": code_id,
            "businessName": name,
            "ownerName": owner,
            "phone": phone,
            "email": email,
            "city": p_city,
            "zone": area or "All Zones",
            "area": area,
            "pincode": p_pin,
            "servicePincodes": svc_pins,
            "status": p_status,
            "kycStatus": kyc_st,
            "isOnline": is_online,
            "resubmitted": is_resub,
            "resubmittedAt": _safe_str(doc.get("resubmittedAt")),
            "rejectionReason": _safe_str(doc.get("rejectionReason") or doc.get("kycReason")),
            "partnerType": p_track,
            "parentBrandName": parent_brand,
            "franchiseNocVerified": bool(doc.get("franchiseNocVerified", False)),
            "tumbleDryerVerified": bool(doc.get("tumbleDryerVerified", False)),
            "deliveryFleetMode": p_fleet_mode,
            "usesOwnRiders": uses_own,
            "deliverySubsidyOwner": _safe_str(doc.get("deliverySubsidyOwner") or "partner").lower(),
            "gstRegistrationType": p_gst_type,
            "isGstRegistered": p_tax["isGstRegistered"],
            "gstin": p_tax["gstin"],
            "pan": p_tax["pan"],
            "entityType": p_tax["entityType"],
            "commissionRate": comm_dec,
            "commissionRatePct": comm_pct,
            "minimumOrderValue": eff_mov,
            "totalOrders": len(scoped_all),
            "completedOrders": delivered_count,
            "cancelledOrders": cancelled_count,
            "revenue": sc_gmv,
            "partnerEarnings": sc_earnings,
            "commission": sc_comm,
            "lifetimeOrders": len(p_orders_all),
            "lifetimeGmv": lt_gmv,
            "lifetimeEarnings": lt_earnings,
            "lifetimeCommission": lt_comm,
            "todayOrders": td_orders,
            "todayGmv": td_gmv,
            "todayEarnings": td_earnings,
            "walletBalance": round(wallet_bal, 2),
            "settledPayout": settled_payout,
            "pendingSettlement": pending_settlement,
            "rating": avg_rating,
            "reviewsCount": len(rev_scores),
            "complaintsCount": tot_comp,
            "openComplaintsCount": open_comp,
            "ownFleetStaffCount": own_staff,
            "pendingRequestsCount": pend_reqs,
            "fyGmv": fy_gmv,
            "fyGmvUtilizationPct": gmv_alert["utilizationPercent"],
            "gstThresholdAlertLevel": gmv_alert["alertLevel"],
            "gstThresholdAlertMessage": gmv_alert["alertMessage"],
            "isSlaWatch": is_sla_watch,
            "logo": _safe_str(doc.get("logo") or doc.get("ownerPhoto")),
            "ownerPhoto": _safe_str(doc.get("ownerPhoto") or doc.get("logo")),
            "joinedDate": _safe_str(doc.get("createdAt") or doc.get("created_at") or now_iso())[:10],
            "lastActive": _safe_str(doc.get("updatedAt") or doc.get("lastActive") or now_iso())[:10],
        })

    for grp in (gst_cohorts, track_cohorts, fleet_cohorts):
        for b in grp.values():
            b["avgCommissionPct"] = round(b["commPctSum"] / b["count"], 1) if b["count"] > 0 else 0.0
            del b["commPctSum"]

    partners_out.sort(
        key=lambda p: (
            2 if (p["resubmitted"] and p["status"] == "PENDING_APPROVAL") else (1 if p["status"] == "PENDING_APPROVAL" else 0),
            p["revenue"],
            p["lifetimeGmv"],
            p["joinedDate"],
        ),
        reverse=True,
    )

    total_gmv = round(sum(p["revenue"] for p in partners_out), 2)
    total_comm = round(sum(p["commission"] for p in partners_out), 2)
    total_lifetime_payout = round(sum(p["lifetimeEarnings"] for p in partners_out), 2)
    total_today_earnings = round(sum(p["todayEarnings"] for p in partners_out), 2)
    total_today_orders = sum(p["todayOrders"] for p in partners_out)
    total_pending_settlement = round(sum(p["pendingSettlement"] for p in partners_out), 2)

    pending_change_reqs = sum(1 for r in (approval_requests_raw or []) if _safe_str(r.get("status")).lower() == "pending")
    approved_change_reqs = sum(1 for r in (approval_requests_raw or []) if _safe_str(r.get("status")).lower() == "approved")
    rejected_change_reqs = sum(1 for r in (approval_requests_raw or []) if _safe_str(r.get("status")).lower() == "rejected")
    pending_onboarding = sum(1 for p in partners_out if p["status"] == "PENDING_APPROVAL")
    sla_watch_count = sum(1 for p in partners_out if p["isSlaWatch"])

    kpis = {
        "total_partners": {
            "value": len(partners_out),
            "isCount": True,
            "active": sum(1 for p in partners_out if p["status"] == "ACTIVE"),
            "online": sum(1 for p in partners_out if p["isOnline"]),
            "pending": pending_onboarding,
        },
        "partner_gmv": {
            "value": total_gmv,
            "isCount": False,
            "commission": total_comm,
            "orders": sum(p["totalOrders"] for p in partners_out),
        },
        "partner_lifetime_payout": {
            "value": total_lifetime_payout,
            "isCount": False,
            "settled": round(sum(p["settledPayout"] for p in partners_out), 2),
            "pendingSettlement": total_pending_settlement,
            "walletTotal": round(sum(p["walletBalance"] for p in partners_out), 2),
        },
        "partner_today_earnings": {
            "value": total_today_earnings,
            "isCount": False,
            "todayOrders": total_today_orders,
            "todayGmv": round(sum(p["todayGmv"] for p in partners_out), 2),
        },
        "partner_requests_queue": {
            "value": pending_change_reqs + pending_onboarding,
            "isCount": True,
            "pendingRequests": pending_change_reqs,
            "pendingOnboarding": pending_onboarding,
            "approvedHistory": approved_change_reqs,
            "rejectedHistory": rejected_change_reqs,
        },
        "partner_sla_compliance": {
            "value": sla_watch_count,
            "isCount": True,
            "openComplaints": sum(p["openComplaintsCount"] for p in partners_out),
            "gstAlerts": sum(1 for p in partners_out if p["gstThresholdAlertLevel"] in ("warning", "critical", "breached")),
            "suspendedOrBlocked": sum(1 for p in partners_out if p["status"] in ("TEMPORARILY_SUSPENDED", "PERMANENTLY_BLOCKED")),
        },
    }

    return {
        "filtersApplied": {
            "timeframe": timeframe,
            "dateFrom": start_ymd,
            "dateTo": end_ymd,
            "city": city,
            "pincode": pincode,
            "track": track,
            "gstType": gst_type,
            "fleet": fleet,
            "status": status_filter,
            "kycStatus": kyc_status,
            "q": q,
        },
        "facets": {
            "cities": sorted(all_cities_set),
            "pincodes": sorted(all_pincodes_set),
        },
        "kpis": kpis,
        "cohorts": {
            "gstComparison": list(gst_cohorts.values()),
            "trackComparison": list(track_cohorts.values()),
            "fleetComparison": list(fleet_cohorts.values()),
        },
        "charts": {
            "dailyTrend": sorted(daily_trend_map.values(), key=lambda d: str(d["date"])),
            "segmentComparison": [
                {"segment": b["label"], "gmv": b["gmv"], "earnings": b["lifetimeEarnings"], "stores": b["count"]}
                for b in list(gst_cohorts.values()) + list(track_cohorts.values())
            ],
            "cityShare": sorted(city_share_map.values(), key=lambda x: float(x["value"]), reverse=True),
        },
        "requestsSummary": {
            "pendingChangeRequests": pending_change_reqs,
            "approvedChangeRequests": approved_change_reqs,
            "rejectedChangeRequests": rejected_change_reqs,
            "totalChangeRequests": len(approval_requests_raw or []),
            "recentAuditApprovals": sum(
                1 for a in (audit_logs_raw or []) if "partner" in _safe_str(a.get("entityType") or a.get("action")).lower()
            ),
        },
        "partners": partners_out,
    }


async def get_partners_kpi_drilldown(
    kpi_key: str,
    *,
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    city: str = "all",
    pincode: str = "all",
    track: str = "all",
    gst_type: str = "all",
    fleet: str = "all",
    status_filter: str = "all",
    kyc_status: str = "all",
    search: str = "",
    limit: int = 300,
) -> Dict[str, Any]:
    key = kpi_key.strip().lower()
    if key not in PARTNERS_KPI_META:
        key = "total_partners"
    meta = PARTNERS_KPI_META[key]
    ds = await build_partners_command_dataset(
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        city=city,
        pincode=pincode,
        track=track,
        gst_type=gst_type,
        fleet=fleet,
        status_filter=status_filter,
        kyc_status=kyc_status,
        q="",
    )

    kpis = ds["kpis"]
    kpi_info = kpis[key]
    partners = ds["partners"]
    components: List[Dict[str, Any]] = []
    columns: List[Dict[str, str]] = []
    rows: List[Dict[str, Any]] = []

    if key == "total_partners":
        components = [
            {"label": "Active Stores", "amount": kpi_info["active"], "isCount": True, "tone": "positive"},
            {"label": "Live Online", "amount": kpi_info["online"], "isCount": True, "tone": "positive"},
            {"label": "Pending Approval", "amount": kpi_info["pending"], "isCount": True, "tone": "neutral"},
        ]
        columns = [
            {"key": "businessName", "label": "Partner Store"},
            {"key": "city", "label": "City"},
            {"key": "partnerType", "label": "Track"},
            {"key": "gstRegistrationType", "label": "GST Mode"},
            {"key": "deliveryFleetMode", "label": "Fleet"},
            {"key": "kycStatus", "label": "KYC"},
            {"key": "status", "label": "Status"},
            {"key": "amount", "label": "Lifetime GMV"},
        ]
        for p in partners:
            rows.append({**p, "partnerId": p["id"], "amount": p["lifetimeGmv"]})
    elif key == "partner_gmv":
        components = [
            {"label": "Reconciled GMV", "amount": kpi_info["value"], "tone": "positive"},
            {"label": "Platform Comm.", "amount": kpi_info["commission"], "tone": "positive"},
            {"label": "Scoped Orders", "amount": kpi_info["orders"], "isCount": True, "tone": "neutral"},
        ]
        columns = [
            {"key": "businessName", "label": "Partner Store"},
            {"key": "city", "label": "City"},
            {"key": "partnerType", "label": "Track"},
            {"key": "gstRegistrationType", "label": "GST"},
            {"key": "totalOrders", "label": "Orders"},
            {"key": "commissionRatePct", "label": "Rate %"},
            {"key": "amount", "label": "Scoped GMV"},
        ]
        for p in sorted(partners, key=lambda x: x["revenue"], reverse=True):
            rows.append({**p, "partnerId": p["id"], "amount": p["revenue"]})
    elif key == "partner_lifetime_payout":
        components = [
            {"label": "Lifetime Earnings", "amount": kpi_info["value"], "tone": "positive"},
            {"label": "Settled Bank", "amount": kpi_info["settled"], "tone": "positive"},
            {"label": "Pending Settlement", "amount": kpi_info["pendingSettlement"], "tone": "negative" if kpi_info["pendingSettlement"] > 0 else "neutral"},
            {"label": "Live Wallets", "amount": kpi_info["walletTotal"], "tone": "neutral"},
        ]
        columns = [
            {"key": "businessName", "label": "Partner Store"},
            {"key": "gstRegistrationType", "label": "GST Mode"},
            {"key": "settledPayout", "label": "Settled Paid"},
            {"key": "pendingSettlement", "label": "Pending"},
            {"key": "walletBalance", "label": "Wallet Bal"},
            {"key": "amount", "label": "Lifetime Earnings"},
        ]
        for p in sorted(partners, key=lambda x: x["lifetimeEarnings"], reverse=True):
            rows.append({**p, "partnerId": p["id"], "amount": p["lifetimeEarnings"]})
    elif key == "partner_today_earnings":
        components = [
            {"label": "Today's Earnings", "amount": kpi_info["value"], "tone": "positive"},
            {"label": "Today's GMV", "amount": kpi_info["todayGmv"], "tone": "positive"},
            {"label": "Today's Orders", "amount": kpi_info["todayOrders"], "isCount": True, "tone": "neutral"},
        ]
        columns = [
            {"key": "businessName", "label": "Partner Store"},
            {"key": "city", "label": "City"},
            {"key": "todayOrders", "label": "Today Orders"},
            {"key": "todayGmv", "label": "Today GMV"},
            {"key": "walletBalance", "label": "Wallet Bal"},
            {"key": "amount", "label": "Today Earnings"},
        ]
        for p in sorted(partners, key=lambda x: (x["todayEarnings"], x["todayOrders"]), reverse=True):
            rows.append({**p, "partnerId": p["id"], "amount": p["todayEarnings"]})
    elif key == "partner_requests_queue":
        req_hist = await get_partner_requests_history(status_filter="all")
        components = [
            {"label": "Pending Requests", "amount": kpi_info["pendingRequests"], "isCount": True, "tone": "negative" if kpi_info["pendingRequests"] > 0 else "neutral"},
            {"label": "Pending Stores", "amount": kpi_info["pendingOnboarding"], "isCount": True, "tone": "neutral"},
            {"label": "Approved History", "amount": kpi_info["approvedHistory"], "isCount": True, "tone": "positive"},
            {"label": "Rejected History", "amount": kpi_info["rejectedHistory"], "isCount": True, "tone": "negative"},
        ]
        columns = [
            {"key": "businessName", "label": "Partner Store"},
            {"key": "requestType", "label": "Request / Action"},
            {"key": "summaryDiff", "label": "Summary / Diff"},
            {"key": "reviewedBy", "label": "Reviewed By"},
            {"key": "status", "label": "Status"},
            {"key": "timestamp", "label": "Timestamp"},
        ]
        for r in req_hist["items"]:
            rows.append({
                "id": r["id"],
                "partnerId": r["partnerId"],
                "businessName": r["businessName"],
                "requestType": r["label"],
                "summaryDiff": r["summary"],
                "reviewedBy": r.get("reviewedBy") or "—",
                "status": r["status"],
                "timestamp": r["timestamp"][:16].replace("T", " "),
                "amount": 0,
            })
    elif key == "partner_sla_compliance":
        components = [
            {"label": "Open Complaints", "amount": kpi_info["openComplaints"], "isCount": True, "tone": "negative" if kpi_info["openComplaints"] > 0 else "neutral"},
            {"label": "GST Threshold Alerts", "amount": kpi_info["gstAlerts"], "isCount": True, "tone": "negative" if kpi_info["gstAlerts"] > 0 else "neutral"},
            {"label": "Suspended / Blocked", "amount": kpi_info["suspendedOrBlocked"], "isCount": True, "tone": "negative" if kpi_info["suspendedOrBlocked"] > 0 else "neutral"},
        ]
        columns = [
            {"key": "businessName", "label": "Partner Store"},
            {"key": "gstThresholdAlertLevel", "label": "GST Alert"},
            {"key": "fyGmv", "label": "FY Item GMV"},
            {"key": "complaintsCount", "label": "Complaints"},
            {"key": "rating", "label": "Rating"},
            {"key": "status", "label": "Status"},
            {"key": "amount", "label": "Open Issues"},
        ]
        for p in sorted(partners, key=lambda x: (1 if x["isSlaWatch"] else 0, x["openComplaintsCount"], x["fyGmv"]), reverse=True):
            rows.append({**p, "partnerId": p["id"], "amount": p["openComplaintsCount"]})

    q_s = search.strip().lower()
    if q_s:
        rows = [r for r in rows if q_s in " ".join(str(v or "") for v in r.values()).lower()]

    city_breakdown = [
        {"city": c["label"], "count": c["count"], "amount": c["value"]}
        for c in ds["charts"]["cityShare"]
    ]
    day_breakdown = [
        {
            "date": d["date"],
            "count": d["orders"],
            "amount": d["earnings"] if key in ("partner_lifetime_payout", "partner_today_earnings") else d["gmv"],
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
        "cityBreakdown": city_breakdown,
        "columns": columns,
        "rows": rows[: max(1, min(limit, 500))],
        "totalRows": len(rows),
    }


async def get_partner_requests_history(
    *,
    status_filter: str = "all",
    partner_id: Optional[str] = None,
    q: str = "",
) -> Dict[str, Any]:
    """Combines partner change requests (`partner_approval_requests`) & onboarding/KYC/status admin audits."""
    change_reqs, audit_logs, raw_partners = await asyncio.gather(
        database.find_many("partner_approval_requests"),
        database.find_many("admin_audit_logs"),
        admin_partner_repository._get_raw_partners(),
    )

    name_by_pid: Dict[str, str] = {}
    filter_variants: Set[str] = set()
    for p in (raw_partners or []):
        pname = p.get("businessName") or p.get("storeName") or p.get("name") or "Partner Store"
        pvars = partner_id_variants(p)
        for v in pvars:
            name_by_pid[v] = pname
            name_by_pid[v.upper()] = pname
        if partner_id and (partner_id in pvars or partner_id.upper() in pvars):
            filter_variants.update(pvars)

    if partner_id and not filter_variants:
        filter_variants = partner_id_variants({}, partner_id)

    items: List[Dict[str, Any]] = []

    for r in (change_reqs or []):
        rpid = _safe_str(r.get("partnerId"))
        if partner_id and rpid not in filter_variants and rpid.upper() not in {v.upper() for v in filter_variants}:
            continue
        req_id = _safe_str(r.get("requestId") or r.get("_id") or r.get("id"))
        req_type = _safe_str(r.get("requestType") or "profile_update")
        st = _safe_str(r.get("status") or "pending").lower()
        changes = r.get("requestedChanges") or {}
        prev = r.get("previousValues") or {}
        changed_keys = [k for k in changes.keys() if not k.endswith("Photo") and not k.endswith("Card") and not k.startswith("aadhaarFront") and not k.startswith("aadhaarBack")]
        diff_summary = ", ".join(
            f"{k}: {prev.get(k, '—')} → {changes.get(k)}" if prev.get(k) is not None else f"{k}: {changes.get(k)}"
            for k in changed_keys[:4]
        ) or req_type.replace("_", " ").title()
        bname = r.get("businessName") or name_by_pid.get(rpid) or name_by_pid.get(rpid.upper()) or "Partner Store"
        items.append({
            "id": req_id,
            "source": "change_request",
            "partnerId": format_partner_id(rpid) if rpid else "",
            "rawPartnerId": rpid,
            "businessName": bname,
            "requestType": req_type,
            "label": req_type.replace("_", " ").title(),
            "status": st,
            "summary": diff_summary,
            "requestedChanges": changes,
            "previousValues": prev,
            "reason": _safe_str(r.get("reason")),
            "rejectionReason": _safe_str(r.get("rejectionReason")),
            "reviewedBy": _safe_str(r.get("reviewedBy")),
            "submittedAt": _safe_str(r.get("submittedAt") or r.get("createdAt")),
            "reviewedAt": _safe_str(r.get("reviewedAt")),
            "timestamp": _safe_str(r.get("reviewedAt") or r.get("submittedAt") or r.get("createdAt") or now_iso()),
        })

    partner_audit_actions = {
        "PARTNER_APPROVED": ("store_approval", "Store Onboarding Approved", "approved"),
        "PARTNER_KYC_UPDATED": ("kyc_decision", "KYC & Tax Verification Updated", "approved"),
        "PARTNER_COMMISSION_UPDATED": ("commission_update", "Commission Rate Updated", "approved"),
        "PARTNER_WALLET_ADJUSTED": ("wallet_adjustment", "Wallet Balance Adjusted", "approved"),
        "PARTNER_TEMPORARILY_SUSPENDED": ("store_suspend", "Store Temporarily Suspended", "rejected"),
        "PARTNER_PERMANENTLY_BLOCKED": ("store_block", "Store Permanently Blocked", "rejected"),
        "PARTNER_UNBLOCKED": ("store_unblock", "Store Unblocked & Restored", "approved"),
        "partner.approve": ("store_approval", "Store Onboarding Approved", "approved"),
        "partner.reject": ("kyc_decision", "Store Application Rejected", "rejected"),
        "partner.suspend": ("store_suspend", "Store Temporarily Suspended", "rejected"),
        "partner.block": ("store_block", "Store Permanently Blocked", "rejected"),
        "partner.unblock": ("store_unblock", "Store Unblocked & Restored", "approved"),
        "partner.update_kyc": ("kyc_decision", "KYC Status Updated", "approved"),
    }

    for a in (audit_logs or []):
        action = _safe_str(a.get("action"))
        etype = _safe_str(a.get("entityType")).lower()
        if action not in partner_audit_actions and etype != "partner":
            continue
        epid = _safe_str(a.get("entityId") or a.get("partnerId"))
        if partner_id and epid not in filter_variants and epid.upper() not in {v.upper() for v in filter_variants}:
            continue
        rtype, rlabel, default_st = partner_audit_actions.get(
            action, ("admin_audit", action.replace("_", " ").replace(".", " ").title(), "approved")
        )
        new_st = _safe_str(a.get("newStatus") or (a.get("metadata") or {}).get("status")).lower()
        eff_st = "rejected" if new_st in ("rejected", "blocked", "suspended") else default_st
        ts = _safe_str(a.get("createdAt") or a.get("at") or now_iso())
        bname = name_by_pid.get(epid) or name_by_pid.get(epid.upper()) or "Partner Store"
        reason_txt = _safe_str(a.get("reason") or a.get("details") or (a.get("metadata") or {}).get("reason"))
        if action in ("PARTNER_COMMISSION_UPDATED",) and a.get("commissionRate") is not None:
            reason_txt = f"Rate set to {round(float(a['commissionRate']) * 100.0, 1)}%"
        elif action in ("PARTNER_WALLET_ADJUSTED",) and a.get("amount") is not None:
            reason_txt = f"₹{float(a['amount']):+,.2f} · {reason_txt}"
        items.append({
            "id": _safe_str(a.get("id") or a.get("_id") or f"aud-{ts}"),
            "source": "admin_audit",
            "partnerId": format_partner_id(epid) if epid else "",
            "rawPartnerId": epid,
            "businessName": bname,
            "requestType": rtype,
            "label": rlabel,
            "status": eff_st,
            "summary": reason_txt or rlabel,
            "requestedChanges": {},
            "previousValues": {},
            "reason": reason_txt,
            "rejectionReason": reason_txt if eff_st == "rejected" else "",
            "reviewedBy": _safe_str(a.get("adminName") or a.get("adminId") or a.get("actor") or "Super Admin"),
            "submittedAt": ts,
            "reviewedAt": ts,
            "timestamp": ts,
        })

    items.sort(key=lambda x: str(x.get("timestamp") or ""), reverse=True)

    st_low = (status_filter or "all").strip().lower()
    if st_low != "all":
        items = [it for it in items if it["status"] == st_low]
    q_low = (q or "").strip().lower()
    if q_low:
        items = [it for it in items if q_low in f"{it['id']} {it['partnerId']} {it['businessName']} {it['label']} {it['summary']} {it['reviewedBy']}".lower()]

    return {
        "ok": True,
        "counts": {
            "total": len(items),
            "pending": sum(1 for it in items if it["status"] == "pending"),
            "approved": sum(1 for it in items if it["status"] == "approved"),
            "rejected": sum(1 for it in items if it["status"] == "rejected"),
        },
        "items": items[:300],
    }


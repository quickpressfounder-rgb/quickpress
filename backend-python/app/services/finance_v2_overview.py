"""Fresh QuickPress Finance V2 — Unified One-View Aggregator & Filter Engine.

Aggregates all 13 business KPIs, Day-Wise trends, City-Wise metrics, and
Cash & Bank positions from live Supabase/PostgreSQL collections under one
consistent filter pipeline (Day/Range, City, Partner Track, Payment Mode).

Zero mock/seed values. Zero phantom revenue on unpaid or cancelled/refunded orders.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import date as date_cls, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.core.rbac_guard import get_active_staff_area_scope
from app.db.admin_repositories import _compute_real_order_financials
from app.db.client import database
from app.services.finance_precision import (
    build_zero_sum_order_breakdown,
    paise_to_inr,
    sum_paise,
    to_paise,
)
from app.services.finance_v4_rosters import (
    _digits10,
    _parse_ymd_date,
    build_cod_custody_ledger,
    build_global_finance_transactions,
    build_partner_payout_roster,
    build_rider_payout_roster,
    normalize_city_name,
    normalize_locality_name,
    resolve_partner_display_name,
    resolve_rider_display_name,
)
from app.services.order_finance_guards import (
    is_order_cancelled_or_refunded,
    is_order_payment_received,
    is_order_refunded_paid,
    resolve_order_grand_total,
)

def _has_financial_movement(
    real_fin: Dict[str, Any],
    retained_fee: float,
    is_paid_ref: bool,
    refund_amt: float,
) -> bool:
    """Exclude zero-rupee unpaid/cancelled entries from Finance Ledgers."""
    return (
        bool(real_fin.get("isRealizedRevenue"))
        or float(retained_fee or 0.0) > 0.0
        or (bool(is_paid_ref) and float(refund_amt or 0.0) > 0.0)
    )


IST = timezone(timedelta(hours=5, minutes=30))


@dataclass
class FinanceV2Filters:
    timeframe: str = "all"  # today | yesterday | 7d | 30d | this_month | all | custom
    date_from: Optional[str] = None
    date_to: Optional[str] = None
    city: str = "all"
    area: str = "all"
    pincode: str = "all"
    partner_track: str = "all"  # all | independent | regional_chain | franchise_collab | own_fleet
    payment_mode: str = "all"  # all | online | cod | wallet
    partner_id: str = "all"
    rider_id: str = "all"


def to_ist_date_str(ts: Any) -> Optional[str]:
    if not ts:
        return None
    if isinstance(ts, datetime):
        dt = ts if ts.tzinfo else ts.replace(tzinfo=timezone.utc)
        return dt.astimezone(IST).strftime("%Y-%m-%d")
    raw = str(ts).strip()
    if not raw:
        return None
    if len(raw) == 10 and raw[4] == "-" and raw[7] == "-":
        return raw
    try:
        clean = raw.replace("Z", "+00:00")
        dt = datetime.fromisoformat(clean)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(IST).strftime("%Y-%m-%d")
    except Exception:
        return raw[:10] if len(raw) >= 10 and raw[4] == "-" else None


def resolve_date_bounds(filters: FinanceV2Filters) -> Tuple[Optional[str], Optional[str]]:
    now_ist = datetime.now(IST)
    today_ymd = now_ist.strftime("%Y-%m-%d")
    tf = (filters.timeframe or "all").strip().lower()

    if filters.date_from or filters.date_to:
        return filters.date_from or None, filters.date_to or None
    if tf == "today":
        return today_ymd, today_ymd
    if tf == "yesterday":
        yest = (now_ist - timedelta(days=1)).strftime("%Y-%m-%d")
        return yest, yest
    if tf in ("7d", "7days", "last_7_days"):
        start = (now_ist - timedelta(days=6)).strftime("%Y-%m-%d")
        return start, today_ymd
    if tf in ("30d", "30days", "last_30_days"):
        start = (now_ist - timedelta(days=29)).strftime("%Y-%m-%d")
        return start, today_ymd
    if tf in ("this_month", "month"):
        return f"{now_ist.strftime('%Y-%m')}-01", today_ymd
    return None, None


def date_in_range(ymd: Optional[str], start_ymd: Optional[str], end_ymd: Optional[str]) -> bool:
    if not start_ymd and not end_ymd:
        return True
    if not ymd:
        return False
    if start_ymd and ymd < start_ymd:
        return False
    if end_ymd and ymd > end_ymd:
        return False
    return True


def normalize_payment_mode(raw_mode: Any) -> str:
    m = str(raw_mode or "").strip().lower()
    if m in ("cod", "cash", "cash_on_delivery"):
        return "cod"
    if m == "wallet":
        return "wallet"
    return "online"


def resolve_partner_track(order: Dict[str, Any], partner_doc: Dict[str, Any]) -> Tuple[str, bool]:
    uses_own = bool(
        order.get("usesOwnRiders") is True
        or order.get("deliveryFleetMode") == "partner_own_fleet"
        or partner_doc.get("usesOwnRiders") is True
        or partner_doc.get("deliveryFleetMode") == "partner_own_fleet"
    )
    ptype = str(
        order.get("partnerType")
        or partner_doc.get("partnerType")
        or ("franchise_collab" if (order.get("isCollabPartner") or partner_doc.get("isCollabPartner")) else "independent")
    ).strip().lower()
    if ptype not in ("independent", "regional_chain", "franchise_collab"):
        ptype = "independent"
    return ptype, uses_own


def resolve_order_area_and_pincode(order: Dict[str, Any], partner_doc: Dict[str, Any]) -> Tuple[str, str]:
    addr = order.get("address") if isinstance(order.get("address"), dict) else {}
    prt_snap = order.get("partner") if isinstance(order.get("partner"), dict) else {}
    city_hint = str(
        prt_snap.get("city")
        or addr.get("city")
        or order.get("city")
        or partner_doc.get("city")
        or ""
    ).strip()
    raw_area = str(
        addr.get("area")
        or addr.get("locality")
        or addr.get("sublocality")
        or order.get("area")
        or order.get("zone")
        or prt_snap.get("area")
        or partner_doc.get("area")
        or ""
    ).strip()
    pincode = str(
        addr.get("pincode")
        or addr.get("zip")
        or order.get("pincode")
        or prt_snap.get("pincode")
        or partner_doc.get("pincode")
        or ""
    ).strip()
    area = normalize_locality_name(raw_area, city_hint, pincode)
    return area or "Unspecified Area", pincode


def _order_matches_filters(
    *,
    ymd: Optional[str],
    city: str,
    area: str,
    pincode: str,
    track: str,
    uses_own: bool,
    pay_mode: str,
    partner_id: str,
    rider_id: str,
    filters: FinanceV2Filters,
    start_ymd: Optional[str],
    end_ymd: Optional[str],
    all_cities_scope: bool,
    allowed_cities_set: set[str],
    allowed_pins_set: set[str],
) -> bool:
    if not all_cities_scope:
        if allowed_cities_set and city.strip().lower() not in allowed_cities_set:
            return False
        if allowed_pins_set and pincode and pincode.strip().lower() not in allowed_pins_set:
            return False
    if not date_in_range(ymd, start_ymd, end_ymd):
        return False
    if filters.city and filters.city.lower() != "all":
        if city.strip().lower() != filters.city.strip().lower():
            return False
    if filters.area and filters.area.lower() != "all":
        if area.strip().lower() != filters.area.strip().lower():
            return False
    if filters.pincode and filters.pincode.lower() != "all":
        if pincode.strip() != filters.pincode.strip():
            return False
    if filters.partner_track and filters.partner_track.lower() != "all":
        pt = filters.partner_track.strip().lower()
        if pt == "own_fleet":
            if not uses_own:
                return False
        elif track != pt:
            return False
    if filters.payment_mode and filters.payment_mode.lower() != "all":
        if pay_mode != filters.payment_mode.strip().lower():
            return False
    if filters.partner_id and filters.partner_id.lower() != "all":
        if partner_id.strip() != filters.partner_id.strip():
            return False
    if filters.rider_id and filters.rider_id.lower() != "all":
        if rider_id.strip() != filters.rider_id.strip():
            return False
    return True


def _row_matches_simple_filters(
    *,
    ymd: Optional[str],
    city: Optional[str],
    pay_mode: Optional[str],
    filters: FinanceV2Filters,
    start_ymd: Optional[str],
    end_ymd: Optional[str],
    all_cities_scope: bool = True,
    allowed_cities_set: Optional[set[str]] = None,
) -> bool:
    if not all_cities_scope and allowed_cities_set:
        c_l = str(city or "").strip().lower()
        if c_l and c_l != "all cities" and c_l not in allowed_cities_set:
            return False
    if not date_in_range(ymd, start_ymd, end_ymd):
        return False
    if filters.city and filters.city.lower() != "all":
        c = str(city or "").strip().lower()
        if c and c != filters.city.strip().lower():
            return False
    if filters.payment_mode and filters.payment_mode.lower() != "all" and pay_mode:
        if normalize_payment_mode(pay_mode) != filters.payment_mode.strip().lower():
            return False
    return True


async def build_finance_v2_dataset(filters: FinanceV2Filters) -> Dict[str, Any]:
    """Loads live database collections once and evaluates all filtered financial records."""
    start_ymd, end_ymd = resolve_date_bounds(filters)
    all_cities_scope, allowed_cities_list, allowed_pins_list = get_active_staff_area_scope()
    allowed_cities_set = {c.strip().lower() for c in allowed_cities_list if c.strip()}
    allowed_pins_set = {p.strip().lower() for p in allowed_pins_list if p.strip()}

    (
        orders_raw,
        fin_raw,
        stl_raw,
        partners_raw,
        partners_legacy_raw,
        stores_raw,
        riders_raw,
        riders_legacy_raw,
        rides_raw,
        disbursals_raw,
        bonuses_raw,
        comp_raw,
        cod_colls_raw,
        cod_deposits_raw,
        rider_deposit_orders_raw,
        wallet_txns_raw,
        partner_wallets_raw,
        rider_wallets_raw,
        bank_accounts_raw,
        expenses_raw,
        challans_raw,
        mem_txns_raw,
        memberships_raw,
        ref_txns_raw,
        ref_rewards_raw,
        multi_ref_raw,
        coupon_redemptions_raw,
        coupons_raw,
        refunds_raw,
        credit_notes_raw,
        admin_payouts_raw,
        rider_payouts_raw,
        rules_doc,
        users_raw,
    ) = await asyncio.gather(
        database.find_many("customer_orders", {}),
        database.find_many("order_financials", {}),
        database.find_many("order_settlements", {}),
        database.find_many("partner_profiles", {}),
        database.find_many("partners", {}),
        database.find_many("stores", {}),
        database.find_many("rider_profiles", {}),
        database.find_many("riders", {}),
        database.find_many("rides", {}),
        database.find_many("financial_payout_disbursals", {}),
        database.find_many("financial_bonus_incentives", {}),
        database.find_many("financial_customer_compensations", {}),
        database.find_many("cod_collections", {}),
        database.find_many("cod_deposits", {}),
        database.find_many("rider_deposit_orders", {}),
        database.find_many("wallet_transactions", {}),
        database.find_many("partner_wallets", {}),
        database.find_many("rider_wallets", {}),
        database.find_many("bank_accounts", {}),
        database.find_many("financial_expenses", {}),
        database.find_many("gst_challan_payments", {}),
        database.find_many("membership_transactions", {}),
        database.find_many("memberships", {}),
        database.find_many("referral_transactions", {}),
        database.find_many("referral_rewards", {}),
        database.find_many("multi_role_referral_ledger", {}),
        database.find_many("coupon_redemptions", {}),
        database.find_many("admin_coupons", {}),
        database.find_many("refunds", {}),
        database.find_many("credit_notes", {}),
        database.find_many("admin_payouts", {}),
        database.find_many("rider_payouts", {}),
        database.find_one("financial_rules", {"_id": "active_rules"}),
        database.find_many("users", {}),
    )

    if not orders_raw:
        orders_raw = await database.find_many("orders", {})

    partner_by_id: Dict[str, Dict[str, Any]] = {}
    for p in (partners_legacy_raw or []) + (stores_raw or []) + (partners_raw or []):
        for k in (p.get("_id"), p.get("partnerId"), p.get("id")):
            if k:
                partner_by_id[str(k)] = {**(partner_by_id.get(str(k)) or {}), **p}

    rider_by_id: Dict[str, Dict[str, Any]] = {}
    for r in (riders_legacy_raw or []) + (riders_raw or []):
        for k in (r.get("_id"), r.get("riderId"), r.get("id")):
            if k:
                rider_by_id[str(k)] = {**(rider_by_id.get(str(k)) or {}), **r}

    user_by_id: Dict[str, Dict[str, Any]] = {}
    user_by_phone: Dict[str, Dict[str, Any]] = {}
    for u in users_raw or []:
        for k in (u.get("_id"), u.get("id")):
            if k:
                user_by_id[str(k)] = u
        ph10 = _digits10(u.get("phone"))
        if ph10:
            user_by_phone[ph10] = u

    fin_by_oid: Dict[str, Dict[str, Any]] = {}
    for f in fin_raw or []:
        for k in (f.get("orderId"), f.get("_id")):
            if k:
                fin_by_oid[str(k)] = f

    stl_by_oid: Dict[str, Dict[str, Any]] = {}
    for s in stl_raw or []:
        oid = str(s.get("orderId") or s.get("_id") or "")
        if oid:
            stl_by_oid[oid] = s

    ride_fare_by_oid: Dict[str, float] = {}
    ride_rider_by_oid: Dict[str, str] = {}
    for r in rides_raw or []:
        if str(r.get("status") or "").upper() in ("CANCELLED", "EXPIRED", "NO_RIDER_FOUND"):
            continue
        oid = str(r.get("orderId") or "")
        if not oid:
            continue
        rrid = str(r.get("riderId") or r.get("assignedRiderId") or "").strip()
        if rrid and oid not in ride_rider_by_oid:
            ride_rider_by_oid[oid] = rrid
        fare = float(
            r.get("riderTotalEarnings")
            or r.get("estimatedEarning")
            or r.get("roundTripTotalFare")
            or r.get("baseFare")
            or 0.0
        )
        if fare > 0:
            ride_fare_by_oid[oid] = round(ride_fare_by_oid.get(oid, 0.0) + fare, 2)

    def _canon_partner_key(raw_pid: str) -> str:
        s = str(raw_pid or "").strip()
        return s[4:] if s.upper().startswith("PRT-") else s

    def _canon_rider_key(raw_rid: str, rdr_doc: Optional[Dict[str, Any]] = None) -> str:
        doc = rdr_doc or {}
        s = str(doc.get("_id") or doc.get("riderId") or raw_rid or "").strip()
        return s[4:] if s.upper().startswith("CAP-") else s

    partner_disbursed_pool: Dict[str, float] = {}
    partner_disbursed_utr: Dict[str, str] = {}
    partner_linked_disbursals: List[Dict[str, Any]] = []
    rider_disbursed_pool: Dict[str, float] = {}
    rider_disbursed_utr: Dict[str, str] = {}
    rider_linked_disbursals: List[Dict[str, Any]] = []

    for d in disbursals_raw or []:
        if str(d.get("status") or "").upper() != "PAID":
            continue
        eid = str(d.get("entityId") or "").strip()
        etype = str(d.get("entityType") or "partner").strip().lower()
        amt_d = round(float(d.get("amount") or 0.0), 2)
        utr_d = str(d.get("utr") or "").strip()
        oids_d = [str(x) for x in (d.get("orderIds") or []) if x]
        if etype == "rider":
            if oids_d:
                rider_linked_disbursals.append({"orderIds": set(oids_d), "remaining": amt_d, "utr": utr_d})
            elif eid:
                rk = _canon_rider_key(eid, rider_by_id.get(eid))
                rider_disbursed_pool[rk] = round(rider_disbursed_pool.get(rk, 0.0) + amt_d, 2)
                if utr_d:
                    rider_disbursed_utr[rk] = utr_d
        else:
            if oids_d:
                partner_linked_disbursals.append({"orderIds": set(oids_d), "remaining": amt_d, "utr": utr_d})
            elif eid:
                pk = _canon_partner_key(eid)
                partner_disbursed_pool[pk] = round(partner_disbursed_pool.get(pk, 0.0) + amt_d, 2)
                if utr_d:
                    partner_disbursed_utr[pk] = utr_d

    for p in admin_payouts_raw or []:
        if str(p.get("status") or "").upper() in ("PAID", "SETTLED", "COMPLETED", "SUCCESS"):
            oids_p = [str(x) for x in (p.get("orderIds") or []) if x]
            amt_p = round(float(p.get("amount") or 0.0), 2)
            utr_p = str(p.get("utr") or "").strip()
            pid_p = str(p.get("partnerId") or p.get("partner_id") or p.get("entityId") or "").strip()
            if oids_p and amt_p > 0:
                partner_linked_disbursals.append({"orderIds": set(oids_p), "remaining": amt_p, "utr": utr_p})
            elif pid_p:
                pk = _canon_partner_key(pid_p)
                partner_disbursed_pool[pk] = round(partner_disbursed_pool.get(pk, 0.0) + amt_p, 2)
                if utr_p:
                    partner_disbursed_utr[pk] = utr_p

    for p in rider_payouts_raw or []:
        if str(p.get("status") or "").upper() in ("PAID", "SETTLED", "COMPLETED", "SUCCESS"):
            oids_p = [str(x) for x in (p.get("orderIds") or []) if x]
            amt_p = round(float(p.get("amount") or 0.0), 2)
            utr_p = str(p.get("utr") or "").strip()
            rid_p = str(p.get("riderId") or p.get("rider_id") or p.get("entityId") or "").strip()
            if oids_p and amt_p > 0:
                rider_linked_disbursals.append({"orderIds": set(oids_p), "remaining": amt_p, "utr": utr_p})
            elif rid_p:
                rk = _canon_rider_key(rid_p, rider_by_id.get(rid_p))
                rider_disbursed_pool[rk] = round(rider_disbursed_pool.get(rk, 0.0) + amt_p, 2)
                if utr_p:
                    rider_disbursed_utr[rk] = utr_p

    # Pre-compute true bank settlement state chronologically across ALL realized orders (never count unpaid accrual!)
    chrono_orders = sorted(
        orders_raw or [],
        key=lambda d: (str(d.get("createdAt") or d.get("created_at") or d.get("placedAt") or ""), str(d.get("_id") or d.get("id") or "")),
    )
    chrono_meta: List[Dict[str, Any]] = []
    partner_explicit_sum_by_key: Dict[str, float] = {}
    rider_explicit_sum_by_key: Dict[str, float] = {}

    for co in chrono_orders:
        c_oid = str(co.get("_id") or co.get("id") or "")
        c_pid = str((co.get("partner") or {}).get("id") or co.get("partnerId") or co.get("partner_id") or "")
        c_prt = partner_by_id.get(c_pid) or {}
        c_rid = str((co.get("deliveryRider") or {}).get("id") or (co.get("rider") or {}).get("id") or co.get("riderId") or "")
        c_rdr = rider_by_id.get(c_rid) or {}
        c_fin = fin_by_oid.get(c_oid)
        c_stl = stl_by_oid.get(c_oid)
        c_real = _compute_real_order_financials(
            co,
            fin_doc=c_fin,
            settlement_doc=c_stl,
            partner_doc=c_prt,
            ride_fare=ride_fare_by_oid.get(c_oid),
        )
        if not c_real["isRealizedRevenue"]:
            continue

        pk = _canon_partner_key(c_pid or str(c_prt.get("_id") or ""))
        rk = _canon_rider_key(c_rid, c_rdr)
        p_amt = round(float(c_real["partnerPayout"] or 0.0), 2)
        r_amt = round(float(c_real["riderPayout"] or 0.0), 2)

        p_explicit = bool(
            (c_stl and (c_stl.get("adminSettled") is True or c_stl.get("bankDisbursed") is True))
            or co.get("bankSettledAt")
        )
        r_explicit = bool(
            co.get("riderSettledAt")
            or co.get("riderAdminSettled")
            or (c_stl and c_stl.get("riderAdminSettled") is True)
        )
        if p_explicit and pk:
            partner_explicit_sum_by_key[pk] = round(partner_explicit_sum_by_key.get(pk, 0.0) + p_amt, 2)
        if r_explicit and rk:
            rider_explicit_sum_by_key[rk] = round(rider_explicit_sum_by_key.get(rk, 0.0) + r_amt, 2)

        chrono_meta.append({
            "oid": c_oid,
            "pk": pk,
            "rk": rk,
            "p_amt": p_amt,
            "r_amt": r_amt,
            "p_explicit": p_explicit,
            "r_explicit": r_explicit,
            "p_utr": str((c_stl or {}).get("utr") if p_explicit and (c_stl or {}).get("utr") else (co.get("utr") if co.get("bankSettledAt") else "") or ""),
            "r_utr": str(co.get("riderPayoutUtr") or ""),
        })

    partner_unlinked_pool = {
        pk: max(0.0, round(partner_disbursed_pool.get(pk, 0.0) - partner_explicit_sum_by_key.get(pk, 0.0), 2))
        for pk in partner_disbursed_pool
    }
    rider_unlinked_pool = {
        rk: max(0.0, round(rider_disbursed_pool.get(rk, 0.0) - rider_explicit_sum_by_key.get(rk, 0.0), 2))
        for rk in rider_disbursed_pool
    }

    order_settlement_state: Dict[str, Dict[str, Any]] = {}
    for cm in chrono_meta:
        oid = cm["oid"]
        pk = cm["pk"]
        rk = cm["rk"]
        p_amt = cm["p_amt"]
        r_amt = cm["r_amt"]

        if cm["p_explicit"] or p_amt <= 0.0:
            p_settled = p_amt
            p_utr = cm["p_utr"] or partner_disbursed_utr.get(pk, "")
        else:
            p_settled = 0.0
            p_utr = ""
            # 1) Allocate any explicit orderIds-linked disbursals up to their actual paid amount
            for ld in partner_linked_disbursals:
                if oid in ld["orderIds"] and ld["remaining"] > 0 and p_settled < p_amt:
                    take = min(round(p_amt - p_settled, 2), ld["remaining"])
                    ld["remaining"] = round(max(0.0, ld["remaining"] - take), 2)
                    p_settled = round(p_settled + take, 2)
                    if take > 0 and ld["utr"]:
                        p_utr = ld["utr"]
            # 2) Allocate any remaining entity-level FIFO pool
            if p_settled < p_amt:
                avail_p = partner_unlinked_pool.get(pk, 0.0)
                take_p = min(round(p_amt - p_settled, 2), avail_p)
                if take_p > 0:
                    partner_unlinked_pool[pk] = round(max(0.0, avail_p - take_p), 2)
                    p_settled = round(p_settled + take_p, 2)
                    p_utr = p_utr or partner_disbursed_utr.get(pk, "")

        if cm["r_explicit"] or r_amt <= 0.0:
            r_settled = r_amt
            r_utr = cm["r_utr"] or rider_disbursed_utr.get(rk, "")
        else:
            r_settled = 0.0
            r_utr = ""
            for ld in rider_linked_disbursals:
                if oid in ld["orderIds"] and ld["remaining"] > 0 and r_settled < r_amt:
                    take = min(round(r_amt - r_settled, 2), ld["remaining"])
                    ld["remaining"] = round(max(0.0, ld["remaining"] - take), 2)
                    r_settled = round(r_settled + take, 2)
                    if take > 0 and ld["utr"]:
                        r_utr = ld["utr"]
            if r_settled < r_amt:
                avail_r = rider_unlinked_pool.get(rk, 0.0)
                take_r = min(round(r_amt - r_settled, 2), avail_r)
                if take_r > 0:
                    rider_unlinked_pool[rk] = round(max(0.0, avail_r - take_r), 2)
                    r_settled = round(r_settled + take_r, 2)
                    r_utr = r_utr or rider_disbursed_utr.get(rk, "")

        p_pending = max(0.0, round(p_amt - p_settled, 2))
        r_pending = max(0.0, round(r_amt - r_settled, 2))
        order_settlement_state[oid] = {
            "partnerSettledAmount": p_settled,
            "partnerPendingAmount": p_pending,
            "partnerSettled": p_amt > 0 and p_pending <= 0.01,
            "partnerUtr": p_utr,
            "riderSettledAmount": r_settled,
            "riderPendingAmount": r_pending,
            "riderSettled": r_amt > 0 and r_pending <= 0.01,
            "riderUtr": r_utr,
        }

    rules_dict = (rules_doc or {}).get("rules") if isinstance((rules_doc or {}).get("rules"), dict) else {}
    discount_cfg = rules_dict.get("discount", {}) or {}
    platform_coupon_share_pct = float(discount_cfg.get("platformCouponSharePercent", 100.0))
    stl_rules_cfg = rules_dict.get("settlement", {}) or rules_dict.get("partnerSettlement", {}) or {}
    rider_rules_cfg = rules_dict.get("riderPayout", {}) or {}
    partner_cycle_days = max(1, int(stl_rules_cfg.get("partnerCycleDays") or 7))
    rider_cycle_days = max(1, int(rider_rules_cfg.get("cycleDays") or 1))
    cod_float_limit = float(rider_rules_cfg.get("codFloatLimit") or (rules_dict.get("cod") or {}).get("maxCashLimit") or 3000.0)
    today_ist_date = datetime.now(IST).date()
    today_ist_ymd = today_ist_date.isoformat()

    all_cities_raw = sorted({
        normalize_city_name(
            (o.get("partner") or {}).get("city") or (o.get("address") or {}).get("city") or o.get("city") or ""
        )
        for o in (orders_raw or [])
        if str((o.get("partner") or {}).get("city") or (o.get("address") or {}).get("city") or o.get("city") or "").strip()
    })
    available_cities = (
        [c for c in all_cities_raw if c.lower() in allowed_cities_set]
        if (not all_cities_scope and allowed_cities_set)
        else all_cities_raw
    )
    available_areas_set: set[str] = set()
    available_pins_set: set[str] = set()
    available_partners_map: Dict[str, str] = {}
    available_riders_map: Dict[str, str] = {}

    evaluated_orders: List[Dict[str, Any]] = []
    for o in orders_raw or []:
        oid = str(o.get("_id") or o.get("id") or "")
        code = str(o.get("code") or oid)
        pid = str((o.get("partner") or {}).get("id") or o.get("partnerId") or o.get("partner_id") or "")
        prt = partner_by_id.get(pid) or {}
        rid = str(
            (o.get("deliveryRider") or {}).get("id")
            or (o.get("rider") or {}).get("id")
            or o.get("riderId")
            or ride_rider_by_oid.get(oid)
            or ""
        )
        rdr = rider_by_id.get(rid) or {}

        fin_doc = fin_by_oid.get(oid)
        stl_doc = stl_by_oid.get(oid)
        real_fin = _compute_real_order_financials(
            o,
            fin_doc=fin_doc,
            settlement_doc=stl_doc,
            partner_doc=prt,
            ride_fare=ride_fare_by_oid.get(oid),
        )

        ymd = to_ist_date_str(o.get("createdAt") or o.get("created_at") or o.get("placedAt"))
        city_name = normalize_city_name(
            (o.get("partner") or {}).get("city")
            or (o.get("address") or {}).get("city")
            or o.get("city")
            or "",
            str(prt.get("city") or "Kasganj"),
        )
        area_name, pin_code = resolve_order_area_and_pincode(o, prt)
        partner_display = resolve_partner_display_name(
            pid,
            prt,
            user_by_id,
            user_by_phone,
            str((o.get("partner") or {}).get("name") or ""),
        )
        rider_display = resolve_rider_display_name(
            rid,
            rdr,
            user_by_id,
            user_by_phone,
            str((o.get("deliveryRider") or {}).get("name") or (o.get("rider") or {}).get("name") or ""),
            uses_own_fleet=bool(real_fin.get("usesOwnRiders")),
        )

        city_ok_for_facet = (
            (all_cities_scope or not allowed_cities_set or city_name.lower() in allowed_cities_set)
            and (not filters.city or filters.city.lower() == "all" or city_name.lower() == filters.city.strip().lower())
        )
        if city_ok_for_facet:
            if area_name and area_name != "Unspecified Area":
                available_areas_set.add(area_name)
            if pin_code:
                available_pins_set.add(pin_code)
            if pid:
                available_partners_map[pid] = partner_display
            if rid:
                available_riders_map[rid] = rider_display

        track, uses_own = resolve_partner_track(o, prt)
        pay_mode_raw = o.get("paymentMode") or (o.get("payment") or {}).get("mode") or (o.get("payment") or {}).get("method") or "cod"
        pay_mode = normalize_payment_mode(pay_mode_raw)

        if not _order_matches_filters(
            ymd=ymd,
            city=city_name,
            area=area_name,
            pincode=pin_code,
            track=track,
            uses_own=uses_own,
            pay_mode=pay_mode,
            partner_id=pid,
            rider_id=rid,
            filters=filters,
            start_ymd=start_ymd,
            end_ymd=end_ymd,
            all_cities_scope=all_cities_scope,
            allowed_cities_set=allowed_cities_set,
            allowed_pins_set=allowed_pins_set,
        ):
            continue

        snap = o.get("financialSnapshot") or o.get("pricingSnapshot") or {}
        totals = o.get("totals") or {}
        pay_block = o.get("payment") if isinstance(o.get("payment"), dict) else {}

        # Extract detailed tax breakdown for realized orders
        if real_fin["isRealizedRevenue"]:
            laundry_gst = float(
                (fin_doc or {}).get("laundryGst")
                if (fin_doc or {}).get("laundryGst") is not None
                else (snap.get("laundryGst") or 0.0)
            )
            platform_fee_gst = float(
                (fin_doc or {}).get("platformFeeGst")
                if (fin_doc or {}).get("platformFeeGst") is not None
                else (snap.get("platformFeeGst") or round(real_fin["platformFee"] * 0.18, 2))
            )
            delivery_gst = float(
                (fin_doc or {}).get("deliveryGst")
                if (fin_doc or {}).get("deliveryGst") is not None
                else (snap.get("deliveryGst") or max(0.0, round(real_fin["gstAmount"] - laundry_gst - platform_fee_gst, 2)))
            )
            comm_gst = float(
                (stl_doc or {}).get("commissionGst")
                if (stl_doc or {}).get("commissionGst") is not None
                else (
                    (fin_doc or {}).get("commissionGst")
                    if (fin_doc or {}).get("commissionGst") is not None
                    else (snap.get("commissionGst") if snap.get("commissionGst") is not None else round(real_fin["platformCommission"] * 0.18, 2))
                )
            )
            tcs_val = float(
                (stl_doc or {}).get("tcsDeduction")
                if (stl_doc or {}).get("tcsDeduction") is not None
                else ((fin_doc or {}).get("tcsAmount") if (fin_doc or {}).get("tcsAmount") is not None else (snap.get("tcsDeduction") or 0.0))
            )
            tds_val = float(
                (stl_doc or {}).get("tdsDeduction")
                if (stl_doc or {}).get("tdsDeduction") is not None
                else ((fin_doc or {}).get("tdsAmount") if (fin_doc or {}).get("tdsAmount") is not None else (snap.get("tdsDeduction") or 0.0))
            )
        else:
            laundry_gst = platform_fee_gst = delivery_gst = comm_gst = tcs_val = tds_val = 0.0

        # Discounts, Extra Discounts & Delivery Subsidies on realized orders (zero mix-up between coupon & VIP member discount)
        mem_block = o.get("membership") if isinstance(o.get("membership"), dict) else {}
        coupon_code = str(
            o.get("couponCode")
            or (o.get("coupon") if isinstance(o.get("coupon"), str) else (o.get("coupon") or {}).get("code"))
            or ""
        ).strip().upper()

        member_discount = float(
            snap.get("membershipDiscount")
            if snap.get("membershipDiscount") is not None
            else (
                snap.get("memberDiscount")
                if snap.get("memberDiscount") is not None
                else (totals.get("memberDiscount") or mem_block.get("memberDiscountAmount") or 0.0)
            )
        )
        member_discount = max(0.0, round(member_discount, 2))

        raw_snap_coupon = snap.get("couponDiscount")
        raw_order_coupon = o.get("couponDiscount")
        raw_fin_coupon = (fin_doc or {}).get("couponDiscount")
        raw_totals_coupon = totals.get("couponDiscount")

        if not coupon_code and member_discount > 0.0:
            # Historical orders stored member discount inside couponDiscount before strict split
            coupon_discount = 0.0
        else:
            cand_coupon = 0.0
            for cand_v in (raw_snap_coupon, raw_order_coupon, raw_fin_coupon, raw_totals_coupon):
                if cand_v is not None and float(cand_v) > 0.0:
                    cand_coupon = float(cand_v)
                    break
            if (
                coupon_code
                and member_discount > 0.0
                and snap.get("extraDiscount") is None
                and cand_coupon > member_discount
                and abs(float(snap.get("discount") or 0.0) - cand_coupon) < 0.05
            ):
                coupon_discount = max(0.0, round(cand_coupon - member_discount, 2))
            else:
                coupon_discount = max(0.0, round(cand_coupon, 2))

        explicit_extra = snap.get("extraDiscount")
        if explicit_extra is not None and snap.get("membershipDiscount") is not None:
            instant_discount = max(0.0, round(float(explicit_extra) - member_discount, 2))
        elif snap.get("instantDiscount") is not None:
            instant_discount = max(0.0, round(float(snap.get("instantDiscount") or 0.0), 2))
        else:
            snap_tot_disc = max(
                float(snap.get("totalDiscount") or 0.0),
                float(snap.get("discount") or 0.0),
                float(totals.get("discount") or 0.0),
                float(o.get("discount") or 0.0),
            )
            instant_discount = max(0.0, round(snap_tot_disc - coupon_discount - member_discount, 2))

        waived_surge = float(snap.get("waivedSurgeAmount") or o.get("waivedSurgeAmount") or 0.0)
        extra_discount = round(member_discount + instant_discount, 2)
        total_discount = round(coupon_discount + extra_discount, 2)

        subsidy_owner = str(real_fin.get("deliverySubsidyOwner") or "partner").lower()
        raw_del_subsidy = float(real_fin.get("deliverySubsidy") or 0.0)
        platform_del_subsidy = raw_del_subsidy if ((not uses_own) or subsidy_owner == "platform") else 0.0
        partner_del_subsidy = raw_del_subsidy if (uses_own and subsidy_owner == "partner") else 0.0
        is_member_order = bool(
            mem_block.get("isMemberOrder")
            or mem_block.get("active")
            or o.get("isMember")
            or member_discount > 0.0
            or waived_surge > 0.0
        )

        if not real_fin["isRealizedRevenue"]:
            total_discount = coupon_discount = member_discount = instant_discount = extra_discount = 0.0
            waived_surge = platform_del_subsidy = partner_del_subsidy = 0.0

        platform_coupon_burn = round(coupon_discount * (platform_coupon_share_pct / 100.0), 2) if coupon_discount > 0 else 0.0
        retained_fee = float(o.get("cancellationFee") or 0.0) if (real_fin["isCancelled"] and is_order_payment_received(o, fin_doc=fin_doc, stl_doc=stl_doc)) else 0.0

        stl_state = order_settlement_state.get(oid) or {}
        partner_settled_amt = float(stl_state.get("partnerSettledAmount") or 0.0) if real_fin["isRealizedRevenue"] else 0.0
        partner_pending_amt = float(stl_state.get("partnerPendingAmount") if stl_state else (real_fin["partnerPayout"] if real_fin["isRealizedRevenue"] else 0.0))
        partner_settled = bool(stl_state.get("partnerSettled", False)) if real_fin["isRealizedRevenue"] else False

        rider_settled_amt = float(stl_state.get("riderSettledAmount") or 0.0) if real_fin["isRealizedRevenue"] else 0.0
        rider_pending_amt = float(stl_state.get("riderPendingAmount") if stl_state else (real_fin["riderPayout"] if real_fin["isRealizedRevenue"] else 0.0))
        rider_settled = bool(stl_state.get("riderSettled", False)) if real_fin["isRealizedRevenue"] else False

        is_gst_reg_prt = bool(real_fin.get("isGstRegisteredPartner", False))
        own_del_payout = float(real_fin.get("ownFleetDeliveryPayout") or 0.0)
        partner_coupon_burn = paise_to_inr(max(0, to_paise(coupon_discount) - to_paise(platform_coupon_burn)))

        paisa = build_zero_sum_order_breakdown(
            items_subtotal=real_fin["itemsSubtotal"],
            delivery_fee=real_fin["deliveryFee"],
            platform_fee=real_fin["platformFee"],
            laundry_gst=laundry_gst,
            delivery_gst=delivery_gst,
            platform_fee_gst=platform_fee_gst,
            coupon_discount=coupon_discount,
            member_discount=member_discount,
            instant_discount=instant_discount,
            grand_total=real_fin["grandTotal"],
            platform_commission=real_fin["platformCommission"],
            commission_gst=comm_gst,
            tcs_deduction=tcs_val,
            tds_deduction=tds_val,
            partner_payout=real_fin["partnerPayout"],
            partner_coupon_burn=partner_coupon_burn,
            partner_delivery_subsidy=partner_del_subsidy,
            own_fleet_delivery_payout=own_del_payout,
            is_gst_registered_partner=is_gst_reg_prt,
            is_own_fleet=uses_own,
            rider_payout=real_fin["riderPayout"],
            gateway_fee=real_fin["gatewayFee"],
            is_realized=real_fin["isRealizedRevenue"],
            retained_fee=retained_fee,
            platform_delivery_subsidy=platform_del_subsidy,
            platform_extra_discount=extra_discount,
        )
        order_profit = paisa["platformNetMargin"]
        order_gross_profit = paisa["platformGrossMargin"]

        refund_amt = float(o.get("refundAmount") or (fin_doc or {}).get("refundAmount") or 0.0)
        is_paid_ref = is_order_refunded_paid(o, fin_doc=fin_doc)
        if is_paid_ref and refund_amt <= 0.0:
            refund_amt = resolve_order_grand_total(o, fin_doc)
        has_fin_movement = _has_financial_movement(real_fin, retained_fee, is_paid_ref, refund_amt)

        maturity_ymd = to_ist_date_str(o.get("deliveredAt") or o.get("completedAt") or o.get("createdAt")) or ymd or today_ist_ymd
        maturity_dt = _parse_ymd_date(maturity_ymd)
        if maturity_dt:
            partner_unlock_dt = maturity_dt + timedelta(days=partner_cycle_days)
            rider_unlock_dt = maturity_dt + timedelta(days=rider_cycle_days)
            partner_matured = partner_unlock_dt <= today_ist_date
            rider_matured = rider_unlock_dt <= today_ist_date
            partner_due_today = partner_unlock_dt == today_ist_date
            rider_due_today = rider_unlock_dt == today_ist_date
            partner_overdue = partner_unlock_dt < today_ist_date
            rider_overdue = rider_unlock_dt < today_ist_date
            partner_unlock_str = partner_unlock_dt.isoformat()
            rider_unlock_str = rider_unlock_dt.isoformat()
        else:
            partner_matured = False
            rider_matured = False
            partner_due_today = False
            rider_due_today = False
            partner_overdue = False
            rider_overdue = False
            partner_unlock_str = ""
            rider_unlock_str = ""

        evaluated_orders.append({
            "orderId": oid,
            "orderCode": code,
            "ymd": ymd or "Unknown",
            "maturityYmd": maturity_ymd,
            "createdAt": o.get("createdAt") or o.get("created_at") or "",
            "deliveredAt": o.get("deliveredAt") or o.get("completedAt") or "",
            "status": str(o.get("status") or "placed").lower(),
            "city": city_name,
            "area": area_name,
            "pincode": pin_code or "—",
            "partnerTrack": track,
            "usesOwnRiders": uses_own,
            "isGstRegisteredPartner": is_gst_reg_prt,
            "customerId": str(o.get("userId") or o.get("user_id") or (o.get("customer") or {}).get("id") or ""),
            "customerName": str(o.get("customerName") or (o.get("customer") or {}).get("name") or "Customer"),
            "partnerId": pid,
            "partnerName": partner_display,
            "riderId": rid,
            "riderName": rider_display,
            "paymentMode": pay_mode,
            "paymentRef": str(pay_block.get("razorpayPaymentId") or pay_block.get("transactionId") or (fin_doc or {}).get("transactionRef") or ""),
            "settlementUtr": str((stl_state or {}).get("partnerUtr") or ""),
            "riderSettlementUtr": str((stl_state or {}).get("riderUtr") or ""),
            "partnerSettledAmount": round(partner_settled_amt, 2),
            "partnerPendingAmount": round(partner_pending_amt, 2),
            "partnerSettled": partner_settled,
            "partnerMatured": partner_matured,
            "partnerDueToday": partner_due_today,
            "partnerOverdue": partner_overdue,
            "partnerUnlockDate": partner_unlock_str,
            "riderSettledAmount": round(rider_settled_amt, 2),
            "riderPendingAmount": round(rider_pending_amt, 2),
            "riderSettled": rider_settled,
            "riderMatured": rider_matured,
            "riderDueToday": rider_due_today,
            "riderOverdue": rider_overdue,
            "riderUnlockDate": rider_unlock_str,
            "retainedFee": round(retained_fee, 2),
            "isPaidRefund": is_paid_ref,
            "hasFinancialMovement": has_fin_movement,
            "refundAmount": round(refund_amt, 2) if is_paid_ref else 0.0,
            "refundReason": str(o.get("refundReason") or o.get("cancellationReason") or ""),
            "refundId": str(pay_block.get("razorpayRefundId") or o.get("refundId") or ""),
            "couponCode": coupon_code,
            "totalDiscount": round(total_discount, 2),
            "couponDiscount": round(coupon_discount, 2),
            "memberDiscount": round(member_discount, 2),
            "instantDiscount": round(instant_discount, 2),
            "extraDiscount": round(extra_discount, 2),
            "waivedSurgeAmount": round(waived_surge, 2),
            "platformDeliverySubsidy": round(platform_del_subsidy, 2),
            "partnerDeliverySubsidy": round(partner_del_subsidy, 2),
            "isMemberOrder": is_member_order,
            "platformCouponBurn": round(platform_coupon_burn, 2),
            "partnerCouponBurn": round(partner_coupon_burn, 2),
            "taxBreakdown": {
                "laundryGst": round(laundry_gst, 2),
                "quickpressServiceGst": paisa["quickpressServiceGst"],
                "partnerPassThroughGst": paisa["partnerPassThroughGst"],
                "platformFeeGst": round(platform_fee_gst, 2),
                "deliveryGst": round(delivery_gst, 2),
                "commissionGst": round(comm_gst, 2),
                "tcs": round(tcs_val, 2),
                "tds": round(tds_val, 2),
                "quickpressTaxHeld": paisa["quickpressTaxHeld"],
            },
            "paisaEquation": paisa,
            "orderGrossProfit": order_gross_profit,
            "orderProfit": order_profit,
            "financials": real_fin,
        })

    # Memberships (paid subscription transactions + complimentary grants + SAC 999799 GST breakdown)
    from app.services.marketplace_tax_service import compute_subscription_gst_breakdown

    paid_memberships: List[Dict[str, Any]] = []
    complimentary_memberships: List[Dict[str, Any]] = []
    for mt in mem_txns_raw or []:
        st = str(mt.get("payment_status") or mt.get("status") or "").lower()
        tx_type = str(mt.get("type") or mt.get("kind") or "subscribe").lower()
        amt = float(mt.get("amount") or mt.get("amount_paid") or 0.0)
        ymd = to_ist_date_str(mt.get("subscribed_at") or mt.get("renewal_at") or mt.get("created_at") or mt.get("createdAt"))
        pm = normalize_payment_mode(mt.get("payment_method") or mt.get("payment_mode") or "online")
        uid = str(mt.get("user_id") or "")
        usr = user_by_id.get(uid) or {}
        u_city = str(mt.get("city") or usr.get("city") or "")
        if not _row_matches_simple_filters(
            ymd=ymd,
            city=u_city,
            pay_mode=(pm if amt > 0 else None),
            filters=filters,
            start_ymd=start_ymd,
            end_ymd=end_ymd,
            all_cities_scope=all_cities_scope,
            allowed_cities_set=allowed_cities_set,
        ):
            continue

        if amt <= 0 or st == "free" or tx_type in ("admin_grant", "admin_extend"):
            if tx_type not in ("admin_revoke", "cancel", "expire"):
                complimentary_memberships.append({
                    "id": str(mt.get("_id") or mt.get("id") or ""),
                    "userId": uid,
                    "customerName": str(mt.get("user_name") or usr.get("display_name") or usr.get("name") or "Member"),
                    "planId": str(mt.get("plan_id") or "plus"),
                    "billingCycle": str(mt.get("billing_cycle") or "monthly"),
                    "type": tx_type,
                    "reference": str(mt.get("payment_reference") or "Admin Grant"),
                    "ymd": ymd or "Unknown",
                    "city": u_city or "All Cities",
                })
            continue

        if st not in ("paid", "completed", "captured", "success"):
            continue

        tax_bk = mt.get("tax_breakdown") if isinstance(mt.get("tax_breakdown"), dict) and mt.get("tax_breakdown") else compute_subscription_gst_breakdown(amt)
        gst_amt = float(mt.get("gst_amount") if mt.get("gst_amount") is not None else (tax_bk.get("totalGst") or 0.0))
        if gst_amt <= 0.0 and amt > 0.0:
            tax_bk = compute_subscription_gst_breakdown(amt)
            gst_amt = float(tax_bk.get("totalGst") or 0.0)
        taxable_val = max(0.0, round(amt - gst_amt, 2))
        pg_rate = float((rules_dict.get("settlement") or {}).get("gatewayFeePercent", 2.0) or 2.0) / 100.0
        sub_pg_fee = round(amt * pg_rate, 2) if pm == "online" else 0.0
        net_ex_gst = round(taxable_val - sub_pg_fee, 2)

        paid_memberships.append({
            "id": str(mt.get("_id") or mt.get("id") or ""),
            "userId": uid,
            "customerName": str(mt.get("user_name") or usr.get("display_name") or usr.get("name") or "Member"),
            "planId": str(mt.get("plan_id") or "plus"),
            "billingCycle": str(mt.get("billing_cycle") or "monthly"),
            "amount": round(amt, 2),
            "taxableValue": taxable_val,
            "gstAmount": round(gst_amt, 2),
            "gatewayFee": sub_pg_fee,
            "netExGst": net_ex_gst,
            "paymentMode": pm,
            "reference": str(mt.get("payment_reference") or mt.get("razorpay_payment_id") or ""),
            "ymd": ymd or "Unknown",
            "city": u_city or "All Cities",
            "kind": tx_type,
        })

    # Wallet Loyalty Point Redemptions & Cashback / Promotional Credits (Platform Promo Burn outside Orders)
    loyalty_cashback_rows: List[Dict[str, Any]] = []
    for wt in wallet_txns_raw or []:
        w_kind = str(wt.get("kind") or wt.get("type") or "").strip().lower()
        w_dir = str(wt.get("direction") or "credit").strip().lower()
        is_promo_wallet = w_kind in ("loyalty-redemption", "reward-credit", "order-cashback", "cashback", "promo-cashback")
        if not is_promo_wallet:
            continue
        amt_w = round(float(wt.get("amount") or 0.0), 2)
        if amt_w <= 0.0:
            continue
        ymd_w = to_ist_date_str(wt.get("createdAt") or wt.get("created_at") or wt.get("timestamp"))
        uid_w = str(wt.get("userId") or wt.get("user_id") or "")
        usr_w = user_by_id.get(uid_w) or {}
        city_w = str(wt.get("city") or usr_w.get("city") or "")
        if not _row_matches_simple_filters(
            ymd=ymd_w,
            city=city_w,
            pay_mode=None,
            filters=filters,
            start_ymd=start_ymd,
            end_ymd=end_ymd,
            all_cities_scope=all_cities_scope,
            allowed_cities_set=allowed_cities_set,
        ):
            continue
        loyalty_cashback_rows.append({
            "id": str(wt.get("_id") or wt.get("id") or ""),
            "userId": uid_w,
            "customerName": str(usr_w.get("display_name") or usr_w.get("name") or "Customer"),
            "kind": w_kind,
            "categoryLabel": "Loyalty Point Redemption" if w_kind == "loyalty-redemption" else "Cashback / Reward Credit",
            "title": str(wt.get("title") or wt.get("description") or w_kind.replace("-", " ").title()),
            "amount": amt_w,
            "city": city_w or "Platform",
            "ymd": ymd_w or "Unknown",
        })

    active_memberships = [
        m for m in (memberships_raw or [])
        if str(m.get("status") or "").lower() == "active" and str(m.get("plan_id") or "free").lower() != "free"
    ]

    # Referrals across customer & multi-role programs
    referral_rows: List[Dict[str, Any]] = []
    for rt in ref_txns_raw or []:
        ymd = to_ist_date_str(rt.get("created_at") or rt.get("createdAt"))
        if not date_in_range(ymd, start_ymd, end_ymd):
            continue
        reward_amt = float(rt.get("referrer_reward") or rt.get("reward_amount") or 0.0)
        referee_disc = float(rt.get("referee_discount") or 0.0)
        st = str(rt.get("status") or "pending").lower()
        credited = st in ("credited", "completed", "paid", "rewarded", "qualified")
        uid_ref = str(rt.get("referrer_id") or "")
        uid_new = str(rt.get("referee_id") or "")
        referral_rows.append({
            "id": str(rt.get("_id") or rt.get("id") or ""),
            "program": "Customer Referral",
            "code": str(rt.get("referral_code") or ""),
            "referrerName": str((user_by_id.get(uid_ref) or {}).get("display_name") or rt.get("referrer_name") or uid_ref or "Referrer"),
            "refereeName": str((user_by_id.get(uid_new) or {}).get("display_name") or rt.get("referee_name") or uid_new or "Invited User"),
            "orderId": str(rt.get("order_id") or ""),
            "rewardAmount": round(reward_amt, 2),
            "refereeBenefit": round(referee_disc, 2),
            "status": "Credited" if credited else "Pending",
            "credited": credited,
            "ymd": ymd or "Unknown",
        })
    for mr in multi_ref_raw or []:
        ymd = to_ist_date_str(mr.get("created_at") or mr.get("createdAt"))
        if not date_in_range(ymd, start_ymd, end_ymd):
            continue
        amt = float(mr.get("reward_amount") or mr.get("amount") or 0.0)
        st = str(mr.get("status") or "pending").lower()
        credited = st in ("credited", "settled", "completed", "paid")
        referral_rows.append({
            "id": str(mr.get("_id") or mr.get("id") or ""),
            "program": f"{str(mr.get('referrer_role') or 'Multi').title()} Referral",
            "code": str(mr.get("referral_code") or ""),
            "referrerName": str(mr.get("referrer_name") or mr.get("referrer_id") or "Referrer"),
            "refereeName": str(mr.get("referee_name") or mr.get("referee_id") or "Referee"),
            "orderId": str(mr.get("order_id") or ""),
            "rewardAmount": round(amt, 2),
            "refereeBenefit": 0.0,
            "status": "Credited" if credited else "Pending",
            "credited": credited,
            "ymd": ymd or "Unknown",
        })

    # Expenses & Tax Challans & Bonuses
    expense_rows: List[Dict[str, Any]] = []
    for ex in expenses_raw or []:
        ymd = to_ist_date_str(ex.get("date") or ex.get("createdAt"))
        if not _row_matches_simple_filters(
            ymd=ymd,
            city=ex.get("city"),
            pay_mode=None,
            filters=filters,
            start_ymd=start_ymd,
            end_ymd=end_ymd,
            all_cities_scope=all_cities_scope,
            allowed_cities_set=allowed_cities_set,
        ):
            continue
        tx_amt = paise_to_inr(to_paise(ex.get("taxAmount") or 0.0))
        itc_eligible = bool(ex.get("itcEligible", tx_amt > 0))
        expense_rows.append({
            "id": str(ex.get("id") or ex.get("_id") or ""),
            "title": str(ex.get("title") or ex.get("description") or "Operating Expense"),
            "category": str(ex.get("category") or "GENERAL"),
            "baseAmount": paise_to_inr(to_paise(ex.get("baseAmount") or 0.0)),
            "taxAmount": tx_amt,
            "itcAmount": tx_amt if itc_eligible else 0.0,
            "totalAmount": paise_to_inr(to_paise(ex.get("totalAmount") or ex.get("amount") or 0.0)),
            "itcEligible": itc_eligible,
            "city": str(ex.get("city") or "All Cities"),
            "ymd": ymd or "Unknown",
            "vendor": str(ex.get("vendor") or ex.get("addedBy") or "Admin"),
        })

    challan_rows: List[Dict[str, Any]] = []
    for ch in challans_raw or []:
        ymd = to_ist_date_str(ch.get("paymentDate") or ch.get("createdAt"))
        if not date_in_range(ymd, start_ymd, end_ymd):
            continue
        amt = float(ch.get("totalChallanAmount") or (float(ch.get("cgstPaid") or 0.0) + float(ch.get("sgstPaid") or 0.0) + float(ch.get("igstPaid") or 0.0) + float(ch.get("cessPaid") or 0.0) + float(ch.get("interestFee") or 0.0)))
        challan_rows.append({
            "id": str(ch.get("id") or ch.get("_id") or ""),
            "cpin": str(ch.get("cpin") or ""),
            "cin": str(ch.get("cin") or ""),
            "taxPeriod": str(ch.get("taxPeriod") or ""),
            "paymentDate": ymd or "",
            "totalAmount": round(amt, 2),
            "cgstPaid": round(float(ch.get("cgstPaid") or 0.0), 2),
            "sgstPaid": round(float(ch.get("sgstPaid") or 0.0), 2),
            "igstPaid": round(float(ch.get("igstPaid") or 0.0), 2),
        })

    bonus_rows: List[Dict[str, Any]] = []
    for b in bonuses_raw or []:
        ymd = to_ist_date_str(b.get("createdAt"))
        if not date_in_range(ymd, start_ymd, end_ymd):
            continue
        bonus_rows.append({
            "id": str(b.get("_id") or b.get("id") or ""),
            "entityId": str(b.get("entityId") or ""),
            "entityType": str(b.get("entityType") or "rider").lower(),
            "amount": round(float(b.get("amount") or 0.0), 2),
            "reason": str(b.get("reason") or "Performance Bonus"),
            "ymd": ymd or "Unknown",
        })

    comp_rows: List[Dict[str, Any]] = []
    for c in comp_raw or []:
        ymd = to_ist_date_str(c.get("createdAt"))
        if not date_in_range(ymd, start_ymd, end_ymd):
            continue
        comp_rows.append({
            "id": str(c.get("_id") or c.get("id") or ""),
            "orderId": str(c.get("orderId") or ""),
            "amount": round(float(c.get("amount") or 0.0), 2),
            "reason": str(c.get("reason") or "Customer Compensation"),
            "ymd": ymd or "Unknown",
        })

    # Real monetary refunds (avoid double-counting orders already marked isPaidRefund)
    seen_refund_oids = {eo["orderId"] for eo in evaluated_orders if eo["isPaidRefund"]}
    refund_rows: List[Dict[str, Any]] = []
    for eo in evaluated_orders:
        if eo["isPaidRefund"] and eo["refundAmount"] > 0:
            refund_rows.append({
                "id": eo["refundId"] or f"REF-{eo['orderCode']}",
                "orderId": eo["orderId"],
                "orderCode": eo["orderCode"],
                "customerName": eo["customerName"],
                "partnerName": eo["partnerName"],
                "city": eo["city"],
                "amount": eo["refundAmount"],
                "paymentMode": eo["paymentMode"],
                "reason": eo["refundReason"] or "Order Refund",
                "source": "Order Refund",
                "status": "Processed",
                "ymd": eo["ymd"],
            })
    for rf in refunds_raw or []:
        oid = str(rf.get("order_id") or rf.get("orderId") or "")
        if oid and oid in seen_refund_oids:
            continue
        st = str(rf.get("status") or "").lower()
        amt = float(rf.get("amount") or 0.0)
        if amt <= 0 or st in ("rejected", "failed", "cancelled"):
            continue
        ymd = to_ist_date_str(rf.get("created_at") or rf.get("createdAt"))
        if not date_in_range(ymd, start_ymd, end_ymd):
            continue
        refund_rows.append({
            "id": str(rf.get("_id") or rf.get("id") or ""),
            "orderId": oid,
            "orderCode": oid,
            "customerName": str(rf.get("customer_name") or (user_by_id.get(str(rf.get("user_id") or "")) or {}).get("display_name") or "Customer"),
            "partnerName": str(rf.get("partner_name") or "—"),
            "city": str(rf.get("city") or "All Cities"),
            "amount": round(amt, 2),
            "paymentMode": str(rf.get("method") or "online"),
            "reason": str(rf.get("reason") or "Refund"),
            "source": "Refund Ledger",
            "status": str(rf.get("status") or "Processed").title(),
            "ymd": ymd or "Unknown",
        })

    # COD custody & Bank Accounts (synthesized across cod_collections, delivered COD orders, cod_deposits, rider_deposit_orders, wallet_transactions)
    cod_custody = build_cod_custody_ledger(
        evaluated_orders=evaluated_orders,
        cod_colls_raw=cod_colls_raw or [],
        cod_deposits_raw=cod_deposits_raw or [],
        rider_deposit_orders_raw=rider_deposit_orders_raw or [],
        wallet_txns_raw=wallet_txns_raw or [],
        rider_by_id=rider_by_id,
        user_by_id=user_by_id,
        user_by_phone=user_by_phone,
        filters_city=filters.city,
        start_ymd=start_ymd,
        end_ymd=end_ymd,
        date_in_range_fn=date_in_range,
        to_ist_date_fn=to_ist_date_str,
    )
    cod_rows: List[Dict[str, Any]] = cod_custody["codRows"]
    cod_deposit_events: List[Dict[str, Any]] = cod_custody["codDepositEvents"]
    rider_cod_summary: List[Dict[str, Any]] = cod_custody["riderCodSummary"]

    bank_rows: List[Dict[str, Any]] = [
        {
            "id": str(b.get("id") or b.get("_id") or ""),
            "bankName": str(b.get("bankName") or "Corporate Bank"),
            "accountNumber": str(b.get("accountNumber") or "XXXX"),
            "accountType": str(b.get("accountType") or "CURRENT"),
            "ifsc": str(b.get("ifsc") or ""),
            "balance": round(float(b.get("balance") or 0.0), 2),
            "primary": bool(b.get("primary", False)),
            "status": str(b.get("status") or "ACTIVE"),
        }
        for b in (bank_accounts_raw or [])
    ]

    # Aggregate Core KPIs strictly in integer paise (exclude ₹0.00 unpaid/cancelled entries from Finance Ledgers)
    monetary_orders = [eo for eo in evaluated_orders if eo.get("hasFinancialMovement")]
    unpaid_excluded_orders = [eo for eo in evaluated_orders if not eo.get("hasFinancialMovement")]
    realized_orders = [eo for eo in monetary_orders if eo["financials"]["isRealizedRevenue"]]
    delivered_orders = [eo for eo in monetary_orders if eo["status"] in ("delivered", "delivery_otp_verified")]
    cancelled_orders = [eo for eo in evaluated_orders if eo["financials"]["isCancelled"]]
    inflight_orders = [eo for eo in monetary_orders if not eo["financials"]["isCancelled"] and not eo["financials"]["isRefunded"] and eo["status"] not in ("delivered", "delivery_otp_verified")]

    order_revenue = paise_to_inr(sum_paise(eo["financials"]["grandTotal"] for eo in realized_orders))
    membership_revenue = paise_to_inr(sum_paise(m["amount"] for m in paid_memberships))
    membership_gst_total = paise_to_inr(sum_paise(m["gstAmount"] for m in paid_memberships))
    membership_taxable_revenue = paise_to_inr(sum_paise(m["taxableValue"] for m in paid_memberships))
    membership_pg_fee_total = paise_to_inr(sum_paise(m["gatewayFee"] for m in paid_memberships))
    membership_net_ex_gst = paise_to_inr(sum_paise(m["netExGst"] for m in paid_memberships))
    retained_fees = paise_to_inr(sum_paise(eo["retainedFee"] for eo in evaluated_orders))
    total_revenue = paise_to_inr(to_paise(order_revenue) + to_paise(membership_revenue) + to_paise(retained_fees))

    bank_gateway_received = paise_to_inr(
        sum_paise(eo["financials"]["grandTotal"] for eo in realized_orders if eo["paymentMode"] == "online")
        + sum_paise(m["amount"] for m in paid_memberships if m["paymentMode"] == "online")
    )
    cod_cash_received = paise_to_inr(
        sum_paise(eo["financials"]["grandTotal"] for eo in realized_orders if eo["paymentMode"] == "cod")
        + sum_paise(m["amount"] for m in paid_memberships if m["paymentMode"] == "cod")
    )
    wallet_received = paise_to_inr(
        sum_paise(eo["financials"]["grandTotal"] for eo in realized_orders if eo["paymentMode"] == "wallet")
        + sum_paise(m["amount"] for m in paid_memberships if m["paymentMode"] == "wallet")
    )
    total_received = paise_to_inr(to_paise(bank_gateway_received) + to_paise(cod_cash_received) + to_paise(wallet_received))
    pending_receivables = paise_to_inr(sum_paise(
        eo["financials"]["grandTotal"]
        for eo in evaluated_orders
        if not eo["financials"]["isCancelled"] and not eo["financials"]["isRefunded"] and not eo["financials"]["paymentReceived"]
    ))

    partner_order_payout = paise_to_inr(sum_paise(eo["financials"]["partnerPayout"] for eo in realized_orders))
    partner_bonus_total = paise_to_inr(sum_paise(b["amount"] for b in bonus_rows if b["entityType"] == "partner"))
    total_partner_payout = paise_to_inr(to_paise(partner_order_payout) + to_paise(partner_bonus_total))
    partner_settled_payout = paise_to_inr(sum_paise(eo["partnerSettledAmount"] for eo in realized_orders) + to_paise(partner_bonus_total))
    partner_pending_payout = paise_to_inr(sum_paise(eo["partnerPendingAmount"] for eo in realized_orders))

    rider_order_payout = paise_to_inr(sum_paise(eo["financials"]["riderPayout"] for eo in realized_orders))
    rider_bonus_total = paise_to_inr(sum_paise(b["amount"] for b in bonus_rows if b["entityType"] != "partner"))
    total_rider_payout = paise_to_inr(to_paise(rider_order_payout) + to_paise(rider_bonus_total))
    rider_settled_payout = paise_to_inr(sum_paise(eo["riderSettledAmount"] for eo in realized_orders) + to_paise(rider_bonus_total))
    rider_pending_payout = paise_to_inr(sum_paise(eo["riderPendingAmount"] for eo in realized_orders))

    bank_accounts_balance = paise_to_inr(sum_paise(b["balance"] for b in bank_rows))
    cod_collected_total = cod_custody["totalCollected"] if cod_rows else cod_cash_received
    cod_deposited_to_bank = cod_custody["totalDeposited"]
    cod_pending_vault = cod_custody["totalPending"] if cod_rows else max(0.0, paise_to_inr(to_paise(cod_cash_received) - to_paise(cod_deposited_to_bank)))
    challans_paid_total = paise_to_inr(sum_paise(c["totalAmount"] for c in challan_rows))
    expenses_total = paise_to_inr(sum_paise(e["totalAmount"] for e in expense_rows))
    expense_itc_total = paise_to_inr(sum_paise(e.get("itcAmount", 0.0) for e in expense_rows))
    comp_total = paise_to_inr(sum_paise(c["amount"] for c in comp_rows))
    total_refund = paise_to_inr(sum_paise(r["amount"] for r in refund_rows))
    gateway_fees_total = paise_to_inr(sum_paise(eo["financials"]["gatewayFee"] for eo in realized_orders))
    all_gateway_fees_total = paise_to_inr(to_paise(gateway_fees_total) + to_paise(membership_pg_fee_total))

    bank_escrow_net = paise_to_inr(
        to_paise(bank_gateway_received)
        + to_paise(cod_deposited_to_bank)
        - to_paise(partner_settled_payout)
        - to_paise(rider_settled_payout)
        - to_paise(challans_paid_total)
        - to_paise(expenses_total)
        - to_paise(comp_total)
        - to_paise(gateway_fees_total)
    )
    total_cash_and_bank = paise_to_inr(to_paise(bank_accounts_balance) + to_paise(bank_escrow_net) + to_paise(cod_pending_vault))

    tax_service_gst = paise_to_inr(sum_paise(eo["taxBreakdown"]["laundryGst"] for eo in realized_orders))
    tax_qp_service_gst = paise_to_inr(sum_paise(eo["taxBreakdown"]["quickpressServiceGst"] for eo in realized_orders))
    tax_partner_pass_through = paise_to_inr(sum_paise(eo["taxBreakdown"]["partnerPassThroughGst"] for eo in realized_orders))
    tax_platform_gst = paise_to_inr(sum_paise(eo["taxBreakdown"]["platformFeeGst"] for eo in realized_orders))
    tax_delivery_gst = paise_to_inr(sum_paise(eo["taxBreakdown"]["deliveryGst"] for eo in realized_orders))
    tax_comm_gst = paise_to_inr(sum_paise(eo["taxBreakdown"]["commissionGst"] for eo in realized_orders))
    tax_tcs = paise_to_inr(sum_paise(eo["taxBreakdown"]["tcs"] for eo in realized_orders))
    tax_tds = paise_to_inr(sum_paise(eo["taxBreakdown"]["tds"] for eo in realized_orders))
    quickpress_tax_liability = paise_to_inr(
        to_paise(tax_qp_service_gst)
        + to_paise(tax_platform_gst)
        + to_paise(tax_delivery_gst)
        + to_paise(tax_comm_gst)
        + to_paise(membership_gst_total)
        + to_paise(tax_tcs)
        + to_paise(tax_tds)
    )
    total_tax = paise_to_inr(to_paise(quickpress_tax_liability) + to_paise(tax_partner_pass_through))
    net_tax_payable = paise_to_inr(max(0, to_paise(quickpress_tax_liability) - to_paise(expense_itc_total) - to_paise(challans_paid_total)))

    # 3 Distinct Promotional / Discount Buckets + Combined Roll-up
    total_coupon_burn = paise_to_inr(sum_paise(eo["couponDiscount"] for eo in realized_orders))
    coupon_orders_count = sum(1 for eo in realized_orders if eo["couponDiscount"] > 0 or eo["couponCode"])
    platform_coupon_burn = paise_to_inr(sum_paise(eo["platformCouponBurn"] for eo in realized_orders))
    partner_coupon_burn = paise_to_inr(max(0, to_paise(total_coupon_burn) - to_paise(platform_coupon_burn)))

    total_member_discount = paise_to_inr(sum_paise(eo["memberDiscount"] for eo in realized_orders))
    total_instant_discount = paise_to_inr(sum_paise(eo["instantDiscount"] for eo in realized_orders))
    total_waived_surge = paise_to_inr(sum_paise(eo["waivedSurgeAmount"] for eo in realized_orders))
    total_extra_discount = paise_to_inr(to_paise(total_member_discount) + to_paise(total_instant_discount))
    extra_discount_count = sum(1 for eo in realized_orders if eo["extraDiscount"] > 0 or eo["waivedSurgeAmount"] > 0)

    platform_del_subsidy_total = paise_to_inr(sum_paise(eo["platformDeliverySubsidy"] for eo in realized_orders))
    partner_del_subsidy_total = paise_to_inr(sum_paise(eo["partnerDeliverySubsidy"] for eo in realized_orders))
    member_delivery_subsidy_total = paise_to_inr(
        sum_paise(eo["platformDeliverySubsidy"] for eo in realized_orders if eo.get("isMemberOrder"))
    )
    loyalty_redemption_total = paise_to_inr(
        sum_paise(w["amount"] for w in loyalty_cashback_rows if w["kind"] == "loyalty-redemption")
    )
    cashback_reward_total = paise_to_inr(
        sum_paise(w["amount"] for w in loyalty_cashback_rows if w["kind"] != "loyalty-redemption")
    )
    referee_discount_total = paise_to_inr(sum_paise(r.get("refereeBenefit", 0.0) for r in referral_rows))

    total_other_discount = paise_to_inr(
        to_paise(platform_del_subsidy_total)
        + to_paise(loyalty_redemption_total)
        + to_paise(cashback_reward_total)
        + to_paise(comp_total)
        + to_paise(referee_discount_total)
    )
    other_discount_count = (
        sum(1 for eo in realized_orders if eo["platformDeliverySubsidy"] > 0)
        + len(loyalty_cashback_rows)
        + len(comp_rows)
        + sum(1 for r in referral_rows if float(r.get("refereeBenefit") or 0) > 0)
    )

    # Order Direct Discounts (`coupon + extraDiscount`) + Total Promotional Cost with Other Subsidies
    total_discount = paise_to_inr(to_paise(total_coupon_burn) + to_paise(total_extra_discount))
    total_all_discounts_and_subsidies = paise_to_inr(to_paise(total_discount) + to_paise(total_other_discount))
    platform_all_discounts_and_subsidies = paise_to_inr(
        to_paise(platform_coupon_burn) + to_paise(total_extra_discount) + to_paise(total_other_discount)
    )

    total_refer_rewards = paise_to_inr(sum_paise(r["rewardAmount"] for r in referral_rows if r["credited"]))
    referral_qualified_count = sum(1 for r in referral_rows if r["credited"])

    platform_commission_total = paise_to_inr(sum_paise(eo["financials"]["platformCommission"] for eo in realized_orders))
    platform_fee_total = paise_to_inr(sum_paise(eo["financials"]["platformFee"] for eo in realized_orders))
    delivery_subsidy_total = paise_to_inr(sum_paise(eo["financials"]["deliverySubsidy"] for eo in realized_orders))

    # Membership P&L Contribution (Net Ex-GST & PG minus Member Benefits Borne)
    member_perks_burned = paise_to_inr(
        to_paise(total_member_discount) + to_paise(member_delivery_subsidy_total) + to_paise(total_waived_surge)
    )
    membership_net_contribution = paise_to_inr(
        to_paise(membership_net_ex_gst) - to_paise(total_member_discount) - to_paise(member_delivery_subsidy_total)
    )

    # Gross Operating Profit (before Promo Coupons, Extra Discounts, Other Subsidies, Referrals, Gateway Fees & OPEX)
    orders_gross_margin_total = paise_to_inr(sum_paise(eo["orderGrossProfit"] for eo in evaluated_orders))
    gross_profit = paise_to_inr(to_paise(orders_gross_margin_total) + to_paise(membership_taxable_revenue))

    # True Bottom-Line Net Profit (exact P&L reconciliation across all cash/wallet promo & OPEX lines)
    orders_margin_total = paise_to_inr(sum_paise(eo["orderProfit"] for eo in evaluated_orders))
    total_profit = paise_to_inr(
        to_paise(orders_margin_total)
        + to_paise(membership_net_ex_gst)
        - to_paise(loyalty_redemption_total)
        - to_paise(cashback_reward_total)
        - to_paise(referee_discount_total)
        - to_paise(total_refer_rewards)
        - to_paise(comp_total)
        - to_paise(expenses_total)
    )
    net_profit = total_profit
    net_profit_margin_pct = round((net_profit / total_revenue * 100.0) if total_revenue > 0 else 0.0, 2)

    pnl_waterfall = [
        {"key": "gross_profit", "label": "Gross Platform Profit (Orders + Memberships ex-GST)", "category": "Inflow", "amount": gross_profit, "tone": "positive"},
        {"key": "coupon", "label": "Coupon Discount Burn (QuickPress Share)", "category": "Discount", "amount": -platform_coupon_burn, "tone": "negative"},
        {"key": "extra_discount", "label": "Extra Discount (VIP Member % Off + Instant)", "category": "Discount", "amount": -total_extra_discount, "tone": "negative"},
        {"key": "delivery_subsidy", "label": "Free Delivery Subsidies (Platform Borne)", "category": "Subsidy", "amount": -platform_del_subsidy_total, "tone": "negative"},
        {"key": "loyalty_cashback", "label": "Loyalty Redemptions, Cashback & Goodwill Comp", "category": "Other Discount", "amount": -paise_to_inr(to_paise(loyalty_redemption_total) + to_paise(cashback_reward_total) + to_paise(comp_total) + to_paise(referee_discount_total)), "tone": "negative"},
        {"key": "refer", "label": "Referral Rewards Credited", "category": "Growth", "amount": -total_refer_rewards, "tone": "negative"},
        {"key": "gateway", "label": "Payment Gateway MDR Fees (Orders + Plus)", "category": "Fee", "amount": -all_gateway_fees_total, "tone": "negative"},
        {"key": "opex", "label": "Operating Expenses (OPEX)", "category": "Expense", "amount": -expenses_total, "tone": "negative"},
        {"key": "net_profit", "label": "True Bottom-Line Net Profit", "category": "Net", "amount": net_profit, "pctOfRevenue": net_profit_margin_pct, "tone": "positive" if net_profit >= 0 else "negative"},
    ]

    # Day-Wise Aggregation
    days_map: Dict[str, Dict[str, Any]] = {}
    def _ensure_day(d_key: str) -> Dict[str, Any]:
        if d_key not in days_map:
            days_map[d_key] = {
                "date": d_key,
                "orders": 0,
                "realizedOrders": 0,
                "revenue": 0.0,
                "received": 0.0,
                "partnerPayout": 0.0,
                "riderPayout": 0.0,
                "couponDiscount": 0.0,
                "extraDiscount": 0.0,
                "otherDiscount": 0.0,
                "discount": 0.0,
                "membershipNet": 0.0,
                "tax": 0.0,
                "refund": 0.0,
                "expenses": 0.0,
                "grossProfit": 0.0,
                "profit": 0.0,
                "netProfit": 0.0,
                "partnerSettled": 0.0,
                "riderSettled": 0.0,
            }
        return days_map[d_key]

    for eo in monetary_orders:
        row = _ensure_day(eo["ymd"])
        row["orders"] += 1
        row["grossProfit"] = round(row["grossProfit"] + eo["orderGrossProfit"], 2)
        row["profit"] = round(row["profit"] + eo["orderProfit"], 2)
        row["netProfit"] = round(row["netProfit"] + eo["orderProfit"], 2)
        if eo["financials"]["isRealizedRevenue"]:
            row["realizedOrders"] += 1
            row["revenue"] = round(row["revenue"] + eo["financials"]["grandTotal"], 2)
            row["received"] = round(row["received"] + eo["financials"]["grandTotal"], 2)
            row["partnerPayout"] = round(row["partnerPayout"] + eo["financials"]["partnerPayout"], 2)
            row["riderPayout"] = round(row["riderPayout"] + eo["financials"]["riderPayout"], 2)
            row["partnerSettled"] = round(row["partnerSettled"] + eo["partnerSettledAmount"], 2)
            row["riderSettled"] = round(row["riderSettled"] + eo["riderSettledAmount"], 2)
            row["couponDiscount"] = round(row["couponDiscount"] + eo["couponDiscount"], 2)
            row["extraDiscount"] = round(row["extraDiscount"] + eo["extraDiscount"], 2)
            row["otherDiscount"] = round(row["otherDiscount"] + eo["platformDeliverySubsidy"], 2)
            row["discount"] = round(row["discount"] + eo["totalDiscount"], 2)
            tb = eo["taxBreakdown"]
            row["tax"] = round(row["tax"] + tb["laundryGst"] + tb["platformFeeGst"] + tb["deliveryGst"] + tb["commissionGst"] + tb["tcs"] + tb["tds"], 2)
        elif eo["retainedFee"] > 0:
            row["revenue"] = round(row["revenue"] + eo["retainedFee"], 2)
            row["received"] = round(row["received"] + eo["retainedFee"], 2)
    for m in paid_memberships:
        row = _ensure_day(m["ymd"])
        row["revenue"] = round(row["revenue"] + m["amount"], 2)
        row["received"] = round(row["received"] + m["amount"], 2)
        row["tax"] = round(row["tax"] + m["gstAmount"], 2)
        row["membershipNet"] = round(row["membershipNet"] + m["netExGst"], 2)
        row["grossProfit"] = round(row["grossProfit"] + m["taxableValue"], 2)
        row["profit"] = round(row["profit"] + m["netExGst"], 2)
        row["netProfit"] = round(row["netProfit"] + m["netExGst"], 2)
    for w in loyalty_cashback_rows:
        row = _ensure_day(w["ymd"])
        row["otherDiscount"] = round(row["otherDiscount"] + w["amount"], 2)
        row["profit"] = round(row["profit"] - w["amount"], 2)
        row["netProfit"] = round(row["netProfit"] - w["amount"], 2)
    for c in comp_rows:
        row = _ensure_day(c["ymd"])
        row["otherDiscount"] = round(row["otherDiscount"] + c["amount"], 2)
        row["profit"] = round(row["profit"] - c["amount"], 2)
        row["netProfit"] = round(row["netProfit"] - c["amount"], 2)
    for r in refund_rows:
        row = _ensure_day(r["ymd"])
        row["refund"] = round(row["refund"] + r["amount"], 2)
    for ex in expense_rows:
        row = _ensure_day(ex["ymd"])
        row["expenses"] = round(row["expenses"] + ex["totalAmount"], 2)
        row["profit"] = round(row["profit"] - ex["totalAmount"], 2)
        row["netProfit"] = round(row["netProfit"] - ex["totalAmount"], 2)
    for ref in referral_rows:
        if ref["credited"]:
            row = _ensure_day(ref["ymd"])
            row["profit"] = round(row["profit"] - ref["rewardAmount"], 2)
            row["netProfit"] = round(row["netProfit"] - ref["rewardAmount"], 2)

    day_wise_rows = sorted(days_map.values(), key=lambda x: x["date"], reverse=True)

    # City-Wise Aggregation (excluding zero-money unpaid rows)
    cities_map: Dict[str, Dict[str, Any]] = {}
    for eo in monetary_orders:
        ck = eo["city"] or "Unknown"
        c_row = cities_map.setdefault(ck, {
            "city": ck,
            "orders": 0,
            "delivered": 0,
            "revenue": 0.0,
            "partnerPayout": 0.0,
            "riderPayout": 0.0,
            "couponDiscount": 0.0,
            "extraDiscount": 0.0,
            "otherDiscount": 0.0,
            "discount": 0.0,
            "refund": 0.0,
            "grossProfit": 0.0,
            "profit": 0.0,
            "netProfit": 0.0,
        })
        c_row["orders"] += 1
        if eo["status"] in ("delivered", "delivery_otp_verified"):
            c_row["delivered"] += 1
        c_row["grossProfit"] = round(c_row["grossProfit"] + eo["orderGrossProfit"], 2)
        c_row["profit"] = round(c_row["profit"] + eo["orderProfit"], 2)
        c_row["netProfit"] = round(c_row["netProfit"] + eo["orderProfit"], 2)
        if eo["financials"]["isRealizedRevenue"]:
            c_row["revenue"] = round(c_row["revenue"] + eo["financials"]["grandTotal"], 2)
            c_row["partnerPayout"] = round(c_row["partnerPayout"] + eo["financials"]["partnerPayout"], 2)
            c_row["riderPayout"] = round(c_row["riderPayout"] + eo["financials"]["riderPayout"], 2)
            c_row["couponDiscount"] = round(c_row["couponDiscount"] + eo["couponDiscount"], 2)
            c_row["extraDiscount"] = round(c_row["extraDiscount"] + eo["extraDiscount"], 2)
            c_row["otherDiscount"] = round(c_row["otherDiscount"] + eo["platformDeliverySubsidy"], 2)
            c_row["discount"] = round(c_row["discount"] + eo["totalDiscount"], 2)
        if eo["isPaidRefund"]:
            c_row["refund"] = round(c_row["refund"] + eo["refundAmount"], 2)

    city_wise_rows = sorted(cities_map.values(), key=lambda x: x["revenue"], reverse=True)

    # Area / Pincode-Wise Aggregation (excluding zero-money unpaid rows)
    areas_map: Dict[str, Dict[str, Any]] = {}
    for eo in monetary_orders:
        ak = f"{eo['city']}|{eo['area']}|{eo['pincode']}"
        a_row = areas_map.setdefault(ak, {
            "city": eo["city"],
            "area": eo["area"],
            "pincode": eo["pincode"],
            "orders": 0,
            "delivered": 0,
            "customerEarned": 0.0,
            "partnerPayout": 0.0,
            "riderPayout": 0.0,
            "quickpressTax": 0.0,
            "partnerTaxPassThrough": 0.0,
            "tcsTds": 0.0,
            "couponDiscount": 0.0,
            "extraDiscount": 0.0,
            "otherDiscount": 0.0,
            "discount": 0.0,
            "refund": 0.0,
            "grossProfit": 0.0,
            "profit": 0.0,
            "netProfit": 0.0,
        })
        a_row["orders"] += 1
        if eo["status"] in ("delivered", "delivery_otp_verified"):
            a_row["delivered"] += 1
        a_row["grossProfit"] = paise_to_inr(to_paise(a_row["grossProfit"]) + to_paise(eo["orderGrossProfit"]))
        a_row["profit"] = paise_to_inr(to_paise(a_row["profit"]) + to_paise(eo["orderProfit"]))
        a_row["netProfit"] = a_row["profit"]
        if eo["financials"]["isRealizedRevenue"]:
            tb = eo["taxBreakdown"]
            a_row["customerEarned"] = paise_to_inr(to_paise(a_row["customerEarned"]) + to_paise(eo["financials"]["grandTotal"]))
            a_row["partnerPayout"] = paise_to_inr(to_paise(a_row["partnerPayout"]) + to_paise(eo["financials"]["partnerPayout"]))
            a_row["riderPayout"] = paise_to_inr(to_paise(a_row["riderPayout"]) + to_paise(eo["financials"]["riderPayout"]))
            a_row["quickpressTax"] = paise_to_inr(to_paise(a_row["quickpressTax"]) + to_paise(tb["quickpressTaxHeld"]))
            a_row["partnerTaxPassThrough"] = paise_to_inr(to_paise(a_row["partnerTaxPassThrough"]) + to_paise(tb["partnerPassThroughGst"]))
            a_row["tcsTds"] = paise_to_inr(to_paise(a_row["tcsTds"]) + to_paise(tb["tcs"]) + to_paise(tb["tds"]))
            a_row["couponDiscount"] = paise_to_inr(to_paise(a_row["couponDiscount"]) + to_paise(eo["couponDiscount"]))
            a_row["extraDiscount"] = paise_to_inr(to_paise(a_row["extraDiscount"]) + to_paise(eo["extraDiscount"]))
            a_row["otherDiscount"] = paise_to_inr(to_paise(a_row["otherDiscount"]) + to_paise(eo["platformDeliverySubsidy"]))
            a_row["discount"] = paise_to_inr(to_paise(a_row["discount"]) + to_paise(eo["totalDiscount"]))
        elif eo["retainedFee"] > 0:
            a_row["customerEarned"] = paise_to_inr(to_paise(a_row["customerEarned"]) + to_paise(eo["retainedFee"]))
        if eo["isPaidRefund"]:
            a_row["refund"] = paise_to_inr(to_paise(a_row["refund"]) + to_paise(eo["refundAmount"]))

    area_wise_rows = sorted(areas_map.values(), key=lambda x: x["customerEarned"], reverse=True)

    # Order-level Paisa-by-Paisa Audit Ledger (strictly monetary / paid-refund orders only)
    order_audit_rows: List[Dict[str, Any]] = []
    for eo in sorted(monetary_orders, key=lambda r: str(r.get("createdAt") or ""), reverse=True):
        pe = eo["paisaEquation"]
        fin = eo["financials"]
        tb = eo["taxBreakdown"]
        order_audit_rows.append({
            "orderId": eo["orderId"],
            "orderCode": eo["orderCode"],
            "date": eo["ymd"],
            "city": eo["city"],
            "area": eo["area"],
            "pincode": eo["pincode"],
            "status": eo["status"],
            "isRealized": fin["isRealizedRevenue"],
            "isRefunded": eo["isPaidRefund"],
            "refundAmount": eo["refundAmount"],
            "refundReason": eo["refundReason"],
            "partnerMatured": eo["partnerMatured"],
            "partnerUnlockDate": eo["partnerUnlockDate"],
            "riderMatured": eo["riderMatured"],
            "riderUnlockDate": eo["riderUnlockDate"],
            "paymentMode": eo["paymentMode"].upper(),
            "paymentRef": eo["paymentRef"],
            "customerName": eo["customerName"],
            "partnerName": eo["partnerName"],
            "riderName": eo["riderName"],
            "isGstRegisteredPartner": eo["isGstRegisteredPartner"],
            "usesOwnRiders": eo["usesOwnRiders"],
            "itemsSubtotal": fin["itemsSubtotal"],
            "deliveryFee": fin["deliveryFee"],
            "platformFee": fin["platformFee"],
            "laundryGst": tb["laundryGst"],
            "deliveryGst": tb["deliveryGst"],
            "platformFeeGst": tb["platformFeeGst"],
            "discountTotal": eo["totalDiscount"],
            "couponDiscount": eo["couponDiscount"],
            "memberDiscount": eo["memberDiscount"],
            "instantDiscount": eo["instantDiscount"],
            "extraDiscount": eo["extraDiscount"],
            "otherDiscount": eo["platformDeliverySubsidy"],
            "waivedSurgeAmount": eo["waivedSurgeAmount"],
            "customerPaid": pe["customerPaid"],
            "platformCommission": fin["platformCommission"],
            "commissionRatePct": fin["commissionRatePct"],
            "commissionGst": tb["commissionGst"],
            "tcs": tb["tcs"],
            "tds": tb["tds"],
            "partnerNetPayout": pe["partnerPayout"],
            "partnerSettledAmount": eo["partnerSettledAmount"],
            "partnerPendingAmount": eo["partnerPendingAmount"],
            "partnerUtr": eo["settlementUtr"],
            "riderNetPayout": pe["riderPayout"],
            "riderSettledAmount": eo["riderSettledAmount"],
            "riderPendingAmount": eo["riderPendingAmount"],
            "riderUtr": eo["riderSettlementUtr"],
            "quickpressServiceGst": pe["quickpressServiceGst"],
            "partnerPassThroughGst": pe["partnerPassThroughGst"],
            "quickpressTaxHeld": pe["quickpressTaxHeld"],
            "gatewayFee": pe["gatewayFee"],
            "deliverySubsidy": fin["deliverySubsidy"],
            "platformGrossMargin": pe["platformGrossMargin"],
            "platformNetMargin": pe["platformNetMargin"],
            "snapshotVariance": pe["snapshotVariance"],
            "reconciliationVariance": pe["reconciliationVariance"],
            "isBalanced": pe["isBalanced"],
        })

    order_audit_summary = {
        "totalCustomerPaid": paise_to_inr(sum_paise(r["customerPaid"] for r in order_audit_rows)),
        "totalPartnerPayout": paise_to_inr(sum_paise(r["partnerNetPayout"] for r in order_audit_rows)),
        "totalRiderPayout": paise_to_inr(sum_paise(r["riderNetPayout"] for r in order_audit_rows)),
        "totalQuickpressTaxHeld": paise_to_inr(sum_paise(r["quickpressTaxHeld"] for r in order_audit_rows)),
        "totalPartnerPassThroughGst": paise_to_inr(sum_paise(r["partnerPassThroughGst"] for r in order_audit_rows)),
        "totalGatewayFee": paise_to_inr(sum_paise(r["gatewayFee"] for r in order_audit_rows)),
        "totalPlatformNetMargin": paise_to_inr(sum_paise(r["platformNetMargin"] for r in order_audit_rows)),
        "totalVariance": paise_to_inr(sum_paise(r["reconciliationVariance"] for r in order_audit_rows)),
        "balancedOrdersCount": sum(1 for r in order_audit_rows if r["isBalanced"]),
        "unbalancedOrdersCount": sum(1 for r in order_audit_rows if not r["isBalanced"]),
    }

    partner_payout_roster = build_partner_payout_roster(
        partner_by_id=partner_by_id,
        evaluated_orders=evaluated_orders,
        bonus_rows=bonus_rows,
        partner_wallets_raw=partner_wallets_raw or [],
        disbursals_raw=disbursals_raw or [],
        user_by_id=user_by_id,
        user_by_phone=user_by_phone,
        partner_cycle_days=partner_cycle_days,
        filters_city=filters.city,
        filters_partner_id=filters.partner_id,
        all_cities_scope=all_cities_scope,
        allowed_cities_set=allowed_cities_set,
    )
    rider_payout_roster = build_rider_payout_roster(
        rider_by_id=rider_by_id,
        evaluated_orders=evaluated_orders,
        bonus_rows=bonus_rows,
        rider_wallets_raw=rider_wallets_raw or [],
        disbursals_raw=disbursals_raw or [],
        cod_by_rider_map=cod_custody["byRiderMap"],
        user_by_id=user_by_id,
        user_by_phone=user_by_phone,
        rider_cycle_days=rider_cycle_days,
        cod_float_limit=cod_float_limit,
        filters_city=filters.city,
        filters_rider_id=filters.rider_id,
        all_cities_scope=all_cities_scope,
        allowed_cities_set=allowed_cities_set,
    )
    global_transactions = build_global_finance_transactions(
        evaluated_orders=evaluated_orders,
        wallet_txns_raw=wallet_txns_raw or [],
        cod_deposit_events=cod_deposit_events,
        disbursals_raw=disbursals_raw or [],
        paid_memberships=paid_memberships,
        mem_txns_raw=mem_txns_raw or [],
        referral_rows=referral_rows,
        refund_rows=refund_rows,
        expense_rows=expense_rows,
        challan_rows=challan_rows,
        bonus_rows=bonus_rows,
        comp_rows=comp_rows,
        partner_by_id=partner_by_id,
        rider_by_id=rider_by_id,
        user_by_id=user_by_id,
        user_by_phone=user_by_phone,
        start_ymd=start_ymd,
        end_ymd=end_ymd,
        filters_city=filters.city,
        date_in_range_fn=date_in_range,
        to_ist_date_fn=to_ist_date_str,
        all_cities_scope=all_cities_scope,
        allowed_cities_set=allowed_cities_set,
    )

    partner_matured_total = paise_to_inr(sum_paise(p["maturedPayable"] for p in partner_payout_roster))
    partner_accruing_total = paise_to_inr(sum_paise(p["accruingPayable"] for p in partner_payout_roster))
    partner_strict_today_total = paise_to_inr(sum_paise(p["dueStrictlyToday"] for p in partner_payout_roster))
    partner_overdue_total = paise_to_inr(sum_paise(p["overdueBacklog"] for p in partner_payout_roster))
    non_placeholder_riders = [r for r in rider_payout_roster if not r.get("isUnassignedPlaceholder")]
    rider_matured_total = paise_to_inr(sum_paise(r["maturedPayable"] for r in non_placeholder_riders))
    rider_accruing_total = paise_to_inr(sum_paise(r["accruingPayable"] for r in non_placeholder_riders))
    rider_strict_today_total = paise_to_inr(sum_paise(r["dueStrictlyToday"] for r in non_placeholder_riders))
    rider_overdue_total = paise_to_inr(sum_paise(r["overdueBacklog"] for r in non_placeholder_riders))
    today_payout_due_total = paise_to_inr(to_paise(partner_matured_total) + to_paise(rider_matured_total))
    strict_today_due_total = paise_to_inr(to_paise(partner_strict_today_total) + to_paise(rider_strict_today_total))
    overdue_backlog_total = paise_to_inr(to_paise(partner_overdue_total) + to_paise(rider_overdue_total))
    partners_due_count = sum(1 for p in partner_payout_roster if p["maturedPayable"] > 0.01)
    riders_due_count = sum(1 for r in non_placeholder_riders if r["maturedPayable"] > 0.01)
    strict_partners_due_count = sum(1 for p in partner_payout_roster if p["dueStrictlyToday"] > 0.01)
    strict_riders_due_count = sum(1 for r in non_placeholder_riders if r["dueStrictlyToday"] > 0.01)
    settled_today_total = paise_to_inr(
        sum_paise(
            float(d.get("amount") or 0.0)
            for d in (disbursals_raw or [])
            if str(d.get("status") or "").upper() == "PAID"
            and to_ist_date_str(d.get("paidAt") or d.get("createdAt")) == today_ist_ymd
        )
    )
    riders_holding_cod_count = sum(1 for r in rider_cod_summary if r["pendingCashInHand"] > 0.01)

    kpis = {
        "revenue": {
            "key": "revenue",
            "label": "Total Revenue",
            "amount": total_revenue,
            "subtext": f"Orders ₹{order_revenue:,.0f} · Plus ₹{membership_revenue:,.0f}",
            "orderRevenue": order_revenue,
            "membershipRevenue": membership_revenue,
            "retainedFees": retained_fees,
        },
        "profit": {
            "key": "profit",
            "label": "Gross Profit",
            "amount": gross_profit,
            "subtext": f"Orders ₹{orders_gross_margin_total:,.0f} · Plus ex-GST ₹{membership_taxable_revenue:,.0f}",
            "ordersGrossMargin": orders_gross_margin_total,
            "membershipNetRevenue": membership_taxable_revenue,
            "platformCommission": platform_commission_total,
            "platformFees": platform_fee_total,
            "deliverySubsidy": platform_del_subsidy_total,
            "promoBurn": round(platform_coupon_burn + total_extra_discount + total_refer_rewards, 2),
            "gatewayFees": all_gateway_fees_total,
            "compensations": comp_total,
            "operatingExpenses": expenses_total,
        },
        "net_profit": {
            "key": "net_profit",
            "label": "Net Profit",
            "amount": net_profit,
            "subtext": f"Margin {net_profit_margin_pct:.1f}% · After ₹{platform_all_discounts_and_subsidies + total_refer_rewards + expenses_total:,.0f} Disc & Opex",
            "grossProfit": gross_profit,
            "netMarginPct": net_profit_margin_pct,
            "couponBurn": platform_coupon_burn,
            "extraDiscount": total_extra_discount,
            "otherDiscount": total_other_discount,
            "referRewards": total_refer_rewards,
            "gatewayFees": all_gateway_fees_total,
            "operatingExpenses": expenses_total,
            "membershipNetContribution": membership_net_contribution,
        },
        "received": {
            "key": "received",
            "label": "Total Received",
            "amount": total_received,
            "subtext": f"Bank/UPI ₹{bank_gateway_received + wallet_received:,.0f} · Cash ₹{cod_cash_received:,.0f}",
            "bankGatewayReceived": bank_gateway_received,
            "codCashReceived": cod_cash_received,
            "walletReceived": wallet_received,
            "pendingReceivables": pending_receivables,
        },
        "orders": {
            "key": "orders",
            "label": "Total Orders",
            "count": len(monetary_orders),
            "subtext": f"{len(realized_orders)} Realized · {len(refund_rows)} Refunded · {len(unpaid_excluded_orders)} Unpaid Excluded",
            "realizedCount": len(realized_orders),
            "deliveredCount": len(delivered_orders),
            "inFlightCount": len(inflight_orders),
            "cancelledCount": len(cancelled_orders),
            "refundedCount": len(refund_rows),
            "unpaidExcludedCount": len(unpaid_excluded_orders),
        },
        "cash_bank": {
            "key": "cash_bank",
            "label": "Total Cash & Bank",
            "amount": total_cash_and_bank,
            "subtext": f"Bank/Escrow ₹{bank_accounts_balance + bank_escrow_net:,.0f} · Cash ₹{cod_pending_vault:,.0f}",
            "bankAccountsBalance": bank_accounts_balance,
            "bankEscrowNet": bank_escrow_net,
            "cashInHand": cod_pending_vault,
            "codDeposited": cod_deposited_to_bank,
        },
        "partner_payout": {
            "key": "partner_payout",
            "label": "Total Partner Payout",
            "amount": total_partner_payout,
            "subtext": f"Paid ₹{partner_settled_payout:,.0f} · Pending ₹{partner_pending_payout:,.0f}",
            "settledAmount": partner_settled_payout,
            "pendingAmount": partner_pending_payout,
            "bonusAmount": partner_bonus_total,
        },
        "rider_payout": {
            "key": "rider_payout",
            "label": "Total Rider Payout",
            "amount": total_rider_payout,
            "subtext": f"Paid ₹{rider_settled_payout:,.0f} · Pending ₹{rider_pending_payout:,.0f}",
            "settledAmount": rider_settled_payout,
            "pendingAmount": rider_pending_payout,
            "bonusAmount": rider_bonus_total,
        },
        "tax": {
            "key": "tax",
            "label": "Total Tax",
            "amount": total_tax,
            "subtext": f"QP Net Payable ₹{net_tax_payable:,.0f} · Partner GSTR-1 ₹{tax_partner_pass_through:,.0f}",
            "serviceGst": tax_service_gst,
            "quickpressServiceGst": tax_qp_service_gst,
            "partnerPassThroughGst": tax_partner_pass_through,
            "platformGst": tax_platform_gst,
            "deliveryGst": tax_delivery_gst,
            "commissionGst": tax_comm_gst,
            "membershipGst": membership_gst_total,
            "tcs": tax_tcs,
            "tds": tax_tds,
            "quickpressTaxLiability": quickpress_tax_liability,
            "expenseItc": expense_itc_total,
            "challansPaid": challans_paid_total,
            "netTaxPayable": net_tax_payable,
        },
        "membership": {
            "key": "membership",
            "label": "Membership P&L",
            "amount": membership_revenue,
            "count": len(paid_memberships),
            "subtext": f"Net ₹{membership_net_contribution:,.0f} · {len(paid_memberships)} Paid · {len(complimentary_memberships)} Grants",
            "activeMembers": len(active_memberships),
            "complimentaryGrants": len(complimentary_memberships),
            "taxableRevenue": membership_taxable_revenue,
            "membershipGst": membership_gst_total,
            "gatewayFee": membership_pg_fee_total,
            "netExGst": membership_net_ex_gst,
            "memberDiscountGiven": total_member_discount,
            "memberDeliverySubsidy": member_delivery_subsidy_total,
            "memberWaivedSurge": total_waived_surge,
            "perksBurned": member_perks_burned,
            "netContribution": membership_net_contribution,
        },
        "discount": {
            "key": "discount",
            "label": "Total Discounts",
            "amount": total_discount,
            "allDiscountsAndSubsidies": total_all_discounts_and_subsidies,
            "platformCostTotal": platform_all_discounts_and_subsidies,
            "subtext": f"Coupon ₹{total_coupon_burn:,.0f} · Extra ₹{total_extra_discount:,.0f} · Other ₹{total_other_discount:,.0f}",
            "couponDiscount": total_coupon_burn,
            "extraDiscount": total_extra_discount,
            "otherDiscount": total_other_discount,
            "memberDiscount": total_member_discount,
            "instantDiscount": total_instant_discount,
            "deliverySubsidy": platform_del_subsidy_total,
            "loyaltyRedemption": loyalty_redemption_total,
            "cashbackReward": cashback_reward_total,
        },
        "coupon": {
            "key": "coupon",
            "label": "Coupon Discount",
            "amount": total_coupon_burn,
            "count": coupon_orders_count,
            "subtext": f"{coupon_orders_count} Uses · QP ₹{platform_coupon_burn:,.0f} · Partner ₹{partner_coupon_burn:,.0f}",
            "platformBurn": platform_coupon_burn,
            "partnerBurn": partner_coupon_burn,
        },
        "extra_discount": {
            "key": "extra_discount",
            "label": "Extra Discount",
            "amount": total_extra_discount,
            "count": extra_discount_count,
            "subtext": f"VIP Off ₹{total_member_discount:,.0f} · Instant ₹{total_instant_discount:,.0f} · Surge Waived ₹{total_waived_surge:,.0f}",
            "memberDiscount": total_member_discount,
            "instantDiscount": total_instant_discount,
            "waivedSurge": total_waived_surge,
        },
        "other_discount": {
            "key": "other_discount",
            "label": "Other Discounts & Subsidies",
            "amount": total_other_discount,
            "count": other_discount_count,
            "subtext": f"Free Del ₹{platform_del_subsidy_total:,.0f} · Loyalty ₹{loyalty_redemption_total:,.0f} · Cashback ₹{cashback_reward_total + comp_total:,.0f}",
            "deliverySubsidy": platform_del_subsidy_total,
            "partnerDeliverySubsidy": partner_del_subsidy_total,
            "loyaltyRedemption": loyalty_redemption_total,
            "cashbackReward": cashback_reward_total,
            "goodwillComp": comp_total,
            "refereeBenefit": referee_discount_total,
        },
        "refer": {
            "key": "refer",
            "label": "Total Refer",
            "amount": total_refer_rewards,
            "count": len(referral_rows),
            "subtext": f"{len(referral_rows)} Invites · {referral_qualified_count} Qualified",
            "qualifiedCount": referral_qualified_count,
        },
        "refund": {
            "key": "refund",
            "label": "Total Refund",
            "amount": total_refund,
            "count": len(refund_rows),
            "subtext": f"{len(refund_rows)} Paid Refunds (Unpaid COD excluded)",
        },
        "today_payouts": {
            "key": "today_payouts",
            "label": "Today Payouts Due",
            "amount": strict_today_due_total,
            "strictTodayAmount": strict_today_due_total,
            "strictTodayPartnerDue": partner_strict_today_total,
            "strictTodayRiderDue": rider_strict_today_total,
            "overdueBacklogAmount": overdue_backlog_total,
            "allMaturedAmount": today_payout_due_total,
            "partnerDue": partner_matured_total,
            "riderDue": rider_matured_total,
            "partnerAccruing": partner_accruing_total,
            "riderAccruing": rider_accruing_total,
            "partnerCount": strict_partners_due_count,
            "riderCount": strict_riders_due_count,
            "allMaturedPartnerCount": partners_due_count,
            "allMaturedRiderCount": riders_due_count,
            "settledToday": settled_today_total,
            "subtext": f"{strict_partners_due_count} Partners · {strict_riders_due_count} Captains due today ({today_ist_ymd})",
        },
        "cod_vault": {
            "key": "cod_vault",
            "label": "COD Vault Pending",
            "amount": cod_pending_vault,
            "collectedTotal": cod_collected_total,
            "depositedTotal": cod_deposited_to_bank,
            "ridersHoldingCount": riders_holding_cod_count,
            "subtext": f"Collected ₹{cod_collected_total:,.0f} · Deposited ₹{cod_deposited_to_bank:,.0f}",
        },
    }

    return {
        "filtersApplied": {
            "timeframe": filters.timeframe,
            "dateFrom": start_ymd,
            "dateTo": end_ymd,
            "city": filters.city,
            "area": filters.area,
            "pincode": filters.pincode,
            "partnerTrack": filters.partner_track,
            "paymentMode": filters.payment_mode,
            "partnerId": filters.partner_id,
            "riderId": filters.rider_id,
        },
        "todayYmd": today_ist_ymd,
        "partnerCycleDays": partner_cycle_days,
        "riderCycleDays": rider_cycle_days,
        "codFloatLimit": cod_float_limit,
        "availableCities": available_cities,
        "availableAreas": sorted(available_areas_set),
        "availablePincodes": sorted(available_pins_set),
        "availablePartners": sorted(
            [{"id": k, "name": v} for k, v in available_partners_map.items()],
            key=lambda x: x["name"].lower(),
        ),
        "availableRiders": sorted(
            [{"id": k, "name": v} for k, v in available_riders_map.items()],
            key=lambda x: x["name"].lower(),
        ),
        "kpis": kpis,
        "pnlWaterfall": pnl_waterfall,
        "dayWise": day_wise_rows,
        "cityWise": city_wise_rows,
        "areaWise": area_wise_rows,
        "orderAuditRows": order_audit_rows,
        "orderAuditSummary": order_audit_summary,
        "partnerPayoutRoster": partner_payout_roster,
        "riderPayoutRoster": rider_payout_roster,
        "codDepositEvents": cod_deposit_events,
        "riderCodSummary": rider_cod_summary,
        "globalTransactions": global_transactions,
        "disbursalsRaw": disbursals_raw or [],
        "walletTxnsRaw": wallet_txns_raw or [],
        "evaluatedOrders": evaluated_orders,
        "realizedOrders": realized_orders,
        "paidMemberships": paid_memberships,
        "complimentaryMemberships": complimentary_memberships,
        "loyaltyCashbackRows": loyalty_cashback_rows,
        "referralRows": referral_rows,
        "expenseRows": expense_rows,
        "challanRows": challan_rows,
        "bonusRows": bonus_rows,
        "compRows": comp_rows,
        "refundRows": refund_rows,
        "codRows": cod_rows,
        "bankRows": bank_rows,
        "partnerById": partner_by_id,
        "riderById": rider_by_id,
        "userById": user_by_id,
        "couponsCatalog": coupons_raw or [],
    }


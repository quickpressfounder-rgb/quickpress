"""Fresh QuickPress Finance V2 — Unified One-View Aggregator & Filter Engine.

Aggregates all 13 business KPIs, Day-Wise trends, City-Wise metrics, and
Cash & Bank positions from live Supabase/PostgreSQL collections under one
consistent filter pipeline (Day/Range, City, Partner Track, Payment Mode).

Zero mock/seed values. Zero phantom revenue on unpaid or cancelled/refunded orders.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.db.admin_repositories import _compute_real_order_financials
from app.db.client import database
from app.services.order_finance_guards import (
    is_order_cancelled_or_refunded,
    is_order_payment_received,
    is_order_refunded_paid,
    resolve_order_grand_total,
)

IST = timezone(timedelta(hours=5, minutes=30))


@dataclass
class FinanceV2Filters:
    timeframe: str = "all"  # today | yesterday | 7d | 30d | this_month | all | custom
    date_from: Optional[str] = None
    date_to: Optional[str] = None
    city: str = "all"
    partner_track: str = "all"  # all | independent | regional_chain | franchise_collab | own_fleet
    payment_mode: str = "all"  # all | online | cod | wallet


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


def _order_matches_filters(
    *,
    ymd: Optional[str],
    city: str,
    track: str,
    uses_own: bool,
    pay_mode: str,
    filters: FinanceV2Filters,
    start_ymd: Optional[str],
    end_ymd: Optional[str],
) -> bool:
    if not date_in_range(ymd, start_ymd, end_ymd):
        return False
    if filters.city and filters.city.lower() != "all":
        if city.strip().lower() != filters.city.strip().lower():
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
    return True


def _row_matches_simple_filters(
    *,
    ymd: Optional[str],
    city: Optional[str],
    pay_mode: Optional[str],
    filters: FinanceV2Filters,
    start_ymd: Optional[str],
    end_ymd: Optional[str],
) -> bool:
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

    (
        orders_raw,
        fin_raw,
        stl_raw,
        partners_raw,
        stores_raw,
        riders_raw,
        rides_raw,
        disbursals_raw,
        bonuses_raw,
        comp_raw,
        cod_colls_raw,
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
        database.find_many("stores", {}),
        database.find_many("rider_profiles", {}),
        database.find_many("rides", {}),
        database.find_many("financial_payout_disbursals", {}),
        database.find_many("financial_bonus_incentives", {}),
        database.find_many("financial_customer_compensations", {}),
        database.find_many("cod_collections", {}),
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
    for p in (stores_raw or []) + (partners_raw or []):
        for k in (p.get("_id"), p.get("partnerId"), p.get("id")):
            if k:
                partner_by_id[str(k)] = {**(partner_by_id.get(str(k)) or {}), **p}

    rider_by_id: Dict[str, Dict[str, Any]] = {}
    for r in riders_raw or []:
        for k in (r.get("_id"), r.get("riderId"), r.get("id")):
            if k:
                rider_by_id[str(k)] = r

    user_by_id: Dict[str, Dict[str, Any]] = {}
    for u in users_raw or []:
        for k in (u.get("_id"), u.get("id")):
            if k:
                user_by_id[str(k)] = u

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
    for r in rides_raw or []:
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

    available_cities = sorted({
        str((o.get("partner") or {}).get("city") or (o.get("address") or {}).get("city") or o.get("city") or "").strip()
        for o in (orders_raw or [])
        if str((o.get("partner") or {}).get("city") or (o.get("address") or {}).get("city") or o.get("city") or "").strip()
    })

    evaluated_orders: List[Dict[str, Any]] = []
    for o in orders_raw or []:
        oid = str(o.get("_id") or o.get("id") or "")
        code = str(o.get("code") or oid)
        pid = str((o.get("partner") or {}).get("id") or o.get("partnerId") or o.get("partner_id") or "")
        prt = partner_by_id.get(pid) or {}
        rid = str((o.get("deliveryRider") or {}).get("id") or (o.get("rider") or {}).get("id") or o.get("riderId") or "")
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
        city_name = str(
            (o.get("partner") or {}).get("city")
            or (o.get("address") or {}).get("city")
            or o.get("city")
            or prt.get("city")
            or "Kasganj"
        ).strip()
        track, uses_own = resolve_partner_track(o, prt)
        pay_mode_raw = o.get("paymentMode") or (o.get("payment") or {}).get("mode") or (o.get("payment") or {}).get("method") or "cod"
        pay_mode = normalize_payment_mode(pay_mode_raw)

        if not _order_matches_filters(
            ymd=ymd,
            city=city_name,
            track=track,
            uses_own=uses_own,
            pay_mode=pay_mode,
            filters=filters,
            start_ymd=start_ymd,
            end_ymd=end_ymd,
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

        # Discounts & coupons on realized orders
        coupon_code = str(o.get("couponCode") or (o.get("coupon") if isinstance(o.get("coupon"), str) else (o.get("coupon") or {}).get("code")) or "").strip().upper()
        total_discount = float(
            (fin_doc or {}).get("couponDiscount")
            if (fin_doc or {}).get("couponDiscount") is not None
            else (snap.get("discount") if snap.get("discount") is not None else (totals.get("discount") or o.get("discount") or 0.0))
        )
        member_discount = float(snap.get("memberDiscount") or totals.get("memberDiscount") or 0.0)
        coupon_discount = float(snap.get("couponDiscount") or totals.get("couponDiscount") or (total_discount - member_discount if coupon_code else 0.0))
        coupon_discount = max(0.0, min(total_discount, coupon_discount)) if total_discount > 0 else 0.0
        instant_discount = max(0.0, round(total_discount - coupon_discount - member_discount, 2))
        if coupon_code and coupon_discount == 0.0 and total_discount > 0.0:
            coupon_discount = total_discount
            instant_discount = 0.0

        if not real_fin["isRealizedRevenue"]:
            total_discount = coupon_discount = member_discount = instant_discount = 0.0

        platform_coupon_burn = round(coupon_discount * (platform_coupon_share_pct / 100.0), 2) if coupon_discount > 0 else 0.0
        retained_fee = float(o.get("cancellationFee") or 0.0) if (real_fin["isCancelled"] and is_order_payment_received(o, fin_doc=fin_doc, stl_doc=stl_doc)) else 0.0

        stl_state = order_settlement_state.get(oid) or {}
        partner_settled_amt = float(stl_state.get("partnerSettledAmount") or 0.0) if real_fin["isRealizedRevenue"] else 0.0
        partner_pending_amt = float(stl_state.get("partnerPendingAmount") if stl_state else (real_fin["partnerPayout"] if real_fin["isRealizedRevenue"] else 0.0))
        partner_settled = bool(stl_state.get("partnerSettled", False)) if real_fin["isRealizedRevenue"] else False

        rider_settled_amt = float(stl_state.get("riderSettledAmount") or 0.0) if real_fin["isRealizedRevenue"] else 0.0
        rider_pending_amt = float(stl_state.get("riderPendingAmount") if stl_state else (real_fin["riderPayout"] if real_fin["isRealizedRevenue"] else 0.0))
        rider_settled = bool(stl_state.get("riderSettled", False)) if real_fin["isRealizedRevenue"] else False

        # Profit per order: Platform Commission + Platform Fee + Retained Fee - Delivery Subsidy - Platform Promo/Discount - Gateway Fee
        platform_promo_cost = round(platform_coupon_burn + instant_discount, 2)
        order_profit = (
            round(
                real_fin["platformCommission"]
                + real_fin["platformFee"]
                - real_fin["deliverySubsidy"]
                - platform_promo_cost
                - real_fin["gatewayFee"],
                2,
            )
            if real_fin["isRealizedRevenue"]
            else round(retained_fee, 2)
        )

        refund_amt = float(o.get("refundAmount") or (fin_doc or {}).get("refundAmount") or 0.0)
        is_paid_ref = is_order_refunded_paid(o, fin_doc=fin_doc)
        if is_paid_ref and refund_amt <= 0.0:
            refund_amt = resolve_order_grand_total(o, fin_doc)

        evaluated_orders.append({
            "orderId": oid,
            "orderCode": code,
            "ymd": ymd or "Unknown",
            "createdAt": o.get("createdAt") or o.get("created_at") or "",
            "status": str(o.get("status") or "placed").lower(),
            "city": city_name,
            "partnerTrack": track,
            "usesOwnRiders": uses_own,
            "customerId": str(o.get("userId") or o.get("user_id") or (o.get("customer") or {}).get("id") or ""),
            "customerName": str(o.get("customerName") or (o.get("customer") or {}).get("name") or "Customer"),
            "partnerId": pid,
            "partnerName": str((o.get("partner") or {}).get("name") or prt.get("businessName") or prt.get("storeName") or "Store"),
            "riderId": rid,
            "riderName": str((o.get("deliveryRider") or {}).get("name") or (o.get("rider") or {}).get("name") or rdr.get("fullName") or rdr.get("name") or ("Own Store Fleet" if uses_own else "Unassigned")),
            "paymentMode": pay_mode,
            "paymentRef": str(pay_block.get("razorpayPaymentId") or pay_block.get("transactionId") or (fin_doc or {}).get("transactionRef") or ""),
            "settlementUtr": str((stl_state or {}).get("partnerUtr") or ""),
            "riderSettlementUtr": str((stl_state or {}).get("riderUtr") or ""),
            "partnerSettledAmount": round(partner_settled_amt, 2),
            "partnerPendingAmount": round(partner_pending_amt, 2),
            "partnerSettled": partner_settled,
            "riderSettledAmount": round(rider_settled_amt, 2),
            "riderPendingAmount": round(rider_pending_amt, 2),
            "riderSettled": rider_settled,
            "retainedFee": round(retained_fee, 2),
            "isPaidRefund": is_paid_ref,
            "refundAmount": round(refund_amt, 2) if is_paid_ref else 0.0,
            "refundReason": str(o.get("refundReason") or o.get("cancellationReason") or ""),
            "refundId": str(pay_block.get("razorpayRefundId") or o.get("refundId") or ""),
            "couponCode": coupon_code,
            "totalDiscount": round(total_discount, 2),
            "couponDiscount": round(coupon_discount, 2),
            "memberDiscount": round(member_discount, 2),
            "instantDiscount": round(instant_discount, 2),
            "platformCouponBurn": round(platform_coupon_burn, 2),
            "taxBreakdown": {
                "laundryGst": round(laundry_gst, 2),
                "platformFeeGst": round(platform_fee_gst, 2),
                "deliveryGst": round(delivery_gst, 2),
                "commissionGst": round(comm_gst, 2),
                "tcs": round(tcs_val, 2),
                "tds": round(tds_val, 2),
            },
            "orderProfit": order_profit,
            "financials": real_fin,
        })

    # Memberships (paid subscription transactions)
    paid_memberships: List[Dict[str, Any]] = []
    for mt in mem_txns_raw or []:
        st = str(mt.get("payment_status") or mt.get("status") or "").lower()
        amt = float(mt.get("amount") or mt.get("amount_paid") or 0.0)
        if st not in ("paid", "completed", "captured", "success") or amt <= 0:
            continue
        ymd = to_ist_date_str(mt.get("created_at") or mt.get("createdAt"))
        pm = normalize_payment_mode(mt.get("payment_method") or mt.get("payment_mode") or "online")
        uid = str(mt.get("user_id") or "")
        usr = user_by_id.get(uid) or {}
        u_city = str(mt.get("city") or usr.get("city") or "")
        if not _row_matches_simple_filters(ymd=ymd, city=u_city, pay_mode=pm, filters=filters, start_ymd=start_ymd, end_ymd=end_ymd):
            continue
        paid_memberships.append({
            "id": str(mt.get("_id") or mt.get("id") or ""),
            "userId": uid,
            "customerName": str(mt.get("user_name") or usr.get("display_name") or usr.get("name") or "Member"),
            "planId": str(mt.get("plan_id") or "plus"),
            "billingCycle": str(mt.get("billing_cycle") or "monthly"),
            "amount": round(amt, 2),
            "paymentMode": pm,
            "reference": str(mt.get("payment_reference") or mt.get("razorpay_payment_id") or ""),
            "ymd": ymd or "Unknown",
            "city": u_city or "All Cities",
            "kind": str(mt.get("kind") or "subscribe"),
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
        if not _row_matches_simple_filters(ymd=ymd, city=ex.get("city"), pay_mode=None, filters=filters, start_ymd=start_ymd, end_ymd=end_ymd):
            continue
        expense_rows.append({
            "id": str(ex.get("id") or ex.get("_id") or ""),
            "title": str(ex.get("title") or ex.get("description") or "Operating Expense"),
            "category": str(ex.get("category") or "GENERAL"),
            "baseAmount": round(float(ex.get("baseAmount") or 0.0), 2),
            "taxAmount": round(float(ex.get("taxAmount") or 0.0), 2),
            "totalAmount": round(float(ex.get("totalAmount") or ex.get("amount") or 0.0), 2),
            "itcEligible": bool(ex.get("itcEligible", False)),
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

    # COD custody & Bank Accounts (filtered by rider city/date if needed, bank accounts show live corporate balances)
    cod_rows: List[Dict[str, Any]] = []
    for cc in cod_colls_raw or []:
        ymd = to_ist_date_str(cc.get("collected_at") or cc.get("created_at"))
        if not date_in_range(ymd, start_ymd, end_ymd):
            continue
        rid = str(cc.get("rider_id") or "")
        rdr = rider_by_id.get(rid) or {}
        r_city = str(rdr.get("city") or "")
        if filters.city and filters.city.lower() != "all" and r_city and r_city.lower() != filters.city.strip().lower():
            continue
        cod_rows.append({
            "id": str(cc.get("id") or cc.get("_id") or ""),
            "orderId": str(cc.get("order_id") or ""),
            "riderId": rid,
            "riderName": str(rdr.get("fullName") or rdr.get("name") or rid or "Captain"),
            "city": r_city or "Kasganj",
            "collected": round(float(cc.get("collected_amount") or 0.0), 2),
            "deposited": round(float(cc.get("deposited_amount") or 0.0), 2),
            "pending": round(float(cc.get("pending_amount") or 0.0), 2),
            "status": str(cc.get("status") or "CASH_COLLECTED"),
            "utr": str(cc.get("bank_utr") or ""),
            "ymd": ymd or "Unknown",
        })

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

    # Aggregate 13 Core KPIs strictly from the filtered records
    realized_orders = [eo for eo in evaluated_orders if eo["financials"]["isRealizedRevenue"]]
    delivered_orders = [eo for eo in evaluated_orders if eo["status"] in ("delivered", "delivery_otp_verified")]
    cancelled_orders = [eo for eo in evaluated_orders if eo["financials"]["isCancelled"]]
    inflight_orders = [eo for eo in evaluated_orders if not eo["financials"]["isCancelled"] and not eo["financials"]["isRefunded"] and eo["status"] not in ("delivered", "delivery_otp_verified")]

    order_revenue = round(sum(eo["financials"]["grandTotal"] for eo in realized_orders), 2)
    membership_revenue = round(sum(m["amount"] for m in paid_memberships), 2)
    retained_fees = round(sum(eo["retainedFee"] for eo in evaluated_orders), 2)
    total_revenue = round(order_revenue + membership_revenue + retained_fees, 2)

    bank_gateway_received = round(sum(eo["financials"]["grandTotal"] for eo in realized_orders if eo["paymentMode"] == "online") + sum(m["amount"] for m in paid_memberships if m["paymentMode"] == "online"), 2)
    cod_cash_received = round(sum(eo["financials"]["grandTotal"] for eo in realized_orders if eo["paymentMode"] == "cod") + sum(m["amount"] for m in paid_memberships if m["paymentMode"] == "cod"), 2)
    wallet_received = round(sum(eo["financials"]["grandTotal"] for eo in realized_orders if eo["paymentMode"] == "wallet") + sum(m["amount"] for m in paid_memberships if m["paymentMode"] == "wallet"), 2)
    total_received = round(bank_gateway_received + cod_cash_received + wallet_received, 2)
    pending_receivables = round(sum(eo["financials"]["grandTotal"] for eo in evaluated_orders if not eo["financials"]["isCancelled"] and not eo["financials"]["isRefunded"] and not eo["financials"]["paymentReceived"]), 2)

    partner_order_payout = round(sum(eo["financials"]["partnerPayout"] for eo in realized_orders), 2)
    partner_bonus_total = round(sum(b["amount"] for b in bonus_rows if b["entityType"] == "partner"), 2)
    total_partner_payout = round(partner_order_payout + partner_bonus_total, 2)
    partner_settled_payout = round(sum(eo["partnerSettledAmount"] for eo in realized_orders) + partner_bonus_total, 2)
    partner_pending_payout = round(sum(eo["partnerPendingAmount"] for eo in realized_orders), 2)

    rider_order_payout = round(sum(eo["financials"]["riderPayout"] for eo in realized_orders), 2)
    rider_bonus_total = round(sum(b["amount"] for b in bonus_rows if b["entityType"] != "partner"), 2)
    total_rider_payout = round(rider_order_payout + rider_bonus_total, 2)
    rider_settled_payout = round(sum(eo["riderSettledAmount"] for eo in realized_orders) + rider_bonus_total, 2)
    rider_pending_payout = round(sum(eo["riderPendingAmount"] for eo in realized_orders), 2)

    bank_accounts_balance = round(sum(b["balance"] for b in bank_rows), 2)
    cod_pending_vault = round(sum(c["pending"] for c in cod_rows), 2) if cod_rows else cod_cash_received
    cod_deposited_to_bank = round(sum(c["deposited"] for c in cod_rows), 2)
    challans_paid_total = round(sum(c["totalAmount"] for c in challan_rows), 2)
    expenses_total = round(sum(e["totalAmount"] for e in expense_rows), 2)
    comp_total = round(sum(c["amount"] for c in comp_rows), 2)
    total_refund = round(sum(r["amount"] for r in refund_rows), 2)
    gateway_fees_total = round(sum(eo["financials"]["gatewayFee"] for eo in realized_orders), 2)

    bank_escrow_net = round(
        bank_gateway_received
        + cod_deposited_to_bank
        - partner_settled_payout
        - rider_settled_payout
        - challans_paid_total
        - expenses_total
        - comp_total
        - gateway_fees_total,
        2,
    )
    total_cash_and_bank = round(bank_accounts_balance + bank_escrow_net + cod_pending_vault, 2)

    tax_service_gst = round(sum(eo["taxBreakdown"]["laundryGst"] for eo in realized_orders), 2)
    tax_platform_gst = round(sum(eo["taxBreakdown"]["platformFeeGst"] for eo in realized_orders), 2)
    tax_delivery_gst = round(sum(eo["taxBreakdown"]["deliveryGst"] for eo in realized_orders), 2)
    tax_comm_gst = round(sum(eo["taxBreakdown"]["commissionGst"] for eo in realized_orders), 2)
    tax_tcs = round(sum(eo["taxBreakdown"]["tcs"] for eo in realized_orders), 2)
    tax_tds = round(sum(eo["taxBreakdown"]["tds"] for eo in realized_orders), 2)
    total_tax = round(tax_service_gst + tax_platform_gst + tax_delivery_gst + tax_comm_gst + tax_tcs + tax_tds, 2)
    net_tax_payable = round(max(0.0, total_tax - challans_paid_total), 2)

    total_discount = round(sum(eo["totalDiscount"] for eo in realized_orders), 2)
    total_coupon_burn = round(sum(eo["couponDiscount"] for eo in realized_orders), 2)
    coupon_orders_count = sum(1 for eo in realized_orders if eo["couponDiscount"] > 0 or eo["couponCode"])
    platform_coupon_burn = round(sum(eo["platformCouponBurn"] for eo in realized_orders), 2)
    total_instant_discount = round(sum(eo["instantDiscount"] for eo in realized_orders), 2)
    total_member_discount = round(sum(eo["memberDiscount"] for eo in realized_orders), 2)

    total_refer_rewards = round(sum(r["rewardAmount"] for r in referral_rows if r["credited"]), 2)
    referral_qualified_count = sum(1 for r in referral_rows if r["credited"])

    platform_commission_total = round(sum(eo["financials"]["platformCommission"] for eo in realized_orders), 2)
    platform_fee_total = round(sum(eo["financials"]["platformFee"] for eo in realized_orders), 2)
    delivery_subsidy_total = round(sum(eo["financials"]["deliverySubsidy"] for eo in realized_orders), 2)

    contribution_margin = round(
        platform_commission_total
        + platform_fee_total
        + membership_revenue
        + retained_fees
        - delivery_subsidy_total
        - platform_coupon_burn
        - total_instant_discount
        - total_refer_rewards
        - gateway_fees_total
        - comp_total,
        2,
    )
    total_profit = round(contribution_margin - expenses_total, 2)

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
                "discount": 0.0,
                "tax": 0.0,
                "refund": 0.0,
                "expenses": 0.0,
                "profit": 0.0,
                "partnerSettled": 0.0,
                "riderSettled": 0.0,
            }
        return days_map[d_key]

    for eo in evaluated_orders:
        row = _ensure_day(eo["ymd"])
        row["orders"] += 1
        row["profit"] = round(row["profit"] + eo["orderProfit"], 2)
        if eo["financials"]["isRealizedRevenue"]:
            row["realizedOrders"] += 1
            row["revenue"] = round(row["revenue"] + eo["financials"]["grandTotal"], 2)
            row["received"] = round(row["received"] + eo["financials"]["grandTotal"], 2)
            row["partnerPayout"] = round(row["partnerPayout"] + eo["financials"]["partnerPayout"], 2)
            row["riderPayout"] = round(row["riderPayout"] + eo["financials"]["riderPayout"], 2)
            row["partnerSettled"] = round(row["partnerSettled"] + eo["partnerSettledAmount"], 2)
            row["riderSettled"] = round(row["riderSettled"] + eo["riderSettledAmount"], 2)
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
        row["profit"] = round(row["profit"] + m["amount"], 2)
    for r in refund_rows:
        row = _ensure_day(r["ymd"])
        row["refund"] = round(row["refund"] + r["amount"], 2)
    for ex in expense_rows:
        row = _ensure_day(ex["ymd"])
        row["expenses"] = round(row["expenses"] + ex["totalAmount"], 2)
        row["profit"] = round(row["profit"] - ex["totalAmount"], 2)
    for ref in referral_rows:
        if ref["credited"]:
            row = _ensure_day(ref["ymd"])
            row["profit"] = round(row["profit"] - ref["rewardAmount"], 2)

    day_wise_rows = sorted(days_map.values(), key=lambda x: x["date"], reverse=True)

    # City-Wise Aggregation
    cities_map: Dict[str, Dict[str, Any]] = {}
    for eo in evaluated_orders:
        ck = eo["city"] or "Unknown"
        c_row = cities_map.setdefault(ck, {
            "city": ck,
            "orders": 0,
            "delivered": 0,
            "revenue": 0.0,
            "partnerPayout": 0.0,
            "riderPayout": 0.0,
            "discount": 0.0,
            "refund": 0.0,
            "profit": 0.0,
        })
        c_row["orders"] += 1
        if eo["status"] in ("delivered", "delivery_otp_verified"):
            c_row["delivered"] += 1
        c_row["profit"] = round(c_row["profit"] + eo["orderProfit"], 2)
        if eo["financials"]["isRealizedRevenue"]:
            c_row["revenue"] = round(c_row["revenue"] + eo["financials"]["grandTotal"], 2)
            c_row["partnerPayout"] = round(c_row["partnerPayout"] + eo["financials"]["partnerPayout"], 2)
            c_row["riderPayout"] = round(c_row["riderPayout"] + eo["financials"]["riderPayout"], 2)
            c_row["discount"] = round(c_row["discount"] + eo["totalDiscount"], 2)
        if eo["isPaidRefund"]:
            c_row["refund"] = round(c_row["refund"] + eo["refundAmount"], 2)

    city_wise_rows = sorted(cities_map.values(), key=lambda x: x["revenue"], reverse=True)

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
            "label": "Total Profit",
            "amount": total_profit,
            "subtext": f"Contribution ₹{contribution_margin:,.0f} − Opex ₹{expenses_total:,.0f}",
            "contributionMargin": contribution_margin,
            "operatingExpenses": expenses_total,
            "platformCommission": platform_commission_total,
            "platformFees": platform_fee_total,
            "deliverySubsidy": delivery_subsidy_total,
            "promoBurn": round(platform_coupon_burn + total_instant_discount + total_refer_rewards, 2),
            "gatewayFees": gateway_fees_total,
            "compensations": comp_total,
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
            "count": len(evaluated_orders),
            "subtext": f"{len(delivered_orders)} Delivered · {len(inflight_orders)} Live · {len(cancelled_orders)} Void",
            "realizedCount": len(realized_orders),
            "deliveredCount": len(delivered_orders),
            "inFlightCount": len(inflight_orders),
            "cancelledCount": len(cancelled_orders),
            "refundedCount": len(refund_rows),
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
            "subtext": f"Net Payable ₹{net_tax_payable:,.0f} · Challans Paid ₹{challans_paid_total:,.0f}",
            "serviceGst": tax_service_gst,
            "platformGst": tax_platform_gst,
            "deliveryGst": tax_delivery_gst,
            "commissionGst": tax_comm_gst,
            "tcs": tax_tcs,
            "tds": tax_tds,
            "challansPaid": challans_paid_total,
            "netTaxPayable": net_tax_payable,
        },
        "membership": {
            "key": "membership",
            "label": "Total Membership",
            "amount": membership_revenue,
            "count": len(paid_memberships),
            "subtext": f"{len(paid_memberships)} Paid Txns · {len(active_memberships)} Active Plus",
            "activeMembers": len(active_memberships),
            "memberDiscountGiven": total_member_discount,
        },
        "discount": {
            "key": "discount",
            "label": "Total Discount",
            "amount": total_discount,
            "subtext": f"Coupons ₹{total_coupon_burn:,.0f} · Instant/Member ₹{total_instant_discount + total_member_discount:,.0f}",
            "couponDiscount": total_coupon_burn,
            "memberDiscount": total_member_discount,
            "instantDiscount": total_instant_discount,
        },
        "coupon": {
            "key": "coupon",
            "label": "Total Coupon",
            "amount": total_coupon_burn,
            "count": coupon_orders_count,
            "subtext": f"{coupon_orders_count} Uses · Platform ₹{platform_coupon_burn:,.0f}",
            "platformBurn": platform_coupon_burn,
            "partnerBurn": round(max(0.0, total_coupon_burn - platform_coupon_burn), 2),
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
    }

    return {
        "filtersApplied": {
            "timeframe": filters.timeframe,
            "dateFrom": start_ymd,
            "dateTo": end_ymd,
            "city": filters.city,
            "partnerTrack": filters.partner_track,
            "paymentMode": filters.payment_mode,
        },
        "availableCities": available_cities,
        "kpis": kpis,
        "dayWise": day_wise_rows,
        "cityWise": city_wise_rows,
        "evaluatedOrders": evaluated_orders,
        "realizedOrders": realized_orders,
        "paidMemberships": paid_memberships,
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
        "couponsCatalog": coupons_raw or [],
    }


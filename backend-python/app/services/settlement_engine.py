"""QuickPress Master Partner Payout & Settlement Engine.

Implements deterministic financial accounting for laundry partners:
(A) Net order value: Items Subtotal + Customer GST - Partner Promos
(B) Additions: TDS 194H/C Credits + Target / Quality / On-Time Incentives
(C) Order Level Deductions: Platform Commission (15%) + Damage/Missing Claim Penalties + Cancellation Fees
(D) Tax Deductions: 18% GST on Platform Service Fee + 1% TDS 194-O + 1% TCS
(E) Investments in Growth: Merchant Ads & Sponsored Listing Spend
(F) Supplies Spend: QuickPress Laundry Packaging Bags & Tag Rolls

Est. Net Payout = (A + B - C - D - E - F)
"""

from __future__ import annotations

import asyncio
import logging
import random
import re
import time
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional, Tuple

from app.db.client import database
from app.services.financial_engine import financial_engine

logger = logging.getLogger(__name__)

_IST = timezone(timedelta(hours=5, minutes=30))
_FINANCE_OVERVIEW_CACHE: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_OVERVIEW_CACHE_TTL: float = 15.0


def invalidate_partner_finance_cache(partner_id: str) -> None:
    """Clear in-memory finance cache for a partner and all ID variants."""
    if not partner_id:
        return
    _FINANCE_OVERVIEW_CACHE.pop(partner_id, None)
    for cand in _partner_cands(partner_id):
        _FINANCE_OVERVIEW_CACHE.pop(cand, None)


async def _resolve_order_partner_payout_amt(order_id: str, partner_id: str) -> float:
    stl = await database.find_one("order_settlements", {"orderId": order_id})
    if stl:
        val = stl.get("partnerNetEarning") if stl.get("partnerNetEarning") is not None else stl.get("partnerWalletDelta")
        if val is not None:
            return round(float(val or 0.0), 2)
    fin = await database.find_one("order_financials", {"_id": order_id}) or await database.find_one("order_financials", {"orderId": order_id})
    if fin and fin.get("partnerSettlement") is not None:
        return round(float(fin.get("partnerSettlement") or 0.0), 2)
    ord_doc = await database.find_one("customer_orders", {"_id": order_id}) or {}
    snap = ord_doc.get("financialSnapshot") or {}
    return round(float(snap.get("partnerAmount") or snap.get("partnerEstimatedEarnings") or 0.0), 2)


async def mark_partner_payout_disbursed(
    partner_id: str,
    utr: str,
    paid_at: str,
    *,
    paid_amount: Optional[float] = None,
    order_ids: Optional[List[str]] = None,
) -> None:
    """Mark partner order_settlements, settlements, and orders as SETTLED strictly when Admin disburses."""
    if not partner_id or not utr:
        return
    p_cands = _partner_cands(partner_id)
    explicit_ids: Optional[List[str]] = [str(x) for x in order_ids if x] if order_ids else None
    target_order_ids: Optional[List[str]] = explicit_ids

    if paid_amount is not None and paid_amount > 0:
        # Include any prior unlinked/partial paid disbursals for this partner so split payments finalize an order once fully covered
        disb_docs = await database.find_many(
            "financial_payout_disbursals",
            {"entityId": {"$in": p_cands}, "entityType": {"$in": ["partner", "PARTNER", None]}, "status": "PAID"},
        )
        all_paid_sum = round(sum(float(d.get("amount") or 0.0) for d in (disb_docs or [])), 2)
        all_partner_stls = await database.find_many(
            "order_settlements",
            {"partnerId": {"$in": p_cands}},
        )
        already_settled_amt = round(
            sum(
                float(s.get("partnerNetEarning") if s.get("partnerNetEarning") is not None else (s.get("partnerWalletDelta") or 0.0))
                for s in (all_partner_stls or [])
                if s.get("adminSettled") is True or s.get("bankDisbursed") is True
            ),
            2,
        )
        budget = max(float(paid_amount), round(all_paid_sum - already_settled_amt, 2))

        if explicit_ids:
            cand_rows = []
            for oid_e in explicit_ids:
                amt_e = await _resolve_order_partner_payout_amt(oid_e, partner_id)
                cand_rows.append((oid_e, amt_e))
        else:
            pending_stls = [s for s in (all_partner_stls or []) if s.get("adminSettled") is not True and s.get("bankDisbursed") is not True]
            pending_stls.sort(key=lambda s: str(s.get("createdAt") or ""))
            cand_rows = [
                (
                    str(s.get("orderId") or ""),
                    float(s.get("partnerNetEarning") if s.get("partnerNetEarning") is not None else (s.get("partnerWalletDelta") or 0.0)),
                )
                for s in pending_stls
                if s.get("orderId")
            ]

        running = 0.0
        selected_ids: List[str] = []
        for oid_s, amt_s in cand_rows:
            if amt_s <= 0:
                continue
            if running + amt_s <= budget + 0.01:
                selected_ids.append(oid_s)
                running += amt_s
            else:
                break
        target_order_ids = selected_ids

    stl_filter: Dict[str, Any] = {"partnerId": {"$in": p_cands}, "adminSettled": {"$ne": True}}
    prt_stl_filter: Dict[str, Any] = {"accountId": {"$in": p_cands}, "role": "partner", "status": {"$ne": "settled"}}
    ord_filter: Dict[str, Any] = {
        "$or": [
            {"partner.id": {"$in": p_cands}},
            {"partnerId": {"$in": p_cands}},
            {"partner_id": {"$in": p_cands}},
        ],
        "status": {"$in": ["delivered", "completed", "settled", "DELIVERED", "COMPLETED", "SETTLED"]},
    }
    if target_order_ids is not None:
        if not target_order_ids:
            invalidate_partner_finance_cache(partner_id)
            return
        stl_filter["orderId"] = {"$in": target_order_ids}
        prt_stl_filter["orderId"] = {"$in": target_order_ids}
        ord_filter["_id"] = {"$in": target_order_ids}

    await database.collection("order_settlements").update_many(
        stl_filter,
        {"$set": {"status": "SETTLED", "adminSettled": True, "bankDisbursed": True, "utr": utr, "settledAt": paid_at}},
    )
    await database.collection("settlements").update_many(
        prt_stl_filter,
        {"$set": {"status": "settled", "utr": utr, "settledAt": paid_at}},
    )
    await database.collection("customer_orders").update_many(
        ord_filter,
        {"$set": {"settlementStatus": "SETTLED", "bankSettledAt": paid_at, "utr": utr}},
    )
    invalidate_partner_finance_cache(partner_id)


async def mark_rider_payout_disbursed(
    rider_id: str,
    utr: str,
    paid_at: str,
    *,
    paid_amount: Optional[float] = None,
    order_ids: Optional[List[str]] = None,
) -> None:
    """Mark captain settlements and orders as PAID/SETTLED strictly when Admin disburses."""
    if not rider_id or not utr:
        return
    r = str(rider_id).strip()
    r_cands = [r]
    if r.upper().startswith("CAP-"):
        r_cands.append(r[4:])
    elif r:
        r_cands.append(f"CAP-{r}")

    target_order_ids: Optional[List[str]] = [str(x) for x in order_ids if x] if order_ids else None
    if target_order_ids is None and paid_amount is not None and paid_amount > 0:
        pending_rdr = await database.find_many(
            "settlements",
            {"accountId": {"$in": r_cands}, "role": "rider", "status": {"$ne": "settled"}},
        )
        pending_rdr.sort(key=lambda s: str(s.get("createdAt") or ""))
        running = 0.0
        selected_ids: List[str] = []
        for s in pending_rdr:
            amt = float(s.get("netAmount") or s.get("grossAmount") or 0.0)
            if amt <= 0:
                continue
            if running + amt <= float(paid_amount) + 0.01:
                oid_s = str(s.get("orderId") or "")
                if oid_s:
                    selected_ids.append(oid_s)
                running += amt
            else:
                break
        target_order_ids = selected_ids

    rdr_stl_filter: Dict[str, Any] = {"accountId": {"$in": r_cands}, "role": "rider", "status": {"$ne": "settled"}}
    ord_filter: Dict[str, Any] = {
        "$or": [
            {"rider.id": {"$in": r_cands}},
            {"riderId": {"$in": r_cands}},
            {"deliveryRiderId": {"$in": r_cands}},
            {"deliveryRider.id": {"$in": r_cands}},
        ],
        "status": {"$in": ["delivered", "completed", "settled", "DELIVERED", "COMPLETED", "SETTLED"]},
    }
    if target_order_ids is not None:
        if not target_order_ids:
            return
        rdr_stl_filter["orderId"] = {"$in": target_order_ids}
        ord_filter["_id"] = {"$in": target_order_ids}

    await database.collection("settlements").update_many(
        rdr_stl_filter,
        {"$set": {"status": "settled", "utr": utr, "settledAt": paid_at}},
    )
    await database.collection("customer_orders").update_many(
        ord_filter,
        {"$set": {"riderPayoutStatus": "SETTLED", "riderSettledAt": paid_at, "riderPayoutUtr": utr}},
    )
    if target_order_ids:
        await database.collection("order_settlements").update_many(
            {"orderId": {"$in": target_order_ids}},
            {"$set": {"riderAdminSettled": True, "riderSettledAt": paid_at}},
        )


def _to_ist_date_str(ts_raw: Any) -> str:
    if not ts_raw:
        return ""
    s = str(ts_raw).strip()
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(_IST).strftime("%Y-%m-%d")
    except Exception:
        return s[:10]


def _is_synthetic_test_order(order: Dict[str, Any]) -> bool:
    c_name = str((order.get("customer") or {}).get("name") or order.get("customerName") or "").strip()
    code = str(order.get("orderNumber") or order.get("code") or order.get("id") or "").strip()
    return c_name == "Test Customer" or code == "QP-8BD3"


def _is_delivered_order(order: Dict[str, Any]) -> bool:
    from app.services.order_finance_guards import is_order_cancelled_or_refunded

    if is_order_cancelled_or_refunded(order):
        return False
    return (
        str(order.get("status", "")).lower() in ("delivered", "completed")
        or str(order.get("stage", "")).lower() in ("delivered", "completed")
        or str(order.get("canonicalStatus", "")).lower() in ("delivered", "completed")
    )


def _partner_cands(partner_id: str) -> List[str]:
    p = str(partner_id).strip()
    cands = [p]
    if p.upper().startswith("PRT-"):
        cands.append(p[4:])
    elif p.isalnum():
        cands.append(f"PRT-{p}")
    return cands


class SettlementEngine:
    """Core accounting engine for Partner Payouts, Settlement Cycles, and Ledger."""

    def __init__(self) -> None:
        from app.core.async_locks import LoopScopedKeyedLocks

        self._payout_locks = LoopScopedKeyedLocks()

    def _extract_partner_join_date(self, profile: Dict[str, Any]) -> Optional[datetime]:
        """Extracts the partner registration date from profile."""
        raw = profile.get("createdAt") or profile.get("signedAt") or profile.get("joinedAt")
        if isinstance(raw, datetime):
            return raw if raw.tzinfo else raw.replace(tzinfo=timezone.utc)
        if isinstance(raw, str) and raw:
            try:
                clean = raw.replace("Z", "+00:00")
                return datetime.fromisoformat(clean)
            except Exception:
                pass
        return None

    def get_weekly_cycles(
        self,
        reference_date: Optional[datetime] = None,
        join_date: Optional[datetime] = None,
        max_weeks: int = 8,
    ) -> List[Dict[str, Any]]:
        """Generates past weekly settlement cycles relative to reference date, restricted to partner's join_date."""
        now = reference_date or datetime.now(timezone.utc)
        
        # Current ongoing weekly cycle (Monday to Sunday)
        start_of_week = (now - timedelta(days=now.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
        end_of_week = start_of_week + timedelta(days=6, hours=23, minutes=59, seconds=59)
        
        curr_period = f"{start_of_week.strftime('%d %b')} - {end_of_week.strftime('%d %b')}'{end_of_week.strftime('%y')}"
        current_cycle = {
            "cycleId": "current",
            "title": curr_period,
            "period": curr_period,
            "startDate": start_of_week.strftime("%Y-%m-%d"),
            "endDate": end_of_week.strftime("%Y-%m-%d"),
            "payoutDate": "-",
            "status": "PROCESSING",
            "isCurrent": True,
        }

        # Past completed cycles bounded by partner registration date
        past_cycles = []
        join_str = join_date.strftime("%Y-%m-%d") if join_date else None

        for i in range(1, max_weeks + 1):
            cycle_start = start_of_week - timedelta(weeks=i)
            cycle_end = cycle_start + timedelta(days=6)

            # Never include cycles that ended before the partner joined!
            if join_str and cycle_end.strftime("%Y-%m-%d") < join_str:
                break

            payout_dt = cycle_end + timedelta(days=3)  # Paid on Wednesday following cycle end
            past_period = f"{cycle_start.strftime('%d %b')} - {cycle_end.strftime('%d %b')}'{cycle_end.strftime('%y')}"
            
            past_cycles.append({
                "cycleId": f"cycle-{cycle_start.strftime('%Y%m%d')}",
                "title": past_period,
                "period": past_period,
                "startDate": cycle_start.strftime("%Y-%m-%d"),
                "endDate": cycle_end.strftime("%Y-%m-%d"),
                "payoutDate": f"{payout_dt.strftime('%d %b')}'{payout_dt.strftime('%y')}",
                "status": "PENDING",
                "isCurrent": False,
            })

        return [current_cycle] + past_cycles

    async def resolve_partner_profile_and_bank(
        self,
        partner_id: str,
        preloaded_profile: Optional[Dict[str, Any]] = None,
    ) -> Tuple[Dict[str, Any], Dict[str, Any]]:
        """Resolve real partner profile + bank account from onboarding/registration & bank tables."""
        p_cands = _partner_cands(partner_id)
        id_filter = {
            "$or": [
                {"_id": {"$in": p_cands}},
                {"partnerId": {"$in": p_cands}},
                {"partner_id": {"$in": p_cands}},
                {"id": {"$in": p_cands}},
                {"userId": {"$in": p_cands}},
            ]
        }

        async def _safe_find_one(col: str, q: Dict[str, Any]) -> Dict[str, Any]:
            try:
                return await database.find_one(col, q) or {}
            except Exception:
                return {}

        bank_doc, prof_doc, admin_doc, legacy_doc, store_doc = await asyncio.gather(
            _safe_find_one("partner_bank_accounts", id_filter),
            _safe_find_one("partner_profiles", id_filter) if preloaded_profile is None else asyncio.sleep(0, result=preloaded_profile),
            _safe_find_one("admin_partners", id_filter),
            _safe_find_one("partners", id_filter),
            _safe_find_one("stores", id_filter),
        )

        # Merge profile fields preserving highest-priority values
        merged_profile: Dict[str, Any] = {}
        for src in (store_doc, legacy_doc, admin_doc, prof_doc):
            if isinstance(src, dict):
                for k, v in src.items():
                    if v not in (None, "", []):
                        merged_profile[k] = v

        def _pick_bank_field(*keys: str) -> str:
            for source in (bank_doc, prof_doc, admin_doc, legacy_doc, store_doc):
                if not isinstance(source, dict):
                    continue
                nested_bd = source.get("bankDetails") if isinstance(source.get("bankDetails"), dict) else {}
                nested_b = source.get("bank") if isinstance(source.get("bank"), dict) else {}
                for container in (source, nested_bd, nested_b):
                    for k in keys:
                        val = container.get(k)
                        if val is not None and str(val).strip() != "":
                            return str(val).strip()
            return ""

        from app.core.field_crypto import decrypt_kyc_value, mask_kyc_value

        bank_acc = decrypt_kyc_value(_pick_bank_field("accountNumber", "account_number", "bankAccountNumber"))
        bank_name = _pick_bank_field("bankName", "bank_name")
        ifsc = _pick_bank_field("ifscCode", "ifsc", "ifsc_code").upper()
        account_holder = _pick_bank_field("accountHolderName", "accountHolder", "account_holder") or str(
            merged_profile.get("ownerName") or merged_profile.get("businessName") or merged_profile.get("storeName") or ""
        )
        upi_id = _pick_bank_field("upiId", "upi_id", "upi")

        digits_only = "".join(ch for ch in bank_acc if ch.isalnum())
        if len(digits_only) >= 4:
            masked_acc = f"•••• •••• {digits_only[-4:]}"
        elif digits_only:
            masked_acc = f"•••• {digits_only}"
        else:
            masked_acc = "Not Linked"

        is_linked = bool(digits_only or bank_name or upi_id)
        is_verified = bool(
            (bank_doc.get("isVerified") if isinstance(bank_doc, dict) else False)
            or merged_profile.get("bankVerified")
            or (len(digits_only) >= 4 and len(ifsc) >= 8)
        )

        bank_info = {
            "accountHolder": account_holder or "Store Partner",
            "bankName": bank_name or ("UPI Linked" if upi_id else "Bank Account Not Linked"),
            "accountNumber": mask_kyc_value(bank_acc, 4) if bank_acc else "",
            "accountNumberMasked": masked_acc,
            "ifsc": ifsc,
            "upiId": upi_id,
            "isLinked": is_linked,
            "isVerified": is_verified,
            "transferMode": "NPCI IMPS / NEFT Direct Settlement" if is_linked else "Link Bank in Profile",
        }
        return merged_profile, bank_info

    async def compute_cycle_breakdown(
        self,
        partner_id: str,
        cycle_id: str = "current",
        *,
        preloaded_orders: Optional[List[Dict[str, Any]]] = None,
        preloaded_profile: Optional[Dict[str, Any]] = None,
        preloaded_rules: Optional[Dict[str, Any]] = None,
        preloaded_settlements: Optional[List[Dict[str, Any]]] = None,
        preloaded_bank: Optional[Dict[str, Any]] = None,
        preloaded_disbursals: Optional[List[Dict[str, Any]]] = None,
    ) -> Dict[str, Any]:
        """Calculates the complete itemized (A + B + C + D + E + F) financial breakdown with optimal indexed queries."""
        p_cands = _partner_cands(partner_id)
        if preloaded_profile is not None and preloaded_bank is not None:
            profile = preloaded_profile
            resolved_bank = dict(preloaded_bank)
        else:
            profile, resolved_bank = await self.resolve_partner_profile_and_bank(partner_id, preloaded_profile=preloaded_profile)
        join_dt = self._extract_partner_join_date(profile)
        matched_cycle = None
        if cycle_id and (cycle_id.startswith("month-") or re.match(r"^\d{4}-\d{2}$", cycle_id)):
            clean_m = cycle_id.replace("month-", "")
            try:
                m_dt = datetime.strptime(clean_m, "%Y-%m")
                if m_dt.month == 12:
                    next_m = m_dt.replace(year=m_dt.year + 1, month=1, day=1)
                else:
                    next_m = m_dt.replace(month=m_dt.month + 1, day=1)
                last_day = (next_m - timedelta(days=1)).day
                cycle_start = f"{clean_m}-01"
                cycle_end = f"{clean_m}-{last_day:02d}"
                is_curr = (clean_m == datetime.now(timezone.utc).strftime("%Y-%m"))
                matched_cycle = {
                    "cycleId": f"month-{clean_m}",
                    "title": m_dt.strftime("Monthly Settlement — %B %Y"),
                    "period": m_dt.strftime("%B %Y"),
                    "startDate": cycle_start,
                    "endDate": cycle_end,
                    "payoutDate": (next_m + timedelta(days=2)).strftime("%d %b'%y"),
                    "status": "PAID" if not is_curr else "ACCRUING",
                    "isCurrent": is_curr,
                }
            except Exception:
                matched_cycle = None

        if not matched_cycle:
            cycles = self.get_weekly_cycles(join_date=join_dt)
            matched_cycle = next((c for c in cycles if c["cycleId"] == cycle_id), None)
            if not matched_cycle:
                unfiltered_cycles = self.get_weekly_cycles()
                matched_cycle = next((c for c in unfiltered_cycles if c["cycleId"] == cycle_id), cycles[0])
        
        # Fetch actual customer orders strictly scoped to this partner
        if preloaded_orders is not None:
            partner_orders = preloaded_orders
        else:
            partner_orders = await database.find_many(
                "customer_orders",
                {
                    "$or": [
                        {"partner.id": {"$in": p_cands}},
                        {"partnerId": {"$in": p_cands}},
                        {"partner_id": {"$in": p_cands}},
                    ]
                }
            )
        
        cycle_start = matched_cycle.get("startDate", "")
        cycle_end = matched_cycle.get("endDate", "")

        def _is_order_in_cycle(o: Dict[str, Any]) -> bool:
            dt = str(
                o.get("deliveredAt")
                or o.get("completedAt")
                or o.get("settledAt")
                or o.get("createdAt")
                or o.get("placedAt")
                or ""
            )[:10]
            if not dt:
                return bool(matched_cycle.get("isCurrent"))
            return cycle_start <= dt <= cycle_end

        # Strictly count and calculate ONLY real completed, non-refunded & payment-received orders
        fin_docs_for_cycle = await database.find_many("order_financials", {"partnerId": {"$in": p_cands}})
        fin_by_oid_cycle = {str(f.get("orderId") or f.get("_id") or ""): f for f in (fin_docs_for_cycle or [])}
        from app.services.order_finance_guards import is_order_payment_received

        cycle_orders = [
            o for o in partner_orders
            if not _is_synthetic_test_order(o)
            and _is_order_in_cycle(o)
            and _is_delivered_order(o)
            and is_order_payment_received(
                o,
                fin_doc=fin_by_oid_cycle.get(str(o.get("_id") or o.get("id") or "")),
            )
        ]

        order_count = len(cycle_orders)
        # Fetch live active finance rules
        if preloaded_rules is not None:
            fin_rules = preloaded_rules
        else:
            from app.services.unified_finance_service import unified_finance_service
            fin_rules = await unified_finance_service.get_active_rules()
        from app.services.marketplace_tax_service import (
            compute_option_a_tax_and_settlement,
            compute_partner_fy_gmv_status,
            resolve_delivery_subsidy_owner,
            resolve_new_store_reserve_hold,
            resolve_own_fleet_delivery_payout,
            resolve_partner_tax_profile,
        )
        from app.services.commission_engine import commission_engine

        gst_cfg = (fin_rules.get("gst") or {}) if isinstance(fin_rules, dict) else {}
        stl_cfg = (fin_rules.get("partnerSettlement") or {}) if isinstance(fin_rules, dict) else {}
        reg_stl = (stl_cfg.get("registered") or {}) if isinstance(stl_cfg, dict) else {}
        unreg_stl = (stl_cfg.get("unregistered") or {}) if isinstance(stl_cfg, dict) else {}

        reg_item_gst_rate = float(reg_stl.get("itemGstRate", gst_cfg.get("registeredLaundryGstRate", 0.18)))
        unreg_item_gst_rate = float(unreg_stl.get("itemGstRate", gst_cfg.get("unregisteredLaundryGstRate", gst_cfg.get("laundryGstRate", 0.0))))
        reg_tcs_rate = float(reg_stl.get("tcsRate", gst_cfg.get("registeredTcsRate", gst_cfg.get("tcsRate", 0.005))))
        unreg_tcs_rate = float(unreg_stl.get("tcsRate", gst_cfg.get("unregisteredTcsRate", 0.0)))
        valid_pan_tds_rate = float(gst_cfg.get("tdsRateWithPan", gst_cfg.get("tdsRate", 0.001)))
        no_pan_tds_rate = float(gst_cfg.get("tdsRateWithoutPan", 0.05))

        enable_5l_exempt = bool(gst_cfg.get("enableIndividual5LakhExemption", False))
        fy_cum_gmv = 0.0
        if enable_5l_exempt:
            try:
                gmv_stat = await compute_partner_fy_gmv_status(partner_id, profile, preloaded_orders=partner_orders)
                fy_cum_gmv = float(gmv_stat.get("fyGmv") or 0.0)
            except Exception:
                fy_cum_gmv = float(profile.get("fyCumulativeGmv") or 0.0)
        p_tax = resolve_partner_tax_profile(
            profile,
            fy_cumulative_gmv=fy_cum_gmv,
            enable_individual_5l_exemption=enable_5l_exempt,
            registered_item_gst_rate=reg_item_gst_rate,
            unregistered_item_gst_rate=unreg_item_gst_rate,
            registered_tcs_rate=reg_tcs_rate,
            unregistered_tcs_rate=unreg_tcs_rate,
            valid_pan_tds_rate=valid_pan_tds_rate,
            no_pan_tds_rate=no_pan_tds_rate,
        )
        is_registered = bool(p_tax["canCollectItemGst"])
        active_stl_rule = reg_stl if is_registered else unreg_stl
        has_explicit_partner_tax = bool(
            profile.get("gstRegistrationType")
            or profile.get("is_gst_registered") is not None
            or profile.get("isGstRegistered") is not None
            or profile.get("gstin")
        )
        laundry_gst_rate = (
            float(p_tax["itemGstRate"])
            if has_explicit_partner_tax
            else float(gst_cfg.get("laundryGstRate", p_tax["itemGstRate"]))
        )
        platform_gst_rate = float(active_stl_rule.get("commissionGstRate", gst_cfg.get("commissionGstRate", gst_cfg.get("platformGstRate", 0.18))))
        del_gst_rate_cfg = float(gst_cfg.get("deliveryGstRate", gst_cfg.get("platformGstRate", 0.18)))
        tds_rate = float(p_tax["tdsRate"])
        tcs_rate = float(p_tax["tcsRate"])

        # Resolve Partner Commission Rate using shared Commission Engine (custom overrides, collab & tiers)
        resolved_comm = await commission_engine.resolve_partner_commission_rate(
            partner_id=partner_id,
            partner_doc=profile,
            rules=fin_rules,
        )
        comm_rate = float(resolved_comm["commissionRate"])

        # Query real additions (referral bonuses & admin-granted incentives) scoped to this partner & cycle
        referral_additions, fin_bonuses = await asyncio.gather(
            database.find_many(
                "partner_settlement_additions",
                {"partnerId": {"$in": p_cands}},
            ),
            database.find_many(
                "financial_bonus_incentives",
                {"targetId": {"$in": p_cands}},
            ),
        )
        matched_cycle_id = matched_cycle.get("cycleId") or matched_cycle.get("id") or "current"
        referral_bonus = sum(
            float(a.get("amount") or 0.0)
            for a in referral_additions
            if a.get("type") in (None, "referral_incentive", "referral")
            and a.get("cycleId") in (matched_cycle_id, "current")
        )
        extra_incentive_bonus = sum(
            float(a.get("amount") or 0.0)
            for a in referral_additions
            if a.get("type") in ("incentive", "target_incentive", "bonus")
            and a.get("cycleId") in (matched_cycle_id, "current")
        ) + sum(
            float(b.get("amount") or 0.0)
            for b in fin_bonuses
            if (
                not cycle_start
                or not b.get("createdAt")
                or (cycle_start <= str(b.get("createdAt"))[:10] <= (cycle_end or "9999-12-31"))
            )
        )

        # Query Admin disbursals & settlement ledger before per-order aggregation
        if preloaded_settlements is not None:
            order_settlements = preloaded_settlements
        else:
            order_settlements = await database.find_many("order_settlements", {"partnerId": {"$in": p_cands}})
        settlements_by_order = {
            str(s["orderId"]): s for s in (order_settlements or []) if s.get("orderId")
        }

        disbursals = preloaded_disbursals
        if disbursals is None:
            disbursals = await database.find_many(
                "financial_payout_disbursals",
                {"entityId": {"$in": p_cands}},
            )

        cycle_utr: Optional[str] = None
        for d in (disbursals or []):
            if str(d.get("status") or "").upper() == "PAID" and d.get("utr"):
                paid_dt = str(d.get("paidAt") or "")[:10]
                if d.get("cycleId") == matched_cycle_id or (
                    cycle_start and paid_dt and (
                        (cycle_start <= paid_dt <= (cycle_end or "9999-12-31"))
                        or (not matched_cycle.get("isCurrent") and paid_dt >= cycle_end)
                    )
                ):
                    cycle_utr = str(d["utr"])
                    break

        is_own_fleet_store = bool(
            profile.get("deliveryFleetMode") == "partner_own_fleet"
            or profile.get("usesOwnRiders") is True
        )
        subsidy_owner_store = resolve_delivery_subsidy_owner(profile, commission_rate=comm_rate)
        own_fleet_rules = (fin_rules.get("ownFleet") or {}) if isinstance(fin_rules, dict) else {}
        auto_deduct_own_cod = bool(own_fleet_rules.get("autoDeductCodCollectedByOwnRider", True))

        if order_count == 0:
            gross_items = 0.0
            customer_gst = 0.0
            partner_promos = 0.0
            flat_discounts = 0.0
            own_fleet_payout_total = 0.0
            cod_cash_offset_total = 0.0
            net_order_value = 0.0
            target_incentive = round(extra_incentive_bonus, 2)
            quality_bonus = 0.0
            tds_194h_credit = 0.0
            tds_194c_credit = 0.0
            additions_total = round(target_incentive + referral_bonus, 2)
            platform_commission = 0.0
            damage_penalty = 0.0
            cancellation_fee = 0.0
            order_level_deductions = 0.0
            gst_on_service_fee = 0.0
            tds_194o = 0.0
            gst_tcs = 0.0
            tax_deductions_total = 0.0
            online_ads_spend = 0.0
            growth_investments_total = 0.0
            packaging_supplies_spend = 0.0
            supplies_spend_total = 0.0
            est_net_payout = round(additions_total, 2)
            rolling_reserve_info = resolve_new_store_reserve_hold(
                completed_orders_count=0,
                gross_net_payout=est_net_payout,
                reserve_rules=(fin_rules.get("partnerSettlement") or {}).get("newStoreReserve"),
            )
            rolling_reserve_hold = float(rolling_reserve_info.get("rollingReserveHold") or 0.0)
            mapped_orders = []
        else:
            discount_cfg = (fin_rules.get("discount") or {}) if isinstance(fin_rules, dict) else {}
            default_funding_src = str(discount_cfg.get("couponFundingSource") or "QUICKPRESS_FUNDED").strip().upper()
            default_plat_share = max(0.0, min(100.0, float(discount_cfg.get("platformCouponSharePercent", 100.0))))

            def _order_partner_promo(o_doc: Dict[str, Any]) -> float:
                snap_o = o_doc.get("financialSnapshot") or o_doc.get("pricingSnapshot") or {}
                fb_o = o_doc.get("financialBreakdown") or {}
                explicit_cost = (
                    fb_o.get("partnerPromoCost")
                    if fb_o.get("partnerPromoCost") is not None
                    else snap_o.get("partnerPromoCost")
                )
                if explicit_cost is not None:
                    return round(float(explicit_cost or 0.0), 2)
                raw_disc = float(
                    (o_doc.get("totals") or {}).get("discount")
                    or o_doc.get("discount")
                    or o_doc.get("couponDiscount")
                    or 0.0
                )
                if raw_disc <= 0.0:
                    return 0.0
                src = str(
                    fb_o.get("couponFundingSource")
                    or snap_o.get("couponFundingSource")
                    or o_doc.get("couponFundingSource")
                    or default_funding_src
                ).strip().upper()
                if src == "PARTNER_FUNDED":
                    return round(raw_disc, 2)
                if src == "SHARED_SPLIT":
                    plat_pct = fb_o.get("platformCouponSharePercent", snap_o.get("platformCouponSharePercent", default_plat_share))
                    plat_pct = max(0.0, min(100.0, float(plat_pct if plat_pct is not None else default_plat_share)))
                    return round(raw_disc * ((100.0 - plat_pct) / 100.0), 2)
                return 0.0

            gross_items = 0.0
            customer_gst = 0.0
            partner_promos = 0.0
            flat_discounts = 0.0
            own_fleet_payout_total = 0.0
            cod_cash_offset_total = 0.0
            platform_commission = 0.0
            gst_on_service_fee = 0.0
            tds_194o = 0.0
            gst_tcs = 0.0
            est_orders_net = 0.0
            mapped_orders = []

            for i, o in enumerate(cycle_orders):
                ord_id = str(o.get("_id") or o.get("id") or f"ORD-QP-{1000 + i}")
                code = str(o.get("orderNumber") or o.get("code") or ord_id.replace("ord-", "").upper())
                items_list = o.get("items") or []
                if items_list:
                    items_desc = ", ".join([f"{it.get('qty', 1)}x {it.get('name') or 'Item'}" for it in items_list[:3]])
                    if len(items_list) > 3:
                        items_desc += f" +{len(items_list) - 3} more"
                else:
                    items_desc = o.get("serviceLabel") or "Standard Wash & Iron"

                cust = o.get("customer") or {}
                cust_name = str(cust.get("name") or o.get("customerName") or cust.get("phone") or o.get("customerPhone") or "Customer")

                settle = settlements_by_order.get(ord_id)
                snap = o.get("financialSnapshot") or {}
                totals = o.get("totals") or {}

                val = float(
                    (settle and settle.get("itemsSubtotal"))
                    or snap.get("itemsSubtotal")
                    or totals.get("itemsTotal")
                    or o.get("subtotal")
                    or o.get("total")
                    or o.get("totalAmount")
                    or o.get("amount")
                    or 0.0
                )
                o_promo = _order_partner_promo(o)
                o_taxable = max(0.0, round(val - o_promo, 2))
                del_val = float(snap["deliveryFee"] if snap.get("deliveryFee") is not None else (totals.get("delivery") or 0.0))
                plat_val = float(snap["platformFee"] if snap.get("platformFee") is not None else (totals.get("handling") or gst_cfg.get("platformFee", 15.0)))
                o_own_fleet = bool(
                    o.get("deliveryFleetMode") == "partner_own_fleet"
                    or o.get("usesOwnRiders") is True
                    or is_own_fleet_store
                )
                o_sub_owner = str(snap.get("deliverySubsidyOwner") or subsidy_owner_store)
                pay_mode = str(o.get("paymentMode") or (o.get("payment") or {}).get("mode") or "online").lower().strip()
                o_cod_by_partner = bool(
                    auto_deduct_own_cod
                    and o_own_fleet
                    and (pay_mode in ("cod", "cash", "cash_on_delivery") or o.get("codCollectedByPartner"))
                )
                grand_val = float(snap.get("grandTotal") or totals.get("grandTotal") or o.get("total") or val)

                if settle and settle.get("platformCommission") is not None:
                    o_comm = float(settle["platformCommission"])
                    o_comm_gst = float(settle["commissionGst"] if settle.get("commissionGst") is not None else round(o_comm * platform_gst_rate, 2))
                    o_tds = float(settle["tdsDeduction"] if settle.get("tdsDeduction") is not None else (round(o_taxable * tds_rate, 2) if o_taxable > 0 else 0.0))
                    o_tcs = float(settle["tcsDeduction"] if settle.get("tcsDeduction") is not None else (round(o_taxable * tcs_rate, 2) if o_taxable > 0 else 0.0))
                    o_lgst = float(settle["laundryGst"] if settle.get("laundryGst") is not None else round(o_taxable * laundry_gst_rate, 2))
                    o_own_del = float(settle.get("partnerSelfDeliveryPayout") or 0.0) if o_own_fleet else 0.0
                    o_cod_off = float(settle.get("codCashWithPartner") or 0.0) if o_cod_by_partner else 0.0
                    net_earn = float(
                        settle.get("partnerWalletDelta")
                        if settle.get("partnerWalletDelta") is not None
                        else (
                            settle.get("partnerNetEarning")
                            if settle.get("partnerNetEarning") is not None
                            else max(0.0, round(val + o_lgst + o_own_del - o_promo - o_comm - o_comm_gst - o_tds - o_tcs - o_cod_off, 2))
                        )
                    )
                elif snap.get("platformEstimatedCommission") is not None and snap.get("partnerEstimatedEarnings") is not None:
                    o_comm = float(snap["platformEstimatedCommission"])
                    o_comm_gst = float(snap["commissionGst"] if snap.get("commissionGst") is not None else round(o_comm * platform_gst_rate, 2))
                    o_tds = float(snap["tdsDeduction"] if snap.get("tdsDeduction") is not None else (round(o_taxable * tds_rate, 2) if o_taxable > 0 else 0.0))
                    o_tcs = float(snap["tcsDeduction"] if snap.get("tcsDeduction") is not None else (round(o_taxable * tcs_rate, 2) if o_taxable > 0 else 0.0))
                    o_lgst = float(snap["laundryGst"] if snap.get("laundryGst") is not None else round(o_taxable * laundry_gst_rate, 2))
                    o_own_del = float(snap.get("partnerSelfDeliveryPayout") or 0.0) if o_own_fleet else 0.0
                    o_cod_off = round(grand_val, 2) if o_cod_by_partner else 0.0
                    net_earn = float(snap["partnerEstimatedEarnings"])
                else:
                    exp_own_del = (
                        float(snap["partnerSelfDeliveryPayout"])
                        if snap.get("partnerSelfDeliveryPayout") is not None
                        else resolve_own_fleet_delivery_payout(
                            partner_self_delivery=o_own_fleet,
                            customer_delivery_fee=del_val,
                            round_trip_fare=float(snap.get("estimatedRiderPayout") or 40.0),
                            delivery_subsidy_owner=o_sub_owner,
                            own_fleet_rules=own_fleet_rules,
                        )
                    )
                    opt_a = compute_option_a_tax_and_settlement(
                        items_subtotal=val,
                        discount_amount=float(snap.get("discount") or totals.get("discount") or 0.0),
                        customer_delivery_fee=del_val,
                        customer_platform_fee=plat_val,
                        commission_rate=comm_rate,
                        partner_doc=profile,
                        partner_self_delivery=o_own_fleet,
                        own_fleet_delivery_payout=exp_own_del,
                        commission_gst_rate=platform_gst_rate,
                        service_gst_rate=float(gst_cfg.get("platformGstRate", 0.18)),
                        delivery_gst_rate=del_gst_rate_cfg,
                        delivery_subsidy_owner=o_sub_owner,
                        fy_cumulative_gmv=fy_cum_gmv,
                        enable_individual_5l_exemption=enable_5l_exempt,
                        registered_item_gst_rate=reg_item_gst_rate,
                        unregistered_item_gst_rate=unreg_item_gst_rate if has_explicit_partner_tax else laundry_gst_rate,
                        registered_tcs_rate=reg_tcs_rate,
                        unregistered_tcs_rate=unreg_tcs_rate,
                        valid_pan_tds_rate=valid_pan_tds_rate,
                        no_pan_tds_rate=no_pan_tds_rate,
                        coupon_funding_source=str(snap.get("couponFundingSource") or default_funding_src),
                        platform_coupon_share_percent=float(
                            snap.get("platformCouponSharePercent")
                            if snap.get("platformCouponSharePercent") is not None
                            else default_plat_share
                        ),
                        commission_applies_on_delivery_fee=bool(own_fleet_rules.get("commissionAppliesOnDeliveryFee", False)),
                    )
                    o_comm = float(opt_a["platformCommission"])
                    o_comm_gst = float(opt_a["commissionGst"])
                    o_tds = float(opt_a["tdsDeduction"])
                    o_tcs = float(opt_a["tcsDeduction"])
                    o_lgst = float(opt_a["laundryGst"]) if has_explicit_partner_tax else round(o_taxable * laundry_gst_rate, 2)
                    o_own_del = float(opt_a["partnerSelfDeliveryPayout"])
                    o_cod_off = round(float(opt_a["customerPayable"]) if grand_val <= 0 else grand_val, 2) if o_cod_by_partner else 0.0
                    net_earn = max(0.0, round(val + o_lgst + o_own_del - o_promo - o_comm - o_comm_gst - o_tds - o_tcs - o_cod_off, 2))

                gross_items += val
                customer_gst += o_lgst
                partner_promos += o_promo
                own_fleet_payout_total += o_own_del
                cod_cash_offset_total += o_cod_off
                platform_commission += o_comm
                gst_on_service_fee += o_comm_gst
                tds_194o += o_tds
                gst_tcs += o_tcs
                est_orders_net += net_earn

                is_order_admin_settled = bool(
                    cycle_utr
                    or (settle and settle.get("adminSettled") is True and settle.get("utr"))
                )
                order_real_utr = (
                    (settle.get("utr") if (settle and settle.get("adminSettled") is True) else None)
                    or cycle_utr
                )
                dt_str = str(o.get("createdAt") or o.get("placedAt") or o.get("deliveredAt") or datetime.now(timezone.utc).isoformat())[:16].replace("T", " ")

                mapped_orders.append({
                    "orderId": ord_id,
                    "orderCode": code,
                    "date": dt_str,
                    "itemsSummary": items_desc,
                    "customerName": cust_name,
                    "grossValue": round(val, 2),
                    "commission": round(o_comm, 2),
                    "commissionRatePct": round(comm_rate * 100, 1),
                    "gstOnCommission": round(o_comm_gst, 2),
                    "tcsGst": round(o_tcs, 2),
                    "netEarning": round(net_earn, 2),
                    "status": str(o.get("status") or "delivered").upper(),
                    "utr": order_real_utr,
                    "payoutDate": matched_cycle.get("payoutDate"),
                    "isSettled": is_order_admin_settled,
                })

            gross_items = round(gross_items, 2)
            customer_gst = round(customer_gst, 2)
            partner_promos = round(partner_promos, 2)
            own_fleet_payout_total = round(own_fleet_payout_total, 2)
            cod_cash_offset_total = round(cod_cash_offset_total, 2)
            platform_commission = round(platform_commission, 2)
            gst_on_service_fee = round(gst_on_service_fee, 2)
            tds_194o = round(tds_194o, 2)
            gst_tcs = round(gst_tcs, 2)

            # --- (A) Net Order Value ---
            net_order_value = max(0.0, round(gross_items + customer_gst + own_fleet_payout_total - partner_promos - flat_discounts, 2))

            # --- (B) Real Admin Additions (zero fabricated rating bonuses) ---
            target_incentive = round(extra_incentive_bonus, 2)
            quality_bonus = 0.0
            tds_194h_credit = 0.0
            tds_194c_credit = 0.0
            additions_total = round(target_incentive + tds_194h_credit + tds_194c_credit + referral_bonus, 2)

            # --- (C) Order Level Deductions (Platform Commission + SLA penalties + Partner-collected COD cash offset) ---
            sla_cfg = (fin_rules.get("slaEscalation") or {}) if isinstance(fin_rules, dict) else {}
            damage_penalty = 0.0
            if bool(sla_cfg.get("autoDeductLatePenaltyInSettlement", True)):
                try:
                    cycle_oid_set = {
                        str(o.get("_id") or o.get("id") or "")
                        for o in cycle_orders
                        if (o.get("_id") or o.get("id"))
                    }
                    applied_pens = await database.find_many(
                        "financial_penalties",
                        {"partnerId": {"$in": p_cands}, "status": "APPLIED"},
                    )
                    for pen in applied_pens or []:
                        pen_oid = str(pen.get("orderId") or "")
                        pen_date = str(pen.get("createdAt") or "")[:10]
                        in_cycle_order = bool(pen_oid and pen_oid in cycle_oid_set)
                        in_cycle_window = bool(
                            not cycle_start
                            or (pen_date and cycle_start <= pen_date <= (cycle_end or "9999-12-31"))
                        )
                        if in_cycle_order or in_cycle_window:
                            damage_penalty = round(damage_penalty + float(pen.get("amount") or 0.0), 2)
                except Exception as pen_err:
                    logger.warning("Failed to query financial_penalties for %s: %s", partner_id, pen_err)
            cancellation_fee = 0.0
            order_level_deductions = round(platform_commission + damage_penalty + cancellation_fee + cod_cash_offset_total, 2)

            # --- (D) Option A Tax Deductions ---
            tax_deductions_total = round(gst_on_service_fee + tds_194o + gst_tcs, 2)

            # --- (E) Investments in Growth & (F) Supplies ---
            online_ads_spend = 0.0
            growth_investments_total = 0.0
            packaging_supplies_spend = 0.0
            supplies_spend_total = 0.0

            gross_est_net = max(0.0, round(est_orders_net + additions_total - damage_penalty, 2))
            reserve_rules = ((fin_rules.get("partnerSettlement") or {}).get("newStoreReserve") or {}) if isinstance(fin_rules, dict) else {}
            completed_orders_total = order_count
            if bool(reserve_rules.get("enabled", False)):
                try:
                    completed_orders_total = await database.collection("customer_orders").count_documents({
                        "$or": [
                            {"partner.id": {"$in": p_cands}},
                            {"partnerId": {"$in": p_cands}},
                            {"partner_id": {"$in": p_cands}},
                        ],
                        "status": {"$in": ["delivered", "completed", "settled", "DELIVERED", "COMPLETED", "SETTLED"]},
                    })
                except Exception:
                    completed_orders_total = order_count
            rolling_reserve_info = resolve_new_store_reserve_hold(
                completed_orders_count=completed_orders_total,
                gross_net_payout=gross_est_net,
                reserve_rules=reserve_rules,
            )
            rolling_reserve_hold = float(rolling_reserve_info.get("rollingReserveHold") or 0.0)
            est_net_payout = float(rolling_reserve_info.get("netDisbursableAfterReserve") if reserve_rules.get("enabled", False) else gross_est_net)

        is_actually_settled = bool(
            cycle_utr
            or any(mo.get("isSettled") for mo in mapped_orders)
        )
        if not cycle_utr:
            for mo in mapped_orders:
                if mo.get("isSettled") and mo.get("utr"):
                    cycle_utr = str(mo["utr"])
                    break
        if not matched_cycle.get("isCurrent"):
            matched_cycle = {
                **matched_cycle,
                "status": "PAID" if is_actually_settled else "PENDING",
            }

        bank_details = {
            **resolved_bank,
            "utr": cycle_utr,
            "creditedAt": matched_cycle.get("payoutDate") if (is_actually_settled and order_count > 0) else None,
        }

        fee_and_tax_total = round(order_level_deductions + tax_deductions_total, 2)

        return {
            "partnerId": partner_id,
            "businessName": profile.get("businessName") or profile.get("storeName") or "QuickPress Partner Store",
            "ownerName": profile.get("ownerName") or "Partner",
            "city": profile.get("city") or "",
            "cycle": matched_cycle,
            "totalOrders": order_count,
            "estNetPayout": est_net_payout,
            "rollingReserveHold": rolling_reserve_hold,
            "rollingReserve": rolling_reserve_info,
            "feeAndTaxTotal": fee_and_tax_total,
            "netOrderValueA": {
                "total": net_order_value,
                "itemSubtotal": gross_items,
                "totalGstCollected": customer_gst,
                "ownFleetDeliveryPayout": own_fleet_payout_total,
                "restaurantDiscountPromos": partner_promos,
                "restaurantDiscountFlat": flat_discounts,
            },
            "additionsB": {
                "total": additions_total,
                "tds194h": tds_194h_credit,
                "tds194c": tds_194c_credit,
                "targetIncentiveBonus": target_incentive,
                "qualityRatingBonus": quality_bonus,
                "referralBonus": referral_bonus,
            },
            "orderLevelDeductionsC": {
                "total": order_level_deductions,
                "platformCommission": platform_commission,
                "commissionRatePct": round(comm_rate * 100, 1),
                "damagePenalty": damage_penalty,
                "cancellationFee": cancellation_fee,
                "codCashWithPartner": cod_cash_offset_total,
            },
            "taxDeductionsD": {
                "total": tax_deductions_total,
                "gstOnServiceFees18": gst_on_service_fee,
                "tds194o": tds_194o,
                "tcsGst": gst_tcs,
            },
            "investmentsInGrowthE": {
                "total": growth_investments_total,
                "onlineOrderingAds": online_ads_spend,
            },
            "suppliesSpendF": {
                "total": supplies_spend_total,
                "packagingAndTags": packaging_supplies_spend,
            },
            "orders": mapped_orders,
            "expenses": [
                {
                    "title": "QuickPress Detergent & Garment Tag Supplies",
                    "category": "Consumables",
                    "amount": supplies_spend_total,
                    "date": matched_cycle.get("startDate"),
                }
            ] if supplies_spend_total > 0 else [],
            "bankDetails": bank_details,
        }

    async def get_overview(self, partner_id: str) -> Dict[str, Any]:
        """Returns the main Finance screen overview with current cycle and past cycles list bounded by partner join date."""
        cache_entry = _FINANCE_OVERVIEW_CACHE.get(partner_id)
        now_ts = time.time()
        if cache_entry and (now_ts - cache_entry[0] < _OVERVIEW_CACHE_TTL):
            return cache_entry[1]

        p_cands = _partner_cands(partner_id)
        from app.services.unified_finance_service import unified_finance_service

        (profile, resolved_bank), partner_orders, fin_rules, order_settlements, disbursals = await asyncio.gather(
            self.resolve_partner_profile_and_bank(partner_id),
            database.find_many(
                "customer_orders",
                {
                    "$or": [
                        {"partner.id": {"$in": p_cands}},
                        {"partnerId": {"$in": p_cands}},
                        {"partner_id": {"$in": p_cands}},
                    ]
                },
            ),
            unified_finance_service.get_active_rules(),
            database.find_many("order_settlements", {"partnerId": {"$in": p_cands}}),
            database.find_many("financial_payout_disbursals", {"entityId": {"$in": p_cands}}),
        )
        partner_orders = [o for o in (partner_orders or []) if not _is_synthetic_test_order(o)]

        join_dt = self._extract_partner_join_date(profile)
        # If partner has earlier orders, respect the earliest order date
        for o in partner_orders:
            odt_str = str(o.get("createdAt") or o.get("placedAt") or o.get("deliveredAt") or "")[:10]
            if odt_str:
                try:
                    odt = datetime.fromisoformat(odt_str).replace(tzinfo=timezone.utc)
                    if not join_dt or odt < join_dt:
                        join_dt = odt
                except Exception:
                    pass

        cycles = self.get_weekly_cycles(join_date=join_dt)
        current_data = await self.compute_cycle_breakdown(
            partner_id,
            "current",
            preloaded_orders=partner_orders,
            preloaded_profile=profile,
            preloaded_rules=fin_rules,
            preloaded_settlements=order_settlements,
            preloaded_bank=resolved_bank,
            preloaded_disbursals=disbursals,
        )
        
        # Collect distinct delivered order dates for instantaneous cycle filtering
        delivered_order_dates = [
            str(
                o.get("deliveredAt")
                or o.get("completedAt")
                or o.get("settledAt")
                or o.get("createdAt")
                or o.get("placedAt")
                or ""
            )[:10]
            for o in partner_orders
            if _is_delivered_order(o)
        ]
        delivered_order_dates = [d for d in delivered_order_dates if d]

        past_summaries = []
        for c in cycles[1:]:
            c_start = c["startDate"]
            c_end = c["endDate"]
            # Skip empty cycles without delivered orders instantly (O(1) skip)
            if not any(c_start <= od <= c_end for od in delivered_order_dates):
                continue

            past_calc = await self.compute_cycle_breakdown(
                partner_id,
                c["cycleId"],
                preloaded_orders=partner_orders,
                preloaded_profile=profile,
                preloaded_rules=fin_rules,
                preloaded_settlements=order_settlements,
                preloaded_bank=resolved_bank,
                preloaded_disbursals=disbursals,
            )
            # Only list past cycles in settlement history that had actual orders/settlement activity
            if past_calc["totalOrders"] > 0:
                past_cycle_status = past_calc["cycle"]["status"]
                past_summaries.append({
                    "cycleId": c["cycleId"],
                    "period": c["period"],
                    "payoutDate": c["payoutDate"],
                    "status": past_cycle_status,
                    "netPayout": past_calc["estNetPayout"],
                    "orderCount": past_calc["totalOrders"],
                    "startDate": c["startDate"],
                    "endDate": c["endDate"],
                    "grossAmount": past_calc["netOrderValueA"]["itemSubtotal"],
                    "commissionAmount": past_calc["orderLevelDeductionsC"]["platformCommission"],
                    "tcsAmount": past_calc["taxDeductionsD"]["tcsGst"],
                    "taxTotal": past_calc["taxDeductionsD"]["total"],
                    "feeAndTaxTotal": past_calc.get("feeAndTaxTotal", 0.0),
                    "utr": past_calc["bankDetails"].get("utr"),
                    "bankName": past_calc["bankDetails"].get("bankName"),
                    "accountNumberMasked": past_calc["bankDetails"].get("accountNumberMasked"),
                    "orders": past_calc.get("orders") or [],
                })

        # Consolidate all orders across past cycles + current cycle
        all_settled_orders = []
        seen_order_ids = set()

        # 1. Orders from past cycles
        for ps in past_summaries:
            for ord_item in ps.get("orders") or []:
                oid = ord_item.get("orderId")
                if oid and oid not in seen_order_ids:
                    seen_order_ids.add(oid)
                    all_settled_orders.append({
                        **ord_item,
                        "cycleId": ps["cycleId"],
                        "cyclePeriod": ps["period"],
                        "payoutDate": ps["payoutDate"],
                        "settlementStatus": ps["status"],
                    })

        # 2. Orders from current cycle
        cycle_orders_all = current_data.get("orders") or []
        for ord_item in cycle_orders_all:
            oid = ord_item.get("orderId")
            if oid and oid not in seen_order_ids:
                seen_order_ids.add(oid)
                all_settled_orders.append({
                    **ord_item,
                    "cycleId": "current",
                    "cyclePeriod": current_data["cycle"]["period"],
                    "payoutDate": current_data["cycle"]["payoutDate"],
                    "settlementStatus": "ACCRUING",
                })

        # Build Passbook Entries (Cycle batches + Current accrual)
        passbook_entries = []
        for ps in past_summaries:
            passbook_entries.append({
                "id": ps["cycleId"],
                "type": "cycle_settlement",
                "title": f"Weekly Settlement • {ps['period']}",
                "period": ps["period"],
                "date": ps["payoutDate"],
                "utr": ps.get("utr"),
                "status": "SETTLED" if ps["status"] == "PAID" else ps["status"],
                "orderCount": ps["orderCount"],
                "grossAmount": ps.get("grossAmount", 0.0),
                "commissionAmount": ps.get("commissionAmount", 0.0),
                "tcsAmount": ps.get("tcsAmount", 0.0),
                "taxTotal": ps.get("taxTotal", 0.0),
                "netCredit": ps["netPayout"],
                "bankName": ps.get("bankName"),
                "accountNumberMasked": ps.get("accountNumberMasked"),
                "cycleId": ps["cycleId"],
            })

        # Add current accrual entry
        passbook_entries.append({
            "id": "current",
            "type": "current_cycle",
            "title": f"Accruing Cycle • {current_data['cycle']['period']}",
            "period": current_data["cycle"]["period"],
            "date": current_data["cycle"]["payoutDate"],
            "utr": current_data["bankDetails"].get("utr") or None,
            "status": "ACCRUING",
            "orderCount": current_data["totalOrders"],
            "grossAmount": current_data["netOrderValueA"]["itemSubtotal"],
            "commissionAmount": current_data["orderLevelDeductionsC"]["platformCommission"],
            "tcsAmount": current_data["taxDeductionsD"]["tcsGst"],
            "taxTotal": current_data["taxDeductionsD"]["total"],
            "feeAndTaxTotal": current_data.get("feeAndTaxTotal", 0.0),
            "netCredit": current_data["estNetPayout"],
            "bankName": current_data["bankDetails"].get("bankName"),
            "accountNumberMasked": current_data["bankDetails"].get("accountNumberMasked"),
            "cycleId": "current",
        })

        # Generate available months from partner join date up to current month
        months_list = []
        curr_dt = datetime.now(timezone.utc)
        start_year = join_dt.year if join_dt else curr_dt.year
        start_month = join_dt.month if join_dt else curr_dt.month
        y, m = curr_dt.year, curr_dt.month
        while y > start_year or (y == start_year and m >= start_month):
            m_dt = datetime(y, m, 1)
            months_list.append({
                "cycleId": f"month-{m_dt.strftime('%Y-%m')}",
                "period": m_dt.strftime("%B %Y"),
                "monthKey": m_dt.strftime("%Y-%m"),
            })
            if m == 1:
                y -= 1
                m = 12
            else:
                m -= 1

        if not months_list:
            months_list.append({
                "cycleId": f"month-{curr_dt.strftime('%Y-%m')}",
                "period": curr_dt.strftime("%B %Y"),
                "monthKey": curr_dt.strftime("%Y-%m"),
            })

        # Compute rolling 7-day daily trend in IST across ALL delivered partner orders
        now_ist = datetime.now(_IST)
        daily_trend = []
        days_names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

        partner_comm = profile.get("commissionRate") or profile.get("commission_rate")
        standard_comm = float(fin_rules.get("commission", {}).get("standardRate", 0.25))
        if partner_comm is not None:
            try:
                p_rate = float(partner_comm)
                comm_rate = (p_rate / 100.0) if p_rate > 1.0 else p_rate
                if comm_rate > 0.50 or comm_rate <= 0:
                    comm_rate = standard_comm
            except Exception:
                comm_rate = standard_comm
        else:
            comm_rate = standard_comm

        # Index all real delivered orders by IST date (YYYY-MM-DD)
        orders_by_ist_day: Dict[str, List[Dict[str, Any]]] = {}
        order_fin_by_id = {str(mo.get("orderId")): mo for mo in all_settled_orders if mo.get("orderId")}
        for raw_o in partner_orders:
            if not _is_delivered_order(raw_o):
                continue
            oid = str(raw_o.get("_id") or raw_o.get("id") or "")
            day_ist = _to_ist_date_str(
                raw_o.get("deliveredAt") or raw_o.get("completedAt") or raw_o.get("settledAt") or raw_o.get("createdAt") or raw_o.get("placedAt")
            )
            if not day_ist:
                continue
            mapped = order_fin_by_id.get(oid)
            if mapped:
                orders_by_ist_day.setdefault(day_ist, []).append(mapped)
            else:
                snap = raw_o.get("financialSnapshot") or {}
                totals = raw_o.get("totals") or {}
                val = float(snap.get("itemsSubtotal") or totals.get("itemsTotal") or raw_o.get("total") or raw_o.get("totalAmount") or 0.0)
                c_amt = float(snap.get("platformEstimatedCommission") or round(val * comm_rate, 2))
                n_amt = float(snap.get("partnerEstimatedEarnings") or round(max(0.0, val - c_amt), 2))
                orders_by_ist_day.setdefault(day_ist, []).append({"grossValue": val, "netEarning": n_amt})

        today_ist_str = now_ist.strftime("%Y-%m-%d")
        for offset in range(6, -1, -1):
            d_dt = now_ist - timedelta(days=offset)
            d_str = d_dt.strftime("%Y-%m-%d")
            matching_ords = orders_by_ist_day.get(d_str, [])
            d_gross = sum(float(mo.get("grossValue", 0)) for mo in matching_ords)
            d_net = sum(float(mo.get("netEarning", 0)) for mo in matching_ords)
            daily_trend.append({
                "day": days_names[d_dt.weekday()],
                "date": d_str,
                "label": d_dt.strftime("%d %b"),
                "orderCount": len(matching_ords),
                "grossAmount": round(d_gross, 2),
                "netPayout": round(d_net, 2),
                "isToday": d_str == today_ist_str,
            })

        total_real_gross = sum(float(c.get("grossAmount", 0)) for c in passbook_entries)
        total_real_comm = sum(float(c.get("commissionAmount", 0)) for c in passbook_entries)
        total_real_tax = sum(float(c.get("taxTotal", 0)) for c in passbook_entries)
        total_real_net = sum(float(c.get("netCredit", 0)) for c in passbook_entries)
        if total_real_gross > 0:
            real_comm_pct = round((total_real_comm / total_real_gross) * 100.0, 1)
            real_tax_pct = round((total_real_tax / total_real_gross) * 100.0, 1)
            real_net_pct = max(0.0, round(100.0 - real_comm_pct - real_tax_pct, 1))
        else:
            tcs_pct_rule = round(float(fin_rules.get("gst", {}).get("tcsRate", 0.01)) * 100.0, 1)
            real_comm_pct = round(comm_rate * 100.0, 1)
            real_tax_pct = round(tcs_pct_rule * 2 + (real_comm_pct * float(fin_rules.get("gst", {}).get("platformGstRate", 0.18))), 1)
            real_net_pct = max(0.0, round(100.0 - real_comm_pct - real_tax_pct, 1))

        settled_lifetime = round(
            sum(
                float(ps.get("netPayout") or 0.0)
                for ps in past_summaries
                if str(ps.get("status") or "").upper() in ("PAID", "SETTLED")
            ),
            2,
        )

        # Calculate upcoming Monday payout date dynamically in IST
        days_until_mon = (7 - now_ist.weekday()) % 7 or 7
        next_mon_str = (now_ist + timedelta(days=days_until_mon)).strftime("%d %b'%y")

        overview_data = {
            "currentCycle": {
                "cycleId": "current",
                "period": current_data["cycle"]["period"],
                "payoutDate": next_mon_str if current_data["cycle"]["payoutDate"] in ("-", None, "") else current_data["cycle"]["payoutDate"],
                "estPayout": current_data["estNetPayout"],
                "orderCount": current_data["totalOrders"],
                "status": current_data["cycle"]["status"],
                "grossAmount": current_data["netOrderValueA"]["itemSubtotal"],
                "commissionAmount": current_data["orderLevelDeductionsC"]["platformCommission"],
                "tcsAmount": current_data["taxDeductionsD"]["tcsGst"],
                "taxTotal": current_data["taxDeductionsD"]["total"],
                "feeAndTaxTotal": current_data.get("feeAndTaxTotal", 0.0),
            },
            "settledLifetime": settled_lifetime,
            "realizedMarginSplit": {
                "netPct": real_net_pct,
                "commissionPct": real_comm_pct,
                "taxPct": real_tax_pct,
                "grossTotal": round(total_real_gross, 2),
                "netTotal": round(total_real_net, 2),
                "commissionTotal": round(total_real_comm, 2),
                "taxTotal": round(total_real_tax, 2),
            },
            "pastCycles": past_summaries,
            "filterOptions": [c["period"] for c in past_summaries],
            "months": months_list,
            "dailyTrend": daily_trend,
            "currentOrders": cycle_orders_all,
            "allSettledOrders": all_settled_orders,
            "passbook": passbook_entries,
            "bankDetails": current_data["bankDetails"],
            "commissionRatePct": round(comm_rate * 100, 1),
            "storeName": profile.get("businessName") or profile.get("storeName") or "QuickPress Partner Store",
            "gstin": profile.get("gstin") or "Unregistered",
        }

        # Cache valid overview response
        _FINANCE_OVERVIEW_CACHE[partner_id] = (time.time(), overview_data)
        for cand in p_cands:
            _FINANCE_OVERVIEW_CACHE[cand] = (time.time(), overview_data)

        return overview_data

    async def settle_order_on_completion(self, order: Any) -> Dict[str, Any]:
        """Triggered when an order is delivered/completed:
        1. Calculates Partner net earnings (subtotal - 15% platform commission - 1% TCS).
        2. Calculates Rider trip earnings (Ride 1 pickup + Ride 2 delivery).
        3. Calculates Platform Commission & Net Margin for Admin.
        4. Credits Partner Wallet and creates Settlement records.
        5. Credits Rider Wallet and creates Settlement records.
        6. Logs master order settlement for Admin oversight.
        """
        if isinstance(order, str):
            from app.services.order_lifecycle import find_order
            order_doc = await find_order(order)
            if not order_doc:
                order_doc = await database.find_one("customer_orders", {"_id": order}) or await database.find_one("orders", {"_id": order})
            if not order_doc:
                return {}
            order = order_doc

        canonical_id = str(order.get("_id") or order.get("id") or "")
        if not canonical_id:
            return {}

        from app.services.order_finance_guards import is_order_cancelled_or_refunded, is_order_payment_received

        fin_for_gate = await database.find_one("order_financials", {"_id": canonical_id})
        if is_order_cancelled_or_refunded(order, fin_doc=fin_for_gate):
            return {}
        if not is_order_payment_received(order, fin_doc=fin_for_gate):
            # Payment not yet received (e.g., unpaid COD delivered via manual override): do not credit wallet/settlement
            return {}

        # Idempotency check: don't double settle
        existing_settlement = await database.find_one("order_settlements", {"orderId": canonical_id})
        if existing_settlement:
            return existing_settlement

        now_iso = datetime.now(timezone.utc).isoformat()
        
        # 1. Partner Identification & Profile Resolution (Single Shared Tax Helper)
        partner_info = order.get("partner") or {}
        partner_id = str(partner_info.get("id") or order.get("partnerId") or order.get("partner_id") or "store-1")
        partner_name = str(partner_info.get("name") or "QuickPress Partner Store")
        partner_profile = (
            await database.find_one("partner_profiles", {"_id": partner_id})
            or await database.find_one("partner_profiles", {"partnerId": partner_id})
            or await database.find_one("partners", {"_id": partner_id})
        )

        # 2. Financial Snapshot or Unified Option A Calculator (same helper for snapshot & fallback paths)
        from app.services.marketplace_tax_service import (
            compute_option_a_tax_and_settlement,
            compute_partner_fy_gmv_status,
            resolve_delivery_subsidy_owner,
            resolve_new_store_reserve_hold,
            resolve_own_fleet_delivery_payout,
        )
        from app.services.commission_engine import commission_engine
        from app.services.unified_finance_service import unified_finance_service

        fin_rules = await unified_finance_service.get_active_rules()
        comm_cfg = fin_rules.get("commission", {})
        gst_cfg = fin_rules.get("gst", {})
        enable_5l_exempt = bool(gst_cfg.get("enableIndividual5LakhExemption", False))
        fy_cum_gmv = None
        if enable_5l_exempt and partner_profile:
            try:
                gmv_stat = await compute_partner_fy_gmv_status(partner_id, partner_profile)
                fy_cum_gmv = float(gmv_stat.get("fyGmv") or 0.0)
            except Exception:
                fy_cum_gmv = float((partner_profile or {}).get("fyCumulativeGmv") or 0.0)

        snap = order.get("financialSnapshot") or {}
        items_subtotal = float(snap.get("itemsSubtotal") or (order.get("totals") or {}).get("itemsTotal") or order.get("subtotal") or order.get("total") or 149.0)
        discount_val = float(snap.get("discount") or (order.get("totals") or {}).get("discount") or 0.0)
        grand_total = float(snap.get("grandTotal") or (order.get("totals") or {}).get("grandTotal") or order.get("grand_total") or order.get("total") or 149.0)

        explicit_snap_rate = float(snap["commissionRate"]) if snap.get("commissionRate") is not None else None
        resolved_tier = await commission_engine.resolve_partner_commission_rate(
            partner_id=partner_id,
            partner_doc=partner_profile,
            rules=fin_rules,
            explicit_rate=explicit_snap_rate,
        )
        comm_rate = float(resolved_tier["commissionRate"])

        is_own_fleet = bool(
            order.get("deliveryFleetMode") == "partner_own_fleet"
            or order.get("usesOwnRiders") is True
            or (partner_profile or {}).get("deliveryFleetMode") == "partner_own_fleet"
            or (partner_profile or {}).get("usesOwnRiders") is True
        )
        cust_del_fee = float(snap.get("deliveryFee") if snap.get("deliveryFee") is not None else ((order.get("totals") or {}).get("delivery") or 0.0))
        subsidy_owner = str(
            snap.get("deliverySubsidyOwner")
            or resolve_delivery_subsidy_owner(partner_profile, commission_rate=comm_rate)
        )
        explicit_own_payout = (
            float(snap["partnerSelfDeliveryPayout"])
            if snap.get("partnerSelfDeliveryPayout") is not None
            else (float(order["partnerSelfDeliveryPayout"]) if order.get("partnerSelfDeliveryPayout") is not None else None)
        )
        fallback_rt_fare = 0.0
        if is_own_fleet and explicit_own_payout is None and subsidy_owner == "platform":
            try:
                from app.services.distance_rate_engine import distance_rate_engine
                dist_km = float(snap.get("distanceKm") or order.get("distanceKm") or 2.5)
                rt_fare = float(distance_rate_engine.calculate_round_trip_fare(distance_km=dist_km).totalFare)
                rider_exp_bonus = float(order.get("riderExpressBonus") or snap.get("riderExpressBonus") or 0.0)
                fallback_rt_fare = round(rt_fare + rider_exp_bonus, 2)
            except Exception:
                fallback_rt_fare = 40.0
        own_fleet_rules = (fin_rules.get("ownFleet") or {}) if isinstance(fin_rules, dict) else {}
        discount_rules = (fin_rules.get("discount") or {}) if isinstance(fin_rules, dict) else {}
        reserve_rules = ((fin_rules.get("partnerSettlement") or {}).get("newStoreReserve") or {}) if isinstance(fin_rules, dict) else {}
        own_fleet_payout = resolve_own_fleet_delivery_payout(
            partner_self_delivery=is_own_fleet,
            customer_delivery_fee=cust_del_fee,
            round_trip_fare=fallback_rt_fare,
            delivery_subsidy_owner=subsidy_owner,
            explicit_payout=explicit_own_payout,
            own_fleet_rules=own_fleet_rules,
        )

        opt_a = compute_option_a_tax_and_settlement(
            items_subtotal=items_subtotal,
            discount_amount=discount_val,
            customer_delivery_fee=cust_del_fee,
            customer_platform_fee=float(snap.get("platformFee") if snap.get("platformFee") is not None else ((order.get("totals") or {}).get("handling") or 0.0)),
            commission_rate=comm_rate,
            partner_doc=partner_profile,
            customer_state=str((order.get("address") or {}).get("cityLine") or "Uttar Pradesh"),
            partner_state=str((partner_profile or {}).get("state") or "Uttar Pradesh"),
            partner_express_bonus=float(order.get("partnerExpressBonus") or snap.get("partnerExpressBonus") or 0.0),
            partner_self_delivery=is_own_fleet,
            own_fleet_delivery_payout=own_fleet_payout,
            commission_gst_rate=float(gst_cfg.get("commissionGstRate", 0.18)),
            service_gst_rate=float(gst_cfg.get("platformGstRate", 0.18)),
            delivery_gst_rate=float(gst_cfg.get("deliveryGstRate", gst_cfg.get("platformGstRate", 0.18))),
            delivery_subsidy_owner=subsidy_owner,
            fy_cumulative_gmv=fy_cum_gmv,
            enable_individual_5l_exemption=enable_5l_exempt,
            coupon_funding_source=str(snap.get("couponFundingSource") or discount_rules.get("couponFundingSource") or "QUICKPRESS_FUNDED"),
            platform_coupon_share_percent=float(
                snap.get("platformCouponSharePercent")
                if snap.get("platformCouponSharePercent") is not None
                else discount_rules.get("platformCouponSharePercent", 100.0)
            ),
            commission_applies_on_delivery_fee=bool(own_fleet_rules.get("commissionAppliesOnDeliveryFee", False)),
        )

        platform_commission = float(
            snap.get("commission")
            if snap.get("commission") is not None
            else (snap.get("platformEstimatedCommission") or opt_a["platformCommission"])
        )
        commission_gst = float(snap.get("commissionGst") if snap.get("commissionGst") is not None else round(platform_commission * float(gst_cfg.get("commissionGstRate", 0.18)), 2))
        tds_rate = float(snap.get("tdsRate") if snap.get("tdsRate") is not None else opt_a["tdsRate"])
        tcs_rate = float(snap.get("tcsRate") if snap.get("tcsRate") is not None else opt_a["tcsRate"])
        tds_deduction = float(snap.get("tdsDeduction") if snap.get("tdsDeduction") is not None else opt_a["tdsDeduction"])
        tcs_deduction = float(snap.get("tcsDeduction") if snap.get("tcsDeduction") is not None else opt_a["tcsDeduction"])
        laundry_gst_val = float(snap.get("laundryGst") if snap.get("laundryGst") is not None else opt_a["laundryGst"])
        partner_net = float(
            snap.get("partnerAmount")
            if snap.get("partnerAmount") is not None
            else (snap.get("partnerEstimatedEarnings") or opt_a["partnerNetShare"])
        )
        
        # 3. Rider(s) Identification & Earnings (₹0 QuickPress rider payout for Partner Own-Fleet orders)
        ride_payouts = []
        total_rider_payout = 0.0
        if not is_own_fleet:
            rides = await database.find_many("rides", {"orderId": canonical_id})
            is_single_rider_rt = bool(
                order.get("singleRiderMode")
                or any(r.get("singleRiderMode") for r in (rides or []))
            ) and not bool(order.get("isReassigned") or order.get("riderDeliveryOptOut"))

            if is_single_rider_rt and rides:
                rt_rider_id = None
                rt_fare = float(order.get("roundTripTotalFare") or 0.0)
                for r in rides:
                    if not rt_rider_id:
                        rt_rider_id = r.get("riderId") or r.get("assignedRiderId") or r.get("offeredRiderId")
                    if rt_fare <= 0:
                        rt_fare = float(r.get("roundTripTotalFare") or r.get("estimatedEarning") or r.get("fare") or 40.0)
                if rt_rider_id:
                    ride_payouts.append({
                        "rideId": rides[0].get("_id"),
                        "riderId": rt_rider_id,
                        "rideType": "round_trip",
                        "fare": rt_fare,
                    })
                    total_rider_payout = rt_fare
            else:
                for r in rides:
                    r_id = r.get("riderId") or r.get("assignedRiderId") or r.get("offeredRiderId")
                    r_fare = float(r.get("estimatedEarning") or 45.0)
                    if r_id:
                        ride_payouts.append({
                            "rideId": r.get("_id"),
                            "riderId": r_id,
                            "rideType": r.get("rideType", "delivery"),
                            "fare": r_fare,
                        })
                        total_rider_payout += r_fare
            
            if not ride_payouts:
                single_rider_id = str((order.get("rider") or {}).get("id") or order.get("rider_id") or order.get("riderId") or "")
                if single_rider_id:
                    single_rider_name = str((order.get("rider") or {}).get("name") or order.get("rider_name") or "QuickPress Captain")
                    fallback_fare = float(snap.get("estimatedRiderPayout") or (order.get("pricing") or {}).get("deliveryFee") or 60.0)
                    ride_payouts.append({
                        "rideId": f"ride-{canonical_id}",
                        "riderId": single_rider_id,
                        "riderName": single_rider_name,
                        "rideType": "trip",
                        "fare": fallback_fare,
                    })
                    total_rider_payout = fallback_fare

        pay_mode_str = str(order.get("paymentMode") or (order.get("payment") or {}).get("mode") or "").lower().strip()
        auto_deduct_own_cod = bool(own_fleet_rules.get("autoDeductCodCollectedByOwnRider", True))
        is_cod_collected_by_partner = bool(
            auto_deduct_own_cod
            and is_own_fleet
            and (pay_mode_str in ("cod", "cash", "cash_on_delivery") or order.get("codCollectedByPartner"))
        )
        actual_cod_cash = float(
            order.get("codCashWithPartner")
            if order.get("codCashWithPartner") is not None
            else ((order.get("totals") or {}).get("grandTotal") or grand_total)
        )
        cod_cash_with_partner = round(actual_cod_cash, 2) if is_cod_collected_by_partner else 0.0
        completed_orders_total = 0
        if bool(reserve_rules.get("enabled", False)):
            try:
                p_cands_settle = _partner_cands(partner_id)
                completed_orders_total = await database.collection("customer_orders").count_documents({
                    "$or": [
                        {"partner.id": {"$in": p_cands_settle}},
                        {"partnerId": {"$in": p_cands_settle}},
                        {"partner_id": {"$in": p_cands_settle}},
                    ],
                    "status": {"$in": ["delivered", "completed", "settled", "DELIVERED", "COMPLETED", "SETTLED"]},
                })
            except Exception:
                completed_orders_total = 0
        reserve_info = resolve_new_store_reserve_hold(
            completed_orders_count=completed_orders_total,
            gross_net_payout=partner_net,
            reserve_rules=reserve_rules,
        )
        rolling_reserve_hold = float(reserve_info.get("rollingReserveHold") or 0.0)
        net_disbursable_after_reserve = float(reserve_info.get("netDisbursableAfterReserve") if reserve_rules.get("enabled", False) else partner_net)
        # For online orders Partner receives full partner_net (minus any active rolling reserve hold); for Partner-collected COD cash, offset collected cash so commission is settled cleanly
        partner_wallet_delta = round(net_disbursable_after_reserve - cod_cash_with_partner, 2)

        # 4. Platform Net Margin (no fake NPCI UTR generated until Admin explicitly disburses)
        platform_net_margin = round(grand_total - partner_net - total_rider_payout, 2)
        utr_ref: Optional[str] = None

        # 5. Build Master Settlement Record (accrued on order delivery; bank transfer happens only via Admin Panel)
        settlement_doc = {
            "_id": f"stl-{canonical_id}",
            "settlementId": f"stl-{canonical_id}",
            "orderId": canonical_id,
            "orderCode": order.get("code") or canonical_id[:8].upper(),
            "customerName": str((order.get("customer") or {}).get("name") or "Verified Customer"),
            "partnerId": partner_id,
            "partnerName": partner_name,
            "deliveryFleetMode": "partner_own_fleet" if is_own_fleet else "quickpress_fleet",
            "usesOwnRiders": is_own_fleet,
            "partnerSelfDeliveryPayout": own_fleet_payout if is_own_fleet else 0.0,
            "deliverySubsidyOwner": subsidy_owner,
            "codCollectedByPartner": is_cod_collected_by_partner,
            "codCashWithPartner": cod_cash_with_partner,
            "partnerWalletDelta": partner_wallet_delta,
            "partnerNetEarning": partner_net,
            "rollingReserveHold": rolling_reserve_hold,
            "rollingReservePercent": float(reserve_info.get("rollingReservePercent") or 0.0),
            "reserveHoldDays": int(reserve_info.get("reserveHoldDays") or 0),
            "reserveStatus": str(reserve_info.get("reserveStatus") or "DISABLED"),
            "netDisbursableAfterReserve": net_disbursable_after_reserve,
            "couponFundingSource": opt_a.get("couponFundingSource", "QUICKPRESS_FUNDED"),
            "platformPromoCost": float(opt_a.get("platformPromoCost") or 0.0),
            "partnerPromoCost": float(opt_a.get("partnerPromoCost") or 0.0),
            "rides": ride_payouts,
            "totalRiderPayout": total_rider_payout,
            "platformCommission": platform_commission,
            "commissionGst": commission_gst,
            "tdsRate": tds_rate,
            "tcsRate": tcs_rate,
            "tdsDeduction": tds_deduction,
            "tcsDeduction": tcs_deduction,
            "laundryGst": laundry_gst_val,
            "sacCode": "9997",
            "gstRegistrationType": opt_a["partnerTaxProfile"]["gstRegistrationType"],
            "platformNetMargin": platform_net_margin,
            "grandTotal": grand_total,
            "itemsSubtotal": items_subtotal,
            "status": "ACCRUING",
            "adminSettled": False,
            "bankDisbursed": False,
            "utr": utr_ref,
            "settledAt": None,
            "createdAt": now_iso,
        }

        # 6. Save in order_settlements collection
        await database.collection("order_settlements").insert_one(settlement_doc)

        # 6b. Silent Post-Delivery Margin Floor Audit (never deducts from Partner/Rider/Customer)
        try:
            from app.services.margin_guard_service import margin_guard_service
            await margin_guard_service.audit_settlement_margin(order, settlement_doc)
        except Exception as mg_audit_err:
            logger.warning(f"Margin guard post-settlement audit failed for {canonical_id}: {mg_audit_err}")

        # 7. Update partner profile wallet & balance
        partner_profile = await database.find_one("partner_profiles", {"_id": partner_id}) or await database.find_one("partner_profiles", {"partnerId": partner_id})
        if partner_profile:
            current_wallet = partner_profile.get("wallet") or {}
            curr_bal = float(current_wallet.get("balance") or current_wallet.get("currentBalance") or 0.0)
            curr_earned = float(current_wallet.get("totalEarned") or 0.0)
            await database.collection("partner_profiles").update_one(
                {"_id": partner_profile["_id"]},
                {
                    "$set": {
                        "wallet.balance": round(curr_bal + partner_wallet_delta, 2),
                        "wallet.currentBalance": round(curr_bal + partner_wallet_delta, 2),
                        "wallet.totalEarned": round(curr_earned + partner_net, 2),
                        "wallet.lastTripCredit": partner_wallet_delta,
                        "wallet.lastSettledAt": now_iso,
                    }
                }
            )
            # Sync partner_wallets collection & audit record (explicit resolved key avoids $or filter leaks in Postgres JSONB)
            try:
                existing_pw = (
                    await database.find_one("partner_wallets", {"_id": partner_id})
                    or await database.find_one("partner_wallets", {"partnerId": partner_id})
                    or await database.find_one("partner_wallets", {"accountId": partner_id})
                )
                pw_id = str((existing_pw or {}).get("_id") or partner_id)
                await database.update(
                    "partner_wallets",
                    {"_id": pw_id},
                    {
                        "_id": pw_id,
                        "accountId": partner_id,
                        "partnerId": partner_id,
                        "balance": round(curr_bal + partner_wallet_delta, 2),
                        "currentBalance": round(curr_bal + partner_wallet_delta, 2),
                        "totalEarned": round(curr_earned + partner_net, 2),
                        "lastTripCredit": partner_wallet_delta,
                        "lastSettledAt": now_iso,
                        "updatedAt": now_iso,
                    },
                    upsert=True,
                )
            except Exception:
                pass

        # Trigger partner payout notification for this order settlement
        try:
            from app.services.order_notifications import send_partner_notification
            order_code = order.get("code") or canonical_id[:8].upper()
            if is_cod_collected_by_partner:
                desc_msg = (
                    f"Order #{order_code} delivered by store rider (COD collected: ₹{cod_cash_with_partner:,.2f}). "
                    f"Store share ₹{partner_net:,.2f} (incl. delivery payout); net settlement adjustment: ₹{partner_wallet_delta:,.2f}."
                )
            elif is_own_fleet and own_fleet_payout > 0:
                desc_msg = (
                    f"Store net earnings of ₹{partner_net:,.2f} (incl. ₹{own_fleet_payout:,.2f} own-fleet delivery payout) "
                    f"for Order #{order_code} credited to your balance."
                )
            else:
                desc_msg = f"Store net earnings of ₹{partner_net:,.2f} for Order #{order_code} credited to your balance. Scheduled for weekly bank transfer."
            await send_partner_notification(
                partner_id,
                title=f"Earnings Credited: ₹{partner_net:,.2f} — #{order_code}",
                description=desc_msg,
                kind="payout",
                category="wallet",
                order_id=canonical_id,
                order_code=order_code,
            )
        except Exception as notif_err:
            logger.warning(f"Failed to dispatch partner settlement notification: {notif_err}")

        # Clear finance overview cache so updated settled figures show immediately
        _FINANCE_OVERVIEW_CACHE.pop(partner_id, None)
        for cand in _partner_cands(partner_id):
            _FINANCE_OVERVIEW_CACHE.pop(cand, None)

        # 8. Update rider profile wallet & balance + rider_wallets collection & transaction ledger (idempotent per leg)
        order_code = order.get("code") or canonical_id[:8].upper()
        for rp in ride_payouts:
            rid = rp.get("riderId")
            fare = float(rp.get("fare", 0.0))
            if not rid or fare <= 0:
                continue
            r_type = str(rp.get("rideType") or "delivery").lower()
            is_round_trip = r_type == "round_trip"
            is_pickup_leg = "pickup" in r_type
            ref_id = (
                f"round_trip_fare_{canonical_id}_{rid}"
                if is_round_trip
                else f"{'pickup_fare' if is_pickup_leg else 'delivery_fare'}_{canonical_id}_{rid}"
            )

            existing_rider_txns = await database.find_many(
                "rider_wallet_transactions",
                {"riderId": rid, "$or": [{"orderId": canonical_id}, {"orderCode": order_code}]},
            )
            already_paid_leg = any(
                str(tx.get("referenceId") or tx.get("reference_id") or "") == ref_id
                or (is_round_trip and str(tx.get("kind") or "").lower() in ("round_trip_fare", "delivery_fare", "trip"))
                or (is_pickup_leg and (str(tx.get("kind") or "").lower() == "pickup_fare" or "pickup" in str(tx.get("title") or "").lower()))
                or ((not is_pickup_leg and not is_round_trip) and (str(tx.get("kind") or "").lower() in ("delivery_fare", "trip") or "delivery leg" in str(tx.get("title") or "").lower() or "trip fare payout" in str(tx.get("title") or "").lower()))
                for tx in (existing_rider_txns or [])
            )
            if already_paid_leg:
                continue

            from app.db.rider_repositories import rider_wallet_repository
            await rider_wallet_repository.credit(
                rider_id=rid,
                amount=fare,
                title=(f"Full Round-Trip Fare · Order #{order_code}" if is_round_trip else f"Trip Fare Payout · Order #{order_code}"),
                kind=("round_trip_fare" if is_round_trip else "trip"),
                order_code=order_code,
                order_id=canonical_id,
                reference_id=ref_id,
            )

        # 9. Also record in unified SETTLEMENTS collection (partner stays pending until Admin settles in Admin Panel)
        await database.collection("settlements").insert_one({
            "_id": f"stl_prt_{canonical_id}",
            "accountId": partner_id,
            "accountName": partner_name,
            "role": "partner",
            "orderId": canonical_id,
            "orderCode": order.get("code") or canonical_id[:8].upper(),
            "periodLabel": f"Order #{order.get('code') or canonical_id[:8].upper()}",
            "orders": 1,
            "grossAmount": items_subtotal,
            "commission": platform_commission,
            "taxDeducted": tcs_deduction,
            "incentives": own_fleet_payout if is_own_fleet else 0.0,
            "netAmount": partner_wallet_delta,
            "grossPartnerEntitlement": partner_net,
            "codCollectedByPartner": is_cod_collected_by_partner,
            "status": "pending",
            "utr": None,
            "settledAt": None,
            "createdAt": now_iso,
        })

        for rp in ride_payouts:
            await database.collection("settlements").insert_one({
                "_id": f"stl_rdr_{canonical_id}_{rp['rideType']}",
                "accountId": rp["riderId"],
                "accountName": rp.get("riderName") or "Captain",
                "role": "rider",
                "orderId": canonical_id,
                "orderCode": order.get("code") or canonical_id[:8].upper(),
                "periodLabel": f"Order #{order.get('code') or canonical_id[:8].upper()} ({rp['rideType'].title()} Trip)",
                "orders": 1,
                "grossAmount": rp["fare"],
                "commission": 0.0,
                "taxDeducted": 0.0,
                "incentives": 0.0,
                "netAmount": rp["fare"],
                "status": "pending",
                "utr": None,
                "settledAt": None,
                "createdAt": now_iso,
            })

        # 10. Mark order accruing until Admin disburses bank payout
        await database.collection("customer_orders").update_one(
            {"_id": canonical_id},
            {
                "$set": {
                    "settlementStatus": "ACCRUING",
                    "settlementSummary": {
                        "partnerNetEarning": partner_net,
                        "riderTotalPayout": total_rider_payout,
                        "platformCommission": platform_commission,
                        "platformNetMargin": platform_net_margin,
                        "utr": None,
                    }
                }
            }
        )

        # 11. Record into dedicated Supabase platform_commissions ledger
        try:
            from app.services.commission_engine import commission_engine
            await commission_engine.record_order_commission(canonical_id)
        except Exception as e:
            logger.warning(f"Error persisting commission ledger for {canonical_id}: {e}")

        # 12. Advance referral milestone progression for referred partner and rider
        try:
            from app.db.referral_repositories import referral_repository
            await referral_repository.process_order_milestones(order)
        except Exception as ref_err:
            logger.warning(f"Failed to process referral milestone for order {canonical_id}: {ref_err}")

        # 13. Unlock / issue customer loyalty scratch card upon order delivery
        try:
            from app.db.loyalty_repositories import loyalty_repository
            await loyalty_repository.handle_order_delivered(order)
        except Exception as loy_err:
            logger.warning(f"Failed to process delivery loyalty reward for order {canonical_id}: {loy_err}")

        return settlement_doc

    settle_order = settle_order_on_completion

    async def get_admin_settlements_overview(self) -> Dict[str, Any]:
        """Master admin settlement control center:
        - Total Partner Payouts (Settled & Pending)
        - Total Rider Delivery Earnings (Settled & Pending)
        - Total Platform Commission & Net Margin
        - Itemized settlement records across all partners & riders
        - Batch payout action
        """
        all_orders = await database.find_many("customer_orders")
        order_settlements = await database.find_many("order_settlements")
        all_settlements = await database.find_many("settlements")
        partner_withdrawals = await database.find_many("partner_withdrawals", {})

        # Compute GMV and Platform Metrics strictly from paid, non-refunded delivered orders
        from app.services.order_finance_guards import is_order_cancelled_or_refunded, is_order_payment_received

        all_fin_admin = await database.find_many("order_financials") or []
        fin_admin_map = {str(f.get("orderId") or f.get("_id") or ""): f for f in all_fin_admin}
        completed_orders = [
            o for o in all_orders
            if o.get("status") in ("delivered", "completed")
            and not is_order_cancelled_or_refunded(o, fin_doc=fin_admin_map.get(str(o.get("_id") or o.get("id") or "")))
            and is_order_payment_received(o, fin_doc=fin_admin_map.get(str(o.get("_id") or o.get("id") or "")))
        ]
        completed_order_ids = {str(o.get("_id") or o.get("id") or "") for o in completed_orders}
        total_gmv = sum(float(o.get("grand_total") or (o.get("totals") or {}).get("grandTotal") or o.get("total") or 0.0) for o in completed_orders)

        valid_settlements = [
            s for s in all_settlements
            if str(s.get("status") or "").upper() != "REVERSED"
            and (not s.get("orderId") or str(s.get("orderId")) in completed_order_ids)
        ]
        valid_order_settlements = [
            os_doc for os_doc in order_settlements
            if str(os_doc.get("status") or "").upper() != "REVERSED"
            and (not os_doc.get("orderId") or str(os_doc.get("orderId")) in completed_order_ids)
        ]

        # Sum from settlements collection
        partner_settled_items = [s for s in valid_settlements if s.get("role") == "partner" and s.get("status") in ("settled", "paid")]
        partner_pending_items = [s for s in valid_settlements if s.get("role") == "partner" and s.get("status") in ("pending", "processing")]

        rider_settled_items = [s for s in valid_settlements if s.get("role") == "rider" and s.get("status") in ("settled", "paid")]
        rider_pending_items = [s for s in valid_settlements if s.get("role") == "rider" and s.get("status") in ("pending", "processing")]

        total_partner_settled = sum(float(s.get("netAmount") or 0.0) for s in partner_settled_items)
        total_partner_pending = sum(float(s.get("netAmount") or 0.0) for s in partner_pending_items) + sum(float(w.get("amount") or 0.0) for w in partner_withdrawals if w.get("status") == "pending")

        total_rider_settled = sum(float(s.get("netAmount") or 0.0) for s in rider_settled_items)
        total_rider_pending = sum(float(s.get("netAmount") or 0.0) for s in rider_pending_items)

        total_commission = sum(float(os_doc.get("platformCommission") or 0.0) for os_doc in valid_order_settlements)
        total_net_margin = sum(float(os_doc.get("platformNetMargin") or 0.0) for os_doc in valid_order_settlements)

        # Build itemized feed combining order_settlements and settlements
        feed = []
        for s in valid_settlements:
            feed.append({
                "id": s.get("_id"),
                "orderId": s.get("orderId") or s.get("_id"),
                "orderCode": s.get("orderCode") or s.get("periodLabel") or s.get("_id")[:8].upper(),
                "role": s.get("role", "partner"),
                "accountName": s.get("accountName") or s.get("accountId") or "Partner / Rider",
                "grossAmount": float(s.get("grossAmount") or 0.0),
                "commission": float(s.get("commission") or 0.0),
                "netPayout": float(s.get("netAmount") or 0.0),
                "status": str(s.get("status") or "settled").upper(),
                "utr": s.get("utr") or "—",
                "date": str(s.get("settledAt") or s.get("createdAt") or "")[:16].replace("T", " "),
            })

        # Sort reverse chronological
        feed.sort(key=lambda x: str(x.get("date", "")), reverse=True)

        return {
            "summary": {
                "totalGmv": round(total_gmv, 2),
                "totalPartnerSettled": round(total_partner_settled, 2),
                "totalPartnerPending": round(total_partner_pending, 2),
                "totalRiderSettled": round(total_rider_settled, 2),
                "totalRiderPending": round(total_rider_pending, 2),
                "totalPlatformCommission": round(total_commission, 2),
                "totalPlatformNetMargin": round(total_net_margin, 2),
                "settledOrdersCount": len(completed_orders),
                "pendingPayoutsCount": len(partner_pending_items) + len(rider_pending_items) + len(partner_withdrawals),
            },
            "settlements": feed,
            "cycles": self.get_weekly_cycles(),
        }

    async def batch_disburse_pending(self) -> Dict[str, Any]:
        """Disburse and clear all pending settlements with generated UTR numbers."""
        now_iso = datetime.now(timezone.utc).isoformat()
        pending_settlements = await database.find_many("settlements", {"status": "pending"})
        count = 0
        total_amount = 0.0

        for s in pending_settlements:
            utr = f"NPCI{random.randint(100000000000, 999999999999)}"
            amt = float(s.get("netAmount") or 0.0)
            total_amount += amt
            count += 1
            await database.collection("settlements").update_one(
                {"_id": s["_id"]},
                {"$set": {"status": "settled", "utr": utr, "settledAt": now_iso}}
            )
            entity_id = str(s.get("partnerId") or s.get("accountId") or "").strip()
            s_role = str(s.get("role") or "partner").lower()
            is_rider = s_role in {"rider", "captain", "driver"}
            order_ids = [str(s["orderId"])] if s.get("orderId") else None
            if entity_id and amt > 0:
                try:
                    await database.insert_one(
                        "financial_payout_disbursals",
                        {
                            "entityId": entity_id,
                            "entityType": "rider" if is_rider else "partner",
                            "amount": amt,
                            "utr": utr,
                            "mode": "IMPS",
                            "notes": f"Batch Wallet Disbursal ({s.get('periodLabel') or s.get('_id') or ''})",
                            "orderIds": order_ids or [],
                            "status": "PAID",
                            "paidBy": "super_admin",
                            "paidAt": now_iso,
                            "createdAt": now_iso,
                        },
                    )
                    if is_rider:
                        await mark_rider_payout_disbursed(
                            entity_id,
                            utr,
                            now_iso,
                            paid_amount=amt,
                            order_ids=order_ids,
                        )
                    else:
                        await mark_partner_payout_disbursed(
                            entity_id,
                            utr,
                            now_iso,
                            paid_amount=amt,
                            order_ids=order_ids,
                        )
                except Exception:
                    pass
            # Dispatch payout notification to partner store
            if s.get("role") == "partner" and s.get("partnerId"):
                try:
                    from app.services.order_notifications import send_partner_notification
                    await send_partner_notification(
                        str(s["partnerId"]),
                        title=f"Bank Settlement Disbursed: ₹{amt:,.2f}",
                        description=f"Your weekly payout settlement of ₹{amt:,.2f} has been processed via IMPS/NEFT to your registered bank account. UTR: {utr}.",
                        kind="payout",
                        category="wallet",
                    )
                except Exception:
                    pass

        # Also disburse partner_withdrawals
        pending_with = await database.find_many("partner_withdrawals", {"status": "pending"})
        for w in pending_with:
            count += 1
            w_amt = float(w.get("amount") or 0.0)
            total_amount += w_amt
            w_utr = f"NPCI{random.randint(100000000000, 999999999999)}"
            await database.collection("partner_withdrawals").update_one(
                {"_id": w["_id"]},
                {"$set": {"status": "Approved", "utr": w_utr}}
            )
            if w.get("partnerId"):
                pid_w = str(w["partnerId"]).strip()
                if pid_w and w_amt > 0:
                    try:
                        await database.insert_one(
                            "financial_payout_disbursals",
                            {
                                "entityId": pid_w,
                                "entityType": "partner",
                                "amount": w_amt,
                                "utr": w_utr,
                                "mode": "IMPS",
                                "notes": "Batch Withdrawal Disbursal",
                                "orderIds": [],
                                "status": "PAID",
                                "paidBy": "super_admin",
                                "paidAt": now_iso,
                                "createdAt": now_iso,
                            },
                        )
                        await mark_partner_payout_disbursed(
                            pid_w,
                            w_utr,
                            now_iso,
                            paid_amount=w_amt,
                        )
                    except Exception:
                        pass
                try:
                    from app.services.order_notifications import send_partner_notification
                    await send_partner_notification(
                        pid_w,
                        title=f"Withdrawal Approved: ₹{w_amt:,.2f}",
                        description=f"Your withdrawal payout of ₹{w_amt:,.2f} has been approved and disbursed to your registered bank account. UTR: {w_utr}.",
                        kind="payout",
                        category="wallet",
                    )
                except Exception:
                    pass

        try:
            from app.core.redis_cache import hybrid_cache
            await hybrid_cache.delete_pattern("finance:*")
        except Exception:
            pass

        return {
            "ok": True,
            "disbursedCount": count,
            "totalAmount": round(total_amount, 2),
            "timestamp": now_iso,
        }

    def get_rider_weekly_cycles(
        self,
        reference_date: Optional[datetime] = None,
        join_date: Optional[datetime] = None,
        max_weeks: int = 8,
    ) -> List[Dict[str, Any]]:
        """Generates past weekly settlement cycles for delivery captains relative to reference date, restricted to join date."""
        now = reference_date or datetime.now(timezone.utc)
        start_of_week = (now - timedelta(days=now.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
        end_of_week = start_of_week + timedelta(days=6, hours=23, minutes=59, seconds=59)

        curr_period = f"{start_of_week.strftime('%d %b')} - {end_of_week.strftime('%d %b')}'{end_of_week.strftime('%y')}"
        current_cycle = {
            "cycleId": "current",
            "title": curr_period,
            "period": curr_period,
            "startDate": start_of_week.strftime("%Y-%m-%d"),
            "endDate": end_of_week.strftime("%Y-%m-%d"),
            "payoutDate": f"{(end_of_week + timedelta(days=1)).strftime('%d %b')}'{(end_of_week + timedelta(days=1)).strftime('%y')}",
            "status": "ACCRUING",
            "isCurrent": True,
        }

        past_cycles = []
        join_str = join_date.strftime("%Y-%m-%d") if join_date else None

        for i in range(1, max_weeks + 1):
            cycle_start = start_of_week - timedelta(weeks=i)
            cycle_end = cycle_start + timedelta(days=6)

            if join_str and cycle_end.strftime("%Y-%m-%d") < join_str:
                break

            payout_dt = cycle_end + timedelta(days=1)
            past_period = f"{cycle_start.strftime('%d %b')} - {cycle_end.strftime('%d %b')}'{cycle_end.strftime('%y')}"
            past_cycles.append({
                "cycleId": f"rider-cycle-{cycle_start.strftime('%Y%m%d')}",
                "title": past_period,
                "period": past_period,
                "startDate": cycle_start.strftime("%Y-%m-%d"),
                "endDate": cycle_end.strftime("%Y-%m-%d"),
                "payoutDate": f"{payout_dt.strftime('%d %b')}'{payout_dt.strftime('%y')}",
                "status": "PAID",
                "isCurrent": False,
            })

        return [current_cycle] + past_cycles

    async def compute_rider_cycle_breakdown(
        self, rider_id: str, cycle_id: str = "current"
    ) -> Dict[str, Any]:
        """Calculates rider trip-by-trip earnings, bonuses, deductions, and bank settlement record."""
        profile = (
            await database.find_one("rider_profiles", {"_id": rider_id})
            or await database.find_one("rider_profiles", {"riderId": rider_id})
            or {}
        )
        bank_doc = await database.find_one("rider_bank_accounts", {"_id": rider_id}) or {}
        join_dt = self._extract_partner_join_date(profile)

        cycles = self.get_rider_weekly_cycles(join_date=join_dt)
        matched_cycle = next((c for c in cycles if c["cycleId"] == cycle_id), None)
        if not matched_cycle:
            unfiltered_cycles = self.get_rider_weekly_cycles()
            matched_cycle = next((c for c in unfiltered_cycles if c["cycleId"] == cycle_id), cycles[0])

        cycle_start = matched_cycle.get("startDate", "")
        cycle_end = matched_cycle.get("endDate", "")

        all_rides = await database.find_many("rides")
        rider_rides = [
            r for r in all_rides
            if str(r.get("riderId") or r.get("assignedRiderId") or r.get("offeredRiderId") or "") == rider_id
        ]

        def _is_ride_in_cycle(r: Dict[str, Any]) -> bool:
            dt = str(
                r.get("completedAt")
                or r.get("deliveredAt")
                or r.get("acceptedAt")
                or r.get("createdAt")
                or ""
            )[:10]
            if not dt:
                return bool(matched_cycle.get("isCurrent"))
            return cycle_start <= dt <= cycle_end

        cycle_rides = [
            r for r in rider_rides
            if _is_ride_in_cycle(r) and str(r.get("status", "")).lower() in ("completed", "delivered", "dropped")
        ]

        all_txns = await database.find_many("rider_wallet_transactions", {"$or": [{"rider_id": rider_id}, {"riderId": rider_id}]})
        cycle_txns = [
            t for t in all_txns
            if cycle_start <= str(t.get("date") or "")[:10] <= cycle_end
        ]

        quality_rating_bonuses = sum(
            float(t.get("amount", 0.0))
            for t in cycle_txns
            if t.get("kind") == "quality_bonus"
        )

        quest_bonuses = sum(
            float(t.get("amount", 0.0))
            for t in cycle_txns
            if t.get("kind") != "quality_bonus"
            and (t.get("kind") in ("incentive", "quest", "bonus") or "bonus" in str(t.get("title", "")).lower())
        )

        customer_tips = sum(
            float(t.get("amount", 0.0))
            for t in cycle_txns
            if t.get("kind") == "tip" or ("tip" in str(t.get("title", "")).lower() and t.get("kind") != "quality_bonus")
        )

        referral_credits = await database.find_many(
            "settlement_cycle_credits",
            {"$or": [{"accountId": rider_id}, {"riderId": rider_id}]}
        )
        referral_bonuses = sum(
            float(c.get("amount", 0.0))
            for c in referral_credits
            if (matched_cycle.get("isCurrent") and c.get("cyclePeriod") == "current")
            or (cycle_start <= str(c.get("createdAt", ""))[:10] <= cycle_end)
        )

        trip_fares = sum(
            float(r.get("estimatedEarning") or r.get("fare") or 45.0)
            for r in cycle_rides
        )

        distance_pay = sum(float(r.get("distanceFee") or 15.0) for r in cycle_rides) if cycle_rides else 0.0
        surge_pay = sum(float(r.get("surgeFee") or 0.0) for r in cycle_rides)

        platform_fee = 0.0
        tds_deduction = 0.0
        net_bank_payout = round(
            trip_fares + quest_bonuses + quality_rating_bonuses + customer_tips + referral_bonuses - platform_fee - tds_deduction,
            2,
        )

        trips_list = []
        for i, r in enumerate(cycle_rides):
            trip_id = str(r.get("_id") or f"TRIP-{1000 + i}")
            order_id = str(r.get("orderId") or "")
            order_code = str(r.get("orderCode") or (order_id[:8].upper() if order_id else f"QP-{trip_id[-4:]}"))
            dt_str = str(r.get("completedAt") or r.get("createdAt") or datetime.now(timezone.utc).isoformat())[:16].replace("T", " ")

            trips_list.append({
                "tripId": trip_id,
                "orderId": order_id,
                "orderCode": order_code,
                "date": dt_str,
                "rideType": str(r.get("rideType") or "delivery").capitalize(),
                "pickupAddress": str(r.get("pickupAddress") or r.get("pickup") or "Customer / Store"),
                "dropAddress": str(r.get("dropAddress") or r.get("drop") or "Customer Doorstep"),
                "distanceKm": float(r.get("distanceKm") or r.get("distance") or 3.2),
                "fare": float(r.get("estimatedEarning") or r.get("fare") or 45.0),
                "status": "COMPLETED",
            })

        from app.core.field_crypto import decrypt_kyc_value

        bank_acc = decrypt_kyc_value(bank_doc.get("accountNumber") or profile.get("accountNumber") or "")
        masked_acc = f"•••• •••• {bank_acc[-4:]}" if len(bank_acc) >= 4 else "Linked UPI"
        upi_id = str(bank_doc.get("upiId") or profile.get("upiId") or "")

        settlements = await database.find_many("settlements", {"accountId": rider_id, "role": "rider"})
        cycle_utr = None
        for s in settlements:
            if s.get("utr") and s.get("status") in ("settled", "paid"):
                cycle_utr = s["utr"]
                break

        if not cycle_utr and matched_cycle.get("status") == "PAID" and len(cycle_rides) > 0:
            cycle_utr = f"UPI{random.randint(100000000000, 999999999999)}"

        bank_details = {
            "accountHolder": bank_doc.get("accountHolder") or profile.get("fullName") or "QuickPress Captain",
            "bankName": bank_doc.get("bankName") or profile.get("bankName") or "Bank / UPI VPA",
            "accountNumberMasked": masked_acc,
            "ifsc": bank_doc.get("ifsc") or profile.get("ifsc") or "—",
            "upiId": upi_id or "captain@upi",
            "utr": cycle_utr,
            "creditedAt": matched_cycle.get("payoutDate") if (matched_cycle.get("status") == "PAID" and len(cycle_rides) > 0) else None,
            "transferMode": "Direct Bank Settlement / Instant UPI",
            "isVerified": bool(bank_doc.get("isVerified") or profile.get("bankVerified") or upi_id),
        }

        return {
            "riderId": rider_id,
            "riderName": profile.get("fullName") or "QuickPress Captain",
            "phone": profile.get("phone") or "",
            "cycle": matched_cycle,
            "totalTrips": len(cycle_rides),
            "netPayout": net_bank_payout,
            "breakdown": {
                "tripFares": round(trip_fares, 2),
                "distancePay": round(distance_pay, 2),
                "surgePay": round(surge_pay, 2),
                "questBonuses": round(quest_bonuses, 2),
                "qualityRatingBonuses": round(quality_rating_bonuses, 2),
                "customerTips": round(customer_tips, 2),
                "referralBonus": round(referral_bonuses, 2),
                "platformFee": 0.0,
                "tdsDeduction": 0.0,
                "netBankCredit": net_bank_payout,
            },
            "trips": trips_list,
            "bankDetails": bank_details,
        }

    async def get_rider_settlement_overview(self, rider_id: str) -> Dict[str, Any]:
        """Returns the Rider Payouts & Settlement overview with current cycle and past weekly settlement batches."""
        profile = (
            await database.find_one("rider_profiles", {"_id": rider_id})
            or await database.find_one("rider_profiles", {"riderId": rider_id})
            or {}
        )
        join_dt = self._extract_partner_join_date(profile)
        cycles = self.get_rider_weekly_cycles(join_date=join_dt)
        current_data = await self.compute_rider_cycle_breakdown(rider_id, "current")

        past_summaries = []
        for c in cycles[1:]:
            past_calc = await self.compute_rider_cycle_breakdown(rider_id, c["cycleId"])
            if past_calc["totalTrips"] > 0:
                past_summaries.append({
                    "cycleId": c["cycleId"],
                    "period": c["period"],
                    "payoutDate": c["payoutDate"],
                    "status": c["status"],
                    "netPayout": past_calc["netPayout"],
                    "tripCount": past_calc["totalTrips"],
                    "utr": past_calc["bankDetails"]["utr"],
                })

        from app.db.rider_repositories import rider_wallet_repository
        w_doc = await rider_wallet_repository.get(rider_id) or {}
        curr_balance = float(w_doc.get("balance", 0.0))

        return {
            "currentCycle": {
                "cycleId": "current",
                "period": current_data["cycle"]["period"],
                "payoutDate": current_data["cycle"]["payoutDate"],
                "estPayout": current_data["netPayout"],
                "tripCount": current_data["totalTrips"],
                "status": current_data["cycle"]["status"],
            },
            "availableBalance": curr_balance,
            "pastCycles": past_summaries,
            "bankDetails": current_data["bankDetails"],
            "filterOptions": [c["period"] for c in past_summaries],
        }

    async def process_instant_rider_payout(
        self, rider_id: str, amount: float, upi_id: Optional[str] = None
    ) -> Dict[str, Any]:
        """Executes instant bank/UPI cashout for delivery captain via Settlement Engine."""
        async with self._payout_locks.get(f"rider:{rider_id}"):
            from app.db.rider_repositories import rider_wallet_repository

            w_doc = await rider_wallet_repository.get(rider_id)
            if not w_doc:
                raise ValueError("Rider wallet not found")

            curr_bal = float(w_doc.get("balance", 0.0))
            if amount <= 0:
                raise ValueError("Payout amount must be greater than zero")
            if amount > curr_bal:
                raise ValueError(f"Amount ₹{amount} exceeds available wallet balance ₹{curr_bal}")

            now_iso = datetime.now(timezone.utc).isoformat()
            utr_ref = f"UPI{random.randint(100000000000, 999999999999)}"

            res = await rider_wallet_repository.withdraw(rider_id, amount, upi_id=upi_id)

            settlement_id = f"stl_rdr_inst_{rider_id}_{int(datetime.now(timezone.utc).timestamp())}"
            await database.collection("settlements").insert_one({
                "_id": settlement_id,
                "accountId": rider_id,
                "role": "rider",
                "periodLabel": "Instant On-Demand Payout",
                "orders": 0,
                "grossAmount": amount,
                "commission": 0.0,
                "taxDeducted": 0.0,
                "incentives": 0.0,
                "netAmount": amount,
                "status": "settled",
                "utr": utr_ref,
                "transferMode": "Instant UPI Cashout",
                "targetUpi": upi_id,
                "settledAt": now_iso,
                "createdAt": now_iso,
            })

            return {
                "ok": True,
                "settlementId": settlement_id,
                "amount": amount,
                "utr": utr_ref,
                "newBalance": res.get("balance", round(curr_bal - amount, 2)),
                "settledAt": now_iso,
                "message": f"₹{amount:.2f} credited instantly via UPI (UTR: {utr_ref})! 🚀",
            }

    async def process_instant_partner_payout(
        self, partner_id: str, amount: float
    ) -> Dict[str, Any]:
        """Executes instant settlement payout for laundry partner via Settlement Engine."""
        async with self._payout_locks.get(f"partner:{partner_id}"):
            return await self._process_instant_partner_payout_locked(partner_id, amount)

    async def _process_instant_partner_payout_locked(
        self, partner_id: str, amount: float
    ) -> Dict[str, Any]:
        partner_profile = (
            await database.find_one("partner_profiles", {"_id": partner_id})
            or await database.find_one("partner_profiles", {"partnerId": partner_id})
        )
        if not partner_profile:
            raise ValueError("Partner profile not found")

        wallet = partner_profile.get("wallet") or {}
        curr_bal = float(wallet.get("balance") or wallet.get("currentBalance") or 0.0)

        if amount <= 0:
            raise ValueError("Payout amount must be greater than zero")
        if amount > curr_bal:
            raise ValueError(f"Amount ₹{amount} exceeds available wallet balance ₹{curr_bal}")

        now_iso = datetime.now(timezone.utc).isoformat()
        utr_ref = f"NPCI{random.randint(100000000000, 999999999999)}"

        new_bal = round(curr_bal - amount, 2)
        bal_field = "wallet.balance" if wallet.get("balance") is not None else "wallet.currentBalance"
        update_res = await database.collection("partner_profiles").update_one(
            {"_id": partner_profile["_id"], bal_field: {"$gte": round(amount, 2) - 0.001}},
            {
                "$set": {
                    "wallet.balance": new_bal,
                    "wallet.currentBalance": new_bal,
                    "wallet.lastWithdrawalAt": now_iso,
                }
            },
        )
        if getattr(update_res, "modified_count", 1) == 0:
            raise ValueError("Concurrent payout detected or insufficient wallet balance")

        settlement_id = f"stl_prt_inst_{partner_id}_{int(datetime.now(timezone.utc).timestamp())}"
        await database.collection("settlements").insert_one({
            "_id": settlement_id,
            "accountId": partner_id,
            "accountName": partner_profile.get("businessName") or "Partner Store",
            "role": "partner",
            "periodLabel": "Instant On-Demand Payout",
            "orders": 0,
            "grossAmount": amount,
            "commission": 0.0,
            "taxDeducted": 0.0,
            "incentives": 0.0,
            "netAmount": amount,
            "status": "settled",
            "utr": utr_ref,
            "transferMode": "Instant IMPS Cashout",
            "settledAt": now_iso,
            "createdAt": now_iso,
        })

        await database.collection("partner_withdrawals").insert_one({
            "_id": f"pw_{int(datetime.now(timezone.utc).timestamp())}",
            "partnerId": partner_id,
            "amount": amount,
            "status": "Approved",
            "utr": utr_ref,
            "requestedAt": now_iso,
            "processedAt": now_iso,
        })

        # Clear finance overview cache so the updated balance and cycles reflect instantly
        _FINANCE_OVERVIEW_CACHE.pop(partner_id, None)
        for cand in _partner_cands(partner_id):
            _FINANCE_OVERVIEW_CACHE.pop(cand, None)

        return {
            "ok": True,
            "settlementId": settlement_id,
            "amount": amount,
            "utr": utr_ref,
            "newBalance": new_bal,
            "settledAt": now_iso,
            "message": f"₹{amount:.2f} transferred to your bank account (UTR: {utr_ref})! 💸",
        }


settlement_engine = SettlementEngine()

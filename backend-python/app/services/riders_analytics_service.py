"""Riders & Own-Fleet Command Center, Cohorts, KPI Drilldowns & Request Approval History Engine.

Powers:
- `GET /api/admin/riders/command` (Filterable fleet directory + separated cohorts for QuickPress Captains
  vs Partner Own-Fleet Riders, Vehicle & Live Dispatch cohorts, Today vs Lifetime earnings & Recharts series)
- `GET /api/admin/riders/kpi/{kpi_key}` (6 Tappable KPI drilldown analytics pages)
- `GET /api/admin/riders/requests-history` (Unified Onboarding, KYC/DL/Plate/Bank Change Requests,
  Own-Fleet additions & Admin Approve/Reject/Suspend/Block audit trail)

Zero fake/seed numbers: excludes synthetic orders (`Test Customer`, `QP-8BD3`), deduplicates canonical riders
cleanly across `rider_profiles`, `riders`, `admin_riders`, and `users`, reconciles payouts via
`_compute_real_order_financials` + `rider_earnings_ledger` + FIFO disbursals, and enforces ₹0 platform
payout on Own-Fleet partner staff (`riderType == "partner_own_fleet"`).
"""

from __future__ import annotations

import asyncio
import re
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

from app.core.identifiers import format_captain_id, format_partner_id
from app.db.admin_repositories import (
    _compute_real_order_financials,
    admin_partner_repository,
    now_iso,
    resolve_own_rider_staff,
)
from app.db.client import database
from app.services.finance_v2_overview import (
    FinanceV2Filters,
    date_in_range,
    resolve_date_bounds,
    to_ist_date_str,
)
from app.services.partners_analytics_service import partner_id_variants
from app.services.settlement_engine import _is_synthetic_test_order as _is_synthetic_order

IST = timezone(timedelta(hours=5, minutes=30))
_PIN_RE = re.compile(r"\b([1-9]\d{5})\b")

RIDERS_KPI_META: Dict[str, Dict[str, Any]] = {
    "total_riders": {
        "title": "Total Fleet & Store Riders",
        "formula": "Deduplicated QuickPress Captains + Partner Own-Fleet Riders across Active, Online & Pending",
        "isCount": True,
    },
    "rider_trips_completed": {
        "title": "Reconciled Trips & Leg Telemetry",
        "formula": "Completed pickups & doorstep deliveries across real non-synthetic orders",
        "isCount": True,
    },
    "rider_lifetime_payout": {
        "title": "Lifetime Rider Net Payout",
        "formula": "Captain earnings via _compute_real_order_financials & ledger (Settled vs Pending; Own-Fleet ₹0)",
        "isCount": False,
    },
    "rider_today_earnings": {
        "title": "Today's Fleet Earnings & COD Float",
        "formula": "IST Today trips, realized captain earnings & current un-remitted COD cash in hand",
        "isCount": False,
    },
    "rider_requests_queue": {
        "title": "Approvals & Rider Request Box",
        "formula": "Pending onboarding KYC, DL/Plate/Bank change requests, Own-Fleet staff & audit history",
        "isCount": True,
    },
    "rider_cod_sla_compliance": {
        "title": "COD Limit, Complaints & SLA Watch",
        "formula": "Captains near/over COD limit, open tickets, SLA deductions, suspended/blocked & low ratings",
        "isCount": True,
    },
}


def _safe_str(v: Any) -> str:
    return str(v or "").strip()


def _clean_phone10(raw: Any) -> str:
    s = re.sub(r"\D+", "", _safe_str(raw))
    return s[-10:] if len(s) >= 10 else s


def rider_id_variants(doc: Dict[str, Any], primary_id: Optional[str] = None) -> Set[str]:
    variants: Set[str] = set()
    for cand in (
        primary_id,
        doc.get("_id"),
        doc.get("id"),
        doc.get("rawId"),
        doc.get("riderId"),
        doc.get("rider_id"),
        doc.get("code"),
        doc.get("userId"),
        doc.get("user_id"),
        doc.get("linked_id"),
    ):
        s = _safe_str(cand)
        if not s:
            continue
        variants.add(s)
        variants.add(s.upper())
        variants.add(s.lower())
        fmt = format_captain_id(s)
        if fmt:
            variants.add(fmt)
            variants.add(fmt.upper())
    ph = _clean_phone10(doc.get("phone") or doc.get("mobile"))
    if ph:
        variants.add(ph)
        variants.add(f"+91{ph}")
    return {v for v in variants if v}


def _normalize_rider_status(p: Dict[str, Any], u: Dict[str, Any], r: Dict[str, Any]) -> Tuple[str, str]:
    """Return (status_code, kyc_status_label)."""
    raw_st = _safe_str(p.get("status") or r.get("status") or u.get("status")).lower()
    raw_kyc = _safe_str(p.get("kycStatus") or "").lower()
    is_ver = bool(p.get("isVerified", False) or r.get("is_verified", False))
    is_resub = bool(p.get("resubmitted", False))

    if raw_st in ("blocked", "permanently_blocked"):
        return "PERMANENTLY_BLOCKED", "Rejected"
    if raw_st in ("suspended", "temporarily_suspended"):
        return "TEMPORARILY_SUSPENDED", "Rejected"
    if raw_st == "disabled":
        return "DISABLED", ("Verified" if is_ver else "Pending")
    if raw_st == "rejected" or (raw_kyc == "rejected" and not is_resub):
        return "REJECTED", "Rejected"
    if is_resub:
        return "RESUBMITTED", "Resubmitted"
    if is_ver and raw_st in ("active", "approved", ""):
        return "ACTIVE", "Verified"
    if raw_st in ("active", "approved") and (
        _safe_str(p.get("riderType")).lower() == "partner_own_fleet" or bool(p.get("isApproved"))
    ):
        return "ACTIVE", "Verified"
    return "PENDING_APPROVAL", ("Rejected" if raw_kyc == "rejected" else "Pending")


def _clean_rider_name(p: Dict[str, Any], u: Dict[str, Any], r: Dict[str, Any], phone10: str) -> str:
    for doc in (p, u, r):
        for k in ("fullName", "name", "display_name", "accountHolder", "verifiedGovernmentName", "dlHolderName"):
            val = _safe_str(doc.get(k))
            if val and val not in ("Delivery Partner", "Delivery Captain", "QuickPress Delivery Rider", "None", "null"):
                return val
    return f"Captain Candidate ({phone10[-4:]})" if len(phone10) >= 4 else ""


def _deduplicate_riders(
    *,
    profiles: List[Dict[str, Any]],
    admin_riders: List[Dict[str, Any]],
    riders_tbl: List[Dict[str, Any]],
    rider_users: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """Deduplicate riders cleanly across collections, collapsing sparse ghost rows."""
    alias_to_bucket: Dict[str, int] = {}
    buckets: List[Dict[str, Any]] = []

    all_rows: List[Tuple[str, Dict[str, Any]]] = (
        [("profile", row) for row in (profiles or [])]
        + [("admin_rider", row) for row in (admin_riders or [])]
        + [("rider", row) for row in (riders_tbl or [])]
        + [("user", row) for row in (rider_users or [])]
    )

    for src, row in all_rows:
        # Collect identity candidate keys
        raw_id_vals = [
            _safe_str(row.get("linked_id")),
            _safe_str(row.get("riderId")),
            _safe_str(row.get("rider_id")),
            _safe_str(row.get("_id")),
            _safe_str(row.get("id")),
            _safe_str(row.get("userId")),
            _safe_str(row.get("user_id")),
        ]
        ph10 = _clean_phone10(row.get("phone") or row.get("mobile"))
        cands = [v.lower() for v in raw_id_vals if v]
        # Avoid merging different riders over shared placeholder code "CAP-RIDERS" unless phone matches
        code_val = _safe_str(row.get("code"))
        if code_val and code_val.upper() != "CAP-RIDERS":
            cands.append(code_val.lower())
        if ph10:
            cands.append(f"ph:{ph10}")

        # Special handling: orphan sparse status doc {"_id": "CAP-RIDERS", "riderId": "CAP-RIDERS", "name": None}
        has_name = bool(_safe_str(row.get("name") or row.get("fullName") or row.get("display_name")))
        if not has_name and not ph10:
            # Only merge into existing bucket if exact ID exists, otherwise skip phantom ghost row
            target_idx = next((alias_to_bucket[c] for c in cands if c in alias_to_bucket), None)
            if target_idx is None:
                continue
        else:
            target_idx = next((alias_to_bucket[c] for c in cands if c in alias_to_bucket), None)

        if target_idx is None:
            target_idx = len(buckets)
            buckets.append({
                "profile": {},
                "admin_rider": {},
                "rider": {},
                "user": {},
                "phone10": ph10,
                "variants": set(),
            })

        bkt = buckets[target_idx]
        # Merge non-empty values so richer doc wins per bucket layer
        existing_layer = bkt[src]
        for k, v in row.items():
            if v is not None and v != "" and (k not in existing_layer or existing_layer[k] in (None, "")):
                existing_layer[k] = v
        if ph10 and not bkt["phone10"]:
            bkt["phone10"] = ph10
        for c in cands:
            alias_to_bucket[c] = target_idx
            bkt["variants"].add(c)
        if code_val:
            bkt["variants"].add(code_val.lower())

    return buckets


def _empty_cohort_bucket(key: str, label: str) -> Dict[str, Any]:
    return {
        "key": key,
        "label": label,
        "count": 0,
        "activeCount": 0,
        "onlineCount": 0,
        "onDeliveryCount": 0,
        "trips": 0,
        "lifetimeEarnings": 0.0,
        "todayEarnings": 0.0,
        "codCashInHand": 0.0,
        "settledPayout": 0.0,
        "pendingPayout": 0.0,
        "ratingSum": 0.0,
        "avgRating": 5.0,
    }


def _match_order_riders(order: Dict[str, Any], order_rides: List[Dict[str, Any]]) -> Set[str]:
    """Extract all lowercase rider ID / phone tokens participating in an order."""
    tokens: Set[str] = set()
    for fld in (order.get("rider"), order.get("pickupRider"), order.get("deliveryRider")):
        if isinstance(fld, dict):
            for k in ("id", "_id", "riderId", "code"):
                if _safe_str(fld.get(k)):
                    tokens.add(_safe_str(fld[k]).lower())
            ph = _clean_phone10(fld.get("phone"))
            if ph:
                tokens.add(f"ph:{ph}")
    for k in ("riderId", "rider_id", "pickupRiderId", "deliveryRiderId", "assignedRiderId", "ownRiderCashCollectedBy"):
        if _safe_str(order.get(k)):
            tokens.add(_safe_str(order[k]).lower())
    own_staff = resolve_own_rider_staff(order)
    if own_staff:
        if _safe_str(own_staff.get("id")):
            tokens.add(_safe_str(own_staff["id"]).lower())
        ph = _clean_phone10(own_staff.get("phone"))
        if ph:
            tokens.add(f"ph:{ph}")
    for rd in order_rides:
        if _safe_str(rd.get("status")).upper() in ("EXPIRED", "SEARCHING", "FAILED"):
            continue
        for k in ("riderId", "driverId", "assignedRiderId"):
            if _safe_str(rd.get(k)):
                tokens.add(_safe_str(rd[k]).lower())
        r_obj = rd.get("rider") if isinstance(rd.get("rider"), dict) else {}
        for k in ("id", "_id", "riderId"):
            if _safe_str(r_obj.get(k)):
                tokens.add(_safe_str(r_obj[k]).lower())
        ph = _clean_phone10(r_obj.get("phone") or rd.get("riderPhone"))
        if ph:
            tokens.add(f"ph:{ph}")
    return tokens


async def get_rider_requests_history(
    *,
    status_filter: str = "all",
    fleet_filter: str = "all",
    rider_id: Optional[str] = None,
    q: str = "",
) -> Dict[str, Any]:
    """Chronological Request Box + Approval History across Onboarding, Change Requests, Own-Fleet & Audit."""
    (
        profiles_raw,
        admin_riders_raw,
        riders_tbl_raw,
        rider_users_raw,
        req_docs_raw,
        audit_logs_raw,
        partners_raw,
    ) = await asyncio.gather(
        database.find_many("rider_profiles"),
        database.find_many("admin_riders"),
        database.find_many("riders"),
        database.find_many("users", {"role": "rider"}),
        database.find_many("rider_approval_requests"),
        database.find_many("admin_audit_logs"),
        admin_partner_repository._get_raw_partners(),
    )

    partner_names: Dict[str, str] = {}
    for pt in (partners_raw or []):
        pn = _safe_str(pt.get("businessName") or pt.get("name"))
        for v in partner_id_variants(pt):
            partner_names[v] = pn
            partner_names[v.upper()] = pn

    buckets = _deduplicate_riders(
        profiles=list(profiles_raw or []),
        admin_riders=list(admin_riders_raw or []),
        riders_tbl=list(riders_tbl_raw or []),
        rider_users=list(rider_users_raw or []),
    )

    rider_meta_by_var: Dict[str, Dict[str, Any]] = {}
    filter_vars: Set[str] = set()
    if rider_id:
        rid_clean = _safe_str(rider_id)
        filter_vars.add(rid_clean.lower())
        filter_vars.add(format_captain_id(rid_clean).lower())

    for bkt in buckets:
        p = bkt["profile"]
        u = bkt["user"]
        r = bkt["rider"]
        ar = bkt["admin_rider"]
        merged_p = {**ar, **p}
        raw_id = _safe_str(merged_p.get("_id") or merged_p.get("riderId") or u.get("linked_id") or u.get("_id") or r.get("rider_id") or r.get("_id"))
        if not raw_id:
            continue
        ph10 = bkt["phone10"]
        name = _clean_rider_name(merged_p, u, r, ph10) or raw_id
        rtype = _safe_str(merged_p.get("riderType") or r.get("riderType") or "quickpress_fleet").lower()
        emp_id = _safe_str(merged_p.get("employerPartnerId") or r.get("employerPartnerId"))
        emp_name = _safe_str(merged_p.get("employerPartnerName") or partner_names.get(emp_id) or partner_names.get(emp_id.upper()))
        disp_id = raw_id if rtype == "partner_own_fleet" else format_captain_id(raw_id)
        meta = {
            "riderId": disp_id,
            "rawRiderId": raw_id,
            "name": name,
            "phone": _safe_str(merged_p.get("phone") or u.get("phone") or ph10),
            "city": _safe_str(merged_p.get("city") or u.get("city") or "Kasganj"),
            "vehicle": _safe_str(merged_p.get("vehicleType") or merged_p.get("vehicle") or "Motorcycle"),
            "plate": _safe_str(merged_p.get("vehicleNumber") or merged_p.get("plate") or "—"),
            "riderType": rtype,
            "employerPartnerId": emp_id,
            "employerPartnerName": emp_name,
            "bucket": bkt,
            "mergedProfile": merged_p,
        }
        all_v = rider_id_variants(merged_p, raw_id) | rider_id_variants(u) | rider_id_variants(r) | set(bkt["variants"])
        meta["variants"] = all_v
        if rider_id and any(v.lower() in filter_vars for v in all_v):
            filter_vars.update(v.lower() for v in all_v)
        for v in all_v:
            rider_meta_by_var[v] = meta
            rider_meta_by_var[v.lower()] = meta

    items: List[Dict[str, Any]] = []
    seen_req_ids: Set[str] = set()

    # 1. Explicit persisted rider_approval_requests
    for req in (req_docs_raw or []):
        req_id = _safe_str(req.get("requestId") or req.get("id") or req.get("_id"))
        raw_rid = _safe_str(req.get("riderId") or req.get("userId"))
        if rider_id and raw_rid.lower() not in filter_vars and req.get("canonicalRiderId", "").lower() not in filter_vars:
            continue
        rmeta = rider_meta_by_var.get(raw_rid) or rider_meta_by_var.get(raw_rid.lower()) or {}
        st = _safe_str(req.get("status") or "pending").lower()
        if st not in ("pending", "approved", "rejected"):
            st = "approved" if st == "active" else "pending"
        rtype = _safe_str(req.get("riderType") or rmeta.get("riderType") or "quickpress_fleet").lower()
        ts = _safe_str(req.get("reviewedAt") or req.get("submittedAt") or req.get("createdAt") or now_iso())
        row_item = {
            "id": req_id or f"req-{raw_rid}-{ts[:16]}",
            "source": "rider_request",
            "riderId": rmeta.get("riderId") or (raw_rid if rtype == "partner_own_fleet" else format_captain_id(raw_rid)),
            "rawRiderId": raw_rid,
            "name": _safe_str(req.get("riderName") or rmeta.get("name") or "Delivery Rider"),
            "phone": _safe_str(req.get("phone") or rmeta.get("phone")),
            "city": _safe_str(req.get("city") or rmeta.get("city") or "Kasganj"),
            "riderType": rtype,
            "employerPartnerId": _safe_str(req.get("employerPartnerId") or rmeta.get("employerPartnerId")),
            "employerPartnerName": _safe_str(req.get("employerPartnerName") or rmeta.get("employerPartnerName")),
            "requestType": _safe_str(req.get("requestType") or "profile_update"),
            "label": _safe_str(req.get("label") or _safe_str(req.get("requestType") or "Rider Request").replace("_", " ").title()),
            "status": st,
            "summary": _safe_str(req.get("summary") or req.get("reason") or "Rider update / verification"),
            "requestedChanges": req.get("requestedChanges") or {},
            "previousValues": req.get("previousValues") or {},
            "reason": _safe_str(req.get("reason")),
            "rejectionReason": _safe_str(req.get("rejectionReason")),
            "rejectedDocuments": list(req.get("rejectedDocuments") or []),
            "reviewedBy": _safe_str(req.get("reviewedBy") or ("Pending Admin" if st == "pending" else "Operations Admin")),
            "submittedAt": _safe_str(req.get("submittedAt") or req.get("createdAt") or ts),
            "reviewedAt": _safe_str(req.get("reviewedAt")),
            "timestamp": ts,
            "isPendingChangeRequest": st == "pending" and req.get("requestType") in ("profile_change", "bank_change"),
        }
        items.append(row_item)
        if req_id:
            seen_req_ids.add(req_id)

    # 2. Active pendingChangeRequest / pendingBankChangeRequest on rider_profiles + Onboarding records
    seen_buckets: Set[int] = set()
    for meta in rider_meta_by_var.values():
        b_id = id(meta["bucket"])
        if b_id in seen_buckets:
            continue
        seen_buckets.add(b_id)
        if rider_id and meta["rawRiderId"].lower() not in filter_vars and meta["riderId"].lower() not in filter_vars:
            continue
        p = meta["mergedProfile"]
        st_code, _ = _normalize_rider_status(p, meta["bucket"]["user"], meta["bucket"]["rider"])

        # Live Pending Profile Change Request
        for cr_field, cr_type, cr_label in (
            ("pendingChangeRequest", "profile_change", "Locked KYC / Plate Change Request"),
            ("pendingBankChangeRequest", "bank_change", "Bank & UPI Payout Vault Change Request"),
        ):
            cr = p.get(cr_field)
            if isinstance(cr, dict) and cr.get("requestedValues"):
                cid = _safe_str(cr.get("requestId") or f"{cr_field}:{meta['rawRiderId']}")
                if cid in seen_req_ids:
                    continue
                ts = _safe_str(cr.get("requestedAt") or p.get("updatedAt") or now_iso())
                items.append({
                    "id": cid,
                    "source": "pending_change_request",
                    "riderId": meta["riderId"],
                    "rawRiderId": meta["rawRiderId"],
                    "name": meta["name"],
                    "phone": meta["phone"],
                    "city": meta["city"],
                    "riderType": meta["riderType"],
                    "employerPartnerId": meta["employerPartnerId"],
                    "employerPartnerName": meta["employerPartnerName"],
                    "requestType": cr_type,
                    "label": cr_label,
                    "status": "pending",
                    "summary": ", ".join(f"{k}: {v}" for k, v in list((cr.get("requestedValues") or {}).items())[:4]),
                    "requestedChanges": cr.get("requestedValues") or {},
                    "previousValues": cr.get("previousValues") or {},
                    "reason": _safe_str(cr.get("reason") or "Submitted via Rider App"),
                    "rejectionReason": "",
                    "rejectedDocuments": [],
                    "reviewedBy": "Pending Admin",
                    "submittedAt": ts,
                    "reviewedAt": "",
                    "timestamp": ts,
                    "isPendingChangeRequest": True,
                })

        # Synthetic onboarding record when pending / resubmitted / rejected / active without explicit request row
        onb_id = f"onb-{meta['rawRiderId']}"
        if not any(it["rawRiderId"] == meta["rawRiderId"] and it["requestType"] in ("onboarding_kyc", "own_fleet_enrollment") for it in items):
            if st_code in ("PENDING_APPROVAL", "RESUBMITTED", "REJECTED", "ACTIVE"):
                eff_st = (
                    "pending"
                    if st_code in ("PENDING_APPROVAL", "RESUBMITTED")
                    else ("rejected" if st_code == "REJECTED" else "approved")
                )
                is_own = meta["riderType"] == "partner_own_fleet"
                ts = _safe_str(
                    p.get("approvedAt")
                    or p.get("rejectedAt")
                    or p.get("resubmittedAt")
                    or p.get("createdAt")
                    or now_iso()
                )
                items.append({
                    "id": onb_id,
                    "source": "onboarding_kyc",
                    "riderId": meta["riderId"],
                    "rawRiderId": meta["rawRiderId"],
                    "name": meta["name"],
                    "phone": meta["phone"],
                    "city": meta["city"],
                    "riderType": meta["riderType"],
                    "employerPartnerId": meta["employerPartnerId"],
                    "employerPartnerName": meta["employerPartnerName"],
                    "requestType": "own_fleet_enrollment" if is_own else "onboarding_kyc",
                    "label": (
                        f"Own-Fleet Store Rider ({meta['employerPartnerName'] or meta['employerPartnerId']})"
                        if is_own
                        else ("KYC Resubmitted Review" if st_code == "RESUBMITTED" else "Captain Onboarding & KYC")
                    ),
                    "status": eff_st,
                    "summary": (
                        _safe_str(p.get("rejectionReason"))
                        if eff_st == "rejected"
                        else f"{meta['vehicle']} · {meta['plate']} · {meta['city']}"
                    ),
                    "requestedChanges": {},
                    "previousValues": {},
                    "reason": _safe_str(p.get("rejectionReason") or ("Added via Partner App" if is_own else "Captain Registration")),
                    "rejectionReason": _safe_str(p.get("rejectionReason")) if eff_st == "rejected" else "",
                    "rejectedDocuments": list(p.get("rejectedDocuments") or []),
                    "reviewedBy": _safe_str(p.get("approvedBy") or ("Pending Review" if eff_st == "pending" else "Operations Admin")),
                    "submittedAt": _safe_str(p.get("resubmittedAt") or p.get("createdAt") or ts),
                    "reviewedAt": _safe_str(p.get("approvedAt") or p.get("rejectedAt") or (ts if eff_st != "pending" else "")),
                    "timestamp": ts,
                    "isPendingChangeRequest": False,
                })

    # 3. Admin audit log actions for riders
    rider_actions = {
        "rider.approve": ("onboarding_kyc", "Captain Onboarding Approved", "approved"),
        "rider.reject": ("kyc_decision", "Captain Application / KYC Rejected", "rejected"),
        "rider.suspend": ("fleet_suspend", "Rider Temporarily Suspended", "rejected"),
        "rider.block": ("fleet_block", "Rider Permanently Blocked", "rejected"),
        "rider.unblock": ("fleet_unblock", "Rider Unblocked & Restored", "approved"),
        "rider.activate": ("fleet_activate", "Rider Reactivated", "approved"),
        "rider.change_request_approve": ("profile_change", "Change Request Approved", "approved"),
        "rider.change_request_reject": ("profile_change", "Change Request Rejected", "rejected"),
        "rider.wallet_adjust": ("wallet_adjustment", "Wallet / COD Settlement Adjusted", "approved"),
        "RIDER_PROFILE_UPDATED": ("profile_update", "Global Profile Updated", "approved"),
    }
    for a in (audit_logs_raw or []):
        action = _safe_str(a.get("action"))
        etype = _safe_str(a.get("entityType")).lower()
        if action not in rider_actions and etype != "rider":
            continue
        erid = _safe_str(a.get("entityId") or a.get("riderId"))
        if rider_id and erid.lower() not in filter_vars:
            continue
        rmeta = rider_meta_by_var.get(erid) or rider_meta_by_var.get(erid.lower()) or {}
        rtype_req, rlabel, def_st = rider_actions.get(
            action, ("admin_audit", action.replace(".", " ").replace("_", " ").title(), "approved")
        )
        meta_obj = a.get("metadata") if isinstance(a.get("metadata"), dict) else {}
        reason_txt = _safe_str(a.get("reason") or meta_obj.get("reason") or a.get("details"))
        ts = _safe_str(a.get("createdAt") or a.get("at") or now_iso())
        items.append({
            "id": _safe_str(a.get("_id") or a.get("id") or f"aud-{ts}"),
            "source": "admin_audit",
            "riderId": rmeta.get("riderId") or format_captain_id(erid),
            "rawRiderId": erid,
            "name": rmeta.get("name") or _safe_str(a.get("riderName") or "Delivery Rider"),
            "phone": rmeta.get("phone") or "",
            "city": rmeta.get("city") or "Kasganj",
            "riderType": rmeta.get("riderType") or "quickpress_fleet",
            "employerPartnerId": rmeta.get("employerPartnerId") or "",
            "employerPartnerName": rmeta.get("employerPartnerName") or "",
            "requestType": rtype_req,
            "label": rlabel,
            "status": def_st,
            "summary": reason_txt or rlabel,
            "requestedChanges": meta_obj.get("requestedChanges") or {},
            "previousValues": meta_obj.get("previousValues") or {},
            "reason": reason_txt,
            "rejectionReason": reason_txt if def_st == "rejected" else "",
            "rejectedDocuments": list(meta_obj.get("rejectedDocuments") or []),
            "reviewedBy": _safe_str(a.get("actor") or a.get("adminName") or "Super Admin"),
            "submittedAt": ts,
            "reviewedAt": ts,
            "timestamp": ts,
            "isPendingChangeRequest": False,
        })

    items.sort(key=lambda x: str(x.get("timestamp") or ""), reverse=True)

    fl_low = _safe_str(fleet_filter).lower()
    if fl_low and fl_low != "all":
        items = [it for it in items if it["riderType"] == fl_low]

    counts = {
        "total": len(items),
        "pending": sum(1 for it in items if it["status"] == "pending"),
        "approved": sum(1 for it in items if it["status"] == "approved"),
        "rejected": sum(1 for it in items if it["status"] == "rejected"),
        "ownFleetCount": sum(1 for it in items if it["riderType"] == "partner_own_fleet"),
        "captainCount": sum(1 for it in items if it["riderType"] != "partner_own_fleet"),
    }

    st_low = _safe_str(status_filter).lower()
    if st_low and st_low != "all":
        if st_low == "change_requests":
            items = [it for it in items if it["requestType"] in ("profile_change", "bank_change")]
        else:
            items = [it for it in items if it["status"] == st_low]

    q_low = _safe_str(q).lower()
    if q_low:
        items = [
            it
            for it in items
            if q_low in f"{it['id']} {it['riderId']} {it['name']} {it['phone']} {it['label']} {it['summary']} {it['employerPartnerName']}".lower()
        ]

    return {
        "ok": True,
        "counts": counts,
        "items": items[:300],
    }


async def build_riders_command_dataset(
    *,
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    city: str = "all",
    pincode: str = "all",
    fleet: str = "all",  # all | quickpress_fleet | partner_own_fleet
    employer_partner_id: str = "all",
    vehicle: str = "all",
    live_state: str = "all",
    status_filter: str = "all",
    kyc_status: str = "all",
    q: str = "",
) -> Dict[str, Any]:
    today_ymd = datetime.now(IST).strftime("%Y-%m-%d")

    (
        profiles_raw,
        admin_riders_raw,
        riders_tbl_raw,
        rider_users_raw,
        orders_raw,
        fin_raw,
        stl_raw,
        rides_raw,
        earnings_ledger_raw,
        wallets_raw,
        payouts_raw,
        disbursals_raw,
        rider_reviews_raw,
        order_reviews_raw,
        rider_tickets_raw,
        support_tickets_raw,
        admin_tickets_raw,
        delivery_kits_raw,
        partners_raw,
        cities_raw,
        req_hist,
    ) = await asyncio.gather(
        database.find_many("rider_profiles"),
        database.find_many("admin_riders"),
        database.find_many("riders"),
        database.find_many("users", {"role": "rider"}),
        database.find_sorted("customer_orders", {}, sort=[("createdAt", -1)]),
        database.find_many("order_financials"),
        database.find_many("order_settlements"),
        database.find_many("rides"),
        database.find_many("rider_earnings_ledger"),
        database.find_many("rider_wallets"),
        database.find_many("rider_payouts"),
        database.find_many("financial_payout_disbursals"),
        database.find_many("rider_reviews"),
        database.find_many("order_reviews"),
        database.find_many("rider_support_tickets"),
        database.find_many("support_tickets"),
        database.find_many("admin_support_tickets"),
        database.find_many("rider_delivery_kits"),
        admin_partner_repository._get_raw_partners(),
        database.find_many("admin_cities"),
        get_rider_requests_history(),
    )

    fin_by_oid = {str(f.get("orderId") or f.get("_id")): f for f in (fin_raw or []) if (f.get("orderId") or f.get("_id"))}
    stl_by_oid = {str(s.get("orderId")): s for s in (stl_raw or []) if s.get("orderId")}

    partner_lookup: Dict[str, Dict[str, Any]] = {}
    employer_partner_options: Dict[str, str] = {}
    for pt in (partners_raw or []):
        pid = _safe_str(pt.get("partnerId") or pt.get("id") or pt.get("_id"))
        pname = _safe_str(pt.get("businessName") or pt.get("name") or pid)
        if pid and (pt.get("usesOwnRiders") is True or pt.get("deliveryFleetMode") == "partner_own_fleet"):
            employer_partner_options[format_partner_id(pid) if not pid.startswith("PRT-") else pid] = pname
        for v in partner_id_variants(pt):
            partner_lookup[v] = pt
            partner_lookup[v.upper()] = pt

    rides_by_oid: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for rd in (rides_raw or []):
        for key in (_safe_str(rd.get("orderId")), _safe_str(rd.get("orderCode"))):
            if key:
                rides_by_oid[key].append(rd)
                rides_by_oid[key.lower()].append(rd)

    ledger_by_oid_rider: Dict[Tuple[str, str], float] = {}
    sla_deductions_by_rkey: Dict[str, Tuple[int, float]] = {}
    for rel in (earnings_ledger_raw or []):
        r_key = _safe_str(rel.get("rider_id") or rel.get("riderId")).lower()
        o_key = _safe_str(rel.get("order_id") or rel.get("orderId"))
        final_amt = float(rel.get("final_earning") or rel.get("amount") or 0.0)
        ded_amt = float(rel.get("deduction") or 0.0)
        if o_key and r_key:
            ledger_by_oid_rider[(o_key, r_key)] = round(ledger_by_oid_rider.get((o_key, r_key), 0.0) + final_amt, 2)
        if r_key and ded_amt > 0:
            cnt, prev_ded = sla_deductions_by_rkey.get(r_key, (0, 0.0))
            sla_deductions_by_rkey[r_key] = (cnt + 1, round(prev_ded + ded_amt, 2))

    # Index wallets
    wallets_by_key: Dict[str, Dict[str, Any]] = {}
    for w in (wallets_raw or []):
        for k in (w.get("_id"), w.get("riderId"), w.get("rider_id"), w.get("userId")):
            ks = _safe_str(k)
            if ks:
                wallets_by_key[ks] = w
                wallets_by_key[ks.lower()] = w

    # Index settled payouts per rider key
    settled_by_rkey: Dict[str, float] = defaultdict(float)
    for po in list(payouts_raw or []):
        st = _safe_str(po.get("status")).lower()
        if st in ("rejected", "failed", "cancelled"):
            continue
        amt = float(po.get("amount") or po.get("paidAmount") or 0.0)
        for k in (po.get("riderId"), po.get("userId"), po.get("accountId")):
            if _safe_str(k):
                settled_by_rkey[_safe_str(k).lower()] += amt
                break
    for disb in (disbursals_raw or []):
        if _safe_str(disb.get("role")).lower() in ("rider", "captain") and _safe_str(disb.get("status")).upper() != "FAILED":
            amt = float(disb.get("amount") or 0.0)
            k = _safe_str(disb.get("accountId") or disb.get("riderId"))
            if k:
                settled_by_rkey[k.lower()] += amt

    # Index reviews
    reviews_by_rkey: Dict[str, List[float]] = defaultdict(list)
    for rv in list(rider_reviews_raw or []) + list(order_reviews_raw or []):
        r_key = _safe_str(rv.get("riderId") or rv.get("rider_id")).lower()
        if not r_key:
            continue
        val = rv.get("rating") or rv.get("riderRating") or rv.get("customerRating")
        if val is not None:
            reviews_by_rkey[r_key].append(float(val))

    # Index complaints / open support tickets
    open_tickets_by_rkey: Dict[str, Tuple[int, int]] = {}  # (open, total)
    seen_tkts: Set[str] = set()
    for t in list(rider_tickets_raw or []) + list(support_tickets_raw or []) + list(admin_tickets_raw or []):
        tid = _safe_str(t.get("_id") or t.get("id") or t.get("ticketId"))
        if tid and tid in seen_tkts:
            continue
        if tid:
            seen_tkts.add(tid)
        trid = _safe_str(t.get("riderId") or t.get("userId"))
        role_s = _safe_str(t.get("role")).lower()
        if not trid and role_s != "rider":
            continue
        if not trid:
            continue
        st_open = _safe_str(t.get("status")).lower() not in ("resolved", "closed")
        for key_cand in {trid.lower(), format_captain_id(trid).lower(), f"ph:{_clean_phone10(t.get('phone'))}" if _clean_phone10(t.get("phone")) else ""}:
            if key_cand:
                op, tot = open_tickets_by_rkey.get(key_cand, (0, 0))
                open_tickets_by_rkey[key_cand] = (op + (1 if st_open else 0), tot + 1)

    kits_by_rkey: Dict[str, int] = defaultdict(int)
    for dk in (delivery_kits_raw or []):
        for k in (dk.get("riderId"), dk.get("userId")):
            if _safe_str(k):
                kits_by_rkey[_safe_str(k).lower()] += 1

    start_ymd, end_ymd = resolve_date_bounds(
        FinanceV2Filters(timeframe=timeframe, date_from=date_from, date_to=date_to)
    )

    # Deduplicate non-synthetic orders & extract participating rider tokens
    processed_orders: List[Tuple[Dict[str, Any], Dict[str, Any], str, bool, Set[str]]] = []
    seen_oids: Set[str] = set()
    for o in (orders_raw or []):
        if _is_synthetic_order(o):
            continue
        oid = _safe_str(o.get("_id") or o.get("id") or o.get("code"))
        if not oid or oid in seen_oids:
            continue
        seen_oids.add(oid)
        ocode = _safe_str(o.get("code") or oid)
        o_partner = o.get("partner") if isinstance(o.get("partner"), dict) else {}
        opid = _safe_str(o_partner.get("id") or o.get("partnerId") or o.get("partner_id"))
        p_doc = partner_lookup.get(opid) or partner_lookup.get(opid.upper())
        rf = _compute_real_order_financials(
            o,
            fin_doc=fin_by_oid.get(oid),
            settlement_doc=stl_by_oid.get(oid),
            partner_doc=p_doc,
        )
        ymd = to_ist_date_str(o.get("createdAt") or o.get("created_at") or o.get("placedAt")) or ""
        in_win = date_in_range(ymd or None, start_ymd, end_ymd)
        ord_rides = rides_by_oid.get(oid) or rides_by_oid.get(ocode) or rides_by_oid.get(oid.lower()) or []
        rtokens = _match_order_riders(o, ord_rides)
        processed_orders.append((o, rf, ymd, in_win, rtokens))

    buckets = _deduplicate_riders(
        profiles=list(profiles_raw or []),
        admin_riders=list(admin_riders_raw or []),
        riders_tbl=list(riders_tbl_raw or []),
        rider_users=list(rider_users_raw or []),
    )

    req_by_rid: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for rq in (req_hist.get("items") or []):
        for k in (_safe_str(rq.get("riderId")).lower(), _safe_str(rq.get("rawRiderId")).lower()):
            if k:
                req_by_rid[k].append(rq)

    rows: List[Dict[str, Any]] = []
    daily_trend_map: Dict[str, Dict[str, Any]] = {}
    city_rollup: Dict[str, Dict[str, Any]] = {}
    all_cities_set: Set[str] = {_safe_str(c.get("name")) for c in (cities_raw or []) if _safe_str(c.get("name"))}
    all_pins_set: Set[str] = set()
    for c in (cities_raw or []):
        for pv in (c.get("pincodes") or c.get("serviceablePincodes") or []):
            if _safe_str(pv):
                all_pins_set.add(_safe_str(pv))

    fleet_cohorts = {
        "quickpress_fleet": _empty_cohort_bucket("quickpress_fleet", "QuickPress Captain Fleet"),
        "partner_own_fleet": _empty_cohort_bucket("partner_own_fleet", "Partner Own-Fleet Store Staff"),
    }
    vehicle_cohorts: Dict[str, Dict[str, Any]] = {}
    live_cohorts = {
        "Online": _empty_cohort_bucket("Online", "Online Ready"),
        "On delivery": _empty_cohort_bucket("On delivery", "On Delivery"),
        "Offline": _empty_cohort_bucket("Offline", "Offline / Rest"),
        "Restricted": _empty_cohort_bucket("Restricted", "Suspended / Blocked"),
    }

    total_pickups = 0
    total_deliveries = 0
    total_distance_km = 0.0

    for bkt in buckets:
        p = {**bkt["admin_rider"], **bkt["profile"]}
        u = bkt["user"]
        r = bkt["rider"]
        raw_id = _safe_str(p.get("_id") or p.get("riderId") or u.get("linked_id") or r.get("rider_id") or u.get("_id") or r.get("_id"))
        if not raw_id:
            continue
        ph10 = bkt["phone10"]
        name = _clean_rider_name(p, u, r, ph10)
        if not name:
            continue

        rtype = _safe_str(p.get("riderType") or r.get("riderType") or "quickpress_fleet").lower()
        if rtype != "partner_own_fleet":
            rtype = "quickpress_fleet"
        is_own_fleet = rtype == "partner_own_fleet"
        disp_id = raw_id if is_own_fleet else format_captain_id(raw_id)

        emp_pid = _safe_str(p.get("employerPartnerId") or r.get("employerPartnerId"))
        emp_doc = partner_lookup.get(emp_pid) or partner_lookup.get(emp_pid.upper()) or {}
        emp_pname = _safe_str(p.get("employerPartnerName") or emp_doc.get("businessName") or emp_doc.get("name"))
        if emp_pid and emp_pname:
            employer_partner_options[format_partner_id(emp_pid) if not emp_pid.startswith("PRT-") else emp_pid] = emp_pname

        city_val = _safe_str(p.get("city") or emp_doc.get("city") or u.get("city") or r.get("city") or "Kasganj")
        pin_val = _safe_str(p.get("pincode") or emp_doc.get("pincode") or "—")
        if city_val:
            all_cities_set.add(city_val)
        if re.fullmatch(r"[1-9]\d{5}", pin_val):
            all_pins_set.add(pin_val)

        vehicle_val = _safe_str(p.get("vehicleType") or p.get("vehicle") or r.get("vehicle_type") or r.get("vehicle") or ("Store Bike" if is_own_fleet else "Motorcycle"))
        plate_val = _safe_str(p.get("vehicleNumber") or p.get("plate") or r.get("vehicle_number") or r.get("plate") or ("Own Fleet" if is_own_fleet else "—"))
        st_code, kyc_label = _normalize_rider_status(p, u, r)

        # Gather all match keys for this canonical rider
        r_tokens = set(bkt["variants"]) | {v.lower() for v in rider_id_variants(p, raw_id)}
        if ph10:
            r_tokens.add(f"ph:{ph10}")
            r_tokens.add(ph10)

        w_doc = next((wallets_by_key.get(tk) for tk in r_tokens if tk in wallets_by_key), None) or {}
        wallet_bal = float(w_doc.get("balance") or 0.0)
        cod_cash = float(w_doc.get("codCashInHand") or p.get("floatingCash") or p.get("cashInHand") or 0.0)
        cod_limit = float(p.get("codLimit") or 3000.0)

        # Aggregate matching orders
        matched_orders: List[Tuple[Dict[str, Any], Dict[str, Any], str, bool]] = []
        for o, rf, ymd, in_win, ord_tokens in processed_orders:
            if r_tokens & ord_tokens:
                matched_orders.append((o, rf, ymd, in_win))

        scoped_orders = [x for x in matched_orders if x[3]]
        in_flight_active = [
            o for o, _, _, _ in matched_orders
            if _safe_str(o.get("status")).lower() in ("rider_assigned", "picked_up", "pickup_otp_verified", "out_for_delivery", "delivery_otp_pending")
        ]
        raw_is_online = p.get("isOnline")
        if raw_is_online is None:
            raw_is_online = r.get("isOnline") or r.get("is_available")
        if st_code in ("PERMANENTLY_BLOCKED", "TEMPORARILY_SUSPENDED", "DISABLED", "REJECTED"):
            live_val = "Offline"
        elif in_flight_active:
            live_val = "On delivery"
        elif bool(raw_is_online):
            live_val = "Online"
        else:
            live_val = "Offline"

        # Today vs Lifetime metrics & payouts
        scoped_trips = 0
        delivered_cnt = 0
        pickups_cnt = 0
        deliveries_cnt = 0
        dist_km = 0.0
        scoped_earnings = 0.0
        lifetime_earnings = 0.0
        today_trips = 0
        today_earnings = 0.0

        for o, rf, ymd, in_win in matched_orders:
            oid = _safe_str(o.get("_id") or o.get("id") or o.get("code"))
            st_o = _safe_str(o.get("status")).lower()
            is_dlv = st_o in ("delivered", "delivery_otp_verified")
            is_active_or_dlv = not rf.get("isCancelled") and not rf.get("isRefunded")

            # Determine per-order earning from rider_earnings_ledger or reconciled rf
            ord_earn = 0.0
            if not is_own_fleet and rf.get("isRealizedRevenue"):
                ledger_hit = next((ledger_by_oid_rider[(oid, tk)] for tk in r_tokens if (oid, tk) in ledger_by_oid_rider), None)
                ord_earn = float(ledger_hit) if ledger_hit is not None else float(rf.get("riderPayout") or 0.0)

            if is_dlv or rf.get("isRealizedRevenue"):
                lifetime_earnings = round(lifetime_earnings + ord_earn, 2)
                if ymd == today_ymd:
                    today_trips += 1
                    today_earnings = round(today_earnings + ord_earn, 2)

            if in_win:
                if is_dlv:
                    delivered_cnt += 1
                if is_active_or_dlv:
                    scoped_trips += 1
                    dist_km = round(dist_km + float(o.get("distanceKm") or 0.0), 2)
                if rf.get("isRealizedRevenue"):
                    scoped_earnings = round(scoped_earnings + ord_earn, 2)

                # Daily trend when matching filters later - accumulate carefully after filtering!

        # Settled vs Pending payout (Only QuickPress Captains accumulate platform payout)
        settled_amt = 0.0 if is_own_fleet else round(max((settled_by_rkey.get(tk, 0.0) for tk in r_tokens), default=0.0), 2)
        settled_amt = min(settled_amt, lifetime_earnings) if lifetime_earnings > 0 else settled_amt
        pending_amt = 0.0 if is_own_fleet else round(max(0.0, lifetime_earnings - settled_amt), 2)

        # Reviews & Complaints & SLA
        rev_scores = [sc for tk in r_tokens for sc in reviews_by_rkey.get(tk, [])]
        avg_rating = round(sum(rev_scores) / len(rev_scores), 2) if rev_scores else float(p.get("rating") or r.get("rating") or 5.0)

        open_tkt_cnt = 0
        tot_tkt_cnt = 0
        for tk in r_tokens:
            if tk in open_tickets_by_rkey:
                op, tot = open_tickets_by_rkey[tk]
                open_tkt_cnt = max(open_tkt_cnt, op)
                tot_tkt_cnt = max(tot_tkt_cnt, tot)

        sla_cnt = max((sla_deductions_by_rkey.get(tk, (0, 0.0))[0] for tk in r_tokens), default=0)
        sla_ded_amt = max((sla_deductions_by_rkey.get(tk, (0, 0.0))[1] for tk in r_tokens), default=0.0)
        kits_cnt = sum(kits_by_rkey.get(tk, 0) for tk in r_tokens)

        has_pending_cr = bool(p.get("pendingChangeRequest") or p.get("pendingBankChangeRequest"))
        r_reqs = req_by_rid.get(raw_id.lower(), []) or req_by_rid.get(disp_id.lower(), [])
        pending_req_cnt = sum(1 for x in r_reqs if x["status"] == "pending") + (1 if st_code in ("PENDING_APPROVAL", "RESUBMITTED") and not any(x["status"] == "pending" for x in r_reqs) else 0)

        cod_over_limit = cod_limit > 0 and cod_cash >= cod_limit * 0.85
        risk_flags: List[str] = []
        if cod_over_limit:
            risk_flags.append("COD Float Alert")
        if open_tkt_cnt > 0:
            risk_flags.append(f"{open_tkt_cnt} Open Ticket")
        if avg_rating < 4.0:
            risk_flags.append("Low Rating")
        if st_code in ("PERMANENTLY_BLOCKED", "TEMPORARILY_SUSPENDED"):
            risk_flags.append("Restricted")

        # Apply Filters
        if city and city.lower() != "all" and city_val.lower() != city.lower():
            continue
        if pincode and pincode.lower() != "all" and pin_val.lower() != pincode.lower():
            continue
        if fleet and fleet.lower() != "all" and rtype != fleet.lower():
            continue
        if employer_partner_id and employer_partner_id.lower() != "all":
            ep_vars = {v.lower() for v in partner_id_variants(emp_doc, emp_pid)}
            if employer_partner_id.lower() not in ep_vars:
                continue
        if vehicle and vehicle.lower() != "all":
            v_low = vehicle_val.lower()
            vf_low = vehicle.lower()
            if vf_low == "motorbike" and "motor" not in v_low and "bike" not in v_low:
                continue
            elif vf_low == "ev" and "ev" not in v_low and "elect" not in v_low:
                continue
            elif vf_low not in ("motorbike", "ev") and vf_low not in v_low:
                continue
        if live_state and live_state.lower() != "all":
            ls_low = live_state.lower()
            if ls_low == "online" and live_val != "Online":
                continue
            elif ls_low in ("on_delivery", "on delivery") and live_val != "On delivery":
                continue
            elif ls_low == "offline" and live_val != "Offline":
                continue
        if status_filter and status_filter.lower() != "all":
            sf = status_filter.lower()
            if sf == "live_online" and live_val not in ("Online", "On delivery"):
                continue
            elif sf == "active" and st_code != "ACTIVE":
                continue
            elif sf == "pending_review" and st_code not in ("PENDING_APPROVAL", "RESUBMITTED"):
                continue
            elif sf == "resubmitted" and st_code != "RESUBMITTED":
                continue
            elif sf == "suspended" and st_code != "TEMPORARILY_SUSPENDED":
                continue
            elif sf == "blocked" and st_code != "PERMANENTLY_BLOCKED":
                continue
            elif sf == "rejected" and st_code != "REJECTED":
                continue
            elif sf == "disabled" and st_code != "DISABLED":
                continue
        if kyc_status and kyc_status.lower() != "all" and kyc_label.lower() != kyc_status.lower():
            continue
        if q and q.strip():
            ql = q.strip().lower()
            hay = f"{disp_id} {raw_id} {name} {ph10} {city_val} {pin_val} {vehicle_val} {plate_val} {emp_pname}".lower()
            if ql not in hay:
                continue

        # Count into daily trend & cohorts after filter check
        for o, rf, ymd, _ in scoped_orders:
            st_o = _safe_str(o.get("status")).lower()
            is_dlv = st_o in ("delivered", "delivery_otp_verified")
            total_distance_km = round(total_distance_km + float(o.get("distanceKm") or 0.0), 2)
            o_pickup_rider = o.get("pickupRider") if isinstance(o.get("pickupRider"), dict) else {}
            o_delivery_rider = o.get("deliveryRider") if isinstance(o.get("deliveryRider"), dict) else {}
            if _safe_str(o.get("pickupRiderId") or o_pickup_rider.get("id")).lower() in r_tokens:
                pickups_cnt += 1
            if _safe_str(o.get("deliveryRiderId") or o_delivery_rider.get("id")).lower() in r_tokens:
                deliveries_cnt += 1
            if ymd:
                dt_pt = daily_trend_map.setdefault(ymd, {"date": ymd, "orders": 0, "revenue": 0.0, "todayTrips": 0})
                dt_pt["orders"] += 1 if is_dlv or not rf.get("isCancelled") else 0
                if not is_own_fleet and rf.get("isRealizedRevenue"):
                    dt_pt["revenue"] = round(dt_pt["revenue"] + float(rf.get("riderPayout") or 0.0), 2)

        total_pickups += pickups_cnt or scoped_trips
        total_deliveries += delivered_cnt

        photo_url = _safe_str(p.get("profilePhoto") or p.get("selfieUrl") or p.get("photoUrl") or r.get("avatar") or u.get("avatar"))
        reg_ts = _safe_str(p.get("createdAt") or p.get("created_at") or u.get("created_at") or "")
        last_ts = _safe_str(p.get("updatedAt") or u.get("updated_at") or reg_ts)

        row_obj = {
            "id": disp_id,
            "rawId": raw_id,
            "riderId": disp_id,
            "riderType": rtype,
            "fleetLabel": "Partner Own Fleet" if is_own_fleet else "QuickPress Captain",
            "employerPartnerId": format_partner_id(emp_pid) if emp_pid and not emp_pid.startswith("PRT-") else emp_pid,
            "employerPartnerName": emp_pname,
            "name": name,
            "phone": _safe_str(p.get("phone") or u.get("phone") or ph10 or "—"),
            "email": _safe_str(p.get("email") or u.get("email") or "—"),
            "city": city_val,
            "pincode": pin_val,
            "zone": _safe_str(p.get("zone") or f"{city_val} Zone"),
            "vehicle": vehicle_val,
            "plate": plate_val,
            "profilePhoto": photo_url,
            "status": st_code,
            "kycStatus": kyc_label,
            "liveState": live_val,
            "isOnline": live_val in ("Online", "On delivery"),
            "trips": scoped_trips,
            "completedTrips": delivered_cnt,
            "todayTrips": today_trips,
            "lifetimeTrips": sum(1 for o, rf, _, _ in matched_orders if not rf.get("isCancelled") and not rf.get("isRefunded")),
            "todayEarnings": 0.0 if is_own_fleet else today_earnings,
            "lifetimeEarnings": 0.0 if is_own_fleet else round(scoped_earnings if start_ymd or end_ymd else lifetime_earnings, 2),
            "settledPayout": settled_amt,
            "pendingPayout": pending_amt,
            "walletBalance": round(wallet_bal, 2),
            "codCashInHand": round(cod_cash, 2),
            "codLimit": cod_limit,
            "codOverLimit": cod_over_limit,
            "rating": round(avg_rating, 2),
            "reviewsCount": len(rev_scores),
            "openTicketsCount": open_tkt_cnt,
            "totalTicketsCount": tot_tkt_cnt,
            "slaDeductionsCount": sla_cnt,
            "slaDeductionAmount": round(sla_ded_amt, 2),
            "deliveryKitsCount": kits_cnt,
            "pendingRequestsCount": pending_req_cnt,
            "hasPendingChangeRequest": has_pending_cr,
            "riskFlags": risk_flags,
            "distanceKm": round(dist_km, 2),
            "joinedAt": reg_ts[:10] if reg_ts else "—",
            "lastActive": last_ts[:10] if last_ts else "—",
            "resubmittedAt": _safe_str(p.get("resubmittedAt")),
        }
        rows.append(row_obj)

        # Accumulate Cohorts
        fc = fleet_cohorts[rtype]
        fc["count"] += 1
        if st_code == "ACTIVE":
            fc["activeCount"] += 1
        if live_val in ("Online", "On delivery"):
            fc["onlineCount"] += 1
        if live_val == "On delivery":
            fc["onDeliveryCount"] += 1
        fc["trips"] += scoped_trips
        fc["lifetimeEarnings"] = round(fc["lifetimeEarnings"] + row_obj["lifetimeEarnings"], 2)
        fc["todayEarnings"] = round(fc["todayEarnings"] + row_obj["todayEarnings"], 2)
        fc["codCashInHand"] = round(fc["codCashInHand"] + cod_cash, 2)
        fc["settledPayout"] = round(fc["settledPayout"] + settled_amt, 2)
        fc["pendingPayout"] = round(fc["pendingPayout"] + pending_amt, 2)
        fc["ratingSum"] += avg_rating

        v_key = "EV / Electric" if ("ev" in vehicle_val.lower() or "elect" in vehicle_val.lower()) else ("Scooter" if "scoot" in vehicle_val.lower() else ("Store Bike" if "store" in vehicle_val.lower() else "Motorbike"))
        vc = vehicle_cohorts.setdefault(v_key, _empty_cohort_bucket(v_key.lower().replace(" ", "_"), v_key))
        vc["count"] += 1
        if live_val in ("Online", "On delivery"):
            vc["onlineCount"] += 1
        vc["trips"] += scoped_trips
        vc["lifetimeEarnings"] = round(vc["lifetimeEarnings"] + row_obj["lifetimeEarnings"], 2)

        lk = "Restricted" if st_code in ("PERMANENTLY_BLOCKED", "TEMPORARILY_SUSPENDED", "DISABLED") else live_val
        lc = live_cohorts[lk]
        lc["count"] += 1
        lc["trips"] += scoped_trips

        cr = city_rollup.setdefault(city_val, {"city": city_val, "riders": 0, "online": 0, "trips": 0, "earnings": 0.0, "codCash": 0.0})
        cr["riders"] += 1
        if live_val in ("Online", "On delivery"):
            cr["online"] += 1
        cr["trips"] += scoped_trips
        cr["earnings"] = round(cr["earnings"] + row_obj["lifetimeEarnings"], 2)
        cr["codCash"] = round(cr["codCash"] + cod_cash, 2)

    for grp in list(fleet_cohorts.values()) + list(vehicle_cohorts.values()) + list(live_cohorts.values()):
        if grp["count"] > 0:
            grp["avgRating"] = round(grp["ratingSum"] / grp["count"], 2)
        grp.pop("ratingSum", None)

    rows.sort(
        key=lambda x: (
            1 if x["pendingRequestsCount"] > 0 else 0,
            x["todayEarnings"],
            x["lifetimeEarnings"],
            x["trips"],
            x["joinedAt"],
        ),
        reverse=True,
    )

    total_fleet = len(rows)
    captains_cnt = fleet_cohorts["quickpress_fleet"]["count"]
    own_fleet_cnt = fleet_cohorts["partner_own_fleet"]["count"]
    online_cnt = sum(1 for r in rows if r["isOnline"])
    on_deliv_cnt = sum(1 for r in rows if r["liveState"] == "On delivery")
    pending_onboarding_cnt = sum(1 for r in rows if r["status"] in ("PENDING_APPROVAL", "RESUBMITTED"))
    total_trips = sum(r["trips"] for r in rows)
    total_completed = sum(r["completedTrips"] for r in rows)
    total_lifetime_payout = round(sum(r["lifetimeEarnings"] for r in rows), 2)
    total_settled = round(sum(r["settledPayout"] for r in rows), 2)
    total_pending = round(sum(r["pendingPayout"] for r in rows), 2)
    total_today_earnings = round(sum(r["todayEarnings"] for r in rows), 2)
    total_today_trips = sum(r["todayTrips"] for r in rows)
    total_cod_float = round(sum(r["codCashInHand"] for r in rows), 2)
    total_wallet = round(sum(r["walletBalance"] for r in rows), 2)
    sla_watch_cnt = sum(1 for r in rows if len(r["riskFlags"]) > 0)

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
            "fleet": fleet,
            "employerPartnerId": employer_partner_id,
            "vehicle": vehicle,
            "liveState": live_state,
            "status": status_filter,
            "kycStatus": kyc_status,
            "q": q,
        },
        "summary": {
            "totalRiders": total_fleet,
            "captainsCount": captains_cnt,
            "ownFleetCount": own_fleet_cnt,
            "onlineCount": online_cnt,
            "onDeliveryCount": on_deliv_cnt,
            "pendingReviewCount": pending_onboarding_cnt,
            "totalTrips": total_trips,
            "completedTrips": total_completed,
            "totalDistanceKm": round(total_distance_km, 2),
            "lifetimePayout": total_lifetime_payout,
            "settledPayout": total_settled,
            "pendingPayout": total_pending,
            "walletTotal": total_wallet,
            "todayEarnings": total_today_earnings,
            "todayTrips": total_today_trips,
            "codCashInHand": total_cod_float,
            "requestsTotal": req_hist["counts"]["total"],
            "requestsPending": req_hist["counts"]["pending"],
            "requestsApproved": req_hist["counts"]["approved"],
            "requestsRejected": req_hist["counts"]["rejected"],
            "slaWatchCount": sla_watch_cnt,
            "codOverLimitCount": sum(1 for r in rows if r["codOverLimit"]),
            "openTicketsCount": sum(r["openTicketsCount"] for r in rows),
            "restrictedCount": sum(1 for r in rows if r["status"] in ("PERMANENTLY_BLOCKED", "TEMPORARILY_SUSPENDED")),
        },
        "cohorts": {
            "fleetComparison": [fleet_cohorts["quickpress_fleet"], fleet_cohorts["partner_own_fleet"]],
            "vehicleComparison": sorted(vehicle_cohorts.values(), key=lambda x: x["count"], reverse=True),
            "liveComparison": list(live_cohorts.values()),
        },
        "charts": {
            "dailyTrend": sorted(daily_trend_map.values(), key=lambda x: x["date"]),
            "cityBreakdown": sorted(city_rollup.values(), key=lambda x: (x["earnings"], x["trips"], x["riders"]), reverse=True),
            "vehicleBreakdown": [
                {"label": vc["label"], "value": vc["count"], "trips": vc["trips"]}
                for vc in sorted(vehicle_cohorts.values(), key=lambda x: x["count"], reverse=True)
            ],
        },
        "riders": rows,
        "requestsSummary": req_hist["counts"],
        "facets": {
            "cities": sorted(all_cities_set),
            "pincodes": sorted(all_pins_set),
            "employerPartners": [
                {"id": k, "name": v}
                for k, v in sorted(employer_partner_options.items(), key=lambda kv: kv[1])
            ],
        },
    }


async def get_riders_kpi_drilldown(
    kpi_key: str,
    *,
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    city: str = "all",
    pincode: str = "all",
    fleet: str = "all",
    employer_partner_id: str = "all",
    vehicle: str = "all",
    live_state: str = "all",
    status_filter: str = "all",
    kyc_status: str = "all",
    search: str = "",
    limit: int = 300,
) -> Dict[str, Any]:
    key = kpi_key if kpi_key in RIDERS_KPI_META else "total_riders"
    meta = RIDERS_KPI_META[key]
    cmd = await build_riders_command_dataset(
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        city=city,
        pincode=pincode,
        fleet=fleet,
        employer_partner_id=employer_partner_id,
        vehicle=vehicle,
        live_state=live_state,
        status_filter=status_filter,
        kyc_status=kyc_status,
        q=search,
    )

    sm = cmd["summary"]
    riders = cmd["riders"]
    is_count = bool(meta["isCount"])

    headline_val: Any = sm["totalRiders"]
    headline_label = ""
    sub_stats: List[Dict[str, Any]] = []
    summary_groups: List[Dict[str, Any]] = []
    rows_out: List[Dict[str, Any]] = []

    if key == "total_riders":
        headline_val = sm["totalRiders"]
        headline_label = f"{sm['captainsCount']} Captains · {sm['ownFleetCount']} Own-Fleet · {sm['onlineCount']} Online"
        sub_stats = [
            {"label": "QuickPress Captains", "value": sm["captainsCount"]},
            {"label": "Own-Fleet Store Riders", "value": sm["ownFleetCount"]},
            {"label": "Online / On Delivery", "value": f"{sm['onlineCount']} ({sm['onDeliveryCount']} busy)"},
            {"label": "Pending Onboarding", "value": sm["pendingReviewCount"]},
        ]
        summary_groups = [
            {"group": fc["label"], "count": fc["count"], "amount": fc["lifetimeEarnings"]}
            for fc in cmd["cohorts"]["fleetComparison"]
        ]
        rows_out = riders[:limit]
    elif key == "rider_trips_completed":
        headline_val = sm["totalTrips"]
        headline_label = f"{sm['completedTrips']} Delivered · {sm['totalDistanceKm']} km covered"
        sub_stats = [
            {"label": "Scoped Trips", "value": sm["totalTrips"]},
            {"label": "Delivered Handovers", "value": sm["completedTrips"]},
            {"label": "Distance Covered", "value": f"{sm['totalDistanceKm']} km"},
            {"label": "Today Trips", "value": sm["todayTrips"]},
        ]
        summary_groups = [
            {"group": vc["label"], "count": vc["trips"], "amount": vc["lifetimeEarnings"]}
            for vc in cmd["cohorts"]["vehicleComparison"]
        ]
        rows_out = sorted(riders, key=lambda x: (x["trips"], x["completedTrips"]), reverse=True)[:limit]
    elif key == "rider_lifetime_payout":
        headline_val = sm["lifetimePayout"]
        headline_label = f"Settled ₹{sm['settledPayout']:,.2f} · Pending ₹{sm['pendingPayout']:,.2f} · Own-Fleet ₹0"
        sub_stats = [
            {"label": "Total Captain Earnings", "value": f"₹{sm['lifetimePayout']:,.2f}"},
            {"label": "Settled Transfers", "value": f"₹{sm['settledPayout']:,.2f}"},
            {"label": "Pending Settlement", "value": f"₹{sm['pendingPayout']:,.2f}"},
            {"label": "Current Wallet Total", "value": f"₹{sm['walletTotal']:,.2f}"},
        ]
        summary_groups = [
            {"group": fc["label"], "count": fc["trips"], "amount": fc["lifetimeEarnings"]}
            for fc in cmd["cohorts"]["fleetComparison"]
        ]
        rows_out = sorted(riders, key=lambda x: (x["lifetimeEarnings"], x["pendingPayout"]), reverse=True)[:limit]
    elif key == "rider_today_earnings":
        headline_val = sm["todayEarnings"]
        headline_label = f"IST Today: {sm['todayTrips']} Trips · COD Float ₹{sm['codCashInHand']:,.2f}"
        sub_stats = [
            {"label": "IST Today Earnings", "value": f"₹{sm['todayEarnings']:,.2f}"},
            {"label": "IST Today Trips", "value": sm["todayTrips"]},
            {"label": "COD Cash-in-Hand", "value": f"₹{sm['codCashInHand']:,.2f}"},
            {"label": "Online Now", "value": sm["onlineCount"]},
        ]
        summary_groups = [
            {"group": fc["label"], "count": fc["onlineCount"], "amount": fc["todayEarnings"]}
            for fc in cmd["cohorts"]["fleetComparison"]
        ]
        rows_out = sorted(riders, key=lambda x: (x["todayEarnings"], x["codCashInHand"], x["todayTrips"]), reverse=True)[:limit]
    elif key == "rider_requests_queue":
        reqs = await get_rider_requests_history(fleet_filter=fleet, q=search)
        headline_val = reqs["counts"]["pending"]
        headline_label = f"{reqs['counts']['approved']} Approved · {reqs['counts']['rejected']} Rejected · {reqs['counts']['ownFleetCount']} Own-Fleet"
        sub_stats = [
            {"label": "Pending Queue", "value": reqs["counts"]["pending"]},
            {"label": "Approved History", "value": reqs["counts"]["approved"]},
            {"label": "Rejected History", "value": reqs["counts"]["rejected"]},
            {"label": "Total Audit Events", "value": reqs["counts"]["total"]},
        ]
        summary_groups = [
            {"group": "QuickPress Captains", "count": reqs["counts"]["captainCount"], "amount": 0},
            {"group": "Own-Fleet Riders", "count": reqs["counts"]["ownFleetCount"], "amount": 0},
        ]
        rows_out = reqs["items"][:limit]
    else:  # rider_cod_sla_compliance
        flagged = [r for r in riders if len(r["riskFlags"]) > 0 or r["openTicketsCount"] > 0 or r["slaDeductionsCount"] > 0]
        headline_val = len(flagged)
        headline_label = f"{sm['codOverLimitCount']} Over COD Limit · {sm['openTicketsCount']} Open Tickets · {sm['restrictedCount']} Suspended/Blocked"
        sub_stats = [
            {"label": "Flagged Riders", "value": len(flagged)},
            {"label": "COD Limit Alerts", "value": sm["codOverLimitCount"]},
            {"label": "Open Support Tickets", "value": sm["openTicketsCount"]},
            {"label": "Suspended / Blocked", "value": sm["restrictedCount"]},
        ]
        summary_groups = [
            {"group": "COD Limit Alerts", "count": sm["codOverLimitCount"], "amount": sm["codCashInHand"]},
            {"group": "Open Support Tickets", "count": sm["openTicketsCount"], "amount": 0},
            {"group": "Suspended / Blocked", "count": sm["restrictedCount"], "amount": 0},
        ]
        rows_out = flagged[:limit]

    day_breakdown = [
        {"date": d["date"], "count": int(d["orders"]), "amount": round(float(d["revenue"]), 2)}
        for d in cmd["charts"]["dailyTrend"]
    ]
    city_breakdown = [
        {"group": c["city"], "count": int(c["riders"]), "amount": round(float(c["earnings"]), 2)}
        for c in cmd["charts"]["cityBreakdown"]
    ]

    return {
        "ok": True,
        "kpiKey": key,
        "meta": meta,
        "filtersApplied": cmd["filtersApplied"],
        "headlineValue": headline_val,
        "headlineLabel": headline_label,
        "isCountHeadline": is_count,
        "subStats": sub_stats,
        "components": [],
        "summaryGroups": summary_groups,
        "dayBreakdown": day_breakdown,
        "cityBreakdown": city_breakdown,
        "rows": rows_out,
        "facets": cmd["facets"],
    }

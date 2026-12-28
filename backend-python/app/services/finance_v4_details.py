"""QuickPress Finance V4 Deep-Dive Services.

Provides single-source detail endpoints for:
- Today Payouts Disbursal Queue (7-day matured partners + 1-day T+1 matured captains)
- Partner 360 Finance Dossier (orders, 7-day cycle maturity, UTR disbursals, wallet)
- Rider 360 Finance Dossier (trips, 1-day cycle maturity, COD collections & deposits, UTR disbursals)
- Global Cross-App Latest Transactions Feed (Orders, Wallets, COD, Payouts, Memberships, Tax)
- Scope Breakdown Detail (Area/PIN, City, or Day drilldown)
- Admin Verified Rider COD Deposit Recorder
"""

from __future__ import annotations

from datetime import datetime, timezone
import uuid
from typing import Any, Dict, List

from fastapi import HTTPException, status

from app.core.redis_cache import hybrid_cache
from app.db.admin_repositories import AdminAuditRepository, now_iso
from app.db.client import database
from app.services.finance_precision import paise_to_inr, sum_paise, to_paise
from app.services.finance_v2_overview import (
    FinanceV2Filters,
    build_finance_v2_dataset,
    to_ist_date_str,
)
from app.services.finance_v4_rosters import canon_partner_key, canon_rider_key


async def get_finance_v2_today_payouts(
    filters: FinanceV2Filters,
    *,
    scope: str = "strict_today",
) -> Dict[str, Any]:
    ds = await build_finance_v2_dataset(filters)
    partners_roster: List[Dict[str, Any]] = ds["partnerPayoutRoster"]
    riders_roster: List[Dict[str, Any]] = ds["riderPayoutRoster"]
    today_ymd = ds["todayYmd"]

    scope_norm = (
        "all_matured"
        if str(scope or "").strip().lower() in ("all_matured", "all", "overdue", "with_overdue")
        else "strict_today"
    )

    valid_riders = [r for r in riders_roster if not r.get("isUnassignedPlaceholder")]
    unassigned_accrual = paise_to_inr(
        sum_paise(r["maturedPayable"] for r in riders_roster if r.get("isUnassignedPlaceholder"))
    )

    strict_partners = [p for p in partners_roster if p["dueStrictlyToday"] > 0.01]
    strict_riders = [r for r in valid_riders if r["dueStrictlyToday"] > 0.01]
    overdue_partners = [p for p in partners_roster if p["overdueBacklog"] > 0.01]
    overdue_riders = [r for r in valid_riders if r["overdueBacklog"] > 0.01]
    all_matured_partners = [p for p in partners_roster if p["maturedPayable"] > 0.01]
    all_matured_riders = [r for r in valid_riders if r["maturedPayable"] > 0.01]

    strict_partner_amt = paise_to_inr(sum_paise(p["dueStrictlyToday"] for p in strict_partners))
    strict_rider_amt = paise_to_inr(sum_paise(r["dueStrictlyToday"] for r in strict_riders))
    strict_total_amt = paise_to_inr(to_paise(strict_partner_amt) + to_paise(strict_rider_amt))

    overdue_partner_amt = paise_to_inr(sum_paise(p["overdueBacklog"] for p in overdue_partners))
    overdue_rider_amt = paise_to_inr(sum_paise(r["overdueBacklog"] for r in overdue_riders))
    overdue_total_amt = paise_to_inr(to_paise(overdue_partner_amt) + to_paise(overdue_rider_amt))

    all_matured_partner_amt = paise_to_inr(sum_paise(p["maturedPayable"] for p in all_matured_partners))
    all_matured_rider_amt = paise_to_inr(sum_paise(r["maturedPayable"] for r in all_matured_riders))
    all_matured_total_amt = paise_to_inr(to_paise(all_matured_partner_amt) + to_paise(all_matured_rider_amt))

    if scope_norm == "strict_today":
        partners_due = [
            {**p, "queuePayableAmount": p["dueStrictlyToday"], "queueOrderIds": p["dueStrictlyTodayOrderIds"]}
            for p in strict_partners
        ]
        riders_due = [
            {**r, "queuePayableAmount": r["dueStrictlyToday"], "queueOrderIds": r["dueStrictlyTodayOrderIds"]}
            for r in strict_riders
        ]
        partner_due_amt = strict_partner_amt
        rider_due_amt = strict_rider_amt
        total_due_today = strict_total_amt
    else:
        partners_due = [
            {**p, "queuePayableAmount": p["maturedPayable"], "queueOrderIds": p["maturedOrderIds"]}
            for p in all_matured_partners
        ]
        riders_due = [
            {**r, "queuePayableAmount": r["maturedPayable"], "queueOrderIds": r["maturedOrderIds"]}
            for r in all_matured_riders
        ]
        partner_due_amt = all_matured_partner_amt
        rider_due_amt = all_matured_rider_amt
        total_due_today = all_matured_total_amt

    return {
        "ok": True,
        "scope": scope_norm,
        "todayYmd": today_ymd,
        "partnerCycleDays": ds["partnerCycleDays"],
        "riderCycleDays": ds["riderCycleDays"],
        "filtersApplied": ds["filtersApplied"],
        "availableCities": ds["availableCities"],
        "availableAreas": ds["availableAreas"],
        "availablePincodes": ds["availablePincodes"],
        "summary": {
            "scope": scope_norm,
            "totalDueToday": total_due_today,
            "partnerDueToday": partner_due_amt,
            "riderDueToday": rider_due_amt,
            "partnersDueCount": len(partners_due),
            "ridersDueCount": len(riders_due),
            "strictTodayAmount": strict_total_amt,
            "strictTodayPartnerDue": strict_partner_amt,
            "strictTodayRiderDue": strict_rider_amt,
            "strictTodayPartnerCount": len(strict_partners),
            "strictTodayRiderCount": len(strict_riders),
            "overdueBacklogAmount": overdue_total_amt,
            "overduePartnerAmount": overdue_partner_amt,
            "overdueRiderAmount": overdue_rider_amt,
            "overduePartnerCount": len(overdue_partners),
            "overdueRiderCount": len(overdue_riders),
            "unassignedAccrualAmount": unassigned_accrual,
            "partnerAccruing": ds["kpis"]["today_payouts"]["partnerAccruing"],
            "riderAccruing": ds["kpis"]["today_payouts"]["riderAccruing"],
            "settledTodayAmount": ds["kpis"]["today_payouts"]["settledToday"],
            "settledTodayCount": 0,
        },
        "partnersDue": partners_due,
        "partnersAccruing": [],
        "ridersDue": riders_due,
        "ridersAccruing": [],
        "settledToday": [],
    }


async def get_finance_v2_partner_detail(
    partner_id: str,
    filters: FinanceV2Filters,
) -> Dict[str, Any]:
    ds = await build_finance_v2_dataset(filters)
    target_pk = canon_partner_key(partner_id)
    summary_row = next(
        (
            p
            for p in ds["partnerPayoutRoster"]
            if p["partnerKey"] == target_pk or p["partnerId"] == partner_id
        ),
        None,
    )
    if not summary_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Partner '{partner_id}' not found")

    orders = [
        eo
        for eo in ds["evaluatedOrders"]
        if eo.get("hasFinancialMovement")
        and (canon_partner_key(str(eo.get("partnerId") or "")) == target_pk or str(eo.get("partnerId") or "") == partner_id)
    ]
    orders.sort(key=lambda r: str(r.get("createdAt") or ""), reverse=True)

    order_rows = []
    for eo in orders:
        fin = eo["financials"]
        tb = eo["taxBreakdown"]
        order_rows.append({
            "orderId": eo["orderId"],
            "orderCode": eo["orderCode"],
            "date": eo["ymd"],
            "maturityDate": eo.get("maturityYmd") or eo["ymd"],
            "unlockDate": eo.get("partnerUnlockDate") or "",
            "matured": bool(eo.get("partnerMatured")),
            "status": eo["status"],
            "isRealized": fin["isRealizedRevenue"],
            "isRefunded": eo["isPaidRefund"],
            "refundAmount": eo["refundAmount"],
            "paymentMode": eo["paymentMode"].upper(),
            "customerName": eo["customerName"],
            "area": eo["area"],
            "pincode": eo["pincode"],
            "itemsSubtotal": fin["itemsSubtotal"],
            "customerPaid": fin["grandTotal"] if fin["isRealizedRevenue"] else 0.0,
            "commission": fin["platformCommission"],
            "commissionGst": tb["commissionGst"],
            "tcs": tb["tcs"],
            "tds": tb["tds"],
            "partnerNetPayout": fin["partnerPayout"] if fin["isRealizedRevenue"] else 0.0,
            "settledAmount": eo["partnerSettledAmount"],
            "pendingAmount": eo["partnerPendingAmount"],
            "settled": eo["partnerSettled"],
            "utr": eo["settlementUtr"],
        })

    disbursals = [
        {
            "id": str(d.get("_id") or d.get("id") or ""),
            "amount": round(float(d.get("amount") or 0.0), 2),
            "utr": str(d.get("utr") or ""),
            "mode": str(d.get("mode") or "IMPS"),
            "notes": str(d.get("notes") or ""),
            "status": str(d.get("status") or "PAID"),
            "paidAt": str(d.get("paidAt") or d.get("createdAt") or ""),
            "paidBy": str(d.get("paidBy") or ""),
            "orderIds": d.get("orderIds") or [],
        }
        for d in (ds.get("disbursalsRaw") or [])
        if str(d.get("entityType") or "partner").lower() == "partner"
        and (canon_partner_key(str(d.get("entityId") or "")) == target_pk or str(d.get("entityId") or "") == partner_id)
    ]
    disbursals.sort(key=lambda x: str(x["paidAt"]), reverse=True)

    wallet_txns = [
        tx
        for tx in ds["globalTransactions"]
        if tx["entityType"] == "partner"
        and (canon_partner_key(tx["entityId"]) == target_pk or canon_partner_key(tx["partnerId"]) == target_pk)
    ][:80]

    return {
        "ok": True,
        "partner": summary_row,
        "orders": order_rows,
        "disbursals": disbursals,
        "walletTransactions": wallet_txns,
        "partnerCycleDays": ds["partnerCycleDays"],
    }


async def get_finance_v2_rider_detail(
    rider_id: str,
    filters: FinanceV2Filters,
) -> Dict[str, Any]:
    ds = await build_finance_v2_dataset(filters)
    target_rk = canon_rider_key(rider_id, ds["riderById"].get(rider_id))
    summary_row = next(
        (
            r
            for r in ds["riderPayoutRoster"]
            if r["riderKey"] == target_rk or r["riderId"] == rider_id
        ),
        None,
    )
    if not summary_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Rider '{rider_id}' not found")

    trips = [
        eo
        for eo in ds["evaluatedOrders"]
        if eo.get("hasFinancialMovement")
        and (
            canon_rider_key(str(eo.get("riderId") or ""), ds["riderById"].get(str(eo.get("riderId") or ""))) == target_rk
            or str(eo.get("riderId") or "") == rider_id
        )
    ]
    trips.sort(key=lambda r: str(r.get("createdAt") or ""), reverse=True)

    trip_rows = []
    for eo in trips:
        fin = eo["financials"]
        trip_rows.append({
            "orderId": eo["orderId"],
            "orderCode": eo["orderCode"],
            "date": eo["ymd"],
            "maturityDate": eo.get("maturityYmd") or eo["ymd"],
            "unlockDate": eo.get("riderUnlockDate") or "",
            "matured": bool(eo.get("riderMatured")),
            "status": eo["status"],
            "isRealized": fin["isRealizedRevenue"],
            "paymentMode": eo["paymentMode"].upper(),
            "customerName": eo["customerName"],
            "partnerName": eo["partnerName"],
            "area": eo["area"],
            "pincode": eo["pincode"],
            "customerPaid": fin["grandTotal"] if fin["isRealizedRevenue"] else 0.0,
            "riderNetPayout": fin["riderPayout"] if (fin["isRealizedRevenue"] and not eo.get("usesOwnRiders")) else 0.0,
            "settledAmount": eo["riderSettledAmount"],
            "pendingAmount": eo["riderPendingAmount"],
            "settled": eo["riderSettled"],
            "utr": eo["riderSettlementUtr"],
        })

    cod_collections = [
        c
        for c in ds["codRows"]
        if c["riderKey"] == target_rk or c["riderId"] == rider_id
    ]
    cod_deposits = [
        d
        for d in ds["codDepositEvents"]
        if d["riderKey"] == target_rk or d["riderId"] == rider_id
    ]
    disbursals = [
        {
            "id": str(d.get("_id") or d.get("id") or ""),
            "amount": round(float(d.get("amount") or 0.0), 2),
            "utr": str(d.get("utr") or ""),
            "mode": str(d.get("mode") or "IMPS"),
            "notes": str(d.get("notes") or ""),
            "status": str(d.get("status") or "PAID"),
            "paidAt": str(d.get("paidAt") or d.get("createdAt") or ""),
            "paidBy": str(d.get("paidBy") or ""),
            "orderIds": d.get("orderIds") or [],
        }
        for d in (ds.get("disbursalsRaw") or [])
        if str(d.get("entityType") or "").lower() == "rider"
        and (canon_rider_key(str(d.get("entityId") or ""), ds["riderById"].get(str(d.get("entityId") or ""))) == target_rk or str(d.get("entityId") or "") == rider_id)
    ]
    disbursals.sort(key=lambda x: str(x["paidAt"]), reverse=True)

    return {
        "ok": True,
        "rider": summary_row,
        "trips": trip_rows,
        "codCollections": cod_collections,
        "codDeposits": cod_deposits,
        "disbursals": disbursals,
        "riderCycleDays": ds["riderCycleDays"],
    }


async def get_finance_v2_global_transactions(
    filters: FinanceV2Filters,
    *,
    source_app: str = "all",
    search: str = "",
    limit: int = 250,
) -> Dict[str, Any]:
    ds = await build_finance_v2_dataset(filters)
    all_txs: List[Dict[str, Any]] = ds["globalTransactions"]

    source_counts: Dict[str, int] = {"all": len(all_txs)}
    for t in all_txs:
        src = str(t.get("sourceApp") or "Other")
        source_counts[src] = source_counts.get(src, 0) + 1

    filtered = all_txs
    if source_app and source_app.lower() != "all":
        sa_l = source_app.strip().lower()
        filtered = [t for t in filtered if str(t.get("sourceApp") or "").lower() == sa_l]

    q = search.strip().lower()
    if q:
        filtered = [
            t
            for t in filtered
            if q
            in " ".join(
                str(t.get(k) or "")
                for k in (
                    "txId",
                    "orderCode",
                    "title",
                    "eventType",
                    "actorName",
                    "counterpartyName",
                    "city",
                    "area",
                    "pincode",
                    "reference",
                    "paymentMode",
                )
            ).lower()
        ]

    total = len(filtered)
    sliced = filtered[: max(1, min(limit, 500))]
    return {
        "ok": True,
        "filtersApplied": ds["filtersApplied"],
        "sourceCounts": source_counts,
        "rows": sliced,
        "totalRows": total,
    }


async def get_finance_v2_scope_detail(filters: FinanceV2Filters) -> Dict[str, Any]:
    ds = await build_finance_v2_dataset(filters)
    return {
        "ok": True,
        "filtersApplied": ds["filtersApplied"],
        "kpis": ds["kpis"],
        "orderAuditSummary": ds["orderAuditSummary"],
        "orders": ds["orderAuditRows"][:300],
        "partners": [p for p in ds["partnerPayoutRoster"] if p["hasActivity"]],
        "riders": [r for r in ds["riderPayoutRoster"] if r["hasActivity"]],
        "codDeposits": ds["codDepositEvents"][:100],
        "transactions": ds["globalTransactions"][:150],
    }


async def record_finance_v2_cod_deposit(
    body: Dict[str, Any],
    admin_id: str,
) -> Dict[str, Any]:
    rider_id = str(body.get("riderId") or "").strip()
    amount = round(float(body.get("amount") or 0.0), 2)
    mode = str(body.get("mode") or "CASH_HUB").strip().upper()
    reference = str(body.get("reference") or body.get("utr") or "").strip()
    notes = str(body.get("notes") or "Admin verified Captain COD deposit").strip()

    if not rider_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="riderId is required")
    if amount <= 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Deposit amount must be > 0")
    if mode not in ("CASH_HUB", "CASH", "UPI", "IMPS", "NEFT", "RAZORPAY_UPI", "BANK"):
        mode = "CASH_HUB"
    if not reference:
        reference = f"COD-DEP-{uuid.uuid4().hex[:8].upper()}"

    rdr = (
        await database.find_one("rider_profiles", {"_id": rider_id})
        or await database.find_one("rider_profiles", {"riderId": rider_id})
        or await database.find_one("riders", {"_id": rider_id})
        or {}
    )
    resolved_rid = str(rdr.get("_id") or rider_id)
    rider_name = str(rdr.get("fullName") or rdr.get("name") or resolved_rid)
    city = str(rdr.get("city") or "Kasganj")
    now_str = now_iso()
    dep_id = f"cdep-{uuid.uuid4().hex[:10]}"

    doc = {
        "_id": dep_id,
        "id": dep_id,
        "riderId": resolved_rid,
        "rider_id": resolved_rid,
        "riderName": rider_name,
        "city": city,
        "amount": amount,
        "depositedAmount": amount,
        "mode": mode,
        "reference": reference,
        "notes": notes,
        "status": "verified",
        "verifiedBy": admin_id,
        "verifiedAt": now_str,
        "createdAt": now_str,
    }
    await database.insert_one("cod_deposits", doc)

    # Safely reduce rider_profiles.cashInHand if tracked directly on profile
    if rdr and rdr.get("cashInHand") is not None:
        new_cash = max(0.0, round(float(rdr.get("cashInHand") or 0.0) - amount, 2))
        await database.update_one("rider_profiles", {"_id": resolved_rid}, {"$set": {"cashInHand": new_cash}})

    await AdminAuditRepository().log(
        actor=admin_id,
        action="finance.cod_deposit_recorded",
        target=f"rider:{resolved_rid}",
        meta={
            "permissionType": "payment",
            "city": city,
            "amount": amount,
            "mode": mode,
            "reference": reference,
        },
    )
    await hybrid_cache.delete_pattern("finance:*")
    return {"ok": True, "deposit": doc}


"""Fresh QuickPress Finance V2 API Router (/api/finance-v2/*)."""

from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.core.deps import require_roles
from app.core.redis_cache import hybrid_cache
from app.db.client import database
from app.models.user import Role, User
from app.services.finance_v2_drilldown import (
    get_finance_v2_kpi_drilldown,
    get_finance_v2_order_audit,
)
from app.services.finance_v2_overview import FinanceV2Filters, build_finance_v2_dataset
from app.services.finance_v4_details import (
    get_finance_v2_global_transactions,
    get_finance_v2_partner_detail,
    get_finance_v2_rider_detail,
    get_finance_v2_scope_detail,
    get_finance_v2_today_payouts,
    record_finance_v2_cod_deposit,
)
from app.services.unified_finance_service import unified_finance_service

router = APIRouter(prefix="/finance-v2", tags=["finance-v2"])


def _make_filters(
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    city: str = "all",
    area: str = "all",
    pincode: str = "all",
    partner_track: str = "all",
    payment_mode: str = "all",
    partner_id: str = "all",
    rider_id: str = "all",
) -> FinanceV2Filters:
    return FinanceV2Filters(
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        city=city,
        area=area,
        pincode=pincode,
        partner_track=partner_track,
        payment_mode=payment_mode,
        partner_id=partner_id,
        rider_id=rider_id,
    )


async def _invalidate_finance_caches() -> None:
    try:
        unified_finance_service._rules_cache = None
        await hybrid_cache.delete_pattern("finance:*")
    except Exception:
        pass


@router.get("/overview", summary="One-View Business Position (18 KPIs + P&L Waterfall + Daily, City & Area Tables)")
async def finance_v2_overview(
    timeframe: str = Query(default="all"),
    date_from: Optional[str] = Query(default=None),
    date_to: Optional[str] = Query(default=None),
    city: str = Query(default="all"),
    area: str = Query(default="all"),
    pincode: str = Query(default="all"),
    partner_track: str = Query(default="all"),
    payment_mode: str = Query(default="all"),
    partner_id: str = Query(default="all"),
    rider_id: str = Query(default="all"),
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    filters = _make_filters(
        timeframe, date_from, date_to, city, area, pincode, partner_track, payment_mode, partner_id, rider_id
    )
    ds = await build_finance_v2_dataset(filters)
    return {
        "ok": True,
        "todayYmd": ds["todayYmd"],
        "partnerCycleDays": ds["partnerCycleDays"],
        "riderCycleDays": ds["riderCycleDays"],
        "filtersApplied": ds["filtersApplied"],
        "availableCities": ds["availableCities"],
        "availableAreas": ds["availableAreas"],
        "availablePincodes": ds["availablePincodes"],
        "availablePartners": ds["availablePartners"],
        "availableRiders": ds["availableRiders"],
        "kpis": ds["kpis"],
        "pnlWaterfall": ds["pnlWaterfall"],
        "dayWise": ds["dayWise"],
        "cityWise": ds["cityWise"],
        "areaWise": ds["areaWise"],
        "orderAuditSummary": ds["orderAuditSummary"],
        "globalTransactions": ds["globalTransactions"][:120],
    }


@router.get("/order-audit", summary="Paisa-by-Paisa Per-Order Zero-Sum Audit Ledger")
async def finance_v2_order_audit(
    timeframe: str = Query(default="all"),
    date_from: Optional[str] = Query(default=None),
    date_to: Optional[str] = Query(default=None),
    city: str = Query(default="all"),
    area: str = Query(default="all"),
    pincode: str = Query(default="all"),
    partner_track: str = Query(default="all"),
    payment_mode: str = Query(default="all"),
    partner_id: str = Query(default="all"),
    rider_id: str = Query(default="all"),
    search: str = Query(default=""),
    only_unbalanced: bool = Query(default=False),
    limit: int = Query(default=300, ge=1, le=500),
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    filters = _make_filters(
        timeframe, date_from, date_to, city, area, pincode, partner_track, payment_mode, partner_id, rider_id
    )
    return await get_finance_v2_order_audit(filters, search=search, only_unbalanced=only_unbalanced, limit=limit)


@router.get("/kpi/{kpi_key}", summary="End-to-End KPI Drill-Down & Audit Rows")
async def finance_v2_kpi_detail(
    kpi_key: str,
    timeframe: str = Query(default="all"),
    date_from: Optional[str] = Query(default=None),
    date_to: Optional[str] = Query(default=None),
    city: str = Query(default="all"),
    area: str = Query(default="all"),
    pincode: str = Query(default="all"),
    partner_track: str = Query(default="all"),
    payment_mode: str = Query(default="all"),
    partner_id: str = Query(default="all"),
    rider_id: str = Query(default="all"),
    search: str = Query(default=""),
    limit: int = Query(default=200, ge=1, le=500),
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    filters = _make_filters(
        timeframe, date_from, date_to, city, area, pincode, partner_track, payment_mode, partner_id, rider_id
    )
    return await get_finance_v2_kpi_drilldown(kpi_key, filters, search=search, limit=limit)


@router.get("/rules", summary="Get Clean Active Finance Rules")
async def finance_v2_get_rules(
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    rules = await unified_finance_service.get_active_rules(force_refresh=True)
    logs = await database.find_many("financial_audit_logs", {})
    logs.sort(key=lambda x: str(x.get("timestamp", "")), reverse=True)
    return {"ok": True, "rules": rules, "auditLogs": logs[:25]}


@router.put("/rules", summary="Save Fresh Finance Rules & Sync Across Apps")
async def finance_v2_update_rules(
    body: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    new_rules = body.get("rules") or body
    reason = str(body.get("reason") or "Fresh Finance Rules Update")
    admin_id = str(getattr(user, "id", None) or getattr(user, "email", None) or "super_admin")
    res = await unified_finance_service.update_rules(new_rules=new_rules, admin_id=admin_id, reason=reason)
    await _invalidate_finance_caches()
    return res


@router.get("/tax-rules", summary="Get Statutory Indian GST, TCS, TDS & Compliance Tax Rules")
async def finance_v2_get_tax_rules(
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    tax_rules = await unified_finance_service.get_tax_rules()
    logs = await database.find_many("financial_audit_logs", {})
    tax_logs = [
        l for l in logs
        if "tax" in str(l.get("reason") or "").lower()
        or isinstance((l.get("newRules") or {}).get("gst"), dict)
    ]
    tax_logs.sort(key=lambda x: str(x.get("timestamp", "")), reverse=True)
    return {"ok": True, "taxRules": tax_rules, "auditLogs": tax_logs[:25]}


@router.put("/tax-rules", summary="Save Statutory Tax Rules Partially Without Overwriting Commercial Pricing")
async def finance_v2_update_tax_rules(
    body: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    reason = str(body.get("reason") or "Tax Rules & Statutory Compliance Update")
    admin_id = str(getattr(user, "id", None) or getattr(user, "email", None) or "super_admin")
    res = await unified_finance_service.update_tax_rules(tax_payload=body, admin_id=admin_id, reason=reason)
    await _invalidate_finance_caches()
    return res


@router.post("/tax-rules/simulate", summary="Simulate GST PoS, Sec 52 TCS, Sec 194-O TDS & Sec 34 Credit Notes")
async def finance_v2_simulate_tax(
    body: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    return await unified_finance_service.simulate_tax_compliance(body)


@router.post("/rules/simulate", summary="Live Checkout & Profit Split Simulator")
async def finance_v2_simulate(
    body: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    subtotal = float(body.get("itemsSubtotal") or 499.0)
    items = body.get("items") or [{"name": "Wash & Iron Order", "price": subtotal, "quantity": 1}]
    distance_km = float(body.get("distanceKm") or 2.5)
    coupon_discount = float(body.get("couponDiscount") or 0.0)
    is_express = bool(body.get("isExpress", False))
    is_member = bool(body.get("isMember", False))
    partner_type = str(body.get("partnerType") or "independent")
    is_gst_registered = bool(body.get("isGstRegistered", False))
    uses_own_riders = bool(body.get("usesOwnRiders", False))
    custom_rate = body.get("customCommissionPct")
    sim_partner_doc = {
        "id": "sim-partner",
        "partnerType": partner_type,
        "gstRegistrationType": "regular" if is_gst_registered else "unregistered",
        "usesOwnRiders": uses_own_riders,
        "deliveryFleetMode": "partner_own_fleet" if uses_own_riders else "quickpress",
        **({"customCommissionRate": float(custom_rate) / 100.0} if custom_rate is not None else {}),
    }
    quote = await unified_finance_service.calculate_checkout_price(
        items=items,
        distance_km=distance_km,
        coupon_discount=coupon_discount,
        is_express=is_express,
        is_member=is_member,
        partner_commission_rate=float(custom_rate) / 100.0 if custom_rate is not None else None,
        partner_doc=sim_partner_doc,
        include_internal_guard=True,
    )
    return {"ok": True, "quote": quote}


@router.get("/transactions", summary="Global Cross-App Financial Transactions Stream")
async def finance_v2_transactions(
    timeframe: str = Query(default="all"),
    date_from: Optional[str] = Query(default=None),
    date_to: Optional[str] = Query(default=None),
    city: str = Query(default="all"),
    area: str = Query(default="all"),
    pincode: str = Query(default="all"),
    partner_track: str = Query(default="all"),
    payment_mode: str = Query(default="all"),
    partner_id: str = Query(default="all"),
    rider_id: str = Query(default="all"),
    source_app: str = Query(default="all"),
    search: str = Query(default=""),
    limit: int = Query(default=250, ge=1, le=500),
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    filters = _make_filters(
        timeframe, date_from, date_to, city, area, pincode, partner_track, payment_mode, partner_id, rider_id
    )
    return await get_finance_v2_global_transactions(filters, source_app=source_app, search=search, limit=limit)


@router.get("/today-payouts", summary="Today Matured Partner (7-Day) & Captain (1-Day T+1) Payout Queue")
async def finance_v2_today_payouts(
    timeframe: str = Query(default="all"),
    date_from: Optional[str] = Query(default=None),
    date_to: Optional[str] = Query(default=None),
    city: str = Query(default="all"),
    area: str = Query(default="all"),
    pincode: str = Query(default="all"),
    partner_track: str = Query(default="all"),
    payment_mode: str = Query(default="all"),
    partner_id: str = Query(default="all"),
    rider_id: str = Query(default="all"),
    scope: str = Query(default="strict_today"),
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    filters = _make_filters(
        timeframe, date_from, date_to, city, area, pincode, partner_track, payment_mode, partner_id, rider_id
    )
    return await get_finance_v2_today_payouts(filters, scope=scope)


@router.get("/partner/{partner_id}", summary="Partner 360 Finance & 7-Day Cycle Dossier")
async def finance_v2_partner_detail(
    partner_id: str,
    timeframe: str = Query(default="all"),
    date_from: Optional[str] = Query(default=None),
    date_to: Optional[str] = Query(default=None),
    city: str = Query(default="all"),
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    filters = _make_filters(timeframe=timeframe, date_from=date_from, date_to=date_to, city=city)
    return await get_finance_v2_partner_detail(partner_id, filters)


@router.get("/rider/{rider_id}", summary="Captain 360 Earnings, COD Deposits & 1-Day Payout Dossier")
async def finance_v2_rider_detail(
    rider_id: str,
    timeframe: str = Query(default="all"),
    date_from: Optional[str] = Query(default=None),
    date_to: Optional[str] = Query(default=None),
    city: str = Query(default="all"),
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    filters = _make_filters(timeframe=timeframe, date_from=date_from, date_to=date_to, city=city)
    return await get_finance_v2_rider_detail(rider_id, filters)


@router.get("/scope-detail", summary="Scoped Area/PIN, City, or Day Full Financial Detail")
async def finance_v2_scope_detail(
    timeframe: str = Query(default="all"),
    date_from: Optional[str] = Query(default=None),
    date_to: Optional[str] = Query(default=None),
    city: str = Query(default="all"),
    area: str = Query(default="all"),
    pincode: str = Query(default="all"),
    partner_track: str = Query(default="all"),
    payment_mode: str = Query(default="all"),
    partner_id: str = Query(default="all"),
    rider_id: str = Query(default="all"),
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    filters = _make_filters(
        timeframe, date_from, date_to, city, area, pincode, partner_track, payment_mode, partner_id, rider_id
    )
    return await get_finance_v2_scope_detail(filters)


@router.get("/payouts", summary="Partner Payables, Rider Payables, COD Vault & Bank Accounts")
async def finance_v2_payouts(
    timeframe: str = Query(default="all"),
    date_from: Optional[str] = Query(default=None),
    date_to: Optional[str] = Query(default=None),
    city: str = Query(default="all"),
    area: str = Query(default="all"),
    pincode: str = Query(default="all"),
    partner_track: str = Query(default="all"),
    payment_mode: str = Query(default="all"),
    partner_id: str = Query(default="all"),
    rider_id: str = Query(default="all"),
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    ds = await build_finance_v2_dataset(
        _make_filters(timeframe, date_from, date_to, city, area, pincode, partner_track, payment_mode, partner_id, rider_id)
    )
    return {
        "ok": True,
        "cycle": {
            "todayYmd": ds["todayYmd"],
            "partnerCycleDays": ds["partnerCycleDays"],
            "riderCycleDays": ds["riderCycleDays"],
            "payoutDay": "7-Day Rolling (Partners) · 1-Day T+1 (Captains)",
        },
        "availableCities": ds["availableCities"],
        "availableAreas": ds["availableAreas"],
        "availablePincodes": ds["availablePincodes"],
        "availablePartners": ds["availablePartners"],
        "availableRiders": ds["availableRiders"],
        "summary": {
            "partner": ds["kpis"]["partner_payout"],
            "rider": ds["kpis"]["rider_payout"],
            "cashBank": ds["kpis"]["cash_bank"],
            "todayPayouts": ds["kpis"]["today_payouts"],
            "codVault": ds["kpis"]["cod_vault"],
        },
        "partners": ds["partnerPayoutRoster"],
        "riders": ds["riderPayoutRoster"],
        "codVault": ds["codRows"],
        "codDepositEvents": ds["codDepositEvents"],
        "riderCodSummary": ds["riderCodSummary"],
        "bankAccounts": ds["bankRows"],
    }


@router.post("/cod/record-deposit", summary="Record & Verify Captain COD Cash / UPI Deposit")
async def finance_v2_record_cod_deposit(
    body: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    admin_id = str(getattr(user, "id", None) or getattr(user, "email", None) or "super_admin")
    res = await record_finance_v2_cod_deposit(body, admin_id)
    await _invalidate_finance_caches()
    return res


@router.post("/payouts/disburse", summary="Record Bank UTR Payout Disbursal")
async def finance_v2_disburse(
    body: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    from app.api.finance_engine import disburse_payout
    res = await disburse_payout(body=body, user=user)
    await _invalidate_finance_caches()
    return res


@router.post("/bank-accounts", summary="Add Corporate Bank Account")
async def finance_v2_add_bank(
    body: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    res = await unified_finance_service.add_bank_account(body)
    await _invalidate_finance_caches()
    return res


@router.delete("/bank-accounts/{account_id}", summary="Delete Corporate Bank Account")
async def finance_v2_delete_bank(
    account_id: str,
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    await database.collection("bank_accounts").delete_one({"$or": [{"_id": account_id}, {"id": account_id}]})
    await _invalidate_finance_caches()
    return {"ok": True}


@router.get("/expenses-and-tax", summary="Operating Expenses & Statutory Tax Summary")
async def finance_v2_expenses_and_tax(
    timeframe: str = Query(default="all"),
    date_from: Optional[str] = Query(default=None),
    date_to: Optional[str] = Query(default=None),
    city: str = Query(default="all"),
    area: str = Query(default="all"),
    pincode: str = Query(default="all"),
    partner_track: str = Query(default="all"),
    payment_mode: str = Query(default="all"),
    partner_id: str = Query(default="all"),
    rider_id: str = Query(default="all"),
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    ds = await build_finance_v2_dataset(
        _make_filters(timeframe, date_from, date_to, city, area, pincode, partner_track, payment_mode, partner_id, rider_id)
    )
    return {
        "ok": True,
        "filtersApplied": ds["filtersApplied"],
        "availableCities": ds["availableCities"],
        "availableAreas": ds["availableAreas"],
        "availablePincodes": ds["availablePincodes"],
        "availablePartners": ds["availablePartners"],
        "availableRiders": ds["availableRiders"],
        "areaWise": ds["areaWise"],
        "taxKpi": ds["kpis"]["tax"],
        "profitKpi": ds["kpis"]["profit"],
        "expenses": ds["expenseRows"],
        "challans": ds["challanRows"],
        "totalExpenses": ds["kpis"]["profit"]["operatingExpenses"],
        "expenseItc": ds["kpis"]["tax"]["expenseItc"],
        "totalChallansPaid": ds["kpis"]["tax"]["challansPaid"],
    }


@router.post("/expenses", summary="Log Operating Expense")
async def finance_v2_add_expense(
    body: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    admin_id = str(getattr(user, "id", None) or getattr(user, "email", None) or "super_admin")
    res = await unified_finance_service.add_expense(expense_data=body, admin_id=admin_id)
    await _invalidate_finance_caches()
    return res


@router.delete("/expenses/{expense_id}", summary="Delete Operating Expense")
async def finance_v2_delete_expense(
    expense_id: str,
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    res = await unified_finance_service.delete_expense(expense_id=expense_id)
    await _invalidate_finance_caches()
    return res


@router.post("/tax/challans", summary="Record GST / Statutory Challan Payment")
async def finance_v2_add_challan(
    body: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    admin_id = str(getattr(user, "id", None) or getattr(user, "email", None) or "super_admin")
    res = await unified_finance_service.record_tax_challan(data=body, admin_id=admin_id)
    await _invalidate_finance_caches()
    return res


@router.delete("/tax/challans/{challan_id}", summary="Delete Tax Challan")
async def finance_v2_delete_challan(
    challan_id: str,
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    await database.collection("gst_challan_payments").delete_one({"$or": [{"_id": challan_id}, {"id": challan_id}]})
    await _invalidate_finance_caches()
    return {"ok": True}

"""QuickPress Unified Financial & Order Engine API Router.

Mounted under prefix `/finance-engine` (e.g. `/api/finance-engine`).
Provides full admin and cross-app control over:
1. Active Financial Rules (Pricing, GST, Commission, Delivery, Refunds, Incentives, Penalties, Settlements).
2. Customer Dynamic Pricing Calculation with GST & Delivery Subsidies.
3. Single Order Financials & Immutable Financial Ledger Inspection.
4. Stage-Based Cancellation & Refund Management.
5. Partner & Rider Penalties and Incentives.
6. Weekly Settlement Batches & Payout Orchestration.
7. Executive Financial Summary & P&L Reporting.
8. Immutable Audit Logs with Effective Date Governance.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.core.deps import current_user, optional_user, require_roles
from app.core.redis_cache import hybrid_cache
from app.db.client import database
from app.models.user import Role, User
from app.services.unified_finance_service import unified_finance_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/finance-engine", tags=["finance-engine"])


# --------------------------------------------------------------------------
# 1. RULES & CONFIGURATION (ADMIN CONTROL PANEL)
# --------------------------------------------------------------------------

@router.get("/rules", summary="Get Active Financial Rules")
async def get_active_rules() -> Dict[str, Any]:
    """Returns live active financial rules across all 8 sub-engines."""
    rules = await unified_finance_service.get_active_rules()
    return {"ok": True, "rules": rules}


@router.put("/rules", summary="Update Financial Rules (Admin)")
async def update_financial_rules(
    body: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Updates financial rules in Supabase and records an immutable audit log."""
    new_rules = body.get("rules") or body
    reason = str(body.get("reason") or "Admin Configuration Update")
    effective_from = body.get("effectiveFrom")
    effective_until = body.get("effectiveUntil")

    admin_id = getattr(user, "id", None) or getattr(user, "email", None) or body.get("authorId") or "super_admin"

    res = await unified_finance_service.update_rules(
        new_rules=new_rules,
        admin_id=str(admin_id),
        reason=reason,
        effective_from=effective_from,
        effective_until=effective_until,
    )
    return res


@router.post("/rules/sync-marketplace-defaults", summary="Idempotent Sync of Option A Tax & Guard DB Defaults")
async def sync_marketplace_defaults(
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Safely updates stale DB financial_rules, fare_rate_settings, membership_plans & partner tax defaults."""
    from scripts.sync_marketplace_tax_and_guard import run_marketplace_sync

    admin_id = getattr(user, "id", None) or getattr(user, "email", None) or "super_admin"
    return await run_marketplace_sync(admin_id=str(admin_id))


# --------------------------------------------------------------------------
# 2. PRICING & GST CALCULATION (CUSTOMER & CHECKOUT)
# --------------------------------------------------------------------------

@router.post("/price/calculate", summary="Compute Unified Checkout Price")
async def calculate_checkout_price(body: Dict[str, Any]) -> Dict[str, Any]:
    """Computes exact checkout price, GST components, delivery fee, and subsidies."""
    items = body.get("items") or []
    distance_km = float(body.get("distanceKm") or 2.0)
    coupon_code = body.get("couponCode")
    coupon_discount = float(body.get("couponDiscount") or 0.0)
    is_express = bool(body.get("isExpress", False))
    is_member = bool(body.get("isMember", False))
    customer_state = str(body.get("customerState") or "Uttar Pradesh")
    partner_state = str(body.get("partnerState") or "Uttar Pradesh")
    customer_city = body.get("customerCity")
    customer_area = body.get("customerArea")

    res = await unified_finance_service.calculate_checkout_price(
        items=items,
        distance_km=distance_km,
        coupon_code=coupon_code,
        coupon_discount=coupon_discount,
        is_express=is_express,
        is_member=is_member,
        customer_state=customer_state,
        partner_state=partner_state,
        customer_city=customer_city,
        customer_area=customer_area,
    )
    return {"ok": True, **res}


@router.post("/simulate", summary="Simulate Order Unit Economics & Reconciliation")
async def simulate_order_economics(body: Dict[str, Any]) -> Dict[str, Any]:
    """Calculates end-to-end unit economics and validates mathematical reconciliation."""
    items = body.get("items") or []
    distance_km = float(body.get("distanceKm") or 2.0)
    coupon_discount = float(body.get("couponDiscount") or 0.0)
    partner_monthly_orders = int(body.get("partnerMonthlyOrders") or 100)
    is_express = bool(body.get("isExpress", False))
    customer_state = str(body.get("customerState") or "Uttar Pradesh")
    partner_state = str(body.get("partnerState") or "Uttar Pradesh")

    res = await unified_finance_service.simulate_order_lifecycle(
        items=items,
        distance_km=distance_km,
        coupon_discount=coupon_discount,
        partner_monthly_orders=partner_monthly_orders,
        is_express=is_express,
        customer_state=customer_state,
        partner_state=partner_state,
    )
    return res


# --------------------------------------------------------------------------
# 3. SINGLE ORDER FINANCIALS & IMMUTABLE FINANCIAL LEDGER
# --------------------------------------------------------------------------

@router.get("/orders/{order_id}/financials", summary="Get Single Order Financial Object & Ledger")
async def get_order_financials(order_id: str) -> Dict[str, Any]:
    """Fetches the complete single financial object and full immutable ledger stream for an order."""
    data = await unified_finance_service.get_order_financials_with_ledger(order_id)
    if not data.get("financials"):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Financial object not found for order {order_id}",
        )
    return {"ok": True, **data}


@router.post("/orders/{order_id}/initialize", summary="Initialize Order Financial Object")
async def initialize_order_financials(order_id: str, body: Dict[str, Any]) -> Dict[str, Any]:
    """Initializes `order_financials` and writes `ORDER_CREATED` event to `financial_ledger`."""
    customer_id = str(body.get("customerId") or "guest")
    partner_id = body.get("partnerId")
    rider_id = body.get("riderId")
    pricing_data = body.get("pricingData") or body
    monthly_orders = int(body.get("monthlyPartnerOrders") or 0)

    fin = await unified_finance_service.initialize_order_financials(
        order_id=order_id,
        customer_id=customer_id,
        pricing_data=pricing_data,
        partner_id=partner_id,
        rider_id=rider_id,
        monthly_partner_orders=monthly_orders,
    )
    return {"ok": True, "financials": fin}


@router.post("/orders/{order_id}/payment", summary="Record Payment Received in Ledger")
async def record_payment_received(order_id: str, body: Dict[str, Any]) -> Dict[str, Any]:
    """Records payment received, updates financial object, and writes to immutable ledger."""
    payment_id = str(body.get("paymentId") or body.get("gatewayTransactionId") or "TXN_MANUAL")
    gateway = str(body.get("gateway") or "RAZORPAY")
    method = str(body.get("method") or "UPI")
    amount = float(body["amount"]) if "amount" in body else None

    res = await unified_finance_service.record_payment_received(
        order_id=order_id,
        payment_id=payment_id,
        gateway=gateway,
        method=method,
        amount_paid=amount,
    )
    return res


# --------------------------------------------------------------------------
# 4. CANCELLATION & REFUND ENGINE
# --------------------------------------------------------------------------

@router.post("/cancellation/calculate", summary="Calculate Cancellation Fee & Refund")
@router.post("/orders/{order_id}/cancellation-calc", summary="Calculate Cancellation Fee & Refund (Alias)")
async def calculate_cancellation(
    body: Optional[Dict[str, Any]] = None,
    order_id: Optional[str] = None,
    stage: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    """Calculates stage-aware cancellation charges and refundable amount."""
    b = body or {}
    oid = order_id or str(b.get("orderId") or "preview_order")
    stg = stage or str(b.get("stage") or "ORDER_PLACED")

    res = await unified_finance_service.calculate_cancellation_refund(oid, stg)
    return {"ok": True, **res}


@router.post("/refunds/create", summary="Process Refund & Record in Ledger")
async def create_refund(
    body: Dict[str, Any],
    user: User = Depends(current_user),
) -> Dict[str, Any]:
    """Processes a full or partial refund with ledger recording and ceiling checks."""
    order_id = str(body.get("orderId") or "")
    amount = float(body.get("amount") or 0.0)
    reason = str(body.get("reason") or "Customer Cancellation")
    refund_type = str(body.get("refundType") or "ORIGINAL_PAYMENT_REFUND")
    refund_attribution = str(body.get("refundAttribution") or "partner_fault").strip().lower()
    admin_id = getattr(user, "id", None) or "admin"

    if not order_id or amount <= 0:
        raise HTTPException(status_code=400, detail="Valid orderId and positive amount required")

    try:
        res = await unified_finance_service.process_refund(
            order_id=order_id,
            refund_amount=amount,
            reason=reason,
            refund_type=refund_type,
            refund_attribution=refund_attribution,
            admin_id=str(admin_id),
        )
        return res
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


# --------------------------------------------------------------------------
# 5. PENALTIES & INCENTIVES
# --------------------------------------------------------------------------

@router.post("/penalties/apply", summary="Apply Penalty on Partner or Rider")
async def apply_penalty(
    body: Dict[str, Any],
    user: User = Depends(current_user),
) -> Dict[str, Any]:
    """Applies a penalty and appends to `financial_ledger` if associated with an order."""
    partner_id = body.get("partnerId")
    rider_id = body.get("riderId")
    order_id = body.get("orderId")
    penalty_type = str(body.get("penaltyType") or "customerComplaint")
    custom_amount = float(body["amount"]) if "amount" in body else None
    reason = str(body.get("reason") or "")
    admin_id = getattr(user, "id", None) or "admin"

    res = await unified_finance_service.apply_penalty(
        partner_id=partner_id,
        rider_id=rider_id,
        order_id=order_id,
        penalty_type=penalty_type,
        custom_amount=custom_amount,
        reason=reason,
        admin_id=str(admin_id),
    )
    return res


# --------------------------------------------------------------------------
# 6. SETTLEMENT ENGINE & PAYOUT BATCHES
# --------------------------------------------------------------------------

@router.get("/settlements", summary="List Settlement Batches")
async def list_settlements() -> Dict[str, Any]:
    """Lists generated settlement batches from Supabase."""
    batches = await database.find_many("financial_settlement_batches", {})
    batches.sort(key=lambda x: str(x.get("generatedAt", "")), reverse=True)
    return {"ok": True, "batches": batches, "count": len(batches)}


@router.get("/settlements/{batch_id}/statement", summary="Get Settlement Batch Statement")
async def get_settlement_statement(batch_id: str) -> Dict[str, Any]:
    """Returns itemized order-by-order and partner/rider breakdown for a settlement batch."""
    try:
        statement = await unified_finance_service.get_settlement_batch_statement(batch_id)
        return statement
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))


@router.post("/settlements/generate", summary="Generate Settlement Batch")
async def generate_settlements(
    body: Optional[Dict[str, Any]] = None,
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Generates dual settlement batches for Laundry Partners and Delivery Captains."""
    b = body or {}
    start_str = b.get("startDate")
    end_str = b.get("endDate")
    partner_id = b.get("partnerId")
    rider_id = b.get("riderId")
    cycle_type = b.get("cycleType") or "WEEKLY"

    batch = await unified_finance_service.generate_weekly_settlements(
        cycle_start_str=start_str,
        cycle_end_str=end_str,
        partner_id=partner_id,
        rider_id=rider_id,
        cycle_type=cycle_type,
    )
    return {"ok": True, "batch": batch}


@router.post("/settlements/{batch_id}/approve", summary="Approve Settlement Batch")
async def approve_settlement_batch(
    batch_id: str,
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Approves a settlement batch for disbursement."""
    admin_id = getattr(user, "id", None) or "super_admin"
    from datetime import datetime, timezone
    now_iso = datetime.now(timezone.utc).isoformat()

    await database.update_one(
        "financial_settlement_batches",
        {"_id": batch_id},
        {
            "$set": {
                "status": "APPROVED",
                "approvedBy": str(admin_id),
                "approvedAt": now_iso,
            }
        },
    )
    return {"ok": True, "batchId": batch_id, "status": "APPROVED"}


@router.post("/settlements/{batch_id}/payout", summary="Disburse Settlement Batch with GL Posting")
async def payout_settlement_batch(
    batch_id: str,
    body: Optional[Dict[str, Any]] = None,
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Marks an approved settlement batch as PAID, posts double-entry GL transactions, and records bank reference."""
    b = body or {}
    payout_ref = str(b.get("payoutReference") or f"BANK-PAYOUT-{batch_id}")
    admin_id = getattr(user, "id", None) or "super_admin"

    try:
        res = await unified_finance_service.disburse_settlement_batch(
            batch_id=batch_id,
            payout_reference=payout_ref,
            admin_id=str(admin_id),
        )
        return res
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))


@router.get("/partner-commissions", summary="List Partner Commission Rates & Overrides")
async def list_partner_commissions() -> Dict[str, Any]:
    """Returns all partners with live orders, commission tiers, and custom overrides."""
    partners = await unified_finance_service.get_partner_commissions_list()
    return {"ok": True, "partners": partners, "count": len(partners)}


@router.put("/partner-commissions/{partner_id}", summary="Set Partner Custom Commission Override")
async def update_partner_commission_override(
    partner_id: str,
    body: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Sets or updates custom commission percentage for a specific partner."""
    rate_pct = float(body.get("ratePct") or body.get("rate") or 18.0)
    reason = str(body.get("reason") or "Admin Custom Override")
    admin_id = getattr(user, "id", None) or getattr(user, "email", None) or "super_admin"

    res = await unified_finance_service.set_partner_custom_commission(
        partner_id=partner_id,
        custom_rate_pct=rate_pct,
        reason=reason,
        admin_id=str(admin_id),
    )
    return res


@router.delete("/partner-commissions/{partner_id}", summary="Remove Partner Custom Commission Override")
async def remove_partner_commission_override(
    partner_id: str,
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Removes custom commission override for a partner, reverting to volume tier."""
    admin_id = getattr(user, "id", None) or getattr(user, "email", None) or "super_admin"
    res = await unified_finance_service.remove_partner_custom_commission(
        partner_id=partner_id,
        admin_id=str(admin_id),
    )
    return res



# --------------------------------------------------------------------------
# 7. EXECUTIVE FINANCIAL REPORTING & AUDIT LOGS
# --------------------------------------------------------------------------

@router.get("/reports/summary", summary="Executive Financial Summary & P&L")
async def get_financial_summary() -> Dict[str, Any]:
    """Returns live GMV, collections, commission, GST, subsidies, payouts, and net revenue."""
    metrics = await unified_finance_service.get_financial_summary()
    return {"ok": True, "metrics": metrics}


@router.get("/audit-logs", summary="Financial Rules Audit Trail")
async def get_audit_logs(limit: int = Query(default=50, le=200)) -> Dict[str, Any]:
    """Returns chronological audit logs of all financial rule modifications."""
    logs = await database.find_many("financial_audit_logs", {})
    logs.sort(key=lambda x: str(x.get("timestamp", "")), reverse=True)
    return {"ok": True, "logs": logs[:limit], "total": len(logs)}


# --------------------------------------------------------------------------
# 8. BUSINESS EXPENSE TRACKER & REAL NET PROFIT REPORTING
# --------------------------------------------------------------------------

@router.get("/expenses", summary="Get Operating Business Expenses")
async def get_expenses(
    category: Optional[str] = Query(default=None),
    limit: int = Query(default=100, le=500),
) -> Dict[str, Any]:
    """Returns business expenses with category breakdown and total operational expense."""
    return await unified_finance_service.get_expenses(limit=limit, category=category)


@router.post("/expenses", summary="Log New Operating Expense")
async def add_expense(
    body: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Creates a new business operating expense record."""
    admin_id = getattr(user, "id", None) or getattr(user, "email", None) or body.get("addedBy") or "super_admin"
    return await unified_finance_service.add_expense(expense_data=body, admin_id=str(admin_id))


@router.delete("/expenses/{expense_id}", summary="Delete Operating Expense")
@router.post("/expenses/{expense_id}/delete", summary="Delete Operating Expense (POST fallback)")
async def delete_expense(
    expense_id: str,
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Deletes an operating expense."""
    return await unified_finance_service.delete_expense(expense_id=expense_id)


@router.get("/net-profit-report", summary="Calculate Real In-Hand Net Profit & P&L Waterfall")
async def get_net_profit_report() -> Dict[str, Any]:
    """Calculates true net profit after deducting Partner payout, Rider payout, Taxes, Gateway fees, and Opex."""
    return await unified_finance_service.get_net_profit_report()


# --------------------------------------------------------------------------
# 9. PHASE 1: CUSTOMER FINANCE 360
# --------------------------------------------------------------------------

@router.get("/customer-360/{identifier}", summary="Customer Finance 360 Profile")
async def get_customer_finance_360(identifier: str) -> Dict[str, Any]:
    """Fetches complete customer lifetime spending, orders, payments, refunds, wallet, and financial timeline."""
    return await unified_finance_service.get_customer_finance_360(identifier=identifier)


# --------------------------------------------------------------------------
# 10. PHASE 1: ORDER FINANCIAL 360 & TIMELINE
# --------------------------------------------------------------------------

@router.get("/orders/{order_id}/financial-360", summary="Order Financial 360 View")
async def get_order_financial_360(order_id: str) -> Dict[str, Any]:
    """Transparent financial unit economics and complete chronological lifecycle timeline for an order."""
    return await unified_finance_service.get_order_financial_360(order_id=order_id)


# --------------------------------------------------------------------------
# 11. PHASE 2: ADVANCED ACCOUNTING STATEMENTS (P&L, BALANCE SHEET, CASH FLOW)
# --------------------------------------------------------------------------

@router.get("/accounting/statements", summary="GAAP-Standard P&L, Balance Sheet, Cash Flow & Aging")
async def get_accounting_statements(period: Optional[str] = Query(default=None)) -> Dict[str, Any]:
    """Generates authoritative GAAP financial statements and AR/AP aging buckets from the live ledger."""
    return await unified_finance_service.get_accounting_statements(period=period)


# --------------------------------------------------------------------------
# 12. PHASE 2: PROFITABILITY ANALYTICS (CITY, SERVICE, PARTNER, RIDER)
# --------------------------------------------------------------------------

@router.get("/profitability", summary="Multi-Dimensional Profitability Analytics")
async def get_profitability_analytics(period: Optional[str] = Query(default=None)) -> Dict[str, Any]:
    """Calculates real profitability heatmaps by City, Service category, Partner rank, and Rider costs."""
    return await unified_finance_service.get_profitability_analytics(period=period)


# --------------------------------------------------------------------------
# 13. PHASE 2 & 4: GST & TAX COMPLIANCE CENTER
# --------------------------------------------------------------------------

@router.get("/tax-center", summary="Tax Center & Statutory Compliance Calendar")
async def get_tax_compliance_center() -> Dict[str, Any]:
    """Returns statutory tax breakdown (CGST, SGST, IGST, Section 194-O TCS, Section 194-C TDS) and filing calendar."""
    return await unified_finance_service.get_tax_compliance_center()


@router.get("/tax-challans", summary="Get Statutory GST Challan Payments")
async def get_tax_challans() -> Dict[str, Any]:
    """Returns all recorded GST Challan PMT-06 payments offsetting tax liability."""
    return await unified_finance_service.get_tax_challans()


@router.post("/tax-challans", summary="Record Statutory GST Challan Payment")
async def record_tax_challan(
    body: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Records a verified GST Challan payment directly deducting from outward liability."""
    admin_id = getattr(user, "id", None) or getattr(user, "email", None) or body.get("paidBy") or "super_admin"
    return await unified_finance_service.record_tax_challan(data=body, admin_id=str(admin_id))


@router.delete("/tax-challans/{challan_id}", summary="Delete GST Challan Payment")
@router.post("/tax-challans/{challan_id}/delete", summary="Delete GST Challan Payment (POST fallback)")
async def delete_tax_challan(
    challan_id: str,
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Reverses a GST Challan entry."""
    return await unified_finance_service.delete_tax_challan(challan_id=challan_id)


@router.get("/reports/gstr1", summary="Generate GSTR-1 Return Report")
async def generate_gstr1_report(period: Optional[str] = Query(default=None)) -> Dict[str, Any]:
    """Generates official GST Portal-compatible GSTR-1 JSON schema and CSV report."""
    return await unified_finance_service.generate_gstr1_report(period=period)


@router.get("/reports/gstr3b", summary="Generate GSTR-3B Return Report")
async def generate_gstr3b_report(period: Optional[str] = Query(default=None)) -> Dict[str, Any]:
    """Generates official GST Portal-compatible GSTR-3B summary JSON schema and CSV report."""
    return await unified_finance_service.generate_gstr3b_report(period=period)


@router.get("/reports/gstr8", summary="Generate Monthly GSTR-8 TCS Report")
async def generate_gstr8_report(
    period: Optional[str] = Query(default=None),
    format: str = Query(default="json"),
):
    """Generates Monthly GSTR-8 TCS return (0.5% Sec 52 grouped by Partner GSTIN) in JSON or CSV."""
    from fastapi import Response

    report = await unified_finance_service.generate_gstr8_report(period=period)
    if str(format).lower() == "csv":
        return Response(
            content=report["csvData"],
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="QuickPress-GSTR8-{report["period"]}.csv"'},
        )
    return report


@router.get("/reports/form26q", summary="Generate Monthly Form 26Q Sec 194-O TDS Report")
async def generate_form26q_report(
    period: Optional[str] = Query(default=None),
    format: str = Query(default="json"),
):
    """Generates Monthly Form 26Q Sec 194-O TDS report grouped by Partner PAN in JSON or CSV."""
    from fastapi import Response

    report = await unified_finance_service.generate_form26q_report(period=period)
    if str(format).lower() == "csv":
        return Response(
            content=report["csvData"],
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="QuickPress-Form26Q-{report["period"]}.csv"'},
        )
    return report


@router.get("/customer-deposits/summary", summary="Customer Deposits & Wallet Advances Ledger")
async def get_customer_deposits_summary() -> Dict[str, Any]:
    """Returns aggregate customer wallet deposits, advance liabilities, and transaction ledger."""
    return await unified_finance_service.get_customer_deposits_summary()


@router.get("/customer-deposits/history/{user_id}", summary="Customer Wallet Passbook History")
async def get_customer_wallet_history(user_id: str) -> Dict[str, Any]:
    """Returns detailed transaction passbook for an individual customer wallet."""
    return await unified_finance_service.get_customer_wallet_history(user_id=user_id)


# --------------------------------------------------------------------------
# 14. PHASE 4: TREASURY CENTER, BANK ACCOUNTS & CASH POSITIONING
# --------------------------------------------------------------------------

@router.get("/treasury", summary="Corporate Treasury & Liquidity Position")
async def get_treasury_center() -> Dict[str, Any]:
    """Returns corporate bank account balances, gateway in-transit escrow, COD float, and cash runway projections."""
    return await unified_finance_service.get_treasury_center()


@router.post("/treasury/bank-accounts", summary="Add Corporate Bank Account")
async def add_bank_account(body: Dict[str, Any]) -> Dict[str, Any]:
    """Registers a corporate operating or escrow bank account."""
    return await unified_finance_service.add_bank_account(body)


# --------------------------------------------------------------------------
# 15. PHASE 1 & 3: MAKER-CHECKER APPROVALS CENTER & SEGREGATION OF DUTIES
# --------------------------------------------------------------------------

@router.get("/approvals", summary="Pending Maker-Checker Financial Approvals")
async def get_approvals_center(status: Optional[str] = Query(default=None)) -> Dict[str, Any]:
    """Returns approval requests for high-value refunds, manual ledger adjustments, and settlements."""
    return await unified_finance_service.get_approvals_center(status_filter=status)


@router.post("/approvals/request", summary="Submit Maker-Checker Approval Request")
async def submit_approval_request(
    body: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Submits a sensitive financial action for mandatory checker review."""
    admin_id = getattr(user, "id", None) or getattr(user, "email", None) or body.get("requestedBy") or "super_admin"
    return await unified_finance_service.submit_approval_request(data=body, creator_id=str(admin_id))


@router.post("/approvals/{request_id}/action", summary="Approve or Reject Request")
async def process_approval_action(
    request_id: str,
    body: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Approves or rejects a financial request. Enforces Segregation of Duties (Creator != Approver)."""
    action = str(body.get("action", "APPROVE")).upper()
    reason = str(body.get("reason", "Approved by authorized finance manager"))
    admin_id = getattr(user, "id", None) or getattr(user, "email", None) or body.get("adminId") or "finance_manager"
    try:
        return await unified_finance_service.process_approval_action(
            request_id=request_id,
            action=action,
            admin_id=str(admin_id),
            reason=reason,
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


# --------------------------------------------------------------------------
# 16. PHASE 1 & 3: FINANCIAL PERIOD LOCK GOVERNANCE
# --------------------------------------------------------------------------

@router.get("/periods", summary="List Accounting Periods & Locks")
async def get_financial_periods() -> Dict[str, Any]:
    """Returns monthly financial close periods and lock statuses."""
    return await unified_finance_service.get_financial_periods()


@router.post("/periods/{period_id}/close", summary="Lock Financial Period")
async def close_financial_period(
    period_id: str,
    body: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Permanently locks an accounting period to prevent historical journal alterations."""
    notes = str(body.get("notes", "Month-end financial close completed."))
    admin_id = getattr(user, "id", None) or getattr(user, "email", None) or body.get("adminId") or "super_admin"
    return await unified_finance_service.close_financial_period(
        period_id=period_id,
        admin_id=str(admin_id),
        notes=notes,
    )


# --------------------------------------------------------------------------
# 17. PHASE 3: AI FINANCE ASSISTANT
# --------------------------------------------------------------------------

@router.post("/ai-assistant", summary="Query AI Finance Assistant")
async def ai_finance_assistant(
    body: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Natural language financial query engine running deterministic calculations on live Supabase data."""
    query = str(body.get("query", ""))
    if not query.strip():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Query cannot be empty.")
    admin_id = getattr(user, "id", None) or getattr(user, "email", None) or "super_admin"
    return await unified_finance_service.ai_finance_assistant(query=query, admin_id=str(admin_id))


# --------------------------------------------------------------------------
# 18. PHASE 2 & 3: WHAT-IF SCENARIO SIMULATOR
# --------------------------------------------------------------------------

@router.post("/simulate-scenario", summary="Commercial What-If Simulator")
async def simulate_scenario(body: Dict[str, Any]) -> Dict[str, Any]:
    """Calculates live financial impact of commercial levers without mutating actual ledger records."""
    return await unified_finance_service.simulate_scenario(params=body)


# --------------------------------------------------------------------------
# 19. PAYOUTS & DISBURSALS COMMAND CENTER
# --------------------------------------------------------------------------

@router.get("/payouts/overview", summary="Payouts & Disbursals Overview")
async def get_payouts_overview() -> Dict[str, Any]:
    """Returns live weekly cycle status, Partner (Registered GSTIN vs Unregistered <₹20L) & Captain payout breakdowns,
    Own-Fleet COD cash offsets, statutory TDS/TCS/Commission GST, UTR tracking, and customer compensations.
    """
    from datetime import datetime, timezone, timedelta
    from app.services.commission_engine import commission_engine
    from app.services.marketplace_tax_service import (
        compute_option_a_tax_and_settlement,
        current_indian_fy_window,
        evaluate_fy_gmv_threshold,
        resolve_delivery_subsidy_owner,
        resolve_own_fleet_delivery_payout,
        resolve_partner_tax_profile,
    )

    cache_key = "finance:payouts:overview"
    cached = await hybrid_cache.get(cache_key)
    if isinstance(cached, dict):
        return cached

    # 1. Fetch real collections from database concurrently
    (
        partners_db,
        stores_db,
        riders_profile_db,
        riders_legacy_db,
        orders_db,
        settlements_db,
        financials_db,
        rides_db,
        disbursals_db,
        bonuses_db,
        compensations_db,
        batches_db,
        fin_rules,
    ) = await asyncio.gather(
        database.find_many("partner_profiles", {}),
        database.find_many("stores", {}),
        database.find_many("rider_profiles", {}),
        database.find_many("riders", {}),
        database.find_many("customer_orders", {}),
        database.find_many("order_settlements", {}),
        database.find_many("order_financials", {}),
        database.find_many("rides", {}),
        database.find_many("financial_payout_disbursals", {}),
        database.find_many("financial_bonus_incentives", {}),
        database.find_many("financial_customer_compensations", {}),
        database.find_many("financial_settlement_batches", {}),
        unified_finance_service.get_active_rules(),
    )

    # Merge partners & riders cleanly without overwriting richer profiles
    partner_by_id: Dict[str, Dict[str, Any]] = {}
    for src in (stores_db or []) + (partners_db or []):
        pid = str(src.get("_id") or src.get("partnerId") or src.get("id") or "")
        if pid:
            partner_by_id[pid] = {**(partner_by_id.get(pid) or {}), **src}
    partners_list = list(partner_by_id.values())

    rider_by_id: Dict[str, Dict[str, Any]] = {}
    for src in (riders_legacy_db or []) + (riders_profile_db or []):
        rid = str(src.get("_id") or src.get("riderId") or src.get("id") or "")
        if rid:
            rider_by_id[rid] = {**(rider_by_id.get(rid) or {}), **src}
    riders_list = list(rider_by_id.values())

    gst_cfg = fin_rules.get("gst", {}) or {}
    stl_cfg = fin_rules.get("partnerSettlement", {}) or {}
    reg_stl = stl_cfg.get("registered", {}) or {}
    unreg_stl = stl_cfg.get("unregistered", {}) or {}

    reg_item_gst_rate = float(reg_stl.get("itemGstRate", gst_cfg.get("registeredLaundryGstRate", 0.18)))
    unreg_item_gst_rate = float(unreg_stl.get("itemGstRate", gst_cfg.get("unregisteredLaundryGstRate", gst_cfg.get("laundryGstRate", 0.0))))
    reg_tcs_rate = float(reg_stl.get("tcsRate", gst_cfg.get("registeredTcsRate", gst_cfg.get("tcsRate", 0.005))))
    unreg_tcs_rate = float(unreg_stl.get("tcsRate", gst_cfg.get("unregisteredTcsRate", 0.0)))
    reg_comm_gst_rate = float(reg_stl.get("commissionGstRate", gst_cfg.get("commissionGstRate", 0.18)))
    unreg_comm_gst_rate = float(unreg_stl.get("commissionGstRate", gst_cfg.get("commissionGstRate", 0.18)))
    valid_pan_tds_rate = float(gst_cfg.get("tdsRate", 0.001))
    no_pan_tds_rate = float(gst_cfg.get("tdsNoPanRate", 0.05))
    enable_5l_exempt = bool(gst_cfg.get("enableIndividual5LakhExemption", unreg_stl.get("enable5LakhExemption", False)))
    del_gst_rate_cfg = float(gst_cfg.get("deliveryGstRate", gst_cfg.get("platformGstRate", 0.18)))

    settlement_by_order = {str(s.get("orderId") or ""): s for s in (settlements_db or []) if s.get("orderId")}
    financial_by_order = {str(f.get("orderId") or f.get("_id") or ""): f for f in (financials_db or []) if f.get("orderId") or f.get("_id")}

    now = datetime.now(timezone.utc)
    weekday = now.weekday()  # 0 is Monday
    start_of_week = (now - timedelta(days=weekday)).replace(hour=0, minute=0, second=0, microsecond=0)
    end_of_week = start_of_week + timedelta(days=6, hours=23, minutes=59, seconds=59)
    _, fy_start, fy_end = current_indian_fy_window()

    # Disbursals index by entityId (aggregate real paid disbursals across ID aliases)
    disbursal_by_entity: Dict[str, Dict[str, Any]] = {}
    disbursed_amount_by_key: Dict[str, float] = {}
    for d in (disbursals_db or []):
        if str(d.get("status") or "").upper() != "PAID":
            continue
        e_id = str(d.get("entityId") or "").strip()
        if not e_id:
            continue
        amt_d = float(d.get("amount") or 0.0)
        keys_d = {e_id}
        if e_id.upper().startswith("PRT-"):
            keys_d.add(e_id[4:])
        elif e_id.upper().startswith("CAP-"):
            keys_d.add(e_id[4:])
        for k_d in keys_d:
            if k_d not in disbursal_by_entity or d.get("paidAt", "") > disbursal_by_entity[k_d].get("paidAt", ""):
                disbursal_by_entity[k_d] = d
            disbursed_amount_by_key[k_d] = round(disbursed_amount_by_key.get(k_d, 0.0) + amt_d, 2)

    # Bonuses index by entityId
    bonuses_by_entity = {}
    for b in (bonuses_db or []):
        e_id = str(b.get("targetId") or "")
        if e_id:
            bonuses_by_entity[e_id] = bonuses_by_entity.get(e_id, 0.0) + float(b.get("amount") or 0.0)

    def _partner_cands(pid_val: str, doc: Dict[str, Any]) -> set[str]:
        s = {pid_val}
        if pid_val.upper().startswith("PRT-"):
            s.add(pid_val[4:])
        elif pid_val:
            s.add(f"PRT-{pid_val}")
        for k in ("partnerId", "id", "_id"):
            v = str(doc.get(k) or "").strip()
            if v:
                s.add(v)
        return s

    # Process Partner Payouts (Registered GST vs Unregistered GST separate Option A rules)
    partner_records = []
    total_partner_pending = 0.0
    total_partner_disbursed = 0.0

    for p in partners_list:
        pid = str(p.get("_id") or p.get("partnerId") or "")
        cands = _partner_cands(pid, p)
        bank = p.get("bankDetails") or p.get("bank") or {}
        bank_acc = str(bank.get("accountNumber") or p.get("accountNumber") or "").strip()
        masked_acc = f"•••• •••• {bank_acc[-4:]}" if len(bank_acc) >= 4 else "Not Linked"

        from app.services.order_finance_guards import is_order_cancelled_or_refunded, is_order_payment_received

        p_orders = [
            o for o in (orders_db or [])
            if str((o.get("partner") or {}).get("id") or o.get("partnerId") or o.get("partner_id") or "") in cands
            and str((o.get("customer") or {}).get("name") or o.get("customerName") or "").strip() != "Test Customer"
            and str(o.get("code") or o.get("orderNumber") or "").strip() != "QP-8BD3"
        ]
        delivered_orders = [
            o for o in p_orders
            if str(o.get("status") or o.get("stage") or "").lower() in ("delivered", "completed")
            and not is_order_cancelled_or_refunded(
                o,
                fin_doc=financial_by_order.get(str(o.get("_id") or o.get("id") or "")),
                stl_doc=settlement_by_order.get(str(o.get("_id") or o.get("id") or "")),
            )
            and is_order_payment_received(
                o,
                fin_doc=financial_by_order.get(str(o.get("_id") or o.get("id") or "")),
                stl_doc=settlement_by_order.get(str(o.get("_id") or o.get("id") or "")),
            )
        ]

        fy_gmv = 0.0
        for o in delivered_orders:
            dt = str(o.get("deliveredAt") or o.get("createdAt") or "")[:10]
            if not dt or (fy_start <= dt <= fy_end):
                snap = o.get("financialSnapshot") or {}
                totals = o.get("totals") or {}
                fy_gmv += float(snap.get("itemsSubtotal") or totals.get("itemsTotal") or o.get("subtotal") or o.get("total") or 0.0)

        p_tax = resolve_partner_tax_profile(
            p,
            fy_cumulative_gmv=fy_gmv,
            enable_individual_5l_exemption=enable_5l_exempt,
            registered_item_gst_rate=reg_item_gst_rate,
            unregistered_item_gst_rate=unreg_item_gst_rate,
            registered_tcs_rate=reg_tcs_rate,
            unregistered_tcs_rate=unreg_tcs_rate,
            valid_pan_tds_rate=valid_pan_tds_rate,
            no_pan_tds_rate=no_pan_tds_rate,
        )
        is_registered = bool(p_tax["canCollectItemGst"])
        gstin_val = p_tax["gstin"] if p_tax["gstin"] else None
        active_stl_rule = reg_stl if is_registered else unreg_stl
        eff_comm_gst_rate = float(active_stl_rule.get("commissionGstRate", reg_comm_gst_rate if is_registered else unreg_comm_gst_rate))

        resolved_comm = await commission_engine.resolve_partner_commission_rate(
            partner_id=pid,
            partner_doc=p,
            rules=fin_rules,
        )
        commission_dec = float(resolved_comm["commissionRate"])
        commission_pct = round(commission_dec * 100.0, 2)

        is_own_fleet_store = bool(
            p.get("deliveryFleetMode") == "partner_own_fleet"
            or p.get("usesOwnRiders") is True
        )
        subsidy_owner_store = resolve_delivery_subsidy_owner(p, commission_rate=commission_dec)

        gross_vol = 0.0
        laundry_gst = 0.0
        commission_amt = 0.0
        commission_gst = 0.0
        tds_amt = 0.0
        tcs_amt = 0.0
        own_fleet_payout_total = 0.0
        cod_cash_offset_total = 0.0

        for o in delivered_orders:
            oid = str(o.get("_id") or o.get("id") or "")
            stl = settlement_by_order.get(oid)
            snap = o.get("financialSnapshot") or {}
            totals = o.get("totals") or {}

            sub_val = float(
                (stl and stl.get("itemsSubtotal"))
                or snap.get("itemsSubtotal")
                or totals.get("itemsTotal")
                or o.get("subtotal")
                or o.get("total")
                or o.get("totalAmount")
                or 0.0
            )
            disc_val = float(snap.get("discount") or totals.get("discount") or 0.0)
            del_val = float(
                snap["deliveryFee"]
                if snap.get("deliveryFee") is not None
                else (totals.get("delivery") or 0.0)
            )
            plat_val = float(
                snap["platformFee"]
                if snap.get("platformFee") is not None
                else (totals.get("handling") or fin_rules.get("fees", {}).get("platformFee", 15.0))
            )
            o_own_fleet = bool(
                o.get("deliveryFleetMode") == "partner_own_fleet"
                or o.get("usesOwnRiders") is True
                or is_own_fleet_store
            )
            o_sub_owner = str(snap.get("deliverySubsidyOwner") or subsidy_owner_store)
            pay_mode = str(o.get("paymentMode") or (o.get("payment") or {}).get("mode") or "online").lower().strip()
            o_cod_by_partner = bool(
                o_own_fleet and (pay_mode in ("cod", "cash", "cash_on_delivery") or o.get("codCollectedByPartner"))
            )
            grand_val = float(snap.get("grandTotal") or totals.get("grandTotal") or o.get("total") or sub_val)

            if stl and stl.get("platformCommission") is not None:
                o_comm = float(stl["platformCommission"])
                o_comm_gst = float(stl["commissionGst"] if stl.get("commissionGst") is not None else round(o_comm * eff_comm_gst_rate, 2))
                o_tds = float(stl["tdsDeduction"] if stl.get("tdsDeduction") is not None else round(max(0.0, sub_val - disc_val) * p_tax["tdsRate"], 2))
                o_tcs = float(stl["tcsDeduction"] if stl.get("tcsDeduction") is not None else (round(max(0.0, sub_val - disc_val) * p_tax["tcsRate"], 2) if is_registered else 0.0))
                o_lgst = float(stl["laundryGst"] if stl.get("laundryGst") is not None else (round(max(0.0, sub_val - disc_val) * reg_item_gst_rate, 2) if is_registered else 0.0))
                o_own_del = float(stl.get("partnerSelfDeliveryPayout") or 0.0) if o_own_fleet else 0.0
                o_cod_off = float(stl.get("codCashWithPartner") or 0.0) if o_cod_by_partner else 0.0
            else:
                exp_own_del = (
                    float(snap["partnerSelfDeliveryPayout"])
                    if snap.get("partnerSelfDeliveryPayout") is not None
                    else resolve_own_fleet_delivery_payout(
                        partner_self_delivery=o_own_fleet,
                        customer_delivery_fee=del_val,
                        round_trip_fare=float(snap.get("estimatedRiderPayout") or 40.0),
                        delivery_subsidy_owner=o_sub_owner,
                    )
                )
                opt_a = compute_option_a_tax_and_settlement(
                    items_subtotal=sub_val,
                    discount_amount=disc_val,
                    customer_delivery_fee=del_val,
                    customer_platform_fee=plat_val,
                    commission_rate=commission_dec,
                    partner_doc=p,
                    partner_self_delivery=o_own_fleet,
                    own_fleet_delivery_payout=exp_own_del,
                    commission_gst_rate=eff_comm_gst_rate,
                    service_gst_rate=float(gst_cfg.get("platformGstRate", 0.18)),
                    delivery_gst_rate=del_gst_rate_cfg,
                    delivery_subsidy_owner=o_sub_owner,
                    fy_cumulative_gmv=fy_gmv,
                    enable_individual_5l_exemption=enable_5l_exempt,
                    registered_item_gst_rate=reg_item_gst_rate,
                    unregistered_item_gst_rate=unreg_item_gst_rate,
                    registered_tcs_rate=reg_tcs_rate,
                    unregistered_tcs_rate=unreg_tcs_rate,
                    valid_pan_tds_rate=valid_pan_tds_rate,
                    no_pan_tds_rate=no_pan_tds_rate,
                )
                o_comm = float(opt_a["platformCommission"])
                o_comm_gst = float(opt_a["commissionGst"])
                o_tds = float(opt_a["tdsDeduction"])
                o_tcs = float(opt_a["tcsDeduction"])
                o_lgst = float(opt_a["laundryGst"])
                o_own_del = float(opt_a["partnerSelfDeliveryPayout"])
                o_cod_off = round(float(opt_a["customerPayable"]) if grand_val <= 0 else grand_val, 2) if o_cod_by_partner else 0.0

            gross_vol += sub_val
            laundry_gst += o_lgst
            commission_amt += o_comm
            commission_gst += o_comm_gst
            tds_amt += o_tds
            tcs_amt += o_tcs
            own_fleet_payout_total += o_own_del
            cod_cash_offset_total += o_cod_off

        gross_vol = round(gross_vol, 2)
        laundry_gst = round(laundry_gst, 2)
        commission_amt = round(commission_amt, 2)
        commission_gst = round(commission_gst, 2)
        tds_amt = round(tds_amt, 2)
        tcs_amt = round(tcs_amt, 2)
        own_fleet_payout_total = round(own_fleet_payout_total, 2)
        cod_cash_offset_total = round(cod_cash_offset_total, 2)
        bonus_amt = round(bonuses_by_entity.get(pid, 0.0), 2)

        tax_status = "REGISTERED_GST" if is_registered else "UNREGISTERED_EXEMPT"
        gross_payable = max(
            0.0,
            round(
                gross_vol
                + laundry_gst
                + own_fleet_payout_total
                - commission_amt
                - commission_gst
                - tcs_amt
                - tds_amt
                - cod_cash_offset_total
                + bonus_amt,
                2,
            ),
        )

        disb = None
        disbursed_total_entity = 0.0
        for cand_k in cands:
            if disb is None and cand_k in disbursal_by_entity:
                disb = disbursal_by_entity[cand_k]
            disbursed_total_entity = max(disbursed_total_entity, disbursed_amount_by_key.get(cand_k, 0.0))

        paid_against_partner = min(gross_payable, round(disbursed_total_entity, 2))
        net_payable = max(0.0, round(gross_payable - disbursed_total_entity, 2))
        is_paid = gross_payable > 0 and net_payable <= 0.01
        utr = disb.get("utr") if (disb and paid_against_partner > 0) else None
        paid_at = disb.get("paidAt") if (disb and paid_against_partner > 0) else None

        if is_paid:
            status_label = "SETTLED"
        else:
            status_label = "DUE_TODAY" if net_payable > 0 else "CYCLE_ACTIVE"
        total_partner_disbursed += paid_against_partner
        total_partner_pending += net_payable

        gmv_alert = evaluate_fy_gmv_threshold(fy_gmv, p_tax["gstRegistrationType"])
        partner_records.append({
            "partnerId": pid,
            "businessName": p.get("businessName") or p.get("storeName") or p.get("name") or "QuickPress Partner Store",
            "ownerName": p.get("ownerName") or p.get("contactName") or "Merchant Partner",
            "phone": p.get("phone") or p.get("contactPhone") or "",
            "city": p.get("city") or "Kasganj",
            "area": p.get("area") or p.get("zone") or "",
            "tier": resolved_comm.get("tier") or p.get("tier") or "Standard",
            "partnerType": str(p.get("partnerType") or "independent").lower(),
            "parentBrandName": p.get("parentBrandName") or None,
            "bankDetails": {
                "accountHolder": bank.get("accountHolder") or p.get("ownerName") or "",
                "bankName": bank.get("bankName") or ("UPI Linked" if bank.get("upiId") else "Bank Account Not Linked"),
                "accountNumberMasked": masked_acc,
                "ifsc": bank.get("ifsc") or "",
                "upiId": bank.get("upiId") or "",
                "verified": bool(bank.get("verified", bool(bank_acc))),
            },
            "orderCount": len(delivered_orders),
            "grossRevenue": gross_vol,
            "commissionDeducted": commission_amt,
            "commissionRatePct": commission_pct,
            "tdsDeducted": tds_amt,
            "tdsRatePct": round(float(p_tax["tdsRate"]) * 100.0, 2),
            "bonusAmount": bonus_amt,
            "netPayable": net_payable,
            "status": status_label,
            "utr": utr,
            "paidAt": paid_at,
            "cycleDueToday": status_label == "DUE_TODAY",
            # GST & Tax Profile Fields (Registered GST vs Unregistered <₹20L)
            "gstRegistrationType": p_tax["gstRegistrationType"],
            "entityType": p_tax["entityType"],
            "pan": p_tax["pan"] or None,
            "panValid": bool(p_tax["panValid"]),
            "isGstRegistered": is_registered,
            "gstin": gstin_val,
            "taxStatus": tax_status,
            "laundryGst": laundry_gst,
            "commissionGst": commission_gst,
            "tcsDeducted": tcs_amt,
            "tcsRatePct": round(float(p_tax["tcsRate"]) * 100.0, 2),
            "itcEligible": bool(active_stl_rule.get("commissionGstItcEligible", is_registered)),
            "payoutCycle": str(active_stl_rule.get("cycle") or stl_cfg.get("cycle") or "WEEKLY"),
            # Own-Fleet & COD Settlement Fields
            "deliveryFleetMode": "partner_own_fleet" if is_own_fleet_store else "quickpress_fleet",
            "usesOwnRiders": is_own_fleet_store,
            "deliverySubsidyOwner": subsidy_owner_store,
            "ownFleetDeliveryPayout": own_fleet_payout_total,
            "codCashOffset": cod_cash_offset_total,
            "fyGmv": round(fy_gmv, 2),
            "gstThresholdAlertLevel": gmv_alert["alertLevel"],
        })

    # Process Rider Payouts (Real completed rides / orders — zero fake fallback counts, exclude Own-Fleet orders)
    rider_records = []
    total_rider_pending = 0.0
    total_rider_disbursed = 0.0

    for r in riders_list:
        rid = str(r.get("_id") or r.get("riderId") or "")
        bank = r.get("bankDetails") or r.get("bank") or {}
        bank_acc = str(bank.get("accountNumber") or r.get("accountNumber") or "").strip()
        masked_acc = f"•••• •••• {bank_acc[-4:]}" if len(bank_acc) >= 4 else "Not Linked"

        r_cands = {rid}
        if rid.upper().startswith("CAP-"):
            r_cands.add(rid[4:])
        elif rid:
            r_cands.add(f"CAP-{rid}")

        orders_by_oid = {str(o.get("_id") or o.get("id") or ""): o for o in (orders_db or []) if o.get("_id") or o.get("id")}
        r_rides = [
            rd for rd in (rides_db or [])
            if str(rd.get("riderId") or rd.get("assignedRiderId") or "") in r_cands
            and str(rd.get("status") or "").lower() in ("delivered", "completed")
            and str(rd.get("deliveryFleetMode") or "") != "partner_own_fleet"
            and not is_order_cancelled_or_refunded(
                orders_by_oid.get(str(rd.get("orderId") or "")),
                fin_doc=financial_by_order.get(str(rd.get("orderId") or "")),
                stl_doc=settlement_by_order.get(str(rd.get("orderId") or "")),
            )
            and (
                str(rd.get("orderId") or "") not in orders_by_oid
                or is_order_payment_received(
                    orders_by_oid.get(str(rd.get("orderId") or "")),
                    fin_doc=financial_by_order.get(str(rd.get("orderId") or "")),
                    stl_doc=settlement_by_order.get(str(rd.get("orderId") or "")),
                )
            )
        ]
        r_orders = [
            o for o in (orders_db or [])
            if str((o.get("rider") or {}).get("id") or o.get("riderId") or o.get("rider_id") or "") in r_cands
            and str(o.get("status") or "").lower() in ("delivered", "completed")
            and str(o.get("deliveryFleetMode") or "") != "partner_own_fleet"
            and o.get("usesOwnRiders") is not True
            and not is_order_cancelled_or_refunded(
                o,
                fin_doc=financial_by_order.get(str(o.get("_id") or o.get("id") or "")),
                stl_doc=settlement_by_order.get(str(o.get("_id") or o.get("id") or "")),
            )
            and is_order_payment_received(
                o,
                fin_doc=financial_by_order.get(str(o.get("_id") or o.get("id") or "")),
                stl_doc=settlement_by_order.get(str(o.get("_id") or o.get("id") or "")),
            )
        ]

        seen_order_ids = set()
        base_fare = 0.0
        distance_surge = 0.0
        tips = 0.0
        trip_count = 0

        for rd in r_rides:
            oid = str(rd.get("orderId") or "")
            if oid:
                seen_order_ids.add(oid)
            fare_val = float(rd.get("roundTripTotalFare") or rd.get("estimatedEarning") or rd.get("fare") or 0.0)
            base_fare += fare_val
            distance_surge += float(rd.get("expressBonus") or rd.get("surgeBonus") or 0.0)
            tips += float(rd.get("tip") or 0.0)
            trip_count += 1

        for o in r_orders:
            oid = str(o.get("_id") or o.get("id") or "")
            if oid in seen_order_ids:
                continue
            stl = settlement_by_order.get(oid)
            snap = o.get("financialSnapshot") or {}
            rider_pay = float((stl and stl.get("totalRiderPayout")) or snap.get("estimatedRiderPayout") or 0.0)
            base_fare += rider_pay
            distance_surge += float(o.get("riderExpressBonus") or snap.get("riderExpressBonus") or 0.0)
            tips += float(o.get("tipAmount") or snap.get("riderTip") or 0.0)
            trip_count += 1

        base_fare = round(base_fare, 2)
        distance_surge = round(distance_surge, 2)
        tips = round(tips, 2)
        bonus_amt = round(bonuses_by_entity.get(rid, 0.0), 2)
        gross_rider_payable = round(base_fare + distance_surge + tips + bonus_amt, 2)

        disb = None
        disbursed_rider_amt = 0.0
        for cand_r in r_cands:
            if disb is None and cand_r in disbursal_by_entity:
                disb = disbursal_by_entity[cand_r]
            disbursed_rider_amt = max(disbursed_rider_amt, disbursed_amount_by_key.get(cand_r, 0.0))

        paid_against_rider = min(gross_rider_payable, round(disbursed_rider_amt, 2))
        net_payable = max(0.0, round(gross_rider_payable - disbursed_rider_amt, 2))
        is_paid = gross_rider_payable > 0 and net_payable <= 0.01
        utr = disb.get("utr") if (disb and paid_against_rider > 0) else None
        paid_at = disb.get("paidAt") if (disb and paid_against_rider > 0) else None

        if is_paid:
            status_label = "SETTLED"
        else:
            status_label = "DUE_TODAY" if net_payable > 0 else "CYCLE_ACTIVE"
        total_rider_disbursed += paid_against_rider
        total_rider_pending += net_payable

        rider_records.append({
            "riderId": rid,
            "riderName": r.get("name") or r.get("fullName") or "QuickPress Captain",
            "phone": r.get("phone") or "",
            "city": r.get("city") or "Kasganj",
            "vehicle": r.get("vehicleType") or r.get("vehicle") or "Motorcycle",
            "bankDetails": {
                "accountHolder": bank.get("accountHolder") or r.get("name") or "",
                "bankName": bank.get("bankName") or ("UPI Linked" if bank.get("upiId") else "Bank Account Not Linked"),
                "accountNumberMasked": masked_acc,
                "ifsc": bank.get("ifsc") or "",
                "upiId": bank.get("upiId") or "",
                "verified": bool(bank.get("verified", bool(bank_acc))),
            },
            "tripCount": trip_count,
            "baseFare": base_fare,
            "distanceSurge": distance_surge,
            "tips": tips,
            "bonusAmount": bonus_amt,
            "netPayable": net_payable,
            "status": status_label,
            "utr": utr,
            "paidAt": paid_at,
            "cycleDueToday": status_label == "DUE_TODAY",
        })

    due_today_partners = [p for p in partner_records if p["status"] == "DUE_TODAY"]
    due_today_riders = [r for r in rider_records if r["status"] == "DUE_TODAY"]
    due_today_total = sum(p["netPayable"] for p in due_today_partners) + sum(r["netPayable"] for r in due_today_riders)

    total_bonus_val = sum(float(b.get("amount") or 0.0) for b in (bonuses_db or []))
    total_comp_val = sum(float(c.get("amount") or 0.0) for c in (compensations_db or []))

    overview_payload = {
        "ok": True,
        "kpis": {
            "totalDisbursedCycle": round(total_partner_disbursed + total_rider_disbursed, 2),
            "pendingPartnerPayables": round(total_partner_pending, 2),
            "pendingRiderPayables": round(total_rider_pending, 2),
            "dueTodayAmount": round(due_today_total, 2),
            "dueTodayCount": len(due_today_partners) + len(due_today_riders),
            "totalBonusDisbursed": round(total_bonus_val, 2),
            "totalCompensations": round(total_comp_val, 2),
        },
        "cycle": {
            "cycleId": f"CYCLE-WEEKLY-{start_of_week.strftime('%Y%W')}",
            "startDate": start_of_week.strftime("%Y-%m-%d"),
            "endDate": end_of_week.strftime("%Y-%m-%d"),
            "payoutDay": "Wednesday",
            "isPayoutDay": now.weekday() == 2,
            "dueTodayPartnersCount": len(due_today_partners),
            "dueTodayRidersCount": len(due_today_riders),
        },
        "gstRulesSummary": {
            "registered": reg_stl,
            "unregistered": unreg_stl,
            "deliveryGstRatePct": round(del_gst_rate_cfg * 100.0, 1),
        },
        "partners": partner_records,
        "riders": rider_records,
        "batches": batches_db,
        "compensations": compensations_db,
    }
    await hybrid_cache.set(cache_key, overview_payload, ttl_seconds=20)
    return overview_payload


@router.post("/payouts/disburse", summary="Disburse Single Payout with Bank UTR")
async def disburse_payout(
    body: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Records real payout disbursal with mandatory Bank UTR, updates entity status,
    and creates double-entry general ledger voucher.
    """
    from datetime import datetime, timezone
    from app.services.general_ledger_service import general_ledger_service

    entity_id = str(body.get("entityId") or "")
    entity_type = str(body.get("entityType") or "partner").lower()
    amount = float(body.get("amount") or 0.0)
    utr = str(body.get("utr") or "").strip()
    mode = str(body.get("mode") or "IMPS")
    notes = str(body.get("notes") or "Weekly Payout Disbursed")
    admin_id = getattr(user, "id", None) or getattr(user, "email", None) or "super_admin"

    if not entity_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="entityId is required.")
    if not utr:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Bank UTR number is mandatory.")

    now_iso = datetime.now(timezone.utc).isoformat()
    record = {
        "entityId": entity_id,
        "entityType": entity_type,
        "amount": amount,
        "utr": utr,
        "mode": mode,
        "notes": notes,
        "orderIds": [str(x) for x in (body.get("orderIds") or []) if x],
        "status": "PAID",
        "paidBy": str(admin_id),
        "paidAt": now_iso,
        "createdAt": now_iso,
    }
    await database.insert_one("financial_payout_disbursals", record)

    if entity_type == "partner":
        try:
            from app.services.settlement_engine import mark_partner_payout_disbursed
            await mark_partner_payout_disbursed(
                entity_id,
                utr,
                now_iso,
                paid_amount=amount,
                order_ids=body.get("orderIds"),
            )
        except Exception as e:
            logger.warning("Partner settlement sync warning on disbursal: %s", e)
    elif entity_type == "rider":
        try:
            from app.services.settlement_engine import mark_rider_payout_disbursed
            await mark_rider_payout_disbursed(
                entity_id,
                utr,
                now_iso,
                paid_amount=amount,
                order_ids=body.get("orderIds"),
            )
        except Exception as e:
            logger.warning("Rider settlement sync warning on disbursal: %s", e)

    # Post double-entry general ledger voucher
    try:
        if entity_type == "partner":
            await general_ledger_service.post_partner_settlement_disbursed(
                settlement_id=f"PAYOUT-{entity_id[:8]}",
                partner_id=entity_id,
                payout_amount=amount,
                bank_utr=utr,
                approved_by=str(admin_id),
            )
        else:
            await general_ledger_service.post_rider_settlement_disbursed(
                settlement_id=f"PAYOUT-{entity_id[:8]}",
                rider_id=entity_id,
                payout_amount=amount,
                bank_utr=utr,
                approved_by=str(admin_id),
            )
    except Exception as e:
        logger.warning("GL posting warning for %s payout: %s", entity_type, e)

    try:
        from app.core.email_service import send_partner_settlement_email, send_rider_payout_summary_email
        if entity_type == "partner":
            p_doc = await database.find_one("partner_profiles", {"$or": [{"_id": entity_id}, {"partnerId": entity_id}]}) or {}
            p_email = str(p_doc.get("email") or "").strip().lower()
            if p_email and "@" in p_email:
                stl_pdf = None
                try:
                    from app.services.settlement_engine import settlement_engine
                    from app.services.invoice_pdf_generator import generate_settlement_statement_pdf
                    brk = await settlement_engine.compute_cycle_breakdown(entity_id, "current")
                    stl_pdf = await asyncio.to_thread(generate_settlement_statement_pdf, brk)
                except Exception:
                    pass
                asyncio.create_task(
                    send_partner_settlement_email(
                        partner_email=p_email,
                        business_name=str(p_doc.get("businessName") or p_doc.get("storeName") or "Partner Store"),
                        cycle_period=notes or "Bank Settlement Disbursement",
                        net_payout=amount,
                        gross_orders_count=int(body.get("orderCount") or 0),
                        commission_deducted=float(body.get("commission") or 0.0),
                        tds_deducted=float(body.get("tds") or 0.0),
                        payout_ref=utr,
                        attachment_bytes=stl_pdf,
                        attachment_name=f"QuickPress-Settlement-{utr}.pdf" if stl_pdf else None,
                    )
                )
        else:
            r_doc = await database.find_one("rider_profiles", {"$or": [{"_id": entity_id}, {"riderId": entity_id}]}) or {}
            r_email = str(r_doc.get("email") or "").strip().lower()
            if r_email and "@" in r_email:
                asyncio.create_task(
                    send_rider_payout_summary_email(
                        rider_email=r_email,
                        rider_name=str(r_doc.get("name") or r_doc.get("fullName") or "Captain"),
                        period=notes or f"UTR {utr}",
                        total_trips=int(body.get("trips") or 0),
                        net_earnings=amount,
                        tips_amount=float(body.get("tips") or 0.0),
                        distance_km=float(body.get("distanceKm") or 0.0),
                    )
                )
    except Exception:
        pass

    await hybrid_cache.delete("finance:payouts:overview")
    return {"ok": True, "disbursal": record, "utr": utr, "status": "SETTLED"}


@router.post("/payouts/bulk-disburse", summary="Bulk Disburse Payouts with Common/Batch UTR")
async def bulk_disburse_payouts(
    body: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    from datetime import datetime, timezone
    items = body.get("items") or []
    utr = str(body.get("utr") or "").strip()
    mode = str(body.get("mode") or "NEFT_BULK")
    admin_id = getattr(user, "id", None) or getattr(user, "email", None) or "super_admin"

    if not items:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Items array is required.")
    if not utr:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Batch UTR reference is mandatory.")

    now_iso = datetime.now(timezone.utc).isoformat()
    disbursed_count = 0
    total_disbursed = 0.0

    for item in items:
        entity_id = str(item.get("entityId") or "")
        entity_type = str(item.get("entityType") or "partner").lower()
        amt = float(item.get("amount") or 0.0)
        rec = {
            "entityId": entity_id,
            "entityType": entity_type,
            "amount": amt,
            "utr": utr,
            "mode": mode,
            "orderIds": [str(x) for x in (item.get("orderIds") or []) if x],
            "status": "PAID",
            "paidBy": str(admin_id),
            "paidAt": now_iso,
            "createdAt": now_iso,
        }
        await database.insert_one("financial_payout_disbursals", rec)
        if entity_type == "partner" and entity_id:
            try:
                from app.services.settlement_engine import mark_partner_payout_disbursed
                await mark_partner_payout_disbursed(
                    entity_id,
                    utr,
                    now_iso,
                    paid_amount=amt,
                    order_ids=item.get("orderIds"),
                )
            except Exception as e:
                logger.warning("Partner bulk settlement sync warning: %s", e)
        elif entity_type == "rider" and entity_id:
            try:
                from app.services.settlement_engine import mark_rider_payout_disbursed
                await mark_rider_payout_disbursed(
                    entity_id,
                    utr,
                    now_iso,
                    paid_amount=amt,
                    order_ids=item.get("orderIds"),
                )
            except Exception as e:
                logger.warning("Rider bulk settlement sync warning: %s", e)
        disbursed_count += 1
        total_disbursed += amt

    await hybrid_cache.delete("finance:payouts:overview")
    return {
        "ok": True,
        "disbursedCount": disbursed_count,
        "totalDisbursed": round(total_disbursed, 2),
        "utr": utr,
    }


@router.post("/payouts/bonus-incentive", summary="Award Bonus / Incentive to Partner or Rider")
async def add_bonus_incentive(
    body: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    from datetime import datetime, timezone
    target_type = str(body.get("targetType") or "rider")
    target_id = str(body.get("targetId") or "")
    city = str(body.get("city") or "")
    amount = float(body.get("amount") or 0.0)
    title = str(body.get("title") or "Performance Bonus")
    reason = str(body.get("reason") or "Target achievement")
    admin_id = getattr(user, "id", None) or getattr(user, "email", None) or "super_admin"

    if amount <= 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Amount must be greater than 0.")

    now_iso = datetime.now(timezone.utc).isoformat()
    bonus_record = {
        "targetType": target_type,
        "targetId": target_id,
        "city": city,
        "amount": amount,
        "title": title,
        "reason": reason,
        "awardedBy": str(admin_id),
        "createdAt": now_iso,
    }
    await database.insert_one("financial_bonus_incentives", bonus_record)
    await hybrid_cache.delete("finance:payouts:overview")
    return {"ok": True, "bonus": bonus_record}


@router.post("/payouts/customer-compensation", summary="Issue Customer Compensation")
async def issue_customer_compensation(
    body: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    from datetime import datetime, timezone
    customer_id = str(body.get("customerId") or "")
    customer_name = str(body.get("customerName") or "Customer")
    customer_phone = str(body.get("customerPhone") or "")
    order_id = str(body.get("orderId") or "")
    amount = float(body.get("amount") or 0.0)
    reason = str(body.get("reason") or "Service Delay / Quality Complaint")
    mode = str(body.get("mode") or "WALLET_CREDIT")
    utr = str(body.get("utr") or "")
    admin_id = getattr(user, "id", None) or getattr(user, "email", None) or "super_admin"

    if amount <= 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Amount must be greater than 0.")

    now_iso = datetime.now(timezone.utc).isoformat()
    record = {
        "customerId": customer_id,
        "customerName": customer_name,
        "customerPhone": customer_phone,
        "orderId": order_id,
        "amount": amount,
        "reason": reason,
        "mode": mode,
        "utr": utr,
        "issuedBy": str(admin_id),
        "createdAt": now_iso,
    }
    await database.insert_one("financial_customer_compensations", record)

    # If wallet credit, credit customer wallet
    if mode == "WALLET_CREDIT" and customer_id:
        try:
            from app.services.wallet_service import wallet_service
            await wallet_service.credit(
                user_id=customer_id,
                amount=amount,
                description=f"Compensation refund for Order #{order_id}: {reason}",
                reference_id=f"COMP-{now_iso[:10]}",
            )
        except Exception as e:
            logger.warning("Wallet credit warning for customer compensation: %s", e)

    await hybrid_cache.delete("finance:payouts:overview")
    return {"ok": True, "compensation": record}


@router.get("/analytics/pod-opt-out-rates", summary="Pod-Wise Captain Opt-Out Rate & Fixed Slot Alerts")
async def get_pod_opt_out_rates(
    thresholdPct: float = Query(15.0, ge=1.0, le=100.0),
    user: User = Depends(optional_user),
) -> Dict[str, Any]:
    """Return pod-wise captain opt-out rate telemetry; alerts Ops when rate >= 15%."""
    from app.services.smart_2ride_engine import smart_2ride_engine

    return await smart_2ride_engine.compute_pod_opt_out_rates(threshold_pct=thresholdPct)



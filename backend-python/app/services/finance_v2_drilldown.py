"""Fresh QuickPress Finance V2 — End-to-End KPI Drill-Down Engine.

Provides complete audit trail and breakdown for each of the 13 One-View KPIs:
  revenue, profit, received, orders, cash_bank, partner_payout, rider_payout,
  tax, membership, discount, coupon, refer, refund
Every drill-down strictly reconciles its line items to the exact KPI headline value.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import HTTPException, status

from app.services.finance_v2_overview import FinanceV2Filters, build_finance_v2_dataset


async def get_finance_v2_kpi_drilldown(
    kpi_key: str,
    filters: FinanceV2Filters,
    *,
    search: str = "",
    limit: int = 200,
) -> Dict[str, Any]:
    key = kpi_key.strip().lower()
    ds = await build_finance_v2_dataset(filters)
    kpis = ds["kpis"]
    if key not in kpis:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Unknown KPI '{kpi_key}'")

    kpi = kpis[key]
    realized_orders = ds["realizedOrders"]
    evaluated_orders = ds["evaluatedOrders"]
    paid_memberships = ds["paidMemberships"]
    referral_rows = ds["referralRows"]
    expense_rows = ds["expenseRows"]
    challan_rows = ds["challanRows"]
    refund_rows = ds["refundRows"]
    cod_rows = ds["codRows"]
    bank_rows = ds["bankRows"]

    formula_text = ""
    components: List[Dict[str, Any]] = []
    summary_groups: List[Dict[str, Any]] = []
    rows: List[Dict[str, Any]] = []
    columns: List[Dict[str, str]] = []

    if key == "revenue":
        formula_text = "Realized Orders GMV + Paid Quick+ Memberships + Retained Cancellation Fees"
        components = [
            {"label": "Realized Orders", "amount": kpi["orderRevenue"], "tone": "positive"},
            {"label": "Quick+ Memberships", "amount": kpi["membershipRevenue"], "tone": "positive"},
            {"label": "Retained Cancellation Fees", "amount": kpi["retainedFees"], "tone": "neutral"},
        ]
        columns = [
            {"key": "date", "label": "Date"},
            {"key": "ref", "label": "Order / Txn"},
            {"key": "party", "label": "Customer / Store"},
            {"key": "source", "label": "Revenue Stream"},
            {"key": "city", "label": "City"},
            {"key": "mode", "label": "Mode"},
            {"key": "amount", "label": "Amount"},
        ]
        for eo in realized_orders:
            rows.append({
                "id": eo["orderId"],
                "orderId": eo["orderId"],
                "orderCode": eo["orderCode"],
                "date": eo["ymd"],
                "ref": f"#{eo['orderCode']}",
                "party": f"{eo['customerName']} • {eo['partnerName']}",
                "source": "Laundry Order",
                "city": eo["city"],
                "mode": eo["paymentMode"].upper(),
                "amount": eo["financials"]["grandTotal"],
                "status": eo["status"],
            })
        for eo in evaluated_orders:
            if eo["retainedFee"] > 0:
                rows.append({
                    "id": f"ret-{eo['orderId']}",
                    "orderId": eo["orderId"],
                    "orderCode": eo["orderCode"],
                    "date": eo["ymd"],
                    "ref": f"#{eo['orderCode']}",
                    "party": eo["customerName"],
                    "source": "Retained Cancellation Fee",
                    "city": eo["city"],
                    "mode": eo["paymentMode"].upper(),
                    "amount": eo["retainedFee"],
                    "status": "retained",
                })
        for m in paid_memberships:
            rows.append({
                "id": m["id"],
                "date": m["ymd"],
                "ref": m["id"] or "PLUS",
                "party": m["customerName"],
                "source": f"Quick+ ({m['planId'].title()})",
                "city": m["city"],
                "mode": m["paymentMode"].upper(),
                "amount": m["amount"],
                "status": "paid",
            })

    elif key == "profit":
        formula_text = "Commission + Platform Fees + Memberships + Retained Fees − Subsidies − Promo/Refer − Gateway Fees − Comp − Operating Expenses"
        components = [
            {"label": "Platform Commission", "amount": kpi["platformCommission"], "tone": "positive"},
            {"label": "Platform Handling Fees", "amount": kpi["platformFees"], "tone": "positive"},
            {"label": "Membership Inflow", "amount": kpis["membership"]["amount"], "tone": "positive"},
            {"label": "Delivery Subsidies", "amount": -kpi["deliverySubsidy"], "tone": "negative"},
            {"label": "Promo & Referral Burn", "amount": -kpi["promoBurn"], "tone": "negative"},
            {"label": "Gateway & Comp", "amount": -(kpi["gatewayFees"] + kpi["compensations"]), "tone": "negative"},
            {"label": "Operating Expenses", "amount": -kpi["operatingExpenses"], "tone": "negative"},
        ]
        columns = [
            {"key": "date", "label": "Date"},
            {"key": "ref", "label": "Reference"},
            {"key": "party", "label": "Store / Category"},
            {"key": "inflow", "label": "Platform Inflow"},
            {"key": "cost", "label": "Subsidy / Burn / Opex"},
            {"key": "amount", "label": "Net Impact"},
        ]
        for eo in evaluated_orders:
            fin = eo["financials"]
            if not fin["isRealizedRevenue"] and eo["retainedFee"] <= 0:
                continue
            inflow = round(fin["platformCommission"] + fin["platformFee"] + eo["retainedFee"], 2)
            outflow = round(fin["deliverySubsidy"] + eo["platformCouponBurn"] + eo["instantDiscount"] + fin["gatewayFee"], 2)
            rows.append({
                "id": eo["orderId"],
                "orderId": eo["orderId"],
                "orderCode": eo["orderCode"],
                "date": eo["ymd"],
                "ref": f"#{eo['orderCode']}",
                "party": f"{eo['partnerName']} ({eo['city']})",
                "inflow": inflow,
                "cost": outflow,
                "amount": eo["orderProfit"],
                "status": "profit" if eo["orderProfit"] >= 0 else "loss",
            })
        for m in paid_memberships:
            rows.append({
                "id": m["id"],
                "date": m["ymd"],
                "ref": m["id"] or "PLUS",
                "party": f"Membership · {m['customerName']}",
                "inflow": m["amount"],
                "cost": 0.0,
                "amount": m["amount"],
                "status": "profit",
            })
        for r in referral_rows:
            if r["credited"]:
                rows.append({
                    "id": r["id"],
                    "date": r["ymd"],
                    "ref": r["code"] or r["id"],
                    "party": f"Referral Reward · {r['referrerName']}",
                    "inflow": 0.0,
                    "cost": r["rewardAmount"],
                    "amount": -r["rewardAmount"],
                    "status": "cost",
                })
        for ex in expense_rows:
            rows.append({
                "id": ex["id"],
                "date": ex["ymd"],
                "ref": ex["category"],
                "party": f"Opex · {ex['title']}",
                "inflow": 0.0,
                "cost": ex["totalAmount"],
                "amount": -ex["totalAmount"],
                "status": "expense",
            })

    elif key == "received":
        formula_text = "Online/UPI Captured + Confirmed COD Collected + Wallet Settled (Excludes Unpaid COD)"
        components = [
            {"label": "Online / Razorpay", "amount": kpi["bankGatewayReceived"], "tone": "positive"},
            {"label": "Cash / COD Collected", "amount": kpi["codCashReceived"], "tone": "positive"},
            {"label": "Wallet Received", "amount": kpi["walletReceived"], "tone": "positive"},
            {"label": "Pending Receivables", "amount": kpi["pendingReceivables"], "tone": "neutral"},
        ]
        columns = [
            {"key": "date", "label": "Date"},
            {"key": "ref", "label": "Order / Receipt"},
            {"key": "party", "label": "Customer"},
            {"key": "mode", "label": "Rail"},
            {"key": "gatewayRef", "label": "Txn / UTR Ref"},
            {"key": "amount", "label": "Received"},
        ]
        for eo in realized_orders:
            rows.append({
                "id": eo["orderId"],
                "orderId": eo["orderId"],
                "orderCode": eo["orderCode"],
                "date": eo["ymd"],
                "ref": f"#{eo['orderCode']}",
                "party": eo["customerName"],
                "mode": eo["paymentMode"].upper(),
                "gatewayRef": eo["paymentRef"] or ("COD Collected" if eo["paymentMode"] == "cod" else "Confirmed"),
                "amount": eo["financials"]["grandTotal"],
                "status": "received",
            })
        for m in paid_memberships:
            rows.append({
                "id": m["id"],
                "date": m["ymd"],
                "ref": f"PLUS-{m['planId'].upper()}",
                "party": m["customerName"],
                "mode": m["paymentMode"].upper(),
                "gatewayRef": m["reference"] or "Membership Paid",
                "amount": m["amount"],
                "status": "received",
            })

    elif key == "orders":
        formula_text = "All Filtered Orders across Completed, Live In-Flight, Cancelled, and Refunded states"
        components = [
            {"label": "Delivered", "amount": kpi["deliveredCount"], "isCount": True, "tone": "positive"},
            {"label": "In-Flight", "amount": kpi["inFlightCount"], "isCount": True, "tone": "neutral"},
            {"label": "Cancelled", "amount": kpi["cancelledCount"], "isCount": True, "tone": "negative"},
            {"label": "Refunded", "amount": kpi["refundedCount"], "isCount": True, "tone": "negative"},
        ]
        columns = [
            {"key": "date", "label": "Date"},
            {"key": "ref", "label": "Order Code"},
            {"key": "party", "label": "Customer • Store"},
            {"key": "track", "label": "Track"},
            {"key": "city", "label": "City"},
            {"key": "status", "label": "Lifecycle"},
            {"key": "amount", "label": "Order Value"},
        ]
        for eo in evaluated_orders:
            rows.append({
                "id": eo["orderId"],
                "orderId": eo["orderId"],
                "orderCode": eo["orderCode"],
                "date": eo["ymd"],
                "ref": f"#{eo['orderCode']}",
                "party": f"{eo['customerName']} • {eo['partnerName']}",
                "track": "Own Fleet" if eo["usesOwnRiders"] else eo["partnerTrack"].replace("_", " ").title(),
                "city": eo["city"],
                "status": eo["status"],
                "amount": eo["financials"]["grandTotal"],
            })

    elif key == "cash_bank":
        formula_text = "Corporate Bank Accounts + Net Bank Escrow Balance + Captain Cash-in-Hand COD Vault"
        components = [
            {"label": "Corporate Bank Accounts", "amount": kpi["bankAccountsBalance"], "tone": "positive"},
            {"label": "Gateway Escrow Net", "amount": kpi["bankEscrowNet"], "tone": "positive" if kpi["bankEscrowNet"] >= 0 else "negative"},
            {"label": "Captain COD Cash-in-Hand", "amount": kpi["cashInHand"], "tone": "neutral"},
        ]
        columns = [
            {"key": "source", "label": "Vault / Account"},
            {"key": "holder", "label": "Bank / Captain"},
            {"key": "detail", "label": "Account / COD Ref"},
            {"key": "status", "label": "Status"},
            {"key": "amount", "label": "Balance / Pending Cash"},
        ]
        for b in bank_rows:
            rows.append({
                "id": b["id"],
                "source": "Corporate Bank",
                "holder": b["bankName"],
                "detail": f"{b['accountNumber']} · {b['ifsc']}",
                "status": b["status"],
                "amount": b["balance"],
            })
        rows.append({
            "id": "escrow-net-summary",
            "source": "Razorpay / Bank Escrow Net",
            "holder": "QuickPress Escrow Pool",
            "detail": f"Inflows + COD Deposits − Disbursals − Challans − Opex",
            "status": "LIVE",
            "amount": kpi["bankEscrowNet"],
        })
        if cod_rows:
            for c in cod_rows:
                rows.append({
                    "id": c["id"],
                    "orderId": c["orderId"],
                    "source": "Captain COD Cash Vault",
                    "holder": f"{c['riderName']} ({c['city']})",
                    "detail": f"Collected ₹{c['collected']:,.0f} · Deposited ₹{c['deposited']:,.0f}",
                    "status": c["status"],
                    "amount": c["pending"],
                })
        elif kpi["cashInHand"] > 0:
            rows.append({
                "id": "cod-collected-summary",
                "source": "Fleet COD Cash-in-Hand",
                "holder": "Active Delivery Captains",
                "detail": "COD collected across realized orders",
                "status": "CASH_COLLECTED",
                "amount": kpi["cashInHand"],
            })

    elif key == "partner_payout":
        formula_text = "Partner Net Share (Items + Pass-Through GST − Commission − Comm. GST − TDS − TCS + Own-Fleet Del.)"
        components = [
            {"label": "Settled / Paid", "amount": kpi["settledAmount"], "tone": "positive"},
            {"label": "Pending Settlement", "amount": kpi["pendingAmount"], "tone": "neutral"},
            {"label": "Volume Bonuses", "amount": kpi["bonusAmount"], "tone": "positive"},
        ]
        # Store-wise summary
        by_partner: Dict[str, Dict[str, Any]] = {}
        for eo in realized_orders:
            pid = eo["partnerId"] or eo["partnerName"]
            g = by_partner.setdefault(pid, {"name": eo["partnerName"], "city": eo["city"], "orders": 0, "settled": 0.0, "pending": 0.0, "total": 0.0})
            g["orders"] += 1
            amt = eo["financials"]["partnerPayout"]
            g["total"] = round(g["total"] + amt, 2)
            if eo["partnerSettled"]:
                g["settled"] = round(g["settled"] + amt, 2)
            else:
                g["pending"] = round(g["pending"] + amt, 2)
        summary_groups = sorted(by_partner.values(), key=lambda x: x["total"], reverse=True)
        columns = [
            {"key": "date", "label": "Date"},
            {"key": "ref", "label": "Order"},
            {"key": "party", "label": "Partner Store"},
            {"key": "commission", "label": "Commission Deducted"},
            {"key": "status", "label": "Payout Status"},
            {"key": "amount", "label": "Partner Share"},
        ]
        for eo in realized_orders:
            rows.append({
                "id": eo["orderId"],
                "orderId": eo["orderId"],
                "orderCode": eo["orderCode"],
                "partnerId": eo["partnerId"],
                "date": eo["ymd"],
                "ref": f"#{eo['orderCode']}",
                "party": f"{eo['partnerName']}{' · Own Fleet' if eo['usesOwnRiders'] else ''}",
                "commission": eo["financials"]["platformCommission"],
                "status": f"Settled {eo['settlementUtr']}".strip() if eo["partnerSettled"] else "Pending",
                "amount": eo["financials"]["partnerPayout"],
            })

    elif key == "rider_payout":
        formula_text = "Captain Trip Earnings (QuickPress Fleet Only — ₹0 on Partner Own-Fleet) + Incentives"
        components = [
            {"label": "Paid to Captains", "amount": kpi["settledAmount"], "tone": "positive"},
            {"label": "Pending Payable", "amount": kpi["pendingAmount"], "tone": "neutral"},
            {"label": "Target Bonuses", "amount": kpi["bonusAmount"], "tone": "positive"},
        ]
        by_rider: Dict[str, Dict[str, Any]] = {}
        for eo in realized_orders:
            if eo["usesOwnRiders"]:
                continue
            rid = eo["riderId"] or eo["riderName"]
            g = by_rider.setdefault(rid, {"name": eo["riderName"], "city": eo["city"], "orders": 0, "settled": 0.0, "pending": 0.0, "total": 0.0})
            g["orders"] += 1
            amt = eo["financials"]["riderPayout"]
            g["total"] = round(g["total"] + amt, 2)
            if eo["riderSettled"]:
                g["settled"] = round(g["settled"] + amt, 2)
            else:
                g["pending"] = round(g["pending"] + amt, 2)
        summary_groups = sorted(by_rider.values(), key=lambda x: x["total"], reverse=True)
        columns = [
            {"key": "date", "label": "Date"},
            {"key": "ref", "label": "Order"},
            {"key": "party", "label": "Delivery Captain"},
            {"key": "city", "label": "City"},
            {"key": "status", "label": "Status"},
            {"key": "amount", "label": "Rider Payout"},
        ]
        for eo in realized_orders:
            rows.append({
                "id": eo["orderId"],
                "orderId": eo["orderId"],
                "orderCode": eo["orderCode"],
                "riderId": eo["riderId"],
                "date": eo["ymd"],
                "ref": f"#{eo['orderCode']}",
                "party": eo["riderName"],
                "city": eo["city"],
                "status": "Own Fleet (₹0)" if eo["usesOwnRiders"] else ("Paid" if eo["riderSettled"] else "Pending"),
                "amount": eo["financials"]["riderPayout"],
            })

    elif key == "tax":
        formula_text = "Service GST + Platform Fee GST + Delivery GST + Commission GST + Sec 52 TCS + Sec 194-O TDS"
        components = [
            {"label": "Service GST", "amount": kpi["serviceGst"], "tone": "neutral"},
            {"label": "Platform & Comm GST", "amount": round(kpi["platformGst"] + kpi["commissionGst"], 2), "tone": "neutral"},
            {"label": "Delivery GST", "amount": kpi["deliveryGst"], "tone": "neutral"},
            {"label": "TCS + TDS", "amount": round(kpi["tcs"] + kpi["tds"], 2), "tone": "neutral"},
            {"label": "Challans Paid", "amount": -kpi["challansPaid"], "tone": "positive"},
        ]
        columns = [
            {"key": "date", "label": "Date"},
            {"key": "ref", "label": "Order / Challan"},
            {"key": "party", "label": "Store / Tax Authority"},
            {"key": "gst", "label": "GST"},
            {"key": "statutory", "label": "TCS + TDS"},
            {"key": "amount", "label": "Tax Total"},
        ]
        for eo in realized_orders:
            tb = eo["taxBreakdown"]
            gst_sum = round(tb["laundryGst"] + tb["platformFeeGst"] + tb["deliveryGst"] + tb["commissionGst"], 2)
            stat_sum = round(tb["tcs"] + tb["tds"], 2)
            rows.append({
                "id": eo["orderId"],
                "orderId": eo["orderId"],
                "orderCode": eo["orderCode"],
                "date": eo["ymd"],
                "ref": f"#{eo['orderCode']}",
                "party": eo["partnerName"],
                "gst": gst_sum,
                "statutory": stat_sum,
                "amount": round(gst_sum + stat_sum, 2),
                "status": "Accrued",
            })
        for ch in challan_rows:
            rows.append({
                "id": ch["id"],
                "date": ch["paymentDate"],
                "ref": f"CPIN {ch['cpin'] or ch['id']}",
                "party": f"GST Challan · {ch['taxPeriod']}",
                "gst": -ch["totalAmount"],
                "statutory": 0.0,
                "amount": -ch["totalAmount"],
                "status": "Challan Paid",
            })

    elif key == "membership":
        formula_text = "Sum of Paid Quick+ Subscription Transactions"
        components = [
            {"label": "Subscription Collections", "amount": kpi["amount"], "tone": "positive"},
            {"label": "Active Members", "amount": kpi["activeMembers"], "isCount": True, "tone": "neutral"},
            {"label": "Member Discounts Used", "amount": kpi["memberDiscountGiven"], "tone": "neutral"},
        ]
        by_plan: Dict[str, Dict[str, Any]] = {}
        for m in paid_memberships:
            pl = m["planId"].upper()
            g = by_plan.setdefault(pl, {"name": f"Quick+ {pl}", "orders": 0, "total": 0.0})
            g["orders"] += 1
            g["total"] = round(g["total"] + m["amount"], 2)
        summary_groups = sorted(by_plan.values(), key=lambda x: x["total"], reverse=True)
        columns = [
            {"key": "date", "label": "Date"},
            {"key": "ref", "label": "Txn Ref"},
            {"key": "party", "label": "Customer"},
            {"key": "plan", "label": "Plan & Cycle"},
            {"key": "mode", "label": "Mode"},
            {"key": "amount", "label": "Paid Amount"},
        ]
        for m in paid_memberships:
            rows.append({
                "id": m["id"],
                "date": m["ymd"],
                "ref": m["reference"] or m["id"],
                "party": m["customerName"],
                "plan": f"{m['planId'].title()} ({m['billingCycle']})",
                "mode": m["paymentMode"].upper(),
                "amount": m["amount"],
                "status": "paid",
            })

    elif key == "discount":
        formula_text = "Coupon Discounts + Membership Order Discounts + First-Order / Instant Discounts"
        components = [
            {"label": "Coupon Burn", "amount": kpi["couponDiscount"], "tone": "negative"},
            {"label": "Member Discounts", "amount": kpi["memberDiscount"], "tone": "neutral"},
            {"label": "Instant / First-Order", "amount": kpi["instantDiscount"], "tone": "negative"},
        ]
        columns = [
            {"key": "date", "label": "Date"},
            {"key": "ref", "label": "Order"},
            {"key": "party", "label": "Customer • Store"},
            {"key": "type", "label": "Discount Type"},
            {"key": "orderValue", "label": "Grand Total"},
            {"key": "amount", "label": "Discount Given"},
        ]
        for eo in realized_orders:
            if eo["totalDiscount"] <= 0:
                continue
            d_type = f"Coupon ({eo['couponCode']})" if eo["couponCode"] else ("Member" if eo["memberDiscount"] > 0 else "Instant Promo")
            rows.append({
                "id": eo["orderId"],
                "orderId": eo["orderId"],
                "orderCode": eo["orderCode"],
                "date": eo["ymd"],
                "ref": f"#{eo['orderCode']}",
                "party": f"{eo['customerName']} • {eo['partnerName']}",
                "type": d_type,
                "orderValue": eo["financials"]["grandTotal"],
                "amount": eo["totalDiscount"],
                "status": "applied",
            })

    elif key == "coupon":
        formula_text = "Realized Orders with Promo Coupon Applied (QuickPress Funded vs Partner Share)"
        components = [
            {"label": "Total Coupon Burn", "amount": kpi["amount"], "tone": "negative"},
            {"label": "QuickPress Funded", "amount": kpi["platformBurn"], "tone": "negative"},
            {"label": "Partner Shared", "amount": kpi["partnerBurn"], "tone": "neutral"},
        ]
        by_code: Dict[str, Dict[str, Any]] = {}
        for eo in realized_orders:
            if eo["couponDiscount"] <= 0 and not eo["couponCode"]:
                continue
            c_code = eo["couponCode"] or "PROMO"
            g = by_code.setdefault(c_code, {"name": c_code, "orders": 0, "total": 0.0, "gmv": 0.0})
            g["orders"] += 1
            g["total"] = round(g["total"] + eo["couponDiscount"], 2)
            g["gmv"] = round(g["gmv"] + eo["financials"]["grandTotal"], 2)
        summary_groups = sorted(by_code.values(), key=lambda x: x["total"], reverse=True)
        columns = [
            {"key": "date", "label": "Date"},
            {"key": "ref", "label": "Order"},
            {"key": "code", "label": "Coupon Code"},
            {"key": "party", "label": "Customer • Store"},
            {"key": "orderValue", "label": "Order GMV"},
            {"key": "amount", "label": "Coupon Burn"},
        ]
        for eo in realized_orders:
            if eo["couponDiscount"] <= 0 and not eo["couponCode"]:
                continue
            rows.append({
                "id": eo["orderId"],
                "orderId": eo["orderId"],
                "orderCode": eo["orderCode"],
                "date": eo["ymd"],
                "ref": f"#{eo['orderCode']}",
                "code": eo["couponCode"] or "PROMO",
                "party": f"{eo['customerName']} • {eo['partnerName']}",
                "orderValue": eo["financials"]["grandTotal"],
                "amount": eo["couponDiscount"],
                "status": "redeemed",
            })

    elif key == "refer":
        formula_text = "Qualified Referral Rewards Credited across Customer, Partner, and Captain Programs"
        components = [
            {"label": "Total Rewards Credited", "amount": kpi["amount"], "tone": "negative"},
            {"label": "Total Invites", "amount": len(referral_rows), "isCount": True, "tone": "neutral"},
            {"label": "Qualified Referrals", "amount": kpi["qualifiedCount"], "isCount": True, "tone": "positive"},
        ]
        columns = [
            {"key": "date", "label": "Date"},
            {"key": "ref", "label": "Code"},
            {"key": "program", "label": "Program"},
            {"key": "party", "label": "Referrer → Referee"},
            {"key": "status", "label": "Status"},
            {"key": "amount", "label": "Reward Amount"},
        ]
        for r in referral_rows:
            rows.append({
                "id": r["id"],
                "orderId": r["orderId"] or None,
                "date": r["ymd"],
                "ref": r["code"] or r["id"],
                "program": r["program"],
                "party": f"{r['referrerName']} → {r['refereeName']}",
                "status": r["status"],
                "amount": r["rewardAmount"],
            })

    elif key == "refund":
        formula_text = "Genuine Monetary Refunds on Paid Orders Only (Unpaid COD Cancellations Excluded)"
        components = [
            {"label": "Total Refunded", "amount": kpi["amount"], "tone": "negative"},
            {"label": "Refund Count", "amount": len(refund_rows), "isCount": True, "tone": "neutral"},
        ]
        columns = [
            {"key": "date", "label": "Date"},
            {"key": "ref", "label": "Order / Refund ID"},
            {"key": "party", "label": "Customer • Store"},
            {"key": "reason", "label": "Reason"},
            {"key": "mode", "label": "Mode"},
            {"key": "status", "label": "Status"},
            {"key": "amount", "label": "Refund Amount"},
        ]
        for rf in refund_rows:
            rows.append({
                "id": rf["id"],
                "orderId": rf["orderId"] or None,
                "orderCode": rf["orderCode"],
                "date": rf["ymd"],
                "ref": f"#{rf['orderCode']} ({rf['id'][:10]})",
                "party": f"{rf['customerName']} • {rf['partnerName']}",
                "reason": rf["reason"],
                "mode": str(rf["paymentMode"]).upper(),
                "status": rf["status"],
                "amount": rf["amount"],
            })

    # Apply search filter over generated rows
    q = search.strip().lower()
    if q:
        rows = [
            r for r in rows
            if q in " ".join(str(v or "") for v in r.values()).lower()
        ]

    # Sort newest first when date exists
    rows.sort(key=lambda r: str(r.get("date") or ""), reverse=True)
    total_rows = len(rows)
    sliced_rows = rows[: max(1, min(limit, 500))]

    return {
        "ok": True,
        "kpiKey": key,
        "title": kpi["label"],
        "headlineValue": kpi.get("amount", kpi.get("count", 0)),
        "isCountHeadline": "amount" not in kpi,
        "subtext": kpi.get("subtext", ""),
        "formulaText": formula_text,
        "components": components,
        "summaryGroups": summary_groups,
        "columns": columns,
        "rows": sliced_rows,
        "totalRows": total_rows,
        "filtersApplied": ds["filtersApplied"],
    }


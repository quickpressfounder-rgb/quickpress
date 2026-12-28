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
    day_map: Dict[str, Dict[str, Any]] = {}
    city_map: Dict[str, Dict[str, Any]] = {}

    def _add_breakdown(ymd_val: str, city_val: str, amount_val: float, count_val: int = 1) -> None:
        d_key = str(ymd_val or "Unknown").strip() or "Unknown"
        d_ent = day_map.setdefault(d_key, {"date": d_key, "count": 0, "amount": 0.0})
        d_ent["count"] += count_val
        d_ent["amount"] = round(d_ent["amount"] + float(amount_val or 0.0), 2)

        c_key = str(city_val or "Unknown").strip() or "Unknown"
        c_ent = city_map.setdefault(c_key, {"city": c_key, "count": 0, "amount": 0.0})
        c_ent["count"] += count_val
        c_ent["amount"] = round(c_ent["amount"] + float(amount_val or 0.0), 2)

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
        by_rev: Dict[str, Dict[str, Any]] = {}
        for eo in realized_orders:
            amt = eo["financials"]["grandTotal"]
            _add_breakdown(eo["ymd"], eo["city"], amt, 1)
            g = by_rev.setdefault(eo["partnerId"] or eo["partnerName"], {"name": eo["partnerName"], "city": eo["city"], "orders": 0, "total": 0.0})
            g["orders"] += 1
            g["total"] = round(g["total"] + amt, 2)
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
                "amount": amt,
                "status": eo["status"],
            })
        for eo in evaluated_orders:
            if eo["retainedFee"] > 0:
                _add_breakdown(eo["ymd"], eo["city"], eo["retainedFee"], 1)
                g = by_rev.setdefault("retained_fees", {"name": "Retained Cancellation Fees", "city": "Platform", "orders": 0, "total": 0.0})
                g["orders"] += 1
                g["total"] = round(g["total"] + eo["retainedFee"], 2)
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
            _add_breakdown(m["ymd"], m["city"], m["amount"], 1)
            g = by_rev.setdefault("memberships", {"name": "Quick+ Memberships", "city": "Platform", "orders": 0, "total": 0.0})
            g["orders"] += 1
            g["total"] = round(g["total"] + m["amount"], 2)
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
        summary_groups = sorted(by_rev.values(), key=lambda x: x["total"], reverse=True)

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
        by_profit: Dict[str, Dict[str, Any]] = {}
        for eo in evaluated_orders:
            fin = eo["financials"]
            if not fin["isRealizedRevenue"] and eo["retainedFee"] <= 0:
                continue
            inflow = round(fin["platformCommission"] + fin["platformFee"] + eo["retainedFee"], 2)
            outflow = round(fin["deliverySubsidy"] + eo["platformCouponBurn"] + eo["instantDiscount"] + fin["gatewayFee"], 2)
            _add_breakdown(eo["ymd"], eo["city"], eo["orderProfit"], 1)
            g = by_profit.setdefault(eo["partnerId"] or eo["partnerName"], {"name": eo["partnerName"], "city": eo["city"], "orders": 0, "gmv": 0.0, "total": 0.0})
            g["orders"] += 1
            g["gmv"] = round(g["gmv"] + fin["grandTotal"], 2)
            g["total"] = round(g["total"] + eo["orderProfit"], 2)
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
            _add_breakdown(m["ymd"], m["city"], m["amount"], 1)
            g = by_profit.setdefault("memberships", {"name": "Quick+ Memberships", "city": "Platform", "orders": 0, "gmv": 0.0, "total": 0.0})
            g["orders"] += 1
            g["gmv"] = round(g["gmv"] + m["amount"], 2)
            g["total"] = round(g["total"] + m["amount"], 2)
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
                _add_breakdown(r["ymd"], "Platform", -r["rewardAmount"], 1)
                g = by_profit.setdefault("referrals", {"name": "Referral Rewards", "city": "Marketing", "orders": 0, "gmv": 0.0, "total": 0.0})
                g["orders"] += 1
                g["total"] = round(g["total"] - r["rewardAmount"], 2)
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
            ex_city = str(ex.get("city") or "Corporate")
            _add_breakdown(ex["ymd"], ex_city, -ex["totalAmount"], 1)
            g = by_profit.setdefault(f"opex-{ex['category']}", {"name": f"Opex · {ex['category']}", "city": ex_city, "orders": 0, "gmv": 0.0, "total": 0.0})
            g["orders"] += 1
            g["total"] = round(g["total"] - ex["totalAmount"], 2)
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
        summary_groups = sorted(by_profit.values(), key=lambda x: abs(x["total"]), reverse=True)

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
        by_rail: Dict[str, Dict[str, Any]] = {}
        for eo in realized_orders:
            amt = eo["financials"]["grandTotal"]
            rail_label = "COD Cash" if eo["paymentMode"] == "cod" else ("Wallet" if eo["paymentMode"] == "wallet" else "Online / UPI / Razorpay")
            _add_breakdown(eo["ymd"], eo["city"], amt, 1)
            g = by_rail.setdefault(rail_label, {"name": rail_label, "orders": 0, "total": 0.0})
            g["orders"] += 1
            g["total"] = round(g["total"] + amt, 2)
            rows.append({
                "id": eo["orderId"],
                "orderId": eo["orderId"],
                "orderCode": eo["orderCode"],
                "date": eo["ymd"],
                "ref": f"#{eo['orderCode']}",
                "party": eo["customerName"],
                "mode": eo["paymentMode"].upper(),
                "gatewayRef": eo["paymentRef"] or ("COD Collected" if eo["paymentMode"] == "cod" else "Confirmed"),
                "amount": amt,
                "status": "received",
            })
        for m in paid_memberships:
            _add_breakdown(m["ymd"], m["city"], m["amount"], 1)
            g = by_rail.setdefault("Quick+ Memberships", {"name": "Quick+ Memberships", "orders": 0, "total": 0.0})
            g["orders"] += 1
            g["total"] = round(g["total"] + m["amount"], 2)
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
        summary_groups = sorted(by_rail.values(), key=lambda x: x["total"], reverse=True)

    elif key == "orders":
        formula_text = "Monetary & Paid-Refund Orders (Unpaid ₹0.00 cancelled entries excluded at source)"
        components = [
            {"label": "Realized Orders", "amount": kpi["realizedCount"], "isCount": True, "tone": "positive"},
            {"label": "Delivered", "amount": kpi["deliveredCount"], "isCount": True, "tone": "positive"},
            {"label": "Refunded (Paid)", "amount": kpi["refundedCount"], "isCount": True, "tone": "negative"},
            {"label": "Unpaid Cancelled Excluded", "amount": kpi.get("unpaidExcludedCount", 0), "isCount": True, "tone": "neutral"},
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
        by_status: Dict[str, Dict[str, Any]] = {}
        for eo in evaluated_orders:
            if not eo.get("hasFinancialMovement"):
                continue
            amt = eo["financials"]["grandTotal"]
            _add_breakdown(eo["ymd"], eo["city"], amt, 1)
            st_label = eo["status"].replace("_", " ").title()
            g = by_status.setdefault(st_label, {"name": st_label, "orders": 0, "total": 0.0})
            g["orders"] += 1
            g["total"] = round(g["total"] + amt, 2)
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
                "amount": amt,
            })
        summary_groups = sorted(by_status.values(), key=lambda x: x["orders"], reverse=True)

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
        summary_groups = [
            {"name": "Corporate Bank Accounts", "orders": len(bank_rows), "total": kpi["bankAccountsBalance"]},
            {"name": "Razorpay / Bank Escrow Net", "orders": 1, "total": kpi["bankEscrowNet"]},
            {"name": "Captain COD Cash-in-Hand", "orders": len(cod_rows) or (1 if kpi["cashInHand"] > 0 else 0), "total": kpi["cashInHand"]},
        ]
        # Build real IST daily Cash & Bank trajectory (instead of non-date category keys)
        for d in sorted(ds["dayWise"], key=lambda x: x["date"]):
            d_net = round(
                float(d.get("received") or 0.0)
                - float(d.get("partnerSettled") or 0.0)
                - float(d.get("riderSettled") or 0.0)
                - float(d.get("expenses") or 0.0),
                2,
            )
            _add_breakdown(d["date"], "All Network", d_net, int(d.get("realizedOrders") or d.get("orders") or 0))
        city_map = {
            "Corporate Bank Accounts": {"city": "Corporate Bank Accounts", "count": len(bank_rows), "amount": kpi["bankAccountsBalance"]},
            "Razorpay / Bank Escrow Net": {"city": "Razorpay / Bank Escrow Net", "count": 1 if kpi["bankEscrowNet"] != 0 else 0, "amount": kpi["bankEscrowNet"]},
            "Captain COD Cash-in-Hand": {"city": "Captain COD Cash-in-Hand", "count": len(cod_rows) or (1 if kpi["cashInHand"] > 0 else 0), "amount": kpi["cashInHand"]},
        }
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
        formula_text = "Partner Net Share = Gross Items − Commission − Comm. GST − TDS − TCS + Own-Fleet Del. (Consolidated per Partner · Decreases on Settlement)"
        components = [
            {"label": "Pending Settlement", "amount": kpi["pendingAmount"], "tone": "negative" if kpi["pendingAmount"] > 0 else "positive"},
            {"label": "Settled / Paid", "amount": kpi["settledAmount"], "tone": "positive"},
            {"label": "Total Accrued", "amount": kpi["amount"], "tone": "neutral"},
            {"label": "Volume Bonuses", "amount": kpi["bonusAmount"], "tone": "positive"},
        ]
        by_partner: Dict[str, Dict[str, Any]] = {}
        for eo in realized_orders:
            pid = eo["partnerId"] or eo["partnerName"]
            g = by_partner.setdefault(
                pid,
                {
                    "partnerId": eo["partnerId"],
                    "name": eo["partnerName"],
                    "city": eo["city"],
                    "usesOwnRiders": eo["usesOwnRiders"],
                    "orders": 0,
                    "gross": 0.0,
                    "commission": 0.0,
                    "deductions": 0.0,
                    "settled": 0.0,
                    "pending": 0.0,
                    "total": 0.0,
                    "minDate": eo["ymd"],
                    "maxDate": eo["ymd"],
                    "utrs": [],
                    "orderCodes": [],
                },
            )
            g["orders"] += 1
            amt = eo["financials"]["partnerPayout"]
            _add_breakdown(eo["ymd"], eo["city"], amt, 1)
            g["gross"] = round(g["gross"] + eo["financials"]["itemsSubtotal"], 2)
            comm_val = float(eo["financials"]["platformCommission"] or 0.0)
            tb = eo["taxBreakdown"]
            deduct_val = round(comm_val + tb["commissionGst"] + tb["tcs"] + tb["tds"], 2)
            g["commission"] = round(g["commission"] + comm_val, 2)
            g["deductions"] = round(g["deductions"] + deduct_val, 2)
            g["total"] = round(g["total"] + amt, 2)
            g["settled"] = round(g["settled"] + eo["partnerSettledAmount"], 2)
            g["pending"] = round(g["pending"] + eo["partnerPendingAmount"], 2)
            if eo["ymd"] and eo["ymd"] != "Unknown":
                g["minDate"] = min(g["minDate"], eo["ymd"]) if g["minDate"] != "Unknown" else eo["ymd"]
                g["maxDate"] = max(g["maxDate"], eo["ymd"]) if g["maxDate"] != "Unknown" else eo["ymd"]
            if eo["settlementUtr"] and eo["settlementUtr"] not in g["utrs"]:
                g["utrs"].append(eo["settlementUtr"])
            if eo["orderCode"]:
                g["orderCodes"].append(f"#{eo['orderCode']}")

        summary_groups = sorted(by_partner.values(), key=lambda x: x["total"], reverse=True)
        columns = [
            {"key": "date", "label": "Settlement Window"},
            {"key": "party", "label": "Partner Store"},
            {"key": "ordersLabel", "label": "Orders"},
            {"key": "gross", "label": "Gross Sales"},
            {"key": "deductions", "label": "Comm. & Tax"},
            {"key": "settled", "label": "Settled / Paid"},
            {"key": "pending", "label": "Pending Payout"},
            {"key": "status", "label": "Status"},
        ]
        for pid, g in by_partner.items():
            p_set = g["settled"]
            p_pend = g["pending"]
            if g["total"] > 0 and p_pend <= 0.01:
                st_str = f"Settled{' · ' + g['utrs'][0] if g['utrs'] else ''}"
            elif p_set > 0:
                st_str = f"Partial (₹{p_set:,.0f} Paid)"
            else:
                st_str = "Pending (Weekly)"
            period_str = (
                g["minDate"]
                if g["minDate"] == g["maxDate"]
                else f"{g['minDate']} → {g['maxDate']}"
            )
            orders_preview = ", ".join(g["orderCodes"][:3])
            if len(g["orderCodes"]) > 3:
                orders_preview += f" +{len(g['orderCodes']) - 3}"
            rows.append({
                "id": f"prt-stl-{pid}",
                "partnerId": g["partnerId"],
                "date": g["maxDate"],
                "period": period_str,
                "party": f"{g['name']} · {g['city']}{' · Own Fleet' if g['usesOwnRiders'] else ''}",
                "ordersLabel": f"{g['orders']} order{'s' if g['orders'] != 1 else ''}" + (f" ({orders_preview})" if orders_preview else ""),
                "gross": g["gross"],
                "deductions": g["deductions"],
                "settled": p_set,
                "pending": p_pend,
                "status": st_str,
                "amount": p_pend,
            })

    elif key == "rider_payout":
        formula_text = "Captain Trip Earnings (QuickPress Fleet Only — ₹0 on Partner Own-Fleet, Consolidated per Captain)"
        components = [
            {"label": "Pending Payable", "amount": kpi["pendingAmount"], "tone": "negative" if kpi["pendingAmount"] > 0 else "positive"},
            {"label": "Paid to Captains", "amount": kpi["settledAmount"], "tone": "positive"},
            {"label": "Total Accrued", "amount": kpi["amount"], "tone": "neutral"},
            {"label": "Target Bonuses", "amount": kpi["bonusAmount"], "tone": "positive"},
        ]
        by_rider: Dict[str, Dict[str, Any]] = {}
        for eo in realized_orders:
            if eo["usesOwnRiders"]:
                continue
            rid = eo["riderId"] or eo["riderName"]
            g = by_rider.setdefault(
                rid,
                {
                    "riderId": eo["riderId"],
                    "name": eo["riderName"],
                    "city": eo["city"],
                    "orders": 0,
                    "settled": 0.0,
                    "pending": 0.0,
                    "total": 0.0,
                    "minDate": eo["ymd"],
                    "maxDate": eo["ymd"],
                    "utrs": [],
                },
            )
            g["orders"] += 1
            amt = eo["financials"]["riderPayout"]
            _add_breakdown(eo["ymd"], eo["city"], amt, 1)
            g["total"] = round(g["total"] + amt, 2)
            g["settled"] = round(g["settled"] + eo["riderSettledAmount"], 2)
            g["pending"] = round(g["pending"] + eo["riderPendingAmount"], 2)
            if eo["ymd"] and eo["ymd"] != "Unknown":
                g["minDate"] = min(g["minDate"], eo["ymd"]) if g["minDate"] != "Unknown" else eo["ymd"]
                g["maxDate"] = max(g["maxDate"], eo["ymd"]) if g["maxDate"] != "Unknown" else eo["ymd"]
            utr_r = eo.get("riderSettlementUtr") or ""
            if utr_r and utr_r not in g["utrs"]:
                g["utrs"].append(utr_r)
        summary_groups = sorted(by_rider.values(), key=lambda x: x["total"], reverse=True)
        columns = [
            {"key": "date", "label": "Settlement Window"},
            {"key": "party", "label": "Delivery Captain"},
            {"key": "city", "label": "City"},
            {"key": "ordersLabel", "label": "Trips"},
            {"key": "settled", "label": "Paid"},
            {"key": "pending", "label": "Pending Payable"},
            {"key": "status", "label": "Status"},
        ]
        for rid, g in by_rider.items():
            r_set = g["settled"]
            r_pend = g["pending"]
            if g["total"] > 0 and r_pend <= 0.01:
                r_st = f"Paid{' · ' + g['utrs'][0] if g['utrs'] else ''}"
            elif r_set > 0:
                r_st = f"Partial (₹{r_set:,.0f} Paid)"
            else:
                r_st = "Pending"
            rows.append({
                "id": f"rdr-stl-{rid}",
                "riderId": g["riderId"],
                "date": g["maxDate"],
                "party": g["name"],
                "city": g["city"],
                "ordersLabel": f"{g['orders']} trip{'s' if g['orders'] != 1 else ''}",
                "settled": r_set,
                "pending": r_pend,
                "status": r_st,
                "amount": r_pend,
            })

    elif key == "tax":
        formula_text = "QuickPress Output GST (Sec 9(5) + Platform + Delivery + Commission GST) + TCS/TDS − OPEX ITC − Paid Challans (Partner GSTR-1 shown separately)"
        components = [
            {"label": "QP Output GST", "amount": round(kpi["quickpressServiceGst"] + kpi["platformGst"] + kpi["deliveryGst"] + kpi["commissionGst"], 2), "tone": "neutral"},
            {"label": "Partner GSTR-1 Pass-Through", "amount": kpi["partnerPassThroughGst"], "tone": "neutral"},
            {"label": "TCS + TDS Withheld", "amount": round(kpi["tcs"] + kpi["tds"], 2), "tone": "neutral"},
            {"label": "OPEX ITC Credit (-)", "amount": -kpi.get("expenseItc", 0.0), "tone": "positive"},
            {"label": "Challans Paid (-)", "amount": -kpi["challansPaid"], "tone": "positive"},
            {"label": "Net Govt Tax Payable", "amount": kpi["netTaxPayable"], "tone": "negative" if kpi["netTaxPayable"] > 0 else "positive"},
        ]
        summary_groups = [
            {"name": "QP Sec 9(5) Unreg Service GST", "orders": len(realized_orders), "total": kpi["quickpressServiceGst"]},
            {"name": "Partner GST Pass-Through (GSTR-1)", "orders": len(realized_orders), "total": kpi["partnerPassThroughGst"]},
            {"name": "Commission GST (18%)", "orders": len(realized_orders), "total": kpi["commissionGst"]},
            {"name": "Delivery GST (5%/18%)", "orders": len(realized_orders), "total": kpi["deliveryGst"]},
            {"name": "Platform Fee GST (18%)", "orders": len(realized_orders), "total": kpi["platformGst"]},
            {"name": "Sec 52 TCS (0.5%)", "orders": len(realized_orders), "total": kpi["tcs"]},
            {"name": "Sec 194-O TDS", "orders": len(realized_orders), "total": kpi["tds"]},
        ]
        if kpi.get("expenseItc", 0.0) > 0:
            summary_groups.append({"name": "OPEX Input Tax Credit (-)", "orders": len(expense_rows), "total": -kpi["expenseItc"]})
        if kpi["challansPaid"] > 0:
            summary_groups.append({"name": "Challans Paid (-)", "orders": len(challan_rows), "total": -kpi["challansPaid"]})
        columns = [
            {"key": "date", "label": "Date"},
            {"key": "ref", "label": "Order / Challan"},
            {"key": "party", "label": "Store / Area · Tax Authority"},
            {"key": "gst", "label": "QP Output GST"},
            {"key": "statutory", "label": "TCS + TDS"},
            {"key": "amount", "label": "Net Tax / Pass-Through"},
        ]
        for eo in realized_orders:
            tb = eo["taxBreakdown"]
            qp_gst_sum = round(tb["quickpressServiceGst"] + tb["platformFeeGst"] + tb["deliveryGst"] + tb["commissionGst"], 2)
            stat_sum = round(tb["tcs"] + tb["tds"], 2)
            tot_tax = round(qp_gst_sum + tb["partnerPassThroughGst"] + stat_sum, 2)
            _add_breakdown(eo["ymd"], f"{eo['city']} · {eo['area']} ({eo['pincode']})", tot_tax, 1)
            rows.append({
                "id": eo["orderId"],
                "orderId": eo["orderId"],
                "orderCode": eo["orderCode"],
                "date": eo["ymd"],
                "ref": f"#{eo['orderCode']}",
                "party": f"{eo['partnerName']} · {eo['area']} ({eo['pincode']})",
                "gst": qp_gst_sum,
                "statutory": stat_sum,
                "amount": tot_tax,
                "status": "Partner GSTR-1" if tb["partnerPassThroughGst"] > 0 else "QP Accrued",
            })
        for ch in challan_rows:
            _add_breakdown(ch["paymentDate"], "Statutory Govt", -ch["totalAmount"], 1)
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
            _add_breakdown(m["ymd"], m["city"], m["amount"], 1)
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
        by_disc: Dict[str, Dict[str, Any]] = {}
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
            _add_breakdown(eo["ymd"], eo["city"], eo["totalDiscount"], 1)
            d_type = f"Coupon ({eo['couponCode']})" if eo["couponCode"] else ("Member" if eo["memberDiscount"] > 0 else "Instant Promo")
            cat_key = "Coupon Burn" if eo["couponCode"] else ("Member Discounts" if eo["memberDiscount"] > 0 else "Instant / First-Order")
            g = by_disc.setdefault(cat_key, {"name": cat_key, "orders": 0, "gmv": 0.0, "total": 0.0})
            g["orders"] += 1
            g["gmv"] = round(g["gmv"] + eo["financials"]["grandTotal"], 2)
            g["total"] = round(g["total"] + eo["totalDiscount"], 2)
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
        summary_groups = sorted(by_disc.values(), key=lambda x: x["total"], reverse=True)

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
            _add_breakdown(eo["ymd"], eo["city"], eo["couponDiscount"], 1)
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
        by_prog: Dict[str, Dict[str, Any]] = {}
        columns = [
            {"key": "date", "label": "Date"},
            {"key": "ref", "label": "Code"},
            {"key": "program", "label": "Program"},
            {"key": "party", "label": "Referrer → Referee"},
            {"key": "status", "label": "Status"},
            {"key": "amount", "label": "Reward Amount"},
        ]
        for r in referral_rows:
            amt = r["rewardAmount"] if r["credited"] else 0.0
            _add_breakdown(r["ymd"], "Platform", amt, 1)
            prog = str(r["program"] or "Customer").title()
            g = by_prog.setdefault(prog, {"name": prog, "orders": 0, "total": 0.0})
            g["orders"] += 1
            g["total"] = round(g["total"] + amt, 2)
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
        summary_groups = sorted(by_prog.values(), key=lambda x: x["total"], reverse=True)

    elif key == "refund":
        formula_text = "Genuine Monetary Refunds on Paid Orders Only (Unpaid COD Cancellations Excluded)"
        components = [
            {"label": "Total Refunded", "amount": kpi["amount"], "tone": "negative"},
            {"label": "Refund Count", "amount": len(refund_rows), "isCount": True, "tone": "neutral"},
        ]
        by_reason: Dict[str, Dict[str, Any]] = {}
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
            _add_breakdown(rf["ymd"], str(rf.get("city") or "Platform"), rf["amount"], 1)
            rs = str(rf["reason"] or "Order Refund")
            g = by_reason.setdefault(rs, {"name": rs, "orders": 0, "total": 0.0})
            g["orders"] += 1
            g["total"] = round(g["total"] + rf["amount"], 2)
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
        summary_groups = sorted(by_reason.values(), key=lambda x: x["total"], reverse=True)

    elif key == "today_payouts":
        formula_text = (
            f"Partner Orders Matured ({ds.get('partnerCycleDays', 7)}-Day Rolling Cycle) + "
            f"Captain Trips Matured ({ds.get('riderCycleDays', 1)}-Day T+1 Cycle)"
        )
        components = [
            {"label": "Partners Matured Due", "amount": kpi["partnerDue"], "tone": "positive"},
            {"label": "Captains Matured Due", "amount": kpi["riderDue"], "tone": "positive"},
            {"label": "Partners In 7d Cycle", "amount": kpi["partnerAccruing"], "tone": "neutral"},
            {"label": "Captains In 1d Cycle", "amount": kpi["riderAccruing"], "tone": "neutral"},
            {"label": "Settled Today (UTR)", "amount": kpi["settledToday"], "tone": "positive"},
        ]
        summary_groups = [
            {"name": f"Partners Due Today ({kpi['partnerCount']})", "orders": kpi["partnerCount"], "total": kpi["partnerDue"]},
            {"name": f"Captains Due Today ({kpi['riderCount']})", "orders": kpi["riderCount"], "total": kpi["riderDue"]},
        ]
        columns = [
            {"key": "date", "label": "Unlock Date"},
            {"key": "ref", "label": "Role / ID"},
            {"key": "party", "label": "Partner Store / Captain"},
            {"key": "bank", "label": "Bank / UPI"},
            {"key": "city", "label": "City"},
            {"key": "status", "label": "Cycle Status"},
            {"key": "amount", "label": "Due Today"},
        ]
        for p in ds.get("partnerPayoutRoster") or []:
            if p["maturedPayable"] <= 0.01:
                continue
            _add_breakdown(ds.get("todayYmd") or "Today", p["city"], p["maturedPayable"], len(p["maturedOrderIds"]))
            bd = p.get("bankDetails") or {}
            rows.append({
                "id": p["partnerId"],
                "partnerId": p["partnerId"],
                "date": ds.get("todayYmd") or "Today",
                "ref": f"PARTNER ({p['cycleDays']}d)",
                "party": p["businessName"],
                "bank": bd.get("upiId") or f"{bd.get('bankName', '')} {bd.get('accountNumberMasked', '')}".strip() or "—",
                "city": p["city"],
                "status": p["status"],
                "amount": p["maturedPayable"],
            })
        for r in ds.get("riderPayoutRoster") or []:
            if r["maturedPayable"] <= 0.01:
                continue
            _add_breakdown(ds.get("todayYmd") or "Today", r["city"], r["maturedPayable"], len(r["maturedOrderIds"]))
            bd = r.get("bankDetails") or {}
            rows.append({
                "id": r["riderId"],
                "riderId": r["riderId"],
                "date": ds.get("todayYmd") or "Today",
                "ref": f"CAPTAIN ({r['cycleDays']}d)",
                "party": r["riderName"],
                "bank": bd.get("upiId") or f"{bd.get('bankName', '')} {bd.get('accountNumberMasked', '')}".strip() or "—",
                "city": r["city"],
                "status": r["status"],
                "amount": r["maturedPayable"],
            })

    elif key == "cod_vault":
        formula_text = "Realized COD Cash Collected by Captains − Verified Cash / Razorpay Deposits"
        components = [
            {"label": "Pending Cash in Hand", "amount": kpi["amount"], "tone": "negative" if kpi["amount"] > 0 else "positive"},
            {"label": "Total COD Collected", "amount": kpi["collectedTotal"], "tone": "neutral"},
            {"label": "Total Deposited", "amount": kpi["depositedTotal"], "tone": "positive"},
            {"label": "Captains Holding Cash", "amount": kpi["ridersHoldingCount"], "isCount": True, "tone": "neutral"},
        ]
        summary_groups = [
            {
                "name": rc["riderName"],
                "city": rc["city"],
                "orders": rc["ordersCount"],
                "settled": rc["deposited"],
                "pending": rc["pendingCashInHand"],
                "total": rc["collected"],
            }
            for rc in (ds.get("riderCodSummary") or [])
        ]
        columns = [
            {"key": "date", "label": "Date"},
            {"key": "ref", "label": "Order ID"},
            {"key": "party", "label": "Captain"},
            {"key": "city", "label": "City"},
            {"key": "inflow", "label": "Collected"},
            {"key": "settled", "label": "Deposited"},
            {"key": "amount", "label": "Pending Cash"},
        ]
        for c in cod_rows:
            _add_breakdown(c["ymd"], c["city"], c["pending"], 1)
            rows.append({
                "id": c["id"],
                "orderId": c.get("orderId") or None,
                "orderCode": c.get("orderCode") or c.get("orderId"),
                "date": c["ymd"],
                "ref": f"#{c.get('orderCode') or c.get('orderId')}",
                "party": c["riderName"],
                "city": c["city"],
                "inflow": c["collected"],
                "settled": c["deposited"],
                "amount": c["pending"],
                "status": c["status"],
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
    day_breakdown = sorted(day_map.values(), key=lambda d: str(d.get("date") or ""), reverse=True)
    city_breakdown = sorted(city_map.values(), key=lambda c: abs(float(c.get("amount") or 0.0)), reverse=True)
    total_rows = len(rows)
    sliced_rows = rows[: max(1, min(limit, 500))]

    headline_val = (
        kpi.get("pendingAmount", kpi.get("amount", 0))
        if key in ("partner_payout", "rider_payout")
        else kpi.get("amount", kpi.get("count", 0))
    )
    return {
        "ok": True,
        "kpiKey": key,
        "title": kpi["label"],
        "headlineValue": headline_val,
        "totalAccruedValue": kpi.get("amount", 0),
        "pendingValue": kpi.get("pendingAmount", 0),
        "settledValue": kpi.get("settledAmount", 0),
        "isCountHeadline": "amount" not in kpi,
        "subtext": kpi.get("subtext", ""),
        "formulaText": formula_text,
        "components": components,
        "summaryGroups": summary_groups,
        "dayBreakdown": day_breakdown,
        "cityBreakdown": city_breakdown,
        "columns": columns,
        "rows": sliced_rows,
        "totalRows": total_rows,
        "filtersApplied": ds["filtersApplied"],
        "areaBreakdown": ds.get("areaWise", []),
    }


async def get_finance_v2_order_audit(
    filters: FinanceV2Filters,
    *,
    search: str = "",
    only_unbalanced: bool = False,
    limit: int = 300,
) -> Dict[str, Any]:
    """Return paisa-exact per-order financial split and zero-sum proof ledger."""
    ds = await build_finance_v2_dataset(filters)
    rows = list(ds.get("orderAuditRows") or [])

    if only_unbalanced:
        rows = [r for r in rows if not r.get("isBalanced") or abs(float(r.get("snapshotVariance") or 0.0)) > 0.01]

    q = search.strip().lower()
    if q:
        rows = [
            r for r in rows
            if q in " ".join(
                str(r.get(k) or "")
                for k in (
                    "orderCode",
                    "orderId",
                    "customerName",
                    "partnerName",
                    "riderName",
                    "city",
                    "area",
                    "pincode",
                    "paymentMode",
                    "paymentRef",
                    "partnerUtr",
                    "riderUtr",
                    "status",
                )
            ).lower()
        ]

    total_rows = len(rows)
    sliced = rows[: max(1, min(limit, 500))]

    return {
        "ok": True,
        "filtersApplied": ds["filtersApplied"],
        "availableCities": ds["availableCities"],
        "availableAreas": ds["availableAreas"],
        "availablePincodes": ds["availablePincodes"],
        "availablePartners": ds["availablePartners"],
        "availableRiders": ds["availableRiders"],
        "summary": ds["orderAuditSummary"],
        "rows": sliced,
        "totalRows": total_rows,
    }


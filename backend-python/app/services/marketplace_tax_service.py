"""Single Source of Truth for QuickPress Option A (Marketplace / Aggregator) Tax & Settlement Math.

Legal Entity Model (QuickPress Technologies Pvt Ltd — GST Registered):
1. SAC Code `9997` (`999712` Washing/Cleaning, `999713` Dry Cleaning) — replaces `HSN 9987`.
2. Laundry Item GST (Section A — Partner's supply):
   - Partner `gstRegistrationType == "regular"` (verified GSTIN): `18%` GST (`9% CGST + 9% SGST` intra-state / `18% IGST` inter-state) + `0.5%` GST TCS (Sec 52) on taxable item value excluding GST.
   - Partner `gstRegistrationType` in `("unregistered", "composition")`: `0%` item GST and `0%` GST TCS (Sec 52).
3. Platform Fees & Commission GST (Section B — QuickPress's own registered supply):
   - `18%` GST on Customer Delivery + Consolidated Platform Fee, and on QuickPress Plus memberships (GST-inclusive decomposition).
   - `18%` GST charged/deducted on Partner Platform Commission (`25% / 22% / 20%`) for B2B/B2C Commission Tax Invoice.
4. Income Tax TDS (Section 194-O):
   - Valid 10-char verified PAN (`[A-Z]{5}[0-9]{4}[A-Z]`) -> `0.1%` TDS on pre-GST taxable item value.
   - Missing or invalid PAN -> `5.0%` Sec 206AA TDS fallback.
5. Deterministic Penny-Balanced Ledger Assertion & Credit Note (Sec 34) reversal helper.
"""

from __future__ import annotations

import re
from typing import Any, Dict, Optional

SAC_LAUNDRY_PRIMARY = "9997"
SAC_LAUNDRY_WASH = "999712"
SAC_LAUNDRY_DRYCLEAN = "999713"
SAC_PLATFORM_FEE = "9983"
SAC_DELIVERY_LOGISTICS = "9968"

VALID_GST_REG_TYPES = ("unregistered", "regular", "composition")
VALID_ENTITY_TYPES = ("individual_huf", "company_llp_firm")
VALID_REFUND_ATTRIBUTIONS = ("partner_fault", "platform_goodwill")
TDS_194O_INDIVIDUAL_EXEMPT_THRESHOLD = 500_000.0  # ₹5,00,000 FY cumulative threshold (Sec 194-O Individual/HUF)

PAN_REGEX = re.compile(r"^[A-Z]{5}[0-9]{4}[A-Z]$")
GSTIN_REGEX = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$")

FY_GST_WARNING_INR = 1_500_000.0    # ₹15,00,000 warning
FY_GST_CRITICAL_INR = 1_800_000.0   # ₹18,00,000 critical (approaching ₹20L threshold)
FY_GST_THRESHOLD_INR = 2_000_000.0  # ₹20,00,000 mandatory GST registration threshold


def is_valid_pan(pan: Optional[str]) -> bool:
    clean = str(pan or "").strip().upper()
    return bool(clean and PAN_REGEX.match(clean))


def is_valid_gstin(gstin: Optional[str]) -> bool:
    clean = str(gstin or "").strip().upper()
    return bool(clean and GSTIN_REGEX.match(clean))


def extract_pan_from_gstin(gstin: Optional[str]) -> str:
    clean = str(gstin or "").strip().upper()
    if len(clean) == 15 and is_valid_gstin(clean):
        candidate = clean[2:12]
        if is_valid_pan(candidate):
            return candidate
    return ""


def normalize_state(state_str: Optional[str]) -> str:
    clean = (state_str or "").strip().lower()
    if any(kw in clean for kw in ("uttar pradesh", "uttarpradesh", "u.p.", "up", "kasganj", "aligarh", "mathura", "agra", "lucknow", "noida", "ghaziabad")):
        return "uttar pradesh"
    if any(kw in clean for kw in ("karnataka", "bengaluru", "bangalore")):
        return "karnataka"
    if any(kw in clean for kw in ("delhi", "new delhi", "delhi ncr")):
        return "delhi"
    if any(kw in clean for kw in ("maharashtra", "mumbai", "pune")):
        return "maharashtra"
    return clean


def resolve_partner_tax_profile(
    partner_doc: Optional[Dict[str, Any]] = None,
    *,
    fy_cumulative_gmv: Optional[float] = None,
    enable_individual_5l_exemption: bool = False,
) -> Dict[str, Any]:
    """Resolve canonical Partner Entity, GST & PAN status with safe Sec 194-O / Sec 52 defaults."""
    doc = partner_doc if isinstance(partner_doc, dict) else {}
    raw_gstin = str(doc.get("gstin") or doc.get("gstNumber") or "").strip().upper()
    valid_gstin = is_valid_gstin(raw_gstin)

    raw_pan = str(doc.get("pan") or doc.get("panNumber") or "").strip().upper()
    if not raw_pan and valid_gstin:
        raw_pan = extract_pan_from_gstin(raw_gstin)
    valid_pan = is_valid_pan(raw_pan)

    raw_entity = str(doc.get("entityType") or doc.get("entity_type") or "").strip().lower()
    if raw_entity not in VALID_ENTITY_TYPES:
        # Infer company/firm from 4th character of valid PAN ('C','F','A','T','B','L','J','G' -> company_llp_firm; 'P','H' -> individual_huf)
        if valid_pan and raw_pan[3] not in ("P", "H"):
            entity_type = "company_llp_firm"
        else:
            entity_type = "individual_huf"
    else:
        entity_type = raw_entity

    raw_type = str(doc.get("gstRegistrationType") or doc.get("gst_registration_type") or "").strip().lower()
    explicit_reg_flag = doc.get("is_gst_registered")
    if explicit_reg_flag is None:
        explicit_reg_flag = doc.get("isGstRegistered")

    if raw_type in VALID_GST_REG_TYPES:
        gst_reg_type = raw_type
    elif explicit_reg_flag is True or valid_gstin or (len(raw_gstin) == 15):
        gst_reg_type = "regular"
    else:
        gst_reg_type = "unregistered"

    # Composition dealers and unregistered shops CANNOT collect item GST or attract Sec 52 TCS
    can_collect_item_gst = gst_reg_type == "regular"
    is_gst_registered = gst_reg_type in ("regular", "composition")

    # Sec 194-O TDS resolution:
    # - Missing/invalid PAN -> 5.0% Sec 206AA fallback
    # - Individual/HUF with valid PAN & toggle enabled: 0% up to ₹5,00,000 cumulative FY GMV, 0.1% thereafter
    # - Company/LLP/Firm (or conservative ₹1 mode when toggle OFF): 0.1% from ₹1
    cum_gmv = float(
        fy_cumulative_gmv
        if fy_cumulative_gmv is not None
        else (doc.get("fyCumulativeGmv") if doc.get("fyCumulativeGmv") is not None else doc.get("fyGmv") or 0.0)
    )
    tds_exempt_5l = False
    if not valid_pan:
        tds_rate = 0.05
    elif enable_individual_5l_exemption and entity_type == "individual_huf" and cum_gmv <= TDS_194O_INDIVIDUAL_EXEMPT_THRESHOLD:
        tds_rate = 0.0
        tds_exempt_5l = True
    else:
        tds_rate = 0.001

    return {
        "entityType": entity_type,
        "gstRegistrationType": gst_reg_type,
        "isGstRegistered": is_gst_registered,
        "is_gst_registered": is_gst_registered,
        "canCollectItemGst": can_collect_item_gst,
        "gstin": raw_gstin,
        "gstinValid": valid_gstin,
        "pan": raw_pan,
        "panValid": valid_pan,
        "tdsRate": tds_rate,
        "tdsExemptUnder5Lakh": tds_exempt_5l,
        "tdsThresholdInr": TDS_194O_INDIVIDUAL_EXEMPT_THRESHOLD if entity_type == "individual_huf" else 0.0,
        "tcsRate": 0.005 if can_collect_item_gst else 0.0,  # 0.5% Sec 52 on regular GSTIN only
        "itemGstRate": 0.18 if can_collect_item_gst else 0.0,
    }


def compute_option_a_tax_and_settlement(
    *,
    items_subtotal: float,
    discount_amount: float = 0.0,
    customer_delivery_fee: float = 0.0,
    customer_platform_fee: float = 0.0,
    other_taxable_fees: float = 0.0,
    commission_rate: float = 0.25,
    partner_doc: Optional[Dict[str, Any]] = None,
    customer_state: str = "Uttar Pradesh",
    partner_state: str = "Uttar Pradesh",
    partner_express_bonus: float = 0.0,
    rider_payout: float = 0.0,
    partner_self_delivery: bool = False,
    own_fleet_delivery_payout: float = 0.0,
    payment_mode: str = "online",
    pg_fee_rate: float = 0.02,
    gst_enabled: bool = True,
    gst_inclusive: bool = False,
    commission_gst_rate: float = 0.18,
    service_gst_rate: float = 0.18,
    commission_gst_exclusive: bool = True,
    item_gst_rate_override: Optional[float] = None,
    fy_cumulative_gmv: Optional[float] = None,
    enable_individual_5l_exemption: bool = False,
) -> Dict[str, Any]:
    """Single shared Option A Marketplace / Aggregator tax, customer bill, and partner settlement calculator."""
    p_tax = resolve_partner_tax_profile(
        partner_doc,
        fy_cumulative_gmv=fy_cumulative_gmv,
        enable_individual_5l_exemption=enable_individual_5l_exemption,
    )
    gross_items = round(max(0.0, float(items_subtotal or 0.0)), 2)
    eff_discount = min(round(max(0.0, float(discount_amount or 0.0)), 2), gross_items)
    taxable_laundry = max(0.0, round(gross_items - eff_discount, 2))

    c_state_norm = normalize_state(customer_state)
    p_state_norm = normalize_state(partner_state)
    is_interstate = bool(c_state_norm and p_state_norm and c_state_norm != p_state_norm)

    # Section A: Laundry Service Supply (on behalf of Partner) — SAC 9997
    item_gst_rate = (
        float(item_gst_rate_override)
        if item_gst_rate_override is not None
        else (float(p_tax["itemGstRate"]) if gst_enabled else 0.0)
    )
    if not gst_enabled or item_gst_rate <= 0.0:
        laundry_gst = 0.0
    elif gst_inclusive:
        laundry_gst = round(taxable_laundry - (taxable_laundry / (1.0 + item_gst_rate)), 2)
    else:
        laundry_gst = round(taxable_laundry * item_gst_rate, 2)

    # Section B: QuickPress Platform & Logistics Fees (Always 18% GST under QuickPress GSTIN)
    svc_fees_taxable = round(
        max(0.0, float(customer_delivery_fee or 0.0))
        + max(0.0, float(customer_platform_fee or 0.0))
        + max(0.0, float(other_taxable_fees or 0.0)),
        2,
    )
    eff_svc_gst_rate = float(service_gst_rate) if gst_enabled else 0.0
    if not gst_enabled or eff_svc_gst_rate <= 0.0:
        service_gst = 0.0
    elif gst_inclusive:
        service_gst = round(svc_fees_taxable - (svc_fees_taxable / (1.0 + eff_svc_gst_rate)), 2)
    else:
        service_gst = round(svc_fees_taxable * eff_svc_gst_rate, 2)

    total_gst = round(laundry_gst + service_gst, 2)
    if is_interstate:
        cgst = 0.0
        sgst = 0.0
        igst = total_gst
        laundry_cgst = 0.0
        laundry_sgst = 0.0
        laundry_igst = laundry_gst
        platform_cgst = 0.0
        platform_sgst = 0.0
        platform_igst = service_gst
    else:
        laundry_cgst = round(laundry_gst / 2.0, 2)
        laundry_sgst = round(laundry_gst - laundry_cgst, 2)
        laundry_igst = 0.0
        platform_cgst = round(service_gst / 2.0, 2)
        platform_sgst = round(service_gst - platform_cgst, 2)
        platform_igst = 0.0
        cgst = round(laundry_cgst + platform_cgst, 2)
        sgst = round(laundry_sgst + platform_sgst, 2)
        igst = 0.0

    if gst_inclusive:
        customer_payable = round(taxable_laundry + svc_fees_taxable, 2)
    else:
        customer_payable = round(taxable_laundry + laundry_gst + svc_fees_taxable + service_gst, 2)

    # Partner Commission & Commission Tax Invoice (SAC 9983) + Sec 194-O TDS + Sec 52 TCS
    comm_rate_dec = float(commission_rate) / 100.0 if float(commission_rate) > 1.0 else float(commission_rate)
    platform_commission = round(taxable_laundry * max(0.0, comm_rate_dec), 2)
    comm_gst_val = round(platform_commission * float(commission_gst_rate), 2) if gst_enabled else 0.0

    tds_rate = float(p_tax["tdsRate"])
    tcs_rate = float(p_tax["tcsRate"])
    tds_deduction = round(taxable_laundry * tds_rate, 2)
    tcs_deduction = round(taxable_laundry * tcs_rate, 2)

    # Partner Net Settlement (A + B + Self-Delivery Payout) - (C + D)
    net_order_value_a = round(taxable_laundry + laundry_gst, 2)
    additions_b = round(max(0.0, float(partner_express_bonus or 0.0)), 2)
    own_fleet_payout = round(max(0.0, float(own_fleet_delivery_payout or 0.0)), 2) if partner_self_delivery else 0.0
    rider_payout_eff = 0.0 if partner_self_delivery else round(max(0.0, float(rider_payout or 0.0)), 2)
    deductions_c_plus_d = round(
        platform_commission
        + (comm_gst_val if commission_gst_exclusive else 0.0)
        + tds_deduction
        + tcs_deduction,
        2,
    )
    partner_net_share = max(0.0, round(net_order_value_a + additions_b + own_fleet_payout - deductions_c_plus_d, 2))

    # Gateway & True Post-Tax Net Contribution Margin
    mode = str(payment_mode or "online").strip().lower()
    is_pg = mode not in ("cod", "cash", "wallet", "qp_wallet", "cash_on_delivery")
    gateway_fee = round(customer_payable * max(0.0, float(pg_fee_rate or 0.0)), 2) if is_pg else 0.0

    # Under Option A Exclusive: Partner pays commission_gst separately, so QuickPress retains full platform_commission ex-GST.
    # If inclusive: commission itself contains GST so ex-GST commission is platform_commission / (1 + rate).
    net_ex_gst_commission = (
        platform_commission
        if commission_gst_exclusive
        else round(platform_commission - (platform_commission - (platform_commission / (1.0 + float(commission_gst_rate)))), 2)
    )
    ex_gst_customer_fees = (
        round(svc_fees_taxable - service_gst, 2)
        if gst_inclusive
        else svc_fees_taxable
    )
    quickpress_post_tax_margin = round(
        net_ex_gst_commission + ex_gst_customer_fees - (rider_payout_eff + own_fleet_payout) - gateway_fee,
        2,
    )

    return {
        "sacCode": SAC_LAUNDRY_PRIMARY,
        "partnerTaxProfile": p_tax,
        "taxableLaundry": taxable_laundry,
        "itemGstRate": item_gst_rate,
        "laundryGst": laundry_gst,
        "laundryCgst": laundry_cgst,
        "laundrySgst": laundry_sgst,
        "laundryIgst": laundry_igst,
        "serviceFeesTaxable": svc_fees_taxable,
        "serviceGstRate": eff_svc_gst_rate,
        "serviceGst": service_gst,
        "platformCgst": platform_cgst,
        "platformSgst": platform_sgst,
        "platformIgst": platform_igst,
        "cgst": cgst,
        "sgst": sgst,
        "igst": igst,
        "totalGst": total_gst,
        "customerPayable": customer_payable,
        "commissionRate": comm_rate_dec,
        "platformCommission": platform_commission,
        "commissionGst": comm_gst_val,
        "commissionGstRate": float(commission_gst_rate) if gst_enabled else 0.0,
        "netExGstCommission": net_ex_gst_commission,
        "tdsRate": tds_rate,
        "tdsDeduction": tds_deduction,
        "tcsRate": tcs_rate,
        "tcsDeduction": tcs_deduction,
        "netOrderValueA": net_order_value_a,
        "partnerNetShare": partner_net_share,
        "partnerSelfDelivery": bool(partner_self_delivery),
        "partnerSelfDeliveryPayout": own_fleet_payout,
        "riderPayout": rider_payout_eff,
        "gatewayFee": gateway_fee,
        "quickpressPostTaxMargin": quickpress_post_tax_margin,
        "isInterstate": is_interstate,
    }


def compute_subscription_gst_breakdown(
    gross_amount: float,
    *,
    customer_state: str = "Uttar Pradesh",
    platform_state: str = "Uttar Pradesh",
    gst_rate: float = 0.18,
) -> Dict[str, Any]:
    """Decompose GST-inclusive QuickPress Plus subscription price (18% GST)."""
    total = round(max(0.0, float(gross_amount or 0.0)), 2)
    base_taxable = round(total / (1.0 + float(gst_rate)), 2) if total > 0 else 0.0
    total_gst = round(total - base_taxable, 2)
    is_interstate = bool(
        normalize_state(customer_state)
        and normalize_state(platform_state)
        and normalize_state(customer_state) != normalize_state(platform_state)
    )
    if is_interstate:
        cgst, sgst, igst = 0.0, 0.0, total_gst
    else:
        cgst = round(total_gst / 2.0, 2)
        sgst = round(total_gst - cgst, 2)
        igst = 0.0

    return {
        "sacCode": "999799",
        "grossAmount": total,
        "taxableValue": base_taxable,
        "gstRate": float(gst_rate),
        "cgst": cgst,
        "sgst": sgst,
        "igst": igst,
        "totalGst": total_gst,
        "isInterstate": is_interstate,
    }


def current_indian_fy_window(now_dt: Optional[Any] = None) -> tuple[str, str, str]:
    """Return (fy_label, fy_start_iso_date, fy_end_iso_date) for Indian Apr–Mar financial year."""
    from datetime import datetime, timezone

    dt = now_dt or datetime.now(timezone.utc)
    start_year = dt.year if dt.month >= 4 else (dt.year - 1)
    end_year = start_year + 1
    return (
        f"FY {start_year}-{str(end_year)[-2:]}",
        f"{start_year}-04-01",
        f"{end_year}-03-31",
    )


def evaluate_fy_gmv_threshold(fy_gmv: float, gst_registration_type: str = "unregistered") -> Dict[str, Any]:
    """Evaluate Annual ₹20 Lakh GST Threshold monitor for an unregistered partner store."""
    gmv = round(max(0.0, float(fy_gmv or 0.0)), 2)
    reg_type = str(gst_registration_type or "unregistered").strip().lower()
    pct = round(min(100.0, (gmv / FY_GST_THRESHOLD_INR) * 100.0), 1)
    if reg_type != "unregistered":
        return {
            "fyGmv": gmv,
            "warningThreshold": FY_GST_WARNING_INR,
            "criticalThreshold": FY_GST_CRITICAL_INR,
            "mandatoryThreshold": FY_GST_THRESHOLD_INR,
            "utilizationPercent": pct,
            "alertLevel": "none",
            "alertMessage": "",
        }
    if gmv >= FY_GST_THRESHOLD_INR:
        level = "breached"
        msg = "FY Turnover crossed ₹20,00,000 mandatory GST limit. Immediate GSTIN upload required."
    elif gmv >= FY_GST_CRITICAL_INR:
        level = "critical"
        msg = "Critical Alert: Unregistered store crossed ₹18,00,000 FY GMV — GSTIN upload required before ₹20L."
    elif gmv >= FY_GST_WARNING_INR:
        level = "warning"
        msg = "Warning: Store crossed ₹15,00,000 FY GMV (75% of ₹20L GST threshold). Prepare GST registration."
    else:
        level = "none"
        msg = ""
    return {
        "fyGmv": gmv,
        "warningThreshold": FY_GST_WARNING_INR,
        "criticalThreshold": FY_GST_CRITICAL_INR,
        "mandatoryThreshold": FY_GST_THRESHOLD_INR,
        "utilizationPercent": pct,
        "alertLevel": level,
        "alertMessage": msg,
    }


async def compute_partner_fy_gmv_status(
    partner_id: str,
    partner_doc: Optional[Dict[str, Any]] = None,
    preloaded_orders: Optional[list[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """Compute live Indian FY completed GMV & ₹15L/₹18L/₹20L GST alert status for a Partner."""
    from app.db.client import database

    fy_label, fy_start, fy_end = current_indian_fy_window()
    orders = preloaded_orders
    if orders is None:
        orders = await database.find_many(
            "customer_orders",
            {"$or": [{"partnerId": partner_id}, {"partner_id": partner_id}, {"partner.id": partner_id}]},
        )
    fy_gmv = 0.0
    for o in (orders or []):
        st = str(o.get("status") or "").strip().lower()
        if st not in ("delivered", "completed"):
            continue
        dt_str = str(o.get("deliveredAt") or o.get("completedAt") or o.get("createdAt") or o.get("placedAt") or "")[:10]
        if dt_str and (dt_str < fy_start or dt_str > fy_end):
            continue
        snap = o.get("financialSnapshot") or {}
        totals = o.get("totals") or {}
        fy_gmv += float(snap.get("itemsSubtotal") or totals.get("itemsTotal") or o.get("total") or 0.0)

    p_tax = resolve_partner_tax_profile(partner_doc)
    alert = evaluate_fy_gmv_threshold(fy_gmv, p_tax["gstRegistrationType"])
    return {"fyLabel": fy_label, "fyStart": fy_start, "fyEnd": fy_end, **alert}

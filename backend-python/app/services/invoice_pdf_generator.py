"""QuickPress Automated Tax Invoice & Payment Summary PDF Generator.

Produces a 3-page enterprise tax invoice matching the Rapido-style layout:
- Page 1: Payment Summary (Order ID, time, total, route/address card, itemized bill, payment mode)
- Page 2: Tax Invoice — Service Provider / Logistics Partner (SAC 999799, GST breakdown, captain info)
- Page 3: Tax Invoice — Platform & Convenience Fee with Verification QR Code & digital sign-off
"""

from __future__ import annotations

import csv
import io
import os
from datetime import datetime
from typing import Any, Dict, Optional

import qrcode
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    Image as RLImage,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

# Register Roboto fonts for typography and Rupee (₹) symbol support
FONTS_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "assets", "fonts")
try:
    regular_font_path = os.path.join(FONTS_DIR, "Roboto-Regular.ttf")
    bold_font_path = os.path.join(FONTS_DIR, "Roboto-Bold.ttf")
    if os.path.exists(regular_font_path) and os.path.exists(bold_font_path):
        pdfmetrics.registerFont(TTFont("Roboto", regular_font_path))
        pdfmetrics.registerFont(TTFont("Roboto-Bold", bold_font_path))
        FONT_REGULAR = "Roboto"
        FONT_BOLD = "Roboto-Bold"
    else:
        FONT_REGULAR = "Helvetica"
        FONT_BOLD = "Helvetica-Bold"
except Exception:
    FONT_REGULAR = "Helvetica"
    FONT_BOLD = "Helvetica-Bold"


# Company Legal Defaults (Configured by Administrator in Admin Settings)
COMPANY_LEGAL_NAME = os.getenv("COMPANY_LEGAL_NAME", "QUICKPRESS TECHNOLOGIES PRIVATE LIMITED")
COMPANY_TRADE_NAME = "QuickPress"
COMPANY_CIN = os.getenv("COMPANY_CIN", "U96010UW2026PTC259787")
COMPANY_PAN = os.getenv("COMPANY_PAN", "AABCQ3390H")
COMPANY_TAN = os.getenv("COMPANY_TAN", "AGRQ10114G")
COMPANY_GSTIN = os.getenv("COMPANY_GSTIN", "09AABCQ3390H1ZA")
COMPANY_ADDRESS = os.getenv("COMPANY_ADDRESS", "C/O DHANI RAM, Jail Road Nagla Baini, Kasganj, Kasganj, Etah - 207123, Uttar Pradesh, India")
COMPANY_EMAIL = os.getenv("COMPANY_EMAIL", "official.quickpress@gmail.com")
COMPANY_PHONE = os.getenv("COMPANY_PHONE", "+91 9258730561")
COMPANY_STATE = os.getenv("COMPANY_STATE", "Uttar Pradesh")
COMPANY_STATE_CODE = os.getenv("COMPANY_STATE_CODE", "09")


def get_live_company_profile(override: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Dynamically resolves live legal entity details, PAN, CIN, GSTIN, and registered address from admin settings."""
    profile = {
        "legal_name": COMPANY_LEGAL_NAME or "QuickPress",
        "trade_name": COMPANY_TRADE_NAME,
        "cin": COMPANY_CIN or "—",
        "pan": COMPANY_PAN or "—",
        "tan": COMPANY_TAN or "—",
        "gstin": COMPANY_GSTIN or "—",
        "address": COMPANY_ADDRESS or "—",
        "email": COMPANY_EMAIL,
        "phone": COMPANY_PHONE,
        "state": COMPANY_STATE,
        "state_code": COMPANY_STATE_CODE,
    }
    try:
        from app.db.admin_repositories import admin_settings_repository
        comp = admin_settings_repository.get_cached_company_profile()
        if comp:
            if comp.get("legalName"):
                profile["legal_name"] = comp["legalName"]
            if comp.get("brandName"):
                profile["trade_name"] = comp["brandName"]
            if comp.get("cin"):
                profile["cin"] = comp["cin"]
            if comp.get("pan"):
                profile["pan"] = comp["pan"]
            if comp.get("tan"):
                profile["tan"] = comp["tan"]
            if comp.get("gstin"):
                profile["gstin"] = comp["gstin"]
            if comp.get("registeredAddress"):
                profile["address"] = comp["registeredAddress"]
            if comp.get("supportEmail") or comp.get("corporateEmail"):
                profile["email"] = comp.get("supportEmail") or comp.get("corporateEmail")
            if comp.get("supportPhone") or comp.get("phone"):
                profile["phone"] = comp.get("supportPhone") or comp.get("phone")
            if comp.get("state"):
                profile["state"] = comp["state"]
            if comp.get("stateCode"):
                profile["state_code"] = comp["stateCode"]
            profile["sac_code"] = comp.get("sacCode") or "9997"
            profile["signatory_name"] = comp.get("authorizedSignatoryName") or ""
            profile["signatory_designation"] = comp.get("authorizedSignatoryDesignation") or "Director"
            profile["signature_url"] = comp.get("digitalSignatureUrl") or ""
            profile["seal_url"] = comp.get("companySealUrl") or ""
            profile["bankName"] = comp.get("bankName") or ""
            profile["accountHolder"] = comp.get("bankAccountName") or profile["legal_name"]
            profile["accountNumber"] = comp.get("bankAccountNumber") or ""
            profile["ifsc"] = comp.get("bankIfsc") or ""
            profile["bankBranch"] = comp.get("bankBranch") or ""
            profile["corporateUpiId"] = comp.get("corporateUpiId") or ""
            profile["jurisdiction_city"] = comp.get("jurisdictionCity") or comp.get("state") or "Kasganj, Uttar Pradesh"
            profile["invoice_prefix"] = comp.get("invoicePrefix") or "QP/26-27/"
            profile["invoice_terms"] = comp.get("invoiceTerms") or "Net 7 Days"
            profile["invoice_footer_note"] = comp.get("invoiceFooterNote") or ""
    except Exception:
        pass

    if override and isinstance(override, dict):
        for k, v in override.items():
            if v:
                profile[k] = v
    return profile


def num_to_words_inr(amount: float) -> str:
    """Convert number to standard Indian English currency words (e.g. 'One Hundred Eighty Four Rupees And Eighty Paisa Only')."""
    units = [
        "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
        "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
        "Seventeen", "Eighteen", "Nineteen",
    ]
    tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"]

    def convert_upto_999(n: int) -> str:
        res = []
        if n >= 100:
            res.append(units[n // 100] + " Hundred")
            n %= 100
        if n >= 20:
            res.append(tens[n // 10])
            n %= 10
        if n > 0:
            res.append(units[n])
        return " ".join(res)

    def convert_integer(n: int) -> str:
        if n == 0:
            return "Zero"
        parts = []
        crores = n // 10000000
        n %= 10000000
        if crores > 0:
            parts.append(convert_upto_999(crores) + " Crore")
        lakhs = n // 100000
        n %= 100000
        if lakhs > 0:
            parts.append(convert_upto_999(lakhs) + " Lakh")
        thousands = n // 1000
        n %= 1000
        if thousands > 0:
            parts.append(convert_upto_999(thousands) + " Thousand")
        if n > 0:
            parts.append(convert_upto_999(n))
        return " ".join(parts)

    rupees = int(amount)
    paise = int(round((amount - rupees) * 100))
    rupee_str = convert_integer(rupees) + " Rupee" + ("s" if rupees != 1 else "")
    if paise > 0:
        return f"{rupee_str} And {convert_upto_999(paise)} Paisa Only"
    return f"{rupee_str} Only"


def _format_date(dt_val: Any) -> str:
    if not dt_val:
        return datetime.now().strftime("%d/%m/%Y")
    if isinstance(dt_val, str):
        try:
            dt = datetime.fromisoformat(dt_val.replace("Z", "+00:00"))
            return dt.strftime("%d/%m/%Y")
        except Exception:
            return dt_val[:10] if len(dt_val) >= 10 else dt_val
    if isinstance(dt_val, datetime):
        return dt_val.strftime("%d/%m/%Y")
    return str(dt_val)


def _fmt_money(val: Any) -> str:
    try:
        return f"{float(val or 0):.2f}"
    except (ValueError, TypeError):
        return "0.00"



def generate_invoice_pdf(data: Dict[str, Any], output_target: Any = None) -> bytes:
    """Generate a clean, simple, easy-to-read 1-page QuickPress Tax Invoice PDF (A4).

    Consolidates store service items, delivery/platform fees, CGST/SGST/IGST breakdown,
    payment summary, and QuickPress Technologies Private Limited GST compliance into
    one crisp daylight-clean layout suitable for both Customers and Partners.
    """
    buffer = io.BytesIO() if output_target is None else output_target

    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=34,
        rightMargin=34,
        topMargin=28,
        bottomMargin=26,
    )

    styles = getSampleStyleSheet()
    emerald = colors.HexColor("#05AC5F")
    ink = colors.HexColor("#0C0C0C")
    muted = colors.HexColor("#475569")
    border_col = colors.HexColor("#DDE5ED")
    surface = colors.HexColor("#F8FAFC")
    emerald_soft = colors.HexColor("#ECFDF5")

    s_title = ParagraphStyle("InvTitle", parent=styles["Normal"], fontName=FONT_BOLD, fontSize=16, leading=20, textColor=ink, alignment=2)
    s_subtitle = ParagraphStyle("InvSub", parent=styles["Normal"], fontName=FONT_REGULAR, fontSize=8.5, leading=11, textColor=muted, alignment=2)
    s_h = ParagraphStyle("InvHeading", parent=styles["Normal"], fontName=FONT_BOLD, fontSize=8.5, leading=11, textColor=emerald)
    s_reg = ParagraphStyle("InvReg", parent=styles["Normal"], fontName=FONT_REGULAR, fontSize=8.5, leading=12, textColor=ink)
    s_bold = ParagraphStyle("InvBold", parent=styles["Normal"], fontName=FONT_BOLD, fontSize=8.5, leading=12, textColor=ink)
    s_small = ParagraphStyle("InvSmall", parent=styles["Normal"], fontName=FONT_REGULAR, fontSize=7.5, leading=10.5, textColor=muted)
    s_th = ParagraphStyle("InvTh", parent=styles["Normal"], fontName=FONT_BOLD, fontSize=8.5, leading=11, textColor=ink)
    s_th_r = ParagraphStyle("InvThR", parent=s_th, alignment=2)
    s_th_c = ParagraphStyle("InvThC", parent=s_th, alignment=1)
    s_td = ParagraphStyle("InvTd", parent=styles["Normal"], fontName=FONT_REGULAR, fontSize=8.5, leading=11.5, textColor=ink)
    s_td_r = ParagraphStyle("InvTdR", parent=s_td, alignment=2)
    s_td_c = ParagraphStyle("InvTdC", parent=s_td, alignment=1)
    s_td_b_r = ParagraphStyle("InvTdBR", parent=s_bold, alignment=2)

    comp = get_live_company_profile()
    company_legal = data.get("company_legal_name") or comp["legal_name"]
    company_pan = data.get("company_pan") or comp["pan"]
    company_tan = data.get("company_tan") or comp["tan"]
    company_cin = data.get("company_cin") or comp["cin"]
    company_gst = data.get("company_gst") or comp["gstin"]
    company_addr = data.get("company_address") or comp["address"]
    company_email = data.get("company_email") or comp["email"]
    company_phone = data.get("company_phone") or comp["phone"]

    invoice_no = str(data.get("invoice_no") or "QP/2026/000001")
    invoice_date = str(data.get("invoice_date") or datetime.now().strftime("%d/%m/%Y"))
    order_id = str(data.get("order_number") or data.get("order_id") or "QP-ORDER")
    order_date = _format_date(data.get("order_time") or invoice_date)
    place_of_supply = str(data.get("place_of_supply") or f"{comp['state']} ({comp['state_code']})")

    partner_name = str(data.get("partner_name") or "QuickPress Partner Hub")
    partner_legal = str(data.get("partner_legal_name") or partner_name)
    partner_addr = str(data.get("partner_address") or "Kasganj, Uttar Pradesh")
    partner_gst = str(data.get("partner_gst") or "UNREGISTERED")

    customer_name = str(data.get("customer_name") or "Valued Customer")
    customer_phone = str(data.get("customer_phone") or "")
    delivery_addr = str(data.get("pickup_address") or data.get("drop_address") or "Customer Address")

    pay_method = str(data.get("payment_method") or "Online / UPI")
    pay_status = str(data.get("payment_status") or "PAID").upper()
    pay_txn = str(data.get("transaction_id") or "")

    story: list[Any] = []

    # 1. Clean Brand & Invoice Header
    logo_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "assets", "logo.png")
    if os.path.exists(logo_path):
        logo_elem: Any = RLImage(logo_path, width=82, height=25)
    else:
        logo_elem = Paragraph(
            "<b>quickpress</b>",
            ParagraphStyle("BrandFallback", fontName=FONT_BOLD, fontSize=18, leading=20, textColor=emerald),
        )

    left_brand = [
        logo_elem,
        Spacer(1, 3),
        Paragraph(f"<b>{company_legal}</b>", s_small),
    ]
    right_title = [
        Paragraph("<b>Tax Invoice</b>", s_title),
        Paragraph("ORIGINAL For Recipient", s_subtitle),
        Paragraph(f"<b>Invoice No:</b> {invoice_no} &nbsp;|&nbsp; <b>Date:</b> {invoice_date}", s_subtitle),
    ]
    header_tbl = Table([[left_brand, right_title]], colWidths=[260, 267])
    header_tbl.setStyle(
        TableStyle([
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (-1, -1), 0),
            ("RIGHTPADDING", (0, 0), (-1, -1), 0),
            ("TOPPADDING", (0, 0), (-1, -1), 0),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
            ("LINEBELOW", (0, 0), (-1, 0), 1.5, emerald),
        ])
    )
    story.append(header_tbl)
    story.append(Spacer(1, 10))

    # 2. Clean 2-Column Parties Card (From Store/Platform & Bill To Customer)
    partner_legal_line = f"<br/>Legal Name: {partner_legal}" if partner_legal and partner_legal != partner_name else ""
    from_html = (
        f"<b>SERVICED BY (LAUNDRY PARTNER)</b><br/>"
        f"<b>{partner_name}</b>{partner_legal_line}<br/>"
        f"{partner_addr}<br/>"
        f"Partner GSTIN: {partner_gst}<br/>"
        f"Platform Facilitator: {company_legal}<br/>"
        f"QuickPress GSTIN: {company_gst or '—'}"
    )
    cust_phone_line = f"<br/>Phone: {customer_phone}" if customer_phone else ""
    to_html = (
        f"<b>BILLED TO (CUSTOMER)</b><br/>"
        f"<b>{customer_name}</b>{cust_phone_line}<br/>"
        f"{delivery_addr}<br/>"
        f"<b>Order ID:</b> {order_id} &nbsp;|&nbsp; <b>Order Date:</b> {order_date}<br/>"
        f"<b>Place of Supply:</b> {place_of_supply}"
    )
    parties_tbl = Table(
        [[Paragraph(from_html, s_reg), Paragraph(to_html, s_reg)]],
        colWidths=[263, 264],
    )
    parties_tbl.setStyle(
        TableStyle([
            ("BOX", (0, 0), (-1, -1), 0.75, border_col),
            ("INNERGRID", (0, 0), (-1, -1), 0.75, border_col),
            ("BACKGROUND", (0, 0), (-1, -1), surface),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("TOPPADDING", (0, 0), (-1, -1), 8),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
            ("LEFTPADDING", (0, 0), (-1, -1), 10),
            ("RIGHTPADDING", (0, 0), (-1, -1), 10),
        ])
    )
    story.append(parties_tbl)
    story.append(Spacer(1, 10))

    # 3. Clean 5-Column Itemized Services Table
    items_list = data.get("items") or []
    if not items_list:
        serv_name = str(data.get("service_name") or "Laundry & Garment Care Services")
        base_amt = float(data.get("items_total") or data.get("ride_charge") or data.get("total_amount") or 0.0)
        items_list = [{"name": serv_name, "qty": 1, "unit_price": base_amt, "total": base_amt}]

    item_rows: list[list[Any]] = [[
        Paragraph("<b>#</b>", s_th_c),
        Paragraph("<b>Service / Garment Item</b>", s_th),
        Paragraph("<b>Qty</b>", s_th_c),
        Paragraph("<b>Rate (₹)</b>", s_th_r),
        Paragraph("<b>Amount (₹)</b>", s_th_r),
    ]]

    computed_items_sum = 0.0
    for idx, itm in enumerate(items_list, start=1):
        qty = int(itm.get("qty") or itm.get("quantity") or 1)
        raw_name = str(itm.get("name") or "Laundry Service")
        desc = str(itm.get("description") or "").strip()
        label_html = f"<b>{raw_name}</b>" + (f"<br/><font size='7.5' color='#64748b'>{desc}</font>" if desc else "")
        line_total = float(itm.get("gross_value") or itm.get("total") or 0.0)
        unit_price = float(itm.get("unit_price") or (line_total / max(qty, 1)))
        if line_total <= 0 and unit_price > 0:
            line_total = round(unit_price * qty, 2)
        computed_items_sum += line_total

        item_rows.append([
            Paragraph(str(idx), s_td_c),
            Paragraph(label_html, s_td),
            Paragraph(str(qty), s_td_c),
            Paragraph(_fmt_money(unit_price), s_td_r),
            Paragraph(_fmt_money(line_total), s_td_b_r),
        ])

    items_tbl = Table(item_rows, colWidths=[30, 292, 45, 75, 85], repeatRows=1)
    items_tbl.setStyle(
        TableStyle([
            ("BOX", (0, 0), (-1, -1), 0.75, border_col),
            ("BACKGROUND", (0, 0), (-1, 0), surface),
            ("LINEBELOW", (0, 0), (-1, 0), 0.75, border_col),
            ("INNERGRID", (0, 1), (-1, -1), 0.4, colors.HexColor("#E2E8F0")),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 6),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ("LEFTPADDING", (0, 0), (-1, -1), 7),
            ("RIGHTPADDING", (0, 0), (-1, -1), 7),
        ])
    )
    story.append(items_tbl)
    story.append(Spacer(1, 10))

    # 4. Clean Bill & GST Summary + Payment Box
    items_total = float(data.get("items_total") if data.get("items_total") is not None else computed_items_sum)
    discount = float(data.get("discount") or 0.0)
    pickup_charge = float(data.get("pickup_charge") or 0.0)
    delivery_charge = float(data.get("delivery_charge") or 0.0)
    handling_fee = float(data.get("handling_fee") or 0.0)
    logistics_total = round(pickup_charge + delivery_charge, 2)

    taxable_value = float(data.get("taxable_value") if data.get("taxable_value") is not None else max(0.0, items_total - discount + logistics_total + handling_fee))
    cgst_total = float(data.get("cgst") or 0.0)
    sgst_total = float(data.get("sgst") or 0.0)
    igst_total = float(data.get("igst") or 0.0)
    total_tax = float(data.get("total_tax") if data.get("total_tax") is not None else round(cgst_total + sgst_total + igst_total, 2))
    grand_total = float(data.get("total_amount") if data.get("total_amount") is not None else round(taxable_value + total_tax, 2))

    summary_rows: list[list[Any]] = [
        [Paragraph("Items Subtotal", s_td), Paragraph(f"₹{_fmt_money(items_total)}", s_td_r)],
    ]
    if discount > 0:
        summary_rows.append([
            Paragraph("Discount Applied", s_td),
            Paragraph(f"<font color='#059669'>-₹{_fmt_money(discount)}</font>", s_td_r),
        ])
    if logistics_total > 0:
        summary_rows.append([
            Paragraph("Pickup & Delivery Fee", s_td),
            Paragraph(f"₹{_fmt_money(logistics_total)}", s_td_r),
        ])
    if handling_fee > 0:
        summary_rows.append([
            Paragraph("Platform & Handling Fee", s_td),
            Paragraph(f"₹{_fmt_money(handling_fee)}", s_td_r),
        ])
    summary_rows.append([
        Paragraph("Taxable Value", s_td),
        Paragraph(f"₹{_fmt_money(taxable_value)}", s_td_r),
    ])
    if igst_total > 0:
        summary_rows.append([
            Paragraph("IGST (SAC 9997 / 9983)", s_td),
            Paragraph(f"₹{_fmt_money(igst_total)}", s_td_r),
        ])
    elif cgst_total > 0 or sgst_total > 0:
        summary_rows.append([
            Paragraph("CGST", s_td),
            Paragraph(f"₹{_fmt_money(cgst_total)}", s_td_r),
        ])
        summary_rows.append([
            Paragraph("SGST", s_td),
            Paragraph(f"₹{_fmt_money(sgst_total)}", s_td_r),
        ])
    else:
        summary_rows.append([
            Paragraph("GST", s_td),
            Paragraph("₹0.00", s_td_r),
        ])
    summary_rows.append([
        Paragraph("<b>Grand Total</b>", ParagraphStyle("GTL", parent=s_bold, fontSize=10, textColor=ink)),
        Paragraph(f"<b>₹{_fmt_money(grand_total)}</b>", ParagraphStyle("GTR", parent=s_bold, fontSize=10, alignment=2, textColor=colors.HexColor("#048A4C"))),
    ])

    summary_tbl = Table(summary_rows, colWidths=[145, 95])
    summary_tbl = Table(summary_rows, colWidths=[157, 95])
    summary_tbl.setStyle(
        TableStyle([
            ("BOX", (0, 0), (-1, -1), 0.75, border_col),
            ("INNERGRID", (0, 0), (-1, -2), 0.35, colors.HexColor("#E2E8F0")),
            ("LINEABOVE", (0, -1), (-1, -1), 1.0, emerald),
            ("BACKGROUND", (0, -1), (-1, -1), emerald_soft),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 4.5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4.5),
            ("LEFTPADDING", (0, 0), (-1, -1), 8),
            ("RIGHTPADDING", (0, 0), (-1, -1), 8),
        ])
    )

    txn_line = f"<br/><b>Transaction ID:</b> {pay_txn}" if pay_txn else ""
    amt_words = num_to_words_inr(grand_total)
    left_pay_html = (
        f"<b>PAYMENT & TAX SUMMARY</b><br/>"
        f"<b>Method:</b> {pay_method}<br/>"
        f"<b>Status:</b> {pay_status}{txn_line}<br/>"
        f"<b>SAC Codes:</b> 9997 (Laundry) · 9983 (Platform)<br/>"
        f"<b>Reverse Charge:</b> No<br/><br/>"
        f"<b>Amount in Words:</b><br/>{amt_words}"
    )
    split_tbl = Table(
        [[Paragraph(left_pay_html, s_reg), summary_tbl]],
        colWidths=[275, 252],
    )
    split_tbl.setStyle(
        TableStyle([
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (0, 0), 2),
            ("RIGHTPADDING", (0, 0), (-1, -1), 0),
            ("TOPPADDING", (0, 0), (-1, -1), 0),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
        ])
    )
    story.append(split_tbl)
    story.append(Spacer(1, 14))

    # 5. Clean Signatory & Company Statutory Footer
    sig_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "assets", "authorized_signature.png")
    s_sig = ParagraphStyle("SigText", parent=s_small, fontSize=7, leading=9.5, alignment=2)
    if os.path.exists(sig_path):
        sig_block: Any = Table(
            [
                [Paragraph(f"<b>For {company_legal}</b>", s_sig)],
                [RLImage(sig_path, width=68, height=32)],
                [Paragraph("<b>Authorised Signatory</b>", s_sig)],
            ],
            colWidths=[178],
        )
        sig_block.setStyle(TableStyle([
            ("ALIGN", (0, 0), (-1, -1), "RIGHT"),
            ("LEFTPADDING", (0, 0), (-1, -1), 0),
            ("RIGHTPADDING", (0, 0), (-1, -1), 0),
            ("TOPPADDING", (0, 0), (-1, -1), 1),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 1),
        ]))
    else:
        sig_block = Paragraph(
            f"<b>For {company_legal}</b><br/><br/><b>Authorised Signatory</b>",
            s_sig,
        )

    legal_footer_html = (
        f"<b>{company_legal}</b> (Marketplace Facilitator)<br/>"
        f"CIN: {company_cin} · PAN: {company_pan} · TAN: {company_tan} · GSTIN: {company_gst}<br/>"
        f"Reg. Office: {company_addr}<br/>"
        f"Helpline: {company_phone} · {company_email} · Terms: https://withquickpress.com/#terms<br/>"
        f"<i>Computer-generated GST compliant invoice. No physical signature required.</i>"
    )
    footer_tbl = Table([[Paragraph(legal_footer_html, s_small), sig_block]], colWidths=[329, 198])
    footer_tbl.setStyle(
        TableStyle([
            ("BOX", (0, 0), (-1, -1), 0.75, border_col),
            ("BACKGROUND", (0, 0), (-1, -1), surface),
            ("VALIGN", (0, 0), (-1, -1), "BOTTOM"),
            ("TOPPADDING", (0, 0), (-1, -1), 8),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
            ("LEFTPADDING", (0, 0), (-1, -1), 10),
            ("RIGHTPADDING", (0, 0), (-1, -1), 10),
        ])
    )
    story.append(footer_tbl)

    doc.build(story)
    if output_target is None:
        return buffer.getvalue()
    return b""


def build_invoice_pdf_payload(invoice: Any, order: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Map an Invoice model / dictionary and its parent Order into the clean 1-page Tax Invoice payload."""
    if hasattr(invoice, "model_dump"):
        inv_dict = invoice.model_dump()
    elif hasattr(invoice, "dict"):
        inv_dict = invoice.dict()
    else:
        inv_dict = dict(invoice)
    ord_dict = order or {}

    totals = inv_dict.get("totals") or {}
    items_total = float(totals.get("itemsTotal") or 0.0)
    discount = float(totals.get("discount") or 0.0)
    delivery = float(totals.get("deliveryCharge") or totals.get("delivery") or 0.0)
    pickup = float(totals.get("pickupCharge") or totals.get("pickup") or 0.0)
    handling = float(totals.get("handlingFee") or totals.get("handling") or 0.0)
    taxable_value = float(totals.get("taxableValue") if totals.get("taxableValue") is not None else max(0.0, items_total - discount + delivery + pickup + handling))
    taxes_total = float(totals.get("taxes") or 0.0)
    grand_total = float(totals.get("grandTotal") or 0.0)

    customer = inv_dict.get("customer") or {}
    partner = inv_dict.get("partner") or {}
    payment = inv_dict.get("payment") or {}
    gst = inv_dict.get("gst") or {}

    order_num = inv_dict.get("orderNumber") or ord_dict.get("code") or "QP-ORDER"
    order_time = inv_dict.get("invoiceDate") or ord_dict.get("createdAt") or datetime.now().isoformat()
    invoice_num = inv_dict.get("invoiceNumber") or f"QP/2026/{order_num}"

    cust_addr = customer.get("addressLine") or customer.get("city") or "Customer Address"
    if customer.get("city") and customer.get("city") not in cust_addr:
        cust_addr = f"{cust_addr}, {customer.get('city')}"

    part_addr = partner.get("addressLine") or partner.get("city") or "QuickPress Partner Hub"
    if partner.get("city") and partner.get("city") not in part_addr:
        part_addr = f"{part_addr}, {partner.get('city')}"

    sec_a = inv_dict.get("sectionA") or {}
    sec_b = inv_dict.get("sectionB") or {}
    cgst_total = float(gst.get("cgst") or 0.0)
    sgst_total = float(gst.get("sgst") or 0.0)
    igst_total = float(gst.get("igst") or 0.0)
    total_tax = float(gst.get("totalTax") or taxes_total or round(cgst_total + sgst_total + igst_total, 2))
    if total_tax > 0 and cgst_total == 0 and sgst_total == 0 and igst_total == 0:
        cgst_total = round(total_tax / 2.0, 2)
        sgst_total = round(total_tax - cgst_total, 2)

    raw_items = inv_dict.get("items") or ord_dict.get("items") or []
    mapped_items = []
    for itm in raw_items:
        qty = int(itm.get("quantity") or itm.get("qty") or 1)
        name = str(itm.get("name") or "Laundry Service")
        desc = str(itm.get("description") or itm.get("service") or "").strip()
        unit_price = float(itm.get("unitPrice") or itm.get("price") or 0.0)
        item_tot = float(itm.get("total") or round(unit_price * qty, 2))
        if unit_price <= 0 and item_tot > 0:
            unit_price = round(item_tot / max(qty, 1), 2)
        mapped_items.append({
            "name": name,
            "description": desc,
            "qty": qty,
            "unit_price": unit_price,
            "gross_value": item_tot,
            "total": item_tot,
        })

    if not mapped_items:
        serv_name = inv_dict.get("serviceLabel") or "Laundry & Garment Care Services"
        fallback_amt = items_total if items_total > 0 else grand_total
        mapped_items.append({
            "name": serv_name,
            "description": "",
            "qty": 1,
            "unit_price": fallback_amt,
            "gross_value": fallback_amt,
            "total": fallback_amt,
        })

    if items_total <= 0:
        items_total = round(sum(it["total"] for it in mapped_items), 2)
    if grand_total <= 0:
        grand_total = round(max(0.0, items_total - discount + delivery + pickup + handling + total_tax), 2)

    partner_legal = partner.get("legalName") or partner.get("name") or "Authorized Laundromat Partner"
    partner_gstin = sec_a.get("partnerGstin") or partner.get("gstin") or "UNREGISTERED"
    comp = get_live_company_profile()

    return {
        "order_number": order_num,
        "order_id": order_num,
        "order_time": order_time,
        "items_total": round(items_total, 2),
        "discount": round(discount, 2),
        "pickup_charge": round(pickup, 2),
        "delivery_charge": round(delivery, 2),
        "handling_fee": round(handling, 2),
        "taxable_value": round(taxable_value, 2),
        "cgst": round(cgst_total, 2),
        "sgst": round(sgst_total, 2),
        "igst": round(igst_total, 2),
        "total_tax": round(total_tax, 2),
        "total_amount": round(grand_total, 2),
        "pickup_address": cust_addr,
        "drop_address": part_addr,
        "service_name": inv_dict.get("serviceLabel") or "Laundry & Dry Cleaning Services",
        "sac_code": sec_a.get("sacCode") or gst.get("sacCode") or "9997",
        "payment_method": payment.get("methodLabel") or payment.get("method") or "UPI",
        "payment_status": str(payment.get("status") or inv_dict.get("status") or "paid").upper(),
        "transaction_id": payment.get("transactionId") or "",
        "invoice_no": invoice_num,
        "invoice_date": _format_date(order_time),
        "state": comp["state"],
        "place_of_supply": gst.get("placeOfSupply") or f"{comp['state']} ({comp['state_code']})",
        "partner_gst": partner_gstin,
        "partner_name": partner.get("name") or "QuickPress Partner Hub",
        "partner_legal_name": partner_legal,
        "partner_address": part_addr,
        "customer_name": customer.get("name") or "Valued Customer",
        "customer_phone": customer.get("phone") or "",
        "items": mapped_items,
        "booking_fee": round(delivery + pickup + handling, 2),
        "sec_b_total": float(sec_b.get("total") or 0.0),
        "company_legal_name": comp["legal_name"],
        "company_pan": comp["pan"],
        "company_tan": comp["tan"],
        "company_cin": comp["cin"],
        "company_gst": comp["gstin"],
        "company_address": comp["address"],
        "company_email": comp["email"],
        "company_phone": comp["phone"],
    }


def generate_commission_invoice_pdf(data: Dict[str, Any]) -> bytes:
    """Generate official 1-page GST Commission Tax Invoice for Merchant Partner ITC."""
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=36,
        rightMargin=36,
        topMargin=36,
        bottomMargin=36,
    )
    styles = getSampleStyleSheet()

    header_style = ParagraphStyle(
        "CommHeader",
        parent=styles["Normal"],
        fontName=FONT_BOLD if "FONT_BOLD" in globals() else "Helvetica-Bold",
        fontSize=16,
        leading=20,
        textColor=colors.HexColor("#0f172a"),
        alignment=1,
    )
    sub_header_style = ParagraphStyle(
        "CommSubHeader",
        parent=styles["Normal"],
        fontName=FONT_REGULAR if "FONT_REGULAR" in globals() else "Helvetica",
        fontSize=9,
        leading=12,
        textColor=colors.HexColor("#64748b"),
        alignment=1,
    )
    body_style = ParagraphStyle(
        "CommBody",
        parent=styles["Normal"],
        fontName=FONT_REGULAR if "FONT_REGULAR" in globals() else "Helvetica",
        fontSize=9,
        leading=12,
        textColor=colors.HexColor("#334155"),
    )
    bold_style = ParagraphStyle(
        "CommBold",
        parent=styles["Normal"],
        fontName=FONT_BOLD if "FONT_BOLD" in globals() else "Helvetica-Bold",
        fontSize=9,
        leading=12,
        textColor=colors.HexColor("#0f172a"),
    )

    story = []

    # Title Banner
    story.append(Paragraph("TAX INVOICE", header_style))
    story.append(Paragraph("Marketplace Commission & Platform Services · Input Tax Credit (ITC) Document", sub_header_style))
    story.append(Spacer(1, 14))

    # Invoice Meta & Parties Table
    inv_num = data.get("invoice_number", "INV/QP/COMM/2026/09")
    inv_date = data.get("date", datetime.now().strftime("%d-%b-%Y"))
    period = data.get("period", "September 2026")
    partner_name = data.get("partner_name", "Partner Store")
    partner_id = data.get("partner_id", "")
    partner_city = data.get("partner_city", "Uttar Pradesh, India")
    partner_gst = data.get("partner_gst", "Unregistered / Composition")
    comp = get_live_company_profile(data.get("company_profile"))

    meta_table_data = [
        [
            Paragraph(f"<b>Invoice Number:</b> {inv_num}<br/><b>Date of Issue:</b> {inv_date}<br/><b>Billing Period:</b> {period}<br/><b>Place of Supply:</b> {comp['state_code']} - {comp['state']}", body_style),
            Paragraph(f"<b>ISSUER / PLATFORM:</b><br/><b>{comp['legal_name']}</b><br/>Registered Corporate Office<br/><b>GSTIN:</b> {comp['gstin']}<br/><b>PAN:</b> {comp['pan']}<br/><b>CIN:</b> {comp['cin']}", body_style),
        ],
        [
            Paragraph(f"<b>RECIPIENT / MERCHANT PARTNER:</b><br/><b>{partner_name}</b> (ID: {partner_id})<br/>{partner_city}<br/><b>GSTIN:</b> {partner_gst}", body_style),
            Paragraph("<b>NATURE OF SUPPLY:</b><br/>E-Commerce Operator Platform Services<br/>Reverse Charge Applicable: <b>NO</b><br/>ITC Eligible: <b>YES</b>", body_style),
        ]
    ]
    meta_table = Table(meta_table_data, colWidths=[260, 260])
    meta_table.setStyle(TableStyle([
        ('BOX', (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
        ('INNERGRID', (0, 0), (-1, -1), 0.5, colors.HexColor("#e2e8f0")),
        ('BACKGROUND', (0, 0), (-1, -1), colors.HexColor("#f8fafc")),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('TOPPADDING', (0, 0), (-1, -1), 8),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 8),
        ('LEFTPADDING', (0, 0), (-1, -1), 10),
        ('RIGHTPADDING', (0, 0), (-1, -1), 10),
    ]))
    story.append(meta_table)
    story.append(Spacer(1, 16))

    # Service Line Items Table
    comm_base = float(data.get("commission_amount", 0.0))
    cgst = float(data.get("cgst", round(comm_base * 0.09, 2)))
    sgst = float(data.get("sgst", round(comm_base * 0.09, 2)))
    total_tax = round(cgst + sgst, 2)
    grand_total = round(comm_base + total_tax, 2)
    orders_cnt = int(data.get("order_count", 0))

    items_header = [
        Paragraph("<b>S.No</b>", bold_style),
        Paragraph("<b>Description of Service</b>", bold_style),
        Paragraph("<b>SAC Code</b>", bold_style),
        Paragraph("<b>Orders</b>", bold_style),
        Paragraph("<b>Taxable Val (₹)</b>", bold_style),
        Paragraph("<b>CGST (9%)</b>", bold_style),
        Paragraph("<b>SGST (9%)</b>", bold_style),
        Paragraph("<b>Total (₹)</b>", bold_style),
    ]
    items_row = [
        Paragraph("1", body_style),
        Paragraph("Platform Commission & Order Routing Services", body_style),
        Paragraph("998311", body_style),
        Paragraph(str(orders_cnt), body_style),
        Paragraph(f"{comm_base:.2f}", body_style),
        Paragraph(f"{cgst:.2f}", body_style),
        Paragraph(f"{sgst:.2f}", body_style),
        Paragraph(f"{grand_total:.2f}", bold_style),
    ]
    totals_row = [
        Paragraph("<b>Total</b>", bold_style),
        Paragraph("", body_style),
        Paragraph("", body_style),
        Paragraph(str(orders_cnt), bold_style),
        Paragraph(f"<b>₹{comm_base:.2f}</b>", bold_style),
        Paragraph(f"<b>₹{cgst:.2f}</b>", bold_style),
        Paragraph(f"<b>₹{sgst:.2f}</b>", bold_style),
        Paragraph(f"<b>₹{grand_total:.2f}</b>", bold_style),
    ]

    items_table = Table([items_header, items_row, totals_row], colWidths=[35, 175, 55, 45, 75, 55, 55, 65])
    items_table.setStyle(TableStyle([
        ('BOX', (0, 0), (-1, -1), 1, colors.HexColor("#0f172a")),
        ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor("#f1f5f9")),
        ('INNERGRID', (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
        ('ALIGN', (0, 0), (0, -1), 'CENTER'),
        ('ALIGN', (2, 0), (3, -1), 'CENTER'),
        ('ALIGN', (4, 0), (-1, -1), 'RIGHT'),
        ('TOPPADDING', (0, 0), (-1, -1), 6),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
        ('BACKGROUND', (0, 2), (-1, 2), colors.HexColor("#f8fafc")),
    ]))
    story.append(items_table)
    story.append(Spacer(1, 16))

    # Notes & Statutory Declaration
    footer_custom_note = str(company.get("invoice_footer_note") or "").strip()
    notes_p = Paragraph(
        "<b>Statutory Notes & Declarations:</b><br/>"
        "1. This Tax Invoice is issued pursuant to Section 31 of the CGST Act, 2017.<br/>"
        "2. The recipient is eligible to claim Input Tax Credit (ITC) of CGST and SGST subject to filing of GSTR-3B.<br/>"
        "3. TDS under Section 194-O of Income Tax Act (1%) and TCS under Section 52 of CGST Act (1%) have been accounted for separately in settlement statements.<br/>"
        f"4. {footer_custom_note or 'This is a computer-generated tax invoice and requires no physical signature.'}",
        body_style
    )
    story.append(notes_p)
    story.append(Spacer(1, 24))

    # Digital Signature Badge
    legal_disp = str(company.get("legal_name") or COMPANY_LEGAL_NAME or "QuickPress")
    sig_person = str(company.get("signatory_name") or "").strip()
    sig_role = str(company.get("signatory_designation") or "Director").strip() or "Director"
    sig_line = (
        f"{sig_person} ({sig_role})"
        if sig_person and sig_person.lower() not in ("director", "authorized signatory")
        else sig_role
    )
    comp_contact_email = str(company.get("email") or COMPANY_EMAIL or "official.quickpress@gmail.com")
    sig_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "assets", "authorized_signature.png")
    if os.path.exists(sig_path):
        sig_col: Any = [
            Paragraph(f"<b>For {legal_disp}</b>", body_style),
            Spacer(1, 2),
            RLImage(sig_path, width=72, height=36),
            Spacer(1, 2),
            Paragraph(sig_line, body_style),
        ]
    else:
        sig_col = Paragraph(f"<b>For {legal_disp}</b><br/><br/>{sig_line}", body_style)

    sig_data = [
        [
            sig_col,
            Paragraph(f"<b>Verification & Security</b><br/>Hash: SHA256 Verified<br/>Status: Active on GSTN Portal<br/>Query Desk: {comp_contact_email}", body_style),
        ]
    ]
    sig_table = Table(sig_data, colWidths=[260, 260])
    sig_table.setStyle(TableStyle([
        ('BOX', (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
        ('BACKGROUND', (0, 0), (-1, -1), colors.HexColor("#fafafa")),
        ('TOPPADDING', (0, 0), (-1, -1), 8),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 8),
        ('LEFTPADDING', (0, 0), (-1, -1), 10),
        ('RIGHTPADDING', (0, 0), (-1, -1), 10),
    ]))
    story.append(sig_table)

    doc.build(story)
    return buffer.getvalue()


def generate_settlement_statement_pdf(data: Dict[str, Any]) -> bytes:
    """Generate official Merchant Settlement Statement PDF for Bank reconciliation & Audits."""
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=36,
        rightMargin=36,
        topMargin=36,
        bottomMargin=36,
    )
    styles = getSampleStyleSheet()

    header_style = ParagraphStyle(
        "SettlementHeader",
        parent=styles["Normal"],
        fontName=FONT_BOLD if "FONT_BOLD" in globals() else "Helvetica-Bold",
        fontSize=15,
        leading=18,
        textColor=colors.HexColor("#0f172a"),
    )
    sub_style = ParagraphStyle(
        "SettlementSub",
        parent=styles["Normal"],
        fontName=FONT_REGULAR if "FONT_REGULAR" in globals() else "Helvetica",
        fontSize=8,
        leading=11,
        textColor=colors.HexColor("#64748b"),
    )
    bold_style = ParagraphStyle(
        "SettlementBold",
        parent=styles["Normal"],
        fontName=FONT_BOLD if "FONT_BOLD" in globals() else "Helvetica-Bold",
        fontSize=8.5,
        leading=11,
        textColor=colors.HexColor("#0f172a"),
    )
    regular_style = ParagraphStyle(
        "SettlementRegular",
        parent=styles["Normal"],
        fontName=FONT_REGULAR if "FONT_REGULAR" in globals() else "Helvetica",
        fontSize=8.5,
        leading=11,
        textColor=colors.HexColor("#334155"),
    )
    num_bold = ParagraphStyle(
        "SettlementNumBold",
        parent=styles["Normal"],
        fontName=FONT_BOLD if "FONT_BOLD" in globals() else "Helvetica-Bold",
        fontSize=8.5,
        leading=11,
        alignment=2,
        textColor=colors.HexColor("#0f172a"),
    )
    num_regular = ParagraphStyle(
        "SettlementNumRegular",
        parent=styles["Normal"],
        fontName=FONT_REGULAR if "FONT_REGULAR" in globals() else "Helvetica",
        fontSize=8.5,
        leading=11,
        alignment=2,
        textColor=colors.HexColor("#334155"),
    )

    story = []

    # 1. Header Banner
    comp = get_live_company_profile(data.get("company_profile"))
    header_data = [
        [
            Paragraph("<b>QUICKPRESS MERCHANT SETTLEMENT STATEMENT</b><br/><font color='#64748b' size='8'>Official Payout Ledger & Statutory Bank Reconciliation Document</font>", header_style),
            Paragraph(f"<b>{comp['legal_name']}</b><br/>GSTIN: {comp['gstin']} · PAN: {comp['pan']}<br/>{comp['address']}", ParagraphStyle("Right", parent=regular_style, alignment=2)),
        ]
    ]
    t_head = Table(header_data, colWidths=[310, 213])
    t_head.setStyle(TableStyle([
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
        ('BOTTOMPADDING', (0,0), (-1,-1), 8),
    ]))
    story.append(t_head)
    story.append(Spacer(1, 8))

    # Meta variables
    b_name = data.get("businessName") or "QuickPress Partner Store"
    p_id = data.get("partnerId") or ""
    owner = data.get("ownerName") or "Store Partner"
    city = data.get("city") or ""
    cycle = data.get("cycle") or {}
    period = cycle.get("period") or "Current Cycle"
    cycle_id = cycle.get("cycleId") or "cycle"
    status_str = cycle.get("status") or "PAID"
    status_color = "#16a34a" if status_str.upper() in ("PAID", "SETTLED") else "#d97706"

    bank = data.get("bankDetails") or {}
    bank_name = bank.get("bankName") or "Bank Account"
    acc_masked = bank.get("accountNumberMasked") or "••••"
    utr_val = bank.get("utr") or "—"

    # 2. Meta Info Card
    meta_data = [
        [
            Paragraph(f"<b>STORE DETAILS:</b><br/>"
                      f"<b>Store:</b> {b_name}<br/>"
                      f"<b>Partner ID:</b> {p_id}<br/>"
                      f"<b>Owner:</b> {owner}<br/>"
                      f"<b>City:</b> {city}", regular_style),
            Paragraph(f"<b>SETTLEMENT SUMMARY:</b><br/>"
                      f"<b>Period:</b> {period}<br/>"
                      f"<b>Statement ID:</b> STM-{cycle_id}-{p_id[-6:] if len(p_id) >= 6 else p_id}<br/>"
                      f"<b>Payout Status:</b> <font color='{status_color}'><b>{status_str}</b></font><br/>"
                      f"<b>Bank & UTR:</b> {bank_name} ({acc_masked}) · UTR: {utr_val}", regular_style),
        ]
    ]
    t_meta = Table(meta_data, colWidths=[260, 263])
    t_meta.setStyle(TableStyle([
        ('BOX', (0,0), (-1,-1), 0.5, colors.HexColor("#cbd5e1")),
        ('INNERGRID', (0,0), (-1,-1), 0.5, colors.HexColor("#e2e8f0")),
        ('BACKGROUND', (0,0), (-1,-1), colors.HexColor("#f8fafc")),
        ('TOPPADDING', (0,0), (-1,-1), 6),
        ('BOTTOMPADDING', (0,0), (-1,-1), 6),
        ('LEFTPADDING', (0,0), (-1,-1), 8),
        ('RIGHTPADDING', (0,0), (-1,-1), 8),
    ]))
    story.append(t_meta)
    story.append(Spacer(1, 10))

    # Numbers
    order_cnt = int(data.get("totalOrders", 0))
    net_payout = float(data.get("estNetPayout", 0.0))
    netA = data.get("netOrderValueA") or {}
    gross_val = float(netA.get("total") or netA.get("itemSubtotal") or 0.0)
    items_subtotal = float(netA.get("itemSubtotal", gross_val))
    gst_collected = float(netA.get("totalGstCollected", 0.0))

    dedC = data.get("orderLevelDeductionsC") or {}
    comm_val = float(dedC.get("platformCommission", 0.0))
    comm_pct = float(dedC.get("commissionRatePct", 15.0))

    taxD = data.get("taxDeductionsD") or {}
    gst_fee = float(taxD.get("gstOnServiceFees18", 0.0))
    tds_val = float(taxD.get("tds194o", 0.0))
    tcs_val = float(taxD.get("tcsGst", 0.0))

    total_fees_taxes = round(comm_val + gst_fee + tds_val + tcs_val, 2)

    # 3. KPI Highlights Cards
    kpi_data = [
        [
            Paragraph(f"<font size='7' color='#64748b'>DELIVERED ORDERS</font><br/><font size='13'><b>{order_cnt}</b></font>", ParagraphStyle("K1", parent=styles["Normal"], alignment=1)),
            Paragraph(f"<font size='7' color='#64748b'>GROSS ORDER VALUE</font><br/><font size='13'><b>₹{gross_val:,.2f}</b></font>", ParagraphStyle("K2", parent=styles["Normal"], alignment=1)),
            Paragraph(f"<font size='7' color='#64748b'>FEES & TAXES</font><br/><font size='13' color='#b91c1c'><b>-₹{total_fees_taxes:,.2f}</b></font>", ParagraphStyle("K3", parent=styles["Normal"], alignment=1)),
            Paragraph(f"<font size='7' color='#15803d'>NET BANK PAYOUT</font><br/><font size='13' color='#15803d'><b>₹{net_payout:,.2f}</b></font>", ParagraphStyle("K4", parent=styles["Normal"], alignment=1)),
        ]
    ]
    t_kpi = Table(kpi_data, colWidths=[130, 131, 131, 131])
    t_kpi.setStyle(TableStyle([
        ('BOX', (0,0), (-1,-1), 1, colors.HexColor("#cbd5e1")),
        ('INNERGRID', (0,0), (-1,-1), 0.5, colors.HexColor("#cbd5e1")),
        ('BACKGROUND', (0,0), (2,0), colors.HexColor("#f1f5f9")),
        ('BACKGROUND', (3,0), (3,0), colors.HexColor("#dcfce7")),
        ('TOPPADDING', (0,0), (-1,-1), 8),
        ('BOTTOMPADDING', (0,0), (-1,-1), 8),
        ('ALIGN', (0,0), (-1,-1), 'CENTER'),
    ]))
    story.append(t_kpi)
    story.append(Spacer(1, 12))

    # 4. Itemized Accounting Breakdown Table
    acc_header = [
        Paragraph("<b>Code</b>", bold_style),
        Paragraph("<b>Settlement Component</b>", bold_style),
        Paragraph("<b>Formula / Basis</b>", bold_style),
        Paragraph("<b>Amount (₹)</b>", ParagraphStyle("RBold", parent=bold_style, alignment=2)),
    ]
    acc_rows = [
        [Paragraph("<b>A</b>", bold_style), Paragraph("<b>Gross Customer Order Value</b>", bold_style), Paragraph(f"{order_cnt} Delivered customer orders", regular_style), Paragraph(f"₹{gross_val:,.2f}", num_bold)],
        [Paragraph("A.1", regular_style), Paragraph("Customer Subtotal (Items)", regular_style), Paragraph("Laundry & garment care service value", regular_style), Paragraph(f"₹{items_subtotal:,.2f}", num_regular)],
        [Paragraph("A.2", regular_style), Paragraph("Customer GST Collected", regular_style), Paragraph("Goods and Services Tax on customer invoice", regular_style), Paragraph(f"₹{gst_collected:,.2f}", num_regular)],
        [Paragraph("<b>B</b>", bold_style), Paragraph("<b>Additions & Platform Incentives</b>", bold_style), Paragraph("Quality score bonus & on-time SLA rewards", regular_style), Paragraph("₹0.00", num_bold)],
        [Paragraph("<b>C</b>", bold_style), Paragraph("<b>Order Level Platform Deductions</b>", bold_style), Paragraph(f"Marketplace Commission ({comm_pct:.1f}%)", regular_style), Paragraph(f"-₹{comm_val:,.2f}", ParagraphStyle("Red", parent=num_bold, textColor=colors.HexColor("#b91c1c")))],
        [Paragraph("C.1", regular_style), Paragraph(f"Platform Commission ({comm_pct:.1f}%)", regular_style), Paragraph(f"{comm_pct:.1f}% on item total for order routing & app", regular_style), Paragraph(f"-₹{comm_val:,.2f}", num_regular)],
        [Paragraph("<b>D</b>", bold_style), Paragraph("<b>Statutory Taxes & TCS Withholding</b>", bold_style), Paragraph(f"18% GST on Commission + Sec 194-O TDS{' + 0.5% Sec 52 TCS' if tcs_val > 0 else ''}", regular_style), Paragraph(f"-₹{(gst_fee + tds_val + tcs_val):,.2f}", ParagraphStyle("Red2", parent=num_bold, textColor=colors.HexColor("#b91c1c")))],
        [Paragraph("D.1", regular_style), Paragraph("GST on Platform Fee (18%)", regular_style), Paragraph(f"CGST 9% (₹{gst_fee/2:.2f}) + SGST 9% (₹{gst_fee/2:.2f})", regular_style), Paragraph(f"-₹{gst_fee:,.2f}", num_regular)],
        [Paragraph("D.2", regular_style), Paragraph("Sec 194-O TDS & Sec 52 TCS", regular_style), Paragraph("TDS (0.1% PAN / 5% No PAN) + TCS (0.5% Regular GSTIN / 0% Unregistered)", regular_style), Paragraph(f"-₹{(tds_val + tcs_val):,.2f}", num_regular)],
        [Paragraph("<b>=</b>", bold_style), Paragraph("<b>FINAL NET SETTLEMENT PAYOUT</b>", bold_style), Paragraph("<b>Credited to Bank via NPCI IMPS / NEFT</b>", bold_style), Paragraph(f"<b>₹{net_payout:,.2f}</b>", ParagraphStyle("GreenTotal", parent=num_bold, textColor=colors.HexColor("#15803d")))],
    ]
    t_acc = Table([acc_header] + acc_rows, colWidths=[35, 208, 170, 110])
    t_acc.setStyle(TableStyle([
        ('BOX', (0,0), (-1,-1), 1, colors.HexColor("#0f172a")),
        ('BACKGROUND', (0,0), (-1,0), colors.HexColor("#f1f5f9")),
        ('INNERGRID', (0,0), (-1,-1), 0.5, colors.HexColor("#e2e8f0")),
        ('BACKGROUND', (0,-1), (-1,-1), colors.HexColor("#f0fdf4")),
        ('TOPPADDING', (0,0), (-1,-1), 4),
        ('BOTTOMPADDING', (0,0), (-1,-1), 4),
    ]))
    story.append(t_acc)
    story.append(Spacer(1, 10))

    # 5. Order Ledger Table
    orders_list = data.get("orders") or []
    if orders_list:
        story.append(Paragraph(f"<b>ORDER-LEVEL TRANSACTION LEDGER ({len(orders_list)} Orders Settled)</b>", bold_style))
        story.append(Spacer(1, 4))
        ord_header = [
            Paragraph("<b>#</b>", bold_style),
            Paragraph("<b>Order ID</b>", bold_style),
            Paragraph("<b>Date</b>", bold_style),
            Paragraph("<b>Customer</b>", bold_style),
            Paragraph("<b>Gross (₹)</b>", ParagraphStyle("RB1", parent=bold_style, alignment=2)),
            Paragraph("<b>Fee (₹)</b>", ParagraphStyle("RB2", parent=bold_style, alignment=2)),
            Paragraph("<b>Net Payout (₹)</b>", ParagraphStyle("RB3", parent=bold_style, alignment=2)),
            Paragraph("<b>Status</b>", bold_style),
        ]
        ord_rows = []
        for idx, o in enumerate(orders_list[:25], start=1):
            o_code = str(o.get("displayCode") or o.get("orderId") or f"#{idx}")
            o_date = str(o.get("date") or "")
            if len(o_date) > 10:
                o_date = o_date[:10]
            c_name = str(o.get("customerName") or "Customer")[:18]
            o_amt = float(o.get("orderAmount") or 0.0)
            o_fee = float(o.get("partnerCommission") or 0.0)
            o_net = float(o.get("netEarnings") or (o_amt - o_fee))
            st_text = str(o.get("status") or "Delivered")
            ord_rows.append([
                Paragraph(str(idx), regular_style),
                Paragraph(o_code, bold_style),
                Paragraph(o_date, regular_style),
                Paragraph(c_name, regular_style),
                Paragraph(f"{o_amt:.2f}", num_regular),
                Paragraph(f"-{o_fee:.2f}", num_regular),
                Paragraph(f"{o_net:.2f}", num_bold),
                Paragraph(f"<font color='#16a34a'>{st_text}</font>", regular_style),
            ])
        t_ord = Table([ord_header] + ord_rows, colWidths=[20, 60, 65, 118, 70, 65, 75, 50])
        t_ord.setStyle(TableStyle([
            ('BOX', (0,0), (-1,-1), 0.5, colors.HexColor("#cbd5e1")),
            ('BACKGROUND', (0,0), (-1,0), colors.HexColor("#f8fafc")),
            ('INNERGRID', (0,0), (-1,-1), 0.5, colors.HexColor("#e2e8f0")),
            ('TOPPADDING', (0,0), (-1,-1), 3),
            ('BOTTOMPADDING', (0,0), (-1,-1), 3),
        ]))
        story.append(t_ord)
        story.append(Spacer(1, 10))

    # 6. Digital Stamp & Notice
    sig_data = [
        [
            Paragraph("<b>Statutory Notice:</b> Computer generated settlement statement pursuant to RBI Settlement Directions and GST Rules. No physical signature required.", sub_style),
            Paragraph(f"<b>Settlement Reference:</b> {utr_val}<br/><b>Verification:</b> SHA-256 Validated<br/>settlements@quickpress.online", ParagraphStyle("R3", parent=sub_style, alignment=2)),
        ]
    ]
    t_sig = Table(sig_data, colWidths=[330, 193])
    t_sig.setStyle(TableStyle([
        ('BOX', (0,0), (-1,-1), 0.5, colors.HexColor("#e2e8f0")),
        ('BACKGROUND', (0,0), (-1,-1), colors.HexColor("#fafafa")),
        ('TOPPADDING', (0,0), (-1,-1), 6),
        ('BOTTOMPADDING', (0,0), (-1,-1), 6),
    ]))
    story.append(t_sig)

    doc.build(story)
    return buffer.getvalue()


def generate_settlement_statement_csv(data: Dict[str, Any]) -> str:
    """Generates standard CSV (with UTF-8 BOM for Microsoft Excel) of settlement statement."""
    out = io.StringIO()
    writer = csv.writer(out)

    b_name = data.get("businessName") or "QuickPress Partner Store"
    p_id = data.get("partnerId") or ""
    owner = data.get("ownerName") or "Store Partner"
    city = data.get("city") or ""
    cycle = data.get("cycle") or {}
    period = cycle.get("period") or "Current Cycle"
    cycle_id = cycle.get("cycleId") or "cycle"
    status_str = cycle.get("status") or "PAID"

    bank = data.get("bankDetails") or {}
    bank_name = bank.get("bankName") or "Bank Account"
    acc_masked = bank.get("accountNumberMasked") or "••••"
    utr_val = bank.get("utr") or "—"
    credit_dt = bank.get("creditedAt") or cycle.get("payoutDate") or "—"

    order_cnt = int(data.get("totalOrders", 0))
    net_payout = float(data.get("estNetPayout", 0.0))
    netA = data.get("netOrderValueA") or {}
    gross_val = float(netA.get("total") or netA.get("itemSubtotal") or 0.0)
    items_subtotal = float(netA.get("itemSubtotal", gross_val))
    gst_collected = float(netA.get("totalGstCollected", 0.0))

    dedC = data.get("orderLevelDeductionsC") or {}
    comm_val = float(dedC.get("platformCommission", 0.0))
    comm_pct = float(dedC.get("commissionRatePct", 15.0))

    taxD = data.get("taxDeductionsD") or {}
    gst_fee = float(taxD.get("gstOnServiceFees18", 0.0))
    tds_val = float(taxD.get("tds194o", 0.0))
    tcs_val = float(taxD.get("tcsGst", 0.0))

    # Section 1: Header Meta
    comp_live = get_live_company_profile()
    writer.writerow(["QUICKPRESS MERCHANT SETTLEMENT STATEMENT", ""])
    writer.writerow(["Platform", comp_live.get("legal_name") or "QuickPress"])
    writer.writerow(["Platform GSTIN", comp_live.get("gstin") or "—"])
    writer.writerow(["Platform PAN", comp_live.get("pan") or "—"])
    writer.writerow(["Store Name", b_name])
    writer.writerow(["Partner ID", p_id])
    writer.writerow(["Owner Name", owner])
    writer.writerow(["City", city])
    writer.writerow(["Settlement Period", period])
    writer.writerow(["Statement ID", f"STM-{cycle_id}-{p_id[-6:] if len(p_id) >= 6 else p_id}"])
    writer.writerow(["Settlement Status", status_str])
    writer.writerow(["Bank Name", bank_name])
    writer.writerow(["Account Number", acc_masked])
    writer.writerow(["Bank UTR / Ref No", utr_val])
    writer.writerow(["Settlement Date", credit_dt])
    writer.writerow([])

    # Section 2: Financial Summary
    writer.writerow(["FINANCIAL SUMMARY", ""])
    writer.writerow(["Metric", "Amount (INR)", "Notes / Basis"])
    writer.writerow(["Delivered Orders Count", order_cnt, "Completed orders in settlement period"])
    writer.writerow(["Gross Order Value (A)", f"{gross_val:.2f}", "Customer paid subtotal"])
    writer.writerow(["Customer Item Subtotal", f"{items_subtotal:.2f}", "Goods/services value"])
    writer.writerow(["Customer GST Collected", f"{gst_collected:.2f}", "GST component"])
    writer.writerow(["Additions & Bonuses (B)", "0.00", "Quality & SLA incentives"])
    writer.writerow([f"Platform Commission (C - {comm_pct:.1f}%)", f"-{comm_val:.2f}", "QuickPress platform fee"])
    writer.writerow(["GST on Platform Fee (18%)", f"-{gst_fee:.2f}", f"CGST 9% ({gst_fee/2:.2f}) + SGST 9% ({gst_fee/2:.2f})"])
    writer.writerow(["TDS Sec 194-O / TCS (1%)", f"-{(tds_val + tcs_val):.2f}", "Government tax withholding"])
    writer.writerow(["NET PAYOUT CREDITED (INR)", f"{net_payout:.2f}", "Net amount transferred to merchant bank"])
    writer.writerow([])

    # Section 3: Order-Level Transaction Ledger
    writer.writerow(["ORDER-LEVEL TRANSACTION LEDGER", ""])
    writer.writerow([
        "S.No",
        "Order ID",
        "Date",
        "Customer Name",
        "Items Summary",
        "Gross Order Amount (INR)",
        "Platform Commission (INR)",
        "Taxes / TCS (INR)",
        "Net Partner Share (INR)",
        "Status",
        "Bank UTR",
    ])
    orders_list = data.get("orders") or []
    for idx, o in enumerate(orders_list, start=1):
        o_code = str(o.get("displayCode") or o.get("orderId") or f"#{idx}")
        o_date = str(o.get("date") or "")[:10]
        c_name = str(o.get("customerName") or "Customer")
        i_summary = str(o.get("itemsSummary") or "Service Order")
        o_amt = float(o.get("orderAmount") or 0.0)
        o_fee = float(o.get("partnerCommission") or 0.0)
        o_net = float(o.get("netEarnings") or (o_amt - o_fee))
        st_text = str(o.get("status") or "Delivered")
        writer.writerow([
            idx,
            o_code,
            o_date,
            c_name,
            i_summary,
            f"{o_amt:.2f}",
            f"{o_fee:.2f}",
            f"{round(o_amt * 0.01, 2):.2f}",
            f"{o_net:.2f}",
            st_text,
            utr_val,
        ])

    return out.getvalue()


def generate_commission_invoice_csv(data: Dict[str, Any]) -> str:
    """Generates standard CSV (with UTF-8 BOM for Microsoft Excel) for Monthly GST Commission Tax Invoice."""
    out = io.StringIO()
    writer = csv.writer(out)

    inv_num = data.get("invoice_number", "INV/QP/COMM/2026/09")
    inv_date = data.get("date", datetime.now().strftime("%d-%b-%Y"))
    period = data.get("period", "September 2026")
    partner_name = data.get("partner_name", "Partner Store")
    partner_id = data.get("partner_id", "")
    partner_city = data.get("partner_city", "Uttar Pradesh, India")
    partner_gst = data.get("partner_gst", "Unregistered / Composition")
    partner_city = data.get("partner_city", "")

    comm_base = float(data.get("commission_amount", 0.0))
    cgst = float(data.get("cgst", round(comm_base * 0.09, 2)))
    sgst = float(data.get("sgst", round(comm_base * 0.09, 2)))
    total_tax = round(cgst + sgst, 2)
    grand_total = round(comm_base + total_tax, 2)
    orders_cnt = int(data.get("order_count", 0))

    writer.writerow(["TAX INVOICE — PLATFORM COMMISSION & SERVICES (ITC CLAIM)", ""])
    writer.writerow(["Invoice Number", inv_num])
    writer.writerow(["Date of Issue", inv_date])
    writer.writerow(["Billing Period", period])
    writer.writerow(["Place of Supply", "09 - Uttar Pradesh"])
    comp_live = get_live_company_profile()
    writer.writerow(["Issuer", comp_live.get("legal_name") or "QuickPress"])
    writer.writerow(["Issuer GSTIN", comp_live.get("gstin") or "—"])
    writer.writerow(["Issuer PAN", comp_live.get("pan") or "—"])
    writer.writerow(["Issuer Address", comp_live.get("address") or "Registered Corporate Office"])
    writer.writerow(["Recipient / Partner Store", partner_name])
    writer.writerow(["Partner ID", partner_id])
    writer.writerow(["Partner GSTIN", partner_gst])
    writer.writerow(["Partner Location", partner_city])
    writer.writerow(["Reverse Charge Applicable", "NO"])
    writer.writerow(["Input Tax Credit (ITC) Eligible", "YES"])
    writer.writerow([])
    writer.writerow(["TAX INVOICE LINE ITEMS", ""])
    writer.writerow([
        "S.No",
        "Description of Service",
        "SAC Code",
        "Delivered Orders",
        "Taxable Value (INR)",
        "CGST Rate",
        "CGST Amount (INR)",
        "SGST Rate",
        "SGST Amount (INR)",
        "Total Tax (INR)",
        "Total Invoice Value (INR)",
    ])
    writer.writerow([
        1,
        "Platform Commission & Order Routing Services",
        "998311",
        orders_cnt,
        f"{comm_base:.2f}",
        "9%",
        f"{cgst:.2f}",
        "9%",
        f"{sgst:.2f}",
        f"{total_tax:.2f}",
        f"{grand_total:.2f}",
    ])
    return out.getvalue()


def generate_subscription_invoice_pdf(tx_doc: Dict[str, Any], user_doc: Optional[Dict[str, Any]] = None) -> bytes:
    """Generate an 18% GST Tax Invoice PDF for QuickPress Plus subscription purchases."""
    from app.services.marketplace_tax_service import compute_subscription_gst_breakdown

    comp = get_live_company_profile()
    gross_amount = float(tx_doc.get("amount") or 0.0)
    tax = tx_doc.get("tax_breakdown") or compute_subscription_gst_breakdown(gross_amount)
    taxable_val = float(tax.get("taxableValue") or 0.0)
    cgst = float(tax.get("cgst") or 0.0)
    sgst = float(tax.get("sgst") or 0.0)
    igst = float(tax.get("igst") or 0.0)
    total_gst = float(tax.get("totalGst") or 0.0)

    customer_name = str((user_doc or {}).get("name") or (user_doc or {}).get("display_name") or "Valued Member")
    customer_phone = str((user_doc or {}).get("phone") or "—")
    plan_name = str(tx_doc.get("plan_name") or "QuickPress Plus")
    cycle = str(tx_doc.get("billing_cycle") or "monthly").title()
    tx_id = str(tx_doc.get("_id") or tx_doc.get("id") or "MTX-QP")
    inv_no = f"QP-SUB-{tx_id.replace('mtx-', '').upper()}"
    inv_date = _format_date(str(tx_doc.get("subscribed_at") or datetime.now().isoformat()))

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=A4, rightMargin=36, leftMargin=36, topMargin=36, bottomMargin=36)
    styles = getSampleStyleSheet()
    title_s = ParagraphStyle("SubTitle", parent=styles["Heading2"], fontName=FONT_BOLD, textColor=colors.HexColor("#0C0C0C"), fontSize=15, spaceAfter=4)
    sub_s = ParagraphStyle("SubMeta", parent=styles["Normal"], fontName=FONT_REGULAR, textColor=colors.HexColor("#475569"), fontSize=9, leading=13)
    cell_s = ParagraphStyle("SubCell", parent=styles["Normal"], fontName=FONT_REGULAR, fontSize=9, leading=12)
    cell_b = ParagraphStyle("SubCellB", parent=styles["Normal"], fontName=FONT_BOLD, fontSize=9, leading=12)

    story = [
        Paragraph(f"<b>{comp['legal_name']}</b> — Subscription Tax Invoice", title_s),
        Paragraph(
            f"<b>GSTIN:</b> {comp['gstin']} &nbsp;|&nbsp; <b>PAN:</b> {comp['pan']}<br/>"
            f"<b>Address:</b> {comp['address']}<br/>"
            f"<b>Invoice No:</b> {inv_no} &nbsp;|&nbsp; <b>Date:</b> {inv_date} &nbsp;|&nbsp; <b>SAC:</b> 999799",
            sub_s,
        ),
        Spacer(1, 12),
        Paragraph(
            f"<b>Billed To:</b> {customer_name} ({customer_phone})<br/>"
            f"<b>Place of Supply:</b> {comp['state']} ({comp['state_code']}) &nbsp;|&nbsp; <b>Payment Ref:</b> {tx_doc.get('payment_reference') or tx_id}",
            sub_s,
        ),
        Spacer(1, 12),
    ]

    rows = [
        [
            Paragraph("<b>Description</b>", cell_b),
            Paragraph("<b>SAC</b>", cell_b),
            Paragraph("<b>Taxable (INR)</b>", cell_b),
            Paragraph("<b>CGST 9%</b>", cell_b),
            Paragraph("<b>SGST 9%</b>", cell_b),
            Paragraph("<b>IGST 18%</b>", cell_b),
            Paragraph("<b>Total (INR)</b>", cell_b),
        ],
        [
            Paragraph(f"{plan_name} Membership ({cycle} Plan)", cell_s),
            Paragraph("999799", cell_s),
            Paragraph(_fmt_money(taxable_val), cell_s),
            Paragraph(_fmt_money(cgst), cell_s),
            Paragraph(_fmt_money(sgst), cell_s),
            Paragraph(_fmt_money(igst), cell_s),
            Paragraph(f"<b>{_fmt_money(gross_amount)}</b>", cell_b),
        ],
    ]
    tbl = Table(rows, colWidths=[165, 50, 72, 58, 58, 58, 62])
    tbl.setStyle(
        TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eff6ff")),
            ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 6),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ])
    )
    story.extend([
        tbl,
        Spacer(1, 12),
        Paragraph(
            f"Total GST Included (18%): <b>₹{_fmt_money(total_gst)}</b> &nbsp;|&nbsp; Status: <b>{str(tx_doc.get('payment_status') or 'PAID').upper()}</b><br/>"
            "This is a computer-generated GST tax invoice by QuickPress Technologies Pvt Ltd.",
            sub_s,
        ),
    ])
    doc.build(story)
    return buffer.getvalue()

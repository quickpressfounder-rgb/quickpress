"""Inbound Leads & Consent Analytics, Pipeline & 360° Engine.

Powers:
- `GET /api/admin/leads` (backwards-compatible list + CRM sync)
- `GET /api/admin/leads/command`
- `GET /api/admin/leads/kpi/{kpi_key}`
- `GET /api/admin/leads/detail/{source_collection}/{lead_id}`

Zero fake seed numbers: aggregates directly from `contact_inquiries`,
`fraud_reports`, `job_applications`, `b2b_partners`, `app_download_leads`,
`website_contact_messages`, `admin_leads`, and `cookie_consents`.
"""

from __future__ import annotations

import asyncio
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Set, Tuple
from urllib.parse import quote

from app.db.client import database
from app.services.finance_v2_overview import (
    FinanceV2Filters,
    date_in_range,
    resolve_date_bounds,
    to_ist_date_str,
)

IST = timezone(timedelta(hours=5, minutes=30))

LEAD_COLLECTION_WHITELIST: Set[str] = {
    "contact_inquiries",
    "fraud_reports",
    "job_applications",
    "b2b_partners",
    "app_download_leads",
    "website_contact_messages",
    "admin_leads",
}

LEAD_CATEGORY_LABELS: Dict[str, str] = {
    "contact_support": "Contact & Support",
    "partner_onboarding": "Partner Onboarding",
    "rider_onboarding": "Captain / Rider",
    "b2b": "B2B Enterprise",
    "careers": "Careers & Jobs",
    "investor": "Investor Relations",
    "consultation": "Expert Consultation",
    "fraud_report": "Fraud Reports",
    "waitlist": "Area Waitlist",
    "app_download": "App Link Requests",
    "direct_lead": "Direct / Call Lead",
}

PENDING_STATUSES: Set[str] = {"new", "new_inquiry", "pending", "received"}
IN_PROGRESS_STATUSES: Set[str] = {
    "in_review",
    "contacted",
    "investigating",
    "trial_scheduled",
    "follow_up",
    "callback_scheduled",
}
SUCCESS_STATUSES: Set[str] = {
    "converted",
    "contract_active",
    "resolved",
    "verified",
    "hired",
    "sent",
    "onboarded",
}
CLOSED_STATUSES: Set[str] = {"closed", "dismissed", "rejected", "spam"}

LEADS_KPI_META: Dict[str, Dict[str, Any]] = {
    "today_leads": {
        "title": "Today's Inbound Leads",
        "formula": "All website, onboarding & manual leads submitted on current IST calendar date",
        "isCount": True,
    },
    "total_leads": {
        "title": "Total Inbound Leads",
        "formula": "All form submissions across Contact, Partner, Rider, B2B, Careers, Fraud & Manual entries",
        "isCount": True,
    },
    "pending_leads": {
        "title": "Pending / New Action Queue",
        "formula": "Leads in New, Pending, Received, or New Inquiry state awaiting first follow-up",
        "isCount": True,
    },
    "in_progress_leads": {
        "title": "In Follow-Up / Active",
        "formula": "Leads currently In Review, Contacted, Investigating, or Trial Scheduled",
        "isCount": True,
    },
    "success_leads": {
        "title": "Success (Converted & Resolved)",
        "formula": "Leads converted to Partners/B2B/Hired or successfully resolved & closed positively",
        "isCount": True,
    },
    "rejected_closed": {
        "title": "Dismissed / Closed Leads",
        "formula": "Leads marked Closed, Dismissed, Rejected, or Spam after verification",
        "isCount": True,
    },
}

_FIELD_LABELS: Dict[str, str] = {
    "fullName": "Full Name",
    "phone": "Phone Number",
    "email": "Email Address",
    "city": "City / PIN",
    "inquiryType": "Inquiry Type",
    "orderId": "Order ID",
    "businessName": "Business Name",
    "contactName": "Contact Person",
    "designation": "Designation",
    "unitsCount": "Units / Rooms",
    "dailyVolume": "Daily Volume",
    "frequency": "Pickup Frequency",
    "sla": "Preferred SLA",
    "billingModel": "Billing Model",
    "creditTerms": "Credit Terms",
    "trialRequested": "Sample Wash Trial",
    "trialDate": "Preferred Trial Date",
    "gstin": "GSTIN",
    "pan": "PAN",
    "address": "Street Address",
    "pincode": "PIN Code",
    "whatsapp": "WhatsApp Number",
    "scamCategory": "Incident Category",
    "suspectInfo": "Suspect / Channel",
    "incidentDate": "Incident Date",
    "reporterName": "Reporter Name",
    "reporterPhone": "Reporter Phone",
    "reporterEmail": "Reporter Email",
    "applicantName": "Candidate Name",
    "applicantPhone": "Candidate Phone",
    "applicantEmail": "Candidate Email",
    "roleTitle": "Applied Role",
    "department": "Department",
    "experience": "Experience",
    "portfolioLink": "Portfolio / LinkedIn",
    "resumeUrl": "Resume / CV Link",
    "sourcePage": "Submitted From",
    "isConsultation": "Callback Requested",
    "consentAccepted": "DPDP Consent",
    "status": "Status",
    "source": "Capture Source",
}

_SKIP_RAW_KEYS: Set[str] = {
    "_id",
    "id",
    "b2bId",
    "details",
    "message",
    "description",
    "applicantNote",
    "specialNotes",
    "evidenceUrl",
    "passwordHash",
    "contract",
    "contactLogs",
    "adminNotes",
    "followUpHistory",
    "assignedTo",
    "assignedToName",
    "nextFollowUpAt",
    "priority",
    "lastContactedAt",
    "whatsappCount",
    "resolvedAt",
    "convertedAt",
    "createdAt",
    "updatedAt",
    "updatedBy",
    "fullName",
    "name",
    "reporterName",
    "applicantName",
    "phone",
    "reporterPhone",
    "applicantPhone",
    "email",
    "reporterEmail",
    "applicantEmail",
    "city",
    "status",
    "sourceCollection",
    "consentAccepted",
    "isConsultation",
    "accountManager",
    "assignedHubId",
    "assignedHubName",
    "currentBalance",
    "totalOrdersCount",
    "totalVolumeKg",
    "category",
    "subCategory",
    "subject",
}


def _safe_str(v: Any) -> str:
    return str(v or "").strip()


def _clean_phone10(raw: Any) -> str:
    digits = "".join(c for c in _safe_str(raw) if c.isdigit())
    return digits[-10:] if len(digits) >= 10 else digits


def classify_contact_inquiry_category(inquiry_type: str) -> str:
    key = _safe_str(inquiry_type).lower()
    if key == "partner":
        return "partner_onboarding"
    if key in {"rider_onboarding", "captain", "rider"}:
        return "rider_onboarding"
    if key == "investor":
        return "investor"
    if key == "consultation":
        return "consultation"
    if key == "waitlist":
        return "waitlist"
    if key in {"b2b", "corporate"}:
        return "b2b"
    if key in {"direct", "direct_lead", "manual", "phone_call", "whatsapp"}:
        return "direct_lead"
    return "contact_support"


def classify_status_bucket(raw_status: Any) -> str:
    st = _safe_str(raw_status).lower() or "new"
    if st in SUCCESS_STATUSES:
        return "success"
    if st in CLOSED_STATUSES:
        return "closed"
    if st in IN_PROGRESS_STATUSES:
        return "in_progress"
    return "pending"


def format_field_label(key: str) -> str:
    if key in _FIELD_LABELS:
        return _FIELD_LABELS[key]
    out: List[str] = []
    for idx, ch in enumerate(key.replace("_", " ")):
        if idx > 0 and ch.isupper() and key[idx - 1].islower():
            out.append(" ")
        out.append(ch)
    return "".join(out).title()


def _extract_structured_details(doc: Dict[str, Any], subject: str, message: str) -> Dict[str, Any]:
    fields: List[Dict[str, Any]] = []
    seen_labels: Set[str] = set()

    def push_field(label: str, val: Any) -> None:
        if val is None:
            return
        if isinstance(val, list):
            s = ", ".join(_safe_str(v) for v in val if _safe_str(v))
        elif isinstance(val, dict):
            return
        elif isinstance(val, bool):
            s = "Yes" if val else "No"
        else:
            s = _safe_str(val)
        if not s:
            return
        norm_l = label.strip().lower()
        if norm_l in seen_labels:
            return
        seen_labels.add(norm_l)
        fields.append({
            "label": label.strip(),
            "value": s,
            "isLink": s.lower().startswith("http://") or s.lower().startswith("https://"),
        })

    details_text = _safe_str(doc.get("details") or subject)
    msg_text = _safe_str(doc.get("message") or message)

    def parse_pipe_pairs(text: str) -> bool:
        if "|" not in text or ":" not in text:
            return False
        parsed_any = False
        for part in text.split("|"):
            chunk = part.strip()
            if not chunk or ":" not in chunk:
                continue
            colon_idx = chunk.index(":")
            if 0 < colon_idx < 42:
                k = chunk[:colon_idx].strip()
                v = chunk[colon_idx + 1:].strip()
                if k and v:
                    push_field(k, v)
                    parsed_any = True
        return parsed_any

    details_structured = parse_pipe_pairs(details_text)
    msg_structured = details_structured if msg_text == details_text else parse_pipe_pairs(msg_text)

    for k, v in doc.items():
        if k in _SKIP_RAW_KEYS:
            continue
        push_field(format_field_label(k), v)

    candidates = [
        _safe_str(doc.get("description")),
        _safe_str(doc.get("applicantNote")),
        _safe_str(doc.get("specialNotes")),
        msg_text if not msg_structured else "",
        details_text if (not details_structured and details_text != msg_text) else "",
    ]
    free_text = next((c for c in candidates if c), "")
    preview = (
        free_text
        or " · ".join(f"{f['label']}: {f['value']}" for f in fields[:3])
        or subject
        or "—"
    )
    return {
        "fields": fields,
        "freeTextMessage": free_text,
        "previewSummary": preview,
    }


def normalize_lead_record(
    doc: Dict[str, Any],
    source_collection: str,
    today_ymd: Optional[str] = None,
) -> Dict[str, Any]:
    """Normalize any collection lead document into unified Eyris CRM schema."""
    if today_ymd is None:
        today_ymd = datetime.now(IST).strftime("%Y-%m-%d")

    lead_id = _safe_str(doc.get("id") or doc.get("_id"))
    created_at = _safe_str(doc.get("createdAt"))
    updated_at = _safe_str(doc.get("updatedAt") or created_at)
    ist_date = to_ist_date_str(created_at) if created_at else ""

    base: Dict[str, Any]
    if source_collection == "contact_inquiries":
        inq_type = _safe_str(doc.get("inquiryType") or "customer")
        category = classify_contact_inquiry_category(inq_type)
        base = {
            "category": category,
            "categoryLabel": LEAD_CATEGORY_LABELS.get(category, "Contact & Support"),
            "subCategory": inq_type,
            "fullName": _safe_str(doc.get("fullName") or "Website Visitor"),
            "phone": _safe_str(doc.get("phone")),
            "email": _safe_str(doc.get("email")),
            "city": _safe_str(doc.get("city")),
            "subject": _safe_str(doc.get("details") or doc.get("orderId") or inq_type.replace("_", " ").title()),
            "message": _safe_str(doc.get("message") or doc.get("details")),
            "isConsultation": bool(doc.get("isConsultation")),
            "consentAccepted": doc.get("consentAccepted", True),
            "status": _safe_str(doc.get("status") or "new").lower(),
            "adminNotes": _safe_str(doc.get("adminNotes")),
        }
    elif source_collection == "fraud_reports":
        base = {
            "category": "fraud_report",
            "categoryLabel": LEAD_CATEGORY_LABELS["fraud_report"],
            "subCategory": _safe_str(doc.get("scamCategory") or "other"),
            "fullName": _safe_str(doc.get("reporterName") or "Anonymous Reporter"),
            "phone": _safe_str(doc.get("reporterPhone")),
            "email": _safe_str(doc.get("reporterEmail")),
            "city": _safe_str(doc.get("city") or doc.get("incidentDate")),
            "subject": f"Suspect: {doc.get('suspectInfo') or doc.get('scamCategory') or 'Report'}",
            "message": _safe_str(doc.get("description")),
            "isConsultation": bool(doc.get("isConsultation")),
            "consentAccepted": doc.get("consentAccepted", True),
            "status": _safe_str(doc.get("status") or "pending").lower(),
            "adminNotes": _safe_str(doc.get("adminNotes")),
        }
    elif source_collection == "job_applications":
        base = {
            "category": "careers",
            "categoryLabel": LEAD_CATEGORY_LABELS["careers"],
            "subCategory": _safe_str(doc.get("department") or doc.get("roleTitle") or "Careers"),
            "fullName": _safe_str(doc.get("applicantName") or "Candidate"),
            "phone": _safe_str(doc.get("applicantPhone")),
            "email": _safe_str(doc.get("applicantEmail")),
            "city": _safe_str(doc.get("city") or doc.get("location") or doc.get("experience")),
            "subject": _safe_str(doc.get("roleTitle") or "Job Application"),
            "message": _safe_str(doc.get("applicantNote") or doc.get("resumeUrl")),
            "isConsultation": bool(doc.get("isConsultation")),
            "consentAccepted": doc.get("consentAccepted", True),
            "status": _safe_str(doc.get("status") or "received").lower(),
            "adminNotes": _safe_str(doc.get("adminNotes")),
        }
    elif source_collection == "b2b_partners":
        contact_name = _safe_str(doc.get("contactName"))
        business_name = _safe_str(doc.get("businessName") or "Commercial Inquiry")
        display_name = f"{business_name} ({contact_name})" if contact_name else business_name
        base = {
            "category": "b2b",
            "categoryLabel": LEAD_CATEGORY_LABELS["b2b"],
            "subCategory": _safe_str(doc.get("category") or "Enterprise"),
            "fullName": display_name,
            "phone": _safe_str(doc.get("phone") or doc.get("whatsapp")),
            "email": _safe_str(doc.get("email")),
            "city": f"{_safe_str(doc.get('city'))} {_safe_str(doc.get('pincode'))}".strip(),
            "subject": f"{doc.get('dailyVolume') or 'Bulk'} • {doc.get('frequency') or 'Scheduled'}",
            "message": _safe_str(doc.get("specialNotes") or doc.get("address")),
            "isConsultation": bool(doc.get("isConsultation") or doc.get("trialRequested")),
            "consentAccepted": doc.get("consentAccepted", True),
            "status": _safe_str(doc.get("status") or "new_inquiry").lower(),
            "adminNotes": _safe_str(doc.get("adminNotes") or doc.get("notes")),
        }
        lead_id = lead_id or _safe_str(doc.get("b2bId"))
    elif source_collection == "app_download_leads":
        apps = doc.get("apps") or []
        apps_text = ", ".join(str(a) for a in apps) if isinstance(apps, list) else str(apps)
        base = {
            "category": "app_download",
            "categoryLabel": LEAD_CATEGORY_LABELS["app_download"],
            "subCategory": _safe_str(doc.get("source") or "website"),
            "fullName": _safe_str(doc.get("email") or "App Download Request"),
            "phone": _safe_str(doc.get("phone")),
            "email": _safe_str(doc.get("email")),
            "city": _safe_str(doc.get("city")),
            "subject": f"Apps: {apps_text or 'All Apps'}",
            "message": f"Requested download links for: {apps_text or 'customer, partner, rider'}",
            "isConsultation": False,
            "consentAccepted": doc.get("consentAccepted", True),
            "status": _safe_str(doc.get("status") or "sent").lower(),
            "adminNotes": _safe_str(doc.get("adminNotes")),
        }
    elif source_collection == "admin_leads":
        cat = _safe_str(doc.get("category") or "direct_lead")
        if cat not in LEAD_CATEGORY_LABELS:
            cat = "direct_lead"
        base = {
            "category": cat,
            "categoryLabel": LEAD_CATEGORY_LABELS.get(cat, "Direct / Call Lead"),
            "subCategory": _safe_str(doc.get("subCategory") or "Manual Entry"),
            "fullName": _safe_str(doc.get("fullName") or "Inbound Caller"),
            "phone": _safe_str(doc.get("phone")),
            "email": _safe_str(doc.get("email")),
            "city": _safe_str(doc.get("city") or "Kasganj"),
            "subject": _safe_str(doc.get("subject") or "Direct Inbound Lead"),
            "message": _safe_str(doc.get("message")),
            "isConsultation": bool(doc.get("isConsultation")),
            "consentAccepted": doc.get("consentAccepted", True),
            "status": _safe_str(doc.get("status") or "new").lower(),
            "adminNotes": _safe_str(doc.get("adminNotes")),
        }
    else:
        base = {
            "category": "contact_support",
            "categoryLabel": LEAD_CATEGORY_LABELS["contact_support"],
            "subCategory": _safe_str(doc.get("subject") or "Contact Form"),
            "fullName": _safe_str(doc.get("name") or doc.get("fullName") or "Website Contact"),
            "phone": _safe_str(doc.get("phone")),
            "email": _safe_str(doc.get("email")),
            "city": _safe_str(doc.get("city")),
            "subject": _safe_str(doc.get("subject") or "Contact Message"),
            "message": _safe_str(doc.get("message")),
            "isConsultation": bool(doc.get("isConsultation")),
            "consentAccepted": doc.get("consentAccepted", True),
            "status": _safe_str(doc.get("status") or "new").lower(),
            "adminNotes": _safe_str(doc.get("adminNotes")),
        }

    status_bucket = classify_status_bucket(base["status"])
    parsed = _extract_structured_details(doc, base["subject"], base["message"])
    clean10 = _clean_phone10(base["phone"])

    raw_history = doc.get("followUpHistory")
    history: List[Dict[str, Any]] = []
    if isinstance(raw_history, list):
        history = [h for h in raw_history if isinstance(h, dict)]

    # Synthesize initial event if no history exists yet so timeline is never empty
    if not history and created_at:
        history = [{
            "id": f"init-{lead_id or 'lead'}",
            "type": "submitted",
            "toStatus": base["status"],
            "note": base["subject"] or "Lead captured from platform",
            "actor": "Inbound Form" if source_collection != "admin_leads" else _safe_str(doc.get("createdBy") or "Admin"),
            "at": created_at,
        }]

    priority = _safe_str(doc.get("priority") or ("high" if base["isConsultation"] or base["category"] in ("fraud_report", "b2b", "partner_onboarding") else "normal")).lower()

    wa_msg = (
        f"Namaste {base['fullName']}, QuickPress team se sampark kar rahe hain "
        f"aapki {base['categoryLabel']} request ({lead_id}) ke liye."
    )
    wa_link = f"https://wa.me/91{clean10}?text={quote(wa_msg)}" if len(clean10) == 10 else ""

    return {
        "id": lead_id,
        "sourceCollection": source_collection,
        **base,
        "statusBucket": status_bucket,
        "priority": priority,
        "assignedTo": _safe_str(doc.get("assignedTo")),
        "assignedToName": _safe_str(doc.get("assignedToName") or doc.get("assignedTo")),
        "nextFollowUpAt": _safe_str(doc.get("nextFollowUpAt")),
        "lastContactedAt": _safe_str(doc.get("lastContactedAt")),
        "whatsappCount": int(doc.get("whatsappCount") or 0),
        "istDate": ist_date,
        "isToday": bool(ist_date and ist_date == today_ymd),
        "previewSummary": parsed["previewSummary"],
        "structuredFields": parsed["fields"],
        "freeTextMessage": parsed["freeTextMessage"],
        "followUpHistory": history,
        "defaultWhatsappText": wa_msg,
        "whatsappUrl": wa_link,
        "rawData": doc,
        "createdAt": created_at,
        "updatedAt": updated_at,
    }


async def fetch_all_normalized_leads() -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], List[str]]:
    """Fetch all leads across the 7 collections, cookie consents, and admin staff names."""
    (
        contact_docs,
        fraud_docs,
        job_docs,
        b2b_docs,
        app_docs,
        website_docs,
        admin_lead_docs,
        cookie_docs,
        admin_user_docs,
    ) = await asyncio.gather(
        database.find_many("contact_inquiries", {}),
        database.find_many("fraud_reports", {}),
        database.find_many("job_applications", {}),
        database.find_many("b2b_partners", {}),
        database.find_many("app_download_leads", {}),
        database.find_many("website_contact_messages", {}),
        database.find_many("admin_leads", {}),
        database.find_many("cookie_consents", {}),
        database.find_many("admin_users", {}),
    )

    today_ymd = datetime.now(IST).strftime("%Y-%m-%d")
    sources = (
        ("contact_inquiries", contact_docs or []),
        ("fraud_reports", fraud_docs or []),
        ("job_applications", job_docs or []),
        ("b2b_partners", b2b_docs or []),
        ("app_download_leads", app_docs or []),
        ("website_contact_messages", website_docs or []),
        ("admin_leads", admin_lead_docs or []),
    )

    leads: List[Dict[str, Any]] = []
    for coll_name, rows in sources:
        for row in rows:
            leads.append(normalize_lead_record(row, coll_name, today_ymd=today_ymd))

    leads.sort(key=lambda item: _safe_str(item.get("createdAt")), reverse=True)

    staff_names: Set[str] = set()
    for au in admin_user_docs or []:
        n = _safe_str(au.get("name") or au.get("displayName") or au.get("email"))
        if n:
            staff_names.add(n)
    for l in leads:
        if l.get("assignedToName"):
            staff_names.add(l["assignedToName"])

    return leads, list(cookie_docs or []), sorted(staff_names)


def _apply_leads_filters(
    leads: List[Dict[str, Any]],
    *,
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    category: str = "all",
    status_bucket: str = "all",
    status: str = "all",
    city: str = "all",
    assigned_to: str = "all",
    callback_only: bool = False,
    q: str = "",
) -> List[Dict[str, Any]]:
    filters = FinanceV2Filters(timeframe=timeframe or "all", date_from=date_from, date_to=date_to)
    start_ymd, end_ymd = resolve_date_bounds(filters)

    cat_filter = _safe_str(category).lower() or "all"
    bucket_filter = _safe_str(status_bucket).lower() or "all"
    st_filter = _safe_str(status).lower() or "all"
    city_filter = _safe_str(city).lower() or "all"
    owner_filter = _safe_str(assigned_to).lower() or "all"
    search_q = _safe_str(q).lower()

    out: List[Dict[str, Any]] = []
    for lead in leads:
        if (start_ymd or end_ymd) and not date_in_range(lead.get("istDate") or "", start_ymd, end_ymd):
            continue
        if cat_filter != "all" and _safe_str(lead.get("category")).lower() != cat_filter:
            continue
        if bucket_filter != "all":
            if bucket_filter == "today":
                if not lead.get("isToday"):
                    continue
            elif bucket_filter == "callbacks":
                if not lead.get("isConsultation"):
                    continue
            elif _safe_str(lead.get("statusBucket")).lower() != bucket_filter:
                continue
        if st_filter != "all" and _safe_str(lead.get("status")).lower() != st_filter:
            continue
        if city_filter != "all":
            cval = _safe_str(lead.get("city")).lower()
            if city_filter not in cval:
                continue
        if owner_filter != "all":
            aval = _safe_str(lead.get("assignedToName") or lead.get("assignedTo")).lower()
            if owner_filter == "unassigned":
                if aval:
                    continue
            elif owner_filter not in aval:
                continue
        if callback_only and not lead.get("isConsultation"):
            continue
        if search_q:
            haystack = " ".join([
                _safe_str(lead.get("id")),
                _safe_str(lead.get("fullName")),
                _safe_str(lead.get("phone")),
                _safe_str(lead.get("email")),
                _safe_str(lead.get("city")),
                _safe_str(lead.get("subject")),
                _safe_str(lead.get("message")),
                _safe_str(lead.get("categoryLabel")),
                _safe_str(lead.get("subCategory")),
                _safe_str(lead.get("assignedToName")),
                _safe_str(lead.get("adminNotes")),
            ]).lower()
            if search_q not in haystack:
                continue
        out.append(lead)
    return out


async def build_leads_command_dataset(
    *,
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    category: str = "all",
    status_bucket: str = "all",
    status: str = "all",
    city: str = "all",
    assigned_to: str = "all",
    callback_only: bool = False,
    q: str = "",
) -> Dict[str, Any]:
    all_leads, cookie_docs, staff_names = await fetch_all_normalized_leads()

    # Category counts scoped by date/search/city BEFORE category & status_bucket tabs so tabs show accurate totals
    base_scoped = _apply_leads_filters(
        all_leads,
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        city=city,
        assigned_to=assigned_to,
        callback_only=callback_only,
        q=q,
    )
    filtered = _apply_leads_filters(
        base_scoped,
        timeframe="all",  # already date-filtered
        category=category,
        status_bucket=status_bucket,
        status=status,
    )

    today_ymd = datetime.now(IST).strftime("%Y-%m-%d")
    today_leads = [l for l in base_scoped if l.get("isToday")]
    pending_leads = [l for l in filtered if l.get("statusBucket") == "pending"]
    in_progress_leads = [l for l in filtered if l.get("statusBucket") == "in_progress"]
    success_leads = [l for l in filtered if l.get("statusBucket") == "success"]
    closed_leads = [l for l in filtered if l.get("statusBucket") == "closed"]
    callback_leads = [l for l in filtered if l.get("isConsultation")]

    total_count = len(filtered)
    success_count = len(success_leads)
    conversion_rate = round((success_count / total_count) * 100.0, 1) if total_count > 0 else 0.0

    # Category distribution across scoped leads
    cat_counts: Dict[str, int] = {k: 0 for k in LEAD_CATEGORY_LABELS}
    for l in base_scoped:
        c = _safe_str(l.get("category") or "contact_support")
        cat_counts[c] = cat_counts.get(c, 0) + 1

    # Charts: Daily Trend, Category Distribution, Status Funnel, City Distribution
    day_map: Dict[str, Dict[str, Any]] = {}
    city_map: Dict[str, int] = defaultdict(int)
    for l in filtered:
        d = _safe_str(l.get("istDate")) or today_ymd
        entry = day_map.setdefault(
            d,
            {"date": d, "total": 0, "pending": 0, "inProgress": 0, "success": 0, "closed": 0},
        )
        entry["total"] += 1
        bk = l.get("statusBucket")
        if bk == "pending":
            entry["pending"] += 1
        elif bk == "in_progress":
            entry["inProgress"] += 1
        elif bk == "success":
            entry["success"] += 1
        else:
            entry["closed"] += 1

        c_label = (_safe_str(l.get("city")).split(",")[0].strip() or "General / Online")
        city_map[c_label] += 1

    daily_trend = [day_map[k] for k in sorted(day_map.keys())]

    category_dist = [
        {"label": LEAD_CATEGORY_LABELS.get(k, k), "category": k, "value": v}
        for k, v in cat_counts.items()
        if v > 0
    ]
    category_dist.sort(key=lambda x: x["value"], reverse=True)

    status_dist = [
        {"label": "Pending / New", "value": len(pending_leads)},
        {"label": "In Follow-Up", "value": len(in_progress_leads)},
        {"label": "Success / Converted", "value": success_count},
        {"label": "Dismissed / Closed", "value": len(closed_leads)},
    ]

    cities_facet = sorted(
        {
            _safe_str(l.get("city")).split(",")[0].strip()
            for l in all_leads
            if _safe_str(l.get("city"))
        }
    )

    cookie_total = len(cookie_docs)
    analytics_granted = sum(1 for c in cookie_docs if c.get("analytics") is True)

    return {
        "ok": True,
        "todayIst": today_ymd,
        "filtersApplied": {
            "timeframe": timeframe,
            "dateFrom": date_from or "",
            "dateTo": date_to or "",
            "category": category,
            "statusBucket": status_bucket,
            "status": status,
            "city": city,
            "assignedTo": assigned_to,
            "callbackOnly": callback_only,
            "q": q,
        },
        "summary": {
            "totalLeads": total_count,
            "allTimeTotal": len(all_leads),
            "todayLeadsCount": len(today_leads),
            "todayCallbacksCount": sum(1 for l in today_leads if l.get("isConsultation")),
            "todaySuccessCount": sum(1 for l in today_leads if l.get("statusBucket") == "success"),
            "pendingCount": len(pending_leads),
            "inProgressCount": len(in_progress_leads),
            "successCount": success_count,
            "closedCount": len(closed_leads),
            "callbackCount": len(callback_leads),
            "supplyB2bCount": (
                cat_counts.get("partner_onboarding", 0)
                + cat_counts.get("rider_onboarding", 0)
                + cat_counts.get("b2b", 0)
            ),
            "conversionRate": conversion_rate,
            "cookieConsentsTotal": cookie_total,
            "cookieOptInRate": round((analytics_granted / cookie_total) * 100.0, 1) if cookie_total > 0 else 0.0,
        },
        "categoryCounts": cat_counts,
        "categories": [
            {"id": k, "label": v, "count": cat_counts.get(k, 0)}
            for k, v in LEAD_CATEGORY_LABELS.items()
        ],
        "charts": {
            "dailyTrend": daily_trend,
            "categoryDistribution": category_dist,
            "statusBreakdown": status_dist,
            "cityDistribution": [
                {"label": k, "value": v}
                for k, v in sorted(city_map.items(), key=lambda kv: kv[1], reverse=True)[:10]
            ],
        },
        "items": filtered,
        "facets": {
            "cities": cities_facet,
            "staff": staff_names,
            "statuses": sorted(
                list(PENDING_STATUSES | IN_PROGRESS_STATUSES | SUCCESS_STATUSES | CLOSED_STATUSES)
            ),
        },
    }


async def get_leads_kpi_drilldown(
    kpi_key: str,
    *,
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    category: str = "all",
    status_bucket: str = "all",
    status: str = "all",
    city: str = "all",
    assigned_to: str = "all",
    callback_only: bool = False,
    q: str = "",
    limit: int = 300,
) -> Dict[str, Any]:
    meta = LEADS_KPI_META.get(kpi_key)
    if not meta:
        raise ValueError(f"Unsupported leads KPI: {kpi_key}")

    cmd = await build_leads_command_dataset(
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        category=category,
        status_bucket=status_bucket,
        status=status,
        city=city,
        assigned_to=assigned_to,
        callback_only=callback_only,
        q=q,
    )
    all_items: List[Dict[str, Any]] = cmd["items"]
    sm = cmd["summary"]

    if kpi_key == "today_leads":
        rows = [l for l in all_items if l.get("isToday")]
        headline = len(rows)
        headline_label = f"Today ({cmd['todayIst']})"
        sub_stats = [
            {"label": "Pending Today", "value": sum(1 for l in rows if l.get("statusBucket") == "pending")},
            {"label": "In Follow-Up Today", "value": sum(1 for l in rows if l.get("statusBucket") == "in_progress")},
            {"label": "Success Today", "value": sum(1 for l in rows if l.get("statusBucket") == "success")},
            {"label": "Callbacks Today", "value": sum(1 for l in rows if l.get("isConsultation"))},
        ]
    elif kpi_key == "pending_leads":
        rows = [l for l in all_items if l.get("statusBucket") == "pending"]
        headline = len(rows)
        headline_label = "Awaiting First Action"
        sub_stats = [
            {"label": "Today's Pending", "value": sum(1 for l in rows if l.get("isToday"))},
            {"label": "Callback Requested", "value": sum(1 for l in rows if l.get("isConsultation"))},
            {"label": "High Priority", "value": sum(1 for l in rows if l.get("priority") in ("high", "urgent"))},
            {"label": "Partner / B2B / Rider", "value": sum(1 for l in rows if l.get("category") in ("partner_onboarding", "b2b", "rider_onboarding"))},
        ]
    elif kpi_key == "in_progress_leads":
        rows = [l for l in all_items if l.get("statusBucket") == "in_progress"]
        headline = len(rows)
        headline_label = "Active Follow-Ups"
        sub_stats = [
            {"label": "Contacted", "value": sum(1 for l in rows if l.get("status") == "contacted")},
            {"label": "In Review", "value": sum(1 for l in rows if l.get("status") == "in_review")},
            {"label": "Trial Scheduled", "value": sum(1 for l in rows if l.get("status") == "trial_scheduled")},
            {"label": "Assigned Owner", "value": sum(1 for l in rows if l.get("assignedToName"))},
        ]
    elif kpi_key == "success_leads":
        rows = [l for l in all_items if l.get("statusBucket") == "success"]
        headline = len(rows)
        headline_label = f"{sm['conversionRate']}% Conversion Rate"
        sub_stats = [
            {"label": "Converted / Active", "value": sum(1 for l in rows if l.get("status") in ("converted", "contract_active", "onboarded", "hired"))},
            {"label": "Resolved / Sent", "value": sum(1 for l in rows if l.get("status") in ("resolved", "verified", "sent"))},
            {"label": "Today's Wins", "value": sum(1 for l in rows if l.get("isToday"))},
            {"label": "Conversion %", "value": f"{sm['conversionRate']}%"},
        ]
    elif kpi_key == "rejected_closed":
        rows = [l for l in all_items if l.get("statusBucket") == "closed"]
        headline = len(rows)
        headline_label = "Closed & Dismissed"
        sub_stats = [
            {"label": "Closed", "value": sum(1 for l in rows if l.get("status") == "closed")},
            {"label": "Dismissed / Spam", "value": sum(1 for l in rows if l.get("status") in ("dismissed", "spam"))},
            {"label": "Rejected", "value": sum(1 for l in rows if l.get("status") == "rejected")},
            {"label": "Share of Total", "value": f"{round((len(rows) / len(all_items)) * 100.0, 1) if all_items else 0}%"},
        ]
    else:
        rows = all_items
        headline = len(rows)
        headline_label = "All Filtered Leads"
        sub_stats = [
            {"label": "Today", "value": sm["todayLeadsCount"]},
            {"label": "Pending", "value": sm["pendingCount"]},
            {"label": "In Follow-Up", "value": sm["inProgressCount"]},
            {"label": "Success", "value": sm["successCount"]},
        ]

    # Build category summaryGroups + dayBreakdown + cityBreakdown over KPI rows
    cat_grp: Dict[str, int] = defaultdict(int)
    day_grp: Dict[str, int] = defaultdict(int)
    city_grp: Dict[str, int] = defaultdict(int)
    for l in rows:
        cat_grp[_safe_str(l.get("categoryLabel") or "General")] += 1
        d = _safe_str(l.get("istDate")) or cmd["todayIst"]
        day_grp[d] += 1
        c = _safe_str(l.get("city")).split(",")[0].strip() or "General / Online"
        city_grp[c] += 1

    return {
        "ok": True,
        "kpiKey": kpi_key,
        "meta": meta,
        "todayIst": cmd["todayIst"],
        "filtersApplied": cmd["filtersApplied"],
        "headlineValue": headline,
        "headlineLabel": headline_label,
        "isCountHeadline": True,
        "subStats": sub_stats,
        "summaryGroups": [
            {"group": k, "count": v, "amount": float(v)}
            for k, v in sorted(cat_grp.items(), key=lambda kv: kv[1], reverse=True)
        ],
        "dayBreakdown": [
            {"date": d, "count": day_grp[d], "amount": float(day_grp[d])}
            for d in sorted(day_grp.keys())
        ],
        "cityBreakdown": [
            {"group": k, "count": v, "amount": float(v)}
            for k, v in sorted(city_grp.items(), key=lambda kv: kv[1], reverse=True)
        ],
        "rows": rows[: max(1, limit)],
        "facets": cmd["facets"],
    }


async def find_lead_document(source_collection: str, lead_id: str) -> Optional[Dict[str, Any]]:
    if source_collection not in LEAD_COLLECTION_WHITELIST:
        return None
    doc = await database.find_one(source_collection, {"_id": lead_id})
    if not doc:
        doc = await database.find_one(source_collection, {"id": lead_id})
    if not doc and source_collection == "b2b_partners":
        doc = await database.find_one(source_collection, {"b2bId": lead_id})
    return doc


async def get_lead_360_detail(source_collection: str, lead_id: str) -> Optional[Dict[str, Any]]:
    """Fetch complete Lead 360° profile + cross-referenced Customer / Partner / Captain matches."""
    doc = await find_lead_document(source_collection, lead_id)
    if not doc:
        return None

    normalized = normalize_lead_record(doc, source_collection)
    clean10 = _clean_phone10(normalized.get("phone"))
    email = _safe_str(normalized.get("email")).lower()

    matched_accounts: List[Dict[str, Any]] = []
    clauses: List[Dict[str, Any]] = []
    if len(clean10) == 10:
        clauses.extend([
            {"phone": clean10},
            {"phone": f"+91{clean10}"},
            {"phoneNumber": clean10},
            {"phoneNumber": f"+91{clean10}"},
        ])
    if email:
        clauses.append({"email": email})

    if clauses:
        users_hits, partner_hits, rider_hits = await asyncio.gather(
            database.find_many("users", {"$or": clauses}),
            database.find_many("partner_profiles", {"$or": clauses}),
            database.find_many("rider_profiles", {"$or": clauses}),
        )
        for p in partner_hits or []:
            pid = _safe_str(p.get("partnerCode") or p.get("_id"))
            matched_accounts.append({
                "entityType": "partner",
                "id": pid,
                "name": _safe_str(p.get("businessName") or p.get("ownerName") or "Partner Store"),
                "status": _safe_str(p.get("status") or "active"),
                "route": f"/partners/{pid}",
            })
        for r in rider_hits or []:
            rid = _safe_str(r.get("riderCode") or r.get("_id"))
            matched_accounts.append({
                "entityType": "rider",
                "id": rid,
                "name": _safe_str(r.get("fullName") or "Delivery Captain"),
                "status": _safe_str(r.get("status") or "active"),
                "route": f"/riders/{rid}",
            })
        for u in users_hits or []:
            uid = _safe_str(u.get("_id") or u.get("id"))
            role = _safe_str(u.get("role") or "customer").lower()
            if role == "customer":
                matched_accounts.append({
                    "entityType": "customer",
                    "id": uid,
                    "name": _safe_str(u.get("name") or u.get("fullName") or "Customer"),
                    "status": _safe_str(u.get("status") or "active"),
                    "route": f"/crm/customer/{uid}",
                })

    return {
        "ok": True,
        "lead": normalized,
        "matchedAccounts": matched_accounts,
    }

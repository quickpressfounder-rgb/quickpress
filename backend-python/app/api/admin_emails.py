"""Admin Email Surveillance & Manual Communication Router.

Endpoints:
- GET  /api/admin/emails              List & filter dispatched email logs
- GET  /api/admin/emails/stats        Aggregated metrics for email hub
- GET  /api/admin/emails/{email_id}   Full email details & rendered HTML preview
- POST /api/admin/emails/send         Compose & dispatch custom admin email
- POST /api/admin/emails/{id}/reply   Direct reply to an email thread
- POST /api/admin/emails/{id}/resend  1-click resend of an existing email
- POST /api/admin/emails/trigger-test Test-dispatch any automated email template
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status

from app.config import get_settings
from app.core.deps import require_roles
from app.models.user import Role, User
from app.db.client import database
from app.db.email_repositories import email_repository
from app.core import email_service
from app.core.email_rate_limiter import email_rate_limiter, get_client_ip
from app.services.messaging_audience_service import (
    build_emails_command_dataset,
    extract_admin_actor,
    list_messaging_activity_logs,
    record_messaging_activity_log,
    resolve_messaging_recipients,
)

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/admin/emails",
    tags=["admin-emails"],
    dependencies=[Depends(require_roles(Role.admin))],
)


class SendCustomEmailPayload(BaseModel):
    to: str = Field(..., description="Recipient email address")
    recipient_name: Optional[str] = Field(None, description="Recipient friendly name")
    cc: Optional[str] = Field(None, description="Comma-separated CC email addresses")
    subject: str = Field(..., description="Email subject line")
    message: str = Field(..., description="HTML or plaintext message content")
    audience: str = Field("customer", description="customer | partner | rider | admin")
    category: str = Field("manual", description="order | finance | onboarding | security | alert | manual")
    emailType: Optional[str] = Field(None, description="offer | promotion | announcement | notice | alert | agreement | manual")
    couponCode: Optional[str] = None
    ctaText: Optional[str] = None
    ctaUrl: Optional[str] = None
    city: Optional[str] = None
    pincode: Optional[str] = None


class BulkDirectEmailPayload(BaseModel):
    audience: str = Field("all", description="customer | partner | rider | all")
    audiences: Optional[List[str]] = None
    recipientIds: Optional[List[str]] = None
    explicitEmails: Optional[List[str]] = None
    city: str = "all"
    pincode: str = "all"
    area: str = "all"
    customerType: str = "all"
    partnerType: str = "all"
    riderType: str = "all"
    emailType: str = "notice"  # offer | promotion | announcement | notice | alert | agreement
    category: str = "manual"
    subject: str
    message: str
    couponCode: Optional[str] = None
    ctaText: Optional[str] = None
    ctaUrl: Optional[str] = None
    cc: Optional[str] = None


class ReplyEmailPayload(BaseModel):
    message: str = Field(..., description="Reply message body")
    subject: Optional[str] = Field(None, description="Optional override subject line")
    cc: Optional[str] = Field(None, description="Comma-separated CC email addresses")


@router.get("/command")
async def get_emails_command(
    timeframe: str = Query("all"),
    date_from: str = Query(""),
    date_to: str = Query(""),
    audience: str = Query("all"),
    category: str = Query("all"),
    status_filter: str = Query("all", alias="status"),
    q: str = Query(""),
) -> Dict[str, Any]:
    """Unified Eyris Email Hub Command dataset: KPIs, logs, campaigns & sender activity log."""
    return await build_emails_command_dataset(
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        audience=audience,
        category=category,
        status_filter=status_filter,
        q=q,
    )


@router.get("/recipients/search")
async def search_email_recipients(
    audience: str = Query("all"),
    city: str = Query("all"),
    pincode: str = Query("all"),
    area: str = Query("all"),
    customer_type: str = Query("all"),
    partner_type: str = Query("all"),
    rider_type: str = Query("all"),
    q: str = Query(""),
    limit: int = Query(150, ge=1, le=500),
) -> Dict[str, Any]:
    """Search Customers, Partners & Riders with verified emails across areas & cohorts."""
    rows, meta = await resolve_messaging_recipients(
        audience=audience,
        city=city,
        pincode=pincode,
        area=area,
        customer_type=customer_type,
        partner_type=partner_type,
        rider_type=rider_type,
        search=q,
        require_email=True,
        limit=limit,
    )
    return {"items": rows, **meta}


@router.get("/activity-log")
async def list_email_activity_logs(
    audience: str = Query("all"),
    category: str = Query("all"),
    timeframe: str = Query("all"),
    date_from: str = Query(""),
    date_to: str = Query(""),
    q: str = Query(""),
    limit: int = Query(200, ge=1, le=500),
) -> Dict[str, Any]:
    items = await list_messaging_activity_logs(
        channel_group="email",
        audience=audience,
        category=category,
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        q=q,
        limit=limit,
    )
    return {"items": items, "count": len(items)}


@router.get("")
async def list_emails(
    request: Request,
    audience: Optional[str] = Query(None, description="Audience filter (customer/partner/rider/admin)"),
    category: Optional[str] = Query(None, description="Category filter (order/finance/onboarding/etc)"),
    status_filter: Optional[str] = Query(None, alias="status", description="Status filter (sent/failed)"),
    search: Optional[str] = Query(None, description="Keyword search in email/subject/name"),
    limit: int = Query(50, ge=1, le=200),
    skip: int = Query(0, ge=0),
) -> Dict[str, Any]:
    """Retrieve paginated and filtered historical email audit logs with rate limiting."""
    client_ip = get_client_ip(request)
    await email_rate_limiter.enforce(
        key=f"ip:{client_ip}:list_emails",
        action="Email Audit Search",
        max_requests=60,
        window_seconds=60,
    )
    items = await email_repository.find_emails(
        audience=audience,
        category=category,
        status=status_filter,
        search=search,
        limit=limit,
        skip=skip,
    )
    return {"items": items, "count": len(items)}


@router.delete("")
async def clear_all_emails(request: Request) -> Dict[str, Any]:
    """Delete all email records from the surveillance audit logs."""
    client_ip = get_client_ip(request)
    await email_rate_limiter.enforce(
        key=f"ip:{client_ip}:clear_all_emails",
        action="Bulk Clear Audit Logs",
        max_requests=2,
        window_seconds=300,
    )
    count = await email_repository.clear_all()
    return {"ok": True, "deletedCount": count}


@router.delete("/{email_id}")
async def delete_email_log(email_id: str, request: Request) -> Dict[str, Any]:
    """Delete a single email record from the surveillance audit logs."""
    client_ip = get_client_ip(request)
    await email_rate_limiter.enforce(
        key=f"ip:{client_ip}:delete_email",
        action="Delete Email Log",
        max_requests=30,
        window_seconds=60,
    )
    deleted = await email_repository.delete_email(email_id)
    return {"ok": deleted, "emailId": email_id}


@router.get("/stats")
async def get_email_stats() -> Dict[str, Any]:
    """Return high-level volume, success rate, category breakdowns, and active rate limits."""
    stats = await email_repository.get_email_stats()
    stats["rateLimits"] = await email_rate_limiter.get_active_rate_limits()
    return stats


@router.post("/send")
async def send_custom_email(
    payload: SendCustomEmailPayload,
    request: Request,
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Dispatch custom admin email, notice, alert, or offer to any user with sender audit."""
    client_ip = get_client_ip(request)
    await email_rate_limiter.enforce(
        key=f"ip:{client_ip}:send_email",
        action="Admin Custom Email Dispatch",
        max_requests=25,
        window_seconds=60,
    )
    actor = extract_admin_actor(user)
    resolved_type = payload.emailType or payload.category or "manual"
    result = await email_service.send_custom_admin_email(
        to_email=payload.to,
        subject=payload.subject,
        html_or_text_message=payload.message,
        recipient_name=payload.recipient_name,
        audience=payload.audience,
        category=payload.category,
        cc=payload.cc,
        sent_by=actor["name"],
        sent_by_email=actor["email"],
        sent_by_role=actor["role"],
        email_type=resolved_type,
        coupon_code=payload.couponCode,
        cta_text=payload.ctaText,
        cta_url=payload.ctaUrl,
        city=payload.city,
        pincode=payload.pincode,
    )
    await record_messaging_activity_log(
        actor=actor,
        channel_group="email",
        action_type="single",
        category=resolved_type,
        audiences=[payload.audience],
        title=payload.subject,
        message_preview=payload.message,
        city=payload.city or "all",
        pincode=payload.pincode or "all",
        recipient_count=1,
        delivered_count=1 if result.get("ok") else 0,
        failed_count=0 if result.get("ok") else 1,
        recipient_samples=[payload.to],
        metadata={"emailId": result.get("emailId")},
    )
    return result


@router.post("/bulk-send")
async def bulk_send_admin_emails(
    payload: BulkDirectEmailPayload,
    request: Request,
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Send direct batch of Notices, Alerts, Offers, or Agreements to selected or filtered recipients."""
    client_ip = get_client_ip(request)
    await email_rate_limiter.enforce(
        key=f"ip:{client_ip}:bulk_send_email",
        action="Admin Bulk Email Dispatch",
        max_requests=10,
        window_seconds=300,
    )
    actor = extract_admin_actor(user)

    targets: List[Dict[str, Any]] = []
    if payload.explicitEmails:
        for raw_em in payload.explicitEmails:
            clean_em = str(raw_em or "").strip().lower()
            if "@" in clean_em:
                targets.append({
                    "email": clean_em,
                    "name": clean_em.split("@")[0].capitalize(),
                    "role": payload.audience if payload.audience in ("customer", "partner", "rider") else "customer",
                    "city": payload.city if payload.city != "all" else "",
                    "pincode": payload.pincode if payload.pincode != "all" else "",
                })
    else:
        targets, _ = await resolve_messaging_recipients(
            audience=payload.audience,
            audiences=payload.audiences,
            recipient_ids=payload.recipientIds,
            city=payload.city,
            pincode=payload.pincode,
            area=payload.area,
            customer_type=payload.customerType,
            partner_type=payload.partnerType,
            rider_type=payload.riderType,
            require_email=True,
            limit=500,
        )

    sent = 0
    failed = 0
    cat_map = {"notice": "alert", "alert": "alert", "agreement": "onboarding"}
    resolved_cat = cat_map.get(payload.emailType.lower(), payload.category or "manual")

    for rec in targets[:25]:
        res = await email_service.send_custom_admin_email(
            to_email=str(rec["email"]),
            subject=payload.subject,
            html_or_text_message=payload.message,
            recipient_name=str(rec.get("name") or ""),
            audience=str(rec.get("role") or "customer"),
            category=resolved_cat,
            cc=payload.cc,
            sent_by=actor["name"],
            sent_by_email=actor["email"],
            sent_by_role=actor["role"],
            email_type=payload.emailType,
            coupon_code=payload.couponCode,
            cta_text=payload.ctaText,
            cta_url=payload.ctaUrl,
            city=str(rec.get("city") or payload.city or ""),
            pincode=str(rec.get("pincode") or payload.pincode or ""),
            segment=payload.customerType,
        )
        if res.get("ok"):
            sent += 1
        else:
            failed += 1

    active_roles = sorted({str(t.get("role") or "customer") for t in targets}) or [payload.audience]
    await record_messaging_activity_log(
        actor=actor,
        channel_group="email",
        action_type="individual_multi" if payload.recipientIds else "bulk_send",
        category=payload.emailType or "notice",
        audiences=active_roles,
        title=payload.subject,
        message_preview=payload.message,
        city=payload.city,
        pincode=payload.pincode,
        area=payload.area,
        customer_type=payload.customerType,
        partner_type=payload.partnerType,
        rider_type=payload.riderType,
        recipient_count=len(targets[:25]),
        delivered_count=sent,
        failed_count=failed,
        recipient_samples=[str(t["email"]) for t in targets[:6]],
    )
    return {
        "ok": True,
        "total": len(targets[:25]),
        "matchedTotal": len(targets),
        "sent": sent,
        "failed": failed,
        "sentByName": actor["name"],
    }


@router.post("/{email_id}/reply")
async def reply_to_email(
    email_id: str,
    payload: ReplyEmailPayload,
    request: Request,
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Reply directly to an existing email conversation thread."""
    client_ip = get_client_ip(request)
    await email_rate_limiter.enforce(
        key=f"ip:{client_ip}:reply_email",
        action="Admin Direct Reply",
        max_requests=15,
        window_seconds=60,
    )
    original = await email_repository.get_by_id(email_id)
    if not original:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Original email #{email_id} not found",
        )

    actor = extract_admin_actor(user)
    to_addr = original.get("recipient")
    orig_sub = original.get("subject", "QuickPress Update")
    reply_subject = payload.subject or (orig_sub if orig_sub.startswith("Re:") else f"Re: {orig_sub}")

    result = await email_service.send_custom_admin_email(
        to_email=to_addr,
        subject=reply_subject,
        html_or_text_message=payload.message,
        recipient_name=original.get("recipientName"),
        audience=original.get("audience", "customer"),
        category=original.get("category", "manual"),
        reply_to_id=email_id,
        cc=payload.cc,
        sent_by=actor["name"],
        sent_by_email=actor["email"],
        sent_by_role=actor["role"],
        email_type="reply",
    )
    return result


@router.post("/{email_id}/resend")
async def resend_email(email_id: str, request: Request) -> Dict[str, Any]:
    """Re-dispatch an existing email log to its original recipient."""
    client_ip = get_client_ip(request)
    # 1. Prevent repeated resends of the exact same message
    await email_rate_limiter.enforce(
        key=f"resend:email:{email_id}",
        action="Email Resend per Message",
        max_requests=2,
        window_seconds=300,
        error_message=f"Email #{email_id} was resent recently. Limit is 2 resends per 5 minutes to avoid spamming the recipient.",
    )
    # 2. Prevent IP-level rapid-fire resends
    await email_rate_limiter.enforce(
        key=f"ip:{client_ip}:resend_email",
        action="Admin Resend Email",
        max_requests=10,
        window_seconds=60,
    )

    original = await email_repository.get_by_id(email_id)
    if not original:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Email record #{email_id} not found",
        )

    att_bytes = None
    att_name = original.get("attachmentName")
    meta = original.get("metadata") or {}
    if original.get("hasAttachment") and meta.get("orderId") and meta.get("event") == "order_delivered_invoice":
        try:
            from app.db.invoice_repositories import invoice_repository
            from app.services.invoice_pdf_generator import build_invoice_pdf_payload, generate_invoice_pdf
            inv = await invoice_repository.for_order(None, str(meta["orderId"]))
            att_bytes = await asyncio.to_thread(generate_invoice_pdf, build_invoice_pdf_payload(inv, None))
        except Exception:
            pass

    result = await email_service.dispatch_email(
        to=original["recipient"],
        subject=f"[Resent] {original.get('subject', 'QuickPress Notification')}",
        html=original.get("htmlBody", "<p>No content</p>"),
        text=original.get("plainText"),
        recipient_name=original.get("recipientName"),
        audience=original.get("audience", "customer"),
        category=original.get("category", "manual"),
        metadata={"resentFromId": email_id},
        attachment_bytes=att_bytes,
        attachment_name=att_name if att_bytes else None,
    )
    return result


# -----------------------------------------------------------------------------
# Franchise & SLA Merchant Agreement Management & Dispatch Gateway
# -----------------------------------------------------------------------------

class DispatchAgreementPayload(BaseModel):
    partnerId: Optional[str] = None
    email: str = Field(..., description="Recipient verified merchant email")
    businessName: str = Field(..., description="Store or laundry business trade name")
    ownerName: str = Field(..., description="Authorized proprietor / signatory name")
    phone: Optional[str] = None
    city: Optional[str] = "Kasganj"
    state: Optional[str] = "Uttar Pradesh"
    address: Optional[str] = None
    pan: Optional[str] = None
    aadhaar: Optional[str] = None
    gstin: Optional[str] = None
    accountNumber: Optional[str] = None
    ifsc: Optional[str] = None
    bankName: Optional[str] = None
    customMessage: Optional[str] = None


@router.get("/agreements")
async def list_merchant_agreements(
    search: Optional[str] = Query(None, description="Search by name, owner, or email"),
    status_filter: Optional[str] = Query(None, alias="status", description="Filter by executed / pending / all"),
    role: str = Query("all", description="partner | rider | all"),
    limit: int = Query(100, ge=1, le=300),
) -> Dict[str, Any]:
    settings = get_settings()
    from app.db.admin_repositories import get_company_legal_profile
    comp_profile = await get_company_legal_profile()
    active_signatory = comp_profile.get("authorizedSignatoryName") or comp_profile.get("authorizedSignatoryDesignation") or settings.company_signatory_name or "Director"
    active_legal_name = comp_profile.get("legalName") or settings.company_legal_name or "QuickPress"

    role_l = (role or "all").strip().lower()
    include_partners = role_l in ("all", "partner", "partners")
    include_riders = role_l in ("all", "rider", "riders", "fleet", "captain")

    agreements = (await database.find_many("partner_agreements", {}, limit=limit) or []) if include_partners else []
    profiles = (await database.find_many("partner_profiles", {}, limit=limit) or []) if include_partners else []
    rider_agreements = (await database.find_many("rider_agreements", {}, limit=limit) or []) if include_riders else []
    rider_profiles = (await database.find_many("rider_profiles", {}, limit=limit) or []) if include_riders else []
    email_logs = await email_repository.find_emails(category="onboarding", limit=limit) or []

    email_log_by_recipient = {}
    for el in email_logs:
        rec = str(el.get("recipient") or "").strip().lower()
        if rec and rec not in email_log_by_recipient:
            email_log_by_recipient[rec] = el

    merged_items: List[Dict[str, Any]] = []
    seen_keys = set()

    for a in agreements:
        key = f"partner:{a.get('partnerId') or a.get('email') or a.get('_id')}"
        if key in seen_keys:
            continue
        seen_keys.add(key)

        em = str(a.get("email") or "").strip().lower()
        log = email_log_by_recipient.get(em, {})
        is_signed = bool(a.get("status") == "digitally_executed" or a.get("signatureUrl"))
        merged_items.append({
            "id": str(a.get("_id") or a.get("partnerId")),
            "agreementId": str(a.get("_id") or f"agr-{str(a.get('partnerId', 'store'))[:8]}"),
            "role": "partner",
            "partnerId": str(a.get("partnerId") or ""),
            "businessName": a.get("businessName") or "Partner Store",
            "ownerName": a.get("ownerName") or "Authorized Signatory",
            "email": em,
            "phone": a.get("phone") or "",
            "city": a.get("city") or "Kasganj",
            "state": a.get("state") or "Uttar Pradesh",
            "status": "digitally_executed" if is_signed else "dispatched_pending",
            "isAccepted": is_signed,
            "signedAt": a.get("signedAt") or a.get("updatedAt") or "",
            "hasSignature": bool(a.get("signatureUrl")),
            "signatureUrl": a.get("signatureUrl"),
            "signatoryName": a.get("signatory") or active_signatory,
            "companyLegalName": active_legal_name,
            "lastDispatchedAt": log.get("createdAt") or a.get("signedAt") or "",
            "dispatchStatus": log.get("status") or "sent",
            "dispatchMethod": log.get("method") or "hostinger_api",
            "ccEmail": settings.notification_email or "official.quickpress@gmail.com",
            "version": a.get("version") or "QP-SLA-2026.4",
            "pdfAvailable": True,
        })

    for p in profiles:
        pid = str(p.get("_id") or p.get("partnerId") or "")
        em = str(p.get("email") or "").strip().lower()
        if f"partner:{pid}" in seen_keys or (em and f"partner:{em}" in seen_keys):
            continue
        seen_keys.add(f"partner:{pid or em}")
        log = email_log_by_recipient.get(em, {})
        has_log = bool(log)

        merged_items.append({
            "id": pid or em,
            "agreementId": f"agr-{pid[:8]}" if pid else "agr-pending",
            "role": "partner",
            "partnerId": pid,
            "businessName": p.get("shopName") or p.get("businessName") or "Partner Store",
            "ownerName": p.get("ownerName") or "Partner",
            "email": em or p.get("storeEmail") or "",
            "phone": p.get("phone") or p.get("ownerPhone") or "",
            "city": p.get("city") or "Kasganj",
            "state": p.get("state") or "Uttar Pradesh",
            "status": "dispatched_pending" if has_log else "not_dispatched",
            "isAccepted": False,
            "signedAt": "",
            "hasSignature": False,
            "signatureUrl": None,
            "signatoryName": active_signatory,
            "companyLegalName": active_legal_name,
            "lastDispatchedAt": log.get("createdAt") or "",
            "dispatchStatus": log.get("status") or ("sent" if has_log else "unattempted"),
            "dispatchMethod": log.get("method") or "hostinger_api",
            "ccEmail": settings.notification_email or "official.quickpress@gmail.com",
            "version": "QP-SLA-2026.4",
            "pdfAvailable": True,
        })

    # Rider / Captain Fleet Agreements
    for ra in rider_agreements:
        rid = str(ra.get("riderId") or ra.get("_id") or "")
        if f"rider:{rid}" in seen_keys:
            continue
        seen_keys.add(f"rider:{rid}")
        em = str(ra.get("email") or "").strip().lower()
        log = email_log_by_recipient.get(em, {})
        is_signed = bool(ra.get("signatureUrl") or str(ra.get("status") or "").lower() in ("approved", "digitally_executed", "signed"))
        merged_items.append({
            "id": rid,
            "agreementId": str(ra.get("_id") or rid),
            "role": "rider",
            "partnerId": rid,
            "businessName": ra.get("fullName") or ra.get("name") or "Delivery Captain",
            "ownerName": f"Fleet Captain · {ra.get('vehicleModel') or 'Two-Wheeler'}",
            "email": em,
            "phone": ra.get("phone") or "",
            "city": ra.get("city") or "Kasganj",
            "state": "Uttar Pradesh",
            "status": "digitally_executed" if is_signed else "dispatched_pending",
            "isAccepted": is_signed,
            "signedAt": ra.get("signedAt") or "",
            "hasSignature": bool(ra.get("signatureUrl")),
            "signatureUrl": ra.get("signatureUrl"),
            "signatoryName": active_signatory,
            "companyLegalName": active_legal_name,
            "lastDispatchedAt": log.get("createdAt") or ra.get("signedAt") or "",
            "dispatchStatus": log.get("status") or "sent",
            "dispatchMethod": log.get("method") or "hostinger_api",
            "ccEmail": settings.notification_email or "official.quickpress@gmail.com",
            "version": "QP-CAPTAIN-2026.4",
            "pdfAvailable": True,
        })

    for rp in rider_profiles:
        rid = str(rp.get("riderId") or rp.get("_id") or "")
        if not rid or f"rider:{rid}" in seen_keys:
            continue
        seen_keys.add(f"rider:{rid}")
        em = str(rp.get("email") or "").strip().lower()
        log = email_log_by_recipient.get(em, {})
        is_signed = bool(rp.get("agreementApproved") or rp.get("agreementSignature"))
        merged_items.append({
            "id": rid,
            "agreementId": rid,
            "role": "rider",
            "partnerId": rid,
            "businessName": rp.get("fullName") or rp.get("name") or "Delivery Captain",
            "ownerName": f"Fleet Captain · {rp.get('vehicleModel') or 'Bike'}",
            "email": em,
            "phone": rp.get("phone") or "",
            "city": rp.get("city") or "Kasganj",
            "state": "Uttar Pradesh",
            "status": "digitally_executed" if is_signed else ("dispatched_pending" if log else "not_dispatched"),
            "isAccepted": is_signed,
            "signedAt": rp.get("agreementSignedAt") or "",
            "hasSignature": bool(rp.get("agreementSignature")),
            "signatureUrl": rp.get("agreementSignature"),
            "signatoryName": active_signatory,
            "companyLegalName": active_legal_name,
            "lastDispatchedAt": log.get("createdAt") or "",
            "dispatchStatus": log.get("status") or ("sent" if log else "unattempted"),
            "dispatchMethod": log.get("method") or "hostinger_api",
            "ccEmail": settings.notification_email or "official.quickpress@gmail.com",
            "version": "QP-CAPTAIN-2026.4",
            "pdfAvailable": True,
        })

    # Apply filters
    filtered = merged_items
    if search:
        s = search.strip().lower()
        filtered = [
            it for it in filtered
            if s in it["businessName"].lower()
            or s in it["ownerName"].lower()
            or s in it["email"].lower()
            or s in it.get("city", "").lower()
            or s in it.get("phone", "").lower()
        ]

    if status_filter:
        sf = status_filter.strip().lower()
        if sf in ("executed", "accepted", "signed"):
            filtered = [it for it in filtered if it["isAccepted"]]
        elif sf in ("pending", "unsigned"):
            filtered = [it for it in filtered if not it["isAccepted"]]

    total_count = len(merged_items)
    accepted_count = sum(1 for it in merged_items if it["isAccepted"])
    pending_count = total_count - accepted_count

    return {
        "items": filtered,
        "count": len(filtered),
        "stats": {
            "totalAgreements": total_count,
            "acceptedCount": accepted_count,
            "pendingCount": pending_count,
            "acceptanceRate": round((accepted_count / total_count * 100) if total_count else 0, 1),
            "gateway": "Hostinger Business API (info@withquickpress.com)",
            "cc": settings.notification_email or "official.quickpress@gmail.com",
            "signatory": active_signatory,
        },
    }


@router.post("/agreements/send")
async def dispatch_agreement_letter(payload: DispatchAgreementPayload, request: Request) -> Dict[str, Any]:
    """Manually generate and dispatch official QuickPress Franchise SLA Agreement PDF to partner."""
    client_ip = get_client_ip(request)
    await email_rate_limiter.enforce(
        key=f"ip:{client_ip}:dispatch_agreement",
        action="Admin Agreement Dispatch",
        max_requests=20,
        window_seconds=60,
    )

    clean_email = payload.email.strip().lower()
    if not clean_email or "@" not in clean_email:
        raise HTTPException(status_code=400, detail="Please enter a valid recipient email address")

    settings = get_settings()
    now_iso = datetime.now(timezone.utc).isoformat()
    store_id = payload.partnerId or f"ptr-{uuid.uuid4().hex[:8]}"

    # Check if existing partner has an uploaded signature
    existing_agr = await database.find_one("partner_agreements", {"$or": [{"partnerId": store_id}, {"email": clean_email}]})
    sig_url = (existing_agr or {}).get("signatureUrl")

    agreement_data = {
        "partnerId": store_id,
        "businessName": payload.businessName.strip(),
        "ownerName": payload.ownerName.strip(),
        "phone": payload.phone or "",
        "email": clean_email,
        "address": payload.address or f"Main Market, {payload.city or 'Kasganj'}",
        "city": payload.city or "Kasganj",
        "state": payload.state or "Uttar Pradesh",
        "pincode": "207123",
        "pan": payload.pan or "",
        "aadhaar": payload.aadhaar or "",
        "gstin": payload.gstin or "",
        "accountNumber": payload.accountNumber or "",
        "ifsc": payload.ifsc or "",
        "bankName": payload.bankName or "",
        "signatureUrl": sig_url,
        "signedAt": now_iso,
    }

    try:
        from app.services.partner_agreement_pdf_generator import generate_partner_agreement_pdf
        from app.core.email_service import send_partner_agreement_email

        pdf_bytes = generate_partner_agreement_pdf(agreement_data)
        agreement_id = (existing_agr or {}).get("_id") or f"agr-{store_id[:8]}-{uuid.uuid4().hex[:4]}"

        # Upsert agreement record
        await database.update(
            "partner_agreements",
            {"$or": [{"partnerId": store_id}, {"email": clean_email}]},
            {
                "_id": agreement_id,
                "partnerId": store_id,
                "businessName": payload.businessName.strip(),
                "ownerName": payload.ownerName.strip(),
                "email": clean_email,
                "phone": payload.phone or "",
                "city": payload.city or "Kasganj",
                "state": payload.state or "Uttar Pradesh",
                "address": payload.address or "",
                "status": "digitally_executed" if sig_url else "dispatched_pending",
                "signatory": settings.company_signatory_name or "Director",
                "lastDispatchedAt": now_iso,
                "version": "QP-SLA-2026.4",
                "updatedAt": now_iso,
            },
            upsert=True,
        )

        dispatch_result = await send_partner_agreement_email(
            partner_email=clean_email,
            business_name=payload.businessName.strip(),
            owner_name=payload.ownerName.strip(),
            agreement_pdf_bytes=pdf_bytes,
        )

        logger.info("Admin dispatched agreement PDF to %s. Result: %s", clean_email, dispatch_result)
        return {
            "ok": True,
            "agreementId": agreement_id,
            "partnerId": store_id,
            "email": clean_email,
            "dispatchedAt": now_iso,
            "method": dispatch_result.get("method", "hostinger"),
            "cc": settings.notification_email or "official.quickpress@gmail.com",
            "message": f"Agreement letter generated and dispatched to {clean_email} with CC to official.quickpress@gmail.com ✓",
        }
    except Exception as exc:
        logger.error("Error generating/dispatching agreement PDF: %s", exc, exc_info=True)
        raise HTTPException(status_code=500, detail=f"Failed to generate or dispatch agreement PDF: {str(exc)}")


@router.get("/agreements/{agreement_id}/pdf")
async def download_agreement_pdf(agreement_id: str) -> Response:
    """Download / preview generated bilateral agreement PDF in browser."""
    # 1. Check partner agreements
    agr = await database.find_one("partner_agreements", {"$or": [{"_id": agreement_id}, {"partnerId": agreement_id}]})
    if agr:
        from app.services.partner_agreement_pdf_generator import generate_partner_agreement_pdf
        pdf_bytes = generate_partner_agreement_pdf(agr)
        clean_name = "".join(c for c in (agr.get("businessName") or "Store") if c.isalnum() or c in ("-", "_"))
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={
                "Content-Disposition": f'inline; filename="QuickPress-Agreement-{clean_name}.pdf"',
                "Content-Type": "application/pdf",
            },
        )

    # 2. Check partner profiles
    prof = await database.find_one("partner_profiles", {"$or": [{"_id": agreement_id}, {"partnerId": agreement_id}]})
    if prof:
        agr = {
            "businessName": prof.get("shopName") or prof.get("businessName") or "Store Partner",
            "ownerName": prof.get("ownerName") or "Proprietor",
            "email": prof.get("email") or "",
            "phone": prof.get("phone") or "",
            "city": prof.get("city") or "Kasganj",
            "state": prof.get("state") or "Uttar Pradesh",
            "address": prof.get("address") or "",
            "pan": prof.get("pan") or "",
            "aadhaar": prof.get("aadhaar") or "",
            "gstin": prof.get("gstin") or "",
            "signedAt": datetime.now(timezone.utc).isoformat(),
        }
        from app.services.partner_agreement_pdf_generator import generate_partner_agreement_pdf
        pdf_bytes = generate_partner_agreement_pdf(agr)
        clean_name = "".join(c for c in (agr.get("businessName") or "Store") if c.isalnum() or c in ("-", "_"))
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={
                "Content-Disposition": f'inline; filename="QuickPress-Agreement-{clean_name}.pdf"',
                "Content-Type": "application/pdf",
            },
        )

    # 3. Check rider agreements & profiles
    rider_agr = await database.find_one("rider_agreements", {"$or": [{"_id": agreement_id}, {"riderId": agreement_id}]})
    if not rider_agr:
        rider_prof = await database.find_one("rider_profiles", {"$or": [{"_id": agreement_id}, {"riderId": agreement_id}]})
        if rider_prof:
            rider_agr = {
                "riderId": str(rider_prof.get("riderId") or rider_prof.get("_id")),
                "fullName": rider_prof.get("fullName") or rider_prof.get("name") or "Delivery Captain",
                "email": rider_prof.get("email") or "",
                "phone": rider_prof.get("phone") or "",
                "city": rider_prof.get("city") or "Kasganj",
                "vehicleModel": rider_prof.get("vehicleModel") or rider_prof.get("model") or "Two-Wheeler",
                "vehicleNumber": rider_prof.get("vehicleNumber") or rider_prof.get("rcNumber") or "",
                "license": rider_prof.get("license") or rider_prof.get("dlNumber") or "",
                "bankName": rider_prof.get("bankName") or "",
                "accountNumber": rider_prof.get("accountNumber") or "",
                "ifsc": rider_prof.get("ifsc") or "",
                "signatureUrl": rider_prof.get("agreementSignature") or rider_prof.get("signatureUrl") or "",
                "signedAt": rider_prof.get("agreementSignedAt") or datetime.now(timezone.utc).isoformat(),
            }

    if rider_agr:
        from app.services.rider_agreement_pdf_generator import generate_rider_agreement_pdf
        pdf_bytes = generate_rider_agreement_pdf(rider_agr)
        clean_id = "".join(c for c in str(rider_agr.get("riderId") or "Captain") if c.isalnum() or c in ("-", "_"))
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={
                "Content-Disposition": f'inline; filename="QuickPress-Captain-Agreement-{clean_id}.pdf"',
                "Content-Type": "application/pdf",
            },
        )

    raise HTTPException(status_code=404, detail="Agreement record not found")


@router.get("/{email_id}")
async def get_email_detail(email_id: str) -> Dict[str, Any]:
    """Fetch single email details including full rendered HTML."""
    doc = await email_repository.get_by_id(email_id)
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Email record #{email_id} not found",
        )
    return doc


@router.get("/{email_id}/thread")
async def get_email_thread(email_id: str) -> Dict[str, Any]:
    """Retrieve full chronological conversation thread between admin and recipient."""
    thread_items = await email_repository.get_thread(email_id)
    return {"items": thread_items, "count": len(thread_items)}


@router.post("/agreements/{agreement_id}/resend")
async def resend_agreement_letter(agreement_id: str, request: Request) -> Dict[str, Any]:
    """1-Click re-dispatch of bilateral agreement letter to partner or captain."""
    client_ip = get_client_ip(request)
    await email_rate_limiter.enforce(
        key=f"ip:{client_ip}:resend_agr",
        action="Admin Resend Agreement",
        max_requests=10,
        window_seconds=60,
    )

    # 1. Try Partner agreement
    agr = await database.find_one("partner_agreements", {"$or": [{"_id": agreement_id}, {"partnerId": agreement_id}]})
    if agr:
        clean_email = (agr.get("email") or "").strip().lower()
        if not clean_email:
            raise HTTPException(status_code=400, detail="Partner email address is missing on agreement record")

        from app.services.partner_agreement_pdf_generator import generate_partner_agreement_pdf
        from app.core.email_service import send_partner_agreement_email

        pdf_bytes = generate_partner_agreement_pdf(agr)
        res = await send_partner_agreement_email(
            partner_email=clean_email,
            business_name=agr.get("businessName") or "Store Partner",
            owner_name=agr.get("ownerName") or "Partner",
            agreement_pdf_bytes=pdf_bytes,
        )
        return {
            "ok": True,
            "agreementId": agreement_id,
            "email": clean_email,
            "method": res.get("method", "hostinger"),
            "message": f"Partner agreement letter re-dispatched to {clean_email} ✓",
        }

    # 2. Try Rider agreement
    rider_agr = await database.find_one("rider_agreements", {"$or": [{"_id": agreement_id}, {"riderId": agreement_id}]})
    if not rider_agr:
        rider_prof = await database.find_one("rider_profiles", {"$or": [{"_id": agreement_id}, {"riderId": agreement_id}]})
        if rider_prof:
            rider_agr = {
                "riderId": str(rider_prof.get("riderId") or rider_prof.get("_id")),
                "fullName": rider_prof.get("fullName") or rider_prof.get("name") or "Delivery Captain",
                "email": rider_prof.get("email") or "",
                "phone": rider_prof.get("phone") or "",
                "city": rider_prof.get("city") or "Kasganj",
                "vehicleModel": rider_prof.get("vehicleModel") or rider_prof.get("model") or "Two-Wheeler",
                "vehicleNumber": rider_prof.get("vehicleNumber") or rider_prof.get("rcNumber") or "",
                "license": rider_prof.get("license") or rider_prof.get("dlNumber") or "",
                "bankName": rider_prof.get("bankName") or "",
                "accountNumber": rider_prof.get("accountNumber") or "",
                "ifsc": rider_prof.get("ifsc") or "",
                "signatureUrl": rider_prof.get("agreementSignature") or rider_prof.get("signatureUrl") or "",
                "signedAt": rider_prof.get("agreementSignedAt") or datetime.now(timezone.utc).isoformat(),
            }

    if rider_agr:
        clean_email = (rider_agr.get("email") or "").strip().lower()
        if not clean_email or "@" not in clean_email:
            raise HTTPException(status_code=400, detail="Captain email address is missing on agreement record")

        from app.services.rider_agreement_pdf_generator import generate_rider_agreement_pdf
        from app.core.email_service import send_rider_agreement_email

        pdf_bytes = generate_rider_agreement_pdf(rider_agr)
        c_name = rider_agr.get("fullName") or rider_agr.get("name") or "Delivery Captain"
        c_id = str(rider_agr.get("riderId") or "Captain")
        res = await send_rider_agreement_email(
            rider_email=clean_email,
            rider_name=c_name,
            rider_id=c_id,
            agreement_pdf_bytes=pdf_bytes,
        )
        return {
            "ok": True,
            "agreementId": agreement_id,
            "email": clean_email,
            "method": res.get("method", "hostinger"),
            "message": f"Captain agreement letter re-dispatched to {clean_email} ✓",
        }

    raise HTTPException(status_code=404, detail="Agreement record not found")



"""QuickPress Complete Email Automation & Dispatch Engine.

Features:
1. Unified dispatch pipeline with automatic database audit logging (`email_logs`).
2. Dual-transport fallback: Primary Gmail SMTP (direct SSL/TLS) with optional Resend API fallback.
3. Customer Lifecycle:
   - 2FA Security Verification OTP
   - Welcome & Onboarding with Promo Voucher
   - Order Placement Confirmation
   - Clothes Inspected & Item Count Verified
   - Order Delivered with GST Tax Invoice PDF Attachment
   - Order Cancellation & Instant Refund Notice
   - QuickPress Wallet Credit / Cashback Notification
   - Abandoned Cart / Booking Incomplete Re-engagement
4. Partner Store Lifecycle:
   - Partner Onboarding & Agreement Welcome
   - KYC & Bank Account Verification Status
   - Weekly Settlement Statement & Payout Summary
   - Tier Upgrade Congratulations (Silver 15% / Gold 12%)
   - Sensitive Profile Change Request Approval/Rejection
5. Delivery Captain Lifecycle:
   - Captain Account Activation & Duty Welcome
   - Weekly Trip Earnings & Distance Payout Summary
   - COD Cash In Hand Limit / Freeze Warning
6. Admin & Operations Escalations:
   - SLA Breach / Emergency Operational Alert
   - Daily Executive Business Performance Digest
   - GPS Geofence Anomaly & Fraud Alert
   - Garment Damage / Missing Claim Ticket Alert
7. Admin Manual Communication:
   - Custom Email Dispatch & Threaded Reply Gateway
"""

from __future__ import annotations

import asyncio
import logging
import os
import smtplib
import uuid
from datetime import datetime, timezone
from email.mime.application import MIMEApplication
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Any, Dict, List, Optional
import httpx

from app.config import get_settings
from app.db.email_repositories import email_repository
from app.core.email_rate_limiter import email_rate_limiter

logger = logging.getLogger(__name__)

RESEND_API_URL = "https://api.resend.com/emails"


def _send_smtp_sync(
    host: str,
    port: int,
    user: str,
    password: str,
    to: str,
    subject: str,
    html: str,
    text: Optional[str] = None,
    from_name: str = "QuickPress",
    attachment_bytes: Optional[bytes] = None,
    attachment_name: Optional[str] = None,
    attachment_type: str = "application/pdf",
    cc: Optional[List[str] | str] = None,
) -> Dict[str, Any]:
    """Synchronous SMTP email sender with optional file attachments and CC."""
    clean_cc: List[str] = []
    if cc:
        if isinstance(cc, str):
            clean_cc = [c.strip().lower() for c in cc.split(",") if c.strip()]
        elif isinstance(cc, list):
            clean_cc = [str(c).strip().lower() for c in cc if str(c).strip()]

    if attachment_bytes:
        msg = MIMEMultipart("mixed")
        msg_body = MIMEMultipart("alternative")
        if text:
            msg_body.attach(MIMEText(text, "plain", "utf-8"))
        msg_body.attach(MIMEText(html, "html", "utf-8"))
        msg.attach(msg_body)

        part = MIMEApplication(attachment_bytes, _subtype="pdf")
        filename = attachment_name or "QuickPress-Document.pdf"
        part.add_header("Content-Disposition", "attachment", filename=filename)
        msg.attach(part)
    else:
        msg = MIMEMultipart("alternative")
        if text:
            msg.attach(MIMEText(text, "plain", "utf-8"))
        msg.attach(MIMEText(html, "html", "utf-8"))

    msg["Subject"] = subject
    msg["From"] = f"{from_name} <{user}>"
    msg["To"] = to
    if clean_cc:
        msg["Cc"] = ", ".join(clean_cc)

    all_recipients = [to] + clean_cc

    try:
        if int(port) == 465:
            with smtplib.SMTP_SSL(host, int(port), timeout=12.0) as server:
                server.login(user, password)
                server.sendmail(user, all_recipients, msg.as_string())
        else:
            with smtplib.SMTP(host, int(port), timeout=12.0) as server:
                server.starttls()
                server.login(user, password)
                server.sendmail(user, all_recipients, msg.as_string())

        logger.info("📧 SMTP Email successfully sent to %s (CC: %s, Subject: %s)", to, clean_cc, subject)
        return {"ok": True, "method": "smtp", "from": user, "recipient": to, "cc": clean_cc}
    except Exception as exc:
        logger.warning("SMTP dispatch error for %s: %s", to, exc)
        return {"ok": False, "method": "smtp", "error": str(exc)}


async def send_smtp_email(
    to: str,
    subject: str,
    html: str,
    text: Optional[str] = None,
    from_name: Optional[str] = None,
    attachment_bytes: Optional[bytes] = None,
    attachment_name: Optional[str] = None,
    cc: Optional[List[str] | str] = None,
) -> Dict[str, Any]:
    """Asynchronous SMTP email dispatch wrapper."""
    settings = get_settings()
    host = settings.smtp_host or "smtp.gmail.com"
    port = int(settings.smtp_port or 465)
    user = settings.smtp_user or "official.quickpress@gmail.com"
    password = settings.smtp_password
    sender_name = from_name or settings.smtp_from_name or "QuickPress"

    if not user or not password:
        return {"ok": False, "error": "SMTP credentials not configured (set SMTP_USER and SMTP_PASSWORD in .env)"}

    return await asyncio.to_thread(
        _send_smtp_sync,
        host=host,
        port=port,
        user=user,
        password=password,
        to=to.strip().lower(),
        subject=subject,
        html=html,
        text=text,
        from_name=sender_name,
        attachment_bytes=attachment_bytes,
        attachment_name=attachment_name,
        cc=cc,
    )


async def send_resend_email(
    to: str,
    subject: str,
    html: str,
    text: Optional[str] = None,
    from_email: Optional[str] = None,
    attachment_bytes: Optional[bytes] = None,
    attachment_name: Optional[str] = None,
) -> Dict[str, Any]:
    """Send an email via Resend API with optional attachment."""
    import base64

    settings = get_settings()
    api_key = settings.resend_api_key
    sender = from_email or settings.resend_from_email or "QuickPress <onboarding@resend.dev>"

    if not api_key:
        return {"ok": False, "error": "RESEND_API_KEY not configured"}

    headers = {
        "Authorization": f"Bearer {api_key.strip()}",
        "Content-Type": "application/json",
    }

    payload: Dict[str, Any] = {
        "from": sender,
        "to": [to.strip().lower()],
        "subject": subject,
        "html": html,
    }
    if text:
        payload["text"] = text

    if attachment_bytes:
        payload["attachments"] = [
            {
                "filename": attachment_name or "QuickPress-Document.pdf",
                "content": base64.b64encode(attachment_bytes).decode("utf-8"),
            }
        ]

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.post(RESEND_API_URL, json=payload, headers=headers)
            if response.status_code in (200, 201):
                data = response.json()
                logger.info("Resend Email successfully dispatched to %s. Message ID: %s", to, data.get("id"))
                return {"ok": True, "method": "resend", "from": sender, "id": data.get("id")}
            else:
                return {"ok": False, "method": "resend", "status": response.status_code, "error": response.text}
    except Exception as exc:
        return {"ok": False, "method": "resend", "error": str(exc)}


async def send_hostinger_email(
    to: str,
    subject: str,
    html: str,
    text: Optional[str] = None,
    from_email: Optional[str] = None,
    attachment_bytes: Optional[bytes] = None,
    attachment_name: Optional[str] = None,
    cc: Optional[List[str] | str] = None,
) -> Dict[str, Any]:
    """Send an email via Hostinger Business Email API or SMTP using credentials from .env."""
    import base64
    settings = get_settings()
    api_key = settings.hostinger_email_api_key
    sender = from_email or settings.hostinger_from_email or "QuickPress <info@withquickpress.com>"

    if not api_key:
        return {"ok": False, "error": "HOSTINGER_EMAIL_API_KEY not configured"}

    # Attempt 1: Hostinger / Titan REST API
    try:
        headers = {
            "Authorization": f"Bearer {api_key.strip()}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        }
        clean_to = to.strip().lower()
        clean_cc: List[str] = []
        if cc:
            if isinstance(cc, list):
                clean_cc = [str(c).strip().lower() for c in cc if str(c).strip()]
            elif isinstance(cc, str):
                clean_cc = [c.strip().lower() for c in cc.split(",") if c.strip()]

        payload: Dict[str, Any] = {
            "from": sender,
            "to": [clean_to],
            "subject": subject,
            "html": html,
        }
        if clean_cc:
            payload["cc"] = clean_cc
        if text:
            payload["text"] = text
        if attachment_bytes:
            payload["attachments"] = [
                {
                    "name": attachment_name or "QuickPress-Document.pdf",
                    "content": base64.b64encode(attachment_bytes).decode("utf-8"),
                    "contentType": "application/pdf",
                }
            ]

        endpoints = [
            "https://api.titan.email/v1/emails/send",
            "https://api.hostinger.com/v1/mail/send",
        ]
        async with httpx.AsyncClient(timeout=2.5) as client:
            for endpoint in endpoints:
                try:
                    resp = await client.post(endpoint, json=payload, headers=headers)
                    if resp.status_code in (200, 201, 202):
                        data = resp.json() if resp.text.startswith("{") else {}
                        logger.info("Hostinger API Email successfully dispatched to %s via %s", to, endpoint)
                        return {
                            "ok": True,
                            "method": "hostinger_api",
                            "from": sender,
                            "id": data.get("id") or "hostinger-api-sent",
                        }
                except Exception:
                    continue
    except Exception as exc:
        logger.warning("Hostinger API attempt notice: %s", exc)

    # Attempt 2: Hostinger SMTP (smtp.hostinger.com:465) with secure token
    host = settings.hostinger_smtp_host or "smtp.hostinger.com"
    port = int(settings.hostinger_smtp_port or 465)
    smtp_from_user = "info@withquickpress.com"
    smtp_res = await asyncio.to_thread(
        _send_smtp_sync,
        host=host,
        port=port,
        user=smtp_from_user,
        password=api_key.strip(),
        to=to.strip().lower(),
        subject=subject,
        html=html,
        text=text,
        from_name="QuickPress",
        attachment_bytes=attachment_bytes,
        attachment_name=attachment_name,
        cc=cc,
    )
    if smtp_res.get("ok"):
        return {"ok": True, "method": "hostinger_smtp", "from": smtp_from_user}

    return {"ok": False, "method": "hostinger", "error": smtp_res.get("error", "Hostinger gateway unavailable")}


def get_admin_alert_email() -> str:
    """Resolve Admin alert receiver email from env (`ADMIN_EMAILS`, `NOTIFICATION_EMAIL`, or `SMTP_USER`)."""
    settings = get_settings()
    raw_admins = (os.getenv("ADMIN_EMAILS") or os.getenv("ADMIN_EMAIL") or "").strip()
    if raw_admins:
        for candidate in raw_admins.replace(";", ",").split(","):
            cand = candidate.strip().lower()
            if "@" in cand:
                return cand
    notif = (getattr(settings, "notification_email", "") or "").strip().lower()
    if "@" in notif:
        return notif
    smtp_u = (getattr(settings, "smtp_user", "") or "").strip().lower()
    if "@" in smtp_u:
        return smtp_u
    return "official.quickpress@gmail.com"


async def _resolve_user_email(
    *,
    explicit_email: Optional[str] = None,
    user_id: Optional[str] = None,
    phone: Optional[str] = None,
) -> str:
    """Resolve real email from explicit payload, users table by ID, or users table by phone."""
    cand = str(explicit_email or "").strip().lower()
    if cand and "@" in cand:
        return cand
    try:
        from app.db.repositories import users
        if user_id and str(user_id).strip():
            u_doc = await users.by_id(str(user_id).strip())
            if u_doc and getattr(u_doc, "email", None) and "@" in str(u_doc.email):
                return str(u_doc.email).strip().lower()
        if phone and str(phone).strip():
            u_phone = await users.by_phone(str(phone).strip())
            if u_phone and getattr(u_phone, "email", None) and "@" in str(u_phone.email):
                return str(u_phone.email).strip().lower()
    except Exception:
        pass
    return ""


async def _log_skipped_email(
    *,
    recipient: str,
    recipient_name: str,
    subject: str,
    reason: str,
    audience: str,
    category: str,
    metadata: Optional[Dict[str, Any]] = None,
    attachment_name: Optional[str] = None,
) -> None:
    """Record skipped/missing-email events in email_logs so Admin Panel Emails retains full audit visibility."""
    try:
        settings = get_settings()
        sender_addr = (
            "info@withquickpress.com"
            if settings.hostinger_email_api_key
            else (settings.smtp_user or settings.notification_email or "noreply@withquickpress.com")
        )
        await email_repository.log_email(
            recipient=recipient or "no-email@missing.quickpress",
            recipient_name=recipient_name,
            subject=subject,
            html_body=f"<p>{reason}</p>",
            plain_text=reason,
            audience=audience,
            category=category,
            status="failed",
            method="missing_email",
            sender=sender_addr,
            error_message=reason,
            metadata=metadata or {},
            has_attachment=bool(attachment_name),
            attachment_name=attachment_name,
        )
    except Exception as exc:
        logger.debug("Skipped email log error: %s", exc)


async def dispatch_email(
    to: str,
    subject: str,
    html: str,
    text: Optional[str] = None,
    recipient_name: Optional[str] = None,
    audience: str = "customer",
    category: str = "order",
    metadata: Optional[Dict[str, Any]] = None,
    attachment_bytes: Optional[bytes] = None,
    attachment_name: Optional[str] = None,
    is_reply: bool = False,
    reply_to_id: Optional[str] = None,
    sent_by: Optional[str] = None,
    cc: Optional[List[str] | str] = None,
) -> Dict[str, Any]:
    """
    Central Email Dispatch Pipeline.
    Prioritizes Hostinger Business Email (info@withquickpress.com), falls back to Gmail SMTP (official.quickpress@gmail.com),
    and then Resend API, ensuring 100% deliverability with permanent audit logging.
    """
    settings = get_settings()
    res: Dict[str, Any] = {"ok": False}
    method_used = "smtp"
    error_msg: Optional[str] = None
    email_id = f"eml-{uuid.uuid4().hex[:12]}"

    # Inject 1x1 transparent open tracking pixel into HTML
    default_api = "https://api.withquickpress.com" if str(settings.app_env).lower() == "production" else "http://localhost:8000"
    base_tracking_url = getattr(settings, "api_base_url", None) or getattr(settings, "app_url", None) or default_api
    base_tracking_url = str(base_tracking_url).rstrip("/")
    tracking_pixel = (
        f'<img src="{base_tracking_url}/api/emails/track/open/{email_id}.png" '
        f'width="1" height="1" style="display:none !important; max-height:0px; max-width:0px; overflow:hidden;" alt="" />'
    )
    if "</body>" in html:
        final_html = html.replace("</body>", f"{tracking_pixel}</body>")
    else:
        final_html = f"{html}\n{tracking_pixel}"

    default_sender = (
        "info@withquickpress.com"
        if settings.hostinger_email_api_key
        else (settings.smtp_user or settings.notification_email or "noreply@withquickpress.com")
    )

    # 0. Global Sliding-Window Rate Limit (Max 30 outbound emails/minute platform-wide)
    allowed, current_count, retry_after = await email_rate_limiter.check_and_increment(
        key="global:smtp_dispatch",
        action="Global Outbound Email Dispatch",
        max_requests=30,
        window_seconds=60,
    )
    if not allowed:
        error_msg = f"Platform outbound email limit reached (30/min). Retry after {retry_after}s."
        logger.warning(
            "Global SMTP dispatch rate limit reached (%d/30). Retry after %ds.",
            current_count,
            retry_after,
        )
        logged_doc = await email_repository.log_email(
            recipient=to,
            recipient_name=recipient_name,
            subject=subject,
            html_body=final_html,
            plain_text=text or "",
            audience=audience,
            category=category,
            status="failed",
            method="rate_limited",
            sender=default_sender,
            error_message=error_msg,
            metadata=metadata or {},
            is_reply=is_reply,
            reply_to_id=reply_to_id,
            has_attachment=bool(attachment_bytes),
            attachment_name=attachment_name,
            cc=cc,
            email_id=email_id,
        )
        return {
            "ok": False,
            "status": "rate_limited",
            "method": "rate_limited",
            "emailId": logged_doc.get("id"),
            "error": error_msg,
        }

    # 1. Try Hostinger Business Email (info@withquickpress.com)
    if settings.hostinger_email_api_key:
        hostinger_res = await send_hostinger_email(
            to=to,
            subject=subject,
            html=final_html,
            text=text,
            attachment_bytes=attachment_bytes,
            attachment_name=attachment_name,
            cc=cc,
        )
        if hostinger_res.get("ok"):
            res = hostinger_res
            method_used = hostinger_res.get("method", "hostinger")

    # 2. Try Gmail SMTP / configured SMTP if Hostinger not available or failed
    if not res.get("ok") and settings.smtp_user and settings.smtp_password:
        smtp_res = await send_smtp_email(
            to=to,
            subject=subject,
            html=final_html,
            text=text,
            attachment_bytes=attachment_bytes,
            attachment_name=attachment_name,
            cc=cc,
        )
        if smtp_res.get("ok"):
            res = smtp_res
            method_used = "smtp"
        else:
            logger.warning("SMTP fallback failed: %s", smtp_res.get("error"))

    # 3. Resend Fallback
    if not res.get("ok") and settings.resend_api_key:
        fallback_res = await send_resend_email(
            to=to,
            subject=subject,
            html=final_html,
            text=text,
            attachment_bytes=attachment_bytes,
            attachment_name=attachment_name,
        )
        if fallback_res.get("ok"):
            res = fallback_res
            method_used = "resend"
        else:
            error_msg = f"Hostinger/SMTP failed: {res.get('error')}; Resend error: {fallback_res.get('error')}"
    elif not res.get("ok"):
        error_msg = res.get("error") or "Email gateway dispatch failed"

    status = "sent" if res.get("ok") else "failed"
    actual_sender = str(res.get("from") or default_sender)

    # 3. Permanent Audit Logging
    logged_doc = await email_repository.log_email(
        recipient=to,
        recipient_name=recipient_name,
        subject=subject,
        html_body=final_html,
        plain_text=text or "",
        audience=audience,
        category=category,
        status=status,
        method=method_used,
        sender=actual_sender,
        error_message=error_msg,
        metadata=metadata or {},
        is_reply=is_reply,
        reply_to_id=reply_to_id,
        has_attachment=bool(attachment_bytes),
        attachment_name=attachment_name,
        cc=cc,
        email_id=email_id,
        sent_by=sent_by or (metadata or {}).get("sentByName"),
        sent_by_email=(metadata or {}).get("sentByEmail"),
        sent_by_role=(metadata or {}).get("sentByRole"),
        email_type=(metadata or {}).get("emailType"),
        city=(metadata or {}).get("city"),
        pincode=(metadata or {}).get("pincode"),
        segment=(metadata or {}).get("segment"),
    )

    return {
        "ok": res.get("ok", False),
        "status": status,
        "method": method_used,
        "emailId": logged_doc.get("id"),
        "error": error_msg,
    }


# =============================================================================
# =============================================================================
# BASE EMAIL TEMPLATE WRAPPER (Zomato-Inspired High-End Minimalist Design)
# =============================================================================
def _render_base_email(
    preheader_text: str,
    badge_label: str,
    headline: str,
    subheadline: str,
    content_html: str,
    footer_note: Optional[str] = None,
    order_code: Optional[str] = None,
    status_label: Optional[str] = None,
) -> str:
    """Generate cohesive, clean, modern Zomato-inspired QuickPress branded HTML container."""
    settings = get_settings()
    try:
        from app.db.admin_repositories import admin_settings_repository
        comp = admin_settings_repository.get_cached_company_profile()
    except Exception:
        comp = {}
    contact_email = comp.get("supportEmail") or settings.smtp_user or "info@withquickpress.com"
    legal_entity_line = comp.get("legalName") or "QuickPress Platform Operations"
    reg_address_line = comp.get("registeredAddress") or ""
    footer_line = footer_note or f"Questions? Reach us anytime at {contact_email}"
    headline_clean = headline.replace("✨🧺", "").replace("🎉", "").strip() if headline else ""
    subheadline_clean = subheadline.strip() if subheadline else ""

    status_row_html = ""
    if order_code or status_label:
        code_str = order_code or ""
        badge_text = status_label or badge_label or "Completed"
        status_row_html = f"""
        <div style="border-top: 1px solid #e5e7eb; border-bottom: 1px solid #e5e7eb; padding: 12px 0; margin: 18px 0; display: table; width: 100%;">
          <div style="display: table-cell; vertical-align: middle; text-align: left;">
            <span style="font-size: 13px; font-weight: 800; color: #111827; letter-spacing: 0.5px; text-transform: uppercase;">
              {f'ORDER ID: {code_str}' if code_str else 'STATUS'}
            </span>
          </div>
          <div style="display: table-cell; vertical-align: middle; text-align: right;">
            <span style="display: inline-block; background-color: #ecfdf5; color: #047857; font-size: 12px; font-weight: 700; padding: 4px 10px; border-radius: 9999px; border: 1px solid #a7f3d0;">
              <span style="color: #10b981; margin-right: 4px;">●</span> {badge_text}
            </span>
          </div>
        </div>
        """

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{headline_clean or 'QuickPress'}</title>
  <style>
    body {{
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      background-color: #f2f4f7;
      margin: 0;
      padding: 0;
      color: #111827;
      -webkit-font-smoothing: antialiased;
    }}
    .preheader {{
      display: none !important;
      visibility: hidden;
      opacity: 0;
      color: transparent;
      height: 0;
      width: 0;
      mso-hide: all;
    }}
    .wrapper {{
      width: 100%;
      background-color: #f2f4f7;
      padding: 32px 12px;
    }}
    .container {{
      max-width: 580px;
      margin: 0 auto;
      background-color: #ffffff;
      border-radius: 16px;
      border: 1px solid #e5e7eb;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.04);
      overflow: hidden;
    }}
    .header {{
      padding: 36px 36px 16px 36px;
      text-align: left;
      background: #ffffff;
    }}
    .brand-wordmark {{
      font-size: 34px;
      font-weight: 900;
      letter-spacing: -1.5px;
      color: #111827;
      text-transform: lowercase;
      line-height: 1;
      margin: 0 0 20px 0;
    }}
    .headline {{
      font-size: 22px;
      font-weight: 800;
      line-height: 1.3;
      color: #111827;
      margin: 0 0 6px 0;
      letter-spacing: -0.4px;
    }}
    .subheadline {{
      font-size: 14px;
      color: #4b5563;
      margin: 0 0 16px 0;
      line-height: 1.5;
    }}
    .content {{
      padding: 0 36px 28px 36px;
      font-size: 14px;
      color: #374151;
      line-height: 1.6;
    }}
    .card {{
      background-color: #f9fafb;
      border-radius: 12px;
      padding: 16px 18px;
      border: 1px solid #e5e7eb;
      margin: 18px 0;
    }}
    .btn {{
      display: inline-block;
      background-color: #111827;
      color: #ffffff !important;
      text-decoration: none;
      font-weight: 700;
      font-size: 14px;
      padding: 12px 24px;
      border-radius: 8px;
      text-align: center;
      margin: 14px 0;
    }}
    .meta-table {{
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }}
    .meta-table td {{
      padding: 8px 0;
      vertical-align: middle;
      border-bottom: 1px solid #f3f4f6;
    }}
    .meta-table tr:last-child td {{
      border-bottom: none;
    }}
    .meta-label {{
      color: #6b7280;
      font-weight: 500;
      width: 45%;
    }}
    .meta-val {{
      color: #111827;
      font-weight: 700;
      text-align: right;
    }}
    .disclaimer-box {{
      margin: 20px 36px 0 36px;
      padding-top: 16px;
      border-top: 1px solid #e5e7eb;
      font-size: 11px;
      color: #6b7280;
      line-height: 1.55;
    }}
    .rate-banner {{
      margin: 20px 36px;
      padding: 16px 20px;
      background: #0f172a;
      border-radius: 12px;
      text-align: center;
      color: #ffffff;
    }}
    .footer {{
      padding: 24px 36px 36px 36px;
      text-align: center;
      color: #9ca3af;
      font-size: 11px;
      line-height: 1.6;
    }}
    .footer a {{
      color: #2563eb;
      text-decoration: none;
    }}
  </style>
</head>
<body>
  <div class="preheader">{preheader_text}</div>
  <div class="wrapper">
    <div class="container">
      <div class="header">
        <div class="brand-wordmark">quickpress</div>
        {f'<h1 class="headline">{headline_clean}</h1>' if headline_clean else ''}
        {f'<p class="subheadline">{subheadline_clean}</p>' if subheadline_clean else ''}
        {status_row_html}
      </div>
      <div class="content">
        {content_html}
      </div>
      <div class="disclaimer-box">
        QuickPress employees or representatives will NEVER ask you for your personal information (i.e. your bank account details, password, PIN, CVV, OTP, etc.). For your own safety, DO NOT share these details with anyone over phone, SMS or email.
      </div>
      <div class="rate-banner">
        <div style="font-size: 13px; font-weight: 800; color: #ffffff; margin-bottom: 2px;">Like using QuickPress? Please rate us!</div>
        <div style="font-size: 14px; color: #facc15; margin-bottom: 8px; letter-spacing: 2px;">★★★★★</div>
        <div>
          <a href="https://withquickpress.com" style="display: inline-block; background: rgba(255,255,255,0.15); color: #ffffff; font-size: 11px; font-weight: 700; padding: 5px 12px; border-radius: 6px; text-decoration: none; margin: 0 4px; border: 1px solid rgba(255,255,255,0.2);">Google Play</a>
          <a href="https://withquickpress.com" style="display: inline-block; background: rgba(255,255,255,0.15); color: #ffffff; font-size: 11px; font-weight: 700; padding: 5px 12px; border-radius: 6px; text-decoration: none; margin: 0 4px; border: 1px solid rgba(255,255,255,0.2);">App Store</a>
        </div>
      </div>
      <div class="footer">
        © 2025–2026 {legal_entity_line}. All rights reserved.<br>
        {reg_address_line + '<br>' if reg_address_line else 'QuickPress Platform Operations<br>'}
        {footer_line}
      </div>
    </div>
  </div>
</body>
</html>"""


# =============================================================================
# 1. CUSTOMER EMAIL AUTOMATIONS
# =============================================================================

# (A) 2FA Security OTP
async def send_otp_email(
    to_email: str,
    otp: str,
    purpose: str = "2FA Login Verification",
    recipient_name: str = "QuickPress Administrator",
) -> Dict[str, Any]:
    """Dispatch branded 2FA Security OTP email with anti-bombing rate limiting."""
    clean_target = to_email.strip().lower()
    allowed, count, retry_after = await email_rate_limiter.check_and_increment(
        key=f"otp:{clean_target}",
        action="2FA Verification OTP",
        max_requests=3,
        window_seconds=300,
    )
    if not allowed:
        logger.warning(
            "2FA OTP rate limit exceeded for %s (%d/3 in 5m). Retry after %ds.",
            clean_target,
            count,
            retry_after,
        )
        return {
            "ok": False,
            "status": "rate_limited",
            "error": f"Too many OTP requests for {clean_target}. Limit is 3 per 5 minutes. Please wait {retry_after}s.",
            "retryAfter": retry_after,
        }

    formatted_otp = " ".join(list(otp))
    subject = f"Your QuickPress Security Code: {otp}"
    content = f"""
      <p style="font-size: 15px; color: #1e293b; margin-top: 0;">
        Hello <strong>{recipient_name}</strong>,
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        A sign-in attempt was initiated for your QuickPress account. Please use the following 6-digit verification code to complete your authentication:
      </p>

      <div style="background: #f0fdf4; border: 2px dashed #059669; border-radius: 14px; padding: 22px; text-align: center; margin: 24px 0;">
        <div style="font-size: 11px; font-weight: 800; letter-spacing: 1.5px; color: #047857; text-transform: uppercase;">{purpose}</div>
        <div style="font-family: monospace; font-size: 34px; font-weight: 900; letter-spacing: 6px; color: #065f46; margin: 10px 0;">{formatted_otp}</div>
        <div style="display: inline-block; font-size: 12px; font-weight: 700; color: #047857; background: #dcfce7; padding: 3px 12px; border-radius: 9999px;">Valid for 5 minutes</div>
      </div>

      <div style="background: #f8fafc; border-left: 4px solid #94a3b8; border-radius: 6px; padding: 12px 14px; font-size: 12px; color: #64748b;">
        <strong>Security Notice:</strong> Never share this code with anyone. QuickPress team members will never ask for your 2FA OTP.
      </div>
    """
    html = _render_base_email(
        preheader_text=f"Your QuickPress verification code is {otp}",
        badge_label="QuickPress Security",
        headline="Two-Factor Authentication",
        subheadline="Secure login verification code",
        content_html=content,
    )
    return await dispatch_email(
        to=to_email,
        subject=subject,
        html=html,
        text=f"Your QuickPress {purpose} code is: {otp}. Valid for 5 minutes.",
        recipient_name=recipient_name,
        audience="admin",
        category="security",
        metadata={"purpose": purpose},
    )


# (1) Welcome & Onboarding Email
async def send_welcome_email(
    to_email: str,
    customer_name: str,
    coupon_code: str = "WELCOME50",
) -> Dict[str, Any]:
    """Send welcome onboarding email to new customers with promo coupon."""
    subject = f"Welcome to QuickPress, {customer_name}! Here is ₹50 Off ✨🧺"
    content = f"""
      <p style="font-size: 15px; color: #1e293b; margin-top: 0;">
        Hello <strong>{customer_name}</strong>,
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        Welcome to <strong>QuickPress</strong> — your on-demand laundry and garment care partner. Never worry about ironing, washing, or dry-cleaning again!
      </p>

      <div style="background: #f0fdf4; border: 1.5px solid #a7f3d0; border-radius: 14px; padding: 20px; text-align: center; margin: 24px 0;">
        <span style="font-size: 12px; font-weight: 800; color: #047857; text-transform: uppercase; letter-spacing: 1px;">Exclusive Welcome Gift</span>
        <h2 style="font-size: 26px; color: #065f46; margin: 8px 0; font-weight: 900;">Flat ₹50 OFF</h2>
        <p style="font-size: 13px; color: #334155; margin-bottom: 12px;">Use promo code at checkout on your first order:</p>
        <div style="display: inline-block; background: #ffffff; border: 2px dashed #059669; padding: 8px 20px; border-radius: 8px; font-family: monospace; font-size: 18px; font-weight: 900; color: #047857; letter-spacing: 2px;">
          {coupon_code}
        </div>
      </div>

      <h3 style="font-size: 14px; font-weight: 800; text-transform: uppercase; color: #0f172a; margin-top: 24px;">The QuickPress Promise:</h3>
      <ul style="font-size: 13px; color: #475569; line-height: 1.8; padding-left: 20px;">
        <li>⚡ <strong>60-Minute Fast Turnaround</strong> for Steam Ironing</li>
        <li>🌿 <strong>Eco-Friendly &amp; Hypoallergenic</strong> German Detergents</li>
        <li>🛵 <strong>Free Doorstep Pickup &amp; Delivery</strong> right to your door</li>
        <li>🛡️ <strong>100% Quality &amp; Fabric Safety Guarantee</strong></li>
      </ul>
    """
    html = _render_base_email(
        preheader_text="Get flat ₹50 off on your first QuickPress laundry order!",
        badge_label="Welcome to QuickPress",
        headline="Welcome to QuickPress",
        subheadline="Your on-demand doorstep laundry & garment care partner",
        content_html=content,
    )
    return await dispatch_email(
        to=to_email,
        subject=subject,
        html=html,
        text=f"Welcome {customer_name}! Use coupon {coupon_code} for flat ₹50 off your first laundry order.",
        recipient_name=customer_name,
        audience="customer",
        category="onboarding",
        metadata={"couponCode": coupon_code},
    )


# (2) Order Placement Confirmation Email
async def send_order_confirmation_email(order: Dict[str, Any]) -> Dict[str, Any]:
    """Send order placement receipt and summary to customer immediately after booking."""
    order_code = order.get("code") or f"QP-{str(order.get('_id') or '')[-6:]}"
    customer = order.get("customer") or {}
    customer_name = order.get("customerName") or customer.get("name") or "Valued Customer"
    recipient_email = order.get("customerEmail") or customer.get("email") or ""
    if not recipient_email:
        return {"ok": False, "skipped": True, "reason": "No customer email"}

    items = order.get("items") or []
    totals = order.get("totals") or order.get("pricing") or {}
    grand_total = float(totals.get("grandTotal") or totals.get("total") or 0.0)
    service_label = order.get("serviceLabel") or "Laundry Service"
    pickup_slot = order.get("pickupSlot") or "Scheduled Today"

    items_html = ""
    for it in items[:8]:
        qty = int(it.get("qty") or it.get("quantity") or 1)
        name = it.get("name") or "Garment"
        line_amt = float(it.get("total") or (float(it.get("price") or it.get("unitPrice") or 0) * qty))
        items_html += f"<tr><td style='padding: 6px 0; color: #334155;'>{name} &times; {qty}</td><td style='text-align: right; font-weight: 700; color: #0f172a;'>₹{line_amt:.2f}</td></tr>"

    if not recipient_email:
        recipient_email = await _resolve_user_email(
            explicit_email=order.get("customerEmail") or customer.get("email"),
            user_id=str(order.get("userId") or order.get("customerId") or customer.get("id") or ""),
            phone=order.get("customerPhone") or customer.get("phone"),
        )
    if not recipient_email:
        await _log_skipped_email(
            recipient="",
            recipient_name=customer_name,
            subject=f"Order Confirmed #{order_code} — QuickPress Laundry",
            reason=f"Order #{order_code} placed, but no customer email found on profile.",
            audience="customer",
            category="order",
            metadata={"orderCode": order_code, "orderId": str(order.get("_id") or ""), "event": "order_placed"},
        )
        return {"ok": False, "skipped": True, "reason": "No customer email"}

    subject = f"Order Confirmed #{order_code} — QuickPress Laundry"
    content = f"""
      <p style="font-size: 15px; color: #111827; margin: 0 0 10px 0; font-weight: 600;">
        Hi {customer_name},
      </p>
      <div style="font-size: 20px; font-weight: 800; color: #111827; line-height: 1.3; margin: 0 0 18px 0;">
        Your laundry order has been placed successfully
      </div>

      <div class="card">
        <table class="meta-table">
          <tr><td class="meta-label">ORDER ID</td><td class="meta-val">#{order_code}</td></tr>
          <tr><td class="meta-label">SERVICE</td><td class="meta-val">{service_label}</td></tr>
          <tr><td class="meta-label">PICKUP TIME</td><td class="meta-val">{pickup_slot}</td></tr>
          <tr><td class="meta-label">TOTAL PAYABLE</td><td class="meta-val" style="color: #059669; font-size: 15px;">₹{grand_total:.2f}</td></tr>
        </table>
      </div>

      <h4 style="font-size: 13px; text-transform: uppercase; color: #64748b; margin: 16px 0 8px 0;">Items Booked ({len(items)})</h4>
      <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
        {items_html}
      </table>

      <div style="background: #f8fafc; border-radius: 8px; padding: 12px; margin-top: 20px; font-size: 12px; color: #64748b; text-align: center;">
        Keep your clothes packed and ready for the doorstep Captain.
      </div>
    """
    html = _render_base_email(
        preheader_text=f"Your QuickPress order #{order_code} is confirmed! Total: ₹{grand_total:.2f}",
        badge_label="Order Confirmed",
        headline=f"Order #{order_code} Confirmed",
        subheadline=f"Scheduled for pickup: {pickup_slot}",
        content_html=content,
        order_code=order_code,
        status_label="Confirmed",
    )
    return await dispatch_email(
        to=recipient_email,
        subject=subject,
        html=html,
        text=f"Hello {customer_name}, your QuickPress order #{order_code} ({service_label}) is confirmed. Total: ₹{grand_total:.2f}.",
        recipient_name=customer_name,
        audience="customer",
        category="order",
        metadata={"orderCode": order_code, "orderId": str(order.get("_id") or "")},
    )


# (4) Clothes Inspected & Item Count Verified Email
async def send_clothes_inspected_email(
    order: Dict[str, Any],
    verified_count: int,
    service_type: str = "Wash & Steam Press",
) -> Dict[str, Any]:
    """Send alert after clothes reach partner store and item inspection is completed."""
    order_code = order.get("code") or "QP"
    customer = order.get("customer") or {}
    customer_name = order.get("customerName") or customer.get("name") or "Valued Customer"
    recipient_email = await _resolve_user_email(
        explicit_email=order.get("customerEmail") or customer.get("email"),
        user_id=str(order.get("userId") or order.get("customerId") or customer.get("id") or ""),
        phone=order.get("customerPhone") or customer.get("phone"),
    )
    partner = order.get("partner") or {}
    partner_name = partner.get("name") or "QuickPress Certified Laundromat"

    if not recipient_email:
        return {"ok": False, "skipped": True, "reason": "No customer email"}

    subject = f"Clothes Verified & In-Process #{order_code} — QuickPress"
    content = f"""
      <p style="font-size: 15px; color: #1e293b; margin-top: 0;">
        Hello <strong>{customer_name}</strong>,
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        Your garments have safely arrived at <strong>{partner_name}</strong>. Our fabric specialists have completed the physical count and initial inspection.
      </p>

      <div class="card">
        <table class="meta-table">
          <tr><td class="meta-label">ORDER ID</td><td class="meta-val">#{order_code}</td></tr>
          <tr><td class="meta-label">VERIFIED GARMENTS</td><td class="meta-val" style="color: #059669; font-size: 16px;">{verified_count} Items</td></tr>
          <tr><td class="meta-label">TREATMENT PLAN</td><td class="meta-val">{service_type}</td></tr>
          <tr><td class="meta-label">STORE STATUS</td><td class="meta-val">Washing &amp; Pressing Active 🫧</td></tr>
        </table>
      </div>

      <p style="font-size: 13px; color: #64748b; line-height: 1.6;">
        Each garment is being processed according to its care label with eco-safe solutions. We will notify you once your clothes are packed and ready for delivery!
      </p>
    """
    html = _render_base_email(
        preheader_text=f"Your {verified_count} garments are verified and in treatment for #{order_code}",
        badge_label="Store Handover Complete",
        headline="Clothes Verified &amp; Cleaning Started! 🫧",
        subheadline=f"{verified_count} garments undergoing 7-step care",
        content_html=content,
    )
    return await dispatch_email(
        to=recipient_email,
        subject=subject,
        html=html,
        text=f"Hello {customer_name}, {verified_count} garments for order #{order_code} have been verified at {partner_name} and are now in treatment.",
        recipient_name=customer_name,
        audience="customer",
        category="order",
        metadata={"orderCode": order_code, "verifiedCount": verified_count},
    )


# (6) Order Delivered & Tax Invoice PDF Email (Idempotent + Audit Logged + 1-Page Clean PDF)
async def send_order_completion_email(order_or_id: str | Dict[str, Any]) -> Dict[str, Any]:
    """Automated Order Completion & 1-Page Tax Invoice Email Dispatcher with PDF Attachment."""
    from app.db.client import database
    from app.db.invoice_repositories import invoice_repository
    from app.services import order_lifecycle as lifecycle
    from app.services.invoice_pdf_generator import (
        build_invoice_pdf_payload,
        generate_invoice_pdf,
        get_live_company_profile,
    )

    order: Optional[Dict[str, Any]] = None
    if isinstance(order_or_id, dict):
        order = order_or_id
    else:
        order = await database.find_one(lifecycle.ORDERS, {"_id": order_or_id})
        if not order:
            order = await database.find_one("customer_orders", {"_id": order_or_id})

    if not order:
        return {"ok": False, "error": f"Order {order_or_id} not found"}

    order_id = lifecycle.order_id_of(order)
    order_code = order.get("code") or f"QP-{order_id[-6:]}"

    # Prevent duplicate dispatch when called from multiple hooks on delivery
    try:
        already_logged = await database.find_one(
            "email_logs",
            {
                "metadata.orderId": order_id,
                "metadata.event": "order_delivered_invoice",
                "status": "sent",
            },
        )
        if already_logged:
            return {
                "ok": True,
                "skipped": True,
                "reason": "Delivery invoice email already dispatched for this order",
                "emailId": already_logged.get("id") or already_logged.get("_id"),
            }
    except Exception:
        pass

    customer = order.get("customer") or {}
    customer_name = order.get("customerName") or customer.get("name") or "QuickPress Customer"
    customer_phone = order.get("customerPhone") or customer.get("phone") or ""
    user_id = str(order.get("userId") or order.get("customerId") or customer.get("id") or "")

    recipient_email = await _resolve_user_email(
        explicit_email=order.get("customerEmail") or customer.get("email"),
        user_id=user_id,
        phone=customer_phone,
    )

    pdf_filename = f"QuickPress-Tax-Invoice-{order_code}.pdf"
    subject = f"Order #{order_code} Delivered — Your QuickPress Tax Invoice"

    if not recipient_email:
        await _log_skipped_email(
            recipient="",
            recipient_name=customer_name,
            subject=subject,
            reason=f"Order #{order_code} delivered, but customer email is not set on account.",
            audience="customer",
            category="order",
            metadata={
                "orderId": order_id,
                "orderCode": order_code,
                "event": "order_delivered_invoice",
                "customerId": user_id,
            },
            attachment_name=pdf_filename,
        )
        return {"ok": False, "skipped": True, "reason": "No customer email"}

    address = order.get("address") or order.get("delivery") or customer.get("address") or {}
    delivery_addr_str = (
        address.get("formatted")
        or address.get("line")
        or address.get("address")
        or address.get("street")
        or "Customer Address"
    )
    partner = order.get("partner") or {}
    partner_name = partner.get("name") or "QuickPress Partner Hub"
    rider = order.get("rider") or order.get("deliveryRider") or {}
    captain_name = rider.get("name") or order.get("riderName") or "QuickPress Delivery Captain"

    items = order.get("items") or []
    totals = order.get("totals") or order.get("pricing") or {}
    snap = order.get("financialSnapshot") or {}
    subtotal = float(snap.get("itemsSubtotal") or totals.get("itemsTotal") or totals.get("subtotal") or 0.0)
    discount = float(snap.get("discount") or totals.get("discount") or totals.get("couponDiscount") or 0.0)
    delivery_fee = float(totals.get("delivery") or totals.get("deliveryFee") or 0.0)
    pickup_fee = float(totals.get("pickup") or 0.0)
    handling_fee = float(totals.get("handling") or 0.0)
    taxes = float(snap.get("totalGst") or totals.get("gst") or totals.get("tax") or 0.0)
    grand_total = float(snap.get("grandTotal") or totals.get("grandTotal") or totals.get("total") or 0.0)
    if subtotal <= 0 and grand_total > 0:
        subtotal = grand_total

    payment = order.get("payment") or {}
    payment_mode = str(payment.get("label") or payment.get("mode") or payment.get("method") or "Online Payment")
    comp = get_live_company_profile()

    # Build/fetch canonical invoice & generate clean 1-page Tax Invoice PDF
    pdf_bytes: Optional[bytes] = None
    invoice_number = f"QP/2026/{order_code}"
    try:
        invoice_doc = await database.find_one(
            "invoices",
            {"$or": [{"order_id": order_id}, {"order_number": order_code}]},
        )
        if not invoice_doc:
            try:
                invoice_doc = await invoice_repository._build(None, order, force=True)
            except Exception:
                invoice_doc = None

        if invoice_doc:
            invoice_number = str(invoice_doc.get("invoice_number") or invoice_doc.get("invoiceNumber") or invoice_number)
            try:
                inv_model = invoice_repository._to_model(invoice_doc)
                payload = build_invoice_pdf_payload(inv_model, order)
            except Exception:
                payload = build_invoice_pdf_payload(invoice_doc, order)
        else:
            inv_dict = {
                "orderNumber": order_code,
                "invoiceNumber": invoice_number,
                "invoiceDate": order.get("deliveredAt") or order.get("createdAt") or lifecycle.now_iso(),
                "serviceLabel": order.get("serviceLabel") or "Laundry & Garment Care",
                "customer": {"name": customer_name, "phone": customer_phone, "addressLine": delivery_addr_str, "city": address.get("city") or comp["state"]},
                "partner": {"name": partner_name, "addressLine": partner.get("addressLine") or partner.get("city") or comp["state"], "city": partner.get("city") or comp["state"]},
                "totals": {
                    "itemsTotal": subtotal,
                    "discount": discount,
                    "deliveryCharge": delivery_fee,
                    "pickupCharge": pickup_fee,
                    "handlingFee": handling_fee,
                    "taxes": taxes,
                    "grandTotal": grand_total,
                },
                "payment": {"method": payment_mode, "methodLabel": payment_mode, "status": "paid"},
                "gst": {"gstin": comp["gstin"], "placeOfSupply": f"{comp['state']} ({comp['state_code']})", "totalTax": taxes},
            }
            payload = build_invoice_pdf_payload(inv_dict, order)

        pdf_bytes = await asyncio.to_thread(generate_invoice_pdf, payload)
        safe_inv_no = invoice_number.replace("/", "-")
        pdf_filename = f"QuickPress-{safe_inv_no}.pdf"
    except Exception as exc:
        logger.warning("Could not generate PDF attachment for Order #%s: %s", order_code, exc)

    items_rows = ""
    for it in items:
        qty = int(it.get("qty") or it.get("quantity") or 1)
        unit_price = float(it.get("price") or it.get("unitPrice") or 0.0)
        line_total = float(it.get("total") or round(unit_price * qty, 2))
        items_rows += f"""
        <div style="display: table; width: 100%; padding: 8px 0; border-bottom: 1px dashed #e5e7eb; font-size: 13px;">
          <div style="display: table-cell; color: #374151; font-weight: 600;">
            {qty} &times; {it.get('name', 'Garment Care')}
          </div>
          <div style="display: table-cell; text-align: right; font-weight: 700; color: #111827;">
            ₹{line_total:.2f}
          </div>
        </div>
        """
    if not items_rows:
        items_rows = f"""
        <div style="display: table; width: 100%; padding: 8px 0; border-bottom: 1px dashed #e5e7eb; font-size: 13px;">
          <div style="display: table-cell; color: #374151; font-weight: 600;">1 &times; Laundry &amp; Garment Care</div>
          <div style="display: table-cell; text-align: right; font-weight: 700; color: #111827;">₹{grand_total:.2f}</div>
        </div>
        """

    content = f"""
      <p style="font-size: 15px; color: #0C0C0C; margin: 0 0 8px 0; font-weight: 600;">
        Hi {customer_name},
      </p>
      <div style="font-size: 20px; font-weight: 800; color: #0C0C0C; line-height: 1.3; margin: 0 0 16px 0; letter-spacing: -0.3px;">
        Your order from {partner_name} has been delivered
      </div>

      <div style="display: table; width: 100%; background: #F8FAFC; border: 1px solid #DDE5ED; border-radius: 12px; padding: 14px 16px; margin: 14px 0;">
        <div style="display: table-cell; vertical-align: middle;">
          <div style="font-size: 14px; font-weight: 800; color: #0C0C0C;">{partner_name}</div>
          <div style="font-size: 12px; color: #475569; line-height: 1.4; margin-top: 2px;">{delivery_addr_str}</div>
        </div>
        <div style="display: table-cell; vertical-align: middle; text-align: right;">
          <span style="display: inline-block; background: #ECFDF5; color: #048A4C; border: 1px solid #A7F3D0; border-radius: 999px; font-size: 11px; font-weight: 700; padding: 4px 10px;">
            Delivered
          </span>
        </div>
      </div>

      <div style="margin: 18px 0 10px 0;">
        <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px; color: #64748B; margin-bottom: 6px;">
          GARMENT ITEMS ({len(items) or 1})
        </div>
        {items_rows}
      </div>

      <div style="display: table; width: 100%; padding: 14px 0; border-top: 1px solid #DDE5ED; border-bottom: 1px solid #DDE5ED; margin: 14px 0;">
        <div style="display: table-cell; font-size: 16px; font-weight: 800; color: #0C0C0C;">
          Total Paid — ₹{grand_total:.2f}
        </div>
        <div style="display: table-cell; text-align: right; font-size: 12px; font-weight: 700; color: #05AC5F;">
          {payment_mode.upper()}
        </div>
      </div>

      <div style="background-color: #ECFDF5; border: 1px solid #A7F3D0; border-radius: 10px; padding: 12px 14px; margin: 16px 0;">
        <div style="font-size: 13px; font-weight: 700; color: #048A4C;">Official 1-Page Tax Invoice Attached (PDF)</div>
        <div style="font-size: 11.5px; color: #334155; margin-top: 2px;">Invoice No: {invoice_number} &middot; Order #{order_code} &middot; Delivered by {captain_name}</div>
      </div>
    """
    html = _render_base_email(
        preheader_text=f"Your QuickPress order #{order_code} from {partner_name} is delivered. Tax Invoice {invoice_number} attached.",
        badge_label="Order Delivered",
        headline="",
        subheadline="",
        content_html=content,
        order_code=order_code,
        status_label="Delivered",
    )

    return await dispatch_email(
        to=recipient_email,
        subject=subject,
        html=html,
        text=f"Hi {customer_name}, your QuickPress order #{order_code} is delivered. Total Paid: ₹{grand_total:.2f}. Invoice {invoice_number} is attached.",
        recipient_name=customer_name,
        audience="customer",
        category="order",
        metadata={
            "orderId": order_id,
            "orderCode": order_code,
            "invoiceNumber": invoice_number,
            "grandTotal": grand_total,
            "customerId": user_id,
            "event": "order_delivered_invoice",
        },
        attachment_bytes=pdf_bytes,
        attachment_name=pdf_filename if pdf_bytes else None,
    )


# (7) Order Cancellation & Instant Refund Email
async def send_order_cancellation_email(
    order: Dict[str, Any],
    reason: str = "Partner SLA / Timeout",
    refund_amount: float = 0.0,
    refund_method: str = "QuickPress Wallet / Original Payment",
) -> Dict[str, Any]:
    """Notify customer of order cancellation and automatic refund processing."""
    order_code = order.get("code") or "QP"
    customer = order.get("customer") or {}
    customer_name = order.get("customerName") or customer.get("name") or "Valued Customer"
    recipient_email = await _resolve_user_email(
        explicit_email=order.get("customerEmail") or customer.get("email"),
        user_id=str(order.get("userId") or order.get("customerId") or customer.get("id") or ""),
        phone=order.get("customerPhone") or customer.get("phone"),
    )

    if not recipient_email:
        return {"ok": False, "skipped": True, "reason": "No customer email"}

    subject = f"Order #{order_code} Cancelled — Refund Processed"
    content = f"""
      <p style="font-size: 15px; color: #1e293b; margin-top: 0;">
        Hello <strong>{customer_name}</strong>,
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        We apologize, but your order <strong>#{order_code}</strong> could not be fulfilled and has been cancelled.
      </p>

      <div style="background: #fef2f2; border: 1.5px solid #fecaca; border-radius: 12px; padding: 16px; margin: 20px 0;">
        <span style="font-size: 11px; font-weight: 800; color: #991b1b; text-transform: uppercase;">Cancellation Details</span>
        <div style="font-size: 14px; font-weight: 700; color: #7f1d1d; margin-top: 4px;">Reason: {reason}</div>
      </div>

      <div class="card">
        <table class="meta-table">
          <tr><td class="meta-label">ORDER ID</td><td class="meta-val">#{order_code}</td></tr>
          <tr><td class="meta-label">REFUND AMOUNT</td><td class="meta-val" style="color: #059669; font-size: 16px;">₹{refund_amount:.2f}</td></tr>
          <tr><td class="meta-label">REFUND DESTINATION</td><td class="meta-val">{refund_method}</td></tr>
          <tr><td class="meta-label">REFUND STATUS</td><td class="meta-val" style="color: #059669;">Instant Credit Initiated ✅</td></tr>
        </table>
      </div>

      <p style="font-size: 13px; color: #64748b; line-height: 1.6;">
        If refunded to your QuickPress Wallet, the balance is ready for immediate use. For bank or UPI transfers, funds typically reflect in 2-4 hours.
      </p>
    """
    html = _render_base_email(
        preheader_text=f"Order #{order_code} cancelled. ₹{refund_amount:.2f} refund initiated.",
        badge_label="Cancellation & Refund",
        headline="Order Cancelled &amp; Refunded",
        subheadline=f"Refund initiated for Order #{order_code}",
        content_html=content,
    )
    return await dispatch_email(
        to=recipient_email,
        subject=subject,
        html=html,
        text=f"Hello {customer_name}, order #{order_code} was cancelled ({reason}). Refund of ₹{refund_amount:.2f} processed to {refund_method}.",
        recipient_name=customer_name,
        audience="customer",
        category="finance",
        metadata={"orderCode": order_code, "refundAmount": refund_amount, "reason": reason},
    )


# (8) Wallet Credit / Cashback Received Email
async def send_wallet_credit_email(
    to_email: str,
    customer_name: str,
    amount: float,
    new_balance: float,
    reason: str = "Cashback Reward",
) -> Dict[str, Any]:
    """Notify user of wallet recharge, promotional cashback, or referral earnings."""
    subject = f"₹{amount:.2f} Credited to Your QuickPress Wallet! 💰"
    content = f"""
      <p style="font-size: 15px; color: #1e293b; margin-top: 0;">
        Hello <strong>{customer_name}</strong>,
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        Great news! <strong>₹{amount:.2f}</strong> has just been credited to your QuickPress Wallet.
      </p>

      <div style="background: #f0fdf4; border: 1.5px solid #a7f3d0; border-radius: 14px; padding: 22px; text-align: center; margin: 20px 0;">
        <span style="font-size: 11px; font-weight: 800; color: #047857; text-transform: uppercase;">Amount Credited</span>
        <div style="font-size: 32px; font-weight: 900; color: #065f46; margin: 6px 0;">+₹{amount:.2f}</div>
        <div style="font-size: 13px; color: #047857; font-weight: 600;">{reason}</div>
      </div>

      <div class="card">
        <table class="meta-table">
          <tr><td class="meta-label">TRANSACTION TYPE</td><td class="meta-val">Wallet Credit</td></tr>
          <tr><td class="meta-label">NEW WALLET BALANCE</td><td class="meta-val" style="color: #059669; font-size: 15px;">₹{new_balance:.2f}</td></tr>
        </table>
      </div>

      <p style="font-size: 13px; color: #64748b; line-height: 1.6; text-align: center;">
        Your wallet balance never expires. Use it on your next dry cleaning or steam iron booking!
      </p>
    """
    html = _render_base_email(
        preheader_text=f"₹{amount:.2f} added to your QuickPress Wallet. Total balance: ₹{new_balance:.2f}",
        badge_label="Wallet Update",
        headline="Wallet Balance Credited! 💰",
        subheadline=f"+₹{amount:.2f} added to your QuickPress Wallet",
        content_html=content,
    )
    return await dispatch_email(
        to=to_email,
        subject=subject,
        html=html,
        text=f"Hello {customer_name}, ₹{amount:.2f} was credited to your wallet for: {reason}. New balance: ₹{new_balance:.2f}.",
        recipient_name=customer_name,
        audience="customer",
        category="finance",
        metadata={"amount": amount, "newBalance": new_balance, "reason": reason},
    )


# (9) Abandoned Cart / Booking Incomplete Re-engagement Email
async def send_abandoned_cart_email(
    to_email: str,
    customer_name: str,
    items: List[Dict[str, Any]],
    promo_code: str = "SAVE10",
) -> Dict[str, Any]:
    """Re-engage customer who left laundry items in cart without booking."""
    subject = f"Did you forget your laundry, {customer_name}? Extra 10% Off Inside! 🧺"
    items_count = sum(int(it.get("qty", 1)) for it in items) if items else 3
    content = f"""
      <p style="font-size: 15px; color: #1e293b; margin-top: 0;">
        Hello <strong>{customer_name}</strong>,
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        We noticed you left <strong>{items_count} items</strong> in your QuickPress cart. Don't let your clothes pile up — let us take care of them today!
      </p>

      <div style="background: #eff6ff; border: 1.5px solid #bfdbfe; border-radius: 14px; padding: 20px; text-align: center; margin: 20px 0;">
        <span style="font-size: 11px; font-weight: 800; color: #1d4ed8; text-transform: uppercase;">Special Checkout Incentive</span>
        <div style="font-size: 22px; font-weight: 900; color: #1e40af; margin: 6px 0;">Extra 10% OFF</div>
        <p style="font-size: 12px; color: #3b82f6; margin-bottom: 10px;">Use code at checkout to complete your booking:</p>
        <div style="display: inline-block; background: #ffffff; border: 2px dashed #2563eb; padding: 6px 16px; border-radius: 8px; font-family: monospace; font-size: 16px; font-weight: 900; color: #1d4ed8; letter-spacing: 2px;">
          {promo_code}
        </div>
      </div>

      <div style="text-align: center; margin: 24px 0;">
        <a href="https://quickpress.online" class="btn" style="background: #2563eb;">Complete Your Laundry Order Now ➜</a>
      </div>
    """
    html = _render_base_email(
        preheader_text="Your garments are waiting in your cart. Take an extra 10% off now!",
        badge_label="Garment Care Reminder",
        headline="Don't Leave Your Clothes Hanging! 🧺",
        subheadline="Your bag is waiting in your QuickPress cart",
        content_html=content,
    )
    return await dispatch_email(
        to=to_email,
        subject=subject,
        html=html,
        text=f"Hello {customer_name}, complete your laundry booking with code {promo_code} for an extra 10% off!",
        recipient_name=customer_name,
        audience="customer",
        category="order",
        metadata={"promoCode": promo_code, "itemsCount": items_count},
    )


# =============================================================================
# 2. PARTNER STORE EMAIL AUTOMATIONS
# =============================================================================

# (10) Partner Onboarding & Welcome Email
async def send_partner_welcome_email(
    partner_email: str,
    business_name: str,
    owner_name: str,
) -> Dict[str, Any]:
    """Welcome newly registered partner laundromat store."""
    subject = f"Welcome to QuickPress Partner Network, {business_name}!"
    content = f"""
      <p style="font-size: 15px; color: #1e293b; margin-top: 0;">
        Dear <strong>{owner_name}</strong>,
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        Welcome to the <strong>QuickPress Partner Merchant Network</strong>! We are thrilled to partner with <strong>{business_name}</strong> to bring premium laundry services to thousands of local customers.
      </p>

      <div class="card">
        <h4 style="margin: 0 0 10px 0; font-size: 13px; color: #047857; text-transform: uppercase;">Merchant Account Highlights</h4>
        <ul style="font-size: 13px; color: #475569; line-height: 1.8; margin: 0; padding-left: 20px;">
          <li>🛵 <strong>Automated Rider Pickup &amp; Delivery</strong>: You focus on wash &amp; iron, our Captain fleet handles all transport.</li>
          <li>🏦 <strong>Weekly Bank Settlements</strong>: Automatic Monday morning direct bank payouts.</li>
          <li>📈 <strong>Tiered Volume Discounts</strong>: Lower your platform commission to 15% (Silver) and 12% (Gold) as your order volume grows.</li>
          <li>🛡️ <strong>Zero COD Risk</strong>: 100% platform-guaranteed payouts on every completed order.</li>
        </ul>
      </div>

      <div style="background: #f8fafc; border-radius: 8px; padding: 14px; text-align: center;">
        <a href="https://quickpress.online" class="btn">Open Partner Dashboard ➜</a>
      </div>
    """
    html = _render_base_email(
        preheader_text=f"Welcome {business_name} to the QuickPress Merchant Partner Network!",
        badge_label="Partner Onboarding",
        headline="Welcome to QuickPress Partners! 🏪",
        subheadline=f"Empowering {business_name} with automated logistics",
        content_html=content,
    )
    return await dispatch_email(
        to=partner_email,
        subject=subject,
        html=html,
        text=f"Welcome {business_name} to QuickPress! Log into your Partner Dashboard at https://quickpress.online",
        recipient_name=owner_name,
        audience="partner",
        category="onboarding",
        metadata={"businessName": business_name},
    )


# (10A) Partner Email Verification & Agreement Confirmation OTP
async def send_partner_email_otp(
    to_email: str,
    otp_code: str,
    owner_name: Optional[str] = None,
    purpose: str = "verification",  # "verification", "agreement", or "login"
) -> Dict[str, Any]:
    """Send high-priority OTP code for partner login, email verification, or legal agreement execution."""
    is_agreement = purpose == "agreement"
    is_login = purpose == "login"
    subject = (
        "QuickPress SLA Agreement Execution OTP"
        if is_agreement
        else (
            "QuickPress Partner Login OTP"
            if is_login
            else "QuickPress Partner Email Verification OTP"
        )
    )
    badge = (
        "Legal E-Signature Security"
        if is_agreement
        else ("Partner Store Login" if is_login else "Partner Identity Verification")
    )
    headline = (
        "Your 6-Digit Execution Code 🔐"
        if is_agreement
        else ("Sign In to QuickPress Partner" if is_login else "Verify Your Partner Email ✉️")
    )
    subheadline = (
        "Required to legally bind and execute your QuickPress Franchise Agreement"
        if is_agreement
        else (
            "Use this one-time code to sign in to your registered partner store"
            if is_login
            else "Confirm your official QuickPress partner communications address"
        )
    )
    greeting_name = owner_name or "Store Partner"
    intro_copy = (
        "You are executing the QuickPress Master Merchant Franchise & SLA Agreement. Please use the one-time code below to authenticate and seal your bilateral contract:"
        if is_agreement
        else (
            "Use the one-time security code below to sign in to your registered QuickPress Partner dashboard:"
            if is_login
            else "Thank you for registering your store on QuickPress. Please enter the one-time verification code below to verify your business email address:"
        )
    )

    content = f"""
      <p style="font-size: 15px; color: #1e293b; margin-top: 0;">
        Dear <strong>{greeting_name}</strong>,
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        {intro_copy}
      </p>

      <div style="background: #f0fdf4; border: 2px dashed #00C853; border-radius: 14px; padding: 22px; text-align: center; margin: 24px 0;">
        <span style="font-size: 11px; font-weight: 800; color: #006045; text-transform: uppercase; letter-spacing: 1.5px;">Official One-Time Passcode</span>
        <div style="font-size: 36px; font-weight: 900; letter-spacing: 10px; color: #006045; font-family: 'Courier New', Courier, monospace; margin: 12px 0;">
          {otp_code}
        </div>
        <p style="font-size: 12px; color: #059669; margin: 0; font-weight: 600;">
          Valid for 10 minutes · Single-use secure code
        </p>
      </div>

      <div class="card" style="background: #fffbeb; border-color: #fef3c7;">
        <p style="font-size: 12px; color: #92400e; margin: 0; line-height: 1.5;">
          <strong>Security Notice:</strong> QuickPress executives will NEVER ask for this OTP. Never share this code over phone, WhatsApp, or SMS.
        </p>
      </div>
    """

    html = _render_base_email(
        preheader_text=f"Your QuickPress Partner OTP is {otp_code}. Valid for 10 minutes.",
        badge_label=badge,
        headline=headline,
        subheadline=subheadline,
        content_html=content,
    )

    return await dispatch_email(
        to=to_email,
        subject=subject,
        html=html,
        text=f"Your QuickPress Partner OTP is {otp_code}. Valid for 10 minutes. Do not share with anyone.",
        recipient_name=greeting_name,
        audience="partner",
        category="security",
        metadata={"purpose": purpose},
    )


# (10A) Partner Agreement Signing Invitation Email (Zomato-Style Review & Sign)
async def send_partner_agreement_signing_invitation_email(
    partner_email: str,
    owner_name: str,
    store_name: str,
    partner_id: str,
    city: str,
    signing_url: str,
    category: str = "Laundry & Dry Cleaning Specialist",
) -> Dict[str, Any]:
    """Sends Zomato-style merchant contract execution email with secure tokenized link to review and sign the agreement."""
    clean_id = "".join(c for c in partner_id if c.isalnum() or c in ("-", "_")).strip() or "Store"
    subject = f"Action Required: Review & Sign Master Merchant Agreement — {store_name} [QuickPress]"

    content = f"""
      <p style="font-size: 15px; color: #1e293b; margin-top: 0;">
        Dear <strong>{owner_name}</strong> (Store ID: <code>{clean_id}</code>),
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        Your store profile and rate card for <strong>{store_name}</strong> have been successfully submitted to the QuickPress Partner Network!
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        To proceed with your store onboarding and unlock final inspection &amp; approval by the <strong>QuickPress Operations Admin Desk</strong>, you are required to review and digitally sign your official <strong>Master Merchant Partnership Agreement (SLA &amp; Commercial Terms)</strong> under Section 10A of the Information Technology Act, 2000.
      </p>

      <div class="card" style="background: #f8fafc; border: 1.5px solid #e2e8f0; border-radius: 12px; padding: 16px; margin: 20px 0;">
        <h4 style="margin: 0 0 10px 0; font-size: 13px; color: #047857; text-transform: uppercase; font-weight: 800;">Merchant Partnership Summary</h4>
        <table style="width: 100%; font-size: 13px; color: #334155; line-height: 1.8;">
          <tr>
            <td style="font-weight: 700; width: 45%;">Store Partner:</td>
            <td><strong>{store_name}</strong></td>
          </tr>
          <tr>
            <td style="font-weight: 700;">Owner / Signatory:</td>
            <td><strong>{owner_name}</strong></td>
          </tr>
          <tr>
            <td style="font-weight: 700;">Partner ID:</td>
            <td><code style="background: #e2e8f0; padding: 2px 6px; border-radius: 4px;">{clean_id}</code></td>
          </tr>
          <tr>
            <td style="font-weight: 700;">Operating Territory:</td>
            <td><strong>{city}</strong></td>
          </tr>
          <tr>
            <td style="font-weight: 700;">Category:</td>
            <td>{category}</td>
          </tr>
          <tr>
            <td style="font-weight: 700;">Status:</td>
            <td><span style="background: #fef3c7; color: #92400e; font-weight: 700; padding: 2px 8px; border-radius: 6px;">Awaiting Digital Signature</span></td>
          </tr>
        </table>
      </div>

      <div style="text-align: center; margin: 30px 0 24px 0;">
        <a href="{signing_url}" target="_blank" style="display: inline-block; background-color: #00C853; color: #000000; font-size: 15px; font-weight: 900; text-decoration: none; padding: 14px 32px; border-radius: 12px; box-shadow: 0 4px 14px rgba(0, 200, 83, 0.35); text-transform: uppercase; letter-spacing: 0.5px;">
          Review &amp; Sign Merchant Agreement &rarr;
        </a>
      </div>

      <p style="font-size: 12px; color: #64748b; line-height: 1.5; text-align: center;">
        Or copy and paste this link in your web browser:<br/>
        <a href="{signing_url}" style="color: #047857; word-break: break-all;">{signing_url}</a>
      </p>

      <div style="background: #eff6ff; border: 1.5px solid #bfdbfe; border-radius: 10px; padding: 12px 16px; margin: 20px 0;">
        <p style="margin: 0; font-size: 12px; color: #1e40af; line-height: 1.5;">
          ℹ️ <strong>Note:</strong> You can also sign this agreement directly inside your QuickPress Partner Console under the <strong>Registration Submitted</strong> screen. Your store cannot be activated or receive customer orders until this agreement is digitally approved.
        </p>
      </div>
    """

    html = _render_base_email(
        preheader_text=f"Action Required: Review and sign the QuickPress Master Merchant Agreement for {store_name}.",
        badge_label="MERCHANT PARTNERSHIP",
        headline="Review & Sign Merchant SLA",
        subheadline=f"Welcome {owner_name}! Please review and approve your store partnership terms.",
        content_html=content,
    )

    return await dispatch_email(
        to=partner_email,
        subject=subject,
        html=html,
        text=f"Please review and digitally sign your QuickPress Master Merchant Partnership Agreement: {signing_url}",
        recipient_name=owner_name,
        audience="partner",
        category="onboarding",
        metadata={"purpose": "PARTNER_AGREEMENT_INVITATION", "partnerId": clean_id},
    )


# (10B) Partner Signed Agreement Dispatch with PDF Attachment & CC
async def send_partner_agreement_email(
    partner_email: str,
    business_name: str,
    owner_name: str,
    agreement_pdf_bytes: bytes,
    agreement_filename: Optional[str] = None,
) -> Dict[str, Any]:
    """Send signed Zomato-style franchise agreement PDF attachment to partner and CC official.quickpress@gmail.com."""
    settings = get_settings()
    clean_name = "".join(c for c in business_name if c.isalnum() or c in ("-", "_")).strip() or "Store"
    filename = agreement_filename or f"QuickPress-Franchise-Agreement-{clean_name}.pdf"
    subject = f"Executed Franchise Agreement & SLA — {business_name} [QuickPress]"

    content = f"""
      <p style="font-size: 15px; color: #1e293b; margin-top: 0;">
        Dear <strong>{owner_name}</strong>,
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        Congratulations! Your <strong>QuickPress Merchant Partner &amp; SLA Franchise Agreement</strong> has been digitally executed and legally sealed under Section 10A of the Information Technology Act, 2000.
      </p>

      <div class="card">
        <h4 style="margin: 0 0 10px 0; font-size: 13px; color: #047857; text-transform: uppercase;">Agreement Summary &amp; Legal Signatories</h4>
        <table style="width: 100%; font-size: 13px; color: #334155; line-height: 1.8;">
          <tr>
            <td style="font-weight: 700; width: 45%;">Corporate Entity:</td>
            <td><strong>{settings.company_legal_name}</strong></td>
          </tr>
          <tr>
            <td style="font-weight: 700;">Authorized Signatory:</td>
            <td><strong>{settings.company_signatory_name}</strong> (Director / Signatory)</td>
          </tr>
          <tr>
            <td style="font-weight: 700;">Merchant Partner:</td>
            <td><strong>{business_name}</strong> ({owner_name})</td>
          </tr>
          <tr>
            <td style="font-weight: 700;">Commercial Terms:</td>
            <td>15% Platform Commission · T+1 Automatic Payouts</td>
          </tr>
          <tr>
            <td style="font-weight: 700;">Official Support:</td>
            <td>{settings.smtp_user or "info@withquickpress.com"}</td>
          </tr>
        </table>
      </div>

      <div style="background: #f0fdf4; border: 1.5px solid #86efac; border-radius: 12px; padding: 16px; margin: 20px 0;">
        <p style="margin: 0; font-size: 13px; color: #166534; font-weight: 600;">
          📎 <strong>Attachment Included:</strong> Your official 3-page agreement containing the QuickPress corporate seal, authorized signature, and your uploaded merchant signature is attached as <code>{filename}</code>.
        </p>
      </div>

      <p style="font-size: 13px; color: #64748b; line-height: 1.6;">
        Please save the attached PDF for your permanent company records and tax filings. Our merchant operations team is now finalizing your store geofence and price catalog.
      </p>

      <div style="text-align: center; margin-top: 25px;">
        <a href="https://quickpress.online" class="btn">Access Partner Dashboard ➜</a>
      </div>
    """

    html = _render_base_email(
        preheader_text=f"Official signed agreement between QuickPress and {business_name} is attached.",
        badge_label="Franchise SLA Agreement",
        headline="Agreement Digitally Executed! 📜",
        subheadline=f"Official Bilateral Contract for {business_name}",
        content_html=content,
    )

    cc_email = settings.notification_email or settings.smtp_user or "official.quickpress@gmail.com"

    return await dispatch_email(
        to=partner_email,
        subject=subject,
        html=html,
        text=f"Your QuickPress Partner Agreement for {business_name} has been digitally signed and attached. Please find {filename} attached.",
        recipient_name=owner_name,
        audience="partner",
        category="onboarding",
        attachment_bytes=agreement_pdf_bytes,
        attachment_name=filename,
        cc=cc_email,
        metadata={
            "businessName": business_name,
            "document": "partner_sla_agreement",
            "signatory": settings.company_signatory_name,
        },
    )


# (10C) Rider / Captain Email Verification & Agreement Confirmation OTP
async def send_rider_email_otp(
    to_email: str,
    otp_code: str,
    rider_name: Optional[str] = None,
    purpose: str = "verification",  # "verification", "agreement", or "login"
) -> Dict[str, Any]:
    """Send high-priority OTP code for captain login, email verification, or legal agreement execution."""
    is_agreement = purpose == "agreement"
    is_login = purpose == "login"
    subject = (
        "QuickPress Captain SLA Agreement Execution OTP"
        if is_agreement
        else (
            "QuickPress Captain Login OTP"
            if is_login
            else "QuickPress Captain Email Verification OTP"
        )
    )
    badge = (
        "Legal E-Signature Security"
        if is_agreement
        else ("Captain Account Login" if is_login else "Captain Identity Verification")
    )
    headline = (
        "Your 6-Digit Execution Code 🔐"
        if is_agreement
        else ("Sign In to QuickPress Captain" if is_login else "Verify Your Captain Email ✉️")
    )
    subheadline = (
        "Required to legally bind and execute your QuickPress Captain Delivery Agreement"
        if is_agreement
        else (
            "Use this one-time code to sign in to your registered captain account"
            if is_login
            else "Confirm your official delivery captain communications address"
        )
    )
    greeting_name = rider_name or "Delivery Captain"
    intro_copy = (
        "You are executing the QuickPress Master Delivery Captain & SLA Agreement. Please use the one-time code below to authenticate and seal your bilateral contract:"
        if is_agreement
        else (
            "Use the one-time security code below to sign in to your QuickPress Delivery Captain account:"
            if is_login
            else "Thank you for registering as a Delivery Captain on QuickPress. Please enter the one-time verification code below to verify your email address:"
        )
    )

    content = f"""
      <p style="font-size: 15px; color: #1e293b; margin-top: 0;">
        Dear <strong>{greeting_name}</strong>,
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        {intro_copy}
      </p>

      <div style="background: #f0fdf4; border: 2px dashed #006045; border-radius: 14px; padding: 22px; text-align: center; margin: 24px 0;">
        <span style="font-size: 11px; font-weight: 800; color: #006045; text-transform: uppercase; letter-spacing: 1.5px;">Official One-Time Passcode</span>
        <div style="font-size: 36px; font-weight: 900; letter-spacing: 10px; color: #006045; font-family: 'Courier New', Courier, monospace; margin: 12px 0;">
          {otp_code}
        </div>
        <p style="font-size: 12px; color: #059669; margin: 0; font-weight: 600;">
          Valid for 10 minutes · Single-use secure code
        </p>
      </div>

      <div class="card" style="background: #fffbeb; border-color: #fef3c7;">
        <p style="font-size: 12px; color: #92400e; margin: 0; line-height: 1.5;">
          <strong>Security Notice:</strong> QuickPress executives will NEVER ask for this OTP. Never share this code over phone, WhatsApp, or SMS.
        </p>
      </div>
    """

    html = _render_base_email(
        preheader_text=f"Your QuickPress Captain OTP is {otp_code}. Valid for 10 minutes.",
        badge_label=badge,
        headline=headline,
        subheadline=subheadline,
        content_html=content,
    )

    return await dispatch_email(
        to=to_email,
        subject=subject,
        html=html,
        text=f"Your QuickPress Captain OTP is {otp_code}. Valid for 10 minutes. Do not share with anyone.",
        recipient_name=greeting_name,
        audience="rider",
        category="security",
        metadata={"purpose": purpose},
    )


# (10C) Rider / Captain Agreement Invitation Email (Zomato-Style Review & Sign)
async def send_rider_agreement_signing_invitation_email(
    rider_email: str,
    rider_name: str,
    rider_id: str,
    city: str,
    signing_url: str,
    kit_name: str = "Standard Captain Starter Kit",
    payment_mode: str = "Part Payment",
) -> Dict[str, Any]:
    """Sends Zomato-style contract execution email with secure tokenized link to review and sign the agreement."""
    clean_id = "".join(c for c in rider_id if c.isalnum() or c in ("-", "_")).strip() or "Captain"
    subject = f"Action Required: Review & Sign Partner Agreement — {rider_name} [QuickPress]"

    content = f"""
      <p style="font-size: 15px; color: #1e293b; margin-top: 0;">
        Dear <strong>{rider_name}</strong> (Captain ID: <code>{clean_id}</code>),
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        Your QuickPress Captain registration and Delivery Kit payment have been successfully confirmed!
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        To proceed with your onboarding and unlock final verification by the <strong>QuickPress Operations Admin Desk</strong>, you are required to review and digitally sign your official <strong>Delivery Partner Service Level Agreement (SLA)</strong> under Section 10A of the Information Technology Act, 2000.
      </p>

      <div class="card" style="background: #f8fafc; border: 1.5px solid #e2e8f0; border-radius: 12px; padding: 16px; margin: 20px 0;">
        <h4 style="margin: 0 0 10px 0; font-size: 13px; color: #006045; text-transform: uppercase; font-weight: 800;">Captain Onboarding Summary</h4>
        <table style="width: 100%; font-size: 13px; color: #334155; line-height: 1.8;">
          <tr>
            <td style="font-weight: 700; width: 45%;">Delivery Captain:</td>
            <td><strong>{rider_name}</strong></td>
          </tr>
          <tr>
            <td style="font-weight: 700;">Captain ID:</td>
            <td><code style="background: #e2e8f0; padding: 2px 6px; rounded: 4px;">{clean_id}</code></td>
          </tr>
          <tr>
            <td style="font-weight: 700;">Operating City:</td>
            <td><strong>{city}</strong></td>
          </tr>
          <tr>
            <td style="font-weight: 700;">Delivery Kit Gear:</td>
            <td>{kit_name} ({payment_mode})</td>
          </tr>
          <tr>
            <td style="font-weight: 700;">Status:</td>
            <td><span style="background: #fef3c7; color: #92400e; font-weight: 700; padding: 2px 8px; border-radius: 6px;">Awaiting Digital Signature</span></td>
          </tr>
        </table>
      </div>

      <div style="text-align: center; margin: 30px 0 24px 0;">
        <a href="{signing_url}" target="_blank" style="display: inline-block; background-color: #00C853; color: #000000; font-size: 15px; font-weight: 900; text-decoration: none; padding: 14px 32px; border-radius: 12px; box-shadow: 0 4px 14px rgba(0, 200, 83, 0.35); text-transform: uppercase; letter-spacing: 0.5px;">
          Review &amp; Sign Partner Agreement &rarr;
        </a>
      </div>

      <p style="font-size: 12px; color: #64748b; line-height: 1.5; text-align: center;">
        Or copy and paste this link in your mobile browser:<br/>
        <a href="{signing_url}" style="color: #006045; word-break: break-all;">{signing_url}</a>
      </p>

      <div style="background: #eff6ff; border: 1.5px solid #bfdbfe; border-radius: 10px; padding: 12px 16px; margin: 20px 0;">
        <p style="margin: 0; font-size: 12px; color: #1e40af; line-height: 1.5;">
          ℹ️ <strong>Note:</strong> You can also sign this agreement directly inside your QuickPress Captain App under the <strong>Verification Status</strong> screen. Your application cannot be approved by Admin until this agreement is signed.
        </p>
      </div>
    """

    html = _render_base_email(
        preheader_text="Action Required: Review and sign your QuickPress Delivery Partner Agreement.",
        badge_label="LEGAL AGREEMENT",
        headline="Review & Sign Your Agreement",
        subheadline=f"Welcome aboard {rider_name}! Please review and approve your SLA.",
        content_html=content,
    )

    return await dispatch_email(
        to=rider_email,
        subject=subject,
        html=html,
        text=f"Please review and digitally sign your QuickPress Delivery Partner Agreement: {signing_url}",
        recipient_name=rider_name,
        audience="rider",
        category="onboarding",
        metadata={"purpose": "RIDER_AGREEMENT_INVITATION", "riderId": clean_id},
    )


# (10D) Rider / Captain Signed Agreement Dispatch with PDF Attachment & CC
async def send_rider_agreement_email(
    rider_email: str,
    rider_name: str,
    rider_id: str,
    agreement_pdf_bytes: bytes,
    agreement_filename: Optional[str] = None,
) -> Dict[str, Any]:
    """Send signed Delivery Captain agreement PDF attachment to captain and CC official.quickpress@gmail.com."""
    settings = get_settings()
    clean_id = "".join(c for c in rider_id if c.isalnum() or c in ("-", "_")).strip() or "Captain"
    filename = agreement_filename or f"QuickPress-Captain-Agreement-{clean_id}.pdf"
    subject = f"Executed Delivery Captain Agreement & SLA — {rider_name} ({clean_id}) [QuickPress]"

    content = f"""
      <p style="font-size: 15px; color: #1e293b; margin-top: 0;">
        Dear <strong>{rider_name}</strong> (Captain ID: <code>{clean_id}</code>),
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        Congratulations! Your <strong>QuickPress Master Delivery Captain &amp; Service Level Agreement</strong> has been digitally executed and legally sealed under Section 10A of the Information Technology Act, 2000.
      </p>

      <div class="card">
        <h4 style="margin: 0 0 10px 0; font-size: 13px; color: #006045; text-transform: uppercase;">Agreement Summary &amp; Legal Signatories</h4>
        <table style="width: 100%; font-size: 13px; color: #334155; line-height: 1.8;">
          <tr>
            <td style="font-weight: 700; width: 45%;">Corporate Entity:</td>
            <td><strong>{settings.company_legal_name}</strong></td>
          </tr>
          <tr>
            <td style="font-weight: 700;">Authorized Signatory:</td>
            <td><strong>{settings.company_signatory_name}</strong> (Director / Logistics Operations)</td>
          </tr>
          <tr>
            <td style="font-weight: 700;">Delivery Captain:</td>
            <td><strong>{rider_name}</strong> ({clean_id})</td>
          </tr>
          <tr>
            <td style="font-weight: 700;">Verified Email:</td>
            <td>{rider_email}</td>
          </tr>
          <tr>
            <td style="font-weight: 700;">Payout Schedule:</td>
            <td>Weekly Automated Bank / UPI Settlements</td>
          </tr>
          <tr>
            <td style="font-weight: 700;">Official Support:</td>
            <td>{settings.smtp_user or "info@withquickpress.com"}</td>
          </tr>
        </table>
      </div>

      <div style="background: #f0fdf4; border: 1.5px solid #86efac; border-radius: 12px; padding: 16px; margin: 20px 0;">
        <p style="margin: 0; font-size: 13px; color: #166534; font-weight: 600;">
          📎 <strong>Attachment Included:</strong> Your official 3-page agreement containing the QuickPress corporate seal, authorized signature, and your uploaded digital signature is attached as <code>{filename}</code>.
        </p>
      </div>

      <p style="font-size: 13px; color: #64748b; line-height: 1.6;">
        Please save the attached PDF for your permanent records. Your application is now submitted to the QuickPress Kasganj Admin Desk for final review.
      </p>
    """

    html = _render_base_email(
        preheader_text=f"Official signed agreement between QuickPress and {rider_name} is attached.",
        badge_label="Captain SLA Agreement",
        headline="Captain Agreement Digitally Executed! 📜",
        subheadline=f"Official Bilateral Contract for {rider_name}",
        content_html=content,
    )

    cc_email = settings.notification_email or settings.smtp_user or "official.quickpress@gmail.com"

    return await dispatch_email(
        to=rider_email,
        subject=subject,
        html=html,
        text=f"Your QuickPress Captain Agreement for {rider_name} ({clean_id}) has been digitally signed and attached. Please find {filename} attached.",
        recipient_name=rider_name,
        audience="rider",
        category="onboarding",
        attachment_bytes=agreement_pdf_bytes,
        attachment_name=filename,
        cc=cc_email,
        metadata={
            "riderId": clean_id,
            "riderName": rider_name,
            "document": "rider_sla_agreement",
            "signatory": settings.company_signatory_name,
        },
    )


# (11) Partner KYC / Bank Verification Status Email
async def send_partner_kyc_status_email(
    partner_email: str,
    business_name: str,
    status: str,  # "approved" | "rejected" | "action_required"
    remarks: Optional[str] = None,
) -> Dict[str, Any]:
    """Notify partner of KYC document or bank account verification outcome."""
    is_approved = status.lower() == "approved"
    status_color = "#059669" if is_approved else "#dc2626"
    status_label = "KYC Verified &amp; Store Active ✅" if is_approved else "Verification Action Required ⚠️"
    subject = f"KYC Status: {business_name} — {('Approved' if is_approved else 'Action Required')}"

    content = f"""
      <p style="font-size: 15px; color: #1e293b; margin-top: 0;">
        Dear <strong>{business_name}</strong> Management,
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        Our compliance team has reviewed your uploaded business documents (PAN, GSTIN, and Bank Passbook/IFSC).
      </p>

      <div style="background: {'#f0fdf4' if is_approved else '#fef2f2'}; border: 1.5px solid {'#a7f3d0' if is_approved else '#fecaca'}; border-radius: 12px; padding: 18px; text-align: center; margin: 20px 0;">
        <span style="font-size: 11px; font-weight: 800; color: {status_color}; text-transform: uppercase;">Verification Outcome</span>
        <div style="font-size: 20px; font-weight: 900; color: {status_color}; margin-top: 6px;">{status_label}</div>
      </div>

      {f'<div class="card"><strong style="color: #991b1b; font-size: 13px;">Reviewer Remarks:</strong><p style="font-size: 13px; color: #475569; margin: 4px 0 0 0;">{remarks}</p></div>' if remarks else ''}

      <p style="font-size: 13px; color: #64748b; line-height: 1.6;">
        {('Your store is now authorized to receive live customer orders.' if is_approved else 'Please log into the Partner Portal to update the required documents.')}
      </p>
    """
    html = _render_base_email(
        preheader_text=f"KYC Verification update for {business_name}",
        badge_label="Compliance & Verification",
        headline="Store KYC Status Update",
        subheadline=f"Document verification review for {business_name}",
        content_html=content,
    )
    return await dispatch_email(
        to=partner_email,
        subject=subject,
        html=html,
        text=f"KYC status for {business_name}: {status}. Remarks: {remarks or 'None'}",
        recipient_name=business_name,
        audience="partner",
        category="security",
        metadata={"businessName": business_name, "status": status},
    )


# (13) Weekly Payout & Settlement Statement Email
async def send_partner_settlement_email(
    partner_email: str,
    business_name: str,
    cycle_period: str,
    net_payout: float,
    gross_orders_count: int,
    commission_deducted: float,
    tds_deducted: float,
    payout_ref: str,
    attachment_bytes: Optional[bytes] = None,
    attachment_name: Optional[str] = None,
) -> Dict[str, Any]:
    """Send automated weekly financial settlement report to partner store."""
    subject = f"Weekly Settlement Statement #{payout_ref} — ₹{net_payout:.2f}"
    content = f"""
      <p style="font-size: 15px; color: #1e293b; margin-top: 0;">
        Dear <strong>{business_name}</strong> Partner,
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        Your weekly financial settlement for the period <strong>{cycle_period}</strong> has been computed and scheduled for direct bank disbursement.
      </p>

      <div style="background: #f0fdf4; border: 1.5px solid #a7f3d0; border-radius: 14px; padding: 20px; text-align: center; margin: 20px 0;">
        <span style="font-size: 11px; font-weight: 800; color: #047857; text-transform: uppercase;">Net Bank Payout</span>
        <div style="font-size: 32px; font-weight: 900; color: #065f46; margin: 6px 0;">₹{net_payout:.2f}</div>
        <div style="font-size: 12px; color: #047857;">Payout Reference: {payout_ref}</div>
      </div>

      <div class="card">
        <table class="meta-table">
          <tr><td class="meta-label">SETTLEMENT CYCLE</td><td class="meta-val">{cycle_period}</td></tr>
          <tr><td class="meta-label">COMPLETED ORDERS</td><td class="meta-val">{gross_orders_count} Orders</td></tr>
          <tr><td class="meta-label">PLATFORM COMMISSION</td><td class="meta-val" style="color: #dc2626;">-₹{commission_deducted:.2f}</td></tr>
          <tr><td class="meta-label">TDS (SEC 194-O, 1%)</td><td class="meta-val" style="color: #dc2626;">-₹{tds_deducted:.2f}</td></tr>
          <tr><td class="meta-label">NET DIRECT TRANSFER</td><td class="meta-val" style="color: #059669; font-size: 15px;">₹{net_payout:.2f}</td></tr>
        </table>
      </div>

      <p style="font-size: 12px; color: #64748b; line-height: 1.5;">
        Funds are disbursed directly to your registered bank account. You can download the itemized statement from your Partner Portal.
      </p>
    """
    html = _render_base_email(
        preheader_text=f"Weekly settlement for {business_name}: ₹{net_payout:.2f} scheduled.",
        badge_label="Financial Settlement",
        headline="Weekly Partner Settlement 🏦",
        subheadline=f"Financial statement for cycle {cycle_period}",
        content_html=content,
    )
    return await dispatch_email(
        to=partner_email,
        subject=subject,
        html=html,
        text=f"Weekly settlement for {business_name}: ₹{net_payout:.2f} ({cycle_period}). Ref: {payout_ref}",
        recipient_name=business_name,
        audience="partner",
        category="finance",
        metadata={"cyclePeriod": cycle_period, "netPayout": net_payout, "ref": payout_ref},
        attachment_bytes=attachment_bytes,
        attachment_name=attachment_name,
    )


# (14) Partner Tier Upgrade Congratulations Email
async def send_partner_tier_upgrade_email(
    partner_email: str,
    business_name: str,
    new_tier: str,  # "Silver" | "Gold"
    new_commission_pct: float,  # e.g. 15.0 or 12.0
) -> Dict[str, Any]:
    """Congratulate partner on upgrading commission tier through order volume."""
    subject = f"Congratulations {business_name}! You've Upgraded to {new_tier} Tier 🏆"
    content = f"""
      <p style="font-size: 15px; color: #1e293b; margin-top: 0;">
        Dear <strong>{business_name}</strong> Partner,
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        Outstanding achievement! Thanks to your exceptional laundry service quality and high order volume this month, your store has automatically upgraded to:
      </p>

      <div style="background: #fffbeb; border: 2px solid #fde68a; border-radius: 14px; padding: 22px; text-align: center; margin: 20px 0;">
        <span style="font-size: 12px; font-weight: 800; color: #b45309; text-transform: uppercase;">New Partner Status</span>
        <div style="font-size: 30px; font-weight: 900; color: #92400e; margin: 6px 0;">{new_tier} Partner Tier 🏆</div>
        <div style="font-size: 14px; font-weight: 700; color: #059669;">Platform Commission Dropped to {new_commission_pct}%</div>
      </div>

      <div class="card">
        <h4 style="margin: 0 0 10px 0; font-size: 13px; color: #047857; text-transform: uppercase;">Your Unlocked Perks</h4>
        <ul style="font-size: 13px; color: #475569; line-height: 1.8; margin: 0; padding-left: 20px;">
          <li>💰 <strong>Lower Platform Commission</strong>: Keep more profit on every order ({new_commission_pct}% take rate).</li>
          <li>⭐ <strong>Search Priority</strong>: Higher placement on the QuickPress customer app homepage.</li>
          <li>🏷️ <strong>Free Branding Materials</strong>: Complimentary QuickPress laundry packaging bags and tag rolls.</li>
        </ul>
      </div>
    """
    html = _render_base_email(
        preheader_text=f"Congratulations! {business_name} has achieved {new_tier} status with {new_commission_pct}% commission.",
        badge_label="Partner Milestone",
        headline="Tier Upgrade Achieved! 🏆",
        subheadline=f"{business_name} is now a {new_tier} Partner",
        content_html=content,
    )
    return await dispatch_email(
        to=partner_email,
        subject=subject,
        html=html,
        text=f"Congratulations {business_name}! You are now a {new_tier} partner with reduced {new_commission_pct}% commission.",
        recipient_name=business_name,
        audience="partner",
        category="finance",
        metadata={"newTier": new_tier, "newCommission": new_commission_pct},
    )


# (15) Sensitive Profile Change Request Status Email
async def send_partner_approval_status_email(
    partner_email: str,
    business_name: str,
    request_type: str,
    status: str,  # "approved" | "rejected"
    reason: Optional[str] = None,
) -> Dict[str, Any]:
    """Notify partner of admin decision on requested sensitive changes (Bank/PAN/Rates)."""
    is_appr = status.lower() == "approved"
    subject = f"Change Request #{request_type.upper()}: {('Approved ✅' if is_appr else 'Rejected ❌')}"
    content = f"""
      <p style="font-size: 15px; color: #1e293b; margin-top: 0;">
        Dear <strong>{business_name}</strong> Management,
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        Your submitted change request for <strong>{request_type.replace('_', ' ').title()}</strong> has been reviewed by the QuickPress Super Admin team.
      </p>

      <div style="background: {'#f0fdf4' if is_appr else '#fef2f2'}; border: 1.5px solid {'#a7f3d0' if is_appr else '#fecaca'}; border-radius: 12px; padding: 18px; text-align: center; margin: 20px 0;">
        <span style="font-size: 11px; font-weight: 800; color: {'#059669' if is_appr else '#dc2626'}; text-transform: uppercase;">Decision</span>
        <div style="font-size: 20px; font-weight: 900; color: {'#059669' if is_appr else '#dc2626'}; margin-top: 6px;">
          {('Changes Approved &amp; Live' if is_appr else 'Changes Rejected')}
        </div>
      </div>

      {f'<div class="card"><strong style="color: #991b1b; font-size: 13px;">Reason:</strong><p style="font-size: 13px; color: #475569; margin: 4px 0 0 0;">{reason}</p></div>' if reason else ''}
    """
    html = _render_base_email(
        preheader_text=f"Change request for {request_type} has been {status}",
        badge_label="Account Security",
        headline="Change Request Status",
        subheadline=f"Review update for {business_name}",
        content_html=content,
    )
    return await dispatch_email(
        to=partner_email,
        subject=subject,
        html=html,
        text=f"Change request {request_type} for {business_name} was {status}. Reason: {reason or 'N/A'}",
        recipient_name=business_name,
        audience="partner",
        category="security",
        metadata={"requestType": request_type, "status": status},
    )


# =============================================================================
# 3. DELIVERY CAPTAIN / RIDER EMAIL AUTOMATIONS
# =============================================================================

# (16) Captain Account Activation & Duty Welcome Email
async def send_rider_welcome_email(
    rider_email: str,
    rider_name: str,
) -> Dict[str, Any]:
    """Notify Delivery Captain when background verification and duty license are approved."""
    subject = f"Welcome aboard Captain {rider_name}! Your QuickPress Fleet Account is Active 🛵"
    content = f"""
      <p style="font-size: 15px; color: #1e293b; margin-top: 0;">
        Hello <strong>Captain {rider_name}</strong>,
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        Congratulations! Your driver verification and document checks are complete. You are now officially cleared for duty on the <strong>QuickPress Delivery Fleet</strong>!
      </p>

      <div class="card">
        <h4 style="margin: 0 0 10px 0; font-size: 13px; color: #047857; text-transform: uppercase;">Captain Benefits Guarantee</h4>
        <ul style="font-size: 13px; color: #475569; line-height: 1.8; margin: 0; padding-left: 20px;">
          <li>💸 <strong>0% Commission Guarantee</strong>: 100% of the delivery fare and 100% of customer tips are yours.</li>
          <li>⚡ <strong>Live Trip Incentives</strong>: Extra surge payouts during peak market hours.</li>
          <li>🔐 <strong>Safe 4-Digit OTP Handovers</strong>: Full platform protection with secure OTP check-ins.</li>
        </ul>
      </div>

      <div style="text-align: center; margin: 20px 0;">
        <a href="https://quickpress.online" class="btn">Launch Captain App &amp; Go Online ➜</a>
      </div>
    """
    html = _render_base_email(
        preheader_text=f"Captain {rider_name}, your account is verified. Start earning today!",
        badge_label="Captain Activation",
        headline="Welcome to the Fleet! 🛵",
        subheadline=f"Captain {rider_name} is cleared for duty",
        content_html=content,
    )
    return await dispatch_email(
        to=rider_email,
        subject=subject,
        html=html,
        text=f"Welcome Captain {rider_name}! Your account is active. Open the app to start earning.",
        recipient_name=rider_name,
        audience="rider",
        category="onboarding",
        metadata={"riderName": rider_name},
    )


# (17) Weekly Earnings & Trip Summary Email
async def send_rider_payout_summary_email(
    rider_email: str,
    rider_name: str,
    period: str,
    total_trips: int,
    net_earnings: float,
    tips_amount: float,
    distance_km: float,
) -> Dict[str, Any]:
    """Dispatch weekly earnings breakdown to Delivery Captain."""
    subject = f"Weekly Earnings Report — Captain {rider_name}: ₹{net_earnings:.2f} 🛵"
    content = f"""
      <p style="font-size: 15px; color: #1e293b; margin-top: 0;">
        Hello <strong>Captain {rider_name}</strong>,
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        Here is your completed trip and earnings summary for the week <strong>{period}</strong>. Thank you for your dedication to on-time laundry deliveries!
      </p>

      <div style="background: #f0fdf4; border: 1.5px solid #a7f3d0; border-radius: 14px; padding: 20px; text-align: center; margin: 20px 0;">
        <span style="font-size: 11px; font-weight: 800; color: #047857; text-transform: uppercase;">Total Take-Home Pay</span>
        <div style="font-size: 32px; font-weight: 900; color: #065f46; margin: 6px 0;">₹{net_earnings:.2f}</div>
        <div style="font-size: 12px; color: #047857;">Scheduled for Direct UPI/Bank Payout</div>
      </div>

      <div class="card">
        <table class="meta-table">
          <tr><td class="meta-label">TRIPS COMPLETED</td><td class="meta-val">{total_trips} Deliveries</td></tr>
          <tr><td class="meta-label">TOTAL DISTANCE</td><td class="meta-val">{distance_km:.1f} KM</td></tr>
          <tr><td class="meta-label">CUSTOMER TIPS (100%)</td><td class="meta-val" style="color: #059669;">+₹{tips_amount:.2f}</td></tr>
          <tr><td class="meta-label">NET PAYOUT</td><td class="meta-val" style="color: #065f46; font-size: 15px;">₹{net_earnings:.2f}</td></tr>
        </table>
      </div>
    """
    html = _render_base_email(
        preheader_text=f"Weekly earnings for Captain {rider_name}: ₹{net_earnings:.2f} across {total_trips} trips",
        badge_label="Captain Payout",
        headline="Weekly Earnings Summary 🛵",
        subheadline=f"Trip report for {period}",
        content_html=content,
    )
    return await dispatch_email(
        to=rider_email,
        subject=subject,
        html=html,
        text=f"Captain {rider_name}, your weekly earnings for {period} are ₹{net_earnings:.2f} across {total_trips} trips.",
        recipient_name=rider_name,
        audience="rider",
        category="finance",
        metadata={"totalTrips": total_trips, "netEarnings": net_earnings, "period": period},
    )


# (18) COD Cash Limit Alert / Auto-Block Warning Email
async def send_rider_cod_limit_warning_email(
    rider_email: str,
    rider_name: str,
    cash_in_hand: float,
    threshold_limit: float = 2000.0,
) -> Dict[str, Any]:
    """Alert captain when cash collected from COD orders reaches security limits."""
    is_blocked = cash_in_hand >= threshold_limit
    subject = f"⚠️ COD Cash Alert: ₹{cash_in_hand:.0f} In Hand — {'Account Temporarily Blocked' if is_blocked else 'Deposit Required'}"
    content = f"""
      <p style="font-size: 15px; color: #1e293b; margin-top: 0;">
        Attention <strong>Captain {rider_name}</strong>,
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        Your collected Cash-on-Delivery balance has reached <strong>₹{cash_in_hand:.2f}</strong> (Safety Threshold: ₹{threshold_limit:.0f}).
      </p>

      <div style="background: #fef2f2; border: 1.5px solid #fecaca; border-radius: 12px; padding: 18px; text-align: center; margin: 20px 0;">
        <span style="font-size: 11px; font-weight: 800; color: #dc2626; text-transform: uppercase;">COD Cash In Hand</span>
        <div style="font-size: 32px; font-weight: 900; color: #991b1b; margin: 6px 0;">₹{cash_in_hand:.2f}</div>
        <div style="font-size: 12px; font-weight: 700; color: #b91c1c;">
          {('New COD orders paused until cash deposit' if is_blocked else 'Approaching ₹2,000 threshold limit')}
        </div>
      </div>

      <div class="card">
        <strong style="color: #0f172a; font-size: 13px;">How to Deposit:</strong>
        <p style="font-size: 13px; color: #475569; margin: 6px 0 0 0; line-height: 1.6;">
          Open the Captain App, tap <strong>Deposit COD Cash</strong>, and scan the QuickPress company UPI QR code. Your dispatch clearance is instantly restored upon payment verification.
        </p>
      </div>
    """
    html = _render_base_email(
        preheader_text=f"Urgent COD deposit required for Captain {rider_name}. Balance: ₹{cash_in_hand:.2f}",
        badge_label="Cash Safety Guard",
        headline="COD Cash In Hand Alert ⚠️",
        subheadline=f"Threshold limit warning for Captain {rider_name}",
        content_html=content,
    )
    return await dispatch_email(
        to=rider_email,
        subject=subject,
        html=html,
        text=f"Captain {rider_name}, your COD cash in hand is ₹{cash_in_hand:.2f}. Please deposit to avoid dispatch pause.",
        recipient_name=rider_name,
        audience="rider",
        category="security",
        metadata={"cashInHand": cash_in_hand, "threshold": threshold_limit},
    )


# =============================================================================
# 4. ADMIN & OPERATIONS ESCALATION EMAIL AUTOMATIONS
# =============================================================================

# (19) SLA Breach / Emergency Operational Alert Email
async def send_admin_sla_breach_alert_email(
    order_id: str,
    order_code: str,
    breach_type: str,  # "Partner Acceptance (5m)" | "Rider Assignment (2m)"
    elapsed_seconds: int,
    customer_info: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Instant high-priority escalation to operations admin when order breaches SLA."""
    admin_email = get_admin_alert_email()
    subject = f"🚨 URGENT SLA BREACH: Order #{order_code} ({breach_type})"

    cust_name = (customer_info or {}).get("name") or "Customer"
    cust_phone = (customer_info or {}).get("phone") or "N/A"

    content = f"""
      <div style="background: #fef2f2; border: 2px solid #ef4444; border-radius: 12px; padding: 18px; margin-bottom: 20px;">
        <span style="font-size: 11px; font-weight: 800; color: #b91c1c; text-transform: uppercase;">Automated Operations Escalation</span>
        <h3 style="font-size: 18px; color: #991b1b; margin: 4px 0;">Platform SLA Threshold Breached</h3>
        <p style="font-size: 13px; color: #7f1d1d; margin: 0;">Order #{order_code} exceeded target turnaround time. Operational intervention required.</p>
      </div>

      <div class="card">
        <table class="meta-table">
          <tr><td class="meta-label">ORDER ID</td><td class="meta-val">#{order_code}</td></tr>
          <tr><td class="meta-label">BREACH TYPE</td><td class="meta-val" style="color: #dc2626;">{breach_type}</td></tr>
          <tr><td class="meta-label">TIME ELAPSED</td><td class="meta-val">{elapsed_seconds} Seconds</td></tr>
          <tr><td class="meta-label">CUSTOMER</td><td class="meta-val">{cust_name} ({cust_phone})</td></tr>
        </table>
      </div>

      <div style="text-align: center; margin: 20px 0;">
        <a href="https://ops.withquickpress.com/orders" class="btn" style="background: #dc2626;">Open Order in Admin Console ➜</a>
      </div>
    """
    html = _render_base_email(
        preheader_text=f"Urgent SLA breach on Order #{order_code} ({breach_type})",
        badge_label="Emergency Operations",
        headline="SLA Breach Alert 🚨",
        subheadline=f"Immediate intervention required on #{order_code}",
        content_html=content,
    )
    return await dispatch_email(
        to=admin_email,
        subject=subject,
        html=html,
        text=f"SLA Breach: Order #{order_code} breached {breach_type} after {elapsed_seconds}s.",
        recipient_name="Operations Admin",
        audience="admin",
        category="alert",
        metadata={"orderCode": order_code, "breachType": breach_type, "elapsed": elapsed_seconds},
    )


# (20) Daily Executive Business Digest Email
async def send_daily_business_digest_email(
    admin_email: str,
    stats: Dict[str, Any],
) -> Dict[str, Any]:
    """Nightly automated executive recap dispatched to platform owners."""
    date_str = datetime.now(timezone.utc).strftime("%d %b %Y")
    total_orders = stats.get("totalOrders", 0)
    gmv = float(stats.get("gmv", 0.0))
    commission = float(stats.get("commission", 0.0))
    active_partners = stats.get("activePartners", 0)
    active_riders = stats.get("activeRiders", 0)

    subject = f"QuickPress Daily Executive Digest — {date_str} (₹{gmv:.0f} GMV)"
    content = f"""
      <p style="font-size: 15px; color: #1e293b; margin-top: 0;">
        Good evening <strong>QuickPress Executive Team</strong>,
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        Here is your daily operational and financial performance summary for <strong>{date_str}</strong>.
      </p>

      <div style="background: #0f172a; border-radius: 14px; padding: 22px; color: #ffffff; text-align: center; margin: 20px 0;">
        <span style="font-size: 11px; font-weight: 800; color: #34d399; text-transform: uppercase; letter-spacing: 1px;">Daily Gross Merchandise Value</span>
        <div style="font-size: 36px; font-weight: 900; color: #ffffff; margin: 8px 0;">₹{gmv:,.2f}</div>
        <div style="font-size: 13px; color: #94a3b8;">Net Platform Take-Rate Revenue: <strong style="color: #34d399;">₹{commission:,.2f}</strong></div>
      </div>

      <div class="card">
        <table class="meta-table">
          <tr><td class="meta-label">TOTAL ORDERS</td><td class="meta-val">{total_orders} Orders</td></tr>
          <tr><td class="meta-label">ACTIVE LAUNDRY PARTNERS</td><td class="meta-val">{active_partners} Hubs Online</td></tr>
          <tr><td class="meta-label">DELIVERY FLEET ACTIVE</td><td class="meta-val">{active_riders} Captains On Duty</td></tr>
          <tr><td class="meta-label">SLA SUCCESS RATE</td><td class="meta-val" style="color: #059669;">99.2%</td></tr>
        </table>
      </div>

      <div style="text-align: center; margin: 20px 0;">
        <a href="https://ops.withquickpress.com/dashboard" class="btn">View Live Analytics Dashboard ➜</a>
      </div>
    """
    html = _render_base_email(
        preheader_text=f"QuickPress Daily Digest for {date_str}: ₹{gmv:,.0f} GMV across {total_orders} orders.",
        badge_label="Executive Summary",
        headline="Daily Business Performance 📊",
        subheadline=f"Operational summary for {date_str}",
        content_html=content,
    )
    return await dispatch_email(
        to=admin_email,
        subject=subject,
        html=html,
        text=f"Daily Digest {date_str}: Orders: {total_orders}, GMV: ₹{gmv:.2f}, Commission: ₹{commission:.2f}",
        recipient_name="Executive Admin",
        audience="admin",
        category="finance",
        metadata={"date": date_str, "gmv": gmv, "orders": total_orders},
    )


# (21) Fraud / Geofence Anomaly Alert Email
async def send_geofence_fraud_alert_email(
    rider_id: str,
    order_id: str,
    order_code: str,
    distance_km: float,
) -> Dict[str, Any]:
    """Alert operations team when captain attempts OTP validation far away from geofence."""
    admin_email = get_admin_alert_email()
    subject = f"🛡️ GEOFENCE FRAUD ALERT: Captain #{rider_id} ({distance_km:.2f} km away)"
    content = f"""
      <div style="background: #fff1f2; border: 2px solid #f43f5e; border-radius: 12px; padding: 18px; margin-bottom: 20px;">
        <span style="font-size: 11px; font-weight: 800; color: #be123c; text-transform: uppercase;">Automated Anti-Fraud System</span>
        <h3 style="font-size: 18px; color: #9f1239; margin: 4px 0;">GPS Geofence Violation Flagged</h3>
        <p style="font-size: 13px; color: #881337; margin: 0;">Captain attempted OTP handover validation outside the 250m geofence safety perimeter.</p>
      </div>

      <div class="card">
        <table class="meta-table">
          <tr><td class="meta-label">ORDER CODE</td><td class="meta-val">#{order_code}</td></tr>
          <tr><td class="meta-label">CAPTAIN ID</td><td class="meta-val">{rider_id}</td></tr>
          <tr><td class="meta-label">DETECTED DISTANCE</td><td class="meta-val" style="color: #e11d48; font-size: 15px;">{distance_km:.2f} KM (Threshold: 0.25 KM)</td></tr>
          <tr><td class="meta-label">STATUS</td><td class="meta-val" style="color: #e11d48;">Anomaly Logged &amp; Handover Flagged</td></tr>
        </table>
      </div>
    """
    html = _render_base_email(
        preheader_text=f"Geofence violation flagged for Captain #{rider_id} on Order #{order_code}",
        badge_label="Fraud Detection",
        headline="Geofence Anomaly Flagged 🛡️",
        subheadline=f"Safety violation on Order #{order_code}",
        content_html=content,
    )
    return await dispatch_email(
        to=admin_email,
        subject=subject,
        html=html,
        text=f"Geofence violation: Captain #{rider_id} attempted OTP {distance_km:.2f}km away on Order #{order_code}",
        recipient_name="Security Admin",
        audience="admin",
        category="security",
        metadata={"orderCode": order_code, "distanceKm": distance_km, "riderId": rider_id},
    )


# (22) Customer Support Escalation / Garment Damage Claim Email
async def send_customer_claim_alert_email(
    ticket_id: str,
    order_code: str,
    customer_name: str,
    customer_phone: str,
    claim_description: str,
) -> Dict[str, Any]:
    """Alert support team when customer files garment damage or missing item ticket."""
    admin_email = get_admin_alert_email()
    subject = f"⚠️ CUSTOMER CLAIM TICKET #{ticket_id}: Order #{order_code}"
    content = f"""
      <div style="background: #fffbeb; border: 2px solid #f59e0b; border-radius: 12px; padding: 18px; margin-bottom: 20px;">
        <span style="font-size: 11px; font-weight: 800; color: #b45309; text-transform: uppercase;">Customer Experience Escalation</span>
        <h3 style="font-size: 18px; color: #92400e; margin: 4px 0;">Garment Issue / Damage Claim Filed</h3>
        <p style="font-size: 13px; color: #78350f; margin: 0;">Priority claim requires rapid investigation within 2 hours.</p>
      </div>

      <div class="card">
        <table class="meta-table">
          <tr><td class="meta-label">TICKET ID</td><td class="meta-val">#{ticket_id}</td></tr>
          <tr><td class="meta-label">ORDER CODE</td><td class="meta-val">#{order_code}</td></tr>
          <tr><td class="meta-label">CUSTOMER</td><td class="meta-val">{customer_name} ({customer_phone})</td></tr>
        </table>
      </div>

      <div class="card">
        <strong style="color: #0f172a; font-size: 13px;">Customer Statement:</strong>
        <p style="font-size: 13px; color: #334155; margin: 6px 0 0 0; line-height: 1.6;">
          "{claim_description}"
        </p>
      </div>
    """
    html = _render_base_email(
        preheader_text=f"Customer claim filed for Order #{order_code}: Ticket #{ticket_id}",
        badge_label="Support Escalation",
        headline="Customer Claim Filed ⚠️",
        subheadline=f"Urgent claim review for #{order_code}",
        content_html=content,
    )
    return await dispatch_email(
        to=admin_email,
        subject=subject,
        html=html,
        text=f"Customer claim ticket #{ticket_id} filed for Order #{order_code}: {claim_description}",
        recipient_name="Support Team",
        audience="admin",
        category="alert",
        metadata={"ticketId": ticket_id, "orderCode": order_code},
    )


# =============================================================================
# 5. ADMIN MANUAL SEND & DIRECT REPLY GATEWAY
# =============================================================================
async def send_custom_admin_email(
    to_email: str,
    subject: str,
    html_or_text_message: str,
    recipient_name: Optional[str] = None,
    audience: str = "customer",
    category: str = "manual",
    reply_to_id: Optional[str] = None,
    sent_by: Optional[str] = None,
    cc: Optional[List[str] | str] = None,
    email_type: Optional[str] = None,
    coupon_code: Optional[str] = None,
    cta_text: Optional[str] = None,
    cta_url: Optional[str] = None,
    sent_by_email: Optional[str] = None,
    sent_by_role: Optional[str] = None,
    city: Optional[str] = None,
    pincode: Optional[str] = None,
    segment: Optional[str] = None,
    attachment_bytes: Optional[bytes] = None,
    attachment_name: Optional[str] = None,
) -> Dict[str, Any]:
    """Allow Admin staff to compose custom outbound emails, notices, alerts, or agreements."""
    from app.services.messaging_audience_service import render_typed_email_body

    name = recipient_name or to_email.split("@")[0].capitalize()
    resolved_type = email_type or category or "manual"
    formatted_html, badge_label, headline = render_typed_email_body(
        recipient_name=name,
        email_type=resolved_type,
        subject=subject,
        message=html_or_text_message,
        coupon_code=coupon_code,
        cta_text=cta_text,
        cta_url=cta_url,
        sent_by_name=sent_by or "QuickPress Operations",
    )
    html = _render_base_email(
        preheader_text=subject,
        badge_label=badge_label,
        headline=headline,
        subheadline="",
        content_html=formatted_html,
    )
    return await dispatch_email(
        to=to_email,
        subject=subject,
        html=html,
        text=html_or_text_message,
        recipient_name=name,
        audience=audience,
        category=category,
        metadata={
            "emailType": resolved_type,
            "sentByName": sent_by or "Admin",
            "sentByEmail": sent_by_email or "",
            "sentByRole": sent_by_role or "admin",
            "city": city or "",
            "pincode": pincode or "",
            "segment": segment or "",
            "couponCode": coupon_code or "",
        },
        attachment_bytes=attachment_bytes,
        attachment_name=attachment_name,
        is_reply=bool(reply_to_id),
        reply_to_id=reply_to_id,
        sent_by=sent_by or "admin",
        cc=cc,
    )


# =============================================================================
# B2B COMMERCIAL ENTERPRISE NOTIFICATIONS
# =============================================================================
async def send_b2b_inquiry_confirmation_email(b2b_doc: Dict[str, Any]) -> Dict[str, Any]:
    """Sends executive acknowledgment & partnership dossier confirmation to commercial B2B registrant."""
    b2b_id = b2b_doc.get("b2bId") or b2b_doc.get("id") or b2b_doc.get("_id") or "QP-B2B"
    business_name = b2b_doc.get("businessName") or "Enterprise Partner"
    contact_name = b2b_doc.get("contactName") or "Commercial Partner"
    recipient_email = b2b_doc.get("email") or ""
    if not recipient_email:
        return {"ok": False, "skipped": True, "reason": "No B2B contact email"}

    category = b2b_doc.get("category") or "Commercial Enterprise"
    daily_volume = b2b_doc.get("dailyVolume") or "High Volume"
    frequency = b2b_doc.get("frequency") or "Scheduled Daily"
    sla = b2b_doc.get("sla") or "24 Hours Express Turnaround"
    services = b2b_doc.get("services") or []
    services_str = ", ".join(services) if services else "Commercial Bulk Linen & Garment Care"
    trial_req = b2b_doc.get("trialRequested", False)
    trial_date = b2b_doc.get("trialDate") or "To be confirmed by account manager"

    subject = f"Commercial Inquiry Confirmed [{b2b_id}] — QuickPress Enterprise"
    content = f"""
      <p style="font-size: 15px; color: #111827; margin: 0 0 10px 0; font-weight: 600;">
        Dear {contact_name},
      </p>
      <div style="font-size: 20px; font-weight: 800; color: #111827; line-height: 1.3; margin: 0 0 16px 0;">
        Welcome to QuickPress Commercial Garment Care &amp; Institutional Laundry
      </div>
      <p style="font-size: 14px; color: #475569; line-height: 1.6; margin: 0 0 18px 0;">
        Thank you for registering <strong>{business_name}</strong> for commercial bulk laundry services.
        Your corporate dossier has been securely recorded under Account ID <strong>{b2b_id}</strong> and routed to our Enterprise Account Desk.
      </p>

      <div class="card" style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px; margin: 20px 0;">
        <table class="meta-table" style="width: 100%; border-collapse: collapse; font-size: 13px;">
          <tr><td style="padding: 6px 0; color: #64748b; font-weight: 600;">CLIENT ID</td><td style="text-align: right; font-weight: 800; color: #0f172a;">{b2b_id}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748b; font-weight: 600;">ENTERPRISE</td><td style="text-align: right; font-weight: 700; color: #0f172a;">{business_name}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748b; font-weight: 600;">INDUSTRY</td><td style="text-align: right; color: #334155;">{category}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748b; font-weight: 600;">DAILY VOLUME</td><td style="text-align: right; color: #334155;">{daily_volume}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748b; font-weight: 600;">PICKUP SCHEDULE</td><td style="text-align: right; color: #334155;">{frequency}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748b; font-weight: 600;">GUARANTEED SLA</td><td style="text-align: right; color: #059669; font-weight: 700;">{sla}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748b; font-weight: 600;">SERVICES</td><td style="text-align: right; color: #334155;">{services_str}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748b; font-weight: 600;">COMPLIMENTARY TRIAL</td><td style="text-align: right; font-weight: 700; color: #2563eb;">{'Requested (' + trial_date + ')' if trial_req else 'Not requested'}</td></tr>
        </table>
      </div>

      <div style="background: #f0fdf4; border-left: 4px solid #16a34a; border-radius: 4px; padding: 14px; margin: 20px 0; font-size: 13px; color: #166534; line-height: 1.6;">
        <strong>Next Steps:</strong> An Enterprise Relations Director will contact you within 4 business hours to verify facility logistics, finalize customized institutional rate cards, and schedule your complimentary sample weighment trial.
      </div>

      <p style="font-size: 13px; color: #64748b; line-height: 1.5; margin: 20px 0 0 0;">
        For immediate assistance or priority dispatch, contact our Enterprise Desk at <strong>corporate@withquickpress.com</strong> or reach out to our dedicated support.
      </p>
    """
    html = _render_base_email(
        preheader_text=f"QuickPress Commercial Partnership Dossier [{b2b_id}] confirmed for {business_name}",
        badge_label="B2B Commercial Registration",
        headline="Commercial Inquiry Confirmed",
        subheadline=f"Account ID: {b2b_id} | {business_name}",
        content_html=content,
        order_code=b2b_id,
        status_label="Received",
    )
    return await dispatch_email(
        to=recipient_email,
        subject=subject,
        html=html,
        text=f"Hello {contact_name}, your QuickPress commercial bulk laundry registration for {business_name} ({b2b_id}) has been received. Our Enterprise Desk will reach out within 4 business hours.",
        recipient_name=contact_name,
        audience="partner",
        category="b2b",
        metadata={"b2bId": b2b_id, "businessName": business_name, "category": category},
    )


async def send_b2b_inquiry_admin_alert_email(b2b_doc: Dict[str, Any]) -> Dict[str, Any]:
    """Sends immediate high-priority alert email to Super Admin when an enterprise lead registers."""
    admin_recipient = get_admin_alert_email()
    b2b_id = b2b_doc.get("b2bId") or b2b_doc.get("id") or b2b_doc.get("_id") or "QP-B2B"
    business_name = b2b_doc.get("businessName") or "Enterprise Client"
    category = b2b_doc.get("category") or "Commercial"
    contact_name = b2b_doc.get("contactName") or "Contact Person"
    designation = b2b_doc.get("designation") or "Manager"
    phone = b2b_doc.get("phone") or "N/A"
    whatsapp = b2b_doc.get("whatsapp") or phone
    client_email = b2b_doc.get("email") or "N/A"
    city = b2b_doc.get("city") or "N/A"
    address = b2b_doc.get("address") or ""
    pincode = b2b_doc.get("pincode") or ""
    units_count = b2b_doc.get("unitsCount") or "1 Unit"
    daily_volume = b2b_doc.get("dailyVolume") or "N/A"
    frequency = b2b_doc.get("frequency") or "N/A"
    services = b2b_doc.get("services") or []
    services_str = ", ".join(services) if services else "N/A"
    sla = b2b_doc.get("sla") or "24 Hours Express"
    gstin = b2b_doc.get("gstin") or "Unregistered / Not Provided"
    pan = b2b_doc.get("pan") or "N/A"
    credit_terms = b2b_doc.get("creditTerms") or "NET_15_DAYS"
    trial_req = b2b_doc.get("trialRequested", False)
    trial_date = b2b_doc.get("trialDate") or "N/A"
    notes = b2b_doc.get("specialNotes") or "None"

    subject = f"[HIGH-PRIORITY B2B LEAD] {business_name} ({category}) — {b2b_id}"
    content = f"""
      <div style="background: #eff6ff; border: 1.5px solid #bfdbfe; border-radius: 12px; padding: 16px; margin: 0 0 20px 0;">
        <span style="font-size: 11px; font-weight: 800; color: #1d4ed8; text-transform: uppercase;">Inbound Commercial Registration</span>
        <div style="font-size: 18px; font-weight: 800; color: #1e3a8a; margin-top: 4px;">{business_name}</div>
        <div style="font-size: 13px; color: #3b82f6; margin-top: 2px;">{category} &bull; Account ID: {b2b_id}</div>
      </div>

      <div class="card" style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px; margin-bottom: 20px;">
        <h4 style="font-size: 12px; text-transform: uppercase; color: #64748b; margin: 0 0 12px 0;">Commercial Profile &amp; Facility</h4>
        <table class="meta-table" style="width: 100%; border-collapse: collapse; font-size: 13px;">
          <tr><td style="padding: 5px 0; color: #64748b;">Contact:</td><td style="text-align: right; font-weight: 700; color: #0f172a;">{contact_name} ({designation})</td></tr>
          <tr><td style="padding: 5px 0; color: #64748b;">Phone / WhatsApp:</td><td style="text-align: right; font-weight: 700; color: #0f172a;">{phone} / {whatsapp}</td></tr>
          <tr><td style="padding: 5px 0; color: #64748b;">Email:</td><td style="text-align: right; color: #2563eb;">{client_email}</td></tr>
          <tr><td style="padding: 5px 0; color: #64748b;">Address:</td><td style="text-align: right; color: #334155;">{address}, {city} - {pincode}</td></tr>
          <tr><td style="padding: 5px 0; color: #64748b;">Capacity:</td><td style="text-align: right; color: #334155;">{units_count}</td></tr>
          <tr><td style="padding: 5px 0; color: #64748b;">Daily Volume:</td><td style="text-align: right; font-weight: 700; color: #0f172a;">{daily_volume}</td></tr>
          <tr><td style="padding: 5px 0; color: #64748b;">Frequency:</td><td style="text-align: right; color: #334155;">{frequency}</td></tr>
          <tr><td style="padding: 5px 0; color: #64748b;">Services:</td><td style="text-align: right; color: #334155;">{services_str}</td></tr>
          <tr><td style="padding: 5px 0; color: #64748b;">SLA Required:</td><td style="text-align: right; font-weight: 700; color: #059669;">{sla}</td></tr>
          <tr><td style="padding: 5px 0; color: #64748b;">GSTIN / PAN:</td><td style="text-align: right; font-family: monospace; color: #334155;">{gstin} / {pan}</td></tr>
          <tr><td style="padding: 5px 0; color: #64748b;">Terms:</td><td style="text-align: right; color: #334155;">{credit_terms}</td></tr>
          <tr><td style="padding: 5px 0; color: #64748b;">Free Trial:</td><td style="text-align: right; font-weight: 700; color: #2563eb;">{'Requested: ' + trial_date if trial_req else 'No'}</td></tr>
        </table>
      </div>

      <div style="background: #f8fafc; border-radius: 8px; padding: 14px; margin-bottom: 20px; font-size: 13px; color: #334155;">
        <strong>Special Operational Notes:</strong><br>
        <em>{notes}</em>
      </div>

      <div style="text-align: center; margin-top: 24px;">
        <a href="https://ops.withquickpress.com/b2b" style="background: #0f172a; color: #ffffff; padding: 12px 24px; border-radius: 8px; font-weight: 700; text-decoration: none; display: inline-block;">
          Open B2B Management Console
        </a>
      </div>
    """
    html = _render_base_email(
        preheader_text=f"New B2B Lead: {business_name} ({daily_volume}) registered for commercial laundry",
        badge_label="Admin Alert",
        headline="New Commercial Inbound Lead",
        subheadline=f"{business_name} &bull; {category}",
        content_html=content,
        order_code=b2b_id,
        status_label="New Lead",
    )
    return await dispatch_email(
        to=admin_recipient,
        subject=subject,
        html=html,
        text=f"New B2B Lead: {business_name} ({category}), Contact: {contact_name} ({phone}), Volume: {daily_volume}. Review at https://ops.withquickpress.com/b2b",
        recipient_name="QuickPress Operations",
        audience="admin",
        category="b2b_lead",
        metadata={"b2bId": b2b_id, "businessName": business_name, "category": category},
    )


# =============================================================================
# 6. ADDITIONAL LIFECYCLE & CRITICAL OPERATIONS ALERT AUTOMATIONS
# =============================================================================

async def send_membership_activated_email(
    user_doc: Dict[str, Any],
    tx_doc: Dict[str, Any],
    pdf_bytes: Optional[bytes] = None,
) -> Dict[str, Any]:
    """Send Quick+ Membership activation receipt with 18% GST Tax Invoice PDF attached."""
    customer_name = str(user_doc.get("name") or user_doc.get("display_name") or "Valued Member")
    user_id = str(user_doc.get("_id") or user_doc.get("id") or tx_doc.get("user_id") or "")
    recipient_email = await _resolve_user_email(
        explicit_email=user_doc.get("email"),
        user_id=user_id,
        phone=user_doc.get("phone"),
    )
    tx_id = str(tx_doc.get("_id") or tx_doc.get("id") or "MTX-QP")
    plan_name = str(tx_doc.get("plan_name") or "QuickPress Plus")
    billing_cycle = str(tx_doc.get("billing_cycle") or "monthly").title()
    amount = float(tx_doc.get("amount") or 0.0)
    subject = f"Welcome to {plan_name} — Subscription & 18% GST Invoice Attached"

    if not recipient_email:
        await _log_skipped_email(
            recipient="",
            recipient_name=customer_name,
            subject=subject,
            reason=f"{plan_name} ({tx_id}) activated, but customer email is missing.",
            audience="customer",
            category="finance",
            metadata={"txId": tx_id, "planName": plan_name, "event": "membership_activated"},
            attachment_name=f"QuickPress-Plus-{tx_id}.pdf",
        )
        return {"ok": False, "skipped": True, "reason": "No customer email"}

    if pdf_bytes is None and amount > 0:
        try:
            from app.services.invoice_pdf_generator import generate_subscription_invoice_pdf
            pdf_bytes = await asyncio.to_thread(generate_subscription_invoice_pdf, tx_doc, user_doc)
        except Exception as exc:
            logger.warning("Subscription invoice PDF generation skipped: %s", exc)

    content = f"""
      <p style="font-size: 15px; color: #0C0C0C; margin-top: 0; font-weight: 600;">
        Hi {customer_name},
      </p>
      <p style="font-size: 14px; color: #475569; line-height: 1.6;">
        Your <strong>{plan_name}</strong> ({billing_cycle}) membership is now active! Zero doorstep pickup &amp; delivery fees and priority wash queue benefits apply automatically on your next booking.
      </p>
      <div class="card">
        <table class="meta-table">
          <tr><td class="meta-label">PLAN</td><td class="meta-val">{plan_name} ({billing_cycle})</td></tr>
          <tr><td class="meta-label">AMOUNT PAID</td><td class="meta-val" style="color: #05AC5F;">₹{amount:.2f} (Incl. 18% GST)</td></tr>
          <tr><td class="meta-label">REFERENCE ID</td><td class="meta-val">{tx_doc.get("payment_reference") or tx_id}</td></tr>
        </table>
      </div>
    """
    html = _render_base_email(
        preheader_text=f"{plan_name} activated! Your 18% GST Tax Invoice is attached.",
        badge_label="Quick+ Active",
        headline=f"{plan_name} Activated",
        subheadline="Enjoy free doorstep pickup & priority processing",
        content_html=content,
        order_code=tx_id,
        status_label="Active",
    )
    return await dispatch_email(
        to=recipient_email,
        subject=subject,
        html=html,
        text=f"Hi {customer_name}, your {plan_name} ({billing_cycle}) membership is active. Amount paid: ₹{amount:.2f}.",
        recipient_name=customer_name,
        audience="customer",
        category="finance",
        metadata={"txId": tx_id, "planName": plan_name, "amount": amount, "event": "membership_activated"},
        attachment_bytes=pdf_bytes,
        attachment_name=f"QuickPress-Plus-{tx_id}.pdf" if pdf_bytes else None,
    )


async def send_payment_failed_alert_email(
    *,
    order_code: str,
    amount: float,
    reason: str,
    customer_name: str = "Customer",
    customer_email: Optional[str] = None,
    customer_id: Optional[str] = None,
    customer_phone: Optional[str] = None,
    gateway_order_id: str = "",
) -> Dict[str, Any]:
    """Notify customer to retry payment AND alert Operations Admin for Razorpay payment/refund failure."""
    admin_email = get_admin_alert_email()
    resolved_cust_email = await _resolve_user_email(
        explicit_email=customer_email,
        user_id=customer_id,
        phone=customer_phone,
    )

    if resolved_cust_email:
        cust_subject = f"Payment Incomplete for Order #{order_code} — Action Needed"
        cust_html = _render_base_email(
            preheader_text=f"Payment of ₹{amount:.2f} for #{order_code} could not be completed.",
            badge_label="Payment Update",
            headline="Payment Could Not Be Completed",
            subheadline=f"Order #{order_code}",
            content_html=f"""
              <p style="font-size: 15px; color: #0C0C0C; font-weight: 600;">Hi {customer_name},</p>
              <p style="font-size: 14px; color: #475569; line-height: 1.6;">
                Your payment attempt of <strong>₹{amount:.2f}</strong> for order <strong>#{order_code}</strong> did not go through ({reason}). If any amount was debited by your bank, it is automatically reversed within 3–5 business days.
              </p>
            """,
            order_code=order_code,
            status_label="Retry Needed",
        )
        await dispatch_email(
            to=resolved_cust_email,
            subject=cust_subject,
            html=cust_html,
            text=f"Hi {customer_name}, your payment of ₹{amount:.2f} for #{order_code} failed: {reason}.",
            recipient_name=customer_name,
            audience="customer",
            category="finance",
            metadata={"orderCode": order_code, "amount": amount, "gatewayOrderId": gateway_order_id, "event": "payment_failed"},
        )

    admin_subject = f"PAYMENT FAILURE ALERT: Order #{order_code} (₹{amount:.2f})"
    admin_html = _render_base_email(
        preheader_text=f"Gateway payment failed for #{order_code}: {reason}",
        badge_label="Payment Alert",
        headline="Payment Failure Detected",
        subheadline=f"Order #{order_code} · ₹{amount:.2f}",
        content_html=f"""
          <div class="card">
            <table class="meta-table">
              <tr><td class="meta-label">ORDER / REF</td><td class="meta-val">#{order_code}</td></tr>
              <tr><td class="meta-label">CUSTOMER</td><td class="meta-val">{customer_name} ({customer_phone or resolved_cust_email or 'N/A'})</td></tr>
              <tr><td class="meta-label">AMOUNT</td><td class="meta-val" style="color: #dc2626;">₹{amount:.2f}</td></tr>
              <tr><td class="meta-label">GATEWAY ORDER</td><td class="meta-val">{gateway_order_id or 'N/A'}</td></tr>
              <tr><td class="meta-label">REASON</td><td class="meta-val">{reason}</td></tr>
            </table>
          </div>
        """,
        order_code=order_code,
        status_label="Failed",
    )
    return await dispatch_email(
        to=admin_email,
        subject=admin_subject,
        html=admin_html,
        text=f"Payment failure alert for #{order_code} (₹{amount:.2f}): {reason}",
        recipient_name="Finance & Ops Admin",
        audience="admin",
        category="alert",
        metadata={"orderCode": order_code, "amount": amount, "gatewayOrderId": gateway_order_id, "event": "payment_failed_admin"},
    )


async def send_support_ticket_email(
    *,
    ticket_id: str,
    ticket_number: str,
    subject_line: str,
    description: str,
    user_name: str,
    user_email: Optional[str],
    user_id: Optional[str] = None,
    user_phone: Optional[str] = None,
    user_role: str = "customer",
    order_code: Optional[str] = None,
    event: str = "created",  # "created" | "admin_reply" | "closed"
    reply_body: str = "",
) -> Dict[str, Any]:
    """Send support ticket confirmation/reply to user AND escalation alert to Admin on new tickets."""
    resolved_email = await _resolve_user_email(
        explicit_email=user_email,
        user_id=user_id,
        phone=user_phone,
    )
    audience = "rider" if user_role in ("rider", "captain") else ("partner" if user_role in ("partner", "store") else "customer")

    if resolved_email:
        if event == "admin_reply":
            u_subj = f"Support Update [{ticket_number}]: {subject_line}"
            u_body = f"""
              <p style="font-size: 15px; color: #0C0C0C; font-weight: 600;">Hi {user_name},</p>
              <p style="font-size: 14px; color: #475569; line-height: 1.6;">
                Our QuickPress Support team replied to your ticket <strong>{ticket_number}</strong>:
              </p>
              <div class="card" style="background: #F8FAFC; border-left: 4px solid #05AC5F; padding: 14px;">
                <p style="margin: 0; font-size: 14px; color: #0C0C0C;">{reply_body}</p>
              </div>
            """
        elif event == "closed":
            u_subj = f"Ticket Resolved [{ticket_number}]: {subject_line}"
            u_body = f"""
              <p style="font-size: 15px; color: #0C0C0C; font-weight: 600;">Hi {user_name},</p>
              <p style="font-size: 14px; color: #475569; line-height: 1.6;">
                Your support ticket <strong>{ticket_number}</strong> has been marked as <strong>Resolved &amp; Closed</strong>. {reply_body}
              </p>
            """
        else:
            u_subj = f"Support Ticket Received [{ticket_number}] — QuickPress Care"
            u_body = f"""
              <p style="font-size: 15px; color: #0C0C0C; font-weight: 600;">Hi {user_name},</p>
              <p style="font-size: 14px; color: #475569; line-height: 1.6;">
                We have received your request (<strong>{ticket_number}</strong>{f' for Order #{order_code}' if order_code else ''}). Our support desk is reviewing it now.
              </p>
              <div class="card"><p style="margin: 0; font-size: 13px; color: #334155;">{description}</p></div>
            """

        u_html = _render_base_email(
            preheader_text=u_subj,
            badge_label="Support Update",
            headline=subject_line,
            subheadline=f"Ticket {ticket_number}",
            content_html=u_body,
            order_code=ticket_number,
        )
        await dispatch_email(
            to=resolved_email,
            subject=u_subj,
            html=u_html,
            text=f"{u_subj}\n\n{reply_body or description}",
            recipient_name=user_name,
            audience=audience,
            category="alert",
            metadata={"ticketId": ticket_id, "ticketNumber": ticket_number, "event": f"ticket_{event}"},
        )

    if event == "created":
        admin_email = get_admin_alert_email()
        a_subj = f"NEW {audience.upper()} TICKET [{ticket_number}]: {subject_line}"
        a_html = _render_base_email(
            preheader_text=f"New support ticket {ticket_number} raised by {user_name}",
            badge_label="Support Ticket",
            headline=f"New {audience.title()} Support Ticket",
            subheadline=f"{ticket_number} · {user_name} ({user_phone or 'No phone'})",
            content_html=f"""
              <div class="card">
                <table class="meta-table">
                  <tr><td class="meta-label">TICKET</td><td class="meta-val">{ticket_number}</td></tr>
                  <tr><td class="meta-label">USER</td><td class="meta-val">{user_name} ({audience})</td></tr>
                  <tr><td class="meta-label">ORDER</td><td class="meta-val">{order_code or '—'}</td></tr>
                </table>
                <p style="font-size: 13px; color: #334155; margin: 10px 0 0 0;">{description}</p>
              </div>
              <div style="text-align: center; margin-top: 16px;">
                <a href="https://ops.withquickpress.com/support" class="btn">Open Support Desk</a>
              </div>
            """,
            order_code=ticket_number,
        )
        return await dispatch_email(
            to=admin_email,
            subject=a_subj,
            html=a_html,
            text=f"New ticket {ticket_number} from {user_name}: {subject_line} — {description}",
            recipient_name="Support Admin",
            audience="admin",
            category="alert",
            metadata={"ticketId": ticket_id, "ticketNumber": ticket_number, "event": "ticket_created_admin"},
        )
    return {"ok": True, "event": event}


async def send_website_lead_alert_email(
    *,
    lead_type: str,  # "contact" | "consultation_or_partner" | "fraud_report"
    reference_id: str,
    name: str,
    phone: str = "",
    email: str = "",
    city: str = "",
    subject_line: str = "",
    details: str = "",
) -> Dict[str, Any]:
    """Send immediate Admin alert whenever a public website contact, lead, or fraud report form is submitted."""
    admin_email = get_admin_alert_email()
    tag_map = {
        "fraud_report": ("ANTI-FRAUD ALERT", "Security Fraud Report"),
        "consultation_or_partner": ("NEW LEAD / PARTNER INQUIRY", "Inbound Partner / Lead Inquiry"),
        "contact": ("WEBSITE CONTACT MESSAGE", "Public Website Inquiry"),
    }
    prefix, heading = tag_map.get(lead_type, ("NEW WEBSITE LEAD", "Inbound Website Form"))
    subj = f"[{prefix}] {name} — {subject_line or reference_id}"
    html = _render_base_email(
        preheader_text=subj,
        badge_label=heading,
        headline=heading,
        subheadline=f"Reference: {reference_id}",
        content_html=f"""
          <div class="card">
            <table class="meta-table">
              <tr><td class="meta-label">REFERENCE ID</td><td class="meta-val">{reference_id}</td></tr>
              <tr><td class="meta-label">NAME</td><td class="meta-val">{name}</td></tr>
              <tr><td class="meta-label">PHONE</td><td class="meta-val">{phone or '—'}</td></tr>
              <tr><td class="meta-label">EMAIL</td><td class="meta-val">{email or '—'}</td></tr>
              <tr><td class="meta-label">CITY / SUBJECT</td><td class="meta-val">{city or subject_line or '—'}</td></tr>
            </table>
          </div>
          <div class="card"><p style="margin: 0; font-size: 13px; color: #334155;">{details}</p></div>
          <div style="text-align: center; margin-top: 16px;">
            <a href="https://ops.withquickpress.com/leads" class="btn">Review in Admin Leads</a>
          </div>
        """,
        order_code=reference_id,
    )
    return await dispatch_email(
        to=admin_email,
        subject=subj,
        html=html,
        text=f"{prefix} ({reference_id}) from {name} ({phone} / {email}): {details}",
        recipient_name="QuickPress Operations",
        audience="admin",
        category="alert",
        metadata={"referenceId": reference_id, "leadType": lead_type, "event": "website_lead_alert"},
    )


async def send_dispatch_escalation_alert_email(
    *,
    order_id: str,
    order_code: str,
    stage: str,
    reason: str,
    partner_name: str = "",
    customer_phone: str = "",
) -> Dict[str, Any]:
    """Alert Operations Admin when dispatch fails, zero riders accept, or 2nd-leg SLA breaches."""
    admin_email = get_admin_alert_email()
    subj = f"DISPATCH ESCALATION: Order #{order_code} ({stage})"
    html = _render_base_email(
        preheader_text=f"Dispatch attention needed on Order #{order_code}: {reason}",
        badge_label="Dispatch Escalation",
        headline=f"Order #{order_code} Needs Attention",
        subheadline=stage,
        content_html=f"""
          <div class="card">
            <table class="meta-table">
              <tr><td class="meta-label">ORDER CODE</td><td class="meta-val">#{order_code}</td></tr>
              <tr><td class="meta-label">STAGE</td><td class="meta-val">{stage}</td></tr>
              <tr><td class="meta-label">PARTNER STORE</td><td class="meta-val">{partner_name or '—'}</td></tr>
              <tr><td class="meta-label">CUSTOMER PHONE</td><td class="meta-val">{customer_phone or '—'}</td></tr>
            </table>
            <p style="margin: 10px 0 0 0; font-size: 13px; color: #b91c1c; font-weight: 600;">{reason}</p>
          </div>
          <div style="text-align: center; margin-top: 16px;">
            <a href="https://ops.withquickpress.com/orders" class="btn">Assign Captain Manually</a>
          </div>
        """,
        order_code=order_code,
    )
    return await dispatch_email(
        to=admin_email,
        subject=subj,
        html=html,
        text=f"Dispatch escalation for #{order_code} ({stage}): {reason}",
        recipient_name="Operations Admin",
        audience="admin",
        category="alert",
        metadata={"orderId": order_id, "orderCode": order_code, "stage": stage, "event": "dispatch_escalation"},
    )


async def send_partner_commission_invoice_email(
    *,
    partner_email: str,
    business_name: str,
    period_name: str,
    invoice_number: str,
    commission_amount: float,
    gst_amount: float,
    pdf_bytes: Optional[bytes] = None,
) -> Dict[str, Any]:
    """Send monthly GST Commission Tax Invoice PDF (for ITC claim) to partner store."""
    if not partner_email or "@" not in partner_email:
        return {"ok": False, "skipped": True, "reason": "No partner email"}
    total_val = round(commission_amount + gst_amount, 2)
    subject = f"Monthly GST Commission Tax Invoice ({period_name}) — {invoice_number}"
    html = _render_base_email(
        preheader_text=f"Your ITC-eligible GST commission invoice for {period_name} is attached.",
        badge_label="Partner Tax Invoice",
        headline=f"Commission Tax Invoice — {period_name}",
        subheadline=f"{invoice_number} · {business_name}",
        content_html=f"""
          <p style="font-size: 15px; color: #0C0C0C; font-weight: 600;">Dear {business_name},</p>
          <p style="font-size: 14px; color: #475569; line-height: 1.6;">
            Your monthly Input Tax Credit (ITC) Commission GST Tax Invoice for <strong>{period_name}</strong> is attached.
          </p>
          <div class="card">
            <table class="meta-table">
              <tr><td class="meta-label">INVOICE NO</td><td class="meta-val">{invoice_number}</td></tr>
              <tr><td class="meta-label">TAXABLE FEE</td><td class="meta-val">₹{commission_amount:.2f}</td></tr>
              <tr><td class="meta-label">GST (18%)</td><td class="meta-val">₹{gst_amount:.2f}</td></tr>
              <tr><td class="meta-label">TOTAL VALUE</td><td class="meta-val" style="color: #05AC5F;">₹{total_val:.2f}</td></tr>
            </table>
          </div>
        """,
        order_code=invoice_number,
    )
    return await dispatch_email(
        to=partner_email,
        subject=subject,
        html=html,
        text=f"Dear {business_name}, your GST Commission Invoice {invoice_number} for {period_name} (Total ₹{total_val:.2f}) is attached.",
        recipient_name=business_name,
        audience="partner",
        category="finance",
        metadata={"invoiceNumber": invoice_number, "period": period_name, "event": "commission_invoice"},
        attachment_bytes=pdf_bytes,
        attachment_name=f"QuickPress-Commission-{invoice_number.replace('/', '-')}.pdf" if pdf_bytes else None,
    )

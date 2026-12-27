"""WhatsApp Business Cloud API & SMS Omni-Channel REST Endpoints.

Handles:
- Meta Webhook Verification & Status Callbacks (delivered, read).
- Admin WhatsApp & SMS Surveillance Logs.
- Direct Admin Dispatches & Test Triggers.
- Omni-Channel Aggregated Delivery Analytics.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pydantic import BaseModel, Field

from app.config import get_settings
from app.core.deps import current_user, require_roles
from app.core.sms_service import sms_service
from app.core.whatsapp_service import whatsapp_service
from app.db.omni_channel_repositories import omni_channel_repo
from app.models.user import Role, User

logger = logging.getLogger(__name__)

router = APIRouter(tags=["whatsapp-sms"])


# -----------------------------------------------------------------------------
# PAYLOAD SCHEMAS
# -----------------------------------------------------------------------------

class AdminWhatsAppSendPayload(BaseModel):
    toPhone: str = Field(..., description="10-digit Indian phone number or international E.164")
    recipientName: str = Field("Valued User")
    templateName: str = Field("quickpress_announcement")
    messageBody: str = Field(..., min_length=2)
    orderId: Optional[str] = None
    mode: str = Field("auto", description="template | text | auto")
    languageCode: Optional[str] = None
    templateParams: Optional[List[str]] = None
    title: Optional[str] = "QuickPress Update"
    couponCode: Optional[str] = None


class AdminWhatsAppBroadcastPayload(BaseModel):
    audience: str = Field("customers", description="customers | partners | riders | all | custom")
    audiences: Optional[List[str]] = None
    recipientIds: Optional[List[str]] = None
    city: Optional[str] = "all"
    pincode: Optional[str] = "all"
    segment: Optional[str] = "all"
    templateName: str = Field("quickpress_announcement")
    title: str = Field("QuickPress Update")
    messageBody: str = Field(..., min_length=2)
    couponCode: Optional[str] = None
    languageCode: Optional[str] = None
    templateParams: Optional[List[str]] = None
    phones: Optional[List[str]] = Field(None, max_length=5000)
    mode: str = Field("template", pattern="^(template|text)$", description="template | text")


class AdminSmsSendPayload(BaseModel):
    toPhone: str = Field(...)
    message: str = Field(..., min_length=2, max_length=320)
    purpose: str = Field("admin_dispatch")


# -----------------------------------------------------------------------------
# META WHATSAPP WEBHOOK (GET for Verification, POST for Events)
# -----------------------------------------------------------------------------

@router.get("/api/whatsapp/webhook")
async def verify_meta_webhook(
    request: Request,
):
    """Meta webhook verification endpoint.
    Meta sends: hub.mode, hub.verify_token, hub.challenge.
    """
    settings = get_settings()
    params = request.query_params
    mode = params.get("hub.mode")
    token = params.get("hub.verify_token") or ""
    challenge = params.get("hub.challenge") or ""
    expected_token = (settings.whatsapp_webhook_verify_token or "").strip()

    if mode == "subscribe" and expected_token and hmac.compare_digest(token, expected_token):
        logger.info("Meta WhatsApp Webhook successfully verified!")
        return Response(content=challenge, media_type="text/plain")

    logger.warning("Meta Webhook verification rejected (token mismatch)")
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Verification token mismatch")


def _verify_meta_signature(raw_body: bytes, signature_header: Optional[str], app_secret: str) -> bool:
    """Verify Meta Graph API X-Hub-Signature-256 HMAC-SHA256 digest."""
    if not signature_header or not signature_header.startswith("sha256="):
        return False
    provided = signature_header.split("=", 1)[1].strip()
    expected = hmac.new(app_secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(provided, expected)


@router.post("/api/whatsapp/webhook")
async def receive_meta_webhook(request: Request):
    """Meta webhook callback for delivery receipts (delivered, read) and customer replies."""
    settings = get_settings()
    raw_body = await request.body()

    app_secret = (settings.whatsapp_app_secret or "").strip()
    if app_secret:
        sig_header = request.headers.get("X-Hub-Signature-256") or request.headers.get("x-hub-signature-256")
        if not _verify_meta_signature(raw_body, sig_header, app_secret):
            logger.warning("Meta WhatsApp webhook rejected: invalid X-Hub-Signature-256")
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid webhook signature")
    elif settings.app_env == "production" and settings.whatsapp_configured:
        logger.warning("WHATSAPP_APP_SECRET is unset; Meta webhook signature verification is bypassed.")

    try:
        body = json.loads(raw_body.decode("utf-8")) if raw_body else {}
    except Exception:
        return {"status": "ok"}

    allowed_statuses = {"sent", "delivered", "read", "failed"}
    entries = body.get("entry", [])
    for entry in entries:
        changes = entry.get("changes", [])
        for change in changes:
            value = change.get("value", {})

            # 1. Handle Status Updates (sent -> delivered -> read)
            statuses = value.get("statuses", [])
            for st in statuses:
                msg_id = st.get("id")
                st_name = str(st.get("status") or "").lower().strip()
                ts = st.get("timestamp")
                if msg_id and st_name in allowed_statuses:
                    await omni_channel_repo.update_whatsapp_status(msg_id, st_name, timestamp=ts)

            # 2. Handle Inbound Customer Messages / Button Clicks
            messages = value.get("messages", [])
            for msg in messages:
                msg_type = msg.get("type")
                logger.info("Inbound WhatsApp webhook message received (type=%s)", msg_type)

    return {"status": "ok"}


# -----------------------------------------------------------------------------
# ADMIN SURVEILLANCE & DISPATCH APIS
# -----------------------------------------------------------------------------

@router.get("/api/admin/whatsapp/logs")
async def get_whatsapp_logs(
    limit: int = Query(50, ge=1, le=200),
    status: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    user: User = Depends(require_roles(Role.admin)),
):
    """Lists recent WhatsApp notifications with live statuses."""
    items = await omni_channel_repo.list_whatsapp_logs(limit=limit, status=status, search=search)
    return {"items": items, "count": len(items)}


@router.post("/api/admin/whatsapp/send")
async def admin_send_whatsapp(
    payload: AdminWhatsAppSendPayload,
    user: User = Depends(require_roles(Role.admin)),
):
    """Sends manual WhatsApp message via Meta Cloud API approved template or session text."""
    from app.services.messaging_audience_service import extract_admin_actor, record_messaging_activity_log

    ok, msg_id, err = await whatsapp_service.send_admin_message(
        phone=payload.toPhone,
        recipient_name=payload.recipientName,
        template_name=payload.templateName,
        message_body=payload.messageBody,
        order_id=payload.orderId,
        mode=payload.mode,
        language_code=payload.languageCode,
        template_params=payload.templateParams,
        title=payload.title or "QuickPress Update",
        coupon_code=payload.couponCode,
    )
    if not ok:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=err or "WhatsApp dispatch failed")
    actor = extract_admin_actor(user)
    await record_messaging_activity_log(
        actor=actor,
        channel_group="notification",
        action_type="whatsapp_single",
        category="WhatsApp",
        audiences=["custom"],
        title=payload.title or payload.templateName,
        message_preview=payload.messageBody,
        recipient_count=1,
        delivered_count=1,
        failed_count=0,
        recipient_samples=[payload.toPhone],
    )
    return {"ok": True, "messageId": msg_id, "recipient": payload.toPhone}


@router.post("/api/admin/whatsapp/broadcast")
async def admin_broadcast_whatsapp(
    payload: AdminWhatsAppBroadcastPayload,
    user: User = Depends(require_roles(Role.admin)),
):
    """Dispatches mass WhatsApp messages to filtered Customers, Partners, Riders, or custom phone list."""
    from app.services.messaging_audience_service import extract_admin_actor, record_messaging_activity_log

    audience_lower = (payload.audience or "customers").strip().lower().rstrip("s")
    if audience_lower == "custom" and payload.phones:
        recipients = [{"phone": p.strip(), "name": "Valued User"} for p in payload.phones if p and p.strip()]
    else:
        recipients = await whatsapp_service.resolve_broadcast_recipients(
            audience=payload.audience,
            city=payload.city or "all",
            segment=payload.segment or "all",
            pincode=payload.pincode or "all",
            recipient_ids=payload.recipientIds,
            audiences=payload.audiences,
        )

    summary = await whatsapp_service.send_bulk_whatsapp(
        recipients=recipients,
        template_name=payload.templateName,
        title=payload.title,
        message_body=payload.messageBody,
        language_code=payload.languageCode,
        template_params=payload.templateParams,
        coupon_code=payload.couponCode,
        mode=payload.mode,
    )
    actor = extract_admin_actor(user)
    await record_messaging_activity_log(
        actor=actor,
        channel_group="notification",
        action_type="whatsapp_broadcast",
        category="WhatsApp",
        audiences=payload.audiences or [payload.audience],
        title=payload.title,
        message_preview=payload.messageBody,
        city=payload.city or "all",
        pincode=payload.pincode or "all",
        customer_type=payload.segment or "all",
        recipient_count=int(summary.get("total", 0)),
        delivered_count=int(summary.get("sent", 0)),
        failed_count=int(summary.get("failed", 0)),
        recipient_samples=[r["phone"] for r in recipients[:6]],
    )
    return {
        "ok": True,
        "audience": payload.audience,
        "templateName": payload.templateName,
        "sentByName": actor["name"],
        **summary,
    }


@router.get("/api/admin/whatsapp/templates")
async def get_whatsapp_templates(user: User = Depends(require_roles(Role.admin))):
    """Lists live Meta WhatsApp Business templates and QuickPress required template statuses."""
    return await whatsapp_service.list_meta_templates()


@router.post("/api/admin/whatsapp/templates/bootstrap")
async def bootstrap_whatsapp_templates(user: User = Depends(require_roles(Role.admin))):
    """Submits QuickPress authentication, utility, and broadcast templates directly to Meta WABA."""
    return await whatsapp_service.bootstrap_meta_templates()


@router.get("/api/admin/sms/logs")
async def get_sms_logs(
    limit: int = Query(50, ge=1, le=200),
    provider: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    user: User = Depends(require_roles(Role.admin)),
):
    """Lists SMS transmissions."""
    items = await omni_channel_repo.list_sms_logs(limit=limit, provider=provider, search=search)
    return {"items": items, "count": len(items)}


@router.post("/api/admin/sms/send")
async def admin_send_sms(
    payload: AdminSmsSendPayload,
    user: User = Depends(require_roles(Role.admin)),
):
    """Dispatches transactional SMS alert."""
    ok, msg_id, err = await sms_service.send_transactional_sms(
        phone=payload.toPhone,
        message=payload.message,
        purpose=payload.purpose,
    )
    if not ok:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=err or "SMS dispatch failed")
    return {"ok": True, "messageId": msg_id, "recipient": payload.toPhone}


@router.get("/api/admin/omni/stats")
async def get_omni_channel_analytics(
    user: User = Depends(require_roles(Role.admin)),
):
    """Returns aggregated KPI analytics for WhatsApp and SMS."""
    settings = get_settings()
    stats = await omni_channel_repo.get_omni_stats()
    stats["gateways"] = {
        "whatsapp": "Meta Cloud API (Active)" if settings.whatsapp_configured else "Meta Cloud API (Simulation / Sandbox)",
        "sms": "Fast2SMS (Active)" if settings.fast2sms_configured else ("MSG91 (Active)" if settings.msg91_configured else "SMS Sandbox"),
    }
    return stats


class OmniSettingsPayload(BaseModel):
    whatsappEnabled: Optional[bool] = None
    smsEnabled: Optional[bool] = None
    orderConfirmedWhatsapp: Optional[bool] = None
    captainAssignedWhatsapp: Optional[bool] = None
    clothesInspectedWhatsapp: Optional[bool] = None
    outForDeliveryWhatsapp: Optional[bool] = None
    orderDeliveredWhatsapp: Optional[bool] = None
    deliveryOtpSms: Optional[bool] = None
    autoDispatchEnabled: Optional[bool] = None
    geofenceRadiusMeters: Optional[float] = None
    geofenceStrictEnforcement: Optional[bool] = None


@router.get("/api/admin/omni/settings")
async def get_omni_settings(user: User = Depends(require_roles(Role.admin))):
    """Returns current admin governance settings for WhatsApp, SMS, and Dispatch."""
    from app.db.admin_repositories import admin_settings_repository
    settings = get_settings()
    db_settings = await admin_settings_repository.get()

    omni_cfg = db_settings.get("omniChannel") or {}
    dispatch_cfg = db_settings.get("dispatch") or {}

    return {
        "omniChannel": {
            "whatsappEnabled": bool(omni_cfg.get("whatsappEnabled", True)),
            "smsEnabled": bool(omni_cfg.get("smsEnabled", True)),
            "orderConfirmedWhatsapp": bool(omni_cfg.get("orderConfirmedWhatsapp", False)),
            "captainAssignedWhatsapp": bool(omni_cfg.get("captainAssignedWhatsapp", False)),
            "clothesInspectedWhatsapp": bool(omni_cfg.get("clothesInspectedWhatsapp", True)),
            "outForDeliveryWhatsapp": bool(omni_cfg.get("outForDeliveryWhatsapp", False)),
            "orderDeliveredWhatsapp": bool(omni_cfg.get("orderDeliveredWhatsapp", False)),
            "deliveryOtpSms": bool(omni_cfg.get("deliveryOtpSms", True)),
        },
        "dispatch": {
            "autoDispatchEnabled": bool(dispatch_cfg.get("autoDispatchEnabled", True)),
            "geofenceRadiusMeters": float(dispatch_cfg.get("geofenceRadiusMeters", getattr(settings, "geofence_radius_meters", 250.0))),
            "geofenceStrictEnforcement": bool(dispatch_cfg.get("geofenceStrictEnforcement", True)),
            "searchRadiusKm": float(dispatch_cfg.get("searchRadiusKm", 5.0)),
            "captainTimeoutSeconds": int(dispatch_cfg.get("captainTimeoutSeconds", 30)),
        },
        "gateways": {
            "whatsapp": {
                "name": "Meta WhatsApp Business Cloud API v20.0",
                "isConfigured": bool(settings.whatsapp_configured),
                "mode": "Live Production" if settings.whatsapp_configured else "Simulation / Sandbox Mode",
                "webhookToken": settings.whatsapp_webhook_verify_token,
                "phoneNumberId": settings.whatsapp_phone_number_id or "Not set",
            },
            "sms": {
                "name": "Fast2SMS / MSG91 Gateway",
                "isConfigured": bool(settings.fast2sms_configured or settings.msg91_configured),
                "provider": "Fast2SMS" if settings.fast2sms_configured else ("MSG91" if settings.msg91_configured else "SMS Sandbox"),
                "senderId": settings.msg91_sender_id or "QKPRES",
            },
        },
    }


@router.put("/api/admin/omni/settings")
async def update_omni_settings(
    payload: OmniSettingsPayload,
    user: User = Depends(require_roles(Role.admin)),
):
    """Updates admin governance toggles for WhatsApp, SMS, and Dispatch."""
    from app.db.admin_repositories import admin_settings_repository
    db_settings = await admin_settings_repository.get()

    curr_omni = dict(db_settings.get("omniChannel") or {})
    curr_dispatch = dict(db_settings.get("dispatch") or {})

    # Update omni fields if provided
    omni_fields = [
        "whatsappEnabled", "smsEnabled", "orderConfirmedWhatsapp", "captainAssignedWhatsapp",
        "clothesInspectedWhatsapp", "outForDeliveryWhatsapp", "orderDeliveredWhatsapp", "deliveryOtpSms",
    ]
    for field in omni_fields:
        val = getattr(payload, field)
        if val is not None:
            curr_omni[field] = bool(val)

    # Update dispatch fields if provided
    if payload.autoDispatchEnabled is not None:
        curr_dispatch["autoDispatchEnabled"] = bool(payload.autoDispatchEnabled)
    if payload.geofenceRadiusMeters is not None:
        curr_dispatch["geofenceRadiusMeters"] = float(payload.geofenceRadiusMeters)
    if payload.geofenceStrictEnforcement is not None:
        curr_dispatch["geofenceStrictEnforcement"] = bool(payload.geofenceStrictEnforcement)

    await admin_settings_repository.update(
        {
            "omniChannel": curr_omni,
            "dispatch": curr_dispatch,
        },
        scope="global",
    )

    logger.info("Admin %s updated Omni-Channel & Dispatch settings.", getattr(user, "phone", "admin"))
    return {
        "ok": True,
        "omniChannel": curr_omni,
        "dispatch": curr_dispatch,
        "message": "Omni-Channel & Dispatch controls updated successfully.",
    }

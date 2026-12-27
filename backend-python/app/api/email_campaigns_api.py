"""Admin Bulk Marketing Email Campaigns API.

Allows administrators to broadcast targeted promotional announcements,
festive voucher discounts, or re-engagement reminders to segmented user audiences
with automatic rate-limited batch delivery and live open/click analytics.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status

from app.core.deps import require_roles
from app.models.user import Role, User
from app.core.email_rate_limiter import email_rate_limiter, get_client_ip
from app.db.email_repositories import email_repository
from app.core import email_service
from app.services.messaging_audience_service import (
    extract_admin_actor,
    record_messaging_activity_log,
    render_typed_email_body,
    resolve_messaging_recipients,
)
from app.services.socket_service import sio

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/admin/emails/campaigns",
    tags=["admin-email-campaigns"],
    dependencies=[Depends(require_roles(Role.admin))],
)


class CreateCampaignPayload(BaseModel):
    title: str = Field(..., description="Campaign internal name / title")
    audience: str = Field("all_customers", description="all_customers | first_time | zero_orders | repeat_customers | vip | dormant | all_partners | all_riders | all")
    audiences: Optional[List[str]] = Field(default=None, description="Multi-role list e.g. ['customer','partner','rider']")
    recipientIds: Optional[List[str]] = Field(default=None, description="Explicit individual recipient IDs")
    emailType: str = Field("offer", description="offer | promotion | announcement | notice | alert | agreement")
    customerType: Optional[str] = Field("all", description="all | zero_orders | first_time | repeat_customers | vip | dormant")
    partnerType: Optional[str] = Field("all")
    riderType: Optional[str] = Field("all")
    subject: str = Field(..., description="Outbound email subject line")
    message: str = Field(..., description="Campaign announcement body text or HTML")
    couponCode: Optional[str] = Field(None, description="Optional promo voucher code")
    ctaText: Optional[str] = Field(None, description="Optional primary CTA text")
    ctaUrl: Optional[str] = Field(None, description="Optional primary CTA URL")
    city: Optional[str] = Field("all", description="Target city / operational area or 'all'")
    pincode: Optional[str] = Field("all", description="Target pincode or 'all'")
    area: Optional[str] = Field("all", description="Target zone/area or 'all'")


async def _resolve_audience_recipients(
    audience: str,
    city: Optional[str] = "all",
    *,
    audiences: Optional[List[str]] = None,
    recipient_ids: Optional[List[str]] = None,
    customer_type: Optional[str] = "all",
    partner_type: Optional[str] = "all",
    rider_type: Optional[str] = "all",
    pincode: Optional[str] = "all",
    area: Optional[str] = "all",
) -> List[Dict[str, str]]:
    """Fetch real recipient emails across users, partner_profiles & rider_profiles."""
    effective_ctype = customer_type or "all"
    aud_low = (audience or "").strip().lower()
    if effective_ctype == "all" and aud_low in (
        "repeat_customers",
        "inactive_customers",
        "first_time",
        "zero_orders",
        "vip",
        "dormant",
    ):
        effective_ctype = aud_low

    rows, _ = await resolve_messaging_recipients(
        audience=audience,
        audiences=audiences,
        recipient_ids=recipient_ids,
        city=city or "all",
        pincode=pincode or "all",
        area=area or "all",
        customer_type=effective_ctype,
        partner_type=partner_type or "all",
        rider_type=rider_type or "all",
        require_email=True,
        limit=2000,
    )
    return [
        {
            "id": str(r.get("id") or ""),
            "email": str(r["email"]),
            "name": str(r.get("name") or "QuickPress Member"),
            "audience": str(r.get("role") or "customer"),
            "city": str(r.get("city") or ""),
            "pincode": str(r.get("pincode") or ""),
        }
        for r in rows
    ]


async def _run_campaign_worker(campaign_id: str, payload: Dict[str, Any], recipients: List[Dict[str, str]]) -> None:
    """Background async batch delivery engine respecting database rate limits."""
    logger.info("Starting batch delivery for Campaign #%s (%d recipients)", campaign_id, len(recipients))
    await email_repository.update_campaign_progress(campaign_id, status="sending")

    coupon = payload.get("couponCode")
    subject = payload.get("subject", "QuickPress Announcement")
    raw_message = payload.get("message", "")
    email_type = str(payload.get("emailType") or "offer").lower()
    cat_map = {
        "notice": "alert",
        "alert": "alert",
        "agreement": "onboarding",
        "offer": "manual",
        "promotion": "manual",
        "announcement": "manual",
    }
    log_category = cat_map.get(email_type, "manual")
    sent_by_name = payload.get("sentByName") or "Admin"
    sent_by_email = payload.get("sentByEmail") or ""
    sent_by_role = payload.get("sentByRole") or "admin"

    for idx, rec in enumerate(recipients):
        name = rec.get("name", "Valued Member")
        recipient_email = rec["email"]
        aud = rec.get("audience", "customer")

        formatted_body, badge_label, headline = render_typed_email_body(
            recipient_name=name,
            email_type=email_type,
            subject=subject,
            message=raw_message,
            coupon_code=coupon,
            cta_text=payload.get("ctaText") or ("Open QuickPress App" if aud == "customer" else ""),
            cta_url=payload.get("ctaUrl") or ("https://app.withquickpress.com" if email_type in ("offer", "promotion") else ""),
            sent_by_name=sent_by_name,
        )

        try:
            res = await email_service.dispatch_email(
                to=recipient_email,
                subject=subject,
                html=email_service._render_base_email(
                    preheader_text=subject,
                    badge_label=badge_label,
                    headline=headline,
                    subheadline="",
                    content_html=formatted_body,
                ),
                text=raw_message,
                recipient_name=name,
                audience=aud,
                category=log_category,
                sent_by=sent_by_name,
                metadata={
                    "campaignId": campaign_id,
                    "couponCode": coupon or "",
                    "emailType": email_type,
                    "sentByName": sent_by_name,
                    "sentByEmail": sent_by_email,
                    "sentByRole": sent_by_role,
                    "city": rec.get("city") or payload.get("city") or "",
                    "pincode": rec.get("pincode") or payload.get("pincode") or "",
                    "segment": payload.get("customerType") or payload.get("audience") or "",
                },
            )

            sent_inc = 1 if res.get("ok") else 0
            fail_inc = 0 if res.get("ok") else 1

            await email_repository.update_campaign_progress(
                campaign_id,
                sent_delta=sent_inc,
                failed_delta=fail_inc,
            )

        except Exception as err:
            logger.warning("Failed dispatch in campaign #%s to %s: %s", campaign_id, recipient_email, err)
            await email_repository.update_campaign_progress(campaign_id, failed_delta=1)

        if idx % 2 == 0 or idx == len(recipients) - 1:
            try:
                camp = await email_repository.get_campaign(campaign_id)
                await sio.emit("campaign.progress", camp, room="admin")
            except Exception:
                pass

        await asyncio.sleep(1.2)

    await email_repository.update_campaign_progress(campaign_id, status="completed")
    logger.info("Campaign #%s completed successfully.", campaign_id)


@router.get("")
async def list_campaigns(request: Request) -> Dict[str, Any]:
    """Retrieve all marketing broadcasts and historical batch stats."""
    client_ip = get_client_ip(request)
    await email_rate_limiter.enforce(
        key=f"ip:{client_ip}:list_campaigns",
        action="List Marketing Campaigns",
        max_requests=60,
        window_seconds=60,
    )
    items = await email_repository.list_campaigns()
    return {"items": items, "count": len(items)}


@router.get("/{campaign_id}")
async def get_campaign_detail(campaign_id: str) -> Dict[str, Any]:
    """Get single campaign details and open/click metrics."""
    camp = await email_repository.get_campaign(campaign_id)
    if not camp:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Campaign '{campaign_id}' not found",
        )
    return camp


@router.post("")
async def create_and_launch_campaign(
    payload: CreateCampaignPayload,
    background_tasks: BackgroundTasks,
    request: Request,
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Create and queue a multi-role email campaign, notice, alert, or offer blast."""
    client_ip = get_client_ip(request)
    await email_rate_limiter.enforce(
        key=f"ip:{client_ip}:create_campaign",
        action="Create Marketing Campaign",
        max_requests=10,
        window_seconds=300,
        error_message="Campaign creation limit reached (10 per 5m). Please wait before launching another campaign.",
    )

    actor = extract_admin_actor(user)
    recipients = await _resolve_audience_recipients(
        payload.audience,
        city=payload.city,
        audiences=payload.audiences,
        recipient_ids=payload.recipientIds,
        customer_type=payload.customerType,
        partner_type=payload.partnerType,
        rider_type=payload.riderType,
        pincode=payload.pincode,
        area=payload.area,
    )
    total_recipients = len(recipients)

    campaign_data = payload.model_dump()
    campaign_data["totalRecipients"] = total_recipients
    campaign_data["sentById"] = actor["id"]
    campaign_data["sentByName"] = actor["name"]
    campaign_data["sentByEmail"] = actor["email"]
    campaign_data["sentByRole"] = actor["role"]

    doc = await email_repository.create_campaign(campaign_data)
    campaign_id = doc["id"]

    active_roles = sorted({r["audience"] for r in recipients}) or (payload.audiences or [payload.audience])
    await record_messaging_activity_log(
        actor=actor,
        channel_group="email",
        action_type="individual" if payload.recipientIds else "campaign",
        category=payload.emailType or "offer",
        audiences=active_roles,
        title=payload.subject or payload.title,
        message_preview=payload.message,
        city=payload.city or "all",
        pincode=payload.pincode or "all",
        area=payload.area or "all",
        customer_type=payload.customerType or "all",
        partner_type=payload.partnerType or "all",
        rider_type=payload.riderType or "all",
        recipient_count=total_recipients,
        delivered_count=total_recipients,
        failed_count=0,
        recipient_samples=[r["email"] for r in recipients[:6]],
        metadata={"campaignId": campaign_id, "couponCode": payload.couponCode or ""},
    )

    if total_recipients > 0:
        background_tasks.add_task(
            _run_campaign_worker,
            campaign_id=campaign_id,
            payload=campaign_data,
            recipients=recipients,
        )

    return {
        "ok": True,
        "campaignId": campaign_id,
        "totalRecipients": total_recipients,
        "sentByName": actor["name"],
        "status": "queued" if total_recipients > 0 else "completed",
        "message": f"Campaign queued for {total_recipients} recipient{'s' if total_recipients != 1 else ''}.",
    }

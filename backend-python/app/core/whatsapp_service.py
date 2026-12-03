"""Meta WhatsApp Business Cloud API Engine (v20.0).

Handles login Authentication OTPs, automated order lifecycle template alerts,
Admin single & mass broadcast dispatches, template provisioning, delivery
receipts tracking, and simulation fallback for QuickPress Laundry Operations.
"""

from __future__ import annotations

import asyncio
import logging
import secrets
from typing import Any, Dict, List, Optional, Tuple

import httpx

from app.config import get_settings
from app.db.omni_channel_repositories import omni_channel_repo

logger = logging.getLogger(__name__)


def _sanitize_wa_phone(phone: str) -> str:
    """Normalize phone to WhatsApp E.164 digits without leading '+'."""
    digits = "".join(filter(str.isdigit, str(phone or "")))
    if len(digits) == 10:
        return f"91{digits}"
    if digits.startswith("0") and len(digits) == 11:
        return f"91{digits[1:]}"
    return digits


def _extract_display_text(message_payload: Dict[str, Any], display_body: Optional[str]) -> str:
    if display_body:
        return display_body
    if "text" in message_payload:
        return str((message_payload.get("text") or {}).get("body") or "")
    if "interactive" in message_payload:
        return str(((message_payload.get("interactive") or {}).get("body") or {}).get("text") or "")
    tpl = message_payload.get("template") or {}
    return f"Template: {tpl.get('name', 'custom')}"


def _sanitize_template_param(val: Any) -> str:
    """Meta rejects template parameters with tabs, newlines, or >4 consecutive spaces (#132018)."""
    cleaned = " ".join(str(val or "-").replace("\r", " ").replace("\n", " ").replace("\t", " ").split())
    return (cleaned or "-")[:1000]


def _build_template_payload(
    template_name: str,
    language_code: str,
    body_params: Optional[List[str]] = None,
    otp_copy_code: Optional[str] = None,
) -> Dict[str, Any]:
    """Build Meta Cloud API v20.0 'template' payload."""
    components: List[Dict[str, Any]] = []
    if body_params:
        components.append(
            {
                "type": "body",
                "parameters": [{"type": "text", "text": _sanitize_template_param(p)} for p in body_params],
            }
        )
    if otp_copy_code:
        components.append(
            {
                "type": "button",
                "sub_type": "url",
                "index": "0",
                "parameters": [{"type": "text", "text": str(otp_copy_code)}],
            }
        )

    template_obj: Dict[str, Any] = {
        "name": template_name,
        "language": {"code": language_code},
    }
    if components:
        template_obj["components"] = components

    return {"type": "template", "template": template_obj}


def get_recommended_meta_templates(language_code: str = "en_US") -> List[Dict[str, Any]]:
    """Return canonical Meta Graph API template definitions required by QuickPress."""
    settings = get_settings()
    lang = language_code or settings.whatsapp_template_language or "en_US"
    return [
        {
            "key": "login_otp",
            "name": settings.whatsapp_otp_template_name,
            "language": lang,
            "category": "AUTHENTICATION",
            "description": "6-digit Login / Signup OTP with 1-tap Copy Code button (Customer, Partner & Captain apps).",
            "payload": {
                "name": settings.whatsapp_otp_template_name,
                "language": lang,
                "category": "AUTHENTICATION",
                "message_send_ttl_seconds": 300,
                "components": [
                    {"type": "BODY", "add_security_recommendation": True},
                    {"type": "FOOTER", "code_expiration_minutes": 5},
                    {
                        "type": "BUTTONS",
                        "buttons": [{"type": "OTP", "otp_type": "COPY_CODE", "text": "Copy Code"}],
                    },
                ],
            },
        },
        {
            "key": "order_confirmed",
            "name": settings.whatsapp_order_confirmed_template,
            "language": lang,
            "category": "UTILITY",
            "description": "Order confirmed notification with pickup slot, garment count & total.",
            "payload": {
                "name": settings.whatsapp_order_confirmed_template,
                "language": lang,
                "category": "UTILITY",
                "components": [
                    {
                        "type": "BODY",
                        "text": (
                            "Hello {{1}}, your QuickPress order #{{2}} is confirmed! "
                            "Pickup Slot: {{3}}, Estimated Items: {{4}}, Total: Rs. {{5}}. "
                            "Our nearest delivery captain will be assigned shortly."
                        ),
                        "example": {"body_text": [["Rahul", "QP-2026", "10:00 AM - 11:00 AM", "5", "249.00"]]},
                    }
                ],
            },
        },
        {
            "key": "captain_assigned",
            "name": settings.whatsapp_captain_assigned_template,
            "language": lang,
            "category": "UTILITY",
            "description": "Captain assigned alert with ETA and contact number.",
            "payload": {
                "name": settings.whatsapp_captain_assigned_template,
                "language": lang,
                "category": "UTILITY",
                "components": [
                    {
                        "type": "BODY",
                        "text": (
                            "Hello {{1}}, Captain {{2}} is on the way to {{3}} for Order #{{4}}. "
                            "ETA: ~{{5}} mins | Captain Contact: {{6}}. Please track live in the QuickPress app."
                        ),
                        "example": {
                            "body_text": [["Rahul", "Amit Kumar", "pickup your laundry", "QP-2026", "15", "+919876543210"]]
                        },
                    }
                ],
            },
        },
        {
            "key": "pickup_otp",
            "name": settings.whatsapp_pickup_otp_template,
            "language": lang,
            "category": "UTILITY",
            "description": "Doorstep pickup verification OTP shared with captain at pickup.",
            "payload": {
                "name": settings.whatsapp_pickup_otp_template,
                "language": lang,
                "category": "UTILITY",
                "components": [
                    {
                        "type": "BODY",
                        "text": (
                            "Hello {{1}}, Captain {{2}} has arrived for Order #{{3}}. "
                            "Your Doorstep Pickup OTP is {{4}}. Share only when handing over your garments."
                        ),
                        "example": {"body_text": [["Rahul", "Amit Kumar", "QP-2026", "4821"]]},
                    }
                ],
            },
        },
        {
            "key": "clothes_inspected",
            "name": settings.whatsapp_clothes_inspected_template,
            "language": lang,
            "category": "UTILITY",
            "description": "Laundromat partner garment inspection and barcode count verification.",
            "payload": {
                "name": settings.whatsapp_clothes_inspected_template,
                "language": lang,
                "category": "UTILITY",
                "components": [
                    {
                        "type": "BODY",
                        "text": (
                            "Hello {{1}}, partner hub {{2}} inspected your laundry for Order #{{3}}. "
                            "Verified garments: {{4}}. Professional eco-wash and barcode tagging has started."
                        ),
                        "example": {"body_text": [["Rahul", "QuickPress Hub", "QP-2026", "5"]]},
                    }
                ],
            },
        },
        {
            "key": "out_for_delivery",
            "name": settings.whatsapp_out_for_delivery_template,
            "language": lang,
            "category": "UTILITY",
            "description": "Out for delivery notice with customer 4-digit delivery OTP.",
            "payload": {
                "name": settings.whatsapp_out_for_delivery_template,
                "language": lang,
                "category": "UTILITY",
                "components": [
                    {
                        "type": "BODY",
                        "text": (
                            "Hello {{1}}, your order #{{2}} is out for delivery with Captain {{3}}. "
                            "Your Delivery Verification OTP is {{4}}. Share only after receiving your sealed package."
                        ),
                        "example": {"body_text": [["Rahul", "QP-2026", "Amit Kumar", "7392"]]},
                    }
                ],
            },
        },
        {
            "key": "order_delivered",
            "name": settings.whatsapp_order_delivered_template,
            "language": lang,
            "category": "UTILITY",
            "description": "Order delivered confirmation with invoice & Google review link.",
            "payload": {
                "name": settings.whatsapp_order_delivered_template,
                "language": lang,
                "category": "UTILITY",
                "components": [
                    {
                        "type": "BODY",
                        "text": (
                            "Hello {{1}}, your QuickPress order #{{2}} has been delivered safely! "
                            "Download your GST invoice in the app or review your experience here. Thank you for choosing QuickPress!"
                        ),
                        "example": {"body_text": [["Rahul", "QP-2026"]]},
                    },
                    {
                        "type": "BUTTONS",
                        "buttons": [
                            {"type": "URL", "text": "Write Review To Claim Off", "url": "https://g.page/r/withquickpress/review"}
                        ],
                    },
                ],
            },
        },
        {
            "key": "announcement",
            "name": settings.whatsapp_broadcast_template,
            "language": lang,
            "category": "UTILITY",
            "description": "Admin service announcement / operational broadcast to users, partners or captains.",
            "payload": {
                "name": settings.whatsapp_broadcast_template,
                "language": lang,
                "category": "UTILITY",
                "components": [
                    {
                        "type": "BODY",
                        "text": "QuickPress Update — {{1}}: {{2}}. Open the QuickPress app for full details.",
                        "example": {
                            "body_text": [["Service Notice", "Express 45-min doorstep pickup is now active in your hub."]]
                        },
                    }
                ],
            },
        },
        {
            "key": "promo_offer",
            "name": settings.whatsapp_promo_template,
            "language": lang,
            "category": "MARKETING",
            "description": "Admin promotional / discount mass campaign template.",
            "payload": {
                "name": settings.whatsapp_promo_template,
                "language": lang,
                "category": "MARKETING",
                "components": [
                    {
                        "type": "BODY",
                        "text": "Hello {{1}}! {{2}} — {{3}} Use code {{4}} on the QuickPress app today.",
                        "example": {
                            "body_text": [["Rahul", "Festive Flat 50% OFF", "Valid on orders above Rs. 249", "FESTIVE50"]]
                        },
                    }
                ],
            },
        },
    ]


class WhatsAppService:
    """Meta WhatsApp Cloud API Gateway."""

    BASE_URL = "https://graph.facebook.com/v20.0"

    def __init__(self):
        pass

    async def _send_meta_request(
        self,
        to_phone: str,
        message_payload: Dict[str, Any],
        template_name: str,
        recipient_name: str = "Valued Customer",
        order_id: Optional[str] = None,
        buttons: Optional[List[Dict[str, str]]] = None,
        display_body: Optional[str] = None,
        bypass_admin_toggle: bool = False,
    ) -> Tuple[bool, str, Optional[str]]:
        """Sends WhatsApp payload to Meta Cloud API or simulates in local environment."""
        settings = get_settings()
        clean_phone = _sanitize_wa_phone(to_phone)
        if len(clean_phone) < 10:
            return False, "", "Invalid phone number for WhatsApp delivery"

        text_snippet = _extract_display_text(message_payload, display_body)

        # 0. Check Admin Dynamic Governance Toggle (skipped for mandatory login OTP)
        if not bypass_admin_toggle:
            try:
                from app.db.admin_repositories import admin_settings_repository

                admin_settings = await admin_settings_repository.get()
                omni_cfg = admin_settings.get("omniChannel") or {}
                if not omni_cfg.get("whatsappEnabled", True):
                    logger.info("WhatsApp notifications disabled in Admin Settings. Skipping dispatch.")
                    return True, "skipped_disabled_by_admin", None
            except Exception:
                pass

        # 1. Audit / Simulation Mode if credentials are not filled in .env
        if not settings.whatsapp_configured:
            fake_id = f"wamid.sim_{secrets.token_hex(8)}"
            await omni_channel_repo.record_whatsapp_log(
                to_phone=clean_phone,
                recipient_name=recipient_name,
                template_name=template_name,
                message_body=text_snippet,
                buttons=buttons or [],
                status="sent",
                message_id=fake_id,
                order_id=order_id,
                metadata={"mode": "simulation", "gateway": "Meta Cloud API Sandbox"},
            )
            logger.info(
                "[WHATSAPP SIMULATION] '%s' -> %s (+%s): %s",
                template_name,
                recipient_name,
                clean_phone,
                text_snippet[:120],
            )
            return True, fake_id, None

        # 2. Real Production Dispatch via Meta Graph API v20.0
        url = f"{self.BASE_URL}/{settings.whatsapp_phone_number_id}/messages"
        headers = {
            "Authorization": f"Bearer {settings.whatsapp_access_token}",
            "Content-Type": "application/json",
        }
        payload = {
            "messaging_product": "whatsapp",
            "recipient_type": "individual",
            "to": clean_phone,
            **message_payload,
        }

        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                res = await client.post(url, headers=headers, json=payload)
                data = res.json()

                if res.status_code in (200, 201):
                    msg_id = (data.get("messages") or [{}])[0].get("id", f"wamid.{secrets.token_hex(8)}")
                    await omni_channel_repo.record_whatsapp_log(
                        to_phone=clean_phone,
                        recipient_name=recipient_name,
                        template_name=template_name,
                        message_body=text_snippet,
                        buttons=buttons or [],
                        status="sent",
                        message_id=msg_id,
                        order_id=order_id,
                        metadata={"metaResponse": data, "mode": "production"},
                    )
                    return True, msg_id, None

                err_obj = data.get("error") or {}
                err_code = err_obj.get("code")
                err_msg = err_obj.get("message") or res.text
                if err_code:
                    err_msg = f"Meta #{err_code}: {err_msg}"
                logger.error("Meta WhatsApp API error (%s): %s", res.status_code, err_msg)
                await omni_channel_repo.record_whatsapp_log(
                    to_phone=clean_phone,
                    recipient_name=recipient_name,
                    template_name=template_name,
                    message_body=f"Failed dispatch: {err_msg}",
                    buttons=buttons or [],
                    status="failed",
                    order_id=order_id,
                    metadata={"error": err_msg, "statusCode": res.status_code, "metaError": err_obj},
                )
                return False, "", err_msg

        except Exception as exc:
            logger.error("WhatsApp network exception: %s", exc)
            await omni_channel_repo.record_whatsapp_log(
                to_phone=clean_phone,
                recipient_name=recipient_name,
                template_name=template_name,
                message_body=f"Network error: {exc}",
                buttons=buttons or [],
                status="failed",
                order_id=order_id,
                metadata={"error": str(exc)},
            )
            return False, "", str(exc)

    # -------------------------------------------------------------------------
    # AUTHENTICATION LOGIN OTP (META AUTHENTICATION TEMPLATE + POSTGRES STORE)
    # -------------------------------------------------------------------------

    async def send_login_otp_whatsapp(
        self,
        phone: str,
        role: str = "customer",
        ttl_seconds: Optional[int] = None,
    ) -> Tuple[bool, str, Optional[str]]:
        """Generates a 6-digit OTP, stores it in PostgreSQL, and sends via WhatsApp Auth Template."""
        settings = get_settings()
        ttl = ttl_seconds or settings.otp_ttl_seconds or 300
        clean_phone = _sanitize_wa_phone(phone)
        otp_code = f"{secrets.randbelow(900000) + 100000}"

        await omni_channel_repo.store_phone_otp(
            phone=clean_phone,
            code=otp_code,
            ttl_seconds=ttl,
            role=role,
        )

        template_name = settings.whatsapp_otp_template_name or "quickpress_login_otp"
        lang = settings.whatsapp_template_language or "en_US"
        payload = _build_template_payload(
            template_name=template_name,
            language_code=lang,
            body_params=[otp_code],
            otp_copy_code=otp_code,
        )

        # Never leak OTP codes to logs in production; log sandbox code only in non-production
        audit_body = (
            f"Login OTP (role={role}) dispatched via template '{template_name}' (valid {ttl // 60}m)"
            if (settings.whatsapp_configured or settings.app_env == "production")
            else f"[SANDBOX] Login OTP {otp_code} (role={role}, valid {ttl // 60}m)"
        )
        if settings.app_env != "production":
            logger.info("[WHATSAPP OTP SANDBOX] +%s (role=%s) OTP=%s", clean_phone, role, otp_code)

        ok, msg_id, err = await self._send_meta_request(
            to_phone=clean_phone,
            message_payload=payload,
            template_name=template_name,
            recipient_name=f"{role.title()} Login",
            buttons=[{"id": "copy_otp", "title": "Copy Code"}],
            display_body=audit_body,
            bypass_admin_toggle=True,
        )
        if not ok:
            return False, "whatsapp_cloud", err or "WhatsApp OTP dispatch failed"
        return True, "whatsapp_cloud" if settings.whatsapp_configured else "whatsapp_simulation", None

    async def verify_login_otp_code(self, phone: str, code: str) -> Tuple[bool, str]:
        """Verify 6-digit WhatsApp OTP stored in PostgreSQL omni_channel_repo."""
        return await omni_channel_repo.verify_phone_otp(phone, code)

    # -------------------------------------------------------------------------
    # LIFECYCLE TRANSACTIONAL WHATSAPP MESSAGES (META TEMPLATE + CLEAN AUDIT)
    # -------------------------------------------------------------------------

    async def send_order_confirmed_whatsapp(
        self,
        phone: str,
        customer_name: str,
        order_id: str,
        pickup_slot: str,
        amount: float,
        items_count: int = 1,
    ) -> Tuple[bool, str, Optional[str]]:
        """Sends WhatsApp confirmation when order is successfully placed."""
        settings = get_settings()
        body = (
            f"*Order Confirmed — QuickPress Laundry*\n\n"
            f"Hello *{customer_name}*,\n"
            f"Your order *#{order_id}* has been received and scheduled for pickup.\n\n"
            f"• Pickup Slot: {pickup_slot}\n"
            f"• Estimated Items: {items_count} garment(s)\n"
            f"• Total Amount: ₹{amount:.2f}\n\n"
            f"Our nearest delivery captain will be dispatched to your location shortly."
        )
        buttons = [
            {"id": "track_order", "title": "Track Order Live"},
            {"id": "support_help", "title": "Contact Support"},
        ]

        if settings.whatsapp_use_templates:
            payload = _build_template_payload(
                settings.whatsapp_order_confirmed_template,
                settings.whatsapp_template_language,
                [customer_name, order_id, pickup_slot, str(items_count), f"{amount:.2f}"],
            )
        else:
            payload = {
                "type": "interactive",
                "interactive": {
                    "type": "button",
                    "body": {"text": body},
                    "action": {
                        "buttons": [
                            {"type": "reply", "reply": {"id": b["id"], "title": b["title"]}} for b in buttons
                        ]
                    },
                },
            }

        return await self._send_meta_request(
            to_phone=phone,
            message_payload=payload,
            template_name=settings.whatsapp_order_confirmed_template,
            recipient_name=customer_name,
            order_id=order_id,
            buttons=buttons,
            display_body=body,
        )

    async def send_captain_assigned_whatsapp(
        self,
        phone: str,
        customer_name: str,
        order_id: str,
        captain_name: str,
        captain_phone: str,
        eta_minutes: int = 15,
        ride_type: str = "pickup",
    ) -> Tuple[bool, str, Optional[str]]:
        """Sends Captain details and live ETA when captain is assigned."""
        settings = get_settings()
        action_text = "pickup your laundry" if ride_type == "pickup" else "deliver your clean laundry"
        body = (
            f"*Delivery Captain Assigned — QuickPress*\n\n"
            f"Hello *{customer_name}*,\n"
            f"Captain *{captain_name}* is on the way to {action_text}.\n\n"
            f"• Estimated Arrival: ~{eta_minutes} mins\n"
            f"• Captain Contact: {captain_phone}\n"
            f"• Order ID: #{order_id}\n\n"
            f"Please keep your clothes ready for handoff."
        )
        buttons = [{"id": "track_rider", "title": "Track on Live Map"}]

        if settings.whatsapp_use_templates:
            payload = _build_template_payload(
                settings.whatsapp_captain_assigned_template,
                settings.whatsapp_template_language,
                [customer_name, captain_name, action_text, order_id, str(eta_minutes), captain_phone],
            )
        else:
            payload = {
                "type": "interactive",
                "interactive": {
                    "type": "button",
                    "body": {"text": body},
                    "action": {
                        "buttons": [
                            {"type": "reply", "reply": {"id": b["id"], "title": b["title"]}} for b in buttons
                        ]
                    },
                },
            }

        return await self._send_meta_request(
            to_phone=phone,
            message_payload=payload,
            template_name=settings.whatsapp_captain_assigned_template,
            recipient_name=customer_name,
            order_id=order_id,
            buttons=buttons,
            display_body=body,
        )

    async def send_pickup_otp_whatsapp(
        self,
        phone: str,
        customer_name: str,
        order_id: str,
        pickup_otp: str,
        captain_name: str,
    ) -> Tuple[bool, str, Optional[str]]:
        """Sends Doorstep Pickup OTP to customer when captain is arriving for collection."""
        settings = get_settings()
        body = (
            f"*Doorstep Pickup OTP — QuickPress*\n\n"
            f"Hello *{customer_name}*,\n"
            f"Captain *{captain_name}* has arrived to collect your laundry for Order *#{order_id}*.\n\n"
            f"• Pickup Verification OTP: *{pickup_otp}*\n"
            f"_(Share this 4-digit code with the captain only after handing over your clothes.)_\n\n"
            f"Track your order live anytime in the QuickPress app."
        )
        buttons = [{"id": "track_order", "title": "Track Live"}]

        if settings.whatsapp_use_templates:
            payload = _build_template_payload(
                settings.whatsapp_pickup_otp_template,
                settings.whatsapp_template_language,
                [customer_name, captain_name, order_id, str(pickup_otp)],
            )
        else:
            payload = {
                "type": "interactive",
                "interactive": {
                    "type": "button",
                    "body": {"text": body},
                    "action": {
                        "buttons": [
                            {"type": "reply", "reply": {"id": b["id"], "title": b["title"]}} for b in buttons
                        ]
                    },
                },
            }

        return await self._send_meta_request(
            to_phone=phone,
            message_payload=payload,
            template_name=settings.whatsapp_pickup_otp_template,
            recipient_name=customer_name,
            order_id=order_id,
            buttons=buttons,
            display_body=body,
        )

    async def send_clothes_inspected_whatsapp(
        self,
        phone: str,
        customer_name: str,
        order_id: str,
        verified_count: int,
        store_name: str,
    ) -> Tuple[bool, str, Optional[str]]:
        """Sends clothes count verification notice once partner checks items."""
        settings = get_settings()
        body = (
            f"*Clothes Count Verified — QuickPress Hub*\n\n"
            f"Hello *{customer_name}*,\n"
            f"Our partner laundromat *{store_name}* has received and inspected your garments.\n\n"
            f"• Verified Garments Count: {verified_count} Item(s)\n"
            f"• Care Stage: Sorting & Professional Eco-Wash started\n"
            f"• Order ID: #{order_id}\n\n"
            f"Every item has been tagged with a unique barcode for zero-mix assurance."
        )

        if settings.whatsapp_use_templates:
            payload = _build_template_payload(
                settings.whatsapp_clothes_inspected_template,
                settings.whatsapp_template_language,
                [customer_name, store_name, order_id, str(verified_count)],
            )
        else:
            payload = {"type": "text", "text": {"body": body}}

        return await self._send_meta_request(
            to_phone=phone,
            message_payload=payload,
            template_name=settings.whatsapp_clothes_inspected_template,
            recipient_name=customer_name,
            order_id=order_id,
            display_body=body,
        )

    async def send_out_for_delivery_whatsapp(
        self,
        phone: str,
        customer_name: str,
        order_id: str,
        delivery_otp: str,
        captain_name: str,
    ) -> Tuple[bool, str, Optional[str]]:
        """Sends Out for Delivery notification with customer delivery OTP."""
        settings = get_settings()
        body = (
            f"*Out for Delivery — QuickPress Fresh & Clean*\n\n"
            f"Hello *{customer_name}*,\n"
            f"Your laundry order *#{order_id}* has been steam-pressed and is out for delivery with Captain *{captain_name}*.\n\n"
            f"• Delivery Verification OTP: *{delivery_otp}*\n"
            f"_(Share this 4-digit code with the captain only after receiving your sealed package.)_\n\n"
            f"Thank you for choosing QuickPress!"
        )
        buttons = [{"id": "track_delivery", "title": "Track Captain Live"}]

        if settings.whatsapp_use_templates:
            payload = _build_template_payload(
                settings.whatsapp_out_for_delivery_template,
                settings.whatsapp_template_language,
                [customer_name, order_id, captain_name, str(delivery_otp)],
            )
        else:
            payload = {
                "type": "interactive",
                "interactive": {
                    "type": "button",
                    "body": {"text": body},
                    "action": {
                        "buttons": [
                            {"type": "reply", "reply": {"id": b["id"], "title": b["title"]}} for b in buttons
                        ]
                    },
                },
            }

        return await self._send_meta_request(
            to_phone=phone,
            message_payload=payload,
            template_name=settings.whatsapp_out_for_delivery_template,
            recipient_name=customer_name,
            order_id=order_id,
            buttons=buttons,
            display_body=body,
        )

    async def send_order_delivered_whatsapp(
        self,
        phone: str,
        customer_name: str,
        order_id: str,
        invoice_url: Optional[str] = None,
        google_review_url: str = "https://g.page/r/withquickpress/review",
    ) -> Tuple[bool, str, Optional[str]]:
        """Sends Order Delivered alert with invoice, Google review invite, and rating request."""
        settings = get_settings()
        body = (
            f"*Order Delivered Successfully — QuickPress*\n\n"
            f"Hello *{customer_name}*,\n"
            f"Your laundry order *#{order_id}* has been safely delivered.\n\n"
            f"We hope you love the crispness and fragrance of your fresh clothes!\n\n"
            f"Support your local care captain with a quick 5-star Google review:\n"
            f"{google_review_url}\n\n"
            f"Your official GST Tax Invoice is available for download."
        )
        buttons = [
            {"id": "rate_order", "title": "Rate Service"},
            {"id": "repeat_order", "title": "Book Next Laundry"},
        ]

        if settings.whatsapp_use_templates:
            payload = _build_template_payload(
                settings.whatsapp_order_delivered_template,
                settings.whatsapp_template_language,
                [customer_name, order_id],
            )
        else:
            payload = {
                "type": "interactive",
                "interactive": {
                    "type": "button",
                    "body": {"text": body},
                    "action": {
                        "buttons": [
                            {"type": "reply", "reply": {"id": b["id"], "title": b["title"]}} for b in buttons
                        ]
                    },
                },
            }

        return await self._send_meta_request(
            to_phone=phone,
            message_payload=payload,
            template_name=settings.whatsapp_order_delivered_template,
            recipient_name=customer_name,
            order_id=order_id,
            buttons=buttons,
            display_body=body,
        )

    # -------------------------------------------------------------------------
    # ADMIN PANEL TEMPLATE & MASS BROADCAST DISPATCH + META WABA TOOLS
    # -------------------------------------------------------------------------

    async def send_admin_message(
        self,
        phone: str,
        recipient_name: str,
        template_name: str,
        message_body: str,
        order_id: Optional[str] = None,
        mode: str = "auto",
        language_code: Optional[str] = None,
        template_params: Optional[List[str]] = None,
        title: str = "QuickPress Update",
        coupon_code: Optional[str] = None,
    ) -> Tuple[bool, str, Optional[str]]:
        """Dispatch single Admin message via approved Meta template or free-form session text."""
        settings = get_settings()
        lang = language_code or settings.whatsapp_template_language or "en_US"
        effective_mode = mode.lower().strip()
        if effective_mode == "auto":
            effective_mode = "template" if settings.whatsapp_use_templates else "text"

        if effective_mode == "text":
            payload: Dict[str, Any] = {"type": "text", "text": {"body": message_body}}
            used_template = template_name or "custom_session_text"
        else:
            used_template = template_name or settings.whatsapp_broadcast_template
            if template_params:
                params = [str(p) for p in template_params]
            elif used_template == settings.whatsapp_promo_template:
                params = [
                    recipient_name or "Valued Customer",
                    title or "QuickPress Offer",
                    message_body,
                    coupon_code or "QUICKPRESS",
                ]
            elif used_template == settings.whatsapp_order_confirmed_template:
                params = [recipient_name or "Customer", order_id or "QP-2026", "Scheduled", "1", "0.00"]
            elif used_template == settings.whatsapp_clothes_inspected_template:
                params = [recipient_name or "Customer", "QuickPress Hub", order_id or "QP-2026", "Garments"]
            elif used_template == settings.whatsapp_order_delivered_template:
                params = [recipient_name or "Customer", order_id or "QP-2026"]
            else:
                # Default quickpress_announcement: {{1}}=Title/Subject, {{2}}=Body
                used_template = (
                    settings.whatsapp_broadcast_template
                    if used_template in ("custom_announcement", "announcement")
                    else used_template
                )
                params = [title or "QuickPress Update", message_body]

            payload = _build_template_payload(used_template, lang, params)

        return await self._send_meta_request(
            to_phone=phone,
            message_payload=payload,
            template_name=used_template,
            recipient_name=recipient_name,
            order_id=order_id,
            display_body=message_body,
        )

    async def resolve_broadcast_recipients(
        self,
        audience: str = "customers",
        city: str = "all",
        segment: str = "all",
    ) -> List[Dict[str, str]]:
        """Resolve deduplicated phone/name recipients across users, partners, and riders."""
        from app.db.client import database

        audience_lower = (audience or "customers").strip().lower().rstrip("s")
        city_lower = (city or "all").strip().lower()
        segment_lower = (segment or "all").strip().lower()

        recipients: List[Dict[str, str]] = []
        all_users = await database.find_many("users", {})
        order_counts: Dict[str, int] = {}
        if segment_lower in ("repeat_customers", "inactive_customers", "new_customers", "vip"):
            try:
                orders = await database.find_many("customer_orders", {})
                for o in orders:
                    cid = str(o.get("customerId") or o.get("userId") or o.get("user_id") or "")
                    if cid:
                        order_counts[cid] = order_counts.get(cid, 0) + 1
            except Exception:
                pass

        for u in all_users:
            uid = str(u.get("_id") or u.get("id") or "")
            role = str(u.get("role") or "customer").lower()
            phone = str(u.get("phone") or "").strip()
            if not phone:
                continue
            ucity = str(u.get("city") or (u.get("address") or {}).get("city") or "").strip().lower()
            if city_lower != "all" and ucity and city_lower not in ucity:
                continue

            if role == "customer" and segment_lower in ("repeat_customers", "inactive_customers", "new_customers", "vip"):
                cnt = order_counts.get(uid, 0)
                if segment_lower == "repeat_customers" and cnt < 2:
                    continue
                if segment_lower == "new_customers" and cnt > 1:
                    continue
                if segment_lower == "inactive_customers" and cnt > 0:
                    continue

            if audience_lower in ("all", "everyone") or (
                audience_lower in ("customer", "all_customer") and role == "customer"
            ) or (
                audience_lower in ("partner", "all_partner") and role == "partner"
            ) or (
                audience_lower in ("rider", "all_rider", "captain") and role == "rider"
            ):
                recipients.append({"phone": phone, "name": str(u.get("name") or "Valued User")})

        if audience_lower in ("all", "everyone", "partner", "all_partner"):
            for p in await database.find_many("partner_profiles", {}):
                phone = str(p.get("phone") or p.get("ownerPhone") or "").strip()
                pcity = str(p.get("city") or "").strip().lower()
                if phone and (city_lower == "all" or not pcity or city_lower in pcity):
                    recipients.append({"phone": phone, "name": str(p.get("ownerName") or p.get("storeName") or "Partner")})

        if audience_lower in ("all", "everyone", "rider", "all_rider", "captain"):
            for r in await database.find_many("rider_profiles", {}):
                phone = str(r.get("phone") or "").strip()
                rcity = str(r.get("city") or "").strip().lower()
                if phone and (city_lower == "all" or not rcity or city_lower in rcity):
                    recipients.append({"phone": phone, "name": str(r.get("name") or "Captain")})

        return recipients

    async def send_bulk_whatsapp(
        self,
        recipients: List[Dict[str, str]],
        template_name: str,
        title: str,
        message_body: str,
        language_code: Optional[str] = None,
        template_params: Optional[List[str]] = None,
        coupon_code: Optional[str] = None,
        mode: str = "template",
        concurrency: int = 8,
    ) -> Dict[str, Any]:
        """Fan-out approved WhatsApp template/broadcast message across many recipients safely."""
        sem = asyncio.Semaphore(max(1, min(concurrency, 20)))
        seen_phones = set()
        unique_recipients: List[Dict[str, str]] = []

        for r in recipients:
            clean = _sanitize_wa_phone(r.get("phone") or "")
            if len(clean) < 10 or clean in seen_phones:
                continue
            seen_phones.add(clean)
            unique_recipients.append({"phone": clean, "name": r.get("name") or "Valued User"})

        async def _send_one(rec: Dict[str, str]) -> Tuple[str, bool, str, Optional[str]]:
            async with sem:
                ok, msg_id, err = await self.send_admin_message(
                    phone=rec["phone"],
                    recipient_name=rec["name"],
                    template_name=template_name,
                    message_body=message_body,
                    mode=mode,
                    language_code=language_code,
                    template_params=template_params,
                    title=title,
                    coupon_code=coupon_code,
                )
                return rec["phone"], ok, msg_id, err

        outcomes = await asyncio.gather(*[_send_one(r) for r in unique_recipients])
        sent_count = sum(1 for _, ok, _, _ in outcomes if ok)
        failed_items = [
            {"phone": ph, "error": err}
            for ph, ok, _, err in outcomes
            if not ok
        ]
        return {
            "total": len(unique_recipients),
            "sent": sent_count,
            "failed": len(failed_items),
            "errors": failed_items[:25],
        }

    async def list_meta_templates(self) -> Dict[str, Any]:
        """Fetch live templates from Meta WABA when configured, plus required QuickPress presets."""
        settings = get_settings()
        recommended = get_recommended_meta_templates(settings.whatsapp_template_language)
        if not (settings.whatsapp_configured and settings.whatsapp_business_account_id.strip()):
            return {
                "configured": False,
                "wabaId": settings.whatsapp_business_account_id or None,
                "metaTemplates": [],
                "recommended": [
                    {
                        "key": r["key"],
                        "name": r["name"],
                        "category": r["category"],
                        "language": r["language"],
                        "description": r["description"],
                        "metaStatus": "NOT_CONFIGURED",
                    }
                    for r in recommended
                ],
            }

        url = f"{self.BASE_URL}/{settings.whatsapp_business_account_id.strip()}/message_templates"
        headers = {"Authorization": f"Bearer {settings.whatsapp_access_token}"}
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                res = await client.get(url, headers=headers, params={"limit": 100})
                data = res.json()
                meta_items = data.get("data") or []
                status_by_name = {str(m.get("name")): str(m.get("status") or "UNKNOWN") for m in meta_items}
                return {
                    "configured": True,
                    "wabaId": settings.whatsapp_business_account_id.strip(),
                    "metaTemplates": meta_items,
                    "recommended": [
                        {
                            "key": r["key"],
                            "name": r["name"],
                            "category": r["category"],
                            "language": r["language"],
                            "description": r["description"],
                            "metaStatus": status_by_name.get(r["name"], "MISSING"),
                        }
                        for r in recommended
                    ],
                }
        except Exception as exc:
            logger.warning("Failed to list Meta WhatsApp templates: %s", exc)
            return {
                "configured": True,
                "error": str(exc),
                "wabaId": settings.whatsapp_business_account_id.strip(),
                "metaTemplates": [],
                "recommended": [
                    {
                        "key": r["key"],
                        "name": r["name"],
                        "category": r["category"],
                        "language": r["language"],
                        "description": r["description"],
                        "metaStatus": "UNKNOWN",
                    }
                    for r in recommended
                ],
            }

    async def bootstrap_meta_templates(self) -> Dict[str, Any]:
        """Submit missing QuickPress templates directly to Meta WABA via Graph API."""
        settings = get_settings()
        if not (settings.whatsapp_configured and settings.whatsapp_business_account_id.strip()):
            return {
                "ok": False,
                "error": "WHATSAPP_BUSINESS_ACCOUNT_ID, WHATSAPP_PHONE_NUMBER_ID, and WHATSAPP_ACCESS_TOKEN must be configured.",
                "results": [],
            }

        waba_id = settings.whatsapp_business_account_id.strip()
        url = f"{self.BASE_URL}/{waba_id}/message_templates"
        headers = {
            "Authorization": f"Bearer {settings.whatsapp_access_token}",
            "Content-Type": "application/json",
        }
        recommended = get_recommended_meta_templates(settings.whatsapp_template_language)
        results: List[Dict[str, Any]] = []

        async with httpx.AsyncClient(timeout=12.0) as client:
            for item in recommended:
                try:
                    res = await client.post(url, headers=headers, json=item["payload"])
                    data = res.json()
                    if res.status_code in (200, 201):
                        results.append(
                            {
                                "name": item["name"],
                                "category": item["category"],
                                "status": data.get("status", "SUBMITTED"),
                                "id": data.get("id"),
                                "ok": True,
                            }
                        )
                    else:
                        err = (data.get("error") or {}).get("message") or res.text
                        results.append(
                            {
                                "name": item["name"],
                                "category": item["category"],
                                "status": "EXISTS_OR_ERROR",
                                "ok": False,
                                "error": err,
                            }
                        )
                except Exception as exc:
                    results.append(
                        {
                            "name": item["name"],
                            "category": item["category"],
                            "status": "ERROR",
                            "ok": False,
                            "error": str(exc),
                        }
                    )

        return {"ok": True, "wabaId": waba_id, "results": results}


whatsapp_service = WhatsAppService()

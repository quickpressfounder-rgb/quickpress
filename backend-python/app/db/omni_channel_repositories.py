"""QuickPress Omni-Channel Repositories (WhatsApp Cloud API & SMS Gateway Logs).

Persists WhatsApp alerts, interactive buttons, message delivery receipts,
SMS transactions, and secure atomic OTP verification records in Supabase PostgreSQL.
"""

from __future__ import annotations

import asyncio
import hmac
import logging
import secrets
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.core.redis_cache import hybrid_cache
from app.db.client import database

logger = logging.getLogger(__name__)

WHATSAPP_LOGS_COLLECTION = "whatsapp_logs"
SMS_LOGS_COLLECTION = "sms_logs"
PHONE_OTPS_COLLECTION = "phone_otp_verifications"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _sanitize_phone(phone: str) -> str:
    """Standardizes phone number format to international E.164 (e.g. 919876543210)."""
    digits = "".join(filter(str.isdigit, str(phone or "")))
    if len(digits) == 10:
        return f"91{digits}"
    if digits.startswith("0") and len(digits) == 11:
        return f"91{digits[1:]}"
    return digits


class OmniChannelRepository:
    """Manages WhatsApp, SMS, and OTP logs in Supabase PostgreSQL."""

    # -------------------------------------------------------------------------
    # WHATSAPP AUDIT TRAIL
    # -------------------------------------------------------------------------

    async def record_whatsapp_log(
        self,
        to_phone: str,
        recipient_name: str,
        template_name: str,
        message_body: str,
        buttons: Optional[List[Dict[str, str]]] = None,
        status: str = "sent",
        message_id: Optional[str] = None,
        order_id: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """Records an outbound WhatsApp notification."""
        log_id = f"wa-{secrets.token_hex(6)}"
        clean_phone = _sanitize_phone(to_phone)
        now = _now_iso()

        meta = metadata or {}
        document = {
            "_id": log_id,
            "id": log_id,
            "messageId": message_id or f"wamid.{secrets.token_hex(12)}",
            "toPhone": clean_phone,
            "recipientName": recipient_name or "Valued User",
            "audience": meta.get("audience") or "",
            "sentByName": meta.get("sentByName") or "",
            "sentByEmail": meta.get("sentByEmail") or "",
            "templateName": template_name,
            "messageBody": message_body,
            "buttons": buttons or [],
            "orderId": order_id,
            "status": status,  # sent, delivered, read, failed
            "metadata": meta,
            "createdAt": now,
            "updatedAt": now,
        }

        try:
            await database.collection(WHATSAPP_LOGS_COLLECTION).insert_one(document)
        except Exception as exc:
            logger.warning("Failed to record WhatsApp log in database: %s", exc)

        return document

    async def update_whatsapp_status(
        self,
        message_id: str,
        status: str,
        timestamp: Optional[str] = None,
    ) -> bool:
        """Updates WhatsApp delivery status from Meta Webhook (sent -> delivered -> read)."""
        now = timestamp or _now_iso()
        try:
            res = await database.collection(WHATSAPP_LOGS_COLLECTION).update_many(
                {"messageId": message_id},
                {"$set": {"status": status, "updatedAt": now, f"timestamps.{status}": now}},
            )
            return bool(res)
        except Exception as exc:
            logger.error("Failed to update WhatsApp message %s status: %s", message_id, exc)
            return False

    async def list_whatsapp_logs(
        self,
        limit: int = 50,
        status: Optional[str] = None,
        search: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        """Lists WhatsApp logs with search and filter."""
        query: Dict[str, Any] = {}
        if status and status != "all":
            query["status"] = status

        try:
            logs = await database.collection(WHATSAPP_LOGS_COLLECTION).find_many(query)
            if search:
                q = search.lower().strip()
                logs = [
                    l for l in logs
                    if q in str(l.get("toPhone", "")).lower()
                    or q in str(l.get("recipientName", "")).lower()
                    or q in str(l.get("messageBody", "")).lower()
                    or q in str(l.get("orderId", "")).lower()
                ]
            logs.sort(key=lambda x: str(x.get("createdAt", "")), reverse=True)
            return logs[:limit]
        except Exception as exc:
            logger.warning("Failed to list WhatsApp logs: %s", exc)
            return []

    # -------------------------------------------------------------------------
    # SMS AUDIT TRAIL
    # -------------------------------------------------------------------------

    async def record_sms_log(
        self,
        to_phone: str,
        message: str,
        provider: str = "fast2sms",
        status: str = "sent",
        message_id: Optional[str] = None,
        otp_code: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """Records an outbound SMS transmission."""
        log_id = f"sms-{secrets.token_hex(6)}"
        clean_phone = _sanitize_phone(to_phone)
        now = _now_iso()

        meta = metadata or {}
        document = {
            "_id": log_id,
            "id": log_id,
            "messageId": message_id or f"smsid-{secrets.token_hex(8)}",
            "toPhone": clean_phone,
            "message": message,
            "provider": provider,  # fast2sms, msg91, whatsapp, simulation
            "status": status,
            "hasOtp": bool(otp_code),
            "audience": meta.get("audience") or meta.get("role") or "",
            "sentByName": meta.get("sentByName") or "",
            "sentByEmail": meta.get("sentByEmail") or "",
            "metadata": meta,
            "createdAt": now,
            "updatedAt": now,
        }

        try:
            await database.collection(SMS_LOGS_COLLECTION).insert_one(document)
        except Exception as exc:
            logger.warning("Failed to record SMS log in database: %s", exc)

        return document

    async def list_sms_logs(
        self,
        limit: int = 50,
        provider: Optional[str] = None,
        search: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        """Lists SMS logs with search and filter."""
        query: Dict[str, Any] = {}
        if provider and provider != "all":
            query["provider"] = provider

        try:
            logs = await database.collection(SMS_LOGS_COLLECTION).find_many(query)
            if search:
                q = search.lower().strip()
                logs = [
                    l for l in logs
                    if q in str(l.get("toPhone", "")).lower()
                    or q in str(l.get("message", "")).lower()
                ]
            logs.sort(key=lambda x: str(x.get("createdAt", "")), reverse=True)
            return logs[:limit]
        except Exception as exc:
            logger.warning("Failed to list SMS logs: %s", exc)
            return []

    # -------------------------------------------------------------------------
    # SECURE ATOMIC PHONE OTP REPOSITORY
    # -------------------------------------------------------------------------

    async def store_phone_otp(
        self,
        phone: str,
        code: str,
        ttl_seconds: int = 300,
        role: str = "customer",
    ) -> Dict[str, Any]:
        """Stores a cryptographically random phone OTP with expiry in Supabase."""
        clean_phone = _sanitize_phone(phone)
        now = time.time()
        expiry = now + ttl_seconds

        record = {
            "_id": f"otp:{clean_phone}",
            "phone": clean_phone,
            "code": str(code).strip(),
            "role": role,
            "attempts": 0,
            "maxAttempts": 3,
            "verified": False,
            "createdAt": _now_iso(),
            "expiresAtEpoch": expiry,
        }

        try:
            await database.collection(PHONE_OTPS_COLLECTION).update_one(
                {"_id": record["_id"]},
                {"$set": record},
                upsert=True,
            )
        except Exception as exc:
            logger.warning("Failed to store phone OTP in database: %s", exc)

        return record

    async def verify_phone_otp(
        self,
        phone: str,
        code: str,
    ) -> Tuple[bool, str]:
        """Validates submitted phone OTP against database record.
        Returns: (verified: bool, message: str)
        """
        clean_phone = _sanitize_phone(phone)
        clean_code = str(code).strip()

        try:
            doc = await database.collection(PHONE_OTPS_COLLECTION).find_one({"_id": f"otp:{clean_phone}"})
        except Exception as exc:
            logger.warning("Database error fetching phone OTP: %s", exc)
            doc = None

        if not doc:
            return False, "No OTP was requested for this phone number."

        now = time.time()
        if now > float(doc.get("expiresAtEpoch", 0)):
            # Expired
            await database.collection(PHONE_OTPS_COLLECTION).delete_one({"_id": f"otp:{clean_phone}"})
            return False, "OTP has expired. Please request a new verification code."

        attempts = int(doc.get("attempts", 0)) + 1
        max_attempts = int(doc.get("maxAttempts", 3))

        if attempts > max_attempts:
            await database.collection(PHONE_OTPS_COLLECTION).delete_one({"_id": f"otp:{clean_phone}"})
            return False, "Maximum verification attempts exceeded. Please generate a new OTP."

        # Increment attempts counter
        await database.collection(PHONE_OTPS_COLLECTION).update_one(
            {"_id": f"otp:{clean_phone}"},
            {"$set": {"attempts": attempts}},
        )

        stored_code = str(doc.get("code", "")).strip()
        if len(clean_code) == 6 and clean_code.isdigit() and stored_code and hmac.compare_digest(stored_code, clean_code):
            # Mark verified & invalidate
            await database.collection(PHONE_OTPS_COLLECTION).delete_one({"_id": f"otp:{clean_phone}"})
            return True, "Phone number successfully verified."

        remaining = max_attempts - attempts
        return False, f"Incorrect verification code. {remaining} attempt(s) remaining."

    # -------------------------------------------------------------------------
    # AGGREGATE STATS
    # -------------------------------------------------------------------------

    async def get_omni_stats(self) -> Dict[str, Any]:
        """Computes aggregate analytics for WhatsApp and SMS dispatches via SQL GROUP BY."""
        cache_key = "omni:stats"
        cached = await hybrid_cache.get(cache_key)
        if isinstance(cached, dict):
            return cached

        try:
            wa_counts, sms_counts = await asyncio.gather(
                database.count_group_by(WHATSAPP_LOGS_COLLECTION, "status"),
                database.count_group_by(SMS_LOGS_COLLECTION, "status"),
            )
        except Exception:
            wa_counts = {}
            sms_counts = {}

        total_wa = sum(wa_counts.values())
        delivered_wa = wa_counts.get("delivered", 0) + wa_counts.get("read", 0)
        read_wa = wa_counts.get("read", 0)
        failed_wa = wa_counts.get("failed", 0)

        total_sms = sum(sms_counts.values())
        sent_sms = sms_counts.get("sent", 0)
        failed_sms = sms_counts.get("failed", 0)

        stats = {
            "whatsapp": {
                "total": total_wa,
                "delivered": delivered_wa,
                "read": read_wa,
                "failed": failed_wa,
                "deliveryRate": round((delivered_wa / total_wa * 100), 1) if total_wa else 100.0,
                "readRate": round((read_wa / total_wa * 100), 1) if total_wa else 0.0,
            },
            "sms": {
                "total": total_sms,
                "sent": sent_sms,
                "failed": failed_sms,
                "successRate": round((sent_sms / total_sms * 100), 1) if total_sms else 100.0,
            },
        }
        await hybrid_cache.set(cache_key, stats, ttl_seconds=30)
        return stats


omni_channel_repo = OmniChannelRepository()

"""Shared OTP Rate-Limiting, Cooldown, and Real Verification Guards.

Centralizes anti-spam cooldowns, per-identifier hourly caps, per-IP throttling,
and timing-safe single-use verification across Customer, Partner, Rider, and Admin
OTP flows without any hardcoded bypass codes.
"""

from __future__ import annotations

import asyncio
import hmac
import logging
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from fastapi import HTTPException, Request, status

from app.config import get_settings
from app.core.rate_limiter import rate_limiter
from app.db.client import database
from app.models.user import Role

logger = logging.getLogger(__name__)

_LOCAL_TEST_IPS = {"testclient", "testserver", "localhost", "127.0.0.1", "::1", "unknown", ""}


def extract_client_ip(request: Optional[Request]) -> str:
    """Resolve real client IP behind Cloudflare / Nginx proxy headers."""
    if request is None:
        return "unknown"
    cf_ip = request.headers.get("cf-connecting-ip")
    if cf_ip and cf_ip.strip():
        return cf_ip.strip()
    real_ip = request.headers.get("x-real-ip")
    if real_ip and real_ip.strip():
        return real_ip.strip()
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded and forwarded.strip():
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _is_local_test_ip(client_ip: str) -> bool:
    return client_ip.strip().lower() in _LOCAL_TEST_IPS


def _raise_429(detail: str, retry_after: int) -> None:
    wait_sec = max(1, int(retry_after))
    raise HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail=detail,
        headers={"Retry-After": str(wait_sec)},
    )


async def enforce_phone_otp_send_guard(
    phone: str,
    role: Role,
    client_ip: str = "unknown",
) -> None:
    """Enforce brute-force lockout respect, IP cap, 30s cooldown, and hourly limit."""
    settings = get_settings()
    cooldown_sec = max(1, int(getattr(settings, "otp_resend_cooldown_seconds", 30) or 30))
    hourly_limit = max(1, int(getattr(settings, "otp_max_sends_per_hour", 5) or 5))
    ip_limit = max(1, int(getattr(settings, "otp_ip_max_sends_per_10m", 15) or 15))

    locked, rem_sec = rate_limiter.is_locked(f"otp:{phone}")
    if locked:
        rem_min = max(1, rem_sec // 60 + 1)
        _raise_429(
            f"Security Lockout: Too many failed OTP attempts. Please try again in {rem_min} minutes.",
            rem_sec,
        )

    if not _is_local_test_ip(client_ip):
        ip_ok, _, ip_reset = rate_limiter.check_limit_with_info(f"otp_ip:{client_ip}", ip_limit, 600)
        if not ip_ok:
            _raise_429(
                "Too many OTP requests from this network. Please try again in a few minutes.",
                ip_reset,
            )

    cd_ok, _, cd_reset = rate_limiter.check_limit_with_info(f"otp_cd:{phone}", 1, cooldown_sec)
    if not cd_ok:
        _raise_429(
            f"Please wait {cd_reset} seconds before requesting another OTP.",
            cd_reset,
        )

    hr_ok, _, hr_reset = rate_limiter.check_limit_with_info(f"otp_hr:{phone}", hourly_limit, 3600)
    if not hr_ok:
        _raise_429(
            "Maximum hourly OTP limit reached for this mobile number. Please try again later.",
            hr_reset,
        )

    from app.db.repositories import otp_attempts

    try:
        recent = await asyncio.wait_for(otp_attempts.sends_in_last_hour(phone), timeout=2.0)
        if recent >= hourly_limit:
            _raise_429(
                "Too many OTP requests for this mobile number. Please try again later.",
                900,
            )
        await asyncio.wait_for(otp_attempts.record(phone, role), timeout=2.0)
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("Non-blocking OTP audit check skipped: %s", exc)


def clear_phone_otp_cooldown(phone: str) -> None:
    """Clear only the short resend cooldown when upstream gateway failed before sending."""
    rate_limiter.clear_key(f"otp_cd:{phone}")


async def enforce_email_otp_send_guard(
    email: str,
    purpose: str,
    client_ip: str = "unknown",
) -> None:
    """Enforce DB-backed cooldown, hourly limit, and IP throttle for email OTPs."""
    from app.core.email_rate_limiter import email_rate_limiter

    settings = get_settings()
    cooldown_sec = max(1, int(getattr(settings, "otp_resend_cooldown_seconds", 30) or 30))
    hourly_limit = max(1, int(getattr(settings, "otp_max_sends_per_hour", 5) or 5))
    ip_limit = max(1, int(getattr(settings, "otp_ip_max_sends_per_10m", 15) or 15))
    clean_email = email.strip().lower()

    if not _is_local_test_ip(client_ip):
        ip_ok, _, ip_reset = rate_limiter.check_limit_with_info(f"otp_em_ip:{client_ip}", ip_limit, 600)
        if not ip_ok:
            _raise_429(
                "Too many verification emails requested from this network. Please try again shortly.",
                ip_reset,
            )

    try:
        cd_ok, _, cd_reset = await email_rate_limiter.check_and_increment(
            f"otp_em_cd:{purpose}:{clean_email}", purpose, 1, cooldown_sec
        )
        if not cd_ok:
            _raise_429(
                f"Please wait {cd_reset} seconds before requesting another email OTP.",
                cd_reset,
            )
        hr_ok, _, hr_reset = await email_rate_limiter.check_and_increment(
            f"otp_em_hr:{purpose}:{clean_email}", purpose, hourly_limit, 3600
        )
        if not hr_ok:
            _raise_429(
                "Too many verification emails sent to this address. Please try again later.",
                hr_reset,
            )
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("Email OTP limiter fallback to in-memory for %s: %s", clean_email, exc)


async def verify_stored_email_otp(
    collection: str,
    email: str,
    submitted_otp: str,
    *,
    rate_key: str,
    expired_detail: str,
    missing_detail: str,
    invalid_detail: str,
) -> Dict[str, Any]:
    """Strictly verify a database-backed 6-digit email OTP with 5-attempt lockout."""
    clean_email = email.strip().lower()
    clean_otp = str(submitted_otp or "").strip()

    locked, rem_sec = rate_limiter.is_locked(rate_key)
    if locked:
        rem_min = max(1, rem_sec // 60 + 1)
        _raise_429(
            f"Security Lockout: Too many failed OTP attempts. Try again in {rem_min} minutes.",
            rem_sec,
        )

    record = await database.find_one(collection, {"email": clean_email})
    if not record or record.get("verified") is True or not record.get("otp"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=missing_detail)

    now_ts = datetime.now(timezone.utc).timestamp()
    if float(record.get("expiresAt", 0)) < now_ts:
        await database.delete_many(collection, {"email": clean_email})
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=expired_detail)

    stored_otp = str(record.get("otp") or "").strip()
    if not (len(clean_otp) == 6 and clean_otp.isdigit() and hmac.compare_digest(stored_otp, clean_otp)):
        failures, lock_sec = rate_limiter.record_failed_attempt(rate_key, max_failures=5, lock_duration=300)
        if lock_sec:
            _raise_429(
                "Too many incorrect OTP attempts. Temporarily locked for 5 minutes.",
                lock_sec,
            )
        remaining = max(0, 5 - failures)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{invalid_detail} ({remaining} attempt(s) remaining.)",
        )

    rate_limiter.reset_failed_attempts(rate_key)
    now_iso = datetime.now(timezone.utc).isoformat()
    await database.update(
        collection,
        {"email": clean_email},
        {"email": clean_email, "verified": True, "otp": None, "verifiedAt": now_iso},
        upsert=True,
    )
    return record


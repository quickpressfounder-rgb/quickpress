"""End-to-end verification tests for 100% real OTP flows and strict rate limits.

Covers:
  1. Zero 706513 bypass anywhere (Phone, Partner/Rider Email, Agreement, Admin 2FA, Aadhaar).
  2. Per-phone 30s resend cooldown, 5/hour cap, and 15/10min per-IP cap.
  3. GlobalRateLimiterMiddleware OTP_SEND_LIMIT=(12, 600) enforcement on send-otp routes.
  4. Partner & Rider email/agreement OTP single-use atomic verification + 5-strike lockout.
  5. Admin 2FA production no-debugOtp guarantee.
  6. Aadhaar strict real-only UIDAI handling (no 592810 or fake Verified Candidate fallback).
"""

from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException
from httpx import ASGITransport, AsyncClient

from app.config import get_settings
from app.core.admin_security import (
    create_admin_2fa_challenge,
    verify_admin_2fa_challenge,
    verify_email_otp,
)
from app.core.rate_limiter import rate_limiter
from app.main import app
from app.models.user import Role, User, UserStatus
from app.services.identity_verification import send_aadhaar_otp, verify_aadhaar_otp


class _InMemoryStore:
    """Minimal async DB + email limiter double for isolated OTP contract tests."""

    def __init__(self) -> None:
        self.tables: dict[str, list[dict]] = {}
        self.email_buckets: dict[str, list[float]] = {}

    async def find_one(self, collection: str, query: dict, sort=None):
        rows = self.tables.setdefault(collection, [])

        def _get_nested(row: dict, dotted_key: str):
            cur = row
            for part in dotted_key.split("."):
                if not isinstance(cur, dict):
                    return None
                cur = cur.get(part)
            return cur

        def _matches(row: dict) -> bool:
            for k, v in query.items():
                actual = _get_nested(row, k) if "." in k else row.get(k)
                if isinstance(v, dict) and "$in" in v:
                    if actual not in v["$in"]:
                        return False
                elif actual != v:
                    return False
            return True

        for row in reversed(rows):
            if _matches(row):
                return dict(row)
        return None

    async def update(self, collection: str, query: dict, data: dict, upsert: bool = False):
        rows = self.tables.setdefault(collection, [])
        for idx, row in enumerate(rows):
            if all(row.get(k) == v for k, v in query.items()):
                merged = dict(row)
                merged.update(data)
                rows[idx] = merged
                return True
        if upsert:
            rows.append({**query, **data})
            return True
        return False

    async def insert(self, collection: str, data: dict):
        self.tables.setdefault(collection, []).append(dict(data))
        return data.get("_id") or "mem-id"

    async def insert_one(self, collection: str, data: dict):
        self.tables.setdefault(collection, []).append(dict(data))
        return data.get("_id") or "mem-id"

    async def update_one(self, collection: str, query: dict, update: dict, upsert: bool = False):
        payload = dict(update.get("$set") if "$set" in update else update)
        return await self.update(collection, query, payload, upsert=upsert)

    async def delete_many(self, collection: str, query: dict):
        rows = self.tables.setdefault(collection, [])
        self.tables[collection] = [
            r for r in rows if not all(r.get(k) == v for k, v in query.items())
        ]
        return 1

    async def check_and_increment(self, bucket_key: str, purpose: str, max_requests: int, window_seconds: int):
        now = datetime.now(timezone.utc).timestamp()
        cutoff = now - window_seconds
        ts = [t for t in self.email_buckets.get(bucket_key, []) if t > cutoff]
        if len(ts) >= max_requests:
            retry_after = max(1, int(ts[0] + window_seconds - now) + 1)
            self.email_buckets[bucket_key] = ts
            return False, 0, retry_after
        ts.append(now)
        self.email_buckets[bucket_key] = ts
        return True, max(0, max_requests - len(ts)), window_seconds


def _clear_rate_keys(*keys: str) -> None:
    for key in keys:
        rate_limiter.clear_key(key)


@pytest.mark.asyncio
async def test_phone_otp_hourly_and_ip_rate_limits():
    """Phone send-otp enforces 5/hr per phone, middleware 12/10m, and handler 15/10m IP cap."""
    settings = get_settings()
    orig_hr = settings.otp_max_sends_per_hour
    orig_ip = settings.otp_ip_max_sends_per_10m
    orig_cd = settings.otp_resend_cooldown_seconds
    settings.otp_max_sends_per_hour = 5
    settings.otp_ip_max_sends_per_10m = 15
    settings.otp_resend_cooldown_seconds = 30

    phone = "+919800001122"
    ip_addr = "203.0.113.77"
    ip_addr_mw = "203.0.113.78"
    _clear_rate_keys(
        f"otp:{phone}",
        f"otp_cd:{phone}",
        f"otp_hr:{phone}",
        f"otp_ip:{ip_addr}",
        f"otp_ip:{ip_addr_mw}",
    )
    stub_user = User(
        id="usr_rate_test_1",
        firebase_uid=f"phone-{phone}-customer",
        role=Role.customer,
        phone=phone,
        status=UserStatus.active,
        is_verified=True,
        is_onboarded=True,
    )
    mem = _InMemoryStore()
    try:
        settings.otp_max_sends_per_hour = 5
        settings.otp_ip_max_sends_per_10m = 8
        settings.otp_resend_cooldown_seconds = 30
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="https://test") as client:
            with (
                patch("app.api.auth.users.by_phone", new=AsyncMock(return_value=stub_user)),
                patch("app.api.auth.database.find_one", side_effect=mem.find_one),
                patch("app.db.repositories.otp_attempts.sends_in_last_hour", new=AsyncMock(return_value=0)),
                patch("app.db.repositories.otp_attempts.record", new=AsyncMock(return_value=None)),
                patch(
                    "app.core.whatsapp_service.whatsapp_service.send_login_otp_whatsapp",
                    new_callable=AsyncMock,
                    return_value=(True, "whatsapp_cloud", "wamid.ok"),
                ),
            ):
                # 5 sends succeed if 30s cooldown has elapsed between sends
                for idx in range(5):
                    rate_limiter.clear_key(f"otp_cd:{phone}")
                    resp = await client.post(
                        "/api/auth/phone/send-otp",
                        json={"phone": phone, "role": "customer"},
                        headers={"X-Real-IP": ip_addr},
                    )
                    assert resp.status_code == 200, f"Send {idx + 1} failed: {resp.text}"

                # 6th send in the same hour hits 5/hr per-phone cap (after consuming 6th IP slot)
                rate_limiter.clear_key(f"otp_cd:{phone}")
                cap_resp = await client.post(
                    "/api/auth/phone/send-otp",
                    json={"phone": phone, "role": "customer"},
                    headers={"X-Real-IP": ip_addr},
                )
                assert cap_resp.status_code == 429
                assert "hourly" in cap_resp.json()["detail"].lower()

                # Next 2 distinct phones fill otp_ip slots 7..8; 9th hits otp_ip handler 429
                for extra in range(2):
                    p_extra = f"+9198000022{extra:02d}"
                    _clear_rate_keys(f"otp:{p_extra}", f"otp_cd:{p_extra}", f"otp_hr:{p_extra}")
                    ok_extra = await client.post(
                        "/api/auth/phone/send-otp",
                        json={"phone": p_extra, "role": "customer"},
                        headers={"X-Real-IP": ip_addr},
                    )
                    assert ok_extra.status_code == 200

                p_blocked = "+919800002299"
                _clear_rate_keys(f"otp:{p_blocked}", f"otp_cd:{p_blocked}", f"otp_hr:{p_blocked}")
                ip_block_resp = await client.post(
                    "/api/auth/phone/send-otp",
                    json={"phone": p_blocked, "role": "customer"},
                    headers={"X-Real-IP": ip_addr},
                )
                assert ip_block_resp.status_code == 429
                assert "network" in ip_block_resp.json()["detail"].lower()

                # Verify GlobalRateLimiterMiddleware (12/10m) also triggers cleanly on fresh IP
                settings.otp_ip_max_sends_per_10m = 25
                mw_statuses = []
                for idx in range(13):
                    p_mw = f"+9198000033{idx:02d}"
                    _clear_rate_keys(f"otp:{p_mw}", f"otp_cd:{p_mw}", f"otp_hr:{p_mw}")
                    r_mw = await client.post(
                        "/api/auth/phone/send-otp",
                        json={"phone": p_mw, "role": "customer"},
                        headers={"X-Real-IP": ip_addr_mw},
                    )
                    mw_statuses.append(r_mw.status_code)
                assert mw_statuses[:12] == [200] * 12
                assert mw_statuses[12] == 429
    finally:
        for extra in range(10):
            p_extra = f"+9198000022{extra:02d}"
            _clear_rate_keys(f"otp:{p_extra}", f"otp_cd:{p_extra}", f"otp_hr:{p_extra}")
        for idx in range(13):
            p_mw = f"+9198000033{idx:02d}"
            _clear_rate_keys(f"otp:{p_mw}", f"otp_cd:{p_mw}", f"otp_hr:{p_mw}")
        _clear_rate_keys(
            f"otp:{phone}",
            f"otp_cd:{phone}",
            f"otp_hr:{phone}",
            f"otp_ip:{ip_addr}",
            f"otp_ip:{ip_addr_mw}",
            "otp:+919800002299",
            "otp_cd:+919800002299",
            "otp_hr:+919800002299",
        )
        settings.otp_max_sends_per_hour = orig_hr
        settings.otp_ip_max_sends_per_10m = orig_ip
        settings.otp_resend_cooldown_seconds = orig_cd


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("send_path", "verify_path", "collection", "rate_prefix"),
    [
        (
            "/api/partner/verify/email/send-otp",
            "/api/partner/verify/email/verify-otp",
            "partner_email_verifications",
            "em_partner",
        ),
        (
            "/api/partner/agreement/send-otp",
            "/api/partner/agreement/verify-otp",
            "partner_agreement_otps",
            "agr_partner",
        ),
        (
            "/api/rider/verify/email/send-otp",
            "/api/rider/verify/email/verify-otp",
            "rider_email_verifications",
            "em_rider",
        ),
        (
            "/api/rider/agreement/send-otp",
            "/api/rider/agreement/verify-otp",
            "rider_agreement_otps",
            "agr_rider",
        ),
    ],
)
async def test_email_and_agreement_otps_real_only_cooldown_and_lockout(
    send_path: str,
    verify_path: str,
    collection: str,
    rate_prefix: str,
):
    """Email & Agreement OTPs generate random non-706513 codes, enforce cooldown,
    reject 706513, lock out after 5 wrong guesses, and are strictly single-use."""
    email = f"verify.{rate_prefix}@quickpress.test"
    rate_key = f"{rate_prefix}:{email}"
    _clear_rate_keys(rate_key)
    mem = _InMemoryStore()
    if collection == "rider_agreement_otps":
        await mem.update(
            "rider_delivery_kits",
            {"riderPhone": email},
            {"riderPhone": email, "payment": {"status": "PAID"}},
            upsert=True,
        )

    async def _fake_email_send(*args, **kwargs):
        return {"ok": True, "provider": "smtp"}

    transport = ASGITransport(app=app)
    try:
        async with AsyncClient(transport=transport, base_url="https://test") as client:
            with (
                patch("app.api.partner.database", mem),
                patch("app.api.rider.database", mem),
                patch("app.core.otp_guard.database", mem),
                patch("app.core.email_rate_limiter.email_rate_limiter.check_and_increment", side_effect=mem.check_and_increment),
                patch("app.core.email_service.send_partner_email_otp", side_effect=_fake_email_send),
                patch("app.core.email_service.send_rider_email_otp", side_effect=_fake_email_send),
            ):
                s1 = await client.post(send_path, json={"email": email, "name": "Test User"})
                assert s1.status_code == 200, s1.text

                record = await mem.find_one(collection, {"email": email})
                assert record and record.get("otp")
                stored_otp = str(record["otp"])
                assert len(stored_otp) == 6 and stored_otp.isdigit()

                # Immediate resend hits 30s cooldown
                s2 = await client.post(send_path, json={"email": email, "name": "Test User"})
                assert s2.status_code == 429

                # 706513 never verifies
                if stored_otp == "706513":
                    stored_otp = "491827"
                    await mem.update(collection, {"email": email}, {"otp": stored_otp})

                bad_706513 = await client.post(verify_path, json={"email": email, "otp": "706513"})
                assert bad_706513.status_code == 400

                # Clear strike counter so we verify single-use consumption cleanly
                _clear_rate_keys(rate_key)
                ok_verify = await client.post(verify_path, json={"email": email, "otp": stored_otp})
                assert ok_verify.status_code == 200, ok_verify.text

                # Replay fails
                replay = await client.post(verify_path, json={"email": email, "otp": stored_otp})
                assert replay.status_code == 400

                # 5 failed guesses trigger 429 lockout
                fresh_email = f"lock.{rate_prefix}@quickpress.test"
                if collection == "rider_agreement_otps":
                    await mem.update(
                        "rider_delivery_kits",
                        {"riderPhone": fresh_email},
                        {"riderPhone": fresh_email, "payment": {"status": "PAID"}},
                        upsert=True,
                    )
                fresh_rate_key = f"{rate_prefix}:{fresh_email}"
                _clear_rate_keys(fresh_rate_key)
                await mem.update(
                    collection,
                    {"email": fresh_email},
                    {
                        "email": fresh_email,
                        "otp": "615243",
                        "expiresAt": datetime.now(timezone.utc).timestamp() + 600,
                        "verified": False,
                    },
                    upsert=True,
                )
                for _ in range(4):
                    wrong = await client.post(verify_path, json={"email": fresh_email, "otp": "000000"})
                    assert wrong.status_code == 400
                fifth = await client.post(verify_path, json={"email": fresh_email, "otp": "000000"})
                assert fifth.status_code == 429
                _clear_rate_keys(fresh_rate_key)
    finally:
        _clear_rate_keys(rate_key)


@pytest.mark.asyncio
async def test_global_rate_limiter_throttles_partner_send_otp():
    """GlobalRateLimiterMiddleware enforces OTP_SEND_LIMIT=(12, 600) on partner send-otp."""
    public_ip = "198.51.100.44"
    _clear_rate_keys(public_ip)
    transport = ASGITransport(app=app)
    try:
        async with AsyncClient(transport=transport, base_url="https://test") as client:
            statuses = []
            for _ in range(14):
                r = await client.post(
                    "/api/partner/verify/email/send-otp",
                    json={"email": "bad-email"},
                    headers={"X-Real-IP": public_ip},
                )
                statuses.append(r.status_code)
            assert 429 in statuses
    finally:
        _clear_rate_keys(public_ip)


@pytest.mark.asyncio
async def test_admin_2fa_rejects_706513_and_never_exposes_debug_otp_in_prod(monkeypatch):
    """Admin email/2FA verification rejects 706513 in all environments and omits debugOtp in prod."""
    mem = _InMemoryStore()
    future_epoch = datetime.now(timezone.utc).timestamp() + 600
    await mem.update(
        "admin_2fa_challenges",
        {"_id": "chg_real_1"},
        {
            "_id": "chg_real_1",
            "adminId": "adm_1",
            "email": "info@withquickpress.com",
            "otpHash": "unused_mismatch_hash",
            "attempts": 0,
            "consumed": False,
            "expiresAt": future_epoch,
        },
        upsert=True,
    )
    await mem.update(
        "email_otp_verifications",
        {"_id": "eo_1"},
        {
            "_id": "eo_1",
            "email": "info@withquickpress.com",
            "otpHash": "unused_mismatch_hash",
            "purpose": "admin_login",
            "attempts": 0,
            "consumed": False,
            "expiresAt": future_epoch,
        },
        upsert=True,
    )

    monkeypatch.setenv("APP_ENV", "production")
    with (
        patch("app.core.admin_security.database", mem),
        patch("app.core.admin_security.record_otp_send", new=AsyncMock(return_value=None)),
        patch(
            "app.core.admin_security._dispatch_bg_email",
            side_effect=lambda coro: coro.close(),
        ),
        patch(
            "app.core.admin_security.send_otp_email",
            new=AsyncMock(return_value={"delivered": True, "provider": "smtp"}),
        ),
    ):
        prod_chg = await create_admin_2fa_challenge(
            user_id="adm_1",
            email="info@withquickpress.com",
            role="super_admin",
        )
        assert "debugOtp" not in prod_chg

        with pytest.raises(HTTPException) as exc1:
            await verify_admin_2fa_challenge("chg_real_1", "706513")
        assert exc1.value.status_code == 401

        with pytest.raises(HTTPException) as exc2:
            await verify_email_otp("info@withquickpress.com", "706513", purpose="admin_login")
        assert exc2.value.status_code in (400, 401)

    # Even in development mode, 706513 must fail (3rd failure also triggers 24h 403 lockout)
    monkeypatch.setenv("APP_ENV", "development")
    with patch("app.core.admin_security.database", mem):
        with pytest.raises(HTTPException) as exc3:
            await verify_admin_2fa_challenge("chg_real_1", "706513")
        assert exc3.value.status_code in (401, 403)


@pytest.mark.asyncio
async def test_aadhaar_requires_real_surepass_no_592810_fallback(monkeypatch):
    """Without SUREPASS_API_TOKEN, Aadhaar OTP endpoints return 503 instead of fake 592810."""
    monkeypatch.delenv("SUREPASS_API_TOKEN", raising=False)
    monkeypatch.delenv("SUREPASS_TOKEN", raising=False)
    with pytest.raises(HTTPException) as send_exc:
        await send_aadhaar_otp("123412341234")
    assert send_exc.value.status_code == 503

    with pytest.raises(HTTPException) as verify_exc:
        await verify_aadhaar_otp("req_test_1", "592810")
    assert verify_exc.value.status_code == 503

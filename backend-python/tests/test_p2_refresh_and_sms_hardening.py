"""P2 Verification Tests: Refresh Token Cap/Rotation & Production SMS Guard."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import create_refresh_token
from app.core.sms_service import SmsService
from app.db.client import database
from app.db.repositories import RefreshTokenRepository, refresh_tokens, users
from app.main import app
from app.models.user import Role


@pytest.mark.asyncio
async def test_refresh_token_store_caps_per_user_and_revokes_all():
    repo = RefreshTokenRepository()
    uid = "test_user_token_cap_1"
    await database.delete_many("refresh_tokens", {"user_id": uid})
    exp = datetime.now(timezone.utc) + timedelta(days=30)

    try:
        for i in range(15):
            await repo.store(f"jti-cap-{i}", uid, exp)

        remaining = await database.find_many("refresh_tokens", {"user_id": uid}, limit=50)
        assert len(remaining) <= repo.max_active_per_user

        await repo.revoke_all_for_user(uid)
        after_revoke = await database.find_many("refresh_tokens", {"user_id": uid}, limit=50)
        assert len(after_revoke) >= 1
        assert all(doc.get("revoked") is True for doc in after_revoke)
    finally:
        await database.delete_many("refresh_tokens", {"user_id": uid})


@pytest.mark.asyncio
async def test_auth_refresh_rotates_token_and_rejects_expired_grace_replay():
    user = await users.upsert_from_firebase(
        firebase_uid="test_firebase_refresh_rotate_uid",
        role=Role.customer,
        phone="+919876543912",
        email="refresh.rotate@quickpress.test",
        display_name="Refresh Rotate Tester",
        photo_url=None,
    )
    raw_token, jti, exp = create_refresh_token(user.id, user.role.value)
    await refresh_tokens.store(jti, user.id, exp)

    try:
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="https://test") as client:
            res1 = await client.post("/api/auth/refresh", json={"refresh_token": raw_token})
            assert res1.status_code == 200
            body = res1.json()
            assert body["refreshToken"] != raw_token

            # Backdate old token revocation beyond 60s grace window -> replay must fail 401
            old_revoked_at = (datetime.now(timezone.utc) - timedelta(seconds=120)).isoformat()
            await database.update(
                "refresh_tokens",
                {"_id": jti},
                {"$set": {"revoked": True, "revoked_at": old_revoked_at}},
            )
            res_replay = await client.post("/api/auth/refresh", json={"refresh_token": raw_token})
            assert res_replay.status_code == 401
    finally:
        await database.delete_many("refresh_tokens", {"user_id": user.id})
        await database.delete_many("users", {"_id": user.id})


@pytest.mark.asyncio
async def test_sms_service_never_simulates_in_production_without_keys():
    svc = SmsService()
    fake_prod = SimpleNamespace(
        app_env="production",
        allow_test_otp_bypass=False,
        fast2sms_configured=False,
        msg91_configured=False,
    )
    with patch("app.core.sms_service.get_settings", return_value=fake_prod):
        ok_otp, code, _, err_otp = await svc.send_phone_otp_sms("+919876543210", "customer", 6)
        assert ok_otp is False
        assert code == ""
        assert "No SMS gateway configured" in (err_otp or "")

        ok_tx, _, err_tx = await svc.send_transactional_sms("+919876543210", "Test alert")
        assert ok_tx is False
        assert "No SMS gateway configured" in (err_tx or "")


@pytest.mark.asyncio
async def test_send_otp_falls_back_to_sms_when_whatsapp_fails(monkeypatch):
    fake_prod = SimpleNamespace(
        app_env="production",
        allow_test_otp_bypass=False,
        whatsapp_configured=True,
        fast2sms_configured=True,
        msg91_configured=False,
        otp_ttl_seconds=300,
        otp_max_sends_per_hour=50,
    )
    monkeypatch.setattr("app.api.auth.get_settings", lambda: fake_prod)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="https://test") as client:
        with (
            patch(
                "app.core.whatsapp_service.whatsapp_service.send_login_otp_whatsapp",
                new=AsyncMock(return_value=(False, "whatsapp_cloud", "meta_down")),
            ),
            patch(
                "app.core.sms_service.sms_service.send_phone_otp_sms",
                new=AsyncMock(return_value=(True, "123456", "fast2-id-1", None)),
            ),
            patch("app.api.auth.users.by_phone", new=AsyncMock(return_value=None)),
        ):
            res = await client.post("/api/auth/phone/send-otp", json={"phone": "+919876543210", "role": "customer"})
            assert res.status_code == 200
            assert res.json()["channel"] == "sms"


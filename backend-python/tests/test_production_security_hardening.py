"""Production Security Hardening & Zero-Trust Gateway Verification Tests.

Validates:
1. Universal dev OTP bypass is strictly blocked in production.
2. PostgreSQL-backed OTP verification accepts only genuinely stored codes.
3. Razorpay webhook signature is strictly enforced in production.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.core.whatsapp_service import whatsapp_service
from app.db.omni_channel_repositories import omni_channel_repo
from app.main import create_app


@pytest.mark.asyncio
async def test_otp_bypass_blocked_in_production(monkeypatch):
    """Ensure universal OTP bypass is rejected when APP_ENV=production."""
    test_phone = "+919876543999"

    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("ALLOW_TEST_OTP_BYPASS", "false")
    monkeypatch.setenv("WHATSAPP_PHONE_NUMBER_ID", "1234567890")
    monkeypatch.setenv("WHATSAPP_ACCESS_TOKEN", "live_meta_token")

    prod_settings = Settings()
    assert prod_settings.otp_bypass_active is False

    # 1. Universal bypass codes must be rejected when not genuinely stored
    ok_zero, _ = await whatsapp_service.verify_login_otp_code(test_phone, "000000")
    assert not ok_zero
    ok_dev, _ = await whatsapp_service.verify_login_otp_code(test_phone, "706513")
    assert not ok_dev

    # 2. Genuine OTP must still store and verify cleanly
    await omni_channel_repo.store_phone_otp(test_phone, "482910", ttl_seconds=60)
    ok_real, _ = await whatsapp_service.verify_login_otp_code(test_phone, "482910")
    assert ok_real


@pytest.mark.asyncio
async def test_otp_bypass_always_disabled_even_in_dev(monkeypatch):
    """Ensure 706513 / sandbox OTP bypass stays permanently disabled even in dev."""
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("ALLOW_TEST_OTP_BYPASS", "true")
    monkeypatch.setenv("WHATSAPP_PHONE_NUMBER_ID", "1234567890")
    monkeypatch.setenv("WHATSAPP_ACCESS_TOKEN", "dev_meta_token")

    dev_settings = Settings()
    assert dev_settings.otp_bypass_active is False


def test_razorpay_webhook_signature_enforced_in_production(monkeypatch):
    """Ensure unauthenticated/spoofed Razorpay webhooks are blocked in production."""
    app = create_app()
    client = TestClient(app)

    monkeypatch.setenv("APP_ENV", "production")

    # Case A: Missing webhook secret in production raises 500 (fails closed)
    monkeypatch.setenv("RAZORPAY_WEBHOOK_SECRET", "")
    resp = client.post(
        "/api/payments/razorpay/webhook",
        json={"event": "payment.captured", "id": "evt_test_sec_1"},
        headers={"x-razorpay-signature": "fake_signature"},
    )
    assert resp.status_code == 500
    assert "unconfigured" in resp.json()["detail"].lower()

    # Case B: Secret configured, but invalid signature raises 401
    monkeypatch.setenv("RAZORPAY_WEBHOOK_SECRET", "whsec_test_secret_123")
    resp_tampered = client.post(
        "/api/payments/razorpay/webhook",
        json={"event": "payment.captured", "id": "evt_test_sec_2"},
        headers={"x-razorpay-signature": "tampered_signature_xyz"},
    )
    assert resp_tampered.status_code == 401
    assert "invalid webhook signature" in resp_tampered.json()["detail"].lower()

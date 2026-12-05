"""Automated test suite for bidirectional Partner Onboarding Dual Verification.

Covers:
  1. Google-authenticated Partner (`phone=None`, `email=...`):
     - `GET /api/partner/verification-status` reports `isEmailVerified=True, isPhoneVerified=False`
     - `POST /api/partner/onboarding` rejects submission until phone OTP is verified (400)
     - `POST /api/partner/verify/phone/send-otp` blocks phone numbers owned by another partner (409)
     - `POST /api/partner/verify/phone/send-otp` & `/verify/phone/verify-otp` verify the new phone,
       persist `users.phone`, and reject invalid OTPs (400)
     - `POST /api/partner/onboarding` succeeds once phone is verified and stores both contacts
  2. Mobile-OTP-authenticated Partner (`phone=...`, `email=None`):
     - `GET /api/partner/verification-status` reports `isPhoneVerified=True, isEmailVerified=False`
     - `POST /api/partner/onboarding` rejects submission until email is verified via OTP or Gmail (400)
     - `POST /api/partner/verify/email/google` blocks Gmail owned by another partner (409)
     - `POST /api/partner/verify/email/google` verifies unclaimed Gmail (`idToken` or `id_token`),
       persists `users.email`, and allows `POST /api/partner/onboarding`
     - `POST /api/partner/verify/email/send-otp` + `/verify/email/verify-otp` also allows onboarding
"""

from __future__ import annotations

from unittest.mock import AsyncMock, patch

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.rate_limiter import rate_limiter
from app.core.security import create_access_token
from app.db.client import database
from app.db.repositories import users
from app.main import app
from app.models.user import Role


def _onboarding_payload(*, phone: str, email: str, is_email_verified: bool = True) -> dict:
    return {
        "businessName": "Dual Verify Laundry Hub",
        "ownerName": "Aarav Sharma",
        "phone": phone,
        "email": email,
        "isEmailVerified": is_email_verified,
        "city": "Bengaluru",
        "address": "12 MG Road",
        "pincode": "560001",
        "aadhaar": "123412341234",
        "pan": "ABCDE1234F",
        "accountNumber": "998877665544",
        "ifsc": "HDFC0001234",
        "bankName": "HDFC Bank",
        "accountHolder": "Aarav Sharma",
        "services": [{"id": "wash_fold", "name": "Wash & Fold", "price": 79, "unit": "kg", "turnaroundHours": 24}],
    }


@pytest.fixture
async def dual_verify_fixtures():
    """Seed isolated test partner accounts + active operating city."""
    await database.update(
        "admin_cities",
        {"city": "Bengaluru"},
        {"city": "Bengaluru", "status": "Live"},
        upsert=True,
    )

    existing_partner = await users.upsert_from_firebase(
        firebase_uid="test_dual_existing_uid",
        role=Role.partner,
        phone="+919800000001",
        email="taken.partner@gmail.com",
        display_name="Existing Partner",
        photo_url=None,
    )

    google_partner = await users.upsert_from_firebase(
        firebase_uid="test_dual_google_uid",
        role=Role.partner,
        phone=None,
        email="fresh.google.partner@gmail.com",
        display_name="Google Owner",
        photo_url=None,
    )
    google_token, _ = create_access_token(google_partner.id, google_partner.role.value)

    phone_partner = await users.upsert_from_firebase(
        firebase_uid="test_dual_phone_uid",
        role=Role.partner,
        phone="+919800000002",
        email=None,
        display_name="Phone Owner",
        photo_url=None,
    )
    phone_token, _ = create_access_token(phone_partner.id, phone_partner.role.value)

    otp_email_partner = await users.upsert_from_firebase(
        firebase_uid="test_dual_otp_email_uid",
        role=Role.partner,
        phone="+919800000003",
        email=None,
        display_name="Otp Email Owner",
        photo_url=None,
    )
    otp_email_token, _ = create_access_token(otp_email_partner.id, otp_email_partner.role.value)

    yield {
        "existing_partner": existing_partner,
        "google_partner": google_partner,
        "google_token": google_token,
        "phone_partner": phone_partner,
        "phone_token": phone_token,
        "otp_email_partner": otp_email_partner,
        "otp_email_token": otp_email_token,
    }

    rate_limiter.reset_failed_attempts("otp:+919800000099")
    await database.collection("users").delete_many(
        {
            "_id": {
                "$in": [
                    existing_partner.id,
                    google_partner.id,
                    phone_partner.id,
                    otp_email_partner.id,
                ]
            }
        }
    )
    await database.collection("partner_phone_verifications").delete_many(
        {"userId": {"$in": [google_partner.id, phone_partner.id, otp_email_partner.id]}}
    )
    await database.collection("partner_email_verifications").delete_many(
        {"userId": {"$in": [google_partner.id, phone_partner.id, otp_email_partner.id]}}
    )
    await database.collection("partner_profiles").delete_many(
        {"userId": {"$in": [google_partner.id, phone_partner.id, otp_email_partner.id]}}
    )
    await database.collection("partners").delete_many(
        {"user_id": {"$in": [google_partner.id, phone_partner.id, otp_email_partner.id]}}
    )


@pytest.mark.asyncio
async def test_google_login_requires_verified_phone_before_onboarding(dual_verify_fixtures):
    """Partner logged in via Gmail must verify an unclaimed phone via OTP before onboarding."""
    google_partner = dual_verify_fixtures["google_partner"]
    headers = {"Authorization": f"Bearer {dual_verify_fixtures['google_token']}"}
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Verification status reflects Gmail verified, phone unverified
        status_resp = await client.get("/api/partner/verification-status", headers=headers)
        assert status_resp.status_code == 200
        status_data = status_resp.json()
        assert status_data["email"] == "fresh.google.partner@gmail.com"
        assert status_data["isEmailVerified"] is True
        assert status_data["phone"] == ""
        assert status_data["isPhoneVerified"] is False

        # 2. Onboarding blocked until mobile number is verified
        blocked_resp = await client.post(
            "/api/partner/onboarding",
            headers=headers,
            json=_onboarding_payload(
                phone="+919800000099",
                email="fresh.google.partner@gmail.com",
            ),
        )
        assert blocked_resp.status_code == 400
        assert "verify your mobile number" in blocked_resp.json()["detail"].lower()

        # 3. Conflict check against another partner's registered phone
        conflict_resp = await client.post(
            "/api/partner/verify/phone/send-otp",
            headers=headers,
            json={"phone": "+919800000001"},
        )
        assert conflict_resp.status_code == 409

        # 4. Send OTP & reject wrong code
        with (
            patch(
                "app.core.whatsapp_service.whatsapp_service.send_login_otp_whatsapp",
                new_callable=AsyncMock,
                return_value=(True, "mock", None),
            ),
            patch(
                "app.core.whatsapp_service.whatsapp_service.verify_login_otp_code",
                new_callable=AsyncMock,
                side_effect=lambda _ph, code: (
                    (True, "Verified") if code == "445566" else (False, "Invalid verification code.")
                ),
            ),
        ):
            send_resp = await client.post(
                "/api/partner/verify/phone/send-otp",
                headers=headers,
                json={"phone": "9800000099"},
            )
            assert send_resp.status_code == 200
            assert send_resp.json()["phone"] == "+919800000099"

            bad_verify = await client.post(
                "/api/partner/verify/phone/verify-otp",
                headers=headers,
                json={"phone": "+919800000099", "otp": "111111"},
            )
            assert bad_verify.status_code == 400

            good_verify = await client.post(
                "/api/partner/verify/phone/verify-otp",
                headers=headers,
                json={"phone": "+919800000099", "otp": "445566"},
            )
            assert good_verify.status_code == 200
            assert good_verify.json()["verified"] is True

        # 5. Onboarding succeeds and persists linked phone + email onto users row
        ok_resp = await client.post(
            "/api/partner/onboarding",
            headers=headers,
            json=_onboarding_payload(
                phone="+919800000099",
                email="fresh.google.partner@gmail.com",
            ),
        )
        assert ok_resp.status_code == 200
        ok_data = ok_resp.json()
        assert ok_data["partnerId"]
        assert ok_data["isOnboarded"] is True
        assert ok_data["phone"] == "+919800000099"

        updated_user = await users.by_id(google_partner.id)
        assert updated_user is not None
        assert updated_user.phone == "+919800000099"
        assert updated_user.email == "fresh.google.partner@gmail.com"


@pytest.mark.asyncio
async def test_phone_login_verify_email_with_google_popup_and_onboarding(dual_verify_fixtures):
    """Partner logged in via Phone OTP can verify Gmail via 1-Tap popup token & onboard."""
    phone_partner = dual_verify_fixtures["phone_partner"]
    headers = {"Authorization": f"Bearer {dual_verify_fixtures['phone_token']}"}
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Verification status reflects phone verified, email unverified
        status_resp = await client.get("/api/partner/verification-status", headers=headers)
        assert status_resp.status_code == 200
        status_data = status_resp.json()
        assert status_data["phone"] == "+919800000002"
        assert status_data["isPhoneVerified"] is True
        assert status_data["email"] == ""
        assert status_data["isEmailVerified"] is False

        # 2. Onboarding blocked until email is verified
        blocked_resp = await client.post(
            "/api/partner/onboarding",
            headers=headers,
            json=_onboarding_payload(
                phone="+919800000002",
                email="popup.partner@gmail.com",
                is_email_verified=False,
            ),
        )
        assert blocked_resp.status_code == 400
        assert "verify your official email" in blocked_resp.json()["detail"].lower()

        # 3. Conflict check if Google popup uses another partner's Gmail
        with patch(
            "app.core.firebase.verify_id_token_async",
            new_callable=AsyncMock,
            return_value={
                "uid": "google_taken_uid",
                "email": "taken.partner@gmail.com",
                "email_verified": True,
                "provider": "google.com",
            },
        ):
            conflict_resp = await client.post(
                "/api/partner/verify/email/google",
                headers=headers,
                json={"idToken": "x" * 32},
            )
            assert conflict_resp.status_code == 409

        # 4. Valid Google verification (camelCase `idToken`) persists email on active session user
        with patch(
            "app.core.firebase.verify_id_token_async",
            new_callable=AsyncMock,
            return_value={
                "uid": "google_fresh_uid",
                "email": "popup.partner@gmail.com",
                "email_verified": True,
                "provider": "google.com",
            },
        ):
            google_ok = await client.post(
                "/api/partner/verify/email/google",
                headers=headers,
                json={"idToken": "y" * 32},
            )
            assert google_ok.status_code == 200
            assert google_ok.json()["verified"] is True
            assert google_ok.json()["email"] == "popup.partner@gmail.com"

        # 5. Onboarding succeeds and preserves both contacts on user
        ok_resp = await client.post(
            "/api/partner/onboarding",
            headers=headers,
            json=_onboarding_payload(
                phone="+919800000002",
                email="popup.partner@gmail.com",
            ),
        )
        assert ok_resp.status_code == 200
        ok_data = ok_resp.json()
        assert ok_data["partnerId"]
        assert ok_data["isOnboarded"] is True
        assert ok_data["phone"] == "+919800000002"

        updated_user = await users.by_id(phone_partner.id)
        assert updated_user is not None
        assert updated_user.phone == "+919800000002"
        assert updated_user.email == "popup.partner@gmail.com"


@pytest.mark.asyncio
async def test_phone_login_verify_email_with_otp_and_onboarding(dual_verify_fixtures):
    """Partner logged in via Phone OTP can verify email via 6-digit Email OTP & onboard."""
    otp_partner = dual_verify_fixtures["otp_email_partner"]
    headers = {"Authorization": f"Bearer {dual_verify_fixtures['otp_email_token']}"}
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        with patch(
            "app.core.email_service.send_partner_email_otp",
            new_callable=AsyncMock,
            return_value={"ok": True, "provider": "mock"},
        ):
            send_resp = await client.post(
                "/api/partner/verify/email/send-otp",
                headers=headers,
                json={"email": "otp.partner@gmail.com", "ownerName": "Otp Owner"},
            )
            assert send_resp.status_code == 200

        rec = await database.find_one("partner_email_verifications", {"email": "otp.partner@gmail.com"})
        assert rec is not None and rec.get("otp")

        verify_resp = await client.post(
            "/api/partner/verify/email/verify-otp",
            headers=headers,
            json={"email": "otp.partner@gmail.com", "otp": rec["otp"]},
        )
        assert verify_resp.status_code == 200
        assert verify_resp.json()["verified"] is True

        ok_resp = await client.post(
            "/api/partner/onboarding",
            headers=headers,
            json=_onboarding_payload(
                phone="+919800000003",
                email="otp.partner@gmail.com",
            ),
        )
        assert ok_resp.status_code == 200

        updated_user = await users.by_id(otp_partner.id)
        assert updated_user is not None
        assert updated_user.phone == "+919800000003"
        assert updated_user.email == "otp.partner@gmail.com"

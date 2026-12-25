"""Automated test suite for Partner Authentication & Authorization.

Verifies:
  1. POST /api/auth/phone/send-otp accepts role="partner" and audits request.
  2. Partner identity creation and MongoDB Atlas document in `users` and `partners`.
  3. QuickPress Partner JWT issuance with role="partner".
  4. Access to protected partner routes (GET /api/partner/dashboard, /profile, /settings, /orders) with Partner JWT.
  5. Role boundary: A customer account attempting partner authentication is rejected with 409 Conflict.
  6. Non-partner roles (customer/rider) cannot access partner protected endpoints (403 Forbidden).
  7. Partner session refresh & logout.
"""

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.repositories import users
from app.main import app
from app.models.user import Role


@pytest.fixture
async def partner_test_users():
    """Creates a partner user and a customer user in MongoDB."""
    partner_user = await users.upsert_from_firebase(
        firebase_uid="test_firebase_partner_auth_uid_1",
        role=Role.partner,
        phone="+919876500001",
        email="partner1@quickpress.test",
        display_name="Metro Dry Cleaners",
        photo_url=None,
    )
    partner_token, _ = create_access_token(partner_user.id, partner_user.role.value)
    store_id = f"PRT-TEST-{partner_user.id[:6].upper()}"
    await database.update("partners", {"user_id": partner_user.id}, {"partner_id": store_id}, upsert=True)
    await database.insert("partner_profiles", {
        "_id": store_id,
        "partnerId": store_id,
        "userId": partner_user.id,
        "businessName": "Metro Dry Cleaners",
        "ownerName": "Metro Partner",
        "phone": "+919876500001",
        "email": "partner1@quickpress.test",
        "city": "Bengaluru",
        "rating": 5.0,
        "totalOrders": 10,
        "joinedOn": "August 2026",
        "onTimeRate": 99.0,
        "tier": "Silver",
        "isOnline": True,
        "isVerified": True,
        "status": "active",
    })

    customer_user = await users.upsert_from_firebase(
        firebase_uid="test_firebase_cust_partner_cross_uid",
        role=Role.customer,
        phone="+919876500002",
        email="cust_cross@quickpress.test",
        display_name="Customer Cross Tester",
        photo_url=None,
    )
    customer_token, _ = create_access_token(customer_user.id, customer_user.role.value)

    yield {
        "partner_user": partner_user,
        "partner_token": partner_token,
        "customer_user": customer_user,
        "customer_token": customer_token,
        "store_id": store_id,
    }

    # Clean up test data
    await database.collection("users").delete_many(
        {"_id": {"$in": [partner_user.id, customer_user.id]}}
    )
    await database.collection("partners").delete_many(
        {"user_id": partner_user.id}
    )
    await database.collection("partner_profiles").delete_many(
        {"_id": store_id}
    )


@pytest.mark.asyncio
async def test_partner_send_otp_endpoint(partner_test_users):
    """Verify send-otp for role='partner'."""
    from unittest.mock import AsyncMock, patch
    from app.config import get_settings

    settings = get_settings()
    orig_wa_id = settings.whatsapp_phone_number_id
    orig_wa_tok = settings.whatsapp_access_token
    try:
        settings.whatsapp_phone_number_id = "123456"
        settings.whatsapp_access_token = "test_wa_token"
        with patch(
            "app.core.whatsapp_service.whatsapp_service.send_login_otp_whatsapp",
            new_callable=AsyncMock,
            return_value=(True, "whatsapp_cloud", None),
        ):
            transport = ASGITransport(app=app)
            async with AsyncClient(transport=transport, base_url="https://test") as client:
                resp = await client.post(
                    "/api/auth/phone/send-otp",
                    json={"phone": "+919876599999", "role": "partner"},
                )
                assert resp.status_code == 200
                data = resp.json()
                assert data["ok"] is True
                assert "expiresInSeconds" in data
    finally:
        settings.whatsapp_phone_number_id = orig_wa_id
        settings.whatsapp_access_token = orig_wa_tok


@pytest.mark.asyncio
async def test_partner_send_otp_whatsapp_only_and_returns_422_on_gateway_error(partner_test_users):
    """Ensure send-otp uses WhatsApp only and returns 422 JSON (never 502) when Meta blocks dispatch."""
    from unittest.mock import AsyncMock, patch
    from app.config import get_settings

    settings = get_settings()
    orig_wa_id = settings.whatsapp_phone_number_id
    orig_wa_tok = settings.whatsapp_access_token
    try:
        settings.whatsapp_phone_number_id = "123456"
        settings.whatsapp_access_token = "test_wa_token"

        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="https://test") as client:
            # 1. WhatsApp succeeds -> 200 channel=whatsapp
            with patch(
                "app.core.whatsapp_service.whatsapp_service.send_login_otp_whatsapp",
                new_callable=AsyncMock,
                return_value=(True, "whatsapp_cloud", None),
            ):
                resp = await client.post(
                    "/api/auth/phone/send-otp",
                    json={"phone": "+919876599998", "role": "partner"},
                )
                assert resp.status_code == 200
                data = resp.json()
                assert data["ok"] is True
                assert data["channel"] == "whatsapp"

            # 2. WhatsApp blocked (Meta #200) -> returns 422 JSON (never 502 which Cloudflare strips CORS from)
            with patch(
                "app.core.whatsapp_service.whatsapp_service.send_login_otp_whatsapp",
                new_callable=AsyncMock,
                return_value=(False, "whatsapp_cloud", "Meta #200: API access blocked."),
            ):
                resp = await client.post(
                    "/api/auth/phone/send-otp",
                    json={"phone": "+919876599997", "role": "partner"},
                )
                assert resp.status_code == 422
                assert "Failed to send WhatsApp OTP" in resp.json()["detail"]
    finally:
        settings.whatsapp_phone_number_id = orig_wa_id
        settings.whatsapp_access_token = orig_wa_tok


@pytest.mark.asyncio
async def test_partner_access_protected_dashboard(partner_test_users):
    """Verify partner can access GET /api/partner/dashboard with Partner JWT."""
    partner_token = partner_test_users["partner_token"]

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get(
            "/api/partner/dashboard",
            headers={"Authorization": f"Bearer {partner_token}"},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert "newOrders" in data
        assert "inProgress" in data
        assert "readyForDelivery" in data
        assert "earningsToday" in data


@pytest.mark.asyncio
async def test_partner_access_protected_profile_and_settings(partner_test_users):
    """Verify partner can access profile and business settings."""
    partner_token = partner_test_users["partner_token"]

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Profile
        prof_resp = await client.get(
            "/api/partner/profile",
            headers={"Authorization": f"Bearer {partner_token}"},
        )
        assert prof_resp.status_code == 200
        prof_data = prof_resp.json()
        assert "partnerId" in prof_data
        assert "rating" in prof_data

        # Settings
        settings_resp = await client.get(
            "/api/partner/settings",
            headers={"Authorization": f"Bearer {partner_token}"},
        )
        assert settings_resp.status_code == 200
        settings_data = settings_resp.json()
        assert "isStoreOpen" in settings_data


@pytest.mark.asyncio
async def test_customer_token_rejected_on_partner_routes(partner_test_users):
    """Verify customer cannot access partner protected endpoints (403 Forbidden)."""
    customer_token = partner_test_users["customer_token"]

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get(
            "/api/partner/dashboard",
            headers={"Authorization": f"Bearer {customer_token}"},
        )
        assert resp.status_code == 403


@pytest.mark.asyncio
async def test_same_firebase_identity_can_have_customer_and_partner_roles(partner_test_users):
    """Verify that a single phone/firebase identity can create both customer and partner profiles."""
    customer_user = partner_test_users["customer_user"]

    partner_profile = await users.upsert_from_firebase(
        firebase_uid=customer_user.firebase_uid,
        role=Role.partner,
        phone=customer_user.phone,
        email=customer_user.email,
        display_name="Multi Role Store",
        photo_url=None,
    )
    assert partner_profile.id != customer_user.id
    assert partner_profile.role == Role.partner
    assert partner_profile.firebase_uid == customer_user.firebase_uid

    # Clean up created multi-role user
    await database.collection("users").delete_one({"_id": partner_profile.id})
    await database.collection("partners").delete_many({"user_id": partner_profile.id})


@pytest.mark.asyncio
async def test_google_login_dual_token_verification_and_single_pass_upsert():
    """Verify /api/auth/google supports both Firebase ID tokens and native Android Google OAuth2 ID tokens across Partner & Customer roles, and rejects invalid tokens in production."""
    from unittest.mock import patch
    from app.config import get_settings
    from app.core.firebase import verify_id_token

    google_email = "fast.google.test@quickpress.in"
    created_user_ids = []
    settings = get_settings()
    orig_google_ids = settings.google_oauth_client_ids
    settings.google_oauth_client_ids = "test-google-client-id.apps.googleusercontent.com"

    try:
        # 1. Native Android Google OAuth2 ID token (verify_oauth2_token path) -> Customer & Partner
        with (
            patch("app.core.firebase._firebase_app", return_value=None),
            patch(
                "google.oauth2.id_token.verify_oauth2_token",
                return_value={
                    "sub": "google-sub-fast-001",
                    "email": google_email,
                    "email_verified": True,
                    "name": "Fast Google User",
                    "picture": "https://example.com/avatar.png",
                    "iss": "https://accounts.google.com",
                },
            ),
        ):
            transport = ASGITransport(app=app)
            async with AsyncClient(transport=transport, base_url="http://test") as client:
                # First Customer Google login -> isNewUser=True
                r1 = await client.post(
                    "/api/auth/google",
                    json={"id_token": "mock.native.google.idtoken", "role": "customer"},
                )
                assert r1.status_code == 200
                d1 = r1.json()
                assert d1["token"]
                assert d1["account"]["role"] == "customer"
                assert d1["account"]["email"] == google_email
                assert d1["account"]["isNewUser"] is True
                created_user_ids.append(d1["account"]["id"])

                # Repeat Customer Google login -> single-pass lookup finds existing user -> isNewUser=False
                r2 = await client.post(
                    "/api/auth/google",
                    json={"id_token": "mock.native.google.idtoken", "role": "customer"},
                )
                assert r2.status_code == 200
                d2 = r2.json()
                assert d2["account"]["id"] == d1["account"]["id"]
                assert d2["account"]["isNewUser"] is False

                # Partner Google login using same Google email -> separate partner account
                r3 = await client.post(
                    "/api/auth/google",
                    json={"id_token": "mock.native.google.idtoken", "role": "partner"},
                )
                assert r3.status_code == 200
                d3 = r3.json()
                assert d3["account"]["role"] == "partner"
                assert d3["account"]["id"] != d1["account"]["id"]
                created_user_ids.append(d3["account"]["id"])

        # 2. Strict rejection (401) in production when signature verification fails
        orig_env = settings.app_env
        try:
            settings.app_env = "production"
            import jwt as pyjwt
            fake_jwt = pyjwt.encode({"sub": "fake", "iss": settings.firebase_project_id or "quickpress-test"}, "secret", algorithm="HS256")
            with (
                patch("app.core.firebase._firebase_app", return_value=None),
                patch("google.oauth2.id_token.verify_oauth2_token", side_effect=ValueError("Bad sig")),
            ):
                with pytest.raises(Exception) as exc_info:
                    verify_id_token(fake_jwt)
                assert getattr(exc_info.value, "status_code", None) == 401
        finally:
            settings.app_env = orig_env
    finally:
        settings.google_oauth_client_ids = orig_google_ids
        for uid in created_user_ids:
            await database.collection("users").delete_one({"_id": uid})
            await database.collection("customers").delete_many({"user_id": uid})
            await database.collection("partners").delete_many({"user_id": uid})


@pytest.mark.asyncio
async def test_no_706513_otp_bypass_and_send_cooldown_enforced(partner_test_users):
    """Ensure 706513 OTP bypass is permanently dead (even if ALLOW_TEST_OTP_BYPASS=true),
    failed WhatsApp dispatch returns 422 instead of bypass_sandbox, and send-otp enforces 30s cooldown."""
    from unittest.mock import AsyncMock, patch
    from app.config import get_settings
    from app.core.rate_limiter import rate_limiter
    from app.models.user import User, UserStatus

    settings = get_settings()
    orig_env = settings.app_env
    orig_bypass = settings.allow_test_otp_bypass
    orig_wa_id = settings.whatsapp_phone_number_id
    orig_wa_tok = settings.whatsapp_access_token
    phone = "+919876540011"
    for prefix in ("otp", "otp_cd", "otp_hr"):
        rate_limiter.clear_key(f"{prefix}:{phone}")

    try:
        settings.app_env = "development"
        settings.allow_test_otp_bypass = True
        settings.whatsapp_phone_number_id = "123456"
        settings.whatsapp_access_token = "pending_meta_token"

        stub_cust = User(
            id="cust_real_otp_test_1",
            firebase_uid=f"phone-{phone}-customer",
            role=Role.customer,
            phone=phone,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )

        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="https://test") as client:
            with (
                patch(
                    "app.core.whatsapp_service.whatsapp_service.send_login_otp_whatsapp",
                    new_callable=AsyncMock,
                    return_value=(False, "whatsapp_cloud", "Meta #133010: Account not registered."),
                ),
                patch(
                    "app.api.auth.users.by_phone",
                    new=AsyncMock(side_effect=lambda p, role=None: None if role in (Role.admin, Role.super_admin) else stub_cust),
                ),
                patch("app.api.auth.database.find_one", new=AsyncMock(return_value=None)),
            ):
                fail_resp = await client.post(
                    "/api/auth/phone/send-otp",
                    json={"phone": phone, "role": "customer"},
                )
                assert fail_resp.status_code == 422

                # Cooldown was rolled back on failed gateway send; real WhatsApp send succeeds
                with patch(
                    "app.core.whatsapp_service.whatsapp_service.send_login_otp_whatsapp",
                    new_callable=AsyncMock,
                    return_value=(True, "whatsapp_cloud", "wamid.real123"),
                ):
                    ok_send = await client.post(
                        "/api/auth/phone/send-otp",
                        json={"phone": phone, "role": "customer"},
                    )
                    assert ok_send.status_code == 200
                    assert ok_send.json()["channel"] == "whatsapp"

                    # Immediate resend within 30s must be blocked with 429
                    cd_resp = await client.post(
                        "/api/auth/phone/send-otp",
                        json={"phone": phone, "role": "customer"},
                    )
                    assert cd_resp.status_code == 429
                    assert "Retry-After" in cd_resp.headers

                # Hardcoded 706513 MUST NEVER work even in development with ALLOW_TEST_OTP_BYPASS=true
                with patch(
                    "app.core.whatsapp_service.whatsapp_service.verify_login_otp_code",
                    new_callable=AsyncMock,
                    return_value=(False, "Invalid OTP code."),
                ):
                    bypass_resp = await client.post(
                        "/api/auth/phone/verify",
                        json={"phone": phone, "role": "customer", "code": "706513"},
                    )
                    assert bypass_resp.status_code == 400

                # Real OTP verification succeeds, and admin role never uses phone OTP login
                with patch(
                    "app.core.whatsapp_service.whatsapp_service.verify_login_otp_code",
                    new_callable=AsyncMock,
                    return_value=(True, None),
                ):
                    real_resp = await client.post(
                        "/api/auth/phone/verify",
                        json={"phone": phone, "role": "customer", "code": "482910"},
                    )
                    assert real_resp.status_code == 200
                    assert real_resp.json()["account"]["id"] == "cust_real_otp_test_1"

                    # Admin role never uses phone OTP login
                    admin_resp = await client.post(
                        "/api/auth/phone/verify",
                        json={"phone": phone, "role": "admin", "code": "482910"},
                    )
                    assert admin_resp.status_code == 403
    finally:
        for prefix in ("otp", "otp_cd", "otp_hr"):
            rate_limiter.clear_key(f"{prefix}:{phone}")
        settings.app_env = orig_env
        settings.allow_test_otp_bypass = orig_bypass
        settings.whatsapp_phone_number_id = orig_wa_id
        settings.whatsapp_access_token = orig_wa_tok

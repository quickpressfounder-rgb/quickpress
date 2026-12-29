"""Priority 2 Security Hardening Regression Suite.

Covers all 5 Priority 2 hardening tracks:
1. Network / Rate-Limiter Anti-Spoofing (CF-Connecting-IP / X-Forwarded-For / Bearer spoofing)
2. Locked @public_router endpoints, admin-only change-request approvals, ticket ownership & masked onboarding status
3. Short JWT access TTL, strict refresh-token type check & refresh family revocation on replay
4. Payout concurrency lock + Postgres/Mongo nested $inc CAS + Partner OTP step-up verification
5. AES-256-GCM KYC/Bank field encryption, HMAC blind indexes, masked GETs, tax decryption & Play Integrity / Admin IP allowlist
"""

from __future__ import annotations

import asyncio
import hashlib
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException
from httpx import ASGITransport, AsyncClient
from starlette.requests import Request

from app.config import get_settings
from app.core.field_crypto import (
    blind_index_sensitive_field,
    decrypt_kyc_value,
    encrypt_kyc_fields,
    is_encrypted,
    looks_masked_sensitive_value,
    mask_kyc_value,
)
from app.core.identity_guard import assert_aadhaar_unique, assert_pan_unique
from app.core.rate_limiter import GlobalRateLimiterMiddleware, resolve_trusted_client_ip
from app.core.security import create_access_token, create_refresh_token, decode_token
from app.db.client import _apply_update, database
from app.db.repositories import refresh_tokens
from app.main import create_app
from app.models.user import Role, User, UserStatus
from app.services.marketplace_tax_service import resolve_partner_tax_profile
from app.services.settlement_engine import settlement_engine


def _make_asgi_request(
    *,
    path: str = "/api/auth/phone/send-otp",
    peer_ip: str = "198.51.100.25",
    headers: dict[str, str] | None = None,
) -> Request:
    raw_headers = [
        (k.lower().encode("latin-1"), v.encode("latin-1"))
        for k, v in (headers or {}).items()
    ]
    scope = {
        "type": "http",
        "method": "POST",
        "path": path,
        "headers": raw_headers,
        "client": (peer_ip, 51234),
        "scheme": "https",
        "server": ("api.withquickpress.com", 443),
    }
    return Request(scope)


async def _create_test_user(role: Role, *, linked_id: str | None = None, phone: str | None = None) -> User:
    uid = f"usr-p2-{role.value}-{uuid.uuid4().hex[:8]}"
    u = User(
        id=uid,
        firebase_uid=f"fb-{uuid.uuid4().hex[:8]}",
        role=role,
        phone=phone or f"+9197{uuid.uuid4().int % 100000000:08d}",
        display_name=f"P2 {role.value.title()}",
        linked_id=linked_id,
        status=UserStatus.active,
        is_verified=True,
        is_onboarded=True,
    )
    doc = u.to_document()
    doc["_id"] = uid
    if linked_id:
        doc["linked_id"] = linked_id
    await database.collection("users").insert_one(doc)
    return u


def _auth_headers(user: User) -> dict[str, str]:
    tok, _ = create_access_token(user.id, user.role.value)
    return {"Authorization": f"Bearer {tok}"}


# ---------------------------------------------------------------------------
# 1. Rate-Limiter & Proxy Header Anti-Spoofing
# ---------------------------------------------------------------------------


def test_rate_limiter_ignores_spoofed_proxy_headers_from_untrusted_peers() -> None:
    req_spoof = _make_asgi_request(
        peer_ip="198.51.100.25",
        headers={
            "cf-connecting-ip": "127.0.0.1",
            "x-forwarded-for": "127.0.0.1, 10.0.0.1",
        },
    )
    assert resolve_trusted_client_ip(req_spoof.headers, "198.51.100.25") == "198.51.100.25"

    req_trusted_proxy = _make_asgi_request(
        peer_ip="127.0.0.1",
        headers={"cf-connecting-ip": "203.0.113.44"},
    )
    assert resolve_trusted_client_ip(req_trusted_proxy.headers, "127.0.0.1") == "203.0.113.44"


def test_rate_limiter_ignores_forged_bearer_and_spoofed_loopback() -> None:
    mw = GlobalRateLimiterMiddleware(app=None)
    # Tight limit of 12 auth requests per minute per IP
    from starlette.datastructures import Headers

    blocked_response = None
    for i in range(15):
        hdrs = Headers({
            "cf-connecting-ip": "127.0.0.1",
            "x-forwarded-for": "127.0.0.1",
            "authorization": f"Bearer forged-random-token-{i}",
        })
        resp, _ = mw._evaluate("POST", "/api/auth/phone/send-otp", hdrs, "198.51.100.77")
        if resp is not None and resp.status_code == 429:
            blocked_response = resp
            break

    assert blocked_response is not None
    assert blocked_response.status_code == 429


# ---------------------------------------------------------------------------
# 2. Locked Public Routes & PII Scraping Prevention
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_public_router_backdoors_locked_and_existing_numbers_removed() -> None:
    rider_a = await _create_test_user(Role.rider, linked_id="RDR-P2-A")
    rider_b = await _create_test_user(Role.rider, linked_id="RDR-P2-B")
    partner_a = await _create_test_user(Role.partner, linked_id="PRT-P2-A")
    partner_b = await _create_test_user(Role.partner, linked_id="PRT-P2-B")

    await database.insert(
        "rider_profiles",
        {
            "_id": "RDR-P2-A",
            "riderId": "RDR-P2-A",
            "userId": rider_a.id,
            "phone": rider_a.phone,
            "fullName": "Captain Secret Name",
            "aadhaar": "998877665544",
            "status": "pending",
        },
    )
    await database.insert(
        "rider_support_tickets",
        {"_id": "tkt_r_secret", "id": "tkt_r_secret", "userId": rider_a.id, "riderId": "RDR-P2-A", "subject": "Pay issue"},
    )
    await database.insert(
        "partner_support_tickets",
        {"_id": "tkt_p_secret", "id": "tkt_p_secret", "userId": partner_a.id, "partnerId": "PRT-P2-A", "subject": "Tax issue"},
    )

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as client:
        # 1. Existing-numbers dump endpoint must no longer exist
        dump_res = await client.get("/api/rider/auth/existing-numbers")
        assert dump_res.status_code == 404

        # 2. Anonymous KYC verification & ticket endpoints must reject with 401
        for path in (
            "/api/rider/verify/aadhaar/send-otp",
            "/api/rider/verify/pan",
            "/api/rider/verify/bank-account",
            "/api/partner/verify/pan",
            "/api/partner/verify/bank",
        ):
            r = await client.post(path, json={})
            assert r.status_code == 401, f"Expected 401 on anonymous {path}, got {r.status_code}"

        # 3. Rider change-request approve/reject must reject non-admin callers
        app_res = await client.post(
            "/api/rider/change-request/approve",
            headers=_auth_headers(rider_a),
            json={"riderId": "RDR-P2-A"},
        )
        assert app_res.status_code == 403

        # 4. Cross-owner ticket isolation
        r_cross = await client.get("/api/rider/tickets/tkt_r_secret", headers=_auth_headers(rider_b))
        assert r_cross.status_code == 403
        p_cross = await client.get("/api/partner/tickets/tkt_p_secret", headers=_auth_headers(partner_b))
        assert p_cross.status_code == 403

        # 5. Unauthenticated /onboarding/status must NOT expose phone/name/rejectionReason PII
        onb_anon = await client.get(f"/api/rider/onboarding/status?phone={rider_a.phone}")
        assert onb_anon.status_code == 200
        onb_json = onb_anon.json()
        assert "Captain Secret Name" not in str(onb_json)
        assert onb_json.get("phone") != rider_a.phone


# ---------------------------------------------------------------------------
# 3. Short Access JWT TTL & Refresh Family Revocation
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_short_access_ttl_and_refresh_family_revocation() -> None:
    user = await _create_test_user(Role.customer)
    admin_u = await _create_test_user(Role.admin)

    user_tok, user_exp = create_access_token(user.id, user.role.value)
    admin_tok, admin_exp = create_access_token(admin_u.id, admin_u.role.value)
    now_ts = int(datetime.now(timezone.utc).timestamp())

    assert (int(user_exp.timestamp()) - now_ts) <= 35 * 60
    assert (int(admin_exp.timestamp()) - now_ts) <= 20 * 60
    assert decode_token(user_tok, expected_type="access")["sub"] == user.id
    assert decode_token(admin_tok, expected_type="access")["sub"] == admin_u.id

    ref_tok, ref_jti, ref_exp = create_refresh_token(user.id, user.role.value)
    await refresh_tokens.store(ref_jti, user.id, ref_exp)

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as client:
        # Access token must never be accepted by /api/auth/refresh
        bad_res = await client.post("/api/auth/refresh", json={"refreshToken": user_tok})
        assert bad_res.status_code == 401

        # Legitimate rotation issues ref_tok_2 and revokes ref_jti
        ok_res = await client.post("/api/auth/refresh", json={"refreshToken": ref_tok})
        assert ok_res.status_code == 200
        ref_tok_2 = ok_res.json()["refreshToken"]
        ref_2_jti = decode_token(ref_tok_2, expected_type="refresh")["jti"]
        await refresh_tokens.store(ref_2_jti, user.id, datetime.now(timezone.utc) + timedelta(days=1))

        # Backdate revoked_at beyond 60s grace to simulate delayed attacker replay of stolen ref_tok
        old_time = (datetime.now(timezone.utc) - timedelta(seconds=120)).isoformat()
        await database.update_one("refresh_tokens", {"_id": ref_jti}, {"$set": {"revoked_at": old_time}})

        replay_res = await client.post("/api/auth/refresh", json={"refreshToken": ref_tok})
        assert replay_res.status_code == 401

        # Entire user refresh-token family must now be revoked (even rotated ref_tok_2!)
        still_alive, _ = await refresh_tokens.is_active_or_grace(ref_2_jti, grace_seconds=60)
        assert still_alive is False


# ---------------------------------------------------------------------------
# 4. Concurrent Payout Locks, Dotted $inc & Partner Step-Up OTP
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_partner_concurrent_payout_prevention_and_stepup_otp() -> None:
    partner_id = f"PRT-RACE-{uuid.uuid4().hex[:6].upper()}"
    partner_user = await _create_test_user(Role.partner, linked_id=partner_id, phone="+919811112233")
    await database.insert(
        "partner_profiles",
        {
            "_id": partner_id,
            "partnerId": partner_id,
            "userId": partner_user.id,
            "phone": "+919811112233",
            "businessName": "Race Guard Laundry",
            "wallet": {"balance": 500.0, "currentBalance": 500.0},
        },
    )

    # Verify nested $inc in _apply_update (in-place update)
    doc_sample = {"_id": "d1", "wallet": {"balance": 500.0}}
    _apply_update(doc_sample, {"$inc": {"wallet.balance": -150.0}})
    assert doc_sample["wallet"]["balance"] == 350.0

    # Launch 3 concurrent instant payouts of ₹400 each on a ₹500 wallet -> max 1 can succeed!
    results = await asyncio.gather(
        settlement_engine.process_instant_partner_payout(partner_id, 400.0),
        settlement_engine.process_instant_partner_payout(partner_id, 400.0),
        settlement_engine.process_instant_partner_payout(partner_id, 400.0),
        return_exceptions=True,
    )
    successes = [r for r in results if isinstance(r, dict) and r.get("ok") is True]
    failures = [r for r in results if isinstance(r, ValueError)]
    assert len(successes) == 1
    assert len(failures) == 2

    final_prof = await database.find_one("partner_profiles", {"_id": partner_id})
    assert float(final_prof["wallet"]["balance"]) == 100.0

    # Step-Up OTP Enforcement on /api/partner/bank & /api/partner/finance/instant-payout
    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as client:
        no_stepup = await client.patch(
            "/api/partner/bank",
            headers=_auth_headers(partner_user),
            json={"bankName": "HDFC Bank", "accountNumber": "9988776655", "ifscCode": "HDFC0001234"},
        )
        assert no_stepup.status_code == 403

        no_stepup_payout = await client.post(
            "/api/partner/finance/instant-payout",
            headers=_auth_headers(partner_user),
            json={"amount": 50.0},
        )
        assert no_stepup_payout.status_code == 403

        sent_code: dict[str, str] = {}

        async def _capture_otp(phone: str, **kwargs) -> tuple[bool, str, None]:
            sent_code["code"] = str(kwargs.get("explicit_code") or "")
            return True, "whatsapp_simulation", None

        with patch("app.core.whatsapp_service.whatsapp_service.send_login_otp_whatsapp", side_effect=_capture_otp):
            send_res = await client.post(
                "/api/partner/security/step-up/send-otp",
                headers=_auth_headers(partner_user),
            )
        assert send_res.status_code == 200
        assert len(sent_code.get("code", "")) == 6

        bad_verify = await client.post(
            "/api/partner/security/step-up/verify-otp",
            headers=_auth_headers(partner_user),
            json={"code": "000000"},
        )
        assert bad_verify.status_code == 401

        good_verify = await client.post(
            "/api/partner/security/step-up/verify-otp",
            headers=_auth_headers(partner_user),
            json={"code": sent_code["code"]},
        )
        assert good_verify.status_code == 200
        stepup_tok = good_verify.json()["stepUpToken"]

        bank_ok = await client.patch(
            "/api/partner/bank",
            headers={**_auth_headers(partner_user), "X-Payout-StepUp-Token": stepup_tok},
            json={"bankName": "HDFC Bank", "accountNumber": "9988776655", "ifscCode": "HDFC0001234"},
        )
        assert bank_ok.status_code == 200
        assert bank_ok.json()["updates"]["accountNumber"] == "XXXXXX6655"


# ---------------------------------------------------------------------------
# 5. Field Encryption, Blind Indexes, KYC Masking & Tax Compat
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_kyc_field_encryption_blind_indexes_and_masked_reads() -> None:
    raw_aadhaar = "556677889900"
    raw_pan = "ABCDE1234F"
    raw_acct = "4455667788"

    enc_fields = encrypt_kyc_fields({
        "aadhaar": raw_aadhaar,
        "pan": raw_pan,
        "accountNumber": raw_acct,
    })
    assert is_encrypted(enc_fields["aadhaar"])
    assert is_encrypted(enc_fields["pan"])
    assert is_encrypted(enc_fields["accountNumber"])
    assert enc_fields["aadhaarHash"] == blind_index_sensitive_field(raw_aadhaar, field_type="aadhaar")
    assert enc_fields["panHash"] == blind_index_sensitive_field(raw_pan, field_type="pan")
    assert enc_fields["accountNumberHash"] == blind_index_sensitive_field(raw_acct, field_type="account")
    assert decrypt_kyc_value(enc_fields["aadhaar"]) == raw_aadhaar
    assert mask_kyc_value(enc_fields["aadhaar"]) == "XXXX-XXXX-9900"
    assert mask_kyc_value(enc_fields["accountNumber"]) == "XXXXXX7788"
    assert looks_masked_sensitive_value("XXXX-XXXX-9900") is True
    assert looks_masked_sensitive_value(enc_fields["aadhaar"]) is False

    # Tax profile resolution must still validate encrypted PAN as Valid (0.1% TDS, not 5% 206AA)
    tax_prof = resolve_partner_tax_profile({"entityType": "individual_huf", "gstRegistrationType": "unregistered", "pan": enc_fields["pan"]})
    assert tax_prof["panValid"] is True
    assert tax_prof["pan"] == raw_pan

    # Duplicate Aadhaar & PAN detection must still block even when stored record is AES-encrypted
    pid_enc = f"PRT-ENC-{uuid.uuid4().hex[:6].upper()}"
    await database.insert(
        "partner_profiles",
        {
            "_id": pid_enc,
            "partnerId": pid_enc,
            "businessName": "Encrypted Store",
            "status": "approved",
            "isVerified": True,
            "isApproved": True,
            "isOnboarded": True,
            "aadhaar": enc_fields["aadhaar"],
            "aadhaarHash": enc_fields["aadhaarHash"],
            "pan": enc_fields["pan"],
            "panHash": enc_fields["panHash"],
            "accountNumber": enc_fields["accountNumber"],
            "accountNumberHash": enc_fields["accountNumberHash"],
        },
    )
    with pytest.raises(HTTPException) as exc_aadhaar:
        await assert_aadhaar_unique(raw_aadhaar, allowed_entity_id="PRT-OTHER", entity_type="partner")
    assert exc_aadhaar.value.status_code == 400

    with pytest.raises(HTTPException) as exc_pan:
        await assert_pan_unique(raw_pan, allowed_entity_id="PRT-OTHER", entity_type="partner")
    assert exc_pan.value.status_code == 400

    # Masked GET /api/partner/bank & /api/rider/bank responses
    rider_u = await _create_test_user(Role.rider, linked_id="RDR-MASK-1")
    await database.insert(
        "rider_profiles",
        {
            "_id": "RDR-MASK-1",
            "riderId": "RDR-MASK-1",
            "userId": rider_u.id,
            "status": "approved",
            "isVerified": True,
            "isApproved": True,
            "isOnboarded": True,
            "aadhaar": enc_fields["aadhaar"],
            "pan": enc_fields["pan"],
            "accountNumber": enc_fields["accountNumber"],
            "bankName": "SBI",
            "ifsc": "SBIN0001122",
        },
    )
    partner_u = await _create_test_user(Role.partner, linked_id=pid_enc)
    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as client:
        r_bank = await client.get("/api/rider/bank", headers=_auth_headers(rider_u))
        assert r_bank.status_code == 200
        assert r_bank.json()["accountNumber"] == "XXXXXX7788"
        assert raw_acct not in str(r_bank.json())

        p_bank = await client.get("/api/partner/bank", headers=_auth_headers(partner_u))
        assert p_bank.status_code == 200
        assert p_bank.json()["accountNumber"] == "XXXXXX7788"
        assert raw_acct not in str(p_bank.json())


# ---------------------------------------------------------------------------
# 6. Admin IP Allowlist & Play Integrity Verification Endpoint
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_play_integrity_audit_vs_enforce_and_admin_ip_allowlist(monkeypatch: pytest.MonkeyPatch) -> None:
    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as client:
        # Default audit mode logs anomalous device signals cleanly without blocking
        audit_res = await client.post(
            "/api/security/play-integrity/verify",
            json={
                "appRole": "rider",
                "nonce": "nonce_1234567890abcdef",
                "signals": {"isRooted": True, "isDebuggerAttached": False, "isMockLocationEnabled": True},
            },
        )
        assert audit_res.status_code == 200
        assert audit_res.json()["enforced"] is False
        assert audit_res.json()["verdict"] == "AUDIT_FLAGGED"

        # Enforce mode blocks rooted/mock-GPS clients with 403
        settings = get_settings()
        monkeypatch.setattr(settings, "play_integrity_enforce", True)
        enforced_res = await client.post(
            "/api/security/play-integrity/verify",
            json={
                "appRole": "rider",
                "nonce": "nonce_1234567890abcdef",
                "signals": {"isRooted": True, "isDebuggerAttached": True},
            },
        )
        assert enforced_res.status_code == 403
        monkeypatch.setattr(settings, "play_integrity_enforce", False)

        # Optional ADMIN_ALLOWED_IPS blocks unknown client IPs on admin endpoints
        monkeypatch.setattr(settings, "admin_allowed_ips", "203.0.113.0/24")
        blocked_admin = await client.get("/api/admin/cities")
        assert blocked_admin.status_code == 403
        monkeypatch.setattr(settings, "admin_allowed_ips", "")

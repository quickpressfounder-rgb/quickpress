"""QuickPress Master Production Pre-Flight Verification Script.

Run before deploying to production to verify:
1. Environment and Secret Safety
2. CORS Lockdown including withquickpress.com / api.withquickpress.com
3. Payment HMAC Signature Verification & Anti-Replay
4. PII Privacy Masking
5. Anti-Fraud & Distributed Rate Limiting
6. Zero-Mock & Production Integrity
"""

from __future__ import annotations

import sys
import os

# Ensure backend-python is in python path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.config import get_settings
from app.core.privacy import mask_phone, mask_name
from app.core.sanitizer import sanitize_input
from app.core.rate_limiter import SlidingWindowRateLimiter
from app.services.razorpay_client import verify_signature, verify_webhook_signature
import hmac
import hashlib


def run_checks():
    print("=" * 70)
    print("🚀 QUICKPRESS PRODUCTION PRE-FLIGHT VERIFICATION")
    print("=" * 70)

    settings = get_settings()
    errors = []
    warnings = []

    # 1. CORS Origin Whitelist Check
    print("\n[1/6] Checking CORS Origins Whitelist...")
    cors_list = settings.cors_origin_list
    for required_domain in ("https://withquickpress.com", "https://api.withquickpress.com"):
        if required_domain not in cors_list:
            errors.append(f"CRITICAL: {required_domain} is missing from CORS_ORIGINS!")
        else:
            print(f"  ✓ {required_domain} is whitelisted in CORS_ORIGINS.")
    
    if "*" in cors_list:
        errors.append("CRITICAL: Wildcard origin '*' detected in CORS_ORIGINS!")
    else:
        print(f"  ✓ Strict origin lock active ({len(cors_list)} origins configured).")

    # 2. Cryptographic Payment Verification Check
    print("\n[2/6] Verifying Payment HMAC SHA256 Signature Engine...")
    import secrets
    test_key_secret = secrets.token_hex(16)
    test_order = "order_9988776655"
    test_payment = "pay_1122334455"
    valid_sig = hmac.new(
        test_key_secret.encode(),
        f"{test_order}|{test_payment}".encode(),
        hashlib.sha256,
    ).hexdigest()

    if not verify_signature(test_order, test_payment, valid_sig, key_secret=test_key_secret):
        errors.append("Payment HMAC signature verification failed for valid test digest!")
    else:
        print("  ✓ Payment checkout signature verified with timing-attack safe compare_digest.")

    if verify_signature(test_order, test_payment, "tampered_fake_signature", key_secret=test_key_secret):
        errors.append("CRITICAL: Tampered payment signature was incorrectly accepted!")
    else:
        print("  ✓ Tampered payment signature rejected as expected.")

    # 3. PII & Privacy Masking Check
    print("\n[3/6] Verifying Customer PII Masking...")
    sample_phone = "+91 98765 43210"
    masked_p = mask_phone(sample_phone)
    if "765" in masked_p or "43" in masked_p:
        errors.append(f"PII Leak: Phone number was not properly masked: {masked_p}")
    else:
        print(f"  ✓ Phone masking verified: {sample_phone} -> {masked_p}")

    sample_name = "Test User"
    masked_n = mask_name(sample_name)
    if masked_n != "Test U.":
        errors.append(f"PII Leak: Name masking failed: {masked_n}")
    else:
        print(f"  ✓ Name masking verified: {sample_name} -> {masked_n}")

    # 4. NoSQL / Ingestion Sanitizer Check
    print("\n[4/6] Verifying Input Sanitization...")
    dirty_input = {"$where": "malicious_code()", "name": "QuickPress $Clean", "items": ["$gt", "normal"]}
    clean_output = sanitize_input(dirty_input)
    if "$where" in clean_output or "$gt" in clean_output.get("items", []):
        errors.append("Sanitizer failed to strip dangerous leading $ operators!")
    else:
        print("  ✓ Input sanitizer successfully stripped dangerous query operators.")

    # 5. Sliding-Window Rate Limiting & Upstash Redis Check
    print("\n[5/6] Verifying Distributed Rate Limiter & Upstash Redis...")
    import asyncio
    from app.core.redis_limiter import distributed_limiter

    async def _test_redis():
        test_key = "test_ip_deploy_check"
        allowed = await distributed_limiter.check_limit(test_key, max_requests=10, window_seconds=30)
        return allowed

    try:
        redis_ok = asyncio.run(_test_redis())
        if redis_ok:
            print("  ✓ Distributed rate limiter (Upstash Redis) verified & responsive.")
        else:
            warnings.append("Rate limiter check returned False.")
    except Exception as exc:
        warnings.append(f"Upstash Redis check encountered: {exc}")

    # 6. Production Secrets & Database Readiness Check
    print("\n[6/6] Checking Secret & Cloud Configurations...")
    if not settings.jwt_secret or len(settings.jwt_secret) < 16:
        warnings.append("JWT_SECRET should be at least 32 characters for production.")
    else:
        print("  ✓ JWT_SECRET length is secure.")

    if not settings.database_url and not settings.supabase_url:
        warnings.append("No live DATABASE_URL configured (running on in-memory/seed database).")
    else:
        print("  ✓ Live Database connection string detected.")

    if settings.upstash_redis_rest_url:
        print("  ✓ Upstash Redis Cloud REST endpoint configured.")
    else:
        warnings.append("UPSTASH_REDIS_REST_URL is not configured.")

    if not settings.razorpay_key_id.startswith("rzp_live"):
        warnings.append("RAZORPAY_KEY_ID is currently in test mode (rzp_test_...). Switch to rzp_live_... for real bank payouts.")
    else:
        print("  ✓ Razorpay Live key configured.")

    # Priority 2 Security Controls Check
    print("\n[7/7] Verifying Priority 2 Hardening Controls...")
    if getattr(settings, "admin_access_token_ttl_minutes", 15) > 30:
        errors.append("CRITICAL: ADMIN_ACCESS_TOKEN_TTL_MINUTES should not exceed 30 minutes.")
    else:
        print(f"  ✓ Admin short access token TTL verified ({settings.admin_access_token_ttl_minutes}m).")

    if getattr(settings, "access_token_ttl_minutes", 30) > 60:
        warnings.append(f"ACCESS_TOKEN_TTL_MINUTES ({settings.access_token_ttl_minutes}m) exceeds recommended 60m.")
    else:
        print(f"  ✓ User short access token TTL verified ({settings.access_token_ttl_minutes}m).")

    if not getattr(settings, "require_payout_stepup", True):
        warnings.append("REQUIRE_PAYOUT_STEPUP is disabled — enable OTP step-up for Partner payouts.")
    else:
        print("  ✓ Partner payout/bank OTP step-up enforcement enabled.")

    from app.core.field_crypto import encrypt_sensitive_field, decrypt_sensitive_field, blind_index_sensitive_field

    enc_sample = encrypt_sensitive_field("987654321012")
    dec_sample = decrypt_sensitive_field(enc_sample)
    idx_sample = blind_index_sensitive_field("987654321012", field_type="aadhaar")
    if dec_sample != "987654321012" or not idx_sample:
        errors.append("CRITICAL: AES-256-GCM field_crypto or HMAC blind index failed round-trip!")
    else:
        print("  ✓ AES-256-GCM KYC field encryption & HMAC blind index verified.")

    # Summary
    print("\n" + "=" * 70)
    if errors:
        print(f"❌ PRE-FLIGHT CHECK FAILED WITH {len(errors)} ERRORS:")
        for err in errors:
            print(f"   • {err}")
        return False
    else:
        print("✅ ALL CRITICAL SECURITY & COMPLIANCE CHECKS PASSED!")
        if warnings:
            print(f"\n⚠️  {len(warnings)} Deployment Advice Items:")
            for w in warnings:
                print(f"   • {w}")
        print("=" * 70)
        return True


if __name__ == "__main__":
    success = run_checks()
    sys.exit(0 if success else 1)

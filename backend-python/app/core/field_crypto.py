"""Field-Level Cryptographic Engine for Sensitive PII & Financial Data.

Implements AES-256-GCM Authenticated Encryption with Associated Data (AEAD)
for Rider/Partner KYC (Aadhaar, PAN), Bank Account details, and customer PII.
Guarantees confidentiality and tamper-resistance even in the event of raw database dumps.
"""

from __future__ import annotations

import base64
import hashlib
import os
import re
from typing import Optional

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.config import get_settings

_ENCRYPTED_PREFIX = "enc:v1:"
_SALT_STATIC = b"QuickPress_Field_Level_Encryption_Salt_2026"


def _derive_encryption_key() -> bytes:
    """Derives a deterministic 256-bit AES key from the platform master secret."""
    settings = get_settings()
    raw_secret = (
        getattr(settings, "database_encryption_key", "").strip()
        or settings.jwt_secret.strip()
    )
    if not raw_secret:
        raise RuntimeError(
            "DATABASE_ENCRYPTION_KEY or JWT_SECRET environment variable must be configured."
        )
    master_secret = raw_secret.encode("utf-8")
    # PBKDF2-HMAC-SHA256 with 100,000 iterations for military-grade key derivation
    return hashlib.pbkdf2_hmac("sha256", master_secret, _SALT_STATIC, 100000, dklen=32)


def is_encrypted(value: Optional[str]) -> bool:
    """Checks if a string has already been encrypted with the AES-256-GCM engine."""
    if not value or not isinstance(value, str):
        return False
    return value.startswith(_ENCRYPTED_PREFIX)


def encrypt_sensitive_field(plaintext: Optional[str]) -> Optional[str]:
    """Encrypts a sensitive plaintext string using AES-256-GCM.

    Returns formatted string: 'enc:v1:<base64_nonce>:<base64_ciphertext_and_tag>'
    """
    if plaintext is None:
        return None
    cleaned = str(plaintext).strip()
    if not cleaned:
        return ""
    if is_encrypted(cleaned):
        return cleaned  # Avoid double-encryption

    key = _derive_encryption_key()
    aesgcm = AESGCM(key)
    # 96-bit cryptographically secure random nonce
    nonce = os.urandom(12)
    ciphertext_with_tag = aesgcm.encrypt(nonce, cleaned.encode("utf-8"), None)

    nonce_b64 = base64.b64encode(nonce).decode("ascii")
    cipher_b64 = base64.b64encode(ciphertext_with_tag).decode("ascii")
    return f"{_ENCRYPTED_PREFIX}{nonce_b64}:{cipher_b64}"


def decrypt_sensitive_field(encrypted_str: Optional[str]) -> Optional[str]:
    """Decrypts an AES-256-GCM encrypted string back to plaintext.

    If the value is not encrypted (e.g. legacy unencrypted record), returns as-is.
    """
    if encrypted_str is None:
        return None
    val = str(encrypted_str).strip()
    if not is_encrypted(val):
        return val  # Transparent fallback for unencrypted legacy fields

    try:
        parts = val[len(_ENCRYPTED_PREFIX) :].split(":")
        if len(parts) != 2:
            raise ValueError("Malformed ciphertext format")

        nonce = base64.b64decode(parts[0])
        ciphertext_with_tag = base64.b64decode(parts[1])

        key = _derive_encryption_key()
        aesgcm = AESGCM(key)
        decrypted_bytes = aesgcm.decrypt(nonce, ciphertext_with_tag, None)
        return decrypted_bytes.decode("utf-8")
    except Exception as exc:
        raise ValueError(f"Field decryption failed or ciphertext was tampered with: {exc}") from exc


def mask_sensitive_field(plaintext: Optional[str], visible_suffix_len: int = 4) -> str:
    """Masks a sensitive credential for display in UI/API responses.

    Example:
        - Aadhaar: '123456789012' -> 'XXXX-XXXX-9012'
        - Bank Account: '9876543210' -> 'XXXXXX3210'
        - PAN: 'ABCDE1234F' -> 'XXXXXX234F'
    """
    if not plaintext:
        return ""
    cleaned = str(plaintext).strip()
    # If the field is encrypted, decrypt it first before masking
    if is_encrypted(cleaned):
        cleaned = decrypt_sensitive_field(cleaned) or ""

    if len(cleaned) <= visible_suffix_len:
        return "X" * len(cleaned)

    # Format 12-digit Aadhaar nicely
    if len(cleaned) == 12 and cleaned.isdigit():
        return f"XXXX-XXXX-{cleaned[-4:]}"

    mask_len = len(cleaned) - visible_suffix_len
    return ("X" * mask_len) + cleaned[-visible_suffix_len:]


def blind_index_sensitive_field(value: Optional[str], *, field_type: str = "") -> str:
    """Compute deterministic HMAC-SHA256 blind index for exact lookup of encrypted PII."""
    import hashlib
    import hmac
    import re

    if not value:
        return ""
    raw = str(value).strip()
    if is_encrypted(raw):
        raw = decrypt_sensitive_field(raw) or ""
    raw = raw.strip()
    if not raw:
        return ""

    ft = (field_type or "").strip().lower()
    if ft == "aadhaar":
        normalized = re.sub(r"\D", "", raw)
    elif ft in ("pan", "account", "bank"):
        normalized = re.sub(r"\s+", "", raw).upper()
    else:
        normalized = raw

    if not normalized:
        return ""

    idx_key = hmac.new(_derive_encryption_key(), b"quickpress-blind-index-v1", hashlib.sha256).digest()
    return hmac.new(idx_key, f"{ft}:{normalized}".encode("utf-8"), hashlib.sha256).hexdigest()


def looks_masked_sensitive_value(value: Optional[str]) -> bool:
    """True when value is an already-masked display string (e.g. XXXX-XXXX-9012 or ••••1234)."""
    if not value:
        return False
    s = str(value).strip()
    if not s or is_encrypted(s):
        return False
    return "XXX" in s.upper() or "•" in s or "***" in s


def decrypt_kyc_value(value: Optional[str]) -> str:
    """Safely decrypts an encrypted or legacy plaintext KYC/bank field."""
    if not value:
        return ""
    return (decrypt_sensitive_field(str(value)) or "").strip()


def mask_kyc_value(value: Optional[str], visible_suffix_len: int = 4) -> str:
    """Decrypts if needed and returns masked display representation."""
    if not value:
        return ""
    return mask_sensitive_field(str(value), visible_suffix_len=visible_suffix_len)


def encrypt_kyc_fields(fields: dict) -> dict:
    """Return encrypted values + HMAC blind indexes for sensitive Aadhaar/PAN/Bank fields."""
    import re

    out: dict = {}
    if not isinstance(fields, dict):
        return out

    # Aadhaar fields
    for key in ("aadhaar", "aadhaarNumber"):
        val = fields.get(key)
        if val is not None:
            raw_s = str(val).strip()
            if not raw_s or looks_masked_sensitive_value(raw_s):
                continue
            plain = decrypt_kyc_value(raw_s)
            digits = re.sub(r"\D", "", plain) or plain
            enc_val = raw_s if is_encrypted(raw_s) else (encrypt_sensitive_field(digits) or digits)
            out[key] = enc_val
            if digits:
                out["aadhaarHash"] = blind_index_sensitive_field(digits, field_type="aadhaar")
                if len(digits) >= 4:
                    out["aadhaarLast4"] = digits[-4:]
                    out["aadhaarMasked"] = f"XXXX-XXXX-{digits[-4:]}"

    # PAN fields
    for key in ("pan", "panNumber"):
        val = fields.get(key)
        if val is not None:
            raw_s = str(val).strip()
            if not raw_s or looks_masked_sensitive_value(raw_s):
                continue
            plain = re.sub(r"\s+", "", decrypt_kyc_value(raw_s)).upper()
            enc_val = raw_s if is_encrypted(raw_s) else (encrypt_sensitive_field(plain) or plain)
            out[key] = enc_val
            if plain:
                out["panHash"] = blind_index_sensitive_field(plain, field_type="pan")
                if len(plain) >= 4:
                    out["panLast4"] = plain[-4:]

    # Bank Account Number
    if "accountNumber" in fields and fields.get("accountNumber") is not None:
        raw_s = str(fields.get("accountNumber") or "").strip()
        if raw_s and not looks_masked_sensitive_value(raw_s):
            plain = re.sub(r"\s+", "", decrypt_kyc_value(raw_s))
            enc_val = raw_s if is_encrypted(raw_s) else (encrypt_sensitive_field(plain) or plain)
            out["accountNumber"] = enc_val
            if plain:
                out["accountNumberHash"] = blind_index_sensitive_field(plain, field_type="account")
                if len(plain) >= 4:
                    out["accountLast4"] = plain[-4:]
    return out


def sensitive_lookup_clauses(field_names: tuple[str, ...], raw_value: str, *, field_type: str) -> list[dict]:
    """Build Mongo/Supabase-compatible $or clauses matching legacy plaintext OR HMAC blind index."""
    clean_raw = str(raw_value or "").strip()
    clauses: list[dict] = []
    if not clean_raw:
        return clauses
    for fname in field_names:
        clauses.append({fname: clean_raw})
    digest = blind_index_sensitive_field(clean_raw, field_type=field_type)
    hash_field = {
        "aadhaar": "aadhaarHash",
        "pan": "panHash",
        "account": "accountNumberHash",
        "bank": "accountNumberHash",
    }.get((field_type or "").lower())
    if digest and hash_field:
        clauses.append({hash_field: digest})
    return clauses

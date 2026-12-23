"""Tests for encrypted off-site PostgreSQL backup dispatcher (`scripts/offsite_backup.py`)."""

from __future__ import annotations

import importlib.util
import subprocess
from pathlib import Path


def _load_offsite_module():
    script_path = Path(__file__).resolve().parents[2] / "scripts" / "offsite_backup.py"
    spec = importlib.util.spec_from_file_location("offsite_backup", script_path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_encrypt_and_verify_real_openssl_roundtrip(tmp_path: Path):
    mod = _load_offsite_module()
    raw_dump = tmp_path / "sample.dump"
    enc_dump = tmp_path / "sample.dump.enc"
    payload = b"PGDMP\x01\x0e\x00quickpress_test_binary_payload_123456"
    raw_dump.write_bytes(payload)

    passphrase = "TestBackupEncryptionKey_2026_Strong"
    sha = mod.encrypt_and_verify(raw_dump, enc_dump, passphrase, b"PGDMP")

    assert enc_dump.is_file()
    assert len(sha) == 64
    assert b"PGDMP" not in enc_dump.read_bytes()

    dec = subprocess.run(
        [
            "openssl",
            "enc",
            "-d",
            "-aes-256-cbc",
            "-pbkdf2",
            "-iter",
            "100000",
            "-in",
            str(enc_dump),
            "-pass",
            f"pass:{passphrase}",
        ],
        capture_output=True,
        check=True,
    )
    assert dec.stdout == payload


def test_resolve_passphrase_prefers_backup_key_over_fallback():
    mod = _load_offsite_module()
    assert mod.resolve_passphrase({"BACKUP_ENCRYPTION_KEY": "bk", "JWT_SECRET": "jw"}) == "bk"
    assert mod.resolve_passphrase({"DATABASE_ENCRYPTION_KEY": "dk", "JWT_SECRET": "jw"}) == "dk"
    assert mod.resolve_passphrase({"JWT_SECRET": "jw"}) == "jw"


def test_email_vault_skips_when_already_sent_today_and_respects_size_cap(tmp_path: Path):
    mod = _load_offsite_module()
    archive = tmp_path / "core.tar.gz.enc"
    archive.write_bytes(b"encrypted_bytes" * 100)
    marker = tmp_path / ".offsite_email_last_sent"

    import datetime as dt

    today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    marker.write_text(today + "\n", encoding="utf-8")

    res_skip = mod.send_encrypted_email_vault(
        env={"BACKUP_EMAIL_TO": "ops@example.com"},
        archive_path=archive,
        archive_kind="business_core_encrypted",
        sha256="abc",
        stats={"total_docs": 10},
        marker_path=marker,
        force_send=False,
    )
    assert res_skip["ok"] is True
    assert res_skip.get("skipped") is True

    res_cap = mod.send_encrypted_email_vault(
        env={"BACKUP_EMAIL_TO": "ops@example.com", "BACKUP_MAX_EMAIL_BYTES": "10"},
        archive_path=archive,
        archive_kind="business_core_encrypted",
        sha256="abc",
        stats={},
        marker_path=marker,
        force_send=True,
    )
    assert res_cap["ok"] is False
    assert "exceeds email cap" in res_cap["error"]


#!/usr/bin/env python3
"""QuickPress Encrypted Off-Site PostgreSQL Backup Dispatcher.

1. Encrypts full (`latest.dump`) and compact business-core (`latest_core.tar.gz`)
   PostgreSQL archives using AES-256-CBC + PBKDF2 (100,000 iterations) via
   BACKUP_ENCRYPTION_KEY / DATABASE_ENCRYPTION_KEY from `.env`.
2. Verifies round-trip OpenSSL decryption magic headers (PGDMP / gzip) so no
   corrupt or undecryptable archive is ever promoted.
3. Dispatches encrypted archives off-site across configured channels:
   - Channel A: S3 / Cloudflare R2 / Backblaze B2 (pure stdlib AWS SigV4)
   - Channel B: Private Supabase Storage bucket (if DNS/project reachable)
   - Channel C: Encrypted Off-Site Email Vault via Hostinger SMTP / SMTP / Resend
"""

from __future__ import annotations

import argparse
import base64
import datetime as dt
import email.message
import hashlib
import hmac
import json
import os
import pathlib
import smtplib
import socket
import ssl
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional, Tuple


DEFAULT_EMAIL_CAP_BYTES = 12 * 1024 * 1024  # Keep base64 well within 20-25MB SMTP limits
MAX_LOCAL_ENC_KEEP = 7


def load_env_file(paths: List[pathlib.Path]) -> Dict[str, str]:
    merged: Dict[str, str] = {}
    for p in reversed(paths):
        if not p.is_file():
            continue
        for raw_line in p.read_text(encoding="utf-8", errors="ignore").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            key = k.strip()
            val = v.strip()
            if (val.startswith('"') and val.endswith('"')) or (
                val.startswith("'") and val.endswith("'")
            ):
                val = val[1:-1].strip()
            if key and val:
                merged[key] = val
    for k, v in os.environ.items():
        if v:
            merged[k] = v
    return merged


def resolve_passphrase(env: Dict[str, str]) -> str:
    for key in ("BACKUP_ENCRYPTION_KEY", "DATABASE_ENCRYPTION_KEY", "JWT_SECRET"):
        val = (env.get(key) or "").strip()
        if val:
            return val
    raise RuntimeError(
        "No backup passphrase configured (set BACKUP_ENCRYPTION_KEY or DATABASE_ENCRYPTION_KEY)."
    )


def encrypt_and_verify(
    src_path: pathlib.Path,
    dst_enc_path: pathlib.Path,
    passphrase: str,
    expected_magic: bytes,
) -> str:
    """Encrypt src_path -> dst_enc_path and verify decrypted header bytes."""
    if not src_path.is_file() or src_path.stat().st_size == 0:
        raise RuntimeError(f"Backup source missing or empty: {src_path}")

    tmp_enc = dst_enc_path.with_suffix(dst_enc_path.suffix + ".tmp")
    proc_env = os.environ.copy()
    proc_env["QP_BACKUP_PASS"] = passphrase

    res = subprocess.run(
        [
            "openssl",
            "enc",
            "-aes-256-cbc",
            "-salt",
            "-pbkdf2",
            "-iter",
            "100000",
            "-in",
            str(src_path),
            "-out",
            str(tmp_enc),
            "-pass",
            "env:QP_BACKUP_PASS",
        ],
        env=proc_env,
        capture_output=True,
        text=True,
    )
    if res.returncode != 0:
        tmp_enc.unlink(missing_ok=True)
        raise RuntimeError(f"OpenSSL encryption failed: {res.stderr.strip()}")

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
            str(tmp_enc),
            "-pass",
            "env:QP_BACKUP_PASS",
        ],
        env=proc_env,
        capture_output=True,
    )
    if dec.returncode != 0 or not dec.stdout.startswith(expected_magic):
        tmp_enc.unlink(missing_ok=True)
        raise RuntimeError(
            f"Encrypted archive header verification failed for {src_path.name}"
        )

    tmp_enc.replace(dst_enc_path)
    sha256 = hashlib.sha256(dst_enc_path.read_bytes()).hexdigest()
    return sha256


def _sign(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode("utf-8"), hashlib.sha256).digest()


def _sigv4_put(
    endpoint_url: str,
    bucket: str,
    object_key: str,
    payload: bytes,
    access_key: str,
    secret_key: str,
    region: str = "ap-south-1",
) -> Tuple[bool, str]:
    parsed = urllib.parse.urlparse(endpoint_url.rstrip("/"))
    scheme = parsed.scheme or "https"
    netloc = parsed.netloc
    clean_key = "/".join(
        urllib.parse.quote(part, safe="") for part in object_key.lstrip("/").split("/")
    )
    if parsed.path and parsed.path != "/":
        canonical_uri = f"{parsed.path.rstrip('/')}/{bucket}/{clean_key}"
    elif netloc.startswith(f"{bucket}."):
        canonical_uri = f"/{clean_key}"
    else:
        canonical_uri = f"/{bucket}/{clean_key}"

    now = dt.datetime.now(dt.timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")
    payload_hash = hashlib.sha256(payload).hexdigest()

    headers_lower = {
        "host": netloc,
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amz_date,
    }
    signed_headers = ";".join(sorted(headers_lower.keys()))
    canonical_headers = "".join(f"{k}:{headers_lower[k]}\n" for k in sorted(headers_lower))
    canonical_request = "\n".join(
        [
            "PUT",
            canonical_uri,
            "",
            canonical_headers,
            signed_headers,
            payload_hash,
        ]
    )

    credential_scope = f"{date_stamp}/{region}/s3/aws4_request"
    string_to_sign = "\n".join(
        [
            "AWS4-HMAC-SHA256",
            amz_date,
            credential_scope,
            hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
        ]
    )

    k_date = _sign(f"AWS4{secret_key}".encode("utf-8"), date_stamp)
    k_region = _sign(k_date, region)
    k_service = _sign(k_region, "s3")
    k_signing = _sign(k_service, "aws4_request")
    signature = hmac.new(
        k_signing, string_to_sign.encode("utf-8"), hashlib.sha256
    ).hexdigest()

    auth_header = (
        f"AWS4-HMAC-SHA256 Credential={access_key}/{credential_scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}"
    )

    url = f"{scheme}://{netloc}{canonical_uri}"
    req = urllib.request.Request(
        url,
        data=payload,
        method="PUT",
        headers={
            "Authorization": auth_header,
            "Content-Type": "application/octet-stream",
            "x-amz-content-sha256": payload_hash,
            "x-amz-date": amz_date,
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return (200 <= resp.status < 300), f"s3_http_{resp.status}"
    except urllib.error.HTTPError as exc:
        return False, f"s3_http_{exc.code}: {exc.read().decode(errors='ignore')[:200]}"
    except Exception as exc:
        return False, f"s3_err: {exc}"


def upload_s3_or_r2(
    env: Dict[str, str], files: List[Tuple[str, pathlib.Path]]
) -> Dict[str, Any]:
    raw_uri = (env.get("BACKUP_S3_URI") or "").strip()
    bucket = (env.get("BACKUP_S3_BUCKET") or "").strip()
    prefix = (env.get("BACKUP_S3_PREFIX") or "quickpress-postgres").strip("/")
    if raw_uri.startswith("s3://"):
        parts = raw_uri[5:].split("/", 1)
        bucket = bucket or parts[0]
        if len(parts) > 1 and parts[1].strip("/"):
            prefix = parts[1].strip("/")

    access_key = (
        env.get("BACKUP_S3_ACCESS_KEY_ID") or env.get("AWS_ACCESS_KEY_ID") or ""
    ).strip()
    secret_key = (
        env.get("BACKUP_S3_SECRET_ACCESS_KEY") or env.get("AWS_SECRET_ACCESS_KEY") or ""
    ).strip()
    if not (bucket and access_key and secret_key):
        return {"ok": False, "skipped": True, "reason": "S3/R2 credentials not configured"}

    endpoint = (env.get("BACKUP_R2_ENDPOINT") or env.get("BACKUP_S3_ENDPOINT") or "").strip()
    region = (env.get("BACKUP_S3_REGION") or ("auto" if "r2.cloudflarestorage.com" in endpoint else "ap-south-1")).strip()
    if not endpoint:
        endpoint = f"https://{bucket}.s3.{region}.amazonaws.com"

    uploaded: List[str] = []
    for remote_name, fpath in files:
        key = f"{prefix}/{remote_name}"
        ok, msg = _sigv4_put(
            endpoint_url=endpoint,
            bucket=bucket,
            object_key=key,
            payload=fpath.read_bytes(),
            access_key=access_key,
            secret_key=secret_key,
            region=region,
        )
        if not ok:
            return {"ok": False, "error": msg}
        uploaded.append(key)
    return {"ok": True, "channel": "s3_or_r2", "objects": uploaded}


def upload_supabase_storage(
    env: Dict[str, str], files: List[Tuple[str, pathlib.Path]]
) -> Dict[str, Any]:
    url = (env.get("SUPABASE_URL") or "").strip().rstrip("/")
    service_key = (env.get("SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    if not (url and service_key):
        return {"ok": False, "skipped": True, "reason": "Supabase URL/key missing"}

    host = urllib.parse.urlparse(url).hostname or ""
    try:
        socket.getaddrinfo(host, 443)
    except Exception as exc:
        return {"ok": False, "skipped": True, "reason": f"Supabase host unreachable ({exc})"}

    bucket = (env.get("BACKUP_SUPABASE_BUCKET") or "quickpress-db-backups").strip()
    headers = {
        "Authorization": f"Bearer {service_key}",
        "apikey": service_key,
    }
    # Ensure private bucket exists
    create_req = urllib.request.Request(
        f"{url}/storage/v1/bucket",
        data=json.dumps({"id": bucket, "name": bucket, "public": False}).encode("utf-8"),
        method="POST",
        headers={**headers, "Content-Type": "application/json"},
    )
    try:
        urllib.request.urlopen(create_req, timeout=10).close()
    except urllib.error.HTTPError as exc:
        if exc.code not in (400, 409):
            return {"ok": False, "error": f"bucket_init_http_{exc.code}"}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}

    uploaded: List[str] = []
    for remote_name, fpath in files:
        req = urllib.request.Request(
            f"{url}/storage/v1/object/{bucket}/{remote_name}",
            data=fpath.read_bytes(),
            method="POST",
            headers={
                **headers,
                "Content-Type": "application/octet-stream",
                "x-upsert": "true",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                if 200 <= resp.status < 300:
                    uploaded.append(f"{bucket}/{remote_name}")
        except Exception as exc:
            return {"ok": False, "error": str(exc)}
    return {"ok": True, "channel": "supabase_storage", "objects": uploaded}


def send_encrypted_email_vault(
    env: Dict[str, str],
    archive_path: pathlib.Path,
    archive_kind: str,
    sha256: str,
    stats: Dict[str, Any],
    marker_path: pathlib.Path,
    force_send: bool,
) -> Dict[str, Any]:
    today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    if not force_send and marker_path.is_file() and marker_path.read_text().strip() == today:
        return {"ok": True, "skipped": True, "reason": f"Already delivered daily email vault for {today}"}

    raw_to = (
        env.get("BACKUP_EMAIL_TO")
        or env.get("NOTIFICATION_EMAIL")
        or env.get("ADMIN_EMAILS")
        or env.get("SMTP_USER")
        or ""
    ).strip()
    recipients = [r.strip().lower() for r in raw_to.replace(";", ",").split(",") if "@" in r]
    if not recipients:
        return {"ok": False, "skipped": True, "reason": "No recipient email configured"}
    primary_to = recipients[0]

    size_bytes = archive_path.stat().st_size
    max_bytes = int(env.get("BACKUP_MAX_EMAIL_BYTES") or DEFAULT_EMAIL_CAP_BYTES)
    if size_bytes > max_bytes:
        return {
            "ok": False,
            "error": f"Archive {archive_path.name} ({size_bytes} bytes) exceeds email cap ({max_bytes})",
        }

    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    subject = f"[QuickPress Encrypted DB Vault] {archive_kind} backup — {today}"
    body = (
        f"QuickPress Automated Encrypted Off-Site PostgreSQL Backup\n"
        f"Timestamp: {stamp}\n"
        f"Archive Type: {archive_kind}\n"
        f"Filename: {archive_path.name}\n"
        f"Size: {size_bytes} bytes\n"
        f"SHA-256: {sha256}\n"
        f"Operational Stats: {json.dumps(stats, sort_keys=True)}\n\n"
        f"Restore / Decrypt with BACKUP_ENCRYPTION_KEY on a secure host:\n"
        f"  openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -in {archive_path.name} -out restored_archive\n"
    )

    msg = email.message.EmailMessage()
    msg["Subject"] = subject
    msg["To"] = primary_to
    msg.set_content(body)
    msg.add_attachment(
        archive_path.read_bytes(),
        maintype="application",
        subtype="octet-stream",
        filename=archive_path.name,
    )

    smtp_candidates: List[Tuple[str, str, int, str, str]] = []
    h_pass = (env.get("HOSTINGER_EMAIL_API_KEY") or "").strip()
    if h_pass:
        h_host = (env.get("HOSTINGER_SMTP_HOST") or "smtp.hostinger.com").strip()
        h_port = int(env.get("HOSTINGER_SMTP_PORT") or 465)
        h_from = (env.get("HOSTINGER_FROM_EMAIL") or "info@withquickpress.com").strip()
        if "<" in h_from and ">" in h_from:
            h_user = h_from.split("<", 1)[1].split(">", 1)[0].strip()
        else:
            h_user = "info@withquickpress.com"
        smtp_candidates.append(("hostinger_smtp", h_host, h_port, h_user, h_pass))

    s_host = (env.get("SMTP_HOST") or "").strip()
    s_user = (env.get("SMTP_USER") or "").strip()
    s_pass = (env.get("SMTP_PASSWORD") or "").strip()
    if s_host and s_user and s_pass:
        s_port = int(env.get("SMTP_PORT") or 465)
        smtp_candidates.append(("primary_smtp", s_host, s_port, s_user, s_pass))

    last_err = "No SMTP transport succeeded"
    for label, host, port, user, password in smtp_candidates:
        try:
            msg.replace_header("From", f"QuickPress Backup Vault <{user}>") if "From" in msg else msg.__setitem__("From", f"QuickPress Backup Vault <{user}>")
            ctx = ssl.create_default_context()
            if port == 465:
                with smtplib.SMTP_SSL(host, port, context=ctx, timeout=30) as srv:
                    srv.login(user, password)
                    srv.send_message(msg)
            else:
                with smtplib.SMTP(host, port, timeout=30) as srv:
                    srv.starttls(context=ctx)
                    srv.login(user, password)
                    srv.send_message(msg)
            marker_path.write_text(today + "\n", encoding="utf-8")
            return {
                "ok": True,
                "channel": label,
                "recipient": primary_to,
                "archive": archive_path.name,
                "bytes": size_bytes,
            }
        except Exception as exc:
            last_err = f"{label}: {exc}"

    # Fallback: Resend API
    resend_key = (env.get("RESEND_API_KEY") or "").strip()
    if resend_key:
        sender = (env.get("RESEND_FROM_EMAIL") or "QuickPress Backup <onboarding@resend.dev>").strip()
        payload = {
            "from": sender,
            "to": [primary_to],
            "subject": subject,
            "text": body,
            "attachments": [
                {
                    "filename": archive_path.name,
                    "content": base64.b64encode(archive_path.read_bytes()).decode("ascii"),
                }
            ],
        }
        req = urllib.request.Request(
            "https://api.resend.com/emails",
            data=json.dumps(payload).encode("utf-8"),
            method="POST",
            headers={
                "Authorization": f"Bearer {resend_key}",
                "Content-Type": "application/json",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                if 200 <= resp.status < 300:
                    marker_path.write_text(today + "\n", encoding="utf-8")
                    return {
                        "ok": True,
                        "channel": "resend",
                        "recipient": primary_to,
                        "archive": archive_path.name,
                        "bytes": size_bytes,
                    }
        except Exception as exc:
            last_err = f"resend: {exc}"

    return {"ok": False, "error": last_err}


def main() -> int:
    parser = argparse.ArgumentParser(description="QuickPress encrypted off-site DB backup dispatcher")
    parser.add_argument("--backup-dir", default="/home/ubuntu/quickpress-data/backups")
    parser.add_argument("--full-dump", required=True)
    parser.add_argument("--core-archive", required=True)
    parser.add_argument("--repo-root", default="/home/ubuntu/quickpress")
    parser.add_argument("--stats-json", default="{}")
    parser.add_argument("--force-offsite", action="store_true")
    parser.add_argument("--require-offsite", action="store_true")
    args = parser.parse_args()

    backup_dir = pathlib.Path(args.backup_dir)
    repo_root = pathlib.Path(args.repo_root)
    env = load_env_file([repo_root / ".env", repo_root / "backend-python" / ".env"])
    passphrase = resolve_passphrase(env)

    full_dump = pathlib.Path(args.full_dump)
    full_enc = full_dump.with_name(full_dump.name + ".enc")
    latest_enc = backup_dir / "latest.dump.enc"

    core_arc = pathlib.Path(args.core_archive)
    core_enc = core_arc.with_name(core_arc.name + ".enc")

    full_sha = encrypt_and_verify(full_dump, full_enc, passphrase, b"PGDMP")
    latest_enc.write_bytes(full_enc.read_bytes())
    core_sha = encrypt_and_verify(core_arc, core_enc, passphrase, b"\x1f\x8b")

    # Trim historical .dump.enc files to MAX_LOCAL_ENC_KEEP
    enc_files = sorted(
        backup_dir.glob("quickpress_*.dump.enc"),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    for stale in enc_files[MAX_LOCAL_ENC_KEEP:]:
        stale.unlink(missing_ok=True)

    try:
        stats = json.loads(args.stats_json)
    except Exception:
        stats = {}

    results: Dict[str, Any] = {
        "timestamp": dt.datetime.now(dt.timezone.utc).isoformat(),
        "full_enc": {"file": full_enc.name, "bytes": full_enc.stat().st_size, "sha256": full_sha},
        "core_enc": {"file": core_enc.name, "bytes": core_enc.stat().st_size, "sha256": core_sha},
        "channels": {},
    }

    s3_res = upload_s3_or_r2(env, [(full_enc.name, full_enc), ("latest.dump.enc", latest_enc)])
    results["channels"]["s3_or_r2"] = s3_res

    sb_res = upload_supabase_storage(env, [("latest.dump.enc", latest_enc), (core_enc.name, core_enc)])
    results["channels"]["supabase_storage"] = sb_res

    # Pick full encrypted dump for email vault when safely under SMTP cap, else compact core encrypted bundle
    max_email_bytes = int(env.get("BACKUP_MAX_EMAIL_BYTES") or DEFAULT_EMAIL_CAP_BYTES)
    if full_enc.stat().st_size <= max_email_bytes:
        email_target, email_kind, email_sha = full_enc, "full_encrypted_pg_dump", full_sha
    else:
        email_target, email_kind, email_sha = core_enc, "business_core_encrypted", core_sha

    email_res = send_encrypted_email_vault(
        env=env,
        archive_path=email_target,
        archive_kind=email_kind,
        sha256=email_sha,
        stats=stats,
        marker_path=backup_dir / ".offsite_email_last_sent",
        force_send=args.force_offsite,
    )
    results["channels"]["email_vault"] = email_res

    delivered_live = [
        k
        for k, v in results["channels"].items()
        if v.get("ok") and not v.get("skipped")
    ]
    already_done_today = results["channels"]["email_vault"].get("ok") and results["channels"]["email_vault"].get("skipped")
    results["offsite_delivered_channels"] = delivered_live
    (backup_dir / "offsite_status.json").write_text(json.dumps(results, indent=2), encoding="utf-8")
    print(json.dumps(results))

    if args.require_offsite and not delivered_live and not already_done_today:
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())


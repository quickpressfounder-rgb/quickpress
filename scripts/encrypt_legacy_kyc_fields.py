"""Idempotent backfill script to encrypt legacy plaintext Aadhaar, PAN, and Bank numbers in Mongo/Supabase.

Usage:
    cd backend-python && venv/bin/python ../scripts/encrypt_legacy_kyc_fields.py --dry-run
    cd backend-python && venv/bin/python ../scripts/encrypt_legacy_kyc_fields.py --apply
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
BACKEND_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "backend-python"))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from app.core.field_crypto import encrypt_kyc_fields, is_encrypted, looks_masked_sensitive_value
from app.db.client import database

KYC_COLLECTIONS = (
    "partner_profiles",
    "admin_partners",
    "partner_bank_accounts",
    "rider_profiles",
    "admin_riders",
    "rider_bank_accounts",
)
SENSITIVE_KEYS = ("aadhaar", "aadhaarNumber", "pan", "panNumber", "accountNumber")


async def backfill_collection(collection: str, *, apply: bool) -> dict[str, int]:
    docs = await database.find_many(collection, {})
    scanned = 0
    needs_update = 0
    updated = 0

    for doc in docs or []:
        scanned += 1
        doc_id = doc.get("_id")
        if doc_id is None:
            continue

        patch_in: dict[str, str] = {}
        for key in SENSITIVE_KEYS:
            val = doc.get(key)
            if not val:
                continue
            val_s = str(val).strip()
            if looks_masked_sensitive_value(val_s):
                continue
            # Also backfill missing blind index hashes on already-encrypted docs
            hash_key = (
                "aadhaarHash"
                if "aadhaar" in key
                else ("panHash" if "pan" in key else "accountNumberHash")
            )
            if (not is_encrypted(val_s)) or (not doc.get(hash_key)):
                patch_in[key] = val_s

        if not patch_in:
            continue

        enc_patch = encrypt_kyc_fields(patch_in)
        if not enc_patch:
            continue

        needs_update += 1
        if apply:
            await database.update_one(collection, {"_id": doc_id}, {"$set": enc_patch}, upsert=False)
            updated += 1

    return {"scanned": scanned, "needsUpdate": needs_update, "updated": updated}


async def run_backfill(apply: bool) -> dict[str, dict[str, int]]:
    await database.connect()
    summary: dict[str, dict[str, int]] = {}
    try:
        for coll in KYC_COLLECTIONS:
            summary[coll] = await backfill_collection(coll, apply=apply)
    finally:
        disconnect_fn = getattr(database, "disconnect", None) or getattr(database, "close", None)
        if callable(disconnect_fn):
            await disconnect_fn()
    return summary


def main() -> int:
    parser = argparse.ArgumentParser(description="Encrypt legacy plaintext KYC/bank fields and add HMAC blind indexes.")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--dry-run", action="store_true", help="Report documents requiring encryption without modifying DB (default).")
    group.add_argument("--apply", action="store_true", help="Encrypt and update documents in-place.")
    args = parser.parse_args()

    apply_changes = bool(args.apply)
    mode = "APPLY" if apply_changes else "DRY-RUN"
    print(f"[QuickPress KYC Backfill] Mode: {mode}")
    summary = asyncio.run(run_backfill(apply_changes))
    for coll, stats in summary.items():
        print(f"  - {coll}: scanned={stats['scanned']} needsUpdate={stats['needsUpdate']} updated={stats['updated']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())


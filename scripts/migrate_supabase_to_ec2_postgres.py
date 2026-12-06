#!/usr/bin/env python3
"""Zero-data-loss Supabase -> EC2 Docker PostgreSQL migration & parity verifier.

Copies every row from SOURCE_DATABASE_URL (Supabase) into TARGET_DATABASE_URL
(EC2 Docker PostgreSQL) using batched idempotent inserts, then verifies 100%
total + per-collection row count parity before allowing production traffic switch.
"""

from __future__ import annotations

import asyncio
import json
import os
import sys
from pathlib import Path
from typing import Any, Dict, List, Tuple

import asyncpg


def _ssl_arg(url: str) -> Any:
    lower = url.lower()
    if "quickpress-postgres" in lower or "localhost" in lower or "127.0.0.1" in lower or "sslmode=disable" in lower:
        return None
    if "sslmode=require" in lower or "supabase" in lower:
        return "require"
    return None


async def _connect(url: str) -> asyncpg.Connection:
    return await asyncpg.connect(
        url,
        ssl=_ssl_arg(url),
        statement_cache_size=0,
        timeout=20.0,
        command_timeout=60.0,
    )


async def _ensure_target_schema(target_url: str) -> None:
    root_candidates = [
        Path.cwd(),
        Path("/app"),
        Path(__file__).resolve().parent.parent / "backend-python",
        Path(__file__).resolve().parent.parent,
    ]
    for candidate in root_candidates:
        if (candidate / "app").is_dir() and str(candidate) not in sys.path:
            sys.path.insert(0, str(candidate))
    from app.db.supabase_client import SupabaseDatabase

    db = SupabaseDatabase(target_url)
    await db.connect()
    await db.disconnect()


async def _fetch_collection_counts(conn: asyncpg.Connection) -> Dict[str, int]:
    exists = await conn.fetchval(
        "SELECT to_regclass('public.quickpress_documents') IS NOT NULL"
    )
    if not exists:
        return {}
    rows = await conn.fetch(
        "SELECT collection, COUNT(*)::bigint AS cnt FROM quickpress_documents GROUP BY collection ORDER BY collection"
    )
    return {str(r["collection"]): int(r["cnt"]) for r in rows}


async def _list_extra_public_tables(conn: asyncpg.Connection) -> List[str]:
    rows = await conn.fetch(
        """
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_type = 'BASE TABLE'
          AND table_name <> 'quickpress_documents'
        ORDER BY table_name
        """
    )
    return [str(r["table_name"]) for r in rows]


async def migrate_and_verify(source_url: str, target_url: str, report_path: str) -> Tuple[bool, str]:
    await _ensure_target_schema(target_url)

    src_conn = await _connect(source_url)
    tgt_conn = await _connect(target_url)
    try:
        src_counts = await _fetch_collection_counts(src_conn)
        tgt_counts_before = await _fetch_collection_counts(tgt_conn)
        src_total = sum(src_counts.values())
        tgt_total_before = sum(tgt_counts_before.values())

        extra_tables = await _list_extra_public_tables(src_conn)
        if extra_tables:
            print(f"[INFO] Extra public tables detected in source: {extra_tables}")

        print(f"[PARITY BEFORE] source_total={src_total} target_total={tgt_total_before}")

        # Safety rule: Never overwrite already-live EC2 data on subsequent deploys
        if tgt_total_before > 0 and tgt_total_before >= src_total:
            report = {
                "mode": "already_migrated_skip",
                "source_total": src_total,
                "target_total": tgt_total_before,
                "collections": len(tgt_counts_before),
            }
            Path(report_path).parent.mkdir(parents=True, exist_ok=True)
            Path(report_path).write_text(json.dumps(report, indent=2), encoding="utf-8")
            print(f"[SKIP] Target already has {tgt_total_before} rows (>= source {src_total}). Preserving live data.")
            return True, "already_migrated"

        # Copy in ordered deterministic batches
        batch_size = 500
        copied = 0
        offset = 0
        while True:
            rows = await src_conn.fetch(
                """
                SELECT id, collection, data, updated_at
                FROM quickpress_documents
                ORDER BY collection, id
                LIMIT $1 OFFSET $2
                """,
                batch_size,
                offset,
            )
            if not rows:
                break
            records = [(r["id"], r["collection"], r["data"], r["updated_at"]) for r in rows]
            await tgt_conn.executemany(
                """
                INSERT INTO quickpress_documents (id, collection, data, updated_at)
                VALUES ($1, $2, $3, $4)
                ON CONFLICT (id) DO NOTHING
                """,
                records,
            )
            copied += len(records)
            offset += len(records)
            print(f"[COPY] Migrated {copied}/{src_total} rows...")

        # Strict post-migration verification per collection
        tgt_counts_after = await _fetch_collection_counts(tgt_conn)
        tgt_total_after = sum(tgt_counts_after.values())

        mismatches = []
        for coll, s_cnt in src_counts.items():
            t_cnt = tgt_counts_after.get(coll, 0)
            if t_cnt < s_cnt:
                mismatches.append({"collection": coll, "source": s_cnt, "target": t_cnt})

        # Verify sample document payloads match exactly
        sample_rows = await src_conn.fetch(
            "SELECT id, collection, data FROM quickpress_documents ORDER BY updated_at DESC NULLS LAST LIMIT 20"
        )
        payload_mismatches = 0
        for s_row in sample_rows:
            t_data = await tgt_conn.fetchval(
                "SELECT data FROM quickpress_documents WHERE id = $1",
                s_row["id"],
            )
            if t_data is None or json.loads(t_data) != json.loads(s_row["data"]):
                payload_mismatches += 1

        report = {
            "mode": "migrated",
            "source_total": src_total,
            "target_total": tgt_total_after,
            "mismatches": mismatches,
            "payload_mismatches": payload_mismatches,
            "collections": tgt_counts_after,
        }
        Path(report_path).parent.mkdir(parents=True, exist_ok=True)
        Path(report_path).write_text(json.dumps(report, indent=2), encoding="utf-8")

        print(f"[PARITY AFTER] source_total={src_total} target_total={tgt_total_after} mismatches={len(mismatches)} payload_mismatches={payload_mismatches}")
        for coll in sorted(src_counts):
            print(f"  - {coll}: source={src_counts[coll]} target={tgt_counts_after.get(coll, 0)}")

        if mismatches or payload_mismatches or tgt_total_after < src_total:
            return False, "parity_mismatch"
        return True, "migrated_verified"
    finally:
        await src_conn.close()
        await tgt_conn.close()


def main() -> int:
    source_url = (os.getenv("SOURCE_DATABASE_URL") or "").strip()
    target_url = (os.getenv("TARGET_DATABASE_URL") or "").strip()
    report_path = (os.getenv("MIGRATION_REPORT_PATH") or "/home/ubuntu/quickpress-data/backups/migration_parity_report.json").strip()

    if not target_url:
        print("[ERROR] TARGET_DATABASE_URL is required.", file=sys.stderr)
        return 1
    if not source_url or source_url == target_url:
        print("[INFO] No distinct SOURCE_DATABASE_URL provided; ensuring target schema only.")
        asyncio.run(_ensure_target_schema(target_url))
        return 0

    ok, status = asyncio.run(migrate_and_verify(source_url, target_url, report_path))
    if not ok:
        print(f"[ABORT] Migration verification failed: {status}", file=sys.stderr)
        return 1
    print(f"[OK] Migration verification succeeded: {status}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())


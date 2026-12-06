"""End-to-End Tests for EC2 Docker PostgreSQL Migration, Security & Durability."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.core.db_security_guard import validate_database_security_posture
from app.db.supabase_client import SupabaseDatabase


def _load_migration_module():
    script_path = Path(__file__).resolve().parents[2] / "scripts" / "migrate_supabase_to_ec2_postgres.py"
    spec = importlib.util.spec_from_file_location("migrate_supabase_to_ec2_postgres", script_path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_docker_postgres_ssl_helper_and_security_guard():
    mod = _load_migration_module()
    docker_url = "postgresql://quickpress_app:StrongTestSecret2026AbCdEf@quickpress-postgres:5432/quickpress?sslmode=disable"
    supabase_url = "postgresql://postgres.proj:StrongTestSecret2026AbCdEf@aws-1-ap-south-1.pooler.supabase.com:6543/postgres"

    assert mod._ssl_arg(docker_url) is None
    assert mod._ssl_arg(supabase_url) == "require"

    ok_docker, v_docker = validate_database_security_posture(docker_url, "production")
    assert ok_docker is True, f"Unexpected violations: {v_docker}"

    ok_weak, v_weak = validate_database_security_posture(
        "postgresql://quickpress_app:password123@quickpress-postgres:5432/quickpress?sslmode=disable",
        "production",
    )
    assert ok_weak is False
    assert any("Weak" in v for v in v_weak)


@pytest.mark.asyncio
async def test_supabase_client_pool_skips_ssl_for_internal_docker():
    db = SupabaseDatabase("postgresql://quickpress_app:StrongPass999Abc@quickpress-postgres:5432/quickpress?sslmode=disable")
    fake_pool = MagicMock()
    fake_pool._closed = False

    with patch("app.db.supabase_client.asyncpg.create_pool", new=AsyncMock(return_value=fake_pool)) as mock_create:
        pool = await db.get_pool()
        assert pool is fake_pool
        _, kwargs = mock_create.call_args
        assert kwargs["ssl"] is None


@pytest.mark.asyncio
async def test_migration_copies_and_verifies_row_parity(tmp_path: Path):
    mod = _load_migration_module()

    sample_docs = [
        {"id": "u1", "collection": "users", "data": json.dumps({"phone": "9999990001", "role": "customer"}), "updated_at": None},
        {"id": "o1", "collection": "orders", "data": json.dumps({"code": "QP-1001", "total": 149.0}), "updated_at": None},
        {"id": "p1", "collection": "partners", "data": json.dumps({"shopName": "CleanHub"}), "updated_at": None},
    ]

    class FakeConn:
        def __init__(self, rows: list[dict]):
            self.rows = list(rows)
            self.closed = False

        async def fetchval(self, query: str, *args):
            if "to_regclass" in query:
                return True
            if "SELECT data FROM quickpress_documents WHERE id = $1" in query:
                for r in self.rows:
                    if r["id"] == args[0]:
                        return r["data"]
            return None

        async def fetch(self, query: str, *args):
            if "GROUP BY collection" in query:
                counts: dict[str, int] = {}
                for r in self.rows:
                    counts[r["collection"]] = counts.get(r["collection"], 0) + 1
                return [{"collection": k, "cnt": v} for k, v in sorted(counts.items())]
            if "information_schema.tables" in query:
                return []
            if "OFFSET" in query:
                limit, offset = int(args[0]), int(args[1])
                return self.rows[offset : offset + limit]
            if "LIMIT 20" in query:
                return self.rows[:20]
            return []

        async def executemany(self, _query: str, records):
            existing = {r["id"] for r in self.rows}
            for rec in records:
                if rec[0] not in existing:
                    self.rows.append({"id": rec[0], "collection": rec[1], "data": rec[2], "updated_at": rec[3]})
                    existing.add(rec[0])

        async def close(self):
            self.closed = True

    src = FakeConn(sample_docs)
    tgt = FakeConn([])
    report_file = tmp_path / "report.json"

    async def fake_connect(url: str):
        return src if "supabase" in url else tgt

    with patch.object(mod, "_ensure_target_schema", new=AsyncMock()), patch.object(mod, "_connect", side_effect=fake_connect):
        ok, status = await mod.migrate_and_verify("postgresql://s@supabase.co/db", "postgresql://t@quickpress-postgres/db", str(report_file))

    assert ok is True
    assert status == "migrated_verified"
    assert len(tgt.rows) == len(sample_docs)
    report = json.loads(report_file.read_text(encoding="utf-8"))
    assert report["source_total"] == 3
    assert report["target_total"] == 3
    assert report["mismatches"] == []
    assert report["payload_mismatches"] == 0
    assert src.closed and tgt.closed


@pytest.mark.asyncio
async def test_migration_skips_overwrite_when_target_already_has_data(tmp_path: Path):
    mod = _load_migration_module()

    class StubConn:
        def __init__(self, count_rows: int):
            self.count_rows = count_rows
            self.executemany_called = False

        async def fetchval(self, query: str, *args):
            if "to_regclass" in query:
                return True
            return None

        async def fetch(self, query: str, *args):
            if "GROUP BY collection" in query:
                return [{"collection": "orders", "cnt": self.count_rows}]
            return []

        async def executemany(self, *args, **kwargs):
            self.executemany_called = True

        async def close(self):
            pass

    src = StubConn(5)
    tgt = StubConn(12)  # target already ahead after live traffic on EC2
    report_file = tmp_path / "skip_report.json"

    async def fake_connect(url: str):
        return src if "supabase" in url else tgt

    with patch.object(mod, "_ensure_target_schema", new=AsyncMock()), patch.object(mod, "_connect", side_effect=fake_connect):
        ok, status = await mod.migrate_and_verify("postgresql://s@supabase.co/db", "postgresql://t@quickpress-postgres/db", str(report_file))

    assert ok is True
    assert status == "already_migrated"
    assert tgt.executemany_called is False


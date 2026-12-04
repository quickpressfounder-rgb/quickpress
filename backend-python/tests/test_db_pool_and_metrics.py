"""Tests for Phase 10: Database Connection Pool Tuning and Query APM Telemetry."""

import pytest
from app.db.client import database
from app.main import fastapi_app
from httpx import ASGITransport, AsyncClient


@pytest.mark.asyncio
async def test_database_pool_metrics():
    """Verify database exposes pool utilization and query metrics."""
    metrics = database.get_pool_metrics()
    assert "engine" in metrics
    assert "min_pool_size" in metrics
    assert "max_pool_size" in metrics
    assert "active_connections" in metrics
    assert "idle_connections" in metrics
    assert "total_queries" in metrics
    assert "slow_queries" in metrics
    assert "avg_query_time_ms" in metrics


@pytest.mark.asyncio
async def test_health_db_metrics_endpoint():
    """Verify /api/health/db-metrics endpoint returns 200 with pool stats."""
    transport = ASGITransport(app=fastapi_app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.get("/api/health/db-metrics")
        assert res.status_code == 200
        data = res.json()
        assert "engine" in data
        assert "max_pool_size" in data
        assert data["max_pool_size"] >= 1


def test_supabase_compile_filter_pushes_down_regex():
    """Verify $regex and $options compile cleanly into PostgreSQL POSIX regex SQL predicates."""
    from app.db.supabase_client import _compile_filter

    where_ci, params_ci = _compile_filter("users", {"email": {"$regex": "^Admin@QuickPress\\.in$", "$options": "i"}})
    assert where_ci is not None
    assert "~*" in where_ci
    assert params_ci == ["users", "^Admin@QuickPress\\.in$"]

    where_cs, params_cs = _compile_filter("users", {"phone": {"$regex": "9876543210$"}})
    assert where_cs is not None
    assert " ~ " in where_cs
    assert params_cs == ["users", "9876543210$"]


@pytest.mark.asyncio
async def test_db_aggregations_and_omni_stats_accuracy():
    """Verify SQL-pushdown compatible count_group_by, sum_field, and omni stats calculation."""
    from app.db.omni_channel_repositories import omni_channel_repo
    from app.core.redis_cache import hybrid_cache

    hybrid_cache.clear_local()
    col_wa = "whatsapp_logs"
    col_sms = "sms_logs"
    await database.delete_many(col_wa, {})
    await database.delete_many(col_sms, {})
    await database.delete_many("wallets_test_sum", {})

    await database.insert(col_wa, {"_id": "wa-1", "status": "delivered"})
    await database.insert(col_wa, {"_id": "wa-2", "status": "read"})
    await database.insert(col_wa, {"_id": "wa-3", "status": "failed"})
    await database.insert(col_sms, {"_id": "sm-1", "status": "sent"})
    await database.insert(col_sms, {"_id": "sm-2", "status": "failed"})

    grouped = await database.count_group_by(col_wa, "status")
    assert grouped == {"delivered": 1, "read": 1, "failed": 1}

    await database.insert("wallets_test_sum", {"_id": "w1", "current_balance": 125.5})
    await database.insert("wallets_test_sum", {"_id": "w2", "current_balance": 74.5})
    assert await database.sum_field("wallets_test_sum", "current_balance") == pytest.approx(200.0)

    stats = await omni_channel_repo.get_omni_stats()
    assert stats["whatsapp"]["total"] == 3
    assert stats["whatsapp"]["delivered"] == 2
    assert stats["whatsapp"]["read"] == 1
    assert stats["whatsapp"]["failed"] == 1
    assert stats["sms"]["total"] == 2
    assert stats["sms"]["sent"] == 1
    assert stats["sms"]["failed"] == 1

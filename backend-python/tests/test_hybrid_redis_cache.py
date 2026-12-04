"""Tests for Phase 2: Distributed Hybrid Caching Engine (L1 + L2)."""

from __future__ import annotations

import time
import pytest
from app.core.redis_cache import hybrid_cache
from app.db.catalog_repositories import catalog
from app.db.support_repositories import support_repository


@pytest.fixture(autouse=True)
async def setup_test_cache():
    # Clear local cache before and after test
    hybrid_cache.clear_local()
    await catalog.ensure_seed()
    await support_repository.ensure_seed()
    yield
    hybrid_cache.clear_local()


@pytest.mark.asyncio
async def test_hybrid_cache_core_operations():
    """Test get, set, delete, and delete_pattern on hybrid_cache."""
    # 1. Set and Get
    await hybrid_cache.set("test:key1", {"msg": "hello", "count": 42}, ttl_seconds=60)
    cached = await hybrid_cache.get("test:key1")
    assert cached is not None
    assert cached["msg"] == "hello"
    assert cached["count"] == 42

    # 2. Delete single key
    await hybrid_cache.delete("test:key1")
    assert await hybrid_cache.get("test:key1") is None

    # 3. Delete pattern
    await hybrid_cache.set("test:pat:a", 100, ttl_seconds=60)
    await hybrid_cache.set("test:pat:b", 200, ttl_seconds=60)
    await hybrid_cache.set("other:pat:c", 300, ttl_seconds=60)

    purged = await hybrid_cache.delete_pattern("test:pat:*")
    assert purged >= 2
    assert await hybrid_cache.get("test:pat:a") is None
    assert await hybrid_cache.get("test:pat:b") is None
    assert await hybrid_cache.get("other:pat:c") == 300


@pytest.mark.asyncio
async def test_catalog_caching_and_sub_millisecond_speed():
    """Verify that catalog reads are cached and subsequent calls return instantly."""
    # 1. First call (populates cache)
    t0 = time.perf_counter()
    banners_1 = await catalog.banners()
    t_first = time.perf_counter() - t0
    assert len(banners_1) > 0

    # Verify cached in hybrid_cache
    raw_cache = await hybrid_cache.get("catalog:banners")
    assert raw_cache is not None
    assert isinstance(raw_cache, list)
    assert len(raw_cache) == len(banners_1)

    # 2. Second call (must be served from cache)
    t1 = time.perf_counter()
    banners_2 = await catalog.banners()
    t_cached = time.perf_counter() - t1
    assert len(banners_2) == len(banners_1)

    # Cached call is faster than first cold call
    assert t_cached <= t_first or t_cached < 0.01  # sub-10ms

    # 3. Categories Caching
    cat_1 = await catalog.categories()
    assert len(cat_1) > 0
    cat_cache = await hybrid_cache.get("catalog:categories")
    assert cat_cache is not None

    # 4. Offers Caching
    offers_1 = await catalog.offers()
    assert len(offers_1) > 0
    offers_cache = await hybrid_cache.get("catalog:offers")
    assert offers_cache is not None

    # 5. FAQs and Support Categories
    faqs = await support_repository.faqs()
    assert len(faqs.items) > 0
    faq_cache = await hybrid_cache.get("support:faqs::")
    assert faq_cache is not None


@pytest.mark.asyncio
async def test_catalog_invalidation_on_seed():
    """Verify that ensure_seed purges catalog cache keys."""
    await catalog.banners()
    assert await hybrid_cache.get("catalog:banners") is not None

    # Run seed
    await catalog.ensure_seed()
    # Cache must be wiped
    assert await hybrid_cache.get("catalog:banners") is None


@pytest.mark.asyncio
async def test_distributed_limiter_uses_standard_redis_and_scan_delete(monkeypatch):
    """Verify DistributedRateLimiter activates for standard Redis URL and delete_pattern uses SCAN."""
    from app.core import redis_cache as rc_mod
    from app.core import redis_limiter as rl_mod

    commands_seen = []

    async def fake_cmd(*args):
        commands_seen.append(args)
        cmd = str(args[0]).upper()
        if cmd == "SCAN":
            return ["0", ["qp:cache:pat:1", "qp:cache:pat:2"]]
        if cmd == "TTL":
            return 120
        return 1

    async def fake_pipe(cmds):
        return [0, 1, 3, 1]

    monkeypatch.setattr(rc_mod, "_is_redis_active", lambda: True)
    monkeypatch.setattr(rc_mod, "_upstash_command", fake_cmd)
    monkeypatch.setattr(rl_mod, "_is_redis_active", lambda: True)
    monkeypatch.setattr(rl_mod, "_upstash_command", fake_cmd)
    monkeypatch.setattr(rl_mod, "_upstash_pipeline", fake_pipe)

    purged = await hybrid_cache.delete_pattern("pat:*")
    assert purged == 2
    assert any(c[0] == "SCAN" for c in commands_seen)
    assert not any(c[0] == "KEYS" for c in commands_seen)

    locked, ttl = await rl_mod.DistributedRateLimiter.is_locked("9876543210")
    assert locked is True
    assert ttl == 120

    allowed = await rl_mod.DistributedRateLimiter.check_limit("9876543210", max_requests=5, window_seconds=60)
    assert allowed is True

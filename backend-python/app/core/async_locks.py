"""Loop-safe asyncio synchronization primitives.

Pytest creates a fresh event loop per async test while module/app singletons
(`InMemoryCollection`, `HybridCache`, `Smart2RideEngine`, wallet repositories,
etc.) live for the process lifetime. Storing a bare `asyncio.Lock()` on a
singleton raises `RuntimeError: <asyncio.locks.Lock> is bound to a different
event loop` across sequential tests.

`LoopScopedLock` binds each underlying `asyncio.Lock` via a `WeakKeyDictionary`
keyed by `asyncio.get_running_loop()`, automatically releasing closed loops.
"""

from __future__ import annotations

import asyncio
import weakref
from typing import Any, Dict


class LoopScopedLock:
    """Async lock delegating cleanly to one `asyncio.Lock` per event loop."""

    def __init__(self) -> None:
        self._locks: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Lock]" = (
            weakref.WeakKeyDictionary()
        )

    def _for_current_loop(self) -> asyncio.Lock:
        loop = asyncio.get_running_loop()
        lock = self._locks.get(loop)
        if lock is None:
            lock = asyncio.Lock()
            self._locks[loop] = lock
        return lock

    async def __aenter__(self) -> asyncio.Lock:
        lock = self._for_current_loop()
        await lock.acquire()
        return lock

    async def __aexit__(self, exc_type: Any, exc: Any, tb: Any) -> None:  # type: ignore[name-defined]
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return
        lock = self._locks.get(loop)
        if lock is not None and lock.locked():
            lock.release()

    def locked(self) -> bool:
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return False
        lock = self._locks.get(loop)
        return bool(lock and lock.locked())


class LoopScopedKeyedLocks:
    """Per-key async lock registry safe across multiple event loops."""

    def __init__(self) -> None:
        self._buckets: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, Dict[str, asyncio.Lock]]" = (
            weakref.WeakKeyDictionary()
        )

    def get(self, key: str) -> asyncio.Lock:
        loop = asyncio.get_running_loop()
        bucket = self._buckets.get(loop)
        if bucket is None:
            bucket = {}
            self._buckets[loop] = bucket
        k = str(key)
        lock = bucket.get(k)
        if lock is None:
            lock = asyncio.Lock()
            bucket[k] = lock
        return lock

    def setdefault(self, key: str, _default: Any = None) -> asyncio.Lock:  # type: ignore[name-defined]
        return self.get(key)

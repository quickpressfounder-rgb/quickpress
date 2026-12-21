"""Pagination Limit & Memory Exhaustion Guard for QuickPress Platform.

Ensures that no API caller can request arbitrary, unbounded limits that trigger
Out-Of-Memory (OOM) crashes on the server or flood DB query buffers.
"""

from __future__ import annotations

import logging
from urllib.parse import parse_qs, urlencode
from starlette.datastructures import QueryParams
from starlette.requests import Request
from starlette.types import ASGIApp, Receive, Scope, Send

logger = logging.getLogger("quickpress.security.pagination")

DEFAULT_PAGE_SIZE = 20
MAX_STANDARD_PAGE_SIZE = 100
MAX_FINANCIAL_PAGE_SIZE = 200

FINANCIAL_PATH_PREFIXES = (
    "/api/invoices",
    "/api/finance",
    "/api/ledger",
    "/api/wallet/transactions",
    "/api/reconciliation",
    "/api/admin/audit-logs",
)


def clamp_pagination(limit: int, max_allowed: int = MAX_STANDARD_PAGE_SIZE) -> int:
    """Safely clamp a requested page limit between 1 and max_allowed."""
    if limit < 1:
        return 1
    if limit > max_allowed:
        return max_allowed
    return limit


def _clamp_scope_query(scope: Scope, raw_query_str: str, path: str) -> bytes | None:
    is_financial = any(path.startswith(prefix) for prefix in FINANCIAL_PATH_PREFIXES)
    max_ceiling = MAX_FINANCIAL_PAGE_SIZE if is_financial else MAX_STANDARD_PAGE_SIZE
    parsed = parse_qs(raw_query_str, keep_blank_values=True)
    modified = False

    for key in ("limit", "page_size"):
        if key in parsed and parsed[key]:
            try:
                raw_val = int(parsed[key][0])
                clamped_val = clamp_pagination(raw_val, max_ceiling)
                if clamped_val != raw_val:
                    parsed[key] = [str(clamped_val)]
                    modified = True
            except ValueError:
                pass

    if not modified:
        return None
    flat_pairs = []
    for k, v_list in parsed.items():
        for v in v_list:
            flat_pairs.append((k, v))
    new_query_bytes = urlencode(flat_pairs).encode("utf-8")
    scope["query_string"] = new_query_bytes
    return new_query_bytes


class PaginationGuardMiddleware:
    """Zero-overhead pure ASGI middleware clamping pagination query parameters."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        raw_qs = scope.get("query_string", b"")
        if raw_qs and (b"limit=" in raw_qs or b"page_size=" in raw_qs):
            _clamp_scope_query(scope, raw_qs.decode("latin-1"), scope.get("path", ""))

        await self.app(scope, receive, send)

    async def dispatch(self, request: Request, call_next):
        query_params = request.query_params
        if "limit" in query_params or "page_size" in query_params:
            new_qs = _clamp_scope_query(request.scope, request.url.query, request.url.path)
            if new_qs is not None:
                request._query_params = QueryParams(new_qs)

        return await call_next(request)

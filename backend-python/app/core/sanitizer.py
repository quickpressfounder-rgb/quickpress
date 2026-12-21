"""Input Sanitization, SQLi, XSS & NoSQL Injection Protection for QuickPress API."""

from __future__ import annotations

import html
import re
from typing import Any, Dict, List
from starlette.datastructures import QueryParams
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.types import ASGIApp, Receive, Scope, Send

# Attack signatures
SQL_INJECTION_PATTERN = re.compile(
    r"(\b(UNION\s+SELECT|INSERT\s+INTO|DELETE\s+FROM|DROP\s+TABLE|ALTER\s+TABLE|EXEC(\s|\()|BENCHMARK\(|WAITFOR\s+DELAY)\b|'\s*OR\s*'1'\s*=\s*'1|;\s*--)",
    re.IGNORECASE,
)

XSS_PATTERN = re.compile(
    r"(<script\b|javascript\s*:|\bonerror\s*=|\bonload\s*=|<iframe\b|<svg\b[^>]*\bon\w+\s*=)",
    re.IGNORECASE,
)

PATH_TRAVERSAL_PATTERN = re.compile(
    r"(\.\./|\.\.\\|/etc/passwd|/windows/win\.ini)",
    re.IGNORECASE,
)

SENSITIVE_FILE_PATTERN = re.compile(
    r"(\.env|\.git|\.aws|\.ssh|\.sql|\.dump|\.bak|web\.config|id_rsa|server\.key)",
    re.IGNORECASE,
)

NOSQL_OPERATORS = ("$where", "$gt", "$gte", "$lt", "$lte", "$ne", "$in", "$nin", "$regex", "$or")


def sanitize_input(value: Any) -> Any:
    """Recursively strip MongoDB injection operators and escape dangerous HTML scripts."""
    if isinstance(value, str):
        # Escape potential script tags and strip leading $ operators
        cleaned = html.escape(value.strip())
        if cleaned.startswith("$"):
            cleaned = cleaned.lstrip("$")
        return cleaned
    elif isinstance(value, dict):
        # Disallow keys starting with $ (e.g. $gt, $ne, $where)
        safe_dict = {}
        for k, v in value.items():
            safe_key = str(k).lstrip("$")
            safe_dict[safe_key] = sanitize_input(v)
        return safe_dict
    elif isinstance(value, list):
        return [sanitize_input(item) for item in value]
    return value


def is_malicious_payload(text: str) -> bool:
    """Detects SQL Injection, XSS, Path Traversal, or Sensitive File Access signatures."""
    if not text:
        return False
    if SQL_INJECTION_PATTERN.search(text):
        return True
    if XSS_PATTERN.search(text):
        return True
    if PATH_TRAVERSAL_PATTERN.search(text):
        return True
    if SENSITIVE_FILE_PATTERN.search(text):
        return True
    return False


def _inspect_scope_or_request(path: str, raw_qs: bytes | None, query_params: Any = None) -> JSONResponse | None:
    if path in ("/", "/health", "/api/health") or path.startswith("/health") or path.startswith("/api/health"):
        return None

    if is_malicious_payload(path):
        return JSONResponse(
            status_code=400,
            content={"detail": "Security violation: Malicious payload pattern detected in request path."},
        )

    if query_params is None:
        if not raw_qs:
            return None
        query_params = QueryParams(raw_qs)

    for key, val in query_params.items():
        val_str = str(val)
        if key.startswith("$") or any(op in val_str for op in NOSQL_OPERATORS):
            return JSONResponse(
                status_code=400,
                content={"detail": "Security violation: Invalid NoSQL query operator detected."},
            )
        if is_malicious_payload(key) or is_malicious_payload(val_str):
            return JSONResponse(
                status_code=400,
                content={"detail": "Security violation: Potential SQL Injection or XSS vector blocked."},
            )
    return None


class InputSanitizerMiddleware:
    """Zero-overhead pure ASGI middleware preventing SQLi, XSS, and NoSQL injection."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        rejection = _inspect_scope_or_request(scope.get("path", ""), scope.get("query_string", b""))
        if rejection is not None:
            await rejection(scope, receive, send)
            return

        await self.app(scope, receive, send)

    async def dispatch(self, request: Request, call_next) -> Response:
        rejection = _inspect_scope_or_request(request.url.path, None, request.query_params)
        if rejection is not None:
            return rejection
        return await call_next(request)


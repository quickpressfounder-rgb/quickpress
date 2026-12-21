"""Request Size Limiter Middleware for QuickPress Platform.

Protects FastAPI against Payload Bomb / Denial of Service attacks:
- Standard JSON API payloads: Max 2 MB (2,097,152 bytes)
- Media / File Uploads (/api/uploads, damage photos): Max 10 MB (10,485,760 bytes)
"""

from __future__ import annotations

import logging
from typing import Optional
from starlette.datastructures import Headers
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.status import HTTP_413_REQUEST_ENTITY_TOO_LARGE
from starlette.types import ASGIApp, Receive, Scope, Send

logger = logging.getLogger("quickpress.security.size_limiter")

MAX_JSON_PAYLOAD_BYTES = 2 * 1024 * 1024       # 2 MB
MAX_UPLOAD_PAYLOAD_BYTES = 10 * 1024 * 1024    # 10 MB

UPLOAD_PATH_PREFIXES = (
    "/api/uploads",
    "/api/partner/damage-photos",
    "/api/rider/profile-photo",
    "/api/photos",
)


def _check_payload_limit(method: str, path: str, content_length_header: Optional[str], client_host: str) -> Optional[JSONResponse]:
    if method not in ("POST", "PUT", "PATCH") or not content_length_header:
        return None
    is_upload = any(path.startswith(prefix) for prefix in UPLOAD_PATH_PREFIXES)
    max_allowed = MAX_UPLOAD_PAYLOAD_BYTES if is_upload else MAX_JSON_PAYLOAD_BYTES
    try:
        content_length = int(content_length_header)
        if content_length > max_allowed:
            logger.warning(
                "Payload size %d bytes exceeded limit %d bytes on %s %s from %s",
                content_length,
                max_allowed,
                method,
                path,
                client_host,
            )
            limit_mb = max_allowed // (1024 * 1024)
            return JSONResponse(
                status_code=HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                content={
                    "detail": f"Payload too large. Maximum allowed size is {limit_mb}MB.",
                    "maxAllowedBytes": max_allowed,
                    "receivedBytes": content_length,
                },
            )
    except ValueError:
        pass
    return None


class RequestSizeLimitMiddleware:
    """Enforces strict payload body size limits using zero-overhead pure ASGI."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        method = scope.get("method", "GET")
        if method in ("POST", "PUT", "PATCH"):
            headers = Headers(scope=scope)
            client = scope.get("client")
            rejection = _check_payload_limit(
                method,
                scope.get("path", ""),
                headers.get("content-length"),
                client[0] if client else "unknown",
            )
            if rejection is not None:
                await rejection(scope, receive, send)
                return

        await self.app(scope, receive, send)

    async def dispatch(self, request: Request, call_next):
        rejection = _check_payload_limit(
            request.method,
            request.url.path,
            request.headers.get("content-length"),
            request.client.host if request.client else "unknown",
        )
        if rejection is not None:
            return rejection
        return await call_next(request)

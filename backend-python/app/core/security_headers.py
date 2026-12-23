"""Security Headers Middleware for QuickPress API.

Implements Defense-in-Depth HTTP security headers:
- Anti-Clickjacking: X-Frame-Options: DENY
- Anti-MIME Sniffing: X-Content-Type-Options: nosniff
- Cross-Site Scripting Filter: X-XSS-Protection: 1; mode=block
- Strict Transport Security: Strict-Transport-Security: max-age=31536000; includeSubDomains; preload
- Referrer Leak Protection: Referrer-Policy: strict-origin-when-cross-origin
- Feature Policy: Permissions-Policy: camera=(), microphone=(), geolocation=(self)
"""

from __future__ import annotations

from starlette.datastructures import Headers, MutableHeaders
from starlette.requests import Request
from starlette.responses import RedirectResponse, Response
from starlette.types import ASGIApp, Message, Receive, Scope, Send

_SENSITIVE_PREFIXES = (
    "/api/auth",
    "/api/profile",
    "/api/wallet",
    "/api/payments",
    "/api/admin",
    "/api/finance-engine",
    "/api/finance",
    "/api/orders",
    "/api/invoices",
)


def _apply_security_headers(headers: MutableHeaders, path: str, proto: str, is_prod: bool) -> None:
    headers["X-Frame-Options"] = "DENY"
    headers["X-Content-Type-Options"] = "nosniff"
    headers["X-XSS-Protection"] = "1; mode=block"
    headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(self)"
    headers["Cross-Origin-Opener-Policy"] = "same-origin"
    headers["Cross-Origin-Resource-Policy"] = "cross-origin"
    headers["X-Permitted-Cross-Domain-Policies"] = "none"

    is_swagger_route = path.startswith("/docs") or path.startswith("/redoc") or path.startswith("/openapi")
    if not is_swagger_route or is_prod:
        headers["Content-Security-Policy"] = "default-src 'self'; frame-ancestors 'none'; object-src 'none'"

    if any(path.startswith(prefix) for prefix in _SENSITIVE_PREFIXES):
        headers["Cache-Control"] = "no-store, no-cache, must-revalidate, private"
        headers["Pragma"] = "no-cache"

    if proto == "https" or is_prod:
        headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains; preload"


class SecurityHeadersMiddleware:
    """Zero-overhead pure ASGI defense-in-depth security headers middleware."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope.get("path", "")
        headers = Headers(scope=scope)
        proto = headers.get("x-forwarded-proto", scope.get("scheme", "http")).lower()
        host = headers.get("host", "").lower()
        ua = headers.get("user-agent", "").lower()

        is_healthcheck = (
            path in ("/", "/health", "/api/health", "/favicon.ico")
            or path.startswith("/health")
            or path.startswith("/api/health")
            or "railway" in ua
            or "health" in ua
            or "probe" in ua
        )

        from app.config import get_settings
        settings = get_settings()
        is_prod = (settings.app_env or "development").strip().lower() == "production"
        client_host = ((scope.get("client") or ("",))[0] or "").lower()
        is_local = (
            "localhost" in host
            or "127.0.0.1" in host
            or host.startswith("testclient")
            or client_host == "testclient"
        )

        if not is_healthcheck and is_prod and not is_local and proto == "http":
            qs = scope.get("query_string", b"")
            suffix = f"?{qs.decode('latin-1')}" if qs else ""
            https_url = f"https://{host}{path}{suffix}"
            redirect_res = RedirectResponse(url=https_url, status_code=301)
            redirect_res.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains; preload"
            await redirect_res(scope, receive, send)
            return

        async def send_with_sec_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                _apply_security_headers(MutableHeaders(scope=message), path, proto, is_prod)
            await send(message)

        await self.app(scope, receive, send_with_sec_headers)

    async def dispatch(self, request: Request, call_next) -> Response:
        path = request.url.path
        proto = request.headers.get("x-forwarded-proto", request.url.scheme).lower()
        host = request.headers.get("host", "").lower()
        ua = request.headers.get("user-agent", "").lower()

        is_healthcheck = (
            path in ("/", "/health", "/api/health", "/favicon.ico")
            or path.startswith("/health")
            or path.startswith("/api/health")
            or "railway" in ua
            or "health" in ua
            or "probe" in ua
        )

        from app.config import get_settings
        settings = get_settings()
        is_prod = (settings.app_env or "development").strip().lower() == "production"
        client_host = (request.client.host if request.client else "").lower()
        is_local = (
            "localhost" in host
            or "127.0.0.1" in host
            or host.startswith("testclient")
            or client_host == "testclient"
        )

        if not is_healthcheck and is_prod and not is_local and proto == "http":
            https_url = str(request.url).replace("http://", "https://", 1)
            redirect_res = RedirectResponse(url=https_url, status_code=301)
            redirect_res.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains; preload"
            return redirect_res

        response: Response = await call_next(request)
        _apply_security_headers(response.headers, path, proto, is_prod)
        return response


"""In-Memory Sliding Window Rate Limiting and Anti-Brute Force Engine for QuickPress API."""

from __future__ import annotations

import ipaddress
import os
import time
from collections import defaultdict
from typing import Dict, List, Optional, Tuple
from fastapi import HTTPException, Request, status
from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

_TRUSTED_PROXY_NETS = (
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    # Cloudflare proxy ranges
    ipaddress.ip_network("173.245.48.0/20"),
    ipaddress.ip_network("103.21.244.0/22"),
    ipaddress.ip_network("103.22.200.0/22"),
    ipaddress.ip_network("103.31.4.0/22"),
    ipaddress.ip_network("141.101.64.0/18"),
    ipaddress.ip_network("108.162.192.0/18"),
    ipaddress.ip_network("190.93.240.0/20"),
    ipaddress.ip_network("188.114.96.0/20"),
    ipaddress.ip_network("197.234.240.0/22"),
    ipaddress.ip_network("198.41.128.0/17"),
    ipaddress.ip_network("162.158.0.0/15"),
    ipaddress.ip_network("104.16.0.0/13"),
    ipaddress.ip_network("104.24.0.0/14"),
    ipaddress.ip_network("172.64.0.0/13"),
    ipaddress.ip_network("131.0.72.0/22"),
)


def is_trusted_proxy_peer(peer_host: str) -> bool:
    """Return True if the immediate TCP peer is a local reverse proxy / Cloudflare CIDR."""
    clean = str(peer_host or "").strip()
    if not clean:
        return False
    if clean.lower() in ("localhost", "127.0.0.1", "::1"):
        return True
    try:
        addr = ipaddress.ip_address(clean)
        return any(addr in net for net in _TRUSTED_PROXY_NETS)
    except ValueError:
        return False


def _clean_ip_candidate(raw_val: str) -> str:
    cand = str(raw_val or "").strip()
    if not cand:
        return ""
    if "," in cand:
        cand = cand.split(",")[0].strip()
    try:
        ipaddress.ip_address(cand)
        return cand
    except ValueError:
        return ""


def resolve_trusted_client_ip(headers: Headers | Dict[str, str], direct_peer: str = "unknown") -> str:
    """Resolve client IP while ignoring spoofed forwarding headers from untrusted peers."""
    peer = str(direct_peer or "unknown").strip() or "unknown"
    if not is_trusted_proxy_peer(peer):
        return peer

    for hdr_name in ("cf-connecting-ip", "x-real-ip", "x-forwarded-for"):
        raw = headers.get(hdr_name) if hasattr(headers, "get") else None
        cand = _clean_ip_candidate(str(raw or ""))
        if not cand:
            continue
        # Reject header spoofing claiming loopback when coming through proxy headers
        if cand in ("127.0.0.1", "::1"):
            continue
        return cand
    return peer


class SlidingWindowRateLimiter:
    def __init__(self):
        # key -> list of timestamps
        self._requests: Dict[str, List[float]] = defaultdict(list)
        # phone / ip -> lockout expiry timestamp
        self._lockouts: Dict[str, float] = {}
        # phone -> failed verification attempt timestamps
        self._failed_attempts: Dict[str, List[float]] = defaultdict(list)
        self._last_cleanup: float = time.time()

    def is_locked(self, key: str) -> Tuple[bool, int]:
        """Return True and remaining seconds if key is locked out."""
        now = time.time()
        expiry = self._lockouts.get(key, 0)
        if expiry > now:
            return True, int(expiry - now)
        elif key in self._lockouts:
            del self._lockouts[key]
        return False, 0

    def check_limit(self, key: str, max_requests: int, window_seconds: int) -> bool:
        """Return True if under limit, False if rate limit exceeded."""
        allowed, _, _ = self.check_limit_with_info(key, max_requests, window_seconds)
        return allowed

    def check_limit_with_info(self, key: str, max_requests: int, window_seconds: int) -> Tuple[bool, int, int]:
        """Atomic sliding window check. Returns (is_allowed, remaining_requests, reset_seconds)."""
        now = time.time()
        cutoff = now - window_seconds
        timestamps = [ts for ts in self._requests[key] if ts > cutoff]

        # Housekeeping: prune old keys every 120 seconds
        if now - self._last_cleanup > 120.0:
            self._cleanup_stale(now)

        if len(timestamps) >= max_requests:
            self._requests[key] = timestamps
            oldest = timestamps[0]
            reset_sec = max(1, int(oldest + window_seconds - now))
            return False, 0, reset_sec

        timestamps.append(now)
        self._requests[key] = timestamps
        remaining = max(0, max_requests - len(timestamps))
        reset_sec = max(1, int(cutoff + window_seconds - now)) if timestamps else window_seconds
        return True, remaining, reset_sec

    def _cleanup_stale(self, now: float) -> None:
        self._last_cleanup = now
        stale_cutoff = now - 300.0
        stale_keys = [k for k, v in self._requests.items() if not v or v[-1] < stale_cutoff]
        for k in stale_keys:
            del self._requests[k]
        stale_lockouts = [k for k, exp in self._lockouts.items() if exp <= now]
        for k in stale_lockouts:
            del self._lockouts[k]

    def record_failed_attempt(self, key: str, max_failures: int = 5, lock_duration: int = 900) -> Tuple[int, Optional[int]]:
        """Record a failed auth attempt. Returns (current_failures, lock_seconds_if_locked)."""
        now = time.time()
        cutoff = now - 600  # 10 min window
        attempts = [ts for ts in self._failed_attempts[key] if ts > cutoff]
        attempts.append(now)
        self._failed_attempts[key] = attempts
        if len(attempts) >= max_failures:
            self._lockouts[key] = now + lock_duration
            self._failed_attempts[key] = []
            return len(attempts), lock_duration
        return len(attempts), None

    def reset_failed_attempts(self, key: str) -> None:
        if key in self._failed_attempts:
            del self._failed_attempts[key]
        if key in self._lockouts:
            del self._lockouts[key]

    def clear_key(self, key: str) -> None:
        if key in self._requests:
            del self._requests[key]


rate_limiter = SlidingWindowRateLimiter()


class GlobalRateLimiterMiddleware:
    """Zero-overhead Pure ASGI Sliding-Window Rate Limiter & Anti-Abuse Shield.

    Protects both server CPU and PostgreSQL from excessive polling and brute force
    attacks while allowing high-throughput legitimate user traffic.
    """

    # Quotas: (max_requests, window_seconds)
    SUDO_ADMIN_LIMIT = (40, 60)   # 40 requests / minute (Sudo re-auth & sensitive security)
    OTP_SEND_LIMIT = (12, 600)    # 12 OTP dispatches / 10 minutes per IP across ALL apps
    AUTH_LIMIT = (30, 60)         # 30 login/verify requests / minute per IP
    PAYMENT_LIMIT = (90, 60)      # 90 requests / minute (Payment init, verification, wallet debit)
    POLLING_LIMIT = (300, 60)     # 300 requests / minute (Rider/Partner live heartbeat)
    MUTATION_LIMIT = (150, 60)    # 150 requests / minute (General mutating APIs)
    GLOBAL_LIMIT = (600, 60)      # 600 requests / minute (General read APIs)

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    def _evaluate(
        self,
        method: str,
        path: str,
        headers: Headers,
        client_host: str,
    ) -> Tuple[Optional[JSONResponse], Optional[Tuple[int, int, int]]]:
        if method == "OPTIONS":
            return None, None

        if (
            path == "/"
            or path == "/health"
            or path.startswith("/health")
            or path.startswith("/api/health")
            or path.startswith("/docs")
            or path.startswith("/openapi.json")
            or path.startswith("/redoc")
            or path.startswith("/favicon")
        ):
            return None, None

        if (
            (
                path.startswith("/api/partner")
                or path.startswith("/api/rider")
                or path.startswith("/api/customer")
                or path.startswith("/api/wallet")
                or path.startswith("/api/orders")
                or path.startswith("/api/notifications")
                or path.startswith("/api/live_locations")
                or path.startswith("/api/admin")
            )
            and not path.endswith("/send-otp")
        ):
            if not (path.startswith("/api/admin/security/sudo-confirm") or "/sudo" in path):
                return None, None

        peer_host = str(client_host or "unknown").strip() or "unknown"
        has_proxy_hdrs = bool(
            headers.get("cf-connecting-ip") or headers.get("x-real-ip") or headers.get("x-forwarded-for")
        )
        # Exempt only genuine in-process ASGI test clients or direct local requests without proxy headers
        if peer_host.lower() in ("testclient", "testserver") and not has_proxy_hdrs:
            return None, None
        if peer_host.lower() in ("localhost", "127.0.0.1", "::1") and not has_proxy_hdrs and not os.getenv("APP_ENV", "").lower().startswith("prod"):
            return None, None

        client_ip = resolve_trusted_client_ip(headers, peer_host)

        if client_ip == "unknown":
            dev_id = headers.get("x-device-id") or headers.get("x-request-id")
            if dev_id:
                client_ip = f"dev:{dev_id[:32]}"

        if (
            method == "GET"
            or path in (
                "/api/auth/me",
                "/api/auth/refresh",
                "/api/auth/session",
                "/api/auth/logout",
                "/api/admin/auth/me",
                "/api/admin/auth/refresh",
                "/api/admin/auth/logout",
            )
            or path.endswith("/me")
            or path.endswith("/refresh")
            or path.endswith("/logout")
        ):
            tier_name = "api"
            max_req, win_sec = self.GLOBAL_LIMIT
        elif path.startswith("/api/admin/security/sudo-confirm") or "/sudo" in path:
            tier_name = "sudo"
            max_req, win_sec = self.SUDO_ADMIN_LIMIT
        elif path.endswith("/send-otp"):
            tier_name = "otp_send"
            max_req, win_sec = self.OTP_SEND_LIMIT
        elif path.startswith("/api/auth") or path.startswith("/api/admin/auth"):
            tier_name = "auth"
            max_req, win_sec = self.AUTH_LIMIT
        elif (
            path.startswith("/api/payments")
            or path.startswith("/api/razorpay")
            or path.startswith("/api/checkout")
        ):
            tier_name = "payment"
            max_req, win_sec = self.PAYMENT_LIMIT
        elif (
            path.startswith("/api/rider/offers")
            or path.startswith("/api/partner/orders")
            or path.startswith("/api/notifications")
            or path.startswith("/api/live_locations")
        ):
            tier_name = "poll"
            max_req, win_sec = self.POLLING_LIMIT
        elif method in ("POST", "PUT", "PATCH", "DELETE"):
            tier_name = "mut"
            max_req, win_sec = self.MUTATION_LIMIT
        else:
            tier_name = "api"
            max_req, win_sec = self.GLOBAL_LIMIT

        auth_hdr = headers.get("authorization")
        rate_key = f"{tier_name}:{client_ip}"
        if tier_name not in ("otp_send", "auth", "sudo") and auth_hdr and auth_hdr.startswith("Bearer ") and len(auth_hdr) > 15:
            try:
                from app.core.security import decode_token

                claims = decode_token(auth_hdr[7:].strip(), expected_type="access")
                sub = str(claims.get("sub") or "").strip()
                if sub:
                    rate_key = f"{tier_name}:u_{sub}:{client_ip}"
            except Exception:
                pass

        allowed, remaining, reset_sec = rate_limiter.check_limit_with_info(rate_key, max_req, win_sec)
        if not allowed:
            return (
                JSONResponse(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    content={
                        "detail": "Too many requests. Please slow down and try again.",
                        "retry_after": reset_sec,
                        "tier": tier_name,
                    },
                    headers={
                        "Retry-After": str(reset_sec),
                        "X-RateLimit-Limit": str(max_req),
                        "X-RateLimit-Remaining": "0",
                        "X-RateLimit-Reset": str(reset_sec),
                    },
                ),
                None,
            )
        return None, (max_req, remaining, reset_sec)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        client = scope.get("client")
        rejection, rl_info = self._evaluate(
            scope.get("method", "GET"),
            scope.get("path", ""),
            Headers(scope=scope),
            client[0] if client else "unknown",
        )
        if rejection is not None:
            await rejection(scope, receive, send)
            return

        if rl_info is None:
            await self.app(scope, receive, send)
            return

        max_req, remaining, reset_sec = rl_info

        async def send_with_rl_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                hdrs = MutableHeaders(scope=message)
                hdrs["X-RateLimit-Limit"] = str(max_req)
                hdrs["X-RateLimit-Remaining"] = str(remaining)
                hdrs["X-RateLimit-Reset"] = str(reset_sec)
            await send(message)

        await self.app(scope, receive, send_with_rl_headers)

    async def dispatch(self, request: Request, call_next):
        rejection, rl_info = self._evaluate(
            request.method,
            request.url.path,
            request.headers,
            request.client.host if request.client else "unknown",
        )
        if rejection is not None:
            return rejection
        response = await call_next(request)
        if rl_info is not None:
            max_req, remaining, reset_sec = rl_info
            response.headers["X-RateLimit-Limit"] = str(max_req)
            response.headers["X-RateLimit-Remaining"] = str(remaining)
            response.headers["X-RateLimit-Reset"] = str(reset_sec)
        return response

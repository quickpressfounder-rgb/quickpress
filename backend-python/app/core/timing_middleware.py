"""High-precision Server-Timing and Latency APM Middleware for QuickPress.

Injects:
- Server-Timing: total;dur=4.20
- X-Response-Time: 4.20ms

Allows frontend developers, Chrome DevTools, and performance monitoring probes
to track exact microsecond and millisecond backend execution times.
"""

from __future__ import annotations

import time
from starlette.datastructures import MutableHeaders
from starlette.requests import Request
from starlette.responses import Response
from starlette.types import ASGIApp, Message, Receive, Scope, Send


class ServerTimingMiddleware:
    """Zero-overhead pure ASGI middleware injecting Server-Timing & X-Response-Time."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        start_time = time.perf_counter()

        async def send_with_timing(message: Message) -> None:
            if message["type"] == "http.response.start":
                duration_ms = (time.perf_counter() - start_time) * 1000.0
                headers = MutableHeaders(scope=message)
                headers["Server-Timing"] = f"total;dur={duration_ms:.2f}"
                headers["X-Response-Time"] = f"{duration_ms:.2f}ms"
            await send(message)

        await self.app(scope, receive, send_with_timing)

    async def dispatch(self, request: Request, call_next) -> Response:
        start_time = time.perf_counter()
        response = await call_next(request)
        duration_ms = (time.perf_counter() - start_time) * 1000.0
        response.headers["Server-Timing"] = f"total;dur={duration_ms:.2f}"
        response.headers["X-Response-Time"] = f"{duration_ms:.2f}ms"
        return response

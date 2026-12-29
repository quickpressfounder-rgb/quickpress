"""Server-Sent Events (SSE) Streaming API for Real-Time Order & Location Updates.

Provides a lightweight, zero-dependency HTTP streaming connection (/api/realtime/stream)
for web and mobile clients, eliminating polling loops and receiving live order
events instantly.
"""

from __future__ import annotations

import asyncio
import json
import logging
from typing import AsyncGenerator, List, Optional

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import StreamingResponse

from app.core.deps import ADMIN_ROLES, optional_user, require_roles
from app.core.realtime_bus import realtime_bus
from app.models.user import User
from app.services.socket_service import (
    _get_partner_room_variants,
    is_realtime_room_authorized,
    resolve_realtime_actor_context,
)

logger = logging.getLogger("quickpress.realtime_sse")

router = APIRouter(tags=["realtime"])


@router.get("/realtime/stats")
async def realtime_stats(_admin: User = Depends(require_roles(*ADMIN_ROLES))) -> dict:
    """Returns active real-time rooms and connected subscriber metrics (Admin only)."""
    return realtime_bus.stats()


@router.get("/realtime/stream")
async def realtime_stream(
    request: Request,
    rooms: Optional[str] = Query(default=None, description="Comma-separated rooms to subscribe to"),
    user: Optional[User] = Depends(optional_user),
) -> StreamingResponse:
    """Streams real-time events over HTTP SSE (Server-Sent Events) with strict room ACL."""
    actor_ctx = await resolve_realtime_actor_context(user)
    subscribed_rooms: List[str] = []

    def _add_room(room_name: str) -> None:
        if room_name and room_name not in subscribed_rooms:
            subscribed_rooms.append(room_name)

    # 1. Automatic role and verified identity room subscriptions
    if actor_ctx["authenticated"]:
        uid = actor_ctx["user_id"]
        role = actor_ctx["role"]
        _add_room(f"user:{uid}")
        _add_room(f"customer:{uid}")
        _add_room(f"role:{role}")
        if actor_ctx["is_admin"]:
            _add_room("admins")
        elif role == "partner":
            _add_room("partners")
            for pid in actor_ctx["partner_ids"]:
                for variant in _get_partner_room_variants(pid):
                    _add_room(variant)
        elif role == "rider":
            _add_room("riders")
            for rid in actor_ctx["rider_ids"]:
                _add_room(f"rider:{rid}")
                _add_room(f"rider_{rid}")

    # 2. Additional explicitly requested rooms (filtered strictly by room authorization)
    if rooms:
        for r in rooms.split(","):
            clean = r.strip()
            if clean and await is_realtime_room_authorized(actor_ctx, clean):
                _add_room(clean)

    # If no specific authorized rooms, listen to general public announcements
    if not subscribed_rooms:
        subscribed_rooms.append("public")

    queue = await realtime_bus.subscribe(subscribed_rooms)

    async def event_generator() -> AsyncGenerator[str, None]:
        try:
            # Send initial connected handshake
            connect_msg = {
                "status": "connected",
                "rooms": subscribed_rooms,
                "userId": user.id if user else None,
            }
            yield f"event: connected\ndata: {json.dumps(connect_msg)}\n\n"

            while True:
                # Disconnect check
                if await request.is_disconnected():
                    break

                try:
                    # Wait for next event or send heartbeat every 15s
                    msg = await asyncio.wait_for(queue.get(), timeout=15.0)
                    evt_name = msg.get("event", "message")
                    evt_data = json.dumps(msg.get("data", {}))
                    yield f"event: {evt_name}\ndata: {evt_data}\n\n"
                except asyncio.TimeoutError:
                    # Heartbeat comment to keep connection active through Nginx / CDN
                    yield ": heartbeat\n\n"
                except asyncio.CancelledError:
                    break
        finally:
            await realtime_bus.unsubscribe(subscribed_rooms, queue)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )

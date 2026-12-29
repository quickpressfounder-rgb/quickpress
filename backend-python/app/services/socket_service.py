"""QuickPress Realtime Socket.IO Service — Unified event dispatcher across roles."""

from __future__ import annotations

import logging
import re
from typing import Any, Dict, List, Optional

import socketio
from fastapi.security import HTTPAuthorizationCredentials

logger = logging.getLogger(__name__)


def _resolve_socket_cors_origins() -> List[str]:
    from app.config import get_settings

    settings = get_settings()
    is_prod = (getattr(settings, "app_env", "") or "development").strip().lower() == "production"
    origins = set(settings.cors_origin_list or [])
    origins.update({
        "http://localhost",
        "https://localhost",
        "capacitor://localhost",
        "ionic://localhost",
        "http://127.0.0.1",
        "https://127.0.0.1",
        "https://withquickpress.com",
        "https://www.withquickpress.com",
        "https://app.withquickpress.com",
        "https://ops.withquickpress.com",
        "https://api.withquickpress.com",
        "https://quickpress.online",
        "https://www.quickpress.online",
    })
    if not is_prod:
        for port in (3000, 5173, 8080, 8081, 8082, 8083, 8084):
            origins.add(f"http://localhost:{port}")
            origins.add(f"http://127.0.0.1:{port}")
    return sorted(origins)


# Single AsyncServer instance shared across backend-python (locked to verified origins)
sio = socketio.AsyncServer(
    async_mode="asgi",
    cors_allowed_origins=_resolve_socket_cors_origins(),
    logger=False,
    engineio_logger=False,
)

# Standard QuickPress Socket.IO event names
EVENT_ORDER_CREATED = "order.created"
EVENT_ORDER_ACCEPTED = "order.partner_accepted"
EVENT_ORDER_RIDER_SEARCHING = "order.rider_searching"
EVENT_ORDER_RIDER_OFFER = "order.rider_offer"
EVENT_ORDER_RIDER_ASSIGNED = "order.rider_assigned"
EVENT_ORDER_PICKUP_OTP_PENDING = "order.pickup_otp_pending"
EVENT_ORDER_PICKED_UP = "order.picked_up"
EVENT_ORDER_AT_PARTNER = "order.at_partner"
EVENT_ORDER_PROCESSING = "order.processing"
EVENT_ORDER_READY = "order.ready"
EVENT_ORDER_DISPATCH_OTP_PENDING = "order.dispatch_otp_pending"
EVENT_ORDER_OUT_FOR_DELIVERY = "order.out_for_delivery"
EVENT_ORDER_DELIVERY_OTP_PENDING = "order.delivery_otp_pending"
EVENT_ORDER_DELIVERED = "order.delivered"
EVENT_ORDER_COMPLETED = "order.completed"
EVENT_ORDER_CANCELLED = "order.cancelled"
EVENT_LOCATION_UPDATED = "location.updated"

# Online / Offline and Fleet Lifecycle Events
EVENT_RIDER_STATUS_CHANGED = "rider.status_changed"
EVENT_RIDER_ONLINE_STATUS = "rider.online_status"
EVENT_PARTNER_STATUS_CHANGED = "partner.status_changed"
EVENT_PARTNER_ONLINE_STATUS = "partner.online_status"


def _get_partner_room_variants(partner_id: str) -> list[str]:
    """Generate both raw and 'PRT-' prefixed room names so socket events are never lost."""
    if not partner_id:
        return []
    p = str(partner_id).strip()
    rooms = {f"partner:{p}"}
    if p.upper().startswith("PRT-"):
        rooms.add(f"partner:{p[4:]}")
    elif p.isalnum():
        rooms.add(f"partner:PRT-{p}")
    return list(rooms)


def _normalize_phone_variants(phone: Optional[str]) -> set[str]:
    raw = str(phone or "").strip()
    if not raw:
        return set()
    clean = raw.replace(" ", "").replace("-", "").lstrip("+")
    variants = {raw, clean}
    digits = "".join(ch for ch in clean if ch.isdigit())
    if len(digits) >= 10:
        last10 = digits[-10:]
        variants.update({last10, f"91{last10}", f"+91{last10}"})
    elif digits:
        variants.add(digits)
    return {v for v in variants if v}


async def resolve_realtime_actor_context(user: Any = None) -> Dict[str, Any]:
    """Resolve authoritative identity & owned rooms from a verified User object."""
    if user is None:
        return {
            "authenticated": False,
            "user_id": "",
            "role": "guest",
            "is_admin": False,
            "partner_ids": set(),
            "rider_ids": set(),
            "phone_variants": set(),
        }

    from app.core.deps import ADMIN_ROLES
    from app.db.client import database

    role_enum = getattr(user, "role", None)
    role_val = str(getattr(role_enum, "value", role_enum) or "customer").strip().lower()
    is_admin = bool(role_enum in ADMIN_ROLES or role_val in {"admin", "super_admin", "operations", "finance", "support", "verification"})
    user_id = str(getattr(user, "id", "") or "").strip()
    linked_id = str(getattr(user, "linked_id", "") or getattr(user, "linked_partner_id", "") or "").strip()
    phone_variants = _normalize_phone_variants(getattr(user, "phone", ""))

    partner_ids: set[str] = set()
    rider_ids: set[str] = set()

    if role_val == "partner":
        partner_candidates = [c for c in (user_id, linked_id) if c]
        if linked_id:
            partner_ids.add(linked_id)
        try:
            q_ors: List[Dict[str, Any]] = [{"userId": user_id}]
            if linked_id:
                q_ors.extend([{"_id": linked_id}, {"partnerId": linked_id}])
            profiles = await database.find_many("partner_profiles", {"$or": q_ors}) or []
            for pdoc in profiles:
                for k in ("_id", "partnerId", "id"):
                    val = str(pdoc.get(k) or "").strip()
                    if val:
                        partner_ids.add(val)
                phone_variants.update(_normalize_phone_variants(pdoc.get("phone")))
            p_acc = await database.find_one("partners", {"user_id": user_id}) or {}
            if p_acc.get("partner_id"):
                partner_ids.add(str(p_acc["partner_id"]).strip())
        except Exception:
            pass
        expanded_partners: set[str] = set()
        for pid in partner_ids or set(partner_candidates):
            expanded_partners.add(pid)
            if pid.upper().startswith("PRT-"):
                expanded_partners.add(pid[4:])
            elif pid.isalnum():
                expanded_partners.add(f"PRT-{pid}")
        partner_ids = expanded_partners

    if role_val == "rider":
        if user_id:
            rider_ids.add(user_id)
        if linked_id:
            rider_ids.add(linked_id)
        try:
            q_ors = [{"userId": user_id}]
            if linked_id:
                q_ors.extend([{"_id": linked_id}, {"riderId": linked_id}, {"rider_id": linked_id}])
            r_profiles = await database.find_many("rider_profiles", {"$or": q_ors}) or []
            for rdoc in r_profiles:
                for k in ("_id", "riderId", "rider_id", "userId", "id"):
                    val = str(rdoc.get(k) or "").strip()
                    if val:
                        rider_ids.add(val)
                phone_variants.update(_normalize_phone_variants(rdoc.get("phone") or rdoc.get("mobile")))
            r_acc = await database.find_one("riders", {"user_id": user_id}) or {}
            if r_acc.get("rider_id"):
                rider_ids.add(str(r_acc["rider_id"]).strip())
        except Exception:
            pass

    return {
        "authenticated": True,
        "user_id": user_id,
        "role": role_val,
        "is_admin": is_admin,
        "partner_ids": partner_ids,
        "rider_ids": rider_ids,
        "phone_variants": phone_variants,
        "primary_rider_id": linked_id or (next(iter(rider_ids)) if rider_ids else user_id),
    }


async def _actor_owns_order(
    actor_ctx: Dict[str, Any],
    order: Dict[str, Any],
    *,
    check_offers: bool = True,
) -> bool:
    """Return True if the verified actor participates in `order`."""
    if not actor_ctx or not actor_ctx.get("authenticated") or not order:
        return False
    if actor_ctx.get("is_admin"):
        return True

    role = str(actor_ctx.get("role") or "").lower()
    user_id = str(actor_ctx.get("user_id") or "")
    partner_ids: set[str] = actor_ctx.get("partner_ids") or set()
    rider_ids: set[str] = actor_ctx.get("rider_ids") or set()

    o_uid = str(order.get("userId") or (order.get("customer") or {}).get("id") or "").strip()
    if o_uid and o_uid == user_id:
        return True
    if role == "partner":
        p_obj = order.get("partner") or {}
        o_pids = {
            str(p_obj.get("id") or "").strip(),
            str(order.get("partnerId") or "").strip(),
            str(order.get("partner_id") or "").strip(),
        } - {""}
        if o_pids & partner_ids:
            return True
    if role == "rider":
        r_obj = order.get("rider") or {}
        o_rids = {
            str(order.get("riderId") or "").strip(),
            str(order.get("rider_id") or "").strip(),
            str(order.get("assignedRiderId") or "").strip(),
            str(order.get("pickupRiderId") or "").strip(),
            str(order.get("deliveryRiderId") or "").strip(),
            str(order.get("transferRiderId") or "").strip(),
            str(r_obj.get("id") or "").strip(),
            str(r_obj.get("riderId") or "").strip(),
        } - {""}
        if o_rids & rider_ids:
            return True
        if check_offers and rider_ids:
            from app.db.client import database

            canonical_oid = str(order.get("_id") or order.get("id") or order.get("code") or "")
            if canonical_oid:
                try:
                    offer_hit = await database.find_one(
                        "rider_offers",
                        {"orderId": canonical_oid, "riderId": {"$in": list(rider_ids)}, "status": "pending"},
                    ) or await database.find_one(
                        "ride_assignments",
                        {"orderId": canonical_oid, "riderId": {"$in": list(rider_ids)}, "status": "pending"},
                    )
                    if offer_hit:
                        return True
                except Exception:
                    pass
    return False


async def is_realtime_room_authorized(actor_ctx: Dict[str, Any], room_str: str) -> bool:
    """Enforce zero-trust room authorization across Socket.IO and SSE."""
    room = str(room_str or "").strip()
    if not room or len(room) > 128 or not re.match(r"^[A-Za-z0-9_:+.-]+$", room):
        return False

    if room in ("public", "announcements"):
        return True

    if not actor_ctx or not actor_ctx.get("authenticated"):
        return False

    if actor_ctx.get("is_admin"):
        return True

    role = str(actor_ctx.get("role") or "").lower()
    user_id = str(actor_ctx.get("user_id") or "")
    partner_ids: set[str] = actor_ctx.get("partner_ids") or set()
    rider_ids: set[str] = actor_ctx.get("rider_ids") or set()
    phone_variants: set[str] = actor_ctx.get("phone_variants") or set()

    if room in ("admins", "role:admin", "role:super_admin"):
        return False
    if room in ("partners", "role:partner"):
        return role == "partner"
    if room in ("riders", "role:rider"):
        return role == "rider"
    if room in ("customers", "role:customer"):
        return role == "customer"

    if room.startswith("role:"):
        return room[5:].lower() == role

    if room.startswith("user:"):
        return room[5:] == user_id
    if room.startswith("customer:"):
        return room[9:] == user_id
    if room.startswith("phone:"):
        return room[6:].lstrip("+") in {p.lstrip("+") for p in phone_variants}

    if room.startswith("partner:"):
        return role == "partner" and room[8:] in partner_ids

    if room.startswith("rider:") or room.startswith("rider_"):
        target_rid = room[6:]
        return role == "rider" and (
            target_rid in rider_ids or target_rid in phone_variants
        )

    if room.startswith("order:"):
        order_ref = room[6:].strip()
        if not order_ref:
            return False
        from app.services import order_lifecycle as lifecycle

        order = await lifecycle.find_order(order_ref)
        if not order:
            return False
        return await _actor_owns_order(actor_ctx, order, check_offers=True)

    return False


async def _authenticate_socket_token(token: str) -> tuple[Optional[Any], bool]:
    """Authenticate Socket.IO Bearer token via core `current_user` dependency."""
    clean = str(token or "").strip()
    if clean.lower().startswith("bearer "):
        clean = clean[7:].strip()
    if not clean:
        return None, False

    from app.core.deps import current_user

    try:
        creds = HTTPAuthorizationCredentials(scheme="Bearer", credentials=clean)
        user = await current_user(creds)
        return user, True
    except Exception as exc:
        logger.debug("Socket auth rejected token: %s", exc)
        return None, False


def _extract_token_from_connect(environ: dict, auth: Optional[dict]) -> str:
    if isinstance(auth, dict) and auth.get("token"):
        return str(auth["token"]).strip()
    raw_auth = str(environ.get("HTTP_AUTHORIZATION") or "").strip()
    if raw_auth:
        return raw_auth
    return ""


@sio.event
async def connect(sid: str, environ: dict, auth: Optional[dict] = None) -> bool:
    token = _extract_token_from_connect(environ or {}, auth)
    claimed_role = str((auth or {}).get("role") or "").lower().strip() if isinstance(auth, dict) else ""

    # Preserve single-device Rider kick event on stale token reconnect
    if claimed_role == "rider" and token:
        try:
            from app.core.security import decode_token
            from app.db.repositories import users

            claims = decode_token(token, expected_type="access")
            sub = str(claims.get("sub") or "").strip()
            token_sid = str(claims.get("sid") or "").strip()
            if sub:
                u = await users.by_id(sub)
                active_sid = str(getattr(u, "active_session_id", None) or "").strip() if u else ""
                if u and active_sid and token_sid != active_sid:
                    await sio.emit(
                        "rider.session_replaced",
                        {
                            "activeSessionId": active_sid,
                            "userId": u.id,
                            "riderId": u.linked_id or u.id,
                            "role": "rider",
                            "reason": "logged_in_other_device",
                            "message": "Your Captain ID was logged in on another device.",
                        },
                        to=sid,
                    )
                    return False
        except Exception:
            pass

    user, ok = await _authenticate_socket_token(token)
    if token and not ok:
        raise socketio.exceptions.ConnectionRefusedError("INVALID_AUTH_TOKEN")

    if claimed_role in ("admin", "super_admin", "partner", "rider") and not ok:
        raise socketio.exceptions.ConnectionRefusedError("AUTH_REQUIRED")

    actor_ctx = await resolve_realtime_actor_context(user)
    await sio.save_session(
        sid,
        {
            "authenticated": actor_ctx["authenticated"],
            "user_id": actor_ctx["user_id"],
            "role": actor_ctx["role"],
            "is_admin": actor_ctx["is_admin"],
            "partner_ids": list(actor_ctx["partner_ids"]),
            "rider_ids": list(actor_ctx["rider_ids"]),
            "phone_variants": list(actor_ctx["phone_variants"]),
            "primary_rider_id": actor_ctx.get("primary_rider_id", ""),
        },
    )

    if not actor_ctx["authenticated"]:
        await sio.enter_room(sid, "public")
        logger.debug("Socket.IO guest connected: sid=%s", sid)
        return True

    user_id = actor_ctx["user_id"]
    role = actor_ctx["role"]
    if user_id:
        await sio.enter_room(sid, f"user:{user_id}")
        await sio.enter_room(sid, f"customer:{user_id}")
    await sio.enter_room(sid, f"role:{role}")
    if actor_ctx["is_admin"]:
        await sio.enter_room(sid, "admins")
    elif role == "partner":
        await sio.enter_room(sid, "partners")
    elif role == "rider":
        await sio.enter_room(sid, "riders")
    elif role == "customer":
        await sio.enter_room(sid, "customers")

    for pid in actor_ctx["partner_ids"]:
        for r in _get_partner_room_variants(pid):
            await sio.enter_room(sid, r)
    for rid in actor_ctx["rider_ids"]:
        await sio.enter_room(sid, f"rider:{rid}")
        await sio.enter_room(sid, f"rider_{rid}")
    for ph in actor_ctx["phone_variants"]:
        await sio.enter_room(sid, f"phone:{ph}")
        if role == "rider":
            await sio.enter_room(sid, f"rider:{ph}")
            await sio.enter_room(sid, f"rider_{ph}")

    logger.info("Socket.IO authenticated client connected: sid=%s, role=%s, uid=%s", sid, role, user_id)
    return True


@sio.event
async def disconnect(sid: str) -> None:
    logger.info("Socket.IO client disconnected: sid=%s", sid)


def _deserialize_actor_ctx(session: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    s = session or {}
    return {
        "authenticated": bool(s.get("authenticated")),
        "user_id": str(s.get("user_id") or ""),
        "role": str(s.get("role") or "guest"),
        "is_admin": bool(s.get("is_admin")),
        "partner_ids": set(s.get("partner_ids") or []),
        "rider_ids": set(s.get("rider_ids") or []),
        "phone_variants": set(s.get("phone_variants") or []),
        "primary_rider_id": str(s.get("primary_rider_id") or ""),
    }


async def _authorized_enter_room(sid: str, room_str: str) -> None:
    clean = str(room_str or "").strip()
    if not clean:
        return
    actor_ctx = _deserialize_actor_ctx(await sio.get_session(sid))
    if not await is_realtime_room_authorized(actor_ctx, clean):
        logger.warning(
            "Blocked unauthorized socket room join: sid=%s role=%s uid=%s room=%s",
            sid,
            actor_ctx.get("role"),
            actor_ctx.get("user_id"),
            clean,
        )
        return
    await sio.enter_room(sid, clean)
    if clean.startswith("partner:"):
        pid = clean[8:]
        for r in _get_partner_room_variants(pid):
            if await is_realtime_room_authorized(actor_ctx, r):
                await sio.enter_room(sid, r)
    elif clean.startswith("rider:"):
        mirror = f"rider_{clean[6:]}"
        if await is_realtime_room_authorized(actor_ctx, mirror):
            await sio.enter_room(sid, mirror)
    elif clean.startswith("rider_"):
        mirror = f"rider:{clean[6:]}"
        if await is_realtime_room_authorized(actor_ctx, mirror):
            await sio.enter_room(sid, mirror)


@sio.event
async def join(sid: str, data: Any) -> None:
    """Authorized room join handler."""
    room = data if isinstance(data, str) else (data or {}).get("room")
    if room:
        await _authorized_enter_room(sid, str(room))


@sio.on("room.join")
async def room_join(sid: str, data: Any) -> None:
    room = data if isinstance(data, str) else (data or {}).get("room")
    if room:
        await _authorized_enter_room(sid, str(room))


@sio.event
async def leave(sid: str, data: Any) -> None:
    room = data if isinstance(data, str) else (data or {}).get("room")
    if room:
        await sio.leave_room(sid, str(room))


@sio.on("room.leave")
async def room_leave(sid: str, data: Any) -> None:
    room = data if isinstance(data, str) else (data or {}).get("room")
    if room:
        await sio.leave_room(sid, str(room))


@sio.event
async def join_order(sid: str, data: dict) -> None:
    order_id = (data or {}).get("orderId") or (data or {}).get("id")
    if order_id:
        await _authorized_enter_room(sid, f"order:{order_id}")


@sio.event
async def leave_order(sid: str, data: dict) -> None:
    order_id = (data or {}).get("orderId") or (data or {}).get("id")
    if order_id:
        await sio.leave_room(sid, f"order:{order_id}")


@sio.event
async def update_location(sid: str, data: dict) -> None:
    await _handle_location_update(sid, data)


@sio.on("captain_location_update")
async def captain_location_update(sid: str, data: dict) -> None:
    await _handle_location_update(sid, data)


@sio.on("location.update")
async def location_update(sid: str, data: dict) -> None:
    await _handle_location_update(sid, data)


async def _handle_location_update(sid: str, data: dict) -> None:
    from datetime import datetime, timezone
    from app.db.client import database

    actor_ctx = _deserialize_actor_ctx(await sio.get_session(sid))
    if not actor_ctx.get("authenticated") or (
        not actor_ctx.get("is_admin") and actor_ctx.get("role") != "rider"
    ):
        logger.warning(
            "Blocked unauthorized socket location update: sid=%s role=%s",
            sid,
            actor_ctx.get("role"),
        )
        return

    data = data or {}
    requested_rider_id = str(data.get("riderId") or data.get("rider_id") or "").strip()
    if actor_ctx.get("role") == "rider" and not actor_ctx.get("is_admin"):
        owned_rids: set[str] = actor_ctx.get("rider_ids") or set()
        if requested_rider_id and requested_rider_id not in owned_rids:
            logger.warning(
                "Blocked cross-captain GPS spoof attempt: sid=%s actor_uid=%s target=%s",
                sid,
                actor_ctx.get("user_id"),
                requested_rider_id,
            )
            return
        rider_id = requested_rider_id or actor_ctx.get("primary_rider_id") or actor_ctx.get("user_id")
    else:
        rider_id = requested_rider_id or actor_ctx.get("primary_rider_id")
    order_id = data.get("orderId") or data.get("order_id")
    order_code = data.get("orderCode") or data.get("order_code") or data.get("code")
    coords = data.get("coords") or {
        "lat": data.get("lat") or data.get("latitude"),
        "lng": data.get("lng") or data.get("longitude"),
    }
    lat = float(coords.get("lat")) if coords.get("lat") is not None else None
    lng = float(coords.get("lng")) if coords.get("lng") is not None else None
    heading = data.get("heading")
    speed = data.get("speed")
    now_iso = datetime.now(timezone.utc).isoformat()

    # Look up active order document in customer_orders
    active_order = None
    query_clauses = []
    if order_id:
        query_clauses.extend([
            {"_id": str(order_id)},
            {"id": str(order_id)},
            {"orderId": str(order_id)},
            {"orderCode": str(order_id)},
            {"code": str(order_id)},
        ])
    if order_code:
        query_clauses.extend([
            {"orderCode": str(order_code)},
            {"code": str(order_code)},
            {"_id": str(order_code)},
        ])
    
    if query_clauses:
        try:
            active_order = await database.find_one("customer_orders", {"$or": query_clauses})
        except Exception:
            active_order = None

    if active_order and actor_ctx.get("role") == "rider" and not actor_ctx.get("is_admin"):
        if not await _actor_owns_order(actor_ctx, active_order, check_offers=False):
            logger.warning(
                "Blocked cross-order GPS telemetry attempt: sid=%s rider_uid=%s order=%s",
                sid,
                actor_ctx.get("user_id"),
                active_order.get("_id") or order_id or order_code,
            )
            return

    if not active_order and rider_id:
        try:
            active_order = await database.find_one(
                "customer_orders",
                {
                    "$or": [
                        {"riderId": str(rider_id)},
                        {"rider_id": str(rider_id)},
                        {"assignedRiderId": str(rider_id)},
                        {"rider.id": str(rider_id)},
                        {"rider.riderId": str(rider_id)},
                    ],
                    "status": {
                        "$nin": ["delivered", "cancelled", "completed", "refunded"]
                    },
                },
            )
        except Exception:
            active_order = None

    # Fallback to rides collection if active_order is not in customer_orders
    if not active_order and rider_id:
        try:
            active_ride = await database.find_one(
                "rides",
                {
                    "riderId": str(rider_id),
                    "status": {"$in": ["ACCEPTED", "STARTED", "ARRIVED", "IN_PROGRESS", "PICKED_UP", "OUT_FOR_DELIVERY"]},
                },
            )
            if active_ride and active_ride.get("orderId"):
                order_id = str(active_ride["orderId"])
        except Exception:
            pass

    o_id = str(active_order.get("_id") or active_order.get("id") or order_id or "") if active_order else str(order_id or "")
    o_code = str(active_order.get("orderCode") or active_order.get("code") or order_code or "") if active_order else str(order_code or "")
    c_id = str(active_order.get("userId") or (active_order.get("customer") or {}).get("id") or "") if active_order else ""
    p_id = str((active_order.get("partner") or {}).get("id") or active_order.get("partnerId") or "") if active_order else ""

    payload = {
        "riderId": str(rider_id) if rider_id else None,
        "orderId": o_id or o_code,
        "orderCode": o_code or o_id,
        "id": o_id or o_code,
        "code": o_code or o_id,
        "coords": {"lat": lat, "lng": lng},
        "lat": lat,
        "lng": lng,
        "latitude": lat,
        "longitude": lng,
        "heading": heading,
        "speed": speed,
        "at": now_iso,
        "updatedAt": now_iso,
    }

    # 1. Update customer_orders in database so REST endpoints and page reloads have fresh telemetry
    if active_order and lat is not None and lng is not None:
        try:
            loc_update = {
                "riderLocation": {
                    "lat": lat,
                    "lng": lng,
                    "latitude": lat,
                    "longitude": lng,
                    "heading": heading,
                    "speed": speed,
                    "updatedAt": now_iso,
                },
                "rider.latitude": lat,
                "rider.longitude": lng,
                "rider.location": {"latitude": lat, "longitude": lng},
            }
            await database.update("customer_orders", {"_id": active_order["_id"]}, loc_update)
        except Exception as exc:
            logger.debug("Failed to update rider location in customer_orders: %s", exc)

    # 2. Update rider profile and live locations
    if rider_id and lat is not None and lng is not None:
        try:
            await database.update(
                "rider_profiles",
                {"$or": [{"_id": str(rider_id)}, {"riderId": str(rider_id)}]},
                {"latitude": lat, "longitude": lng, "lat": lat, "lng": lng, "heading": heading, "speed": speed, "lastLocationAt": now_iso},
                upsert=True,
            )
            await database.update(
                "live_locations",
                {"_id": f"rider:{rider_id}"},
                {
                    "kind": "rider",
                    "latitude": lat,
                    "longitude": lng,
                    "heading": heading,
                    "speedKmph": float(speed * 3.6) if speed else 0.0,
                    "status": "online",
                    "updatedAt": now_iso,
                },
                upsert=True,
            )
        except Exception as exc:
            logger.debug("Failed to update rider_profiles / live_locations: %s", exc)

    # 3. Broadcast to all relevant order rooms (by ID and by Code)
    target_rooms = set()
    if o_id:
        target_rooms.add(f"order:{o_id}")
    if o_code:
        target_rooms.add(f"order:{o_code}")
    if c_id:
        target_rooms.add(f"customer:{c_id}")
    if p_id:
        target_rooms.add(f"partner:{p_id}")
    if rider_id:
        target_rooms.add(f"rider:{rider_id}")

    for room_name in target_rooms:
        await sio.emit(EVENT_LOCATION_UPDATED, payload, room=room_name)
        await sio.emit("captain_location_update", payload, room=room_name)
        await sio.emit("rider.location", payload, room=room_name)

    # Broadcast to admin & partner telemetry rooms
    await sio.emit(EVENT_LOCATION_UPDATED, payload, room="admins")
    await sio.emit("captain_location_update", payload, room="admins")
    await sio.emit("rider.location", payload, room="admins")
    await sio.emit(EVENT_LOCATION_UPDATED, payload, room="partners")
    await sio.emit("captain_location_update", payload, room="partners")


async def broadcast_rider_status(
    rider_id: str,
    is_online: bool,
    *,
    status: str = "online",
    lat: Optional[float] = None,
    lng: Optional[float] = None,
    last_active_at: Optional[str] = None,
    extra: Optional[Dict[str, Any]] = None,
) -> None:
    """Broadcast real-time rider status transition across the entire platform."""
    from datetime import datetime, timezone
    now_iso = last_active_at or datetime.now(timezone.utc).isoformat()
    payload = {
        "riderId": str(rider_id),
        "id": str(rider_id),
        "isOnline": bool(is_online),
        "status": "online" if is_online else "offline",
        "liveState": "Online" if is_online else "Offline",
        "lat": lat,
        "lng": lng,
        "latitude": lat,
        "longitude": lng,
        "lastActiveAt": now_iso,
        "updatedAt": now_iso,
        **(extra or {}),
    }

    try:
        # 1. Emit to Admins (Fleet dashboard + live map)
        await sio.emit(EVENT_RIDER_STATUS_CHANGED, payload, room="admins")
        await sio.emit(EVENT_RIDER_ONLINE_STATUS, payload, room="admins")

        # 2. Emit ONLY to the affected rider's own rooms (never broadcast one rider's duty state to all riders)
        rider_rooms = {f"rider:{rider_id}", f"rider_{rider_id}"}
        raw_rid = (extra or {}).get("rawRiderId")
        if raw_rid and str(raw_rid) != str(rider_id):
            rider_rooms.add(f"rider:{raw_rid}")
            rider_rooms.add(f"rider_{raw_rid}")
        for room_name in rider_rooms:
            await sio.emit(EVENT_RIDER_STATUS_CHANGED, payload, room=room_name)
            await sio.emit(EVENT_RIDER_ONLINE_STATUS, payload, room=room_name)

        logger.info("Broadcasted rider %s online status: %s", rider_id, is_online)
    except Exception as exc:
        logger.warning("Failed to broadcast rider status for %s: %s", rider_id, exc)


async def broadcast_partner_status(
    partner_id: str,
    is_online: bool,
    *,
    is_store_open: Optional[bool] = None,
    accepting_orders: Optional[bool] = None,
    extra: Optional[Dict[str, Any]] = None,
) -> None:
    """Broadcast real-time partner store status transition across the entire platform."""
    from datetime import datetime, timezone
    now_iso = datetime.now(timezone.utc).isoformat()
    store_open = is_online if is_store_open is None else bool(is_store_open)
    accepting = is_online if accepting_orders is None else bool(accepting_orders)

    payload = {
        "partnerId": str(partner_id),
        "id": str(partner_id),
        "isOnline": bool(is_online),
        "isStoreOpen": store_open,
        "isOpen": store_open,
        "acceptingNewOrders": accepting,
        "status": "open" if store_open else "closed",
        "updatedAt": now_iso,
        **(extra or {}),
    }

    try:
        # 1. Emit to Admins (Partner directory + live map + KPIs)
        await sio.emit(EVENT_PARTNER_STATUS_CHANGED, payload, room="admins")
        await sio.emit(EVENT_PARTNER_ONLINE_STATUS, payload, room="admins")

        # 2. Emit strictly to Partner's own room variants (never broadcast to other partners)
        for p_room in _get_partner_room_variants(partner_id):
            await sio.emit(EVENT_PARTNER_STATUS_CHANGED, payload, room=p_room)
            await sio.emit(EVENT_PARTNER_ONLINE_STATUS, payload, room=p_room)

        # 3. Emit to Customers room only so customer storefront updates without affecting other partners
        await sio.emit(EVENT_PARTNER_STATUS_CHANGED, payload, room="customers")
        await sio.emit("catalog.updated", payload, room="customers")
        await sio.emit("catalog.updated", payload, room="admins")

        logger.info("Broadcasted partner %s online status: %s (store_open=%s)", partner_id, is_online, store_open)
    except Exception as exc:
        logger.warning("Failed to broadcast partner status for %s: %s", partner_id, exc)


async def notify_partner_status_changed(
    partner_id: str,
    is_online: bool,
    store_open: bool = True,
    accepting: bool = True,
    extra: Optional[Dict[str, Any]] = None,
) -> None:
    """Notify and broadcast partner status change across platform."""
    await broadcast_partner_status(
        partner_id=partner_id,
        is_online=is_online,
        is_store_open=store_open,
        accepting_orders=accepting,
        extra=extra,
    )


async def broadcast_order_event(
    event_name: str,
    order: Dict[str, Any],
    *,
    extra_data: Optional[Dict[str, Any]] = None,
) -> None:
    """Broadcast an order transition to the canonical order room and interested roles."""
    order_id = str(order.get("_id") or order.get("id") or "")
    customer_id = str(order.get("userId") or (order.get("customer") or {}).get("id") or "")
    partner_id = str(
        (order.get("partner") or {}).get("id")
        or order.get("partnerId")
        or order.get("partner_id")
        or order.get("store_id")
        or (order.get("partner") or {}).get("_id")
        or ""
    ).strip()
    rider_obj = order.get("rider") if isinstance(order.get("rider"), dict) else {}
    pickup_rider_obj = order.get("pickupRider") if isinstance(order.get("pickupRider"), dict) else {}
    delivery_rider_obj = order.get("deliveryRider") if isinstance(order.get("deliveryRider"), dict) else {}

    rider_id = str(
        rider_obj.get("id")
        or order.get("riderId")
        or order.get("assignedRiderId")
        or pickup_rider_obj.get("id")
        or order.get("pickupRiderId")
        or delivery_rider_obj.get("id")
        or order.get("deliveryRiderId")
        or ""
    ).strip()
    involved_rider_ids = list(
        dict.fromkeys(
            rid
            for rid in [
                rider_id,
                str(order.get("assignedRiderId") or "").strip(),
                str(order.get("pickupRiderId") or pickup_rider_obj.get("id") or "").strip(),
                str(order.get("deliveryRiderId") or delivery_rider_obj.get("id") or "").strip(),
            ]
            if rid
        )
    )

    cust = order.get("customer") or {}
    addr = (order.get("pickup") or {}).get("address") or order.get("pickupAddress") or {}
    pricing = order.get("pricing") or {}
    items = order.get("items") or []

    from app.services import order_lifecycle as lifecycle
    raw_status = str(order.get("status") or "pending_partner_acceptance")
    canonical_status = lifecycle.normalize_status(raw_status)
    status_label = lifecycle.get_status_label(canonical_status)
    zomato_stage = lifecycle.zomato_stage_for_status(canonical_status)

    order_summary = {
        "id": order_id,
        "orderId": order_id,
        "code": order.get("code") or order.get("order_code") or order_id,
        "status": raw_status,
        "canonicalStatus": canonical_status,
        "statusLabel": status_label,
        "zomatoStage": zomato_stage,
        "stage": "new" if raw_status in ("placed", "pending_partner_acceptance", "new", "created") else canonical_status,
        "amount": float(
            order.get("payableAmount")
            or pricing.get("grandTotal")
            or pricing.get("total")
            or (order.get("totals") or {}).get("grandTotal")
            or (order.get("financialSnapshot") or {}).get("grandTotal")
            or (order.get("pricingSnapshot") or {}).get("grandTotal")
            or order.get("total")
            or order.get("amount")
            or 0.0
        ),
        "customerName": cust.get("name") or order.get("customerName") or "Customer",
        "customerPhone": cust.get("phone") or order.get("customerPhone") or (order.get("address") or {}).get("phone") or "",
        "address": addr.get("formatted") or addr.get("address") or (str(addr) if isinstance(addr, str) else ""),
        "partnerId": partner_id,
        "riderId": rider_id,
        "assignedRiderId": str(order.get("assignedRiderId") or rider_id or ""),
        "pickupRiderId": str(order.get("pickupRiderId") or (order.get("pickupRider") or {}).get("id") or ""),
        "deliveryRiderId": str(order.get("deliveryRiderId") or (order.get("deliveryRider") or {}).get("id") or ""),
        "cancelledAt": order.get("cancelledAt"),
        "cancelledBy": order.get("cancelledBy"),
        "cancelledReason": order.get("cancelledReason"),
        "items": items,
        "itemCount": len(items) if items else (order.get("itemCount") or 1),
        "serviceLabel": (order.get("pickup") or {}).get("serviceLabel") or order.get("serviceLabel") or "Laundry Service",
        "slot": (order.get("pickup") or {}).get("slot") or order.get("slot") or "Today",
        "paymentMode": (order.get("payment") or {}).get("mode") or order.get("paymentMode") or "cod",
        "isExpress": bool(order.get("isExpress") or (order.get("pickup") or {}).get("express")),
        "placedAt": order.get("createdAt") or order.get("created_at"),
    }

    payload = {
        "orderId": order_id,
        "id": order_id,
        "code": order.get("code") or order.get("order_code") or order_id,
        "status": raw_status,
        "canonicalStatus": canonical_status,
        "statusLabel": status_label,
        "zomatoStage": zomato_stage,
        "stage": order_summary["stage"],
        "partnerId": partner_id,
        "riderId": rider_id,
        "assignedRiderId": order_summary["assignedRiderId"],
        "pickupRiderId": order_summary["pickupRiderId"],
        "deliveryRiderId": order_summary["deliveryRiderId"],
        "cancelledAt": order.get("cancelledAt"),
        "cancelledBy": order.get("cancelledBy"),
        "cancelledReason": order.get("cancelledReason"),
        "amount": order_summary["amount"],
        "customerName": order_summary["customerName"],
        "customerPhone": order_summary["customerPhone"],
        "address": order_summary["address"],
        "items": items,
        "timestamp": order.get("updatedAt") or order.get("createdAt"),
        "order": order_summary,
        **(extra_data or {}),
    }

    # Determine event aliases so any frontend event listener captures the event instantaneously
    events_to_emit = [event_name]
    if event_name in (EVENT_ORDER_CREATED, "order.created", "new_order", "order:created", "ORDER_CREATED"):
        events_to_emit = list(dict.fromkeys([
            event_name,
            "order.created",
            "order:created",
            "new_order",
            "ORDER_CREATED",
            "partner:order_created",
            "order_created",
        ]))

    for ev in events_to_emit:
        # 1. Emit to order specific room
        if order_id:
            await sio.emit(ev, payload, room=f"order:{order_id}")

        # 2. Emit to customer room
        if customer_id:
            await sio.emit(ev, payload, room=f"user:{customer_id}")
            await sio.emit(ev, payload, room=f"customer:{customer_id}")

        # 3. Emit to partner room variants and partners channel
        if partner_id:
            for r in _get_partner_room_variants(partner_id):
                await sio.emit(ev, payload, room=r)
        await sio.emit(ev, payload, room="partners")

        # 4. Emit to assigned / involved rider rooms and riders channel
        if involved_rider_ids:
            for r_id in involved_rider_ids:
                await sio.emit(ev, payload, room=f"rider:{r_id}")
        elif rider_id:
            await sio.emit(ev, payload, room=f"rider:{rider_id}")
        await sio.emit(ev, payload, room="riders")

        # 5. Emit to admin room
        await sio.emit(ev, payload, room="admins")

    # 6. Publish to RealtimeEventBus for SSE streams and pub/sub workers
    try:
        from app.core.realtime_bus import realtime_bus
        target_rooms = ["admins"]
        if order_id:
            target_rooms.append(f"order:{order_id}")
        if customer_id:
            target_rooms.extend([f"user:{customer_id}", f"customer:{customer_id}"])
        if partner_id:
            target_rooms.append(f"partner:{partner_id}")
        if rider_id:
            target_rooms.append(f"rider:{rider_id}")
        await realtime_bus.broadcast(event_name, payload, target_rooms)
    except Exception as bus_err:
        logger.debug("RealtimeEventBus broadcast error: %s", bus_err)


EVENT_WALLET_UPDATED = "wallet.updated"


async def broadcast_wallet_event(
    user_id: str,
    wallet_data: Dict[str, Any],
) -> None:
    """Notify the user's connected clients about their new wallet balance in real-time."""
    if not user_id:
        return
    try:
        await sio.emit(
            EVENT_WALLET_UPDATED,
            wallet_data,
            room=f"user:{user_id}",
        )
        await sio.emit(
            EVENT_WALLET_UPDATED,
            wallet_data,
            room=f"customer:{user_id}",
        )
        from app.core.realtime_bus import realtime_bus
        await realtime_bus.broadcast(
            EVENT_WALLET_UPDATED,
            wallet_data,
            [f"user:{user_id}", f"customer:{user_id}"],
        )
    except Exception as exc:
        logger.warning("Failed to broadcast wallet event to user %s: %s", user_id, exc)


EVENT_ADMIN_BROADCAST = "admin_broadcast"
EVENT_NOTIFICATION_CREATED = "notification_created"


async def broadcast_admin_notification_event(
    title: str,
    message: str,
    audience: str = "All",
    action_url: Optional[str] = None,
    image_url: Optional[str] = None,
) -> None:
    """Broadcast an administrative or promotional notification to all connected clients."""
    from datetime import datetime, timezone

    payload = {
        "title": title,
        "message": message,
        "description": message,
        "audience": audience,
        "actionUrl": action_url,
        "imageUrl": image_url,
        "createdAt": datetime.now(timezone.utc).isoformat(),
    }
    try:
        await sio.emit(EVENT_ADMIN_BROADCAST, payload)
        await sio.emit(EVENT_NOTIFICATION_CREATED, payload)
        logger.info("Admin notification broadcasted to all active sockets: %s", title)
    except Exception as exc:
        logger.warning("Failed to broadcast admin notification: %s", exc)


EVENT_RIDER_LOCATION = "rider.location"


async def broadcast_rider_location(
    rider_id: str,
    latitude: float,
    longitude: float,
    heading: Optional[float] = None,
    speed_kmph: Optional[float] = None,
    order_id: Optional[str] = None,
    eta_mins: Optional[int] = None,
) -> None:
    """Broadcasts real-time rider location coordinates to active customer tracking map & admin fleet monitor."""
    from datetime import datetime, timezone
    payload = {
        "riderId": rider_id,
        "lat": latitude,
        "latitude": latitude,
        "lng": longitude,
        "longitude": longitude,
        "heading": heading or 0.0,
        "speedKmph": speed_kmph or 0.0,
        "orderId": order_id,
        "etaMinutes": eta_mins,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    try:
        # Broadcast to specific order room so customer live map receives it
        if order_id:
            await sio.emit(EVENT_RIDER_LOCATION, payload, room=f"order:{order_id}")
            await sio.emit("captain_location_update", payload, room=f"order:{order_id}")
            await sio.emit(EVENT_LOCATION_UPDATED, payload, room=f"order:{order_id}")
        # Broadcast to rider's own room
        await sio.emit(EVENT_RIDER_LOCATION, payload, room=f"rider:{rider_id}")
        # Broadcast to admins and fleet monitor
        await sio.emit(EVENT_RIDER_LOCATION, payload, room="admins")
        await sio.emit(EVENT_LOCATION_UPDATED, payload, room="admins")

        try:
            from app.core.realtime_bus import realtime_bus
            bus_rooms = ["admins"]
            if order_id:
                bus_rooms.append(f"order:{order_id}")
            await realtime_bus.broadcast(EVENT_RIDER_LOCATION, payload, bus_rooms)
        except Exception:
            pass
    except Exception as exc:
        logger.warning("Failed to broadcast rider location: %s", exc)


@sio.on("rider.location_push")
async def handle_rider_location_push(sid: str, data: Any) -> None:
    """Socket.IO handler for real-time rider GPS fixes from Android APK / web."""
    if not isinstance(data, dict):
        return
    actor_ctx = _deserialize_actor_ctx(await sio.get_session(sid))
    if not actor_ctx.get("authenticated") or (
        not actor_ctx.get("is_admin") and actor_ctx.get("role") != "rider"
    ):
        logger.warning("Blocked unauthorized rider.location_push from sid=%s", sid)
        return
    requested_rid = str(data.get("riderId") or "").strip()
    if actor_ctx.get("role") == "rider" and not actor_ctx.get("is_admin"):
        owned_rids: set[str] = actor_ctx.get("rider_ids") or set()
        if requested_rid and requested_rid not in owned_rids:
            return
        r_id = requested_rid or str(actor_ctx.get("primary_rider_id") or actor_ctx.get("user_id") or "")
    else:
        r_id = requested_rid
    lat = data.get("lat") or data.get("latitude")
    lng = data.get("lng") or data.get("longitude")
    if not (r_id and lat is not None and lng is not None):
        return

    order_id = data.get("orderId")
    if order_id and actor_ctx.get("role") == "rider" and not actor_ctx.get("is_admin"):
        from app.services import order_lifecycle as lifecycle

        order_doc = await lifecycle.find_order(str(order_id))
        if order_doc and not await _actor_owns_order(actor_ctx, order_doc, check_offers=False):
            logger.warning(
                "Blocked cross-order rider.location_push: sid=%s uid=%s order=%s",
                sid,
                actor_ctx.get("user_id"),
                order_id,
            )
            return
    heading = float(data.get("heading", 0.0) or 0.0)
    speed = float(data.get("speedKmph", 0.0) or 0.0)

    # Broadcast immediately
    await broadcast_rider_location(
        rider_id=r_id,
        latitude=float(lat),
        longitude=float(lng),
        heading=heading,
        speed_kmph=speed,
        order_id=order_id,
    )



"""Priority 1 Security Hardening Regression Suite.

Validates:
1. Strict JWT auth and caller ownership lock on `/api/notifications/fcm-token` and
   `/api/notifications/test-push`.
2. Socket.IO CORS whitelist, handshake authentication, zero-trust room authorization,
   and anti-GPS-spoofing controls.
3. SSE `/api/realtime/stats` admin authorization and `/api/realtime/stream`
   per-actor room filtering.
"""

from __future__ import annotations

import json
import uuid
from typing import Any, Dict, List

import pytest
import socketio
from httpx import ASGITransport, AsyncClient

from app.core.security import create_access_token
from app.db.client import database
from app.main import create_app
from app.models.user import Role, User, UserStatus
from app.services import socket_service


async def _make_user(
    role: Role,
    *,
    name: str = "Sec User",
    linked_id: str | None = None,
) -> User:
    uid = f"usr-sec-{role.value}-{uuid.uuid4().hex[:8]}"
    user = User(
        id=uid,
        firebase_uid=f"fb-{uuid.uuid4().hex[:8]}",
        role=role,
        phone=f"+9196{uuid.uuid4().int % 100000000:08d}",
        display_name=name,
        linked_id=linked_id,
        status=UserStatus.active,
        is_verified=True,
    )
    doc = user.to_document()
    doc["_id"] = uid
    if linked_id:
        doc["linked_id"] = linked_id
    await database.collection("users").insert_one(doc)
    return user


def _auth_header(user: User) -> Dict[str, str]:
    tok, _ = create_access_token(user.id, user.role.value)
    return {"Authorization": f"Bearer {tok}"}


# ---------------------------------------------------------------------------
# 1. FCM Token & Test-Push Ownership Lock
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_fcm_token_requires_auth_and_prevents_cross_user_override() -> None:
    victim = await _make_user(Role.partner, name="Victim Partner", linked_id=f"PRT-{uuid.uuid4().hex[:6].upper()}")
    attacker = await _make_user(Role.customer, name="Attacker Customer")

    app = create_app()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        # Anonymous request must be rejected with 401 even when IDs/phone are passed
        anon_res = await client.post(
            "/api/notifications/fcm-token",
            json={
                "token": f"anon-fcm-{uuid.uuid4().hex}",
                "device": "android",
                "userId": victim.id,
                "partnerId": victim.linked_id,
                "phone": victim.phone,
            },
        )
        assert anon_res.status_code == 401

        # Authenticated short token rejected with 400
        bad_tok_res = await client.post(
            "/api/notifications/fcm-token",
            headers=_auth_header(attacker),
            json={"token": "short"},
        )
        assert bad_tok_res.status_code == 400

        # Attacker passes victim identifiers; token must register ONLY on attacker
        attacker_tok = f"attacker-fcm-{uuid.uuid4().hex[:12]}"
        ok_res = await client.post(
            "/api/notifications/fcm-token",
            headers=_auth_header(attacker),
            json={
                "token": attacker_tok,
                "device": "android",
                "role": "partner",
                "userId": victim.id,
                "partnerId": victim.linked_id,
                "riderId": "RID-SPOOF",
                "phone": victim.phone,
            },
        )
        assert ok_res.status_code == 200
        body = ok_res.json()
        assert body["registered"] is True
        assert body["userId"] == attacker.id

    victim_doc = await database.find_one("users", {"_id": victim.id}) or {}
    attacker_doc = await database.find_one("users", {"_id": attacker.id}) or {}
    assert attacker_tok not in (victim_doc.get("fcm_tokens") or [])
    assert victim_doc.get("fcm_token") != attacker_tok
    assert attacker_tok in (attacker_doc.get("fcm_tokens") or [])


@pytest.mark.asyncio
async def test_test_push_blocks_non_admin_targeting_other_users_or_tokens(monkeypatch) -> None:
    victim = await _make_user(Role.customer, name="Target Customer")
    caller = await _make_user(Role.customer, name="Normal Caller")
    admin = await _make_user(Role.admin, name="Admin Caller")

    async def fake_send_fcm(*args, **kwargs) -> int:
        return 1

    async def fake_noop(*args, **kwargs) -> Any:
        return 0

    monkeypatch.setattr("app.core.fcm.send_fcm_push", fake_send_fcm)
    monkeypatch.setattr("app.core.webpush.send_native_webpush", fake_noop)
    monkeypatch.setattr("app.core.onesignal.send_onesignal_notification", fake_noop)

    app = create_app()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        for forbidden_payload in (
            {"userId": victim.id, "title": "Hi"},
            {"phone": victim.phone, "title": "Hi"},
            {"fcmToken": f"victim-tok-{uuid.uuid4().hex}", "title": "Hi"},
        ):
            res = await client.post(
                "/api/notifications/test-push",
                headers=_auth_header(caller),
                json=forbidden_payload,
            )
            assert res.status_code == 403

        admin_res = await client.post(
            "/api/notifications/test-push",
            headers=_auth_header(admin),
            json={"userId": victim.id, "title": "Admin Alert", "body": "Allowed"},
        )
        assert admin_res.status_code == 200
        assert admin_res.json()["ok"] is True


# ---------------------------------------------------------------------------
# 2. Socket.IO Auth, Room ACL & GPS Anti-Spoof
# ---------------------------------------------------------------------------


def test_socket_cors_is_whitelisted_not_wildcard() -> None:
    cors = socket_service.sio.eio.cors_allowed_origins
    assert cors != "*"
    assert isinstance(cors, list)
    assert "https://withquickpress.com" in cors
    assert "capacitor://localhost" in cors
    assert "https://localhost" in cors


@pytest.mark.asyncio
async def test_socket_connect_rejects_unverified_privileged_and_invalid_tokens(monkeypatch) -> None:
    async def noop_enter(sid: str, room: str) -> None:
        return None

    async def noop_save(sid: str, data: dict) -> None:
        return None

    monkeypatch.setattr(socket_service.sio, "enter_room", noop_enter)
    monkeypatch.setattr(socket_service.sio, "save_session", noop_save)

    for privileged_role in ("admin", "super_admin", "partner", "rider"):
        with pytest.raises(socketio.exceptions.ConnectionRefusedError):
            await socket_service.connect("sid-priv", {}, {"role": privileged_role})

    with pytest.raises(socketio.exceptions.ConnectionRefusedError):
        await socket_service.connect("sid-badtok", {}, {"token": "invalid.jwt.value"})

    # Guest connection succeeds with public-only context
    assert await socket_service.connect("sid-guest", {}, None) is True


@pytest.mark.asyncio
async def test_socket_room_authorization_and_gps_anti_spoof(monkeypatch) -> None:
    cust_a = await _make_user(Role.customer, name="Customer A")
    cust_b = await _make_user(Role.customer, name="Customer B")
    partner_a_id = f"PRT-{uuid.uuid4().hex[:6].upper()}"
    partner_b_id = f"PRT-{uuid.uuid4().hex[:6].upper()}"
    partner_a = await _make_user(Role.partner, name="Partner A", linked_id=partner_a_id)
    rider_a_id = f"RID-{uuid.uuid4().hex[:6].upper()}"
    rider_b_id = f"RID-{uuid.uuid4().hex[:6].upper()}"
    rider_a = await _make_user(Role.rider, name="Rider A", linked_id=rider_a_id)
    admin = await _make_user(Role.admin, name="Ops Admin")

    order_a_id = f"ord-sec-a-{uuid.uuid4().hex[:6]}"
    order_b_id = f"ord-sec-b-{uuid.uuid4().hex[:6]}"
    await database.collection("customer_orders").insert_many([
        {
            "_id": order_a_id,
            "code": f"QPA{uuid.uuid4().hex[:4].upper()}",
            "userId": cust_a.id,
            "partner": {"id": partner_a_id},
            "partnerId": partner_a_id,
            "riderId": rider_a_id,
            "status": "picked_up",
        },
        {
            "_id": order_b_id,
            "code": f"QPB{uuid.uuid4().hex[:4].upper()}",
            "userId": cust_b.id,
            "partner": {"id": partner_b_id},
            "partnerId": partner_b_id,
            "riderId": rider_b_id,
            "status": "picked_up",
        },
    ])

    sessions: Dict[str, Dict[str, Any]] = {}
    entered_rooms: Dict[str, List[str]] = {}
    emitted_events: List[tuple[str, str]] = []

    async def fake_save_session(sid: str, data: dict) -> None:
        sessions[sid] = dict(data)

    async def fake_get_session(sid: str) -> dict:
        return dict(sessions.get(sid) or {})

    async def fake_enter_room(sid: str, room: str) -> None:
        entered_rooms.setdefault(sid, []).append(room)

    async def fake_emit(event: str, data: Any = None, room: str | None = None, to: str | None = None) -> None:
        emitted_events.append((event, room or to or ""))

    monkeypatch.setattr(socket_service.sio, "save_session", fake_save_session)
    monkeypatch.setattr(socket_service.sio, "get_session", fake_get_session)
    monkeypatch.setattr(socket_service.sio, "enter_room", fake_enter_room)
    monkeypatch.setattr(socket_service.sio, "emit", fake_emit)

    tok_ca, _ = create_access_token(cust_a.id, cust_a.role.value)
    tok_pa, _ = create_access_token(partner_a.id, partner_a.role.value)
    tok_ra, _ = create_access_token(rider_a.id, rider_a.role.value)
    tok_ad, _ = create_access_token(admin.id, admin.role.value)

    await socket_service.connect("sid-guest", {}, None)
    await socket_service.connect("sid-ca", {}, {"token": tok_ca, "role": "customer"})
    await socket_service.connect("sid-pa", {}, {"token": tok_pa, "role": "partner"})
    await socket_service.connect("sid-ra", {}, {"token": tok_ra, "role": "rider"})
    await socket_service.connect("sid-ad", {}, {"token": tok_ad, "role": "admin"})

    # Guest cannot join admins or order rooms
    await socket_service.join("sid-guest", {"room": "admins"})
    await socket_service.join_order("sid-guest", {"orderId": order_a_id})
    assert "admins" not in entered_rooms.get("sid-guest", [])
    assert f"order:{order_a_id}" not in entered_rooms.get("sid-guest", [])

    # Customer A can join order A, NOT order B, admins, partner:B, or rider:B
    entered_rooms["sid-ca"] = []
    for attempt in ("admins", f"partner:{partner_b_id}", f"rider:{rider_b_id}", f"order:{order_b_id}", f"order:{order_a_id}"):
        await socket_service.room_join("sid-ca", {"room": attempt})
    assert entered_rooms["sid-ca"] == [f"order:{order_a_id}"]

    # Partner A can join partner A + order A, NOT partner B + order B
    entered_rooms["sid-pa"] = []
    for attempt in ("admins", f"partner:{partner_b_id}", f"order:{order_b_id}", f"partner:{partner_a_id}", f"order:{order_a_id}"):
        await socket_service.join("sid-pa", {"room": attempt})
    assert f"partner:{partner_a_id}" in entered_rooms["sid-pa"]
    assert f"order:{order_a_id}" in entered_rooms["sid-pa"]
    assert f"partner:{partner_b_id}" not in entered_rooms["sid-pa"]
    assert f"order:{order_b_id}" not in entered_rooms["sid-pa"]

    # Rider A can join rider A + order A, NOT rider B + order B
    entered_rooms["sid-ra"] = []
    await socket_service.join("sid-ra", {"room": f"rider:{rider_b_id}"})
    await socket_service.join_order("sid-ra", {"orderId": order_b_id})
    await socket_service.join_order("sid-ra", {"orderId": order_a_id})
    assert entered_rooms["sid-ra"] == [f"order:{order_a_id}"]

    # Admin can join any room
    entered_rooms["sid-ad"] = []
    await socket_service.join("sid-ad", {"room": "admins"})
    await socket_service.join_order("sid-ad", {"orderId": order_b_id})
    assert "admins" in entered_rooms["sid-ad"]
    assert f"order:{order_b_id}" in entered_rooms["sid-ad"]

    # GPS spoofing checks:
    # 1) Guest & Customer cannot emit location updates
    emitted_events.clear()
    await socket_service.location_update("sid-guest", {"riderId": rider_b_id, "lat": 27.8, "lng": 78.6})
    await socket_service.location_update("sid-ca", {"riderId": rider_b_id, "lat": 27.8, "lng": 78.6})
    await socket_service.handle_rider_location_push("sid-ca", {"riderId": rider_b_id, "lat": 27.8, "lng": 78.6})
    assert emitted_events == []

    # 2) Rider A cannot spoof Rider B ID or inject telemetry onto Order B
    await socket_service.location_update("sid-ra", {"riderId": rider_b_id, "orderId": order_b_id, "lat": 27.8, "lng": 78.6})
    await socket_service.location_update("sid-ra", {"riderId": rider_a_id, "orderId": order_b_id, "lat": 27.8, "lng": 78.6})
    await socket_service.handle_rider_location_push("sid-ra", {"riderId": rider_b_id, "lat": 27.8, "lng": 78.6})
    await socket_service.handle_rider_location_push("sid-ra", {"riderId": rider_a_id, "orderId": order_b_id, "lat": 27.8, "lng": 78.6})
    assert emitted_events == []

    # 3) Legitimate Rider A telemetry for Order A emits properly
    await socket_service.location_update("sid-ra", {"riderId": rider_a_id, "orderId": order_a_id, "lat": 27.81, "lng": 78.64})
    assert any(rm == f"order:{order_a_id}" for _ev, rm in emitted_events)


# ---------------------------------------------------------------------------
# 3. SSE Stats & Stream Authorization
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_sse_stats_and_stream_room_filtering() -> None:
    from starlette.requests import Request
    from app.api.realtime_sse import realtime_stream

    cust_a = await _make_user(Role.customer, name="SSE Customer")
    admin = await _make_user(Role.admin, name="SSE Admin")
    victim_order_id = f"ord-sse-victim-{uuid.uuid4().hex[:6]}"
    own_order_id = f"ord-sse-own-{uuid.uuid4().hex[:6]}"
    await database.collection("customer_orders").insert_many([
        {"_id": own_order_id, "userId": cust_a.id, "status": "placed"},
        {"_id": victim_order_id, "userId": "other-customer-999", "status": "placed"},
    ])

    app = create_app()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        # /realtime/stats requires admin role
        assert (await client.get("/api/realtime/stats")).status_code == 401
        assert (await client.get("/api/realtime/stats", headers=_auth_header(cust_a))).status_code == 403
        stats_ok = await client.get("/api/realtime/stats", headers=_auth_header(admin))
        assert stats_ok.status_code == 200

    async def _receive_disconnect() -> dict:
        return {"type": "http.disconnect"}

    def _fake_req() -> Request:
        return Request({"type": "http", "method": "GET", "path": "/api/realtime/stream", "headers": []}, _receive_disconnect)

    async def _first_sse_payload(resp) -> dict:
        try:
            first_chunk = await anext(resp.body_iterator)
            if isinstance(first_chunk, bytes):
                first_chunk = first_chunk.decode("utf-8")
            for line in str(first_chunk).splitlines():
                if line.startswith("data:"):
                    return json.loads(line[5:].strip())
            raise AssertionError(f"Missing SSE data line in chunk: {first_chunk!r}")
        finally:
            await resp.body_iterator.aclose()

    # Guest stream strips sensitive requested rooms and falls back to ["public"]
    guest_resp = await realtime_stream(
        request=_fake_req(),
        rooms=f"admins,partner:PRT-X,order:{own_order_id}",
        user=None,
    )
    guest_payload = await _first_sse_payload(guest_resp)
    assert guest_payload["rooms"] == ["public"]

    # Customer A receives own order room, strips admins / partner / victim order
    cust_resp = await realtime_stream(
        request=_fake_req(),
        rooms=f"admins,partner:PRT-X,order:{victim_order_id},order:{own_order_id}",
        user=cust_a,
    )
    cust_payload = await _first_sse_payload(cust_resp)
    assert f"order:{own_order_id}" in cust_payload["rooms"]
    assert "admins" not in cust_payload["rooms"]
    assert "partner:PRT-X" not in cust_payload["rooms"]
    assert f"order:{victim_order_id}" not in cust_payload["rooms"]

    # Admin receives admins + requested rooms
    adm_resp = await realtime_stream(
        request=_fake_req(),
        rooms=f"admins,order:{victim_order_id}",
        user=admin,
    )
    adm_payload = await _first_sse_payload(adm_resp)
    assert "admins" in adm_payload["rooms"]
    assert f"order:{victim_order_id}" in adm_payload["rooms"]


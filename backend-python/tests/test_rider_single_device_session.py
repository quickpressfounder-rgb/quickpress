"""Tests for Rider-only single-device active session enforcement.

Verifies:
1. Logging into Phone B as the same Rider immediately invalidates Phone A's access + refresh tokens (401),
   emits `rider.session_replaced` over Socket.IO, sends targeted FCM logout push to Phone A's old token,
   and preserves Phone B's active session across token refreshes.
2. Registering FCM token on Phone B for a Rider replaces old device tokens (single active device).
3. Partner & Customer multi-device sessions remain completely unaffected.
"""

import asyncio
import uuid
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

from app.core.fcm import register_fcm_token
from app.db.client import database
from app.models.user import Role, User, UserStatus
from app.api.auth import _issue_session
from app.services.socket_service import connect as sio_connect
from app.main import create_app


@pytest.fixture()
def client():
    with TestClient(create_app()) as c:
        yield c


async def _create_user(role: Role, phone_suffix: str) -> User:
    uid = f"usr-{role.value}-{uuid.uuid4().hex[:8]}"
    u = User(
        id=uid,
        firebase_uid=f"fb-{uid}",
        role=role,
        phone=f"+9198{phone_suffix}",
        display_name=f"Test {role.value}",
        status=UserStatus.active,
        is_verified=True,
        is_onboarded=True,
        linked_id=f"{role.value[:3]}-{uuid.uuid4().hex[:6]}",
    )
    await database.collection("users").insert_one(u.to_document())
    if role == Role.rider:
        await database.collection("rider_profiles").insert_one(
            {
                "_id": u.linked_id,
                "riderId": u.linked_id,
                "userId": uid,
                "phone": u.phone,
                "fullName": "Captain Single Device",
                "status": "approved",
            }
        )
    return u


@pytest.mark.asyncio
async def test_rider_single_device_kicks_previous_phone_immediately(client):
    rider = await _create_user(Role.rider, "76543210")

    fcm_pushes = []
    sio_emits = []

    async def fake_fcm(user_or_ids, *, title="", body="", data=None, explicit_tokens=None, **kwargs):
        fcm_pushes.append(
            {
                "targets": user_or_ids,
                "explicit_tokens": explicit_tokens,
                "data": data or {},
            }
        )
        return 1

    async def fake_sio_emit(event, data, room=None, to=None):
        sio_emits.append({"event": event, "data": data, "room": room, "to": to})

    with (
        patch("app.core.fcm.send_fcm_push", side_effect=fake_fcm),
        patch("app.services.socket_service.sio.emit", side_effect=fake_sio_emit),
    ):
        # 1. Phone A logs in
        sess_a = await _issue_session(rider)
        await asyncio.sleep(0.05)
        assert sess_a.sessionId is not None

        # Register Phone A FCM token
        await register_fcm_token(rider.id, "fcm-phone-a-token", "android")

        # Verify Phone A works before Phone B logs in
        res_a_ok = client.get("/api/auth/me", headers={"Authorization": f"Bearer {sess_a.token}"})
        assert res_a_ok.status_code == 200

        # 2. Phone B logs into SAME Rider account
        sess_b = await _issue_session(rider)
        await asyncio.sleep(0.05)
        assert sess_b.sessionId is not None
        assert sess_b.sessionId != sess_a.sessionId

        # Phone A immediately receives Socket & FCM termination alerts
        assert any(
            e["event"] == "rider.session_replaced"
            and e["data"].get("activeSessionId") == sess_b.sessionId
            for e in sio_emits
        )
        term_fcm = [p for p in fcm_pushes if p["data"].get("type") == "rider.session_replaced"]
        assert len(term_fcm) == 1
        assert term_fcm[0]["explicit_tokens"] == ["fcm-phone-a-token"]

        # 3. Phone A's access token AND refresh token are BOTH rejected immediately
        res_a_kicked = client.get("/api/auth/me", headers={"Authorization": f"Bearer {sess_a.token}"})
        assert res_a_kicked.status_code == 401
        assert "another device" in res_a_kicked.json()["detail"].lower()

        res_a_refresh = client.post("/api/auth/refresh", json={"refresh_token": sess_a.refreshToken})
        assert res_a_refresh.status_code == 401

        # 4. Phone B stays logged in & can refresh its own session cleanly
        res_b_ok = client.get("/api/auth/me", headers={"Authorization": f"Bearer {sess_b.token}"})
        assert res_b_ok.status_code == 200

        res_b_refresh = client.post("/api/auth/refresh", json={"refresh_token": sess_b.refreshToken})
        assert res_b_refresh.status_code == 200
        refreshed_b = res_b_refresh.json()
        assert refreshed_b["sessionId"] == sess_b.sessionId

        res_b_after_refresh = client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {refreshed_b['token']}"},
        )
        assert res_b_after_refresh.status_code == 200

        # 5. Phone B registers FCM -> Phone A's FCM token is NOT kept
        await register_fcm_token(rider.id, "fcm-phone-b-token", "android")
        rp_doc = await database.find_one("rider_profiles", {"_id": rider.linked_id})
        u_doc = await database.find_one("users", {"_id": rider.id})
        assert rp_doc["fcm_tokens"] == ["fcm-phone-b-token"]
        assert u_doc["fcm_tokens"] == ["fcm-phone-b-token"]

        # 6. If Phone A reconnects Socket.IO with its stale JWT, server immediately kicks it via to=sid
        sio_emits.clear()
        with patch("app.services.socket_service.sio.enter_room", new_callable=AsyncMock):
            await sio_connect(
                "stale-sid-phone-a",
                {},
                {"role": "rider", "userId": rider.id, "riderId": rider.linked_id, "token": sess_a.token},
            )
        assert any(
            e["event"] == "rider.session_replaced" and e["to"] == "stale-sid-phone-a"
            for e in sio_emits
        )


@pytest.mark.asyncio
async def test_partner_and_customer_multi_device_remain_allowed(client):
    partner = await _create_user(Role.partner, "11223344")
    customer = await _create_user(Role.customer, "55667788")

    # Partner logs in on Phone A and Phone B simultaneously -> BOTH remain valid
    p_a = await _issue_session(partner)
    p_b = await _issue_session(partner)
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {p_a.token}"}).status_code == 200
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {p_b.token}"}).status_code == 200

    await register_fcm_token(partner.id, "prt-tok-1", "android")
    await register_fcm_token(partner.id, "prt-tok-2", "android")
    u_partner = await database.find_one("users", {"_id": partner.id})
    assert "prt-tok-1" in u_partner["fcm_tokens"]
    assert "prt-tok-2" in u_partner["fcm_tokens"]

    # Customer logs in on Phone A and Phone B simultaneously -> BOTH remain valid
    c_a = await _issue_session(customer)
    c_b = await _issue_session(customer)
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {c_a.token}"}).status_code == 200
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {c_b.token}"}).status_code == 200


"""Tests for Background Alerts, Partner /orders Auto-Redirect Payloads, Strict Permission Gate, and Cross-Channel Ring Stop."""

import asyncio
import uuid
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.core.fcm import register_fcm_token, send_fcm_push
from app.core.security import create_access_token
from app.db.client import database
from app.db.partner_repositories import partner_order_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus
from app.services.order_notifications import (
    dispatch_order_created_notifications,
    validate_and_normalize_device_permissions,
)
from app.services.rider_dispatch import rider_dispatch_engine
from app.services.zomato_dispatch_engine import zomato_dispatch_engine


@pytest.fixture()
def client():
    with TestClient(create_app()) as test_client:
        yield test_client


async def _create_user(role: Role, phone: str, email: str = "") -> User:
    uid = f"usr-bg-{uuid.uuid4().hex[:8]}"
    user = User(
        id=uid,
        firebase_uid=f"fb-{uid}",
        role=role,
        phone=phone,
        email=email or None,
        display_name="Alert Test User",
        status=UserStatus.active,
        is_verified=True,
    )
    doc = user.to_document()
    doc["_id"] = uid
    await database.collection("users").insert_one(doc)
    return user


def _auth(user: User) -> dict:
    token, _ = create_access_token(user.id, user.role.value)
    return {"Authorization": f"Bearer {token}"}


def test_validate_device_permissions_rejects_ungranted_notifications():
    with pytest.raises(ValueError):
        validate_and_normalize_device_permissions(
            {"platform": "android", "notificationsGranted": False}
        )

    verified = validate_and_normalize_device_permissions(
        {
            "platform": "android",
            "notificationsGranted": True,
            "overlayGranted": True,
            "fullScreenIntentGranted": True,
            "batteryExempt": True,
            "locationGranted": True,
            "cameraGranted": True,
            "fcmTokenSynced": True,
        }
    )
    assert verified["permissionsVerified"] is True
    assert verified["devicePermissions"]["notificationsGranted"] is True
    assert verified["devicePermissions"]["platform"] == "android"


@pytest.mark.asyncio
async def test_partner_and_rider_onboarding_enforce_device_permissions_when_present(client):
    await database.collection("admin_cities").insert_one(
        {"_id": "city-kasganj-bg", "city": "Kasganj", "name": "Kasganj", "status": "Live"}
    )

    p_phone = "+919811100022"
    p_email = "perm.partner@example.com"
    p_user = await _create_user(Role.partner, p_phone, p_email)

    bad_partner_payload = {
        "businessName": "Test Clean Hub",
        "ownerName": "Ramesh Kumar",
        "phone": p_phone,
        "email": p_email,
        "city": "Kasganj",
        "pincode": "207123",
        "pan": "ABCDE1234F",
        "gstRegistrationType": "unregistered",
        "devicePermissions": {"platform": "web", "notificationsGranted": False},
    }
    res_p_bad = client.post("/api/partner/onboarding", json=bad_partner_payload, headers=_auth(p_user))
    assert res_p_bad.status_code == 400
    assert "Notification" in res_p_bad.json()["detail"]

    r_phone = "+919811100033"
    r_user = await _create_user(Role.rider, r_phone, "perm.rider@example.com")
    bad_rider_payload = {
        "fullName": "Suresh Captain",
        "phone": r_phone,
        "email": "perm.rider@example.com",
        "city": "Kasganj",
        "devicePermissions": {"platform": "android", "notificationsGranted": False},
    }
    res_r_bad = client.post("/api/rider/onboarding", json=bad_rider_payload, headers=_auth(r_user))
    assert res_r_bad.status_code == 400
    assert "Notification" in res_r_bad.json()["detail"]


@pytest.mark.asyncio
async def test_partner_new_order_push_deep_links_directly_to_orders_new_tab():
    captured_pushes = []

    async def fake_fcm(target, *, title="", body="", data=None, role="customer", **kwargs):
        captured_pushes.append({"target": target, "data": data or {}, "role": role})
        return 1

    order_doc = {
        "_id": "ord-prt-redir-1",
        "code": "QP9901",
        "userId": "usr-cust-r1",
        "customer": {"id": "usr-cust-r1", "name": "Vikram"},
        "partner": {"id": "PRT-REDIR-1", "name": "Sparkle Press"},
        "totals": {"grandTotal": 450.0},
    }

    with (
        patch("app.core.fcm.send_fcm_push", side_effect=fake_fcm),
        patch("app.core.onesignal.send_onesignal_notification", new_callable=AsyncMock),
        patch("app.core.webpush.send_native_webpush", new_callable=AsyncMock),
        patch("app.services.socket_service.sio.emit", new_callable=AsyncMock),
    ):
        await dispatch_order_created_notifications(order_doc)

    partner_pushes = [p for p in captured_pushes if p["role"] == "partner"]
    assert len(partner_pushes) >= 1
    assert partner_pushes[0]["data"]["url"] == "/orders?tab=new&focusOrder=QP9901"


@pytest.mark.asyncio
async def test_partner_reject_broadcasts_stop_ring_to_socket_and_fcm():
    await database.collection("partner_profiles").insert_one(
        {
            "_id": "prt-rej-ring",
            "partnerId": "prt-rej-ring",
            "businessName": "Reject Ring Wash",
            "status": "approved",
        }
    )
    await database.collection("customer_orders").insert_one(
        {
            "_id": "ord-prt-rej-1",
            "code": "QP9902",
            "userId": "usr-c99",
            "status": "pending_partner_acceptance",
            "partnerId": "prt-rej-ring",
            "partner": {"id": "prt-rej-ring", "name": "Reject Ring Wash"},
            "customer": {"id": "usr-c99", "name": "Monu"},
            "totals": {"grandTotal": 180.0},
        }
    )

    sio_emits = []
    fcm_calls = []

    async def fake_emit(event, data, room=None):
        sio_emits.append((event, data, room))

    async def fake_fcm(targets, *, title="", body="", data=None, role=None, **kwargs):
        fcm_calls.append({"targets": targets, "data": data or {}, "role": role})
        return 1

    with (
        patch("app.core.fcm.send_fcm_push", side_effect=fake_fcm),
        patch("app.core.onesignal.send_onesignal_notification", new_callable=AsyncMock),
        patch("app.core.webpush.send_native_webpush", new_callable=AsyncMock),
        patch("app.services.socket_service.sio.emit", side_effect=fake_emit),
    ):
        await partner_order_repository.reject("prt-rej-ring", "ord-prt-rej-1", "Busy hours")
        await asyncio.sleep(0.05)

    assert any(ev == "order.stop_ring" and room == "partner:prt-rej-ring" for ev, _, room in sio_emits)
    assert any(c["data"].get("type") == "order.stop_ring" and c["role"] == "partner" for c in fcm_calls)


@pytest.mark.asyncio
async def test_rider_wave_dispatch_payload_and_decline_stop_ring():
    sio_emits = []
    fcm_calls = []

    async def fake_emit(event, data, room=None):
        sio_emits.append((event, data, room))

    async def fake_fcm(targets, *, title="", body="", data=None, role=None, **kwargs):
        fcm_calls.append({"targets": targets, "data": data or {}, "role": role})
        return 1

    with (
        patch("app.core.fcm.send_fcm_push", side_effect=fake_fcm),
        patch("app.services.socket_service.sio.emit", side_effect=fake_emit),
    ):
        await zomato_dispatch_engine._dispatch_single_wave(
            wave_num=1,
            tier_label="ultra_local",
            badge_prefix="Ultra-Local",
            ride_id="ride-wave-bg-1",
            order_id="ord-wave-bg-1",
            ride={
                "_id": "ride-wave-bg-1",
                "orderId": "ord-wave-bg-1",
                "orderCode": "QP9903",
                "rideType": "pickup",
                "city": "Kasganj",
                "pickupLocation": {"address": "Soron Gate, Kasganj", "contactName": "Ravi"},
                "dropLocation": {"address": "Sparkle Press", "contactName": "Sparkle Press"},
                "estimatedEarning": 45.0,
            },
            riders=[({"_id": "CAP-BG-1", "riderId": "CAP-BG-1", "userId": "usr-cap-bg-1"}, 1.2)],
        )
        await rider_dispatch_engine.decline_rider_offer("ord-wave-bg-1", "CAP-BG-1", "Too far")
        await asyncio.sleep(0.05)

    offer_pushes = [c for c in fcm_calls if c["data"].get("type") == "new_order_offer"]
    assert len(offer_pushes) == 1
    assert offer_pushes[0]["data"]["pickupAddress"] == "Soron Gate, Kasganj"
    assert offer_pushes[0]["data"]["dropAddress"] == "Sparkle Press"
    assert offer_pushes[0]["data"]["channel_id"] == "quickpress_urgent_dispatch_v2"
    assert "CAP-BG-1" in offer_pushes[0]["targets"]
    assert "usr-cap-bg-1" in offer_pushes[0]["targets"]

    stop_pushes = [c for c in fcm_calls if c["data"].get("type") == "order.stop_ring"]
    assert len(stop_pushes) >= 1
    assert any(ev == "order.stop_ring" and room == "rider:CAP-BG-1" for ev, _, room in sio_emits)


@pytest.mark.asyncio
async def test_fcm_stop_ring_webpush_omits_notification_banner():
    rider = await _create_user(Role.rider, "+919822211100")
    await register_fcm_token(rider.id, "web-tok-stop-ring-1", "web")

    with patch("app.core.fcm._firebase_app", return_value=object()):
        with patch("firebase_admin.messaging.send") as mock_send:
            sent = await send_fcm_push(
                rider.id,
                title="",
                body="",
                data={"rideId": "ride-1", "kind": "order-stop-ring", "type": "order.stop_ring"},
                role="rider",
            )
            assert sent == 1
            msg = mock_send.call_args[0][0]
            assert msg.notification is None
            assert msg.webpush.notification is None
            assert msg.webpush.data["type"] == "order.stop_ring"


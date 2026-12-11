"""Verification Tests for Order Cancellation Bell, Accepted-Only & Post-Pickup Lock."""

from __future__ import annotations

import uuid
from typing import Any, Dict, List

import anyio
from fastapi.testclient import TestClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.repositories import users as user_repository
from app.db.rider_repositories import rider_profile_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus
from app.services import order_lifecycle as lifecycle
from app.services import order_notifications


def _auth(user: User) -> Dict[str, str]:
    token, _ = create_access_token(user.id, user.role.value)
    return {"Authorization": f"Bearer {token}"}


async def _make_user(role: Role, name: str, phone: str) -> User:
    user = User(
        id=str(uuid.uuid4()),
        firebase_uid=f"uid-cb-{uuid.uuid4().hex[:8]}",
        role=role,
        phone=phone,
        email=f"{uuid.uuid4().hex[:8]}@quickpress.in",
        display_name=name,
        status=UserStatus.active,
        is_verified=True,
        is_onboarded=True,
    )
    return await user_repository.create(user)


def test_post_pickup_customer_cancel_blocked_409_and_pre_pickup_allowed() -> None:
    app = create_app()
    with TestClient(app) as client:
        cust = anyio.run(_make_user, Role.customer, "Cancel Lock Customer", f"+9195{uuid.uuid4().hex[:8]}")

        # 1. Picked-up order must be strictly blocked (409 Conflict) even via uppercase/alias status
        picked_order_id = f"ord-locked-{uuid.uuid4().hex[:8]}"
        anyio.run(
            database.collection("customer_orders").insert_one,
            {
                "_id": picked_order_id,
                "id": picked_order_id,
                "code": f"QP{uuid.uuid4().hex[:5].upper()}",
                "userId": cust.id,
                "customer": {"id": cust.id, "name": cust.display_name, "phone": cust.phone},
                "partner": {"id": "PRT-LOCK-1", "name": "Lock Laundry"},
                "rider": {"id": "CAP-LOCK-1", "name": "Captain One"},
                "riderId": "CAP-LOCK-1",
                "status": "picked_up",
                "canonicalStatus": "picked_up",
                "pickupOtpVerified": True,
                "totals": {"grandTotal": 220},
                "payment": {"mode": "cod", "paid": False},
            },
        )
        res_locked = client.post(
            f"/api/orders/{picked_order_id}/cancel",
            headers=_auth(cust),
            json={"reason": "Trying to cancel after pickup"},
        )
        assert res_locked.status_code == 409, res_locked.text
        assert "picked up" in res_locked.json()["detail"].lower()

        # 2. Pre-pickup assigned order is cancellable cleanly & stamps cancelledAt + cancelledBy
        pre_order_id = f"ord-pre-{uuid.uuid4().hex[:8]}"
        anyio.run(
            database.collection("customer_orders").insert_one,
            {
                "_id": pre_order_id,
                "id": pre_order_id,
                "code": f"QP{uuid.uuid4().hex[:5].upper()}",
                "userId": cust.id,
                "customer": {"id": cust.id, "name": cust.display_name, "phone": cust.phone},
                "partner": {"id": "PRT-PRE-1", "name": "Pre Laundry"},
                "rider": {"id": "CAP-PRE-1", "name": "Captain Pre"},
                "riderId": "CAP-PRE-1",
                "assignedRiderId": "CAP-PRE-1",
                "status": "pickup_rider_assigned",
                "canonicalStatus": "pickup_rider_assigned",
                "totals": {"grandTotal": 180},
                "payment": {"mode": "cod", "paid": False},
            },
        )
        res_ok = client.post(
            f"/api/orders/{pre_order_id}/cancel",
            headers=_auth(cust),
            json={"reason": "Booked wrong slot"},
        )
        assert res_ok.status_code == 200, res_ok.text
        updated = anyio.run(database.find_one, "customer_orders", {"_id": pre_order_id})
        assert updated is not None
        assert updated["status"] == "cancelled"
        assert updated["cancelledAt"]
        assert updated["cancelledBy"] == "customer"
        assert updated["canCancel"] is False


def test_cancel_bell_fcm_routes_to_cancel_channel_and_skips_unaccepted_riders(monkeypatch) -> None:
    pushed: List[Dict[str, Any]] = []

    async def fake_push(recipient_id: str, *, title: str, body: str, deep_link: str, data: Dict[str, Any], role: str = "customer") -> None:
        pushed.append({"recipient_id": recipient_id, "role": role, "title": title, "body": body, "data": dict(data)})

    monkeypatch.setattr(order_notifications, "_dispatch_external_pushes", fake_push)

    # Case A: Order with accepted pickup rider -> BOTH partner & accepted rider get order-cancelled push
    order_accepted = {
        "_id": f"ord-cb-a-{uuid.uuid4().hex[:6]}",
        "code": "QP9001",
        "userId": "cust-1",
        "partner": {"id": "PRT-CB-1", "name": "Star Wash"},
        "rider": {"id": "CAP-CB-1", "name": "Rohan"},
        "assignedRiderId": "CAP-CB-1",
        "cancelledAt": "2026-12-11T06:30:00+00:00",
        "customer": {"name": "Amit"},
    }
    anyio.run(
        lambda: order_notifications.dispatch_order_transition_notifications(
            order_accepted,
            "cancelled",
            actor_id="cust-1",
            actor_role="customer",
            metadata={"reason": "Change of plan"},
        )
    )

    partner_pushes = [p for p in pushed if p["role"] == "partner"]
    rider_pushes = [p for p in pushed if p["role"] == "rider"]
    assert any(p["recipient_id"] == "PRT-CB-1" for p in partner_pushes)
    assert any(p["recipient_id"] == "CAP-CB-1" for p in rider_pushes)
    for item in partner_pushes + rider_pushes:
        assert item["data"]["kind"] == "order-cancelled"
        assert item["data"]["type"] == "order.cancelled"
        assert item["data"]["cancelledAt"] == "2026-12-11T06:30:00+00:00"
        assert item["data"]["cancelledBy"] == "customer"

    # Case B: Unaccepted order (no rider assigned yet) -> ZERO rider cancel bell pushes
    pushed.clear()
    order_unaccepted = {
        "_id": f"ord-cb-b-{uuid.uuid4().hex[:6]}",
        "code": "QP9002",
        "userId": "cust-2",
        "partner": {"id": "PRT-CB-2", "name": "Star Wash 2"},
        "cancelledAt": "2026-12-11T06:31:00+00:00",
        "customer": {"name": "Neha"},
    }
    anyio.run(
        lambda: order_notifications.dispatch_order_transition_notifications(
            order_unaccepted,
            "cancelled",
            actor_id="cust-2",
            actor_role="customer",
            metadata={"reason": "No rider needed"},
        )
    )
    assert any(p["recipient_id"] == "PRT-CB-2" for p in pushed if p["role"] == "partner")
    assert [p for p in pushed if p["role"] == "rider"] == []


def test_fcm_module_routes_cancel_push_away_from_urgent_alarm(monkeypatch) -> None:
    from app.core import fcm
    from firebase_admin import messaging

    sent_messages: List[Any] = []

    class DummyUser:
        pass

    async def fake_find_one(col: str, q: Dict[str, Any]):
        if col == "users":
            return {"_id": "u-1", "fcm_tokens": ["tok-123"]}
        return None

    monkeypatch.setattr(fcm, "_firebase_app", lambda: object())
    monkeypatch.setattr(fcm.database, "find_one", fake_find_one)
    monkeypatch.setattr(messaging, "send", lambda msg: sent_messages.append(msg) or "msg-id")

    count = anyio.run(
        lambda: fcm.send_fcm_push(
            "u-1",
            title="Order #QP9001 Cancelled",
            body="Cancelled by customer",
            role="rider",
            data={
                "orderId": "ord-1",
                "orderCode": "QP9001",
                "kind": "order-cancelled",
                "type": "order.cancelled",
                "cancelledAt": "2026-12-11T06:30:00+00:00",
                "riderAccepted": "true",
            },
        )
    )
    assert count == 1
    assert len(sent_messages) == 1
    msg = sent_messages[0]
    assert msg.notification is None  # Pure data message so QuickPressFirebaseService runs in background
    assert msg.data["channel_id"] == "quickpress_order_cancelled"
    assert msg.data["ring_bell"] == "cancel_bell"
    assert msg.data["sound"] == "qp_cancel_bell"
    assert msg.data["kind"] == "order-cancelled"


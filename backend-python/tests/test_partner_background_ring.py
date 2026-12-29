"""Tests for Zomato-Model Partner Background Order Ringing & Safe FCM Token Binding."""

from __future__ import annotations

import uuid
from typing import Any, Dict, List

import anyio
from fastapi.testclient import TestClient

from app.core import fcm
from app.main import create_app
from app.services import order_notifications


def test_fcm_token_endpoint_rejects_anonymous_steal_of_first_partner() -> None:
    app = create_app()
    with TestClient(app) as client:
        for payload in (
            {
                "token": f"anon-tok-{uuid.uuid4().hex[:8]}",
                "device": "android",
                "role": "partner",
            },
            {
                "token": f"anon-spoof-{uuid.uuid4().hex[:8]}",
                "device": "android",
                "role": "partner",
                "partnerId": "PRT-VICTIM-1",
                "userId": "usr-victim-1",
                "phone": "+919999999999",
            },
        ):
            res = client.post("/api/notifications/fcm-token", json=payload)
            assert res.status_code == 401, res.text


def test_order_created_sends_rich_zomato_ring_data_and_accept_sends_stop_ring(monkeypatch) -> None:
    pushed: List[Dict[str, Any]] = []

    async def fake_push(
        recipient_id: str,
        *,
        title: str,
        body: str,
        deep_link: str,
        data: Dict[str, Any],
        role: str = "customer",
    ) -> None:
        pushed.append({"recipient_id": recipient_id, "role": role, "title": title, "data": dict(data)})

    async def fake_fcm(recipient_id: Any, *, title: str = "", body: str = "", data: Dict[str, Any] | None = None, role: str = "customer", **kwargs) -> int:
        pushed.append({"recipient_id": recipient_id, "role": role, "title": title, "data": dict(data or {})})
        return 1

    monkeypatch.setattr(order_notifications, "_dispatch_external_pushes", fake_push)
    monkeypatch.setattr(fcm, "send_fcm_push", fake_fcm)

    order_doc = {
        "_id": f"ord-zom-{uuid.uuid4().hex[:6]}",
        "code": "QP7788",
        "userId": "cust-z-1",
        "partner": {"id": "PRT-Z-1", "name": "Royal Laundry"},
        "customer": {"id": "cust-z-1", "name": "Priya Singh"},
        "pickup": {"slot": "Today 2-4 PM", "serviceLabel": "Wash & Fold", "express": True, "address": {"line": "Sector 14, Gurgaon"}},
        "items": [{"name": "Shirt", "qty": 4}],
        "totals": {"grandTotal": 444},
        "isExpress": True,
    }

    anyio.run(order_notifications.dispatch_order_created_notifications, order_doc)
    partner_created = [p for p in pushed if p["role"] == "partner"]
    assert partner_created, "Expected partner FCM push on order created"
    pdata = partner_created[0]["data"]
    assert pdata["type"] == "order.created"
    assert pdata["kind"] == "order-new"
    assert pdata["orderCode"] == "QP7788"
    assert pdata["amount"] == "444"
    assert pdata["customerName"] == "Priya Singh"
    assert pdata["customerArea"] == "Sector 14, Gurgaon"
    assert pdata["itemCount"] == "4"
    assert pdata["isExpress"] == "true"
    assert pdata["ring_bell"] == "true"

    # Now simulate partner accepting -> must send quiet order.stop_ring signal to stop other devices
    pushed.clear()
    anyio.run(
        lambda: order_notifications.dispatch_order_transition_notifications(
            order_doc,
            "partner_accepted",
            actor_id="PRT-Z-1",
            actor_role="partner",
        )
    )
    stop_pushes = [p for p in pushed if p["role"] == "partner" and p["data"].get("type") == "order.stop_ring"]
    assert len(stop_pushes) == 1
    assert stop_pushes[0]["data"]["kind"] == "order-stop-ring"


def test_fcm_stop_ring_omits_urgent_alarm_payload(monkeypatch) -> None:
    from firebase_admin import messaging

    sent: List[Any] = []

    async def fake_find_one(col: str, q: Dict[str, Any]):
        if col == "users":
            return {"_id": "u-p-1", "fcm_tokens": ["ptok-1"]}
        return None

    monkeypatch.setattr(fcm, "_firebase_app", lambda: object())
    monkeypatch.setattr(fcm.database, "find_one", fake_find_one)
    monkeypatch.setattr(messaging, "send", lambda msg: sent.append(msg) or "msg-stop")

    cnt = anyio.run(
        lambda: fcm.send_fcm_push(
            "u-p-1",
            title="",
            body="",
            role="partner",
            data={"orderId": "ord-1", "kind": "order-stop-ring", "type": "order.stop_ring"},
        )
    )
    assert cnt == 1
    assert sent[0].notification is None
    assert "channel_id" not in sent[0].data
    assert sent[0].data["type"] == "order.stop_ring"


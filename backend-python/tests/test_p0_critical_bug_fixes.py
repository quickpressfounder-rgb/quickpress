"""Full Real Integration Tests for All 3 P0 Critical / Crash Bugs."""

from __future__ import annotations

import uuid
from typing import Any, Dict, List

import anyio
import pytest
from firebase_admin import messaging
from firebase_admin._messaging_encoder import MessageEncoder
from httpx import ASGITransport, AsyncClient

from app.core import fcm
from app.core.maps import is_valid_lat_lng
from app.core.security import create_access_token
from app.db.cart_repositories import compute_partner_distance_km
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import app
from app.models.user import Role, User, UserStatus
from app.services.smart_2ride_engine import RIDES_COLLECTION, safe_trip_distance_km, smart_2ride_engine


@pytest.mark.asyncio
async def test_p0_fcm_relative_links_encode_cleanly_with_firebase_sdk(monkeypatch) -> None:
    """Verify send_fcm_push resolves relative paths to canonical HTTPS URLs so MessageEncoder never throws."""
    encoded_payloads: List[str] = []

    def fake_send(msg: messaging.Message) -> str:
        # Exercise real Firebase Admin serializer against WebpushFCMOptions.link
        encoded_payloads.append(MessageEncoder().encode(msg))
        return "msg-encoded-ok"

    uid = f"usr-fcm-{uuid.uuid4().hex[:6]}"
    await database.insert_one(
        "users",
        {"_id": uid, "role": "partner", "fcm_tokens": ["fcm-dev-tok-1"], "status": "active"},
    )
    monkeypatch.setattr(fcm, "_firebase_app", lambda: object())
    monkeypatch.setattr(messaging, "send", fake_send)

    sent_partner = await fcm.send_fcm_push(
        uid,
        title="New Order Alert",
        body="Tap to accept",
        role="partner",
        data={"url": "/orders/ord-123", "type": "order.created", "kind": "order-new"},
    )
    sent_customer = await fcm.send_fcm_push(
        uid,
        title="Order Ready",
        body="Out for delivery",
        role="customer",
        data={"url": "/track/ord-123", "kind": "order"},
    )
    assert sent_partner == 1
    assert sent_customer == 1
    assert len(encoded_payloads) == 2
    assert "https://quickpress.online/orders/ord-123" in encoded_payloads[0]
    assert "https://app.withquickpress.com/track/ord-123" in encoded_payloads[1]


@pytest.mark.asyncio
async def test_p0_partner_coordinates_persist_and_prevent_zero_coord_fare_spike() -> None:
    """Verify Admin partner create/update persists coords and prevents 0,0 -> 8892km ₹600 fare spikes."""
    sfx = uuid.uuid4().hex[:6]
    admin = await user_repository.create(
        User(
            id=f"adm-coord-{sfx}",
            role=Role.admin,
            email=f"adm-coord-{sfx}@quickpress.online",
            display_name="Coord Admin",
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    cust = await user_repository.create(
        User(
            id=f"cust-coord-{sfx}",
            role=Role.customer,
            phone=f"+9198{uuid.uuid4().int % 10**8:08d}",
            email=f"cust-coord-{sfx}@quickpress.in",
            display_name="Customer Coord",
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    adm_tok, _ = create_access_token(admin.id, Role.admin.value)
    cust_tok, _ = create_access_token(cust.id, Role.customer.value)
    adm_h = {"Authorization": f"Bearer {adm_tok}"}
    cust_h = {"Authorization": f"Bearer {cust_tok}"}

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Explicit coords persisted across DB + public discovery
        p1_res = await client.post(
            "/api/admin/partners",
            headers=adm_h,
            json={
                "businessName": f"Pin Store {sfx}",
                "ownerName": "Ravi",
                "phone": f"97{uuid.uuid4().int % 10**8:08d}",
                "city": "Kasganj",
                "address": "Civil Lines, Kasganj",
                "gstRegistrationType": "unregistered",
                "latitude": 27.8072,
                "longitude": 78.6412,
            },
        )
        assert p1_res.status_code == 200, p1_res.text
        p1_doc = p1_res.json()
        p1_id = p1_doc["partnerId"]
        assert p1_doc["latitude"] == pytest.approx(27.8072, abs=1e-4)
        assert p1_doc["longitude"] == pytest.approx(78.6412, abs=1e-4)

        cat_res = await client.get(f"/api/partners/{p1_id}")
        assert cat_res.status_code == 200
        cat_partner = cat_res.json()["partner"]
        assert cat_partner["latitude"] == pytest.approx(27.8072, abs=1e-4)
        assert cat_partner["longitude"] == pytest.approx(78.6412, abs=1e-4)

        # 2. Create without coords -> resolves Kasganj city hub instead of 0.0 / None
        p2_res = await client.post(
            "/api/admin/partners",
            headers=adm_h,
            json={
                "businessName": f"Auto City Store {sfx}",
                "ownerName": "Mohan",
                "phone": f"96{uuid.uuid4().int % 10**8:08d}",
                "city": "Kasganj",
                "address": "",
                "gstRegistrationType": "unregistered",
            },
        )
        assert p2_res.status_code == 200, p2_res.text
        p2_doc = p2_res.json()
        assert is_valid_lat_lng(p2_doc.get("latitude"), p2_doc.get("longitude"))

        # 3. Put /api/admin/partners/{id} updates coordinates across catalog_partners too
        upd_res = await client.put(
            f"/api/admin/partners/{p1_id}",
            headers=adm_h,
            json={"latitude": 27.8101, "longitude": 78.6499},
        )
        assert upd_res.status_code == 200
        cat_upd = await database.find_one("catalog_partners", {"_id": p1_id})
        assert float(cat_upd["latitude"]) == pytest.approx(27.8101, abs=1e-4)

        # 4. Guard 0.0, 0.0 coords in checkout distance & smart_2ride_engine dispatch fare
        assert safe_trip_distance_km(27.808, 78.642, 0.0, 0.0) <= 5.0
        assert compute_partner_distance_km(
            {"latitude": 27.808, "longitude": 78.642},
            {"latitude": 0.0, "longitude": 0.0},
            fallback_km=2.5,
        ) == 2.5

        # 5. End-to-end order -> Ride 1 creation with no coords on legacy partner avoids ₹600 fare spike
        leg_pid = f"PRT-LEG-{sfx}"
        await database.insert_one(
            "partner_profiles",
            {
                "_id": leg_pid,
                "partnerId": leg_pid,
                "userId": f"u-leg-{sfx}",
                "businessName": "Legacy Zero Coord Store",
                "city": "Kasganj",
                "status": "active",
                "open": True,
                "isOnline": True,
                "latitude": 0.0,
                "longitude": 0.0,
            },
        )
        await database.insert_one(
            "partner_services",
            {
                "_id": f"svc-leg-{sfx}",
                "id": f"svc-leg-{sfx}",
                "partnerId": leg_pid,
                "categoryName": "Wash & Fold",
                "name": "Regular Wash",
                "price": 300,
                "enabled": True,
                "approvalStatus": "approved",
            },
        )
        await database.insert_one(
            "customer_addresses",
            {
                "_id": f"addr-leg-{sfx}",
                "userId": cust.id,
                "type": "home",
                "label": "Home",
                "line": "Civil Lines, Kasganj",
                "cityLine": "Kasganj, Uttar Pradesh",
                "street": "Civil Lines",
                "city": "Kasganj",
                "state": "Uttar Pradesh",
                "pincode": "207123",
                "phone": cust.phone,
                "latitude": 27.8080,
                "longitude": 78.6420,
            },
        )
        ord_res = await client.post(
            "/api/orders",
            headers=cust_h,
            json={
                "partnerId": leg_pid,
                "addressId": f"addr-leg-{sfx}",
                "items": [{"id": f"svc-leg-{sfx}", "name": "Regular Wash", "qty": 1, "price": 300, "partnerId": leg_pid}],
                "pickup": {"date": "today", "slot": "morning", "express": False},
                "payment": {"mode": "cod", "label": "Cash on delivery"},
            },
        )
        assert ord_res.status_code == 201, ord_res.text
        oid = ord_res.json()["order"]["id"]
        await database.update_one("customer_orders", {"_id": oid}, {"$set": {"status": "partner_accepted"}})
        ride1 = await smart_2ride_engine.create_ride_1_pickup(oid)
        assert ride1 is not None
        assert float(ride1["distanceKm"]) < 10.0
        assert float(ride1["roundTripTotalFare"]) < 100.0

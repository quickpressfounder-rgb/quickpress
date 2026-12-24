"""Real E2E tests for Blinkit order tracking page upgrades:

1. Admin sets `order_tracking` revenue banner -> live `GET /api/promotions/banners?audience=order_tracking` serves it.
2. `GET /api/banners` sanitizes/removes legacy "Limited period" eyebrow text.
3. Order `deliveryAddress` + ride-linked `rider` details (`assigned=True`) are preserved & enriched on `GET /api/orders/{id}`.
"""

from __future__ import annotations

import uuid
import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.order_repositories import order_repository
from app.main import app
from app.models.user import Role, User, UserStatus, utcnow


@pytest.mark.asyncio
async def test_tracking_ad_banner_crud_and_catalog_sanitization():
    admin = User(
        id=f"usr-adm-ad-{uuid.uuid4().hex[:6]}",
        firebase_uid=f"fb-adm-{uuid.uuid4().hex[:6]}",
        phone="+919900001122",
        display_name="Ad Admin",
        role=Role.admin,
        status=UserStatus.active,
        is_verified=True,
    )
    await database.collection("users").update_one(
        {"_id": admin.id},
        {"$set": admin.model_dump()},
        upsert=True,
    )
    admin_token, _ = create_access_token(admin.id, Role.admin.value)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        create_res = await client.post(
            "/api/admin/promotions/banners",
            headers={"Authorization": f"Bearer {admin_token}"},
            json={
                "title": "Flat 20% OFF FreshCare Detergent",
                "subtitle": "Sponsor deal on all active orders",
                "sponsorName": "FreshCare Partner",
                "imageUrl": "https://cdn.example.com/freshcare-ad.jpg",
                "badge": "Sponsored",
                "badgeColor": "#05AC5F",
                "ctaText": "Shop Deal",
                "ctaLink": "https://freshcare.example.com",
                "actionType": "external_link",
                "audience": "order_tracking",
                "priority": 1,
                "isActive": True,
            },
        )
        assert create_res.status_code == 201
        created = create_res.json()
        assert created["audience"] == "order_tracking"
        assert created["sponsorName"] == "FreshCare Partner"

        pub_res = await client.get("/api/promotions/banners?audience=order_tracking")
        assert pub_res.status_code == 200
        items = pub_res.json()
        assert any(b.get("id") == created["id"] and b.get("sponsorName") == "FreshCare Partner" for b in items)

        # Clean up created banner
        await client.delete(
            f"/api/admin/promotions/banners/{created['id']}",
            headers={"Authorization": f"Bearer {admin_token}"},
        )

        # Ensure /api/banners never contains "Limited period"
        cat_res = await client.get("/api/banners")
        assert cat_res.status_code == 200
        for b in cat_res.json():
            assert str(b.get("eyebrow") or "").strip().lower() != "limited period"
            assert str(b.get("badge") or "").strip().lower() != "limited period"


@pytest.mark.asyncio
async def test_order_enriches_rider_from_active_ride_and_preserves_delivery_address():
    cust_id = f"usr-cust-tr-{uuid.uuid4().hex[:6]}"
    rider_id = f"CPT-{uuid.uuid4().hex[:6].upper()}"
    order_id = f"ord-tr-{uuid.uuid4().hex[:8]}"
    now = utcnow().isoformat()

    await database.collection("rider_profiles").insert_one({
        "_id": rider_id,
        "riderId": rider_id,
        "fullName": "Rajesh Kumar",
        "phone": "+919876543210",
        "vehicleType": "Electric Scooter",
        "vehicleNumber": "UP82AB4321",
        "rating": 4.9,
        "lifetimeDeliveries": 214,
    })

    await database.collection("customer_orders").insert_one({
        "_id": order_id,
        "id": order_id,
        "code": "QP9021",
        "userId": cust_id,
        "status": "pickup_rider_assigned",
        "placedAt": now,
        "createdAt": now,
        "address": {
            "label": "Pickup Home",
            "line": "14 Bilram Gate",
            "city": "Kasganj",
            "phone": "9811112222",
        },
        "deliveryAddress": {
            "label": "Office Drop",
            "line": "Suite 3, Station Road",
            "city": "Kasganj",
            "phone": "9833334444",
        },
        "items": [{"id": "svc-1", "name": "Shirt", "qty": 2, "price": 40}],
        "totals": {"itemsTotal": 80, "grandTotal": 80},
    })

    # Simulate accepted ride where order.rider hasn't mirrored yet
    await database.collection("rides").insert_one({
        "_id": f"ride-{uuid.uuid4().hex[:8]}",
        "orderId": order_id,
        "rideType": "pickup",
        "status": "ACCEPTED",
        "riderId": rider_id,
    })

    res = await order_repository.by_id(cust_id, order_id)
    assert res is not None
    assert res.rider is not None
    assert res.rider.assigned is True
    assert res.rider.name == "Rajesh Kumar"
    assert res.rider.plate == "UP82AB4321"
    assert res.deliveryAddress is not None
    assert res.deliveryAddress.label == "Office Drop"
    assert "Station Road" in res.deliveryAddress.line


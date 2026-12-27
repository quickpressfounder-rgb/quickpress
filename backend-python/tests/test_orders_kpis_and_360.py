from __future__ import annotations

import uuid

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import create_access_token
from app.db.admin_repositories import sanitize_service_label
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus


async def _admin_headers() -> dict[str, str]:
    admin = await user_repository.create(
        User(
            id=f"ord-adm-{uuid.uuid4().hex[:8]}",
            firebase_uid=f"uid-{uuid.uuid4().hex[:8]}",
            role=Role.admin,
            phone=f"+9194{uuid.uuid4().int % 100_000_000:08d}",
            email=f"ord-admin-{uuid.uuid4().hex[:6]}@withquickpress.com",
            display_name="Orders Admin",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    token, _ = create_access_token(admin.id, admin.role.value)
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_orders_sanitization_and_all_8_kpis():
    assert sanitize_service_label("delivery_rider_reassigning", items=[{"name": "Shirt", "serviceName": "Wash & Iron"}]) == "Wash & Iron"
    assert sanitize_service_label("delivery_rider_reassigning") == "Standard Laundry"
    assert sanitize_service_label("Dry Cleaning") == "Dry Cleaning"

    headers = await _admin_headers()
    app = create_app()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        for key in [
            "total_orders",
            "gross_gmv",
            "delivered",
            "in_flight",
            "sla_watch",
            "cod_pending",
            "cancelled",
            "refunds",
        ]:
            resp = await client.get(f"/api/admin/orders/kpi/{key}", headers=headers)
            assert resp.status_code == 200, f"KPI {key} failed: {resp.text}"
            body = resp.json()
            assert body["ok"] is True
            assert body["kpiKey"] == key
            assert isinstance(body["columns"], list) and len(body["columns"]) >= 5
            assert isinstance(body["rows"], list)


@pytest.mark.asyncio
async def test_order_360_detail_clean_service_audit_notes_and_ledger():
    headers = await _admin_headers()

    await database.insert_one("partner_profiles", {
        "_id": "prt-ord-test",
        "businessName": "Clean Hub Kasganj",
        "phone": "+919800001122",
        "address": "Soron Gate",
        "city": "Kasganj",
        "latitude": 27.808,
        "longitude": 78.645,
        "partnerType": "franchise_collab",
        "deliveryFleetMode": "partner_own_fleet",
        "usesOwnRiders": True,
    })

    await database.insert_one("customer_orders", {
        "_id": "ord-qp-test-360",
        "code": "QP9901",
        "userId": "usr-cust-360",
        "customer": {"id": "usr-cust-360", "name": "Ramesh Kumar", "phone": "+919811112233"},
        "partner": {"id": "prt-ord-test", "name": "Clean Hub Kasganj", "city": "Kasganj"},
        "partnerId": "prt-ord-test",
        "status": "delivery_rider_reassigning",
        "service": "delivery_rider_reassigning",
        "paymentMode": "cod",
        "paymentStatus": "pending",
        "usesOwnRiders": True,
        "deliveryFleetMode": "partner_own_fleet",
        "ownRiderStaff": {"name": "Monu Staff", "phone": "+919877776655"},
        "address": {"formatted": "Bilram Gate, Kasganj", "city": "Kasganj", "pincode": "207123", "lat": 27.812, "lng": 78.648},
        "items": [{"name": "Shirt", "serviceName": "Wash & Iron", "qty": 4, "price": 55, "total": 220}],
        "totals": {"itemsTotal": 220, "deliveryFee": 40, "gst": 18, "grandTotal": 278},
        "createdAt": "2026-12-26T10:00:00Z",
    })

    app = create_app()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        detail_resp = await client.get("/api/admin/orders/QP9901", headers=headers)
        assert detail_resp.status_code == 200
        d = detail_resp.json()
        assert d["serviceLabel"] == "Wash & Iron"
        assert d["items"][0]["serviceName"] == "Wash & Iron"
        assert d["partnerData"]["lat"] == 27.808
        assert d["customerCoords"]["lat"] == 27.812
        assert d["ownRiderStaff"]["name"] == "Monu Staff"
        assert isinstance(d["riderLedger"], list)
        assert d["slaFlags"]["isSlaAtRisk"] is True

        note_resp = await client.post(
            "/api/admin/orders/QP9901/note",
            json={"note": "Called store staff Monu for doorstep handover"},
            headers=headers,
        )
        assert note_resp.status_code == 200
        trail = note_resp.json()["auditTrail"]
        assert any("Monu" in str(ev.get("details") or "") and ev.get("action") == "ADMIN_NOTE" for ev in trail)

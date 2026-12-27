from __future__ import annotations

import uuid

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus


async def _admin_headers() -> dict[str, str]:
    admin = await user_repository.create(
        User(
            id=f"cty-adm-{uuid.uuid4().hex[:8]}",
            firebase_uid=f"uid-{uuid.uuid4().hex[:8]}",
            role=Role.admin,
            phone=f"+9195{uuid.uuid4().int % 100_000_000:08d}",
            email=f"cty-admin-{uuid.uuid4().hex[:6]}@withquickpress.com",
            display_name="Geo Admin",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    token, _ = create_access_token(admin.id, admin.role.value)
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_state_city_pincode_hierarchy_conflict_and_lookup():
    headers = await _admin_headers()
    app = create_app()
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Create clean State without placeholder "<State> Central" city
        s_resp = await client.post(
            "/api/admin/states",
            json={"state": "Haryana", "code": "HR", "region": "North", "tier": "Tier-1"},
            headers=headers,
        )
        assert s_resp.status_code == 200, s_resp.text
        assert s_resp.json()["citiesCount"] == 0

        # 2. Launch two cities under Haryana and Uttar Pradesh
        c1_resp = await client.post(
            "/api/admin/cities",
            json={"city": "Gurgaon", "state": "Haryana", "tier": "Tier-1", "pincodes": ["122001"]},
            headers=headers,
        )
        assert c1_resp.status_code == 201, c1_resp.text
        c1_id = c1_resp.json()["_id"]

        c2_resp = await client.post(
            "/api/admin/cities",
            json={"city": "Noida", "state": "Uttar Pradesh", "tier": "Tier-1", "pincodes": ["201301"]},
            headers=headers,
        )
        assert c2_resp.status_code == 201, c2_resp.text
        c2_id = c2_resp.json()["_id"]

        # 3. Duplicate PIN conflict check when adding Gurgaon's 122001 to Noida without reassign
        conflict_resp = await client.post(
            f"/api/admin/cities/{c2_id}/pincodes",
            json={"pincode": "122001", "areaName": "Test Sector"},
            headers=headers,
        )
        assert conflict_resp.status_code == 409

        # 4. Batch add clean pincodes to Noida
        batch_resp = await client.post(
            f"/api/admin/cities/{c2_id}/pincodes/batch",
            json={"pincodes": ["201303", "201304"], "areaName": "Sector 18 & 62", "baseFee": 30},
            headers=headers,
        )
        assert batch_resp.status_code == 200, batch_resp.text

        # 5. Instant Pincode Hierarchy lookup
        lkp = await client.get("/api/admin/cities/lookup-pincode/201303", headers=headers)
        assert lkp.status_code == 200
        lkp_body = lkp.json()
        assert lkp_body["found"] is True
        assert lkp_body["city"] == "Noida"
        assert lkp_body["state"] == "Uttar Pradesh"
        assert "Sector 18" in lkp_body["areaName"]

        # 6. Deleting state with linked city fails safely with 400
        del_fail = await client.delete("/api/admin/states/Haryana", headers=headers)
        assert del_fail.status_code == 400

        # 7. Deleting city deletes Gurgaon cleanly, then state deletes cleanly
        assert (await client.delete(f"/api/admin/cities/{c1_id}", headers=headers)).status_code == 200
        assert (await client.delete("/api/admin/states/Haryana", headers=headers)).status_code == 200


@pytest.mark.asyncio
async def test_cities_real_financials_leaderboards_and_all_6_kpis():
    headers = await _admin_headers()

    await database.insert_one("admin_cities", {
        "_id": "city-ksg-test",
        "city": "Kasganj",
        "name": "Kasganj",
        "state": "Uttar Pradesh",
        "tier": "Tier-2",
        "status": "Live",
        "pincodes": ["207123"],
        "pincodeDetails": [{"pincode": "207123", "areaName": "Soron Gate, Bilram Gate", "status": "Active", "baseFee": 25, "surgeMultiplier": 1.0}],
    })
    await database.insert_one("partner_profiles", {
        "_id": "prt-ksg-1",
        "businessName": "Soron Laundry Hub",
        "city": "Kasganj",
        "state": "Uttar Pradesh",
        "pincode": "207123",
        "servicePincodes": ["207123"],
        "partnerType": "franchise_collab",
        "commissionRate": 0.14,
        "usesOwnRiders": True,
        "deliveryFleetMode": "partner_own_fleet",
        "status": "active",
    })
    await database.insert_one("rider_profiles", {
        "_id": "rdr-ksg-1",
        "fullName": "Rahul Captain",
        "city": "Kasganj",
        "pincode": "207123",
        "operatingPincodes": ["207123"],
        "isOnline": True,
        "trips": 12,
        "earnings": 480.0,
        "status": "active",
    })
    await database.insert_one("users", {
        "_id": "usr-ksg-vip",
        "role": "customer",
        "display_name": "Aman Gupta",
        "phone": "+919899887766",
        "city": "Kasganj",
        "pincode": "207123",
        "isVip": True,
    })
    # Realized paid order with 14% collab commission + Own Fleet (₹0 rider payout)
    await database.insert_one("customer_orders", {
        "_id": "ord-ksg-real-1",
        "code": "QP9001",
        "userId": "usr-ksg-vip",
        "customer": {"id": "usr-ksg-vip", "name": "Aman Gupta", "phone": "+919899887766"},
        "partner": {"id": "prt-ksg-1", "name": "Soron Laundry Hub", "city": "Kasganj"},
        "partnerId": "prt-ksg-1",
        "address": {"city": "Kasganj", "pincode": "207123"},
        "status": "delivered",
        "paymentMode": "online",
        "paymentStatus": "paid",
        "usesOwnRiders": True,
        "totals": {"itemsTotal": 500, "deliveryFee": 0, "platformFee": 15, "gst": 0, "grandTotal": 515},
        "createdAt": "2026-12-26T12:00:00Z",
    })
    # Synthetic test customer MUST be excluded from GMV
    await database.insert_one("customer_orders", {
        "_id": "QP-8BD3",
        "code": "QP-8BD3",
        "customer": {"name": "Test Customer"},
        "address": {"city": "Kasganj", "pincode": "207123"},
        "status": "delivered",
        "paymentMode": "online",
        "paymentStatus": "paid",
        "totals": {"grandTotal": 9999},
        "createdAt": "2026-12-26T12:05:00Z",
    })

    app = create_app()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        cmd_resp = await client.get("/api/admin/cities/command?state=Uttar+Pradesh", headers=headers)
        assert cmd_resp.status_code == 200, cmd_resp.text
        cmd = cmd_resp.json()
        assert cmd["kpis"]["city_gmv"]["value"] == 515.0  # Real GMV only (excludes QP-8BD3 9999)
        assert cmd["leaderboards"]["partners"][0]["name"] == "Soron Laundry Hub"
        assert cmd["leaderboards"]["customers"][0]["name"] == "Aman Gupta"
        assert cmd["leaderboards"]["riders"][0]["name"] == "Rahul Captain"

        deep = await client.get("/api/admin/cities/city-ksg-test/360", headers=headers)
        assert deep.status_code == 200, deep.text
        d_body = deep.json()
        assert d_body["city"]["financials"]["grossRevenue"] == 515.0
        assert d_body["leaderboards"]["partners"][0]["gmv"] == 515.0
        assert d_body["leaderboards"]["customers"][0]["spend"] == 515.0

        for kpi_key in [
            "operating_states_cities",
            "serviceable_pincodes",
            "city_gmv",
            "city_margin",
            "city_partners",
            "city_fleet",
        ]:
            kr = await client.get(f"/api/admin/cities/kpi/{kpi_key}", headers=headers)
            assert kr.status_code == 200, f"Cities KPI {kpi_key} failed: {kr.text}"
            assert kr.json()["ok"] is True


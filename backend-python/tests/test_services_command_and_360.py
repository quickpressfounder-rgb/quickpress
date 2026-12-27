"""Verification tests for Services Command Center, KPI Drilldowns, Leaderboards & Service 360°."""

from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus
from app.services.services_analytics_service import (
    SERVICES_KPI_META,
    build_services_command_dataset,
    get_service_360_detail,
    get_services_kpi_drilldown,
)


async def _admin_headers() -> dict[str, str]:
    admin = await user_repository.create(
        User(
            id="adm-svc-test",
            firebase_uid="uid-adm-svc-test",
            role=Role.admin,
            phone="+919999900000",
            email="adm-svc-test@withquickpress.com",
            display_name="Services Test Admin",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    token, _ = create_access_token(admin.id, admin.role.value)
    return {"Authorization": f"Bearer {token}"}


async def _seed_services_fixture():
    for col in (
        "admin_categories",
        "admin_services",
        "admin_deleted_services",
        "partner_profiles",
        "admin_partners",
        "partners",
        "users",
        "partner_services",
        "rider_profiles",
        "riders",
        "customer_orders",
        "order_financials",
        "order_settlements",
        "rides",
        "order_reviews",
        "partner_reviews",
        "admin_cities",
    ):
        await database.delete_many(col, {})
    await database.insert(
        "admin_categories",
        {"_id": "cat-dc", "id": "cat-dc", "name": "Dry Clean", "slug": "dry-clean", "status": "Active"},
    )
    await database.insert(
        "admin_categories",
        {"_id": "cat-shoe", "id": "cat-shoe", "name": "Shoes Clean", "slug": "shoes-clean", "status": "Active"},
    )
    await database.insert(
        "admin_services",
        {
            "_id": "s-shirt",
            "id": "s-shirt",
            "name": "Shirt hai",
            "categoryId": "cat-dc",
            "category": "Dry Clean",
            "unit": "pc",
            "price": 29.0,
            "turnaroundHours": 24,
            "status": "Active",
        },
    )
    await database.insert(
        "partner_profiles",
        {
            "_id": "PRT-156115",
            "id": "PRT-156115",
            "partnerId": "PRT-156115",
            "businessName": "LUNDARY KING",
            "city": "Kasganj",
            "pincode": "207123",
            "status": "active",
            "commissionRate": 18,
            "rating": 4.9,
        },
    )
    await database.insert(
        "partner_profiles",
        {
            "_id": "PRT-KAS-01",
            "id": "PRT-KAS-01",
            "partnerId": "PRT-KAS-01",
            "businessName": "QuickPress Express",
            "city": "Kasganj",
            "pincode": "207123",
            "status": "active",
            "commissionRate": 18,
            "rating": 4.8,
        },
    )
    await database.insert(
        "partner_services",
        {
            "_id": "psvc_PRT-156115_6ca56e6d",
            "id": "psvc_PRT-156115_6ca56e6d",
            "partnerId": "PRT-156115",
            "masterServiceId": "s-shirt",
            "name": "Shirt hai",
            "category": "Dry Clean",
            "categoryId": "cat-dc",
            "price": 29.0,
            "unit": "pc",
            "turnaroundHours": 24,
            "enabled": True,
        },
    )
    await database.insert(
        "rider_profiles",
        {
            "_id": "RDR-KAS-01",
            "id": "RDR-KAS-01",
            "riderId": "CAP-KAS-01",
            "code": "CAP-KAS-01",
            "name": "Rahul Kumar",
            "phone": "9258730561",
            "vehicleType": "Motorcycle",
            "vehicleNumber": "UP-87-AB-1234",
            "rating": 5.0,
            "isOnline": True,
        },
    )
    await database.insert(
        "rider_profiles",
        {
            "_id": "RDR-KAS-02",
            "id": "RDR-KAS-02",
            "riderId": "CAP-KAS-02",
            "code": "CAP-KAS-02",
            "name": "Sunil Kumar",
            "phone": "9258730562",
            "vehicleType": "Scooter",
            "vehicleNumber": "UP-87-XY-5555",
            "rating": 4.8,
            "isOnline": False,
        },
    )

    # Order 1: Paid delivered Shirt hai (4 pcs) with variant hyphenated ID & pickup+delivery rides
    await database.insert(
        "customer_orders",
        {
            "_id": "ord-QP2001",
            "id": "ord-QP2001",
            "code": "QP2001",
            "status": "delivered",
            "paymentMode": "online",
            "paymentStatus": "paid",
            "payment": {"paid": True, "status": "paid"},
            "customer": {"id": "cust-1", "name": "Aman Sharma", "phone": "9811111111"},
            "partner": {"id": "PRT-156115", "name": "LUNDARY KING", "city": "Kasganj"},
            "pickupAddress": {"city": "Kasganj", "pincode": "207123", "line": "Soron Gate"},
            "totals": {"grandTotal": 200.0, "itemsTotal": 116.0},
            "financialSnapshot": {"grandTotal": 200.0, "itemsSubtotal": 116.0, "commission": 21.0, "partnerPayout": 135.0, "riderPayout": 44.0},
            "items": [{"id": "psvc-prt-156115-6ca56e6d", "masterServiceId": "psvc-prt-156115-6ca56e6d", "name": "Shirt hai", "qty": 4, "unit": "pc", "price": 29, "subtotal": 116}],
            "rider": {"id": "CAP-KAS-01", "name": "Rahul Kumar", "phone": "9258730561"},
            "createdAt": "2026-12-26T10:00:00Z",
        },
    )
    await database.insert(
        "rides",
        {
            "_id": "ride-pk-ord-QP2001",
            "id": "ride-pk-ord-QP2001",
            "orderId": "ord-QP2001",
            "orderCode": "QP2001",
            "rideType": "pickup",
            "riderId": "RDR-KAS-01",
            "status": "COMPLETED",
            "payableAmount": 22.0,
        },
    )
    await database.insert(
        "rides",
        {
            "_id": "ride-dl-ord-QP2001",
            "id": "ride-dl-ord-QP2001",
            "orderId": "ord-QP2001",
            "orderCode": "QP2001",
            "rideType": "delivery",
            "riderId": "RDR-KAS-01",
            "status": "COMPLETED",
            "payableAmount": 22.0,
        },
    )
    await database.insert(
        "order_reviews",
        {
            "_id": "rev-1",
            "orderId": "ord-QP2001",
            "orderCode": "QP2001",
            "partnerId": "PRT-156115",
            "riderId": "RDR-KAS-01",
            "storeRating": 5,
            "storeFeedback": "Crisp ironing",
            "createdAt": "2026-12-26T12:00:00Z",
        },
    )

    # Order 2: Same customer repeats + buys Multi-Item (Shirt hai + Order-Recorded Dry Cleaning) in Etah 207001
    await database.insert(
        "customer_orders",
        {
            "_id": "ord-QP2002",
            "id": "ord-QP2002",
            "code": "QP2002",
            "status": "delivered",
            "paymentMode": "cod",
            "paymentStatus": "paid",
            "payment": {"paid": True, "status": "paid"},
            "customer": {"id": "cust-1", "name": "Aman Sharma", "phone": "9811111111"},
            "partner": {"id": "PRT-KAS-01", "name": "QuickPress Express", "city": "Kasganj"},
            "pickupAddress": {"city": "Kasganj", "pincode": "207123", "line": "Nadrai Gate"},
            "totals": {"grandTotal": 400.0, "itemsTotal": 400.0},
            "financialSnapshot": {"grandTotal": 400.0, "itemsSubtotal": 400.0, "commission": 72.0, "partnerPayout": 288.0, "riderPayout": 40.0},
            "items": [
                {"id": "s-shirt", "masterServiceId": "s-shirt", "name": "Shirt hai", "qty": 2, "unit": "pc", "price": 50, "subtotal": 100},
                {"id": "srv_lk_3", "masterServiceId": "srv_lk_3", "name": "Dry Cleaning", "qty": 1, "unit": "set", "price": 300, "subtotal": 300},
            ],
            "rider": {"id": "CAP-KAS-02", "name": "Sunil Kumar", "phone": "9258730562"},
            "createdAt": "2026-12-26T14:00:00Z",
        },
    )

    # Order 3: Cancelled & Synthetic order must never inflate GMV or counts
    await database.insert(
        "customer_orders",
        {
            "_id": "ord-QP2003",
            "id": "ord-QP2003",
            "code": "QP2003",
            "status": "cancelled",
            "paymentMode": "cod",
            "paymentStatus": "unpaid",
            "customer": {"id": "cust-2", "name": "Riya Verma", "phone": "9822222222"},
            "partner": {"id": "PRT-156115", "name": "LUNDARY KING", "city": "Kasganj"},
            "pickupAddress": {"city": "Etah", "pincode": "207001", "line": "Civil Lines"},
            "totals": {"grandTotal": 999.0},
            "items": [{"id": "srv-lk-3", "name": "Dry Cleaning", "qty": 3, "unit": "set", "price": 333, "subtotal": 999}],
            "createdAt": "2026-12-26T15:00:00Z",
        },
    )
    await database.insert(
        "customer_orders",
        {
            "_id": "ord-QP-8BD3",
            "id": "ord-QP-8BD3",
            "code": "QP-8BD3",
            "status": "delivered",
            "customer": {"id": "cust-synth", "name": "Test Customer"},
            "totals": {"grandTotal": 5000.0},
            "items": [{"name": "Dry Cleaning", "qty": 50, "price": 100, "subtotal": 5000}],
            "createdAt": "2026-12-26T16:00:00Z",
        },
    )


@pytest.mark.asyncio
async def test_services_command_unifies_catalog_orders_and_leaderboards():
    await _seed_services_fixture()

    cmd = await build_services_command_dataset()
    sm = cmd["summary"]

    # Master ("Shirt hai") + Order-Recorded ("Dry Cleaning") unified across slug variants = 2 services
    assert sm["totalServices"] == 2
    assert sm["masterServices"] == 1
    assert sm["recordedUnlinkedServices"] == 1

    # Total GMV = 200 (QP2001) + 400 (QP2002) = 600.0 (cancelled 999 & synthetic 5000 excluded)
    assert sm["serviceGmv"] == 600.0
    # Units sold across non-cancelled/non-refunded orders = 4 + (2 + 1) = 7
    assert sm["unitsSold"] == 7.0
    # Unique customer = cust-1 (Aman Sharma ordered twice -> 100% repeat; Riya Verma ordered once)
    assert sm["uniqueCustomers"] == 2
    assert sm["repeatCustomers"] == 1

    # Top Selling Area PIN = 207123 · Kasganj (₹600)
    assert cmd["leaderboards"]["topAreasPincodes"][0]["pincode"] == "207123"
    assert cmd["leaderboards"]["topAreasPincodes"][0]["gmv"] == 600.0

    # Top Partner in Services = PRT-KAS-01 (₹400) over PRT-156115 (₹200)
    assert cmd["leaderboards"]["topPartners"][0]["partnerId"] == "PRT-KAS-01"

    # Proportional allocation on multi-item QP2002:
    # Shirt hai = 200 + (100/400 * 400 = 100) = 300.0; Dry Cleaning = 300.0
    by_name = {s["name"]: s for s in cmd["services"]}
    assert by_name["Shirt hai"]["financials"]["grossRevenue"] == 300.0
    assert by_name["Shirt hai"]["unitsSold"] == 6.0
    assert by_name["Dry Cleaning"]["financials"]["grossRevenue"] == 300.0
    assert by_name["Dry Cleaning"]["sourceType"] == "Order Recorded"
    assert by_name["Dry Cleaning"]["canPromoteToMaster"] is True


@pytest.mark.asyncio
async def test_service_360_customer_rider_area_and_kpis():
    await _seed_services_fixture()

    detail = await get_service_360_detail("Shirt hai")
    assert detail["uniqueCustomersCount"] == 1
    assert detail["repeatCustomersCount"] == 1
    assert detail["customerLeaderboard"][0]["name"] == "Aman Sharma"
    assert detail["customerLeaderboard"][0]["unitsBought"] == 6.0

    # Rahul Kumar canonicalized across RDR-KAS-01 + CAP-KAS-01 + Leg1 & Leg2 rides (1 order, 2 legs)
    riders = {r["riderId"]: r for r in detail["assignedRiders"]}
    assert "RDR-KAS-01" in riders
    assert riders["RDR-KAS-01"]["pickupLegs"] == 1
    assert riders["RDR-KAS-01"]["deliveryLegs"] == 1
    assert riders["RDR-KAS-01"]["earningsForThisService"] == 44.0
    assert len(detail["reviews"]) == 1

    # Verify all 8 KPI drilldowns respond cleanly
    for kpi_key in SERVICES_KPI_META:
        drill = await get_services_kpi_drilldown(kpi_key)
        assert drill["ok"] is True
        assert drill["kpiKey"] == kpi_key


@pytest.mark.asyncio
async def test_services_api_routes_and_promote_recorded():
    await _seed_services_fixture()
    headers = await _admin_headers()
    test_app = create_app()
    async with AsyncClient(transport=ASGITransport(app=test_app), base_url="http://test") as client:
        r_cmd = await client.get("/api/admin/services/command", headers=headers)
        assert r_cmd.status_code == 200
        assert r_cmd.json()["summary"]["serviceGmv"] == 600.0

        r_kpi = await client.get("/api/admin/services/kpi/top_area_pin", headers=headers)
        assert r_kpi.status_code == 200
        assert r_kpi.json()["rows"][0]["pincode"] == "207123"

        r_360 = await client.get("/api/admin/services/rec-dry-cleaning/360", headers=headers)
        assert r_360.status_code == 200
        assert r_360.json()["name"] == "Dry Cleaning"

        r_promote = await client.post(
            "/api/admin/services/promote-recorded",
            headers=headers,
            json={"name": "Dry Cleaning", "category": "Dry Clean", "unit": "set", "price": 300, "syncToPartners": True},
        )
        assert r_promote.status_code == 201
        assert r_promote.json()["alreadyMaster"] is False

        # After promotion, Dry Cleaning becomes Master Catalog
        r_after = await client.get("/api/admin/services/command", headers=headers)
        by_name = {s["name"]: s for s in r_after.json()["services"]}
        assert by_name["Dry Cleaning"]["sourceType"] == "Master Catalog"
        assert by_name["Dry Cleaning"]["financials"]["grossRevenue"] == 300.0

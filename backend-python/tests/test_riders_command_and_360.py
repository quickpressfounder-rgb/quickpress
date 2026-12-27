"""Tests for Riders & Own-Fleet Command Center, 6 KPIs, Request History & Rider 360°."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import uuid

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus
from app.services.riders_analytics_service import (
    RIDERS_KPI_META,
    build_riders_command_dataset,
    get_rider_requests_history,
    get_riders_kpi_drilldown,
)

IST = timezone(timedelta(hours=5, minutes=30))


async def _admin_headers() -> dict[str, str]:
    admin = await user_repository.create(
        User(
            id=f"rdr-adm-{uuid.uuid4().hex[:8]}",
            firebase_uid=f"uid-{uuid.uuid4().hex[:8]}",
            role=Role.admin,
            phone=f"+9195{uuid.uuid4().int % 100_000_000:08d}",
            email=f"rdr-admin-{uuid.uuid4().hex[:6]}@withquickpress.com",
            display_name="Fleet Ops Admin",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    token, _ = create_access_token(admin.id, admin.role.value)
    return {"Authorization": f"Bearer {token}"}


async def _clear_rider_db():
    for col in (
        "rider_profiles",
        "admin_riders",
        "riders",
        "users",
        "customer_orders",
        "order_financials",
        "order_settlements",
        "rides",
        "rider_earnings_ledger",
        "rider_wallets",
        "rider_payouts",
        "financial_payout_disbursals",
        "rider_reviews",
        "order_reviews",
        "rider_support_tickets",
        "support_tickets",
        "admin_support_tickets",
        "rider_delivery_kits",
        "rider_approval_requests",
        "rider_wallet_transactions",
        "admin_wallet_transactions",
        "wallet_ledger",
        "partner_profiles",
        "admin_cities",
        "admin_audit_logs",
    ):
        await database.delete_many(col, {})


async def _seed_riders_fixture():
    await _clear_rider_db()
    now_ist = datetime.now(IST)
    today_iso = now_ist.isoformat()

    await database.insert_one("partner_profiles", {
        "_id": "PRT-156115",
        "id": "PRT-156115",
        "partnerId": "PRT-156115",
        "businessName": "LUNDARY KING",
        "city": "Kasganj",
        "pincode": "207123",
        "usesOwnRiders": True,
        "deliveryFleetMode": "partner_own_fleet",
    })

    # 1. Active QuickPress Captain + ghost duplicate doc (must merge cleanly, zero extra row)
    await database.insert_one("rider_profiles", {
        "_id": "RDR-KAS-01",
        "id": "RDR-KAS-01",
        "riderId": "CAP-KAS-01",
        "code": "CAP-KAS-01",
        "name": "Captain Rahul",
        "phone": "9258730561",
        "city": "Kasganj",
        "pincode": "207123",
        "vehicleType": "Motorcycle",
        "vehicleNumber": "UP-87-AB-1234",
        "status": "active",
        "isVerified": True,
        "isOnline": True,
        "riderType": "quickpress_fleet",
        "codLimit": 3000.0,
        "createdAt": "2026-12-01T10:00:00Z",
    })
    await database.insert_one("rider_profiles", {
        "_id": "CAP-RIDERS",
        "riderId": "CAP-RIDERS",
        "code": "CAP-RIDERS",
        "status": "offline",
    })
    await database.insert_one("rider_wallets", {
        "_id": "RDR-KAS-01",
        "riderId": "RDR-KAS-01",
        "balance": 350.0,
        "codCashInHand": 2700.0,
    })

    # 2. Partner Own-Fleet Store Staff under PRT-156115
    await database.insert_one("rider_profiles", {
        "_id": "own-PRT-156115-01",
        "id": "own-PRT-156115-01",
        "riderId": "own-PRT-156115-01",
        "name": "Ram Store Rider",
        "phone": "+919900110011",
        "city": "Kasganj",
        "pincode": "207123",
        "vehicleType": "Store Bike",
        "vehicleNumber": "Own Fleet",
        "status": "active",
        "isVerified": True,
        "isOnline": True,
        "riderType": "partner_own_fleet",
        "employerPartnerId": "PRT-156115",
        "employerPartnerName": "LUNDARY KING",
        "createdAt": "2026-12-05T10:00:00Z",
    })

    # 3. Pending Captain with pendingChangeRequest
    await database.insert_one("rider_profiles", {
        "_id": "RDR-PEND-02",
        "id": "RDR-PEND-02",
        "riderId": "CAP-PEND-02",
        "name": "Amit Pending",
        "phone": "9888888888",
        "city": "Etah",
        "pincode": "207001",
        "vehicleType": "EV / Electric",
        "vehicleNumber": "UP-87-EV-9999",
        "status": "pending",
        "isVerified": False,
        "resubmitted": True,
        "resubmittedAt": today_iso,
        "pendingChangeRequest": {
            "id": "pcr_test_01",
            "requestedValues": {"vehicleNumber": "UP-87-EV-8888"},
            "reason": "New RC issued",
            "requestedAt": today_iso,
        },
        "createdAt": today_iso,
    })

    # Orders: Today Captain trip (₹95 earning via ledger) + Own-Fleet trip (must stay ₹0 payout) + Synthetic excluded
    await database.insert_one("customer_orders", {
        "_id": "ord-R1",
        "id": "ord-R1",
        "code": "QP9001",
        "status": "delivered",
        "paymentMode": "cod",
        "paymentStatus": "paid",
        "payment": {"paid": True, "status": "paid"},
        "customer": {"id": "c-1", "name": "Ravi"},
        "partner": {"id": "PRT-156115", "name": "LUNDARY KING"},
        "rider": {"id": "CAP-KAS-01", "name": "Captain Rahul", "phone": "9258730561"},
        "distanceKm": 4.2,
        "totals": {"grandTotal": 500.0},
        "financialSnapshot": {"grandTotal": 500.0, "commission": 90.0, "partnerPayout": 315.0, "riderPayout": 95.0},
        "createdAt": today_iso,
    })
    await database.insert_one("rider_earnings_ledger", {
        "_id": "rel-1",
        "order_id": "ord-R1",
        "rider_id": "RDR-KAS-01",
        "trip_type": "ROUND_TRIP",
        "final_earning": 95.0,
        "deduction": 0.0,
    })
    await database.insert_one("customer_orders", {
        "_id": "ord-R2",
        "id": "ord-R2",
        "code": "QP9002",
        "status": "delivered",
        "usesOwnRiders": True,
        "deliveryFleetMode": "partner_own_fleet",
        "ownRiderStaff": {"id": "own-PRT-156115-01", "name": "Ram Store Rider"},
        "paymentMode": "online",
        "paymentStatus": "paid",
        "payment": {"paid": True, "status": "paid"},
        "customer": {"id": "c-2", "name": "Sita"},
        "partner": {"id": "PRT-156115", "name": "LUNDARY KING"},
        "totals": {"grandTotal": 300.0},
        "createdAt": today_iso,
    })
    await database.insert_one("customer_orders", {
        "_id": "ord-QP-8BD3",
        "code": "QP-8BD3",
        "status": "delivered",
        "customer": {"name": "Test Customer"},
        "rider": {"id": "CAP-KAS-01"},
        "totals": {"grandTotal": 9999.0},
        "createdAt": today_iso,
    })
    await database.insert_one("rider_reviews", {
        "_id": "rrv-1",
        "orderId": "ord-R1",
        "orderCode": "QP9001",
        "riderId": "RDR-KAS-01",
        "rating": 5,
        "comment": "Super fast",
        "createdAt": today_iso,
    })
    await database.insert_one("rider_support_tickets", {
        "_id": "TKT-1",
        "riderId": "RDR-KAS-01",
        "subject": "Bridge detour",
        "status": "Open",
        "createdAt": today_iso,
    })
    await database.insert_one("rider_delivery_kits", {
        "_id": "kit-1",
        "riderId": "RDR-KAS-01",
        "kitName": "Starter Kit",
        "payment": {"status": "PAID"},
    })


@pytest.mark.asyncio
async def test_riders_command_cohorts_and_all_6_kpis():
    await _seed_riders_fixture()
    cmd = await build_riders_command_dataset()
    sm = cmd["summary"]

    # Ghost "CAP-RIDERS" skipped -> exactly 3 deduplicated real riders
    assert sm["totalRiders"] == 3
    assert sm["captainsCount"] == 2
    assert sm["ownFleetCount"] == 1
    assert sm["onlineCount"] == 2
    assert sm["todayEarnings"] == 95.0
    assert sm["lifetimePayout"] == 95.0
    assert sm["codOverLimitCount"] == 1  # 2700 >= 3000*0.85

    cohorts = {c["key"]: c for c in cmd["cohorts"]["fleetComparison"]}
    assert cohorts["quickpress_fleet"]["count"] == 2
    assert cohorts["quickpress_fleet"]["lifetimeEarnings"] == 95.0
    assert cohorts["partner_own_fleet"]["count"] == 1
    assert cohorts["partner_own_fleet"]["lifetimeEarnings"] == 0.0

    # All 6 KPIs respond cleanly
    for k in RIDERS_KPI_META:
        res = await get_riders_kpi_drilldown(k)
        assert res["ok"] is True
        assert res["kpiKey"] == k

    # Filter fleet=partner_own_fleet isolates Ram Store Rider
    own_only = await build_riders_command_dataset(fleet="partner_own_fleet")
    assert len(own_only["riders"]) == 1
    assert own_only["riders"][0]["riderId"] == "own-PRT-156115-01"


@pytest.mark.asyncio
async def test_rider_360_real_earnings_reviews_block_and_change_request_history():
    await _seed_riders_fixture()
    headers = await _admin_headers()
    test_app = create_app()
    async with AsyncClient(transport=ASGITransport(app=test_app), base_url="http://test") as client:
        # Check /riders/command + /360 for Rahul & Own-Fleet Ram
        r_360 = await client.get("/api/admin/riders/RDR-KAS-01/360", headers=headers)
        assert r_360.status_code == 200
        d = r_360.json()
        assert d["profile"]["id"] == "CAP-KAS-01"
        assert d["profile"]["name"] == "Captain Rahul"
        assert d["overview"]["lifetimeEarnings"] == 95.0
        assert d["overview"]["todayEarnings"] == 95.0
        assert len(d["reviews"]) == 1
        assert len(d["complaints"]) == 1
        assert len(d["deliveryKits"]) == 1

        r_own = await client.get("/api/admin/riders/own-PRT-156115-01/360", headers=headers)
        assert r_own.status_code == 200
        assert r_own.json()["profile"]["id"] == "own-PRT-156115-01"
        assert r_own.json()["profile"]["name"] == "Ram Store Rider"
        assert r_own.json()["overview"]["lifetimeEarnings"] == 0.0
        assert r_own.json()["profile"]["employerPartnerName"] == "LUNDARY KING"

        # Approve change request on RDR-PEND-02 & verify immutable history retains it
        r_cr = await client.post("/api/admin/riders/RDR-PEND-02/change-request/approve", headers=headers)
        assert r_cr.status_code == 200
        assert r_cr.json()["applied"]["vehicleNumber"] == "UP-87-EV-8888"

        # Block & Unblock rider with session revocation
        r_blk = await client.post("/api/admin/riders/RDR-PEND-02/block", headers=headers, json={"reason": "Test block"})
        assert r_blk.status_code == 200
        r_unblk = await client.post("/api/admin/riders/RDR-PEND-02/unblock", headers=headers)
        assert r_unblk.status_code == 200

        hist = await get_rider_requests_history(rider_id="RDR-PEND-02")
        assert hist["counts"]["total"] >= 3
        actions = [it["requestType"] for it in hist["items"]]
        assert "fleet_block" in actions
        assert "fleet_unblock" in actions


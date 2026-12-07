"""Security & lifecycle regression tests for the Rider/Captain registration & approval gate."""

from __future__ import annotations

import uuid

import pytest
from fastapi.testclient import TestClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus


@pytest.fixture()
def client():
    with TestClient(create_app()) as test_client:
        yield test_client


async def _create_rider_user(*, phone: str | None = None, status: UserStatus = UserStatus.pending) -> User:
    actual_phone = phone or f"+9191{uuid.uuid4().int % 100_000_000:08d}"
    return await user_repository.create(
        User(
            id=str(uuid.uuid4()),
            firebase_uid=f"uid-{uuid.uuid4().hex[:8]}",
            role=Role.rider,
            phone=actual_phone,
            email=None,
            display_name="",
            photo_url=None,
            status=status,
            is_verified=False,
            is_onboarded=False,
        )
    )


def _auth_header(user: User) -> dict[str, str]:
    token, _ = create_access_token(user.id, user.role.value)
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.anyio
async def test_unregistered_rider_is_blocked_from_operational_endpoints_and_cannot_upsert_online(client):
    rider = await _create_rider_user()
    headers = _auth_header(rider)

    me_res = client.get("/api/auth/me", headers=headers)
    assert me_res.status_code == 200
    me = me_res.json()
    assert me["status"] == "not_registered"
    assert me["isOnboarded"] is False
    assert me["isVerified"] is False

    check_res = client.get(f"/api/rider/auth/check-registered?phone={rider.phone}")
    assert check_res.status_code == 200
    assert check_res.json()["isRegistered"] is False
    assert check_res.json()["status"] == "not_registered"

    # Calling /online must NOT create a profile or return 200
    online_res = client.post("/api/rider/online", json={"isOnline": True}, headers=headers)
    assert online_res.status_code == 403
    assert "RIDER_NOT_REGISTERED" in online_res.json()["detail"]

    created_prof = await database.find_one("rider_profiles", {"userId": rider.id})
    assert created_prof is None

    for path in (
        "/api/rider/dashboard",
        "/api/rider/offers",
        "/api/rider/orders",
        "/api/rider/wallet",
        "/api/rider/incentives",
        "/api/rider/analytics",
        "/api/rider/leaderboard",
    ):
        res = client.get(path, headers=headers)
        assert res.status_code == 403, f"Unregistered rider reached {path}"

    # Pre-approval support/verification endpoints remain accessible
    assert client.get("/api/rider/verification-status", headers=headers).status_code == 200
    assert client.get("/api/rider/guidelines", headers=headers).status_code == 200


@pytest.mark.anyio
async def test_pending_and_rejected_riders_remain_locked_while_approved_rider_preserves_status_offline(client):
    rider = await _create_rider_user()
    headers = _auth_header(rider)
    rider_id = f"CAP-{uuid.uuid4().hex[:6].upper()}"

    await database.insert(
        "rider_profiles",
        {
            "_id": rider_id,
            "riderId": rider_id,
            "userId": rider.id,
            "phone": rider.phone,
            "fullName": "Amit Kumar",
            "city": "Kasganj",
            "status": "pending",
            "kycStatus": "pending",
            "isOnboarded": True,
            "isVerified": False,
        },
    )

    me_pending = client.get("/api/auth/me", headers=headers).json()
    assert me_pending["status"] == "pending_verification"
    assert me_pending["isOnboarded"] is True
    assert me_pending["isVerified"] is False

    res_pending = client.post("/api/rider/online", json={"isOnline": True}, headers=headers)
    assert res_pending.status_code == 403
    assert "RIDER_PENDING_APPROVAL" in res_pending.json()["detail"]

    # Rejected state blocks operational routes
    await database.update(
        "rider_profiles",
        {"_id": rider_id},
        {"status": "rejected", "kycStatus": "rejected", "rejectionReason": "Blurry RC"},
    )
    me_rejected = client.get("/api/auth/me", headers=headers).json()
    assert me_rejected["status"] == "rejected"
    assert me_rejected["isVerified"] is False

    res_rejected = client.get("/api/rider/dashboard", headers=headers)
    assert res_rejected.status_code == 403
    assert "RIDER_REJECTED" in res_rejected.json()["detail"]

    # Approved state unlocks operational routes and keeps approval status intact when offline
    await database.update(
        "rider_profiles",
        {"_id": rider_id},
        {"status": "active", "kycStatus": "verified", "isVerified": True, "isApproved": True},
    )
    me_active = client.get("/api/auth/me", headers=headers).json()
    assert me_active["status"] == "active"
    assert me_active["isVerified"] is True

    on_res = client.post("/api/rider/online", json={"isOnline": True}, headers=headers)
    assert on_res.status_code == 200
    assert on_res.json()["isOnline"] is True

    off_res = client.post("/api/rider/online", json={"isOnline": False}, headers=headers)
    assert off_res.status_code == 200
    assert off_res.json()["isOnline"] is False

    prof_after = await database.find_one("rider_profiles", {"_id": rider_id})
    assert prof_after is not None
    assert prof_after["status"] == "active"
    assert prof_after["liveState"] == "offline"
    assert prof_after["isOnline"] is False


@pytest.mark.anyio
async def test_suspended_rider_blocked_and_public_simulate_approve_removed(client):
    # Public anonymous simulate-admin-approve must fail (401/403/404)
    anon_sim = client.post("/api/rider/verification/simulate-admin-approve", json={"riderId": "CAP-123"})
    assert anon_sim.status_code in (401, 403, 404)

    rider = await _create_rider_user(status=UserStatus.suspended)
    headers = _auth_header(rider)
    rider_id = f"CAP-{uuid.uuid4().hex[:6].upper()}"
    await database.insert(
        "rider_profiles",
        {
            "_id": rider_id,
            "riderId": rider_id,
            "userId": rider.id,
            "phone": rider.phone,
            "status": "suspended",
            "kycStatus": "verified",
            "isOnboarded": True,
            "isVerified": True,
        },
    )

    assert client.post("/api/rider/online", json={"isOnline": True}, headers=headers).status_code == 403
    assert client.get("/api/rider/dashboard", headers=headers).status_code == 403


@pytest.mark.anyio
async def test_rider_registration_does_not_overwrite_customer_user_row(client):
    shared_phone = f"+9192{uuid.uuid4().int % 100_000_000:08d}"
    cust_user = await user_repository.create(
        User(
            id=str(uuid.uuid4()),
            firebase_uid=f"uid-{uuid.uuid4().hex[:8]}",
            role=Role.customer,
            phone=shared_phone,
            email=None,
            display_name="Existing Customer",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )

    reg_res = client.post(
        "/api/rider/auth/registration",
        json={
            "payload": {
                "phone": shared_phone,
                "fullName": "Captain Applicant",
                "city": "",
            }
        },
    )
    assert reg_res.status_code in (200, 400)

    customer_doc = await database.find_one("users", {"_id": cust_user.id})
    assert customer_doc is not None
    assert customer_doc["role"] == "customer"
    assert customer_doc["display_name"] == "Existing Customer"


@pytest.mark.anyio
async def test_rider_rate_card_and_honest_zero_analytics(client):
    rider = await _create_rider_user()
    headers = _auth_header(rider)
    rider_id = f"CAP-{uuid.uuid4().hex[:6].upper()}"

    await database.insert(
        "rider_profiles",
        {
            "_id": rider_id,
            "riderId": rider_id,
            "userId": rider.id,
            "phone": rider.phone,
            "fullName": "Neha Captain",
            "city": "Aligarh",
            "status": "active",
            "kycStatus": "verified",
            "isOnboarded": True,
            "isVerified": True,
        },
    )

    rc_res = client.get("/api/rider/rate-card", headers=headers)
    assert rc_res.status_code == 200
    rc = rc_res.json()
    assert rc["ok"] is True
    assert rc["city"] == "Aligarh"
    assert rc["commissionPct"] == 0.0
    assert rc["baseFare"] > 0

    analytics_res = client.get("/api/rider/analytics/summary?period=today", headers=headers)
    assert analytics_res.status_code == 200
    an = analytics_res.json()
    assert an["tripsCompleted"] == 0
    assert an["totalEarnings"] == 0.0
    assert an["acceptanceRate"] == 0.0
    assert an["avgDeliveryMinutes"] == 0.0
    assert an["customerRating"] == 0.0


"""Zero-Bypass Geofence, Exact Customer/Partner Address Separation, Ride Exclusion & Admin Alert Tests."""

from __future__ import annotations

import uuid

import pytest
from fastapi.testclient import TestClient

from app.core.security import create_access_token
from app.db.client import database
from app.models.user import User, Role
from app.main import app
from app.services import order_lifecycle as lifecycle
from app.services.geofence_guard_service import (
    FINANCIAL_ANOMALIES_COLLECTION,
    is_ride_excluded_from_stats,
)
from app.services.smart_2ride_engine import RIDES_COLLECTION, create_otp_record


def _auth(user: User) -> dict[str, str]:
    token, _ = create_access_token(user.id, user.role.value)
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_to_rider_delivery_preserves_distinct_customer_and_partner_coords_and_addresses():
    """Verify Customer vs Partner addresses and coordinates are never swapped or cloned on pickup or delivery legs."""
    pickup_order = {
        "_id": "ord-addr-check-1",
        "code": "QP-ADDR-01",
        "status": "rider_assigned",
        "customerName": "Anil Customer",
        "customer": {"id": "cust-1", "name": "Anil Customer", "phone": "+919800001111"},
        "partnerId": "prt-addr-1",
        "partner": {
            "id": "prt-addr-1",
            "name": "Royal Steam Laundry",
            "address": "Shop 14, Soron Gate Market, Kasganj",
            "latitude": 27.8065,
            "longitude": 78.6425,
        },
        "address": {
            "line": "House 88, Civil Lines",
            "city": "Kasganj",
            "latitude": 27.8250,
            "longitude": 78.6610,
        },
    }

    pk_dto = lifecycle.to_rider_delivery(pickup_order)
    assert pk_dto["taskType"] == "pickup"
    assert pk_dto["customerAddress"] == "House 88, Civil Lines, Kasganj"
    assert pk_dto["pickupAddress"] == "House 88, Civil Lines, Kasganj"
    assert pk_dto["partnerAddress"] == "Shop 14, Soron Gate Market, Kasganj"
    assert pk_dto["pickupCoords"] == {"lat": 27.8250, "lng": 78.6610}
    assert pk_dto["customerCoords"] == {"lat": 27.8250, "lng": 78.6610}
    assert pk_dto["dropCoords"] == {"lat": 27.8065, "lng": 78.6425}
    assert pk_dto["partnerCoords"] == {"lat": 27.8065, "lng": 78.6425}

    delivery_order = dict(pickup_order, status="out_for_delivery")
    dl_dto = lifecycle.to_rider_delivery(delivery_order)
    assert dl_dto["taskType"] == "delivery"
    assert dl_dto["pickupAddress"] == "Shop 14, Soron Gate Market, Kasganj"
    assert dl_dto["deliveryAddress"] == "House 88, Civil Lines, Kasganj"
    assert dl_dto["pickupCoords"] == {"lat": 27.8065, "lng": 78.6425}
    assert dl_dto["dropCoords"] == {"lat": 27.8250, "lng": 78.6610}
    assert dl_dto["partnerCoords"] == {"lat": 27.8065, "lng": 78.6425}
    assert dl_dto["customerCoords"] == {"lat": 27.8250, "lng": 78.6610}


@pytest.mark.asyncio
async def test_geofence_zero_bypass_excludes_ride_count_and_alerts_admin_with_rider_name():
    """Verify missing/zero/mock/far GPS cannot bypass, excludes ride count, and creates Admin Alert naming Rider."""
    tag = uuid.uuid4().hex[:6]
    rider_uid = f"usr-geo-rdr-{tag}"
    rider_id = f"CAP-GEO-{tag}"
    admin_uid = f"usr-geo-adm-{tag}"
    cust_uid = f"usr-geo-cst-{tag}"
    partner_id = f"prt-geo-{tag}"
    order_id = f"ord-geo-{tag}"
    order_code = f"QPGEO{tag.upper()}"
    rider_full_name = "Ramesh Captain Bypass"

    rider_user = User(id=rider_uid, phone=f"+919877{tag[:6]}", role=Role.rider, name=rider_full_name, city="Kasganj")
    admin_user = User(id=admin_uid, phone=f"+919888{tag[:6]}", role=Role.admin, name="Admin Ops", email="ops@withquickpress.com", city="Kasganj")

    await database.collection("users").insert_many([
        {"_id": rider_uid, "role": "rider", "name": rider_full_name, "city": "Kasganj"},
        {"_id": admin_uid, "role": "admin", "name": "Admin Ops", "email": "ops@withquickpress.com"},
        {"_id": cust_uid, "role": "customer", "name": "Seema Verma"},
    ])
    await database.collection("rider_profiles").insert_one({
        "_id": rider_id,
        "riderId": rider_id,
        "userId": rider_uid,
        "fullName": rider_full_name,
        "name": rider_full_name,
        "phone": rider_user.phone,
        "city": "Kasganj",
        "isOnline": True,
        "status": "active",
        "isVerified": True,
        "totalDeliveries": 0,
        "todayDeliveries": 0,
        "totalTrips": 0,
    })
    await database.collection("riders").insert_one({
        "user_id": rider_uid,
        "rider_id": rider_id,
        "name": rider_full_name,
        "phone": rider_user.phone,
        "status": "active",
        "is_online": True,
    })
    await database.collection("partner_profiles").insert_one({
        "_id": partner_id,
        "partnerId": partner_id,
        "businessName": "Soron Market DryClean",
        "address": "Soron Gate, Kasganj",
        "city": "Kasganj",
        "latitude": 27.8065,
        "longitude": 78.6425,
    })
    await database.collection("customer_orders").insert_one({
        "_id": order_id,
        "code": order_code,
        "orderCode": order_code,
        "userId": cust_uid,
        "city": "Kasganj",
        "status": "rider_assigned",
        "customerName": "Seema Verma",
        "customer": {"id": cust_uid, "name": "Seema Verma", "phone": "+919800001122"},
        "partnerId": partner_id,
        "partner": {
            "id": partner_id,
            "name": "Soron Market DryClean",
            "address": "Soron Gate, Kasganj",
            "latitude": 27.8065,
            "longitude": 78.6425,
        },
        "address": {
            "line": "21 Circular Road",
            "city": "Kasganj",
            "latitude": 27.8250,
            "longitude": 78.6610,
        },
        "riderId": rider_id,
        "assignedRiderId": rider_id,
        "rider": {"id": rider_id, "name": rider_full_name},
        "pickupOtp": "4729",
        "deliveryOtp": "8391",
        "otp": {
            "pickup": create_otp_record("4729"),
            "handover": create_otp_record("1928"),
            "delivery": create_otp_record("8391"),
        },
    })
    await database.collection(RIDES_COLLECTION).insert_one({
        "_id": f"ride-pk-{order_id}",
        "orderId": order_id,
        "orderCode": order_code,
        "rideType": "pickup",
        "riderId": rider_id,
        "status": "ACCEPTED",
    })

    client = TestClient(app)

    try:
        # 1. Zero coordinates bypass attempt -> Rejected (400)
        res_zero = client.post(
            f"/api/rider/orders/{order_id}/pickup",
            headers=_auth(rider_user),
            json={"otp": "4729", "latitude": 0.0, "longitude": 0.0},
        )
        assert res_zero.status_code == 400, res_zero.text

        # 2. Missing GPS coordinates bypass attempt -> Rejected (400)
        res_missing = client.post(
            f"/api/rider/orders/{order_id}/pickup",
            headers=_auth(rider_user),
            json={"otp": "4729"},
        )
        assert res_missing.status_code == 400, res_missing.text
        assert "gps" in res_missing.json()["detail"].lower()

        # 3. Far-away coordinates (~2.7 km away) -> Rejected (400)
        res_far = client.post(
            f"/api/rider/orders/{order_id}/arrived",
            headers=_auth(rider_user),
            json={"latitude": 27.8000, "longitude": 78.6400},
        )
        assert res_far.status_code == 400, res_far.text
        assert "away" in res_far.json()["detail"].lower()

        # 4. Mock GPS bypass attempt -> Rejected (400)
        res_mock = client.post(
            f"/api/rider/orders/{order_id}/pickup",
            headers=_auth(rider_user),
            json={"otp": "4729", "latitude": 27.8250, "longitude": 78.6610, "isMock": True},
        )
        assert res_mock.status_code == 400, res_mock.text
        assert "mock" in res_mock.json()["detail"].lower()

        # 5. Order & Ride flagged as excluded from rider stats
        flagged_ord = await database.find_one("customer_orders", {"_id": order_id})
        assert is_ride_excluded_from_stats(flagged_ord) is True
        assert flagged_ord["geofenceBypassRiderName"] == rider_full_name

        # 6. Admin Alert exists naming the exact Rider (`Ramesh Captain Bypass`)
        geo_alerts = client.get("/api/finance-anomalies/geofence-alerts", headers=_auth(admin_user))
        assert geo_alerts.status_code == 200, geo_alerts.text
        alerts_list = geo_alerts.json()["alerts"]
        matching = [a for a in alerts_list if a.get("riderId") == rider_id]
        assert len(matching) >= 1
        assert matching[0]["riderName"] == rider_full_name
        assert rider_full_name in matching[0]["title"]
        assert order_code in matching[0]["description"]

        # Dashboard attentionAlerts also surfaces the named rider alert
        dash_res = client.get("/api/admin/dashboard", headers=_auth(admin_user))
        assert dash_res.status_code == 200
        dash_alerts = dash_res.json().get("attentionAlerts", [])
        assert any(rider_full_name in str(a.get("title", "")) for a in dash_alerts)

        # 7. Even if order later reaches DELIVERED status, excluded ride NEVER increments counts!
        await lifecycle.transition(order_id, lifecycle.DELIVERED, actor_id=rider_id, actor_role="rider", force=True)
        prof_doc = await database.find_one("rider_profiles", {"_id": rider_id})
        assert int(prof_doc.get("totalDeliveries") or 0) == 0

        profile_api = client.get("/api/rider/profile", headers=_auth(rider_user))
        assert profile_api.status_code == 200
        assert int(profile_api.json().get("totalTrips") or 0) == 0

        lb_api = client.get("/api/rider/leaderboard?period=today", headers=_auth(rider_user))
        assert lb_api.status_code == 200
        my_entry = [e for e in lb_api.json().get("leaderboard", []) if e.get("riderId") == rider_id]
        assert my_entry and my_entry[0]["trips"] == 0
        assert int((lb_api.json().get("myRank") or {}).get("trips") or 0) == 0

        hist_api = client.get("/api/rider/orders?scope=history", headers=_auth(rider_user))
        assert hist_api.status_code == 200
        hist_item = [h for h in hist_api.json() if h.get("id") == order_id]
        assert hist_item and hist_item[0]["outcome"] == "excluded"

        # 8. Admin resolves alert cleanly
        resolve_res = client.post(
            f"/api/finance-anomalies/{matching[0]['id']}/resolve",
            headers=_auth(admin_user),
        )
        assert resolve_res.status_code == 200
        assert resolve_res.json()["status"] == "RESOLVED"
    finally:
        await database.collection("customer_orders").delete_many({"_id": order_id})
        await database.collection(RIDES_COLLECTION).delete_many({"orderId": order_id})
        await database.collection(FINANCIAL_ANOMALIES_COLLECTION).delete_many({"riderId": rider_id})
        await database.collection("rider_profiles").delete_many({"_id": rider_id})
        await database.collection("riders").delete_many({"user_id": rider_uid})
        await database.collection("partner_profiles").delete_many({"_id": partner_id})
        await database.collection("users").delete_many({"_id": {"$in": [rider_uid, admin_uid, cust_uid]}})


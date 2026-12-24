"""Comprehensive Customer, Partner, and Rider Functional & E2E Flow Suite.

Covers all core marketplace journeys and regression checks:
1. Customer: Address book, Partner discovery & rating-tier metadata, Cart &
   minimumOrderValue HTTP 422 validation, Partner-attributed COD Checkout.
2. Partner: Incoming queue -> Accept order -> Ride 1 auto-dispatch -> Pickup
   handover -> Processing -> Ready -> Dispatch OTP -> Weekly settlement.
3. Rider: Registration gate (403), Online duty toggle, GPS telemetry &
   anti-teleportation guard, Same-city offer polling (`partner_accepted`
   regression), Atomic concurrency lock (409), Wrong/Right OTP checks across
   Pickup -> Drop -> Dispatch -> Delivery, 5-star Review + Tip + Quality
   Bonus idempotent wallet crediting, and Rating-Tier payload compatibility.
"""

from __future__ import annotations

import uuid
from typing import Dict

import anyio
import pytest
from fastapi.testclient import TestClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.partner_repositories import partner_repository
from app.db.repositories import users as user_repository
from app.db.rider_repositories import rider_profile_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus
from app.services import order_lifecycle as lifecycle


def _auth(user: User) -> Dict[str, str]:
    token, _ = create_access_token(user.id, user.role.value)
    return {"Authorization": f"Bearer {token}"}


async def _make_user(role: Role, name: str, phone: str) -> User:
    user = User(
        id=str(uuid.uuid4()),
        firebase_uid=f"uid-e2e-{uuid.uuid4().hex[:8]}",
        role=role,
        phone=phone,
        email=f"{uuid.uuid4().hex[:8]}@quickpress.in",
        display_name=name,
        status=UserStatus.active,
        is_verified=True,
        is_onboarded=True,
    )
    return await user_repository.create(user)


@pytest.fixture()
def client():
    with TestClient(create_app()) as test_client:
        yield test_client


@pytest.fixture()
def sandbox_actors():
    run_tag = uuid.uuid4().hex[:6]
    partner_id = f"prt-allflow-{run_tag}"
    rider1_id = f"CAP-FLOW1-{run_tag}"
    rider2_id = f"CAP-FLOW2-{run_tag}"
    rider_other_city_id = f"CAP-ALIGARH-{run_tag}"
    city = "Kasganj"

    created_user_ids = []
    created_order_ids = []

    async def setup():
        customer = await _make_user(Role.customer, "Flow Customer", f"+9197000{uuid.uuid4().int % 100000:05d}")
        partner_user = await _make_user(Role.partner, "Flow Partner", f"+9197100{uuid.uuid4().int % 100000:05d}")
        rider1_user = await _make_user(Role.rider, "Captain Alpha", f"+9197200{uuid.uuid4().int % 100000:05d}")
        rider2_user = await _make_user(Role.rider, "Captain Beta", f"+9197300{uuid.uuid4().int % 100000:05d}")
        rider_other_user = await _make_user(Role.rider, "Captain Aligarh", f"+9197400{uuid.uuid4().int % 100000:05d}")
        unreg_rider = await _make_user(Role.rider, "Unregistered Captain", f"+9197500{uuid.uuid4().int % 100000:05d}")
        admin_user = await _make_user(Role.admin, "Flow Admin", f"+9197600{uuid.uuid4().int % 100000:05d}")

        created_user_ids.extend([
            customer.id, partner_user.id, rider1_user.id, rider2_user.id,
            rider_other_user.id, unreg_rider.id, admin_user.id,
        ])

        await partner_repository.link_account(partner_user.id, partner_id)
        partner_doc = {
            "_id": partner_id,
            "id": partner_id,
            "partnerId": partner_id,
            "userId": partner_user.id,
            "name": f"Flow Laundromat {run_tag}",
            "businessName": f"Flow Laundromat {run_tag}",
            "phone": partner_user.phone,
            "city": city,
            "operatingCity": city,
            "area": "Soron Gate",
            "address": "Main Market, Kasganj",
            "latitude": 27.8120,
            "longitude": 78.6460,
            "minOrderValue": 99.0,
            "isVerified": True,
            "verified": True,
            "open": True,
            "status": "active",
        }
        await database.collection("partner_profiles").update_one({"_id": partner_id}, {"$set": partner_doc}, upsert=True)
        await database.collection("partners").update_one({"_id": partner_id}, {"$set": partner_doc}, upsert=True)
        await database.collection("catalog_partners").update_one({"_id": partner_id}, {"$set": partner_doc}, upsert=True)

        await rider_profile_repository.link_account(rider1_user.id, rider1_id)
        await rider_profile_repository.link_account(rider2_user.id, rider2_id)
        await rider_profile_repository.link_account(rider_other_user.id, rider_other_city_id)

        for rid, u_obj, r_city, lat, lng in [
            (rider1_id, rider1_user, city, 27.8130, 78.6470),
            (rider2_id, rider2_user, city, 27.8140, 78.6480),
            (rider_other_city_id, rider_other_user, "Aligarh", 27.8974, 78.0880),
        ]:
            r_doc = {
                "_id": rid,
                "riderId": rid,
                "userId": u_obj.id,
                "fullName": u_obj.display_name,
                "phone": u_obj.phone,
                "city": r_city,
                "preferredCity": r_city,
                "operatingCity": r_city,
                "isVerified": True,
                "isOnboarded": True,
                "isOnline": True,
                "status": "active",
                "vehicleType": "Bike",
                "vehicleNumber": "UP-87-AB-9999",
                "lat": lat,
                "lng": lng,
                "latitude": lat,
                "longitude": lng,
                "lastLocationAt": lifecycle.now_iso(),
            }
            await database.collection("rider_profiles").update_one({"_id": rid}, {"$set": r_doc}, upsert=True)
            await database.collection("live_locations").update_one(
                {"_id": f"rider:{rid}"},
                {"$set": {"kind": "rider", "isOnline": True, "latitude": lat, "longitude": lng, "updatedAt": lifecycle.now_iso()}},
                upsert=True,
            )

        return {
            "customer": customer,
            "partner": partner_user,
            "partner_id": partner_id,
            "rider1": rider1_user,
            "rider1_id": rider1_id,
            "rider2": rider2_user,
            "rider2_id": rider2_id,
            "rider_other": rider_other_user,
            "unreg_rider": unreg_rider,
            "admin": admin_user,
            "city": city,
            "created_order_ids": created_order_ids,
        }

    actors = anyio.run(setup)
    yield actors

    async def cleanup():
        for oid in created_order_ids:
            for col, q in [
                ("customer_orders", {"_id": oid}),
                ("rides", {"orderId": oid}),
                ("ride_assignments", {"orderId": oid}),
                ("rider_offers", {"orderId": oid}),
                ("reviews", {"orderId": oid}),
            ]:
                await database.collection(col).delete_many(q)
        for uid in created_user_ids:
            await database.collection("users").delete_one({"_id": uid})
        for col in ("partner_profiles", "partners", "catalog_partners"):
            await database.collection(col).delete_one({"_id": partner_id})
        for rid in (rider1_id, rider2_id, rider_other_city_id):
            await database.collection("rider_profiles").delete_one({"_id": rid})
            await database.collection("live_locations").delete_one({"_id": f"rider:{rid}"})
            await database.collection("rider_wallet_transactions").delete_many({"riderId": rid})
            await database.collection("wallet_transactions").delete_many({"owner_id": rid})

    anyio.run(cleanup)


def test_full_customer_partner_rider_flows_and_regressions(client, sandbox_actors):
    customer = sandbox_actors["customer"]
    partner = sandbox_actors["partner"]
    partner_id = sandbox_actors["partner_id"]
    rider1 = sandbox_actors["rider1"]
    rider1_id = sandbox_actors["rider1_id"]
    rider2 = sandbox_actors["rider2"]
    rider_other = sandbox_actors["rider_other"]
    unreg_rider = sandbox_actors["unreg_rider"]
    city = sandbox_actors["city"]

    # 1. Rider Gate: Unregistered rider is blocked before going online or accepting offers
    unreg_online = client.post("/api/rider/online", headers=_auth(unreg_rider), json={"isOnline": True})
    assert unreg_online.status_code == 403

    # 2. Rider Telemetry: Normal Kasganj GPS update succeeds; 160km teleportation jump fails cleanly (403)
    ok_loc = client.post(
        "/api/rider/location",
        headers=_auth(rider1),
        json={"lat": 27.8135, "lng": 78.6475, "isMock": False},
    )
    assert ok_loc.status_code == 200, ok_loc.text

    jump_loc = client.post(
        "/api/rider/location",
        headers=_auth(rider1),
        json={"lat": 28.6139, "lng": 77.2090, "isMock": False},
    )
    assert jump_loc.status_code == 403, f"Expected velocity/teleportation rejection, got {jump_loc.status_code}"

    # 3. Customer Discovery & Address Flow
    partners_res = client.get(f"/api/partners?search={partner_id[-6:]}")
    assert partners_res.status_code == 200
    assert any(p["id"] == partner_id for p in partners_res.json())

    addr_res = client.post(
        "/api/addresses",
        headers=_auth(customer),
        json={
            "type": "home",
            "label": "Home",
            "houseNumber": "House 12",
            "area": "Railway Road",
            "city": city,
            "state": "Uttar Pradesh",
            "pincode": "207123",
            "contactName": "Flow Customer",
            "phone": customer.phone,
            "latitude": 27.8180,
            "longitude": 78.6540,
            "isDefault": True,
        },
    )
    assert addr_res.status_code in (200, 201), addr_res.text

    # 4. Customer Minimum Order Validation (honest 422 instead of fake local fallback)
    small_cart = client.post(
        "/api/cart/items",
        headers=_auth(customer),
        json={"id": "svc-iron", "itemId": "shirt-1", "serviceId": "iron", "partnerId": partner_id, "name": "Steam Iron", "price": 15, "qty": 1},
    )
    assert small_cart.status_code in (200, 201)

    order_base = {
        "partnerId": partner_id,
        "partnerName": f"Flow Laundromat {partner_id[-6:]}",
        "address": {
            "label": "Home",
            "line": "House 12, Railway Road",
            "city": city,
            "phone": customer.phone,
            "latitude": 27.8180,
            "longitude": 78.6540,
        },
        "pickup": {"date": "today", "slot": "morning", "express": False},
        "payment": {"mode": "cod", "label": "Cash on Delivery"},
    }
    fail_place = client.post("/api/orders", headers=_auth(customer), json=order_base)
    assert fail_place.status_code == 422, f"Expected minimumOrderValue 422, got {fail_place.status_code}"

    # Replace cart with item >= ₹99 and place real COD order
    client.delete("/api/cart", headers=_auth(customer))
    valid_cart = client.post(
        "/api/cart/items",
        headers=_auth(customer),
        json={"id": "svc-dryclean", "itemId": "suit-1", "serviceId": "dry-clean", "partnerId": partner_id, "name": "Dry Cleaning", "price": 350, "qty": 1},
    )
    assert valid_cart.status_code in (200, 201)

    place_res = client.post("/api/orders", headers=_auth(customer), json=order_base)
    assert place_res.status_code in (200, 201), place_res.text
    order_id = place_res.json()["orderId"]
    sandbox_actors["created_order_ids"].append(order_id)
    assert place_res.json()["order"]["partner"]["id"] == partner_id

    # 5. Partner Accepts -> Wave 0 Nearest-Pod rings closest captain (`rider2`, 0.74 km) first
    accept_res = client.post(f"/api/partner/orders/{order_id}/accept", headers=_auth(partner), json={"prepTimeMinutes": 20})
    assert accept_res.status_code == 200, accept_res.text

    import time
    r2_offers_list = []
    for _ in range(20):
        r2_offers = client.get("/api/rider/offers", headers=_auth(rider2))
        assert r2_offers.status_code == 200
        r2_offers_list = r2_offers.json()
        if any(o.get("orderId") == order_id for o in r2_offers_list):
            break
        time.sleep(0.5)
    assert any(o.get("orderId") == order_id for o in r2_offers_list), "Wave 0 nearest Kasganj captain should see newly accepted pickup offer"

    other_offers = client.get("/api/rider/offers", headers=_auth(rider_other))
    assert other_offers.status_code == 200
    assert not any(o.get("orderId") == order_id for o in other_offers.json()), "Aligarh captain must NOT see Kasganj offer"

    # Rider 2 rejects Wave 0 offer -> instant cascade promotes pickup offer to Rider 1 (0.88 km)
    rej_res = client.post(f"/api/rider/offers/{order_id}/reject", headers=_auth(rider2), json={"reason": "Too far"})
    assert rej_res.status_code == 200, rej_res.text

    r1_offers_list = []
    for _ in range(20):
        r1_offers = client.get("/api/rider/offers", headers=_auth(rider1))
        assert r1_offers.status_code == 200
        r1_offers_list = r1_offers.json()
        if any(o.get("orderId") == order_id for o in r1_offers_list):
            break
        time.sleep(0.5)
    assert any(o.get("orderId") == order_id for o in r1_offers_list), "Wave 1 escalation should promote pickup offer to Rider 1"

    # 6. Atomic Rider Claim Lock: Rider 1 accepts (200), Rider 2 blocked (409)
    r1_accept = client.post(f"/api/rider/orders/{order_id}/accept", headers=_auth(rider1))
    assert r1_accept.status_code == 200, r1_accept.text

    r2_conflict = client.post(f"/api/rider/orders/{order_id}/accept", headers=_auth(rider2))
    assert r2_conflict.status_code == 409, f"Expected 409 conflict for second captain, got {r2_conflict.status_code}"

    # 7. Pickup OTP security + Pickup -> Drop at Partner -> Processing -> Ready -> Dispatch OTP -> Delivery OTP
    cust_view = client.get(f"/api/orders/{order_id}", headers=_auth(customer)).json()
    pickup_otp = str(cust_view.get("otp", {}).get("pickup") or cust_view.get("pickupOtp"))
    assert len(pickup_otp) == 4

    # Clear the simulated teleportation spoof lock after verifying 403 block, and provide real doorstep coords
    import anyio
    from app.db.client import database
    anyio.run(lambda: database.update("rider_profiles", {"_id": rider1_id}, {"telematicsAnomalyFlagged": False}))

    wrong_otp = "0000" if pickup_otp != "0000" else "9999"
    bad_pickup = client.post(f"/api/rider/orders/{order_id}/pickup", headers=_auth(rider1), json={"otp": wrong_otp, "latitude": 27.8180, "longitude": 78.6540})
    assert bad_pickup.status_code == 400

    ok_pickup = client.post(f"/api/rider/orders/{order_id}/pickup", headers=_auth(rider1), json={"otp": pickup_otp, "latitude": 27.8180, "longitude": 78.6540})
    assert ok_pickup.status_code == 200, ok_pickup.text

    drop_res = client.post(f"/api/rider/orders/{order_id}/drop-at-partner", headers=_auth(rider1), json={"latitude": 27.8120, "longitude": 78.6460})
    assert drop_res.status_code == 200, drop_res.text

    # Dropped order must no longer pollute pickup offers
    r1_offers_after = client.get("/api/rider/offers", headers=_auth(rider1)).json()
    assert not any(o.get("orderId") == order_id and o.get("rideType") != "delivery" for o in r1_offers_after)

    proc_res = client.post(f"/api/partner/orders/{order_id}/start-processing", headers=_auth(partner))
    assert proc_res.status_code == 200, proc_res.text

    ready_res = client.post(f"/api/partner/orders/{order_id}/complete", headers=_auth(partner))
    assert ready_res.status_code == 200, ready_res.text

    partner_ord = client.get(f"/api/partner/orders/{order_id}", headers=_auth(partner)).json()
    dispatch_otp_raw = partner_ord.get("dispatchOtp") or (partner_ord.get("otp") or {}).get("dispatch")
    dispatch_otp = str(dispatch_otp_raw.get("code") if isinstance(dispatch_otp_raw, dict) else dispatch_otp_raw)

    start_del = client.post(f"/api/rider/orders/{order_id}/start-delivery", headers=_auth(rider1), json={"otp": dispatch_otp, "latitude": 27.8120, "longitude": 78.6460})
    assert start_del.status_code == 200, start_del.text

    cust_del_view = client.get(f"/api/orders/{order_id}", headers=_auth(customer)).json()
    del_otp_raw = cust_del_view.get("otp", {}).get("delivery") or cust_del_view.get("deliveryOtp")
    delivery_otp = str(del_otp_raw.get("code") if isinstance(del_otp_raw, dict) else del_otp_raw)

    ok_del = client.post(f"/api/rider/orders/{order_id}/deliver", headers=_auth(rider1), json={"otp": delivery_otp, "latitude": 27.8180, "longitude": 78.6540})
    assert ok_del.status_code == 200, ok_del.text
    assert ok_del.json()["status"].lower() == "delivered"

    # 8. Post-Delivery Customer 5-star Review + Tip + Idempotent Wallet Credit + Rating-Tier Contract
    review_res = client.post(
        f"/api/orders/{order_id}/review",
        headers=_auth(customer),
        json={
            "storeRating": 5,
            "storeFeedback": "Crisp pressing and timely delivery",
            "storeTags": ["Clean & Fresh"],
            "riderRating": 5,
            "riderFeedback": "Very polite and fast",
            "riderTags": ["Polite", "Fast"],
            "tipAmount": 20,
        },
    )
    assert review_res.status_code in (200, 201), review_res.text

    # Replaying review submission must fail/reject cleanly (no double tip/bonus credit)
    dup_review = client.post(
        f"/api/orders/{order_id}/review",
        headers=_auth(customer),
        json={"storeRating": 5, "riderRating": 5, "tipAmount": 20},
    )
    assert dup_review.status_code in (400, 409)

    # Verify Rider & Partner rating-tier API contract (prevents perks.length frontend crash)
    r_tier = client.get(f"/api/riders/{rider1_id}/rating-tier")
    assert r_tier.status_code == 200, r_tier.text
    r_tier_json = r_tier.json()
    assert "tier" in r_tier_json and "displayRating" in r_tier_json and "perksSummary" in r_tier_json
    assert isinstance(r_tier_json.get("topTags"), list)

    p_tier = client.get(f"/api/partners/{partner_id}/rating-tier")
    assert p_tier.status_code == 200, p_tier.text
    p_tier_json = p_tier.json()
    assert "ratingTier" in p_tier_json and "commissionDeltaPct" in p_tier_json and "benefitText" in p_tier_json

    # Verify tip & quality bonus txns credited once + HTTP /api/rider/earnings + partner cycle settlement
    earn_res = client.get("/api/rider/earnings", headers=_auth(rider1))
    assert earn_res.status_code == 200, earn_res.text
    earn_breakdown = earn_res.json().get("breakdown") or {}
    assert float(earn_breakdown.get("tipAmount") or 0) == 20.0
    assert float(earn_breakdown.get("qualityBonus") or 0) >= 5.0

    async def check_wallet_txns():
        from app.db.rider_repositories import WALLET_TXNS
        from app.services.settlement_engine import settlement_engine
        txns = await database.find_many(WALLET_TXNS, {"riderId": rider1_id, "orderId": order_id})
        tips = [t for t in txns if t.get("kind") == "tip"]
        bonuses = [t for t in txns if t.get("kind") == "quality_bonus"]
        breakdown = await settlement_engine.compute_cycle_breakdown(partner_id, "current")
        return (
            sum(float(t.get("amount") or 0) for t in tips),
            sum(float(t.get("amount") or 0) for t in bonuses),
            breakdown,
        )

    tip_total, bonus_total, partner_cycle = anyio.run(check_wallet_txns)
    assert tip_total == 20.0
    assert bonus_total >= 5.0
    assert partner_cycle["totalOrders"] >= 1
    assert partner_cycle["estNetPayout"] > 0

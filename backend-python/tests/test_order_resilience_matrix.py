"""Comprehensive 5-Pillar Order Flow Resilience & Chaos Test Matrix.

Verifies end-to-end hardening so nobody can break the QuickPress order flow:
  Pillar 1: Order Successful (COD, Continuous Ride 2 preserved, Dispatch+Delivery OTP, 5-star + Tip + Wallet)
  Pillar 2: Mid-Way Cancellations (Customer pre-pickup, blocked post-pickup/ready, Partner reject, Rider cancel-trip, Admin cancel)
  Pillar 3: Two-Partner Routing & Strict Tenant Isolation (Partner A vs Partner B IDOR blocks + Admin partner switch)
  Pillar 4: Help Tickets, Garment Defects, Captain Support, Unable-to-Deliver & Admin Compensation
  Pillar 5: Anti-Break Chaos Attacks (Cross-role auth, State bypass, OTP brute-force, Concurrent claim lock, Price tamper, Fake GPS)
"""

from __future__ import annotations

import uuid
from concurrent.futures import ThreadPoolExecutor
from typing import Dict, List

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
from app.services.smart_2ride_engine import smart_2ride_engine


def _auth(user: User) -> Dict[str, str]:
    token, _ = create_access_token(user.id, user.role.value)
    return {"Authorization": f"Bearer {token}"}


async def _make_user(role: Role, name: str, phone: str) -> User:
    user = User(
        id=str(uuid.uuid4()),
        firebase_uid=f"uid-res-{uuid.uuid4().hex[:8]}",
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
def matrix_env():
    run_tag = uuid.uuid4().hex[:6]
    partner_a_id = f"prt-mtxA-{run_tag}"
    partner_b_id = f"prt-mtxB-{run_tag}"
    rider1_id = f"CAP-MTX1-{run_tag}"
    rider2_id = f"CAP-MTX2-{run_tag}"
    city = "Kasganj"

    created_user_ids: List[str] = []
    created_order_ids: List[str] = []
    created_ticket_ids: List[str] = []

    async def setup():
        customer1 = await _make_user(Role.customer, "Matrix Cust 1", f"+9196100{uuid.uuid4().int % 100000:05d}")
        customer2 = await _make_user(Role.customer, "Matrix Cust 2", f"+9196200{uuid.uuid4().int % 100000:05d}")
        partner_a_user = await _make_user(Role.partner, "Partner Alpha", f"+9196300{uuid.uuid4().int % 100000:05d}")
        partner_b_user = await _make_user(Role.partner, "Partner Beta", f"+9196400{uuid.uuid4().int % 100000:05d}")
        rider1_user = await _make_user(Role.rider, "Captain One", f"+9196500{uuid.uuid4().int % 100000:05d}")
        rider2_user = await _make_user(Role.rider, "Captain Two", f"+9196600{uuid.uuid4().int % 100000:05d}")
        admin_user = await _make_user(Role.admin, "Matrix Admin", f"+9196700{uuid.uuid4().int % 100000:05d}")

        created_user_ids.extend([
            customer1.id, customer2.id,
            partner_a_user.id, partner_b_user.id,
            rider1_user.id, rider2_user.id,
            admin_user.id,
        ])

        await partner_repository.link_account(partner_a_user.id, partner_a_id)
        await partner_repository.link_account(partner_b_user.id, partner_b_id)

        for pid, puser, store_name, lat, lng in [
            (partner_a_id, partner_a_user, f"Store Alpha {run_tag}", 27.8120, 78.6460),
            (partner_b_id, partner_b_user, f"Store Beta {run_tag}", 27.8165, 78.6510),
        ]:
            pdoc = {
                "_id": pid,
                "id": pid,
                "partnerId": pid,
                "userId": puser.id,
                "name": store_name,
                "businessName": store_name,
                "storeName": store_name,
                "phone": puser.phone,
                "city": city,
                "operatingCity": city,
                "area": "Soron Gate",
                "address": f"{store_name}, Kasganj",
                "latitude": lat,
                "longitude": lng,
                "minOrderValue": 99.0,
                "isVerified": True,
                "verified": True,
                "open": True,
                "isOnline": True,
                "isStoreOpen": True,
                "status": "active",
            }
            for col in ("partner_profiles", "partners", "catalog_partners"):
                await database.collection(col).update_one({"_id": pid}, {"$set": pdoc}, upsert=True)

        await rider_profile_repository.link_account(rider1_user.id, rider1_id)
        await rider_profile_repository.link_account(rider2_user.id, rider2_id)
        for rid, ruser, lat, lng in [
            (rider1_id, rider1_user, 27.8130, 78.6470),
            (rider2_id, rider2_user, 27.8140, 78.6480),
        ]:
            rdoc = {
                "_id": rid,
                "riderId": rid,
                "userId": ruser.id,
                "fullName": ruser.display_name,
                "phone": ruser.phone,
                "city": city,
                "preferredCity": city,
                "operatingCity": city,
                "isVerified": True,
                "isOnboarded": True,
                "isOnline": True,
                "status": "active",
                "vehicleType": "Bike",
                "vehicleNumber": "UP-87-MT-1001",
                "lat": lat,
                "lng": lng,
                "latitude": lat,
                "longitude": lng,
                "lastLocationAt": lifecycle.now_iso(),
            }
            await database.collection("rider_profiles").update_one({"_id": rid}, {"$set": rdoc}, upsert=True)
            await database.collection("live_locations").update_one(
                {"_id": f"rider:{rid}"},
                {"$set": {"kind": "rider", "isOnline": True, "latitude": lat, "longitude": lng, "updatedAt": lifecycle.now_iso()}},
                upsert=True,
            )

        return {
            "customer1": customer1,
            "customer2": customer2,
            "partner_a": partner_a_user,
            "partner_a_id": partner_a_id,
            "partner_b": partner_b_user,
            "partner_b_id": partner_b_id,
            "rider1": rider1_user,
            "rider1_id": rider1_id,
            "rider2": rider2_user,
            "rider2_id": rider2_id,
            "admin": admin_user,
            "city": city,
            "created_order_ids": created_order_ids,
            "created_ticket_ids": created_ticket_ids,
        }

    env = anyio.run(setup)
    yield env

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
        for tid in created_ticket_ids:
            await database.collection("support_tickets").delete_one({"_id": tid})
        for uid in created_user_ids:
            await database.collection("users").delete_one({"_id": uid})
            await database.collection("wallet_transactions").delete_many({"userId": uid})
        for pid in (partner_a_id, partner_b_id):
            for col in ("partner_profiles", "partners", "catalog_partners"):
                await database.collection(col).delete_one({"_id": pid})
        for rid in (rider1_id, rider2_id):
            await database.collection("rider_profiles").delete_one({"_id": rid})
            await database.collection("live_locations").delete_one({"_id": f"rider:{rid}"})
            await database.collection("rider_wallet_transactions").delete_many({"riderId": rid})
            await database.collection("wallet_transactions").delete_many({"owner_id": rid})

    anyio.run(cleanup)


def _create_cod_order(client: TestClient, env: dict, cust: User, partner_id: str, partner_name: str) -> dict:
    client.delete("/api/cart", headers=_auth(cust))
    cart = client.post(
        "/api/cart/items",
        headers=_auth(cust),
        json={
            "id": f"svc-dry-{partner_id[-4:]}",
            "itemId": "dry-clean-suit",
            "serviceId": "dry-clean",
            "partnerId": partner_id,
            "partnerName": partner_name,
            "name": "Dry Cleaning",
            "price": 350,
            "qty": 1,
        },
    )
    assert cart.status_code in (200, 201), cart.text

    res = client.post(
        "/api/orders",
        headers=_auth(cust),
        json={
            "partnerId": partner_id,
            "partnerName": partner_name,
            "address": {
                "label": "Home",
                "line": "Plot 42, Railway Road",
                "city": env["city"],
                "phone": cust.phone,
                "latitude": 27.8180,
                "longitude": 78.6540,
            },
            "pickup": {"date": "today", "slot": "morning", "express": False},
            "payment": {"mode": "cod", "label": "Cash on Delivery"},
        },
    )
    assert res.status_code in (200, 201), res.text
    payload = res.json()
    ord_id = payload["orderId"]
    env["created_order_ids"].append(ord_id)
    ord_obj = dict(payload["order"])
    ord_obj["id"] = ord_id
    return ord_obj


def _accept_and_advance_to_at_store(client: TestClient, env: dict, order_id: str, partner_user: User, rider_user: User, rider_id: str):
    acc_p = client.post(f"/api/partner/orders/{order_id}/accept", headers=_auth(partner_user), json={"prepTimeMinutes": 20})
    assert acc_p.status_code == 200, acc_p.text

    async def ensure_ride():
        await smart_2ride_engine.create_ride_1_pickup(order_id)
        doc = await database.find_one("customer_orders", {"_id": order_id})
        return doc

    ord_doc = anyio.run(ensure_ride)
    pk_otp = ord_doc["otp"]["pickup"]["code"]

    acc_r = client.post(f"/api/rider/orders/{order_id}/accept", headers=_auth(rider_user))
    assert acc_r.status_code == 200, acc_r.text

    pk_res = client.post(
        f"/api/rider/orders/{order_id}/pickup",
        headers=_auth(rider_user),
        json={"otp": pk_otp, "bagTag": f"BAG-{order_id[-4:]}", "verifiedPieces": 1, "latitude": 27.8180, "longitude": 78.6540},
    )
    assert pk_res.status_code == 200, pk_res.text

    drop_res = client.post(
        f"/api/rider/orders/{order_id}/drop-at-partner",
        headers=_auth(rider_user),
        json={"latitude": 27.8120, "longitude": 78.6460},
    )
    assert drop_res.status_code == 200, drop_res.text

    ho_res = client.post(f"/api/partner/orders/{order_id}/confirm-handover", headers=_auth(partner_user))
    assert ho_res.status_code == 200, ho_res.text

    proc_res = client.post(f"/api/partner/orders/{order_id}/start-processing", headers=_auth(partner_user))
    assert proc_res.status_code == 200, proc_res.text
    return ord_doc


def test_pillar1_happy_path_continuous_ride2_and_wallets(client, matrix_env):
    env = matrix_env
    cust = env["customer1"]
    pa, pa_id = env["partner_a"], env["partner_a_id"]
    r1, r1_id = env["rider1"], env["rider1_id"]

    order = _create_cod_order(client, env, cust, pa_id, "Store Alpha")
    oid = order["id"]
    _accept_and_advance_to_at_store(client, env, oid, pa, r1, r1_id)

    # Partner Mark Ready -> Continuous Ride 2
    rdy = client.post(f"/api/partner/orders/{oid}/ready", headers=_auth(pa))
    assert rdy.status_code == 200, rdy.text

    async def ensure_ride2_and_check_busy():
        ride2 = await smart_2ride_engine.create_ride_2_delivery(oid)
        assert ride2 is not None
        assert ride2.get("status") == "ACCEPTED"
        # Regression check: find_ranked_eligible_riders MUST NOT mark Ride 2 COMPLETED while order is ready_for_delivery!
        ranked = await smart_2ride_engine.find_ranked_eligible_riders(
            target_lat=27.8120, target_lng=78.6460, radius_km=8.0, city=env["city"], excluded_rider_ids=[]
        )
        fresh_r2 = await database.find_one("rides", {"_id": f"ride-dl-{oid}"})
        assert fresh_r2["status"] == "ACCEPTED", f"Ride 2 corrupted to {fresh_r2['status']}"
        assert not any(c[0]["_id"] == r1_id for c in ranked), "Active Ride 2 Captain should stay busy"
        ord_doc = await database.find_one("customer_orders", {"_id": oid})
        return ord_doc

    ord_doc = anyio.run(ensure_ride2_and_check_busy)
    disp_otp = ord_doc["otp"]["dispatch"]["code"]
    del_otp = ord_doc["otp"]["delivery"]["code"]

    # Rider orders list must report dispatchOtpRequired=True in ready_for_delivery!
    r_detail = client.get(f"/api/rider/orders/{oid}", headers=_auth(r1))
    assert r_detail.status_code == 200
    assert r_detail.json()["dispatchOtpRequired"] is True

    # Partner verifies Dispatch OTP -> out_for_delivery
    d_ver = client.post(f"/api/partner/orders/{oid}/verify-dispatch-otp", headers=_auth(pa), json={"otp": disp_otp})
    assert d_ver.status_code == 200, d_ver.text
    assert d_ver.json()["canonicalStatus"] == "out_for_delivery"

    # Rider delivers with Delivery OTP + COD cash confirm
    deliv = client.post(
        f"/api/rider/orders/{oid}/deliver",
        headers=_auth(r1),
        json={"otp": del_otp, "cashCollected": True, "amountCollected": order["totals"]["grandTotal"], "latitude": 27.8180, "longitude": 78.6540},
    )
    assert deliv.status_code == 200, deliv.text
    assert deliv.json()["canonicalStatus"] == "delivered"

    # Idempotent drop-at-partner check: re-hitting drop-at-partner after handover MUST NOT double-credit pickup fare
    dup_drop = client.post(f"/api/rider/orders/{oid}/drop-at-partner", headers=_auth(r1))
    assert dup_drop.status_code in (200, 400, 409)

    # Customer submits 5-star review + ₹20 tip, and duplicate replay is rejected (400/409) so tip/bonus only credit once
    rev1 = client.post(
        f"/api/orders/{oid}/review",
        headers=_auth(cust),
        json={"storeRating": 5, "riderRating": 5, "tipAmount": 20, "comment": "Perfect"},
    )
    assert rev1.status_code in (200, 201), rev1.text

    rev2 = client.post(
        f"/api/orders/{oid}/review",
        headers=_auth(cust),
        json={"storeRating": 5, "riderRating": 5, "tipAmount": 20, "comment": "Duplicate click"},
    )
    assert rev2.status_code in (400, 409)

    earn = client.get("/api/rider/earnings", headers=_auth(r1))
    assert earn.status_code == 200
    breakdown = earn.json().get("breakdown") or {}
    assert float(breakdown.get("tipAmount") or 0) == 20.0
    assert float(breakdown.get("qualityBonus") or 0) >= 5.0


def test_pillar2_midway_cancellations_all_stages(client, matrix_env):
    env = matrix_env
    cust = env["customer1"]
    pa, pa_id = env["partner_a"], env["partner_a_id"]
    r1 = env["rider1"]
    admin = env["admin"]

    # 2.1 Customer cancels BEFORE pickup while Rider already assigned -> cleans up rides & offers
    ord1 = _create_cod_order(client, env, cust, pa_id, "Store Alpha")
    oid1 = ord1["id"]
    assert client.post(f"/api/partner/orders/{oid1}/accept", headers=_auth(pa)).status_code == 200
    anyio.run(lambda: smart_2ride_engine.create_ride_1_pickup(oid1))
    assert client.post(f"/api/rider/orders/{oid1}/accept", headers=_auth(r1)).status_code == 200

    canc1 = client.post(f"/api/orders/{oid1}/cancel", headers=_auth(cust), json={"reason": "Plan changed"})
    assert canc1.status_code == 200, canc1.text
    assert canc1.json()["status"] == "cancelled"

    async def verify_rides_cleaned():
        ride = await database.find_one("rides", {"_id": f"ride-pk-{oid1}"})
        assert ride["status"] == "CANCELLED"
        pending_assigns = await database.find_many("ride_assignments", {"orderId": oid1, "status": "pending"})
        assert pending_assigns == []

    anyio.run(verify_rides_cleaned)

    # 2.2 Partner reject works on 'placed', blocked after acceptance
    ord2 = _create_cod_order(client, env, cust, pa_id, "Store Alpha")
    oid2 = ord2["id"]
    rej = client.post(f"/api/partner/orders/{oid2}/reject", headers=_auth(pa), json={"reason": "Machine maintenance"})
    assert rej.status_code == 200, rej.text
    assert rej.json()["status"] == "cancelled"

    # 2.3 Rider cancel-trip before pickup keeps order ALIVE & releases captain
    ord3 = _create_cod_order(client, env, cust, pa_id, "Store Alpha")
    oid3 = ord3["id"]
    assert client.post(f"/api/partner/orders/{oid3}/accept", headers=_auth(pa)).status_code == 200
    anyio.run(lambda: smart_2ride_engine.create_ride_1_pickup(oid3))
    assert client.post(f"/api/rider/orders/{oid3}/accept", headers=_auth(r1)).status_code == 200
    r_canc = client.post(f"/api/rider/orders/{oid3}/cancel-trip", headers=_auth(r1), json={"reason": "Flat tyre"})
    assert r_canc.status_code == 200, r_canc.text

    # Blocking Partner re-accept + claiming by Captain 2 after Captain 1 cancelled trip -> ready -> post-wash cancel blocked (409)
    assert client.post(f"/api/partner/orders/{oid3}/accept", headers=_auth(pa)).status_code == 400
    r2 = env["rider2"]
    assert client.post(f"/api/rider/orders/{oid3}/accept", headers=_auth(r2)).status_code == 200
    oid3_doc = anyio.run(lambda: database.find_one("customer_orders", {"_id": oid3}))
    assert client.post(f"/api/rider/orders/{oid3}/pickup", headers=_auth(r2), json={"otp": oid3_doc["otp"]["pickup"]["code"], "latitude": 27.8180, "longitude": 78.6540}).status_code == 200
    assert client.post(f"/api/rider/orders/{oid3}/drop-at-partner", headers=_auth(r2), json={"latitude": 27.8120, "longitude": 78.6460}).status_code == 200
    assert client.post(f"/api/partner/orders/{oid3}/confirm-handover", headers=_auth(pa)).status_code == 200
    assert client.post(f"/api/partner/orders/{oid3}/start-processing", headers=_auth(pa)).status_code == 200
    assert client.post(f"/api/partner/orders/{oid3}/ready", headers=_auth(pa)).status_code == 200
    illegal_canc = client.post(f"/api/orders/{oid3}/cancel", headers=_auth(cust), json={"reason": "Want free laundry"})
    assert illegal_canc.status_code == 409, f"Post-wash cancel MUST be blocked, got {illegal_canc.status_code}"

    # 2.4 Admin force cancel
    ord4 = _create_cod_order(client, env, cust, pa_id, "Store Alpha")
    oid4 = ord4["id"]
    adm_canc = client.post(f"/api/admin/orders/{oid4}/cancel", headers=_auth(admin), json={"reason": "Admin QA cancel"})
    assert adm_canc.status_code == 200, adm_canc.text


def test_pillar3_two_partner_isolation_concurrent_and_reassign(client, matrix_env):
    env = matrix_env
    cust1, cust2 = env["customer1"], env["customer2"]
    pa, pa_id = env["partner_a"], env["partner_a_id"]
    pb, pb_id = env["partner_b"], env["partner_b_id"]
    r1, r1_id = env["rider1"], env["rider1_id"]
    admin = env["admin"]

    # Two concurrent orders placed to Partner A & Partner B respectively
    ord_a = _create_cod_order(client, env, cust1, pa_id, "Store Alpha")
    ord_b = _create_cod_order(client, env, cust2, pb_id, "Store Beta")
    oid_a, oid_b = ord_a["id"], ord_b["id"]

    # Cross-partner IDOR checks: Partner B MUST NEVER reject, accept, confirm handover, or dispatch Partner A's order!
    assert client.post(f"/api/partner/orders/{oid_a}/reject", headers=_auth(pb), json={"reason": "Sabotage"}).status_code == 403
    assert client.post(f"/api/partner/orders/{oid_a}/accept", headers=_auth(pb)).status_code == 403
    assert client.post(
        f"/api/partner/orders/{oid_a}/defects",
        headers=_auth(pb),
        json={"item_name": "Shirt", "defect_type": "stain", "photo": "https://res.cloudinary.com/x/stain.jpg", "description": "Fake defect"},
    ).status_code == 403

    # Advance Order A legitimately under Partner A
    _accept_and_advance_to_at_store(client, env, oid_a, pa, r1, r1_id)
    assert client.post(f"/api/partner/orders/{oid_a}/ready", headers=_auth(pa)).status_code == 200
    anyio.run(lambda: smart_2ride_engine.create_ride_2_delivery(oid_a))
    ord_a_doc = anyio.run(lambda: database.find_one("customer_orders", {"_id": oid_a}))
    disp_otp_a = ord_a_doc["otp"]["dispatch"]["code"]

    # Partner B MUST get 403 if trying to verify Dispatch OTP of Order A!
    assert client.post(f"/api/partner/orders/{oid_a}/verify-dispatch-otp", headers=_auth(pb), json={"otp": disp_otp_a}).status_code == 403

    # Meanwhile Partner B accepts its OWN Order B independently
    assert client.post(f"/api/partner/orders/{oid_b}/accept", headers=_auth(pb)).status_code == 200

    # Admin re-routes a fresh placed order from Partner A to Partner B -> Partner B owns & coordinates update!
    ord_c = _create_cod_order(client, env, cust1, pa_id, "Store Alpha")
    oid_c = ord_c["id"]
    reassign = client.post(f"/api/admin/orders/{oid_c}/assign-partner", headers=_auth(admin), json={"partnerId": pb_id})
    assert reassign.status_code == 200, reassign.text
    assert reassign.json()["partnerId"] == pb_id

    # Now Partner A loses access, Partner B CAN accept it cleanly with preserved Partner B coords
    assert client.post(f"/api/partner/orders/{oid_c}/accept", headers=_auth(pa)).status_code == 403
    acc_b = client.post(f"/api/partner/orders/{oid_c}/accept", headers=_auth(pb))
    assert acc_b.status_code == 200, acc_b.text
    assert acc_b.json()["partnerId"] == pb_id
    ord_c_doc = anyio.run(lambda: database.find_one("customer_orders", {"_id": oid_c}))
    assert ord_c_doc["partner"]["latitude"] == pytest.approx(27.8165, abs=0.001)


def test_pillar4_order_help_defects_unable_to_deliver_and_compensation(client, matrix_env):
    env = matrix_env
    cust1, cust2 = env["customer1"], env["customer2"]
    pa, pa_id = env["partner_a"], env["partner_a_id"]
    r1, r1_id = env["rider1"], env["rider1_id"]
    admin = env["admin"]

    order = _create_cod_order(client, env, cust1, pa_id, "Store Alpha")
    oid = order["id"]
    _accept_and_advance_to_at_store(client, env, oid, pa, r1, r1_id)

    # 4.1 Customer Help Ticket linked to order + unauthorized user isolation + Admin reply & compensate
    t_res = client.post(
        "/api/help/tickets",
        headers=_auth(cust1),
        json={"category": "order", "subject": "Check collar stain status", "description": "Please handle silk carefully", "priority": "high", "orderId": oid},
    )
    assert t_res.status_code == 201, t_res.text
    tid = t_res.json()["id"]
    env["created_ticket_ids"].append(tid)
    assert t_res.json()["orderId"] == oid

    # Another customer cannot snoop or reply on cust1's ticket
    assert client.get(f"/api/help/tickets/{tid}", headers=_auth(cust2)).status_code in (403, 404)

    # Admin replies + compensates customer + closes ticket
    assert client.post(f"/api/admin/support/{tid}/reply", headers=_auth(admin), json={"body": "Noted with store team"}).status_code == 200
    comp = client.post(f"/api/admin/support/{tid}/compensate", headers=_auth(admin), json={"amount": 25, "reason": "Care goodwill"})
    assert comp.status_code == 200, comp.text
    assert client.post(f"/api/admin/support/{tid}/close", headers=_auth(admin), json={"reason": "Resolved"}).status_code == 200

    # 4.2 Partner logs Garment Defect; Unauthenticated caller blocked; Cust1 views & approves wash
    unauth_def = client.post(
        f"/api/partner/orders/{oid}/defects",
        json={"item_name": "Suit", "defect_type": "stain", "photo": "https://res.cloudinary.com/x/1.jpg", "description": "Unauth"},
    )
    assert unauth_def.status_code in (401, 403)

    d_log = client.post(
        f"/api/partner/orders/{oid}/defects",
        headers=_auth(pa),
        json={"item_name": "Suit Jacket", "defect_type": "stain", "photo": "https://res.cloudinary.com/x/collar.jpg", "description": "Pre-existing mark"},
    )
    assert d_log.status_code == 201, d_log.text
    def_id = d_log.json()["defect_id"]

    # Cust2 blocked from reading Cust1 defects; Cust1 can approve
    assert client.get(f"/api/orders/{oid}/defects", headers=_auth(cust2)).status_code == 403
    d_resp = client.post(f"/api/orders/{oid}/defects/{def_id}/respond", headers=_auth(cust1), json={"action": "proceed_wash", "note": "Go ahead"})
    assert d_resp.status_code == 200, d_resp.text

    # 4.3 Captain ticket + Unable-to-Deliver during out_for_delivery
    rt_res = client.post("/api/rider/tickets", headers=_auth(r1), json={"category": "trip", "subject": "Customer gate locked", "description": f"Order {oid}", "orderId": oid})
    assert rt_res.status_code in (200, 201), rt_res.text

    assert client.post(f"/api/partner/orders/{oid}/ready", headers=_auth(pa)).status_code == 200
    anyio.run(lambda: smart_2ride_engine.create_ride_2_delivery(oid))
    ord_doc = anyio.run(lambda: database.find_one("customer_orders", {"_id": oid}))
    disp_otp = ord_doc["otp"]["dispatch"]["code"]
    assert client.post(f"/api/partner/orders/{oid}/verify-dispatch-otp", headers=_auth(pa), json={"otp": disp_otp}).status_code == 200

    utd = client.post(f"/api/rider/orders/{oid}/unable-to-deliver", headers=_auth(r1), json={"reason": "vehicle_breakdown", "remarks": "Clutch cable snapped"})
    assert utd.status_code == 200, utd.text


def test_pillar5_anti_break_security_concurrency_and_tampering(client, matrix_env):
    env = matrix_env
    cust1, cust2 = env["customer1"], env["customer2"]
    pa, pa_id = env["partner_a"], env["partner_a_id"]
    r1, r2 = env["rider1"], env["rider2"]

    order = _create_cod_order(client, env, cust1, pa_id, "Store Alpha")
    oid = order["id"]

    # 5.1 State machine skip attacks: cannot jump placed -> ready or deliver or drop-at-partner!
    assert client.post(f"/api/partner/orders/{oid}/ready", headers=_auth(pa)).status_code == 400
    assert client.post(f"/api/rider/orders/{oid}/deliver", headers=_auth(r1), json={"otp": "0000"}).status_code in (400, 403, 409)
    # Customer cannot invoke Partner endpoints
    assert client.post(f"/api/partner/orders/{oid}/accept", headers=_auth(cust1)).status_code == 403

    # 5.2 Minimum order value & price tamper rejection
    client.delete("/api/cart", headers=_auth(cust2))
    client.post("/api/cart/items", headers=_auth(cust2), json={"id": "svc-low", "itemId": "iron-1", "serviceId": "iron", "partnerId": pa_id, "partnerName": "Store Alpha", "name": "Steam Iron", "price": 15, "qty": 1})
    low_ord = client.post(
        "/api/orders",
        headers=_auth(cust2),
        json={
            "partnerId": pa_id,
            "partnerName": "Store Alpha",
            "address": {"label": "Home", "line": "Plot 9, Kasganj", "city": env["city"], "phone": cust2.phone, "latitude": 27.8180, "longitude": 78.6540},
            "pickup": {"date": "today", "slot": "morning", "express": False},
            "payment": {"mode": "cod", "label": "Cash on Delivery"},
            "totalAmount": 1,
        },
    )
    assert low_ord.status_code == 422

    # 5.3 Concurrent Ride 1 claim race: only ONE of r1/r2 can win!
    assert client.post(f"/api/partner/orders/{oid}/accept", headers=_auth(pa)).status_code == 200
    anyio.run(lambda: smart_2ride_engine.create_ride_1_pickup(oid))

    def _claim(rider_u):
        return client.post(f"/api/rider/orders/{oid}/accept", headers=_auth(rider_u))

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(_claim, r1)
        f2 = pool.submit(_claim, r2)
        res_list = [f1.result(), f2.result()]

    codes = sorted(r.status_code for r in res_list)
    assert codes == [200, 409], f"Expected exact 1 winner (200) and 1 lock reject (409), got {codes}"

    winner = r1 if res_list[0].status_code == 200 else r2
    loser = r2 if winner is r1 else r1
    ord_doc = anyio.run(lambda: database.find_one("customer_orders", {"_id": oid}))
    pk_otp = ord_doc["otp"]["pickup"]["code"]

    # Non-assigned rider cannot verify Pickup OTP even with correct OTP!
    assert client.post(f"/api/rider/orders/{oid}/pickup", headers=_auth(loser), json={"otp": pk_otp}).status_code in (400, 403)

    # Wrong OTP brute force lockout (>=5 wrong tries blocks)
    wrong_otp = "9999" if pk_otp != "9999" else "8888"
    for _ in range(5):
        bad = client.post(f"/api/rider/orders/{oid}/pickup", headers=_auth(winner), json={"otp": wrong_otp})
        assert bad.status_code == 400
    # Even right OTP after max attempts or brute force check must be locked
    locked = client.post(f"/api/rider/orders/{oid}/pickup", headers=_auth(winner), json={"otp": pk_otp})
    assert locked.status_code in (400, 403, 429)

    # 5.4 Fake GPS teleportation blocked
    assert client.post("/api/rider/location", headers=_auth(winner), json={"lat": 27.8135, "lng": 78.6475, "isMock": False}).status_code == 200
    assert client.post("/api/rider/location", headers=_auth(winner), json={"lat": 28.6139, "lng": 77.2090, "isMock": False}).status_code == 403


def test_financial_no_duplicate_wallet_payout_and_real_cod_amount(client, matrix_env):
    """Verify pickup + delivery legs credit EXACTLY ONCE each (never double/triple on settle)
    and Rider order serializer preserves real COD order totalAmount separately from fare.
    """
    env = matrix_env
    cust1, pa, pa_id, r1, r1_id = env["customer1"], env["partner_a"], env["partner_a_id"], env["rider1"], env["rider1_id"]
    from app.services.settlement_engine import settlement_engine

    ord_doc = _create_cod_order(client, env, cust1, pa_id, "Store Alpha")
    oid = ord_doc["id"]
    _accept_and_advance_to_at_store(client, env, oid, pa, r1, r1_id)

    # Mark Ready -> triggers Continuous Ride 2 + Dispatch OTP
    assert client.post(f"/api/partner/orders/{oid}/ready", headers=_auth(pa)).status_code == 200
    anyio.run(lambda: smart_2ride_engine.create_ride_2_delivery(oid))

    # Verify serialized rider order exposes real bill amount != rider fare
    r_detail = client.get(f"/api/rider/orders/{oid}", headers=_auth(r1))
    assert r_detail.status_code == 200, r_detail.text
    rj = r_detail.json()
    assert rj["totalAmount"] == rj["amount"] == rj["payableAmount"] > 0
    assert rj["totalAmount"] >= 300

    # Complete delivery + run settlement engine explicitly to prove idempotency
    live_doc = anyio.run(lambda: database.find_one("customer_orders", {"_id": oid}))
    disp_otp = live_doc["otp"]["dispatch"]["code"]
    del_otp = live_doc["otp"]["delivery"]["code"]
    assert client.post(f"/api/partner/orders/{oid}/verify-dispatch-otp", headers=_auth(pa), json={"otp": disp_otp}).status_code == 200
    assert client.post(f"/api/rider/orders/{oid}/collect-cash", headers=_auth(r1), json={"amount": rj["totalAmount"]}).status_code == 200
    assert client.post(f"/api/rider/orders/{oid}/deliver", headers=_auth(r1), json={"otp": del_otp, "garmentVerified": True, "latitude": 27.8180, "longitude": 78.6540}).status_code == 200

    final_doc = anyio.run(lambda: database.find_one("customer_orders", {"_id": oid}))
    anyio.run(lambda: settlement_engine.settle_order_on_completion(final_doc))

    txns = anyio.run(lambda: database.find_many("rider_wallet_transactions", {"riderId": r1_id, "orderId": oid}))
    fare_txns = [t for t in txns if str(t.get("kind") or "") in ("pickup_fare", "delivery_fare", "round_trip_fare", "payout", "trip")]
    assert len(fare_txns) == 2, f"Expected exact 1 pickup + 1 delivery/round-trip txn, got {len(fare_txns)}: {fare_txns}"


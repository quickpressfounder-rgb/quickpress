"""Tests for Model B (1-cart multi-partner auto-split) and strict offline partner guard."""

from __future__ import annotations

import hashlib
import hmac
import uuid

import anyio
import pytest
from fastapi.testclient import TestClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.payment_repositories import _signing_secret
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus
from app.services import razorpay_client


def _sign(gateway_order_id: str, gateway_payment_id: str) -> str:
    msg = f"{gateway_order_id}|{gateway_payment_id}".encode()
    return hmac.new(_signing_secret().encode(), msg, hashlib.sha256).hexdigest()


def _auth(user: User) -> dict[str, str]:
    token, _ = create_access_token(user.id, user.role.value)
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture()
def client():
    with TestClient(create_app()) as test_client:
        yield test_client


@pytest.fixture()
def split_env(client, monkeypatch):
    async def _fake_cust(**kwargs):
        return {"id": f"cust_{uuid.uuid4().hex[:12]}"}

    async def _fake_order(*args, **kwargs):
        return {"id": f"order_{uuid.uuid4().hex[:14]}", "status": "created"}

    monkeypatch.setattr(razorpay_client, "create_or_fetch_customer", _fake_cust)
    monkeypatch.setattr(razorpay_client, "create_order", _fake_order)

    suffix = uuid.uuid4().hex[:6]
    ram_id = f"prt-ram-{suffix}"
    shyam_id = f"prt-shyam-{suffix}"
    addr_id = f"addr-anil-{suffix}"
    created_users: list[str] = []
    created_orders: list[str] = []

    async def setup():
        anil = await user_repository.create(
            User(
                id=str(uuid.uuid4()),
                firebase_uid=f"fb-anil-{suffix}",
                role=Role.customer,
                phone=f"+9198{uuid.uuid4().int % 10**8:08d}",
                email=f"anil-{suffix}@quickpress.in",
                display_name="Anil Customer",
                status=UserStatus.active,
                is_verified=True,
                is_onboarded=True,
            )
        )
        created_users.append(anil.id)

        # Customer home at Kasganj center
        await database.collection("customer_addresses").insert_one(
            {
                "_id": addr_id,
                "userId": anil.id,
                "type": "home",
                "label": "Home",
                "line": "Civil Lines, Kasganj",
                "street": "Civil Lines",
                "city": "Kasganj",
                "state": "Uttar Pradesh",
                "pincode": "207123",
                "phone": anil.phone,
                "isDefault": True,
                "latitude": 27.8120,
                "longitude": 78.6450,
            }
        )

        # Ram Wash (~1.5 km from Anil) — online
        ram_doc = {
            "_id": ram_id,
            "partnerId": ram_id,
            "businessName": "Ram Wash & Iron",
            "name": "Ram Wash & Iron",
            "phone": "+919811110001",
            "city": "Kasganj",
            "state": "Uttar Pradesh",
            "address": "Soron Gate",
            "latitude": 27.8230,
            "longitude": 78.6510,
            "isVerified": True,
            "verified": True,
            "isOnline": True,
            "isStoreOpen": True,
            "acceptingNewOrders": True,
            "open": True,
            "status": "active",
        }
        # Shyam Shoe & Blanket Care (~4 km from Ram / ~4.2 km from Anil) — online initially
        shyam_doc = {
            "_id": shyam_id,
            "partnerId": shyam_id,
            "businessName": "Shyam Shoe & Blanket Care",
            "name": "Shyam Shoe & Blanket Care",
            "phone": "+919811110002",
            "city": "Kasganj",
            "state": "Uttar Pradesh",
            "address": "Nawabganj Road",
            "latitude": 27.8480,
            "longitude": 78.6600,
            "isVerified": True,
            "verified": True,
            "isOnline": True,
            "isStoreOpen": True,
            "acceptingNewOrders": True,
            "open": True,
            "status": "active",
        }
        for col in ("partner_profiles", "partners", "catalog_partners"):
            await database.collection(col).update_one({"_id": ram_id}, {"$set": ram_doc}, upsert=True)
            await database.collection(col).update_one({"_id": shyam_id}, {"$set": shyam_doc}, upsert=True)
        await database.collection("partner_settings").update_one(
            {"_id": ram_id},
            {
                "$set": {
                    "_id": ram_id,
                    "partnerId": ram_id,
                    "isStoreOpen": True,
                    "acceptingNewOrders": True,
                    "autoScheduleEnabled": False,
                    "openingTime": "00:00",
                    "closingTime": "23:59",
                }
            },
            upsert=True,
        )
        await database.collection("partner_settings").update_one(
            {"_id": shyam_id},
            {
                "$set": {
                    "_id": shyam_id,
                    "partnerId": shyam_id,
                    "isStoreOpen": True,
                    "acceptingNewOrders": True,
                    "autoScheduleEnabled": False,
                    "openingTime": "00:00",
                    "closingTime": "23:59",
                }
            },
            upsert=True,
        )

        # Seed two partner services including a shared master slug to prove collision safety too
        svc_ram_shirt = f"svc-ram-shirt-{suffix}"
        svc_shyam_shoes = f"svc-shyam-shoes-{suffix}"
        await database.collection("partner_services").insert_one(
            {
                "_id": svc_ram_shirt,
                "id": svc_ram_shirt,
                "partnerId": ram_id,
                "categoryName": "Wash & Iron",
                "name": "Shirt Wash & Iron",
                "price": 120,
                "unit": "piece",
                "enabled": True,
                "approvalStatus": "approved",
            }
        )
        await database.collection("partner_services").insert_one(
            {
                "_id": svc_shyam_shoes,
                "id": svc_shyam_shoes,
                "partnerId": shyam_id,
                "categoryName": "Shoe Cleaning",
                "name": "Sneaker Deep Clean",
                "price": 220,
                "unit": "pair",
                "enabled": True,
                "approvalStatus": "approved",
            }
        )

        return {
            "anil": anil,
            "ram_id": ram_id,
            "shyam_id": shyam_id,
            "addr_id": addr_id,
            "svc_ram_shirt": svc_ram_shirt,
            "svc_shyam_shoes": svc_shyam_shoes,
            "created_orders": created_orders,
        }

    env = anyio.run(setup)
    yield env

    async def cleanup():
        docs = await database.find_many("customer_orders", {"userId": env["anil"].id})
        for d in docs or []:
            oid = str(d.get("_id") or "")
            if oid:
                await database.collection("customer_orders").delete_many({"_id": oid})
                await database.collection("order_financials").delete_many({"_id": oid})
                await database.collection("gateway_payments").delete_many({"orderId": oid})
        await database.collection("customer_carts").delete_many({"userId": env["anil"].id})
        await database.collection("customer_addresses").delete_many({"_id": addr_id})
        await database.collection("partner_services").delete_many({"_id": env["svc_ram_shirt"]})
        await database.collection("partner_services").delete_many({"_id": env["svc_shyam_shoes"]})
        for col in ("partner_profiles", "partners", "catalog_partners", "partner_settings"):
            await database.collection(col).delete_many({"_id": ram_id})
            await database.collection(col).delete_many({"_id": shyam_id})
        for uid in created_users:
            await database.collection("users").delete_many({"_id": uid})
            await database.collection("wallets").delete_many({"user_id": uid})
            await database.collection("wallet_transactions").delete_many({"user_id": uid})
            await database.collection("gateway_payments").delete_many({"accountId": uid})

    anyio.run(cleanup)


def _create_verified_rzp_payment(client: TestClient, headers: dict[str, str], amount: float) -> str:
    ord_res = client.post(
        "/api/payments/razorpay/order",
        headers=headers,
        json={"amount": float(amount), "purpose": "QuickPress Order"},
    )
    assert ord_res.status_code in (200, 201), ord_res.text
    ord_data = ord_res.json()
    rzp_pid = f"pay_{uuid.uuid4().hex[:12]}"
    ver = client.post(
        "/api/payments/razorpay/verify",
        headers=headers,
        json={
            "paymentId": ord_data["paymentId"],
            "razorpay_order_id": ord_data["gatewayOrderId"],
            "razorpay_payment_id": rzp_pid,
            "razorpay_signature": _sign(ord_data["gatewayOrderId"], rzp_pid),
        },
    )
    assert ver.status_code == 200 and ver.json()["verified"] is True, ver.text
    return ord_data["paymentId"]


def test_offline_partner_never_falls_back_to_other_open_store(client, split_env):
    anil = split_env["anil"]
    headers = _auth(anil)
    ram_id = split_env["ram_id"]
    shyam_id = split_env["shyam_id"]

    # Turn Shyam OFFLINE across profile + settings while Ram stays ONLINE
    async def _set_shyam_offline():
        await database.collection("partner_profiles").update_one(
            {"_id": shyam_id},
            {"$set": {"isOnline": False, "isStoreOpen": False, "acceptingNewOrders": False, "open": False}},
        )
        await database.collection("partner_settings").update_one(
            {"_id": shyam_id},
            {"$set": {"isStoreOpen": False, "acceptingNewOrders": False}},
        )

    anyio.run(_set_shyam_offline)

    # 1. Single-store checkout for Shyam MUST fail 422 and NEVER route to Ram
    single_fail = client.post(
        "/api/orders",
        headers=headers,
        json={
            "partnerId": shyam_id,
            "addressId": split_env["addr_id"],
            "items": [
                {
                    "id": split_env["svc_shyam_shoes"],
                    "name": "Sneaker Deep Clean",
                    "qty": 1,
                    "price": 220,
                    "partnerId": shyam_id,
                }
            ],
            "pickup": {"date": "today", "slot": "morning", "express": False},
            "payment": {"mode": "cod", "label": "Cash on delivery"},
        },
    )
    assert single_fail.status_code == 422, single_fail.text
    assert "shyam" in single_fail.text.lower() or "offline" in single_fail.text.lower()

    # Confirm zero orders leaked onto Ram!
    orders_for_ram = anyio.run(lambda: database.find_many("customer_orders", {"partnerId": ram_id}))
    assert len(orders_for_ram) == 0

    # 2. Multi-partner checkout (Ram online + Shyam offline) MUST reject atomically BEFORE claiming payment!
    pay_id = _create_verified_rzp_payment(client, headers, 600.0)
    multi_fail = client.post(
        "/api/orders",
        headers=headers,
        json={
            "addressId": split_env["addr_id"],
            "items": [
                {"id": split_env["svc_ram_shirt"], "name": "Shirt Wash & Iron", "qty": 1, "price": 120, "partnerId": ram_id},
                {"id": split_env["svc_shyam_shoes"], "name": "Sneaker Deep Clean", "qty": 1, "price": 220, "partnerId": shyam_id},
            ],
            "pickup": {"date": "today", "slot": "morning", "express": False},
            "payment": {"mode": "online", "label": "UPI", "paymentId": pay_id},
            "idempotencyKey": f"idem-offline-fail-{uuid.uuid4().hex[:6]}",
        },
    )
    assert multi_fail.status_code == 422, multi_fail.text

    # Zero partial orders created and Razorpay payment remains UNCLAIMED so user doesn't lose money!
    all_orders = anyio.run(lambda: database.find_many("customer_orders", {"userId": anil.id}))
    assert len(all_orders) == 0
    gw_doc = anyio.run(lambda: database.find_one("gateway_payments", {"_id": pay_id}))
    assert not gw_doc.get("consumedByOrderId")


def test_model_b_multi_partner_cart_auto_split_and_zero_bypass(client, split_env):
    anil = split_env["anil"]
    headers = _auth(anil)
    ram_id = split_env["ram_id"]
    shyam_id = split_env["shyam_id"]

    client.delete("/api/cart", headers=headers)

    # 1. Add Shirt from Ram AND Shoes from Shyam into the SAME cart (and even duplicate slug test!)
    r1 = client.post(
        "/api/cart/items",
        headers=headers,
        json={
            "id": split_env["svc_ram_shirt"],
            "name": "Shirt Wash & Iron",
            "qty": 1,
            "price": 120,
            "partnerId": ram_id,
            "partnerName": "Ram Wash & Iron",
        },
    )
    assert r1.status_code == 201, r1.text

    r2 = client.post(
        "/api/cart/items",
        headers=headers,
        json={
            "id": split_env["svc_shyam_shoes"],
            "name": "Sneaker Deep Clean",
            "qty": 1,
            "price": 220,
            "partnerId": shyam_id,
            "partnerName": "Shyam Shoe & Blanket Care",
        },
    )
    assert r2.status_code == 201, r2.text

    # Verify adding shared master slug on BOTH stores preserves both without wiping Ram's cart!
    s_ram = client.post(
        "/api/cart/items",
        headers=headers,
        json={"id": "wash-fold-shared", "name": "Pant Wash", "qty": 1, "price": 80, "partnerId": ram_id, "partnerName": "Ram Wash & Iron"},
    )
    s_shyam = client.post(
        "/api/cart/items",
        headers=headers,
        json={"id": "wash-fold-shared", "name": "Blanket Wash", "qty": 1, "price": 180, "partnerId": shyam_id, "partnerName": "Shyam Shoe & Blanket Care"},
    )
    assert s_ram.status_code == 201 and s_shyam.status_code == 201

    cart_res = client.get("/api/cart", headers=headers)
    assert cart_res.status_code == 200
    cart_json = cart_res.json()
    assert len(cart_json["items"]) == 4
    assert len(cart_json["partnerGroups"]) == 2
    assert cart_json["totals"]["itemsTotal"] == 600
    assert cart_json["totals"]["grandTotal"] == sum(g["totals"]["grandTotal"] for g in cart_json["partnerGroups"])

    # Clean shared item down via DELETE to verify partner-scoped key removal removes ONLY Shyam's or Ram's cleanly
    shyam_shared_id = s_shyam.json()["id"]
    assert "__" in shyam_shared_id
    del_shared = client.delete(f"/api/cart/items/{shyam_shared_id}", headers=headers)
    assert del_shared.status_code == 200
    assert any(it["id"] == "wash-fold-shared" and it["partnerId"] == ram_id for it in del_shared.json()["items"])
    # Clean the ram shared too so checkout uses just the two core items (₹120 + ₹220 = ₹340)
    client.delete("/api/cart/items/wash-fold-shared", headers=headers)

    # 2. Verify GET /api/checkout returns 2 partnerGroups with exact combined total
    chk_res = client.get("/api/checkout?couponDiscount=50", headers=headers)
    assert chk_res.status_code == 200
    chk = chk_res.json()
    assert len(chk["partnerGroups"]) == 2
    combined_grand = chk["totals"]["grandTotal"]
    assert combined_grand == sum(g["totals"]["grandTotal"] for g in chk["partnerGroups"])
    assert chk["totals"]["couponDiscount"] == 50
    assert sum(g["totals"]["couponDiscount"] for g in chk["partnerGroups"]) == 50

    # 3. Underpaid Razorpay attempt MUST fail 402 (zero-bypass enforced on sum of all split orders!)
    underpaid_id = _create_verified_rzp_payment(client, headers, max(10.0, float(combined_grand - 25)))
    fail_under = client.post(
        "/api/orders",
        headers=headers,
        json={
            "addressId": split_env["addr_id"],
            "items": chk["items"],
            "pickup": {"date": "today", "slot": "morning", "express": False},
            "couponCode": "WELCOME50",
            "couponDiscount": 50,
            "payment": {"mode": "online", "label": "UPI", "paymentId": underpaid_id},
            "idempotencyKey": f"idem-under-{uuid.uuid4().hex[:6]}",
        },
    )
    assert fail_under.status_code == 402, fail_under.text

    # 4. Exact verified Razorpay payment splits cleanly into 2 independent child orders!
    full_pay_id = _create_verified_rzp_payment(client, headers, float(combined_grand))
    idem_key = f"idem-split-{uuid.uuid4().hex[:8]}"
    place_res = client.post(
        "/api/orders",
        headers=headers,
        json={
            "addressId": split_env["addr_id"],
            "items": chk["items"],
            "pickup": {"date": "today", "slot": "morning", "express": False},
            "couponCode": "WELCOME50",
            "couponDiscount": 50,
            "payment": {"mode": "online", "label": "UPI", "paymentId": full_pay_id},
            "idempotencyKey": idem_key,
        },
    )
    assert place_res.status_code == 201, place_res.text
    placed = place_res.json()
    assert placed["splitGroupId"]
    assert len(placed["orders"]) == 2

    ord_ram, ord_shyam = placed["orders"][0], placed["orders"][1]
    assert ord_ram["partner"]["id"] == ram_id
    assert ord_shyam["partner"]["id"] == shyam_id
    assert len(ord_ram["items"]) == 1 and ord_ram["items"][0]["id"] == split_env["svc_ram_shirt"]
    assert len(ord_shyam["items"]) == 1 and ord_shyam["items"][0]["id"] == split_env["svc_shyam_shoes"]
    assert ord_ram["splitGroupId"] == placed["splitGroupId"] == ord_shyam["splitGroupId"]
    assert ord_ram["siblingOrderIds"] == [ord_ram["id"], ord_shyam["id"]]
    assert ord_ram["otp"]["pickup"] != ord_shyam["otp"]["pickup"]
    assert ord_ram["payment"]["paid"] is True and ord_shyam["payment"]["paid"] is True
    assert ord_ram["totals"]["grandTotal"] + ord_shyam["totals"]["grandTotal"] == combined_grand

    # Confirm internal Margin Guard confidential fields are NEVER leaked to customer response
    for o in (ord_ram, ord_shyam):
        assert "marginGuard" not in o and "shortfall" not in o

    # Confirm exact coupon sum in persisted DB docs (zero rounding loss)
    db_ram = anyio.run(lambda: database.find_one("customer_orders", {"_id": ord_ram["id"]}))
    db_shyam = anyio.run(lambda: database.find_one("customer_orders", {"_id": ord_shyam["id"]}))
    assert int(db_ram["couponDiscount"]) + int(db_shyam["couponDiscount"]) == 50

    # Confirm cart cleared once
    assert len(client.get("/api/cart", headers=headers).json()["items"]) == 0

    # 5. Idempotency replay returns the SAME 2 split orders without creating duplicates
    replay_same = client.post(
        "/api/orders",
        headers=headers,
        json={
            "addressId": split_env["addr_id"],
            "items": chk["items"],
            "pickup": {"date": "today", "slot": "morning", "express": False},
            "payment": {"mode": "online", "label": "UPI", "paymentId": full_pay_id},
            "idempotencyKey": idem_key,
        },
    )
    assert replay_same.status_code == 201
    assert [o["id"] for o in replay_same.json()["orders"]] == [ord_ram["id"], ord_shyam["id"]]

    # 6. Payment anti-replay: reusing SAME full_pay_id with a NEW idempotency key MUST FAIL 402!
    replay_steal = client.post(
        "/api/orders",
        headers=headers,
        json={
            "addressId": split_env["addr_id"],
            "items": chk["items"],
            "pickup": {"date": "today", "slot": "morning", "express": False},
            "payment": {"mode": "online", "label": "UPI", "paymentId": full_pay_id},
            "idempotencyKey": f"idem-new-{uuid.uuid4().hex[:8]}",
        },
    )
    assert replay_steal.status_code == 402


def test_model_b_wallet_split_checkout(client, split_env):
    anil = split_env["anil"]
    headers = _auth(anil)
    ram_id = split_env["ram_id"]
    shyam_id = split_env["shyam_id"]

    # Fund Anil's wallet cleanly
    async def _seed_wallet():
        await database.collection("wallets").update_one(
            {"_id": f"wlt-{anil.id}"},
            {
                "$set": {
                    "_id": f"wlt-{anil.id}",
                    "user_id": anil.id,
                    "balance": 1000.0,
                    "pending_balance": 0.0,
                    "reward_balance": 0.0,
                    "membership_credits": 0.0,
                    "currency": "INR",
                }
            },
            upsert=True,
        )

    anyio.run(_seed_wallet)

    res = client.post(
        "/api/orders",
        headers=headers,
        json={
            "addressId": split_env["addr_id"],
            "items": [
                {"id": split_env["svc_ram_shirt"], "name": "Shirt Wash & Iron", "qty": 1, "price": 120, "partnerId": ram_id},
                {"id": split_env["svc_shyam_shoes"], "name": "Sneaker Deep Clean", "qty": 1, "price": 220, "partnerId": shyam_id},
            ],
            "pickup": {"date": "today", "slot": "morning", "express": False},
            "payment": {"mode": "wallet", "label": "QuickPress Wallet", "paymentId": "wallet"},
            "idempotencyKey": f"idem-wlt-{uuid.uuid4().hex[:8]}",
        },
    )
    assert res.status_code == 201, res.text
    data = res.json()
    assert len(data["orders"]) == 2
    assert all(o["payment"]["paid"] is True and o["payment"]["mode"] == "wallet" for o in data["orders"])
    total_charged = sum(o["totals"]["grandTotal"] for o in data["orders"])
    wlt_doc = anyio.run(lambda: database.find_one("wallets", {"user_id": anil.id}))
    assert float(wlt_doc["balance"]) == pytest.approx(1000.0 - total_charged, abs=1.0)


"""End-to-end tests for Partner Own-Fleet Self-Delivery (Choice 1B)."""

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
from app.services.automation_service import haversine_km
from app.services.distance_rate_engine import distance_rate_engine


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
def own_fleet_env(client, monkeypatch):
    async def _fake_cust(**kwargs):
        return {"id": f"cust_{uuid.uuid4().hex[:12]}"}

    async def _fake_order(*args, **kwargs):
        return {"id": f"order_{uuid.uuid4().hex[:14]}", "status": "created"}

    monkeypatch.setattr(razorpay_client, "create_or_fetch_customer", _fake_cust)
    monkeypatch.setattr(razorpay_client, "create_order", _fake_order)

    suffix = uuid.uuid4().hex[:6]
    partner_id = f"PRT-OF-{suffix.upper()}"
    addr_id = f"addr-of-{suffix}"
    svc_id = f"svc-of-{suffix}"
    pan_digits = f"{1000 + (uuid.uuid4().int % 8999)}"
    partner_pan = f"ABCPK{pan_digits}Z"
    created_users: list[str] = []

    async def setup():
        customer = await user_repository.create(
            User(
                id=str(uuid.uuid4()),
                firebase_uid=f"fb-cust-of-{suffix}",
                role=Role.customer,
                phone=f"+9197{uuid.uuid4().int % 10**8:08d}",
                email=f"cust-of-{suffix}@quickpress.in",
                display_name="Rohan OwnFleet Customer",
                status=UserStatus.active,
                is_verified=True,
                is_onboarded=True,
            )
        )
        created_users.append(customer.id)

        partner_user = await user_repository.create(
            User(
                id=str(uuid.uuid4()),
                firebase_uid=f"fb-prt-of-{suffix}",
                role=Role.partner,
                phone=f"+9196{uuid.uuid4().int % 10**8:08d}",
                email=f"prt-of-{suffix}@quickpress.in",
                display_name="Maharaja Mega Laundry",
                status=UserStatus.active,
                is_verified=True,
                is_onboarded=True,
            )
        )
        created_users.append(partner_user.id)

        await database.collection("customer_addresses").insert_one(
            {
                "_id": addr_id,
                "userId": customer.id,
                "type": "home",
                "label": "Home",
                "line": "Nadrai Gate, Kasganj",
                "street": "Nadrai Gate",
                "city": "Kasganj",
                "state": "Uttar Pradesh",
                "pincode": "207123",
                "phone": customer.phone,
                "isDefault": True,
                "latitude": 27.8080,
                "longitude": 78.6420,
            }
        )

        # Store ~2.6 km away with partner_own_fleet enabled
        partner_doc = {
            "_id": partner_id,
            "id": partner_id,
            "partnerId": partner_id,
            "userId": partner_user.id,
            "businessName": "Maharaja Mega Laundry",
            "name": "Maharaja Mega Laundry",
            "ownerName": "Maharaja Owner",
            "phone": partner_user.phone,
            "email": partner_user.email,
            "city": "Kasganj",
            "state": "Uttar Pradesh",
            "address": "Soron Gate Main Market",
            "latitude": 27.8260,
            "longitude": 78.6590,
            "isVerified": True,
            "verified": True,
            "isOnline": True,
            "isStoreOpen": True,
            "acceptingNewOrders": True,
            "open": True,
            "status": "active",
            "pan": partner_pan,
            "gstRegistrationType": "unregistered",
            "entityType": "individual_huf",
            "deliveryFleetMode": "partner_own_fleet",
            "usesOwnRiders": True,
            "wallet": {"balance": 0.0, "currentBalance": 0.0, "totalEarned": 0.0},
        }
        for col in ("partner_profiles", "partners", "catalog_partners", "admin_partners"):
            await database.collection(col).update_one({"_id": partner_id}, {"$set": partner_doc}, upsert=True)
        await database.collection("partners").update_one(
            {"user_id": partner_user.id},
            {"$set": {"user_id": partner_user.id, "partner_id": partner_id, **partner_doc}},
            upsert=True,
        )
        await database.collection("partner_settings").update_one(
            {"_id": partner_id},
            {
                "$set": {
                    "_id": partner_id,
                    "partnerId": partner_id,
                    "isStoreOpen": True,
                    "acceptingNewOrders": True,
                    "autoScheduleEnabled": False,
                    "openingTime": "00:00",
                    "closingTime": "23:59",
                    "deliveryFleetMode": "partner_own_fleet",
                    "usesOwnRiders": True,
                }
            },
            upsert=True,
        )

        await database.collection("partner_services").insert_one(
            {
                "_id": svc_id,
                "id": svc_id,
                "partnerId": partner_id,
                "categoryName": "Wash & Iron",
                "name": "Premium Suit Wash & Steam",
                "price": 300,
                "unit": "piece",
                "enabled": True,
                "approvalStatus": "approved",
            }
        )

        return {
            "customer": customer,
            "partner_user": partner_user,
            "partner_id": partner_id,
            "addr_id": addr_id,
            "svc_id": svc_id,
            "pan": partner_pan,
        }

    env = anyio.run(setup)
    yield env

    async def cleanup():
        docs = await database.find_many("customer_orders", {"partnerId": partner_id})
        for d in docs or []:
            oid = str(d.get("_id") or "")
            if oid:
                await database.collection("customer_orders").delete_many({"_id": oid})
                await database.collection("order_financials").delete_many({"_id": oid})
                await database.collection("order_settlements").delete_many({"orderId": oid})
                await database.collection("settlements").delete_many({"orderId": oid})
                await database.collection("general_ledger").delete_many({"reference_id": oid})
                await database.collection("rides").delete_many({"orderId": oid})
                await database.collection("gateway_payments").delete_many({"orderId": oid})
        await database.collection("customer_carts").delete_many({"userId": env["customer"].id})
        await database.collection("customer_addresses").delete_many({"_id": addr_id})
        await database.collection("partner_services").delete_many({"_id": svc_id})
        await database.collection("partner_wallets").delete_many({"partnerId": partner_id})
        for col in ("partner_profiles", "partners", "catalog_partners", "admin_partners", "partner_settings"):
            await database.collection(col).delete_many({"_id": partner_id})
        await database.collection("partners").delete_many({"user_id": env["partner_user"].id})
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
        json={"amount": float(amount), "purpose": "QuickPress Own-Fleet Order"},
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


def _get_partner_wallet_balance(partner_id: str) -> float:
    async def _fetch():
        doc = await database.find_one("partner_profiles", {"_id": partner_id})
        wallet = (doc or {}).get("wallet") or {}
        return float(wallet.get("balance") or wallet.get("currentBalance") or 0.0)

    return anyio.run(_fetch)


def test_partner_onboarding_and_settings_persist_own_fleet(client, own_fleet_env):
    partner_id = own_fleet_env["partner_id"]
    p_user = own_fleet_env["partner_user"]
    p_headers = _auth(p_user)

    # Check initial persisted profile/settings/operations reflect own-fleet
    s_res = client.get("/api/partner/settings", headers=p_headers)
    assert s_res.status_code == 200, s_res.text
    assert s_res.json()["deliveryFleetMode"] == "partner_own_fleet"
    assert s_res.json()["usesOwnRiders"] is True

    op_res = client.get("/api/partner/operations", headers=p_headers)
    assert op_res.status_code == 200, op_res.text
    assert op_res.json()["deliveryFleetMode"] == "partner_own_fleet"
    assert op_res.json()["usesOwnRiders"] is True

    # Onboarding submission with deliveryFleetMode = partner_own_fleet persists across collections
    cities = anyio.run(lambda: database.find_many("operating_cities", {}))
    city_name = (cities[0].get("name") or cities[0].get("city")) if cities else "Kasganj"
    ob_res = client.post(
        "/api/partner/onboarding",
        headers=p_headers,
        json={
            "businessName": "Maharaja Mega Laundry",
            "ownerName": "Maharaja Owner",
            "phone": p_user.phone,
            "email": p_user.email,
            "city": city_name,
            "address": "Soron Gate Main Market",
            "pincode": "207123",
            "pan": own_fleet_env["pan"],
            "gstRegistrationType": "unregistered",
            "entityType": "individual_huf",
            "pickupRadiusKm": 8,
            "deliveryRadiusKm": 10,
            "deliveryFleetMode": "partner_own_fleet",
            "usesOwnRiders": True,
        },
    )
    assert ob_res.status_code == 200, ob_res.text
    assert ob_res.json().get("partnerId") == partner_id
    p_prof = anyio.run(lambda: database.find_one("partner_profiles", {"_id": partner_id}))
    p_set = anyio.run(lambda: database.find_one("partner_settings", {"_id": partner_id}))
    p_adm = anyio.run(lambda: database.find_one("admin_partners", {"_id": partner_id}))
    assert p_prof and p_prof.get("deliveryFleetMode") == "partner_own_fleet" and p_prof.get("usesOwnRiders") is True
    assert p_set and p_set.get("deliveryFleetMode") == "partner_own_fleet" and p_set.get("usesOwnRiders") is True
    assert p_adm and p_adm.get("deliveryFleetMode") == "partner_own_fleet" and p_adm.get("usesOwnRiders") is True

    # Toggle to quickpress_fleet via settings and back to partner_own_fleet via operations
    t1 = client.put(
        "/api/partner/settings",
        headers=p_headers,
        json={"deliveryFleetMode": "quickpress_fleet", "usesOwnRiders": False},
    )
    assert t1.status_code == 200, t1.text
    assert t1.json()["deliveryFleetMode"] == "quickpress_fleet"
    assert t1.json()["usesOwnRiders"] is False

    t2 = client.patch(
        "/api/partner/operations",
        headers=p_headers,
        json={"deliveryFleetMode": "partner_own_fleet", "usesOwnRiders": True},
    )
    assert t2.status_code == 200, t2.text
    assert t2.json()["deliveryFleetMode"] == "partner_own_fleet"
    assert t2.json()["usesOwnRiders"] is True

    # Ensure partner remains verified & online for downstream tests
    async def _restore_active():
        for col in ("partner_profiles", "partners", "catalog_partners", "admin_partners"):
            await database.collection(col).update_one(
                {"_id": partner_id},
                {
                    "$set": {
                        "isVerified": True,
                        "verified": True,
                        "isOnline": True,
                        "isStoreOpen": True,
                        "acceptingNewOrders": True,
                        "open": True,
                        "status": "active",
                        "deliveryFleetMode": "partner_own_fleet",
                        "usesOwnRiders": True,
                    }
                },
            )
        await database.collection("partner_settings").update_one(
            {"_id": partner_id},
            {
                "$set": {
                    "isStoreOpen": True,
                    "acceptingNewOrders": True,
                    "autoScheduleEnabled": False,
                    "deliveryFleetMode": "partner_own_fleet",
                    "usesOwnRiders": True,
                }
            },
        )

    anyio.run(_restore_active)


def test_own_fleet_choice1b_online_and_express_end_to_end(client, own_fleet_env):
    customer = own_fleet_env["customer"]
    p_user = own_fleet_env["partner_user"]
    partner_id = own_fleet_env["partner_id"]
    c_headers = _auth(customer)
    p_headers = _auth(p_user)

    items = [{"id": own_fleet_env["svc_id"], "name": "Premium Suit Wash & Steam", "qty": 2, "price": 300, "partnerId": partner_id}]
    dist_km = haversine_km(27.8080, 78.6420, 27.8260, 78.6590)
    expected_base_rt_fare = float(distance_rate_engine.calculate_round_trip_fare(distance_km=dist_km).totalFare)

    # 1. Place Standard Online Order via Cart -> GET /api/checkout (Free delivery over ₹499 threshold -> still grants Choice 1B payout!)
    client.delete("/api/cart", headers=c_headers)
    add_cart = client.post(
        "/api/cart/items",
        headers=c_headers,
        json={**items[0], "partnerName": "Maharaja Mega Laundry"},
    )
    assert add_cart.status_code == 201, add_cart.text
    chk = client.get("/api/checkout", headers=c_headers)
    assert chk.status_code == 200, chk.text
    grand_std = float(chk.json()["totals"]["grandTotal"])

    pay_std = _create_verified_rzp_payment(client, c_headers, grand_std)
    ord_std_res = client.post(
        "/api/orders",
        headers=c_headers,
        json={
            "partnerId": partner_id,
            "addressId": own_fleet_env["addr_id"],
            "items": items,
            "pickup": {"date": "today", "slot": "morning", "express": False},
            "payment": {"mode": "online", "label": "UPI", "paymentId": pay_std},
            "idempotencyKey": f"idem-of-std-{uuid.uuid4().hex[:6]}",
        },
    )
    assert ord_std_res.status_code == 201, ord_std_res.text
    ord_std = ord_std_res.json()["order"]
    oid_std = ord_std["id"]

    assert ord_std["deliveryFleetMode"] == "partner_own_fleet"
    assert ord_std["usesOwnRiders"] is True
    assert float(ord_std["partnerSelfDeliveryPayout"]) == pytest.approx(expected_base_rt_fare, abs=1.0)

    fin_std = anyio.run(lambda: database.find_one("order_financials", {"_id": oid_std}))
    assert fin_std is not None
    assert float(fin_std["deliverySettlement"]) == 0.0
    assert float(fin_std["partnerSelfDeliveryPayout"]) == pytest.approx(expected_base_rt_fare, abs=1.0)

    # 2. Place Express Online Order -> Choice 1B payout includes express rider share too
    from app.services.unified_finance_service import unified_finance_service

    exp_fin = anyio.run(
        lambda: unified_finance_service.calculate_checkout_price(
            items=[{"price": 300, "quantity": 2, "name": "Premium Suit Wash & Steam"}],
            distance_km=dist_km,
            is_express=True,
            partner_id=partner_id,
        )
    )
    grand_exp = float(round(float(exp_fin["customerPayable"])))
    pay_exp = _create_verified_rzp_payment(client, c_headers, grand_exp)
    ord_exp_res = client.post(
        "/api/orders",
        headers=c_headers,
        json={
            "partnerId": partner_id,
            "addressId": own_fleet_env["addr_id"],
            "items": items,
            "pickup": {"date": "today", "slot": "morning", "express": True},
            "payment": {"mode": "online", "label": "UPI", "paymentId": pay_exp},
            "idempotencyKey": f"idem-of-exp-{uuid.uuid4().hex[:6]}",
        },
    )
    assert ord_exp_res.status_code == 201, ord_exp_res.text
    ord_exp = ord_exp_res.json()["order"]
    assert float(ord_exp["partnerSelfDeliveryPayout"]) >= float(ord_std["partnerSelfDeliveryPayout"])

    # 3. Walk Standard Order through full Own-Fleet lifecycle & OTP gates
    pickup_otp = str(ord_std["otp"]["pickup"])
    delivery_otp = str(ord_std["otp"]["delivery"])
    assert len(pickup_otp) == 4 and len(delivery_otp) == 4

    acc = client.post(f"/api/partner/orders/{oid_std}/accept", headers=p_headers, json={"prepTimeMinutes": 30})
    assert acc.status_code == 200, acc.text

    # Zero QuickPress rides created & no riderAcceptDeadline
    rides_after_accept = anyio.run(lambda: database.find_many("rides", {"orderId": oid_std}))
    assert len(rides_after_accept) == 0
    db_ord = anyio.run(lambda: database.find_one("customer_orders", {"_id": oid_std}))
    assert db_ord.get("riderAcceptDeadline") is None

    # Wrong Pickup OTP -> 400
    bad_pk = client.post(
        f"/api/partner/orders/{oid_std}/own-fleet/pickup",
        headers=p_headers,
        json={"otp": "0000" if pickup_otp != "0000" else "9999", "riderName": "Ramesh Staff"},
    )
    assert bad_pk.status_code == 400

    # Valid Pickup OTP -> AT_STORE
    ok_pk = client.post(
        f"/api/partner/orders/{oid_std}/own-fleet/pickup",
        headers=p_headers,
        json={"otp": pickup_otp, "riderName": "Ramesh Staff", "riderPhone": "+919800011223", "verifiedPieces": 2},
    )
    assert ok_pk.status_code == 200, ok_pk.text
    assert ok_pk.json()["canonicalStatus"] == "at_store"

    # Start Processing & Mark Ready -> Zero Ride 2 created
    sp = client.post(f"/api/partner/orders/{oid_std}/start-processing", headers=p_headers)
    assert sp.status_code == 200, sp.text
    rdy = client.post(f"/api/partner/orders/{oid_std}/ready", headers=p_headers)
    assert rdy.status_code == 200, rdy.text
    assert (rdy.json().get("dispatchOtp") or "") == ""
    rides_after_ready = anyio.run(lambda: database.find_many("rides", {"orderId": oid_std}))
    assert len(rides_after_ready) == 0

    # Store Rider Out for Delivery
    ofd = client.post(
        f"/api/partner/orders/{oid_std}/own-fleet/out-for-delivery",
        headers=p_headers,
        json={"riderName": "Ramesh Staff", "riderPhone": "+919800011223"},
    )
    assert ofd.status_code == 200, ofd.text
    assert ofd.json()["canonicalStatus"] == "out_for_delivery"

    bal_before = _get_partner_wallet_balance(partner_id)

    # Wrong Delivery OTP -> 400
    bad_del = client.post(
        f"/api/partner/orders/{oid_std}/own-fleet/deliver",
        headers=p_headers,
        json={"otp": "0000" if delivery_otp != "0000" else "9999"},
    )
    assert bad_del.status_code == 400

    # Valid Delivery OTP -> DELIVERED & Choice 1B Settlement
    ok_del = client.post(
        f"/api/partner/orders/{oid_std}/own-fleet/deliver",
        headers=p_headers,
        json={"otp": delivery_otp, "verifiedPieces": 2},
    )
    assert ok_del.status_code == 200, ok_del.text
    assert ok_del.json()["canonicalStatus"] == "delivered"

    # Assert Choice 1B Settlement & Wallet & GL balance
    stl = anyio.run(lambda: database.find_one("order_settlements", {"orderId": oid_std}))
    assert stl is not None
    assert float(stl["totalRiderPayout"]) == 0.0
    assert float(stl["partnerSelfDeliveryPayout"]) == pytest.approx(expected_base_rt_fare, abs=1.0)
    assert stl["codCollectedByPartner"] is False
    assert float(stl["partnerWalletDelta"]) == pytest.approx(float(stl["partnerNetEarning"]), abs=0.05)

    bal_after = _get_partner_wallet_balance(partner_id)
    assert round(bal_after - bal_before, 2) == pytest.approx(float(stl["partnerWalletDelta"]), abs=0.05)

    gl_entries = anyio.run(lambda: database.find_many("general_ledger", {"reference_id": oid_std}))
    if gl_entries:
        total_dr = round(sum(float(e.get("debit") or 0.0) for e in gl_entries), 2)
        total_cr = round(sum(float(e.get("credit") or 0.0) for e in gl_entries), 2)
        assert total_dr == pytest.approx(total_cr, abs=0.05)


def test_own_fleet_choice1b_cod_cash_collected_by_partner_offset(client, own_fleet_env):
    customer = own_fleet_env["customer"]
    p_user = own_fleet_env["partner_user"]
    partner_id = own_fleet_env["partner_id"]
    c_headers = _auth(customer)
    p_headers = _auth(p_user)

    items = [{"id": own_fleet_env["svc_id"], "name": "Premium Suit Wash & Steam", "qty": 1, "price": 300, "partnerId": partner_id}]
    ord_res = client.post(
        "/api/orders",
        headers=c_headers,
        json={
            "partnerId": partner_id,
            "addressId": own_fleet_env["addr_id"],
            "items": items,
            "pickup": {"date": "today", "slot": "morning", "express": False},
            "payment": {"mode": "cod", "label": "Cash on delivery"},
            "idempotencyKey": f"idem-of-cod-{uuid.uuid4().hex[:6]}",
        },
    )
    assert ord_res.status_code == 201, ord_res.text
    ord_cod = ord_res.json()["order"]
    oid_cod = ord_cod["id"]
    grand_total = float(ord_cod["totals"]["grandTotal"])
    expected_self_payout = float(ord_cod["partnerSelfDeliveryPayout"])
    assert expected_self_payout > 0.0

    # Walk full Own-Fleet lifecycle to delivery
    acc_cod = client.post(f"/api/partner/orders/{oid_cod}/accept", headers=p_headers, json={"prepTimeMinutes": 30})
    assert acc_cod.status_code == 200, acc_cod.text
    pk_cod = client.post(
        f"/api/partner/orders/{oid_cod}/own-fleet/pickup",
        headers=p_headers,
        json={"otp": str(ord_cod["otp"]["pickup"]), "riderName": "Store Captain"},
    )
    assert pk_cod.status_code == 200, pk_cod.text
    sp_cod = client.post(f"/api/partner/orders/{oid_cod}/start-processing", headers=p_headers)
    assert sp_cod.status_code == 200, sp_cod.text
    rdy_cod = client.post(f"/api/partner/orders/{oid_cod}/ready", headers=p_headers)
    assert rdy_cod.status_code == 200, rdy_cod.text
    ofd_cod = client.post(
        f"/api/partner/orders/{oid_cod}/own-fleet/out-for-delivery",
        headers=p_headers,
        json={"riderName": "Store Captain"},
    )
    assert ofd_cod.status_code == 200, ofd_cod.text

    bal_before = _get_partner_wallet_balance(partner_id)
    del_res = client.post(
        f"/api/partner/orders/{oid_cod}/own-fleet/deliver",
        headers=p_headers,
        json={"otp": str(ord_cod["otp"]["delivery"]), "cashCollected": True},
    )
    assert del_res.status_code == 200, del_res.text
    assert del_res.json()["canonicalStatus"] == "delivered"

    # COD collected by Partner -> Choice 1B: partner_net includes delivery payout, minus COD cash held by store
    stl = anyio.run(lambda: database.find_one("order_settlements", {"orderId": oid_cod}))
    assert stl is not None
    assert stl["codCollectedByPartner"] is True
    assert float(stl["totalRiderPayout"]) == 0.0
    assert float(stl["partnerSelfDeliveryPayout"]) == pytest.approx(expected_self_payout, abs=0.05)
    expected_delta = round(float(stl["partnerNetEarning"]) - grand_total, 2)
    assert float(stl["partnerWalletDelta"]) == pytest.approx(expected_delta, abs=0.05)

    bal_after = _get_partner_wallet_balance(partner_id)
    assert round(bal_after - bal_before, 2) == pytest.approx(expected_delta, abs=0.05)

    # Confirm GL debit hits Partner Payable (2010), NOT Rider Cash (1030), and Debits == Credits
    gl_entries = anyio.run(lambda: database.find_many("general_ledger", {"reference_id": oid_cod}))
    assert len(gl_entries) > 0
    total_dr = round(sum(float(e.get("debit") or 0.0) for e in gl_entries), 2)
    total_cr = round(sum(float(e.get("credit") or 0.0) for e in gl_entries), 2)
    assert total_dr == pytest.approx(total_cr, abs=0.05)
    cod_debit_accounts = [int(e["account_code"]) for e in gl_entries if float(e.get("debit") or 0.0) > 0]
    assert 2010 in cod_debit_accounts
    assert 1030 not in cod_debit_accounts

"""Integration tests for Partner Store Own Rider Captain App login, isolation, and settlement."""

from __future__ import annotations

import hashlib
import hmac
import json
import uuid

import pytest
from fastapi.testclient import TestClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus
from app.services import razorpay_client
from app.services.settlement_engine import settlement_engine


def _auth(user: User) -> dict[str, str]:
    token, _ = create_access_token(user.id, user.role.value)
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture()
def client():
    with TestClient(create_app()) as test_client:
        yield test_client


@pytest.fixture()
def own_rider_env(client, monkeypatch):
    async def _fake_cust(**kwargs):
        return {"id": f"cust_{uuid.uuid4().hex[:12]}"}

    async def _fake_order(*args, **kwargs):
        return {"id": f"order_{uuid.uuid4().hex[:14]}", "status": "created"}

    async def _fake_qr_code(*args, **kwargs):
        qr_id = f"qr_test_{uuid.uuid4().hex[:10]}"
        amt = float(kwargs.get("amount") or 350.0)
        return {
            "id": qr_id,
            "entity": "qr_code",
            "image_url": f"https://rzp.io/i/{qr_id}",
            "qr_string": f"upi://pay?pa=quickpress@icici&pn=QuickPress&am={amt:.2f}",
            "payment_amount": int(round(amt * 100)),
            "status": "active",
            "mode": "test",
        }

    async def _fake_fetch_qr(*args, **kwargs):
        return {"paid": False, "status": "active"}

    async def _fake_close_qr(*args, **kwargs):
        return {"id": args[0] if args else "qr_closed", "status": "closed"}

    monkeypatch.setattr(razorpay_client, "create_or_fetch_customer", _fake_cust)
    monkeypatch.setattr(razorpay_client, "create_order", _fake_order)
    monkeypatch.setattr(razorpay_client, "create_dynamic_qr_code", _fake_qr_code)
    monkeypatch.setattr(razorpay_client, "fetch_qr_payments", _fake_fetch_qr)
    monkeypatch.setattr(razorpay_client, "close_qr_code", _fake_close_qr)

    suffix = uuid.uuid4().hex[:6]
    webhook_secret = f"whsec_own_{suffix}"
    monkeypatch.setenv("RAZORPAY_WEBHOOK_SECRET", webhook_secret)
    monkeypatch.setenv("APP_ENV", "test")

    admin_id = f"adm-own-{suffix}"
    cust_id = f"cust-own-{suffix}"
    addr_id = f"addr-own-{suffix}"
    gig_rider_id = f"CAP-GIG-{suffix.upper()}"
    created_partner_ids: list[str] = []
    created_user_ids: list[str] = [admin_id, cust_id, gig_rider_id]
    created_rider_ids: list[str] = [gig_rider_id]

    async def setup():
        admin_user = await user_repository.create(
            User(
                id=admin_id,
                firebase_uid=f"fb-adm-own-{suffix}",
                role=Role.admin,
                phone=f"+9191{uuid.uuid4().int % 10**8:08d}",
                email=f"admin-own-{suffix}@quickpress.in",
                display_name="Ops Admin",
                status=UserStatus.active,
                is_verified=True,
                is_onboarded=True,
            )
        )
        cust_user = await user_repository.create(
            User(
                id=cust_id,
                firebase_uid=f"fb-cust-own-{suffix}",
                role=Role.customer,
                phone=f"+9192{uuid.uuid4().int % 10**8:08d}",
                email=f"cust-own-{suffix}@quickpress.in",
                display_name="Customer OwnTest",
                status=UserStatus.active,
                is_verified=True,
                is_onboarded=True,
            )
        )
        gig_phone = f"+9193{uuid.uuid4().int % 10**8:08d}"
        gig_user = await user_repository.create(
            User(
                id=gig_rider_id,
                firebase_uid=f"fb-gig-own-{suffix}",
                role=Role.rider,
                phone=gig_phone,
                email=f"gig-own-{suffix}@quickpress.in",
                display_name="Public Gig Captain",
                status=UserStatus.active,
                is_verified=True,
                is_onboarded=True,
                linked_id=gig_rider_id,
            )
        )
        await database.collection("rider_profiles").update_one(
            {"_id": gig_rider_id},
            {
                "$set": {
                    "_id": gig_rider_id,
                    "id": gig_rider_id,
                    "riderId": gig_rider_id,
                    "userId": gig_rider_id,
                    "fullName": "Public Gig Captain",
                    "phone": gig_phone,
                    "city": "Kasganj",
                    "riderType": "quickpress_fleet",
                    "status": "active",
                    "isVerified": True,
                    "verified": True,
                    "isOnboarded": True,
                    "isOnline": True,
                    "floatingCash": 0.0,
                    "cashInHand": 0.0,
                    "lat": 27.8082,
                    "lng": 78.6450,
                }
            },
            upsert=True,
        )
        await database.collection("rider_wallets").update_one(
            {"_id": gig_rider_id},
            {"$set": {"_id": gig_rider_id, "riderId": gig_rider_id, "balance": 0.0, "lifetimeEarned": 0.0}},
            upsert=True,
        )
        await database.collection("customer_addresses").update_one(
            {"_id": addr_id},
            {
                "$set": {
                    "_id": addr_id,
                    "userId": cust_id,
                    "type": "home",
                    "label": "Home",
                    "line": "Civil Lines, Kasganj",
                    "cityLine": "Kasganj, Uttar Pradesh",
                    "street": "Civil Lines",
                    "city": "Kasganj",
                    "state": "Uttar Pradesh",
                    "pincode": "207123",
                    "phone": cust_user.phone,
                    "isDefault": True,
                    "latitude": 27.8080,
                    "longitude": 78.6420,
                }
            },
            upsert=True,
        )
        await database.collection("cities").update_one(
            {"_id": f"city-kas-own-{suffix}"},
            {
                "$set": {
                    "_id": f"city-kas-own-{suffix}",
                    "id": f"city-kas-own-{suffix}",
                    "city": "Kasganj",
                    "name": "Kasganj",
                    "lat": 27.8083,
                    "lng": 78.6477,
                    "status": "Live",
                }
            },
            upsert=True,
        )
        return {
            "admin": admin_user,
            "customer": cust_user,
            "gig_rider": gig_user,
            "gig_phone": gig_phone,
            "addr_id": addr_id,
            "webhook_secret": webhook_secret,
            "created_partner_ids": created_partner_ids,
            "created_user_ids": created_user_ids,
            "created_rider_ids": created_rider_ids,
        }

    env = client.portal.call(setup)
    yield env

    async def cleanup():
        for pid in env["created_partner_ids"]:
            for col in (
                "partner_profiles",
                "partners",
                "catalog_partners",
                "admin_partners",
                "partner_settings",
                "partner_services",
                "partner_wallets",
                "partner_wallet_transactions",
            ):
                await database.collection(col).delete_many({"$or": [{"_id": pid}, {"partnerId": pid}]})
            orders = await database.find_many("customer_orders", {"partnerId": pid})
            for o in orders or []:
                oid = str(o.get("_id") or "")
                if oid:
                    await database.collection("customer_orders").delete_many({"_id": oid})
                    await database.collection("order_financials").delete_many({"_id": oid})
                    await database.collection("order_settlements").delete_many({"orderId": oid})
                    await database.collection("rides").delete_many({"orderId": oid})
                    await database.collection("gateway_qr_codes").delete_many({"orderId": oid})
            own_rids = await database.find_many("rider_profiles", {"employerPartnerId": pid})
            for r in own_rids or []:
                rid = str(r.get("_id") or "")
                if rid:
                    env["created_rider_ids"].append(rid)
                uid = str(r.get("userId") or "")
                if uid:
                    env["created_user_ids"].append(uid)

        for rid in set(env["created_rider_ids"]):
            for col in ("rider_profiles", "rider_wallets"):
                await database.collection(col).delete_many({"$or": [{"_id": rid}, {"riderId": rid}]})
            await database.collection("rider_wallet_transactions").delete_many({"riderId": rid})
            await database.collection("riders").delete_many({"rider_id": rid})
        for uid in set(env["created_user_ids"]):
            await database.collection("users").delete_many({"_id": uid})
            await database.collection("riders").delete_many({"user_id": uid})
        await database.collection("customer_addresses").delete_many({"_id": addr_id})
        await database.collection("cities").delete_many({"_id": f"city-kas-own-{suffix}"})

    client.portal.call(cleanup)


def _create_partner_with_service(
    client: TestClient,
    env: dict,
    adm_headers: dict[str, str],
    *,
    name: str,
    own_fleet: bool,
) -> tuple[str, User, str]:
    pan = f"ABCDX{uuid.uuid4().int % 9000 + 1000}F"
    phone = f"98{uuid.uuid4().int % 10**8:08d}"
    res = client.post(
        "/api/admin/partners",
        headers=adm_headers,
        json={
            "businessName": name,
            "ownerName": f"{name} Owner",
            "phone": phone,
            "email": f"{uuid.uuid4().hex[:6]}@quickpress.in",
            "city": "Kasganj",
            "address": "Station Road, Kasganj",
            "latitude": 27.8083,
            "longitude": 78.6477,
            "gstRegistrationType": "unregistered",
            "pan": pan,
            "commissionRate": 15.0 if own_fleet else 22.0,
            "partnerType": "independent",
            "deliveryFleetMode": "partner_own_fleet" if own_fleet else "quickpress_fleet",
            "usesOwnRiders": own_fleet,
            "deliverySubsidyOwner": "partner" if own_fleet else "platform",
        },
    )
    assert res.status_code == 200, res.text
    created = res.json()
    pid = created["partnerId"]
    env["created_partner_ids"].append(pid)
    env["created_user_ids"].append(created["userId"])

    svc_id = f"svc-{uuid.uuid4().hex[:6]}"
    client.portal.call(
        database.collection("partner_services").insert_one,
        {
            "_id": svc_id,
            "id": svc_id,
            "partnerId": pid,
            "categoryName": "Wash & Fold",
            "name": "Premium Laundry",
            "price": 180.0,
            "unit": "kg",
            "enabled": True,
            "approvalStatus": "approved",
        },
    )
    p_user = client.portal.call(user_repository.by_id, created["userId"])
    assert p_user is not None
    return pid, p_user, svc_id


def test_own_rider_onboarding_isolation_cod_and_qr_settlement(client: TestClient, own_rider_env: dict):
    adm_headers = _auth(own_rider_env["admin"])
    cust_headers = _auth(own_rider_env["customer"])
    gig_headers = _auth(own_rider_env["gig_rider"])

    # 1. Create Shop A (Own Fleet), Shop B (Own Fleet), and Public Store C (QuickPress Fleet)
    pid_a, p_user_a, svc_a = _create_partner_with_service(
        client, own_rider_env, adm_headers, name="Shop A OwnFleet", own_fleet=True
    )
    pid_b, p_user_b, _svc_b = _create_partner_with_service(
        client, own_rider_env, adm_headers, name="Shop B OwnFleet", own_fleet=True
    )
    pid_c, p_user_c, svc_c = _create_partner_with_service(
        client, own_rider_env, adm_headers, name="Shop C PublicGig", own_fleet=False
    )
    pa_headers = _auth(p_user_a)
    pb_headers = _auth(p_user_b)
    pc_headers = _auth(p_user_c)

    # 2. Enforce 1 Phone = 1 Role Mode (adding existing Gig Captain as Own Rider fails with 409)
    conflict_res = client.post(
        "/api/partner/own-riders",
        headers=pa_headers,
        json={"name": "Conflict Gig", "phone": own_rider_env["gig_phone"], "vehicle": "Bike"},
    )
    assert conflict_res.status_code == 409, conflict_res.text

    # 3. Partner A creates Staff A1 & Staff A2; Partner B creates Staff B1
    s_a1_phone = f"96{uuid.uuid4().int % 10**8:08d}"
    s_a2_phone = f"95{uuid.uuid4().int % 10**8:08d}"
    s_b1_phone = f"94{uuid.uuid4().int % 10**8:08d}"

    res_a1 = client.post(
        "/api/partner/own-riders",
        headers=pa_headers,
        json={"name": "Raju Staff A1", "phone": s_a1_phone, "vehicle": "Store Bike", "plate": "UP87AA1111"},
    )
    res_a2 = client.post(
        "/api/partner/own-riders",
        headers=pa_headers,
        json={"name": "Sonu Staff A2", "phone": s_a2_phone, "vehicle": "Scooter", "plate": "UP87AA2222"},
    )
    res_b1 = client.post(
        "/api/partner/own-riders",
        headers=pb_headers,
        json={"name": "Monu Staff B1", "phone": s_b1_phone, "vehicle": "Store Bike", "plate": "UP87BB3333"},
    )
    assert res_a1.status_code == 200 and res_a2.status_code == 200 and res_b1.status_code == 200
    a1_id = res_a1.json()["rider"]["riderId"]
    a2_id = res_a2.json()["rider"]["riderId"]
    b1_id = res_b1.json()["rider"]["riderId"]
    assert a1_id.startswith("own-")

    a1_user = client.portal.call(user_repository.by_phone, f"+91{s_a1_phone}", Role.rider)
    a2_user = client.portal.call(user_repository.by_phone, f"+91{s_a2_phone}", Role.rider)
    b1_user = client.portal.call(user_repository.by_phone, f"+91{s_b1_phone}", Role.rider)
    assert a1_user is not None and a2_user is not None and b1_user is not None

    a1_headers = _auth(a1_user)
    a2_headers = _auth(a2_user)
    b1_headers = _auth(b1_user)

    # 4. OTP Auth profile bypasses gig KYC and exposes Store Staff metadata cleanly
    me_a1 = client.get("/api/auth/me", headers=a1_headers).json()
    assert me_a1["riderType"] == "partner_own_fleet"
    assert me_a1["employerPartnerId"] == pid_a
    assert me_a1["employerPartnerName"] == "Shop A OwnFleet"
    assert me_a1["isOnboarded"] is True
    assert me_a1["isVerified"] is True

    dash_a1 = client.get("/api/rider/dashboard", headers=a1_headers).json()
    assert dash_a1["riderType"] == "partner_own_fleet"
    assert dash_a1["isOwnFleetStaff"] is True
    assert dash_a1["earningsToday"] == 0.0

    # Withdraw must be blocked with 403 for Own Rider
    wd_res = client.post("/api/rider/wallet/withdraw", headers=a1_headers, json={"amount": 50})
    assert wd_res.status_code == 403

    # 5. Customer places COD Order 1 at Shop A and COD Order C at Public Store C
    ord1_res = client.post(
        "/api/orders",
        headers=cust_headers,
        json={
            "partnerId": pid_a,
            "addressId": own_rider_env["addr_id"],
            "items": [{"id": svc_a, "name": "Premium Laundry", "qty": 2, "price": 180.0, "partnerId": pid_a}],
            "pickup": {"date": "today", "slot": "morning", "express": True},
            "payment": {"mode": "cod", "label": "Cash on delivery"},
            "idempotencyKey": f"idem-own1-{uuid.uuid4().hex[:6]}",
        },
    )
    assert ord1_res.status_code == 201, ord1_res.text
    ord1 = ord1_res.json()["order"]
    oid1 = ord1["id"]
    grand_total1 = float(ord1["totals"]["grandTotal"])

    ordc_res = client.post(
        "/api/orders",
        headers=cust_headers,
        json={
            "partnerId": pid_c,
            "addressId": own_rider_env["addr_id"],
            "items": [{"id": svc_c, "name": "Premium Laundry", "qty": 2, "price": 180.0, "partnerId": pid_c}],
            "pickup": {"date": "today", "slot": "morning", "express": True},
            "payment": {"mode": "cod", "label": "Cash on delivery"},
            "idempotencyKey": f"idem-pubc-{uuid.uuid4().hex[:6]}",
        },
    )
    assert ordc_res.status_code == 201, ordc_res.text
    oidc = ordc_res.json()["order"]["id"]

    # Partners accept both orders
    assert client.post(f"/api/partner/orders/{oid1}/accept", headers=pa_headers, json={"prepTimeMinutes": 30}).status_code == 200
    assert client.post(f"/api/partner/orders/{oidc}/accept", headers=pc_headers, json={"prepTimeMinutes": 30}).status_code == 200

    # 6. Cross-Pool & Cross-Shop Isolation checks
    gig_offers = client.get("/api/rider/offers", headers=gig_headers).json()
    assert not any(o.get("orderId") == oid1 or o.get("id") == oid1 for o in gig_offers)
    assert client.post(f"/api/rider/orders/{oid1}/accept", headers=gig_headers).status_code == 403

    b1_offers = client.get("/api/rider/offers", headers=b1_headers).json()
    assert not any(o.get("orderId") == oid1 or o.get("id") == oid1 for o in b1_offers)
    assert client.post(f"/api/rider/orders/{oid1}/accept", headers=b1_headers).status_code == 403

    a1_offers = client.get("/api/rider/offers", headers=a1_headers).json()
    assert any(o.get("orderId") == oid1 and o.get("isOwnFleetTask") is True and o.get("fare") == 0.0 for o in a1_offers)
    assert not any(o.get("orderId") == oidc or o.get("id") == oidc for o in a1_offers)
    assert client.post(f"/api/rider/orders/{oidc}/accept", headers=a1_headers).status_code == 403

    # Partner A explicitly assigns Order 1 to Staff A1 -> Staff A2 gets 409 trying to steal it
    assign_res = client.post(
        f"/api/partner/orders/{oid1}/own-fleet/assign-rider",
        headers=pa_headers,
        json={"riderId": a1_id},
    )
    assert assign_res.status_code == 200, assign_res.text
    assert client.post(f"/api/rider/orders/{oid1}/accept", headers=a2_headers).status_code == 409

    # 7. Walk Full Own-Rider App Lifecycle on Order 1 (Pickup -> Direct Store Check-in -> Geofenced Start Delivery -> Cash COD -> Delivery OTP)
    raw1 = client.portal.call(database.find_one, "customer_orders", {"_id": oid1})
    pickup_otp1 = str(raw1["pickupOtp"])
    delivery_otp1 = str((raw1.get("otp") or {}).get("delivery", {}).get("code") or raw1.get("deliveryOtp") or "")

    pk_res = client.post(
        f"/api/rider/orders/{oid1}/verify-pickup-otp",
        headers=a1_headers,
        json={"otp": pickup_otp1, "latitude": 27.8080, "longitude": 78.6420, "bagTag": "OWN-BAG-1", "verifiedPieces": 2},
    )
    assert pk_res.status_code == 200, pk_res.text

    drop_res = client.post(
        f"/api/rider/orders/{oid1}/drop-at-partner",
        headers=a1_headers,
        json={"latitude": 27.8083, "longitude": 78.6477},
    )
    assert drop_res.status_code == 200, drop_res.text

    # Partner A marks Ready
    ready_res = client.post(f"/api/partner/orders/{oid1}/complete", headers=pa_headers)
    assert ready_res.status_code == 200, ready_res.text

    # Geofence remains strictly enforced on start-delivery (far GPS blocked)
    far_start = client.post(
        f"/api/rider/orders/{oid1}/start-delivery",
        headers=a1_headers,
        json={"latitude": 28.6139, "longitude": 77.2090},
    )
    assert far_start.status_code == 400

    # Valid Store GPS starts delivery directly with ZERO Dispatch OTP
    start_res = client.post(
        f"/api/rider/orders/{oid1}/start-delivery",
        headers=a1_headers,
        json={"latitude": 27.8083, "longitude": 78.6477},
    )
    assert start_res.status_code == 200, start_res.text
    assert start_res.json()["status"] in ("out_for_delivery", "ready-for-delivery")

    # Own Rider collects COD cash -> recorded under codCollectedByPartner, NEVER Captain floatingCash
    cash_res = client.post(f"/api/rider/orders/{oid1}/collect-cash", headers=a1_headers)
    assert cash_res.status_code == 200, cash_res.text
    cash_json = cash_res.json()
    assert cash_json["codCollectedByPartner"] is True
    assert float(cash_json.get("floatingCash") or 0.0) == 0.0

    deliv_res = client.post(
        f"/api/rider/orders/{oid1}/verify-delivery-otp",
        headers=a1_headers,
        json={"otp": delivery_otp1, "latitude": 27.8080, "longitude": 78.6420, "cashCollected": True, "requirePaymentConfirmed": True},
    )
    assert deliv_res.status_code == 200, deliv_res.text

    async def _verify_cod_settlement():
        a1_prof = await database.find_one("rider_profiles", {"_id": a1_id})
        a1_wal = await database.find_one("rider_wallets", {"_id": a1_id})
        stl = await database.find_one("order_settlements", {"orderId": oid1})
        ord_after = await database.find_one("customer_orders", {"_id": oid1})
        return a1_prof, a1_wal, stl, ord_after

    a1_prof, a1_wal, stl1, ord1_after = client.portal.call(_verify_cod_settlement)
    assert float(a1_prof.get("floatingCash") or 0.0) == 0.0
    assert float((a1_wal or {}).get("balance") or 0.0) == 0.0
    assert ord1_after["codCollectedByPartner"] is True
    assert ord1_after["ownRiderCashCollectedBy"] == a1_id
    assert float(stl1["totalRiderPayout"]) == 0.0
    assert stl1["codCollectedByPartner"] is True
    expected_delta1 = round(float(stl1["partnerNetEarning"]) - grand_total1, 2)
    assert float(stl1["partnerWalletDelta"]) == pytest.approx(expected_delta1, abs=0.05)

    # Partner Own-Riders & Rider Dashboard/Wallet reflect Staff A1's Shop Cash & 1 delivery
    roster = client.get("/api/partner/own-riders", headers=pa_headers).json()["ownRiders"]
    a1_row = next(r for r in roster if r["riderId"] == a1_id)
    assert a1_row["deliveriesToday"] == 1
    assert a1_row["cashCollectedToday"] == pytest.approx(grand_total1, abs=0.05)

    a1_wallet_view = client.get("/api/rider/wallet", headers=a1_headers).json()
    assert float(a1_wallet_view["balance"]) == 0.0
    assert float(a1_wallet_view["shopCashCollectedToday"]) == pytest.approx(grand_total1, abs=0.05)

    # 8. Order 2: Own Rider collects payment digitally via Doorstep Razorpay QR Webhook
    ord2_res = client.post(
        "/api/orders",
        headers=cust_headers,
        json={
            "partnerId": pid_a,
            "addressId": own_rider_env["addr_id"],
            "items": [{"id": svc_a, "name": "Premium Laundry", "qty": 2, "price": 180.0, "partnerId": pid_a}],
            "pickup": {"date": "today", "slot": "morning", "express": True},
            "payment": {"mode": "cod", "label": "Cash on delivery"},
            "idempotencyKey": f"idem-own2-{uuid.uuid4().hex[:6]}",
        },
    )
    assert ord2_res.status_code == 201, ord2_res.text
    oid2 = ord2_res.json()["order"]["id"]
    grand_total2 = float(ord2_res.json()["order"]["totals"]["grandTotal"])

    assert client.post(f"/api/partner/orders/{oid2}/accept", headers=pa_headers, json={"prepTimeMinutes": 30}).status_code == 200
    assert client.post(f"/api/partner/orders/{oid2}/own-fleet/assign-rider", headers=pa_headers, json={"riderId": a1_id}).status_code == 200

    raw2 = client.portal.call(database.find_one, "customer_orders", {"_id": oid2})
    assert client.post(
        f"/api/rider/orders/{oid2}/verify-pickup-otp",
        headers=a1_headers,
        json={"otp": str(raw2["pickupOtp"]), "latitude": 27.8080, "longitude": 78.6420, "bagTag": "OWN-BAG-2", "verifiedPieces": 2},
    ).status_code == 200
    assert client.post(
        f"/api/rider/orders/{oid2}/drop-at-partner",
        headers=a1_headers,
        json={"latitude": 27.8083, "longitude": 78.6477},
    ).status_code == 200
    assert client.post(f"/api/partner/orders/{oid2}/complete", headers=pa_headers).status_code == 200
    assert client.post(
        f"/api/rider/orders/{oid2}/start-delivery",
        headers=a1_headers,
        json={"latitude": 27.8083, "longitude": 78.6477},
    ).status_code == 200

    qr_res = client.post(f"/api/rider/orders/{oid2}/razorpay-qr", headers=a1_headers)
    assert qr_res.status_code == 200, qr_res.text
    qr_id = qr_res.json()["qrId"]

    wh_body = json.dumps({
        "event_id": f"evt_own_{uuid.uuid4().hex[:8]}",
        "event": "qr_code.credited",
        "payload": {
            "qr_code": {"entity": {"id": qr_id, "notes": {"orderId": oid2, "riderId": a1_id}}},
            "payment": {"entity": {"id": f"pay_own_{uuid.uuid4().hex[:8]}", "amount": int(round(grand_total2 * 100)), "acquirer_data": {"rrn": "998877665544"}}},
        },
    }).encode("utf-8")
    wh_sig = hmac.new(own_rider_env["webhook_secret"].encode("utf-8"), wh_body, hashlib.sha256).hexdigest()
    assert client.post(
        "/api/payments/razorpay/webhook",
        content=wh_body,
        headers={"Content-Type": "application/json", "x-razorpay-signature": wh_sig},
    ).status_code == 200

    raw2_ready = client.portal.call(database.find_one, "customer_orders", {"_id": oid2})
    del_otp2 = str((raw2_ready.get("otp") or {}).get("delivery", {}).get("code") or raw2_ready.get("deliveryOtp") or "")
    assert client.post(
        f"/api/rider/orders/{oid2}/verify-delivery-otp",
        headers=a1_headers,
        json={"otp": del_otp2, "latitude": 27.8080, "longitude": 78.6420, "requirePaymentConfirmed": True},
    ).status_code == 200

    async def _verify_qr_settlement():
        a1_prof2 = await database.find_one("rider_profiles", {"_id": a1_id})
        a1_wal2 = await database.find_one("rider_wallets", {"_id": a1_id})
        stl2 = await database.find_one("order_settlements", {"orderId": oid2})
        return a1_prof2, a1_wal2, stl2

    a1_prof2, a1_wal2, stl2 = client.portal.call(_verify_qr_settlement)
    assert float(a1_prof2.get("floatingCash") or 0.0) == 0.0
    assert float((a1_wal2 or {}).get("balance") or 0.0) == 0.0
    assert float(stl2["totalRiderPayout"]) == 0.0
    assert stl2["codCollectedByPartner"] is False
    assert float(stl2["partnerWalletDelta"]) == pytest.approx(float(stl2["partnerNetEarning"]), abs=0.05)

    # 9. Partner disables Staff A2 -> open order unassigned & JWT revoked immediately
    ord3_res = client.post(
        "/api/orders",
        headers=cust_headers,
        json={
            "partnerId": pid_a,
            "addressId": own_rider_env["addr_id"],
            "items": [{"id": svc_a, "name": "Premium Laundry", "qty": 2, "price": 180.0, "partnerId": pid_a}],
            "pickup": {"date": "today", "slot": "morning", "express": True},
            "payment": {"mode": "cod", "label": "Cash on delivery"},
            "idempotencyKey": f"idem-own3-{uuid.uuid4().hex[:6]}",
        },
    )
    assert ord3_res.status_code == 201
    oid3 = ord3_res.json()["order"]["id"]
    assert client.post(f"/api/partner/orders/{oid3}/accept", headers=pa_headers, json={"prepTimeMinutes": 30}).status_code == 200
    assert client.post(f"/api/partner/orders/{oid3}/own-fleet/assign-rider", headers=pa_headers, json={"riderId": a2_id}).status_code == 200

    dis_res = client.patch(f"/api/partner/own-riders/{a2_id}", headers=pa_headers, json={"isActive": False})
    assert dis_res.status_code == 200
    assert dis_res.json()["status"] == "disabled"

    ord3_after = client.portal.call(database.find_one, "customer_orders", {"_id": oid3})
    assert ord3_after.get("assignedRiderId") is None

    revoked_check = client.get("/api/rider/profile", headers=a2_headers)
    assert revoked_check.status_code in (401, 403), revoked_check.text


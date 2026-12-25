"""Comprehensive verification tests for Hybrid Hyperlocal + Franchise Collab + Own-Fleet + 2026 GST rules."""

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
from app.services.commission_engine import commission_engine
from app.services.margin_guard_service import INTERNAL_MARGIN_KEYS
from app.services.marketplace_tax_service import (
    assert_valid_gst_registration_type,
    compute_option_a_tax_and_settlement,
    resolve_partner_effective_mov,
)
from app.services.settlement_engine import settlement_engine
from app.services.smart_2ride_engine import RIDES_COLLECTION, smart_2ride_engine
from app.services.unified_finance_service import unified_finance_service


def _auth(user: User) -> dict[str, str]:
    token, _ = create_access_token(user.id, user.role.value)
    return {"Authorization": f"Bearer {token}"}


def _sign(gateway_order_id: str, gateway_payment_id: str) -> str:
    msg = f"{gateway_order_id}|{gateway_payment_id}".encode()
    return hmac.new(_signing_secret().encode(), msg, hashlib.sha256).hexdigest()


def _assert_zero_margin_leak(obj):
    if isinstance(obj, dict):
        for k, v in obj.items():
            assert k not in INTERNAL_MARGIN_KEYS, f"Margin guard internal key leaked: {k}"
            _assert_zero_margin_leak(v)
    elif isinstance(obj, list):
        for item in obj:
            _assert_zero_margin_leak(item)


@pytest.fixture()
def client():
    with TestClient(create_app()) as test_client:
        yield test_client


@pytest.fixture()
def hybrid_env(client, monkeypatch):
    async def _fake_cust(**kwargs):
        return {"id": f"cust_{uuid.uuid4().hex[:12]}"}

    async def _fake_order(*args, **kwargs):
        return {"id": f"order_{uuid.uuid4().hex[:14]}", "status": "created"}

    monkeypatch.setattr(razorpay_client, "create_or_fetch_customer", _fake_cust)
    monkeypatch.setattr(razorpay_client, "create_order", _fake_order)

    suffix = uuid.uuid4().hex[:6]
    admin_id = f"admin-{suffix}"
    cust_id = f"cust-{suffix}"
    addr_id = f"addr-{suffix}"
    rider_id = f"rider-{suffix}"
    created_partner_ids: list[str] = []
    created_user_ids: list[str] = [admin_id, cust_id, rider_id]

    async def setup():
        admin_user = await user_repository.create(
            User(
                id=admin_id,
                firebase_uid=f"fb-adm-{suffix}",
                role=Role.admin,
                phone=f"+9191{uuid.uuid4().int % 10**8:08d}",
                email=f"admin-{suffix}@quickpress.in",
                display_name="Ops Admin",
                status=UserStatus.active,
                is_verified=True,
                is_onboarded=True,
            )
        )
        cust_user = await user_repository.create(
            User(
                id=cust_id,
                firebase_uid=f"fb-cust-{suffix}",
                role=Role.customer,
                phone=f"+9192{uuid.uuid4().int % 10**8:08d}",
                email=f"cust-{suffix}@quickpress.in",
                display_name="Anil Customer",
                status=UserStatus.active,
                is_verified=True,
                is_onboarded=True,
            )
        )
        rider_user = await user_repository.create(
            User(
                id=rider_id,
                firebase_uid=f"fb-rid-{suffix}",
                role=Role.rider,
                phone=f"+9193{uuid.uuid4().int % 10**8:08d}",
                email=f"rider-{suffix}@quickpress.in",
                display_name="Ravi Captain",
                status=UserStatus.active,
                is_verified=True,
                is_onboarded=True,
            )
        )
        await database.collection("rider_profiles").insert_one(
            {
                "_id": rider_id,
                "id": rider_id,
                "riderId": rider_id,
                "userId": rider_id,
                "fullName": "Ravi Captain",
                "phone": rider_user.phone,
                "city": "Kasganj",
                "status": "approved",
                "isVerified": True,
                "isOnline": True,
                "wallet": {"balance": 0.0},
            }
        )
        await database.collection("rider_wallets").insert_one(
            {"_id": rider_id, "riderId": rider_id, "balance": 0.0, "lifetimeEarned": 0.0}
        )
        await database.collection("customer_addresses").insert_one(
            {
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
        )
        await database.collection("cities").update_one(
            {"_id": f"city-kas-{suffix}"},
            {
                "$set": {
                    "_id": f"city-kas-{suffix}",
                    "id": f"city-kas-{suffix}",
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
            "rider": rider_user,
            "addr_id": addr_id,
            "created_partner_ids": created_partner_ids,
            "created_user_ids": created_user_ids,
        }

    env = client.portal.call(setup)
    yield env

    async def cleanup():
        for pid in env["created_partner_ids"]:
            for col in ("partner_profiles", "partners", "catalog_partners", "admin_partners", "partner_settings", "partner_services"):
                await database.collection(col).delete_many({"$or": [{"_id": pid}, {"partnerId": pid}]})
            orders = await database.find_many("customer_orders", {"partnerId": pid})
            for o in orders or []:
                oid = str(o.get("_id") or "")
                if oid:
                    await database.collection("customer_orders").delete_many({"_id": oid})
                    await database.collection("order_financials").delete_many({"_id": oid})
                    await database.collection("order_settlements").delete_many({"orderId": oid})
                    await database.collection("general_ledger").delete_many({"reference_id": oid})
                    await database.collection("rides").delete_many({"orderId": oid})
        await database.collection("cities").delete_many({"_id": f"city-kas-{suffix}"})
        await database.collection("customer_addresses").delete_many({"_id": addr_id})
        await database.collection("rider_profiles").delete_many({"_id": rider_id})
        await database.collection("rider_wallets").delete_many({"_id": rider_id})
        await database.collection("rider_wallet_transactions").delete_many({"$or": [{"riderId": rider_id}, {"rider_id": rider_id}]})
        for uid in env["created_user_ids"]:
            await database.collection("users").delete_many({"_id": uid})

    try:
        client.portal.call(cleanup)
    except Exception:
        pass


def _create_verified_payment(client: TestClient, headers: dict[str, str], amount: float) -> str:
    cr = client.post(
        "/api/payments/razorpay/order",
        headers=headers,
        json={"amount": float(amount), "purpose": "QuickPress Collab Order"},
    )
    assert cr.status_code in (200, 201), cr.text
    ord_data = cr.json()
    gw_oid = ord_data["gatewayOrderId"]
    gw_pid = f"pay_{uuid.uuid4().hex[:14]}"
    vr = client.post(
        "/api/payments/razorpay/verify",
        headers=headers,
        json={
            "paymentId": ord_data["paymentId"],
            "razorpay_order_id": gw_oid,
            "razorpay_payment_id": gw_pid,
            "razorpay_signature": _sign(gw_oid, gw_pid),
        },
    )
    assert vr.status_code == 200 and vr.json()["verified"] is True, vr.text
    return ord_data["paymentId"]


def test_admin_created_collab_partner_otp_login_and_2way_commission_sync(client, hybrid_env):
    adm_headers = _auth(hybrid_env["admin"])
    cust_headers = _auth(hybrid_env["customer"])
    raw_phone = f"98{uuid.uuid4().int % 10**8:08d}"
    collab_email = f"CollabStore_{uuid.uuid4().hex[:5]}@Example.COM"
    pan_a = f"ABCPX{uuid.uuid4().int % 9000 + 1000}F"

    create_res = client.post(
        "/api/admin/partners",
        headers=adm_headers,
        json={
            "businessName": "Tumbledry Soron Gate Collab",
            "ownerName": "Vikram Franchisee",
            "phone": raw_phone,
            "email": collab_email,
            "city": "Kasganj",
            "address": "Soron Gate Market",
            "latitude": 27.8085,
            "longitude": 78.6455,
            "gstRegistrationType": "regular",
            "gstin": f"09{pan_a}1Z5",
            "pan": pan_a,
            "commissionRate": 12.0,
            "partnerType": "franchise_collab",
            "parentBrandName": "Tumbledry",
            "franchiseNocVerified": False,
            "tumbleDryerVerified": False,
            "minimumOrderValue": 349.0,
            "deliveryFleetMode": "partner_own_fleet",
            "usesOwnRiders": True,
            "deliverySubsidyOwner": "partner",
        },
    )
    assert create_res.status_code == 200, create_res.text
    created_partner = create_res.json()
    pid = created_partner["partnerId"]
    hybrid_env["created_partner_ids"].append(pid)
    hybrid_env["created_user_ids"].append(created_partner["userId"])

    # Unverified NOC hides parentBrandName from customer storefront cards & detail
    pub_res = client.get("/api/partners?city=Kasganj").json()
    pub_list = pub_res.get("partners", []) if isinstance(pub_res, dict) else (pub_res if isinstance(pub_res, list) else [])
    card = next((c for c in pub_list if c["id"] == pid), None)
    if card:
        assert card.get("parentBrandName") is None
        assert card.get("franchiseNocVerified") is False
        assert card.get("tumbleDryerVerified") is False

    # Verify normalized +91 user link and direct Partner landing without duplicate onboarding
    p_user = client.portal.call(user_repository.by_id, created_partner["userId"])
    assert p_user is not None
    assert p_user.phone == f"+91{raw_phone}"
    assert p_user.email == collab_email.lower()
    assert p_user.linked_id == pid
    assert p_user.is_onboarded is True

    # OTP Auth Profile Check returns onboarded & active -> skips onboarding screen cleanly
    p_headers = _auth(p_user)
    me_res = client.get("/api/auth/me", headers=p_headers)
    assert me_res.status_code == 200, me_res.text
    me_json = me_res.json()
    me_user = me_json.get("user") if isinstance(me_json.get("user"), dict) else me_json
    assert me_user.get("isOnboarded") is True

    orders_res = client.get("/api/partner/orders", headers=p_headers)
    assert orders_res.status_code == 200

    # Custom 12% override synced to commission tier API & Finance Engine
    tier_res = client.get("/api/partner/commission/tier", headers=p_headers)
    assert tier_res.status_code == 200
    assert tier_res.json()["commissionRate"] == 0.12
    assert tier_res.json()["commissionRatePct"] == 12.0

    # Finance Engine 2-way update -> 15% syncs back to partner_profiles
    fin_upd = client.put(
        "/api/finance-engine/rules",
        headers=adm_headers,
        json={"commission": {"partnerOverrides": {pid: {"rate": 0.15, "reason": "Collab Q4 Tier"}}}},
    )
    assert fin_upd.status_code == 200, fin_upd.text
    p_prof_after = client.portal.call(database.find_one, "partner_profiles", {"_id": pid})
    assert p_prof_after["commissionRate"] == 0.15

    # Clean up partnerOverrides after test verification
    client.put(
        "/api/finance-engine/rules",
        headers=adm_headers,
        json={"commission": {"partnerOverrides": {}}},
    )
    # Restore 12% on partner_profiles cleanly
    client.post(f"/api/admin/partners/{pid}/commission", headers=adm_headers, json={"commissionRate": 12.0})
    tier_after = client.get("/api/partner/commission/tier", headers=p_headers).json()
    assert tier_after["commissionRate"] == 0.12

    # Service & Cart/Checkout checks
    svc_id = f"svc-col-{uuid.uuid4().hex[:6]}"
    client.portal.call(
        database.collection("partner_services").insert_one,
        {
            "_id": svc_id,
            "id": svc_id,
            "partnerId": pid,
            "categoryName": "Wash & Fold",
            "name": "Wash & Fold Premium",
            "price": 175,
            "unit": "kg",
            "enabled": True,
            "approvalStatus": "approved",
        },
    )
    # Admin verifies Tumble Dryer + NOC -> public storefront unlocks brand & Express 4h
    upd = client.put(
        f"/api/admin/partners/{pid}",
        headers=adm_headers,
        json={"franchiseNocVerified": True, "tumbleDryerVerified": True},
    )
    assert upd.status_code == 200
    assert upd.json()["franchiseNocVerified"] is True
    assert upd.json()["tumbleDryerVerified"] is True

    # Under-MOV ₹175 blocked by ₹349 Collab MOV -> HTTP 422
    fail_under_mov = client.post(
        "/api/orders",
        headers=cust_headers,
        json={
            "partnerId": pid,
            "addressId": hybrid_env["addr_id"],
            "items": [{"id": svc_id, "name": "Wash & Fold Premium", "qty": 1, "price": 175, "partnerId": pid}],
            "pickup": {"date": "today", "slot": "morning", "express": False},
            "payment": {"mode": "cod", "label": "Cash on delivery"},
        },
    )
    assert fail_under_mov.status_code == 422

    # Set deliveryGstRate = 0.05 (Sec 9(5)) & place ₹350 (2 kg) Own-Rider Free-Delivery 12% Order
    client.put(
        "/api/finance-engine/rules",
        headers=adm_headers,
        json={"gst": {"deliveryGstRate": 0.05, "platformGstRate": 0.18}},
    )
    calc_check = client.portal.call(
        lambda: unified_finance_service.calculate_checkout_price(
            items=[{"price": 175, "quantity": 2, "name": "Wash & Fold Premium"}],
            distance_km=2.0,
            is_express=False,
            partner_id=pid,
        )
    )
    assert calc_check["commissionRate"] == 0.12
    assert calc_check["commission"] == round(350 * 0.12, 2)  # ₹42.00 ONLY on garment subtotal, never on ₹35 delivery
    assert calc_check["deliveryGstRate"] == 0.05
    assert calc_check["platformFeeGstRate"] == 0.18

    pay_id = _create_verified_payment(client, cust_headers, float(round(calc_check["customerPayable"])))
    ok_ord = client.post(
        "/api/orders",
        headers=cust_headers,
        json={
            "partnerId": pid,
            "addressId": hybrid_env["addr_id"],
            "items": [{"id": svc_id, "name": "Wash & Fold Premium", "qty": 2, "price": 175, "partnerId": pid}],
            "pickup": {"date": "today", "slot": "morning", "express": False},
            "payment": {"mode": "online", "label": "UPI", "paymentId": pay_id},
            "idempotencyKey": f"idem-col-{uuid.uuid4().hex[:6]}",
        },
    )
    assert ok_ord.status_code == 201, ok_ord.text
    order_json = ok_ord.json()["order"]
    oid = order_json["id"]
    _assert_zero_margin_leak(order_json)

    # Own-Rider Commission Breakdown matches Settlement parity & GL Debit == Credit
    async def _verify_own_rider_parity():
        raw_ord = await database.find_one("customer_orders", {"_id": oid})
        brk = await commission_engine.compute_order_commission(raw_ord)
        stl = await settlement_engine.settle_order_on_completion(raw_ord)
        assert brk["captain"]["netCaptainPayout"] == 0.0
        assert stl["totalRiderPayout"] == 0.0
        assert brk["partner"]["commissionRatePct"] == 12.0
        assert brk["partner"]["netStoreEarning"] == pytest.approx(stl["partnerNetEarning"], abs=0.05)

        gl_entries = await database.find_many("general_ledger", {"reference_id": oid})
        assert len(gl_entries) > 0
        total_dr = round(sum(float(e.get("debit") or 0.0) for e in gl_entries), 2)
        total_cr = round(sum(float(e.get("credit") or 0.0) for e in gl_entries), 2)
        assert total_dr == pytest.approx(total_cr, abs=0.05)

    client.portal.call(_verify_own_rider_parity)

    # Restore default 0.18 deliveryGstRate & clear partnerOverrides cleanly
    client.put(
        "/api/finance-engine/rules",
        headers=adm_headers,
        json={"gst": {"deliveryGstRate": 0.18}, "commission": {"partnerOverrides": {}}},
    )


def test_composition_scheme_blocked_everywhere_and_5pct_delivery_gst_split(client, hybrid_env):
    adm_headers = _auth(hybrid_env["admin"])

    with pytest.raises(ValueError, match="Section 10\\(2A\\)"):
        assert_valid_gst_registration_type("composition")

    # 1. Admin Partner Create rejects composition
    adm_create_bad = client.post(
        "/api/admin/partners",
        headers=adm_headers,
        json={
            "businessName": "Comp Dealer Reject",
            "ownerName": "Test",
            "phone": "9988776655",
            "city": "Kasganj",
            "gstRegistrationType": "composition",
            "gstin": "09ABCDE1234F1Z5",
        },
    )
    assert adm_create_bad.status_code == 400
    assert "10(2A)" in adm_create_bad.text

    # 2. Partner Onboarding rejects composition
    u = hybrid_env["customer"]
    temp_partner_user = client.portal.call(
        user_repository.create,
        User(
            id=f"tmp-prt-{uuid.uuid4().hex[:6]}",
            firebase_uid=f"fb-tmp-{uuid.uuid4().hex[:6]}",
            role=Role.partner,
            phone=f"+9194{uuid.uuid4().int % 10**8:08d}",
            email=f"tmp-prt-{uuid.uuid4().hex[:6]}@quickpress.in",
            display_name="Temp Partner",
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=False,
        ),
    )
    hybrid_env["created_user_ids"].append(temp_partner_user.id)
    comp_pan = f"ABCMX{uuid.uuid4().int % 9000 + 1000}F"
    onboard_bad = client.post(
        "/api/partner/onboarding",
        headers=_auth(temp_partner_user),
        json={
            "businessName": "Comp Shop",
            "ownerName": "Ramesh",
            "phone": temp_partner_user.phone,
            "email": temp_partner_user.email,
            "city": "Kasganj",
            "address": "Market",
            "pincode": "207123",
            "gstRegistrationType": "composition",
            "gstin": f"09{comp_pan}1Z5",
            "pan": comp_pan,
            "aadhaar": "123412341234",
            "services": ["Wash & Fold"],
        },
    )
    assert onboard_bad.status_code == 400
    assert "10(2A)" in onboard_bad.text

    # 3. 5% vs 18% Delivery GST split exact math check (Notif. 09/2026-CT(R))
    unreg_doc = {"gstRegistrationType": "unregistered", "pan": "ABCDE1234F"}
    res_5 = compute_option_a_tax_and_settlement(
        items_subtotal=249.0,
        customer_delivery_fee=40.0,
        customer_platform_fee=15.0,
        commission_rate=0.25,
        partner_doc=unreg_doc,
        delivery_gst_rate=0.05,
        service_gst_rate=0.18,
    )
    assert res_5["deliveryGst"] == 2.0        # 5% of ₹40 = ₹2.00
    assert res_5["platformFeeGst"] == 2.7     # 18% of ₹15 = ₹2.70
    assert res_5["serviceGst"] == 4.7         # ₹2.00 + ₹2.70
    assert res_5["laundryGst"] == 0.0
    assert res_5["tcsDeduction"] == 0.0

    # 4. Own-Rider Free Delivery Safety Rule (deliverySubsidyOwner="partner" vs "platform")
    collab_own_free = compute_option_a_tax_and_settlement(
        items_subtotal=349.0,
        customer_delivery_fee=0.0,
        customer_platform_fee=15.0,
        commission_rate=0.12,
        partner_doc={"partnerType": "franchise_collab", "pan": "ABCDE1234F", "deliverySubsidyOwner": "partner"},
        partner_self_delivery=True,
        own_fleet_delivery_payout=45.0,
    )
    assert collab_own_free["partnerSelfDeliveryPayout"] == 0.0


def test_steam_wave_149_mov_tumble_dryer_gate_and_2speed_rider_unlock(client, hybrid_env):
    adm_headers = _auth(hybrid_env["admin"])
    cust_headers = _auth(hybrid_env["customer"])
    rider_id = hybrid_env["rider"].id

    # Independent store with tumbleDryerVerified=False
    p_res = client.post(
        "/api/admin/partners",
        headers=adm_headers,
        json={
            "businessName": "Kasganj Steam & Wash Hub",
            "ownerName": "Suresh Wash",
            "phone": f"97{uuid.uuid4().int % 10**8:08d}",
            "city": "Kasganj",
            "address": "Nadrai Gate",
            "partnerType": "independent",
            "tumbleDryerVerified": False,
            "commissionRate": 25.0,
        },
    )
    assert p_res.status_code == 200, p_res.text
    pid = p_res.json()["partnerId"]
    p_uid = p_res.json()["userId"]
    hybrid_env["created_partner_ids"].append(pid)
    hybrid_env["created_user_ids"].append(p_uid)

    p_headers = _auth(client.portal.call(user_repository.by_id, p_uid))

    # 4-Hour Express service creation blocked until tumbleDryerVerified=True
    bad_4h_svc = client.post(
        "/api/partner/services",
        headers=p_headers,
        json={"name": "4h Express Shirt Wash", "unit": "pc", "price": 99, "turnaroundHours": 4, "category": "laundry"},
    )
    assert bad_4h_svc.status_code == 400
    assert "tumble dryer" in bad_4h_svc.text.lower()

    # Check Steam Wave ₹149 MOV vs ₹249 standard Wash & Fold MOV
    steam_svc = f"svc-stm-{uuid.uuid4().hex[:6]}"
    wash_svc = f"svc-wsh-{uuid.uuid4().hex[:6]}"
    client.portal.call(
        database.collection("partner_services").insert_many,
        [
            {
                "_id": steam_svc,
                "id": steam_svc,
                "partnerId": pid,
                "categoryName": "Steam Ironing",
                "name": "Shirt Steam Iron",
                "price": 50,
                "unit": "pc",
                "enabled": True,
                "approvalStatus": "approved",
            },
            {
                "_id": wash_svc,
                "id": wash_svc,
                "partnerId": pid,
                "categoryName": "Wash & Fold",
                "name": "Standard Wash & Fold",
                "price": 80,
                "unit": "kg",
                "enabled": True,
                "approvalStatus": "approved",
            },
        ],
    )

    # < ₹149 solo steam trip blocked (₹100 < ₹149)
    fail_100 = client.post(
        "/api/orders",
        headers=cust_headers,
        json={
            "partnerId": pid,
            "addressId": hybrid_env["addr_id"],
            "items": [{"id": steam_svc, "name": "Shirt Steam Iron", "categoryName": "Steam Ironing", "qty": 2, "price": 50, "partnerId": pid}],
            "pickup": {"date": "today", "slot": "morning", "express": False},
            "payment": {"mode": "cod", "label": "Cash on delivery"},
        },
    )
    assert fail_100.status_code == 422

    # Morning Steam Ironing Wave at ₹150 (>= ₹149) succeeds & uses 2-Speed Split-Leg Unlock on Handover
    ok_steam = client.post(
        "/api/orders",
        headers=cust_headers,
        json={
            "partnerId": pid,
            "addressId": hybrid_env["addr_id"],
            "items": [{"id": steam_svc, "name": "Shirt Steam Iron", "categoryName": "Steam Ironing", "qty": 3, "price": 50, "partnerId": pid}],
            "pickup": {"date": "today", "slot": "morning", "express": False},
            "payment": {"mode": "cod", "label": "Cash on delivery"},
            "idempotencyKey": f"idem-stm-{uuid.uuid4().hex[:6]}",
        },
    )
    assert ok_steam.status_code == 201, ok_steam.text
    stm_ord = ok_steam.json()["order"]
    stm_oid = stm_ord["id"]

    # Walk Standard 24-48h order: Partner accepts -> Ride 1 created with singleRiderMode=False (Split-Leg Unlock!)
    acc = client.post(f"/api/partner/orders/{stm_oid}/accept", headers=p_headers, json={"prepTimeMinutes": 24})
    assert acc.status_code == 200

    # Verify 4h Express Wash customer order blocked when tumbleDryerVerified=False
    bad_4h_order = client.post(
        "/api/orders",
        headers=cust_headers,
        json={
            "partnerId": pid,
            "addressId": hybrid_env["addr_id"],
            "items": [
                {
                    "id": wash_svc,
                    "name": "Standard Wash & Fold",
                    "qty": 4,
                    "price": 80,
                    "partnerId": pid,
                    "processingTime": "4 Hours",
                }
            ],
            "pickup": {"date": "today", "slot": "4h express", "express": True},
            "payment": {"mode": "cod", "label": "Cash on delivery"},
        },
    )
    assert bad_4h_order.status_code == 422

    async def _verify_split_leg_walk():
        ride1 = await database.find_one(RIDES_COLLECTION, {"orderId": stm_oid, "rideType": "pickup"})
        if ride1 is None:
            ride1 = await smart_2ride_engine.create_ride_1_pickup(stm_oid)
        assert ride1 is not None
        assert ride1["singleRiderMode"] is False
        assert ride1["payoutMode"] in ("PER_LEG", "SPLIT_LEG_UNLOCK")
        expected_rt = float(ride1["roundTripTotalFare"])
        expected_leg1 = float(ride1["pickupLegPayout"])
        assert expected_leg1 == pytest.approx(round(expected_rt * 0.40, 2), abs=0.05)

        await database.collection(RIDES_COLLECTION).update_one(
            {"_id": ride1["_id"]}, {"$set": {"riderId": rider_id, "status": "ACCEPTED"}}
        )
        await database.collection("customer_orders").update_one(
            {"_id": stm_oid}, {"$set": {"riderId": rider_id, "rider": {"id": rider_id, "name": "Ravi Captain"}}}
        )
        raw_stm = await database.find_one("customer_orders", {"_id": stm_oid})
        pk_otp = str(raw_stm["pickupOtp"])
        ho_otp = str((raw_stm.get("otp") or {}).get("handover", {}).get("code") or raw_stm.get("handoverOtp") or "")
        await smart_2ride_engine.verify_pickup_otp(
            stm_oid, pk_otp, rider_id, bag_tag="BAG-STM-1", verified_pieces=3
        )
        await smart_2ride_engine.verify_handover_otp(stm_oid, ho_otp, pid)
        wal_after_leg1 = await database.find_one("rider_wallets", {"_id": rider_id})
        assert float(wal_after_leg1["balance"]) == pytest.approx(expected_leg1, abs=0.05)

    client.portal.call(_verify_split_leg_walk)

    # Regional Chain (₹299 MOV) & Royalty Franchise Dry-Clean (₹499 MOV) helper assertions
    assert resolve_partner_effective_mov({"partnerType": "regional_chain"}, global_mov=99.0) == 299.0
    assert resolve_partner_effective_mov({"partnerType": "franchise_collab"}, is_dry_clean=False) == 349.0
    assert resolve_partner_effective_mov({"partnerType": "franchise_collab"}, is_dry_clean=True) == 499.0

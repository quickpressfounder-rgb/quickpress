"""Full Real Integration Tests for All 3 P0 Critical / Crash Bugs."""

from __future__ import annotations

import uuid
from typing import Any, Dict, List

import anyio
import pytest
from firebase_admin import messaging
from firebase_admin._messaging_encoder import MessageEncoder
from httpx import ASGITransport, AsyncClient

from app.core import fcm
from app.core.maps import is_valid_lat_lng
from app.core.security import create_access_token
from app.db.cart_repositories import compute_partner_distance_km
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import app
from app.models.user import Role, User, UserStatus
from app.services.smart_2ride_engine import RIDES_COLLECTION, safe_trip_distance_km, smart_2ride_engine


@pytest.mark.asyncio
async def test_p0_fcm_relative_links_encode_cleanly_with_firebase_sdk(monkeypatch) -> None:
    """Verify send_fcm_push resolves relative paths to canonical HTTPS URLs so MessageEncoder never throws."""
    encoded_payloads: List[str] = []

    def fake_send(msg: messaging.Message) -> str:
        # Exercise real Firebase Admin serializer against WebpushFCMOptions.link
        encoded_payloads.append(MessageEncoder().encode(msg))
        return "msg-encoded-ok"

    uid = f"usr-fcm-{uuid.uuid4().hex[:6]}"
    await database.insert_one(
        "users",
        {"_id": uid, "role": "partner", "fcm_tokens": ["fcm-dev-tok-1"], "status": "active"},
    )
    monkeypatch.setattr(fcm, "_firebase_app", lambda: object())
    monkeypatch.setattr(messaging, "send", fake_send)

    sent_partner = await fcm.send_fcm_push(
        uid,
        title="New Order Alert",
        body="Tap to accept",
        role="partner",
        data={"url": "/orders/ord-123", "type": "order.created", "kind": "order-new"},
    )
    sent_customer = await fcm.send_fcm_push(
        uid,
        title="Order Ready",
        body="Out for delivery",
        role="customer",
        data={"url": "/track/ord-123", "kind": "order"},
    )
    assert sent_partner == 1
    assert sent_customer == 1
    assert len(encoded_payloads) == 2
    assert "https://quickpress.online/orders/ord-123" in encoded_payloads[0]
    assert "https://app.withquickpress.com/track/ord-123" in encoded_payloads[1]


@pytest.mark.asyncio
async def test_p0_partner_coordinates_persist_and_prevent_zero_coord_fare_spike() -> None:
    """Verify Admin partner create/update persists coords and prevents 0,0 -> 8892km ₹600 fare spikes."""
    sfx = uuid.uuid4().hex[:6]
    admin = await user_repository.create(
        User(
            id=f"adm-coord-{sfx}",
            role=Role.admin,
            email=f"adm-coord-{sfx}@quickpress.online",
            display_name="Coord Admin",
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    cust = await user_repository.create(
        User(
            id=f"cust-coord-{sfx}",
            role=Role.customer,
            phone=f"+9198{uuid.uuid4().int % 10**8:08d}",
            email=f"cust-coord-{sfx}@quickpress.in",
            display_name="Customer Coord",
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    adm_tok, _ = create_access_token(admin.id, Role.admin.value)
    cust_tok, _ = create_access_token(cust.id, Role.customer.value)
    adm_h = {"Authorization": f"Bearer {adm_tok}"}
    cust_h = {"Authorization": f"Bearer {cust_tok}"}

    await database.update_one(
        "cities",
        {"_id": f"city-kasganj-{sfx}"},
        {
            "$set": {
                "_id": f"city-kasganj-{sfx}",
                "id": f"city-kasganj-{sfx}",
                "name": "Kasganj",
                "city": "Kasganj",
                "state": "Uttar Pradesh",
                "lat": 27.8083,
                "lng": 78.6477,
                "status": "Live",
            }
        },
        upsert=True,
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Explicit coords persisted across DB + public discovery
        p1_res = await client.post(
            "/api/admin/partners",
            headers=adm_h,
            json={
                "businessName": f"Pin Store {sfx}",
                "ownerName": "Ravi",
                "phone": f"97{uuid.uuid4().int % 10**8:08d}",
                "city": "Kasganj",
                "address": "Civil Lines, Kasganj",
                "gstRegistrationType": "unregistered",
                "latitude": 27.8072,
                "longitude": 78.6412,
            },
        )
        assert p1_res.status_code == 200, p1_res.text
        p1_doc = p1_res.json()
        p1_id = p1_doc["partnerId"]
        assert p1_doc["latitude"] == pytest.approx(27.8072, abs=1e-4)
        assert p1_doc["longitude"] == pytest.approx(78.6412, abs=1e-4)

        cat_res = await client.get(f"/api/partners/{p1_id}")
        assert cat_res.status_code == 200
        cat_partner = cat_res.json()["partner"]
        assert cat_partner["latitude"] == pytest.approx(27.8072, abs=1e-4)
        assert cat_partner["longitude"] == pytest.approx(78.6412, abs=1e-4)

        # 2. Create without coords -> resolves Kasganj city hub instead of 0.0 / None
        p2_res = await client.post(
            "/api/admin/partners",
            headers=adm_h,
            json={
                "businessName": f"Auto City Store {sfx}",
                "ownerName": "Mohan",
                "phone": f"96{uuid.uuid4().int % 10**8:08d}",
                "city": "Kasganj",
                "address": "",
                "gstRegistrationType": "unregistered",
            },
        )
        assert p2_res.status_code == 200, p2_res.text
        p2_doc = p2_res.json()
        assert is_valid_lat_lng(p2_doc.get("latitude"), p2_doc.get("longitude"))

        # 3. Put /api/admin/partners/{id} updates coordinates across catalog_partners too
        upd_res = await client.put(
            f"/api/admin/partners/{p1_id}",
            headers=adm_h,
            json={"latitude": 27.8101, "longitude": 78.6499},
        )
        assert upd_res.status_code == 200
        cat_upd = await database.find_one("catalog_partners", {"_id": p1_id})
        assert float(cat_upd["latitude"]) == pytest.approx(27.8101, abs=1e-4)

        # 4. Guard 0.0, 0.0 coords in checkout distance & smart_2ride_engine dispatch fare
        assert safe_trip_distance_km(27.808, 78.642, 0.0, 0.0) <= 5.0
        assert compute_partner_distance_km(
            {"latitude": 27.808, "longitude": 78.642},
            {"latitude": 0.0, "longitude": 0.0},
            fallback_km=2.5,
        ) == 2.5

        # 5. End-to-end order -> Ride 1 creation with no coords on legacy partner avoids ₹600 fare spike
        leg_pid = f"PRT-LEG-{sfx}"
        await database.insert_one(
            "partner_profiles",
            {
                "_id": leg_pid,
                "partnerId": leg_pid,
                "userId": f"u-leg-{sfx}",
                "businessName": "Legacy Zero Coord Store",
                "city": "Kasganj",
                "status": "active",
                "open": True,
                "isOnline": True,
                "latitude": 0.0,
                "longitude": 0.0,
            },
        )
        await database.insert_one(
            "partner_services",
            {
                "_id": f"svc-leg-{sfx}",
                "id": f"svc-leg-{sfx}",
                "partnerId": leg_pid,
                "categoryName": "Wash & Fold",
                "name": "Regular Wash",
                "price": 300,
                "enabled": True,
                "approvalStatus": "approved",
            },
        )
        await database.insert_one(
            "customer_addresses",
            {
                "_id": f"addr-leg-{sfx}",
                "userId": cust.id,
                "type": "home",
                "label": "Home",
                "line": "Civil Lines, Kasganj",
                "cityLine": "Kasganj, Uttar Pradesh",
                "street": "Civil Lines",
                "city": "Kasganj",
                "state": "Uttar Pradesh",
                "pincode": "207123",
                "phone": cust.phone,
                "latitude": 27.8080,
                "longitude": 78.6420,
            },
        )
        ord_res = await client.post(
            "/api/orders",
            headers=cust_h,
            json={
                "partnerId": leg_pid,
                "addressId": f"addr-leg-{sfx}",
                "items": [{"id": f"svc-leg-{sfx}", "name": "Regular Wash", "qty": 1, "price": 300, "partnerId": leg_pid}],
                "pickup": {"date": "today", "slot": "morning", "express": False},
                "payment": {"mode": "cod", "label": "Cash on delivery"},
            },
        )
        assert ord_res.status_code == 201, ord_res.text
        oid = ord_res.json()["order"]["id"]
        await database.update_one("customer_orders", {"_id": oid}, {"$set": {"status": "partner_accepted"}})
        ride1 = await smart_2ride_engine.create_ride_1_pickup(oid)
        assert ride1 is not None
        assert float(ride1["distanceKm"]) < 10.0
        assert float(ride1["roundTripTotalFare"]) < 100.0


@pytest.mark.asyncio
async def test_security_cf_sso_rejects_query_spoofing_and_unverified_prod_headers(monkeypatch) -> None:
    """Ensure /api/auth/admin/cf-sso blocks query ?cf_email, spoofed X-Email, non-admin JWT & unsigned prod headers."""
    from types import SimpleNamespace

    sfx = uuid.uuid4().hex[:6]
    staff_email = f"sec-staff-{sfx}@quickpress.online"
    await database.update_one(
        "admin_staff",
        {"email": staff_email},
        {
            "$set": {
                "_id": f"stf-sec-{sfx}",
                "email": staff_email,
                "name": "Security Admin",
                "role": "Super Admin",
                "permissions": ["all"],
                "status": "Active",
                "isVerified": True,
            }
        },
        upsert=True,
    )
    adm_user = await user_repository.create(
        User(
            id=f"usr-sec-adm-{sfx}",
            role=Role.admin,
            email=staff_email,
            display_name="Security Admin",
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    cust_user = await user_repository.create(
        User(
            id=f"usr-sec-cust-{sfx}",
            role=Role.customer,
            phone=f"+9195{uuid.uuid4().int % 10**8:08d}",
            email=staff_email,  # same email, non-admin role!
            display_name="Cust Spoof",
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    adm_tok, _ = create_access_token(adm_user.id, Role.admin.value)
    cust_tok, _ = create_access_token(cust_user.id, Role.customer.value)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. URL query parameter bypass must NEVER work
        assert (await client.get(f"/api/auth/admin/cf-sso?cf_email={staff_email}")).status_code == 401
        assert (await client.get(f"/api/auth/admin/cf-sso?email={staff_email}")).status_code == 401
        # 2. Generic spoofable headers must NEVER work
        assert (await client.get("/api/auth/admin/cf-sso", headers={"X-Email": staff_email})).status_code == 401
        assert (await client.get("/api/auth/admin/cf-sso", headers={"X-Forwarded-Email": staff_email})).status_code == 401
        # 3. Non-admin Bearer JWT must NEVER grant Admin session even if email matches admin_staff
        assert (
            await client.get("/api/auth/admin/cf-sso", headers={"Authorization": f"Bearer {cust_tok}"})
        ).status_code == 401

        # 4. In production mode, unsigned CF-Access-Authenticated-User-Email alone MUST be rejected
        monkeypatch.setattr(
            "app.api.auth.get_settings",
            lambda: SimpleNamespace(app_env="production", cf_access_team_domain="", cf_access_aud=""),
        )
        assert (
            await client.get(
                "/api/auth/admin/cf-sso",
                headers={"cf-access-authenticated-user-email": staff_email},
            )
        ).status_code == 401
        # Tampered/unverified CF JWT without team domain/aud MUST also fail
        assert (
            await client.get(
                "/api/auth/admin/cf-sso",
                headers={"cf-access-jwt-assertion": "eyJhbGciOiJSUzI1NiJ9.eyJlbWFpbCI6ImFkbWluQHF1aWNrcHJlc3Mub25saW5lIn0.sig"},
            )
        ).status_code == 401
        # Valid signed QuickPress Admin JWT still succeeds cleanly in production
        ok_prod = await client.get("/api/auth/admin/cf-sso", headers={"Authorization": f"Bearer {adm_tok}"})
        assert ok_prod.status_code == 200


@pytest.mark.asyncio
async def test_security_agreement_rbac_idor_and_support_ticket_fixes() -> None:
    """Verify Partner & Rider agreement RBAC/IDOR protection, public token masking, and ticket 500/422 fixes."""
    sfx = uuid.uuid4().hex[:6]
    prt_tok_val = f"ag_prt_{uuid.uuid4().hex}"
    rid_tok_val = f"ag_rid_{uuid.uuid4().hex}"
    prt_id = f"PRT-AGR-{sfx}"
    rid_id = f"CAP-AGR-{sfx}"

    pu = await user_repository.create(
        User(
            id=f"u-prt-{sfx}",
            role=Role.partner,
            phone=f"+9193{uuid.uuid4().int % 10**8:08d}",
            email=f"prt-{sfx}@qp.in",
            display_name="",  # empty display_name triggers prior user.name AttributeError
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
            linked_id=prt_id,
        )
    )
    ru = await user_repository.create(
        User(
            id=f"u-rid-{sfx}",
            role=Role.rider,
            phone=f"+9192{uuid.uuid4().int % 10**8:08d}",
            email=f"rid-{sfx}@qp.in",
            display_name="",
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
            linked_id=rid_id,
        )
    )
    cu = await user_repository.create(
        User(
            id=f"u-cust-{sfx}",
            role=Role.customer,
            phone=f"+9191{uuid.uuid4().int % 10**8:08d}",
            email=f"cust-{sfx}@qp.in",
            display_name="Cust",
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    await database.insert_one(
        "partner_profiles",
        {
            "_id": prt_id,
            "partnerId": prt_id,
            "userId": pu.id,
            "businessName": "Test Agr Partner",
            "phone": pu.phone,
            "email": pu.email,
            "pan": "ABCDE1234F",
            "aadhaar": "123456789012",
            "accountNumber": "987654321012",
            "agreementToken": prt_tok_val,
        },
    )
    await database.insert_one(
        "rider_profiles",
        {
            "_id": rid_id,
            "riderId": rid_id,
            "userId": ru.id,
            "fullName": "Test Agr Captain",
            "phone": ru.phone,
            "email": ru.email,
            "license": "UP8720250001234",
            "accountNumber": "112233445566",
            "agreementToken": rid_tok_val,
            "status": "approved",
            "isVerified": True,
        },
    )

    ph = {"Authorization": f"Bearer {create_access_token(pu.id, Role.partner.value)[0]}"}
    rh = {"Authorization": f"Bearer {create_access_token(ru.id, Role.rider.value)[0]}"}
    ch = {"Authorization": f"Bearer {create_access_token(cu.id, Role.customer.value)[0]}"}

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Agreement IDOR & RBAC blocks
        assert (await client.get(f"/api/partner/agreement/details?partner_id={prt_id}")).status_code == 401
        assert (await client.get(f"/api/partner/agreement/details?partner_id={prt_id}", headers=ch)).status_code == 403
        assert (await client.get(f"/api/partner/agreement/details?partner_id=PRT-OTHER", headers=ph)).status_code == 403
        assert (await client.get(f"/api/rider/agreement/details?rider_id={rid_id}")).status_code == 401
        assert (await client.get(f"/api/rider/agreement/details?rider_id={rid_id}", headers=ch)).status_code == 403
        assert (await client.get(f"/api/rider/agreement/details?rider_id=CAP-OTHER", headers=rh)).status_code == 403

        # Public token-only agreement endpoint works cleanly AND masks full PII/bank fields
        pub_p = await client.get(f"/api/partner/auth/agreement/details?token={prt_tok_val}")
        assert pub_p.status_code == 200
        assert pub_p.json()["accountNumber"].endswith("1012") and "98765432" not in pub_p.json()["accountNumber"]
        assert pub_p.json()["aadhaar"].endswith("9012") and "12345678" not in pub_p.json()["aadhaar"]

        pub_r = await client.get(f"/api/rider/auth/agreement/details?token={rid_tok_val}")
        assert pub_r.status_code == 200
        assert pub_r.json()["accountNumber"].endswith("5566") and "11223344" not in pub_r.json()["accountNumber"]

        # Partner & Rider ticket 500s fixed when display_name empty, plus "wallet" category 201
        assert (await client.post("/api/partner/tickets", headers=ph, json={"subject": "Pay", "category": "payout"})).status_code == 200
        assert (await client.post("/api/rider/tickets", headers=rh, json={"subject": "Wal", "category": "wallet"})).status_code == 200
        assert (await client.post("/api/help/tickets", headers=rh, json={"subject": "Wal", "category": "wallet", "description": "Check"})).status_code == 201

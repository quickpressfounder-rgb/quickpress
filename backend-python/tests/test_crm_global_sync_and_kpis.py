"""End-to-end integration tests for CRM Upgrade:
- 8 Tappable CRM KPIs (/api/admin/crm/kpi/{key})
- Geo-Pulse synced with Finance V2
- Global Sync ("Edit Anywhere -> Sync Everywhere") for Customer, Partner, Rider, Wallet, Loyalty, Status, Session Revocation, DPDP Erasure
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus

IST = timezone(timedelta(hours=5, minutes=30))


async def _admin_headers() -> dict[str, str]:
    admin = await user_repository.create(
        User(
            id=f"crm-adm-{uuid.uuid4().hex[:8]}",
            firebase_uid=f"uid-{uuid.uuid4().hex[:8]}",
            role=Role.admin,
            phone=f"+9193{uuid.uuid4().int % 100_000_000:08d}",
            email=f"crm-admin-{uuid.uuid4().hex[:6]}@withquickpress.com",
            display_name="CRM Admin",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    token, _ = create_access_token(admin.id, admin.role.value)
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_crm_global_sync_across_customer_partner_rider_wallet_and_sessions():
    headers = await _admin_headers()
    now_iso = datetime.now(IST).isoformat()

    # 1. Seed Customer, Partner Store, Captain + user account
    await database.insert_one("users", {
        "_id": "usr-crm-cust1",
        "id": "usr-crm-cust1",
        "role": "customer",
        "display_name": "Ramesh Gupta",
        "phone": "+919800001111",
        "email": "ramesh@example.com",
        "city": "Kasganj",
        "status": "active",
        "created_at": now_iso,
    })
    await database.insert_one("customers", {
        "_id": "usr-crm-cust1",
        "user_id": "usr-crm-cust1",
        "name": "Ramesh Gupta",
        "phone": "+919800001111",
        "city": "Kasganj",
        "status": "active",
    })

    await database.insert_one("partner_profiles", {
        "_id": "PRT-CRM-1",
        "partnerId": "PRT-CRM-1",
        "businessName": "Kasganj Clean Hub",
        "ownerName": "Mohit",
        "phone": "+919800002222",
        "city": "Kasganj",
        "pincode": "207123",
        "status": "active",
        "isVerified": True,
        "gstRegistrationType": "unregistered",
        "commissionRate": 0.25,
    })
    await database.insert_one("stores", {
        "_id": "PRT-CRM-1",
        "businessName": "Kasganj Clean Hub",
        "city": "Kasganj",
    })
    await database.insert_one("catalog_partners", {
        "_id": "PRT-CRM-1",
        "businessName": "Kasganj Clean Hub",
    })

    await database.insert_one("users", {
        "_id": "usr-crm-rdr1",
        "role": "rider",
        "linked_id": "CAP-CRM-1",
        "display_name": "Vikram Pilot",
        "phone": "+919800003333",
        "active_session_id": "rsess_active_1",
        "status": "active",
    })
    await database.insert_one("rider_profiles", {
        "_id": "CAP-CRM-1",
        "riderId": "CAP-CRM-1",
        "userId": "usr-crm-rdr1",
        "fullName": "Vikram Pilot",
        "name": "Vikram Pilot",
        "phone": "+919800003333",
        "city": "Kasganj",
        "status": "active",
        "kycStatus": "verified",
        "vehicleType": "Motorcycle",
        "vehicleNumber": "UP87AA1111",
    })

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 2. Edit Customer globally in CRM -> updates users + customers + GET /api/admin/customers/{id}
        r_cust = await client.put(
            "/api/admin/crm/profile/customer/usr-crm-cust1",
            json={"name": "Ramesh Kumar Gupta", "city": "Aligarh", "pincode": "202001", "isVip": True},
            headers=headers,
        )
        assert r_cust.status_code == 200
        u_doc = await database.find_one("users", {"_id": "usr-crm-cust1"})
        c_doc = await database.find_one("customers", {"_id": "usr-crm-cust1"})
        assert u_doc["display_name"] == "Ramesh Kumar Gupta"
        assert u_doc["city"] == "Aligarh"
        assert c_doc["city"] == "Aligarh"

        # 3. Edit Partner Store in CRM -> rejects GST Composition scheme (Sec 10(2A))
        r_comp = await client.put(
            "/api/admin/crm/profile/partner/PRT-CRM-1",
            json={"gstRegistrationType": "composition"},
            headers=headers,
        )
        assert r_comp.status_code == 400

        # Valid Partner Edit: Partner Track + Commission + MOV + Own Fleet -> propagates to stores, partner_settings, catalog_partners
        r_prt = await client.put(
            "/api/admin/crm/profile/partner/PRT-CRM-1",
            json={
                "partnerType": "franchise_collab",
                "parentBrandName": "FabClean India",
                "commissionRate": 14,
                "minimumOrderValue": 349,
                "deliveryFleetMode": "partner_own_fleet",
                "gstRegistrationType": "regular",
                "gstin": "09ABCDE1234F1Z5",
                "bankName": "State Bank of India",
                "ifsc": "SBIN0001234",
            },
            headers=headers,
        )
        assert r_prt.status_code == 200
        p_prof = await database.find_one("partner_profiles", {"_id": "PRT-CRM-1"})
        p_set = await database.find_one("partner_settings", {"_id": "PRT-CRM-1"})
        p_cat = await database.find_one("catalog_partners", {"_id": "PRT-CRM-1"})
        assert p_prof["minimumOrderValue"] == 349.0
        assert p_prof["commissionRate"] == pytest.approx(0.14, abs=0.001)
        assert p_set["usesOwnRiders"] is True
        assert p_cat["deliveryFleetMode"] == "partner_own_fleet"

        # 4. Wallet & Loyalty adjustment -> updates user_wallets + customer_wallets + loyalty
        r_wlt = await client.post(
            "/api/admin/crm/wallet-adjust",
            json={"entityType": "customer", "entityId": "usr-crm-cust1", "amount": 150, "type": "credit", "reason": "CRM Goodwill"},
            headers=headers,
        )
        assert r_wlt.status_code == 200
        assert r_wlt.json()["newBalance"] == 150.0
        cw = await database.find_one("customer_wallets", {"_id": "usr-crm-cust1"})
        assert cw["balance"] == 150.0

        r_loy = await client.post(
            "/api/admin/crm/loyalty-adjust",
            json={"entityId": "usr-crm-cust1", "points": 250, "reason": "VIP Milestone"},
            headers=headers,
        )
        assert r_loy.status_code == 200
        assert r_loy.json()["newPoints"] == 250

        # 5. Revoke Rider Sessions -> invalidates rider token immediately
        rider_tok, _ = create_access_token("usr-crm-rdr1", "rider", session_id="rsess_active_1")
        r_rev = await client.post("/api/admin/crm/profile/rider/CAP-CRM-1/revoke-sessions", headers=headers)
        assert r_rev.status_code == 200
        r_me = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {rider_tok}"})
        assert r_me.status_code == 401

        # 6. DPDP Section 12 Statutory Erasure -> anonymizes Customer PII cleanly
        r_dpdp = await client.post(
            "/api/admin/crm/dpdp/customer/usr-crm-cust1/erase",
            json={"reason": "Customer requested Section 12 deletion"},
            headers=headers,
        )
        assert r_dpdp.status_code == 200
        u_after = await database.find_one("users", {"_id": "usr-crm-cust1"})
        assert u_after["dpdpErased"] is True
        assert u_after["email"].endswith("@dpdp-erased.invalid")


@pytest.mark.asyncio
async def test_crm_all_8_kpi_drilldowns_and_geo_pulse():
    headers = await _admin_headers()
    today_iso = datetime.now(IST).isoformat()

    await database.insert_one("customer_orders", {
        "_id": "ord-crm-1",
        "code": "QPCRM1",
        "status": "delivered",
        "createdAt": today_iso,
        "city": "Kasganj",
        "userId": "usr-crm-cust2",
        "customerName": "Anita Sharma",
        "partnerId": "PRT-CRM-2",
        "partner": {"id": "PRT-CRM-2", "name": "Royal Laundry", "city": "Kasganj"},
        "paymentMode": "upi",
        "payment": {"mode": "upi", "status": "paid", "paid": True},
        "totals": {"itemsTotal": 400.0, "grandTotal": 415.0},
        "financialSnapshot": {
            "itemsSubtotal": 400.0,
            "platformFee": 15.0,
            "commission": 80.0,
            "partnerAmount": 320.0,
            "riderAmount": 40.0,
            "grandTotal": 415.0,
        },
    })

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        gp = await client.get("/api/admin/crm/geo-pulse?timeframe=today&city=Kasganj", headers=headers)
        assert gp.status_code == 200
        gp_body = gp.json()
        assert gp_body["summary"]["totalSales"] == pytest.approx(415.0, abs=0.05)

        for key in (
            "accounts",
            "territory_gmv",
            "net_margin",
            "active_fleet",
            "churn_risk",
            "refund_disputes",
            "pending_kyc",
            "cod_exposure",
        ):
            kr = await client.get(f"/api/admin/crm/kpi/{key}?timeframe=today&city=Kasganj", headers=headers)
            assert kr.status_code == 200
            kb = kr.json()
            assert kb["kpiKey"] == key
            assert "components" in kb
            assert "columns" in kb
            assert "rows" in kb


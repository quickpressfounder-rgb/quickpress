from __future__ import annotations

from datetime import datetime, timedelta, timezone
import uuid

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
            id=f"prt-adm-{uuid.uuid4().hex[:8]}",
            firebase_uid=f"uid-{uuid.uuid4().hex[:8]}",
            role=Role.admin,
            phone=f"+9194{uuid.uuid4().int % 100_000_000:08d}",
            email=f"prt-admin-{uuid.uuid4().hex[:6]}@withquickpress.com",
            display_name="Partner Ops Admin",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    token, _ = create_access_token(admin.id, admin.role.value)
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_partners_command_cohorts_filters_and_all_6_kpis():
    headers = await _admin_headers()
    now_ist = datetime.now(IST)
    today_iso = now_ist.isoformat()
    yesterday_iso = (now_ist - timedelta(days=1)).isoformat()

    # 1. Registered GST Franchise Collab store (14% commission, Own Fleet)
    await database.insert_one("partner_profiles", {
        "_id": "PRT-COLB01",
        "partnerId": "PRT-COLB01",
        "businessName": "Tumbledry Kasganj Hub",
        "ownerName": "Vikram Sethi",
        "phone": "+919800112233",
        "email": "collab@tumbledry-test.in",
        "city": "Kasganj",
        "pincode": "207123",
        "servicePincodes": ["207123"],
        "partnerType": "franchise_collab",
        "parentBrandName": "Tumbledry",
        "franchiseNocVerified": True,
        "tumbleDryerVerified": True,
        "gstRegistrationType": "regular",
        "gstin": "09ABCDE1234F1Z5",
        "pan": "ABCDE1234F",
        "deliveryFleetMode": "partner_own_fleet",
        "usesOwnRiders": True,
        "commissionRate": 0.14,
        "minimumOrderValue": 349,
        "status": "active",
        "isVerified": True,
        "createdAt": today_iso,
    })

    # 2. Unregistered Independent store (<20L, 0% GST, 25% commission, QuickPress Fleet)
    await database.insert_one("partner_profiles", {
        "_id": "PRT-INDP02",
        "partnerId": "PRT-INDP02",
        "businessName": "Shree Ganesh Wash",
        "ownerName": "Ramesh Verma",
        "phone": "+919800445566",
        "email": "ganesh@wash-test.in",
        "city": "Kasganj",
        "pincode": "207124",
        "servicePincodes": ["207124"],
        "partnerType": "independent",
        "gstRegistrationType": "unregistered",
        "pan": "VWXYZ5678K",
        "deliveryFleetMode": "quickpress_fleet",
        "usesOwnRiders": False,
        "commissionRate": 0.25,
        "minimumOrderValue": 249,
        "status": "pending_verification",
        "isVerified": False,
        "createdAt": yesterday_iso,
    })

    # Realized TODAY order for Collab store
    await database.insert_one("customer_orders", {
        "_id": "ord-prt-colb-today",
        "code": "QP7701",
        "partnerId": "PRT-COLB01",
        "partner": {"id": "PRT-COLB01", "name": "Tumbledry Kasganj Hub", "city": "Kasganj"},
        "customer": {"id": "cust-p1", "name": "Ananya Singh"},
        "status": "delivered",
        "paymentMode": "upi",
        "paymentStatus": "paid",
        "usesOwnRiders": True,
        "totals": {"itemsTotal": 500.0, "deliveryFee": 0.0, "platformFee": 15.0, "gst": 90.0, "grandTotal": 605.0},
        "financialSnapshot": {
            "itemsSubtotal": 500.0,
            "grandTotal": 605.0,
            "commission": 70.0,
            "partnerAmount": 500.0,
            "riderAmount": 0.0,
        },
        "createdAt": today_iso,
    })

    # Realized YESTERDAY order for Independent store
    await database.insert_one("customer_orders", {
        "_id": "ord-prt-indp-yest",
        "code": "QP7702",
        "partnerId": "PRT-INDP02",
        "partner": {"id": "PRT-INDP02", "name": "Shree Ganesh Wash", "city": "Kasganj"},
        "customer": {"id": "cust-p2", "name": "Mohit Pal"},
        "status": "delivered",
        "paymentMode": "upi",
        "paymentStatus": "paid",
        "totals": {"itemsTotal": 400.0, "deliveryFee": 25.0, "platformFee": 15.0, "gst": 0.0, "grandTotal": 440.0},
        "financialSnapshot": {
            "itemsSubtotal": 400.0,
            "grandTotal": 440.0,
            "commission": 100.0,
            "partnerAmount": 300.0,
            "riderAmount": 40.0,
        },
        "createdAt": yesterday_iso,
    })

    # Synthetic row MUST be excluded
    await database.insert_one("customer_orders", {
        "_id": "QP-8BD3",
        "code": "QP-8BD3",
        "partnerId": "PRT-COLB01",
        "customer": {"name": "Test Customer"},
        "status": "delivered",
        "paymentStatus": "paid",
        "totals": {"grandTotal": 9999.0},
        "createdAt": today_iso,
    })

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Full command endpoint
        resp = await client.get("/api/admin/partners/command", headers=headers)
        assert resp.status_code == 200, resp.text
        data = resp.json()

        assert data["kpis"]["total_partners"]["value"] >= 2
        # Excludes 9999 synthetic row
        assert data["kpis"]["partner_gmv"]["value"] == 1045.0
        assert data["kpis"]["partner_today_earnings"]["value"] == 500.0
        assert data["kpis"]["partner_lifetime_payout"]["value"] == 800.0

        # Separated cohorts check (GST Registered vs Unregistered & Collab vs Independent & Own Fleet vs QP Fleet)
        gst_map = {b["key"]: b for b in data["cohorts"]["gstComparison"]}
        assert gst_map["regular"]["gmv"] == 605.0
        assert gst_map["unregistered"]["gmv"] == 440.0

        track_map = {b["key"]: b for b in data["cohorts"]["trackComparison"]}
        assert track_map["franchise_collab"]["gmv"] == 605.0
        assert track_map["independent"]["gmv"] == 440.0

        fleet_map = {b["key"]: b for b in data["cohorts"]["fleetComparison"]}
        assert fleet_map["partner_own_fleet"]["gmv"] == 605.0
        assert fleet_map["quickpress_fleet"]["gmv"] == 440.0

        # Filter by gst_type=unregistered & track=independent
        filt = await client.get("/api/admin/partners/command?gst_type=unregistered&track=independent", headers=headers)
        assert filt.status_code == 200
        assert len(filt.json()["partners"]) == 1
        assert filt.json()["partners"][0]["businessName"] == "Shree Ganesh Wash"

        # Verify all 6 KPI drilldowns
        for kpi_key in [
            "total_partners",
            "partner_gmv",
            "partner_lifetime_payout",
            "partner_today_earnings",
            "partner_requests_queue",
            "partner_sla_compliance",
        ]:
            kr = await client.get(f"/api/admin/partners/kpi/{kpi_key}", headers=headers)
            assert kr.status_code == 200, f"Partner KPI {kpi_key} failed: {kr.text}"
            assert kr.json()["ok"] is True


@pytest.mark.asyncio
async def test_partner_360_instant_actions_wallet_topup_reviews_complaints_and_approval_history():
    headers = await _admin_headers()
    now_iso = datetime.now(IST).isoformat()

    await database.insert_one("partner_profiles", {
        "_id": "PRT-ACT360",
        "partnerId": "PRT-ACT360",
        "businessName": "Royal Clean Studio",
        "ownerName": "Karan Kapoor",
        "phone": "+919911223344",
        "email": "royal@clean-test.in",
        "city": "Kasganj",
        "pincode": "207123",
        "partnerType": "independent",
        "gstRegistrationType": "unregistered",
        "deliveryFleetMode": "partner_own_fleet",
        "usesOwnRiders": True,
        "status": "pending_verification",
        "isVerified": False,
        "createdAt": now_iso,
    })

    # Seed review + complaint + own-fleet rider + approval change request
    await database.insert_one("partner_reviews", {
        "_id": "rev-p1",
        "partnerId": "PRT-ACT360",
        "customerName": "Priya",
        "rating": 4.5,
        "comment": "Crisp steam pressing!",
        "createdAt": now_iso,
    })
    await database.insert_one("partner_support_tickets", {
        "_id": "tkt-p1",
        "partnerId": "PRT-ACT360",
        "subject": "Missing hanger query",
        "priority": "High",
        "status": "open",
        "createdAt": now_iso,
    })
    await database.insert_one("rider_profiles", {
        "_id": "rdr-own-1",
        "riderId": "rdr-own-1",
        "employerPartnerId": "PRT-ACT360",
        "riderType": "partner_own_fleet",
        "fullName": "Sonu Store Rider",
        "phone": "+919700001122",
        "status": "active",
    })
    await database.insert_one("partner_approval_requests", {
        "_id": "REQ-555001",
        "requestId": "REQ-555001",
        "partnerId": "PRT-ACT360",
        "businessName": "Royal Clean Studio",
        "requestType": "profile_update",
        "requestedChanges": {"businessName": "Royal Clean Luxury Hub", "city": "Kasganj"},
        "reason": "Rebranded signage",
        "status": "pending",
        "submittedAt": now_iso,
        "createdAt": now_iso,
    })

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Approve change request -> checks previousValues diff + live DB sync
        apr_req = await client.post("/api/admin/partner-approvals/REQ-555001/approve", headers=headers)
        assert apr_req.status_code == 200, apr_req.text
        req_obj = apr_req.json()["request"]
        assert req_obj["status"] == "approved"
        assert req_obj["previousValues"]["businessName"] == "Royal Clean Studio"

        # 2. Check unified Request History
        hist = await client.get("/api/admin/partners/requests-history?partner_id=PRT-ACT360", headers=headers)
        assert hist.status_code == 200
        assert any(it["id"] == "REQ-555001" and it["status"] == "approved" for it in hist.json()["items"])

        # 3. Wallet Topup (Credit ₹750) -> visible immediately in Store 360 wallet & ledger
        wal = await client.post(
            "/api/admin/partners/PRT-ACT360/wallet/adjust",
            json={"amount": 750, "type": "credit", "reason": "Onboarding launch incentive"},
            headers=headers,
        )
        assert wal.status_code == 200, wal.text
        assert wal.json()["newBalance"] == 750.0

        # 4. Approve Store with inline PAN -> verify ACTIVE + Verified in Store 360
        apr_store = await client.post(
            "/api/admin/partners/PRT-ACT360/approve",
            json={"pan": "ABCDE9999K"},
            headers=headers,
        )
        assert apr_store.status_code == 200, apr_store.text

        # 5. Inspect full Store 360°
        d360 = await client.get("/api/admin/partners/PRT-ACT360/360", headers=headers)
        assert d360.status_code == 200, d360.text
        p360 = d360.json()
        assert p360["header"]["businessName"] == "Royal Clean Luxury Hub"
        assert p360["header"]["status"] == "ACTIVE"
        assert p360["header"]["kycStatus"] == "Verified"
        assert p360["wallet"]["balance"] == 750.0
        assert any("Onboarding launch incentive" in str(tx["ref"]) for tx in p360["wallet"]["transactions"])
        assert len(p360["ratings"]["reviews"]) == 1
        assert p360["complaints"]["openCount"] == 1
        assert len(p360["ownFleetStaff"]) == 1
        assert p360["ownFleetStaff"][0]["name"] == "Sonu Store Rider"
        assert len(p360["approvalRequests"]) >= 1

        # 6. Instant Suspend & Block -> immediately reflected in Store 360
        susp = await client.post(
            "/api/admin/partners/PRT-ACT360/suspend",
            json={"reason": "Machinery audit"},
            headers=headers,
        )
        assert susp.status_code == 200
        d360_s = await client.get("/api/admin/partners/PRT-ACT360/360", headers=headers)
        assert d360_s.json()["header"]["status"] == "TEMPORARILY_SUSPENDED"

        blk = await client.post(
            "/api/admin/partners/PRT-ACT360/block",
            json={"reason": "Compliance failure"},
            headers=headers,
        )
        assert blk.status_code == 200
        d360_b = await client.get("/api/admin/partners/PRT-ACT360/360", headers=headers)
        assert d360_b.json()["header"]["status"] == "PERMANENTLY_BLOCKED"

        # 7. Unblock restores ACTIVE
        unblk = await client.post("/api/admin/partners/PRT-ACT360/unblock", json={"reason": "Cleared"}, headers=headers)
        assert unblk.status_code == 200
        d360_u = await client.get("/api/admin/partners/PRT-ACT360/360", headers=headers)
        assert d360_u.json()["header"]["status"] == "ACTIVE"


@pytest.mark.asyncio
async def test_reject_users_only_pending_partner_updates_command_and_360_immediately():
    headers = await _admin_headers()

    # Exact regression scenario: OTP-registered partner present only in `users` with UUID _id
    uid = "d0a0d4dc-3453-42d9-b3b2-3805a02b5362"
    await database.insert_one(
        "users",
        {
            "_id": uid,
            "id": uid,
            "role": "partner",
            "phone": "+919528117176",
            "display_name": "Pending Store Owner",
            "city": "Kasganj",
            "status": "pending",
            "is_verified": False,
        },
    )

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        rej = await client.post(
            "/api/admin/partners/PRT-004345/reject",
            json={"reason": "Storefront license unclear"},
            headers=headers,
        )
        assert rej.status_code == 200, rej.text
        assert rej.json()["kycStatus"] == "Rejected"

        cmd = await client.get("/api/admin/partners/command", headers=headers)
        assert cmd.status_code == 200
        rows = {p["id"]: p for p in cmd.json()["partners"]}
        assert "PRT-004345" in rows
        assert rows["PRT-004345"]["status"] == "REJECTED"
        assert rows["PRT-004345"]["kycStatus"] == "Rejected"
        assert rows["PRT-004345"]["rejectionReason"] == "Storefront license unclear"

        p360 = await client.get("/api/admin/partners/PRT-004345/360", headers=headers)
        assert p360.status_code == 200
        assert p360.json()["header"]["status"] == "REJECTED"
        assert p360.json()["header"]["kycStatus"] == "Rejected"


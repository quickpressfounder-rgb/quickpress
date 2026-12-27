"""End-to-end verification tests for 4-Desk Support Command Center, Live Chat & Photo Uploads."""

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


async def _create_admin_and_customer():
    for col in (
        "users",
        "support_tickets",
        "admin_support_tickets",
        "partner_support_tickets",
        "rider_support_tickets",
        "legal_support_tickets",
        "support_messages",
        "fraud_reports",
        "admin_audit_logs",
        "wallets",
        "wallet_transactions",
        "user_wallets",
        "customer_wallets",
        "partner_profiles",
        "rider_profiles",
        "customer_orders",
    ):
        await database.delete_many(col, {})

    admin = await user_repository.create(
        User(
            id=f"sup-adm-{uuid.uuid4().hex[:8]}",
            firebase_uid=f"uid-adm-{uuid.uuid4().hex[:8]}",
            role=Role.admin,
            phone="+919800011111",
            email="support-lead@withquickpress.com",
            display_name="Support Ops Lead",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    customer = await user_repository.create(
        User(
            id=f"sup-cust-{uuid.uuid4().hex[:8]}",
            firebase_uid=f"uid-cust-{uuid.uuid4().hex[:8]}",
            role=Role.customer,
            phone="+919900022222",
            email="customer-help@example.com",
            display_name="Riya Sharma",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )

    adm_token, _ = create_access_token(admin.id, admin.role.value)
    cust_token, _ = create_access_token(customer.id, customer.role.value)
    return (
        admin,
        customer,
        {"Authorization": f"Bearer {adm_token}"},
        {"Authorization": f"Bearer {cust_token}"},
    )


async def _seed_multi_desk_tickets(customer: User):
    today_utc = datetime.now(IST).astimezone(timezone.utc).isoformat()
    old_utc = (datetime.now(IST) - timedelta(days=5)).astimezone(timezone.utc).isoformat()

    await database.insert_one("support_tickets", {
        "_id": "TKT-CUST-1",
        "id": "TKT-CUST-1",
        "ticketNumber": "TKT-CUST-1",
        "userId": customer.id,
        "raisedBy": customer.display_name,
        "phone": customer.phone,
        "role": "Customer",
        "subject": "Missing silk kurta from wash",
        "description": "One white kurta missing",
        "category": "Missing / Wrong Garment",
        "priority": "Urgent",
        "status": "Open",
        "city": "Kasganj",
        "createdAt": today_utc,
        "updatedAt": today_utc,
    })
    await database.insert_one("admin_support_tickets", {
        "_id": "TKT-CUST-2",
        "id": "TKT-CUST-2",
        "ticketNumber": "TKT-CUST-2",
        "userId": customer.id,
        "raisedBy": customer.display_name,
        "phone": customer.phone,
        "role": "Customer",
        "subject": "Pickup delay resolved",
        "category": "Order Related",
        "priority": "Medium",
        "status": "Resolved",
        "city": "Kasganj",
        "compensationAmount": 120.0,
        "createdAt": old_utc,
        "updatedAt": today_utc,
    })

    await database.insert_one("partner_support_tickets", {
        "_id": "PRT-TKT-1",
        "id": "PRT-TKT-1",
        "ticketNumber": "PRT-TKT-1",
        "partnerId": "PRT-101",
        "raisedBy": "Kasganj Wash Hub",
        "phone": "+919700033333",
        "role": "Partner",
        "subject": "Weekly payout reconciliation query",
        "category": "Payout & Settlement",
        "priority": "High",
        "status": "In progress",
        "city": "Kasganj",
        "createdAt": today_utc,
        "updatedAt": today_utc,
    })

    await database.insert_one("rider_support_tickets", {
        "_id": "CAP-TKT-1",
        "id": "CAP-TKT-1",
        "ticketNumber": "CAP-TKT-1",
        "riderId": "RDR-101",
        "raisedBy": "Rahul Captain",
        "phone": "+919600044444",
        "role": "Rider",
        "subject": "Customer gate locked on Route 2",
        "category": "Live Trip / Dispatch",
        "priority": "Urgent",
        "status": "Escalated",
        "city": "Kasganj",
        "createdAt": today_utc,
        "updatedAt": today_utc,
    })

    await database.insert_one("fraud_reports", {
        "_id": "FRD-901",
        "id": "FRD-901",
        "reporterName": "Aman Verma",
        "reporterPhone": "+919500055555",
        "scamCategory": "Fake Support Call",
        "suspectInfo": "+919999900000",
        "incidentDate": datetime.now(IST).strftime("%Y-%m-%d"),
        "description": "Impersonated support asking for UPI PIN",
        "evidenceUrl": "https://res.cloudinary.com/demo/image/upload/fraud.jpg",
        "status": "pending",
        "createdAt": today_utc,
    })

    await database.insert_one("admin_audit_logs", {
        "_id": "AUD-DPDP-1",
        "actor": customer.id,
        "action": "dpdp_section12.privacy_request",
        "targetId": customer.id,
        "meta": {"requestType": "Data Erasure", "phone": customer.phone},
        "createdAt": today_utc,
    })


@pytest.mark.asyncio
async def test_four_support_desks_kpis_and_legal_feeds():
    _, customer, adm_headers, _ = await _create_admin_and_customer()
    await _seed_multi_desk_tickets(customer)

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Customer Support Desk
        r_cust = await client.get("/api/admin/support/desk/customer", headers=adm_headers)
        assert r_cust.status_code == 200
        d_cust = r_cust.json()
        assert d_cust["desk"] == "customer"
        assert d_cust["summary"]["totalQueries"] == 2
        assert d_cust["summary"]["todayQueries"] == 1
        assert d_cust["summary"]["pendingQueries"] == 1
        assert d_cust["summary"]["solvedQueries"] == 1
        assert d_cust["summary"]["totalCompensation"] == 120.0

        # 2. Partner Support Desk
        r_prt = await client.get("/api/admin/support/desk/partner", headers=adm_headers)
        assert r_prt.status_code == 200
        assert r_prt.json()["summary"]["totalQueries"] == 1
        assert r_prt.json()["summary"]["pendingQueries"] == 1

        # 3. Fleet Support Desk
        r_flt = await client.get("/api/admin/support/desk/fleet", headers=adm_headers)
        assert r_flt.status_code == 200
        assert r_flt.json()["summary"]["escalatedQueries"] == 1

        # 4. Legal Support Desk (Fraud report + DPDP audit log)
        r_leg = await client.get("/api/admin/support/desk/legal", headers=adm_headers)
        assert r_leg.status_code == 200
        d_leg = r_leg.json()
        assert d_leg["summary"]["fraudCount"] == 1
        assert d_leg["summary"]["dpdpCount"] == 1
        assert d_leg["summary"]["totalQueries"] >= 2

        # 5. KPI Drilldown endpoint
        r_kpi = await client.get(
            "/api/admin/support/desk/customer/kpi/pending_queries",
            headers=adm_headers,
        )
        assert r_kpi.status_code == 200
        assert r_kpi.json()["headlineValue"] == 1
        assert [row["_id"] for row in r_kpi.json()["rows"]] == ["TKT-CUST-1"]


@pytest.mark.asyncio
async def test_support_upload_photo_reply_customer_sync_and_compensation(monkeypatch):
    _, customer, adm_headers, cust_headers = await _create_admin_and_customer()
    await _seed_multi_desk_tickets(customer)

    async def fake_upload_image(image_data: str, kind: str = "support_ticket", public_id: str | None = None):
        return f"https://res.cloudinary.com/quickpress/image/upload/{kind}/{public_id or 'mock'}.jpg"

    monkeypatch.setattr("app.core.cloudinary.upload_image", fake_upload_image)

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Missing image returns 422
        r_bad_up = await client.post(
            "/api/admin/support/upload",
            headers=adm_headers,
            json={"image": ""},
        )
        assert r_bad_up.status_code == 422

        # 2. Upload photo succeeds cleanly
        r_up = await client.post(
            "/api/admin/support/upload",
            headers=adm_headers,
            json={"image": "data:image/png;base64,iVBORw0KGgo="},
        )
        assert r_up.status_code == 200
        uploaded_url = r_up.json()["url"]
        assert "support_ticket" in uploaded_url

        # 3. Empty reply (no body and no photos) fails with HTTP 400
        r_empty = await client.post(
            "/api/admin/support/TKT-CUST-1/reply",
            headers=adm_headers,
            json={"body": "", "isInternal": False},
        )
        assert r_empty.status_code == 400

        # 4. Photo + text reply persists across Admin AND Customer App
        r_rep = await client.post(
            "/api/admin/support/TKT-CUST-1/reply",
            headers=adm_headers,
            json={
                "body": "Garment inspection photo attached.",
                "isInternal": False,
                "attachmentUrl": uploaded_url,
                "photos": [uploaded_url],
            },
        )
        assert r_rep.status_code == 200
        assert r_rep.json()["photos"] == [uploaded_url]

        # Admin detail view
        r_adm_detail = await client.get("/api/admin/support/TKT-CUST-1", headers=adm_headers)
        assert r_adm_detail.status_code == 200
        adm_replies = r_adm_detail.json()["replies"]
        assert any(uploaded_url in (m.get("photos") or []) for m in adm_replies)

        # Customer app view (GET /api/help/tickets/{id}) sees photo reply
        r_cust_detail = await client.get("/api/help/tickets/TKT-CUST-1", headers=cust_headers)
        assert r_cust_detail.status_code == 200
        cust_msgs = r_cust_detail.json()["messages"]
        assert any(uploaded_url in (m.get("photos") or []) for m in cust_msgs)

        # 5. Compensation credits customer wallet & status resolves
        r_comp = await client.post(
            "/api/admin/support/TKT-CUST-1/compensate",
            headers=adm_headers,
            json={"amount": 150, "reason": "Garment credit"},
        )
        assert r_comp.status_code == 200
        assert r_comp.json()["totalCompensated"] == 150.0

        r_stat = await client.post(
            "/api/admin/support/TKT-CUST-1/status",
            headers=adm_headers,
            json={"status": "Resolved", "resolutionReason": "Goodwill Compensation Disbursed"},
        )
        assert r_stat.status_code == 200
        assert r_stat.json()["status"] == "Resolved"


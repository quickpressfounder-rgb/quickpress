"""Automated verification tests for Leads Command Center, 6 KPIs, API Routing & Lead 360° workflows."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import uuid

import pytest
from httpx import ASGITransport, AsyncClient

from app.api.admin import (
    admin_create_manual_lead,
    admin_lead_detail_360,
    admin_send_lead_whatsapp,
    admin_update_unified_lead,
)
from app.services.leads_analytics_service import (
    build_leads_command_dataset,
    get_leads_kpi_drilldown,
)
from app.core.security import create_access_token
from app.core.whatsapp_service import whatsapp_service
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus

IST = timezone(timedelta(hours=5, minutes=30))


def _admin_user() -> User:
    return User(
        id="adm-test-leads",
        phone="+919999999999",
        email="ops@withquickpress.com",
        display_name="Ops Lead Manager",
        role=Role.admin,
    )


async def _admin_headers() -> dict[str, str]:
    admin = await user_repository.create(
        User(
            id=f"lead-adm-{uuid.uuid4().hex[:8]}",
            firebase_uid=f"uid-{uuid.uuid4().hex[:8]}",
            role=Role.admin,
            phone=f"+9193{uuid.uuid4().int % 100_000_000:08d}",
            email=f"lead-admin-{uuid.uuid4().hex[:6]}@withquickpress.com",
            display_name="Lead Ops Admin",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    token, _ = create_access_token(admin.id, admin.role.value)
    return {"Authorization": f"Bearer {token}"}


async def _seed_leads_dataset():
    for col in (
        "contact_inquiries",
        "fraud_reports",
        "job_applications",
        "b2b_partners",
        "app_download_leads",
        "website_contact_messages",
        "admin_leads",
        "cookie_consents",
        "admin_users",
        "admin_audit_logs",
        "users",
        "partner_profiles",
        "rider_profiles",
    ):
        await database.delete_many(col, {})

    now_ist = datetime.now(IST)
    today_iso = now_ist.astimezone(timezone.utc).isoformat()
    yesterday_iso = (now_ist - timedelta(days=1)).astimezone(timezone.utc).isoformat()

    await database.insert_one("contact_inquiries", {
        "_id": "QP-INQ-1001",
        "id": "QP-INQ-1001",
        "fullName": "Rohan Laundromat",
        "phone": "9876543210",
        "email": "rohan@laundry.in",
        "inquiryType": "partner",
        "city": "Kasganj",
        "details": "Store Area: 900 sqft | Machines: 4 Washers",
        "message": "Want to onboard our laundry shop on QuickPress.",
        "isConsultation": True,
        "consentAccepted": True,
        "status": "new",
        "createdAt": today_iso,
        "updatedAt": today_iso,
    })

    await database.insert_one("b2b_partners", {
        "_id": "QP-B2B-2001",
        "id": "QP-B2B-2001",
        "b2bId": "QP-B2B-2001",
        "businessName": "Grand Hotel Kasganj",
        "contactName": "Vikram Singh",
        "phone": "9123456780",
        "email": "vikram@grandhotel.in",
        "category": "Hotel",
        "city": "Kasganj",
        "pincode": "207123",
        "dailyVolume": "150 kg/day",
        "frequency": "Daily",
        "status": "converted",
        "isConsultation": True,
        "createdAt": today_iso,
        "updatedAt": today_iso,
    })

    await database.insert_one("fraud_reports", {
        "_id": "QP-FRAUD-3001",
        "id": "QP-FRAUD-3001",
        "reporterName": "Aman Verma",
        "reporterPhone": "9988776655",
        "scamCategory": "fake_qr",
        "suspectInfo": "Unknown caller asking QR",
        "description": "Someone asked for advance OTP refund.",
        "city": "Agra",
        "status": "investigating",
        "createdAt": yesterday_iso,
        "updatedAt": yesterday_iso,
    })

    await database.insert_one("job_applications", {
        "_id": "QP-APP-4001",
        "id": "QP-APP-4001",
        "applicantName": "Priya Sharma",
        "applicantPhone": "9811122233",
        "applicantEmail": "priya@jobs.in",
        "roleTitle": "City Ops Lead",
        "department": "Operations",
        "status": "dismissed",
        "createdAt": yesterday_iso,
        "updatedAt": yesterday_iso,
    })

    await database.insert_one("partner_profiles", {
        "_id": "PRT-ROHAN-01",
        "partnerCode": "PRT-ROHAN-01",
        "businessName": "Rohan Express Cleaners",
        "phone": "9876543210",
        "status": "active",
    })


@pytest.mark.asyncio
async def test_leads_command_summary_kpis_and_http_routes():
    await _seed_leads_dataset()

    cmd = await build_leads_command_dataset(
        timeframe="all",
        category="all",
        status_bucket="all",
        status="all",
        city="all",
        assigned_to="all",
        callback_only=False,
        q="",
    )
    assert cmd["ok"] is True
    sm = cmd["summary"]
    assert sm["totalLeads"] == 4
    assert sm["todayLeadsCount"] == 2
    assert sm["pendingCount"] == 1
    assert sm["inProgressCount"] == 1
    assert sm["successCount"] == 1
    assert sm["closedCount"] == 1
    assert sm["conversionRate"] == 25.0

    # Verify all 6 dedicated KPI endpoints return exact filtered rows
    k_today = await get_leads_kpi_drilldown("today_leads")
    assert k_today["headlineValue"] == 2
    assert len(k_today["rows"]) == 2

    k_pending = await get_leads_kpi_drilldown("pending_leads")
    assert k_pending["headlineValue"] == 1
    assert k_pending["rows"][0]["id"] == "QP-INQ-1001"

    k_prog = await get_leads_kpi_drilldown("in_progress_leads")
    assert k_prog["headlineValue"] == 1
    assert k_prog["rows"][0]["id"] == "QP-FRAUD-3001"

    k_success = await get_leads_kpi_drilldown("success_leads")
    assert k_success["headlineValue"] == 1
    assert k_success["rows"][0]["id"] == "QP-B2B-2001"

    k_closed = await get_leads_kpi_drilldown("rejected_closed")
    assert k_closed["headlineValue"] == 1
    assert k_closed["rows"][0]["id"] == "QP-APP-4001"

    # Verify FastAPI router resolution without path-shadowing
    headers = await _admin_headers()
    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r_cmd = await client.get("/api/admin/leads/command", headers=headers)
        assert r_cmd.status_code == 200
        assert r_cmd.json()["summary"]["totalLeads"] == 4

        r_kpi = await client.get("/api/admin/leads/kpi/today_leads", headers=headers)
        assert r_kpi.status_code == 200
        assert r_kpi.json()["headlineValue"] == 2

        r_360 = await client.get("/api/admin/leads/detail/contact_inquiries/QP-INQ-1001", headers=headers)
        assert r_360.status_code == 200
        assert r_360.json()["lead"]["id"] == "QP-INQ-1001"


@pytest.mark.asyncio
async def test_lead_360_status_timeline_whatsapp_and_manual_creation(monkeypatch):
    await _seed_leads_dataset()
    admin = _admin_user()

    detail = await admin_lead_detail_360("contact_inquiries", "QP-INQ-1001", user=admin)
    assert detail["lead"]["id"] == "QP-INQ-1001"
    assert len(detail["lead"]["structuredFields"]) >= 2
    assert any(m["entityType"] == "partner" and m["id"] == "PRT-ROHAN-01" for m in detail["matchedAccounts"])

    async def _fake_send_admin_message(**kwargs):
        return True, "wamid-test-lead-1", None

    monkeypatch.setattr(whatsapp_service, "send_admin_message", _fake_send_admin_message)
    wa_res = await admin_send_lead_whatsapp(
        "contact_inquiries",
        "QP-INQ-1001",
        {"message": "Hello Rohan, call us back on QuickPress Partner Desk.", "markContacted": True},
        user=admin,
    )
    assert wa_res["ok"] is True
    assert wa_res["lead"]["status"] == "contacted"
    assert wa_res["lead"]["statusBucket"] == "in_progress"
    assert wa_res["lead"]["whatsappCount"] == 1
    assert wa_res["lead"]["followUpHistory"][0]["type"] == "whatsapp"

    upd = await admin_update_unified_lead(
        "contact_inquiries",
        "QP-INQ-1001",
        {
            "status": "converted",
            "priority": "urgent",
            "assignedToName": "Ops Lead Manager",
            "adminNotes": "Signed partner onboarding agreement.",
        },
        user=admin,
    )
    assert upd["lead"]["statusBucket"] == "success"
    assert upd["lead"]["followUpHistory"][0]["fromStatus"] == "contacted"
    assert upd["lead"]["followUpHistory"][0]["toStatus"] == "converted"

    created = await admin_create_manual_lead(
        {
            "fullName": "Suresh Drycleaners",
            "phone": "9012345678",
            "city": "Aligarh",
            "category": "partner_onboarding",
            "subject": "Inbound Phone Call Inquiry",
            "isConsultation": True,
        },
        user=admin,
    )
    assert created["ok"] is True
    new_lead_id = created["lead"]["id"]
    assert created["lead"]["sourceCollection"] == "admin_leads"

    cmd_after = await build_leads_command_dataset()
    assert cmd_after["summary"]["totalLeads"] == 5
    assert cmd_after["summary"]["todayLeadsCount"] == 3
    assert cmd_after["summary"]["successCount"] == 2
    assert any(l["id"] == new_lead_id for l in cmd_after["items"])

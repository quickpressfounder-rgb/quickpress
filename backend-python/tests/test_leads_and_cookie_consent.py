"""Unit tests for public DPDP cookie consent logging and unified Admin Leads aggregation."""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.api.admin import (
    admin_delete_unified_lead,
    admin_list_cookie_consents,
    admin_list_unified_leads,
    admin_update_unified_lead,
)
from app.main import create_app


def _make_fake_admin_user() -> SimpleNamespace:
    return SimpleNamespace(id="admin-1", email="ops@withquickpress.com", role="admin")


def test_public_cookie_consent_endpoint_records_preferences() -> None:
    app = create_app()
    client = TestClient(app)

    inserted: list[tuple[str, dict]] = []

    async def fake_insert(coll: str, doc: dict) -> dict:
        inserted.append((coll, doc))
        return doc

    fake_db = SimpleNamespace(insert=AsyncMock(side_effect=fake_insert))

    with patch("app.api.public.database", fake_db):
        res = client.post(
            "/api/public/cookie-consent",
            json={
                "essential": True,
                "functional": True,
                "analytics": True,
                "consentStatus": "accepted_all",
                "policyVersion": "DPDP-2026-v1",
                "sourceUrl": "/privacy-policy",
            },
        )

    assert res.status_code == 201
    data = res.json()
    assert data["success"] is True
    assert data["consentId"].startswith("QP-COOKIE-")
    assert len(inserted) == 1
    assert inserted[0][0] == "cookie_consents"
    assert inserted[0][1]["analytics"] is True
    assert inserted[0][1]["sourceUrl"] == "/privacy-policy"


@pytest.mark.asyncio
async def test_admin_unified_leads_aggregation_and_category_filtering() -> None:
    sample_collections = {
        "contact_inquiries": [
            {
                "_id": "QP-INQ-101",
                "fullName": "Asha Dry Cleaners (Ramesh)",
                "phone": "+91 9810011122",
                "email": "asha@example.com",
                "inquiryType": "partner",
                "city": "Kasganj - 207123",
                "details": "Category: Dry Clean | 3 staff",
                "message": "Interested in onboarding store",
                "isConsultation": True,
                "consentAccepted": True,
                "status": "new",
                "createdAt": "2026-12-16T08:00:00Z",
            },
            {
                "_id": "QP-INQ-102",
                "fullName": "Vikram Singh",
                "phone": "+91 9810022233",
                "inquiryType": "rider_onboarding",
                "city": "Kasganj",
                "message": "Hero Splendor rider availability",
                "status": "new",
                "createdAt": "2026-12-16T07:30:00Z",
            },
            {
                "_id": "QP-INQ-103",
                "fullName": "NorthBridge Ventures",
                "phone": "+91 9810033344",
                "inquiryType": "investor",
                "city": "Institutional Desk",
                "message": "Request data room",
                "status": "contacted",
                "createdAt": "2026-12-16T06:00:00Z",
            },
        ],
        "fraud_reports": [
            {
                "_id": "QP-FRAUD-201",
                "reporterName": "Karan",
                "reporterPhone": "+91 9810044455",
                "scamCategory": "fake_qr",
                "suspectInfo": "Fake agent",
                "description": "Reported suspicious UPI ask",
                "status": "pending",
                "createdAt": "2026-12-16T09:00:00Z",
            }
        ],
        "job_applications": [
            {
                "_id": "QP-APP-301",
                "applicantName": "Priya Sharma",
                "applicantPhone": "+91 9810055566",
                "roleTitle": "Operations Lead",
                "department": "Operations",
                "status": "received",
                "createdAt": "2026-12-15T12:00:00Z",
            }
        ],
        "b2b_partners": [
            {
                "_id": "QP-B2B-401",
                "businessName": "Grand Hotel Kasganj",
                "contactName": "Manish",
                "phone": "+91 9810066677",
                "city": "Kasganj",
                "pincode": "207123",
                "category": "Hotel",
                "dailyVolume": "200 kg/day",
                "status": "NEW_INQUIRY",
                "createdAt": "2026-12-16T09:30:00Z",
            }
        ],
        "app_download_leads": [
            {
                "_id": "dl-1",
                "email": "user@example.com",
                "apps": ["customer", "partner"],
                "status": "sent",
                "createdAt": "2026-12-14T10:00:00Z",
            }
        ],
        "website_contact_messages": [],
    }

    async def fake_find_many(coll: str, _query: dict | None = None) -> list:
        return list(sample_collections.get(coll, []))

    fake_db = SimpleNamespace(
        find_many=AsyncMock(side_effect=fake_find_many),
        update=AsyncMock(return_value=True),
        delete_one=AsyncMock(return_value=True),
    )

    admin_user = _make_fake_admin_user()
    with patch("app.api.admin.database", fake_db):
        all_res = await admin_list_unified_leads(category="all", status="all", search=None, user=admin_user)
        assert all_res["total"] == 7
        assert all_res["categoryCounts"]["partner_onboarding"] == 1
        assert all_res["categoryCounts"]["rider_onboarding"] == 1
        assert all_res["categoryCounts"]["investor"] == 1
        assert all_res["categoryCounts"]["fraud_report"] == 1
        assert all_res["categoryCounts"]["careers"] == 1
        assert all_res["categoryCounts"]["b2b"] == 1
        assert all_res["categoryCounts"]["app_download"] == 1
        # Verify newest-first sorting (Grand Hotel at 09:30 first)
        assert all_res["leads"][0]["id"] == "QP-B2B-401"

        partner_only = await admin_list_unified_leads(
            category="partner_onboarding", status="all", search="Kasganj", user=admin_user
        )
        assert partner_only["filteredTotal"] == 1
        assert partner_only["leads"][0]["id"] == "QP-INQ-101"

        upd = await admin_update_unified_lead(
            source_collection="contact_inquiries",
            lead_id="QP-INQ-101",
            payload={"status": "contacted", "adminNotes": "Called owner"},
            user=admin_user,
        )
        assert upd["ok"] is True

        deleted = await admin_delete_unified_lead(
            source_collection="contact_inquiries",
            lead_id="QP-INQ-101",
            user=admin_user,
        )
        assert deleted["ok"] is True

        with pytest.raises(HTTPException) as exc_info:
            await admin_update_unified_lead(
                source_collection="users",
                lead_id="1",
                payload={"status": "hacked"},
                user=admin_user,
            )
        assert exc_info.value.status_code == 400


@pytest.mark.asyncio
async def test_admin_cookie_consents_summary() -> None:
    docs = [
        {"id": "QP-COOKIE-1", "consentStatus": "accepted_all", "analytics": True, "createdAt": "2026-12-16T09:00:00Z"},
        {"id": "QP-COOKIE-2", "consentStatus": "rejected_non_essential", "analytics": False, "createdAt": "2026-12-16T08:00:00Z"},
        {"id": "QP-COOKIE-3", "consentStatus": "custom_preferences", "analytics": True, "createdAt": "2026-12-16T07:00:00Z"},
        {"id": "QP-COOKIE-4", "consentStatus": "rejected_non_essential", "analytics": False, "createdAt": "2026-12-16T06:00:00Z"},
    ]
    fake_db = SimpleNamespace(find_many=AsyncMock(return_value=docs))

    with patch("app.api.admin.database", fake_db):
        res = await admin_list_cookie_consents(user=_make_fake_admin_user())

    assert res["summary"]["total"] == 4
    assert res["summary"]["acceptedAll"] == 1
    assert res["summary"]["rejectedNonEssential"] == 2
    assert res["summary"]["customPreferences"] == 1
    assert res["summary"]["analyticsOptInRate"] == 50.0


def test_public_ai_knowledge_returns_verified_marketplace_metadata() -> None:
    app = create_app()
    client = TestClient(app)

    fake_collections = {
        "admin_categories": [{"name": "Wash & Fold"}, {"name": "Dry Cleaning"}],
        "admin_services": [
            {"name": "Wash & Fold", "category": "Wash & Fold", "price": 49, "turnaround": "24h", "isActive": True}
        ],
        "admin_cities": [{"name": "Kasganj", "state": "Uttar Pradesh", "isActive": True, "areas": ["Soron Gate"]}],
    }

    async def fake_find_many(coll: str, _query: dict | None = None) -> list:
        return list(fake_collections.get(coll, []))

    fake_col = SimpleNamespace(
        find_one=AsyncMock(
            return_value={
                "_id": "global",
                "company": {
                    "brandName": "QuickPress",
                    "legalName": "QUICKPRESS TECHNOLOGIES PRIVATE LIMITED",
                    "cin": "U96010UW2026PTC259787",
                    "gstin": "09AABCQ3390H1ZA",
                    "supportEmail": "official.quickpress@gmail.com",
                    "supportPhone": "+91 9258730561",
                },
            }
        )
    )
    fake_db = SimpleNamespace(find_many=AsyncMock(side_effect=fake_find_many), get_collection=lambda _n: fake_col)

    with patch("app.api.public.database", fake_db):
        res = client.get("/api/public/ai-knowledge")

    assert res.status_code == 200
    body = res.json()
    text_dump = str(body)
    assert body["entity"]["legalName"] == "QUICKPRESS TECHNOLOGIES PRIVATE LIMITED"
    assert body["entity"]["cin"] == "U96010UW2026PTC259787"
    assert body["entity"]["gstin"] == "09AABCQ3390H1ZA"
    assert body["operatingCities"][0]["city"] == "Kasganj"
    assert body["pricingCatalog"][0]["service"] == "Wash & Fold"
    for forbidden in ("RO water", "perchloroethylene", "Italian", "Rishab"):
        assert forbidden not in text_dump


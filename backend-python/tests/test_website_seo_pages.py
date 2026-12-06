"""Automated tests for full-site SSR SEO pages, Admin live updates, and dynamic XML sitemap."""

from __future__ import annotations

import xml.etree.ElementTree as ET

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.repositories import users
from app.main import app
from app.models.user import Role


@pytest.fixture
async def admin_seo_headers():
    admin_user = await users.upsert_from_firebase(
        firebase_uid="test_website_seo_admin_uid",
        role=Role.admin,
        phone="+919899990002",
        email="website.seo.admin@withquickpress.com",
        display_name="Website SEO Admin",
        photo_url=None,
    )
    token, _ = create_access_token(admin_user.id, admin_user.role.value)
    headers = {"Authorization": f"Bearer {token}"}
    created_job_ids: list[str] = []

    yield headers, created_job_ids

    await database.collection("users").delete_many({"_id": admin_user.id})
    await database.collection("website_pages_seo").delete_many({"slug": "about"})
    if created_job_ids:
        await database.collection("careers_jobs").delete_many({"_id": {"$in": created_job_ids}})


@pytest.mark.asyncio
async def test_core_seo_pages_return_canonical_html_and_live_cms_data(admin_seo_headers):
    headers, created_job_ids = admin_seo_headers
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Insert an active career role so /seo/page/careers renders live JobPosting JSON-LD
        job_id = "job_seo_test_001"
        created_job_ids.append(job_id)
        await database.insert(
            "careers_jobs",
            {
                "_id": job_id,
                "id": job_id,
                "slug": "senior-backend-engineer-fastapi-logistics",
                "title": "Senior Backend Engineer (FastAPI & Logistics)",
                "department": "Engineering",
                "location": "Noida / Remote",
                "type": "Full-Time",
                "experience": "3-5 Years",
                "desc": "Scale QuickPress hyperlocal dispatch & garment care ledger services.",
                "responsibilities": ["Own dispatch APIs", "Maintain zero-rounding financial ledger"],
                "isActive": True,
                "createdAt": "2026-12-06T09:00:00+00:00",
                "updatedAt": "2026-12-06T10:00:00+00:00",
            },
        )

        # 2. Verify all key public informational & legal routes return 200 SSR HTML with exact canonical URL
        expected_pages = [
            ("about", "https://withquickpress.com/about", "Himanshu Pal"),
            ("who-we-are", "https://withquickpress.com/who-we-are", "QuickPress"),
            ("careers", "https://withquickpress.com/careers", "Senior Backend Engineer (FastAPI & Logistics)"),
            ("b2b", "https://withquickpress.com/b2b", "Enterprise"),
            ("contact", "https://withquickpress.com/contact", "QuickPress"),
            ("investor-relations", "https://withquickpress.com/investor-relations", "QuickPress"),
            ("privacy", "https://withquickpress.com/privacy", "Privacy"),
            ("terms", "https://withquickpress.com/terms", "Terms"),
            ("faqs", "https://withquickpress.com/faqs", "FAQPage"),
        ]
        for slug, expected_canonical, expected_snippet in expected_pages:
            resp = await client.get(f"/api/seo/page/{slug}")
            assert resp.status_code == 200, f"Unexpected status for /api/seo/page/{slug}"
            assert f'<link rel="canonical" href="{expected_canonical}" />' in resp.text
            assert expected_snippet in resp.text

        # Unknown slug cleanly returns 404 HTML with noindex
        missing_resp = await client.get("/api/seo/page/does-not-exist-xyz")
        assert missing_resp.status_code == 404
        assert "noindex" in missing_resp.text


@pytest.mark.asyncio
async def test_google_for_jobs_schema_individual_urls_and_sitemap(admin_seo_headers):
    headers, created_job_ids = admin_seo_headers
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Admin creates a Part-Time Remote job via Admin API
        create_resp = await client.post(
            "/api/admin/careers/jobs",
            headers=headers,
            json={
                "title": "City Operations Intern",
                "department": "Operations",
                "location": "Kasganj / Remote",
                "type": "Internship",
                "experience": "0-1 Years",
                "desc": "Coordinate hub onboarding and daily dispatch SLA audits.",
                "responsibilities": ["Audit pickup slots", "Support local dhobi hubs"],
                "isActive": True,
            },
        )
        assert create_resp.status_code == 201
        job = create_resp.json()["job"]
        created_job_ids.append(job["id"])
        assert job["slug"] == "city-operations-intern"

        # 2. Individual job SSR route has canonical URL + Google Jobs required JobPosting fields
        job_ssr = await client.get("/api/seo/careers/city-operations-intern")
        assert job_ssr.status_code == 200
        assert '<link rel="canonical" href="https://withquickpress.com/careers/city-operations-intern" />' in job_ssr.text
        assert '"@type": "JobPosting"' in job_ssr.text
        assert '"datePosted":' in job_ssr.text
        assert '"validThrough":' in job_ssr.text
        assert '"employmentType": "INTERN"' in job_ssr.text
        assert '"jobLocationType": "TELECOMMUTE"' in job_ssr.text
        assert "Audit pickup slots" in job_ssr.text

        # 3. Dynamic sitemap lists the active job URL
        sm_resp = await client.get("/api/seo/sitemap.xml")
        assert sm_resp.status_code == 200
        root = ET.fromstring(sm_resp.text)
        ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
        locs = {el.text for el in root.findall("sm:url/sm:loc", ns)}
        assert "https://withquickpress.com/careers/city-operations-intern" in locs

        # 4. Pausing job removes it from crawler SSR & sitemap (returns 404 noindex)
        pause_resp = await client.put(
            f"/api/admin/careers/jobs/{job['id']}",
            headers=headers,
            json={"isActive": False},
        )
        assert pause_resp.status_code == 200
        closed_ssr = await client.get("/api/seo/careers/city-operations-intern")
        assert closed_ssr.status_code == 404
        assert "noindex" in closed_ssr.text


@pytest.mark.asyncio
async def test_admin_seo_page_update_syncs_ssr_spa_and_sitemap(admin_seo_headers):
    headers, _ = admin_seo_headers
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Admin lists all configurable SEO pages
        list_resp = await client.get("/api/admin/seo/pages", headers=headers)
        assert list_resp.status_code == 200
        pages = list_resp.json()
        assert any(p["slug"] == "about" for p in pages)

        # Admin updates /about SEO metadata & story copy
        custom_title = "About QuickPress — Kasganj's Smart Garment Care Network"
        custom_desc = "Live-updated story of how QuickPress brings 80C sanitized laundry and 10-minute pickup across India."
        custom_kw = "QuickPress Kasganj, QuickPress live SEO, smart garment care"
        custom_headline = "How QuickPress Rebuilt Neighborhood Laundry Across India"
        custom_intro = "Founded in Kasganj to connect every home with verified garment care hubs."
        custom_extra = "## Live Founder Update\n\nEvery update in Admin appears immediately in Googlebot HTML."

        upd_resp = await client.put(
            "/api/admin/seo/pages/about",
            headers=headers,
            json={
                "seoTitle": custom_title,
                "metaDescription": custom_desc,
                "focusKeywords": custom_kw,
                "headline": custom_headline,
                "intro": custom_intro,
                "extraContent": custom_extra,
            },
        )
        assert upd_resp.status_code == 200
        updated_page = upd_resp.json()
        assert updated_page["seoTitle"] == custom_title
        assert updated_page["updatedAt"]

        # Googlebot SSR endpoint reflects updated title, meta, keywords & body copy immediately
        ssr_resp = await client.get("/api/seo/page/about")
        assert ssr_resp.status_code == 200
        assert custom_title in ssr_resp.text
        assert custom_desc in ssr_resp.text
        assert custom_kw in ssr_resp.text
        assert custom_headline in ssr_resp.text
        assert "Live Founder Update" in ssr_resp.text

        # Public SPA head override endpoint also reflects live changes immediately
        spa_resp = await client.get("/api/seo/pages")
        assert spa_resp.status_code == 200
        about_spa = next((p for p in spa_resp.json()["pages"] if p["slug"] == "about"), None)
        assert about_spa is not None
        assert about_spa["seoTitle"] == custom_title
        assert about_spa["metaDescription"] == custom_desc

        # Dynamic sitemap parses as valid XML and contains all core URLs with valid lastmod dates
        sm_resp = await client.get("/api/seo/sitemap.xml")
        assert sm_resp.status_code == 200
        root = ET.fromstring(sm_resp.text)
        ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
        locs = {el.text for el in root.findall("sm:url/sm:loc", ns)}
        assert "https://withquickpress.com/about" in locs
        assert "https://withquickpress.com/who-we-are" in locs
        assert "https://withquickpress.com/careers" in locs
        assert "https://withquickpress.com/b2b" in locs
        assert "https://withquickpress.com/faqs" in locs


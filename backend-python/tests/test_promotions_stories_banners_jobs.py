"""Automated verification tests for Promotions, Stories, Crop Media Upload, Post Links & Detailed Careers Jobs."""

from __future__ import annotations

import uuid

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus


async def _admin_headers() -> dict[str, str]:
    for col in (
        "users",
        "promotions_blogs",
        "promotions_stories",
        "promotions_banners",
        "careers_jobs",
        "job_applications",
    ):
        await database.delete_many(col, {})

    admin = await user_repository.create(
        User(
            id=f"promo-adm-{uuid.uuid4().hex[:8]}",
            firebase_uid=f"uid-{uuid.uuid4().hex[:8]}",
            role=Role.admin,
            phone="+919800099999",
            email="promotions-lead@withquickpress.com",
            display_name="Growth Ops Admin",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    token, _ = create_access_token(admin.id, admin.role.value)
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_promotions_crop_upload_post_links_and_stories(monkeypatch):
    headers = await _admin_headers()

    async def fake_upload_image(image_data: str, kind: str = "promotions_media", public_id: str | None = None):
        return f"https://res.cloudinary.com/quickpress/image/upload/{kind}/{public_id or 'cropped'}.jpg"

    monkeypatch.setattr("app.core.cloudinary.upload_image", fake_upload_image)

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Empty upload returns 422
        r_bad = await client.post("/api/admin/promotions/upload", headers=headers, json={"image": ""})
        assert r_bad.status_code == 422

        # 2. Cropped image upload succeeds
        r_up = await client.post(
            "/api/admin/promotions/upload",
            headers=headers,
            json={"image": "data:image/jpeg;base64,/9j/4AAQ", "kind": "promotions_blog_cover"},
        )
        assert r_up.status_code == 200
        cover_url = r_up.json()["url"]
        assert "promotions_blog_cover" in cover_url

        # 3. Create Story without AI sparkle emoji
        r_story = await client.post(
            "/api/admin/promotions/stories",
            headers=headers,
            json={
                "title": "Captain Survey Launch",
                "tagline": "Submit route feedback",
                "badge": "FEATURED",
                "imageUrl": cover_url,
                "ctaText": "Open Form",
                "ctaAction": "https://forms.google.com/quickpress",
                "actionType": "google_form",
                "audience": "riders",
            },
        )
        assert r_story.status_code == 201
        assert r_story.json()["icon"] == ""

        # 4. Create Blog Post with inline markdown link + structured links[] + CTA
        r_blog = await client.post(
            "/api/admin/promotions/blogs",
            headers=headers,
            json={
                "title": "Neighborhood Laundry Tech Playbook",
                "excerpt": "How OTP bag tagging saves shops hours.",
                "content": "## Digitizing Bag Handoffs\n\nApply via [Partner Hub](https://withquickpress.com/b2b) today.\n\n- Zero garment mix-ups\n- **24-hour** turnaround",
                "category": "Technology",
                "coverImage": cover_url,
                "author": "Himanshu Pal",
                "authorRole": "Founder & CEO",
                "readTime": "4 min read",
                "ctaText": "Join Partner Network",
                "ctaUrl": "https://withquickpress.com/b2b",
                "links": [
                    {"label": "Download Partner Brochure", "url": "https://withquickpress.com/about"}
                ],
                "isSlider": True,
                "isActive": True,
            },
        )
        assert r_blog.status_code == 201
        slug = r_blog.json()["slug"]
        assert slug == "neighborhood-laundry-tech-playbook"

        # 5. Verify SEO SSR renders inline links + reference links HTML cleanly
        r_seo = await client.get(f"/api/seo/blog/{slug}")
        assert r_seo.status_code == 200
        html_body = r_seo.text
        assert 'href="https://withquickpress.com/b2b"' in html_body
        assert "Partner Hub" in html_body
        assert "Download Partner Brochure" in html_body


@pytest.mark.asyncio
async def test_detailed_career_jobs_requirements_skills_and_applicants():
    headers = await _admin_headers()

    await database.insert_one("job_applications", {
        "_id": "QP-APP-1",
        "id": "QP-APP-1",
        "roleId": "job-city-operations-lead",
        "roleTitle": "City Operations Lead",
        "applicantName": "Vikram Singh",
        "applicantPhone": "+919811122233",
        "status": "received",
    })

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r_create = await client.post(
            "/api/admin/careers/jobs",
            headers=headers,
            json={
                "id": "job-city-operations-lead",
                "title": "City Operations Lead",
                "department": "Operations",
                "location": "Kasganj, Uttar Pradesh",
                "workMode": "On-site",
                "type": "Full-Time",
                "openingsCount": 2,
                "experience": "2–4 Years",
                "qualification": "Any Graduate",
                "salaryRange": "₹3.5L – ₹5.5L PA",
                "salaryMin": 350000,
                "salaryMax": 550000,
                "applicationDeadline": "2027-03-31",
                "hiringManager": "Himanshu Pal",
                "skills": ["Fleet Dispatch", "SLA Monitoring", "Hindi & English"],
                "requirements": [
                    "2+ years leading hyperlocal delivery operations",
                    "Valid two-wheeler license and smartphone proficiency",
                ],
                "responsibilities": [
                    "Maintain 15-minute pickup SLA",
                    "Reconcile daily captain COD float",
                ],
                "benefits": ["Monthly performance bonus", "Fuel allowance"],
                "desc": "Own end-to-end Kasganj city fleet and partner hub SLAs.",
                "isActive": True,
            },
        )
        assert r_create.status_code == 201
        created = r_create.json()["job"]
        assert created["openingsCount"] == 2
        assert created["requirements"][0].startswith("2+ years")
        assert created["skills"] == ["Fleet Dispatch", "SLA Monitoring", "Hindi & English"]

        # Admin list includes live applicant count
        r_list = await client.get("/api/admin/careers/jobs", headers=headers)
        assert r_list.status_code == 200
        jobs = r_list.json()
        assert len(jobs) == 1
        assert jobs[0]["applicantsCount"] == 1

        # Public careers API exposes requirements & salary cleanly
        r_pub = await client.get("/api/public/careers/jobs")
        assert r_pub.status_code == 200
        assert r_pub.json()[0]["salaryRange"] == "₹3.5L – ₹5.5L PA"
        assert len(r_pub.json()[0]["requirements"]) == 2

        # SEO HTML + JobPosting JSON-LD includes MonetaryAmount & qualifications
        r_seo = await client.get("/api/seo/careers/city-operations-lead")
        assert r_seo.status_code == 200
        assert '"minValue": 350000.0' in r_seo.text
        assert "Requirements &amp; Qualifications" in r_seo.text
        assert "Fleet Dispatch" in r_seo.text


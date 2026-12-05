"""Automated tests for Google SEO blog creation, dynamic sitemap.xml, and SSR HTML."""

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
async def admin_blog_headers():
    admin_user = await users.upsert_from_firebase(
        firebase_uid="test_blog_seo_admin_uid",
        role=Role.admin,
        phone="+919899990001",
        email="blog.seo.admin@withquickpress.com",
        display_name="Blog SEO Admin",
        photo_url=None,
    )
    token, _ = create_access_token(admin_user.id, admin_user.role.value)
    headers = {"Authorization": f"Bearer {token}"}
    created_ids: list[str] = []

    yield headers, created_ids

    await database.collection("users").delete_many({"_id": admin_user.id})
    if created_ids:
        await database.collection("promotions_blogs").delete_many({"_id": {"$in": created_ids}})


@pytest.mark.asyncio
async def test_admin_blog_publish_updates_sitemap_and_seo_html(admin_blog_headers):
    headers, created_ids = admin_blog_headers
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Create a blog with SEO metadata + duplicate slug handling
        create_resp = await client.post(
            "/api/admin/promotions/blogs",
            headers=headers,
            json={
                "title": "How to Wash Winter Jackets Safely at Home?",
                "slug": "",
                "excerpt": "Step-by-step cold water and low-spin guide for puffer & wool jackets.",
                "content": "## Jacket Care Basics\n\nAlways zip up before loading.\n\n- Use mild detergent\n- Air dry in shade",
                "category": "Fabric Care",
                "coverImage": "https://withquickpress.com/og-image.jpg",
                "author": "Himanshu Pal",
                "authorRole": "Founder & CEO",
                "readTime": "5 min read",
                "seoTitle": "Wash Winter Jackets Safely | QuickPress Fabric Guide",
                "metaDescription": "Expert guide on washing puffer, down, and wool jackets in India without damaging loft or fabric.",
                "focusKeywords": "winter jacket laundry, dry cleaning India, puffer jacket wash",
                "isSlider": False,
                "isFeatured": True,
                "priority": 1,
                "isActive": True,
            },
        )
        assert create_resp.status_code == 201
        blog = create_resp.json()
        created_ids.append(blog["id"])
        assert blog["slug"] == "how-to-wash-winter-jackets-safely-at-home"

        # Creating a second post with identical title automatically deduplicates slug
        dup_resp = await client.post(
            "/api/admin/promotions/blogs",
            headers=headers,
            json={
                "title": "How to Wash Winter Jackets Safely at Home?",
                "excerpt": "Duplicate test article",
                "content": "Second edition content",
                "isActive": True,
            },
        )
        assert dup_resp.status_code == 201
        dup_blog = dup_resp.json()
        created_ids.append(dup_blog["id"])
        assert dup_blog["slug"] == "how-to-wash-winter-jackets-safely-at-home-2"

        # 2. Live public blogs API includes published article
        pub_resp = await client.get("/api/promotions/blogs")
        assert pub_resp.status_code == 200
        slugs = {item["slug"] for item in pub_resp.json()}
        assert blog["slug"] in slugs
        assert "how-QuickPress-missing" not in slugs

        # 3. Dynamic XML sitemap parses cleanly and contains live blog URL + image
        sitemap_resp = await client.get("/api/seo/sitemap.xml")
        assert sitemap_resp.status_code == 200
        assert "application/xml" in sitemap_resp.headers["content-type"]
        root = ET.fromstring(sitemap_resp.text)
        ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
        locs = {el.text for el in root.findall("sm:url/sm:loc", ns)}
        assert "https://withquickpress.com/blog" in locs
        assert f"https://withquickpress.com/blog/{blog['slug']}" in locs

        # 4. Crawler SSR endpoint serves title, description, canonical, and BlogPosting JSON-LD
        ssr_resp = await client.get(f"/api/seo/blog/{blog['slug']}")
        assert ssr_resp.status_code == 200
        html_body = ssr_resp.text
        assert "<title>Wash Winter Jackets Safely | QuickPress Fabric Guide</title>" in html_body
        assert 'rel="canonical" href="https://withquickpress.com/blog/how-to-wash-winter-jackets-safely-at-home"' in html_body
        assert '"@type": "BlogPosting"' in html_body
        assert '"@type": "BreadcrumbList"' in html_body
        assert "<h2>Jacket Care Basics</h2>" in html_body
        assert "<li>Use mild detergent</li>" in html_body

        # 5. Missing slug returns 404 with noindex
        missing_resp = await client.get("/api/seo/blog/does-not-exist-slug-12345")
        assert missing_resp.status_code == 404
        assert "noindex" in missing_resp.text


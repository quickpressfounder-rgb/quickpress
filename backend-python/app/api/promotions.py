"""QuickPress Promotions & Stories API.

Provides centralized management for:
- App Stories (Instagram-style animated cards, bullet points, thumbnails & custom links like Google Forms)
- Offer Banners (Scratch & earn banners, festive promos, custom redirect links)

Supports targeting for Riders (Captains), Customers, Partners, or Platform-wide.
"""

from __future__ import annotations

import html
import json
import logging
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field

from app.core.deps import require_roles
from app.db.client import database
from app.models.user import Role, User
from app.services.website_seo_renderer import (
    PAGE_DEFAULTS,
    get_all_pages_seo_config,
    render_career_job_seo_html,
    render_dynamic_sitemap_xml,
    render_seo_page_html,
)

logger = logging.getLogger(__name__)

router = APIRouter(tags=["promotions"])


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


# =========================================================================
#  Initial Seed Data
# =========================================================================

DEFAULT_STORIES: List[Dict[str, Any]] = [
    {
        "_id": "story_follow",
        "id": "story_follow",
        "title": "Join QuickPress Captains 🛵",
        "tagline": "Uttar Pradesh's Fastest Growing Rider Community",
        "badge": "CAPTAIN COMMUNITY",
        "badgeBg": "bg-rose-500",
        "gradient": "from-amber-600 via-rose-600 to-purple-800",
        "icon": "🛵",
        "imageUrl": "",
        "points": [
            "10,000+ active captains across Kasganj, Aligarh & UP",
            "Weekly fuel coupons & motorcycle repair discounts",
            "Watch daily tips & earnings hacks by top riders",
        ],
        "ctaText": "Follow on Instagram ➔",
        "ctaAction": "https://www.instagram.com/with.quickpress",
        "actionType": "external_link",
        "audience": "riders",
        "priority": 1,
        "isActive": True,
        "createdAt": now_iso(),
        "updatedAt": now_iso(),
    },
    {
        "_id": "story_transfer",
        "id": "story_transfer",
        "title": "Instant Bank Transfer ⚡",
        "tagline": "Direct IMPS Payouts with Zero Deductions",
        "badge": "INSTANT CASHOUT",
        "badgeBg": "bg-emerald-500",
        "gradient": "from-emerald-700 via-teal-800 to-slate-900",
        "icon": "🏦",
        "imageUrl": "",
        "points": [
            "Automatic daily settlements 3 times every day",
            "Instant one-tap withdrawal to your registered bank / UPI",
            "100% of order fare belongs to you — 0% commission",
        ],
        "ctaText": "Open Wallet ➔",
        "ctaAction": "/wallet",
        "actionType": "internal_route",
        "audience": "riders",
        "priority": 2,
        "isActive": True,
        "createdAt": now_iso(),
        "updatedAt": now_iso(),
    },
    {
        "_id": "story_earn2000",
        "id": "story_earn2000",
        "title": "Refer Friends & Earn ₹2,000 💰",
        "tagline": "Exclusive Kasganj & UP Referral Bonanza",
        "badge": "REFER & EARN",
        "badgeBg": "bg-blue-500",
        "gradient": "from-blue-700 via-indigo-900 to-violet-950",
        "icon": "💸",
        "imageUrl": "",
        "points": [
            "Share your referral link with biker friends",
            "When they complete 25 orders, you get ₹2,000 cash",
            "No limit on referrals — refer 5 friends, get ₹10,000!",
        ],
        "ctaText": "Share Referral Link ➔",
        "ctaAction": "https://quickpress.in/captain",
        "actionType": "share",
        "audience": "riders",
        "priority": 3,
        "isActive": True,
        "createdAt": now_iso(),
        "updatedAt": now_iso(),
    },
    {
        "_id": "story_autoboost",
        "id": "story_autoboost",
        "title": "Auto Boost 2.0 ⚡",
        "tagline": "Extra Fares During Peak Laundry Demand",
        "badge": "PEAK SURGE",
        "badgeBg": "bg-amber-500",
        "gradient": "from-amber-600 via-orange-600 to-red-900",
        "icon": "⚡",
        "imageUrl": "",
        "points": [
            "+₹20 to +₹45 extra per order during morning & evening rushes",
            "Rain surge activated automatically during bad weather",
            "Priority order dispatch in Kasganj high-demand zones",
        ],
        "ctaText": "View Live Boosts ➔",
        "ctaAction": "/incentives",
        "actionType": "internal_route",
        "audience": "riders",
        "priority": 4,
        "isActive": True,
        "createdAt": now_iso(),
        "updatedAt": now_iso(),
    },
    {
        "_id": "story_performance",
        "id": "story_performance",
        "title": "Captain Performance Score 🏆",
        "tagline": "Maintain 4.8★ & Unlock Gold VIP Captain Perks",
        "badge": "VIP TIER",
        "badgeBg": "bg-purple-500",
        "gradient": "from-purple-700 via-fuchsia-900 to-zinc-950",
        "icon": "🏅",
        "imageUrl": "",
        "points": [
            "Gold Captain badge shown to store partners & customers",
            "Complimentary accidental medical insurance coverage",
            "Dedicated VIP Captain priority support phone helpline",
        ],
        "ctaText": "Check My Score ➔",
        "ctaAction": "/profile",
        "actionType": "internal_route",
        "audience": "riders",
        "priority": 5,
        "isActive": True,
        "createdAt": now_iso(),
        "updatedAt": now_iso(),
    },
]

DEFAULT_BANNERS: List[Dict[str, Any]] = [
    {
        "_id": "banner_mystery_reward",
        "id": "banner_mystery_reward",
        "title": "Tap to earn",
        "subtitle": "Guaranteed instant cash reward for active duty!",
        "badge": "CAPTAIN REWARD",
        "badgeColor": "#FFC107",
        "theme": "blue_mystery",
        "rewardAmount": 10,
        "ctaText": "Tap to earn",
        "ctaLink": "",
        "actionType": "reward_scratch",
        "audience": "riders",
        "priority": 1,
        "isActive": True,
        "createdAt": now_iso(),
        "updatedAt": now_iso(),
    }
]


# =========================================================================
#  Pydantic Models
# =========================================================================

class StoryPayload(BaseModel):
    title: str = Field(..., min_length=2)
    tagline: str = ""
    badge: str = "FEATURED"
    badgeBg: str = "bg-blue-500"
    gradient: str = "from-blue-600 to-indigo-900"
    icon: str = "✨"
    imageUrl: Optional[str] = ""
    points: List[str] = []
    ctaText: str = "Learn More ➔"
    ctaAction: str = "https://forms.google.com"
    actionType: str = "external_link"  # external_link, internal_route, share, google_form
    audience: str = "riders"  # riders, customers, partners, all
    priority: int = 1
    isActive: bool = True


class BannerPayload(BaseModel):
    title: str = Field(..., min_length=2)
    subtitle: str = ""
    badge: str = "OFFER"
    badgeColor: str = "#FFC107"
    theme: str = "blue_mystery"
    rewardAmount: float = 10.0
    ctaText: str = "Tap to earn"
    ctaLink: str = ""
    actionType: str = "reward_scratch"  # reward_scratch, external_link, google_form, internal_route
    audience: str = "riders"  # riders, customers, partners, all
    priority: int = 1
    isActive: bool = True


class BlogPayload(BaseModel):
    title: str = Field(..., min_length=2)
    slug: Optional[str] = ""
    excerpt: str = ""
    content: str = ""
    category: str = "Company News"
    coverImage: str = ""
    videoUrl: Optional[str] = ""
    author: str = "QuickPress Editorial Team"
    authorRole: str = "Staff Writer"
    readTime: str = "4 min read"
    seoTitle: Optional[str] = ""
    metaDescription: Optional[str] = ""
    focusKeywords: Optional[str] = ""
    isSlider: bool = False
    isFeatured: bool = False
    priority: int = 1
    isActive: bool = True


# =========================================================================
#  PUBLIC ENDPOINTS (Used by Rider / Customer / Partner Apps)
# =========================================================================

@router.get("/promotions/stories")
async def get_public_stories(audience: Optional[str] = Query("riders")):
    """Get active stories sorted by priority for app header / drawer."""
    try:
        query: Dict[str, Any] = {"isActive": True}
        if audience and audience != "all":
            query["$or"] = [{"audience": audience}, {"audience": "all"}]

        docs = await database.find_many("promotions_stories", query)
        docs = docs or []
        docs.sort(key=lambda x: int(x.get("priority", 99)))
        return docs
    except Exception as err:
        logger.warning("Error fetching stories: %s", err)
        return []


@router.get("/promotions/banners")
async def get_public_banners(audience: Optional[str] = Query("riders")):
    """Get active promotional & offer banners for drawer."""
    try:
        query: Dict[str, Any] = {"isActive": True}
        if audience and audience != "all":
            query["$or"] = [{"audience": audience}, {"audience": "all"}]

        docs = await database.find_many("promotions_banners", query)
        docs = docs or []
        docs.sort(key=lambda x: int(x.get("priority", 99)))
        return docs
    except Exception as err:
        logger.warning("Error fetching banners: %s", err)
        return []


# =========================================================================
#  ADMIN ENDPOINTS (Full Management: CRUD, Google Form links, Order)
# =========================================================================

@router.get("/admin/promotions/stories")
async def admin_list_stories(_user: User = Depends(require_roles(Role.admin))):
    """Admin: List all stories (active & inactive)."""
    try:
        docs = await database.find_many("promotions_stories")
        docs = docs or []
        docs.sort(key=lambda x: int(x.get("priority", 99)))
        return docs
    except Exception as err:
        logger.warning("Admin list stories error: %s", err)
        return []


@router.post("/admin/promotions/stories", status_code=status.HTTP_201_CREATED)
async def admin_create_story(payload: StoryPayload, _user: User = Depends(require_roles(Role.admin))):
    """Admin: Create a new story."""
    story_id = f"story_{uuid4().hex[:10]}"
    doc = {
        "_id": story_id,
        "id": story_id,
        **payload.model_dump(),
        "createdAt": now_iso(),
        "updatedAt": now_iso(),
    }
    await database.insert("promotions_stories", doc)
    return doc


@router.put("/admin/promotions/stories/{story_id}")
async def admin_update_story(story_id: str, payload: StoryPayload, _user: User = Depends(require_roles(Role.admin))):
    """Admin: Update an existing story."""
    changes = {
        **payload.model_dump(),
        "updatedAt": now_iso(),
    }
    updated = await database.update("promotions_stories", {"_id": story_id}, changes)
    if not updated:
        # Check if matched by id
        updated = await database.update("promotions_stories", {"id": story_id}, changes)
    if not updated:
        # If seed item not yet in DB, insert it with updates
        changes["_id"] = story_id
        changes["id"] = story_id
        changes["createdAt"] = now_iso()
        await database.insert("promotions_stories", changes)
        return changes
    return updated


@router.delete("/admin/promotions/stories/{story_id}")
async def admin_delete_story(story_id: str, _user: User = Depends(require_roles(Role.admin))):
    """Admin: Delete a story."""
    res = await database.delete_one("promotions_stories", {"_id": story_id})
    if not res:
        res = await database.delete_one("promotions_stories", {"id": story_id})
    return {"ok": True, "deleted": story_id}


@router.get("/admin/promotions/banners")
async def admin_list_banners(_user: User = Depends(require_roles(Role.admin))):
    """Admin: List all offer banners."""
    try:
        docs = await database.find_many("promotions_banners")
        docs = docs or []
        docs.sort(key=lambda x: int(x.get("priority", 99)))
        return docs
    except Exception as err:
        logger.warning("Admin list banners error: %s", err)
        return []


@router.post("/admin/promotions/banners", status_code=status.HTTP_201_CREATED)
async def admin_create_banner(payload: BannerPayload, _user: User = Depends(require_roles(Role.admin))):
    """Admin: Create an offer banner."""
    banner_id = f"banner_{uuid4().hex[:10]}"
    doc = {
        "_id": banner_id,
        "id": banner_id,
        **payload.model_dump(),
        "createdAt": now_iso(),
        "updatedAt": now_iso(),
    }
    await database.insert("promotions_banners", doc)
    return doc


@router.put("/admin/promotions/banners/{banner_id}")
async def admin_update_banner(banner_id: str, payload: BannerPayload, _user: User = Depends(require_roles(Role.admin))):
    """Admin: Update an offer banner."""
    changes = {
        **payload.model_dump(),
        "updatedAt": now_iso(),
    }
    updated = await database.update("promotions_banners", {"_id": banner_id}, changes)
    if not updated:
        updated = await database.update("promotions_banners", {"id": banner_id}, changes)
    if not updated:
        changes["_id"] = banner_id
        changes["id"] = banner_id
        changes["createdAt"] = now_iso()
        await database.insert("promotions_banners", changes)
        return changes
    return updated


@router.delete("/admin/promotions/banners/{banner_id}")
async def admin_delete_banner(banner_id: str, _user: User = Depends(require_roles(Role.admin))):
    """Admin: Delete an offer banner."""
    res = await database.delete_one("promotions_banners", {"_id": banner_id})
    if not res:
        res = await database.delete_one("promotions_banners", {"id": banner_id})
    return {"ok": True, "deleted": banner_id}


# =========================================================================
#  BLOG ENDPOINTS (Public & Admin Blog Management with Slider & Video)
# =========================================================================

SITE_ORIGIN = "https://withquickpress.com"


def _slugify_blog(raw_slug: Optional[str], title: str) -> str:
    base = (raw_slug or "").strip() or (title or "").strip()
    cleaned = re.sub(r"[^a-z0-9]+", "-", base.lower()).strip("-")
    return cleaned or f"story-{uuid4().hex[:8]}"


async def _ensure_unique_blog_slug(candidate: str, exclude_blog_id: Optional[str] = None) -> str:
    slug = candidate
    existing = await database.find_many("promotions_blogs") or []
    taken = {
        str(doc.get("slug") or "").strip().lower()
        for doc in existing
        if doc.get("_id") != exclude_blog_id and doc.get("id") != exclude_blog_id
    }
    if slug not in taken:
        return slug
    suffix = 2
    while f"{slug}-{suffix}" in taken:
        suffix += 1
    return f"{slug}-{suffix}"


async def _list_published_blogs_for_seo(
    category: Optional[str] = None,
    is_slider: Optional[bool] = None,
) -> List[Dict[str, Any]]:
    """Return active database blog posts sorted by priority."""
    query: Dict[str, Any] = {"isActive": True}
    if category and category.lower() != "all":
        query["category"] = category
    if is_slider is not None:
        query["isSlider"] = is_slider

    active_blogs = await database.find_many("promotions_blogs", query) or []
    if category and category.lower() != "all":
        active_blogs = [
            b for b in active_blogs
            if str(b.get("category") or "").strip().lower() == category.strip().lower()
        ]
    active_blogs.sort(key=lambda x: int(x.get("priority", 99)))
    return active_blogs


def _safe_json_ld(payload: Dict[str, Any]) -> str:
    return json.dumps(payload, ensure_ascii=False).replace("</", "<\\/")


def _format_blog_content_html(content: str) -> str:
    blocks: List[str] = []
    for raw_block in re.split(r"\n\s*\n", (content or "").strip()):
        block = raw_block.strip()
        if not block:
            continue
        if block.startswith("### "):
            blocks.append(f"<h3>{html.escape(block[4:].strip())}</h3>")
        elif block.startswith("## "):
            blocks.append(f"<h2>{html.escape(block[3:].strip())}</h2>")
        elif block.startswith("# "):
            blocks.append(f"<h2>{html.escape(block[2:].strip())}</h2>")
        elif all(line.strip().startswith(("- ", "* ")) for line in block.splitlines() if line.strip()):
            items = "".join(
                f"<li>{html.escape(line.strip()[2:].strip())}</li>"
                for line in block.splitlines()
                if line.strip()
            )
            blocks.append(f"<ul>{items}</ul>")
        else:
            escaped_lines = "<br />".join(html.escape(ln) for ln in block.splitlines())
            blocks.append(f"<p>{escaped_lines}</p>")
    return "\n".join(blocks)


def _iso_date_only(value: Optional[str]) -> str:
    raw = str(value or "").strip()
    if len(raw) >= 10 and raw[4] == "-" and raw[7] == "-":
        return raw[:10]
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


@router.get("/promotions/blogs")
async def get_public_blogs(
    category: Optional[str] = Query(None),
    isSlider: Optional[bool] = Query(None),
):
    """Public: Get active blogs with optional category and slider filter."""
    try:
        return await _list_published_blogs_for_seo(category=category, is_slider=isSlider)
    except Exception as err:
        logger.warning("Error fetching public blogs: %s", err)
        return []


@router.get("/promotions/blogs/{blog_id_or_slug}")
async def get_public_blog_detail(blog_id_or_slug: str):
    """Public: Get single blog post by slug or ID."""
    try:
        doc = await database.find_one("promotions_blogs", {"slug": blog_id_or_slug})
        if not doc:
            doc = await database.find_one("promotions_blogs", {"_id": blog_id_or_slug})
        if not doc:
            doc = await database.find_one("promotions_blogs", {"id": blog_id_or_slug})
        if not doc or doc.get("isActive") is False:
            raise HTTPException(status_code=404, detail="Blog post not found.")
        return doc
    except HTTPException:
        raise
    except Exception as err:
        logger.warning("Error fetching blog post detail: %s", err)
        raise HTTPException(status_code=404, detail="Blog post not found.")


@router.get("/admin/promotions/blogs")
async def admin_list_blogs(_user: User = Depends(require_roles(Role.admin))):
    """Admin: List all blog posts (active & inactive)."""
    try:
        docs = await database.find_many("promotions_blogs")
        docs = docs or []
        docs.sort(key=lambda x: int(x.get("priority", 99)))
        return docs
    except Exception as err:
        logger.warning("Admin list blogs error: %s", err)
        return []


@router.post("/admin/promotions/blogs", status_code=status.HTTP_201_CREATED)
async def admin_create_blog(payload: BlogPayload, _user: User = Depends(require_roles(Role.admin))):
    """Admin: Create a new blog post with unique SEO slug."""
    blog_id = f"blog_{uuid4().hex[:10]}"
    base_slug = _slugify_blog(payload.slug, payload.title)
    slug = await _ensure_unique_blog_slug(base_slug)
    doc = {
        "_id": blog_id,
        "id": blog_id,
        **payload.model_dump(),
        "slug": slug,
        "createdAt": now_iso(),
        "updatedAt": now_iso(),
    }
    await database.insert("promotions_blogs", doc)
    return doc


@router.put("/admin/promotions/blogs/{blog_id}")
async def admin_update_blog(blog_id: str, payload: BlogPayload, _user: User = Depends(require_roles(Role.admin))):
    """Admin: Update an existing blog post."""
    base_slug = _slugify_blog(payload.slug, payload.title)
    slug = await _ensure_unique_blog_slug(base_slug, exclude_blog_id=blog_id)
    changes = {
        **payload.model_dump(),
        "slug": slug,
        "updatedAt": now_iso(),
    }
    updated = await database.update("promotions_blogs", {"_id": blog_id}, changes)
    if not updated:
        updated = await database.update("promotions_blogs", {"id": blog_id}, changes)
    if not updated:
        changes["_id"] = blog_id
        changes["id"] = blog_id
        changes["createdAt"] = now_iso()
        await database.insert("promotions_blogs", changes)
        return changes
    return updated


@router.delete("/admin/promotions/blogs/{blog_id}")
async def admin_delete_blog(blog_id: str, _user: User = Depends(require_roles(Role.admin))):
    """Admin: Delete a blog post."""
    res = await database.delete_one("promotions_blogs", {"_id": blog_id})
    if not res:
        res = await database.delete_one("promotions_blogs", {"id": blog_id})
    return {"ok": True, "deleted": blog_id}


# =========================================================================
#  GOOGLE SEO: DYNAMIC XML SITEMAP & BOT-FRIENDLY BLOG SSR PAGES
# =========================================================================

@router.get("/seo/sitemap.xml", response_class=Response)
async def get_dynamic_sitemap():
    """Public XML Sitemap combining core QuickPress routes, CMS pages, and published blog posts."""
    blogs = await _list_published_blogs_for_seo()
    xml_content = await render_dynamic_sitemap_xml(blogs)
    return Response(
        content=xml_content,
        media_type="application/xml; charset=utf-8",
        headers={"Cache-Control": "public, max-age=300"},
    )


class AdminSeoPagePayload(BaseModel):
    seoTitle: str = ""
    metaDescription: str = ""
    focusKeywords: str = ""
    headline: str = ""
    intro: str = ""
    extraContent: str = ""


@router.get("/seo/pages")
async def get_public_seo_pages():
    """Public: Return live SEO metadata overrides for Website React SPA head sync."""
    pages = await get_all_pages_seo_config()
    return {
        "pages": [
            {
                "slug": p.get("slug"),
                "seoTitle": p.get("seoTitle"),
                "metaDescription": p.get("metaDescription"),
                "focusKeywords": p.get("focusKeywords"),
                "headline": p.get("headline"),
                "intro": p.get("intro"),
                "updatedAt": p.get("updatedAt"),
            }
            for p in pages
        ]
    }


@router.get("/seo/page/{page_slug}", response_class=HTMLResponse)
async def render_public_seo_page(page_slug: str):
    """Crawler-friendly dynamic SSR HTML for core QuickPress informational & legal pages."""
    status_code, html_content = await render_seo_page_html(page_slug)
    return HTMLResponse(
        content=html_content,
        status_code=status_code,
        headers={"Cache-Control": "public, max-age=120"},
    )


@router.get("/seo/careers/{job_slug}", response_class=HTMLResponse)
async def render_public_career_job_seo(job_slug: str):
    """Crawler-friendly dynamic SSR HTML with Google JobPosting JSON-LD for a single open role."""
    status_code, html_content = await render_career_job_seo_html(job_slug)
    return HTMLResponse(
        content=html_content,
        status_code=status_code,
        headers={"Cache-Control": "public, max-age=120"},
    )


@router.get("/admin/seo/pages")
async def admin_list_seo_pages(_user: User = Depends(require_roles(Role.admin))):
    """Admin: List all website SEO page configurations merged with live CMS timestamps."""
    return await get_all_pages_seo_config()


@router.put("/admin/seo/pages/{page_slug}")
async def admin_update_seo_page(
    page_slug: str,
    payload: AdminSeoPagePayload,
    _user: User = Depends(require_roles(Role.admin)),
):
    """Admin: Update SEO title, meta description, keywords, and crawler story copy for a page."""
    clean_slug = page_slug.strip().lower().strip("/")
    if clean_slug not in PAGE_DEFAULTS:
        raise HTTPException(status_code=404, detail=f"Unknown SEO page slug: {clean_slug}")

    ts = now_iso()
    doc_changes = {
        "slug": clean_slug,
        "seoTitle": payload.seoTitle.strip(),
        "metaDescription": payload.metaDescription.strip(),
        "focusKeywords": payload.focusKeywords.strip(),
        "headline": payload.headline.strip(),
        "intro": payload.intro.strip(),
        "extraContent": payload.extraContent.strip(),
        "updatedAt": ts,
    }
    updated = await database.update("website_pages_seo", {"_id": clean_slug}, doc_changes)
    if not updated:
        updated = await database.update("website_pages_seo", {"slug": clean_slug}, doc_changes)
    if not updated:
        await database.insert(
            "website_pages_seo",
            {
                "_id": clean_slug,
                "id": clean_slug,
                "createdAt": ts,
                **doc_changes,
            },
        )

    all_pages = await get_all_pages_seo_config()
    for page in all_pages:
        if page.get("slug") == clean_slug:
            return page
    return doc_changes


@router.get("/seo/blog", response_class=HTMLResponse)
async def render_blog_index_seo():
    """Crawler-friendly HTML index page for https://withquickpress.com/blog."""
    blogs = await _list_published_blogs_for_seo()
    canonical = f"{SITE_ORIGIN}/blog"
    page_title = "QuickPress Blog & Stories — Laundry Tech, Garment Care & Founder Insights"
    page_desc = (
        "Read QuickPress stories on on-demand laundry, fabric restoration science, hyperlocal logistics, "
        "laundromat partner empowerment, and sustainable garment care across India."
    )
    json_ld = _safe_json_ld({
        "@context": "https://schema.org",
        "@type": "Blog",
        "name": "QuickPress Blog & Stories",
        "url": canonical,
        "description": page_desc,
        "publisher": {
            "@type": "Organization",
            "name": "QuickPress",
            "url": SITE_ORIGIN,
            "logo": {"@type": "ImageObject", "url": f"{SITE_ORIGIN}/quickpress-logo.png"},
        },
        "blogPost": [
            {
                "@type": "BlogPosting",
                "headline": b.get("title") or "",
                "url": f"{SITE_ORIGIN}/blog/{_slugify_blog(b.get('slug'), str(b.get('title') or ''))}",
                "datePublished": b.get("createdAt") or now_iso(),
                "author": {"@type": "Person", "name": b.get("author") or "QuickPress Editorial Team"},
            }
            for b in blogs
        ],
    })
    cards_html = "\n".join(
        f"""<article style="margin-bottom:24px;padding-bottom:16px;border-bottom:1px solid #e4e4e7;">
  <h2><a href="{SITE_ORIGIN}/blog/{html.escape(_slugify_blog(b.get('slug'), str(b.get('title') or '')))}">{html.escape(str(b.get('title') or ''))}</a></h2>
  <p>{html.escape(str(b.get('excerpt') or ''))}</p>
  <small>{html.escape(str(b.get('category') or 'Company News'))} • {html.escape(str(b.get('author') or 'QuickPress'))} • {html.escape(_iso_date_only(b.get('createdAt')))}</small>
</article>"""
        for b in blogs
    )
    doc_html = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{html.escape(page_title)}</title>
  <meta name="description" content="{html.escape(page_desc)}" />
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />
  <link rel="canonical" href="{canonical}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="QuickPress" />
  <meta property="og:title" content="{html.escape(page_title)}" />
  <meta property="og:description" content="{html.escape(page_desc)}" />
  <meta property="og:url" content="{canonical}" />
  <meta property="og:image" content="{SITE_ORIGIN}/og-image.jpg" />
  <meta name="twitter:card" content="summary_large_image" />
  <script type="application/ld+json">{json_ld}</script>
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;max-width:860px;margin:0 auto;padding:32px 20px;line-height:1.6;color:#111827;">
  <header style="margin-bottom:32px;">
    <a href="{SITE_ORIGIN}/">QuickPress Home</a> / <span>Blog</span>
    <h1>QuickPress Blog &amp; Stories</h1>
    <p>{html.escape(page_desc)}</p>
  </header>
  <main>
    {cards_html}
  </main>
</body>
</html>"""
    return HTMLResponse(content=doc_html, status_code=200)


@router.get("/seo/blog/{blog_id_or_slug}", response_class=HTMLResponse)
async def render_blog_article_seo(blog_id_or_slug: str):
    """Crawler-friendly SSR HTML with full OpenGraph, Canonical & BlogPosting JSON-LD."""
    try:
        blog = await get_public_blog_detail(blog_id_or_slug)
    except HTTPException:
        not_found_html = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Article Not Found | QuickPress Blog</title>
  <meta name="robots" content="noindex, follow" />
</head>
<body style="font-family:system-ui,sans-serif;max-width:720px;margin:40px auto;padding:20px;">
  <h1>Article Not Found</h1>
  <p>The requested blog post could not be found.</p>
  <a href="{SITE_ORIGIN}/blog">Back to QuickPress Blog</a>
</body>
</html>"""
        return HTMLResponse(content=not_found_html, status_code=404)

    slug = _slugify_blog(blog.get("slug"), str(blog.get("title") or "story"))
    canonical = f"{SITE_ORIGIN}/blog/{slug}"
    title = str(blog.get("title") or "QuickPress Blog Story").strip()
    seo_title = str(blog.get("seoTitle") or "").strip() or f"{title} | QuickPress Blog"
    meta_desc = (
        str(blog.get("metaDescription") or "").strip()
        or str(blog.get("excerpt") or "").strip()
        or str(blog.get("content") or "")[:160].strip()
    )
    keywords = str(blog.get("focusKeywords") or "").strip()
    cover = str(blog.get("coverImage") or f"{SITE_ORIGIN}/og-image.jpg").strip()
    author = str(blog.get("author") or "QuickPress Editorial Team").strip()
    author_role = str(blog.get("authorRole") or "QuickPress").strip()
    category = str(blog.get("category") or "Company News").strip()
    published = str(blog.get("createdAt") or now_iso())
    modified = str(blog.get("updatedAt") or published)

    blog_ld = _safe_json_ld({
        "@context": "https://schema.org",
        "@type": "BlogPosting",
        "mainEntityOfPage": {"@type": "WebPage", "@id": canonical},
        "headline": title,
        "description": meta_desc,
        "image": [cover],
        "articleSection": category,
        **({"keywords": keywords} if keywords else {}),
        "author": {"@type": "Person", "name": author, "jobTitle": author_role},
        "publisher": {
            "@type": "Organization",
            "name": "QuickPress",
            "url": SITE_ORIGIN,
            "logo": {"@type": "ImageObject", "url": f"{SITE_ORIGIN}/quickpress-logo.png"},
        },
        "datePublished": published,
        "dateModified": modified,
    })
    breadcrumb_ld = _safe_json_ld({
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Home", "item": f"{SITE_ORIGIN}/"},
            {"@type": "ListItem", "position": 2, "name": "Blog", "item": f"{SITE_ORIGIN}/blog"},
            {"@type": "ListItem", "position": 3, "name": title, "item": canonical},
        ],
    })
    body_html = _format_blog_content_html(str(blog.get("content") or blog.get("excerpt") or ""))
    related = [
        b for b in await _list_published_blogs_for_seo()
        if _slugify_blog(b.get("slug"), str(b.get("title") or "")) != slug
    ][:4]
    related_html = "".join(
        f'<li><a href="{SITE_ORIGIN}/blog/{html.escape(_slugify_blog(b.get("slug"), str(b.get("title") or "")))}">'
        f'{html.escape(str(b.get("title") or ""))}</a></li>'
        for b in related
    )
    keywords_tag = f'<meta name="keywords" content="{html.escape(keywords)}" />' if keywords else ""

    article_html = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{html.escape(seo_title)}</title>
  <meta name="description" content="{html.escape(meta_desc)}" />
  {keywords_tag}
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />
  <link rel="canonical" href="{canonical}" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="QuickPress" />
  <meta property="og:title" content="{html.escape(seo_title)}" />
  <meta property="og:description" content="{html.escape(meta_desc)}" />
  <meta property="og:url" content="{canonical}" />
  <meta property="og:image" content="{html.escape(cover)}" />
  <meta property="article:published_time" content="{html.escape(published)}" />
  <meta property="article:modified_time" content="{html.escape(modified)}" />
  <meta property="article:section" content="{html.escape(category)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="{html.escape(seo_title)}" />
  <meta name="twitter:description" content="{html.escape(meta_desc)}" />
  <meta name="twitter:image" content="{html.escape(cover)}" />
  <script type="application/ld+json">{blog_ld}</script>
  <script type="application/ld+json">{breadcrumb_ld}</script>
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;max-width:820px;margin:0 auto;padding:32px 20px;line-height:1.7;color:#111827;">
  <nav style="font-size:14px;margin-bottom:20px;">
    <a href="{SITE_ORIGIN}/">Home</a> / <a href="{SITE_ORIGIN}/blog">Blog</a> / <span>{html.escape(category)}</span>
  </nav>
  <article>
    <p style="font-weight:700;color:#16a34a;text-transform:uppercase;font-size:12px;">{html.escape(category)}</p>
    <h1 style="font-size:32px;line-height:1.25;margin:8px 0 12px;">{html.escape(title)}</h1>
    <p style="font-size:14px;color:#52525b;">By <strong>{html.escape(author)}</strong> ({html.escape(author_role)}) • Published <time datetime="{html.escape(published)}">{html.escape(_iso_date_only(published))}</time> • {html.escape(str(blog.get("readTime") or "4 min read"))}</p>
    <img src="{html.escape(cover)}" alt="{html.escape(title)}" style="width:100%;max-height:420px;object-fit:cover;border-radius:16px;margin:16px 0 24px;" />
    <p style="font-size:18px;font-weight:500;color:#27272a;">{html.escape(str(blog.get("excerpt") or ""))}</p>
    <div>{body_html}</div>
  </article>
  {f'<section style="margin-top:40px;padding-top:20px;border-top:1px solid #e4e4e7;"><h2>More from QuickPress Blog</h2><ul>{related_html}</ul></section>' if related_html else ''}
</body>
</html>"""
    return HTMLResponse(content=article_html, status_code=200)

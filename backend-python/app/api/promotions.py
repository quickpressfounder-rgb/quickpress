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


DEFAULT_BLOGS: List[Dict[str, Any]] = [
    {
        "_id": "blog_kasganj_mission",
        "id": "blog_kasganj_mission",
        "slug": "how-quickpress-is-organizing-bharats-laundry-economy",
        "title": "How QuickPress is Organizing Bharat's ₹2.5 Lakh Crore Laundry Economy",
        "excerpt": "From the historic streets of Kasganj to Western UP, how our proprietary 3-way app grid connects everyday households with local dhobi entrepreneurs.",
        "content": (
            "We didn't conceive QuickPress sitting in an air-conditioned glass skyscraper in Bangalore or Gurgaon. "
            "It was built on the ground in Kasganj, listening to mothers scrub heavy cotton uniforms with sore hands, "
            "students rushing for early morning college, and traditional iron-wallahs battling erratic voltage fluctuations.\n\n"
            "India's garment care market is overwhelmingly fragmented. Over 96% of neighborhood dry cleaners and local dhobis "
            "operate without digital order tracking, industrial steam tables, or predictable customer flow. QuickPress bridges this "
            "divide by equipping existing hubs with Italian vacuum steam pressing tables, medical-grade hygiene chemicals, "
            "and an algorithmic 10-minute captain dispatch network.\n\n"
            "Today, every garment processed through QuickPress carries a digital barcode audit trail, verified on calibrated scales "
            "right at the customer's doorstep with ₹5,000 zero-loss protection. This is how deep-tech solves real grassroots problems."
        ),
        "category": "Company News",
        "coverImage": "https://images.unsplash.com/photo-1545173168-9f1947eebb7f?auto=format&fit=crop&w=1200&q=80",
        "videoUrl": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        "author": "Himanshu Pal",
        "authorRole": "Founder & Chief Executive Officer",
        "readTime": "4 min read",
        "isSlider": True,
        "isFeatured": True,
        "priority": 1,
        "isActive": True,
        "createdAt": now_iso(),
        "updatedAt": now_iso(),
    },
    {
        "_id": "blog_fabric_science",
        "id": "blog_fabric_science",
        "slug": "the-science-of-garment-care-80c-thermal-sanitization",
        "title": "The Science of Garment Care: 80°C Thermal Sanitization vs Conventional Washing",
        "excerpt": "Why boiling detergents damage delicate weaves while our hypoallergenic enzymatic wash cycle eliminates 99.9% of dust mites and bacteria safely.",
        "content": (
            "Garment longevity depends entirely on water chemistry and thermal control. Traditional household washing machines "
            "frequently mix hard groundwater with harsh alkaline detergents, stripping textile fibers and causing early fabric fraying.\n\n"
            "At QuickPress certified hubs, we implement a multi-stage RO water treatment system paired with German hypoallergenic enzymes. "
            "For heavy quilts, bed linens, and hospital uniforms, our computerized commercial drums achieve medical-grade 80°C anti-bacterial "
            "thermal sanitization without fabric scorch or color bleeding.\n\n"
            "Delicate garments, silk sarees, and corporate blazers are processed with hydrocarbon eco-solvents—100% free of carcinogenic perchloroethylene (PERC)."
        ),
        "category": "Fabric Care",
        "coverImage": "https://images.unsplash.com/photo-1517677208171-0bc6725a3e60?auto=format&fit=crop&w=1200&q=80",
        "videoUrl": "",
        "author": "Garment Science Desk",
        "authorRole": "Textile Engineering Lead",
        "readTime": "5 min read",
        "isSlider": True,
        "isFeatured": True,
        "priority": 2,
        "isActive": True,
        "createdAt": now_iso(),
        "updatedAt": now_iso(),
    },
    {
        "_id": "blog_dhobi_empowerment",
        "id": "blog_dhobi_empowerment",
        "slug": "from-charcoal-irons-to-italian-vacuum-tables",
        "title": "From Charcoal Irons to Italian Vacuum Steam Tables: Empowering Local Dhobi Partners",
        "excerpt": "Meet Ramesh Kumar, whose neighborhood shop in Kasganj transformed from earning ₹800 a day to managing a ₹1.2 Lakh monthly digitally routed hub.",
        "content": (
            "For three generations, Ramesh Kumar and his family heated heavy 6kg charcoal irons inside a tiny 100 sq ft stall. "
            "Charcoal dust constantly threatened clean white shirts, and power cuts in the afternoon meant zero work could be done.\n\n"
            "When Ramesh onboarded with QuickPress in 2024, our partner operations team installed an industrial vacuum steam pressing table "
            "powered by high-efficiency boilers. With orders routed directly to his store tablet from nearby neighborhoods, "
            "his daily processing output tripled while physical fatigue dropped dramatically.\n\n"
            "'QuickPress did not replace our shop; it made our shop modern,' says Ramesh. We are proud to expand this model across hundreds of micro-entrepreneurs in Uttar Pradesh."
        ),
        "category": "Partner Stories",
        "coverImage": "https://images.unsplash.com/photo-1582735689369-4fe89db7114c?auto=format&fit=crop&w=1200&q=80",
        "videoUrl": "",
        "author": "Partner Success Team",
        "authorRole": "Hyperlocal Hub Operations",
        "readTime": "6 min read",
        "isSlider": True,
        "isFeatured": True,
        "priority": 3,
        "isActive": True,
        "createdAt": now_iso(),
        "updatedAt": now_iso(),
    },
    {
        "_id": "blog_dispatch_algorithm",
        "id": "blog_dispatch_algorithm",
        "slug": "inside-the-quickpress-10-minute-captain-dispatch-grid",
        "title": "Inside the QuickPress 10-Minute Captain Dispatch Grid",
        "excerpt": "How our geo-fenced batching algorithm groups nearby pickups and drop-offs to maintain sub-12 minute door arrival with zero carbon waste.",
        "content": (
            "Hyperlocal logistics in Tier 2 and Tier 3 cities require a radically different architectural approach than Tier 1 metros. "
            "Streets are narrower, GPS waypoints are frequently offset, and road conditions change rapidly during monsoons.\n\n"
            "Our routing engine calculates multi-order clustering based on live rider coordinates, partner hub capacity, and delivery deadlines. "
            "When a customer books a 45-minute pickup, the system dispatches the nearest active Captain within 30 seconds, "
            "complete with turn-by-turn navigation and digital weight scale pairing via Bluetooth.\n\n"
            "The result: 99.8% on-time execution and sustainable per-kilometer captain earnings."
        ),
        "category": "Technology",
        "coverImage": "https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?auto=format&fit=crop&w=1200&q=80",
        "videoUrl": "",
        "author": "QuickPress Engineering",
        "authorRole": "Logistics Systems Team",
        "readTime": "5 min read",
        "isSlider": False,
        "isFeatured": False,
        "priority": 4,
        "isActive": True,
        "createdAt": now_iso(),
        "updatedAt": now_iso(),
    },
    {
        "_id": "blog_sneaker_spa",
        "id": "blog_sneaker_spa",
        "slug": "sneaker-spa-how-we-restore-suede-leather-and-knit-kicks",
        "title": "Sneaker Spa: How We Restore Suede, Premium Leather, and Knit Kicks",
        "excerpt": "A deep dive into deep foam cleaning, sole groove disinfection, suede nap revival, and hydrophobic nano-coating protection.",
        "content": (
            "Sneakers are an investment. Throwing high-grade leather kicks or delicate suede into a standard household washing machine "
            "ruins internal adhesives, stiffens suede fibers, and discolors white midsoles.\n\n"
            "At the QuickPress Sneaker Spa, our trained shoe craftsmen perform a manual 7-stage restoration: dry brush surface dirt removal, "
            "hypoallergenic conditioning foam scrub, unyellowing UV sole oxidation, deep inner-lining disinfection, and a water-repellent nano shield.\n\n"
            "Your favorite sneakers return fresh, odor-free, and sealed in breathable dust bags."
        ),
        "category": "Fabric Care",
        "coverImage": "https://images.unsplash.com/photo-1549298916-b41d501d3772?auto=format&fit=crop&w=1200&q=80",
        "videoUrl": "",
        "author": "Sneaker Spa Craftsmen",
        "authorRole": "Footwear Care Specialists",
        "readTime": "3 min read",
        "isSlider": False,
        "isFeatured": False,
        "priority": 5,
        "isActive": True,
        "createdAt": now_iso(),
        "updatedAt": now_iso(),
    },
    {
        "_id": "blog_sustainability",
        "id": "blog_sustainability",
        "slug": "saving-1-million-liters-of-clean-water-our-green-pledge",
        "title": "Saving 1 Million Liters of Clean Water: Our Green Eco-Care Pledge",
        "excerpt": "How water recycling filtration, low-temp bio detergents, and reusable waterproof laundry bags cut single-use plastic by 100%.",
        "content": (
            "Garment care cannot come at the expense of our planet. Traditional home washing consumes upwards of 60 liters of water per 5kg load, "
            "often discharging unfiltered chemical residue into local waterways.\n\n"
            "QuickPress partner hubs employ closed-loop water treatment units that filter and recirculate rinse water, cutting net consumption by 45%. "
            "Moreover, we have eliminated single-use polythene wrapping across all daily orders, replacing them with multi-use waterproof nylon bags "
            "that customers keep and exchange on every order.\n\n"
            "Clean clothes, clean consciousness."
        ),
        "category": "Sustainability",
        "coverImage": "https://images.unsplash.com/photo-1542601906990-b4d3fb778b09?auto=format&fit=crop&w=1200&q=80",
        "videoUrl": "",
        "author": "Eco-Care Initiative",
        "authorRole": "Sustainability & ESG Desk",
        "readTime": "4 min read",
        "isSlider": False,
        "isFeatured": False,
        "priority": 6,
        "isActive": True,
        "createdAt": now_iso(),
        "updatedAt": now_iso(),
    },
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
    """Return active DB blogs merged with non-overridden seed blogs, sorted by priority."""
    db_docs = await database.find_many("promotions_blogs") or []
    seen_keys = set()
    active_blogs: List[Dict[str, Any]] = []

    for doc in db_docs:
        slug_key = str(doc.get("slug") or "").strip().lower()
        id_key = str(doc.get("id") or doc.get("_id") or "").strip()
        if slug_key:
            seen_keys.add(slug_key)
        if id_key:
            seen_keys.add(id_key)
        if doc.get("isActive", True):
            active_blogs.append(doc)

    for seed in DEFAULT_BLOGS:
        s_slug = str(seed.get("slug") or "").strip().lower()
        s_id = str(seed.get("id") or seed.get("_id") or "").strip()
        if s_slug in seen_keys or s_id in seen_keys:
            continue
        if seed.get("isActive", True):
            active_blogs.append(dict(seed))

    if category and category.lower() != "all":
        active_blogs = [
            b for b in active_blogs
            if str(b.get("category") or "").strip().lower() == category.strip().lower()
        ]
    if is_slider is not None:
        active_blogs = [b for b in active_blogs if bool(b.get("isSlider")) is bool(is_slider)]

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
        if not doc:
            # Check default seed blogs
            doc = next(
                (b for b in DEFAULT_BLOGS if b.get("slug") == blog_id_or_slug or b.get("id") == blog_id_or_slug or b.get("_id") == blog_id_or_slug),
                None
            )
        if not doc or doc.get("isActive") is False:
            raise HTTPException(status_code=404, detail="Blog post not found.")
        return doc
    except HTTPException:
        raise
    except Exception as err:
        logger.warning("Error fetching blog post detail: %s", err)
        doc = next(
            (b for b in DEFAULT_BLOGS if b.get("slug") == blog_id_or_slug or b.get("id") == blog_id_or_slug or b.get("_id") == blog_id_or_slug),
            None
        )
        if doc:
            return doc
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
    """Public XML Sitemap combining core QuickPress routes and all live published blog posts."""
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    static_entries = [
        (f"{SITE_ORIGIN}/", today, "daily", "1.0"),
        (f"{SITE_ORIGIN}/blog", today, "daily", "0.95"),
        (f"{SITE_ORIGIN}/b2b", today, "weekly", "0.85"),
        (f"{SITE_ORIGIN}/about", today, "monthly", "0.75"),
        (f"{SITE_ORIGIN}/who-we-are", today, "monthly", "0.75"),
        (f"{SITE_ORIGIN}/careers", today, "weekly", "0.75"),
        (f"{SITE_ORIGIN}/contact", today, "monthly", "0.7"),
        (f"{SITE_ORIGIN}/investor-relations", today, "monthly", "0.65"),
        (f"{SITE_ORIGIN}/privacy", today, "monthly", "0.5"),
        (f"{SITE_ORIGIN}/terms", today, "monthly", "0.5"),
    ]

    xml_lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
        '        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ]
    for loc, lastmod, changefreq, prio in static_entries:
        xml_lines.extend([
            "  <url>",
            f"    <loc>{html.escape(loc)}</loc>",
            f"    <lastmod>{html.escape(lastmod)}</lastmod>",
            f"    <changefreq>{changefreq}</changefreq>",
            f"    <priority>{prio}</priority>",
            "  </url>",
        ])

    blogs = await _list_published_blogs_for_seo()
    for blog in blogs:
        slug = _slugify_blog(blog.get("slug"), str(blog.get("title") or "story"))
        loc = f"{SITE_ORIGIN}/blog/{slug}"
        lastmod = _iso_date_only(blog.get("updatedAt") or blog.get("createdAt"))
        cover = str(blog.get("coverImage") or "").strip()
        title = str(blog.get("title") or "").strip()
        xml_lines.extend([
            "  <url>",
            f"    <loc>{html.escape(loc)}</loc>",
            f"    <lastmod>{html.escape(lastmod)}</lastmod>",
            "    <changefreq>weekly</changefreq>",
            "    <priority>0.85</priority>",
        ])
        if cover.startswith("http"):
            xml_lines.extend([
                "    <image:image>",
                f"      <image:loc>{html.escape(cover)}</image:loc>",
                f"      <image:title>{html.escape(title)}</image:title>",
                "    </image:image>",
            ])
        xml_lines.append("  </url>")

    xml_lines.append("</urlset>")
    return Response(
        content="\n".join(xml_lines),
        media_type="application/xml; charset=utf-8",
        headers={"Cache-Control": "public, max-age=300"},
    )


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

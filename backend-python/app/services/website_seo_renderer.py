"""Dynamic Google & AI Search SEO Renderer and Live XML Sitemap Engine.

Pulls live database content from:
- ``website_pages_seo`` (Admin-editable per-page SEO title, description, keywords & story copy)
- ``website_legal_docs`` (Admin-published Privacy Policy, Terms, Refund & Cookie Policies)
- ``careers_jobs`` (Admin-managed live job openings)
- ``website_faqs``, ``website_landing_content``, ``website_settings`` (CMS config & company profile)
- ``promotions_blogs`` (Published editorial blog posts)

Every admin update automatically updates both crawler SSR HTML and ``sitemap.xml`` ``<lastmod>``.
"""

from __future__ import annotations

import html
import json
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.db.client import database
from app.db.cms_repositories import cms_repo

SITE_ORIGIN = "https://withquickpress.com"

LEGAL_SLUG_MAP: Dict[str, str] = {
    "privacy": "privacy-policy",
    "privacy-policy": "privacy-policy",
    "terms": "terms",
    "refund-policy": "refund-policy",
    "cookie-policy": "cookie-policy",
}

PAGE_DEFAULTS: Dict[str, Dict[str, Any]] = {
    "about": {
        "slug": "about",
        "navLabel": "About QuickPress",
        "schemaType": "AboutPage",
        "priority": "0.85",
        "changefreq": "weekly",
        "seoTitle": "About QuickPress — Rebuilding India's Garment Care & Laundry Economy",
        "metaDescription": (
            "Learn how QuickPress was founded in Kasganj by Himanshu Pal and Co-Founder Rishab Baghel "
            "to modernize India's neighborhood laundries with 10-minute pickup and 80°C thermal hygiene."
        ),
        "focusKeywords": "About QuickPress, QuickPress founder Himanshu Pal, Rishab Baghel QuickPress, QuickPress story, Kasganj laundry startup",
        "headline": "Rebuilding India's Garment Care Infrastructure from the Ground Up",
        "intro": (
            "QuickPress is organizing India's fragmented neighborhood laundry and dry cleaning market. "
            "Born in Kasganj, Uttar Pradesh, QuickPress equips local laundry entrepreneurs with industrial "
            "steam pressing, hygienic RO wash workflows, barcode garment tracking, and doorstep delivery captains."
        ),
        "extraContent": (
            "## Founding Leadership\n\n"
            "QuickPress Technologies Private Limited is led by Founder & CEO Himanshu Pal (Himanshu Baghel) "
            "and Co-Founder & Operations Lead Rishab Baghel.\n\n"
            "## Why Households & Partners Trust QuickPress\n\n"
            "- Doorstep pickup and delivery across scheduled 3-way dispatch windows\n"
            "- Isolated hygienic washing and 80°C anti-bacterial thermal sanitization\n"
            "- Barcode-tracked garment custody from pickup weighing to clean return\n"
            "- Digital store and captain platforms uplifting local dhobi micro-entrepreneurs"
        ),
    },
    "who-we-are": {
        "slug": "who-we-are",
        "navLabel": "Who We Are & Our Story",
        "schemaType": "AboutPage",
        "priority": "0.85",
        "changefreq": "weekly",
        "seoTitle": "Who We Are & Our Mission | QuickPress Technologies",
        "metaDescription": (
            "Better garment care for millions of Indian homes. Discover how QuickPress empowers local "
            "dhobi partners and delivery captains with modern steam tech and logistics."
        ),
        "focusKeywords": "QuickPress mission, who we are QuickPress, QuickPress dhobi empowerment, QuickPress partner ecosystem",
        "headline": "Better Garment Care For Millions of Homes Across India",
        "intro": (
            "QuickPress connects households, neighborhood laundromat partners, and hyperlocal delivery captains "
            "on one transparent digital marketplace."
        ),
        "extraContent": (
            "## Empowering Partner Laundromats\n\n"
            "Zero franchise fee barrier, digital tablet order routing, vacuum steam ironing setup guidance, and transparent settlements.\n\n"
            "## Empowering Delivery Captains\n\n"
            "Fair per-order payouts, instant bank/UPI cashouts, short-radius neighborhood batching, and verified digital intake kits."
        ),
    },
    "b2b": {
        "slug": "b2b",
        "navLabel": "B2B Commercial Laundry",
        "schemaType": "WebPage",
        "priority": "0.85",
        "changefreq": "weekly",
        "seoTitle": "QuickPress B2B & Commercial Laundry Partnerships for Hotels, Hospitals & Salons",
        "metaDescription": (
            "Bulk commercial laundry, linen sanitization, daily scheduled van pickups, GST invoicing, and "
            "80°C disinfection for hotels, hospitals, salons, hostels, and corporate campuses."
        ),
        "focusKeywords": "commercial laundry India, hotel linen laundry, hospital laundry sanitization, B2B bulk laundry QuickPress",
        "headline": "Enterprise & Commercial Laundry Infrastructure (B2B)",
        "intro": (
            "High-volume commercial linen washing, 80°C thermal sanitization, scheduled daily fleet runs, "
            "and GST-compliant monthly billing for hospitality, healthcare, and institutions."
        ),
        "extraContent": (
            "## Industries Served\n\n"
            "- Boutique Hotels, Resorts & Banquet Halls (bedsheets, pillow covers, table linens)\n"
            "- Clinics, Nursing Homes & Hospitals (80°C thermal-disinfected coats, scrubs, linens)\n"
            "- Salons, Spas, Gyms, Hostels & Coaching Campuses\n\n"
            "## B2B Onboarding & Sample Lot\n\n"
            "Businesses can request a 25–50 kg test lot and dedicated B2B pricing via https://withquickpress.com/b2b."
        ),
    },
    "careers": {
        "slug": "careers",
        "navLabel": "Careers at QuickPress",
        "schemaType": "CollectionPage",
        "priority": "0.8",
        "changefreq": "weekly",
        "seoTitle": "Careers at QuickPress — Engineering, Operations & Growth Roles in India",
        "metaDescription": (
            "Explore open careers at QuickPress across full-stack engineering, mobile apps, city hub "
            "operations, and merchant partner growth."
        ),
        "focusKeywords": "QuickPress careers, QuickPress jobs, laundry tech startup jobs India, Kasganj startup jobs",
        "headline": "Build India's Hyperlocal Garment Care Network",
        "intro": (
            "Join our team of builders solving grassroots hyperlocal logistics, merchant SaaS, and automated "
            "settlements across Tier-1, Tier-2, and Tier-3 India."
        ),
        "extraContent": "",
    },
    "contact": {
        "slug": "contact",
        "navLabel": "Contact QuickPress",
        "schemaType": "ContactPage",
        "priority": "0.75",
        "changefreq": "monthly",
        "seoTitle": "Contact QuickPress Support, Partner Desk & B2B Partnerships",
        "metaDescription": (
            "Reach QuickPress customer support (+91 9258730561 / official.quickpress@gmail.com), "
            "laundromat onboarding desk, or B2B bulk laundry team."
        ),
        "focusKeywords": "QuickPress contact number, QuickPress customer care, QuickPress support email, QuickPress office Kasganj",
        "headline": "Get in Touch With QuickPress",
        "intro": (
            "Customer support, partner store onboarding inquiries, delivery captain help, and commercial B2B accounts."
        ),
        "extraContent": "",
    },
    "investor-relations": {
        "slug": "investor-relations",
        "navLabel": "Investor Relations",
        "schemaType": "WebPage",
        "priority": "0.7",
        "changefreq": "monthly",
        "seoTitle": "Investor Relations & Company Overview | QuickPress Technologies",
        "metaDescription": (
            "QuickPress Technologies institutional overview, hyperlocal marketplace unit economics, "
            "3-app grid architecture, and investor inquiry desk."
        ),
        "focusKeywords": "QuickPress investors, QuickPress valuation, QuickPress startup India, QuickPress Technologies Private Limited",
        "headline": "QuickPress Investor Relations & Institutional Overview",
        "intro": (
            "Organizing India's hyperlocal laundry & garment care market with an asset-light 3-sided platform "
            "(Customer, Laundromat Partner, and Delivery Captain)."
        ),
        "extraContent": "",
    },
    "privacy": {
        "slug": "privacy",
        "navLabel": "Privacy Policy",
        "schemaType": "WebPage",
        "priority": "0.5",
        "changefreq": "monthly",
        "seoTitle": "Privacy Policy | QuickPress",
        "metaDescription": "How QuickPress collects, processes, secures, and protects personal data across its apps and website.",
        "focusKeywords": "QuickPress privacy policy, QuickPress data protection, account deletion QuickPress",
        "headline": "QuickPress Privacy Policy",
        "intro": "Privacy practices, OTP authentication security, payment privacy, and user data rights.",
        "extraContent": "",
    },
    "terms": {
        "slug": "terms",
        "navLabel": "Terms & Conditions",
        "schemaType": "WebPage",
        "priority": "0.5",
        "changefreq": "monthly",
        "seoTitle": "Terms & Conditions | QuickPress",
        "metaDescription": "Terms of service governing QuickPress customer orders, pickup, garment care, wallet, and refunds.",
        "focusKeywords": "QuickPress terms and conditions, laundry damage liability policy, QuickPress rules",
        "headline": "QuickPress Terms & Conditions",
        "intro": "Service terms governing doorstep pickup, wash quality standards, wallet usage, and garment care policies.",
        "extraContent": "",
    },
    "refund-policy": {
        "slug": "refund-policy",
        "navLabel": "Refund & Cancellation Policy",
        "schemaType": "WebPage",
        "priority": "0.5",
        "changefreq": "monthly",
        "seoTitle": "Refund & Cancellation Policy | QuickPress",
        "metaDescription": "Transparent cancellation windows and refund timelines (5-7 working days via Razorpay or instant Wallet) on QuickPress.",
        "focusKeywords": "QuickPress refund policy, QuickPress order cancellation, laundry refund",
        "headline": "QuickPress Refund & Cancellation Policy",
        "intro": "Order cancellation windows across wash stages and payment refund turnaround timelines.",
        "extraContent": "",
    },
    "cookie-policy": {
        "slug": "cookie-policy",
        "navLabel": "Cookie Policy",
        "schemaType": "WebPage",
        "priority": "0.45",
        "changefreq": "monthly",
        "seoTitle": "Cookie & Tracking Technologies Policy | QuickPress",
        "metaDescription": "Essential session cookies, language storage, and privacy controls on QuickPress in compliance with India DPDP Act 2023.",
        "focusKeywords": "QuickPress cookie policy, DPDP Act compliance QuickPress",
        "headline": "QuickPress Cookie & Tracking Technologies Policy",
        "intro": "Cookie categories, session security storage, and user controls.",
        "extraContent": "",
    },
    "faqs": {
        "slug": "faqs",
        "navLabel": "Frequently Asked Questions",
        "schemaType": "FAQPage",
        "priority": "0.75",
        "changefreq": "weekly",
        "seoTitle": "QuickPress FAQs — Pricing, Pickup Slots, Dry Cleaning & Partner Onboarding",
        "metaDescription": "Answers to common questions about QuickPress laundry pricing, pickup slots, 24h delivery, refunds, VIP club, and partnering.",
        "focusKeywords": "QuickPress FAQ, laundry pickup questions, QuickPress dry cleaning price, QuickPress help",
        "headline": "Frequently Asked Questions About QuickPress",
        "intro": "Everything you need to know about scheduling laundry pickups, garment care, payments, and partnering with QuickPress.",
        "extraContent": "",
    },
}


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def iso_date_only(value: Optional[str]) -> str:
    raw = str(value or "").strip()
    if len(raw) >= 10 and raw[4] == "-" and raw[7] == "-":
        return raw[:10]
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def safe_json_ld(payload: Any) -> str:
    return json.dumps(payload, ensure_ascii=False).replace("</", "<\\/")


def format_markdown_blocks_html(content: str) -> str:
    """Convert light Markdown headings, bold labels, lists, and paragraphs into clean semantic HTML."""
    blocks: List[str] = []
    for raw_block in re.split(r"\n\s*\n", (content or "").strip()):
        block = raw_block.strip()
        if not block or block == "---":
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


async def _get_page_override(slug: str) -> Dict[str, Any]:
    doc = await database.find_one("website_pages_seo", {"slug": slug})
    if not doc:
        doc = await database.find_one("website_pages_seo", {"_id": slug})
    return doc or {}


async def _get_active_careers() -> List[Dict[str, Any]]:
    try:
        jobs = await database.find_many("careers_jobs", {"isActive": True}) or []
        return jobs
    except Exception:
        return []


async def get_all_pages_seo_config() -> List[Dict[str, Any]]:
    """Return effective live SEO metadata for every public site route."""
    overrides = await database.find_many("website_pages_seo") or []
    override_map = {
        str(o.get("slug") or o.get("_id") or "").strip().lower(): o
        for o in overrides
    }
    legal_docs = await database.find_many("website_legal_docs") or []
    legal_map = {str(d.get("slug") or d.get("_id") or "").strip().lower(): d for d in legal_docs}
    jobs = await _get_active_careers()

    result: List[Dict[str, Any]] = []
    for slug, base in PAGE_DEFAULTS.items():
        ov = override_map.get(slug, {})
        updated_at = str(ov.get("updatedAt") or "")
        if slug in LEGAL_SLUG_MAP:
            ldoc = legal_map.get(LEGAL_SLUG_MAP[slug], {})
            if ldoc.get("publishedAt"):
                updated_at = max(updated_at, str(ldoc["publishedAt"]))
        if slug == "careers" and jobs:
            latest_job = max(str(j.get("updatedAt") or j.get("createdAt") or "") for j in jobs)
            updated_at = max(updated_at, latest_job)

        result.append({
            "slug": slug,
            "navLabel": base["navLabel"],
            "seoTitle": str(ov.get("seoTitle") or "").strip() or base["seoTitle"],
            "metaDescription": str(ov.get("metaDescription") or "").strip() or base["metaDescription"],
            "focusKeywords": str(ov.get("focusKeywords") or "").strip() or base["focusKeywords"],
            "headline": str(ov.get("headline") or "").strip() or base["headline"],
            "intro": str(ov.get("intro") or "").strip() or base["intro"],
            "extraContent": str(ov.get("extraContent") or "").strip() or base["extraContent"],
            "priority": base["priority"],
            "changefreq": base["changefreq"],
            "updatedAt": updated_at or now_iso(),
        })
    return result


async def render_dynamic_sitemap_xml(blogs: List[Dict[str, Any]]) -> str:
    """Build live XML Sitemap with accurate per-page lastmod timestamps and blog cover images."""
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    pages = await get_all_pages_seo_config()

    latest_blog_date = today
    if blogs:
        latest_blog_date = max(
            iso_date_only(str(b.get("updatedAt") or b.get("createdAt") or today))
            for b in blogs
        )

    entries: List[tuple[str, str, str, str]] = [
        (f"{SITE_ORIGIN}/", today, "daily", "1.0"),
        (f"{SITE_ORIGIN}/blog", latest_blog_date, "daily", "0.95"),
    ]
    for p in pages:
        entries.append((
            f"{SITE_ORIGIN}/{p['slug']}",
            iso_date_only(p.get("updatedAt")),
            p["changefreq"],
            p["priority"],
        ))

    xml_lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
        '        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ]
    for loc, lastmod, changefreq, prio in entries:
        xml_lines.extend([
            "  <url>",
            f"    <loc>{html.escape(loc)}</loc>",
            f"    <lastmod>{html.escape(lastmod)}</lastmod>",
            f"    <changefreq>{changefreq}</changefreq>",
            f"    <priority>{prio}</priority>",
            "  </url>",
        ])

    for blog in blogs:
        raw_slug = str(blog.get("slug") or blog.get("id") or "").strip()
        slug = re.sub(r"[^a-z0-9]+", "-", raw_slug.lower()).strip("-") or "story"
        loc = f"{SITE_ORIGIN}/blog/{slug}"
        lastmod = iso_date_only(str(blog.get("updatedAt") or blog.get("createdAt") or today))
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
    return "\n".join(xml_lines)


async def render_seo_page_html(raw_slug: str) -> tuple[int, str]:
    """Render semantic, crawler-optimized HTML5 for any static/CMS page with live DB data."""
    slug = (raw_slug or "").strip().lower().strip("/")
    alias_map = {
        "b2b-partner": "b2b",
        "work-with-us": "careers",
        "jobs": "careers",
        "whoweare": "who-we-are",
        "investors": "investor-relations",
        "refund": "refund-policy",
        "cancellation-refund-policy": "refund-policy",
        "cookie": "cookie-policy",
        "faq": "faqs",
    }
    slug = alias_map.get(slug, slug)

    if slug not in PAGE_DEFAULTS:
        not_found = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Page Not Found | QuickPress</title>
  <meta name="robots" content="noindex, follow" />
</head>
<body style="font-family:system-ui,sans-serif;max-width:760px;margin:40px auto;padding:20px;">
  <h1>Page Not Found</h1>
  <p>Visit <a href="{SITE_ORIGIN}/">QuickPress Home</a> or <a href="{SITE_ORIGIN}/blog">QuickPress Blog</a>.</p>
</body>
</html>"""
        return 404, not_found

    base = PAGE_DEFAULTS[slug]
    ov = await _get_page_override(slug)
    settings = await cms_repo.get_website_settings()

    canonical = f"{SITE_ORIGIN}/{slug}"
    seo_title = str(ov.get("seoTitle") or "").strip() or base["seoTitle"]
    meta_desc = str(ov.get("metaDescription") or "").strip() or base["metaDescription"]
    keywords = str(ov.get("focusKeywords") or "").strip() or base["focusKeywords"]
    headline = str(ov.get("headline") or "").strip() or base["headline"]
    intro = str(ov.get("intro") or "").strip() or base["intro"]
    extra_md = str(ov.get("extraContent") or "").strip() or base["extraContent"]

    dynamic_sections_html = ""
    extra_schemas: List[Dict[str, Any]] = []

    if slug in LEGAL_SLUG_MAP:
        legal_doc = await cms_repo.get_legal_doc(LEGAL_SLUG_MAP[slug])
        if legal_doc and legal_doc.get("content"):
            extra_md = str(legal_doc["content"])
            if not ov.get("metaDescription") and legal_doc.get("summary"):
                meta_desc = str(legal_doc["summary"])

    elif slug == "careers":
        jobs = await _get_active_careers()
        if jobs:
            job_cards: List[str] = []
            for j in jobs:
                j_title = html.escape(str(j.get("title") or "Open Role"))
                j_dept = html.escape(str(j.get("department") or "Operations"))
                j_loc = html.escape(str(j.get("location") or "India"))
                j_type = html.escape(str(j.get("type") or "Full-Time"))
                j_desc = html.escape(str(j.get("desc") or ""))
                job_cards.append(
                    f'<article style="margin-bottom:20px;padding:16px;border:1px solid #e4e4e7;border-radius:12px;">'
                    f'<h3>{j_title}</h3>'
                    f'<p><strong>Department:</strong> {j_dept} • <strong>Location:</strong> {j_loc} • <strong>Type:</strong> {j_type}</p>'
                    f'<p>{j_desc}</p>'
                    f'</article>'
                )
                extra_schemas.append({
                    "@context": "https://schema.org",
                    "@type": "JobPosting",
                    "title": str(j.get("title") or "QuickPress Role"),
                    "description": str(j.get("desc") or ""),
                    "employmentType": "FULL_TIME",
                    "hiringOrganization": {
                        "@type": "Organization",
                        "name": "QuickPress",
                        "sameAs": SITE_ORIGIN,
                    },
                    "jobLocation": {
                        "@type": "Place",
                        "address": {"@type": "PostalAddress", "addressCountry": "IN", "addressLocality": str(j.get("location") or "Kasganj")},
                    },
                })
            dynamic_sections_html = f"<section><h2>Current Open Positions ({len(jobs)})</h2>{''.join(job_cards)}</section>"
        else:
            dynamic_sections_html = (
                "<section><h2>Hiring &amp; Talent Desk</h2>"
                "<p>We review applications on a rolling basis across engineering, operations, and partner growth. "
                "Apply directly on https://withquickpress.com/careers or write to official.quickpress@gmail.com.</p></section>"
            )

    elif slug == "contact":
        support_email = str(settings.get("supportEmail") or "official.quickpress@gmail.com")
        addr = str(settings.get("operatingAddress") or "Kasganj, Uttar Pradesh, 207123, India")
        hours = str(settings.get("workingHours") or "Monday - Sunday, 8:00 AM - 9:00 PM IST")
        dynamic_sections_html = (
            "<section><h2>Official Support &amp; Corporate Contacts</h2>"
            "<ul>"
            f"<li><strong>Support &amp; Helpline Phone / WhatsApp:</strong> +91 9258730561</li>"
            f"<li><strong>Official Email:</strong> {html.escape(support_email)} / official.quickpress@gmail.com</li>"
            f"<li><strong>Operating Office:</strong> {html.escape(addr)}</li>"
            f"<li><strong>Support Hours:</strong> {html.escape(hours)}</li>"
            "</ul></section>"
        )

    elif slug == "faqs":
        faqs = await cms_repo.get_published_faqs()
        if faqs:
            faq_items_html = "".join(
                f"<div><h3>{html.escape(str(f.get('question') or ''))}</h3><p>{html.escape(str(f.get('answer') or ''))}</p></div>"
                for f in faqs
            )
            dynamic_sections_html = f"<section><h2>Questions &amp; Answers</h2>{faq_items_html}</section>"
            extra_schemas.append({
                "@context": "https://schema.org",
                "@type": "FAQPage",
                "mainEntity": [
                    {
                        "@type": "Question",
                        "name": str(f.get("question") or ""),
                        "acceptedAnswer": {"@type": "Answer", "text": str(f.get("answer") or "")},
                    }
                    for f in faqs
                ],
            })

    elif slug in ("about", "who-we-are"):
        landing = await cms_repo.get_landing_content()
        testimonials = await cms_repo.list_testimonials(published_only=True)
        why_us = landing.get("whyUs") if isinstance(landing, dict) else []
        if isinstance(why_us, list) and why_us:
            why_html = "".join(
                f"<li><strong>{html.escape(str(w.get('title') or ''))}:</strong> {html.escape(str(w.get('description') or ''))}</li>"
                for w in why_us
            )
            dynamic_sections_html += f"<section><h2>Core Pillars &amp; Standards</h2><ul>{why_html}</ul></section>"
        if testimonials:
            rev_html = "".join(
                f"<blockquote><p>&ldquo;{html.escape(str(r.get('review') or ''))}&rdquo;</p>"
                f"<footer>— {html.escape(str(r.get('name') or ''))} ({html.escape(str(r.get('city') or 'India'))})</footer></blockquote>"
                for r in testimonials[:4]
            )
            dynamic_sections_html += f"<section><h2>Customer Stories &amp; Reviews</h2>{rev_html}</section>"

    main_json_ld = {
        "@context": "https://schema.org",
        "@type": base["schemaType"],
        "name": seo_title,
        "description": meta_desc,
        "url": canonical,
        "isPartOf": {"@type": "WebSite", "name": "QuickPress", "url": SITE_ORIGIN},
        "about": {
            "@type": "Organization",
            "name": "QuickPress",
            "legalName": "QUICKPRESS TECHNOLOGIES PRIVATE LIMITED",
            "url": SITE_ORIGIN,
            "founder": [
                {"@type": "Person", "name": "Himanshu Pal", "jobTitle": "Founder & CEO"},
                {"@type": "Person", "name": "Rishab Baghel", "jobTitle": "Co-Founder & Operations Lead"},
            ],
        },
    }
    breadcrumb_ld = {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Home", "item": f"{SITE_ORIGIN}/"},
            {"@type": "ListItem", "position": 2, "name": base["navLabel"], "item": canonical},
        ],
    }

    schemas_html = "\n  ".join(
        f'<script type="application/ld+json">{safe_json_ld(s)}</script>'
        for s in [main_json_ld, breadcrumb_ld, *extra_schemas]
    )
    nav_links = " | ".join(
        f'<a href="{SITE_ORIGIN}/{html.escape(p_slug)}">{html.escape(p_data["navLabel"])}</a>'
        for p_slug, p_data in PAGE_DEFAULTS.items()
        if p_slug not in ("refund-policy", "cookie-policy")
    )
    body_blocks = format_markdown_blocks_html(extra_md)

    page_html = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{html.escape(seo_title)}</title>
  <meta name="description" content="{html.escape(meta_desc)}" />
  <meta name="keywords" content="{html.escape(keywords)}" />
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />
  <link rel="canonical" href="{canonical}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="QuickPress" />
  <meta property="og:title" content="{html.escape(seo_title)}" />
  <meta property="og:description" content="{html.escape(meta_desc)}" />
  <meta property="og:url" content="{canonical}" />
  <meta property="og:image" content="{SITE_ORIGIN}/og-image.jpg" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="{html.escape(seo_title)}" />
  <meta name="twitter:description" content="{html.escape(meta_desc)}" />
  <meta name="twitter:image" content="{SITE_ORIGIN}/og-image.jpg" />
  {schemas_html}
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;max-width:860px;margin:0 auto;padding:32px 20px;line-height:1.7;color:#111827;">
  <nav style="font-size:14px;margin-bottom:20px;">
    <a href="{SITE_ORIGIN}/">Home</a> / <span>{html.escape(base["navLabel"])}</span>
  </nav>
  <main>
    <h1 style="font-size:34px;line-height:1.2;margin-bottom:12px;">{html.escape(headline)}</h1>
    <p style="font-size:18px;color:#3f3f46;">{html.escape(intro)}</p>
    {body_blocks}
    {dynamic_sections_html}
  </main>
  <footer style="margin-top:40px;padding-top:20px;border-top:1px solid #e4e4e7;font-size:13px;">
    <p><a href="{SITE_ORIGIN}/">QuickPress Home</a> | <a href="{SITE_ORIGIN}/blog">Blog &amp; Stories</a> | {nav_links}</p>
  </footer>
</body>
</html>"""
    return 200, page_html


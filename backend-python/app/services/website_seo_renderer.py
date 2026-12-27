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
from datetime import datetime, timedelta, timezone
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
        "priority": "0.9",
        "changefreq": "weekly",
        "seoTitle": "About QuickPress — Founder Himanshu Pal & Marketplace Mission",
        "metaDescription": (
            "Learn how QuickPress (QUICKPRESS TECHNOLOGIES PRIVATE LIMITED) was built in Kasganj by Founder & CEO "
            "Himanshu Pal to organize neighborhood garment care with 15-min pickup and OTP bag tagging."
        ),
        "focusKeywords": "About QuickPress, QuickPress founder Himanshu Pal, Himanshu Baghel QuickPress, QUICKPRESS TECHNOLOGIES PRIVATE LIMITED, Kasganj laundry startup",
        "headline": "Rebuilding India's Garment Care Marketplace from Kasganj",
        "intro": (
            "QuickPress organizes local laundry and dry cleaning demand through vetted neighborhood partner stores. "
            "Built in Kasganj, Uttar Pradesh, QuickPress enables 15-minute express doorstep pickup, separate bag tagging, "
            "live GPS captain tracking, and transparent 24-hour return delivery."
        ),
        "extraContent": (
            "## Founding Leadership\n\n"
            "QUICKPRESS TECHNOLOGIES PRIVATE LIMITED (CIN: U96010UW2026PTC259787 | GSTIN: 09AABCQ3390H1ZA) is founded "
            "by CEO Himanshu Pal (Himanshu Baghel), with Legal Directors Dhani Ram and Saroj Kumari.\n\n"
            "## Why Households & Partners Trust QuickPress\n\n"
            "- 15-Minute Express Doorstep Pickup & 24-Hour Standard Return\n"
            "- Separate bag tagging & 4-digit OTP custody verification at pickup and delivery\n"
            "- Vetted local laundromat partners & transparent digital GST invoices (SAC 9997)\n"
            "- Dedicated Customer, Partner Hub, and Captain Fleet mobile platforms"
        ),
    },
    "who-we-are": {
        "slug": "who-we-are",
        "navLabel": "Who We Are & Our Story",
        "schemaType": "AboutPage",
        "priority": "0.9",
        "changefreq": "weekly",
        "seoTitle": "Who We Are & Problems We Solve | QuickPress Technologies",
        "metaDescription": (
            "Discover how QuickPress solves garment mix-ups, missed laundry pickups, and unverified billing through "
            "vetted partner laundromats, OTP bag tagging, and live Captain tracking."
        ),
        "focusKeywords": "QuickPress mission, who we are QuickPress, QuickPress partner ecosystem, OTP bag tagging",
        "headline": "Trusted Neighbourhood Garment Care for Everyday India",
        "intro": (
            "QuickPress connects households, vetted local laundromat partners, and trained delivery captains "
            "on one transparent digital marketplace."
        ),
        "extraContent": (
            "## Empowering Local Laundromat Partners\n\n"
            "Digital storefront visibility, streamlined order management, clear GST/TDS accounting, and predictable payouts.\n\n"
            "## Empowering Delivery Captains\n\n"
            "0% commission model on delivery fares and tips, clear OTP handovers, and transparent payouts."
        ),
    },
    "b2b": {
        "slug": "b2b",
        "navLabel": "B2B Commercial Laundry",
        "schemaType": "WebPage",
        "priority": "0.9",
        "changefreq": "weekly",
        "seoTitle": "QuickPress B2B & Commercial Laundry Partnerships (SAC 9997)",
        "metaDescription": (
            "Bulk commercial laundry, scheduled doorstep pickups, separate batch weigh-ins, and SAC 9997 GST "
            "invoicing for hotels, hostels, hospitals, salons, and corporate offices."
        ),
        "focusKeywords": "commercial laundry India, hotel linen laundry, hostel laundry service, B2B bulk laundry QuickPress",
        "headline": "Enterprise & Commercial Laundry Infrastructure (B2B)",
        "intro": (
            "Scheduled commercial pickups, separate batch weigh-in tracking, and SAC 9997 GST-compliant "
            "monthly billing for hospitality, hostels, healthcare, and institutions."
        ),
        "extraContent": (
            "## Industries Served\n\n"
            "- Boutique Hotels, Guest Houses & Banquet Halls (bedsheets, towels, linens)\n"
            "- Clinics & Healthcare Facilities (coats, scrubs, and staff uniforms handled separately)\n"
            "- Salons, Spas, Gyms, Hostels & Coaching Campuses\n\n"
            "## B2B Onboarding & Test Wash Trial\n\n"
            "Businesses can request a 25–50 kg sample wash trial and recurring contract pricing via https://withquickpress.com/b2b."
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
    "report-fraud": {
        "slug": "report-fraud",
        "navLabel": "Report Fraud & Security Desk",
        "schemaType": "WebPage",
        "priority": "0.7",
        "changefreq": "monthly",
        "seoTitle": "Report Fraud & Security Vigilance Desk | QuickPress",
        "metaDescription": "Report unauthorized UPI links, fake job offers, or impersonation attempts directly to QuickPress Security Vigilance Desk.",
        "focusKeywords": "Report Fraud QuickPress, QuickPress security vigilance, fake job alert",
        "headline": "QuickPress Security & Anti-Fraud Desk",
        "intro": "Report suspicious payment links, fake recruitment offers, or unauthorized impersonation directly to QUICKPRESS TECHNOLOGIES PRIVATE LIMITED.",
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


def slugify_career_job(job: Dict[str, Any]) -> str:
    raw = str(job.get("slug") or "").strip() or str(job.get("title") or "").strip()
    cleaned = re.sub(r"[^a-z0-9]+", "-", raw.lower()).strip("-")
    if cleaned:
        return cleaned
    fallback_id = str(job.get("id") or job.get("_id") or "role").strip()
    return re.sub(r"[^a-z0-9]+", "-", fallback_id.lower()).strip("-") or "role"


def _map_employment_type(raw_type: Optional[str]) -> str:
    norm = (raw_type or "").strip().lower()
    if "part" in norm:
        return "PART_TIME"
    if "contract" in norm or "freelance" in norm:
        return "CONTRACTOR"
    if "intern" in norm:
        return "INTERN"
    if "temp" in norm:
        return "TEMPORARY"
    return "FULL_TIME"


def _compute_valid_through(date_posted_yyyy_mm_dd: str, explicit_valid_through: Optional[str]) -> str:
    if explicit_valid_through and len(str(explicit_valid_through).strip()) >= 10:
        return iso_date_only(str(explicit_valid_through))
    try:
        dt = datetime.strptime(date_posted_yyyy_mm_dd, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    except ValueError:
        dt = datetime.now(timezone.utc)
    return (dt + timedelta(days=90)).strftime("%Y-%m-%d")


def build_job_posting_json_ld(job: Dict[str, Any], job_url: str) -> Dict[str, Any]:
    """Build a Google for Jobs compliant JobPosting schema.org payload."""
    title = str(job.get("title") or "QuickPress Role").strip()
    desc_text = str(job.get("desc") or "").strip() or f"{title} at QuickPress."
    responsibilities = [
        str(r).strip()
        for r in (job.get("responsibilities") or [])
        if str(r).strip()
    ]
    requirements = [
        str(r).strip()
        for r in (job.get("requirements") or [])
        if str(r).strip()
    ]
    skills = [
        str(s).strip()
        for s in (job.get("skills") or [])
        if str(s).strip()
    ]
    qualification = str(job.get("qualification") or "").strip()
    work_mode = str(job.get("workMode") or "").strip()
    salary_range = str(job.get("salaryRange") or "").strip()
    dept = str(job.get("department") or "Operations").strip()
    exp = str(job.get("experience") or "").strip()
    location_raw = str(job.get("location") or "Kasganj, Uttar Pradesh, India").strip()

    desc_parts = [f"<p>{html.escape(desc_text)}</p>"]
    if requirements:
        req_bullets = "".join(f"<li>{html.escape(item)}</li>" for item in requirements)
        desc_parts.append(f"<p><strong>Requirements &amp; Eligibility:</strong></p><ul>{req_bullets}</ul>")
    if responsibilities:
        bullets = "".join(f"<li>{html.escape(item)}</li>" for item in responsibilities)
        desc_parts.append(f"<p><strong>Key Responsibilities:</strong></p><ul>{bullets}</ul>")
    if skills:
        desc_parts.append(f"<p><strong>Skills:</strong> {html.escape(', '.join(skills))}</p>")
    if dept or exp or qualification or work_mode or salary_range:
        meta_line = " • ".join(
            p for p in [
                f"Department: {dept}" if dept else "",
                f"Work Mode: {work_mode}" if work_mode else "",
                f"Experience: {exp}" if exp else "",
                f"Qualification: {qualification}" if qualification else "",
                f"Compensation: {salary_range}" if salary_range else "",
            ]
            if p
        )
        desc_parts.append(f"<p>{html.escape(meta_line)}</p>")

    date_posted = iso_date_only(str(job.get("createdAt") or job.get("updatedAt") or ""))
    valid_through = _compute_valid_through(date_posted, job.get("applicationDeadline") or job.get("validThrough"))
    job_id = str(job.get("id") or job.get("_id") or slugify_career_job(job))

    payload: Dict[str, Any] = {
        "@context": "https://schema.org",
        "@type": "JobPosting",
        "title": title,
        "description": "".join(desc_parts),
        "identifier": {
            "@type": "PropertyValue",
            "name": "QuickPress",
            "value": job_id,
        },
        "datePosted": date_posted,
        "validThrough": valid_through,
        "employmentType": _map_employment_type(job.get("type")),
        "directApply": True,
        "url": job_url,
        **({"skills": ", ".join(skills)} if skills else {}),
        **({"qualifications": qualification} if qualification else {}),
        **({"totalJobOpenings": int(job["openingsCount"])} if job.get("openingsCount") else {}),
        "hiringOrganization": {
            "@type": "Organization",
            "name": "QuickPress",
            "legalName": "QUICKPRESS TECHNOLOGIES PRIVATE LIMITED",
            "sameAs": SITE_ORIGIN,
            "logo": f"{SITE_ORIGIN}/quickpress-logo.png",
        },
        "jobLocation": {
            "@type": "Place",
            "address": {
                "@type": "PostalAddress",
                "addressCountry": "IN",
                "addressLocality": location_raw,
            },
        },
    }
    if job.get("salaryMin") or job.get("salaryMax"):
        sal_val: Dict[str, Any] = {"@type": "QuantitativeValue", "unitText": "YEAR"}
        if job.get("salaryMin") and job.get("salaryMax"):
            sal_val["minValue"] = float(job["salaryMin"])
            sal_val["maxValue"] = float(job["salaryMax"])
        else:
            sal_val["value"] = float(job.get("salaryMin") or job.get("salaryMax"))
        payload["baseSalary"] = {"@type": "MonetaryAmount", "currency": "INR", "value": sal_val}
    if "remote" in location_raw.lower() or "remote" in work_mode.lower():
        payload["jobLocationType"] = "TELECOMMUTE"
        payload["applicantLocationRequirements"] = {
            "@type": "Country",
            "name": "India",
        }
    return payload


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

    active_jobs = await _get_active_careers()
    for job in active_jobs:
        j_slug = slugify_career_job(job)
        j_loc = f"{SITE_ORIGIN}/careers/{j_slug}"
        j_lastmod = iso_date_only(str(job.get("updatedAt") or job.get("createdAt") or today))
        xml_lines.extend([
            "  <url>",
            f"    <loc>{html.escape(j_loc)}</loc>",
            f"    <lastmod>{html.escape(j_lastmod)}</lastmod>",
            "    <changefreq>daily</changefreq>",
            "    <priority>0.85</priority>",
            "  </url>",
        ])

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
                j_slug = slugify_career_job(j)
                j_url = f"{SITE_ORIGIN}/careers/{j_slug}"
                j_title = html.escape(str(j.get("title") or "Open Role"))
                j_dept = html.escape(str(j.get("department") or "Operations"))
                j_loc = html.escape(str(j.get("location") or "India"))
                j_type = html.escape(str(j.get("type") or "Full-Time"))
                j_exp = html.escape(str(j.get("experience") or "1-3 Years"))
                j_desc = html.escape(str(j.get("desc") or ""))
                job_cards.append(
                    f'<article style="margin-bottom:20px;padding:16px;border:1px solid #e4e4e7;border-radius:12px;">'
                    f'<h3><a href="{html.escape(j_url)}">{j_title}</a></h3>'
                    f'<p><strong>Department:</strong> {j_dept} • <strong>Location:</strong> {j_loc} • <strong>Type:</strong> {j_type} • <strong>Experience:</strong> {j_exp}</p>'
                    f'<p>{j_desc}</p>'
                    f'<p><a href="{html.escape(j_url)}">View Full Role &amp; Apply &rarr;</a></p>'
                    f'</article>'
                )
                extra_schemas.append(build_job_posting_json_ld(j, j_url))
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
            "taxID": "09AABCQ3390H1ZA",
            "url": SITE_ORIGIN,
            "founder": [
                {"@type": "Person", "name": "Himanshu Pal", "jobTitle": "Founder & Chief Executive Officer"},
            ],
            "member": [
                {"@type": "Person", "name": "Dhani Ram", "jobTitle": "Legal Director"},
                {"@type": "Person", "name": "Saroj Kumari", "jobTitle": "Legal Director"},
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


async def render_career_job_seo_html(job_slug_or_id: str) -> tuple[int, str]:
    """Render Google for Jobs compliant SSR HTML for a single active QuickPress career opening."""
    target = (job_slug_or_id or "").strip().lower().strip("/")
    active_jobs = await _get_active_careers()
    matched: Optional[Dict[str, Any]] = None
    for j in active_jobs:
        candidates = {
            str(j.get("slug") or "").strip().lower(),
            str(j.get("id") or "").strip().lower(),
            str(j.get("_id") or "").strip().lower(),
            slugify_career_job(j).lower(),
        }
        if target in candidates:
            matched = j
            break

    if not matched:
        not_found = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Job Opening Closed or Not Found | QuickPress Careers</title>
  <meta name="robots" content="noindex, follow" />
</head>
<body style="font-family:system-ui,sans-serif;max-width:760px;margin:40px auto;padding:20px;">
  <h1>Role Not Found</h1>
  <p>This position may have been filled. Explore <a href="{SITE_ORIGIN}/careers">all open roles at QuickPress</a>.</p>
</body>
</html>"""
        return 404, not_found

    slug = slugify_career_job(matched)
    canonical = f"{SITE_ORIGIN}/careers/{slug}"
    title = str(matched.get("title") or "Open Role").strip()
    dept = str(matched.get("department") or "Operations").strip()
    location = str(matched.get("location") or "India").strip()
    emp_type = str(matched.get("type") or "Full-Time").strip()
    experience = str(matched.get("experience") or "Open").strip()
    desc = str(matched.get("desc") or "").strip() or f"Join QuickPress as {title} in {location}."
    responsibilities = [str(r).strip() for r in (matched.get("responsibilities") or []) if str(r).strip()]
    requirements = [str(r).strip() for r in (matched.get("requirements") or []) if str(r).strip()]
    benefits = [str(b).strip() for b in (matched.get("benefits") or []) if str(b).strip()]
    skills = [str(s).strip() for s in (matched.get("skills") or []) if str(s).strip()]
    qualification = str(matched.get("qualification") or "").strip()
    salary_range = str(matched.get("salaryRange") or "").strip()
    work_mode = str(matched.get("workMode") or "").strip()
    openings = matched.get("openingsCount")

    seo_title = f"{title} ({location}) — QuickPress Careers"
    meta_desc = f"Apply for {title} ({emp_type}, {dept}) at QuickPress in {location}. {desc}"[:160]
    keywords = ", ".join(p for p in [title, f"{dept} jobs QuickPress", f"QuickPress careers {location}", ", ".join(skills)] if p)

    job_ld = build_job_posting_json_ld(matched, canonical)
    breadcrumb_ld = {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Home", "item": f"{SITE_ORIGIN}/"},
            {"@type": "ListItem", "position": 2, "name": "Careers", "item": f"{SITE_ORIGIN}/careers"},
            {"@type": "ListItem", "position": 3, "name": title, "item": canonical},
        ],
    }

    req_html = ""
    if requirements:
        req_items = "".join(f"<li>{html.escape(r)}</li>" for r in requirements)
        req_html = f"<section><h2>Requirements &amp; Qualifications</h2><ul>{req_items}</ul></section>"

    resp_html = ""
    if responsibilities:
        items = "".join(f"<li>{html.escape(r)}</li>" for r in responsibilities)
        resp_html = f"<section><h2>Key Responsibilities</h2><ul>{items}</ul></section>"

    ben_html = ""
    if benefits:
        ben_items = "".join(f"<li>{html.escape(b)}</li>" for b in benefits)
        ben_html = f"<section><h2>Compensation &amp; Benefits</h2><ul>{ben_items}</ul></section>"

    extra_meta = "".join([
        f" • <strong>Work Mode:</strong> {html.escape(work_mode)}" if work_mode else "",
        f" • <strong>Qualification:</strong> {html.escape(qualification)}" if qualification else "",
        f" • <strong>Salary:</strong> {html.escape(salary_range)}" if salary_range else "",
        f" • <strong>Openings:</strong> {int(openings)}" if openings else "",
    ])

    other_jobs = [j for j in active_jobs if slugify_career_job(j) != slug][:5]
    other_html = "".join(
        f'<li><a href="{SITE_ORIGIN}/careers/{html.escape(slugify_career_job(oj))}">{html.escape(str(oj.get("title") or ""))} ({html.escape(str(oj.get("location") or ""))})</a></li>'
        for oj in other_jobs
    )

    job_html = f"""<!doctype html>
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
  <script type="application/ld+json">{safe_json_ld(job_ld)}</script>
  <script type="application/ld+json">{safe_json_ld(breadcrumb_ld)}</script>
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;max-width:820px;margin:0 auto;padding:32px 20px;line-height:1.7;color:#111827;">
  <nav style="font-size:14px;margin-bottom:20px;">
    <a href="{SITE_ORIGIN}/">Home</a> / <a href="{SITE_ORIGIN}/careers">Careers</a> / <span>{html.escape(title)}</span>
  </nav>
  <main>
    <p style="font-weight:700;color:#16a34a;text-transform:uppercase;font-size:12px;">{html.escape(dept)} • {html.escape(emp_type)}</p>
    <h1 style="font-size:32px;line-height:1.25;margin:8px 0 12px;">{html.escape(title)}</h1>
    <p style="font-size:14px;color:#52525b;"><strong>Location:</strong> {html.escape(location)} • <strong>Experience:</strong> {html.escape(experience)} • <strong>Posted:</strong> {html.escape(job_ld["datePosted"])}{extra_meta}</p>
    {f'<p style="font-size:13px;color:#16a34a;font-weight:600;">Skills: {html.escape(", ".join(skills))}</p>' if skills else ''}
    <section>
      <h2>Role Overview</h2>
      <p>{html.escape(desc)}</p>
    </section>
    {req_html}
    {resp_html}
    {ben_html}
    <p style="margin-top:24px;"><a href="{canonical}"><strong>Apply Online at QuickPress Careers &rarr;</strong></a></p>
  </main>
  {f'<section style="margin-top:40px;padding-top:20px;border-top:1px solid #e4e4e7;"><h2>More Open Roles at QuickPress</h2><ul>{other_html}</ul></section>' if other_html else ''}
</body>
</html>"""
    return 200, job_html


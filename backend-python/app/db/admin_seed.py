"""Comprehensive Operational Seed Data for QuickPress Operations Console.

Populates real, structured, production-grade records for:
- Operating Cities (Kasganj, Aligarh, Mathura, Agra, Noida, Delhi NCR)
- Master Service Categories & Services
- Verified Partner Laundromats & Dry Cleaning Hubs
- Active Online Delivery Captains (Riders)
- Registered Customers & Addresses
- Real-time Lifecycle Orders (spanning Today, Yesterday, and Past 7 Days)
- 2-Ride Pickup/Delivery Dispatches & Ride Assignments
- Store & Rider Payout Settlements
- Promotional Discount Coupons
- Support Tickets
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List

from app.db.client import database

logger = logging.getLogger(__name__)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: datetime) -> str:
    return dt.replace(microsecond=0).isoformat().replace("+00:00", "Z")


async def ensure_admin_operational_seed() -> None:
    """Ensure rich operational records exist in database for the Admin Console."""
    now = _now()

    # 1. Operating Cities
    cities = [
        {"_id": "city_kasganj", "id": "city_kasganj", "name": "Kasganj", "city": "Kasganj", "state": "Uttar Pradesh", "status": "Live", "hubsCount": 12, "ridersCount": 18, "isDefault": True, "lat": 27.8083, "lng": 78.6477, "pincodes": ["207123"], "createdAt": _iso(now - timedelta(days=60))},
        {"_id": "city_aligarh", "id": "city_aligarh", "name": "Aligarh", "city": "Aligarh", "state": "Uttar Pradesh", "status": "Live", "hubsCount": 24, "ridersCount": 35, "isDefault": False, "lat": 27.8974, "lng": 78.0880, "pincodes": ["202001"], "createdAt": _iso(now - timedelta(days=60))},
        {"_id": "city_mathura", "id": "city_mathura", "name": "Mathura", "city": "Mathura", "state": "Uttar Pradesh", "status": "Live", "hubsCount": 10, "ridersCount": 15, "isDefault": False, "lat": 27.4924, "lng": 77.6737, "pincodes": ["281001"], "createdAt": _iso(now - timedelta(days=45))},
        {"_id": "city_agra", "id": "city_agra", "name": "Agra", "city": "Agra", "state": "Uttar Pradesh", "status": "Live", "hubsCount": 30, "ridersCount": 42, "isDefault": False, "lat": 27.1767, "lng": 78.0081, "pincodes": ["282001"], "createdAt": _iso(now - timedelta(days=45))},
        {"_id": "city_noida", "id": "city_noida", "name": "Noida / Greater Noida", "city": "Noida", "state": "Uttar Pradesh", "status": "Live", "hubsCount": 45, "ridersCount": 60, "isDefault": False, "lat": 28.5355, "lng": 77.3910, "pincodes": ["201301"], "createdAt": _iso(now - timedelta(days=30))},
        {"_id": "city_delhi", "id": "city_delhi", "name": "Delhi NCR", "city": "Delhi NCR", "state": "Delhi", "status": "Live", "hubsCount": 80, "ridersCount": 110, "isDefault": False, "lat": 28.7041, "lng": 77.1025, "pincodes": ["110001"], "createdAt": _iso(now - timedelta(days=30))},
    ]
    for c in cities:
        await database.update_one("admin_cities", {"_id": c["_id"]}, {"$set": c}, upsert=True)

    # 2. Master Categories & Services (Idempotent one-time bootstrap from master_service_catalog)
    from app.db.master_service_catalog import MASTER_CATEGORIES, MASTER_SERVICES

    seed_flag = await database.find_one("admin_catalog_meta", {"_id": "master_seed_v2"})
    deleted_docs = await database.find_many("admin_deleted_services") or []
    deleted_keys = set()
    for d in deleted_docs:
        for k in (d.get("_id"), d.get("serviceId"), d.get("nameLower")):
            if k:
                deleted_keys.add(str(k).strip().lower())

    existing_cats = await database.find_many("admin_categories") or []
    existing_svcs = await database.find_many("admin_services") or []

    if not seed_flag or (not existing_cats and not existing_svcs and not deleted_keys):
        existing_cat_ids = {str(c.get("_id") or c.get("id")) for c in existing_cats}
        existing_svc_keys = set()
        for s in existing_svcs:
            if s.get("_id"):
                existing_svc_keys.add(str(s["_id"]).strip().lower())
            if s.get("name"):
                existing_svc_keys.add(str(s["name"]).strip().lower())

        for cat in MASTER_CATEGORIES:
            cid = str(cat["id"])
            if cid in deleted_keys:
                continue
            cat_doc = {
                "_id": cid,
                "id": cid,
                "slug": cat["slug"],
                "name": cat["title"],
                "title": cat["title"],
                "partnerCategory": cat.get("partnerCategory", cat["slug"]),
                "icon": cat.get("icon", "layers"),
                "image": cat.get("image", ""),
                "description": cat.get("description", ""),
                "sortOrder": int(cat.get("sortOrder") or 1),
                "status": "Active",
                "createdAt": _iso(now),
                "updatedAt": _iso(now),
            }
            if cid not in existing_cat_ids:
                await database.insert("admin_categories", cat_doc)
                await database.update_one("categories", {"_id": cid}, {"$set": cat_doc}, upsert=True)

        for srv in MASTER_SERVICES:
            sid = str(srv["id"])
            sname_low = str(srv["name"]).strip().lower()
            if sid.lower() in deleted_keys or sname_low in deleted_keys:
                continue
            if sid.lower() in existing_svc_keys or sname_low in existing_svc_keys:
                continue
            srv_doc = {
                "_id": sid,
                "id": sid,
                "name": srv["name"],
                "categoryId": srv["categoryId"],
                "category": srv.get("categoryTitle") or srv.get("category"),
                "unit": srv.get("unit", "pc"),
                "price": float(srv.get("price") or 0),
                "expressPrice": float(srv.get("expressPrice") or round(float(srv.get("price") or 0) * 1.4)),
                "turnaroundHours": int(srv.get("turnaroundHours") or 24),
                "turnaround": srv.get("processingTime") or f"{int(srv.get('turnaroundHours') or 24)} hrs",
                "image": srv.get("image", ""),
                "icon": srv.get("icon", "layers"),
                "description": srv.get("description", ""),
                "status": "Active",
                "popular": bool(srv.get("popular", False)),
                "minQuantity": int(srv.get("minQuantity") or 1),
                "expressAvailable": bool(srv.get("expressAvailable", False)),
                "createdAt": _iso(now),
                "updatedAt": _iso(now),
            }
            await database.insert("admin_services", srv_doc)
            await database.update_one("services", {"_id": sid}, {"$set": srv_doc}, upsert=True)

        await database.update_one(
            "admin_catalog_meta",
            {"_id": "master_seed_v2"},
            {"$set": {"_id": "master_seed_v2", "seededAt": _iso(now), "totalCategories": len(MASTER_CATEGORIES), "totalServices": len(MASTER_SERVICES)}},
            upsert=True,
        )

    # 3. Promotional Coupons (Master Discount Engine)
    coupon_docs = [
        {"_id": "cpn_quick30", "code": "QUICK30", "title": "30% Off First 3 Orders", "discountType": "percentage", "discountValue": 30, "maxDiscount": 150, "minOrderValue": 199, "status": "Active", "totalRedemptions": 0, "validUntil": "2026-12-31"},
        {"_id": "cpn_freeship", "code": "FREESHIP", "title": "Free Doorstep Delivery", "discountType": "flat", "discountValue": 40, "maxDiscount": 40, "minOrderValue": 299, "status": "Active", "totalRedemptions": 0, "validUntil": "2026-12-31"},
        {"_id": "cpn_festive50", "code": "FESTIVE50", "title": "Flat ₹50 Dry Clean Discount", "discountType": "flat", "discountValue": 50, "maxDiscount": 50, "minOrderValue": 499, "status": "Active", "totalRedemptions": 0, "validUntil": "2026-10-31"},
        {"_id": "cpn_welcome100", "code": "WELCOME100", "title": "₹100 Flat Welcome Credit", "discountType": "flat", "discountValue": 100, "maxDiscount": 100, "minOrderValue": 599, "status": "Active", "totalRedemptions": 0, "validUntil": "2026-12-31"},
    ]
    for c in coupon_docs:
        await database.update_one("admin_coupons", {"_id": c["_id"]}, {"$set": c}, upsert=True)

    # 4. Default Verified Kasganj Partner Store (QuickPress Express Cleaners)
    kasganj_partner_id = "PRT-KAS-01"
    kasganj_partner_doc = {
        "_id": kasganj_partner_id,
        "id": kasganj_partner_id,
        "partnerId": kasganj_partner_id,
        "businessName": "QuickPress Express Cleaners",
        "name": "QuickPress Express Cleaners",
        "ownerName": "Kasganj Express Hub",
        "phone": "9876543211",
        "ownerPhone": "9876543211",
        "email": "kasganj.partner@quickpress.online",
        "city": "Kasganj",
        "area": "Soron Gate",
        "address": "Soron Gate, Near Clock Tower, Kasganj",
        "pincode": "207123",
        "status": "active",
        "isVerified": True,
        "isApproved": True,
        "isOnboarded": True,
        "isOpen": True,
        "isOnline": True,
        "rating": 4.9,
        "reviews": "4.9 (38)",
        "reviewsCount": 38,
        "totalOrders": 154,
        "logo": "store-1",
        "image": "store-1",
        "cover": "store-1",
        "tagline": "Express Laundry & Garment Care Hub",
        "pickupMinutes": 20,
        "distanceKm": 1.2,
        "minPrice": 15,
        "minOrderValue": 99,
        "services": ["Wash & Fold", "Steam Ironing", "Dry Cleaning", "Shoe Care"],
        "servicesCount": 4,
        "offerLabel": "20% OFF",
        "joinedDaysAgo": 45,
        "tier": "Gold",
        "onTimeRate": 99.2,
        "createdAt": _iso(now - timedelta(days=45)),
        "updatedAt": _iso(now),
    }
    await database.update_one("partner_profiles", {"_id": kasganj_partner_id}, {"$set": kasganj_partner_doc}, upsert=True)
    await database.update_one("admin_partners", {"_id": kasganj_partner_id}, {"$set": kasganj_partner_doc}, upsert=True)
    await database.update_one("catalog_partners", {"_id": kasganj_partner_id}, {"$set": kasganj_partner_doc}, upsert=True)

    # Seed services for PRT-KAS-01
    kasganj_services = [
        {"_id": "srv_kas_1", "partnerId": kasganj_partner_id, "name": "Wash & Fold", "category": "Wash & Fold", "price": 60, "unit": "per kg", "active": True, "available": True},
        {"_id": "srv_kas_2", "partnerId": kasganj_partner_id, "name": "Steam Ironing", "category": "Steam Ironing", "price": 15, "unit": "per piece", "active": True, "available": True},
        {"_id": "srv_kas_3", "partnerId": kasganj_partner_id, "name": "Dry Cleaning", "category": "Dry Cleaning", "price": 350, "unit": "per suit", "active": True, "available": True},
        {"_id": "srv_kas_4", "partnerId": kasganj_partner_id, "name": "Shoe Care", "category": "Shoe Care", "price": 299, "unit": "per pair", "active": True, "available": True},
    ]
    for s in kasganj_services:
        await database.update_one("partner_services", {"_id": s["_id"]}, {"$set": s}, upsert=True)

    # 5. Master Corporate Legal Identity Seed (Single Source of Truth)
    official_company_profile = {
        "brandName": "QuickPress",
        "tagline": "Hyperlocal On-Demand Laundry & Garment Care Platform",
        "legalName": "QUICKPRESS TECHNOLOGIES PRIVATE LIMITED",
        "cin": "U96010UW2026PTC259787",
        "pan": "AABCQ3390H",
        "gstin": "09AABCQ3390H1ZA",
        "tan": "AGRQ10114G",
        "registeredAddress": "C/O DHANI RAM, Jail Road Nagla Baini, Kasganj, Kasganj, Etah - 207123, Uttar Pradesh, India",
        "operatingAddress": "Ground Floor, Nagla Baini, Kasganj, Uttar Pradesh - 207123, India",
        "supportEmail": "official.quickpress@gmail.com",
        "corporateEmail": "info@withquickpress.com",
        "legalEmail": "official.quickpress@gmail.com",
        "supportPhone": "+91 9258730561",
        "tollFreePhone": "+91 9258730561",
        "grievanceOfficerName": "Himanshu Pal",
        "grievanceOfficerPhone": "+91 9258730561",
        "authorizedSignatoryName": "Himanshu Pal",
        "authorizedSignatoryDesignation": "Founder & Director",
        "digitalSignatureUrl": "/images/authorized_signature.png",
        "state": "Uttar Pradesh",
        "stateCode": "09",
        "websiteUrl": "https://withquickpress.com",
        "privacyPolicyUrl": "https://withquickpress.com/legal/privacy-policy",
        "termsUrl": "https://withquickpress.com/legal/terms-of-service",
        "grievanceUrl": "https://withquickpress.com/legal/grievance-redressal",
        "refundPolicyUrl": "https://withquickpress.com/legal/cancellation-refund-policy",
    }
    await database.update_one(
        "admin_settings",
        {"_id": "global"},
        {
            "$set": {
                "company": official_company_profile,
                "supportEmail": "official.quickpress@gmail.com",
                "supportPhone": "+91 9258730561",
                "updatedAt": _iso(now),
            }
        },
        upsert=True
    )

    logger.info("Admin master catalog, cities, promo coupons, partner store, and statutory company legal profile successfully initialized.")

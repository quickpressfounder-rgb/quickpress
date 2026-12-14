"""Idempotent CLI script to populate QuickPress's 8 Master Categories & 35 Popular Price-Free Services.

Usage (from backend-python/ directory or inside quickpress-backend container):
    python scripts/seed_standard_catalog.py

Design rules:
- NEVER imported by FastAPI runtime (`app/db/master_service_catalog.py` stays empty).
- Zero Admin base prices (`price = 0`, `expressPrice = 0`, `partnerManaged = True`).
  Each Partner sets their own custom `₹` price, which Admin reviews & approves.
- Reuses existing category IDs by normalized name/slug so existing live partner stores
  remain linked cleanly without duplicate categories.
"""

from __future__ import annotations

import asyncio
import logging
import os
import sys
from typing import Any, Dict, List, Tuple

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

try:
    from dotenv import load_dotenv  # type: ignore

    load_dotenv()
except Exception:
    pass

from app.db.admin_repositories import _bust_catalog_caches, now_iso  # noqa: E402
from app.db.client import database  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("seed_standard_catalog")


CATEGORIES: List[Dict[str, Any]] = [
    {
        "name": "Wash & Fold",
        "slug": "wash-fold",
        "icon": "shirt",
        "image": "/images/services/wash-fold.jpg",
        "description": "Everyday laundry washed, dried, and neatly folded",
        "sortOrder": 1,
    },
    {
        "name": "Wash & Steam Iron",
        "slug": "wash-steam-iron",
        "icon": "sparkles",
        "image": "/images/services/wash-fold.jpg",
        "description": "Hygienic wash paired with crisp wrinkle-free steam press",
        "sortOrder": 2,
    },
    {
        "name": "Steam Iron",
        "slug": "steam-iron",
        "icon": "flame",
        "image": "/images/services/steam-iron.jpg",
        "description": "Precision steam press for office, casual, and festive wear",
        "sortOrder": 3,
    },
    {
        "name": "Dry Clean",
        "slug": "dry-clean",
        "icon": "wind",
        "image": "/images/services/dry-clean.jpg",
        "description": "Solvent & gentle care for formals, suits, and winter outerwear",
        "sortOrder": 4,
    },
    {
        "name": "Ethnic & Bridal Wear",
        "slug": "ethnic-bridal-wear",
        "icon": "crown",
        "image": "/images/services/premium.jpg",
        "description": "Specialist silk, zari, lehenga, and sherwani garment restoration",
        "sortOrder": 5,
    },
    {
        "name": "Shoe & Sneaker Care",
        "slug": "shoe-sneaker-care",
        "icon": "footprints",
        "image": "/images/services/shoes.jpg",
        "description": "Deep sole & upper cleaning for sneakers, leather, and suede",
        "sortOrder": 6,
    },
    {
        "name": "Bedding, Curtains & Home",
        "slug": "bedding-curtains-home",
        "icon": "bed-double",
        "image": "/images/services/blanket.jpg",
        "description": "Heavy wash & sanitization for blankets, curtains, and carpets",
        "sortOrder": 7,
    },
    {
        "name": "Bags & Leather Care",
        "slug": "bags-leather-care",
        "icon": "briefcase",
        "image": "/images/services/bag-leather.jpg",
        "description": "Conditioning and spot treatment for leather jackets and bags",
        "sortOrder": 8,
    },
]


# 35 standard price-free master services mapped by category name.
SERVICES: List[Dict[str, Any]] = [
    # 1. Wash & Fold (5)
    {"category": "Wash & Fold", "name": "Wash & Fold Load", "unit": "kg", "expressAvailable": True, "popular": True, "turnaroundHours": 24},
    {"category": "Wash & Fold", "name": "Casual Shirt", "unit": "pc", "expressAvailable": True, "popular": False, "turnaroundHours": 24},
    {"category": "Wash & Fold", "name": "T-Shirt", "unit": "pc", "expressAvailable": True, "popular": False, "turnaroundHours": 24},
    {"category": "Wash & Fold", "name": "Jeans / Cotton Trouser", "unit": "pc", "expressAvailable": True, "popular": False, "turnaroundHours": 24},
    {"category": "Wash & Fold", "name": "Bedsheet (Wash & Fold)", "unit": "pc", "expressAvailable": False, "popular": False, "turnaroundHours": 24},
    # 2. Wash & Steam Iron (4)
    {"category": "Wash & Steam Iron", "name": "Wash & Steam Iron Load", "unit": "kg", "expressAvailable": True, "popular": True, "turnaroundHours": 24},
    {"category": "Wash & Steam Iron", "name": "Formal Shirt", "unit": "pc", "expressAvailable": True, "popular": True, "turnaroundHours": 24},
    {"category": "Wash & Steam Iron", "name": "Trouser / Chino", "unit": "pc", "expressAvailable": True, "popular": False, "turnaroundHours": 24},
    {"category": "Wash & Steam Iron", "name": "Kurta", "unit": "pc", "expressAvailable": True, "popular": False, "turnaroundHours": 24},
    # 3. Steam Iron (5)
    {"category": "Steam Iron", "name": "Shirt", "unit": "pc", "expressAvailable": True, "popular": True, "turnaroundHours": 12},
    {"category": "Steam Iron", "name": "T-Shirt", "unit": "pc", "expressAvailable": True, "popular": False, "turnaroundHours": 12},
    {"category": "Steam Iron", "name": "Trouser / Jeans", "unit": "pc", "expressAvailable": True, "popular": True, "turnaroundHours": 12},
    {"category": "Steam Iron", "name": "Kurta / Kameez", "unit": "pc", "expressAvailable": True, "popular": False, "turnaroundHours": 12},
    {"category": "Steam Iron", "name": "Saree Steam Press", "unit": "pc", "expressAvailable": True, "popular": False, "turnaroundHours": 12},
    # 4. Dry Clean (7)
    {"category": "Dry Clean", "name": "Shirt", "unit": "pc", "expressAvailable": True, "popular": True, "turnaroundHours": 48},
    {"category": "Dry Clean", "name": "Trouser", "unit": "pc", "expressAvailable": True, "popular": False, "turnaroundHours": 48},
    {"category": "Dry Clean", "name": "Blazer / Coat", "unit": "pc", "expressAvailable": True, "popular": True, "turnaroundHours": 48},
    {"category": "Dry Clean", "name": "2-Piece Suit", "unit": "suit", "expressAvailable": False, "popular": True, "turnaroundHours": 48},
    {"category": "Dry Clean", "name": "3-Piece Suit", "unit": "suit", "expressAvailable": False, "popular": False, "turnaroundHours": 48},
    {"category": "Dry Clean", "name": "Winter Jacket / Overcoat", "unit": "pc", "expressAvailable": False, "popular": False, "turnaroundHours": 48},
    {"category": "Dry Clean", "name": "Sweater / Cardigan", "unit": "pc", "expressAvailable": False, "popular": False, "turnaroundHours": 48},
    # 5. Ethnic & Bridal Wear (4)
    {"category": "Ethnic & Bridal Wear", "name": "Silk / Designer Saree", "unit": "pc", "expressAvailable": False, "popular": True, "turnaroundHours": 72},
    {"category": "Ethnic & Bridal Wear", "name": "Heavy Bridal Lehenga", "unit": "pc", "expressAvailable": False, "popular": False, "turnaroundHours": 72},
    {"category": "Ethnic & Bridal Wear", "name": "Sherwani / Indo-Western", "unit": "pc", "expressAvailable": False, "popular": False, "turnaroundHours": 72},
    {"category": "Ethnic & Bridal Wear", "name": "Salwar Suit / Anarkali", "unit": "pc", "expressAvailable": False, "popular": False, "turnaroundHours": 72},
    # 6. Shoe & Sneaker Care (3)
    {"category": "Shoe & Sneaker Care", "name": "Sneakers / Sports Shoes", "unit": "pair", "expressAvailable": True, "popular": True, "turnaroundHours": 48},
    {"category": "Shoe & Sneaker Care", "name": "Formal Leather Shoes", "unit": "pair", "expressAvailable": False, "popular": False, "turnaroundHours": 48},
    {"category": "Shoe & Sneaker Care", "name": "Suede / Luxury Footwear", "unit": "pair", "expressAvailable": False, "popular": False, "turnaroundHours": 48},
    # 7. Bedding, Curtains & Home (4)
    {"category": "Bedding, Curtains & Home", "name": "Single Blanket / Quilt", "unit": "pc", "expressAvailable": False, "popular": True, "turnaroundHours": 48},
    {"category": "Bedding, Curtains & Home", "name": "Double Blanket / Razai", "unit": "pc", "expressAvailable": False, "popular": True, "turnaroundHours": 48},
    {"category": "Bedding, Curtains & Home", "name": "Window / Door Curtain", "unit": "panel", "expressAvailable": False, "popular": False, "turnaroundHours": 48},
    {"category": "Bedding, Curtains & Home", "name": "Carpet / Rug Deep Clean", "unit": "sqft", "expressAvailable": False, "popular": False, "turnaroundHours": 72},
    # 8. Bags & Leather Care (3)
    {"category": "Bags & Leather Care", "name": "Leather Jacket", "unit": "pc", "expressAvailable": False, "popular": True, "turnaroundHours": 72},
    {"category": "Bags & Leather Care", "name": "Handbag / Tote", "unit": "pc", "expressAvailable": False, "popular": False, "turnaroundHours": 72},
    {"category": "Bags & Leather Care", "name": "Laptop / Travel Backpack", "unit": "pc", "expressAvailable": False, "popular": False, "turnaroundHours": 72},
]


def _slugify(value: str) -> str:
    return "-".join("".join(ch if ch.isalnum() else " " for ch in value.lower()).split())


async def seed_standard_catalog() -> Dict[str, Any]:
    await database.ensure_connected()
    ts = now_iso()

    existing_cats = await database.find_many("admin_categories") or []
    cats_by_key: Dict[str, Dict[str, Any]] = {}
    for c in existing_cats:
        for raw_key in (c.get("name"), c.get("title"), c.get("slug")):
            if raw_key:
                cats_by_key[str(raw_key).strip().lower()] = c

    cat_id_map: Dict[str, Dict[str, Any]] = {}
    cat_created = 0
    cat_updated = 0

    for spec in CATEGORIES:
        name = spec["name"]
        slug = spec["slug"]
        existing = cats_by_key.get(name.lower()) or cats_by_key.get(slug.lower())
        cid = str(existing.get("_id") or existing.get("id")) if existing else f"cat-{slug}"
        doc = {
            "_id": cid,
            "id": cid,
            "name": name,
            "title": name,
            "slug": slug,
            "partnerCategory": slug,
            "description": spec["description"],
            "icon": "layers" if spec["icon"] == "sparkles" else spec["icon"],
            "image": spec["image"],
            "status": "Active",
            "sortOrder": int(spec["sortOrder"]),
            "createdAt": (existing or {}).get("createdAt") or ts,
            "updatedAt": ts,
        }
        if existing:
            await database.update("admin_categories", {"_id": cid}, doc)
            cat_updated += 1
        else:
            await database.insert("admin_categories", doc)
            cat_created += 1
        await database.update_one("categories", {"_id": cid}, {"$set": doc}, upsert=True)
        cat_id_map[name] = doc

    existing_services = await database.find_many("admin_services") or []
    svc_by_pair: Dict[Tuple[str, str], Dict[str, Any]] = {}
    for s in existing_services:
        cat_k = str(s.get("categoryId") or s.get("category") or "").strip().lower()
        name_k = str(s.get("name") or "").strip().lower()
        if cat_k and name_k:
            svc_by_pair[(cat_k, name_k)] = s

    svc_created = 0
    svc_updated = 0

    for spec in SERVICES:
        cat_doc = cat_id_map[spec["category"]]
        cat_id = str(cat_doc["_id"])
        cat_name = str(cat_doc["name"])
        name = spec["name"]

        existing = (
            svc_by_pair.get((cat_id.lower(), name.lower()))
            or svc_by_pair.get((cat_name.lower(), name.lower()))
        )
        sid = (
            str(existing.get("_id") or existing.get("id"))
            if existing
            else f"srv-{_slugify(cat_name)}-{_slugify(name)}"
        )
        turnaround_hours = int(spec["turnaroundHours"])
        doc = {
            "_id": sid,
            "id": sid,
            "name": name,
            "categoryId": cat_id,
            "category": cat_name,
            "unit": spec["unit"],
            "price": 0.0,
            "expressPrice": 0.0,
            "partnerManaged": True,
            "image": cat_doc["image"],
            "icon": cat_doc["icon"],
            "description": f"Professional {cat_name} care for {name} with doorstep pickup & delivery.",
            "status": "Active",
            "popular": bool(spec["popular"]),
            "minQuantity": 1,
            "expressAvailable": bool(spec["expressAvailable"]),
            "turnaroundHours": turnaround_hours,
            "turnaround": f"{turnaround_hours} hrs",
            "createdAt": (existing or {}).get("createdAt") or ts,
            "updatedAt": ts,
        }
        await database.delete_many("admin_deleted_services", {"nameLower": name.lower()})
        if existing:
            await database.update("admin_services", {"_id": sid}, doc)
            svc_updated += 1
        else:
            await database.insert("admin_services", doc)
            svc_created += 1
        await database.update_one("services", {"_id": sid}, {"$set": doc}, upsert=True)

    await _bust_catalog_caches()
    summary = {
        "categories_total": len(CATEGORIES),
        "categories_created": cat_created,
        "categories_updated": cat_updated,
        "services_total": len(SERVICES),
        "services_created": svc_created,
        "services_updated": svc_updated,
    }
    logger.info("Catalog seed summary: %s", summary)
    return summary


async def _main() -> None:
    try:
        summary = await seed_standard_catalog()
        print("STANDARD_CATALOG_SEED_OK", summary)
    finally:
        try:
            if getattr(database, "_supabase", None) is not None:
                await database._supabase.disconnect()
        except Exception:
            pass


if __name__ == "__main__":
    asyncio.run(_main())


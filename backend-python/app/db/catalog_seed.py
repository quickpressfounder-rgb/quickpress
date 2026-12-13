"""Catalog seed documents for the Customer Home screen.

Loaded into MongoDB on first startup (idempotent). The same documents back the
in-memory store when Atlas is unavailable, so `/api/home` always answers.
"""

from __future__ import annotations

from typing import Any, Dict, List

from app.db.master_service_catalog import MASTER_CATEGORIES, MASTER_SERVICES

BANNERS: List[Dict[str, Any]] = [
    {
        "_id": "b1",
        "eyebrow": "Limited period",
        "title": "30% OFF",
        "subtitle": "On your first three laundry pickups",
        "cta": "Claim offer",
        "tone": "primary",
        "redirectUrl": "/offers",
        "priority": 1,
    },
    {
        "_id": "b2",
        "eyebrow": "Free pickup",
        "title": "Doorstep pickup",
        "subtitle": "Zero pickup charges on every order above ₹299",
        "cta": "Book now",
        "tone": "green",
        "redirectUrl": "/services",
        "priority": 2,
    },
    {
        "_id": "b3",
        "eyebrow": "Premium care",
        "title": "Hand finished",
        "subtitle": "Fabric-safe cleaning with a 3-step quality check",
        "cta": "Explore",
        "tone": "dark",
        "redirectUrl": "/services",
        "priority": 3,
    },
]

CATEGORIES: List[Dict[str, Any]] = MASTER_CATEGORIES

SERVICES: List[Dict[str, Any]] = MASTER_SERVICES

OFFERS: List[Dict[str, Any]] = [
    {"_id": "o1", "code": "CASH50", "title": "₹50 Cashback", "description": "On orders above ₹499 paid via wallet", "kind": "cashback", "discountLabel": "₹50 back", "expiresAt": None, "banner": None},
    {"_id": "o2", "code": "FEST25", "title": "25% Festive OFF", "description": "Flat 25% off on dry cleaning this week", "kind": "festival", "discountLabel": "25% OFF", "expiresAt": None, "banner": None},
    {"_id": "o3", "code": "REFER100", "title": "Refer & Earn ₹100", "description": "Both you and your friend get ₹100 credit", "kind": "referral", "discountLabel": "₹100", "expiresAt": None, "banner": None},
]

SEED: Dict[str, List[Dict[str, Any]]] = {
    "banners": BANNERS,
    "categories": CATEGORIES,
    "services": SERVICES,
    "offers": OFFERS,
}

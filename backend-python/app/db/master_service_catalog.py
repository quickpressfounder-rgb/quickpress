"""Single Authoritative Master Laundry & Garment-Care Service Catalog.

Organized category-wise across all 9 QuickPress service categories (`c1`..`c9`) so:
1. Public APIs (`/api/public/services`, `/api/public/services/categories`)
2. Partner Registration & Catalog APIs (`/api/partner/catalog`)
3. Catalog Seeding (`catalog_seed.py`) & Customer Filtering (`c1`..`c9`)
all stay 100% synchronized from one clean backend source of truth.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

MASTER_CATEGORIES: List[Dict[str, Any]] = [
    {
        "id": "c1",
        "_id": "c1",
        "slug": "wash",
        "partnerCategory": "wash",
        "title": "Wash & Fold",
        "description": "Everyday laundry, bulk bags & hygienic home linen",
        "icon": "washing-machine",
        "image": "/images/services/wash-fold.jpg",
        "sortOrder": 1,
    },
    {
        "id": "c2",
        "_id": "c2",
        "slug": "dry-clean",
        "partnerCategory": "dry-clean",
        "title": "Dry Cleaning",
        "description": "Eco-solvent care for formals, suits, jackets & woolens",
        "icon": "shirt",
        "image": "/images/services/dry-cleaning.jpg",
        "sortOrder": 2,
    },
    {
        "id": "c3",
        "_id": "c3",
        "slug": "iron",
        "partnerCategory": "iron",
        "title": "Steam Iron",
        "description": "Crisp wrinkle-free hanger & fold pressing",
        "icon": "flame",
        "image": "/images/services/steam-iron.jpg",
        "sortOrder": 3,
    },
    {
        "id": "c4",
        "_id": "c4",
        "slug": "premium",
        "partnerCategory": "premium",
        "title": "Premium & Bridal Care",
        "description": "Hand-finished silk sarees, lehengas, roll polish & stain spa",
        "icon": "crown",
        "image": "/images/services/premium-laundry.jpg",
        "sortOrder": 4,
    },
    {
        "id": "c5",
        "_id": "c5",
        "slug": "shoe-care",
        "partnerCategory": "shoe-care",
        "title": "Shoe Cleaning",
        "description": "Deep sonic scrub, deodorizing & sole restoration",
        "icon": "footprints",
        "image": "/images/services/shoe-cleaning.jpg",
        "sortOrder": 5,
    },
    {
        "id": "c6",
        "_id": "c6",
        "slug": "curtain-care",
        "partnerCategory": "home-care",
        "title": "Curtain Cleaning",
        "description": "Window, door & heavy drape dust-free steam wash",
        "icon": "blinds",
        "image": "/images/services/curtain-cleaning.jpg",
        "sortOrder": 6,
    },
    {
        "id": "c7",
        "_id": "c7",
        "slug": "blanket-care",
        "partnerCategory": "home-care",
        "title": "Blanket Cleaning",
        "description": "Mink blankets, quilts, rajai & duvets sanitized wash",
        "icon": "bed-double",
        "image": "/images/services/blanket-cleaning.jpg",
        "sortOrder": 7,
    },
    {
        "id": "c8",
        "_id": "c8",
        "slug": "carpet-care",
        "partnerCategory": "home-care",
        "title": "Carpet Cleaning",
        "description": "Rugs, runners & deep fibre shampoo extraction",
        "icon": "layout-grid",
        "image": "/images/services/carpet-cleaning.jpg",
        "sortOrder": 8,
    },
    {
        "id": "c9",
        "_id": "c9",
        "slug": "leather-care",
        "partnerCategory": "leather-care",
        "title": "Bag & Leather Cleaning",
        "description": "Leather jackets, handbags, backpacks & luggage spa",
        "icon": "briefcase",
        "image": "/images/services/bag-leather-cleaning.jpg",
        "sortOrder": 9,
    },
]

_CAT_BY_ID: Dict[str, Dict[str, Any]] = {c["id"]: c for c in MASTER_CATEGORIES}


def _svc(
    sid: str,
    name: str,
    cat_id: str,
    price: int,
    unit: str,
    hours: int,
    desc: str,
    *,
    popular: bool = False,
    badge: Optional[str] = None,
    discount: int = 0,
) -> Dict[str, Any]:
    cat = _CAT_BY_ID[cat_id]
    return {
        "_id": sid,
        "id": sid,
        "slug": sid,
        "name": name,
        "categoryId": cat_id,
        "category": cat["slug"],
        "categoryTitle": cat["title"],
        "partnerCategory": cat["partnerCategory"],
        "price": price,
        "unit": unit,
        "turnaroundHours": hours,
        "defaultHours": hours,
        "processingTime": f"{hours} hrs",
        "description": desc,
        "image": cat["image"],
        "icon": cat["icon"],
        "popular": popular,
        "badge": badge,
        "discountPercent": discount,
    }


MASTER_SERVICES: List[Dict[str, Any]] = [
    # 1. Wash & Fold (c1)
    _svc("s-wf-kg", "Wash & Fold (Per Kg)", "c1", 79, "kg", 24, "Daily wear clothes washed, tumble-dried & neatly folded.", popular=True, badge="Best Value", discount=20),
    _svc("s-wi-kg", "Wash & Steam Iron (Per Kg)", "c1", 99, "kg", 24, "Antibacterial wash with fabric softener & crisp steam ironing.", popular=True, badge="Top Rated", discount=20),
    _svc("s-wf-softener", "Fragrance & Softener Wash (Per Kg)", "c1", 109, "kg", 24, "RO water cycle with soothing conditioner & crisp folding."),
    _svc("s-wf-hygiene", "Antiseptic Hygiene & Baby Care Wash", "c1", 119, "kg", 24, "Dermatologically gentle hot sanitizing wash for delicate daily wear."),
    _svc("s-wf-bulk5", "Hostel / Family Bulk Load (5 Kg Pack)", "c1", 349, "bag", 36, "Fixed-rate 5 kg everyday laundry bundle with doorstep pickup.", popular=True, badge="Saver Pack"),
    _svc("s-wf-bedsheet", "Bed Sheet Wash & Fold", "c1", 59, "pc", 24, "Hygienic warm water sanitization and crisp hotel folding."),
    _svc("s-wf-pillow", "Pillow Covers & Cushion Slip Wash", "c1", 25, "pc", 24, "Gentle wash, stain pre-treatment and crisp pressing."),
    _svc("s-wf-towel", "Bath Towel & Linen Wash", "c1", 35, "pc", 24, "Deep disinfectant wash and extra fluff drying."),

    # 2. Dry Cleaning (c2)
    _svc("s-dc-shirt", "Shirt Dry Clean", "c2", 79, "pc", 36, "Eco-friendly hydrocarbon stain removal and crisp collar finish.", popular=True, badge="Best Seller", discount=15),
    _svc("s-dc-tshirt", "T-Shirt / Polo Dry Clean", "c2", 69, "pc", 36, "Color-safe solvent cleaning for designer tees and knitwear."),
    _svc("s-dc-trouser", "Trouser / Jeans Dry Clean", "c2", 79, "pc", 36, "Deep solvent cleaning, spot treatment and sharp creasing.", popular=True, badge="Popular", discount=15),
    _svc("s-dc-kurta-set", "Kurta Pyjama / Salwar Suit Dry Clean", "c2", 169, "set", 48, "Balanced solvent care for embroidered ethnic 2-piece sets."),
    _svc("s-dc-suit2", "2-Piece Suit Dry Clean", "c2", 249, "set", 48, "Blazer + Trouser tailored luxury solvent care and hanger cover.", popular=True, badge="Trending", discount=20),
    _svc("s-dc-suit3", "3-Piece Suit Dry Clean", "c2", 349, "set", 48, "Jacket + Waistcoat + Trouser complete executive dry clean.", discount=20),
    _svc("s-dc-blazer", "Blazer / Coat Dry Clean", "c2", 149, "pc", 48, "Solvent stain removal and shoulder structure preservation.", popular=True, discount=10),
    _svc("s-dc-overcoat", "Long Overcoat / Trench Coat Dry Clean", "c2", 229, "pc", 48, "Deep dust & grime extraction for winter overcoats."),
    _svc("s-dc-jacket", "Winter Jacket / Puffer Dry Clean", "c2", 199, "pc", 48, "Padded and down jacket deep soil cleaning without flat-matting.", discount=10),
    _svc("s-dc-woolen", "Woolen Sweater / Cardigan Dry Clean", "c2", 119, "pc", 36, "Anti-shrink pure wool treatment and gentle de-pilling."),
    _svc("s-dc-shawl", "Shawl / Pashmina / Stole Dry Clean", "c2", 149, "pc", 48, "Feather-light cold solvent care for fine woolens & wraps."),
    _svc("s-dc-sherwani", "Sherwani / Indo-Western Dry Clean", "c2", 399, "pc", 48, "Heavy festive & wedding wear solvent spa with embellishment guard.", badge="Premium"),
    _svc("s-dc-tie-scarf", "Necktie / Silk Scarf Dry Clean", "c2", 49, "pc", 36, "Spot treatment and zero-crease steaming for accessories."),

    # 3. Steam Iron (c3)
    _svc("s-iron-shirt", "Shirt Steam Iron", "c3", 15, "pc", 12, "Crisp wrinkle-free hanger finish for formal & casual shirts.", popular=True, badge="Popular"),
    _svc("s-iron-tshirt", "T-Shirt Steam Iron", "c3", 12, "pc", 12, "Temperature-controlled steam press preserving print & fabric.", popular=True, badge="Daily Essential"),
    _svc("s-iron-trouser", "Trouser / Jeans Steam Iron", "c3", 15, "pc", 12, "Sharp trouser creases and smooth denim steam press.", popular=True, badge="Popular"),
    _svc("s-iron-kurta", "Kurta / Pyjama Steam Iron", "c3", 25, "pc", 12, "Traditional ethnic wear gentle wrinkle-free steam pressing."),
    _svc("s-iron-suit-ladies", "Ladies Suit & Dupatta Steam Press", "c3", 45, "set", 12, "Complete top, bottom & dupatta coordinated steam pressing."),
    _svc("s-iron-dress", "Frock / Western Dress Steam Iron", "c3", 49, "pc", 12, "Vertical low-moisture steaming safe for georgette & chiffon."),
    _svc("s-iron-saree", "Saree Steam Press & Fold", "c3", 59, "pc", 12, "Delicate temperature steam finish with crisp box fold."),
    _svc("s-iron-blazer", "Blazer / Coat 3D Steam Iron", "c3", 69, "pc", 12, "Form-retaining 3D vertical steam pressing for coats."),
    _svc("s-iron-bedsheet", "Bedsheet Steam Iron", "c3", 29, "pc", 12, "Large flat linen steam press and crisp hotel fold."),
    _svc("s-iron-kg", "Steam Iron Only (Per Kg Bundle)", "c3", 49, "kg", 12, "Mixed everyday wear steam pressed & stacked by weight.", badge="Saver"),

    # 4. Premium & Bridal Care (c4)
    _svc("s-prem-saree", "Silk / Banarasi Saree Dry Clean & Roll Polish", "c4", 249, "pc", 48, "Delicate pure silk wash, stain care and traditional roll polish.", popular=True, badge="Heritage Care", discount=10),
    _svc("s-prem-charak", "Saree Charak / Stiffening Polish", "c4", 199, "pc", 48, "Cotton & organza saree starching, glazing and roll fold."),
    _svc("s-prem-lehenga", "Heavy Zari / Bridal Lehenga Spa", "c4", 499, "pc", 72, "Stone, sequin & zari protection with breathable bridal garment wrap.", badge="Luxury"),
    _svc("s-prem-gown", "Designer Gown / Anarkali Dry Clean", "c4", 299, "pc", 48, "Multi-layer delicate net & silk couture solvent extraction."),
    _svc("s-prem-stain", "Tough Stain & Ink / Oil Treatment", "c4", 99, "pc", 36, "Targeted enzymatic pre-spotting for stubborn grease, wine or ink."),

    # 5. Shoe Cleaning (c5)
    _svc("s-shoe-sneaker", "Sneakers & Sports Shoes Deep Clean", "c5", 249, "pair", 48, "Sonic foam scrub, midsole whitening & UV deodorizing.", popular=True, badge="Trending", discount=25),
    _svc("s-shoe-leather", "Leather Shoes Cleaning & Mirror Polish", "c5", 299, "pair", 48, "Deep conditioning cream, wax buffing and mirror toe shine."),
    _svc("s-shoe-suede", "Suede & Nubuck Shoe Restoration", "c5", 349, "pair", 48, "Dry brass-bristle nap revival & water-repellent shield."),
    _svc("s-shoe-loafers", "Formal Loafers & Moccasins Spa", "c5", 229, "pair", 48, "Gentle interior sanitization, lining refresh and exterior buff."),
    _svc("s-shoe-sandals", "Ethnic Jutti / Bridal Heels Cleaning", "c5", 279, "pair", 48, "Safe hand-detailing around beadwork and delicate soles."),
    _svc("s-shoe-canvas", "Canvas & Fabric Casual Shoes Wash", "c5", 179, "pair", 36, "Brightening foam wash with shape-hold air drying."),

    # 6. Curtain Cleaning (c6)
    _svc("s-curt-window", "Window Curtain Cleaning (Per Panel)", "c6", 149, "panel", 36, "Dust-free steam extraction & pleat-safe gentle wash."),
    _svc("s-curt-door", "Full-Length / Door Curtain Clean", "c6", 199, "panel", 36, "Anti-shrink wash and vertical crease pressing per panel.", popular=True, discount=10),
    _svc("s-curt-sheer", "Sheer / Lace Curtain Delicate Wash", "c6", 169, "panel", 36, "Zero-snag mesh bag cleaning for net and translucent drapes."),
    _svc("s-curt-blackout", "Heavy Velvet / Blackout Drape Dry Clean", "c6", 279, "panel", 48, "Solvent cleaning protecting thermal backing and blackout lining."),

    # 7. Blanket Cleaning (c7)
    _svc("s-blnk-single", "Single Blanket / Mink Blanket Wash", "c7", 249, "pc", 48, "Deep sanitized wash, fabric conditioner & fluff drying.", popular=True, badge="Winter Special"),
    _svc("s-blnk-double", "Double Blanket / Heavy Rajai Wash", "c7", 349, "pc", 48, "Heavy double winter quilt deep allergen extraction.", popular=True, badge="Essential"),
    _svc("s-blnk-duvet", "Comforter / Microfiber Duvet Clean", "c7", 299, "pc", 48, "Evenly distributed wash preventing fiber clumping."),
    _svc("s-blnk-quilt", "Pure Cotton Stuffed Quilt / Dohar Wash", "c7", 279, "pc", 48, "Odor-free deep cleaning with breathable storage wrap."),

    # 8. Carpet Cleaning (c8)
    _svc("s-carp-small", "Door Mat / Runner Rug Deep Wash", "c8", 199, "pc", 36, "Deep soil extraction and quick hygienic drying."),
    _svc("s-carp-medium", "Drawing Room Carpet Deep Shampoo", "c8", 449, "pc", 48, "Industrial fibre shampoo wash and dust-mite extraction.", popular=True),
    _svc("s-carp-large", "Large Designer / Persian Rug Spa", "c8", 699, "pc", 72, "Color-fast low-moisture hand wool & silk rug cleaning.", badge="Specialist"),

    # 9. Bag & Leather Cleaning (c9)
    _svc("s-bag-jacket", "Leather Jacket & Coat Conditioning Spa", "c9", 499, "pc", 72, "Deep cleansing, moisturizing oil polish & fungus prevention.", popular=True, badge="Special Care", discount=10),
    _svc("s-bag-handbag", "Luxury Handbag & Purse Spa", "c9", 399, "pc", 48, "Interior sanitization, strap conditioning & brass hardware polish.", badge="Popular"),
    _svc("s-bag-backpack", "School / Laptop Backpack Deep Clean", "c9", 199, "pc", 48, "Foam wash, padded strap sanitization and zipper lube."),
    _svc("s-bag-suitcase", "Travel Suitcase / Strolley Interior & Exterior Spa", "c9", 349, "pc", 48, "Wheel grime cleanup, shell buffing and interior deodorizing."),
    _svc("s-bag-wallet", "Leather Wallet / Belt Conditioning", "c9", 149, "pc", 36, "Gentle stain lift and natural beeswax balm finish."),
]

_SVC_LOOKUP: Dict[str, Dict[str, Any]] = {}
for _item in MASTER_SERVICES:
    _SVC_LOOKUP[_item["id"].lower()] = _item
    _SVC_LOOKUP[_item["name"].strip().lower()] = _item


def resolve_master_category(name_or_id: str) -> Optional[Dict[str, Any]]:
    key = str(name_or_id or "").strip().lower()
    if not key:
        return None
    for cat in MASTER_CATEGORIES:
        if (
            key == str(cat["id"]).lower()
            or key == str(cat["slug"]).lower()
            or key == str(cat["title"]).lower()
            or key == str(cat.get("partnerCategory", "")).lower()
        ):
            return cat
    return None


def resolve_master_service(name_or_id: str) -> Optional[Dict[str, Any]]:
    key = str(name_or_id or "").strip().lower()
    if not key:
        return None
    if key in _SVC_LOOKUP:
        return _SVC_LOOKUP[key]
    for item in MASTER_SERVICES:
        if key in item["name"].lower() or item["name"].lower() in key:
            return item
    return None


def get_grouped_master_catalog() -> Dict[str, Any]:
    """Return master catalog organized cleanly by all 9 categories."""
    grouped: List[Dict[str, Any]] = []
    for cat in MASTER_CATEGORIES:
        cat_services = [s for s in MASTER_SERVICES if s["categoryId"] == cat["id"]]
        grouped.append(
            {
                **cat,
                "count": len(cat_services),
                "services": cat_services,
            }
        )
    return {
        "categories": grouped,
        "services": MASTER_SERVICES,
        "totalCategories": len(MASTER_CATEGORIES),
        "totalServices": len(MASTER_SERVICES),
    }


"""Customer Home API — Sprint 2.1.

    GET /api/home         aggregate payload for the Home screen
    GET /api/banners      slider banners, ordered by priority
    GET /api/categories   active service categories
    GET /api/services     service cards (?categoryId=, ?popular=true)
    GET /api/partners     partner cards (?city=), nearest first
    GET /api/offers       active coupons
    GET /api/profile      signed-in customer profile

Only `/api/profile` and the profile block of `/api/home` require a bearer
token; the catalog reads stay public so the Home screen renders for guests.
"""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

logger = logging.getLogger(__name__)

from app.core.deps import current_user, optional_user
from app.core.http_cache import (
    CACHE_LONG_LIVED,
    CACHE_PRIVATE,
    CACHE_SHORT_LIVED,
    CACHE_STATIC_CATALOG,
    apply_cache_headers,
)
from app.core.security import decode_token
from app.db.catalog_repositories import catalog
from app.db.client import database
from app.db.repositories import users
from app.models.catalog import (
    BannerResponse,
    CategoryResponse,
    HomeResponse,
    LocationResponse,
    OfferResponse,
    OffersPageResponse,
    PartnerCardResponse,
    ProfileResponse,
    ServiceCardResponse,
)
from app.models.user import User

router = APIRouter(tags=["home"])
optional_bearer = HTTPBearer(auto_error=False)

GUEST_PROFILE = ProfileResponse(name="Guest", initials="G", unreadNotifications=0)
DEFAULT_LOCATION = LocationResponse(area="", city="", state="")


def _initials(name: str) -> str:
    parts = [part for part in name.split() if part]
    return "".join(part[0].upper() for part in parts[:2]) or "G"


def _profile(user: User) -> ProfileResponse:
    name = getattr(user, "display_name", None) or getattr(user, "name", None) or "Customer"
    return ProfileResponse(
        id=user.id,
        name=name,
        initials=_initials(name),
        avatarUrl=getattr(user, "photo_url", None),
        phone=getattr(user, "phone", None),
        unreadNotifications=0,
    )


async def optional_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(optional_bearer),
) -> Optional[User]:
    """Resolve the caller when a valid token is present, otherwise None."""
    if credentials is None or not credentials.credentials:
        return None
    try:
        payload = decode_token(credentials.credentials, expected_type="access")
        return await users.by_id(str(payload.get("sub")))
    except Exception:  # noqa: BLE001 — an invalid token is treated as a guest
        return None


@router.get("/banners", response_model=list[BannerResponse])
async def get_banners(response: Response) -> list[BannerResponse]:
    apply_cache_headers(response, CACHE_STATIC_CATALOG)
    return await catalog.banners()


@router.get("/categories", response_model=list[CategoryResponse])
async def get_categories(response: Response) -> list[CategoryResponse]:
    apply_cache_headers(response, CACHE_STATIC_CATALOG)
    return await catalog.categories()


@router.get("/services", response_model=list[ServiceCardResponse])
async def get_services(
    response: Response,
    categoryId: Optional[str] = Query(default=None),
    popular: bool = Query(default=False),
    city: Optional[str] = Query(default=None),
    area: Optional[str] = Query(default=None),
    lat: Optional[float] = Query(default=None),
    lng: Optional[float] = Query(default=None),
) -> list[ServiceCardResponse]:
    apply_cache_headers(response, CACHE_SHORT_LIVED)
    return await catalog.services(
        category_id=categoryId,
        popular_only=popular,
        city=city,
        area=area,
        lat=lat,
        lng=lng,
    )


@router.get("/services/popular", response_model=list[ServiceCardResponse])
async def get_popular_services(
    response: Response,
    city: Optional[str] = Query(default=None),
    area: Optional[str] = Query(default=None),
    lat: Optional[float] = Query(default=None),
    lng: Optional[float] = Query(default=None),
) -> list[ServiceCardResponse]:
    apply_cache_headers(response, CACHE_STATIC_CATALOG)
    return await catalog.services(
        popular_only=True,
        city=city,
        area=area,
        lat=lat,
        lng=lng,
    )


@router.get("/partners/nearby", response_model=list[PartnerCardResponse])
async def get_nearby_partners(
    response: Response,
    city: Optional[str] = Query(default=None),
    lat: Optional[float] = Query(default=None),
    lng: Optional[float] = Query(default=None),
    area: Optional[str] = Query(default=None),
    limit: int = Query(default=10),
) -> list[PartnerCardResponse]:
    apply_cache_headers(response, "public, max-age=5, stale-while-revalidate=15")
    return await catalog.partners(city=city, lat=lat, lng=lng, area=area, limit=limit)


@router.get("/offers/page", response_model=OffersPageResponse)
async def get_offers_page(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(optional_bearer),
) -> OffersPageResponse:
    user_id = None
    if credentials and credentials.credentials:
        try:
            token_data = decode_token(credentials.credentials, expected_type="access")
            if token_data:
                user_id = token_data.get("sub")
        except Exception:
            user_id = None
    return await catalog.offers_page(user_id=user_id)


@router.get("/offers", response_model=list[OfferResponse])
async def get_offers() -> list[OfferResponse]:
    return await catalog.offers()


@router.get("/coupons", response_model=list[OfferResponse])
async def get_coupons() -> list[OfferResponse]:
    return await catalog.offers()


@router.post("/offers/{code}/apply")
@router.post("/coupon/apply")
async def apply_coupon_endpoint(
    code: Optional[str] = None,
    body: Optional[dict] = None,
    user: Optional[User] = Depends(optional_user),
) -> dict:
    from app.services.coupon_service import validate_and_apply_coupon

    code_target = (code or (body.get("code") or body.get("couponCode") if body else "") or "").strip().upper()
    cart_total = float((body.get("cartTotal") or body.get("subtotal") or body.get("amount") or 0.0) if body else 0.0)
    customer_city = str((body.get("city") or "") if body else "").strip() or None
    customer_pincode = str((body.get("pincode") or "") if body else "").strip() or None
    eff_user_id = (user.id if user else "") or str((body.get("userId") or body.get("customerId") or "") if body else "")

    ok, discount_amt, msg, norm = await validate_and_apply_coupon(
        code_target,
        subtotal=cart_total,
        user_id=eff_user_id or None,
        city=customer_city,
        pincode=customer_pincode,
        allow_empty_cart_preview=True,
    )
    if not ok:
        return {"ok": False, "discount": 0, "message": msg}

    # Empty-cart click on /offers when coupon requires minimum order
    if cart_total <= 0 and norm and float(norm.get("minOrder") or 0) > 0:
        min_ord = int(round(float(norm.get("minOrder") or 0)))
        return {
            "ok": True,
            "code": code_target,
            "discount": 0,
            "savedForCheckout": True,
            "minOrder": min_ord,
            "discountType": norm.get("type", "percentage"),
            "type": norm.get("type", "percentage"),
            "couponId": str(norm.get("id") or ""),
            "description": norm.get("description") or norm.get("discountLabel") or "",
            "message": f"Coupon {code_target} saved! Add items worth ₹{min_ord} at checkout to unlock {norm.get('discountLabel')}.",
        }

    return {
        "ok": True,
        "code": code_target,
        "discount": round(discount_amt, 2),
        "discountType": norm.get("type", "percentage") if norm else "percentage",
        "type": norm.get("type", "percentage") if norm else "percentage",
        "couponId": str(norm.get("id") or "") if norm else "",
        "description": (norm.get("description") or norm.get("discountLabel") or "") if norm else "",
        "message": msg,
    }


@router.get("/app-meta")
async def get_app_meta(response: Response) -> dict:
    apply_cache_headers(response, CACHE_LONG_LIVED)
    return {
        "appVersion": "1.0.0",
        "memberSince": "Aug 2026",
        "supportPhone": "+91 80 4000 5000",
        "supportEmail": "info@withquickpress.com",
    }


@router.get("/location", response_model=LocationResponse)
async def get_location(response: Response) -> LocationResponse:
    apply_cache_headers(response, CACHE_LONG_LIVED)
    return DEFAULT_LOCATION


@router.get("/home", response_model=HomeResponse)
async def get_home(
    response: Response,
    city: Optional[str] = Query(default=None),
    area: Optional[str] = Query(default=None),
    lat: Optional[float] = Query(default=None),
    lng: Optional[float] = Query(default=None),
    user: Optional[User] = Depends(optional_user),
) -> HomeResponse:
    """Single round-trip payload behind the Customer Home screen."""
    # Parallel concurrent I/O: Execute all 5 catalog fetches at the same time
    banners, categories, services, partners, offers = await asyncio.gather(
        catalog.banners(),
        catalog.categories(),
        catalog.services(city=city, area=area, lat=lat, lng=lng),
        catalog.partners(city=city, area=area, lat=lat, lng=lng),
        catalog.offers(),
    )

    current_loc = LocationResponse(
        area=area or city or "",
        city=city or "",
        state="",
        latitude=lat,
        longitude=lng,
    ) if (city or area or lat or lng) else DEFAULT_LOCATION

    # Edge and browser cache policy: public cache for guests, private for logged-in users
    apply_cache_headers(response, CACHE_PRIVATE if user else CACHE_SHORT_LIVED)

    return HomeResponse(
        profile=_profile(user) if user else GUEST_PROFILE,
        location=current_loc,
        banners=banners,
        categories=categories,
        services=services,
        popularServices=[service for service in services if service.popular],
        recommendedServices=[service for service in services if not service.popular][:4],
        partners=partners,
        offers=offers,
        unreadNotifications=0,
    )


@router.get("/recommendations")
async def get_recommendations(
    response: Response,
    city: Optional[str] = Query(default=None),
) -> list[dict]:
    apply_cache_headers(response, CACHE_STATIC_CATALOG)
    live_services = await catalog.services(city=city)
    return [
        {
            "id": str(s.id),
            "title": s.name,
            "categoryId": s.categoryId,
            "categoryName": s.categoryName or "",
            "reason": (
                f"{s.categoryName} · {s.partnerCount} partner(s)"
                if s.categoryName
                else (f"{s.partnerCount} partner store(s)" if s.partnerCount else "Available near you")
            ),
            "price": int(s.finalPrice or s.basePrice or s.price or 0),
            "icon": s.icon or "layers",
        }
        for s in (live_services or [])[:4]
    ]


def format_real_order_status(raw: str) -> str:
    if not raw:
        return "Order Placed"
    r = str(raw).strip().lower().replace("-", "_").replace(" ", "_")
    mapping = {
        "placed": "Order Placed",
        "order_placed": "Order Placed",
        "pending": "Order Placed",
        "pending_partner_acceptance": "Awaiting Confirmation",
        "partner_accepted": "Store Accepted",
        "accepted": "Accepted",
        "pickup_rider_assigned": "Pickup Driver Assigned",
        "pickup_assigned": "Pickup Driver Assigned",
        "pickup_rider_accepted": "Driver On The Way",
        "driver_arrived": "Driver Arrived",
        "pickup_otp": "Pickup Verification",
        "picked_up": "Picked Up",
        "pickup_completed": "Picked Up",
        "in_store": "Received at Store",
        "processing": "Washing & Cleaning",
        "cleaning": "Washing & Cleaning",
        "washing": "Washing",
        "ironing": "Ironing & Pressing",
        "ready": "Ready for Delivery",
        "ready_for_delivery": "Ready for Delivery",
        "delivery_rider_assigned": "Delivery Driver Assigned",
        "delivery_assigned": "Delivery Driver Assigned",
        "delivery_rider_accepted": "Out for Delivery",
        "out_for_delivery": "Out for Delivery",
        "delivery_otp": "Delivery Verification",
        "delivered": "Delivered",
        "completed": "Delivered",
        "cancelled": "Cancelled",
        "canceled": "Cancelled",
        "failed": "Cancelled",
    }
    if r in mapping:
        return mapping[r]
    return raw.replace("_", " ").title()


_RECENT_ORDERS_CACHE: dict[str, tuple[float, list[dict]]] = {}
_RECENT_ORDERS_TTL = 15.0


@router.get("/orders/recent")
async def get_recent_orders(user: Optional[User] = Depends(optional_user)) -> list[dict]:
    if not user:
        return []

    cache_key = str(user.id)
    now = time.monotonic()
    cached = _RECENT_ORDERS_CACHE.get(cache_key)
    if cached and (now - cached[0]) < _RECENT_ORDERS_TTL:
        return cached[1]

    from app.db.client import database
    from app.db.order_repositories import COLLECTION
    try:
        # Fast query for recent 5 orders using indexed sort (avoids N+1 rider resolution latency)
        docs = await database.find_sorted(
            COLLECTION,
            {"userId": user.id},
            sort=[("createdAt", -1)],
            limit=5,
        )
        if not docs:
            _RECENT_ORDERS_CACHE[cache_key] = (now, [])
            return []

        result = []
        for o in docs:
            raw_status = str(o.get("status") or "").strip()
            status_str = format_real_order_status(raw_status)
            partner = o.get("partner")
            partner_name = partner.get("name") if isinstance(partner, dict) else "Laundry Order"
            order_id = str(o.get("id") or o.get("_id") or "")
            totals = o.get("totals") or {}
            grand_total = totals.get("grandTotal") or o.get("total") or o.get("grandTotal") or 0.0

            result.append({
                "id": order_id,
                "reference": o.get("code") or (order_id[:8] if order_id else "QP-ORDER"),
                "title": partner_name or "Laundry Order",
                "items": f"{len(o.get('items', []))} items",
                "placed": str(o.get("createdAt") or "Recently")[:10],
                "status": status_str,
                "rawStatus": raw_status,
                "total": float(grand_total),
            })
        _RECENT_ORDERS_CACHE[cache_key] = (now, result)
        return result
    except Exception as e:
        logger.debug("Failed to fast-fetch recent orders: %s", e)
        return []


@router.get("/locations")
async def get_locations(creds: Optional[HTTPAuthorizationCredentials] = Depends(optional_bearer)) -> dict:
    from app.db.client import database
    saved_places = []
    if creds and creds.credentials:
        try:
            payload = decode_token(creds.credentials, expected_type="access")
            user_id = payload.get("sub")
            if user_id:
                user_addresses = await database.find_many("customer_addresses", {"userId": user_id})
                for addr in user_addresses:
                    saved_places.append({
                        "id": str(addr.get("_id")),
                        "area": addr.get("area") or addr.get("street") or "Home",
                        "city": addr.get("city") or "Kasganj",
                        "state": addr.get("state") or "Uttar Pradesh",
                        "label": addr.get("label") or "Saved Address",
                        "type": addr.get("type") or "home",
                    })
        except Exception:
            pass

    admin_cities = await database.find_many("admin_cities")
    approved_live_cities = [
        c for c in admin_cities
        if str(c.get("status") or "").strip().lower() in ("live", "active", "approved")
    ]

    popular_places = [
        {
            "id": str(c.get("_id") or c.get("id")),
            "area": c.get("city") or "Kasganj",
            "city": c.get("city") or "Kasganj",
            "state": c.get("state") or "Uttar Pradesh",
        }
        for c in approved_live_cities
    ]

    all_active_profiles = await catalog._approved_partner_profiles()
    nearby_places = []
    for p in all_active_profiles:
        c = (p.get("city") or "").strip()
        a = (p.get("area") or "").strip()
        if c or a:
            nearby_places.append({
                "id": str(p.get("_id")),
                "area": a.split(",")[0].strip() if a else c,
                "city": c,
                "state": "Uttar Pradesh",
            })

    return {
        "recent": saved_places[:2],
        "saved": saved_places,
        "nearby": nearby_places if nearby_places else popular_places,
        "popular": popular_places,
    }


@router.get("/locations/search")
async def search_locations(q: str = Query(default="")) -> list[dict]:
    from app.db.client import database
    query = q.lower().strip()
    admin_cities = await database.find_many("admin_cities")
    approved_live_cities = [
        c for c in admin_cities
        if str(c.get("status") or "").strip().lower() in ("live", "active", "approved")
    ]

    popular_places = [
        {
            "id": str(c.get("_id") or c.get("id")),
            "area": c.get("city") or "Kasganj",
            "city": c.get("city") or "Kasganj",
            "state": c.get("state") or "Uttar Pradesh",
        }
        for c in approved_live_cities
    ]

    if not query:
        return popular_places

    return [
        p for p in popular_places
        if query in p["area"].lower() or query in p["city"].lower() or query in p["state"].lower()
    ]

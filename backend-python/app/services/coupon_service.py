"""Authoritative Coupon & Promo Campaign Service.

Single source of truth for normalizing, validating, computing, and recording
Admin coupon documents across Customer offers, cart preview, checkout, and order creation.
"""

from __future__ import annotations

import logging
import re
import uuid
from datetime import date, datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.core.redis_cache import hybrid_cache
from app.db.client import database

logger = logging.getLogger(__name__)


def _parse_date(val: Any) -> Optional[date]:
    if not val:
        return None
    if isinstance(val, datetime):
        return val.date()
    if isinstance(val, date):
        return val
    raw = str(val).strip()
    if not raw:
        return None
    for fmt in ("%Y-%m-%d", "%d %b %Y", "%d-%m-%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(raw[:10] if fmt == "%Y-%m-%d" else raw, fmt).date()
        except ValueError:
            continue
    try:
        return datetime.fromisoformat(raw.replace("Z", "+00:00")).date()
    except Exception:
        return None


def _to_float(val: Any, default: float = 0.0) -> float:
    if val is None or val == "":
        return default
    if isinstance(val, (int, float)):
        return float(val)
    raw = str(val).strip()
    m = re.search(r"-?\d+(?:\.\d+)?", raw)
    return float(m.group(0)) if m else default


def normalize_coupon_doc(doc: Dict[str, Any]) -> Dict[str, Any]:
    """Normalize both Admin v2 (`type`/`discountPct`/`flatDiscount`) and legacy (`discountType`/`discountValue`) docs."""
    raw_type = str(doc.get("type") or doc.get("discountType") or "").strip().lower()
    raw_value_str = str(doc.get("value") or doc.get("discount") or doc.get("discountLabel") or "").strip()

    if raw_type in ("free_delivery", "free-delivery", "freedelivery", "delivery") or "FREE" in raw_value_str.upper() and "DELIV" in raw_value_str.upper():
        c_type = "free_delivery"
    elif raw_type in ("flat", "fixed", "amount", "inr"):
        c_type = "flat"
    elif raw_type in ("percentage", "percent", "pct"):
        c_type = "percentage"
    elif "%" in raw_value_str:
        c_type = "percentage"
    elif doc.get("discountPct") and float(doc.get("discountPct") or 0) > 0:
        c_type = "percentage"
    else:
        c_type = "flat" if (doc.get("flatDiscount") or doc.get("discountValue") or "₹" in raw_value_str) else "percentage"

    discount_val = _to_float(doc.get("discountValue"), 0.0)
    discount_pct = _to_float(doc.get("discountPct") or doc.get("discountPercent"), 0.0)
    flat_discount = _to_float(doc.get("flatDiscount"), 0.0)
    max_discount = _to_float(doc.get("maxDiscount") or doc.get("max_discount"), 0.0)
    raw_disc_num = _to_float(raw_value_str, 0.0)

    if c_type == "percentage":
        pct = discount_pct or discount_val or raw_disc_num
        flat = flat_discount
        cap = max_discount
        label = f"{int(pct) if pct == int(pct) else pct}% OFF" if pct > 0 else (raw_value_str or "SPECIAL OFFER")
        preview_amount = int(round(cap if cap > 0 else max(pct, 50)))
    elif c_type == "flat":
        flat = flat_discount or discount_val or raw_disc_num or max_discount
        pct = 0.0
        cap = flat
        label = f"₹{int(flat) if flat == int(flat) else flat} OFF" if flat > 0 else (raw_value_str or "SPECIAL OFFER")
        preview_amount = int(round(flat))
    else:
        pct = 0.0
        flat = 0.0
        cap = max_discount or discount_val or 40.0
        label = "FREE DELIVERY"
        preview_amount = int(round(cap))

    min_order = _to_float(doc.get("minOrder") or doc.get("minOrderValue") or doc.get("min_order_value"), 0.0)
    start_date_str = str(doc.get("startDate") or "").strip()[:10]
    valid_till_raw = str(doc.get("validTill") or doc.get("expiry") or doc.get("expiresAt") or "2026-12-31").strip()
    valid_till_date = _parse_date(valid_till_raw)
    valid_till_iso = valid_till_date.isoformat() if valid_till_date else (valid_till_raw[:10] if len(valid_till_raw) >= 10 else "2026-12-31")
    expiry_display = valid_till_date.strftime("%d %b %Y") if valid_till_date else valid_till_raw

    return {
        **doc,
        "id": str(doc.get("_id") or doc.get("id") or ""),
        "code": str(doc.get("code") or "").strip().upper(),
        "type": c_type,
        "discountType": c_type,
        "value": doc.get("value") or label,
        "discount": doc.get("discount") or label,
        "discountLabel": label,
        "discountPct": pct,
        "flatDiscount": flat,
        "discountValue": pct if c_type == "percentage" else (flat if c_type == "flat" else cap),
        "maxDiscount": cap if cap > 0 else None,
        "previewAmount": preview_amount,
        "minOrder": min_order,
        "startDate": start_date_str,
        "validTill": valid_till_iso,
        "expiry": expiry_display,
        "perUserLimit": int(doc.get("perUserLimit") or 1),
        "limit": int(doc.get("limit") or 0),
        "used": int(doc.get("used") or 0),
        "cities": [str(c).strip() for c in (doc.get("cities") or []) if str(c).strip()],
        "pincodes": [str(p).strip() for p in (doc.get("pincodes") or []) if str(p).strip()],
        "audience": str(doc.get("audience") or "All Users").strip(),
        "status": str(doc.get("status") or "Active").strip(),
        "firstOrderOnly": bool(doc.get("firstOrderOnly") or doc.get("forFirstOrder") or str(doc.get("audience") or "").lower() == "new customers"),
    }


def is_coupon_currently_eligible(norm: Dict[str, Any], *, today: Optional[date] = None) -> Tuple[bool, Optional[str]]:
    today = today or datetime.now(timezone.utc).date()
    code = norm.get("code") or "PROMO"
    status_val = str(norm.get("status") or "Active").lower()
    if status_val not in ("active", "live", "valid", "enabled"):
        return False, f"Coupon '{code}' is currently {norm.get('status') or 'inactive'}."

    start_d = _parse_date(norm.get("startDate"))
    if start_d and today < start_d:
        return False, f"Coupon '{code}' starts on {start_d.strftime('%d %b %Y')}."

    valid_d = _parse_date(norm.get("validTill") or norm.get("expiry"))
    if valid_d and today > valid_d:
        return False, f"Coupon '{code}' expired on {valid_d.strftime('%d %b %Y')}."

    limit_val = int(norm.get("limit") or 0)
    used_val = int(norm.get("used") or 0)
    if limit_val > 0 and used_val >= limit_val:
        return False, f"Coupon '{code}' has reached its maximum redemption limit."

    return True, None


async def invalidate_coupon_caches() -> None:
    try:
        await hybrid_cache.delete("catalog:offers")
        await hybrid_cache.delete_pattern("home:*")
        await hybrid_cache.delete_pattern("admin:coupons*")
    except Exception:
        pass


async def find_coupon_by_code(clean_code: str) -> Optional[Dict[str, Any]]:
    for col in ("admin_coupons", "coupons", "cart_coupons"):
        doc = await database.find_one(col, {"code": {"$regex": f"^{re.escape(clean_code)}$", "$options": "i"}})
        if doc:
            return doc

    # Referral Welcome offer driven strictly by Admin Referral Settings (when enabled)
    if clean_code == "WELCOME50":
        ref_cfg = await database.find_one("admin_settings", {"_id": "referrals"})
        if ref_cfg and ref_cfg.get("enabled", True):
            return {
                "_id": "coupon-referral-welcome",
                "code": "WELCOME50",
                "type": "percentage",
                "discountPct": float(ref_cfg.get("refereeDiscountPercent") or ref_cfg.get("refereeDiscount") or 20),
                "maxDiscount": float(ref_cfg.get("refereeMaxDiscount") or 100),
                "minOrder": float(ref_cfg.get("refereeMinOrderValue") or ref_cfg.get("minRefereeOrder") or 199),
                "audience": "New Customers",
                "firstOrderOnly": True,
                "perUserLimit": 1,
                "limit": 0,
                "status": "Active",
                "description": "First Order Referral Welcome Offer",
            }
    return None


async def validate_and_apply_coupon(
    coupon_code: Optional[str],
    *,
    subtotal: float,
    user_id: Optional[str] = None,
    city: Optional[str] = None,
    pincode: Optional[str] = None,
    delivery_fee: float = 40.0,
    max_promo_cap: Optional[float] = None,
    allow_empty_cart_preview: bool = False,
) -> Tuple[bool, float, str, Optional[Dict[str, Any]]]:
    """Validate coupon eligibility against DB rules and compute exact INR discount."""
    if not coupon_code or not str(coupon_code).strip():
        return False, 0.0, "Please enter a valid coupon code.", None

    clean_code = str(coupon_code).strip().upper()
    raw_doc = await find_coupon_by_code(clean_code)
    if not raw_doc:
        return False, 0.0, f"Coupon code '{clean_code}' is invalid or no longer available.", None

    norm = normalize_coupon_doc(raw_doc)
    ok_window, err_window = is_coupon_currently_eligible(norm)
    if not ok_window:
        return False, 0.0, err_window or f"Coupon '{clean_code}' is unavailable.", norm

    min_order = float(norm.get("minOrder") or 0.0)
    if subtotal > 0:
        if min_order > 0 and subtotal < min_order:
            return (
                False,
                0.0,
                f"Minimum order of ₹{int(round(min_order))} required for '{clean_code}' (current basket: ₹{int(round(subtotal))}).",
                norm,
            )
    elif not allow_empty_cart_preview or min_order > 0:
        if min_order > 0:
            return (
                False,
                0.0,
                f"Add items worth ₹{int(round(min_order))} to your cart to apply '{clean_code}'.",
                norm,
            )

    # City targeting
    req_city = str(city or "").strip().lower()
    coupon_cities = [c.lower() for c in (norm.get("cities") or []) if c.strip()]
    if coupon_cities and req_city and req_city not in coupon_cities:
        display_cities = ", ".join(norm.get("cities") or [])
        return False, 0.0, f"Coupon '{clean_code}' is valid only in {display_cities}.", norm

    # Pincode targeting
    req_pin = str(pincode or "").strip()
    coupon_pins = [p for p in (norm.get("pincodes") or []) if p.strip()]
    if coupon_pins and req_pin and req_pin not in coupon_pins:
        return False, 0.0, f"Coupon '{clean_code}' is not valid for PIN {req_pin}.", norm

    # Audience / First-order / VIP checks
    audience_low = str(norm.get("audience") or "All Users").lower()
    if user_id:
        prior_orders = await database.count(
            "customer_orders",
            {
                "$or": [{"userId": user_id}, {"customerId": user_id}],
                "status": {"$nin": ["cancelled", "declined"]},
            },
        )
        if (norm.get("firstOrderOnly") or "new" in audience_low) and prior_orders > 0:
            return False, 0.0, f"Promo code '{clean_code}' is valid only on your first order.", norm
        if "returning" in audience_low and prior_orders == 0:
            return False, 0.0, f"Promo code '{clean_code}' is exclusively for returning customers.", norm
        if "vip" in audience_low:
            from app.db.membership_repositories import membership_repository
            perks = await membership_repository.get_user_membership_perks(user_id)
            if not perks.get("active"):
                return False, 0.0, f"Promo code '{clean_code}' is exclusive to active QuickPress+ members.", norm

        # Per-user redemption cap across both coupon_redemptions and non-cancelled customer_orders
        per_user_limit = max(1, int(norm.get("perUserLimit") or 1))
        red_count = await database.count(
            "coupon_redemptions",
            {
                "userId": user_id,
                "$or": [{"couponCode": clean_code}, {"couponId": norm["id"]}],
            },
        )
        order_use_count = await database.count(
            "customer_orders",
            {
                "$or": [{"userId": user_id}, {"customerId": user_id}],
                "couponCode": {"$regex": f"^{re.escape(clean_code)}$", "$options": "i"},
                "status": {"$nin": ["cancelled", "declined"]},
            },
        )
        effective_user_uses = max(red_count, order_use_count)
        if effective_user_uses >= per_user_limit:
            return (
                False,
                0.0,
                f"You have already used '{clean_code}' the maximum {per_user_limit} time(s).",
                norm,
            )

    c_type = str(norm.get("type") or "percentage").lower()
    pct = float(norm.get("discountPct") or 0.0)
    flat = float(norm.get("flatDiscount") or 0.0)
    max_disc = float(norm.get("maxDiscount") or 0.0)

    if c_type == "percentage":
        if subtotal > 0 and pct > 0:
            discount = round((subtotal * pct) / 100.0, 2)
            if max_disc > 0:
                discount = min(discount, max_disc)
            discount = min(discount, subtotal)
        else:
            discount = max_disc if max_disc > 0 else float(norm.get("previewAmount") or 50.0)
    elif c_type == "flat":
        discount = flat if flat > 0 else float(norm.get("previewAmount") or 50.0)
        if subtotal > 0:
            discount = min(discount, subtotal)
    elif c_type == "free_delivery":
        cap_del = max_disc if max_disc > 0 else float(delivery_fee or 40.0)
        discount = min(float(delivery_fee or cap_del), cap_del)
    else:
        discount = float(norm.get("previewAmount") or 50.0)
        if subtotal > 0:
            discount = min(discount, subtotal)

    if max_promo_cap is not None and float(max_promo_cap) > 0:
        discount = min(discount, float(max_promo_cap))

    discount = round(max(0.0, discount), 2)
    return True, discount, f"Coupon {clean_code} applied! You save ₹{int(round(discount))}.", norm


async def record_coupon_redemption(
    *,
    coupon_code: str,
    discount_amount: float,
    order_doc: Dict[str, Any],
) -> None:
    clean_code = str(coupon_code or "").strip().upper()
    if not clean_code or discount_amount <= 0:
        return

    coupon_doc = await find_coupon_by_code(clean_code)
    coupon_id = str(coupon_doc.get("_id") or coupon_doc.get("id") or f"c-{clean_code.lower()}") if coupon_doc else f"c-{clean_code.lower()}"
    order_id = str(order_doc.get("_id") or order_doc.get("id") or "")
    addr = order_doc.get("address") or {}
    totals = order_doc.get("totals") or {}
    fin = order_doc.get("financialSnapshot") or {}
    order_amount = float(totals.get("grandTotal") or fin.get("grandTotal") or 0.0)
    red_id = f"red-{uuid.uuid4().hex[:12]}"
    red_doc = {
        "_id": red_id,
        "id": red_id,
        "couponId": coupon_id,
        "couponCode": clean_code,
        "orderId": order_id,
        "orderCode": str(order_doc.get("code") or order_id),
        "userId": str(order_doc.get("userId") or ""),
        "userName": str(order_doc.get("customerName") or (order_doc.get("customer") or {}).get("name") or "Customer"),
        "userPhone": str(order_doc.get("customerPhone") or (order_doc.get("customer") or {}).get("phone") or ""),
        "city": str(addr.get("city") or ""),
        "pincode": str(addr.get("pincode") or ""),
        "orderAmount": round(order_amount, 2),
        "discountAmount": round(float(discount_amount), 2),
        "redeemedAt": str(order_doc.get("createdAt") or datetime.now(timezone.utc).isoformat()),
    }
    try:
        await database.insert_one("coupon_redemptions", red_doc)
    except Exception as exc:
        logger.warning("Failed to insert coupon_redemptions row for %s: %s", clean_code, exc)

    for col in ("admin_coupons", "coupons"):
        try:
            await database.collection(col).update_one(
                {"code": {"$regex": f"^{re.escape(clean_code)}$", "$options": "i"}},
                {
                    "$inc": {
                        "used": 1,
                        "totalDiscountGiven": round(float(discount_amount), 2),
                        "totalOrderRevenue": round(order_amount, 2),
                    }
                },
            )
        except Exception:
            pass
    await invalidate_coupon_caches()


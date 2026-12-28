"""Smart Cart repository — Sprint 2.3.

One MongoDB collection, `customer_carts`, holds one document per cart line:

    {_id, userId, itemId, serviceId, partnerId, name, description, image,
     unit, price, discountPercent, processingTime, qty}

Pricing (live price, discount, delivery charge, handling fee and estimated
total) is always recomputed server side from `cart_settings` so the cart screen,
the sticky bottom bar and checkout can never disagree.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from app.db.client import database
from app.db.service_repositories import services_repository, slugify
from app.models.cart import (
    CartChargesResponse,
    CartCouponResponse,
    CartItemPayload,
    CartLineResponse,
    CartPartnerGroupResponse,
    CartResponse,
    CartStoreResponse,
    CartSummaryResponse,
    CartTotalsResponse,
)

COLLECTION = "customer_carts"
SETTINGS_COLLECTION = "cart_settings"

DEFAULT_CHARGES: Dict[str, Any] = {
    "_id": "default",
    "pickup": 0,
    "delivery": 29,
    "handling": 15,
    "gstRate": 0.05,
    "discount": 50,
    "freeDeliveryAbove": 499,
}

DEFAULT_COUPONS: List[Dict[str, Any]] = [
    {
        "_id": "cp1",
        "code": "FIRST30",
        "title": "30% OFF up to ₹120",
        "description": "Valid on your first three QuickPress orders",
        "discount": 120,
        "best": False,
    },
    {
        "_id": "cp2",
        "code": "WELCOME50",
        "title": "Flat ₹50 OFF",
        "description": "Welcome bonus on laundry orders",
        "discount": 50,
        "best": False,
    },
    {
        "_id": "cp3",
        "code": "QUICK50",
        "title": "Flat ₹50 OFF",
        "description": "Instant savings on QuickPress service",
        "discount": 50,
        "best": False,
    },
    {
        "_id": "cp4",
        "code": "FIRSTFREE",
        "title": "Flat ₹75 OFF",
        "description": "Special introductory offer on first booking",
        "discount": 75,
        "best": True,
    },
    {
        "_id": "cp5",
        "code": "WASH50",
        "title": "Flat ₹50 OFF",
        "description": "On laundry orders above ₹399",
        "discount": 50,
        "best": False,
    },
    {
        "_id": "cp6",
        "code": "CASH50",
        "title": "₹50 Cashback",
        "description": "Paid back to your wallet after delivery",
        "discount": 50,
        "best": False,
    },
]

CART_SEED: Dict[str, List[Dict[str, Any]]] = {
    SETTINGS_COLLECTION: [DEFAULT_CHARGES],
    "cart_coupons": DEFAULT_COUPONS,
}


class CartRepository:
    # ------------------------------------------------------------------ config

    async def charges(
        self,
        user_id: Optional[str] = None,
        *,
        items_subtotal: Optional[int] = None,
        distance_km: float = 2.0,
        partner_id: Optional[str] = None,
        payment_mode: str = "upi",
        coupon_discount: int = 0,
        customer_city: Optional[str] = None,
        customer_area: Optional[str] = None,
    ) -> CartChargesResponse:
        # 1. Primary: Live Unified Financial Rules (Option A GST + Consolidated Platform Fee)
        delivery = 25
        handling = 0
        platform_fee_val = 15.0
        gst_rate = 0.0
        service_gst_rate = 0.18
        pickup = 0
        discount = 0
        free_thresh = 499.0
        dynamic_free_mov = 499
        distance_band = "0–5 km"
        rules: Dict[str, Any] = {}

        margin_protection_enabled = True
        target_platform_profit = 50.0
        area_ov = None

        try:
            from app.services.unified_finance_service import resolve_area_rule_override, unified_finance_service
            rules = await unified_finance_service.get_active_rules()
            d = rules.get("delivery", {})
            p = rules.get("pricing", {})
            f = rules.get("fees", {})
            g = rules.get("gst", {})

            area_ov = resolve_area_rule_override(rules, customer_city, customer_area)
            base_fee_val = float(area_ov.get("baseFee", d.get("baseFee", 30.0))) if area_ov else float(d.get("baseFee", 30.0))
            per_km_val = float(area_ov.get("perKmRate", d.get("perKmRate", 8.0))) if area_ov else float(d.get("perKmRate", 8.0))
            min_del_val = float(area_ov.get("minFee", d.get("minimumDeliveryFee", 25.0))) if area_ov else float(d.get("minimumDeliveryFee", 25.0))
            if area_ov is not None:
                base_dist_val = float(d.get("baseDistanceKm", 2.0))
                calc_del_fee = round(base_fee_val + max(0.0, distance_km - base_dist_val) * per_km_val, 2)
            else:
                slabs = d.get("slabs", [])
                matched_slab = (
                    next((s for s in slabs if s["minKm"] <= distance_km < s["maxKm"]), None)
                    if isinstance(slabs, list)
                    else None
                )
                if matched_slab:
                    calc_del_fee = float(matched_slab["fee"])
                else:
                    base_dist_val = float(d.get("baseDistanceKm", 2.0))
                    calc_del_fee = round(base_fee_val + max(0.0, distance_km - base_dist_val) * per_km_val, 2)
            delivery = int(round(max(calc_del_fee, min_del_val)))

            def _rule_fee(key: str, default_v: float) -> float:
                enabled_key = f"{key}Enabled"
                if enabled_key in f:
                    ev = f.get(enabled_key)
                    if isinstance(ev, bool) and not ev:
                        return 0.0
                    if str(ev).strip().lower() in ("false", "0", "off", "no"):
                        return 0.0
                if key in p:
                    return float(p[key])
                if key in f:
                    return float(f[key])
                return float(default_v)

            handling = int(round(_rule_fee("handlingFee", 0.0)))
            platform_fee_val = _rule_fee("platformFee", 15.0)
            gst_enabled = bool(g.get("enabled", True))
            gst_rate = float(g.get("laundryGstRate", 0.0)) if gst_enabled else 0.0
            service_gst_rate = float(g.get("platformGstRate", 0.18)) if gst_enabled else 0.0
            delivery_gst_rate = float(g.get("deliveryGstRate", service_gst_rate)) if gst_enabled else 0.0
            free_thresh = float(
                area_ov.get("freeDeliveryThreshold")
                if (area_ov and area_ov.get("freeDeliveryThreshold") is not None)
                else d.get("freeDeliveryThreshold", 499.0)
            )
            margin_protection_enabled = bool(d.get("marginProtectionEnabled", True))
            target_platform_profit = float(
                area_ov.get("targetPlatformProfit")
                if (area_ov and area_ov.get("targetPlatformProfit") is not None)
                else d.get("targetPlatformProfit", 50.0)
            )
            dynamic_free_mov = int(round(free_thresh))
        except Exception:
            delivery_gst_rate = 0.18
            # Fallback to admin_settings / cart_settings
            admin_doc = await database.collection("admin_settings").find_one({"_id": "platform"})
            document = await database.collection(SETTINGS_COLLECTION).find_one({"_id": "default"})
            document = document or DEFAULT_CHARGES
            if admin_doc:
                delivery = int(admin_doc.get("deliveryFee") or admin_doc.get("default_delivery_fee") or document.get("delivery", 25))
                handling = int(admin_doc.get("handlingFee") or admin_doc.get("default_handling_fee") or document.get("handling", 0))
                gst_pct = float(admin_doc.get("gstPercent") or admin_doc.get("tax_percentage") or 0)
                gst_rate = gst_pct / 100.0 if gst_pct > 1 else gst_pct
                pickup = int(admin_doc.get("pickupFee") or document.get("pickup", 0))
                discount = int(admin_doc.get("defaultDiscount") or document.get("discount", 0))
            else:
                delivery = int(document.get("delivery") or 25)
                handling = int(document.get("handling") or 0)
                gst_rate = float(document.get("gstRate") or 0.0)
                pickup = int(document.get("pickup") or 0)
                discount = int(document.get("discount") or 0)

        resolved_subtotal = items_subtotal
        resolved_partner_id = partner_id
        cart_lines = []
        if user_id:
            try:
                cart_lines = await self.lines(user_id)
                if resolved_subtotal is None:
                    resolved_subtotal = sum(it.price * it.qty for it in cart_lines)
                if not resolved_partner_id and cart_lines:
                    resolved_partner_id = next((it.partnerId for it in cart_lines if it.partnerId), None)
            except Exception:
                if resolved_subtotal is None:
                    resolved_subtotal = 0

        p_doc: Optional[Dict[str, Any]] = None
        if resolved_partner_id:
            try:
                p_doc = (
                    await database.find_one("partner_profiles", {"_id": resolved_partner_id})
                    or await database.find_one("partner_profiles", {"partnerId": resolved_partner_id})
                    or await database.find_one("partners", {"_id": resolved_partner_id})
                )
            except Exception:
                p_doc = None
        from app.services.marketplace_tax_service import (
            is_dry_clean_or_express_order,
            is_scheduled_steam_iron_wave,
            resolve_delivery_subsidy_owner,
            resolve_partner_effective_mov,
            resolve_partner_tax_profile,
        )
        partner_tax_reg = "unregistered"
        if isinstance(p_doc, dict):
            p_tax_prof = resolve_partner_tax_profile(p_doc)
            gst_rate = float(p_tax_prof["itemGstRate"])
            partner_tax_reg = str(p_tax_prof["gstRegistrationType"])
        global_mov_val = float(
            area_ov.get("minimumOrderValue")
            if (area_ov and area_ov.get("minimumOrderValue") is not None)
            else ((rules.get("pricing") or {}).get("minimumOrderValue", 0.0) if isinstance(rules, dict) else 0.0)
        )
        collab_cfg = rules.get("collab", {}) if isinstance(rules, dict) else {}
        partner_mov_val = resolve_partner_effective_mov(
            p_doc,
            global_mov=global_mov_val,
            is_dry_clean=is_dry_clean_or_express_order(cart_lines, is_express=False),
            is_express=False,
            is_scheduled_steam_wave=is_scheduled_steam_iron_wave(cart_lines),
            collab_rules=collab_cfg,
        )
        effective_mov_val = max(global_mov_val, partner_mov_val)

        # Check active membership perks
        is_member = False
        perks: Dict[str, Any] = {}
        if user_id:
            try:
                from app.db.membership_repositories import membership_repository
                perks = await membership_repository.get_user_membership_perks(
                    user_id,
                    cart_subtotal=float(resolved_subtotal) if resolved_subtotal is not None else None,
                    distance_km=distance_km,
                    payment_mode=payment_mode,
                    partner_doc=p_doc,
                )
                is_member = bool(perks.get("active"))
                if is_member and perks.get("free_pickup"):
                    pickup = 0
                if is_member:
                    dynamic_free_mov = int(perks.get("free_delivery_min") or 249)
                    distance_band = str(perks.get("free_delivery_distance_band") or "0–5 km")
            except Exception:
                pass

        # Apply silent Margin Guard when cart has active items
        subtotal_val = int(resolved_subtotal or 0)
        if subtotal_val > 0:
            try:
                from app.services.margin_guard_service import margin_guard_service
                from app.services.commission_engine import commission_engine

                partner_monthly_orders = 0
                if resolved_partner_id:
                    partner_monthly_orders = await commission_engine.get_partner_monthly_order_count(resolved_partner_id)
                resolved_tier = await commission_engine.resolve_partner_commission_rate(
                    partner_id=resolved_partner_id,
                    partner_doc=p_doc,
                    rules=rules if isinstance(rules, dict) else None,
                    monthly_orders=partner_monthly_orders,
                    partner_rating=float(p_doc.get("rating")) if (isinstance(p_doc, dict) and p_doc.get("rating") is not None) else None,
                    customer_city=customer_city,
                    customer_area=customer_area,
                )
                partner_comm_override = float(resolved_tier["commissionRate"]) if resolved_tier.get("isCustomOverride") else None
                partner_rating = float(p_doc.get("rating")) if (isinstance(p_doc, dict) and p_doc.get("rating") is not None) else None
                base_comm_rate = float(resolved_tier["commissionRate"])
                comm_cfg = rules.get("commission", {}) if isinstance(rules, dict) else {}
                subsidy_owner = resolve_delivery_subsidy_owner(
                    p_doc,
                    commission_rate=base_comm_rate,
                    collab_rules=collab_cfg,
                )
                tier_rules = comm_cfg.get("tiers") if isinstance(comm_cfg.get("tiers"), dict) else None
                pg_rate = float(rules.get("settlement", {}).get("gatewayFeePercent", 2.0) or 2.0) / 100.0

                d_cfg = rules.get("delivery", {}) if isinstance(rules, dict) else {}
                rp_cfg = rules.get("riderPayout", {}) if isinstance(rules, dict) else {}
                g_cfg = rules.get("gst", {}) if isinstance(rules, dict) else {}
                gst_enabled_flag = bool(g_cfg.get("enabled", True))
                pricing_mode_str = str(g_cfg.get("pricingMode", "exclusive")).lower()
                member_disc_pct = int(perks.get("discount_percent") or 0) if is_member else 0
                disc_val = (
                    float(discount)
                    + float(coupon_discount or 0)
                    + (round(subtotal_val * (member_disc_pct / 100.0)) if member_disc_pct > 0 else 0)
                )
                taxable_laundry = max(0.0, float(subtotal_val) - disc_val)
                prelim_laundry_gst = (
                    round(taxable_laundry - (taxable_laundry / (1.0 + gst_rate)), 2)
                    if (gst_enabled_flag and pricing_mode_str == "inclusive" and gst_rate > 0)
                    else (round(taxable_laundry * gst_rate, 2) if (gst_enabled_flag and gst_rate > 0) else 0.0)
                )
                plus_mov_5km = float(d_cfg.get("plusFreeDeliveryMinOrder", 249.0))
                plus_base_max_km = float(d_cfg.get("plusFreeDeliveryBaseMaxKm", 5.0))
                plus_mov_8km = float(d_cfg.get("plusFreeDelivery8KmMinOrder", 399.0))
                plus_max_km_val = float(d_cfg.get("plusFreeDeliveryMaxKm", 8.0))
                plus_quota_val = int(perks.get("remaining_orders") or 0) if is_member else 0
                eff_plus_mov = plus_mov_8km if distance_km > plus_base_max_km else plus_mov_5km
                eligible_free = (
                    (is_member and plus_quota_val > 0 and subtotal_val >= eff_plus_mov and distance_km <= plus_max_km_val)
                    or (subtotal_val >= free_thresh)
                )
                mg_eval = margin_guard_service.evaluate_quote_margin(
                    items_subtotal=float(subtotal_val),
                    distance_km=distance_km,
                    base_delivery_fee=float(delivery),
                    base_platform_fee=platform_fee_val,
                    base_handling_fee=float(handling),
                    discount_amount=disc_val,
                    payment_mode=payment_mode,
                    pg_fee_rate=pg_rate,
                    partner_commission_rate=partner_comm_override,
                    partner_monthly_orders=partner_monthly_orders,
                    partner_rating=partner_rating,
                    base_commission_rate=base_comm_rate,
                    tier_rules=tier_rules,
                    commission_base_amount=taxable_laundry,
                    partner_doc=p_doc,
                    commission_gst_rate=float(g_cfg.get("commissionGstRate", 0.18)) if gst_enabled_flag else 0.0,
                    commission_gst_exclusive=bool(g_cfg.get("commissionGstExclusive", True)),
                    is_member=is_member,
                    eligible_for_free_delivery=eligible_free,
                    configured_free_delivery_min=free_thresh,
                    plus_free_delivery_min_order=plus_mov_5km,
                    plus_free_delivery_base_max_km=plus_base_max_km,
                    plus_free_delivery_8km_min_order=plus_mov_8km,
                    plus_free_delivery_max_km=plus_max_km_val,
                    plus_quota_remaining=plus_quota_val,
                    single_rider_mode=bool(rp_cfg.get("singleRiderMode", True)),
                    laundry_gst=prelim_laundry_gst,
                    service_gst_rate=service_gst_rate,
                    delivery_gst_rate=delivery_gst_rate,
                    delivery_subsidy_owner=subsidy_owner,
                    gst_enabled=gst_enabled_flag,
                    gst_inclusive=(pricing_mode_str == "inclusive"),
                    floor_inr=(target_platform_profit if margin_protection_enabled else 0.0),
                    margin_protection_enabled=margin_protection_enabled,
                )
                delivery = int(round(mg_eval["customerDeliveryFee"]))
                handling = int(round(mg_eval["handlingFee"] + mg_eval["platformFee"]))
                dynamic_free_mov = int(round(float(mg_eval.get("dynamicFreeDeliveryMinOrder") or eff_plus_mov)))
                distance_band = str(mg_eval.get("freeDeliveryDistanceBand") or distance_band)
            except Exception:
                if is_member and perks.get("free_delivery_min", 0) == 0:
                    delivery = 0
        elif is_member and perks.get("free_delivery_min", 0) == 0:
            delivery = 0

        return CartChargesResponse(
            pickup=pickup,
            delivery=delivery,
            handling=handling,
            gstRate=gst_rate,
            serviceGstRate=service_gst_rate,
            deliveryGstRate=delivery_gst_rate,
            discount=discount,
            freeDeliveryMinOrder=dynamic_free_mov,
            freeDeliveryDistanceBand=distance_band,
            minimumOrderValue=effective_mov_val,
            partnerMinimumOrderValue=partner_mov_val,
            partnerGstRegistrationType=partner_tax_reg,
            partnerType=str((p_doc or {}).get("partnerType") or "independent").lower(),
            tumbleDryerVerified=bool((p_doc or {}).get("tumbleDryerVerified", False)),
        )

    async def coupons(self, user_id: Optional[str] = None) -> List[CartCouponResponse]:
        coupons_list: List[CartCouponResponse] = []

        # Check for user-specific Referral Welcome Offer
        if user_id:
            try:
                from app.db.referral_repositories import referral_repository
                welcome_offer = await referral_repository.get_welcome_offer_for_user(user_id)
                if welcome_offer.isEligible:
                    coupons_list.append(
                        CartCouponResponse(
                            id="coupon-referral-welcome",
                            code="WELCOME50",
                            title=f"WELCOME50 — {int(welcome_offer.discountPercent)}% OFF",
                            description=f"First Order Referral Discount: {int(welcome_offer.discountPercent)}% OFF up to ₹{int(welcome_offer.maxDiscount)} (Min Order ₹{int(welcome_offer.minOrderValue)}).",
                            discount=int(welcome_offer.maxDiscount),
                            best=True,
                        )
                    )
            except Exception:
                pass

        from app.services.coupon_service import is_coupon_currently_eligible, normalize_coupon_doc

        admin_docs = await database.find_many("admin_coupons")
        if admin_docs:
            for raw in admin_docs:
                norm = normalize_coupon_doc(raw)
                eligible, _ = is_coupon_currently_eligible(norm)
                if not eligible:
                    continue
                coupons_list.append(
                    CartCouponResponse(
                        id=norm["id"],
                        code=norm["code"],
                        title=f"{norm['code']} — {norm['discountLabel']}",
                        description=norm.get("description") or f"Valid on orders above ₹{int(norm.get('minOrder') or 0)}",
                        discount=int(norm.get("previewAmount") or 50),
                        best=bool(raw.get("best") or raw.get("badge")),
                    )
                )
            return coupons_list

        docs = await database.find_many("cart_coupons")
        docs = docs or DEFAULT_COUPONS
        for d in docs:
            coupons_list.append(
                CartCouponResponse(
                    id=d["_id"],
                    code=d.get("code", ""),
                    title=d.get("title", ""),
                    description=d.get("description", ""),
                    discount=int(d.get("discount") or 0),
                    best=bool(d.get("best")),
                )
            )
        return coupons_list

    # ------------------------------------------------------------------- lines

    async def lines(self, user_id: str) -> List[CartLineResponse]:
        docs = await database.find_many(COLLECTION, {"userId": user_id})
        docs.sort(key=lambda d: d.get("createdAt") or 0)
        return [_line(d) for d in docs]

    async def add_item(self, user_id: str, payload: CartItemPayload) -> CartLineResponse:
        """POST /api/cart/items — add a line, enforcing server-side pricing from MongoDB."""
        item_id = payload.id or payload.itemId or payload.serviceId or ""
        item_id = slugify(item_id) or item_id
        if not item_id:
            raise ValueError("An item id is required")

        # Apply multi-partner safe line keying without wiping existing partner items
        target_partner_id = str(payload.partnerId or "").strip()
        catalog = await self._catalog_defaults(item_id, payload)
        resolved_partner_id = target_partner_id or str(catalog.get("partnerId") or "").strip()
        resolved_partner_name = str(payload.partnerName or "").strip()
        if not resolved_partner_name and resolved_partner_id:
            try:
                p_doc = (
                    await database.find_one("partner_profiles", {"_id": resolved_partner_id})
                    or await database.find_one("partner_profiles", {"partnerId": resolved_partner_id})
                )
                if p_doc:
                    resolved_partner_name = str(p_doc.get("businessName") or p_doc.get("name") or "").strip()
            except Exception:
                pass

        legacy_line_id = f"{user_id}:{item_id}"
        partner_line_id = f"{user_id}:{resolved_partner_id}:{item_id}" if resolved_partner_id else legacy_line_id

        existing = None
        line_id = legacy_line_id
        line_key = item_id

        if resolved_partner_id:
            partner_doc_match = await database.collection(COLLECTION).find_one({"_id": partner_line_id})
            if partner_doc_match is not None:
                existing = partner_doc_match
                line_id = partner_line_id
                line_key = str(partner_doc_match.get("lineKey") or f"{resolved_partner_id}__{item_id}")

        if existing is None:
            legacy_doc = await database.collection(COLLECTION).find_one({"_id": legacy_line_id})
            if legacy_doc is not None:
                existing_pid = str(legacy_doc.get("partnerId") or "").strip()
                if not resolved_partner_id or not existing_pid or existing_pid == resolved_partner_id:
                    existing = legacy_doc
                    line_id = legacy_line_id
                    line_key = str(legacy_doc.get("lineKey") or item_id)
                else:
                    # Different partner has the same catalog itemId — store independently without wiping
                    line_id = partner_line_id
                    line_key = f"{resolved_partner_id}__{item_id}"
            elif resolved_partner_id:
                existing = None
                line_id = legacy_line_id
                line_key = item_id

        if existing is not None:
            if getattr(payload, "replace", False):
                qty = max(1, int(payload.qty or 1))
            else:
                qty = max(1, int(existing.get("qty") or 0) + max(1, payload.qty))
            patch: Dict[str, Any] = {"qty": qty}
            if resolved_partner_name and not existing.get("partnerName"):
                patch["partnerName"] = resolved_partner_name
            await database.collection(COLLECTION).update_one({"_id": line_id}, {"$set": patch})
            return _line({**existing, **patch})

        # Server-side pricing is strictly derived from the database catalog (partner_services or services)
        if catalog.get("price") is not None:
            verified_price = int(catalog["price"])
        else:
            raw_price = int(payload.price or 0)
            if raw_price <= 0:
                raise ValueError("Item price must be greater than zero")
            verified_price = raw_price
        verified_unit = str(catalog.get("unit") or payload.unit or "kg")
        verified_name = str(catalog.get("name") or payload.name or "Laundry Service")
        verified_cat_name = str(payload.categoryName or catalog.get("categoryName") or "").strip()

        document = {
            "_id": line_id,
            "lineKey": line_key,
            "userId": user_id,
            "itemId": item_id,
            "serviceId": payload.serviceId or item_id,
            "partnerId": resolved_partner_id,
            "partnerName": resolved_partner_name,
            "categoryName": verified_cat_name,
            "name": verified_name,
            "description": payload.description or catalog.get("description", ""),
            "image": payload.image or catalog.get("image", ""),
            "unit": verified_unit,
            "price": verified_price,
            "discountPercent": int(catalog.get("discountPercent") or 0),
            "processingTime": payload.processingTime or catalog.get("processingTime", "24 hrs"),
            "qty": max(1, payload.qty),
            "createdAt": await _next_sequence(user_id),
        }
        await database.collection(COLLECTION).insert_one(document)
        return _line(document)

    async def update_qty(self, user_id: str, item_id: str, qty: int) -> Optional[CartLineResponse]:
        """PUT /api/cart/items/{id} — qty 0 removes the line."""
        clean_id = str(item_id or "").strip()
        document = None
        if clean_id.startswith(f"{user_id}:"):
            document = await database.collection(COLLECTION).find_one({"_id": clean_id})
        if document is None and "__" in clean_id:
            parts = clean_id.split("__", 1)
            document = await database.collection(COLLECTION).find_one({"_id": f"{user_id}:{parts[0]}:{parts[1]}"})
            if document is None:
                document = await database.collection(COLLECTION).find_one({"userId": user_id, "lineKey": clean_id})
        if document is None:
            document = await database.collection(COLLECTION).find_one({"_id": f"{user_id}:{clean_id}"})
        if document is None:
            document = await database.collection(COLLECTION).find_one({"userId": user_id, "lineKey": clean_id})
        if document is None:
            document = await database.collection(COLLECTION).find_one({"userId": user_id, "itemId": clean_id})
        line_id = str(document["_id"]) if document else f"{user_id}:{clean_id}"
        if document is None:
            if qty <= 0:
                return None
            # If not in backend DB yet, add it as a new cart line
            if "__" in clean_id:
                p_part, i_part = clean_id.split("__", 1)
                return await self.add_item(
                    user_id,
                    CartItemPayload(id=i_part, itemId=i_part, partnerId=p_part, qty=qty, replace=True),
                )
            clean_item_id = clean_id.split(":")[-1]
            return await self.add_item(
                user_id,
                CartItemPayload(id=clean_item_id, itemId=clean_item_id, qty=qty, replace=True),
            )
        if qty <= 0:
            await database.collection(COLLECTION).delete_many({"_id": line_id})
            return None
        await database.collection(COLLECTION).update_one({"_id": line_id}, {"$set": {"qty": qty}})
        return _line({**document, "qty": qty})

    async def remove_item(self, user_id: str, item_id: str) -> bool:
        """DELETE /api/cart/items/{id}."""
        clean_id = str(item_id or "").strip()
        if clean_id.startswith(f"{user_id}:"):
            removed = await database.collection(COLLECTION).delete_many({"_id": clean_id, "userId": user_id})
            if removed:
                return True
        if "__" in clean_id:
            parts = clean_id.split("__", 1)
            removed = await database.collection(COLLECTION).delete_many(
                {"_id": f"{user_id}:{parts[0]}:{parts[1]}", "userId": user_id}
            )
            if removed:
                return True
            removed = await database.collection(COLLECTION).delete_many({"userId": user_id, "lineKey": clean_id})
            if removed:
                return True
        removed = await database.collection(COLLECTION).delete_many({"_id": f"{user_id}:{clean_id}", "userId": user_id})
        if not removed:
            removed = await database.collection(COLLECTION).delete_many({"userId": user_id, "itemId": clean_id})
        return bool(removed)

    async def clear(self, user_id: str) -> None:
        await database.collection(COLLECTION).delete_many({"userId": user_id})

    # -------------------------------------------------------------- projections

    async def build_partner_groups_and_totals(
        self,
        user_id: str,
        items: List[CartLineResponse],
        *,
        coupon_discount: int = 0,
        payment_mode: str = "upi",
        selected_addr: Any = None,
        default_distance_km: float = 2.5,
        apply_member_discount: bool = False,
    ) -> tuple[List[CartPartnerGroupResponse], CartChargesResponse, CartTotalsResponse, Optional[Dict[str, Any]], int]:
        """Group cart lines by partner and compute exact combined charges & totals."""
        if not items:
            empty_charges = await self.charges(
                user_id, items_subtotal=0, distance_km=default_distance_km, payment_mode=payment_mode
            )
            return [], empty_charges, compute_totals([], empty_charges, 0), None, 0

        if selected_addr is None and user_id and not user_id.startswith("guest"):
            try:
                from app.db.address_repositories import address_repository
                addrs = await address_repository.list(user_id)
                selected_addr = next((a for a in addrs if a.isDefault), addrs[0] if addrs else None)
            except Exception:
                selected_addr = None

        grouped_order: List[str] = []
        grouped_map: Dict[str, List[CartLineResponse]] = {}
        for it in items:
            pid = str(it.partnerId or "").strip()
            if pid not in grouped_map:
                grouped_order.append(pid)
                grouped_map[pid] = []
            grouped_map[pid].append(it)

        base_weights = [sum(it.price * it.qty for it in grouped_map[pid]) for pid in grouped_order]
        alloc_coupons = allocate_proportional_ints(max(0, int(coupon_discount or 0)), base_weights)

        groups: List[CartPartnerGroupResponse] = []
        first_member_perks: Optional[Dict[str, Any]] = None
        total_member_discount = 0

        for idx, pid in enumerate(grouped_order):
            g_items = grouped_map[pid]
            g_subtotal = sum(it.price * it.qty for it in g_items)

            p_doc = None
            settings_doc = None
            if pid:
                try:
                    p_doc = (
                        await database.find_one("partner_profiles", {"_id": pid})
                        or await database.find_one("partner_profiles", {"partnerId": pid})
                        or await database.find_one("partners", {"_id": pid})
                        or await database.find_one("catalog_partners", {"_id": pid})
                    )
                    settings_doc = (
                        await database.find_one("partner_settings", {"_id": pid})
                        or await database.find_one("partner_settings", {"partnerId": pid})
                    )
                except Exception:
                    p_doc = None

            g_dist = compute_partner_distance_km(
                selected_addr, p_doc, fallback_km=default_distance_km
            ) if len(grouped_order) > 1 or selected_addr is not None else float(default_distance_km or 2.5)

            cust_city_val = str(
                getattr(selected_addr, "city", None)
                or (p_doc or {}).get("city")
                or ""
            ).strip() or None
            cust_area_val = str(
                getattr(selected_addr, "area", None)
                or getattr(selected_addr, "landmark", None)
                or (p_doc or {}).get("zone")
                or (p_doc or {}).get("area")
                or ""
            ).strip() or None

            g_charges = await self.charges(
                user_id,
                items_subtotal=g_subtotal,
                distance_km=g_dist,
                partner_id=pid or None,
                payment_mode=payment_mode,
                coupon_discount=alloc_coupons[idx],
                customer_city=cust_city_val,
                customer_area=cust_area_val,
            )

            g_member_discount = 0
            if apply_member_discount and user_id and not user_id.startswith("guest"):
                try:
                    from app.db.membership_repositories import membership_repository
                    perks = await membership_repository.get_user_membership_perks(
                        user_id,
                        cart_subtotal=float(g_subtotal),
                        distance_km=g_dist,
                        payment_mode=payment_mode,
                        partner_doc=p_doc,
                    )
                    if idx == 0:
                        first_member_perks = perks
                    if perks.get("active"):
                        if perks.get("free_pickup"):
                            g_charges = g_charges.model_copy(update={"pickup": 0})
                        disc_pct = int(perks.get("discount_percent") or 0)
                        if disc_pct > 0:
                            g_member_discount = round(g_subtotal * (disc_pct / 100.0))
                            total_member_discount += g_member_discount
                except Exception:
                    pass

            g_totals = compute_totals(g_items, g_charges, alloc_coupons[idx] + g_member_discount)
            p_name = (
                str((p_doc or {}).get("businessName") or (p_doc or {}).get("name") or "").strip()
                or next((it.partnerName for it in g_items if it.partnerName), "")
                or "QuickPress Partner"
            )
            p_city = f"{(p_doc or {}).get('address') or (p_doc or {}).get('area', '')}, {(p_doc or {}).get('city', '')}".strip(", ")
            p_image = str(
                (p_doc or {}).get("bannerUrl")
                or (p_doc or {}).get("cover")
                or (p_doc or {}).get("logoUrl")
                or (p_doc or {}).get("logo")
                or ""
            )
            is_online = is_partner_document_open(p_doc, settings_doc) if pid else True

            groups.append(
                CartPartnerGroupResponse(
                    partnerId=pid,
                    partnerName=p_name,
                    partnerCity=p_city,
                    partnerImage=p_image,
                    isOnline=is_online,
                    itemCount=sum(it.qty for it in g_items),
                    distanceKm=g_dist,
                    items=g_items,
                    charges=g_charges,
                    totals=g_totals,
                )
            )

        if len(groups) == 1:
            return groups, groups[0].charges, groups[0].totals, first_member_perks, total_member_discount

        combined_charges = CartChargesResponse(
            pickup=sum(g.charges.pickup for g in groups),
            delivery=sum(g.charges.delivery for g in groups),
            handling=sum(g.charges.handling for g in groups),
            gstRate=groups[0].charges.gstRate,
            serviceGstRate=groups[0].charges.serviceGstRate,
            discount=sum(g.charges.discount for g in groups),
            freeDeliveryMinOrder=max(g.charges.freeDeliveryMinOrder for g in groups),
            freeDeliveryDistanceBand=groups[0].charges.freeDeliveryDistanceBand,
        )
        combined_totals = CartTotalsResponse(
            count=sum(g.totals.count for g in groups),
            itemsTotal=sum(g.totals.itemsTotal for g in groups),
            discount=sum(g.totals.discount for g in groups),
            pickup=sum(g.totals.pickup for g in groups),
            delivery=sum(g.totals.delivery for g in groups),
            handling=sum(g.totals.handling for g in groups),
            gst=sum(g.totals.gst for g in groups),
            couponDiscount=sum(g.totals.couponDiscount for g in groups),
            grandTotal=sum(g.totals.grandTotal for g in groups),
        )
        return groups, combined_charges, combined_totals, first_member_perks, total_member_discount

    async def cart(self, user_id: str, coupon_discount: int = 0, *, payment_mode: str = "upi") -> CartResponse:
        """GET /api/cart — items + live totals."""
        items = await self.lines(user_id)
        groups, charges, totals, _, _ = await self.build_partner_groups_and_totals(
            user_id, items, coupon_discount=coupon_discount, payment_mode=payment_mode
        )
        return CartResponse(
            items=items,
            store=await self._store(items),
            charges=charges,
            totals=totals,
            partnerGroups=groups,
        )

    async def summary(self, user_id: str, coupon_discount: int = 0, *, payment_mode: str = "upi") -> CartSummaryResponse:
        """GET /api/cart/summary — store, items, coupons, charges and totals."""
        items = await self.lines(user_id)
        groups, charges, totals, _, _ = await self.build_partner_groups_and_totals(
            user_id, items, coupon_discount=coupon_discount, payment_mode=payment_mode
        )
        store = await self._store(items)
        return CartSummaryResponse(
            store=store or _fallback_store(),
            items=items,
            coupons=await self.coupons(user_id),
            charges=charges,
            totals=totals,
            partnerGroups=groups,
        )

    async def _store(self, items: List[CartLineResponse]) -> Optional[CartStoreResponse]:
        partner_id = next((item.partnerId for item in items if item.partnerId), None)
        document = None
        if partner_id:
            document = await database.find_one("partner_profiles", {"_id": partner_id})
        if document is None:
            approved = await database.find_many("partner_profiles")
            document = approved[0] if approved else None
        if document is None:
            return None
        reviews_count = int(document.get("totalOrders") or document.get("reviewsCount") or 0)
        pickup = 30
        image = document.get("bannerUrl") or document.get("cover") or document.get("logoUrl") or document.get("logo") or "store-1"
        return CartStoreResponse(
            id=str(document["_id"]),
            name=document.get("businessName") or document.get("name") or "QuickPress Partner",
            image=image,
            rating=float(document.get("rating") or 5.0),
            reviews=f"{reviews_count / 1000:.1f}k" if reviews_count >= 1000 else str(reviews_count),
            pickupEta=f"{pickup} min",
            deliveryEta="24 hrs",
        )

    async def _catalog_defaults(self, item_id: str, payload: CartItemPayload) -> Dict[str, Any]:
        """Fill missing price/name/image from partner_services or catalog."""
        # 1. Check partner_services directly with item_id, payload.id, payload.serviceId, etc.
        candidates = [c for c in (item_id, payload.id, payload.itemId, payload.serviceId) if c]
        svc = None
        for candidate_id in candidates:
            svc = await database.find_one("partner_services", {"_id": candidate_id})
            if not svc:
                svc = await database.find_one("partner_services", {"id": candidate_id})
            if not svc and payload.partnerId:
                svc = await database.find_one("partner_services", {"_id": candidate_id, "partnerId": payload.partnerId})
            if svc:
                break
        if not svc:
            svc = await database.find_one("partner_services", {"name": {"$regex": f"^{item_id}$", "$options": "i"}})
        if svc and not svc.get("pendingApproval", False) and svc.get("approvalStatus", "approved") == "approved" and bool(svc.get("enabled", svc.get("isActive", True))):
            turnaround = svc.get("turnaroundHours") or 24
            cat_name = str(svc.get("categoryName") or svc.get("category") or "").strip()
            cat_id = str(svc.get("categoryId") or "").strip()
            if cat_id:
                cat_doc = await database.find_one("admin_categories", {"_id": cat_id}) or await database.find_one("categories", {"_id": cat_id})
                if cat_doc and (cat_doc.get("title") or cat_doc.get("name")):
                    cat_name = str(cat_doc.get("title") or cat_doc.get("name"))
            return {
                "partnerId": svc.get("partnerId") or payload.partnerId or "",
                "categoryName": cat_name,
                "name": svc.get("name", "Laundry Service"),
                "description": svc.get("description", ""),
                "image": svc.get("image", ""),
                "unit": svc.get("unit", "kg"),
                "price": int(svc.get("price") or 0),
                "discountPercent": int(svc.get("discountPercent") or 0),
                "processingTime": f"{turnaround} hrs",
            }

        detail = await services_repository.resolve(item_id)
        if detail is None:
            return {}
        return {
            "partnerId": payload.partnerId or "",
            "name": detail.get("name", ""),
            "description": detail.get("description", ""),
            "image": detail.get("image", ""),
            "unit": detail.get("unit", ""),
            "price": int(detail.get("price") or 0),
            "discountPercent": int(detail.get("discountPercent") or 0),
            "processingTime": detail.get("processingTime", ""),
        }


def allocate_proportional_ints(total: int, weights: List[int]) -> List[int]:
    """Split integer `total` proportionally across `weights` with zero rounding loss."""
    n = len(weights)
    if n == 0:
        return []
    if n == 1:
        cap = max(0, int(weights[0]))
        return [min(max(0, int(total)), cap)]
    safe_weights = [max(0, int(w)) for w in weights]
    weight_sum = sum(safe_weights)
    if weight_sum <= 0 or total <= 0:
        return [0] * n
    capped_total = min(int(total), weight_sum)
    raw = [(capped_total * w) / weight_sum for w in safe_weights]
    alloc = [min(safe_weights[i], int(raw[i])) for i in range(n)]
    rem = capped_total - sum(alloc)
    order = sorted(range(n), key=lambda i: (raw[i] - alloc[i], safe_weights[i]), reverse=True)
    while rem > 0:
        progressed = False
        for i in order:
            if alloc[i] < safe_weights[i]:
                alloc[i] += 1
                rem -= 1
                progressed = True
                if rem == 0:
                    break
        if not progressed:
            break
    return alloc


def is_partner_document_open(
    document: Optional[Dict[str, Any]],
    settings_doc: Optional[Dict[str, Any]] = None,
) -> bool:
    """Return False when a partner store is explicitly offline, paused, or suspended."""
    if document is None and settings_doc is None:
        return True
    doc = document or {}
    prof_status = str(doc.get("status", "")).strip().lower()
    kyc_status = str(doc.get("kycStatus", "")).strip().lower()
    settings_open = True
    if isinstance(settings_doc, dict):
        settings_open = (
            settings_doc.get("isStoreOpen") is not False
            and settings_doc.get("acceptingNewOrders") is not False
        )
    return (
        doc.get("isOnline") is not False
        and doc.get("isStoreOpen") is not False
        and doc.get("isOpen") is not False
        and doc.get("open") is not False
        and doc.get("acceptingNewOrders") is not False
        and settings_open
        and prof_status
        not in (
            "suspended",
            "blocked",
            "rejected",
            "pending",
            "under_verification",
            "offline",
            "closed",
            "inactive",
        )
        and kyc_status not in ("rejected", "suspended")
    )


def compute_partner_distance_km(
    address_obj: Any,
    partner_doc: Optional[Dict[str, Any]],
    *,
    fallback_km: float = 2.5,
) -> float:
    """Compute bounded Customer <-> Partner geodesic distance in km."""
    calc_dist_km = float(fallback_km or 2.5)
    if not address_obj or not isinstance(partner_doc, dict):
        return calc_dist_km
    try:
        from app.core.maps import extract_valid_lat_lng, haversine_km

        c_coords = extract_valid_lat_lng(address_obj)
        p_coords = extract_valid_lat_lng(partner_doc)
        if c_coords and p_coords:
            dist = round(haversine_km(c_coords, p_coords), 1)
            if dist > 0:
                calc_dist_km = max(0.5, min(50.0, dist))
    except Exception:
        pass
    return calc_dist_km


def compute_totals(
    items: List[CartLineResponse],
    charges: CartChargesResponse,
    coupon_discount: int = 0,
) -> CartTotalsResponse:
    """Compute Option A customer totals: laundry GST (0%/18%) + platform/delivery service GST (18%)."""
    count = sum(item.qty for item in items)
    items_total = sum(item.price * item.qty for item in items)
    active = count > 0
    pickup = charges.pickup if active else 0
    delivery = charges.delivery if active else 0
    handling = charges.handling if active else 0
    discount = min(charges.discount, items_total) if active else 0
    coupon = min(max(coupon_discount, 0), max(0, items_total - discount)) if active else 0
    laundry_taxable = max(0, items_total - discount - coupon)
    services_taxable = max(0, pickup + delivery + handling)
    laundry_gst = round(laundry_taxable * float(charges.gstRate or 0.0))
    svc_gst_rate = float(getattr(charges, "serviceGstRate", 0.18) or 0.18)
    service_gst = round(services_taxable * svc_gst_rate)
    gst = laundry_gst + service_gst
    taxable = laundry_taxable + services_taxable
    return CartTotalsResponse(
        count=count,
        itemsTotal=items_total,
        discount=discount,
        pickup=pickup,
        delivery=delivery,
        handling=handling,
        gst=gst,
        couponDiscount=coupon,
        grandTotal=max(0, taxable + gst),
    )


def _line(document: Dict[str, Any]) -> CartLineResponse:
    price = int(document.get("price") or 0)
    discount = int(document.get("discountPercent") or 0)
    qty = int(document.get("qty") or 0)
    final = round(price * (100 - discount) / 100) if discount else price
    return CartLineResponse(
        id=str(document.get("lineKey") or document.get("itemId") or document["_id"]),
        itemId=str(document.get("itemId") or document["_id"]),
        serviceId=document.get("serviceId", ""),
        partnerId=document.get("partnerId", ""),
        partnerName=document.get("partnerName", ""),
        categoryName=document.get("categoryName", ""),
        name=document.get("name", ""),
        description=document.get("description", ""),
        image=document.get("image", ""),
        unit=document.get("unit", ""),
        price=final,
        basePrice=price,
        discountPercent=discount,
        processingTime=document.get("processingTime", ""),
        qty=qty,
        lineTotal=final * qty,
    )


def _fallback_store() -> CartStoreResponse:
    return CartStoreResponse(
        id="",
        name="QuickPress Partner",
        image="store-1",
        rating=4.8,
        reviews="0",
        pickupEta="30 min",
        deliveryEta="24 hrs",
    )


async def _next_sequence(user_id: str) -> int:
    existing = await database.find_many(COLLECTION, {"userId": user_id})
    return len(existing) + 1


cart_repository = CartRepository()

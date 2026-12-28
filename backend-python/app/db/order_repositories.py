"""Order repository — Sprint 2.4 (Checkout & Order Creation).

Collections
    customer_orders    one document per order (the canonical order contract)
    order_counters     {_id: "order", value} — sequential QuickPress order numbers

POST /api/orders validates the cart, computes pricing server side from
`cart_settings`, clears the cart and returns the created order together with the
pickup and delivery estimates the Order Success screen renders.
"""

from __future__ import annotations

import logging
import random
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger(__name__)

from app.db.cart_repositories import (
    allocate_proportional_ints,
    cart_repository,
    compute_partner_distance_km,
    compute_totals,
    is_partner_document_open,
)
from app.db.client import database
from app.models.cart import CartItemPayload, CartLineResponse
from app.models.order import (
    OrderAddress,
    OrderDelivery,
    OrderEvent,
    OrderLine,
    OrderOtp,
    OrderPartnerParty,
    OrderParty,
    OrderPayment,
    OrderPickup,
    OrderResponse,
    OrderTotals,
    PlaceOrderPayload,
)
from app.models.user import User
from app.services import order_lifecycle as lifecycle

COLLECTION = "customer_orders"
COUNTER_COLLECTION = "order_counters"

STATUS_LABEL = {
    "pending_partner_acceptance": "Order placed",
    "placed": "Order placed",
    "rider_accepted": "Rider accepted",
    "partner_accepted": "Accepted by store",
    "rider_assigned": "Rider assigned",
    "picked_up": "Picked up",
    "at_partner": "Reached store",
    "processing": "In cleaning",
    "completed": "Laundry completed",
    "out_for_delivery": "Out for delivery",
    "delivered": "Delivered",
    "cancelled": "Cancelled",
}

SLOT_LABEL = {
    "morning": "8 AM – 12 PM",
    "afternoon": "12 PM – 4 PM",
    "evening": "4 PM – 8 PM",
}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(value: datetime) -> str:
    return value.replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _otp() -> str:
    return f"{random.randint(1000, 9999)}"


def pickup_date_label(pickup: OrderPickup) -> str:
    """`today` / `tomorrow` / an ISO date become a human readable label."""
    raw = (pickup.date or "").strip()
    today = _now().date()
    if raw.lower() in ("", "today"):
        return f"Today, {today.strftime('%d %b')}"
    if raw.lower() == "tomorrow":
        return f"Tomorrow, {(today + timedelta(days=1)).strftime('%d %b')}"
    try:
        parsed = datetime.fromisoformat(raw).date()
    except ValueError:
        return raw
    if parsed == today:
        return f"Today, {parsed.strftime('%d %b')}"
    if parsed == today + timedelta(days=1):
        return f"Tomorrow, {parsed.strftime('%d %b')}"
    return parsed.strftime("%a, %d %b")


def pickup_slot_label(slot: str) -> str:
    return SLOT_LABEL.get((slot or "").lower(), slot or SLOT_LABEL["morning"])


def delivery_estimate(pickup: OrderPickup) -> OrderDelivery:
    """Standard turnaround is 48 hrs from pickup; express is 24 hrs."""
    raw = (pickup.date or "today").strip().lower()
    base = _now().date()
    if raw == "tomorrow":
        base = base + timedelta(days=1)
    elif raw not in ("", "today"):
        try:
            base = datetime.fromisoformat(raw).date()
        except ValueError:
            pass
    days = 1 if pickup.express else 2
    date = base + timedelta(days=days)
    return OrderDelivery(
        date=date.strftime("%a, %d %b"),
        slot="6 PM – 9 PM" if pickup.express else pickup_slot_label(pickup.slot),
    )


class OrderRepository:
    async def _highest_existing_number(self) -> int:
        """Highest QP#### already present in the canonical order collection.

        Seed/demo data (ord-QP1041 ... ord-QP1043) lives in the same collection,
        so the counter must never hand out a code that already exists — a
        duplicate `_id` makes lookups resolve to the OTHER order (and therefore
        to another partner store).
        """
        highest = 0
        for document in await database.find_many(COLLECTION, {}):
            code = str(document.get("code") or "").strip()
            digits = code[2:] if code.upper().startswith("QP") else ""
            if digits.isdigit():
                highest = max(highest, int(digits))
        return highest

    _counter_synced: bool = False

    async def next_number(self) -> str:
        document = await database.collection(COUNTER_COLLECTION).find_one({"_id": "order"})
        if document and "value" in document and self._counter_synced:
            value = int(document["value"]) + 1
            await database.collection(COUNTER_COLLECTION).update_one(
                {"_id": "order"}, {"$set": {"value": value}}
            )
            return f"QP{value}"

        counter = int((document or {}).get("value") or 1040)
        value = max(counter, await self._highest_existing_number()) + 1
        self._counter_synced = True
        await database.collection(COUNTER_COLLECTION).update_one(
            {"_id": "order"}, {"$set": {"value": value}}, upsert=True
        )
        return f"QP{value}"


    def _to_order_response(self, document: Dict[str, Any]) -> OrderResponse:
        data = dict(document)
        otp_obj = data.get("otp") or {}
        p_val = otp_obj.get("pickup")
        d_val = otp_obj.get("delivery")
        disp_val = otp_obj.get("dispatch")

        p_code = p_val.get("code") if isinstance(p_val, dict) else str(p_val or "")
        d_code = d_val.get("code") if isinstance(d_val, dict) else str(d_val or "")
        disp_code = disp_val.get("code") if isinstance(disp_val, dict) else str(disp_val or "")

        data["otp"] = {
            "pickup": p_code or "",
            "delivery": d_code or "",
            "dispatch": disp_code or "",
        }

        # Normalize payment mode & required fields safely so legacy DB records never crash Pydantic
        raw_pay = data.get("payment")
        pay_dict = dict(raw_pay) if isinstance(raw_pay, dict) else {}
        raw_mode = str(pay_dict.get("mode") or pay_dict.get("method") or data.get("paymentMethod") or "cod").strip().lower()
        if raw_mode in ("cash", "cash_on_delivery", "cod", "pay_on_delivery"):
            norm_mode = "cod"
        elif raw_mode in ("wallet", "qp_wallet", "quickpress_wallet"):
            norm_mode = "wallet"
        elif raw_mode in ("online", "upi", "razorpay", "card", "netbanking", "upi_app", "saved_card"):
            norm_mode = "online"
        else:
            norm_mode = "online" if pay_dict.get("paid") else "cod"
        pay_dict["mode"] = norm_mode
        if not pay_dict.get("label"):
            pay_dict["label"] = (
                "Pay on Delivery"
                if norm_mode == "cod"
                else ("QuickPress Wallet" if norm_mode == "wallet" else "Online Payment")
            )
        if "paid" not in pay_dict or pay_dict["paid"] is None:
            pay_dict["paid"] = bool(data.get("paid")) or (str(pay_dict.get("status") or "").lower() in ("paid", "captured", "settled"))
        data["payment"] = pay_dict

        if not isinstance(data.get("partner"), dict):
            data["partner"] = {
                "id": str(data.get("partnerId") or data.get("partner_id") or "prt-unknown"),
                "name": str(data.get("partnerName") or "QuickPress Partner"),
            }
        if not isinstance(data.get("customer"), dict):
            data["customer"] = {
                "id": str(data.get("userId") or data.get("customerId") or ""),
                "name": str(data.get("customerName") or "QuickPress Customer"),
                "phone": str(data.get("customerPhone") or ""),
            }
        if not isinstance(data.get("address"), dict):
            data["address"] = {"label": "Address", "line": "", "city": str(data.get("city") or "")}
        if not isinstance(data.get("pickup"), dict):
            data["pickup"] = {"date": "Today", "slot": "Standard", "express": bool(data.get("isExpress"))}
        if not isinstance(data.get("delivery"), dict):
            data["delivery"] = {"date": "Next Day", "slot": "Standard"}
        if not isinstance(data.get("totals"), dict):
            fin = data.get("financialSnapshot") or {}
            data["totals"] = {
                "itemsTotal": round(float(fin.get("itemsSubtotal") or 0)),
                "pickup": 0,
                "delivery": round(float(fin.get("customerDeliveryFee") or 0)),
                "handling": round(float(fin.get("handlingFee") or 0) + float(fin.get("platformFee") or 0)),
                "gst": round(float(fin.get("totalGst") or 0)),
                "discount": round(float(fin.get("discount") or fin.get("couponDiscount") or 0)),
                "grandTotal": round(float(fin.get("grandTotal") or fin.get("customerPayable") or 0)),
            }
        if not isinstance(data.get("items"), list):
            data["items"] = []
        # Enrich rider coordinates if present on document
        rider_dict = data.get("rider")
        rider_loc = data.get("riderLocation")
        r_lat = None
        r_lng = None
        if isinstance(rider_loc, dict) and rider_loc:
            r_lat = rider_loc.get("lat") or rider_loc.get("latitude")
            r_lng = rider_loc.get("lng") or rider_loc.get("longitude")
        elif isinstance(rider_dict, dict) and rider_dict:
            r_lat = rider_dict.get("lat") or rider_dict.get("latitude")
            r_lng = rider_dict.get("lng") or rider_dict.get("longitude")

        if r_lat is not None and r_lng is not None:
            r_lat_f = float(r_lat)
            r_lng_f = float(r_lng)
            if not isinstance(rider_dict, dict):
                rider_dict = {}
                data["rider"] = rider_dict
            rider_dict["latitude"] = r_lat_f
            rider_dict["longitude"] = r_lng_f
            rider_dict["location"] = {"latitude": r_lat_f, "longitude": r_lng_f}
            data["riderLocation"] = {
                "lat": r_lat_f,
                "lng": r_lng_f,
                "latitude": r_lat_f,
                "longitude": r_lng_f,
                "heading": (rider_loc or {}).get("heading") or (rider_dict or {}).get("heading"),
                "speed": (rider_loc or {}).get("speed") or (rider_dict or {}).get("speed"),
                "updatedAt": (rider_loc or {}).get("updatedAt") or data.get("updatedAt"),
            }
        if isinstance(rider_dict, dict) and (rider_dict.get("id") or rider_dict.get("name")):
            r_name_raw = str(rider_dict.get("name") or "").strip().lower()
            if rider_dict.get("id") or (r_name_raw and "assign" not in r_name_raw and "not assigned" not in r_name_raw):
                rider_dict["assigned"] = True

        # Ensure address & deliveryAddress coordinates/fallback are preserved
        addr = data.get("address")
        if isinstance(addr, dict):
            if addr.get("latitude") is None and addr.get("lat") is not None:
                addr["latitude"] = float(addr["lat"])
            if addr.get("longitude") is None and addr.get("lng") is not None:
                addr["longitude"] = float(addr["lng"])
            if addr.get("lat") is None and addr.get("latitude") is not None:
                addr["lat"] = float(addr["latitude"])
            if addr.get("lng") is None and addr.get("longitude") is not None:
                addr["lng"] = float(addr["longitude"])
        del_addr = data.get("deliveryAddress")
        if not isinstance(del_addr, dict) and isinstance(addr, dict):
            data["deliveryAddress"] = dict(addr)
        elif isinstance(del_addr, dict):
            if del_addr.get("latitude") is None and del_addr.get("lat") is not None:
                del_addr["latitude"] = float(del_addr["lat"])
            if del_addr.get("longitude") is None and del_addr.get("lng") is not None:
                del_addr["longitude"] = float(del_addr["lng"])
            if del_addr.get("lat") is None and del_addr.get("latitude") is not None:
                del_addr["lat"] = float(del_addr["latitude"])
            if del_addr.get("lng") is None and del_addr.get("longitude") is not None:
                del_addr["lng"] = float(del_addr["longitude"])

        # Ensure partner latitude and longitude are preserved
        partner_d = data.get("partner")
        if isinstance(partner_d, dict):
            if partner_d.get("latitude") is None and partner_d.get("lat") is not None:
                partner_d["latitude"] = float(partner_d["lat"])
            if partner_d.get("longitude") is None and partner_d.get("lng") is not None:
                partner_d["longitude"] = float(partner_d["lng"])
            if partner_d.get("lat") is None and partner_d.get("latitude") is not None:
                partner_d["lat"] = float(partner_d["latitude"])
            if partner_d.get("lng") is None and partner_d.get("longitude") is not None:
                partner_d["lng"] = float(partner_d["longitude"])

        # Enrich SLA deadlines and remaining seconds
        deadlines = lifecycle.compute_order_deadlines(data)
        data.update(deadlines)
        canonical_status = lifecycle.order_status(data)
        data["canonicalStatus"] = canonical_status
        data["statusLabel"] = lifecycle.get_status_label(canonical_status)
        data["zomatoStage"] = lifecycle.zomato_stage_for_status(canonical_status)
        data["garmentDefects"] = data.get("garment_defects") or data.get("garmentDefects") or []
        data["hasDefectsReported"] = bool(data.get("hasDefectsReported") or data.get("garment_defects") or data.get("garmentDefects"))

        try:
            from app.services.margin_guard_service import strip_internal_margin_fields
            strip_internal_margin_fields(data)
        except Exception:
            pass

        return OrderResponse(
            **{
                k: v
                for k, v in data.items()
                if k not in ("_id", "id", "userId", "couponCode", "instructions", "idempotencyKey")
            },
            id=str(document.get("id") or document.get("_id")),
        )

    async def by_id(self, user_id: str, order_id: str) -> Optional[OrderResponse]:
        if not order_id:
            return None
        document = await lifecycle.find_order(order_id)
        if document is None:
            return None

        # Verify access authorization: allow if owner, phone matches, assigned partner/rider, or admin
        order_user_id = str(
            document.get("userId")
            or document.get("user_id")
            or (document.get("customer") or {}).get("id")
            or ""
        )
        partner_obj = document.get("partner")
        partner_id = str((partner_obj.get("id") if isinstance(partner_obj, dict) else None) or document.get("partnerId") or document.get("storeId") or "")
        rider_obj = document.get("rider")
        rider_id = str((rider_obj.get("id") if isinstance(rider_obj, dict) else None) or document.get("riderId") or "")

        has_access = False
        if not user_id:
            # Unauthenticated callers cannot read private order details
            has_access = False
        elif order_user_id and str(user_id) == order_user_id:
            has_access = True
        else:
            user_doc = await database.find_one("users", {"_id": user_id}) or {}
            role = str(user_doc.get("role") or "").lower()
            if role in ("admin", "super_admin", "operations", "support", "finance"):
                has_access = True
            else:
                user_phone = str(user_doc.get("phone") or "")
                cust_phone = str(
                    (document.get("customer") or {}).get("phone")
                    or (document.get("address") or {}).get("phone")
                    or ""
                )
                if cust_phone and user_phone and cust_phone[-10:] == user_phone[-10:]:
                    has_access = True
                elif role in ("partner", "store") and partner_id:
                    user_linked_id = str(user_doc.get("linked_id") or "")
                    if user_linked_id == partner_id or str(user_id) == partner_id:
                        has_access = True
                    else:
                        p_prof = await database.find_one("partner_profiles", {"userId": user_id})
                        if p_prof and str(p_prof.get("_id") or p_prof.get("partnerId")) == partner_id:
                            has_access = True
                elif role in ("rider", "captain") and rider_id:
                    user_linked_id = str(user_doc.get("linked_id") or "")
                    if user_linked_id == rider_id or str(user_id) == rider_id:
                        has_access = True

        if not has_access:
            return None

        # Enrich latest live partner image & coordinates if available
        partner_obj = document.get("partner")
        partner_id = (partner_obj.get("id") if isinstance(partner_obj, dict) else None) or document.get("partnerId")
        if partner_id:
            try:
                p_doc = (
                    await database.find_one("partner_profiles", {"_id": partner_id})
                    or await database.find_one("partner_profiles", {"partnerId": partner_id})
                    or await database.find_one("partners", {"_id": partner_id})
                )
                if p_doc:
                    latest_img = p_doc.get("logoUrl") or p_doc.get("logo") or p_doc.get("image") or p_doc.get("storeImage") or p_doc.get("bannerUrl")
                    p_lat = p_doc.get("latitude") or p_doc.get("lat") or (p_doc.get("location") or {}).get("latitude")
                    p_lng = p_doc.get("longitude") or p_doc.get("lng") or (p_doc.get("location") or {}).get("longitude")
                    if not isinstance(partner_obj, dict):
                        partner_obj = {"id": partner_id, "name": p_doc.get("businessName") or "QuickPress Partner"}
                    if latest_img:
                        partner_obj["image"] = latest_img
                    if p_lat is not None and p_lng is not None:
                        partner_obj["latitude"] = float(p_lat)
                        partner_obj["longitude"] = float(p_lng)
                        partner_obj["lat"] = float(p_lat)
                        partner_obj["lng"] = float(p_lng)
                    document["partner"] = partner_obj
            except Exception:
                pass

        # Enrich address coordinates from address repository if missing
        addr_obj = document.get("address")
        if isinstance(addr_obj, dict) and (addr_obj.get("latitude") is None or addr_obj.get("longitude") is None):
            addr_id = document.get("addressId") or document.get("address_id")
            user_owner = str(document.get("userId") or document.get("user_id") or "")
            if addr_id and user_owner:
                try:
                    from app.db.address_repositories import address_repository
                    saved_addr = await address_repository.get(user_owner, addr_id)
                    if saved_addr and saved_addr.latitude is not None and saved_addr.longitude is not None:
                        addr_obj["latitude"] = float(saved_addr.latitude)
                        addr_obj["longitude"] = float(saved_addr.longitude)
                        addr_obj["lat"] = float(saved_addr.latitude)
                        addr_obj["lng"] = float(saved_addr.longitude)
                        document["address"] = addr_obj
                except Exception:
                    pass

        # Enrich real rider profile data (name, phone, vehicle, plate, avatar, rating, trips, live gps)
        await self._enrich_rider(document)

        return self._to_order_response(document)

    async def _enrich_rider(self, document: Dict[str, Any]) -> None:
        if not isinstance(document, dict):
            return
        rider_party = document.get("rider")
        rider_id = (
            (rider_party.get("id") if isinstance(rider_party, dict) else None)
            or document.get("riderId")
            or document.get("rider_id")
            or document.get("assignedRiderId")
            or (document.get("deliveryRider") or {}).get("id")
            or (document.get("pickupRider") or {}).get("id")
        )
        if not rider_id:
            try:
                oid = str(document.get("_id") or document.get("id") or "")
                if oid:
                    rides = await database.find_many("rides", {"orderId": oid}) or []
                    active_ride = next(
                        (
                            r for r in reversed(rides)
                            if r.get("riderId") and str(r.get("status") or "").upper() not in ("CANCELLED", "EXPIRED")
                        ),
                        None,
                    )
                    if active_ride:
                        rider_id = str(active_ride["riderId"])
                        if isinstance(active_ride.get("rider"), dict):
                            rider_party = active_ride["rider"]
            except Exception:
                pass
        if not rider_id and not (isinstance(rider_party, dict) and (rider_party.get("name") or rider_party.get("phone"))):
            return

        try:
            from app.services.rider_dispatch import resolve_real_rider_party
            resolved = await resolve_real_rider_party(rider_party or rider_id)
            if resolved:
                resolved["assigned"] = True
                document["rider"] = resolved
                document["riderId"] = resolved["id"]
                document["rider_id"] = resolved["id"]
                if resolved.get("latitude") is not None and resolved.get("longitude") is not None:
                    lat_f = float(resolved["latitude"])
                    lng_f = float(resolved["longitude"])
                    document["rider"]["location"] = {
                        "latitude": lat_f,
                        "longitude": lng_f,
                    }
                    if not document.get("riderLocation"):
                        document["riderLocation"] = {
                            "lat": lat_f,
                            "lng": lng_f,
                            "latitude": lat_f,
                            "longitude": lng_f,
                        }

            # Check live_locations collection for real-time telemetry if available
            effective_id = str((resolved.get("id") if resolved else None) or rider_id or "")
            if effective_id:
                try:
                    live_loc = (
                        await database.find_one("live_locations", {"_id": f"rider:{effective_id}"})
                        or await database.find_one("live_locations", {"_id": effective_id})
                    )
                    if live_loc and live_loc.get("latitude") is not None and live_loc.get("longitude") is not None:
                        live_lat = float(live_loc["latitude"])
                        live_lng = float(live_loc["longitude"])
                        heading_val = float(live_loc["heading"]) if live_loc.get("heading") is not None else None
                        speed_val = float(live_loc["speedKmph"]) if live_loc.get("speedKmph") is not None else (float(live_loc["speed"]) if live_loc.get("speed") is not None else None)
                        if not isinstance(document.get("rider"), dict):
                            document["rider"] = {}
                        document["rider"]["latitude"] = live_lat
                        document["rider"]["longitude"] = live_lng
                        document["rider"]["location"] = {"latitude": live_lat, "longitude": live_lng}
                        document["riderLocation"] = {
                            "lat": live_lat,
                            "lng": live_lng,
                            "latitude": live_lat,
                            "longitude": live_lng,
                            "heading": heading_val,
                            "speed": speed_val,
                            "updatedAt": live_loc.get("updatedAt"),
                        }
                except Exception:
                    pass
        except Exception as e:
            logger.debug("Failed to enrich rider profile: %s", e)

    async def list(self, user_id: str) -> List[OrderResponse]:
        docs = await database.find_many(
            COLLECTION,
            {"$or": [{"userId": user_id}, {"customerId": user_id}, {"customer.id": user_id}]},
        )
        seen_ids = set()
        unique_docs: List[Dict[str, Any]] = []
        for d in docs:
            did = str(d.get("_id") or d.get("id") or d.get("code") or "")
            if did and did in seen_ids:
                continue
            if did:
                seen_ids.add(did)
            unique_docs.append(d)
        unique_docs.sort(key=lambda d: str(d.get("createdAt") or d.get("placedAt") or ""), reverse=True)
        out: List[OrderResponse] = []
        for d in unique_docs:
            try:
                await self._enrich_rider(d)
                out.append(self._to_order_response(d))
            except Exception as err:
                logger.warning("Skipping malformed order %s in history list: %s", d.get("_id") or d.get("code"), err)
        return out

    async def find_recent_duplicate_bundle(
        self, user_id: str, idempotency_key: Optional[str]
    ) -> Optional[List[OrderResponse]]:
        """Guard against double taps / retries creating duplicate order(s) or split bundles."""
        if not idempotency_key:
            return None

        # 1. Fast distributed idempotency check (< 1ms)
        try:
            from app.core.idempotency import idempotency_engine
            cached = await idempotency_engine.get("order", f"{user_id}:{idempotency_key}")
            if cached and isinstance(cached, dict):
                if isinstance(cached.get("orders"), list) and cached["orders"]:
                    return [OrderResponse.model_validate(item) for item in cached["orders"]]
                return [OrderResponse.model_validate(cached)]
        except Exception:
            pass

        # 2. Database query fallback
        docs = await database.find_many(
            COLLECTION,
            {"userId": user_id, "idempotencyKey": idempotency_key},
        )
        if not docs:
            return None
        docs.sort(key=lambda d: int(d.get("partnerIndex") or 0))
        res_list = [self._to_order_response(d) for d in docs]

        # Populate idempotency cache for fast replay
        try:
            from app.core.idempotency import idempotency_engine
            cache_payload: Dict[str, Any] = (
                {"orders": [r.model_dump(mode="json") for r in res_list], "splitGroupId": res_list[0].splitGroupId}
                if len(res_list) > 1
                else res_list[0].model_dump(mode="json")
            )
            await idempotency_engine.complete(
                "order",
                f"{user_id}:{idempotency_key}",
                cache_payload,
            )
        except Exception:
            pass

        return res_list

    async def find_recent_duplicate(
        self, user_id: str, idempotency_key: Optional[str]
    ) -> Optional[OrderResponse]:
        """Single-order wrapper for callers expecting OrderResponse."""
        bundle = await self.find_recent_duplicate_bundle(user_id, idempotency_key)
        return bundle[0] if bundle else None

    async def _validate_and_compute_coupon(
        self,
        coupon_code: Optional[str],
        client_discount: int,
        items: List[Any],
        user_id: Optional[str] = None,
        *,
        city: Optional[str] = None,
        pincode: Optional[str] = None,
        max_promo_cap: Optional[float] = None,
    ) -> Tuple[int, str]:
        """Validate coupon code and compute authoritative discount server-side.

        Zero-trust security: Client-supplied couponDiscount is never applied
        without verifying an active, qualifying coupon in the database.
        """
        raw_subtotal = sum(float(it.price) * int(it.qty) for it in items)
        if not coupon_code or not str(coupon_code).strip():
            return 0, ""

        from app.services.coupon_service import validate_and_apply_coupon

        clean_code = str(coupon_code).strip().upper()
        eff_promo_cap = max_promo_cap
        if eff_promo_cap is None:
            try:
                from app.services.unified_finance_service import unified_finance_service
                rules_cap = await unified_finance_service.get_active_rules()
                d_cfg = rules_cap.get("discount") or {}
                eff_promo_cap = float(d_cfg.get("maxPromoDiscountCapPerOrder", 0.0) or 0.0)
                cand_pid = next((str(getattr(it, "partnerId", None) or "").strip() for it in items if getattr(it, "partnerId", None)), "")
                if cand_pid:
                    p_chk = await database.find_one("partner_profiles", {"_id": cand_pid}) or await database.find_one("partner_profiles", {"partnerId": cand_pid})
                    if p_chk and str(p_chk.get("partnerType") or "").strip().lower() in ("franchise_collab", "regional_chain"):
                        collab_cap = float(d_cfg.get("collabMaxPromoDiscountCap", 0.0) or 0.0)
                        if collab_cap > 0.0:
                            eff_promo_cap = collab_cap
            except Exception:
                eff_promo_cap = None

        ok, computed_disc, msg, _ = await validate_and_apply_coupon(
            clean_code,
            subtotal=raw_subtotal,
            user_id=user_id,
            city=city,
            pincode=pincode,
            max_promo_cap=eff_promo_cap if (eff_promo_cap and float(eff_promo_cap) > 0.0) else None,
            allow_empty_cart_preview=False,
        )
        if not ok:
            raise ValueError(msg or f"Invalid or expired promo code: '{clean_code}'")

        return int(round(computed_disc)), clean_code

    def _enqueue_order_background_tasks(
        self,
        *,
        document: Dict[str, Any],
        code: str,
        user_id: str,
        partner_id: str,
        partner_name: str,
        pickup_code: str,
        delivery_code: str,
        fin_calc: Dict[str, Any],
        mg_snapshot: Optional[Dict[str, Any]],
        cust_payable: float,
        customer_del_fee: float,
        partner_monthly_orders_val: int,
        is_wallet_payment: bool,
        mode: str,
    ) -> None:
        from app.core.async_queue import async_task_queue
        from app.db.automation_repositories import automation_repository
        from app.services.unified_finance_service import unified_finance_service

        async def _record_background_order_tasks() -> None:
            try:
                await automation_repository.log_event(
                    automation_type="otp",
                    title=f"Order #{code} Dynamic OTPs Generated",
                    description=f"Generated fresh unique cryptographic OTPs: Pickup [***{pickup_code[-2:]}], Delivery [***{delivery_code[-2:]}]",
                    order_id=document["_id"],
                    order_code=code,
                    actor_id=user_id,
                    actor_type="customer",
                    severity="success",
                    metadata={"pickupOtpLast2": pickup_code[-2:], "deliveryOtpLast2": delivery_code[-2:]},
                )
                await automation_repository.log_event(
                    automation_type="notification",
                    title=f"Order #{code} Placed (₹{cust_payable:.0f})",
                    description=f"Automated partner routing initiated for {partner_name or partner_id}.",
                    order_id=document["_id"],
                    order_code=code,
                    actor_id=user_id,
                    actor_type="customer",
                    severity="info",
                )
            except Exception as auto_err:
                logger.debug(f"[Automation] Order creation log error: {auto_err}")

            try:
                existing_bg_fin = await database.find_one("order_financials", {"_id": document["_id"]})
                if existing_bg_fin is None:
                    await unified_finance_service.initialize_order_financials(
                        order_id=document["_id"],
                        customer_id=user_id,
                        pricing_data={
                            "itemsSubtotal": fin_calc["itemsSubtotal"],
                            "taxableLaundry": fin_calc["taxableLaundrySubtotal"],
                            "customerPayable": cust_payable,
                            "actualDeliveryFee": fin_calc["deliveryFee"],
                            "customerDeliveryFee": customer_del_fee,
                            "deliverySubsidy": fin_calc["deliverySubsidy"],
                            "deliverySubsidySource": fin_calc.get("deliverySubsidySource"),
                            "deliverySubsidyOwner": fin_calc.get("deliverySubsidyOwner", "partner"),
                            "platformFee": fin_calc["platformFee"],
                            "handlingFee": fin_calc["handlingFee"],
                            "convenienceFee": fin_calc.get("convenienceFee", 0.0),
                            "packagingFee": fin_calc.get("packagingFee", 0.0),
                            "serviceCharge": fin_calc.get("serviceCharge", 0.0),
                            "surgeFee": fin_calc.get("surgeFee", 0.0),
                            "expressFee": fin_calc.get("expressFee", 0.0),
                            "partnerExpressBonus": fin_calc.get("partnerExpressBonus", 0.0),
                            "riderExpressBonus": fin_calc.get("riderExpressBonus", 0.0),
                            "deliveryFleetMode": fin_calc.get("deliveryFleetMode", "quickpress_fleet"),
                            "usesOwnRiders": bool(fc.get("usesOwnRiders", False) if "fc" in locals() else fin_calc.get("usesOwnRiders", False)),
                            "partnerSelfDeliveryPayout": float(fin_calc.get("partnerSelfDeliveryPayout") or 0.0),
                            "partnerAmount": fin_calc.get("partnerAmount", 0.0),
                            "riderAmount": fin_calc.get("riderAmount", 0.0),
                            "settlement": fin_calc.get("settlement"),
                            "commission": fin_calc.get("commission", 0.0),
                            "commissionRate": fin_calc.get("commissionRate", 0.25),
                            "commissionGst": fin_calc.get("commissionGst", 0.0),
                            "tdsAmount": fin_calc.get("tdsDeduction", 0.0),
                            "tcsAmount": fin_calc.get("tcsDeduction", 0.0),
                            "laundryGst": fin_calc.get("laundryGst", 0.0),
                            "serviceGst": fin_calc.get("serviceGst", 0.0),
                            "deliveryGst": fin_calc.get("deliveryGst", 0.0),
                            "platformFeeGst": fin_calc.get("platformFeeGst", 0.0),
                            "sacCode": fin_calc.get("sacCode", "9997"),
                            "partnerGstRegistrationType": fin_calc.get("partnerGstRegistrationType", "unregistered"),
                            "totalGst": fin_calc["totalGst"],
                            "cgst": fin_calc["cgst"],
                            "sgst": fin_calc["sgst"],
                            "igst": fin_calc["igst"],
                        },
                        partner_id=partner_id,
                        rider_id=None,
                        monthly_partner_orders=partner_monthly_orders_val,
                        margin_guard_snapshot=mg_snapshot,
                    )

                    if is_wallet_payment or (mode in ("online", "card", "upi")):
                        await unified_finance_service.record_payment(
                            order_id=document["_id"],
                            amount=cust_payable,
                            payment_method="wallet" if is_wallet_payment else str(mode),
                            payment_gateway="WALLET" if is_wallet_payment else "RAZORPAY",
                            transaction_ref=f"pay-{code}",
                        )
            except Exception as fin_err:
                logger.error("Failed to initialize unified order financials for %s: %s", code, fin_err)

        async_task_queue.enqueue(_record_background_order_tasks)

    async def create(
        self,
        user: User,
        payload: PlaceOrderPayload,
        *,
        require_verified_online_payment: bool = False,
    ) -> OrderResponse:
        orders = await self.create_bundle(
            user,
            payload,
            require_verified_online_payment=require_verified_online_payment,
        )
        return orders[0]

    async def create_bundle(
        self,
        user: User,
        payload: PlaceOrderPayload,
        *,
        require_verified_online_payment: bool = False,
    ) -> List[OrderResponse]:
        # Build validated cart line candidates in memory BEFORE mutating customer_carts
        # so any pre-flight 422 validation error preserves the user's cart intact.
        pending_cart_sync: List[CartItemPayload] = []
        if payload.items:
            items: List[CartLineResponse] = []
            seen_keys: set[tuple[str, str]] = set()
            for it in payload.items:
                clean_id = str(it.id or "").strip()
                raw_item_id = clean_id.split("__", 1)[1] if "__" in clean_id else clean_id
                if not raw_item_id:
                    continue
                svc_lookup_id = str(getattr(it, "serviceId", None) or raw_item_id).strip()
                svc = (
                    await database.find_one("partner_services", {"_id": raw_item_id})
                    or await database.find_one("partner_services", {"id": raw_item_id})
                    or await database.find_one("partner_services", {"_id": svc_lookup_id})
                    or await database.find_one("partner_services", {"id": svc_lookup_id})
                )
                partner_id = str(
                    getattr(it, "partnerId", None)
                    or (svc.get("partnerId") if svc else None)
                    or payload.partnerId
                    or ""
                ).strip()
                dedupe_key = (partner_id, raw_item_id)
                if dedupe_key in seen_keys:
                    continue
                seen_keys.add(dedupe_key)

                sync_payload = CartItemPayload(
                    id=raw_item_id,
                    itemId=raw_item_id,
                    serviceId=svc_lookup_id,
                    partnerId=partner_id or None,
                    partnerName=getattr(it, "partnerName", None),
                    categoryName=getattr(it, "categoryName", "") or "",
                    name=it.name,
                    price=it.price,
                    unit=getattr(it, "unit", "") or "",
                    qty=max(1, int(it.qty)),
                    replace=True,
                )
                pending_cart_sync.append(sync_payload)

                catalog = await cart_repository._catalog_defaults(raw_item_id, sync_payload)
                verified_price = int(catalog["price"]) if catalog.get("price") is not None else int(it.price or 0)
                if verified_price <= 0:
                    verified_price = max(1, int(it.price or 1))
                qty_val = max(1, int(it.qty))
                items.append(
                    CartLineResponse(
                        id=clean_id or raw_item_id,
                        itemId=raw_item_id,
                        serviceId=svc_lookup_id,
                        partnerId=partner_id or str(catalog.get("partnerId") or ""),
                        partnerName=str(getattr(it, "partnerName", None) or ""),
                        categoryName=str(getattr(it, "categoryName", "") or catalog.get("categoryName") or "").strip(),
                        name=str(catalog.get("name") or it.name or "Laundry Service"),
                        description=str(catalog.get("description") or ""),
                        image=str(catalog.get("image") or ""),
                        unit=str(catalog.get("unit") or getattr(it, "unit", "") or "pc"),
                        price=verified_price,
                        basePrice=verified_price,
                        discountPercent=int(catalog.get("discountPercent") or 0),
                        processingTime=str(catalog.get("processingTime") or "24 hrs"),
                        qty=qty_val,
                        lineTotal=verified_price * qty_val,
                    )
                )
        else:
            items = await cart_repository.lines(user.id)

        if not items:
            raise ValueError("Your cart is empty — add an item before placing the order")

        address = payload.address
        if address is None:
            raise ValueError("Select a pickup address before placing the order")
        effective_phone = (address.phone or payload.customerPhone or user.phone or "").strip()
        if not address.phone.strip() and effective_phone:
            address.phone = effective_phone
        if not (address.line.strip() and effective_phone):
            raise ValueError("The selected pickup address is incomplete")

        # Group cart items cleanly by owning partner store (Model B multi-partner split)
        grouped_order: List[str] = []
        grouped_map: Dict[str, List[CartLineResponse]] = {}
        for it in items:
            resolved_it_pid = str(it.partnerId or "").strip()
            if not resolved_it_pid:
                svc_candidates = [c for c in (it.itemId, getattr(it, "serviceId", None), it.id) if c]
                for sc in svc_candidates:
                    svc_lookup = await database.find_one("partner_services", {"_id": sc}) or await database.find_one("partner_services", {"id": sc})
                    if svc_lookup and svc_lookup.get("partnerId"):
                        resolved_it_pid = str(svc_lookup["partnerId"]).strip()
                        break
            if not resolved_it_pid:
                resolved_it_pid = str(payload.partnerId or "").strip()
            if resolved_it_pid not in grouped_map:
                grouped_order.append(resolved_it_pid)
                grouped_map[resolved_it_pid] = []
            grouped_map[resolved_it_pid].append(it)

        raw_subtotal = sum(it.price * it.qty for it in items)
        pay_mode_hint = (
            "wallet"
            if (payload.payment.mode == "wallet" or (payload.payment.label and "wallet" in payload.payment.label.lower()))
            else (payload.payment.mode or "upi")
        )

        # Check live global + area + per-partner minimum order value rule & promo discount caps
        from app.services.unified_finance_service import resolve_area_rule_override, unified_finance_service
        from app.services.marketplace_tax_service import (
            is_dry_clean_or_express_order,
            is_scheduled_steam_iron_wave,
            resolve_partner_effective_mov,
        )
        active_rules = await unified_finance_service.get_active_rules()
        discount_rules_cfg = active_rules.get("discount", {}) if isinstance(active_rules, dict) else {}
        bundle_promo_cap = float(discount_rules_cfg.get("maxPromoDiscountCapPerOrder", 0.0) or 0.0)
        for cand_pid in grouped_order:
            if not cand_pid:
                continue
            cand_p_doc = (
                await database.find_one("partner_profiles", {"_id": cand_pid})
                or await database.find_one("partner_profiles", {"partnerId": cand_pid})
            )
            if cand_p_doc and str(cand_p_doc.get("partnerType") or "").strip().lower() in ("franchise_collab", "regional_chain"):
                collab_cap = float(discount_rules_cfg.get("collabMaxPromoDiscountCap", 0.0) or 0.0)
                if collab_cap > 0.0:
                    bundle_promo_cap = min(bundle_promo_cap, collab_cap) if bundle_promo_cap > 0.0 else collab_cap

        # Strict Server-Side Coupon Verification (Anti-Tampering)
        verified_coupon_discount, verified_coupon_code = await self._validate_and_compute_coupon(
            payload.couponCode,
            payload.couponDiscount,
            items,
            user_id=user.id,
            city=str(getattr(address, "city", None) or getattr(address, "cityLine", None) or "").strip() or None,
            pincode=str(getattr(address, "pincode", None) or "").strip() or None,
            max_promo_cap=bundle_promo_cap if bundle_promo_cap > 0.0 else None,
        )

        collab_rules_cfg = active_rules.get("collab", {}) if isinstance(active_rules, dict) else {}
        req_city = str(getattr(address, "city", None) or getattr(address, "cityLine", None) or "").strip() or None
        req_area = str(getattr(address, "area", None) or getattr(address, "landmark", None) or "").strip() or None
        area_rule = resolve_area_rule_override(active_rules, req_city, req_area)
        min_order = float(
            area_rule.get("minimumOrderValue")
            if (area_rule and area_rule.get("minimumOrderValue") is not None)
            else active_rules.get("pricing", {}).get("minimumOrderValue", 0.0)
        )
        if min_order > 0 and raw_subtotal < min_order:
            raise ValueError(f"Minimum order amount is ₹{int(min_order)}. Your current items total is ₹{raw_subtotal}. Please add more items to checkout.")

        is_express_order_preflight = bool((payload.pickup and payload.pickup.express) or getattr(payload, "isExpress", False))
        pickup_slot_str = str(getattr(payload.pickup, "slot", "") or "").lower()

        # Pre-flight validate EVERY target partner strictly BEFORE mutating cart or claiming payment
        validated_partners: List[Tuple[str, List[CartLineResponse], OrderPartnerParty, Optional[Dict[str, Any]]]] = []
        for g_pid in grouped_order:
            g_items = grouped_map[g_pid]
            partner_party, p_doc = await self._partner_with_doc(g_items, payload_partner_id=g_pid or None)

            g_sub = sum(it.price * it.qty for it in g_items)
            is_steam_wave = is_scheduled_steam_iron_wave(
                g_items,
                pickup_slot=pickup_slot_str,
                is_express=is_express_order_preflight,
            )
            is_dc = is_dry_clean_or_express_order(g_items, is_express=is_express_order_preflight)
            eff_partner_mov = resolve_partner_effective_mov(
                p_doc,
                global_mov=min_order,
                is_dry_clean=is_dc,
                is_express=is_express_order_preflight,
                is_scheduled_steam_wave=is_steam_wave,
                collab_rules=collab_rules_cfg,
            )
            if eff_partner_mov > 0 and g_sub < eff_partner_mov:
                raise ValueError(
                    f"Minimum order for {partner_party.name} is ₹{int(round(eff_partner_mov))}. Your basket subtotal is ₹{int(round(g_sub))}."
                )

            if isinstance(p_doc, dict) and p_doc.get("tumbleDryerVerified") is False:
                import re
                re_4h = re.compile(r"\b(?:4\s*-?\s*h(?:our|r)?s?|express\s*4h)\b", re.IGNORECASE)
                asks_4h = bool(
                    re_4h.search(pickup_slot_str)
                    or any(
                        re_4h.search(str(getattr(it, "processingTime", "") or ""))
                        for it in g_items
                    )
                )
                if asks_4h:
                    raise ValueError(
                        f"4-Hour Express Wash is not available at {partner_party.name} until commercial tumble dryers are verified."
                    )

            validated_partners.append((g_pid, g_items, partner_party, p_doc))

        # Sync confirmed checkout items into server cart only after all pre-flight checks succeed
        if pending_cart_sync:
            await cart_repository.clear(user.id)
            for sync_payload in pending_cart_sync:
                await cart_repository.add_item(user.id, sync_payload)

        # Resolve customer coordinates once if missing on address payload
        if (getattr(address, "latitude", None) is None or getattr(address, "longitude", None) is None) and payload.addressId:
            try:
                from app.db.address_repositories import address_repository
                saved_addr = await address_repository.get(user.id, payload.addressId)
                if saved_addr:
                    if getattr(address, "latitude", None) is None:
                        address.latitude = getattr(saved_addr, "latitude", None)
                        address.lat = address.latitude
                    if getattr(address, "longitude", None) is None:
                        address.longitude = getattr(saved_addr, "longitude", None)
                        address.lng = address.longitude
            except Exception:
                pass

        customer_name = (payload.customerName or user.display_name or "").strip() or (payload.customerPhone or user.phone or "")
        customer_phone = (payload.customerPhone or user.phone or "").strip()
        if payload.customerName or payload.customerPhone:
            user_updates = {}
            if payload.customerName and payload.customerName.strip():
                clean_cname = payload.customerName.strip()
                user_updates["name"] = clean_cname
                user_updates["display_name"] = clean_cname
                user_updates["displayName"] = clean_cname
                try:
                    await database.collection("customers").update_one(
                        {"user_id": user.id},
                        {"$set": {"name": clean_cname, "displayName": clean_cname}},
                    )
                except Exception:
                    pass
            if payload.customerPhone and payload.customerPhone.strip():
                user_updates["phone"] = payload.customerPhone.strip()
            if user_updates:
                await database.collection("users").update_one(
                    {"_id": user.id},
                    {"$set": user_updates},
                )

        from app.db.membership_repositories import membership_repository
        from app.services.rider_dispatch import create_otp_record, generate_secure_4digit_otp

        created = _iso(_now())
        pickup = OrderPickup(
            date=pickup_date_label(payload.pickup),
            slot=pickup_slot_label(payload.pickup.slot),
            express=payload.pickup.express,
        )
        delivery = payload.delivery or delivery_estimate(payload.pickup)
        mode = payload.payment.mode
        is_wallet_payment = (mode == "wallet") or (
            payload.payment.label and "wallet" in payload.payment.label.lower()
        )
        is_express_order = bool((payload.pickup and payload.pickup.express) or getattr(payload, "isExpress", False))

        group_subtotals = [sum(it.price * it.qty for it in grp[1]) for grp in validated_partners]
        allocated_coupons = allocate_proportional_ints(verified_coupon_discount, group_subtotals)

        prepared: List[Dict[str, Any]] = []
        for idx, (g_pid, g_items, partner, p_doc) in enumerate(validated_partners):
            g_subtotal = group_subtotals[idx]
            g_coupon_discount = allocated_coupons[idx]
            calc_dist_km = compute_partner_distance_km(address, p_doc, fallback_km=2.5)

            membership_perks = await membership_repository.get_user_membership_perks(
                user.id,
                cart_subtotal=float(g_subtotal),
                distance_km=calc_dist_km,
                payment_mode=pay_mode_hint,
                partner_doc=p_doc,
            )
            is_member = bool(membership_perks.get("active"))
            base_rem_orders = int(membership_perks.get("remaining_orders") or 0)
            rem_orders = max(0, base_rem_orders - idx)
            member_discount_amount = 0
            if is_member:
                disc_pct = int(membership_perks.get("discount_percent") or 0)
                if disc_pct > 0:
                    member_discount_amount = round(g_subtotal * (disc_pct / 100.0))

            partner_comm_override = None
            partner_rating_val = None
            partner_monthly_orders_val = 0
            cust_city = str(getattr(address, "city", None) or (p_doc or {}).get("city") or "").strip() or None
            cust_area = str(getattr(address, "area", None) or getattr(address, "landmark", None) or (p_doc or {}).get("zone") or (p_doc or {}).get("area") or "").strip() or None
            try:
                from app.services.commission_engine import commission_engine
                if isinstance(p_doc, dict) and p_doc.get("rating") is not None:
                    partner_rating_val = float(p_doc["rating"])
                partner_monthly_orders_val = await commission_engine.get_partner_monthly_order_count(partner.id)
                resolved_comm_info = await commission_engine.resolve_partner_commission_rate(
                    partner_id=partner.id,
                    partner_doc=p_doc,
                    rules=active_rules,
                    monthly_orders=partner_monthly_orders_val,
                    partner_rating=partner_rating_val,
                    customer_city=cust_city,
                    customer_area=cust_area,
                )
                if resolved_comm_info.get("isCustomOverride"):
                    partner_comm_override = float(resolved_comm_info["commissionRate"])
            except Exception:
                pass

            fin_calc = await unified_finance_service.calculate_checkout_price(
                items=[{"price": it.price, "quantity": it.qty, "name": it.name} for it in g_items],
                distance_km=calc_dist_km,
                coupon_code=verified_coupon_code,
                coupon_discount=float(g_coupon_discount),
                extra_discount=float(member_discount_amount),
                is_express=is_express_order,
                is_member=is_member,
                customer_state=str(getattr(address, "cityLine", None) or getattr(address, "city", None) or "Uttar Pradesh"),
                partner_state=str((p_doc or {}).get("state") or "Uttar Pradesh"),
                customer_city=cust_city,
                customer_area=cust_area,
                payment_mode=("wallet" if is_wallet_payment else mode),
                partner_commission_rate=partner_comm_override,
                partner_monthly_orders=partner_monthly_orders_val,
                partner_rating=partner_rating_val,
                is_b2b=bool(getattr(payload, "isB2B", False)),
                plus_quota_remaining=rem_orders,
                include_internal_guard=True,
                partner_id=partner.id,
                partner_doc=p_doc,
            )
            mg_snapshot = fin_calc.pop("_marginGuardSnapshot", None)

            customer_del_fee = float(fin_calc["customerDeliveryFee"])
            cust_payable = float(fin_calc["customerPayable"])
            effective_grand_total = round(cust_payable)

            code = await self.next_number()
            reserved_order_id = f"ord-{code}"

            item_snapshots = []
            for item in g_items:
                svc = await database.find_one("partner_services", {"_id": item.itemId or item.id}) or {}
                item_snapshots.append(
                    {
                        "id": item.id,
                        "partnerServiceId": str(svc.get("_id") or item.itemId or item.id),
                        "masterServiceId": str(svc.get("masterServiceId") or item.serviceId or ""),
                        "partnerId": partner.id,
                        "partnerName": partner.name,
                        "categoryName": str(getattr(item, "categoryName", "") or svc.get("categoryName") or svc.get("category") or "").strip(),
                        "name": item.name,
                        "qty": item.qty,
                        "price": item.price,
                        "unit": item.unit or "kg",
                        "subtotal": item.price * item.qty,
                    }
                )

            pickup_code = generate_secure_4digit_otp()
            delivery_code = generate_secure_4digit_otp()
            while delivery_code == pickup_code:
                delivery_code = generate_secure_4digit_otp()

            prepared.append(
                {
                    "idx": idx,
                    "partner": partner,
                    "p_doc": p_doc,
                    "items": g_items,
                    "item_snapshots": item_snapshots,
                    "code": code,
                    "order_id": reserved_order_id,
                    "fin_calc": fin_calc,
                    "mg_snapshot": mg_snapshot,
                    "customer_del_fee": customer_del_fee,
                    "cust_payable": cust_payable,
                    "effective_grand_total": effective_grand_total,
                    "coupon_discount": g_coupon_discount,
                    "membership_perks": membership_perks,
                    "is_member": is_member,
                    "member_discount_amount": member_discount_amount,
                    "partner_monthly_orders_val": partner_monthly_orders_val,
                    "pickup_code": pickup_code,
                    "delivery_code": delivery_code,
                    "pickup_otp_record": create_otp_record(code=pickup_code),
                    "delivery_otp_record": create_otp_record(code=delivery_code),
                }
            )

        is_split_bundle = len(prepared) > 1
        split_group_id = f"grp-{uuid.uuid4().hex[:10]}" if is_split_bundle else None
        child_order_ids = [g["order_id"] for g in prepared]
        combined_grand_total = sum(int(g["effective_grand_total"]) for g in prepared)

        # Enforce Zero-Bypass Payment Verification & Atomic Payment Claim across total bundle amount
        order_paid_flag = False
        verified_payment_id_val: Optional[str] = "cod" if mode == "cod" else None
        verified_gw_payment_id_val: Optional[str] = None
        claimed_gateway_doc_id: Optional[str] = None
        gw_consume_key: Optional[str] = None
        debited_wallet_amount = 0.0

        if is_wallet_payment:
            from app.db.wallet_repositories import wallet_repository
            wallet_doc = await wallet_repository._wallet_document(user)
            available_balance = float(wallet_doc.get("balance", 0.0))
            charge_wallet = float(combined_grand_total)
            if available_balance < charge_wallet:
                raise ValueError(
                    f"Insufficient wallet balance (₹{available_balance:.2f} available, ₹{charge_wallet:.2f} required). Please add funds to your wallet or choose UPI / Pay on Delivery."
                )
            for g in prepared:
                child_charge = float(g["effective_grand_total"])
                if child_charge > 0:
                    await wallet_repository.debit(
                        user,
                        child_charge,
                        kind="order-payment",
                        title="Order Payment",
                        description=f"Payment for Order #{g['code']}" + (f" ({g['partner'].name})" if is_split_bundle else ""),
                        method="wallet",
                        reference=g["order_id"],
                    )
                    debited_wallet_amount += child_charge
            order_paid_flag = True
            verified_payment_id_val = "wallet"
        elif mode == "cod":
            order_paid_flag = False
            verified_payment_id_val = "cod"
            verified_gw_payment_id_val = None
        elif require_verified_online_payment:
            if combined_grand_total <= 0:
                order_paid_flag = True
                verified_payment_id_val = "promo_free"
            else:
                raw_ref = str(payload.payment.paymentId or payload.payment.gatewayPaymentId or "").strip()
                if not raw_ref or raw_ref.lower().startswith("free_promo") or raw_ref in ("cod", "wallet"):
                    raise ValueError("Verified online payment is required before placing this order.")
                gw_payment = await database.find_one(
                    "gateway_payments",
                    {
                        "accountId": user.id,
                        "$or": [
                            {"_id": raw_ref},
                            {"gatewayPaymentId": raw_ref},
                            {"gatewayOrderId": raw_ref},
                        ],
                    },
                )
                if gw_payment is None:
                    raise ValueError("Verified payment record not found for your account.")
                if gw_payment.get("status") != "paid" or not gw_payment.get("signatureVerified"):
                    raise ValueError("Online payment has not been verified by Razorpay.")
                if (
                    gw_payment.get("consumedByOrderId")
                    or gw_payment.get("consumedByWallet")
                    or gw_payment.get("consumedByMembership")
                    or (gw_payment.get("orderId") and str(gw_payment.get("orderId")) != child_order_ids[0])
                ):
                    raise ValueError("This payment has already been claimed by another order or flow.")
                paid_amt = float(gw_payment.get("amount") or 0.0)
                if paid_amt + 1.0 < float(combined_grand_total):
                    raise ValueError(
                        f"Paid amount (₹{paid_amt:.0f}) does not match order total (₹{combined_grand_total:.0f})."
                    )
                from app.core.idempotency import idempotency_engine
                gw_consume_key = str(gw_payment["_id"])
                gw_lock = await idempotency_engine.acquire_or_wait("gw_pay_consume", gw_consume_key)
                if gw_lock.is_duplicate:
                    raise ValueError("This payment has already been claimed by another order.")
                claim_patch: Dict[str, Any] = {
                    "consumedByOrderId": child_order_ids[0],
                    "orderId": child_order_ids[0],
                }
                if is_split_bundle:
                    claim_patch["splitGroupId"] = split_group_id
                    claim_patch["consumedOrderIds"] = child_order_ids
                await database.collection("gateway_payments").update_one(
                    {"_id": gw_payment["_id"]},
                    {"$set": claim_patch},
                )
                claimed_gateway_doc_id = gw_consume_key
                order_paid_flag = True
                verified_payment_id_val = claimed_gateway_doc_id
                verified_gw_payment_id_val = gw_payment.get("gatewayPaymentId")
        else:
            order_paid_flag = mode == "online"
            verified_payment_id_val = payload.payment.paymentId or payload.payment.gatewayPaymentId
            verified_gw_payment_id_val = payload.payment.gatewayPaymentId or payload.payment.paymentId

        documents: List[Dict[str, Any]] = []
        for g in prepared:
            fin_calc = g["fin_calc"]
            partner = g["partner"]
            g_items = g["items"]
            code = g["code"]
            reserved_order_id = g["order_id"]
            cust_payable = g["cust_payable"]
            customer_del_fee = g["customer_del_fee"]
            is_member = g["is_member"]
            membership_perks = g["membership_perks"]
            member_discount_amount = g["member_discount_amount"]

            financial_snapshot = {
                "pricingRuleVersionId": str(fin_calc.get("pricingRuleVersionId") or "v2.5.0"),
                "ruleEffectiveFrom": str(fin_calc.get("ruleEffectiveFrom") or "2026-01-01T00:00:00Z"),
                "basePrice": fin_calc.get("basePrice", fin_calc.get("itemsSubtotal", 0.0)),
                "servicePrice": fin_calc.get("servicePrice", fin_calc.get("grossServiceValue", 0.0)),
                "itemsSubtotal": fin_calc.get("itemsSubtotal", 0.0),
                "couponDiscount": fin_calc.get("couponDiscount", 0.0),
                "membershipDiscount": float(member_discount_amount),
                "extraDiscount": fin_calc.get("extraDiscount", float(member_discount_amount)),
                "otherDiscount": fin_calc.get("deliverySubsidy", 0.0),
                "waivedSurgeAmount": fin_calc.get("waivedSurgeAmount", 0.0),
                "discount": fin_calc.get("discount", fin_calc.get("totalDiscount", 0.0)),
                "totalDiscount": fin_calc.get("totalDiscount", fin_calc.get("discount", 0.0)),
                "taxableLaundrySubtotal": fin_calc.get("taxableLaundrySubtotal", fin_calc.get("taxableLaundry", 0.0)),
                "laundryGst": fin_calc.get("laundryGst", 0.0),
                "serviceGst": fin_calc.get("serviceGst", 0.0),
                "deliveryGst": fin_calc.get("deliveryGst", 0.0),
                "platformFeeGst": fin_calc.get("platformFeeGst", 0.0),
                "surgeFee": fin_calc.get("surgeFee", 0.0),
                "totalGst": fin_calc.get("totalGst", 0.0),
                "tax": fin_calc.get("tax", fin_calc.get("totalGst", 0.0)),
                "deliveryFee": customer_del_fee,
                "actualDeliveryFee": fin_calc.get("actualDeliveryFee", fin_calc.get("deliveryFee", 0.0)),
                "deliverySubsidy": fin_calc.get("deliverySubsidy", 0.0),
                "deliverySubsidySource": fin_calc.get("deliverySubsidySource"),
                "deliverySubsidyOwner": fin_calc.get("deliverySubsidyOwner", "partner"),
                "handlingFee": fin_calc.get("handlingFee", 0.0),
                "platformFee": fin_calc.get("platformFee", 0.0),
                "convenienceFee": fin_calc.get("convenienceFee", 0.0),
                "packagingFee": fin_calc.get("packagingFee", 0.0),
                "serviceCharge": fin_calc.get("serviceCharge", 0.0),
                "isExpress": fin_calc.get("isExpress", is_express_order),
                "expressFee": fin_calc.get("expressFee", 0.0),
                "partnerExpressBonus": fin_calc.get("partnerExpressBonus", 0.0),
                "riderExpressBonus": fin_calc.get("riderExpressBonus", 0.0),
                "expressPartnerSharePercent": fin_calc.get("expressPartnerSharePercent", 20.0),
                "expressRiderSharePercent": fin_calc.get("expressRiderSharePercent", 80.0),
                "commission": fin_calc.get("commission", 0.0),
                "commissionRate": fin_calc.get("commissionRate", 0.25),
                "commissionGst": fin_calc.get("commissionGst", 0.0),
                "tdsRate": fin_calc.get("tdsRate", 0.001),
                "tcsRate": fin_calc.get("tcsRate", 0.0),
                "tdsDeduction": fin_calc.get("tdsDeduction", 0.0),
                "tcsDeduction": fin_calc.get("tcsDeduction", 0.0),
                "sacCode": fin_calc.get("sacCode", "9997"),
                "partnerGstRegistrationType": fin_calc.get("partnerGstRegistrationType", "unregistered"),
                "partnerAmount": fin_calc.get("partnerAmount", 0.0),
                "riderAmount": fin_calc.get("riderAmount", 0.0),
                "deliveryFleetMode": fin_calc.get("deliveryFleetMode", "quickpress_fleet"),
                "usesOwnRiders": bool(fin_calc.get("usesOwnRiders", False)),
                "partnerSelfDeliveryPayout": float(fin_calc.get("partnerSelfDeliveryPayout") or 0.0),
                "couponFundingSource": fin_calc.get("couponFundingSource", "QUICKPRESS_FUNDED"),
                "platformCouponSharePercent": float(fin_calc.get("platformCouponSharePercent") if fin_calc.get("platformCouponSharePercent") is not None else 100.0),
                "platformPromoCost": float(fin_calc.get("platformPromoCost") or 0.0),
                "partnerPromoCost": float(fin_calc.get("partnerPromoCost") or 0.0),
                "gatewayFee": fin_calc.get("gatewayFee", 0.0),
                "grandTotal": cust_payable,
                "customerPayable": cust_payable,
                "finalPayable": cust_payable,
                "cgst": fin_calc.get("cgst", 0.0),
                "sgst": fin_calc.get("sgst", 0.0),
                "igst": fin_calc.get("igst", 0.0),
                "snapshotTimestamp": datetime.now(timezone.utc).isoformat(),
                "isImmutable": True,
            }

            documents.append(
                {
                    "_id": reserved_order_id,
                    "userId": user.id,
                    "code": code,
                    "status": lifecycle.PENDING,
                    "createdAt": created,
                    "updatedAt": created,
                    "placedAt": created,
                    "splitGroupId": split_group_id,
                    "siblingOrderIds": child_order_ids if is_split_bundle else [],
                    "partnerIndex": (g["idx"] + 1) if is_split_bundle else None,
                    "partnerCount": len(prepared) if is_split_bundle else None,
                    "isExpress": fin_calc.get("isExpress", is_express_order),
                    "expressFee": fin_calc.get("expressFee", 0.0),
                    "partnerExpressBonus": fin_calc.get("partnerExpressBonus", 0.0),
                    "riderExpressBonus": fin_calc.get("riderExpressBonus", 0.0),
                    "expressPartnerSharePercent": fin_calc.get("expressPartnerSharePercent", 20.0),
                    "expressRiderSharePercent": fin_calc.get("expressRiderSharePercent", 80.0),
                    "partnerAcceptDeadline": (datetime.now(timezone.utc) + timedelta(seconds=lifecycle.PARTNER_ACCEPT_SLA_SECONDS)).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
                    "partnerSlaSeconds": lifecycle.PARTNER_ACCEPT_SLA_SECONDS,
                    "riderAcceptDeadline": None,
                    "riderSlaSeconds": lifecycle.RIDER_ACCEPT_SLA_SECONDS,
                    "customerName": customer_name,
                    "customerPhone": customer_phone,
                    "customerEmail": (getattr(user, "email", None) or "").strip(),
                    "customer": OrderParty(
                        id=user.id, name=customer_name, phone=customer_phone
                    ).model_dump(),
                    "partner": partner.model_dump(),
                    "partner_id": partner.id,
                    "partnerId": partner.id,
                    "deliveryFleetMode": fin_calc.get("deliveryFleetMode", "quickpress_fleet"),
                    "usesOwnRiders": bool(fin_calc.get("usesOwnRiders", False)),
                    "partnerSelfDeliveryPayout": float(fin_calc.get("partnerSelfDeliveryPayout") or 0.0),
                    "rider": None,
                    "serviceLabel": payload.serviceLabel or (g_items[0].name if g_items else "Laundry"),
                    "items": g["item_snapshots"],
                    "financialSnapshot": financial_snapshot,
                    "pricingSnapshot": financial_snapshot,
                    "membership": {
                        "active": is_member,
                        "planId": membership_perks.get("plan_id", "free"),
                        "planName": membership_perks.get("plan_name", "Free"),
                        "isMemberOrder": is_member,
                        "discountPercent": membership_perks.get("discount_percent", 0),
                        "memberDiscountAmount": member_discount_amount,
                        "freeDeliveryApplied": bool(fin_calc.get("isFreeDelivery")),
                        "priorityProcessing": is_member and bool(membership_perks.get("priority_processing")),
                    },
                    "totals": OrderTotals(
                        itemsTotal=round(fin_calc.get("itemsSubtotal", 0.0)),
                        pickup=0,
                        delivery=round(customer_del_fee),
                        handling=round(fin_calc.get("handlingFee", 0.0) + fin_calc.get("platformFee", 0.0)),
                        gst=round(fin_calc.get("totalGst", 0.0)),
                        discount=round(fin_calc.get("discount", fin_calc.get("totalDiscount", fin_calc.get("couponDiscount", 0.0)))),
                        grandTotal=round(cust_payable),
                    ).model_dump(),
                    "address": address.model_dump(),
                    "deliveryAddress": (payload.deliveryAddress or address).model_dump(),
                    "pickup": pickup.model_dump(),
                    "delivery": delivery.model_dump(),
                    "payment": OrderPayment(
                        mode="wallet" if is_wallet_payment else mode,
                        label="QuickPress Wallet" if is_wallet_payment else payload.payment.label,
                        note="Paid from QuickPress wallet balance" if is_wallet_payment else (payload.payment.note or ("Paid online" if mode == "online" else "Pay on delivery")),
                        paid=order_paid_flag,
                        paymentId=verified_payment_id_val,
                        gatewayPaymentId=verified_gw_payment_id_val,
                    ).model_dump(),
                    "pickupOtp": str(g["pickup_otp_record"]["code"]),
                    "deliveryOtp": str(g["delivery_otp_record"]["code"]),
                    "dispatchOtp": None,
                    "otp": {
                        "pickup": g["pickup_otp_record"],
                        "delivery": g["delivery_otp_record"],
                    },
                    "events": [
                        OrderEvent(
                            id=f"{code}-evt-0",
                            status=lifecycle.PENDING,
                            label=STATUS_LABEL[lifecycle.PENDING],
                            at=created,
                            actor="customer",
                        ).model_dump()
                    ],
                    "cancelledReason": None,
                    "couponCode": verified_coupon_code or "",
                    "couponDiscount": g["coupon_discount"],
                    "idempotencyKey": payload.idempotencyKey,
                }
            )

        inserted_ids: List[str] = []
        try:
            for doc in documents:
                await database.collection(COLLECTION).insert_one(doc)
                inserted_ids.append(str(doc["_id"]))
            if claimed_gateway_doc_id and gw_consume_key:
                from app.core.idempotency import idempotency_engine
                await idempotency_engine.complete(
                    "gw_pay_consume",
                    gw_consume_key,
                    {"orderId": child_order_ids[0], "consumedOrderIds": child_order_ids},
                )
        except Exception as exc:
            for partial_id in inserted_ids:
                try:
                    await database.collection(COLLECTION).delete_many({"_id": partial_id})
                except Exception:
                    pass
            if claimed_gateway_doc_id and gw_consume_key:
                try:
                    await database.collection("gateway_payments").update_one(
                        {"_id": claimed_gateway_doc_id},
                        {"$set": {"consumedByOrderId": None, "orderId": None, "splitGroupId": None, "consumedOrderIds": None}},
                    )
                    from app.core.idempotency import idempotency_engine
                    await idempotency_engine.release("gw_pay_consume", gw_consume_key)
                except Exception:
                    pass
            if debited_wallet_amount > 0:
                logger.error("Order creation failed after wallet debit for user %s: %s. Initiating auto-refund.", user.id, exc)
                try:
                    from app.db.wallet_repositories import wallet_repository
                    await wallet_repository.credit(
                        user,
                        debited_wallet_amount,
                        kind="order-failed-auto-refund",
                        title="Automatic Refund (Order Failed)",
                        description=f"Auto-refund because Order #{documents[0]['code']} creation encountered an error",
                        method="wallet",
                        reference=f"refund-ord-{documents[0]['code']}",
                    )
                except Exception as ref_err:
                    logger.critical("CRITICAL: Failed to auto-refund debited wallet for user %s: %s", user.id, ref_err)
            raise

        if verified_coupon_code and verified_coupon_discount > 0:
            try:
                from app.services.coupon_service import record_coupon_redemption
                primary_doc = documents[0]
                await record_coupon_redemption(
                    coupon_code=verified_coupon_code,
                    discount_amount=float(verified_coupon_discount),
                    order_doc=primary_doc,
                )
            except Exception as c_err:
                logger.warning("Failed to record coupon redemption for %s: %s", verified_coupon_code, c_err)

        import asyncio
        from app.services.socket_service import EVENT_ORDER_CREATED, broadcast_order_event
        from app.services.order_notifications import dispatch_order_created_notifications

        for idx, g in enumerate(prepared):
            doc = documents[idx]
            if g.get("mg_snapshot"):
                try:
                    from app.services.margin_guard_service import margin_guard_service
                    await margin_guard_service.persist_order_margin_audit(
                        doc["_id"],
                        g["code"],
                        g["mg_snapshot"],
                        user_id=user.id,
                        partner_id=g["partner"].id,
                    )
                except Exception as mg_err:
                    logger.warning("Immediate margin audit persist failed for %s: %s", g["code"], mg_err)
            try:
                from app.services.unified_finance_service import unified_finance_service
                fc = g["fin_calc"]
                existing_fin = await database.find_one("order_financials", {"_id": doc["_id"]})
                if existing_fin is None:
                    await unified_finance_service.initialize_order_financials(
                        order_id=doc["_id"],
                        customer_id=user.id,
                        pricing_data={
                            "itemsSubtotal": fc["itemsSubtotal"],
                            "taxableLaundry": fc["taxableLaundrySubtotal"],
                            "customerPayable": g["cust_payable"],
                            "actualDeliveryFee": fc["deliveryFee"],
                            "customerDeliveryFee": g["customer_del_fee"],
                            "deliverySubsidy": fc["deliverySubsidy"],
                            "deliverySubsidySource": fc.get("deliverySubsidySource"),
                            "deliverySubsidyOwner": fc.get("deliverySubsidyOwner", "partner"),
                            "platformFee": fc["platformFee"],
                            "handlingFee": fc["handlingFee"],
                            "convenienceFee": fc.get("convenienceFee", 0.0),
                            "packagingFee": fc.get("packagingFee", 0.0),
                            "serviceCharge": fc.get("serviceCharge", 0.0),
                            "surgeFee": fc.get("surgeFee", 0.0),
                            "expressFee": fc.get("expressFee", 0.0),
                            "partnerExpressBonus": fc.get("partnerExpressBonus", 0.0),
                            "riderExpressBonus": fc.get("riderExpressBonus", 0.0),
                            "couponDiscount": fc.get("couponDiscount", 0.0),
                            "membershipDiscount": float(g["member_discount_amount"]),
                            "extraDiscount": fc.get("extraDiscount", float(g["member_discount_amount"])),
                            "otherDiscount": fc.get("deliverySubsidy", 0.0),
                            "waivedSurgeAmount": fc.get("waivedSurgeAmount", 0.0),
                            "totalDiscount": fc.get("totalDiscount", fc.get("discount", 0.0)),
                            "deliveryFleetMode": fc.get("deliveryFleetMode", "quickpress_fleet"),
                            "usesOwnRiders": bool(fc.get("usesOwnRiders", False)),
                            "partnerSelfDeliveryPayout": float(fc.get("partnerSelfDeliveryPayout") or 0.0),
                            "partnerAmount": fc.get("partnerAmount", 0.0),
                            "riderAmount": fc.get("riderAmount", 0.0),
                            "settlement": fc.get("settlement"),
                            "commission": fc.get("commission", 0.0),
                            "commissionRate": fc.get("commissionRate", 0.25),
                            "commissionGst": fc.get("commissionGst", 0.0),
                            "tdsAmount": fc.get("tdsDeduction", 0.0),
                            "tcsAmount": fc.get("tcsDeduction", 0.0),
                            "laundryGst": fc.get("laundryGst", 0.0),
                            "serviceGst": fc.get("serviceGst", 0.0),
                            "deliveryGst": fc.get("deliveryGst", 0.0),
                            "platformFeeGst": fc.get("platformFeeGst", 0.0),
                            "sacCode": fc.get("sacCode", "9997"),
                            "partnerGstRegistrationType": fc.get("partnerGstRegistrationType", "unregistered"),
                            "totalGst": fc["totalGst"],
                            "cgst": fc["cgst"],
                            "sgst": fc["sgst"],
                            "igst": fc["igst"],
                        },
                        partner_id=g["partner"].id,
                        rider_id=None,
                        monthly_partner_orders=g["partner_monthly_orders_val"],
                        margin_guard_snapshot=g["mg_snapshot"],
                    )
                    if is_wallet_payment or (mode in ("online", "card", "upi")):
                        await unified_finance_service.record_payment(
                            order_id=doc["_id"],
                            amount=g["cust_payable"],
                            payment_method="wallet" if is_wallet_payment else str(mode),
                            payment_gateway="WALLET" if is_wallet_payment else "RAZORPAY",
                            transaction_ref=f"pay-{g['code']}",
                        )
            except Exception as fin_sync_err:
                logger.warning("Synchronous order financials init warning for %s: %s", g["code"], fin_sync_err)
            self._enqueue_order_background_tasks(
                document=doc,
                code=g["code"],
                user_id=user.id,
                partner_id=g["partner"].id,
                partner_name=g["partner"].name,
                pickup_code=g["pickup_code"],
                delivery_code=g["delivery_code"],
                fin_calc=g["fin_calc"],
                mg_snapshot=g["mg_snapshot"],
                cust_payable=g["cust_payable"],
                customer_del_fee=g["customer_del_fee"],
                partner_monthly_orders_val=g["partner_monthly_orders_val"],
                is_wallet_payment=is_wallet_payment,
                mode=mode,
            )

            await lifecycle.record_event(
                doc,
                "ORDER_CREATED",
                actor_id=user.id,
                actor_role="customer",
                metadata={"code": g["code"], "grandTotal": g["cust_payable"], "splitGroupId": split_group_id},
                at=created,
            )

            asyncio.create_task(broadcast_order_event(EVENT_ORDER_CREATED, doc))
            asyncio.create_task(dispatch_order_created_notifications(doc))
            logger.info("Order %s placed successfully (%s). Awaiting partner acceptance.", g["code"], g["partner"].id)

        # The cart belongs to the placed orders now.
        await cart_repository.clear(user.id)

        # Issue post-order Scratch Card per checkout (primary order)
        try:
            from app.db.loyalty_repositories import loyalty_repository
            await loyalty_repository.issue_order_scratch_card(documents[0], trigger_source="on_order_placed")
        except Exception as loyalty_err:
            logger.warning("Post-order scratch card trigger skipped for %s: %s", documents[0]["code"], loyalty_err)

        order_resps = [self._to_order_response(doc) for doc in documents]

        if payload.idempotencyKey:
            try:
                from app.core.idempotency import idempotency_engine
                cache_payload: Dict[str, Any] = (
                    {"orders": [r.model_dump(mode="json") for r in order_resps], "splitGroupId": split_group_id}
                    if is_split_bundle
                    else order_resps[0].model_dump(mode="json")
                )
                await idempotency_engine.complete(
                    "order",
                    f"{user.id}:{payload.idempotencyKey}",
                    cache_payload,
                )
            except Exception:
                pass

        return order_resps

    async def cancel(self, user_id: str, order_id: str, reason: str) -> Optional[OrderResponse]:
        """Customers can cancel until the rider has picked the laundry up."""
        from app.core.idempotency import idempotency_engine

        idemp = await idempotency_engine.acquire_or_wait("order_cancel", f"{user_id}:{order_id}")
        if idemp.is_duplicate:
            return await self.by_id(user_id, order_id)

        try:
            order = await self.by_id(user_id, order_id)
            if order is None:
                await idempotency_engine.release("order_cancel", f"{user_id}:{order_id}")
                return None
            non_cancellable_statuses = {
                lifecycle.PICKUP_OTP_VERIFIED,
                lifecycle.PICKED_UP,
                "picked",
                "in_transit",
                "rider_picked_up",
                "collected",
                "arrived_at_store",
                "handover_complete",
                lifecycle.IN_TRANSIT_TO_STORE,
                lifecycle.AT_PARTNER,
                lifecycle.AT_STORE,
                lifecycle.STORE_DROP_CONFIRMED,
                "store_received",
                "store_processing",
                lifecycle.PROCESSING_STARTED,
                lifecycle.PROCESSING,
                lifecycle.SORTING,
                lifecycle.WASHING,
                lifecycle.DRYING,
                lifecycle.DRY_CLEANING,
                lifecycle.IRONING,
                lifecycle.QUALITY_CHECK,
                lifecycle.PACKED,
                lifecycle.PROCESSING_COMPLETED,
                lifecycle.READY,
                lifecycle.READY_FOR_DELIVERY,
                lifecycle.COMPLETED,
                lifecycle.DELIVERY_RIDER_ASSIGNING,
                lifecycle.DELIVERY_RIDER_ASSIGNED,
                lifecycle.DELIVERY_RIDER_2_ASSIGNED,
                lifecycle.DELIVERY_RIDER_ACCEPTED,
                lifecycle.DISPATCH_OTP_PENDING,
                lifecycle.DISPATCH_OTP_VERIFIED,
                lifecycle.OUT_FOR_DELIVERY,
                lifecycle.DELIVERY_OTP_PENDING,
                lifecycle.DELIVERY_OTP_VERIFIED,
                lifecycle.DELIVERED,
                lifecycle.DELIVERY_FAILED,
                lifecycle.DELIVERY_RIDER_REASSIGNING,
                lifecycle.DELIVERY_REASSIGNMENT_REQUIRED,
            }
            norm_non_cancellable = {str(s).strip().lower().replace(" ", "_") for s in non_cancellable_statuses}
            raw_doc = await database.find_one("customer_orders", {"_id": order.id}) or {}
            raw_status_norm = str(raw_doc.get("status") or order.status or "").strip().lower().replace(" ", "_")
            canonical_norm = str(raw_doc.get("canonicalStatus") or "").strip().lower().replace(" ", "_")
            pickup_otp_obj = raw_doc.get("otp") if isinstance(raw_doc.get("otp"), dict) else {}
            pickup_otp_verified = bool(
                raw_doc.get("pickupOtpVerified")
                or raw_doc.get("pickedUpAt")
                or (isinstance(pickup_otp_obj.get("pickup"), dict) and pickup_otp_obj["pickup"].get("verified"))
                or (isinstance(raw_doc.get("pickup"), dict) and raw_doc["pickup"].get("verifiedAt"))
            )
            pickup_ride_locked = False
            try:
                from app.services.smart_2ride_engine import RIDES_COLLECTION
                rides = await database.find_many(RIDES_COLLECTION, {"orderId": order.id})
                for r in (rides or []):
                    rs = str(r.get("status") or "").strip().upper()
                    if rs in ("PICKED_UP", "IN_TRANSIT", "AT_STORE", "HANDOVER_COMPLETE", "COMPLETED", "DELIVERED"):
                        pickup_ride_locked = True
                        break
            except Exception:
                pass

            if (
                raw_status_norm in norm_non_cancellable
                or canonical_norm in norm_non_cancellable
                or pickup_otp_verified
                or pickup_ride_locked
            ):
                await idempotency_engine.release("order_cancel", f"{user_id}:{order_id}")
                raise ValueError("This order has already been picked up and can no longer be cancelled")
            if raw_status_norm == "cancelled":
                await idempotency_engine.complete("order_cancel", f"{user_id}:{order_id}", {"ok": True})
                return order
            await lifecycle.transition(
                order.id,
                lifecycle.CANCELLED,
                actor_id=user_id,
                actor_role="customer",
                metadata={"reason": reason or "Cancelled by customer"},
                changes={"cancelledReason": reason or "Cancelled by customer"},
            )

            # Automatic instant refund according to live cancellation policy in Unified Finance Engine
            if order.payment and (order.payment.paid or order.payment.mode == "wallet"):
                try:
                    from app.services.unified_finance_service import unified_finance_service
                    from app.db.repositories import users
                    from app.db.wallet_repositories import wallet_repository

                    canc_calc = await unified_finance_service.calculate_cancellation(order.id, order.status)
                    refund_amt = float(canc_calc.get("refundAmount", order.totals.grandTotal))

                    await unified_finance_service.process_refund(
                        order_id=order.id,
                        refund_amount=refund_amt,
                        reason=reason or "Cancelled by customer",
                        processed_by=user_id,
                    )

                    user_obj = await users.by_id(user_id)
                    if user_obj and refund_amt > 0:
                        await wallet_repository.credit(
                            user_obj,
                            refund_amt,
                            kind="refund",
                            title="Order Refund",
                            description=f"Refund for cancelled Order #{order.code} (Fee: ₹{canc_calc.get('cancellationFee', 0):.2f})",
                            method="wallet",
                            reference=f"ref-{order.id}",
                        )
                except Exception as e:
                    logger.warning("Error processing unified cancellation refund for %s: %s", order.id, e)

            # If a coupon was applied, restore coupon redemption metrics
            applied_coupon = order.couponCode if hasattr(order, "couponCode") else getattr(order, "coupon_code", None)
            applied_discount = float(order.couponDiscount if hasattr(order, "couponDiscount") else getattr(order, "coupon_discount", 0.0) or 0.0)
            if applied_coupon and applied_discount > 0:
                try:
                    clean_c = str(applied_coupon).strip().upper()
                    await database.collection("admin_coupons").update_one(
                        {"code": {"$regex": f"^{clean_c}$", "$options": "i"}},
                        {"$inc": {"used": -1, "totalDiscountGiven": -applied_discount}},
                    )
                    await database.collection("coupons").update_one(
                        {"code": {"$regex": f"^{clean_c}$", "$options": "i"}},
                        {"$inc": {"used": -1, "totalDiscountGiven": -applied_discount}},
                    )
                except Exception as rev_err:
                    logger.warning("Error rolling back coupon redemption for %s: %s", applied_coupon, rev_err)

            # Void & reverse order's loyalty scratch card / pending points on cancellation
            try:
                from app.db.loyalty_repositories import loyalty_repository
                await loyalty_repository.void_order_scratch_card(order.id, order.code)
            except Exception as loy_err:
                logger.warning("Error reversing loyalty card on order cancel %s: %s", order.id, loy_err)

            res = await self.by_id(user_id, order_id)
            await idempotency_engine.complete("order_cancel", f"{user_id}:{order_id}", {"ok": True})
            return res
        except Exception:
            await idempotency_engine.release("order_cancel", f"{user_id}:{order_id}")
            raise

    async def update_delivery_preferences(
        self,
        user_id: str,
        order_id: str,
        delivery_instructions: Optional[List[str]] = None,
        tip_amount: Optional[int] = None,
    ) -> Optional[OrderResponse]:
        """Update live delivery instructions and tip preference for an active or delivered customer order."""
        order = await self.by_id(user_id, order_id)
        if order is None:
            return None

        updates: Dict[str, Any] = {"updatedAt": datetime.now(timezone.utc).isoformat()}
        if delivery_instructions is not None:
            cleaned = [str(item).strip() for item in delivery_instructions if str(item).strip()][:8]
            updates["deliveryInstructions"] = cleaned
            updates["instructions"] = ", ".join(cleaned)
        if tip_amount is not None:
            safe_tip = max(0, min(int(tip_amount), 5000))
            updates["tipAmount"] = safe_tip

        await database.collection(COLLECTION).update_one(
            {"_id": order.id},
            {"$set": updates},
        )
        return await self.by_id(user_id, order.id)

    async def history(
        self,
        user_id: str,
        q: Optional[str] = None,
        status: Optional[str] = None,
        date_from: Optional[str] = None,
        date_to: Optional[str] = None,
        partner_id: Optional[str] = None,
    ) -> List[OrderResponse]:
        """GET /api/orders/history — searchable, filterable order history.

        `status` accepts a lifecycle status or one of the customer buckets
        `active` / `completed` / `cancelled`.
        """
        orders = await self.list(user_id)
        term = (q or "").strip().lower()
        wanted = (status or "").strip().lower()

        def keep(order: OrderResponse) -> bool:
            if partner_id and order.partner.id != partner_id:
                return False
            if wanted and wanted != "all":
                if wanted == "completed" and order.status != "delivered":
                    return False
                if wanted == "cancelled" and order.status != "cancelled":
                    return False
                if wanted in ("refunded", "refund"):
                    is_ref = (
                        order.status == "refunded"
                        or getattr(order, "paymentStatus", None) == "refunded"
                        or getattr(order, "refundStatus", None) is not None
                    )
                    if not is_ref:
                        return False
                if wanted == "active" and order.status in ("delivered", "cancelled", "refunded"):
                    return False
                if wanted not in ("completed", "cancelled", "active", "refunded", "refund") and order.status != wanted:
                    return False
            created = (order.createdAt or "")[:10]
            if date_from and created < date_from[:10]:
                return False
            if date_to and created > date_to[:10]:
                return False
            if term:
                haystack = " ".join(
                    [
                        order.code,
                        order.serviceLabel,
                        order.partner.name,
                        *[item.name for item in order.items],
                    ]
                ).lower()
                if term not in haystack:
                    return False
            return True

        return [order for order in orders if keep(order)]

    async def reorder(self, user: User, order_id: str) -> Optional[OrderResponse]:
        """POST /api/orders/{id}/reorder — put every past line back in the cart."""
        order = await self.by_id(user.id, order_id)
        if order is None:
            return None
        for line in order.items:
            await cart_repository.add_item(
                user.id,
                CartItemPayload(
                    id=line.id,
                    itemId=line.id,
                    serviceId=line.id,
                    partnerId=order.partner.id,
                    name=line.name,
                    price=line.price,
                    qty=max(1, line.qty),
                ),
            )
        return order

    async def _partner_with_doc(
        self, items: List[CartLineResponse], payload_partner_id: Optional[str] = None
    ) -> Tuple[OrderPartnerParty, Optional[Dict[str, Any]]]:
        partner_id = payload_partner_id or next((item.partnerId for item in items if item.partnerId), None)
        if not partner_id and items:
            for it in items:
                svc = await database.find_one("partner_services", {"_id": it.id}) or await database.find_one("partner_services", {"id": it.id})
                if svc and svc.get("partnerId"):
                    partner_id = svc.get("partnerId")
                    break

        document = None
        settings_doc = None
        if partner_id:
            document = (
                await database.find_one("partner_profiles", {"_id": partner_id})
                or await database.find_one("partner_profiles", {"partnerId": partner_id})
                or await database.find_one("partners", {"_id": partner_id})
                or await database.find_one("catalog_partners", {"_id": partner_id})
            )
            settings_doc = (
                await database.find_one("partner_settings", {"_id": partner_id})
                or await database.find_one("partner_settings", {"partnerId": partner_id})
            )

            # Strict offline/closed rejection: NEVER silently reroute to an unrelated open partner
            if (document is not None or settings_doc is not None) and not is_partner_document_open(document, settings_doc):
                store_name = str(
                    (document or {}).get("businessName")
                    or (document or {}).get("name")
                    or next((it.partnerName for it in items if it.partnerName), None)
                    or partner_id
                ).strip()
                raise ValueError(
                    f"{store_name} is currently offline or closed and cannot accept new orders right now. Please remove its items from your cart or try again later."
                )

            if document is None:
                fallback_name = next((it.partnerName for it in items if it.partnerName), None) or "QuickPress Partner"
                return OrderPartnerParty(id=str(partner_id), name=fallback_name, phone="", image="", city="Kasganj"), None
        else:
            candidates = await database.find_many("partner_profiles")
            for cand in candidates or []:
                cid = str(cand.get("_id") or cand.get("partnerId") or "")
                cand_settings = (
                    await database.find_one("partner_settings", {"_id": cid})
                    or await database.find_one("partner_settings", {"partnerId": cid})
                ) if cid else None
                if is_partner_document_open(cand, cand_settings):
                    document = cand
                    break

        if document is None:
            return OrderPartnerParty(id=partner_id or "", name="QuickPress Partner", phone="", image="", city=""), None

        image = document.get("bannerUrl") or document.get("cover") or document.get("logoUrl") or document.get("logo") or ""
        city_area = f"{document.get('address') or document.get('area', '')}, {document.get('city', '')}".strip(", ")
        p_lat = document.get("latitude") or document.get("lat") or (document.get("location") or {}).get("latitude")
        p_lng = document.get("longitude") or document.get("lng") or (document.get("location") or {}).get("longitude")
        lat_f = float(p_lat) if p_lat is not None else None
        lng_f = float(p_lng) if p_lng is not None else None
        party = OrderPartnerParty(
            id=str(document.get("_id") or document.get("partnerId") or partner_id),
            name=document.get("businessName") or document.get("name") or "QuickPress Partner",
            phone=document.get("phone", ""),
            image=image,
            city=city_area or "Kasganj",
            latitude=lat_f,
            longitude=lng_f,
            lat=lat_f,
            lng=lng_f,
        )
        return party, document

    async def _partner(self, items: List[CartLineResponse], payload_partner_id: Optional[str] = None) -> OrderPartnerParty:
        party, _ = await self._partner_with_doc(items, payload_partner_id=payload_partner_id)
        return party


order_repository = OrderRepository()

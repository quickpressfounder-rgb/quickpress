"""Unified Audience Segmentation, Area/Pincode Resolver & Admin Sender Activity Log Engine.

Powers both:
1. Admin Notifications Panel (/notifications) — In-App, FCM, WebPush, WhatsApp & SMS
2. Admin Email Hub (/emails) — Single/Multi-select, Area Campaigns, Notices, Alerts & Agreements
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
import uuid

from app.db.client import database

IST = timezone(timedelta(hours=5, minutes=30))

ACTIVITY_LOG_COLLECTION = "admin_messaging_activity_logs"

NOTIFICATIONS_KPI_META: Dict[str, Dict[str, Any]] = {
    "today_sent": {
        "title": "Today Dispatched Messages (IST)",
        "formula": "Notifications, WhatsApp & SMS campaigns sent today in IST",
        "isCount": True,
    },
    "customer_messages": {
        "title": "Customer Messages Dispatched",
        "formula": "Total dispatches targeting Customers (All / First-Time / Repeat / VIP)",
        "isCount": True,
    },
    "partner_messages": {
        "title": "Partner Store Messages Dispatched",
        "formula": "Total notifications & operational alerts sent to Laundromat Partners",
        "isCount": True,
    },
    "rider_messages": {
        "title": "Captain / Fleet Messages Dispatched",
        "formula": "Total route surges, COD notices & updates sent to Riders",
        "isCount": True,
    },
    "offers_announcements": {
        "title": "Offers, Promotions & Announcements",
        "formula": "Promotional offers, coupon blasts & platform announcements",
        "isCount": True,
    },
    "delivery_health": {
        "title": "Campaign Delivery & Failures",
        "formula": "Overall campaign & gateway delivery efficiency across dispatched items",
        "isCount": False,
    },
}


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def today_ist_str() -> str:
    return datetime.now(IST).strftime("%Y-%m-%d")


def to_ist_date(ts: Any) -> str:
    raw = str(ts or "").strip()
    if not raw:
        return ""
    try:
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(IST).strftime("%Y-%m-%d")
    except Exception:
        return raw[:10]


def _timeframe_bounds_ist(
    timeframe: str = "all",
    date_from: str = "",
    date_to: str = "",
) -> Tuple[Optional[str], Optional[str]]:
    today = datetime.now(IST).date()
    tf = (timeframe or "all").strip().lower()
    if tf == "today":
        s = today.isoformat()
        return s, s
    if tf == "yesterday":
        y = (today - timedelta(days=1)).isoformat()
        return y, y
    if tf == "7d":
        return (today - timedelta(days=6)).isoformat(), today.isoformat()
    if tf == "30d":
        return (today - timedelta(days=29)).isoformat(), today.isoformat()
    if tf == "this_month":
        return today.replace(day=1).isoformat(), today.isoformat()
    if tf == "custom" or date_from or date_to:
        return (date_from or None), (date_to or None)
    return None, None


def extract_admin_actor(user: Any) -> Dict[str, str]:
    """Return full authenticated Admin operator identity for immutable audit logs."""
    if user is None:
        return {"id": "system", "name": "System Automation", "email": "", "role": "system"}
    uid = str(getattr(user, "id", "") or getattr(user, "_id", "") or "admin")
    name = (
        getattr(user, "display_name", None)
        or getattr(user, "full_name", None)
        or getattr(user, "name", None)
        or getattr(user, "email", None)
        or "Admin"
    )
    email = str(getattr(user, "email", "") or "").strip()
    role_obj = getattr(user, "role", "admin")
    role_str = str(getattr(role_obj, "value", role_obj) or "admin")
    return {
        "id": uid,
        "name": str(name).strip(),
        "email": email,
        "role": role_str,
    }


def _norm_phone(raw: Any) -> str:
    digits = "".join(ch for ch in str(raw or "") if ch.isdigit())
    return digits[-10:] if len(digits) >= 10 else digits


def _is_synthetic_record(name: str, email: str, oid: str = "") -> bool:
    low_n = name.lower()
    low_e = email.lower()
    low_id = oid.lower()
    return (
        "test customer" in low_n
        or "qp-8bd3" in low_id
        or low_e.endswith("@test.invalid")
    )


async def _load_unified_entities() -> Tuple[
    List[Dict[str, Any]],
    List[Dict[str, Any]],
    List[Dict[str, Any]],
]:
    """Load real Customers, Partners & Riders enriched with order counts, city, pincode & zone."""
    users_task = database.find_many("users", {}, limit=3000)
    partners_task = database.find_many("partner_profiles", {}, limit=1500)
    riders_task = database.find_many("rider_profiles", {}, limit=1500)
    orders_task = database.find_many("customer_orders", {}, limit=5000)
    memberships_task = database.find_many("user_memberships", {}, limit=1500)

    users, partners, riders, orders, memberships = await asyncio.gather(
        users_task,
        partners_task,
        riders_task,
        orders_task,
        memberships_task,
        return_exceptions=True,
    )

    users = users if isinstance(users, list) else []
    partners = partners if isinstance(partners, list) else []
    riders = riders if isinstance(riders, list) else []
    orders = orders if isinstance(orders, list) else []
    memberships = memberships if isinstance(memberships, list) else []

    active_vip_uids = {
        str(m.get("userId") or m.get("user_id") or "")
        for m in memberships
        if str(m.get("status") or "").lower() in ("active", "trialing")
    }

    # Pre-aggregate Customer order history (excluding Cancelled synthetic entries)
    cust_stats: Dict[str, Dict[str, Any]] = {}
    for o in orders:
        oid = str(o.get("_id") or o.get("id") or "")
        if "qp-8bd3" in oid.lower():
            continue
        cid = str(o.get("customerId") or o.get("userId") or o.get("user_id") or "").strip()
        cphone = _norm_phone(o.get("customerPhone") or o.get("phone"))
        key = cid or cphone
        if not key:
            continue

        entry = cust_stats.setdefault(key, {
            "orders": 0,
            "completed": 0,
            "spend": 0.0,
            "lastOrderAt": "",
            "city": "",
            "pincode": "",
            "area": "",
        })
        st = str(o.get("status") or "").lower()
        created = str(o.get("createdAt") or o.get("created_at") or "")
        if st not in ("cancelled", "rejected"):
            entry["orders"] += 1
            totals = o.get("totals") or {}
            amt = float(totals.get("grandTotal") or o.get("grandTotal") or o.get("totalAmount") or 0.0)
            if st == "delivered":
                entry["completed"] += 1
                entry["spend"] += amt

        if created >= entry["lastOrderAt"]:
            entry["lastOrderAt"] = created
            addr = o.get("pickupAddress") or o.get("deliveryAddress") or o.get("address") or {}
            if isinstance(addr, dict):
                if addr.get("city"):
                    entry["city"] = str(addr.get("city") or "").strip()
                if addr.get("pincode") or addr.get("pinCode") or addr.get("postalCode"):
                    entry["pincode"] = str(addr.get("pincode") or addr.get("pinCode") or addr.get("postalCode") or "").strip()
                if addr.get("area") or addr.get("locality") or addr.get("line1"):
                    entry["area"] = str(addr.get("area") or addr.get("locality") or addr.get("line1") or "").strip()
            if not entry["city"] and o.get("city"):
                entry["city"] = str(o.get("city") or "").strip()

        if cphone and cphone != key:
            cust_stats.setdefault(cphone, entry)

    cutoff_30d = (datetime.now(timezone.utc) - timedelta(days=30)).isoformat()

    customers_out: List[Dict[str, Any]] = []
    seen_cust_ids = set()
    user_by_id: Dict[str, Dict[str, Any]] = {}

    for u in users:
        uid = str(u.get("_id") or u.get("id") or "").strip()
        if not uid:
            continue
        user_by_id[uid] = u
        role = str(u.get("role") or "customer").lower()
        if role != "customer":
            continue
        if uid in seen_cust_ids:
            continue
        seen_cust_ids.add(uid)

        name = str(u.get("display_name") or u.get("name") or u.get("fullName") or "Customer").strip()
        email = str(u.get("email") or "").strip().lower()
        phone = str(u.get("phone") or "").strip()
        if _is_synthetic_record(name, email, uid):
            continue

        norm_ph = _norm_phone(phone)
        stat = cust_stats.get(uid) or (cust_stats.get(norm_ph) if norm_ph else None) or {}
        addr = u.get("address") if isinstance(u.get("address"), dict) else {}
        city = str(u.get("city") or addr.get("city") or stat.get("city") or "").strip()
        pincode = str(
            u.get("pincode") or u.get("pinCode") or addr.get("pincode") or addr.get("pinCode") or stat.get("pincode") or ""
        ).strip()
        area = str(
            u.get("area") or addr.get("area") or addr.get("locality") or stat.get("area") or ""
        ).strip()

        order_cnt = int(stat.get("orders") or 0)
        spend = round(float(stat.get("spend") or 0.0), 2)
        last_order = str(stat.get("lastOrderAt") or "")
        is_vip = uid in active_vip_uids or bool(u.get("isVip")) or order_cnt >= 5 or spend >= 2000
        if order_cnt == 0:
            cust_type = "zero_orders"
        elif order_cnt == 1:
            cust_type = "first_time"
        else:
            cust_type = "repeat_customers"

        is_dormant = bool(
            (order_cnt > 0 and last_order and last_order < cutoff_30d)
            or (order_cnt == 0 and str(u.get("createdAt") or u.get("created_at") or "") < cutoff_30d)
        )

        customers_out.append({
            "id": uid,
            "entityId": uid,
            "role": "customer",
            "name": name,
            "email": email,
            "phone": phone,
            "city": city,
            "pincode": pincode,
            "area": area,
            "status": str(u.get("status") or "Active"),
            "orderCount": order_cnt,
            "totalSpent": spend,
            "customerType": cust_type,
            "isVip": is_vip,
            "isDormant": is_dormant,
            "lastOrderAt": last_order,
        })

    # Partners
    partners_out: List[Dict[str, Any]] = []
    seen_partners = set()
    for p in partners:
        pid = str(p.get("partnerId") or p.get("_id") or p.get("id") or "").strip()
        uid = str(p.get("userId") or pid).strip()
        if not pid or pid in seen_partners:
            continue
        seen_partners.add(pid)
        u_rec = user_by_id.get(uid) or {}
        name = str(p.get("businessName") or p.get("shopName") or p.get("ownerName") or "Partner Store").strip()
        email = str(p.get("email") or p.get("storeEmail") or u_rec.get("email") or "").strip().lower()
        phone = str(p.get("phone") or p.get("ownerPhone") or u_rec.get("phone") or "").strip()
        city = str(p.get("city") or u_rec.get("city") or "").strip()
        pincode = str(p.get("pincode") or p.get("pinCode") or p.get("zip") or "").strip()
        area = str(p.get("zone") or p.get("area") or p.get("address") or "").strip()
        kyc = str(p.get("kycStatus") or ("verified" if p.get("isVerified") else "pending")).lower()
        fleet_mode = str(p.get("fleetMode") or p.get("deliveryMode") or "quickpress_fleet").lower()
        gst_type = str(p.get("gstRegistrationType") or ("regular" if p.get("gstin") else "unregistered")).lower()

        partners_out.append({
            "id": uid or pid,
            "entityId": pid,
            "partnerId": pid,
            "role": "partner",
            "name": name,
            "ownerName": str(p.get("ownerName") or ""),
            "email": email,
            "phone": phone,
            "city": city,
            "pincode": pincode,
            "area": area,
            "status": str(p.get("status") or ("Active" if p.get("isActive", True) else "Paused")),
            "kycStatus": kyc,
            "fleetMode": fleet_mode,
            "gstType": gst_type,
        })

    # Partner fallback from users collection if no profile
    for u in users:
        if str(u.get("role") or "").lower() != "partner":
            continue
        uid = str(u.get("_id") or u.get("id") or "").strip()
        if any(p["id"] == uid or p["partnerId"] == uid for p in partners_out):
            continue
        partners_out.append({
            "id": uid,
            "entityId": uid,
            "partnerId": uid,
            "role": "partner",
            "name": str(u.get("display_name") or u.get("name") or "Partner Store"),
            "ownerName": str(u.get("display_name") or ""),
            "email": str(u.get("email") or "").strip().lower(),
            "phone": str(u.get("phone") or "").strip(),
            "city": str(u.get("city") or "").strip(),
            "pincode": str(u.get("pincode") or u.get("pinCode") or "").strip(),
            "area": str(u.get("area") or "").strip(),
            "status": str(u.get("status") or "Active"),
            "kycStatus": "pending",
            "fleetMode": "quickpress_fleet",
            "gstType": "unregistered",
        })

    # Riders
    riders_out: List[Dict[str, Any]] = []
    seen_riders = set()
    for r in riders:
        rid = str(r.get("riderId") or r.get("_id") or r.get("id") or "").strip()
        uid = str(r.get("userId") or rid).strip()
        if not rid or rid in seen_riders:
            continue
        seen_riders.add(rid)
        u_rec = user_by_id.get(uid) or {}
        name = str(r.get("fullName") or r.get("name") or u_rec.get("display_name") or "Delivery Captain").strip()
        email = str(r.get("email") or u_rec.get("email") or "").strip().lower()
        phone = str(r.get("phone") or u_rec.get("phone") or "").strip()
        city = str(r.get("city") or u_rec.get("city") or "").strip()
        pincode = str(r.get("pincode") or r.get("pinCode") or "").strip()
        area = str(r.get("zone") or r.get("area") or r.get("address") or "").strip()
        fleet_type = "own_fleet" if r.get("partnerId") or str(r.get("fleetType") or "").lower() == "own_fleet" else "captain"
        kyc = str(r.get("kycStatus") or r.get("status") or "pending").lower()

        riders_out.append({
            "id": uid or rid,
            "entityId": rid,
            "riderId": rid,
            "role": "rider",
            "name": name,
            "email": email,
            "phone": phone,
            "city": city,
            "pincode": pincode,
            "area": area,
            "status": str(r.get("status") or "Active"),
            "kycStatus": kyc,
            "fleetType": fleet_type,
            "isOnline": bool(r.get("isOnline")),
            "codFloat": float(r.get("codFloat") or r.get("cashInHand") or 0.0),
        })

    for u in users:
        if str(u.get("role") or "").lower() != "rider":
            continue
        uid = str(u.get("_id") or u.get("id") or "").strip()
        if any(r["id"] == uid or r["riderId"] == uid for r in riders_out):
            continue
        riders_out.append({
            "id": uid,
            "entityId": uid,
            "riderId": uid,
            "role": "rider",
            "name": str(u.get("display_name") or u.get("name") or "Delivery Captain"),
            "email": str(u.get("email") or "").strip().lower(),
            "phone": str(u.get("phone") or "").strip(),
            "city": str(u.get("city") or "").strip(),
            "pincode": str(u.get("pincode") or u.get("pinCode") or "").strip(),
            "area": str(u.get("area") or "").strip(),
            "status": str(u.get("status") or "Active"),
            "kycStatus": "pending",
            "fleetType": "captain",
            "isOnline": False,
            "codFloat": 0.0,
        })

    return customers_out, partners_out, riders_out


def _normalize_audiences(audience: Optional[str], audiences: Optional[List[str]]) -> List[str]:
    selected: List[str] = []
    if audiences:
        for item in audiences:
            low = str(item or "").strip().lower().rstrip("s")
            if low in ("all", "everyone", "all_user"):
                return ["customer", "partner", "rider"]
            if low in ("all_customer", "customer", "repeat_customer", "inactive_customer", "first_time", "zero_order"):
                selected.append("customer")
            elif low in ("all_partner", "partner"):
                selected.append("partner")
            elif low in ("all_rider", "rider", "captain"):
                selected.append("rider")
    if not selected and audience:
        low = str(audience).strip().lower().rstrip("s")
        if low in ("all", "everyone", "all_user", "all_three"):
            return ["customer", "partner", "rider"]
        if "customer" in low or low in ("vip", "repeat", "first_time", "dormant", "inactive"):
            selected.append("customer")
        elif "partner" in low:
            selected.append("partner")
        elif "rider" in low or "captain" in low:
            selected.append("rider")
    return list(dict.fromkeys(selected)) or ["customer", "partner", "rider"]


async def resolve_messaging_recipients(
    *,
    audience: Optional[str] = "all",
    audiences: Optional[List[str]] = None,
    recipient_ids: Optional[List[str]] = None,
    city: str = "all",
    pincode: str = "all",
    area: str = "all",
    customer_type: str = "all",
    partner_type: str = "all",
    rider_type: str = "all",
    search: str = "",
    require_email: bool = False,
    require_phone: bool = False,
    limit: int = 500,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """Resolve filtered, searched, or explicitly chosen recipients across Customers, Partners & Riders."""
    customers, partners, riders = await _load_unified_entities()

    roles = _normalize_audiences(audience, audiences)
    target_ids = {str(rid).strip() for rid in (recipient_ids or []) if str(rid).strip()}
    city_l = (city or "all").strip().lower()
    pin_l = (pincode or "all").strip().lower()
    area_l = (area or "all").strip().lower()
    ctype_l = (customer_type or "all").strip().lower()
    ptype_l = (partner_type or "all").strip().lower()
    rtype_l = (rider_type or "all").strip().lower()
    q_l = (search or "").strip().lower()

    pool: List[Dict[str, Any]] = []
    if target_ids:
        # When explicit IDs are picked, scan across all three pools regardless of role dropdown
        pool = [*customers, *partners, *riders]
    else:
        if "customer" in roles:
            pool.extend(customers)
        if "partner" in roles:
            pool.extend(partners)
        if "rider" in roles:
            pool.extend(riders)

    matched: List[Dict[str, Any]] = []
    seen_keys = set()

    for ent in pool:
        eid = str(ent.get("id") or "")
        alt_id = str(ent.get("entityId") or "")
        phone = str(ent.get("phone") or "").strip()
        email = str(ent.get("email") or "").strip().lower()

        if target_ids:
            if not (eid in target_ids or alt_id in target_ids or (phone and phone in target_ids) or (email and email in target_ids)):
                continue

        if require_email and (not email or "@" not in email):
            continue
        if require_phone and len(_norm_phone(phone)) < 10:
            continue

        if not target_ids:
            from app.core.rbac_guard import get_active_staff_area_scope

            e_city = str(ent.get("city") or "").strip().lower()
            e_pin = str(ent.get("pincode") or "").strip().lower()
            e_area = str(ent.get("area") or "").strip().lower()

            all_cities_scope, allowed_cities_scope, _ = get_active_staff_area_scope()
            if not all_cities_scope and allowed_cities_scope:
                allowed_l = [c.strip().lower() for c in allowed_cities_scope if c.strip()]
                if not e_city or not any(ac in e_city for ac in allowed_l):
                    continue

            if city_l not in ("", "all"):
                if not e_city or city_l not in e_city:
                    continue
            if pin_l not in ("", "all"):
                if not e_pin or pin_l not in e_pin:
                    continue
            if area_l not in ("", "all"):
                if not (area_l in e_area or area_l in e_pin or area_l in e_city):
                    continue

            role = ent["role"]
            if role == "customer" and ctype_l not in ("", "all"):
                cnt = int(ent.get("orderCount") or 0)
                if ctype_l in ("zero_orders", "new_customers") and cnt != 0:
                    continue
                if ctype_l == "first_time" and cnt != 1:
                    continue
                if ctype_l in ("new_and_first", "new_or_first") and cnt > 1:
                    continue
                if ctype_l in ("repeat_customers", "repeat") and cnt < 2:
                    continue
                if ctype_l == "vip" and not ent.get("isVip"):
                    continue
                if ctype_l in ("dormant", "inactive_customers") and not ent.get("isDormant"):
                    continue

            if role == "partner" and ptype_l not in ("", "all"):
                kyc = str(ent.get("kycStatus") or "").lower()
                fl = str(ent.get("fleetMode") or "").lower()
                gst = str(ent.get("gstType") or "").lower()
                st = str(ent.get("status") or "").lower()
                if ptype_l == "active" and "active" not in st:
                    continue
                if ptype_l == "pending_kyc" and "pend" not in kyc:
                    continue
                if ptype_l == "own_fleet" and "own" not in fl:
                    continue
                if ptype_l == "qp_fleet" and "own" in fl:
                    continue
                if ptype_l == "gst_registered" and gst != "regular":
                    continue
                if ptype_l == "unregistered" and gst == "regular":
                    continue

            if role == "rider" and rtype_l not in ("", "all"):
                kyc = str(ent.get("kycStatus") or "").lower()
                fl = str(ent.get("fleetType") or "").lower()
                if rtype_l == "active" and "active" not in str(ent.get("status") or "").lower():
                    continue
                if rtype_l == "online" and not ent.get("isOnline"):
                    continue
                if rtype_l == "captain" and fl == "own_fleet":
                    continue
                if rtype_l == "own_fleet" and fl != "own_fleet":
                    continue
                if rtype_l == "pending_kyc" and "pend" not in kyc:
                    continue
                if rtype_l == "cod_alert" and float(ent.get("codFloat") or 0) <= 0:
                    continue

        if q_l:
            hay = " ".join([
                str(ent.get("name") or ""),
                eid,
                alt_id,
                phone,
                email,
                str(ent.get("city") or ""),
                str(ent.get("pincode") or ""),
                str(ent.get("area") or ""),
            ]).lower()
            if q_l not in hay:
                continue

        dedupe_key = f"{ent['role']}:{email or eid or phone}"
        if dedupe_key in seen_keys:
            continue
        seen_keys.add(dedupe_key)
        matched.append(ent)

    role_counts = {
        "customer": sum(1 for m in matched if m["role"] == "customer"),
        "partner": sum(1 for m in matched if m["role"] == "partner"),
        "rider": sum(1 for m in matched if m["role"] == "rider"),
    }
    facets = {
        "cities": sorted({str(e.get("city") or "").strip() for e in [*customers, *partners, *riders] if str(e.get("city") or "").strip()}),
        "pincodes": sorted({str(e.get("pincode") or "").strip() for e in [*customers, *partners, *riders] if str(e.get("pincode") or "").strip()}),
    }

    return matched[:limit], {
        "totalMatched": len(matched),
        "roleCounts": role_counts,
        "facets": facets,
    }


async def get_real_area_summary() -> List[Dict[str, Any]]:
    """Compute real live user, partner, rider & campaign counts per City/Pincode (zero mock cities)."""
    customers, partners, riders = await _load_unified_entities()
    cities_docs = await database.find_many("cities", {}, limit=200) or []
    campaigns = await database.find_many("admin_notification_campaigns", {}, limit=1000) or []

    by_city: Dict[str, Dict[str, Any]] = {}

    def _ensure_city(name: str, status: str = "Active") -> Dict[str, Any]:
        clean = name.strip()
        key = clean.lower()
        if key not in by_city:
            by_city[key] = {
                "city": clean,
                "status": status,
                "customersCount": 0,
                "partnersCount": 0,
                "ridersCount": 0,
                "userBase": 0,
                "pincodes": set(),
                "campaignsCount": 0,
                "totalDispatched": 0,
                "lastActive": "—",
            }
        return by_city[key]

    for c in cities_docs:
        cname = str(c.get("city") or c.get("name") or "").strip()
        if cname:
            entry = _ensure_city(cname, str(c.get("status") or "Live"))
            for pin in (c.get("pincodes") or []):
                if str(pin).strip():
                    entry["pincodes"].add(str(pin).strip())

    for group, field in ((customers, "customersCount"), (partners, "partnersCount"), (riders, "ridersCount")):
        for item in group:
            cname = str(item.get("city") or "").strip() or "Unassigned Area"
            entry = _ensure_city(cname)
            entry[field] += 1
            entry["userBase"] += 1
            if item.get("pincode"):
                entry["pincodes"].add(str(item["pincode"]).strip())

    for camp in campaigns:
        ccity = str(camp.get("city") or "").strip()
        sent = int(camp.get("sentCount") or camp.get("targetCount") or 0)
        ts = str(camp.get("createdAt") or "")[:10]
        if ccity and ccity.lower() != "all":
            entry = _ensure_city(ccity)
            entry["campaignsCount"] += 1
            entry["totalDispatched"] += sent
            if ts and (entry["lastActive"] == "—" or ts > entry["lastActive"]):
                entry["lastActive"] = ts

    rows = []
    for entry in by_city.values():
        pins = sorted(entry["pincodes"])
        rows.append({
            "city": entry["city"],
            "status": entry["status"],
            "customersCount": entry["customersCount"],
            "partnersCount": entry["partnersCount"],
            "ridersCount": entry["ridersCount"],
            "userBase": entry["userBase"],
            "pincodes": pins,
            "campaignsCount": entry["campaignsCount"],
            "totalDispatched": entry["totalDispatched"],
            "lastActive": entry["lastActive"],
        })
    rows.sort(key=lambda r: (r["city"] == "Unassigned Area", -r["userBase"], r["city"]))
    return rows


async def record_messaging_activity_log(
    *,
    actor: Dict[str, str],
    channel_group: str,
    action_type: str,
    category: str,
    audiences: List[str],
    title: str,
    message_preview: str,
    city: str = "all",
    pincode: str = "all",
    area: str = "all",
    customer_type: str = "all",
    partner_type: str = "all",
    rider_type: str = "all",
    recipient_count: int = 0,
    delivered_count: int = 0,
    failed_count: int = 0,
    recipient_samples: Optional[List[str]] = None,
    metadata: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Record an immutable audit entry tracking which Admin operator sent any broadcast/email."""
    log_id = f"msglog-{uuid.uuid4().hex[:10]}"
    now = now_iso()

    target_bits: List[str] = []
    if len(audiences) >= 3:
        target_bits.append("All (Customers + Partners + Riders)")
    else:
        target_bits.append(", ".join(a.capitalize() + "s" for a in audiences))
    if city and city.lower() != "all":
        target_bits.append(f"City: {city}")
    if pincode and pincode.lower() != "all":
        target_bits.append(f"PIN: {pincode}")
    if area and area.lower() != "all":
        target_bits.append(f"Area: {area}")
    if customer_type and customer_type.lower() != "all":
        target_bits.append(f"Customer: {customer_type}")
    if partner_type and partner_type.lower() != "all":
        target_bits.append(f"Partner: {partner_type}")
    if rider_type and rider_type.lower() != "all":
        target_bits.append(f"Rider: {rider_type}")

    doc = {
        "_id": log_id,
        "id": log_id,
        "channelGroup": channel_group,
        "actionType": action_type,
        "category": category,
        "audiences": audiences,
        "targetSummary": " · ".join(target_bits),
        "city": city,
        "pincode": pincode,
        "area": area,
        "customerType": customer_type,
        "partnerType": partner_type,
        "riderType": rider_type,
        "title": title,
        "messagePreview": (message_preview or "")[:180],
        "recipientCount": int(recipient_count),
        "deliveredCount": int(delivered_count),
        "failedCount": int(failed_count),
        "recipientSamples": list(recipient_samples or [])[:8],
        "sentById": actor.get("id") or "admin",
        "sentByName": actor.get("name") or "Admin",
        "sentByEmail": actor.get("email") or "",
        "sentByRole": actor.get("role") or "admin",
        "metadata": metadata or {},
        "createdAt": now,
    }
    try:
        await database.insert_one(ACTIVITY_LOG_COLLECTION, doc)
    except Exception:
        pass
    return doc


async def list_messaging_activity_logs(
    *,
    channel_group: Optional[str] = None,
    audience: str = "all",
    category: str = "all",
    q: str = "",
    timeframe: str = "all",
    date_from: str = "",
    date_to: str = "",
    limit: int = 200,
) -> List[Dict[str, Any]]:
    docs = await database.find_many(ACTIVITY_LOG_COLLECTION, {}, limit=1500) or []
    start_ist, end_ist = _timeframe_bounds_ist(timeframe, date_from, date_to)
    aud_l = (audience or "all").strip().lower().rstrip("s")
    cat_l = (category or "all").strip().lower()
    q_l = (q or "").strip().lower()

    out: List[Dict[str, Any]] = []
    for d in docs:
        if channel_group and str(d.get("channelGroup") or "").lower() != channel_group.lower():
            continue
        dt_ist = to_ist_date(d.get("createdAt"))
        if start_ist and dt_ist and dt_ist < start_ist:
            continue
        if end_ist and dt_ist and dt_ist > end_ist:
            continue
        if aud_l not in ("", "all"):
            auds = [str(a).lower().rstrip("s") for a in (d.get("audiences") or [])]
            if aud_l not in auds and aud_l not in str(d.get("targetSummary") or "").lower():
                continue
        if cat_l not in ("", "all"):
            if cat_l not in str(d.get("category") or "").lower():
                continue
        if q_l:
            hay = " ".join([
                str(d.get("title") or ""),
                str(d.get("messagePreview") or ""),
                str(d.get("sentByName") or ""),
                str(d.get("sentByEmail") or ""),
                str(d.get("targetSummary") or ""),
                str(d.get("city") or ""),
                str(d.get("pincode") or ""),
                " ".join(d.get("recipientSamples") or []),
            ]).lower()
            if q_l not in hay:
                continue
        out.append(d)

    out.sort(key=lambda x: str(x.get("createdAt") or ""), reverse=True)
    return out[:limit]


async def build_notifications_command_dataset(
    *,
    timeframe: str = "all",
    date_from: str = "",
    date_to: str = "",
    audience: str = "all",
    category: str = "all",
    city: str = "all",
    q: str = "",
) -> Dict[str, Any]:
    """Build complete Eyris Notifications Hub dataset: KPIs, Campaigns, Area Stats, & Sender Activity Log."""
    campaigns_raw = await database.find_many("admin_notification_campaigns", {}, limit=1000) or []
    activity_raw = await list_messaging_activity_logs(channel_group="notification", limit=500)
    wa_logs = await database.find_many("whatsapp_logs", {}, limit=500) or []
    sms_logs = await database.find_many("sms_logs", {}, limit=500) or []
    area_stats = await get_real_area_summary()

    start_ist, end_ist = _timeframe_bounds_ist(timeframe, date_from, date_to)
    today_ist = today_ist_str()
    aud_l = (audience or "all").strip().lower().rstrip("s")
    cat_l = (category or "all").strip().lower()
    city_l = (city or "all").strip().lower()
    q_l = (q or "").strip().lower()

    # Backfill synthetic sender display on older legacy campaigns without sentByName
    act_by_title_min: Dict[str, Dict[str, Any]] = {}
    for a in activity_raw:
        k = f"{str(a.get('title') or '')}__{str(a.get('createdAt') or '')[:16]}"
        act_by_title_min[k] = a

    filtered_campaigns: List[Dict[str, Any]] = []
    for c in campaigns_raw:
        dt_ist = to_ist_date(c.get("createdAt"))
        if start_ist and dt_ist and dt_ist < start_ist:
            continue
        if end_ist and dt_ist and dt_ist > end_ist:
            continue

        c_aud = str(c.get("audience") or "All Users").lower()
        if aud_l not in ("", "all"):
            if aud_l == "customer" and "customer" not in c_aud and "all" not in c_aud:
                continue
            if aud_l == "partner" and "partner" not in c_aud and "all" not in c_aud:
                continue
            if aud_l == "rider" and "rider" not in c_aud and "captain" not in c_aud and "all" not in c_aud:
                continue

        c_cat = str(c.get("category") or "Promotional").lower()
        if cat_l not in ("", "all") and cat_l not in c_cat:
            continue

        c_city = str(c.get("city") or "all").lower()
        if city_l not in ("", "all") and c_city != "all" and city_l not in c_city:
            continue

        if q_l:
            hay = " ".join([
                str(c.get("title") or ""),
                str(c.get("message") or ""),
                str(c.get("audience") or ""),
                str(c.get("city") or ""),
                str(c.get("pincode") or ""),
                str(c.get("sentByName") or ""),
                str(c.get("couponCode") or ""),
            ]).lower()
            if q_l not in hay:
                continue

        k = f"{str(c.get('title') or '')}__{str(c.get('createdAt') or '')[:16]}"
        act_match = act_by_title_min.get(k) or {}
        enriched = dict(c)
        enriched["id"] = str(c.get("id") or c.get("_id") or "")
        enriched["sentByName"] = c.get("sentByName") or act_match.get("sentByName") or "Admin Panel"
        enriched["sentByEmail"] = c.get("sentByEmail") or act_match.get("sentByEmail") or ""
        enriched["sentByRole"] = c.get("sentByRole") or act_match.get("sentByRole") or "admin"
        filtered_campaigns.append(enriched)

    filtered_campaigns.sort(key=lambda x: str(x.get("createdAt") or ""), reverse=True)

    today_sent = sum(
        int(c.get("sentCount") or c.get("targetCount") or 1)
        for c in campaigns_raw
        if to_ist_date(c.get("createdAt")) == today_ist
    ) + sum(1 for w in wa_logs if to_ist_date(w.get("createdAt")) == today_ist) + sum(
        1 for s in sms_logs if to_ist_date(s.get("createdAt")) == today_ist
    )

    cust_sent = sum(
        int(c.get("sentCount") or 1)
        for c in filtered_campaigns
        if "customer" in str(c.get("audience") or "").lower() or "all" in str(c.get("audience") or "").lower()
    )
    partner_sent = sum(
        int(c.get("sentCount") or 1)
        for c in filtered_campaigns
        if "partner" in str(c.get("audience") or "").lower() or "all" in str(c.get("audience") or "").lower()
    )
    rider_sent = sum(
        int(c.get("sentCount") or 1)
        for c in filtered_campaigns
        if "rider" in str(c.get("audience") or "").lower() or "captain" in str(c.get("audience") or "").lower() or "all" in str(c.get("audience") or "").lower()
    )
    offers_announcements = sum(
        1
        for c in filtered_campaigns
        if any(tok in str(c.get("category") or "").lower() for tok in ("promo", "offer", "announce"))
    )

    total_sent_items = sum(int(c.get("sentCount") or 0) for c in filtered_campaigns)
    total_delivered_items = sum(int(c.get("deliveredCount") or c.get("sentCount") or 0) for c in filtered_campaigns)
    wa_failed = sum(1 for w in wa_logs if str(w.get("status") or "").lower() == "failed")
    sms_failed = sum(1 for s in sms_logs if str(s.get("status") or "").lower() == "failed")
    failed_total = wa_failed + sms_failed
    delivery_rate = round(
        (total_delivered_items / max(1, total_delivered_items + failed_total)) * 100, 1
    ) if (total_delivered_items + failed_total) > 0 else 100.0

    # Daily chart series (last 7 days or matching window)
    day_buckets: Dict[str, Dict[str, int]] = {}
    for c in filtered_campaigns:
        d = to_ist_date(c.get("createdAt")) or today_ist
        b = day_buckets.setdefault(d, {"date": d, "campaigns": 0, "recipients": 0})
        b["campaigns"] += 1
        b["recipients"] += int(c.get("sentCount") or 1)
    daily_series = [day_buckets[k] for k in sorted(day_buckets.keys())][-14:]

    # Category distribution
    cat_counts: Dict[str, int] = {}
    for c in filtered_campaigns:
        cat_label = str(c.get("category") or "Promotional")
        cat_counts[cat_label] = cat_counts.get(cat_label, 0) + int(c.get("sentCount") or 1)

    customers_list, partners_list, riders_list = await _load_unified_entities()

    return {
        "ok": True,
        "todayIst": today_ist,
        "summary": {
            "todaySent": today_sent,
            "customerMessages": cust_sent,
            "partnerMessages": partner_sent,
            "riderMessages": rider_sent,
            "offersAndAnnouncements": offers_announcements,
            "deliveryRate": delivery_rate,
            "failedCount": failed_total,
            "totalCampaigns": len(filtered_campaigns),
            "totalReached": total_sent_items,
            "audienceDirectoryCounts": {
                "customers": len(customers_list),
                "partners": len(partners_list),
                "riders": len(riders_list),
                "firstTimeCustomers": sum(1 for c in customers_list if c["customerType"] == "first_time"),
                "repeatCustomers": sum(1 for c in customers_list if c["customerType"] == "repeat_customers"),
            },
        },
        "charts": {
            "dailySeries": daily_series,
            "categoryDistribution": [{"label": k, "value": v} for k, v in sorted(cat_counts.items(), key=lambda kv: -kv[1])],
        },
        "campaigns": filtered_campaigns,
        "activityLogs": activity_raw,
        "areaStats": area_stats,
        "facets": {
            "cities": [a["city"] for a in area_stats if a["city"] != "Unassigned Area"],
            "pincodes": sorted({pin for a in area_stats for pin in a.get("pincodes", [])}),
        },
    }


COMMUNICATIONS_KPI_META: Dict[str, Dict[str, Any]] = {
    "today_sent": {
        "title": "Today Dispatched Messages (IST)",
        "formula": "Push, WhatsApp, SMS & Emails sent today in IST for this role",
        "isCount": True,
    },
    "push_messages": {
        "title": "Push & In-App Alerts Sent",
        "formula": "Total Push & In-App recipients reached in selected timeframe",
        "isCount": True,
    },
    "wa_sms_messages": {
        "title": "WhatsApp & SMS Sent",
        "formula": "Direct and cohort WhatsApp Cloud API + SMS messages sent in scope",
        "isCount": True,
    },
    "email_messages": {
        "title": "Emails Dispatched",
        "formula": "Direct, Offer, Notice, Alert & Agreement emails dispatched in scope",
        "isCount": True,
    },
    "delivery_health": {
        "title": "Delivery Success Rate",
        "formula": "Percentage of attempted messages delivered cleanly without gateway errors",
        "isCount": False,
    },
    "reachable_profiles": {
        "title": "Verified Profiles Reachable",
        "formula": "Profiles in this role matching active filters with phone or email on record",
        "isCount": True,
    },
}


def _extract_doc_roles(doc: Dict[str, Any]) -> set[str]:
    roles: set[str] = set()
    meta = doc.get("metadata") if isinstance(doc.get("metadata"), dict) else {}
    raw_items: List[str] = []
    for key in ("audience", "role"):
        if doc.get(key):
            raw_items.append(str(doc[key]))
        if meta.get(key):
            raw_items.append(str(meta[key]))
    for a in (doc.get("audiences") or meta.get("audiences") or []):
        if a:
            raw_items.append(str(a))

    for raw in raw_items:
        low = raw.strip().lower()
        if not low:
            continue
        if low in ("all", "all users", "all roles", "everyone"):
            roles.add("all")
        if "customer" in low or low in ("first_time", "repeat_customers", "inactive_customers", "zero_orders", "vip"):
            roles.add("customer")
        if "partner" in low or "merchant" in low or "store" in low:
            roles.add("partner")
        if "rider" in low or "captain" in low or "fleet" in low:
            roles.add("rider")
    return roles


def _doc_matches_role(
    doc: Dict[str, Any],
    target_role: str,
    role_phones: set[str],
    role_emails: set[str],
    other_phones: set[str],
    other_emails: set[str],
) -> bool:
    doc_roles = _extract_doc_roles(doc)
    if doc_roles:
        if "all" in doc_roles or target_role in doc_roles:
            return True
        return False

    # Fallback attribution for legacy SMS / WhatsApp records without explicit audience tag
    phone = _norm_phone(doc.get("toPhone"))
    email = str(doc.get("recipient") or "").strip().lower()
    if phone and phone in role_phones:
        return True
    if email and email in role_emails:
        return True
    if phone and phone in other_phones:
        return False
    if email and email in other_emails:
        return False

    tpl = str(doc.get("templateName") or "").lower()
    meta = doc.get("metadata") if isinstance(doc.get("metadata"), dict) else {}
    purpose = str(meta.get("purpose") or "").lower()
    if "rider" in tpl or "captain" in tpl or "cod" in purpose or "captain" in purpose:
        return target_role == "rider"
    if "partner" in tpl or "store" in tpl or "partner" in purpose:
        return target_role == "partner"
    return target_role == "customer"


async def build_role_communication_desk(
    role: str,
    *,
    timeframe: str = "all",
    date_from: str = "",
    date_to: str = "",
    city: str = "all",
    pincode: str = "all",
    segment: str = "all",
    channel: str = "all",
    status_filter: str = "all",
    q: str = "",
) -> Dict[str, Any]:
    """Build strictly role-isolated data, directory, KPIs & delivery tracker for Customer / Partner / Rider."""
    clean_role = role.strip().lower()
    if clean_role == "fleet":
        clean_role = "rider"
    if clean_role not in ("customer", "partner", "rider"):
        clean_role = "customer"

    (customers_list, partners_list, riders_list), campaigns_raw, wa_raw, sms_raw, email_raw = (
        await asyncio.gather(
            _load_unified_entities(),
            database.find_many("admin_notification_campaigns", {}, limit=1000),
            database.find_many("whatsapp_logs", {}, limit=1000),
            database.find_many("sms_logs", {}, limit=1000),
            database.find_many("email_logs", {}, limit=1500),
        )
    )

    campaigns_raw = campaigns_raw if isinstance(campaigns_raw, list) else []
    wa_raw = wa_raw if isinstance(wa_raw, list) else []
    sms_raw = sms_raw if isinstance(sms_raw, list) else []
    email_raw = email_raw if isinstance(email_raw, list) else []

    pools = {
        "customer": customers_list,
        "partner": partners_list,
        "rider": riders_list,
    }
    target_pool = pools[clean_role]

    role_phones = {_norm_phone(x.get("phone")) for x in target_pool if _norm_phone(x.get("phone"))}
    role_emails = {str(x.get("email") or "").strip().lower() for x in target_pool if x.get("email")}
    other_phones: set[str] = set()
    other_emails: set[str] = set()
    for r_key, r_pool in pools.items():
        if r_key == clean_role:
            continue
        for item in r_pool:
            ph = _norm_phone(item.get("phone"))
            em = str(item.get("email") or "").strip().lower()
            if ph and ph not in role_phones:
                other_phones.add(ph)
            if em and em not in role_emails:
                other_emails.add(em)

    # Filter recipients strictly for this role
    city_l = (city or "all").strip().lower()
    pin_l = (pincode or "all").strip().lower()
    seg_l = (segment or "all").strip().lower()
    q_l = (q or "").strip().lower()

    from app.core.rbac_guard import get_active_staff_area_scope

    all_cities_scope, allowed_cities_scope, _ = get_active_staff_area_scope()
    allowed_l_scope = [c.strip().lower() for c in allowed_cities_scope if c.strip()] if (not all_cities_scope and allowed_cities_scope) else []

    filtered_recipients: List[Dict[str, Any]] = []
    facets_cities: set[str] = set()
    facets_pins: set[str] = set()

    for ent in target_pool:
        ec = str(ent.get("city") or "").strip()
        ep = str(ent.get("pincode") or "").strip()
        if allowed_l_scope:
            if not ec or not any(ac in ec.lower() for ac in allowed_l_scope):
                continue
        if ec:
            facets_cities.add(ec)
        if ep:
            facets_pins.add(ep)

        if city_l not in ("", "all") and (not ec or city_l not in ec.lower()):
            continue
        if pin_l not in ("", "all") and (not ep or pin_l not in ep.lower()):
            continue

        if seg_l not in ("", "all"):
            if clean_role == "customer":
                cnt = int(ent.get("orderCount") or 0)
                if seg_l == "zero_orders" and cnt != 0:
                    continue
                if seg_l == "first_time" and cnt != 1:
                    continue
                if seg_l == "repeat_customers" and cnt < 2:
                    continue
                if seg_l == "vip" and not ent.get("isVip"):
                    continue
                if seg_l == "dormant" and not ent.get("isDormant"):
                    continue
            elif clean_role == "partner":
                kyc = str(ent.get("kycStatus") or "").lower()
                fl = str(ent.get("fleetMode") or "").lower()
                st = str(ent.get("status") or "").lower()
                if seg_l == "active" and "active" not in st:
                    continue
                if seg_l == "pending_kyc" and "pend" not in kyc:
                    continue
                if seg_l == "own_fleet" and "own" not in fl:
                    continue
                if seg_l == "qp_fleet" and "own" in fl:
                    continue
            elif clean_role == "rider":
                kyc = str(ent.get("kycStatus") or "").lower()
                fl = str(ent.get("fleetType") or "").lower()
                st = str(ent.get("status") or "").lower()
                if seg_l == "active" and "active" not in st:
                    continue
                if seg_l == "online" and not ent.get("isOnline"):
                    continue
                if seg_l == "captain" and fl == "own_fleet":
                    continue
                if seg_l == "own_fleet" and fl != "own_fleet":
                    continue
                if seg_l == "pending_kyc" and "pend" not in kyc:
                    continue
                if seg_l == "cod_alert" and float(ent.get("codFloat") or 0) <= 0:
                    continue

        if q_l:
            hay = " ".join([
                str(ent.get("name") or ""),
                str(ent.get("id") or ""),
                str(ent.get("entityId") or ""),
                str(ent.get("email") or ""),
                str(ent.get("phone") or ""),
                ec,
                ep,
                str(ent.get("area") or ""),
            ]).lower()
            if q_l not in hay:
                continue

        filtered_recipients.append(ent)

    # Normalize & isolate Tracker events across Push, WhatsApp, SMS, Email
    tracker_all: List[Dict[str, Any]] = []

    for c in campaigns_raw:
        if not _doc_matches_role(c, clean_role, role_phones, role_emails, other_phones, other_emails):
            continue
        sent_cnt = int(c.get("sentCount") or c.get("targetCount") or 0)
        deliv_cnt = int(c.get("deliveredCount") or sent_cnt)
        st = str(c.get("status") or "Delivered")
        failed = 0 if st.lower() != "failed" else max(1, sent_cnt)
        target_parts = [str(c.get("audience") or clean_role.capitalize())]
        if c.get("city") and str(c.get("city")).lower() != "all":
            target_parts.append(str(c["city"]))
        if c.get("pincode") and str(c.get("pincode")).lower() != "all":
            target_parts.append(f"PIN {c['pincode']}")
        tracker_all.append({
            "id": str(c.get("id") or c.get("_id") or ""),
            "channel": "push",
            "category": str(c.get("category") or "Direct"),
            "title": str(c.get("title") or "Push Notification"),
            "messagePreview": str(c.get("message") or ""),
            "targetSummary": " · ".join(target_parts),
            "recipientSamples": list(c.get("recipientSamples") or []),
            "sentCount": sent_cnt,
            "deliveredCount": deliv_cnt,
            "failedCount": failed,
            "openCount": int(c.get("openedCount") or 0),
            "clickCount": int(c.get("clickedCount") or 0),
            "status": st,
            "sentByName": str(c.get("sentByName") or "Admin"),
            "sentByEmail": str(c.get("sentByEmail") or ""),
            "city": str(c.get("city") or ""),
            "createdAt": str(c.get("createdAt") or ""),
        })

    for w in wa_raw:
        if not _doc_matches_role(w, clean_role, role_phones, role_emails, other_phones, other_emails):
            continue
        st = str(w.get("status") or "sent")
        is_fail = st.lower() == "failed"
        tracker_all.append({
            "id": str(w.get("_id") or w.get("id") or w.get("messageId") or ""),
            "channel": "whatsapp",
            "category": str(w.get("templateName") or "WhatsApp"),
            "title": f"WhatsApp · {w.get('recipientName') or w.get('toPhone') or ''}".strip(),
            "messagePreview": str(w.get("messageBody") or ""),
            "targetSummary": str(w.get("toPhone") or ""),
            "recipientSamples": [str(w.get("recipientName") or w.get("toPhone") or "")],
            "sentCount": 1,
            "deliveredCount": 0 if is_fail else 1,
            "failedCount": 1 if is_fail else 0,
            "openCount": 1 if st.lower() == "read" else 0,
            "clickCount": 0,
            "status": st,
            "sentByName": str(w.get("sentByName") or (w.get("metadata") or {}).get("sentByName") or "System"),
            "sentByEmail": str(w.get("sentByEmail") or (w.get("metadata") or {}).get("sentByEmail") or ""),
            "city": "",
            "createdAt": str(w.get("createdAt") or ""),
        })

    for s in sms_raw:
        if not _doc_matches_role(s, clean_role, role_phones, role_emails, other_phones, other_emails):
            continue
        st = str(s.get("status") or "sent")
        is_fail = st.lower() == "failed"
        tracker_all.append({
            "id": str(s.get("_id") or s.get("id") or s.get("messageId") or ""),
            "channel": "sms",
            "category": str((s.get("metadata") or {}).get("purpose") or s.get("provider") or "SMS"),
            "title": f"SMS · {s.get('toPhone') or ''}",
            "messagePreview": str(s.get("message") or ""),
            "targetSummary": str(s.get("toPhone") or ""),
            "recipientSamples": [str(s.get("toPhone") or "")],
            "sentCount": 1,
            "deliveredCount": 0 if is_fail else 1,
            "failedCount": 1 if is_fail else 0,
            "openCount": 0,
            "clickCount": 0,
            "status": st,
            "sentByName": str(s.get("sentByName") or (s.get("metadata") or {}).get("sentByName") or "System"),
            "sentByEmail": str(s.get("sentByEmail") or (s.get("metadata") or {}).get("sentByEmail") or ""),
            "city": "",
            "createdAt": str(s.get("createdAt") or ""),
        })

    for e in email_raw:
        if not _doc_matches_role(e, clean_role, role_phones, role_emails, other_phones, other_emails):
            continue
        st = str(e.get("status") or "sent")
        is_fail = st.lower() == "failed"
        eid = str(e.get("_id") or e.get("id") or "")
        tracker_all.append({
            "id": eid,
            "emailId": eid,
            "channel": "email",
            "category": str(e.get("emailType") or e.get("category") or "Direct"),
            "title": str(e.get("subject") or "Email"),
            "messagePreview": str(e.get("plainText") or "")[:180],
            "targetSummary": f"{e.get('recipientName') or e.get('recipient') or ''} ({e.get('recipient') or ''})",
            "recipientSamples": [str(e.get("recipient") or "")],
            "sentCount": 1,
            "deliveredCount": 0 if is_fail else 1,
            "failedCount": 1 if is_fail else 0,
            "openCount": int(e.get("openCount") or (1 if e.get("opened") else 0)),
            "clickCount": int(e.get("clickCount") or (1 if e.get("clicked") else 0)),
            "status": st,
            "sentByName": str(e.get("sentByName") or "System"),
            "sentByEmail": str(e.get("sentByEmail") or e.get("sender") or ""),
            "city": str(e.get("city") or ""),
            "createdAt": str(e.get("createdAt") or ""),
        })

    # Apply timeframe, channel, status & search filters on tracker
    start_ist, end_ist = _timeframe_bounds_ist(timeframe, date_from, date_to)
    today_ist = today_ist_str()
    ch_l = (channel or "all").strip().lower()
    st_l = (status_filter or "all").strip().lower()

    # Role-wide today IST KPIs (unaffected by channel filter so Today card stays truthful)
    today_items = [t for t in tracker_all if to_ist_date(t.get("createdAt")) == today_ist]
    today_push = sum(int(t["sentCount"]) for t in today_items if t["channel"] == "push")
    today_wa_sms = sum(int(t["sentCount"]) for t in today_items if t["channel"] in ("whatsapp", "sms"))
    today_emails = sum(int(t["sentCount"]) for t in today_items if t["channel"] == "email")
    today_sent = today_push + today_wa_sms + today_emails

    tracker_filtered: List[Dict[str, Any]] = []
    for t in tracker_all:
        dt_ist = to_ist_date(t.get("createdAt"))
        if start_ist and dt_ist and dt_ist < start_ist:
            continue
        if end_ist and dt_ist and dt_ist > end_ist:
            continue
        if ch_l not in ("", "all"):
            if ch_l == "wa_sms" and t["channel"] not in ("whatsapp", "sms"):
                continue
            elif ch_l != "wa_sms" and t["channel"] != ch_l:
                continue
        if st_l not in ("", "all"):
            if st_l == "failed" and int(t["failedCount"]) == 0:
                continue
            if st_l == "delivered" and int(t["failedCount"]) > 0:
                continue
        if city_l not in ("", "all") and t.get("city") and city_l not in str(t["city"]).lower():
            continue
        if q_l:
            hay = " ".join([
                t["title"],
                t["messagePreview"],
                t["targetSummary"],
                t["sentByName"],
                t["sentByEmail"],
                " ".join(t["recipientSamples"]),
            ]).lower()
            if q_l not in hay:
                continue
        tracker_filtered.append(t)

    tracker_filtered.sort(key=lambda x: str(x.get("createdAt") or ""), reverse=True)

    push_sent = sum(int(t["sentCount"]) for t in tracker_filtered if t["channel"] == "push")
    wa_sms_sent = sum(int(t["sentCount"]) for t in tracker_filtered if t["channel"] in ("whatsapp", "sms"))
    email_sent = sum(int(t["sentCount"]) for t in tracker_filtered if t["channel"] == "email")
    deliv_total = sum(int(t["deliveredCount"]) for t in tracker_filtered)
    fail_total = sum(int(t["failedCount"]) for t in tracker_filtered)
    attempts = max(1, deliv_total + fail_total)
    deliv_rate = round((deliv_total / attempts) * 100, 1) if (deliv_total + fail_total) > 0 else 100.0

    reachable_count = sum(
        1 for r in filtered_recipients if r.get("email") or len(_norm_phone(r.get("phone"))) >= 10
    )
    phone_count = sum(1 for r in filtered_recipients if len(_norm_phone(r.get("phone"))) >= 10)
    email_count = sum(1 for r in filtered_recipients if r.get("email") and "@" in str(r.get("email")))

    return {
        "ok": True,
        "role": clean_role,
        "todayIst": today_ist,
        "summary": {
            "todaySent": today_sent,
            "todayPush": today_push,
            "todayWaSms": today_wa_sms,
            "todayEmails": today_emails,
            "pushSent": push_sent,
            "waSmsSent": wa_sms_sent,
            "emailSent": email_sent,
            "deliveredCount": deliv_total,
            "failedCount": fail_total,
            "deliveryRate": deliv_rate,
            "reachableProfiles": reachable_count,
            "totalProfiles": len(target_pool),
            "phoneReachable": phone_count,
            "emailReachable": email_count,
            "trackerCount": len(tracker_filtered),
        },
        "recipients": filtered_recipients[:400],
        "trackerItems": tracker_filtered[:250],
        "facets": {
            "cities": sorted(facets_cities),
            "pincodes": sorted(facets_pins),
        },
    }


async def get_role_communication_kpi_drilldown(
    role: str,
    kpi_key: str,
    *,
    timeframe: str = "all",
    date_from: str = "",
    date_to: str = "",
    city: str = "all",
    pincode: str = "all",
    segment: str = "all",
    q: str = "",
) -> Dict[str, Any]:
    desk = await build_role_communication_desk(
        role,
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        city=city,
        pincode=pincode,
        segment=segment,
        q=q,
    )
    meta = COMMUNICATIONS_KPI_META.get(kpi_key) or COMMUNICATIONS_KPI_META["today_sent"]
    summary = desk["summary"]
    items = desk["trackerItems"]
    today_ist = desk["todayIst"]

    if kpi_key == "today_sent":
        rows = [t for t in items if to_ist_date(t.get("createdAt")) == today_ist]
        headline = summary["todaySent"]
    elif kpi_key == "push_messages":
        rows = [t for t in items if t["channel"] == "push"]
        headline = summary["pushSent"]
    elif kpi_key == "wa_sms_messages":
        rows = [t for t in items if t["channel"] in ("whatsapp", "sms")]
        headline = summary["waSmsSent"]
    elif kpi_key == "email_messages":
        rows = [t for t in items if t["channel"] == "email"]
        headline = summary["emailSent"]
    elif kpi_key == "reachable_profiles":
        rows = desk["recipients"]
        headline = summary["reachableProfiles"]
    else:
        rows = items
        headline = summary["deliveryRate"]

    return {
        "ok": True,
        "role": desk["role"],
        "kpiKey": kpi_key,
        "meta": meta,
        "todayIst": today_ist,
        "headlineValue": headline,
        "isCountHeadline": meta["isCount"],
        "summary": summary,
        "rows": rows,
        "facets": desk["facets"],
    }



async def get_notifications_kpi_drilldown(
    kpi_key: str,
    *,
    timeframe: str = "all",
    date_from: str = "",
    date_to: str = "",
    audience: str = "all",
    category: str = "all",
    city: str = "all",
    q: str = "",
) -> Dict[str, Any]:
    meta = NOTIFICATIONS_KPI_META.get(kpi_key) or NOTIFICATIONS_KPI_META["today_sent"]
    dataset = await build_notifications_command_dataset(
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        audience=audience,
        category=category,
        city=city,
        q=q,
    )
    campaigns = dataset["campaigns"]
    today_ist = dataset["todayIst"]

    if kpi_key == "today_sent":
        rows = [c for c in campaigns if to_ist_date(c.get("createdAt")) == today_ist]
        headline_val = dataset["summary"]["todaySent"]
    elif kpi_key == "customer_messages":
        rows = [c for c in campaigns if "customer" in str(c.get("audience") or "").lower() or "all" in str(c.get("audience") or "").lower()]
        headline_val = dataset["summary"]["customerMessages"]
    elif kpi_key == "partner_messages":
        rows = [c for c in campaigns if "partner" in str(c.get("audience") or "").lower() or "all" in str(c.get("audience") or "").lower()]
        headline_val = dataset["summary"]["partnerMessages"]
    elif kpi_key == "rider_messages":
        rows = [c for c in campaigns if "rider" in str(c.get("audience") or "").lower() or "captain" in str(c.get("audience") or "").lower() or "all" in str(c.get("audience") or "").lower()]
        headline_val = dataset["summary"]["riderMessages"]
    elif kpi_key == "offers_announcements":
        rows = [c for c in campaigns if any(t in str(c.get("category") or "").lower() for t in ("promo", "offer", "announce"))]
        headline_val = dataset["summary"]["offersAndAnnouncements"]
    else:
        rows = campaigns
        headline_val = dataset["summary"]["deliveryRate"]

    return {
        "ok": True,
        "kpiKey": kpi_key,
        "meta": meta,
        "todayIst": today_ist,
        "headlineValue": headline_val,
        "isCountHeadline": meta["isCount"],
        "rows": rows,
        "activityLogs": dataset["activityLogs"],
        "areaStats": dataset["areaStats"],
        "facets": dataset["facets"],
    }


def render_typed_email_body(
    *,
    recipient_name: str,
    email_type: str,
    subject: str,
    message: str,
    coupon_code: Optional[str] = None,
    cta_text: Optional[str] = None,
    cta_url: Optional[str] = None,
    sent_by_name: Optional[str] = None,
) -> Tuple[str, str, str]:
    """Build clean HTML content, badge label & headline for Offer / Notice / Alert / Agreement / Announcement."""
    import html as _html

    t = (email_type or "manual").strip().lower()
    badge_map = {
        "offer": "Special Offer",
        "promotion": "Promotional Offer",
        "announcement": "Official Announcement",
        "notice": "Official Notice",
        "alert": "Priority Operational Alert",
        "agreement": "Agreement & Compliance",
        "manual": "QuickPress Update",
    }
    badge = badge_map.get(t, "QuickPress Update")
    headline = subject.strip() or badge
    safe_name = _html.escape(recipient_name or "Valued Member")
    safe_msg = "<br />".join(_html.escape(line) for line in (message or "").splitlines())

    notice_box = ""
    if t == "notice":
        notice_box = (
            '<div style="background:#f8fafc;border-left:4px solid #286cf0;border-radius:8px;padding:14px 16px;margin:16px 0;">'
            '<div style="font-size:11px;font-weight:700;color:#286cf0;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:4px;">Official Platform Notice</div>'
            f'<div style="font-size:13px;color:#111827;">Issued by { _html.escape(sent_by_name or "QuickPress Operations") }</div>'
            "</div>"
        )
    elif t == "alert":
        notice_box = (
            '<div style="background:#fffbeb;border:1px solid #fcd34d;border-left:4px solid #d97706;border-radius:8px;padding:14px 16px;margin:16px 0;">'
            '<div style="font-size:11px;font-weight:700;color:#b45309;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:4px;">Immediate Action / Operational Alert</div>'
            '<div style="font-size:13px;color:#78350f;">Please review and comply within the stated window.</div>'
            "</div>"
        )
    elif t == "agreement":
        notice_box = (
            '<div style="background:#eff6ff;border:1px solid #bfdbfe;border-left:4px solid #286cf0;border-radius:8px;padding:14px 16px;margin:16px 0;">'
            '<div style="font-size:11px;font-weight:700;color:#1d4ed8;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:4px;">QuickPress Commercial &amp; Fleet Terms</div>'
            '<div style="font-size:13px;color:#1e3a8a;">Please retain this communication for your compliance and settlement records.</div>'
            "</div>"
        )

    coupon_html = ""
    if coupon_code and coupon_code.strip():
        safe_coupon = _html.escape(coupon_code.strip().upper())
        coupon_html = (
            '<div style="background:#f0fdf4;border:2px dashed #059669;border-radius:12px;padding:16px;text-align:center;margin:18px 0;">'
            '<span style="font-size:11px;font-weight:700;color:#047857;text-transform:uppercase;letter-spacing:1px;">Promo Voucher Code</span>'
            f'<div style="font-family:monospace;font-size:22px;font-weight:800;color:#065f46;margin:6px 0;letter-spacing:2px;">{safe_coupon}</div>'
            '<span style="font-size:12px;color:#334155;">Apply at checkout on QuickPress</span>'
            "</div>"
        )

    target_url = (cta_url or "").strip()
    cta_label = _html.escape((cta_text or "").strip() or "Open QuickPress")
    cta_block = ""
    if target_url:
        cta_block = (
            '<div style="text-align:center;margin:22px 0;">'
            f'<a href="{_html.escape(target_url)}" class="btn">{cta_label}</a>'
            "</div>"
        )

    content_html = f"""
      <p style="font-size: 15px; color: #111827; margin: 0 0 12px 0; font-weight: 600;">
        Hello {safe_name},
      </p>
      {notice_box}
      <div style="font-size: 14px; color: #374151; line-height: 1.7; margin: 14px 0;">
        {safe_msg}
      </div>
      {coupon_html}
      {cta_block}
      <div style="margin-top: 22px; font-size: 13px; color: #4b5563;">
        Regards,<br>
        <strong style="color: #111827;">{ _html.escape(sent_by_name or "QuickPress Operations") } · QuickPress</strong>
      </div>
    """
    return content_html, badge, headline


async def build_emails_command_dataset(
    *,
    timeframe: str = "all",
    date_from: str = "",
    date_to: str = "",
    audience: str = "all",
    category: str = "all",
    status_filter: str = "all",
    q: str = "",
) -> Dict[str, Any]:
    """Build Eyris Email Hub Command dataset: KPIs, Logs, Campaigns & Admin Sender Activity Log."""
    logs_raw = await database.find_many("email_logs", {}, limit=2000) or []
    campaigns_raw = await database.find_many("email_campaigns", {}, limit=500) or []
    activity_raw = await list_messaging_activity_logs(channel_group="email", limit=500)
    area_stats = await get_real_area_summary()

    start_ist, end_ist = _timeframe_bounds_ist(timeframe, date_from, date_to)
    today_ist = today_ist_str()
    aud_l = (audience or "all").strip().lower()
    cat_l = (category or "all").strip().lower()
    st_l = (status_filter or "all").strip().lower()
    q_l = (q or "").strip().lower()

    filtered_logs: List[Dict[str, Any]] = []
    for log in logs_raw:
        dt_ist = to_ist_date(log.get("createdAt"))
        if start_ist and dt_ist and dt_ist < start_ist:
            continue
        if end_ist and dt_ist and dt_ist > end_ist:
            continue

        log_aud = str(log.get("audience") or "").lower()
        if aud_l not in ("", "all") and log_aud != aud_l:
            continue

        log_cat = str(log.get("emailType") or log.get("category") or "").lower()
        if cat_l not in ("", "all") and cat_l not in log_cat:
            continue

        log_st = str(log.get("status") or "").lower()
        if st_l not in ("", "all") and log_st != st_l:
            continue

        if q_l:
            hay = " ".join([
                str(log.get("recipient") or ""),
                str(log.get("recipientName") or ""),
                str(log.get("subject") or ""),
                str(log.get("sentByName") or ""),
                str(log.get("sentByEmail") or ""),
                str(log.get("city") or ""),
            ]).lower()
            if q_l not in hay:
                continue

        item = dict(log)
        item["id"] = str(log.get("_id") or log.get("id") or "")
        filtered_logs.append(item)

    filtered_logs.sort(key=lambda x: str(x.get("createdAt") or ""), reverse=True)
    campaigns_raw.sort(key=lambda x: str(x.get("createdAt") or ""), reverse=True)

    today_sent = sum(1 for l in logs_raw if to_ist_date(l.get("createdAt")) == today_ist and str(l.get("status") or "").lower() == "sent")
    cust_emails = sum(1 for l in filtered_logs if str(l.get("audience") or "").lower() == "customer")
    part_emails = sum(1 for l in filtered_logs if str(l.get("audience") or "").lower() == "partner")
    rider_emails = sum(1 for l in filtered_logs if str(l.get("audience") or "").lower() == "rider")
    notices_agreements = sum(
        1
        for l in filtered_logs
        if any(k in str(l.get("emailType") or l.get("category") or "").lower() for k in ("notice", "alert", "agreement", "onboarding", "security"))
    )

    sent_cnt = sum(1 for l in filtered_logs if str(l.get("status") or "").lower() == "sent")
    opened_cnt = sum(1 for l in filtered_logs if l.get("opened"))
    clicked_cnt = sum(1 for l in filtered_logs if l.get("clicked"))

    customers_list, partners_list, riders_list = await _load_unified_entities()

    return {
        "ok": True,
        "todayIst": today_ist,
        "summary": {
            "todaySent": today_sent,
            "customerEmails": cust_emails,
            "partnerEmails": part_emails,
            "riderEmails": rider_emails,
            "noticesAndAgreements": notices_agreements,
            "totalLogs": len(filtered_logs),
            "sentCount": sent_cnt,
            "failedCount": len(filtered_logs) - sent_cnt,
            "openRate": round((opened_cnt / max(1, sent_cnt)) * 100, 1) if sent_cnt else 0.0,
            "clickRate": round((clicked_cnt / max(1, opened_cnt)) * 100, 1) if opened_cnt else 0.0,
            "directoryCounts": {
                "customers": sum(1 for c in customers_list if c.get("email")),
                "partners": sum(1 for p in partners_list if p.get("email")),
                "riders": sum(1 for r in riders_list if r.get("email")),
            },
        },
        "items": filtered_logs[:250],
        "campaigns": campaigns_raw[:100],
        "activityLogs": activity_raw,
        "areaStats": area_stats,
        "facets": {
            "cities": [a["city"] for a in area_stats if a["city"] != "Unassigned Area"],
            "pincodes": sorted({pin for a in area_stats for pin in a.get("pincodes", [])}),
        },
    }


COMMUNICATIONS_KPI_META: Dict[str, Dict[str, Any]] = {
    "today_sent": {
        "title": "Today Dispatched Messages (IST)",
        "formula": "Push, WhatsApp, SMS & Emails sent today in IST for this role",
        "isCount": True,
    },
    "push_messages": {
        "title": "Push & In-App Alerts Sent",
        "formula": "Total Push & In-App recipients reached in selected timeframe",
        "isCount": True,
    },
    "wa_sms_messages": {
        "title": "WhatsApp & SMS Sent",
        "formula": "Direct and cohort WhatsApp Cloud API + SMS messages sent in scope",
        "isCount": True,
    },
    "email_messages": {
        "title": "Emails Dispatched",
        "formula": "Direct, Offer, Notice, Alert & Agreement emails dispatched in scope",
        "isCount": True,
    },
    "delivery_health": {
        "title": "Delivery Success Rate",
        "formula": "Percentage of attempted messages delivered cleanly without gateway errors",
        "isCount": False,
    },
    "reachable_profiles": {
        "title": "Verified Profiles Reachable",
        "formula": "Profiles in this role matching active filters with phone or email on record",
        "isCount": True,
    },
}


def _extract_doc_roles(doc: Dict[str, Any]) -> set[str]:
    roles: set[str] = set()
    meta = doc.get("metadata") if isinstance(doc.get("metadata"), dict) else {}
    raw_items: List[str] = []
    for key in ("audience", "role"):
        if doc.get(key):
            raw_items.append(str(doc[key]))
        if meta.get(key):
            raw_items.append(str(meta[key]))
    for a in (doc.get("audiences") or meta.get("audiences") or []):
        if a:
            raw_items.append(str(a))

    for raw in raw_items:
        low = raw.strip().lower()
        if not low:
            continue
        if low in ("all", "all users", "all roles", "everyone"):
            roles.add("all")
        if "customer" in low or low in ("first_time", "repeat_customers", "inactive_customers", "zero_orders", "vip"):
            roles.add("customer")
        if "partner" in low or "merchant" in low or "store" in low:
            roles.add("partner")
        if "rider" in low or "captain" in low or "fleet" in low:
            roles.add("rider")
    return roles


def _doc_matches_role(
    doc: Dict[str, Any],
    target_role: str,
    role_phones: set[str],
    role_emails: set[str],
    other_phones: set[str],
    other_emails: set[str],
) -> bool:
    doc_roles = _extract_doc_roles(doc)
    if doc_roles:
        if "all" in doc_roles or target_role in doc_roles:
            return True
        return False

    # Fallback attribution for legacy SMS / WhatsApp records without explicit audience tag
    phone = _norm_phone(doc.get("toPhone"))
    email = str(doc.get("recipient") or "").strip().lower()
    if phone and phone in role_phones:
        return True
    if email and email in role_emails:
        return True
    if phone and phone in other_phones:
        return False
    if email and email in other_emails:
        return False

    tpl = str(doc.get("templateName") or "").lower()
    meta = doc.get("metadata") if isinstance(doc.get("metadata"), dict) else {}
    purpose = str(meta.get("purpose") or "").lower()
    if "rider" in tpl or "captain" in tpl or "cod" in purpose or "captain" in purpose:
        return target_role == "rider"
    if "partner" in tpl or "store" in tpl or "partner" in purpose:
        return target_role == "partner"
    return target_role == "customer"


async def build_role_communication_desk(
    role: str,
    *,
    timeframe: str = "all",
    date_from: str = "",
    date_to: str = "",
    city: str = "all",
    pincode: str = "all",
    segment: str = "all",
    channel: str = "all",
    status_filter: str = "all",
    q: str = "",
) -> Dict[str, Any]:
    """Build strictly role-isolated data, directory, KPIs & delivery tracker for Customer / Partner / Rider."""
    clean_role = role.strip().lower()
    if clean_role == "fleet":
        clean_role = "rider"
    if clean_role not in ("customer", "partner", "rider"):
        clean_role = "customer"

    (customers_list, partners_list, riders_list), campaigns_raw, wa_raw, sms_raw, email_raw = (
        await asyncio.gather(
            _load_unified_entities(),
            database.find_many("admin_notification_campaigns", {}, limit=1000),
            database.find_many("whatsapp_logs", {}, limit=1000),
            database.find_many("sms_logs", {}, limit=1000),
            database.find_many("email_logs", {}, limit=1500),
        )
    )

    campaigns_raw = campaigns_raw if isinstance(campaigns_raw, list) else []
    wa_raw = wa_raw if isinstance(wa_raw, list) else []
    sms_raw = sms_raw if isinstance(sms_raw, list) else []
    email_raw = email_raw if isinstance(email_raw, list) else []

    pools = {
        "customer": customers_list,
        "partner": partners_list,
        "rider": riders_list,
    }
    target_pool = pools[clean_role]

    role_phones = {_norm_phone(x.get("phone")) for x in target_pool if _norm_phone(x.get("phone"))}
    role_emails = {str(x.get("email") or "").strip().lower() for x in target_pool if x.get("email")}
    other_phones: set[str] = set()
    other_emails: set[str] = set()
    for r_key, r_pool in pools.items():
        if r_key == clean_role:
            continue
        for item in r_pool:
            ph = _norm_phone(item.get("phone"))
            em = str(item.get("email") or "").strip().lower()
            if ph and ph not in role_phones:
                other_phones.add(ph)
            if em and em not in role_emails:
                other_emails.add(em)

    # Filter recipients strictly for this role
    city_l = (city or "all").strip().lower()
    pin_l = (pincode or "all").strip().lower()
    seg_l = (segment or "all").strip().lower()
    q_l = (q or "").strip().lower()

    from app.core.rbac_guard import get_active_staff_area_scope

    all_cities_scope, allowed_cities_scope, _ = get_active_staff_area_scope()
    allowed_l_scope = [c.strip().lower() for c in allowed_cities_scope if c.strip()] if (not all_cities_scope and allowed_cities_scope) else []

    filtered_recipients: List[Dict[str, Any]] = []
    facets_cities: set[str] = set()
    facets_pins: set[str] = set()

    for ent in target_pool:
        ec = str(ent.get("city") or "").strip()
        ep = str(ent.get("pincode") or "").strip()
        if allowed_l_scope:
            if not ec or not any(ac in ec.lower() for ac in allowed_l_scope):
                continue
        if ec:
            facets_cities.add(ec)
        if ep:
            facets_pins.add(ep)

        if city_l not in ("", "all") and (not ec or city_l not in ec.lower()):
            continue
        if pin_l not in ("", "all") and (not ep or pin_l not in ep.lower()):
            continue

        if seg_l not in ("", "all"):
            if clean_role == "customer":
                cnt = int(ent.get("orderCount") or 0)
                if seg_l == "zero_orders" and cnt != 0:
                    continue
                if seg_l == "first_time" and cnt != 1:
                    continue
                if seg_l == "repeat_customers" and cnt < 2:
                    continue
                if seg_l == "vip" and not ent.get("isVip"):
                    continue
                if seg_l == "dormant" and not ent.get("isDormant"):
                    continue
            elif clean_role == "partner":
                kyc = str(ent.get("kycStatus") or "").lower()
                fl = str(ent.get("fleetMode") or "").lower()
                st = str(ent.get("status") or "").lower()
                if seg_l == "active" and "active" not in st:
                    continue
                if seg_l == "pending_kyc" and "pend" not in kyc:
                    continue
                if seg_l == "own_fleet" and "own" not in fl:
                    continue
                if seg_l == "qp_fleet" and "own" in fl:
                    continue
            elif clean_role == "rider":
                kyc = str(ent.get("kycStatus") or "").lower()
                fl = str(ent.get("fleetType") or "").lower()
                st = str(ent.get("status") or "").lower()
                if seg_l == "active" and "active" not in st:
                    continue
                if seg_l == "online" and not ent.get("isOnline"):
                    continue
                if seg_l == "captain" and fl == "own_fleet":
                    continue
                if seg_l == "own_fleet" and fl != "own_fleet":
                    continue
                if seg_l == "pending_kyc" and "pend" not in kyc:
                    continue
                if seg_l == "cod_alert" and float(ent.get("codFloat") or 0) <= 0:
                    continue

        if q_l:
            hay = " ".join([
                str(ent.get("name") or ""),
                str(ent.get("id") or ""),
                str(ent.get("entityId") or ""),
                str(ent.get("email") or ""),
                str(ent.get("phone") or ""),
                ec,
                ep,
                str(ent.get("area") or ""),
            ]).lower()
            if q_l not in hay:
                continue

        filtered_recipients.append(ent)

    # Normalize & isolate Tracker events across Push, WhatsApp, SMS, Email
    tracker_all: List[Dict[str, Any]] = []

    for c in campaigns_raw:
        if not _doc_matches_role(c, clean_role, role_phones, role_emails, other_phones, other_emails):
            continue
        sent_cnt = int(c.get("sentCount") or c.get("targetCount") or 0)
        deliv_cnt = int(c.get("deliveredCount") or sent_cnt)
        st = str(c.get("status") or "Delivered")
        failed = 0 if st.lower() != "failed" else max(1, sent_cnt)
        target_parts = [str(c.get("audience") or clean_role.capitalize())]
        if c.get("city") and str(c.get("city")).lower() != "all":
            target_parts.append(str(c["city"]))
        if c.get("pincode") and str(c.get("pincode")).lower() != "all":
            target_parts.append(f"PIN {c['pincode']}")
        tracker_all.append({
            "id": str(c.get("id") or c.get("_id") or ""),
            "channel": "push",
            "category": str(c.get("category") or "Direct"),
            "title": str(c.get("title") or "Push Notification"),
            "messagePreview": str(c.get("message") or ""),
            "targetSummary": " · ".join(target_parts),
            "recipientSamples": list(c.get("recipientSamples") or []),
            "sentCount": sent_cnt,
            "deliveredCount": deliv_cnt,
            "failedCount": failed,
            "openCount": int(c.get("openedCount") or 0),
            "clickCount": int(c.get("clickedCount") or 0),
            "status": st,
            "sentByName": str(c.get("sentByName") or "Admin"),
            "sentByEmail": str(c.get("sentByEmail") or ""),
            "city": str(c.get("city") or ""),
            "createdAt": str(c.get("createdAt") or ""),
        })

    for w in wa_raw:
        if not _doc_matches_role(w, clean_role, role_phones, role_emails, other_phones, other_emails):
            continue
        st = str(w.get("status") or "sent")
        is_fail = st.lower() == "failed"
        tracker_all.append({
            "id": str(w.get("_id") or w.get("id") or w.get("messageId") or ""),
            "channel": "whatsapp",
            "category": str(w.get("templateName") or "WhatsApp"),
            "title": f"WhatsApp · {w.get('recipientName') or w.get('toPhone') or ''}".strip(),
            "messagePreview": str(w.get("messageBody") or ""),
            "targetSummary": str(w.get("toPhone") or ""),
            "recipientSamples": [str(w.get("recipientName") or w.get("toPhone") or "")],
            "sentCount": 1,
            "deliveredCount": 0 if is_fail else 1,
            "failedCount": 1 if is_fail else 0,
            "openCount": 1 if st.lower() == "read" else 0,
            "clickCount": 0,
            "status": st,
            "sentByName": str(w.get("sentByName") or (w.get("metadata") or {}).get("sentByName") or "System"),
            "sentByEmail": str(w.get("sentByEmail") or (w.get("metadata") or {}).get("sentByEmail") or ""),
            "city": "",
            "createdAt": str(w.get("createdAt") or ""),
        })

    for s in sms_raw:
        if not _doc_matches_role(s, clean_role, role_phones, role_emails, other_phones, other_emails):
            continue
        st = str(s.get("status") or "sent")
        is_fail = st.lower() == "failed"
        tracker_all.append({
            "id": str(s.get("_id") or s.get("id") or s.get("messageId") or ""),
            "channel": "sms",
            "category": str((s.get("metadata") or {}).get("purpose") or s.get("provider") or "SMS"),
            "title": f"SMS · {s.get('toPhone') or ''}",
            "messagePreview": str(s.get("message") or ""),
            "targetSummary": str(s.get("toPhone") or ""),
            "recipientSamples": [str(s.get("toPhone") or "")],
            "sentCount": 1,
            "deliveredCount": 0 if is_fail else 1,
            "failedCount": 1 if is_fail else 0,
            "openCount": 0,
            "clickCount": 0,
            "status": st,
            "sentByName": str(s.get("sentByName") or (s.get("metadata") or {}).get("sentByName") or "System"),
            "sentByEmail": str(s.get("sentByEmail") or (s.get("metadata") or {}).get("sentByEmail") or ""),
            "city": "",
            "createdAt": str(s.get("createdAt") or ""),
        })

    for e in email_raw:
        if not _doc_matches_role(e, clean_role, role_phones, role_emails, other_phones, other_emails):
            continue
        st = str(e.get("status") or "sent")
        is_fail = st.lower() == "failed"
        eid = str(e.get("_id") or e.get("id") or "")
        tracker_all.append({
            "id": eid,
            "emailId": eid,
            "channel": "email",
            "category": str(e.get("emailType") or e.get("category") or "Direct"),
            "title": str(e.get("subject") or "Email"),
            "messagePreview": str(e.get("plainText") or "")[:180],
            "targetSummary": f"{e.get('recipientName') or e.get('recipient') or ''} ({e.get('recipient') or ''})",
            "recipientSamples": [str(e.get("recipient") or "")],
            "sentCount": 1,
            "deliveredCount": 0 if is_fail else 1,
            "failedCount": 1 if is_fail else 0,
            "openCount": int(e.get("openCount") or (1 if e.get("opened") else 0)),
            "clickCount": int(e.get("clickCount") or (1 if e.get("clicked") else 0)),
            "status": st,
            "sentByName": str(e.get("sentByName") or "System"),
            "sentByEmail": str(e.get("sentByEmail") or e.get("sender") or ""),
            "city": str(e.get("city") or ""),
            "createdAt": str(e.get("createdAt") or ""),
        })

    # Apply timeframe, channel, status & search filters on tracker
    start_ist, end_ist = _timeframe_bounds_ist(timeframe, date_from, date_to)
    today_ist = today_ist_str()
    ch_l = (channel or "all").strip().lower()
    st_l = (status_filter or "all").strip().lower()

    # Role-wide today IST KPIs (unaffected by channel filter so Today card stays truthful)
    today_items = [t for t in tracker_all if to_ist_date(t.get("createdAt")) == today_ist]
    today_push = sum(int(t["sentCount"]) for t in today_items if t["channel"] == "push")
    today_wa_sms = sum(int(t["sentCount"]) for t in today_items if t["channel"] in ("whatsapp", "sms"))
    today_emails = sum(int(t["sentCount"]) for t in today_items if t["channel"] == "email")
    today_sent = today_push + today_wa_sms + today_emails

    tracker_filtered: List[Dict[str, Any]] = []
    for t in tracker_all:
        dt_ist = to_ist_date(t.get("createdAt"))
        if start_ist and dt_ist and dt_ist < start_ist:
            continue
        if end_ist and dt_ist and dt_ist > end_ist:
            continue
        if ch_l not in ("", "all"):
            if ch_l == "wa_sms" and t["channel"] not in ("whatsapp", "sms"):
                continue
            elif ch_l != "wa_sms" and t["channel"] != ch_l:
                continue
        if st_l not in ("", "all"):
            if st_l == "failed" and int(t["failedCount"]) == 0:
                continue
            if st_l == "delivered" and int(t["failedCount"]) > 0:
                continue
        if city_l not in ("", "all") and t.get("city") and city_l not in str(t["city"]).lower():
            continue
        if q_l:
            hay = " ".join([
                t["title"],
                t["messagePreview"],
                t["targetSummary"],
                t["sentByName"],
                t["sentByEmail"],
                " ".join(t["recipientSamples"]),
            ]).lower()
            if q_l not in hay:
                continue
        tracker_filtered.append(t)

    tracker_filtered.sort(key=lambda x: str(x.get("createdAt") or ""), reverse=True)

    push_sent = sum(int(t["sentCount"]) for t in tracker_filtered if t["channel"] == "push")
    wa_sms_sent = sum(int(t["sentCount"]) for t in tracker_filtered if t["channel"] in ("whatsapp", "sms"))
    email_sent = sum(int(t["sentCount"]) for t in tracker_filtered if t["channel"] == "email")
    deliv_total = sum(int(t["deliveredCount"]) for t in tracker_filtered)
    fail_total = sum(int(t["failedCount"]) for t in tracker_filtered)
    attempts = max(1, deliv_total + fail_total)
    deliv_rate = round((deliv_total / attempts) * 100, 1) if (deliv_total + fail_total) > 0 else 100.0

    reachable_count = sum(
        1 for r in filtered_recipients if r.get("email") or len(_norm_phone(r.get("phone"))) >= 10
    )
    phone_count = sum(1 for r in filtered_recipients if len(_norm_phone(r.get("phone"))) >= 10)
    email_count = sum(1 for r in filtered_recipients if r.get("email") and "@" in str(r.get("email")))

    return {
        "ok": True,
        "role": clean_role,
        "todayIst": today_ist,
        "summary": {
            "todaySent": today_sent,
            "todayPush": today_push,
            "todayWaSms": today_wa_sms,
            "todayEmails": today_emails,
            "pushSent": push_sent,
            "waSmsSent": wa_sms_sent,
            "emailSent": email_sent,
            "deliveredCount": deliv_total,
            "failedCount": fail_total,
            "deliveryRate": deliv_rate,
            "reachableProfiles": reachable_count,
            "totalProfiles": len(target_pool),
            "phoneReachable": phone_count,
            "emailReachable": email_count,
            "trackerCount": len(tracker_filtered),
        },
        "recipients": filtered_recipients[:400],
        "trackerItems": tracker_filtered[:250],
        "facets": {
            "cities": sorted(facets_cities),
            "pincodes": sorted(facets_pins),
        },
    }


async def get_role_communication_kpi_drilldown(
    role: str,
    kpi_key: str,
    *,
    timeframe: str = "all",
    date_from: str = "",
    date_to: str = "",
    city: str = "all",
    pincode: str = "all",
    segment: str = "all",
    q: str = "",
) -> Dict[str, Any]:
    desk = await build_role_communication_desk(
        role,
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        city=city,
        pincode=pincode,
        segment=segment,
        q=q,
    )
    meta = COMMUNICATIONS_KPI_META.get(kpi_key) or COMMUNICATIONS_KPI_META["today_sent"]
    summary = desk["summary"]
    items = desk["trackerItems"]
    today_ist = desk["todayIst"]

    if kpi_key == "today_sent":
        rows = [t for t in items if to_ist_date(t.get("createdAt")) == today_ist]
        headline = summary["todaySent"]
    elif kpi_key == "push_messages":
        rows = [t for t in items if t["channel"] == "push"]
        headline = summary["pushSent"]
    elif kpi_key == "wa_sms_messages":
        rows = [t for t in items if t["channel"] in ("whatsapp", "sms")]
        headline = summary["waSmsSent"]
    elif kpi_key == "email_messages":
        rows = [t for t in items if t["channel"] == "email"]
        headline = summary["emailSent"]
    elif kpi_key == "reachable_profiles":
        rows = desk["recipients"]
        headline = summary["reachableProfiles"]
    else:
        rows = items
        headline = summary["deliveryRate"]

    return {
        "ok": True,
        "role": desk["role"],
        "kpiKey": kpi_key,
        "meta": meta,
        "todayIst": today_ist,
        "headlineValue": headline,
        "isCountHeadline": meta["isCount"],
        "summary": summary,
        "rows": rows,
        "facets": desk["facets"],
    }




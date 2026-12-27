"""Customer Control Center Analytics & 6 KPI Breakdown Engine.

Powers:
- `GET /api/admin/customers/command`
- `GET /api/admin/customers/kpi/{kpi_key}`

Aggregates live customer accounts, VIP / Quick+ memberships, repeat retention,
lifetime GMV & realized discounts directly from PostgreSQL without exposing
Wallet/Loyalty clutter in Customer Control directory views.
"""

from __future__ import annotations

import asyncio
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from app.db.client import database
from app.services.finance_v2_overview import (
    FinanceV2Filters,
    date_in_range,
    resolve_date_bounds,
    to_ist_date_str,
)

IST = timezone(timedelta(hours=5, minutes=30))

CUSTOMERS_KPI_META: Dict[str, Dict[str, Any]] = {
    "total_customers": {
        "title": "Total Customer Accounts",
        "formula": "All registered customer accounts across active, suspended & blocked states",
        "isCount": True,
    },
    "today_customers": {
        "title": "Today Signups & Active Logins",
        "formula": "Customers who registered or logged in on current IST calendar date",
        "isCount": True,
    },
    "vip_customers": {
        "title": "VIP & Quick+ Members",
        "formula": "Active Quick+ membership holders and high-value VIP customers (GMV >= ₹500)",
        "isCount": True,
    },
    "repeat_customers": {
        "title": "Repeat Buyers (2+ Bookings)",
        "formula": "Customers with 2 or more laundry orders & repeat retention rate",
        "isCount": True,
    },
    "customer_gmv": {
        "title": "Customer Lifetime GMV",
        "formula": "Cumulative realized spending on non-cancelled orders across filtered accounts",
        "isCount": False,
    },
    "blocked_suspended": {
        "title": "Blocked, Suspended & Dormant Risk",
        "formula": "Suspended/Blocked accounts plus zero-order dormant signups needing review",
        "isCount": True,
    },
}


def _s(v: Any) -> str:
    return str(v or "").strip()


def compute_order_discount(order: Dict[str, Any]) -> float:
    """Resolve total discount claimed on an order (coupon + member + instant)."""
    totals = order.get("totals") or {}
    snap = order.get("financialSnapshot") or order.get("pricingSnapshot") or {}
    explicit = totals.get("discount")
    if explicit is None:
        explicit = snap.get("discount")
    if explicit is None:
        explicit = order.get("discountAmount")
    if explicit is not None:
        return round(max(0.0, float(explicit)), 2)
    coupon_d = float(totals.get("couponDiscount") or snap.get("couponDiscount") or 0.0)
    member_d = float(totals.get("memberDiscount") or snap.get("memberDiscount") or 0.0)
    return round(max(0.0, coupon_d + member_d), 2)


async def build_customers_command_dataset(
    *,
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    segment: str = "all",
    status: str = "all",
    city: str = "all",
    sort_by: str = "newest",
    q: str = "",
) -> Dict[str, Any]:
    (
        all_users,
        db_customers,
        all_orders,
        all_memberships,
        all_addresses,
        all_wallets,
        all_loyalty,
    ) = await asyncio.gather(
        database.find_many("users", {}),
        database.find_many("customers", {}),
        database.find_many("customer_orders", {}),
        database.find_many("memberships", {}),
        database.find_many("customer_addresses", {}),
        database.find_many("user_wallets", {}),
        database.find_many("user_loyalty", {}),
    )

    orders_by_user: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for o in all_orders or []:
        uid = _s(o.get("userId") or o.get("user_id") or (o.get("customer") or {}).get("id"))
        if uid:
            orders_by_user[uid].append(o)

    memberships_by_user: Dict[str, Dict[str, Any]] = {}
    for m in all_memberships or []:
        uid = _s(m.get("userId") or m.get("user_id") or m.get("_id"))
        if uid:
            memberships_by_user[uid] = m

    addresses_by_user: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for a in all_addresses or []:
        uid = _s(a.get("userId") or a.get("user_id") or a.get("customerId"))
        if uid:
            addresses_by_user[uid].append(a)

    wallets_by_user = {_s(w.get("_id")): w for w in (all_wallets or []) if w.get("_id")}
    loyalty_by_user = {_s(l.get("_id")): l for l in (all_loyalty or []) if l.get("_id")}

    # Merge `users` + fallback `customers`
    raw_customers = [
        u for u in (all_users or [])
        if _s(u.get("role") or "customer").lower() in ("customer", "user", "none", "")
    ]
    seen_ids = {_s(u.get("_id") or u.get("id")) for u in raw_customers}
    for c_doc in db_customers or []:
        uid = _s(c_doc.get("user_id") or c_doc.get("userId") or c_doc.get("_id"))
        if uid and uid not in seen_ids:
            raw_customers.append({
                "_id": uid,
                "name": _s(c_doc.get("name")),
                "phone": _s(c_doc.get("phone")),
                "email": _s(c_doc.get("email")),
                "role": "customer",
                "status": _s(c_doc.get("status") or "active"),
                "city": _s(c_doc.get("city") or "Kasganj"),
                "createdAt": c_doc.get("createdAt") or c_doc.get("created_at"),
                "updatedAt": c_doc.get("updatedAt") or c_doc.get("updated_at"),
            })
            seen_ids.add(uid)

    today_ist = datetime.now(IST).strftime("%Y-%m-%d")
    rows_all: List[Dict[str, Any]] = []
    cities_set = set()

    for doc in raw_customers:
        uid = _s(doc.get("_id") or doc.get("id"))
        if not uid:
            continue
        u_orders = sorted(
            orders_by_user.get(uid, []),
            key=lambda x: _s(x.get("createdAt") or x.get("placedAt")),
            reverse=True,
        )
        latest_order = u_orders[0] if u_orders else {}
        latest_addr = latest_order.get("address") or {}

        raw_name = _s(doc.get("name") or doc.get("displayName") or doc.get("display_name") or (latest_order.get("customer") or {}).get("name"))
        phone = _s(doc.get("phone") or (latest_order.get("customer") or {}).get("phone") or latest_addr.get("phone"))
        email = _s(doc.get("email"))
        if not raw_name:
            if email and "@" in email:
                raw_name = email.split("@")[0].replace("_", " ").replace(".", " ").title()
            elif phone:
                raw_name = f"Customer ({phone[-4:]})"
            else:
                raw_name = f"QuickPress User #{uid[:6].upper()}"

        city_val = _s(doc.get("city") or latest_addr.get("city") or "Kasganj")
        if city_val:
            cities_set.add(city_val)

        membership_doc = memberships_by_user.get(uid, {})
        wallet_doc = wallets_by_user.get(uid, {})
        loyalty_doc = loyalty_by_user.get(uid, {})

        completed = [o for o in u_orders if _s(o.get("status")).lower() == "delivered"]
        cancelled = [o for o in u_orders if _s(o.get("status")).lower() in ("cancelled", "canceled", "rejected")]
        active_or_completed = [
            o for o in u_orders
            if _s(o.get("status")).lower() not in ("cancelled", "canceled", "rejected", "refunded")
        ]
        total_spent = round(
            sum(float((o.get("totals") or {}).get("grandTotal") or o.get("total") or 0.0) for o in completed),
            2,
        )
        discount_claimed = round(sum(compute_order_discount(o) for o in active_or_completed), 2)

        has_active_membership = bool(membership_doc.get("status") == "active" or membership_doc.get("active") is True)
        is_vip = bool(has_active_membership or total_spent >= 500 or doc.get("isVip"))

        u_addrs = addresses_by_user.get(uid, [])
        default_addr = next((a for a in u_addrs if a.get("isDefault")), u_addrs[0] if u_addrs else None)
        primary_addr = _s((default_addr or {}).get("fullAddress") or (default_addr or {}).get("formatted") or latest_addr.get("formatted") or f"{city_val}, Uttar Pradesh")

        created_raw = _s(doc.get("created_at") or doc.get("createdAt") or doc.get("registered_at") or "")
        last_login_raw = _s(doc.get("last_login_at") or doc.get("lastLoginAt") or doc.get("updated_at") or doc.get("updatedAt") or created_raw)

        reg_ist = to_ist_date_str(created_raw) or ""
        login_ist = to_ist_date_str(last_login_raw) or ""
        is_today = bool((reg_ist and reg_ist == today_ist) or (login_ist and login_ist == today_ist))

        raw_st = _s(doc.get("status") or "active").lower()
        norm_status = "Blocked" if raw_st == "blocked" else ("Suspended" if raw_st == "suspended" else "Active")

        wallet_bal = float(wallet_doc.get("balance") or 0.0)
        loy_pts = int(loyalty_doc.get("points") if loyalty_doc.get("points") is not None else (doc.get("loyaltyPoints") or 0))
        loy_lvl = _s(loyalty_doc.get("level") or doc.get("loyaltyLevel") or ("Platinum Tier" if loy_pts >= 1000 else ("Gold Tier" if loy_pts >= 500 else ("Silver Tier" if loy_pts >= 200 else "Bronze Tier"))))

        rows_all.append({
            "id": uid,
            "name": raw_name,
            "phone": phone,
            "email": email,
            "city": city_val,
            "zone": _s(doc.get("zone") or "Operational Zone"),
            "orders": len(u_orders),
            "completedOrders": len(completed),
            "cancelledOrders": len(cancelled),
            "spend": f"₹{total_spent:,.0f}",
            "spendRaw": total_spent,
            "discountClaimed": discount_claimed,
            "wallet": f"₹{wallet_bal:,.0f}",
            "walletRaw": wallet_bal,
            "loyaltyPoints": loy_pts,
            "loyaltyLevel": loy_lvl,
            "membership": _s(membership_doc.get("plan_id") or membership_doc.get("planName") or ("Gold VIP" if is_vip else "Standard")),
            "hasActiveMembership": has_active_membership,
            "isVip": is_vip,
            "isRepeat": len(u_orders) >= 2,
            "isDormant": len(u_orders) == 0,
            "isToday": is_today,
            "status": norm_status,
            "joined": reg_ist or created_raw[:10] or "—",
            "istDate": reg_ist,
            "registrationTimestamp": created_raw,
            "lastActive": login_ist or last_login_raw[:10] or "—",
            "lastLoginTimestamp": last_login_raw,
            "lastOrder": _s(latest_order.get("createdAt"))[:10] or "—",
            "lastOrderTimestamp": latest_order.get("createdAt"),
            "tags": list(doc.get("tags") or ([city_val] if city_val else ["Customer"])),
            "addressCount": max(len(u_addrs), 1 if latest_addr else 0),
            "primaryAddress": primary_addr,
            "deviceInfo": _s(doc.get("deviceInfo") or "Mobile App (Android/iOS)"),
            "photo": _s(doc.get("photo") or doc.get("avatar") or doc.get("profilePhoto")),
            "kycStatus": _s(doc.get("kycStatus") or ("verified" if phone else "pending")),
        })

    # Apply Timeframe + City + Status + Segment + Search Filters
    f_obj = FinanceV2Filters(timeframe=timeframe or "all", date_from=date_from, date_to=date_to)
    start_ymd, end_ymd = resolve_date_bounds(f_obj)
    city_f = _s(city).lower() or "all"
    status_f = _s(status).lower() or "all"
    seg_f = _s(segment).lower() or "all"
    q_f = _s(q).lower()

    scoped: List[Dict[str, Any]] = []
    for c in rows_all:
        if (start_ymd or end_ymd) and not date_in_range(c.get("istDate") or "", start_ymd, end_ymd):
            continue
        if city_f != "all" and c["city"].lower() != city_f:
            continue
        if status_f != "all" and c["status"].lower() != status_f:
            continue
        if q_f:
            hay = " ".join([c["id"], c["name"], c["phone"], c["email"], c["city"], c["primaryAddress"]]).lower()
            if q_f not in hay:
                continue
        scoped.append(c)

    filtered: List[Dict[str, Any]] = []
    for c in scoped:
        if seg_f == "today" and not c["isToday"]:
            continue
        if seg_f == "vip" and not c["isVip"]:
            continue
        if seg_f == "repeat" and not c["isRepeat"]:
            continue
        if seg_f == "high_spend" and c["spendRaw"] < 500:
            continue
        if seg_f == "dormant" and not c["isDormant"]:
            continue
        filtered.append(c)

    s_key = _s(sort_by).lower() or "newest"
    if s_key == "spend":
        filtered.sort(key=lambda x: x["spendRaw"], reverse=True)
    elif s_key == "orders":
        filtered.sort(key=lambda x: x["orders"], reverse=True)
    elif s_key == "name":
        filtered.sort(key=lambda x: x["name"].lower())
    elif s_key == "active":
        filtered.sort(key=lambda x: _s(x["lastLoginTimestamp"]), reverse=True)
    else:
        filtered.sort(key=lambda x: _s(x["registrationTimestamp"]), reverse=True)

    # Summary KPIs (Wallet/Loyalty excluded from Control Center KPI cards)
    total_cnt = len(filtered)
    active_cnt = sum(1 for c in filtered if c["status"] == "Active")
    suspended_cnt = sum(1 for c in filtered if c["status"] == "Suspended")
    blocked_cnt = sum(1 for c in filtered if c["status"] == "Blocked")
    today_cnt = sum(1 for c in scoped if c["isToday"])
    vip_cnt = sum(1 for c in filtered if c["isVip"])
    repeat_cnt = sum(1 for c in filtered if c["isRepeat"])
    dormant_cnt = sum(1 for c in filtered if c["isDormant"])
    high_spend_cnt = sum(1 for c in scoped if c["spendRaw"] >= 500)
    total_gmv = round(sum(c["spendRaw"] for c in filtered), 2)
    total_orders_sum = sum(c["orders"] for c in filtered)
    aov = round(total_gmv / max(1, sum(c["completedOrders"] for c in filtered)), 2) if any(c["completedOrders"] > 0 for c in filtered) else 0.0
    repeat_rate = round((repeat_cnt / total_cnt) * 100.0, 1) if total_cnt > 0 else 0.0

    # Charts: Daily Signups & Spend + Segment Mix + City Mix
    day_map: Dict[str, Dict[str, Any]] = {}
    city_map: Dict[str, int] = defaultdict(int)
    for c in filtered:
        d = c["istDate"] or today_ist
        entry = day_map.setdefault(d, {"date": d, "signups": 0, "orders": 0, "revenue": 0.0})
        entry["signups"] += 1
        entry["orders"] += c["orders"]
        entry["revenue"] = round(entry["revenue"] + c["spendRaw"], 2)
        city_map[c["city"] or "Kasganj"] += 1

    daily_series = [day_map[d] for d in sorted(day_map.keys())]
    segment_dist = [
        {"label": "Repeat Buyers (2+)", "value": repeat_cnt},
        {"label": "Single / New", "value": sum(1 for c in filtered if c["orders"] == 1)},
        {"label": "VIP Members", "value": vip_cnt},
        {"label": "Dormant (0 Orders)", "value": dormant_cnt},
    ]
    city_dist = [
        {"label": k, "value": v}
        for k, v in sorted(city_map.items(), key=lambda kv: kv[1], reverse=True)
    ]

    return {
        "ok": True,
        "todayIst": today_ist,
        "filtersApplied": {
            "timeframe": timeframe,
            "dateFrom": date_from or "",
            "dateTo": date_to or "",
            "segment": segment,
            "status": status,
            "city": city,
            "sortBy": sort_by,
            "q": q,
        },
        "summary": {
            "totalCustomers": total_cnt,
            "allTimeTotal": len(rows_all),
            "activeCount": active_cnt,
            "suspendedCount": suspended_cnt,
            "blockedCount": blocked_cnt,
            "blockedOrSuspendedCount": suspended_cnt + blocked_cnt,
            "todayCount": today_cnt,
            "vipCount": vip_cnt,
            "repeatCount": repeat_cnt,
            "repeatRate": repeat_rate,
            "dormantCount": dormant_cnt,
            "highSpendCount": high_spend_cnt,
            "totalGmv": total_gmv,
            "totalOrders": total_orders_sum,
            "aov": aov,
        },
        "charts": {
            "dailySeries": daily_series,
            "segmentDistribution": [s for s in segment_dist if s["value"] > 0],
            "cityDistribution": city_dist,
        },
        "items": filtered,
        "facets": {
            "cities": sorted(cities_set) or ["Kasganj"],
        },
    }


async def get_customers_kpi_drilldown(
    kpi_key: str,
    *,
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    segment: str = "all",
    status: str = "all",
    city: str = "all",
    q: str = "",
    limit: int = 300,
) -> Dict[str, Any]:
    meta = CUSTOMERS_KPI_META.get(kpi_key)
    if not meta:
        raise ValueError(f"Unsupported customer KPI: {kpi_key}")

    cmd = await build_customers_command_dataset(
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        segment=segment,
        status=status,
        city=city,
        sort_by="spend" if kpi_key == "customer_gmv" else "newest",
        q=q,
    )
    items: List[Dict[str, Any]] = cmd["items"]
    sm = cmd["summary"]

    if kpi_key == "today_customers":
        rows = [c for c in items if c["isToday"]]
        headline = len(rows)
        headline_label = f"Registered or active on {cmd['todayIst']}"
        sub_stats = [
            {"label": "Active", "value": sum(1 for c in rows if c["status"] == "Active")},
            {"label": "VIP Today", "value": sum(1 for c in rows if c["isVip"])},
            {"label": "Orders Placed", "value": sum(c["orders"] for c in rows)},
            {"label": "Spend (INR)", "value": round(sum(c["spendRaw"] for c in rows), 2)},
        ]
    elif kpi_key == "vip_customers":
        rows = [c for c in items if c["isVip"]]
        headline = len(rows)
        headline_label = "Active Quick+ & High-Value VIPs"
        sub_stats = [
            {"label": "Paid Quick+", "value": sum(1 for c in rows if c["hasActiveMembership"])},
            {"label": "VIP GMV", "value": round(sum(c["spendRaw"] for c in rows), 2)},
            {"label": "Repeat VIPs", "value": sum(1 for c in rows if c["isRepeat"])},
            {"label": "VIP Orders", "value": sum(c["orders"] for c in rows)},
        ]
    elif kpi_key == "repeat_customers":
        rows = [c for c in items if c["isRepeat"]]
        headline = len(rows)
        headline_label = f"{sm['repeatRate']}% repeat rate"
        sub_stats = [
            {"label": "Retention %", "value": f"{sm['repeatRate']}%"},
            {"label": "Repeat GMV", "value": round(sum(c["spendRaw"] for c in rows), 2)},
            {"label": "Total Repeat Orders", "value": sum(c["orders"] for c in rows)},
            {"label": "VIP Repeaters", "value": sum(1 for c in rows if c["isVip"])},
        ]
    elif kpi_key == "customer_gmv":
        rows = sorted(items, key=lambda x: x["spendRaw"], reverse=True)
        headline = sm["totalGmv"]
        headline_label = f"AOV ₹{sm['aov']:,.0f}"
        sub_stats = [
            {"label": "Paying Customers", "value": sum(1 for c in rows if c["spendRaw"] > 0)},
            {"label": "Completed Orders", "value": sum(c["completedOrders"] for c in rows)},
            {"label": "Discounts Claimed", "value": round(sum(c["discountClaimed"] for c in rows), 2)},
            {"label": "AOV", "value": sm["aov"]},
        ]
    elif kpi_key == "blocked_suspended":
        rows = [c for c in items if c["status"] in ("Blocked", "Suspended") or c["isDormant"]]
        headline = len(rows)
        headline_label = f"{sm['suspendedCount']} Suspended · {sm['blockedCount']} Blocked · {sm['dormantCount']} Dormant"
        sub_stats = [
            {"label": "Suspended", "value": sum(1 for c in rows if c["status"] == "Suspended")},
            {"label": "Blocked", "value": sum(1 for c in rows if c["status"] == "Blocked")},
            {"label": "Dormant (0 Orders)", "value": sum(1 for c in rows if c["isDormant"])},
            {"label": "Share of Base", "value": f"{round((len(rows) / len(items)) * 100.0, 1) if items else 0}%"},
        ]
    else:
        rows = items
        headline = len(rows)
        headline_label = f"{sm['activeCount']} Active Accounts"
        sub_stats = [
            {"label": "Active", "value": sm["activeCount"]},
            {"label": "Today", "value": sm["todayCount"]},
            {"label": "Repeat", "value": sm["repeatCount"]},
            {"label": "VIP", "value": sm["vipCount"]},
        ]

    is_count = bool(meta["isCount"])
    grp_map: Dict[str, Dict[str, Any]] = {}
    day_map: Dict[str, Dict[str, Any]] = {}
    city_map: Dict[str, Dict[str, Any]] = {}
    for c in rows:
        st_key = c["status"]
        g = grp_map.setdefault(st_key, {"group": st_key, "count": 0, "amount": 0.0})
        g["count"] += 1
        g["amount"] = round(g["amount"] + c["spendRaw"], 2)

        d = c["istDate"] or cmd["todayIst"]
        da = day_map.setdefault(d, {"date": d, "count": 0, "amount": 0.0})
        da["count"] += 1
        da["amount"] = round(da["amount"] + c["spendRaw"], 2)

        ci = c["city"] or "Kasganj"
        ca = city_map.setdefault(ci, {"group": ci, "count": 0, "amount": 0.0})
        ca["count"] += 1
        ca["amount"] = round(ca["amount"] + c["spendRaw"], 2)

    return {
        "ok": True,
        "kpiKey": kpi_key,
        "meta": meta,
        "todayIst": cmd["todayIst"],
        "filtersApplied": cmd["filtersApplied"],
        "headlineValue": headline,
        "headlineLabel": headline_label,
        "isCountHeadline": is_count,
        "subStats": sub_stats,
        "summaryGroups": sorted(grp_map.values(), key=lambda x: x["count"], reverse=True),
        "dayBreakdown": [day_map[d] for d in sorted(day_map.keys())],
        "cityBreakdown": sorted(city_map.values(), key=lambda x: x["count"], reverse=True),
        "rows": rows[: max(1, limit)],
        "facets": cmd["facets"],
    }


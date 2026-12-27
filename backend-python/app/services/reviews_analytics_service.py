"""360° Mutual Reviews & Rating Directory Analytics Engine.

Powers:
- `GET /api/reviews/admin/command`

Aggregates directly from `order_reviews`, `partner_reviews`, `rider_reviews`,
`partner_profiles`, `rider_profiles`, and `customer_orders` so Operations can
audit every Partner Store rating and Delivery Captain rating filter-wise.
"""

from __future__ import annotations

import asyncio
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.core.identifiers import format_captain_id, format_partner_id
from app.db.client import database
from app.services.finance_v2_overview import (
    FinanceV2Filters,
    date_in_range,
    resolve_date_bounds,
    to_ist_date_str,
)
from app.services.rating_metrics_engine import rating_metrics_engine

IST = timezone(timedelta(hours=5, minutes=30))


def _s(v: Any) -> str:
    return str(v or "").strip()


def _canon_partner(raw: Any) -> str:
    val = _s(raw)
    if not val:
        return ""
    return format_partner_id(val) or val


def _canon_rider(raw: Any) -> str:
    val = _s(raw)
    if not val:
        return ""
    return val if val.lower().startswith("own-") else (format_captain_id(val) or val)


async def build_reviews_command_dataset(
    *,
    timeframe: str = "all",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    role: str = "all",
    city: str = "all",
    partner_id: str = "all",
    rider_id: str = "all",
    rating_filter: str = "all",
    q: str = "",
) -> Dict[str, Any]:
    (
        order_reviews,
        partner_reviews,
        rider_reviews,
        partner_profiles,
        rider_profiles,
        orders,
    ) = await asyncio.gather(
        database.find_many("order_reviews", {}),
        database.find_many("partner_reviews", {}),
        database.find_many("rider_reviews", {}),
        database.find_many("partner_profiles", {}),
        database.find_many("rider_profiles", {}),
        database.find_many("customer_orders", {}),
    )

    partner_lookup: Dict[str, Dict[str, Any]] = {}
    for p in partner_profiles or []:
        name = _s(p.get("businessName") or p.get("storeName") or p.get("name"))
        city_p = _s(p.get("city"))
        info = {"id": _s(p.get("partnerCode") or p.get("_id")), "name": name or "Partner Store", "city": city_p}
        for k in ("_id", "id", "partnerId", "partner_id", "partnerCode", "code"):
            v = _s(p.get(k))
            if v:
                partner_lookup[v] = info
                partner_lookup[_canon_partner(v)] = info

    rider_lookup: Dict[str, Dict[str, Any]] = {}
    for r in rider_profiles or []:
        name = _s(r.get("fullName") or r.get("name"))
        city_r = _s(r.get("city"))
        is_own = bool(
            _s(r.get("deliveryFleetMode") or r.get("riderType")).lower() in ("partner_own_fleet", "own_fleet")
            or _s(r.get("_id")).lower().startswith("own-")
        )
        info = {"id": _s(r.get("riderCode") or r.get("_id")), "name": name or "Delivery Captain", "city": city_r, "isOwnFleet": is_own}
        for k in ("_id", "id", "riderId", "rider_id", "riderCode", "code", "userId"):
            v = _s(r.get(k))
            if v:
                rider_lookup[v] = info
                rider_lookup[_canon_rider(v)] = info

    order_city_map: Dict[str, str] = {}
    order_store_map: Dict[str, str] = {}
    order_rider_map: Dict[str, str] = {}
    for o in orders or []:
        oid = _s(o.get("_id") or o.get("id"))
        ocode = _s(o.get("code") or o.get("orderCode"))
        ocity = _s((o.get("address") or {}).get("city") or (o.get("partner") or {}).get("city") or o.get("city"))
        sname = _s((o.get("partner") or {}).get("name") or o.get("partnerName"))
        rname = _s((o.get("rider") or {}).get("name") or (o.get("deliveryRider") or {}).get("name"))
        for key in (oid, ocode):
            if not key:
                continue
            if ocity:
                order_city_map[key] = ocity
            if sname:
                order_store_map[key] = sname
            if rname:
                order_rider_map[key] = rname

    # Resolve IST filter bounds
    f_obj = FinanceV2Filters(timeframe=timeframe or "all", date_from=date_from, date_to=date_to)
    start_ymd, end_ymd = resolve_date_bounds(f_obj)
    role_f = _s(role).lower() or "all"
    city_f = _s(city).lower() or "all"
    pid_f = _canon_partner(partner_id) if _s(partner_id).lower() not in ("", "all") else "all"
    rid_f = _canon_rider(rider_id) if _s(rider_id).lower() not in ("", "all") else "all"
    rf_val = _s(rating_filter).lower() or "all"
    search_q = _s(q).lower()

    # Build normalized review stream from `order_reviews`
    normalized_reviews: List[Dict[str, Any]] = []
    cities_set = set()
    for rev in order_reviews or []:
        created = _s(rev.get("createdAt"))
        ist_date = to_ist_date_str(created) or ""
        oid = _s(rev.get("orderId"))
        ocode = _s(rev.get("orderCode") or oid)
        raw_pid = _s(rev.get("partnerId"))
        raw_rid = _s(rev.get("riderId"))
        cpid = _canon_partner(raw_pid)
        crid = _canon_rider(raw_rid)
        p_info = partner_lookup.get(raw_pid) or partner_lookup.get(cpid) or {}
        r_info = rider_lookup.get(raw_rid) or rider_lookup.get(crid) or {}

        store_name = _s(rev.get("storeName") or p_info.get("name") or order_store_map.get(oid) or order_store_map.get(ocode))
        rider_name = _s(rev.get("riderName") or r_info.get("name") or order_rider_map.get(oid) or order_rider_map.get(ocode))
        cust_name = _s(rev.get("customerName") or "Customer")
        rcity = _s(rev.get("city") or p_info.get("city") or r_info.get("city") or order_city_map.get(oid) or order_city_map.get(ocode) or "Kasganj")
        if rcity:
            cities_set.add(rcity)

        sr = int(rev["storeRating"]) if rev.get("storeRating") is not None else None
        rr = int(rev["riderRating"]) if rev.get("riderRating") is not None else None
        cr = int(rev["customerRating"]) if rev.get("customerRating") is not None else None
        ratings_present = [x for x in (sr, rr, cr) if x is not None]
        min_r = min(ratings_present) if ratings_present else 5
        max_r = max(ratings_present) if ratings_present else 5
        tip_amt = float(rev.get("tipAmount") or 0.0)
        src_role = _s(rev.get("sourceRole") or "customer").lower()

        if (start_ymd or end_ymd) and not date_in_range(ist_date, start_ymd, end_ymd):
            continue
        if city_f != "all" and city_f not in rcity.lower():
            continue
        if pid_f != "all" and cpid != pid_f and raw_pid != _s(partner_id):
            continue
        if rid_f != "all" and crid != rid_f and raw_rid != _s(rider_id):
            continue
        if role_f == "partner" and not (sr is not None or src_role == "partner"):
            continue
        if role_f == "rider" and not (rr is not None or src_role == "rider"):
            continue
        if role_f == "customer" and not (cr is not None or src_role == "customer"):
            continue
        if rf_val == "5" and 5 not in ratings_present:
            continue
        if rf_val == "4" and 4 not in ratings_present:
            continue
        if rf_val == "3_or_less" and min_r > 3:
            continue
        if search_q:
            hay = " ".join([
                _s(rev.get("id") or rev.get("_id")),
                oid,
                ocode,
                store_name,
                rider_name,
                cust_name,
                rcity,
                _s(rev.get("storeFeedback")),
                _s(rev.get("riderFeedback")),
                _s(rev.get("customerFeedback")),
                " ".join(str(t) for t in (rev.get("storeTags") or [])),
                " ".join(str(t) for t in (rev.get("riderTags") or [])),
                " ".join(str(t) for t in (rev.get("customerTags") or [])),
            ]).lower()
            if search_q not in hay:
                continue

        normalized_reviews.append({
            "id": _s(rev.get("id") or rev.get("_id")),
            "orderId": oid,
            "orderCode": ocode,
            "sourceRole": src_role,
            "customerName": cust_name,
            "storeName": store_name,
            "riderName": rider_name,
            "partnerId": cpid or raw_pid,
            "riderId": crid or raw_rid,
            "userId": _s(rev.get("userId")),
            "city": rcity,
            "storeRating": sr,
            "storeFeedback": _s(rev.get("storeFeedback")),
            "storeTags": list(rev.get("storeTags") or []),
            "riderRating": rr,
            "riderFeedback": _s(rev.get("riderFeedback")),
            "riderTags": list(rev.get("riderTags") or []),
            "customerRating": cr,
            "customerFeedback": _s(rev.get("customerFeedback")),
            "customerTags": list(rev.get("customerTags") or []),
            "tipAmount": tip_amt,
            "istDate": ist_date,
            "isLowRating": min_r <= 3,
            "maxRating": max_r,
            "createdAt": created,
        })

    normalized_reviews.sort(key=lambda x: x["createdAt"], reverse=True)

    # Build per-Partner Rating Directory from filtered `partner_reviews` (and fallback from `order_reviews` storeRatings)
    partner_buckets: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    seen_prv_keys = set()
    for pr in partner_reviews or []:
        created = _s(pr.get("createdAt"))
        ist_date = to_ist_date_str(created) or ""
        raw_pid = _s(pr.get("partnerId"))
        cpid = _canon_partner(raw_pid)
        if not cpid:
            continue
        p_info = partner_lookup.get(raw_pid) or partner_lookup.get(cpid) or {}
        pcity = _s(p_info.get("city") or order_city_map.get(_s(pr.get("orderId"))) or "Kasganj")
        rating_val = int(pr.get("rating") or 5)
        if (start_ymd or end_ymd) and not date_in_range(ist_date, start_ymd, end_ymd):
            continue
        if city_f != "all" and city_f not in pcity.lower():
            continue
        if pid_f != "all" and cpid != pid_f:
            continue
        if rf_val == "5" and rating_val != 5:
            continue
        if rf_val == "4" and rating_val != 4:
            continue
        if rf_val == "3_or_less" and rating_val > 3:
            continue
        seen_prv_keys.add(f"{cpid}:{_s(pr.get('orderId'))}:{_s(pr.get('authorRole'))}")
        partner_buckets[cpid].append({
            "rating": rating_val,
            "tags": list(pr.get("tags") or []),
            "comment": _s(pr.get("comment")),
            "createdAt": created,
            "city": pcity,
        })

    # Include `order_reviews.storeRating` when missing in `partner_reviews`
    for rev in normalized_reviews:
        if rev["storeRating"] is None or not rev["partnerId"]:
            continue
        cpid = rev["partnerId"]
        k = f"{cpid}:{rev['orderId']}:{rev['sourceRole']}"
        if k in seen_prv_keys:
            continue
        seen_prv_keys.add(k)
        partner_buckets[cpid].append({
            "rating": int(rev["storeRating"]),
            "tags": rev["storeTags"],
            "comment": rev["storeFeedback"],
            "createdAt": rev["createdAt"],
            "city": rev["city"],
        })

    partner_ratings: List[Dict[str, Any]] = []
    # Also allow showing partners even when search only matches partner name
    all_partner_ids = set(partner_buckets.keys())
    if timeframe == "all" and not start_ymd and not end_ymd and rf_val == "all":
        for p in partner_profiles or []:
            cpid = _canon_partner(p.get("partnerCode") or p.get("_id"))
            if cpid:
                pcity = _s(p.get("city") or "Kasganj")
                if (pid_f == "all" or cpid == pid_f) and (city_f == "all" or city_f in pcity.lower()):
                    all_partner_ids.add(cpid)

    for cpid in all_partner_ids:
        entries = partner_buckets.get(cpid, [])
        p_info = partner_lookup.get(cpid) or {}
        pname = _s(p_info.get("name") or order_store_map.get(cpid) or cpid)
        pcity = _s(p_info.get("city") or (entries[0]["city"] if entries else "Kasganj"))
        if search_q and search_q not in f"{cpid} {pname} {pcity}".lower():
            # Only exclude if neither partner name/city nor any entry comment matches
            if not any(search_q in e["comment"].lower() for e in entries):
                continue
        count = len(entries)
        total_score = sum(e["rating"] for e in entries)
        bayesian = rating_metrics_engine.compute_bayesian_rating(float(total_score), count)
        mod = rating_metrics_engine.compute_partner_rating_modifier(
            bayesian["displayRating"], bayesian["reviewsCount"]
        )
        top_tags = rating_metrics_engine.extract_top_tags(entries, limit=4)
        five_star = sum(1 for e in entries if e["rating"] == 5)
        low_star = sum(1 for e in entries if e["rating"] <= 3)
        last_at = max((e["createdAt"] for e in entries if e["createdAt"]), default="")
        partner_ratings.append({
            "partnerId": cpid,
            "name": pname,
            "city": pcity,
            "avgRating": bayesian["displayRating"] if count > 0 else 0.0,
            "rawAverage": bayesian["rawAverage"] if count > 0 else 0.0,
            "reviewsCount": count,
            "fiveStarCount": five_star,
            "lowStarCount": low_star,
            "tier": mod["ratingTier"],
            "badgeTone": bayesian["badgeTone"],
            "topTags": top_tags,
            "lastReviewedAt": last_at,
        })

    partner_ratings.sort(key=lambda x: (x["reviewsCount"], x["avgRating"]), reverse=True)

    # Build per-Rider Rating Directory from filtered `rider_reviews` + `order_reviews.riderRating`
    rider_buckets: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    seen_rrv_keys = set()
    for rr in rider_reviews or []:
        created = _s(rr.get("createdAt"))
        ist_date = to_ist_date_str(created) or ""
        raw_rid = _s(rr.get("riderId"))
        crid = _canon_rider(raw_rid)
        if not crid:
            continue
        r_info = rider_lookup.get(raw_rid) or rider_lookup.get(crid) or {}
        rcity = _s(r_info.get("city") or order_city_map.get(_s(rr.get("orderId"))) or "Kasganj")
        rating_val = int(rr.get("rating") or 5)
        if (start_ymd or end_ymd) and not date_in_range(ist_date, start_ymd, end_ymd):
            continue
        if city_f != "all" and city_f not in rcity.lower():
            continue
        if rid_f != "all" and crid != rid_f:
            continue
        if rf_val == "5" and rating_val != 5:
            continue
        if rf_val == "4" and rating_val != 4:
            continue
        if rf_val == "3_or_less" and rating_val > 3:
            continue
        seen_rrv_keys.add(f"{crid}:{_s(rr.get('orderId'))}:{_s(rr.get('authorRole'))}")
        rider_buckets[crid].append({
            "rating": rating_val,
            "tags": list(rr.get("tags") or []),
            "comment": _s(rr.get("comment")),
            "tipAmount": float(rr.get("tipAmount") or 0.0),
            "authorRole": _s(rr.get("authorRole") or "customer"),
            "createdAt": created,
            "city": rcity,
        })

    for rev in normalized_reviews:
        if rev["riderRating"] is None or not rev["riderId"]:
            continue
        crid = rev["riderId"]
        k = f"{crid}:{rev['orderId']}:{rev['sourceRole']}"
        if k in seen_rrv_keys:
            continue
        seen_rrv_keys.add(k)
        rider_buckets[crid].append({
            "rating": int(rev["riderRating"]),
            "tags": rev["riderTags"],
            "comment": rev["riderFeedback"],
            "tipAmount": float(rev["tipAmount"] or 0.0),
            "authorRole": rev["sourceRole"],
            "createdAt": rev["createdAt"],
            "city": rev["city"],
        })

    rider_ratings: List[Dict[str, Any]] = []
    all_rider_ids = set(rider_buckets.keys())
    if timeframe == "all" and not start_ymd and not end_ymd and rf_val == "all":
        for r in rider_profiles or []:
            crid = _canon_rider(r.get("riderCode") or r.get("_id"))
            if crid:
                rcity = _s(r.get("city") or "Kasganj")
                if (rid_f == "all" or crid == rid_f) and (city_f == "all" or city_f in rcity.lower()):
                    all_rider_ids.add(crid)

    for crid in all_rider_ids:
        entries = rider_buckets.get(crid, [])
        r_info = rider_lookup.get(crid) or {}
        rname = _s(r_info.get("name") or order_rider_map.get(crid) or crid)
        rcity = _s(r_info.get("city") or (entries[0]["city"] if entries else "Kasganj"))
        if search_q and search_q not in f"{crid} {rname} {rcity}".lower():
            if not any(search_q in e["comment"].lower() for e in entries):
                continue
        count = len(entries)
        total_score = sum(e["rating"] for e in entries)
        bayesian = rating_metrics_engine.compute_bayesian_rating(float(total_score), count)
        tier_info = rating_metrics_engine.compute_captain_tier(
            rating=bayesian["displayRating"],
            reviews_count=count,
            completed_trips=count,
        )
        top_tags = rating_metrics_engine.extract_top_tags(entries, limit=4)
        five_star = sum(1 for e in entries if e["rating"] == 5)
        low_star = sum(1 for e in entries if e["rating"] <= 3)
        tips_earned = round(sum(e["tipAmount"] for e in entries), 2)
        last_at = max((e["createdAt"] for e in entries if e["createdAt"]), default="")
        rider_ratings.append({
            "riderId": crid,
            "name": rname,
            "city": rcity,
            "isOwnFleet": bool(r_info.get("isOwnFleet")),
            "avgRating": bayesian["displayRating"] if count > 0 else 0.0,
            "rawAverage": bayesian["rawAverage"] if count > 0 else 0.0,
            "reviewsCount": count,
            "fiveStarCount": five_star,
            "lowStarCount": low_star,
            "tier": tier_info["tier"],
            "perTripBonus": tier_info["perTripBonus"],
            "tipsEarned": tips_earned,
            "topTags": top_tags,
            "lastReviewedAt": last_at,
        })

    rider_ratings.sort(key=lambda x: (x["reviewsCount"], x["avgRating"]), reverse=True)

    # Summary KPIs over filtered review dataset
    store_scores = [r["storeRating"] for r in normalized_reviews if r["storeRating"] is not None]
    rider_scores = [r["riderRating"] for r in normalized_reviews if r["riderRating"] is not None]
    cust_scores = [r["customerRating"] for r in normalized_reviews if r["customerRating"] is not None]

    # If partner_reviews/rider_reviews had entries directly, prefer true counts in averages
    all_p_scores = [e["rating"] for entries in partner_buckets.values() for e in entries]
    all_r_scores = [e["rating"] for entries in rider_buckets.values() for e in entries]

    final_p_scores = all_p_scores if all_p_scores else store_scores
    final_r_scores = all_r_scores if all_r_scores else rider_scores

    partner_facets_map = {
        _canon_partner(p.get("partnerCode") or p.get("_id")): _s(p.get("businessName") or p.get("storeName") or p.get("name"))
        for p in (partner_profiles or [])
        if _s(p.get("businessName") or p.get("storeName") or p.get("name"))
    }
    rider_facets_map = {
        _canon_rider(r.get("riderCode") or r.get("_id")): _s(r.get("fullName") or r.get("name"))
        for r in (rider_profiles or [])
        if _s(r.get("fullName") or r.get("name"))
    }

    return {
        "ok": True,
        "filtersApplied": {
            "timeframe": timeframe,
            "dateFrom": date_from or "",
            "dateTo": date_to or "",
            "role": role,
            "city": city,
            "partnerId": partner_id,
            "riderId": rider_id,
            "ratingFilter": rating_filter,
            "q": q,
        },
        "summary": {
            "totalReviews": len(normalized_reviews),
            "partnerRatingsCount": len(final_p_scores),
            "riderRatingsCount": len(final_r_scores),
            "customerRatingsCount": len(cust_scores),
            "avgStoreRating": round(sum(final_p_scores) / len(final_p_scores), 1) if final_p_scores else 0.0,
            "avgRiderRating": round(sum(final_r_scores) / len(final_r_scores), 1) if final_r_scores else 0.0,
            "avgCustomerRating": round(sum(cust_scores) / len(cust_scores), 1) if cust_scores else 0.0,
            "flaggedLowCount": sum(1 for r in normalized_reviews if r["isLowRating"]),
            "tipsTotalAmount": round(sum(r["tipAmount"] for r in normalized_reviews), 2),
        },
        "partnerRatings": partner_ratings,
        "riderRatings": rider_ratings,
        "reviews": normalized_reviews,
        "facets": {
            "cities": sorted(cities_set) or ["Kasganj"],
            "partners": [{"id": k, "name": v} for k, v in sorted(partner_facets_map.items(), key=lambda kv: kv[1])],
            "riders": [{"id": k, "name": v} for k, v in sorted(rider_facets_map.items(), key=lambda kv: kv[1])],
        },
    }


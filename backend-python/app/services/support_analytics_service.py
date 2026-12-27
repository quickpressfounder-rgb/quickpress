"""Support System 4-Desk Analytics & KPI Engine (Customer, Partner, Fleet, Legal).

Powers:
- `GET /api/admin/support/desk/{desk}`
- `GET /api/admin/support/desk/{desk}/kpi/{kpi_key}`

Aggregates real-time operational support tickets across Customer Support, Store Partner
Support, Captain/Own-Fleet Support, and Legal/Fraud/Grievance/DPDP Dockets directly from
PostgreSQL using canonical IST calendar logic.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from app.db.admin_repositories import now_iso, support_repository
from app.db.client import database
from app.services.finance_v2_overview import (
    FinanceV2Filters,
    date_in_range,
    resolve_date_bounds,
    to_ist_date_str,
)

IST = timezone(timedelta(hours=5, minutes=30))

VALID_SUPPORT_DESKS = ("customer", "partner", "fleet", "legal")

DESK_META: Dict[str, Dict[str, Any]] = {
    "customer": {
        "key": "customer",
        "title": "Customer Support",
        "roleFilter": "Customer",
        "slaMinutes": 30,
    },
    "partner": {
        "key": "partner",
        "title": "Partner Support",
        "roleFilter": "Partner",
        "slaMinutes": 45,
    },
    "fleet": {
        "key": "fleet",
        "title": "Fleet Support",
        "roleFilter": "Rider",
        "slaMinutes": 20,
    },
    "legal": {
        "key": "legal",
        "title": "Legal Support",
        "roleFilter": "Legal",
        "slaMinutes": 43200,  # 30 days statutory SLA (DPDP / Consumer Grievance)
    },
}

SUPPORT_KPI_META: Dict[str, Dict[str, Any]] = {
    "today_queries": {
        "title": "Today Queries",
        "formula": "Tickets & cases created on current IST calendar date",
        "isCount": True,
    },
    "pending_queries": {
        "title": "Pending Queue",
        "formula": "Unresolved active queries (Open, In progress, Awaiting customer, Escalated)",
        "isCount": True,
    },
    "solved_queries": {
        "title": "Solved & Closed",
        "formula": "Resolved and closed tickets completed by Support & Ops",
        "isCount": True,
    },
    "escalated_queries": {
        "title": "Escalated / Urgent",
        "formula": "High / Urgent or explicitly Escalated unresolved cases",
        "isCount": True,
    },
    "total_queries": {
        "title": "Total Queries",
        "formula": "All support queries matching selected filters",
        "isCount": True,
    },
    "compensation_or_sla": {
        "title": "Compensation & SLA",
        "formula": "Total goodwill credits disbursed (₹) or Legal statutory SLA compliance",
        "isCount": False,
    },
}


def normalize_desk(desk: str) -> str:
    raw = str(desk or "customer").strip().lower()
    if raw in ("rider", "riders", "fleet", "captain", "captains"):
        return "fleet"
    if raw in ("partner", "partners", "store", "stores"):
        return "partner"
    if raw in ("legal", "compliance", "fraud", "grievance", "dpdp"):
        return "legal"
    return "customer"


def _is_solved_status(st: str) -> bool:
    low = str(st or "").strip().lower()
    return low in ("resolved", "closed", "verified_fraud", "dismissed")


def _is_escalated(t: Dict[str, Any]) -> bool:
    if _is_solved_status(t.get("status", "")):
        return False
    prio = str(t.get("priority") or "").lower()
    st = str(t.get("status") or "").lower()
    return prio in ("urgent", "high") or "escalat" in st or "legal" in prio


def _map_fraud_status_to_ticket(raw: str) -> str:
    low = str(raw or "pending").strip().lower()
    if low == "resolved":
        return "Resolved"
    if low in ("dismissed",):
        return "Closed"
    if low == "verified_fraud":
        return "Escalated"
    if low == "investigating":
        return "In progress"
    return "Open"


async def _gather_legal_cases() -> List[Dict[str, Any]]:
    """Aggregate legal_support_tickets, fraud_reports, and DPDP statutory records."""
    legal_docs, fraud_docs, dpdp_logs = await asyncio_gather_safe()
    out: List[Dict[str, Any]] = []
    seen_ids = set()

    for doc in legal_docs:
        tid = str(doc.get("_id") or doc.get("id"))
        seen_ids.add(tid)
        if doc.get("fraudReportId"):
            seen_ids.add(str(doc["fraudReportId"]))
        replies = list(doc.get("replies") or [])
        last_msg = replies[-1] if replies else None
        out.append({
            "_id": tid,
            "id": tid,
            "ticketNumber": doc.get("ticketNumber") or f"LGL-{tid[:6].upper()}",
            "subject": doc.get("subject") or "Legal & Compliance Case",
            "description": doc.get("description") or "",
            "raisedBy": doc.get("raisedBy") or doc.get("reporterName") or "Complainant",
            "phone": doc.get("phone") or "",
            "email": doc.get("email") or "",
            "role": "Legal",
            "source": str(doc.get("source") or "Legal"),
            "priority": str(doc.get("priority") or "High").capitalize(),
            "status": str(doc.get("status") or "Open"),
            "category": str(doc.get("legalType") or doc.get("category") or "Legal & Grievance"),
            "legalType": str(doc.get("legalType") or doc.get("category") or "Consumer Grievance"),
            "statutoryDeadline": doc.get("statutoryDeadline") or "",
            "evidenceUrl": doc.get("evidenceUrl") or (doc.get("photos") or [None])[0],
            "photos": list(doc.get("photos") or []),
            "fraudReportId": doc.get("fraudReportId") or "",
            "refOrder": str(doc.get("refOrder") or doc.get("orderId") or "—"),
            "assignee": doc.get("assignee") or "Legal & Compliance",
            "city": doc.get("city") or "",
            "compensationAmount": float(doc.get("compensationAmount") or 0.0),
            "messagesCount": len(replies),
            "lastMessage": (last_msg.get("body") if last_msg else doc.get("description") or "")[:90],
            "createdAt": doc.get("createdAt") or doc.get("created_at") or now_iso(),
            "updatedAt": doc.get("updatedAt") or doc.get("updated_at") or doc.get("createdAt") or now_iso(),
            "replies": replies,
            "resolvedBy": doc.get("resolvedBy"),
            "resolvedByEmail": doc.get("resolvedByEmail"),
            "resolvedAt": doc.get("resolvedAt"),
            "resolutionReason": doc.get("resolutionReason"),
            "resolutionNotes": doc.get("resolutionNotes"),
        })

    for f in fraud_docs:
        fid = str(f.get("_id") or f.get("id"))
        if fid in seen_ids:
            continue
        seen_ids.add(fid)
        ev_url = f.get("evidenceUrl") or ""
        photos = [ev_url] if ev_url else []
        status_label = _map_fraud_status_to_ticket(str(f.get("status") or "pending"))
        created_at = str(f.get("createdAt") or now_iso())
        out.append({
            "_id": fid,
            "id": fid,
            "ticketNumber": f"FRD-{fid[-5:].upper()}",
            "subject": f"{f.get('scamCategory') or 'Fraud Incident'} — {f.get('suspectInfo') or 'Reported Account'}",
            "description": str(f.get("description") or ""),
            "raisedBy": str(f.get("reporterName") or "Reporter"),
            "phone": str(f.get("reporterPhone") or ""),
            "email": str(f.get("reporterEmail") or ""),
            "role": "Legal",
            "source": "Fraud & Vigilance",
            "priority": "Urgent" if status_label == "Escalated" else "High",
            "status": status_label,
            "category": str(f.get("scamCategory") or "Fraud & Security"),
            "legalType": "Fraud & Vigilance",
            "statutoryDeadline": "",
            "evidenceUrl": ev_url,
            "photos": photos,
            "fraudReportId": fid,
            "suspectInfo": str(f.get("suspectInfo") or ""),
            "refOrder": str(f.get("orderId") or "—"),
            "assignee": "Legal & Vigilance",
            "city": str(f.get("city") or ""),
            "compensationAmount": 0.0,
            "messagesCount": len(f.get("replies") or []) or 1,
            "lastMessage": str(f.get("description") or "")[:90],
            "createdAt": created_at,
            "updatedAt": str(f.get("updatedAt") or created_at),
            "replies": list(f.get("replies") or []),
        })

    for a in dpdp_logs:
        if "dpdp" not in str(a.get("action") or "").lower():
            continue
        aid = str(a.get("id") or a.get("_id"))
        if aid in seen_ids:
            continue
        seen_ids.add(aid)
        created_at = str(a.get("createdAt") or now_iso())
        out.append({
            "_id": aid,
            "id": aid,
            "ticketNumber": f"DPDP-{aid[-5:].upper()}",
            "subject": f"DPDP Section 12 Data Erasure — {a.get('entityId') or 'Customer'}",
            "description": str(a.get("reason") or "Statutory DPDP Section 12 data erasure completed"),
            "raisedBy": str(a.get("entityId") or "Customer"),
            "phone": "",
            "email": "",
            "role": "Legal",
            "source": "DPDP & Privacy",
            "priority": "High",
            "status": "Resolved",
            "category": "DPDP & Privacy",
            "legalType": "DPDP Section 12",
            "statutoryDeadline": created_at[:10],
            "evidenceUrl": "",
            "photos": [],
            "fraudReportId": "",
            "refOrder": "—",
            "assignee": str(a.get("adminName") or "Data Protection Officer"),
            "city": "",
            "compensationAmount": 0.0,
            "messagesCount": 1,
            "lastMessage": str(a.get("reason") or "DPDP erasure completed")[:90],
            "createdAt": created_at,
            "updatedAt": created_at,
            "replies": [],
            "resolvedBy": str(a.get("adminName") or "Admin"),
            "resolvedAt": created_at,
            "resolutionReason": "Statutory DPDP Erasure Executed",
        })

    return out


async def asyncio_gather_safe():
    import asyncio
    return await asyncio.gather(
        database.find_many("legal_support_tickets"),
        database.find_many("fraud_reports"),
        database.find_many("admin_audit_logs"),
    )


async def _load_desk_raw_tickets(desk: str) -> List[Dict[str, Any]]:
    norm = normalize_desk(desk)
    if norm == "legal":
        admin_legal = await support_repository.list(role="Legal")
        legal_extra = await _gather_legal_cases()
        by_id: Dict[str, Dict[str, Any]] = {}
        for item in admin_legal + legal_extra:
            tid = str(item.get("id") or item.get("_id"))
            if tid and tid not in by_id:
                by_id[tid] = item
        out = list(by_id.values())
        out.sort(key=lambda r: str(r.get("updatedAt") or r.get("createdAt") or ""), reverse=True)
        return out

    role_filter = DESK_META[norm]["roleFilter"]
    return await support_repository.list(role=role_filter)


def _apply_filters(
    tickets: List[Dict[str, Any]],
    *,
    desk: str,
    timeframe: str = "all",
    date_from: str = "",
    date_to: str = "",
    status: str = "all",
    priority: str = "all",
    category: str = "all",
    city: str = "all",
    tab: str = "all",
    q: str = "",
) -> tuple[List[Dict[str, Any]], str, FinanceV2Filters]:
    today_ist = datetime.now(IST).strftime("%Y-%m-%d")
    flt = FinanceV2Filters(timeframe=timeframe, date_from=date_from, date_to=date_to)
    start_b, end_b = resolve_date_bounds(flt)

    # First apply date & facet filters (excluding tab) so KPI counters match active filters
    base: List[Dict[str, Any]] = []
    for t in tickets:
        ts = str(t.get("createdAt") or t.get("updatedAt") or "")
        if flt.timeframe != "all" or flt.date_from or flt.date_to:
            d_ist = to_ist_date_str(ts)
            if not d_ist or not date_in_range(d_ist, start_b, end_b):
                continue

        if status and status.lower() != "all":
            st_l = status.lower()
            t_st = str(t.get("status") or "").lower()
            if st_l == "pending":
                if _is_solved_status(t_st):
                    continue
            elif st_l == "solved":
                if not _is_solved_status(t_st):
                    continue
            elif st_l not in t_st and t_st != st_l:
                continue

        if priority and priority.lower() != "all":
            if str(t.get("priority") or "").lower() != priority.lower():
                continue

        if category and category.lower() != "all":
            if category.lower() not in str(t.get("category") or "").lower() and category.lower() not in str(t.get("legalType") or "").lower():
                continue

        if city and city.lower() != "all":
            if str(t.get("city") or "").lower() != city.lower():
                continue

        if q and q.strip():
            needle = q.strip().lower()
            hay = " ".join([
                str(t.get("ticketNumber") or ""),
                str(t.get("id") or ""),
                str(t.get("subject") or ""),
                str(t.get("description") or ""),
                str(t.get("raisedBy") or ""),
                str(t.get("phone") or ""),
                str(t.get("email") or ""),
                str(t.get("refOrder") or ""),
                str(t.get("city") or ""),
                str(t.get("category") or ""),
                str(t.get("assignee") or ""),
            ]).lower()
            if needle not in hay:
                continue

        base.append(t)

    # Apply workspace tab filter if set
    if tab and tab.lower() != "all":
        t_low = tab.lower()
        filtered_tab: List[Dict[str, Any]] = []
        for t in base:
            t_ist = to_ist_date_str(str(t.get("createdAt") or ""))
            if t_low == "today":
                if t_ist == today_ist:
                    filtered_tab.append(t)
            elif t_low == "pending":
                if not _is_solved_status(str(t.get("status") or "")):
                    filtered_tab.append(t)
            elif t_low == "solved":
                if _is_solved_status(str(t.get("status") or "")):
                    filtered_tab.append(t)
            elif t_low == "escalated":
                if _is_escalated(t):
                    filtered_tab.append(t)
            elif t_low == "fraud":
                if "fraud" in str(t.get("source") or "").lower() or "fraud" in str(t.get("legalType") or "").lower() or t.get("fraudReportId"):
                    filtered_tab.append(t)
            elif t_low == "dpdp":
                if "dpdp" in str(t.get("legalType") or "").lower() or "privacy" in str(t.get("category") or "").lower():
                    filtered_tab.append(t)
            elif t_low == "grievance":
                if "fraud" not in str(t.get("source") or "").lower() and "dpdp" not in str(t.get("legalType") or "").lower():
                    filtered_tab.append(t)
            else:
                filtered_tab.append(t)
        return filtered_tab, today_ist, flt

    return base, today_ist, flt


async def _build_all_desk_counts() -> Dict[str, Dict[str, int]]:
    import asyncio
    today_ist = datetime.now(IST).strftime("%Y-%m-%d")
    cust, prt, flt_tix, leg = await asyncio.gather(
        _load_desk_raw_tickets("customer"),
        _load_desk_raw_tickets("partner"),
        _load_desk_raw_tickets("fleet"),
        _load_desk_raw_tickets("legal"),
    )
    res: Dict[str, Dict[str, int]] = {}
    for k, arr in (("customer", cust), ("partner", prt), ("fleet", flt_tix), ("legal", leg)):
        res[k] = {
            "total": len(arr),
            "pending": sum(1 for x in arr if not _is_solved_status(str(x.get("status") or ""))),
            "today": sum(1 for x in arr if to_ist_date_str(str(x.get("createdAt") or "")) == today_ist),
        }
    return res


async def build_support_desk_dataset(
    desk: str = "customer",
    *,
    timeframe: str = "all",
    date_from: str = "",
    date_to: str = "",
    status: str = "all",
    priority: str = "all",
    category: str = "all",
    city: str = "all",
    tab: str = "all",
    q: str = "",
) -> Dict[str, Any]:
    norm_desk = normalize_desk(desk)
    raw_all = await _load_desk_raw_tickets(norm_desk)

    base_filtered, today_ist, flt = _apply_filters(
        raw_all,
        desk=norm_desk,
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        status=status,
        priority=priority,
        category=category,
        city=city,
        tab="all",
        q=q,
    )
    tab_items, _, _ = _apply_filters(
        raw_all,
        desk=norm_desk,
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        status=status,
        priority=priority,
        category=category,
        city=city,
        tab=tab,
        q=q,
    )

    total_count = len(base_filtered)
    today_count = sum(1 for x in base_filtered if to_ist_date_str(str(x.get("createdAt") or "")) == today_ist)
    pending_count = sum(1 for x in base_filtered if not _is_solved_status(str(x.get("status") or "")))
    solved_count = sum(1 for x in base_filtered if _is_solved_status(str(x.get("status") or "")))
    escalated_count = sum(1 for x in base_filtered if _is_escalated(x))
    total_comp = round(sum(float(x.get("compensationAmount") or 0.0) for x in base_filtered), 2)
    resolution_rate = round((solved_count / total_count) * 100, 1) if total_count > 0 else 100.0

    # Daily incoming vs solved trend (up to 14 active days or recent range)
    daily_map: Dict[str, Dict[str, int]] = defaultdict(lambda: {"incoming": 0, "solved": 0})
    cat_counts: Dict[str, int] = defaultdict(int)
    status_counts: Dict[str, int] = defaultdict(int)
    city_set = set()
    cat_set = set()

    for t in base_filtered:
        d_ist = to_ist_date_str(str(t.get("createdAt") or "")) or today_ist
        daily_map[d_ist]["incoming"] += 1
        if _is_solved_status(str(t.get("status") or "")):
            daily_map[d_ist]["solved"] += 1
        cat_lbl = str(t.get("category") or t.get("legalType") or "General").strip() or "General"
        cat_counts[cat_lbl] += 1
        st_lbl = str(t.get("status") or "Open").strip() or "Open"
        status_counts[st_lbl] += 1

    for t in raw_all:
        if t.get("city"):
            city_set.add(str(t["city"]).strip())
        c_val = str(t.get("category") or t.get("legalType") or "").strip()
        if c_val:
            cat_set.add(c_val)

    daily_series = [
        {"date": d, "incoming": vals["incoming"], "solved": vals["solved"]}
        for d, vals in sorted(daily_map.items())
    ][-21:]

    cat_dist = [
        {"label": k, "value": v}
        for k, v in sorted(cat_counts.items(), key=lambda kv: kv[1], reverse=True)[:8]
    ]
    status_dist = [
        {"label": k, "value": v}
        for k, v in sorted(status_counts.items(), key=lambda kv: kv[1], reverse=True)
    ]

    desk_counts = await _build_all_desk_counts()

    return {
        "ok": True,
        "desk": norm_desk,
        "deskTitle": DESK_META[norm_desk]["title"],
        "todayIst": today_ist,
        "filtersApplied": {
            "timeframe": flt.timeframe,
            "dateFrom": flt.date_from,
            "dateTo": flt.date_to,
            "status": status,
            "priority": priority,
            "category": category,
            "city": city,
            "tab": tab,
            "q": q,
        },
        "summary": {
            "totalQueries": total_count,
            "allTimeDeskTotal": len(raw_all),
            "todayQueries": today_count,
            "pendingQueries": pending_count,
            "solvedQueries": solved_count,
            "escalatedQueries": escalated_count,
            "resolutionRate": resolution_rate,
            "totalCompensation": total_comp,
            "fraudCount": sum(1 for x in raw_all if "fraud" in str(x.get("source") or "").lower() or x.get("fraudReportId")),
            "dpdpCount": sum(1 for x in raw_all if "dpdp" in str(x.get("legalType") or "").lower()),
        },
        "deskCounts": desk_counts,
        "charts": {
            "dailySeries": daily_series,
            "categoryDistribution": cat_dist,
            "statusDistribution": status_dist,
        },
        "items": tab_items,
        "facets": {
            "cities": sorted(c for c in city_set if c),
            "categories": sorted(c for c in cat_set if c),
        },
    }


async def get_support_desk_kpi_drilldown(
    desk: str,
    kpi_key: str,
    *,
    timeframe: str = "all",
    date_from: str = "",
    date_to: str = "",
    status: str = "all",
    priority: str = "all",
    category: str = "all",
    city: str = "all",
    q: str = "",
    limit: int = 300,
) -> Dict[str, Any]:
    norm_desk = normalize_desk(desk)
    safe_key = kpi_key if kpi_key in SUPPORT_KPI_META else "today_queries"
    meta = SUPPORT_KPI_META[safe_key]

    dataset = await build_support_desk_dataset(
        norm_desk,
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        status=status,
        priority=priority,
        category=category,
        city=city,
        tab="all",
        q=q,
    )
    items: List[Dict[str, Any]] = dataset["items"]
    today_ist = dataset["todayIst"]

    if safe_key == "today_queries":
        rows = [t for t in items if to_ist_date_str(str(t.get("createdAt") or "")) == today_ist]
        headline = float(len(rows))
        label = f"New queries received today ({today_ist} IST)"
    elif safe_key == "pending_queries":
        rows = [t for t in items if not _is_solved_status(str(t.get("status") or ""))]
        headline = float(len(rows))
        label = "Active unresolved queue requiring support reply or action"
    elif safe_key == "solved_queries":
        rows = [t for t in items if _is_solved_status(str(t.get("status") or ""))]
        headline = float(len(rows))
        label = f"Resolved & Closed ({dataset['summary']['resolutionRate']}% resolution rate)"
    elif safe_key == "escalated_queries":
        rows = [t for t in items if _is_escalated(t)]
        headline = float(len(rows))
        label = "High/Urgent & explicitly escalated open cases"
    elif safe_key == "compensation_or_sla":
        if norm_desk == "legal":
            rows = list(items)
            headline = float(dataset["summary"]["resolutionRate"])
            label = "Statutory compliance & resolution rate (%)"
        else:
            rows = [t for t in items if float(t.get("compensationAmount") or 0.0) > 0]
            headline = round(sum(float(t.get("compensationAmount") or 0.0) for t in rows), 2)
            label = f"Total goodwill credits across {len(rows)} ticket(s)"
    else:
        rows = list(items)
        headline = float(len(rows))
        label = "All matching support tickets"

    # Groupings for drilldown cards
    cat_map: Dict[str, Dict[str, Any]] = defaultdict(lambda: {"count": 0, "amount": 0.0})
    day_map: Dict[str, Dict[str, Any]] = defaultdict(lambda: {"count": 0, "amount": 0.0})
    st_map: Dict[str, Dict[str, Any]] = defaultdict(lambda: {"count": 0, "amount": 0.0})

    for t in rows:
        c = str(t.get("category") or "General")
        comp = float(t.get("compensationAmount") or 0.0)
        cat_map[c]["count"] += 1
        cat_map[c]["amount"] = round(cat_map[c]["amount"] + comp, 2)

        d = to_ist_date_str(str(t.get("createdAt") or "")) or today_ist
        day_map[d]["count"] += 1
        day_map[d]["amount"] = round(day_map[d]["amount"] + comp, 2)

        s = str(t.get("status") or "Open")
        st_map[s]["count"] += 1
        st_map[s]["amount"] = round(st_map[s]["amount"] + comp, 2)

    is_count = bool(meta["isCount"])
    return {
        "ok": True,
        "desk": norm_desk,
        "deskTitle": DESK_META[norm_desk]["title"],
        "kpiKey": safe_key,
        "meta": {
            **meta,
            "isCount": is_count if safe_key != "compensation_or_sla" else False,
        },
        "todayIst": today_ist,
        "filtersApplied": dataset["filtersApplied"],
        "headlineValue": int(headline) if is_count else headline,
        "headlineLabel": label,
        "isCountHeadline": is_count and safe_key != "compensation_or_sla",
        "isPercentHeadline": safe_key == "compensation_or_sla" and norm_desk == "legal",
        "subStats": [
            {"label": "Today Queries", "value": dataset["summary"]["todayQueries"]},
            {"label": "Pending", "value": dataset["summary"]["pendingQueries"]},
            {"label": "Solved", "value": dataset["summary"]["solvedQueries"]},
            {"label": "Resolution Rate", "value": f"{dataset['summary']['resolutionRate']}%"},
        ],
        "summaryGroups": [
            {"group": k, "count": v["count"], "amount": v["amount"]}
            for k, v in sorted(st_map.items(), key=lambda kv: kv[1]["count"], reverse=True)
        ],
        "dayBreakdown": [
            {"date": k, "count": v["count"], "amount": v["amount"]}
            for k, v in sorted(day_map.items())
        ][-21:],
        "categoryBreakdown": [
            {"group": k, "count": v["count"], "amount": v["amount"]}
            for k, v in sorted(cat_map.items(), key=lambda kv: kv[1]["count"], reverse=True)[:10]
        ],
        "rows": rows[:limit],
        "facets": dataset["facets"],
    }

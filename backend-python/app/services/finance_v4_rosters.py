"""QuickPress Finance V4 Rosters, Cycles, COD Vault Custody & Global Cross-App Feed.

Clean single-source builders for:
- Partner 7-Day Rolling Payout Roster (`maturedPayable` vs `accruingPayable`)
- Rider 1-Day (T+1) Daily Payout Roster (`maturedPayable`, `accruingPayable`, COD float hold)
- Unified COD Custody & Verified Cash Deposit Ledger
- Global Cross-App Live Finance Transactions Feed (Orders, Wallets, COD, Payouts, Memberships, Tax)
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
import re
from typing import Any, Dict, List, Optional, Tuple

from app.services.finance_precision import paise_to_inr, sum_paise, to_paise

IST = timezone(timedelta(hours=5, minutes=30))


def _digits10(phone: Any) -> str:
    d = re.sub(r"\D+", "", str(phone or ""))
    return d[-10:] if len(d) >= 10 else d


def _parse_ymd_date(ymd: Optional[str]) -> Optional[date]:
    if not ymd or not re.match(r"^\d{4}-\d{2}-\d{2}$", str(ymd).strip()):
        return None
    try:
        return date.fromisoformat(str(ymd).strip())
    except Exception:
        return None


def _to_ist_iso(ts: Any) -> str:
    if not ts:
        return ""
    if isinstance(ts, datetime):
        dt = ts if ts.tzinfo else ts.replace(tzinfo=timezone.utc)
        return dt.astimezone(IST).isoformat()
    raw = str(ts).strip()
    if not raw:
        return ""
    try:
        clean = raw.replace("Z", "+00:00")
        dt = datetime.fromisoformat(clean)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(IST).isoformat()
    except Exception:
        return raw


def normalize_city_name(raw_city: Any, fallback_city: str = "") -> str:
    """Clean full-address strings mistakenly saved in address.city (e.g. 'Soron Gate, Near Clock Tower, Kasganj, Kasganj' -> 'Kasganj')."""
    txt = str(raw_city or "").strip()
    if not txt:
        return str(fallback_city or "Kasganj").strip() or "Kasganj"
    if "," not in txt:
        return txt
    parts = [p.strip() for p in txt.split(",") if p.strip()]
    filtered: List[str] = []
    for p in parts:
        low = p.lower()
        if low in ("india", "uttar pradesh", "up") or re.fullmatch(r"\d{6}", p):
            continue
        filtered.append(p)
    if filtered:
        return filtered[-1]
    return str(fallback_city or parts[-1] or "Kasganj").strip()


def normalize_locality_name(raw_area: Any, city: str = "", pincode: str = "") -> str:
    """Clean verbose address strings (e.g. 'Soron Gate, Near Clock Tower, Kasganj, Kasganj' -> 'Soron Gate')."""
    txt = str(raw_area or "").strip()
    if not txt:
        return "Unspecified Area"
    parts = [p.strip() for p in txt.split(",") if p.strip()]
    if len(parts) <= 1:
        return txt

    city_l = city.strip().lower()
    pin_s = pincode.strip()
    cleaned: List[str] = []
    for idx, part in enumerate(parts):
        low = part.lower()
        if idx > 0 and (
            low == city_l
            or low in ("india", "uttar pradesh", "up", "delhi", "new delhi")
            or (pin_s and pin_s in low)
            or low.startswith("near ")
            or low.startswith("opp ")
            or low.startswith("opposite ")
        ):
            continue
        cleaned.append(part)

    if cleaned:
        return cleaned[0]
    return parts[0]


def resolve_partner_display_name(
    pid: str,
    prt_doc: Optional[Dict[str, Any]],
    user_by_id: Dict[str, Dict[str, Any]],
    user_by_phone: Dict[str, Dict[str, Any]],
    fallback_name: str = "",
) -> str:
    prt = prt_doc or {}
    for candidate in (
        prt.get("businessName"),
        prt.get("storeName"),
        prt.get("name"),
        fallback_name if fallback_name not in ("", "Store", "QuickPress Partner Store") else "",
        prt.get("ownerName"),
        prt.get("contactName"),
    ):
        s = str(candidate or "").strip()
        if s and s.lower() not in ("quickpress partner store", "store", "none", "null"):
            return s

    uid = str(prt.get("userId") or prt.get("ownerId") or pid or "").strip()
    usr = user_by_id.get(uid) or user_by_phone.get(_digits10(prt.get("phone"))) or {}
    for candidate in (usr.get("businessName"), usr.get("fullName"), usr.get("name"), usr.get("display_name")):
        s = str(candidate or "").strip()
        if s:
            return s

    phone = str(prt.get("phone") or usr.get("phone") or "").strip()
    if phone:
        return f"Store {phone}"
    short = pid.replace("PRT-", "")[:6].upper()
    return f"Partner #{short}" if short else "Partner Store"


def resolve_rider_display_name(
    rid: str,
    rdr_doc: Optional[Dict[str, Any]],
    user_by_id: Dict[str, Dict[str, Any]],
    user_by_phone: Dict[str, Dict[str, Any]],
    fallback_name: str = "",
    uses_own_fleet: bool = False,
) -> str:
    if uses_own_fleet and (not rid or rid == "Unassigned"):
        return "Own Store Fleet"
    rdr = rdr_doc or {}
    for candidate in (
        rdr.get("fullName"),
        rdr.get("name"),
        fallback_name if fallback_name not in ("", "Unassigned", "QuickPress Captain") else "",
    ):
        s = str(candidate or "").strip()
        if s and s.lower() not in ("quickpress captain", "unassigned", "none", "null"):
            return s

    uid = str(rdr.get("userId") or rid or "").strip()
    usr = user_by_id.get(uid) or user_by_phone.get(_digits10(rdr.get("phone"))) or {}
    for candidate in (usr.get("fullName"), usr.get("name"), usr.get("display_name")):
        s = str(candidate or "").strip()
        if s:
            return s

    phone = str(rdr.get("phone") or usr.get("phone") or "").strip()
    if phone:
        return f"Captain {phone}"
    short = rid.replace("CAP-", "").replace("RDR-", "")[:6].upper()
    return f"Captain #{short}" if short else "Unassigned"


def canon_partner_key(raw_pid: str) -> str:
    s = str(raw_pid or "").strip()
    return s[4:] if s.upper().startswith("PRT-") else s


def canon_rider_key(raw_rid: str, rdr_doc: Optional[Dict[str, Any]] = None) -> str:
    doc = rdr_doc or {}
    s = str(doc.get("_id") or doc.get("riderId") or raw_rid or "").strip()
    return s[4:] if s.upper().startswith("CAP-") else s


def build_cod_custody_ledger(
    *,
    evaluated_orders: List[Dict[str, Any]],
    cod_colls_raw: List[Dict[str, Any]],
    cod_deposits_raw: List[Dict[str, Any]],
    rider_deposit_orders_raw: List[Dict[str, Any]],
    wallet_txns_raw: List[Dict[str, Any]],
    rider_by_id: Dict[str, Dict[str, Any]],
    user_by_id: Dict[str, Dict[str, Any]],
    user_by_phone: Dict[str, Dict[str, Any]],
    filters_city: str,
    start_ymd: Optional[str],
    end_ymd: Optional[str],
    date_in_range_fn: Any,
    to_ist_date_fn: Any,
) -> Dict[str, Any]:
    """Synthesize real COD collections from cod_collections + delivered COD orders + verified cash/PG deposits."""
    cod_rows: List[Dict[str, Any]] = []
    seen_cod_order_ids: set[str] = set()

    def _city_allowed(city_val: str) -> bool:
        if not filters_city or filters_city.lower() == "all":
            return True
        if not city_val:
            return True
        return city_val.strip().lower() == filters_city.strip().lower()

    # 1. Explicit cod_collections docs
    for cc in cod_colls_raw or []:
        ymd = to_ist_date_fn(cc.get("collected_at") or cc.get("created_at"))
        if not date_in_range_fn(ymd, start_ymd, end_ymd):
            continue
        oid = str(cc.get("order_id") or cc.get("orderId") or "")
        rid = str(cc.get("rider_id") or cc.get("riderId") or "")
        rdr = rider_by_id.get(rid) or {}
        r_city = str(cc.get("city") or rdr.get("city") or "Kasganj")
        if not _city_allowed(r_city):
            continue
        if oid:
            seen_cod_order_ids.add(oid)
        r_name = resolve_rider_display_name(rid, rdr, user_by_id, user_by_phone)
        collected = round(float(cc.get("collected_amount") or 0.0), 2)
        deposited = round(float(cc.get("deposited_amount") or 0.0), 2)
        pending = max(0.0, round(collected - deposited, 2))
        cod_rows.append({
            "id": str(cc.get("id") or cc.get("_id") or oid),
            "orderId": oid,
            "orderCode": oid,
            "riderId": rid,
            "riderKey": canon_rider_key(rid, rdr),
            "riderName": r_name,
            "city": r_city,
            "collected": collected,
            "deposited": deposited,
            "pending": pending,
            "status": str(cc.get("status") or ("DEPOSITED" if pending <= 0.01 else "CASH_COLLECTED")),
            "utr": str(cc.get("bank_utr") or ""),
            "ymd": ymd or "Unknown",
            "createdAt": str(cc.get("collected_at") or cc.get("created_at") or ""),
            "source": "cod_collections",
        })

    # 2. Synthesize real COD collections directly from realized COD orders missing in cod_collections
    for eo in evaluated_orders:
        fin = eo["financials"]
        if not fin["isRealizedRevenue"] or eo["paymentMode"] != "cod":
            continue
        oid = eo["orderId"]
        if oid in seen_cod_order_ids:
            continue
        seen_cod_order_ids.add(oid)
        collected = round(float(fin["grandTotal"] or 0.0), 2)
        if collected <= 0:
            continue
        rid = str(eo.get("riderId") or "")
        rdr = rider_by_id.get(rid) or {}
        cod_rows.append({
            "id": f"cod-{oid}",
            "orderId": oid,
            "orderCode": eo["orderCode"],
            "riderId": rid,
            "riderKey": canon_rider_key(rid, rdr),
            "riderName": eo["riderName"],
            "city": eo["city"] or "Kasganj",
            "collected": collected,
            "deposited": 0.0,
            "pending": collected,
            "status": "CASH_COLLECTED",
            "utr": "",
            "ymd": eo["ymd"] or "Unknown",
            "createdAt": str(eo.get("createdAt") or ""),
            "source": "customer_orders",
        })

    # 3. Aggregate ALL deposit receipts (cod_deposits, rider_deposit_orders, wallet_transactions kind='cod_deposit')
    deposit_events: List[Dict[str, Any]] = []
    seen_deposit_refs: set[str] = set()
    verified_pool_by_rk: Dict[str, float] = {}
    verified_last_by_rk: Dict[str, Dict[str, Any]] = {}

    def _add_deposit_event(ev: Dict[str, Any]) -> None:
        rk = ev["riderKey"]
        ref_key = f"{rk}|{ev['reference']}|{ev['amount']}|{ev['ymd']}"
        if ev["reference"] and ref_key in seen_deposit_refs:
            return
        if ev["reference"]:
            seen_deposit_refs.add(ref_key)
        deposit_events.append(ev)
        if ev["isVerified"] and rk:
            verified_pool_by_rk[rk] = paise_to_inr(to_paise(verified_pool_by_rk.get(rk, 0.0)) + to_paise(ev["amount"]))
            prev = verified_last_by_rk.get(rk)
            if not prev or str(ev["createdAt"]) >= str(prev["createdAt"]):
                verified_last_by_rk[rk] = ev

    for dp in cod_deposits_raw or []:
        ymd = to_ist_date_fn(dp.get("verifiedAt") or dp.get("createdAt") or dp.get("created_at"))
        if not date_in_range_fn(ymd, start_ymd, end_ymd):
            continue
        rid = str(dp.get("riderId") or dp.get("rider_id") or "")
        rdr = rider_by_id.get(rid) or {}
        r_city = str(dp.get("city") or rdr.get("city") or "Kasganj")
        if not _city_allowed(r_city):
            continue
        amt = round(float(dp.get("depositedAmount") or dp.get("amount") or 0.0), 2)
        if amt <= 0:
            continue
        st = str(dp.get("status") or "verified").lower()
        is_ver = st in ("verified", "paid", "captured", "completed", "success", "settled")
        rk = canon_rider_key(rid, rdr)
        _add_deposit_event({
            "id": str(dp.get("_id") or dp.get("id") or ""),
            "riderId": rid,
            "riderKey": rk,
            "riderName": str(dp.get("riderName") or resolve_rider_display_name(rid, rdr, user_by_id, user_by_phone)),
            "city": r_city,
            "amount": amt,
            "mode": str(dp.get("mode") or dp.get("method") or "CASH_HUB").upper(),
            "reference": str(dp.get("reference") or dp.get("utr") or dp.get("txRef") or dp.get("_id") or ""),
            "status": "VERIFIED" if is_ver else st.upper(),
            "isVerified": is_ver,
            "verifiedBy": str(dp.get("verifiedBy") or dp.get("recordedBy") or ""),
            "notes": str(dp.get("notes") or "Hub / Bank COD Deposit"),
            "ymd": ymd or "Unknown",
            "createdAt": str(dp.get("createdAt") or dp.get("created_at") or ""),
            "source": "cod_deposits",
        })

    for rdo in rider_deposit_orders_raw or []:
        st = str(rdo.get("status") or "").lower()
        if st not in ("paid", "captured", "completed", "success"):
            continue
        ymd = to_ist_date_fn(rdo.get("paidAt") or rdo.get("createdAt"))
        if not date_in_range_fn(ymd, start_ymd, end_ymd):
            continue
        rid = str(rdo.get("riderId") or "")
        rdr = rider_by_id.get(rid) or {}
        r_city = str(rdr.get("city") or "Kasganj")
        if not _city_allowed(r_city):
            continue
        amt = round(float(rdo.get("amount") or 0.0), 2)
        if amt <= 0:
            continue
        rk = canon_rider_key(rid, rdr)
        _add_deposit_event({
            "id": str(rdo.get("_id") or rdo.get("id") or ""),
            "riderId": rid,
            "riderKey": rk,
            "riderName": resolve_rider_display_name(rid, rdr, user_by_id, user_by_phone),
            "city": r_city,
            "amount": amt,
            "mode": "RAZORPAY_UPI",
            "reference": str(rdo.get("razorpayPaymentId") or rdo.get("orderId") or rdo.get("_id") or ""),
            "status": "VERIFIED",
            "isVerified": True,
            "verifiedBy": "Razorpay PG",
            "notes": "Online Captain COD Float Deposit",
            "ymd": ymd or "Unknown",
            "createdAt": str(rdo.get("paidAt") or rdo.get("createdAt") or ""),
            "source": "rider_deposit_orders",
        })

    for wtx in wallet_txns_raw or []:
        if str(wtx.get("kind") or "").lower() != "cod_deposit":
            continue
        st = str(wtx.get("status") or "success").lower()
        if st not in ("success", "paid", "completed", "verified"):
            continue
        ymd = to_ist_date_fn(wtx.get("created_at") or wtx.get("createdAt"))
        if not date_in_range_fn(ymd, start_ymd, end_ymd):
            continue
        rid = str(wtx.get("rider_id") or wtx.get("riderId") or wtx.get("user_id") or "")
        rdr = rider_by_id.get(rid) or {}
        r_city = str(rdr.get("city") or "Kasganj")
        if not _city_allowed(r_city):
            continue
        amt = round(float(wtx.get("amount") or 0.0), 2)
        if amt <= 0:
            continue
        rk = canon_rider_key(rid, rdr)
        _add_deposit_event({
            "id": str(wtx.get("_id") or wtx.get("id") or ""),
            "riderId": rid,
            "riderKey": rk,
            "riderName": resolve_rider_display_name(rid, rdr, user_by_id, user_by_phone),
            "city": r_city,
            "amount": amt,
            "mode": str(wtx.get("method") or "UPI").upper(),
            "reference": str(wtx.get("reference") or wtx.get("_id") or ""),
            "status": "VERIFIED",
            "isVerified": True,
            "verifiedBy": "System PG",
            "notes": str(wtx.get("title") or wtx.get("notes") or "COD Deposit"),
            "ymd": ymd or "Unknown",
            "createdAt": str(wtx.get("created_at") or wtx.get("createdAt") or ""),
            "source": "wallet_transactions",
        })

    # 4. Allocate verified deposit pool FIFO onto synthetic customer_orders cod_rows
    cod_rows.sort(key=lambda r: (str(r.get("createdAt") or r.get("ymd") or ""), str(r.get("id") or "")))
    remaining_pool = dict(verified_pool_by_rk)
    # Subtract any deposits already stamped explicitly inside cod_collections
    for cr in cod_rows:
        if cr["source"] == "cod_collections" and cr["deposited"] > 0 and cr["riderKey"] in remaining_pool:
            remaining_pool[cr["riderKey"]] = max(
                0.0,
                paise_to_inr(to_paise(remaining_pool[cr["riderKey"]]) - to_paise(cr["deposited"])),
            )

    for cr in cod_rows:
        if cr["source"] == "cod_collections":
            continue
        rk = cr["riderKey"]
        avail = remaining_pool.get(rk, 0.0)
        if avail > 0 and cr["pending"] > 0:
            take = min(cr["pending"], avail)
            cr["deposited"] = paise_to_inr(to_paise(cr["deposited"]) + to_paise(take))
            cr["pending"] = max(0.0, paise_to_inr(to_paise(cr["collected"]) - to_paise(cr["deposited"])))
            remaining_pool[rk] = max(0.0, paise_to_inr(to_paise(avail) - to_paise(take)))
            last_dep = verified_last_by_rk.get(rk)
            if cr["pending"] <= 0.01:
                cr["status"] = "DEPOSITED"
            else:
                cr["status"] = "PARTIAL_DEPOSIT"
            if last_dep:
                cr["utr"] = last_dep.get("reference") or ""

    # 5. Per-Rider COD Custody Summary
    by_rider_cod: Dict[str, Dict[str, Any]] = {}
    for cr in cod_rows:
        rk = cr["riderKey"] or cr["riderName"]
        rid = cr["riderId"] or rk
        rdr = rider_by_id.get(rid) or rider_by_id.get(rk) or {}
        ent = by_rider_cod.setdefault(rk, {
            "riderId": str(rdr.get("_id") or rid),
            "riderKey": rk,
            "riderName": cr["riderName"],
            "phone": str(rdr.get("phone") or ""),
            "city": cr["city"] or "Kasganj",
            "ordersCount": 0,
            "collected": 0.0,
            "deposited": 0.0,
            "pendingCashInHand": 0.0,
            "profileCashInHand": round(float(rdr.get("cashInHand") or 0.0), 2),
            "depositsCount": 0,
            "lastDepositAt": "",
            "lastDepositRef": "",
            "lastDepositMode": "",
        })
        ent["ordersCount"] += 1
        ent["collected"] = paise_to_inr(to_paise(ent["collected"]) + to_paise(cr["collected"]))
        ent["deposited"] = paise_to_inr(to_paise(ent["deposited"]) + to_paise(cr["deposited"]))
        ent["pendingCashInHand"] = max(0.0, paise_to_inr(to_paise(ent["collected"]) - to_paise(ent["deposited"])))

    for ev in deposit_events:
        rk = ev["riderKey"]
        if not rk:
            continue
        rdr = rider_by_id.get(ev["riderId"]) or rider_by_id.get(rk) or {}
        ent = by_rider_cod.setdefault(rk, {
            "riderId": str(rdr.get("_id") or ev["riderId"] or rk),
            "riderKey": rk,
            "riderName": ev["riderName"],
            "phone": str(rdr.get("phone") or ""),
            "city": ev["city"] or "Kasganj",
            "ordersCount": 0,
            "collected": 0.0,
            "deposited": 0.0,
            "pendingCashInHand": 0.0,
            "profileCashInHand": round(float(rdr.get("cashInHand") or 0.0), 2),
            "depositsCount": 0,
            "lastDepositAt": "",
            "lastDepositRef": "",
            "lastDepositMode": "",
        })
        ent["depositsCount"] += 1
        if ev["isVerified"]:
            if not ent["ordersCount"]:
                ent["deposited"] = paise_to_inr(to_paise(ent["deposited"]) + to_paise(ev["amount"]))
            if str(ev["ymd"]) >= str(ent["lastDepositAt"] or ""):
                ent["lastDepositAt"] = ev["ymd"]
                ent["lastDepositRef"] = ev["reference"]
                ent["lastDepositMode"] = ev["mode"]

    cod_rows.sort(key=lambda r: (str(r.get("ymd") or ""), str(r.get("id") or "")), reverse=True)
    deposit_events.sort(key=lambda r: (str(r.get("createdAt") or r.get("ymd") or ""), str(r.get("id") or "")), reverse=True)
    rider_cod_summary = sorted(
        by_rider_cod.values(),
        key=lambda x: (x["pendingCashInHand"], x["collected"]),
        reverse=True,
    )

    total_collected = paise_to_inr(sum_paise(c["collected"] for c in cod_rows))
    total_deposited = paise_to_inr(sum_paise(ev["amount"] for ev in deposit_events if ev["isVerified"]))
    # Cap deposited count cleanly when cod_collections had pre-stamped deposits not duplicated in deposit_events
    coll_dep = paise_to_inr(sum_paise(c["deposited"] for c in cod_rows))
    total_deposited_effective = max(total_deposited, coll_dep)
    total_pending = max(0.0, paise_to_inr(to_paise(total_collected) - to_paise(total_deposited_effective)))

    return {
        "codRows": cod_rows,
        "codDepositEvents": deposit_events,
        "riderCodSummary": rider_cod_summary,
        "totalCollected": total_collected,
        "totalDeposited": total_deposited_effective,
        "totalPending": total_pending,
        "byRiderMap": {r["riderKey"]: r for r in rider_cod_summary},
    }


def _extract_bank_info(doc: Dict[str, Any], holder_fallback: str) -> Dict[str, Any]:
    bank = doc.get("bankDetails") or doc.get("payoutBankDetails") or doc.get("bank") or {}
    if not isinstance(bank, dict):
        bank = {}
    raw_acc = str(bank.get("accountNumber") or doc.get("accountNumber") or "").strip()
    masked = f"•••• {raw_acc[-4:]}" if len(raw_acc) >= 4 else "Not Linked"
    upi = str(bank.get("upiId") or doc.get("upiId") or "").strip()
    ifsc = str(bank.get("ifsc") or doc.get("ifsc") or "").strip().upper()
    bname = str(bank.get("bankName") or doc.get("bankName") or ("UPI Linked" if upi else "Not Linked")).strip()
    return {
        "accountHolder": str(bank.get("accountHolder") or holder_fallback or "").strip(),
        "bankName": bname,
        "accountNumberMasked": masked,
        "ifsc": ifsc,
        "upiId": upi,
        "verified": bool(bank.get("verified") or raw_acc or upi),
    }


def build_partner_payout_roster(
    *,
    partner_by_id: Dict[str, Dict[str, Any]],
    evaluated_orders: List[Dict[str, Any]],
    bonus_rows: List[Dict[str, Any]],
    partner_wallets_raw: List[Dict[str, Any]],
    disbursals_raw: List[Dict[str, Any]],
    user_by_id: Dict[str, Dict[str, Any]],
    user_by_phone: Dict[str, Dict[str, Any]],
    partner_cycle_days: int,
    filters_city: str,
    filters_partner_id: str,
    all_cities_scope: bool,
    allowed_cities_set: set[str],
) -> List[Dict[str, Any]]:
    wallet_by_pk: Dict[str, Dict[str, Any]] = {}
    for w in partner_wallets_raw or []:
        wid = str(w.get("partnerId") or w.get("accountId") or w.get("_id") or w.get("id") or "")
        if wid:
            wallet_by_pk[canon_partner_key(wid)] = w

    last_disb_by_pk: Dict[str, Dict[str, Any]] = {}
    for d in disbursals_raw or []:
        if str(d.get("status") or "").upper() != "PAID" or str(d.get("entityType") or "partner").lower() != "partner":
            continue
        eid = str(d.get("entityId") or "").strip()
        if not eid:
            continue
        pk = canon_partner_key(eid)
        prev = last_disb_by_pk.get(pk)
        if not prev or str(d.get("paidAt") or "") >= str(prev.get("paidAt") or ""):
            last_disb_by_pk[pk] = d

    # Canonical unique partner map
    canon_partners: Dict[str, Tuple[str, Dict[str, Any]]] = {}
    for pid, pdoc in partner_by_id.items():
        pk = canon_partner_key(pid)
        if not pk:
            continue
        existing = canon_partners.get(pk)
        if not existing:
            canon_partners[pk] = (pid, pdoc)
        else:
            canon_partners[pk] = (existing[0], {**existing[1], **pdoc})

    # Include any order partners even if missing in partner_profiles
    orders_by_pk: Dict[str, List[Dict[str, Any]]] = {}
    for eo in evaluated_orders:
        fin = eo["financials"]
        if not fin["isRealizedRevenue"]:
            continue
        pid = str(eo.get("partnerId") or "")
        pk = canon_partner_key(pid) or eo["partnerName"]
        orders_by_pk.setdefault(pk, []).append(eo)
        if pk not in canon_partners:
            canon_partners[pk] = (pid or pk, {"_id": pid or pk, "businessName": eo["partnerName"], "city": eo["city"], "area": eo["area"], "pincode": eo["pincode"]})

    bonuses_by_pk: Dict[str, float] = {}
    for b in bonus_rows:
        if b.get("entityType") == "partner":
            pk = canon_partner_key(str(b.get("entityId") or ""))
            bonuses_by_pk[pk] = paise_to_inr(to_paise(bonuses_by_pk.get(pk, 0.0)) + to_paise(b.get("amount") or 0.0))

    roster: List[Dict[str, Any]] = []
    for pk, (pid, pdoc) in canon_partners.items():
        p_orders = orders_by_pk.get(pk, [])
        p_city = str(pdoc.get("city") or (p_orders[0]["city"] if p_orders else "") or "Kasganj").strip()
        if not all_cities_scope and allowed_cities_set and p_city and p_city.lower() not in allowed_cities_set:
            continue
        if filters_city and filters_city.lower() != "all" and p_city and p_city.lower() != filters_city.strip().lower():
            continue
        if filters_partner_id and filters_partner_id.lower() != "all":
            if canon_partner_key(filters_partner_id) != pk and filters_partner_id != pid:
                continue

        display_name = resolve_partner_display_name(pid, pdoc, user_by_id, user_by_phone, p_orders[0]["partnerName"] if p_orders else "")
        gross_vol = paise_to_inr(sum_paise(eo["financials"]["grandTotal"] for eo in p_orders))
        comm_amt = paise_to_inr(sum_paise(eo["financials"]["platformCommission"] for eo in p_orders))
        comm_gst = paise_to_inr(sum_paise(eo["taxBreakdown"]["commissionGst"] for eo in p_orders))
        tds_amt = paise_to_inr(sum_paise(eo["taxBreakdown"]["tds"] for eo in p_orders))
        tcs_amt = paise_to_inr(sum_paise(eo["taxBreakdown"]["tcs"] for eo in p_orders))
        laundry_gst = paise_to_inr(sum_paise(eo["taxBreakdown"]["laundryGst"] for eo in p_orders))
        bonus_amt = bonuses_by_pk.get(pk, 0.0)

        order_net = paise_to_inr(sum_paise(eo["financials"]["partnerPayout"] for eo in p_orders))
        settled_amt = paise_to_inr(sum_paise(eo["partnerSettledAmount"] for eo in p_orders) + to_paise(bonus_amt))
        total_earned = paise_to_inr(to_paise(order_net) + to_paise(bonus_amt))

        matured_payable = paise_to_inr(sum_paise(eo["partnerPendingAmount"] for eo in p_orders if eo.get("partnerMatured")))
        due_strictly_today = paise_to_inr(sum_paise(eo["partnerPendingAmount"] for eo in p_orders if eo.get("partnerDueToday")))
        overdue_backlog = paise_to_inr(sum_paise(eo["partnerPendingAmount"] for eo in p_orders if eo.get("partnerOverdue")))
        accruing_payable = paise_to_inr(sum_paise(eo["partnerPendingAmount"] for eo in p_orders if not eo.get("partnerMatured")))
        net_payable = paise_to_inr(to_paise(matured_payable) + to_paise(accruing_payable))

        matured_oids = [eo["orderId"] for eo in p_orders if eo.get("partnerMatured") and eo["partnerPendingAmount"] > 0.01]
        due_today_oids = [eo["orderId"] for eo in p_orders if eo.get("partnerDueToday") and eo["partnerPendingAmount"] > 0.01]
        overdue_oids = [eo["orderId"] for eo in p_orders if eo.get("partnerOverdue") and eo["partnerPendingAmount"] > 0.01]
        accruing_dates = sorted([str(eo.get("partnerUnlockDate") or "") for eo in p_orders if not eo.get("partnerMatured") and eo["partnerPendingAmount"] > 0.01 and eo.get("partnerUnlockDate")])
        next_unlock = accruing_dates[0] if accruing_dates else ""

        last_utr_row = last_disb_by_pk.get(pk)
        utr = str((last_utr_row or {}).get("utr") or next((eo.get("settlementUtr") for eo in p_orders if eo.get("settlementUtr")), ""))
        paid_at = str((last_utr_row or {}).get("paidAt") or "")

        if total_earned > 0 and net_payable <= 0.01:
            st_label = "SETTLED"
        elif due_strictly_today > 0.01:
            st_label = "DUE_TODAY"
        elif overdue_backlog > 0.01:
            st_label = "OVERDUE_DUE"
        elif accruing_payable > 0.01:
            st_label = "CYCLE_ACTIVE"
        else:
            st_label = "IDLE"

        wdoc = wallet_by_pk.get(pk) or {}
        phone = str(pdoc.get("phone") or pdoc.get("contactPhone") or (user_by_id.get(pid) or {}).get("phone") or "").strip()
        is_reg = bool(any(eo.get("isGstRegisteredPartner") for eo in p_orders) or str(pdoc.get("gstRegistrationType") or "").lower() == "regular" or pdoc.get("gstin"))

        roster.append({
            "partnerId": str(pdoc.get("_id") or pid),
            "partnerKey": pk,
            "businessName": display_name,
            "ownerName": str(pdoc.get("ownerName") or pdoc.get("contactName") or ""),
            "phone": phone,
            "city": p_city,
            "area": normalize_locality_name(pdoc.get("area") or (p_orders[0]["area"] if p_orders else ""), p_city, str(pdoc.get("pincode") or "")),
            "pincode": str(pdoc.get("pincode") or (p_orders[0]["pincode"] if p_orders else "") or ""),
            "gstRegistrationType": "Regular GSTIN" if is_reg else "Unregistered (<₹20L)",
            "gstin": str(pdoc.get("gstin") or ""),
            "isGstRegistered": is_reg,
            "usesOwnRiders": bool(pdoc.get("usesOwnRiders") is True or pdoc.get("deliveryFleetMode") == "partner_own_fleet"),
            "track": str(pdoc.get("partnerType") or "independent"),
            "bankDetails": _extract_bank_info(pdoc, str(pdoc.get("ownerName") or display_name)),
            "orderCount": len(p_orders),
            "grossRevenue": gross_vol,
            "commissionDeducted": comm_amt,
            "commissionGst": comm_gst,
            "tdsDeducted": tds_amt,
            "tcsDeducted": tcs_amt,
            "laundryGst": laundry_gst,
            "bonusAmount": bonus_amt,
            "totalEarned": total_earned,
            "settledAmount": settled_amt,
            "netPayable": net_payable,
            "maturedPayable": matured_payable,
            "dueStrictlyToday": due_strictly_today,
            "overdueBacklog": overdue_backlog,
            "accruingPayable": accruing_payable,
            "nextUnlockDate": next_unlock,
            "cycleDays": partner_cycle_days,
            "maturedOrderIds": matured_oids,
            "dueStrictlyTodayOrderIds": due_today_oids,
            "overdueOrderIds": overdue_oids,
            "status": st_label,
            "utr": utr,
            "paidAt": paid_at,
            "walletBalance": round(float(wdoc.get("balance") or wdoc.get("currentBalance") or 0.0), 2),
            "hasActivity": len(p_orders) > 0 or total_earned > 0 or settled_amt > 0 or bool(utr),
        })

    roster.sort(key=lambda r: (r["maturedPayable"], r["netPayable"], r["grossRevenue"]), reverse=True)
    return roster


def build_rider_payout_roster(
    *,
    rider_by_id: Dict[str, Dict[str, Any]],
    evaluated_orders: List[Dict[str, Any]],
    bonus_rows: List[Dict[str, Any]],
    rider_wallets_raw: List[Dict[str, Any]],
    disbursals_raw: List[Dict[str, Any]],
    cod_by_rider_map: Dict[str, Dict[str, Any]],
    user_by_id: Dict[str, Dict[str, Any]],
    user_by_phone: Dict[str, Dict[str, Any]],
    rider_cycle_days: int,
    cod_float_limit: float,
    filters_city: str,
    filters_rider_id: str,
    all_cities_scope: bool,
    allowed_cities_set: set[str],
) -> List[Dict[str, Any]]:
    wallet_by_rk: Dict[str, Dict[str, Any]] = {}
    for w in rider_wallets_raw or []:
        wid = str(w.get("riderId") or w.get("rider_id") or w.get("_id") or w.get("id") or "")
        if wid:
            wallet_by_rk[canon_rider_key(wid)] = w

    last_disb_by_rk: Dict[str, Dict[str, Any]] = {}
    for d in disbursals_raw or []:
        if str(d.get("status") or "").upper() != "PAID" or str(d.get("entityType") or "").lower() != "rider":
            continue
        eid = str(d.get("entityId") or "").strip()
        if not eid:
            continue
        rk = canon_rider_key(eid, rider_by_id.get(eid))
        prev = last_disb_by_rk.get(rk)
        if not prev or str(d.get("paidAt") or "") >= str(prev.get("paidAt") or ""):
            last_disb_by_rk[rk] = d

    canon_riders: Dict[str, Tuple[str, Dict[str, Any]]] = {}
    for rid, rdoc in rider_by_id.items():
        rk = canon_rider_key(rid, rdoc)
        if not rk:
            continue
        if rk not in canon_riders:
            canon_riders[rk] = (rid, rdoc)
        else:
            canon_riders[rk] = (canon_riders[rk][0], {**canon_riders[rk][1], **rdoc})

    orders_by_rk: Dict[str, List[Dict[str, Any]]] = {}
    for eo in evaluated_orders:
        fin = eo["financials"]
        if not fin["isRealizedRevenue"] or eo.get("usesOwnRiders"):
            continue
        rid = str(eo.get("riderId") or "").strip()
        rp_amt = float(fin.get("riderPayout") or 0.0)
        if not rid and rp_amt <= 0.0:
            continue
        rdr = rider_by_id.get(rid) or {}
        rk = canon_rider_key(rid, rdr) if rid else "UNASSIGNED"
        orders_by_rk.setdefault(rk, []).append(eo)
        if rk not in canon_riders:
            canon_riders[rk] = (
                rid or "UNASSIGNED",
                {
                    "_id": rid or "UNASSIGNED",
                    "fullName": eo["riderName"] if rid else "Unassigned Captain Accrual",
                    "city": eo["city"],
                },
            )

    bonuses_by_rk: Dict[str, float] = {}
    for b in bonus_rows:
        if b.get("entityType") != "partner":
            rid_b = str(b.get("entityId") or "")
            rk = canon_rider_key(rid_b, rider_by_id.get(rid_b))
            bonuses_by_rk[rk] = paise_to_inr(to_paise(bonuses_by_rk.get(rk, 0.0)) + to_paise(b.get("amount") or 0.0))

    roster: List[Dict[str, Any]] = []
    seen_phone_name: set[str] = set()
    for rk, (rid, rdoc) in canon_riders.items():
        r_orders = orders_by_rk.get(rk, [])
        r_city = str(rdoc.get("city") or (r_orders[0]["city"] if r_orders else "") or "Kasganj").strip()
        if not all_cities_scope and allowed_cities_set and r_city and r_city.lower() not in allowed_cities_set:
            continue
        if filters_city and filters_city.lower() != "all" and r_city and r_city.lower() != filters_city.strip().lower():
            continue
        if filters_rider_id and filters_rider_id.lower() != "all":
            if canon_rider_key(filters_rider_id, rider_by_id.get(filters_rider_id)) != rk and filters_rider_id != rid:
                continue

        phone = str(rdoc.get("phone") or (user_by_id.get(rid) or {}).get("phone") or "").strip()
        display_name = resolve_rider_display_name(rid, rdoc, user_by_id, user_by_phone, r_orders[0]["riderName"] if r_orders else "")
        is_own_fleet = bool(str(rid).startswith("own-") or str(rdoc.get("fleetType") or "").lower() == "own_fleet")

        dedupe_sig = f"{_digits10(phone)}|{display_name.lower()}" if _digits10(phone) else ""
        if dedupe_sig and not r_orders and dedupe_sig in seen_phone_name:
            continue
        if dedupe_sig:
            seen_phone_name.add(dedupe_sig)

        order_payout = paise_to_inr(sum_paise(eo["financials"]["riderPayout"] for eo in r_orders))
        bonus_amt = bonuses_by_rk.get(rk, 0.0)
        settled_amt = paise_to_inr(sum_paise(eo["riderSettledAmount"] for eo in r_orders) + to_paise(bonus_amt))
        total_earned = paise_to_inr(to_paise(order_payout) + to_paise(bonus_amt))

        matured_payable = paise_to_inr(sum_paise(eo["riderPendingAmount"] for eo in r_orders if eo.get("riderMatured")))
        due_strictly_today = paise_to_inr(sum_paise(eo["riderPendingAmount"] for eo in r_orders if eo.get("riderDueToday")))
        overdue_backlog = paise_to_inr(sum_paise(eo["riderPendingAmount"] for eo in r_orders if eo.get("riderOverdue")))
        accruing_payable = paise_to_inr(sum_paise(eo["riderPendingAmount"] for eo in r_orders if not eo.get("riderMatured")))
        net_payable = paise_to_inr(to_paise(matured_payable) + to_paise(accruing_payable))

        matured_oids = [eo["orderId"] for eo in r_orders if eo.get("riderMatured") and eo["riderPendingAmount"] > 0.01]
        due_today_oids = [eo["orderId"] for eo in r_orders if eo.get("riderDueToday") and eo["riderPendingAmount"] > 0.01]
        overdue_oids = [eo["orderId"] for eo in r_orders if eo.get("riderOverdue") and eo["riderPendingAmount"] > 0.01]
        accruing_dates = sorted([str(eo.get("riderUnlockDate") or "") for eo in r_orders if not eo.get("riderMatured") and eo["riderPendingAmount"] > 0.01 and eo.get("riderUnlockDate")])
        next_unlock = accruing_dates[0] if accruing_dates else ""

        cod_info = cod_by_rider_map.get(rk) or {}
        cod_collected = round(float(cod_info.get("collected") or 0.0), 2)
        cod_deposited = round(float(cod_info.get("deposited") or 0.0), 2)
        cod_pending = round(float(cod_info.get("pendingCashInHand") or 0.0), 2)
        cod_hold = bool(cod_pending > cod_float_limit and matured_payable > 0.01)

        last_utr_row = last_disb_by_rk.get(rk)
        utr = str((last_utr_row or {}).get("utr") or next((eo.get("riderSettlementUtr") for eo in r_orders if eo.get("riderSettlementUtr")), ""))
        paid_at = str((last_utr_row or {}).get("paidAt") or "")

        if total_earned > 0 and net_payable <= 0.01:
            st_label = "SETTLED"
        elif cod_hold:
            st_label = "COD_HOLD"
        elif due_strictly_today > 0.01:
            st_label = "DUE_TODAY"
        elif overdue_backlog > 0.01:
            st_label = "OVERDUE_DUE"
        elif accruing_payable > 0.01:
            st_label = "CYCLE_ACTIVE"
        else:
            st_label = "IDLE"

        wdoc = wallet_by_rk.get(rk) or {}
        is_unassigned_placeholder = bool(rk == "UNASSIGNED" or rid == "UNASSIGNED")
        roster.append({
            "riderId": str(rdoc.get("_id") or rid),
            "riderKey": rk,
            "riderName": display_name,
            "phone": phone,
            "city": r_city,
            "vehicle": str(rdoc.get("vehicleType") or rdoc.get("vehicleModel") or rdoc.get("vehicle") or "Motorcycle"),
            "usesOwnFleet": is_own_fleet,
            "isUnassignedPlaceholder": is_unassigned_placeholder,
            "bankDetails": _extract_bank_info(rdoc, display_name, ),
            "tripCount": len(r_orders),
            "baseFare": order_payout,
            "distanceSurge": 0.0,
            "tips": 0.0,
            "bonusAmount": bonus_amt,
            "totalEarned": total_earned,
            "settledAmount": settled_amt,
            "netPayable": net_payable,
            "maturedPayable": matured_payable,
            "dueStrictlyToday": due_strictly_today,
            "overdueBacklog": overdue_backlog,
            "accruingPayable": accruing_payable,
            "nextUnlockDate": next_unlock,
            "cycleDays": rider_cycle_days,
            "maturedOrderIds": matured_oids,
            "dueStrictlyTodayOrderIds": due_today_oids,
            "overdueOrderIds": overdue_oids,
            "codCollected": cod_collected,
            "codDeposited": cod_deposited,
            "codPendingCash": cod_pending,
            "codLastDepositAt": str(cod_info.get("lastDepositAt") or ""),
            "codLastDepositRef": str(cod_info.get("lastDepositRef") or ""),
            "codHoldWarning": cod_hold,
            "status": st_label,
            "utr": utr,
            "paidAt": paid_at,
            "walletBalance": round(float(wdoc.get("balance") or 0.0), 2),
            "hasActivity": len(r_orders) > 0 or cod_collected > 0 or cod_deposited > 0 or total_earned > 0 or bool(utr),
        })

    roster.sort(key=lambda r: (r["maturedPayable"], r["netPayable"], r["codPendingCash"], r["tripCount"]), reverse=True)
    return roster


def build_global_finance_transactions(
    *,
    evaluated_orders: List[Dict[str, Any]],
    wallet_txns_raw: List[Dict[str, Any]],
    cod_deposit_events: List[Dict[str, Any]],
    disbursals_raw: List[Dict[str, Any]],
    paid_memberships: List[Dict[str, Any]],
    mem_txns_raw: List[Dict[str, Any]],
    referral_rows: List[Dict[str, Any]],
    refund_rows: List[Dict[str, Any]],
    expense_rows: List[Dict[str, Any]],
    challan_rows: List[Dict[str, Any]],
    bonus_rows: List[Dict[str, Any]],
    comp_rows: List[Dict[str, Any]],
    partner_by_id: Dict[str, Dict[str, Any]],
    rider_by_id: Dict[str, Dict[str, Any]],
    user_by_id: Dict[str, Dict[str, Any]],
    user_by_phone: Dict[str, Dict[str, Any]],
    start_ymd: Optional[str],
    end_ymd: Optional[str],
    filters_city: str,
    date_in_range_fn: Any,
    to_ist_date_fn: Any,
    all_cities_scope: bool,
    allowed_cities_set: set[str],
) -> List[Dict[str, Any]]:
    """Consolidate real newest-first financial movements across every QuickPress app & treasury ledger."""
    txs: List[Dict[str, Any]] = []

    def _city_ok(c_val: str) -> bool:
        c_l = str(c_val or "").strip().lower()
        if not all_cities_scope and allowed_cities_set and c_l and c_l != "all cities" and c_l not in allowed_cities_set:
            return False
        if filters_city and filters_city.lower() != "all" and c_l and c_l != "all cities":
            return c_l == filters_city.strip().lower()
        return True

    # 1. Realized Orders & Retained Fees
    for eo in evaluated_orders:
        fin = eo["financials"]
        if fin["isRealizedRevenue"]:
            txs.append({
                "txId": f"ord-{eo['orderId']}",
                "timestamp": _to_ist_iso(eo.get("createdAt")) or f"{eo['ymd']}T00:00:00+05:30",
                "ymd": eo["ymd"],
                "sourceApp": "Customer",
                "eventType": "Order Payment",
                "title": f"Order #{eo['orderCode']} Paid ({eo['paymentMode'].upper()})",
                "direction": "credit",
                "amount": fin["grandTotal"],
                "paymentMode": eo["paymentMode"].upper(),
                "status": eo["status"].upper(),
                "entityType": "order",
                "entityId": eo["orderId"],
                "orderId": eo["orderId"],
                "orderCode": eo["orderCode"],
                "partnerId": eo["partnerId"],
                "riderId": eo["riderId"],
                "customerId": eo["customerId"],
                "actorName": eo["customerName"],
                "counterpartyName": eo["partnerName"],
                "city": eo["city"],
                "area": eo["area"],
                "pincode": eo["pincode"],
                "reference": eo["paymentRef"] or eo["orderCode"],
            })
        elif eo["retainedFee"] > 0:
            txs.append({
                "txId": f"ret-{eo['orderId']}",
                "timestamp": _to_ist_iso(eo.get("createdAt")) or f"{eo['ymd']}T00:00:00+05:30",
                "ymd": eo["ymd"],
                "sourceApp": "Customer",
                "eventType": "Cancellation Fee",
                "title": f"Retained Fee #{eo['orderCode']}",
                "direction": "credit",
                "amount": eo["retainedFee"],
                "paymentMode": eo["paymentMode"].upper(),
                "status": "RETAINED",
                "entityType": "order",
                "entityId": eo["orderId"],
                "orderId": eo["orderId"],
                "orderCode": eo["orderCode"],
                "partnerId": eo["partnerId"],
                "riderId": "",
                "customerId": eo["customerId"],
                "actorName": eo["customerName"],
                "counterpartyName": eo["partnerName"],
                "city": eo["city"],
                "area": eo["area"],
                "pincode": eo["pincode"],
                "reference": eo["orderCode"],
            })

    # 2. Refunds
    for rf in refund_rows:
        txs.append({
            "txId": f"ref-{rf['id']}",
            "timestamp": f"{rf['ymd']}T12:00:00+05:30",
            "ymd": rf["ymd"],
            "sourceApp": "Customer",
            "eventType": "Order Refund",
            "title": f"Refund #{rf['orderCode']} ({rf['reason']})",
            "direction": "refund",
            "amount": rf["amount"],
            "paymentMode": str(rf["paymentMode"]).upper(),
            "status": str(rf["status"]).upper(),
            "entityType": "order" if rf.get("orderId") else "customer",
            "entityId": rf.get("orderId") or rf["id"],
            "orderId": rf.get("orderId") or "",
            "orderCode": rf.get("orderCode") or "",
            "partnerId": "",
            "riderId": "",
            "customerId": "",
            "actorName": rf["customerName"],
            "counterpartyName": rf["partnerName"],
            "city": str(rf.get("city") or "Kasganj"),
            "area": "",
            "pincode": "",
            "reference": rf["id"],
        })

    # 3. Real Wallet Transactions (Customer CRM credits/debits, loyalty redemptions, partner/rider wallet moves)
    for wtx in wallet_txns_raw or []:
        ymd = to_ist_date_fn(wtx.get("created_at") or wtx.get("createdAt"))
        if not date_in_range_fn(ymd, start_ymd, end_ymd):
            continue
        amt = round(float(wtx.get("amount") or 0.0), 2)
        if amt <= 0:
            continue
        uid = str(wtx.get("user_id") or wtx.get("rider_id") or wtx.get("partner_id") or "")
        usr = user_by_id.get(uid) or {}
        u_city = str(wtx.get("city") or usr.get("city") or "All Cities")
        if not _city_ok(u_city):
            continue
        kind = str(wtx.get("kind") or "wallet").lower()
        direction = str(wtx.get("direction") or "credit").lower()
        role_raw = str(wtx.get("role") or usr.get("role") or "customer").lower()
        if wtx.get("rider_id"):
            role_raw = "rider"
        elif wtx.get("partner_id"):
            role_raw = "partner"
        src_app = "Admin CRM" if "admin" in kind else ("Captain" if role_raw == "rider" else ("Partner" if role_raw == "partner" else "Customer"))
        actor = str(usr.get("fullName") or usr.get("name") or usr.get("display_name") or usr.get("phone") or uid[:10] or "Account")
        txs.append({
            "txId": str(wtx.get("_id") or wtx.get("id") or ""),
            "timestamp": _to_ist_iso(wtx.get("created_at") or wtx.get("createdAt")) or f"{ymd}T00:00:00+05:30",
            "ymd": ymd or "Unknown",
            "sourceApp": src_app,
            "eventType": kind.replace("-", " ").replace("_", " ").title(),
            "title": str(wtx.get("title") or kind.replace("-", " ").title()),
            "direction": "credit" if direction == "credit" else "debit",
            "amount": amt,
            "paymentMode": str(wtx.get("method") or "WALLET").upper(),
            "status": str(wtx.get("status") or "SUCCESS").upper(),
            "entityType": "rider" if role_raw == "rider" else ("partner" if role_raw == "partner" else "customer"),
            "entityId": uid,
            "orderId": "",
            "orderCode": "",
            "partnerId": str(wtx.get("partner_id") or "") if role_raw == "partner" else "",
            "riderId": str(wtx.get("rider_id") or "") if role_raw == "rider" else "",
            "customerId": uid if role_raw not in ("rider", "partner") else "",
            "actorName": actor,
            "counterpartyName": "QuickPress Wallet",
            "city": u_city,
            "area": "",
            "pincode": "",
            "reference": str(wtx.get("reference") or wtx.get("_id") or ""),
        })

    # 4. COD Deposit Receipts
    for dep in cod_deposit_events:
        txs.append({
            "txId": f"dep-{dep['id']}",
            "timestamp": _to_ist_iso(dep.get("createdAt")) or f"{dep['ymd']}T00:00:00+05:30",
            "ymd": dep["ymd"],
            "sourceApp": "Captain",
            "eventType": "COD Deposit",
            "title": f"COD Deposit by {dep['riderName']}",
            "direction": "credit",
            "amount": dep["amount"],
            "paymentMode": dep["mode"],
            "status": dep["status"],
            "entityType": "rider",
            "entityId": dep["riderId"],
            "orderId": "",
            "orderCode": "",
            "partnerId": "",
            "riderId": dep["riderId"],
            "customerId": "",
            "actorName": dep["riderName"],
            "counterpartyName": dep["verifiedBy"] or "QuickPress Vault",
            "city": dep["city"],
            "area": "",
            "pincode": "",
            "reference": dep["reference"],
        })

    # 5. Payout Disbursals
    for d in disbursals_raw or []:
        ymd = to_ist_date_fn(d.get("paidAt") or d.get("createdAt"))
        if not date_in_range_fn(ymd, start_ymd, end_ymd):
            continue
        amt = round(float(d.get("amount") or 0.0), 2)
        if amt <= 0:
            continue
        eid = str(d.get("entityId") or "")
        etype = str(d.get("entityType") or "partner").lower()
        name = (
            resolve_rider_display_name(eid, rider_by_id.get(eid), user_by_id, user_by_phone)
            if etype == "rider"
            else resolve_partner_display_name(eid, partner_by_id.get(eid), user_by_id, user_by_phone)
        )
        txs.append({
            "txId": f"disb-{d.get('_id') or d.get('id') or eid}",
            "timestamp": _to_ist_iso(d.get("paidAt") or d.get("createdAt")) or f"{ymd}T00:00:00+05:30",
            "ymd": ymd or "Unknown",
            "sourceApp": "Treasury",
            "eventType": "Captain Payout" if etype == "rider" else "Partner Payout",
            "title": f"UTR Disbursal · {name}",
            "direction": "payout",
            "amount": amt,
            "paymentMode": str(d.get("mode") or "IMPS").upper(),
            "status": str(d.get("status") or "PAID").upper(),
            "entityType": etype,
            "entityId": eid,
            "orderId": "",
            "orderCode": "",
            "partnerId": eid if etype == "partner" else "",
            "riderId": eid if etype == "rider" else "",
            "customerId": "",
            "actorName": name,
            "counterpartyName": "QuickPress Treasury",
            "city": str((rider_by_id.get(eid) if etype == "rider" else partner_by_id.get(eid) or {}).get("city") or "Kasganj"),
            "area": "",
            "pincode": "",
            "reference": str(d.get("utr") or d.get("_id") or ""),
        })

    # 6. Memberships (both paid and audit grants)
    for mt in mem_txns_raw or []:
        ymd = to_ist_date_fn(mt.get("created_at") or mt.get("createdAt"))
        if not date_in_range_fn(ymd, start_ymd, end_ymd):
            continue
        amt = round(float(mt.get("amount") or mt.get("amount_paid") or 0.0), 2)
        uid = str(mt.get("user_id") or "")
        usr = user_by_id.get(uid) or {}
        kind = str(mt.get("type") or mt.get("kind") or "subscribe")
        txs.append({
            "txId": f"mem-{mt.get('_id') or mt.get('id')}",
            "timestamp": _to_ist_iso(mt.get("created_at") or mt.get("createdAt")) or f"{ymd}T00:00:00+05:30",
            "ymd": ymd or "Unknown",
            "sourceApp": "Customer",
            "eventType": "Membership",
            "title": f"Quick+ {str(mt.get('plan_name') or mt.get('plan_id') or '').title()} ({kind.replace('_', ' ').title()})",
            "direction": "credit",
            "amount": amt,
            "paymentMode": str(mt.get("payment_method") or ("ADMIN" if "admin" in kind else "ONLINE")).upper(),
            "status": str(mt.get("status") or mt.get("payment_status") or "ACTIVE").upper(),
            "entityType": "customer",
            "entityId": uid,
            "orderId": "",
            "orderCode": "",
            "partnerId": "",
            "riderId": "",
            "customerId": uid,
            "actorName": str(usr.get("fullName") or usr.get("name") or mt.get("user_name") or "Member"),
            "counterpartyName": "Quick+ Plan",
            "city": str(usr.get("city") or "All Cities"),
            "area": "",
            "pincode": "",
            "reference": str(mt.get("payment_reference") or mt.get("_id") or ""),
        })

    # 7. Expenses & Tax Challans & Bonuses
    for ex in expense_rows:
        txs.append({
            "txId": f"opex-{ex['id']}",
            "timestamp": f"{ex['ymd']}T18:00:00+05:30",
            "ymd": ex["ymd"],
            "sourceApp": "Tax",
            "eventType": "Operating Expense",
            "title": ex["title"],
            "direction": "debit",
            "amount": ex["totalAmount"],
            "paymentMode": ex["category"],
            "status": "LOGGED",
            "entityType": "expense",
            "entityId": ex["id"],
            "orderId": "",
            "orderCode": "",
            "partnerId": "",
            "riderId": "",
            "customerId": "",
            "actorName": ex["vendor"],
            "counterpartyName": ex["category"],
            "city": ex["city"],
            "area": "",
            "pincode": "",
            "reference": ex["id"],
        })

    for ch in challan_rows:
        txs.append({
            "txId": f"chal-{ch['id']}",
            "timestamp": f"{ch['paymentDate']}T18:00:00+05:30",
            "ymd": ch["paymentDate"],
            "sourceApp": "Tax",
            "eventType": "GST Challan",
            "title": f"Challan {ch['cpin']} ({ch['taxPeriod']})",
            "direction": "tax",
            "amount": ch["totalAmount"],
            "paymentMode": "GST PORTAL",
            "status": "PAID",
            "entityType": "challan",
            "entityId": ch["id"],
            "orderId": "",
            "orderCode": "",
            "partnerId": "",
            "riderId": "",
            "customerId": "",
            "actorName": "Govt of India (GST)",
            "counterpartyName": ch["taxPeriod"],
            "city": "All Cities",
            "area": "",
            "pincode": "",
            "reference": ch["cpin"],
        })

    txs.sort(key=lambda t: (str(t.get("timestamp") or ""), str(t.get("txId") or "")), reverse=True)
    return txs


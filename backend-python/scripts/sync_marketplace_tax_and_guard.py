"""Idempotent Live Supabase Migration & Sync Script for Option A Tax, Guard, and Rider Rules.

Updates stale persisted settings cleanly without wiping valid custom overrides:
1. `financial_rules` (`gst`: SAC 9997, 0% default laundry GST, 18% regular, 0.1% TDS, 0.5% TCS, 18% commission GST;
   `pricing` & `fees`: consolidated ₹15 platformFee & ₹0 handlingFee;
   `delivery`: 0-5km ₹249 / 5-8km ₹399 Plus MOV, 50 Elite fair-use cap).
2. `fare_rate_settings` (Single-Rider Round-Trip `₹40` base + `₹8/km`, `40%/60%` opt-out split).
3. `cart_settings` & `admin_settings` (`gstRate=0.0`, `platformFee=15`, `handlingFee=0`).
4. `membership_plans` (`elite` fair-use cap = 50 orders/month).
5. `partner_profiles` / `partners` (backfill `gstRegistrationType` if missing).

Usage:
    PYTHONPATH=. ./venv/bin/python scripts/sync_marketplace_tax_and_guard.py
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from typing import Any, Dict

from app.db.client import database
from app.services.distance_rate_engine import distance_rate_engine
from app.services.marketplace_tax_service import resolve_partner_tax_profile
from app.services.unified_finance_service import DEFAULT_UNIFIED_RULES, unified_finance_service

logger = logging.getLogger(__name__)


async def run_marketplace_sync(admin_id: str = "migration_script") -> Dict[str, Any]:
    """Run idempotent live DB migration across financial_rules, fare_rate_settings, cart, and partners."""
    await database.connect()
    now_iso = datetime.now(timezone.utc).isoformat()
    report: Dict[str, Any] = {"ok": True, "syncedAt": now_iso, "updatedCollections": []}

    # 1. Sync `financial_rules` via update_rules with Option A defaults
    current_rules = await unified_finance_service.get_active_rules()
    gst_patch = {
        **(current_rules.get("gst") or {}),
        "sacCode": "9997",
        "laundryGstRate": 0.0,
        "registeredLaundryGstRate": 0.18,
        "commissionGstRate": 0.18,
        "commissionGstExclusive": True,
        "platformGstRate": 0.18,
        "deliveryGstRate": 0.18,
        "cgstRate": 0.09,
        "sgstRate": 0.09,
        "igstRate": 0.18,
        "tcsRate": 0.005,
        "tdsRate": 0.001,
        "tdsNoPanRate": 0.05,
    }
    pricing_patch = {
        **(current_rules.get("pricing") or {}),
        "platformFee": 15.0,
        "handlingFee": 0.0,
    }
    fees_patch = {
        **(current_rules.get("fees") or {}),
        "platformFee": 15.0,
        "handlingFee": 0.0,
        "handlingFeeEnabled": False,
    }
    delivery_patch = {
        **(current_rules.get("delivery") or {}),
        "plusFreeDeliveryMinOrder": 249.0,
        "plusFreeDeliveryBaseMaxKm": 5.0,
        "plusFreeDelivery8KmMinOrder": 399.0,
        "plusFreeDeliveryMaxKm": 8.0,
        "eliteMonthlyFreeDeliveryCap": 50,
    }
    settlement_patch = {
        **(current_rules.get("settlement") or {}),
        "tcsRate": 0.005,
        "tdsRate": 0.001,
        "tdsNoPanRate": 0.05,
        "commissionGstRate": 0.18,
    }
    commission_patch = {
        **(current_rules.get("commission") or {}),
        "standardRate": 0.25,
        "silverRate": 0.22,
        "goldRate": 0.20,
        "platformCommissionPercent": 25.0,
        "partnerPayoutPercent": 75.0,
    }
    await unified_finance_service.update_rules(
        new_rules={
            "gst": gst_patch,
            "pricing": pricing_patch,
            "fees": fees_patch,
            "delivery": delivery_patch,
            "settlement": settlement_patch,
            "commission": commission_patch,
            "partnerSettlement": {
                **(current_rules.get("partnerSettlement") or {}),
                "tcsRate": 0.005,
                "tdsRate": 0.001,
                "tdsNoPanRate": 0.05,
                "commissionGstRate": 0.18,
            },
        },
        admin_id=admin_id,
        reason="Idempotent Option A Marketplace Tax, Plus Tiered MOV & Fee Consolidation Sync",
    )
    report["updatedCollections"].append("financial_rules")

    # 2. Sync `fare_rate_settings` (Single-Rider Round-Trip ₹40 base + ₹8/km)
    await distance_rate_engine.update_config(
        {
            "singleRiderMode": True,
            "roundTripBaseFare": 40.0,
            "roundTripBaseDistanceKm": 2.0,
            "roundTripExtraKmRate": 8.0,
            "roundTripMinFare": 35.0,
            "optOutPickupSharePercent": 40.0,
            "optOutDeliverySharePercent": 60.0,
        }
    )
    report["updatedCollections"].append("fare_rate_settings")

    # 3. Sync `membership_plans` Elite fair-use cap (999 -> 50)
    await database.collection("membership_plans").update_one(
        {"_id": "elite"},
        {"$set": {"monthly_order_limit": 50, "free_express_count": 50, "updated_at": now_iso}},
    )
    report["updatedCollections"].append("membership_plans")

    # 4. Sync `cart_settings` & `admin_settings`
    await database.collection("cart_settings").update_one(
        {"_id": "default"},
        {"$set": {"platformFee": 15.0, "handling": 0.0, "gstRate": 0.0, "serviceGstRate": 0.18}},
        upsert=True,
    )
    await database.collection("admin_settings").update_one(
        {"_id": "platform"},
        {"$set": {"platformFee": 15.0, "handlingFee": 0.0, "gstPercent": 0.0, "tax_percentage": 0.0}},
        upsert=True,
    )
    report["updatedCollections"].extend(["cart_settings", "admin_settings"])

    # 5. Backfill Partner `gstRegistrationType` on partner_profiles & partners without overriding existing values
    partners = await database.find_many("partner_profiles", {})
    backfilled_partners = 0
    for p in (partners or []):
        if p.get("gstRegistrationType") in ("unregistered", "regular", "composition"):
            continue
        p_tax = resolve_partner_tax_profile(p)
        patch = {
            "gstRegistrationType": p_tax["gstRegistrationType"],
            "is_gst_registered": p_tax["isGstRegistered"],
            "isGstRegistered": p_tax["isGstRegistered"],
            "updatedAt": now_iso,
        }
        pid = p.get("_id")
        if pid:
            await database.update("partner_profiles", {"_id": pid}, patch)
            await database.update("partners", {"_id": pid}, patch)
            backfilled_partners += 1
    report["backfilledPartners"] = backfilled_partners
    return report


if __name__ == "__main__":
    result = asyncio.run(run_marketplace_sync())
    print("Marketplace Option A Sync Complete:", result)


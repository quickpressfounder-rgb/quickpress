"""QuickPress Admin-Controlled Loyalty Program Repository.

Manages:
1. Admin Campaign Configuration (`isActive`, `totalBudgetRupees`, `targetOrdersCount`,
   `pointsPerRupee` default 10 => 10 pts = ₹1, `rewardMode`, `minPointsPerCard`,
   `maxPointsPerCard`, `orderRewardPercent`, `fixedPointsPerCard`, `minOrderValueRupees`,
   `minRedeemPoints`, `issueTrigger`, `unlockPolicy`).
2. Order Scratch Card Generation strictly per Admin rules & remaining budget ceiling.
3. Atomic Scratch Reveal & Pending/Unlocked Points Accounting.
4. Order Delivery Unlock & Cancellation Clawback/Void Protection.
5. Exact Paise-Precision Wallet Conversion (10 points = ₹1.00 real cash).
"""

from __future__ import annotations

import asyncio
import logging
import math
import random
import uuid
from typing import Any, Dict, List, Optional

from app.core.async_locks import LoopScopedKeyedLocks
from app.db.client import database
from app.db.wallet_repositories import wallet_repository
from app.models.user import User, utcnow

logger = logging.getLogger(__name__)

LOYALTY_CAMPAIGN = "loyalty_campaign"
LOYALTY_SCRATCH_CARDS = "loyalty_scratch_cards"
LOYALTY_ACCOUNTS = "loyalty_accounts"
LOYALTY_LEDGER = "loyalty_ledger"

GLOBAL_CAMPAIGN_ID = "global_loyalty_campaign"
DEFAULT_POINTS_PER_RUPEE = 10  # 10 points = ₹1.00 (1 point = 10 paise)
DEFAULT_TOTAL_BUDGET = 50000.0  # ₹50,000 default budget
DEFAULT_TARGET_ORDERS = 5000
DEFAULT_MIN_REDEEM_POINTS = 10  # min ₹1.00 redemption

VALID_REWARD_MODES = ("random_range", "order_percent", "fixed")
VALID_ISSUE_TRIGGERS = ("on_order_placed", "on_delivered")
VALID_UNLOCK_POLICIES = (
    "prepaid_instant_cod_on_delivery",
    "after_delivery",
    "instant_with_cancel_clawback",
)


def _iso(value: Any) -> str:
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return str(value or utcnow().isoformat())


def _points_to_paise(points: int, points_per_rupee: int) -> int:
    rate = max(1, int(points_per_rupee or DEFAULT_POINTS_PER_RUPEE))
    return int(round((int(points) * 100) / rate))


def _paise_to_rupees(paise: int) -> float:
    return round(int(paise) / 100.0, 2)


def _points_worth_rupees(points: int, points_per_rupee: int = DEFAULT_POINTS_PER_RUPEE) -> float:
    return _paise_to_rupees(_points_to_paise(points, points_per_rupee))


class LoyaltyRepository:
    _user_locks = LoopScopedKeyedLocks()
    _card_locks = LoopScopedKeyedLocks()

    def _user_lock(self, user_id: str) -> asyncio.Lock:
        return self._user_locks.get(str(user_id))

    def _card_lock(self, card_id: str) -> asyncio.Lock:
        return self._card_locks.get(str(card_id))

    def _normalize_config_doc(self, doc: Dict[str, Any]) -> Dict[str, Any]:
        is_active = bool(doc.get("isActive", doc.get("enabled", True)))
        title = str(doc.get("title") or doc.get("campaignName") or "Order Loyalty Delight").strip()
        description = str(
            doc.get("description")
            or "Earn scratch cards on laundry orders and convert points to real wallet cash!"
        ).strip()

        total_budget = max(
            0.0,
            round(float(doc.get("totalBudgetRupees") if doc.get("totalBudgetRupees") is not None else doc.get("totalBudget", DEFAULT_TOTAL_BUDGET)), 2),
        )
        target_orders = max(
            1,
            int(doc.get("targetOrdersCount") if doc.get("targetOrdersCount") is not None else doc.get("targetUserCount", DEFAULT_TARGET_ORDERS)),
        )
        points_per_rupee = max(1, int(doc.get("pointsPerRupee") or DEFAULT_POINTS_PER_RUPEE))

        avg_rupees = round(total_budget / target_orders, 2)
        avg_points = int(round(avg_rupees * points_per_rupee))

        min_pts = max(
            1,
            int(
                doc.get("minPointsPerCard")
                if doc.get("minPointsPerCard") is not None
                else doc.get("minPoints") or max(10, int(avg_points * 0.5) or 10)
            ),
        )
        max_pts = max(
            min_pts,
            int(
                doc.get("maxPointsPerCard")
                if doc.get("maxPointsPerCard") is not None
                else doc.get("maxPoints") or max(min_pts + 10, int(avg_points * 1.5) or 100)
            ),
        )

        reward_mode = str(doc.get("rewardMode") or "random_range").strip()
        if reward_mode not in VALID_REWARD_MODES:
            reward_mode = "random_range"

        order_reward_percent = max(0.5, min(50.0, float(doc.get("orderRewardPercent") or 5.0)))
        fixed_points = max(1, int(doc.get("fixedPointsPerCard") or avg_points or 30))
        min_order_value = max(0.0, round(float(doc.get("minOrderValueRupees") or 0.0), 2))
        min_redeem_points = max(1, int(doc.get("minRedeemPoints") or DEFAULT_MIN_REDEEM_POINTS))

        issue_trigger = str(doc.get("issueTrigger") or "on_order_placed").strip()
        if issue_trigger not in VALID_ISSUE_TRIGGERS:
            issue_trigger = "on_order_placed"

        unlock_policy = str(doc.get("unlockPolicy") or "prepaid_instant_cod_on_delivery").strip()
        if unlock_policy not in VALID_UNLOCK_POLICIES:
            unlock_policy = "prepaid_instant_cod_on_delivery"

        spent_budget = max(
            0.0,
            round(float(doc.get("spentBudgetRupees") if doc.get("spentBudgetRupees") is not None else doc.get("spentBudget", 0.0)), 2),
        )
        committed_budget = max(0.0, round(float(doc.get("committedBudgetRupees") or spent_budget), 2))
        # Remaining budget respects redeemed cash and outstanding unvoided liability
        consumed = max(spent_budget, committed_budget)
        remaining_budget = max(0.0, round(total_budget - consumed, 2))

        cards_issued = int(doc.get("totalCardsIssued") if doc.get("totalCardsIssued") is not None else doc.get("cardsIssued", 0))
        cards_scratched = int(doc.get("totalCardsScratched") if doc.get("totalCardsScratched") is not None else doc.get("cardsScratched", 0))
        points_awarded = int(doc.get("totalPointsAwarded") if doc.get("totalPointsAwarded") is not None else doc.get("pointsAwarded", 0))
        points_redeemed = int(doc.get("totalPointsRedeemed") if doc.get("totalPointsRedeemed") is not None else doc.get("pointsRedeemed", 0))

        rate_label = f"{points_per_rupee} Points = ₹1 Real Cash"

        return {
            # Canonical Admin Finance Engine fields
            "campaignId": GLOBAL_CAMPAIGN_ID,
            "isActive": is_active,
            "title": title,
            "description": description,
            "totalBudgetRupees": total_budget,
            "targetOrdersCount": target_orders,
            "pointsPerRupee": points_per_rupee,
            "minPointsPerCard": min_pts,
            "maxPointsPerCard": max_pts,
            "rewardMode": reward_mode,
            "orderRewardPercent": order_reward_percent,
            "fixedPointsPerCard": fixed_points,
            "minOrderValueRupees": min_order_value,
            "minRedeemPoints": min_redeem_points,
            "issueTrigger": issue_trigger,
            "unlockPolicy": unlock_policy,
            "spentBudgetRupees": spent_budget,
            "committedBudgetRupees": committed_budget,
            "remainingBudgetRupees": remaining_budget,
            "totalCardsIssued": cards_issued,
            "totalCardsScratched": cards_scratched,
            "totalPointsAwarded": points_awarded,
            "totalPointsRedeemed": points_redeemed,
            "avgPointsPerCard": avg_points,
            "conversionRateLabel": rate_label,
            # Backward-compatible aliases
            "id": GLOBAL_CAMPAIGN_ID,
            "enabled": is_active,
            "campaignName": title,
            "totalBudget": total_budget,
            "targetUserCount": target_orders,
            "minPoints": min_pts,
            "maxPoints": max_pts,
            "spentBudget": spent_budget,
            "remainingBudget": remaining_budget,
            "cardsIssued": cards_issued,
            "cardsScratched": cards_scratched,
            "pointsAwarded": points_awarded,
            "pointsRedeemed": points_redeemed,
            "avgRupeesPerOrder": avg_rupees,
            "avgPointsPerOrder": avg_points,
            "updatedAt": doc.get("updatedAt") or _iso(utcnow()),
        }

    async def get_campaign_config(self) -> Dict[str, Any]:
        """Fetch active loyalty campaign config with live Admin rules & metrics."""
        doc = await database.collection(LOYALTY_CAMPAIGN).find_one({"_id": GLOBAL_CAMPAIGN_ID})
        if not doc:
            now = _iso(utcnow())
            doc = {
                "_id": GLOBAL_CAMPAIGN_ID,
                "isActive": True,
                "enabled": True,
                "title": "Order Loyalty Delight",
                "campaignName": "Order Loyalty Delight",
                "description": "Earn scratch cards on every laundry order and convert points to real wallet cash!",
                "totalBudgetRupees": DEFAULT_TOTAL_BUDGET,
                "totalBudget": DEFAULT_TOTAL_BUDGET,
                "targetOrdersCount": DEFAULT_TARGET_ORDERS,
                "targetUserCount": DEFAULT_TARGET_ORDERS,
                "pointsPerRupee": DEFAULT_POINTS_PER_RUPEE,
                "minPointsPerCard": 10,
                "minPoints": 10,
                "maxPointsPerCard": 100,
                "maxPoints": 100,
                "rewardMode": "random_range",
                "orderRewardPercent": 5.0,
                "fixedPointsPerCard": 30,
                "minOrderValueRupees": 99.0,
                "minRedeemPoints": DEFAULT_MIN_REDEEM_POINTS,
                "issueTrigger": "on_order_placed",
                "unlockPolicy": "prepaid_instant_cod_on_delivery",
                "spentBudgetRupees": 0.0,
                "spentBudget": 0.0,
                "committedBudgetRupees": 0.0,
                "totalCardsIssued": 0,
                "cardsIssued": 0,
                "totalCardsScratched": 0,
                "cardsScratched": 0,
                "totalPointsAwarded": 0,
                "pointsAwarded": 0,
                "totalPointsRedeemed": 0,
                "pointsRedeemed": 0,
                "createdAt": now,
                "updatedAt": now,
            }
            await database.collection(LOYALTY_CAMPAIGN).update_one(
                {"_id": GLOBAL_CAMPAIGN_ID}, {"$set": doc}, upsert=True
            )
        return self._normalize_config_doc(doc)

    async def update_campaign_config(
        self, payload: Dict[str, Any], admin_id: str = "super_admin"
    ) -> Dict[str, Any]:
        """Update campaign rules from Admin Panel and store canonical + legacy fields."""
        current = await self.get_campaign_config()
        updates: Dict[str, Any] = {"updatedAt": _iso(utcnow()), "updatedBy": admin_id}

        if "isActive" in payload or "enabled" in payload:
            val = bool(payload["isActive"] if "isActive" in payload else payload["enabled"])
            updates["isActive"] = val
            updates["enabled"] = val

        title = payload.get("title") or payload.get("campaignName")
        if title and str(title).strip():
            clean_title = str(title).strip()
            updates["title"] = clean_title
            updates["campaignName"] = clean_title

        if "description" in payload and payload["description"] is not None:
            updates["description"] = str(payload["description"]).strip()

        raw_budget = payload.get("totalBudgetRupees", payload.get("totalBudget"))
        if raw_budget is not None:
            b = max(0.0, round(float(raw_budget), 2))
            updates["totalBudgetRupees"] = b
            updates["totalBudget"] = b

        raw_target = payload.get("targetOrdersCount", payload.get("targetUserCount"))
        if raw_target is not None:
            t = max(1, int(raw_target))
            updates["targetOrdersCount"] = t
            updates["targetUserCount"] = t

        if "pointsPerRupee" in payload and payload["pointsPerRupee"] is not None:
            ppr = max(1, int(payload["pointsPerRupee"]))
            updates["pointsPerRupee"] = ppr

        raw_min = payload.get("minPointsPerCard", payload.get("minPoints"))
        raw_max = payload.get("maxPointsPerCard", payload.get("maxPoints"))
        effective_min = current["minPointsPerCard"]
        if raw_min is not None:
            effective_min = max(1, int(raw_min))
            updates["minPointsPerCard"] = effective_min
            updates["minPoints"] = effective_min
        if raw_max is not None:
            effective_max = max(effective_min, int(raw_max))
            updates["maxPointsPerCard"] = effective_max
            updates["maxPoints"] = effective_max

        if "rewardMode" in payload and str(payload["rewardMode"]) in VALID_REWARD_MODES:
            updates["rewardMode"] = str(payload["rewardMode"])

        if "orderRewardPercent" in payload and payload["orderRewardPercent"] is not None:
            updates["orderRewardPercent"] = max(0.5, min(50.0, round(float(payload["orderRewardPercent"]), 2)))

        if "fixedPointsPerCard" in payload and payload["fixedPointsPerCard"] is not None:
            updates["fixedPointsPerCard"] = max(1, int(payload["fixedPointsPerCard"]))

        if "minOrderValueRupees" in payload and payload["minOrderValueRupees"] is not None:
            updates["minOrderValueRupees"] = max(0.0, round(float(payload["minOrderValueRupees"]), 2))

        if "minRedeemPoints" in payload and payload["minRedeemPoints"] is not None:
            updates["minRedeemPoints"] = max(1, int(payload["minRedeemPoints"]))

        if "issueTrigger" in payload and str(payload["issueTrigger"]) in VALID_ISSUE_TRIGGERS:
            updates["issueTrigger"] = str(payload["issueTrigger"])

        if "unlockPolicy" in payload and str(payload["unlockPolicy"]) in VALID_UNLOCK_POLICIES:
            updates["unlockPolicy"] = str(payload["unlockPolicy"])

        await database.collection(LOYALTY_CAMPAIGN).update_one(
            {"_id": GLOBAL_CAMPAIGN_ID}, {"$set": updates}, upsert=True
        )
        return await self.get_campaign_config()

    async def get_or_create_account(self, user_id: str) -> Dict[str, Any]:
        """Fetch or initialize a customer's loyalty balance account."""
        clean_uid = str(user_id).strip()
        doc = await database.collection(LOYALTY_ACCOUNTS).find_one({"_id": clean_uid})
        if not doc:
            now = _iso(utcnow())
            doc = {
                "_id": clean_uid,
                "userId": clean_uid,
                "pointsBalance": 0,
                "pendingPoints": 0,
                "lifetimeEarned": 0,
                "lifetimeRedeemed": 0,
                "createdAt": now,
                "updatedAt": now,
            }
            await database.collection(LOYALTY_ACCOUNTS).update_one(
                {"_id": clean_uid}, {"$set": doc}, upsert=True
            )
        elif "pendingPoints" not in doc:
            doc["pendingPoints"] = 0
        return doc

    async def _mirror_admin_loyalty(self, user_id: str, points_balance: int, updated_at: str) -> None:
        """Keep Admin/CRM loyalty views in sync with canonical Customer App `loyalty_accounts`."""
        pts = max(0, int(points_balance))
        level = (
            "Platinum Tier"
            if pts >= 1000
            else ("Gold Tier" if pts >= 500 else ("Silver Tier" if pts >= 200 else "Bronze Tier"))
        )
        await asyncio.gather(
            database.update(
                "user_loyalty",
                {"_id": user_id},
                {"_id": user_id, "userId": user_id, "points": pts, "level": level, "updatedAt": updated_at},
                upsert=True,
            ),
            database.update(
                "users",
                {"_id": user_id},
                {"loyaltyPoints": pts, "loyaltyLevel": level, "updatedAt": updated_at},
            ),
            database.update(
                "customers",
                {"_id": user_id},
                {"loyaltyPoints": pts, "loyaltyLevel": level, "updatedAt": updated_at},
            ),
        )

    def _order_amount(self, order: Dict[str, Any]) -> float:
        totals = order.get("totals") or {}
        snap = order.get("financialSnapshot") or {}
        candidates = (
            totals.get("grandTotal"),
            totals.get("itemsTotal"),
            snap.get("customerPayable"),
            order.get("grandTotal"),
            order.get("grand_total"),
            order.get("total"),
            order.get("subtotal"),
        )
        for val in candidates:
            if val is not None:
                try:
                    num = float(val)
                    if num > 0:
                        return round(num, 2)
                except (TypeError, ValueError):
                    pass
        return 0.0

    def _is_prepaid_order(self, order: Dict[str, Any]) -> bool:
        payment = order.get("payment") or {}
        mode = str(payment.get("mode") or order.get("paymentMethod") or order.get("payment_method") or "").strip().lower()
        paid = bool(payment.get("paid"))
        if mode in ("wallet", "upi", "card", "online", "netbanking", "razorpay", "free_promo"):
            return True
        if mode == "cod":
            return False
        return paid

    def _calculate_awarded_points(self, order_amount: float, config: Dict[str, Any]) -> int:
        rate = max(1, int(config["pointsPerRupee"]))
        min_pts = max(1, int(config["minPointsPerCard"]))
        max_pts = max(min_pts, int(config["maxPointsPerCard"]))
        mode = config["rewardMode"]

        if mode == "fixed":
            raw_pts = max(1, int(config["fixedPointsPerCard"]))
        elif mode == "order_percent":
            pct = float(config["orderRewardPercent"]) / 100.0
            raw_rupees = max(0.0, order_amount * pct)
            raw_pts = int(round(raw_rupees * rate))
            raw_pts = max(min_pts, min(max_pts, raw_pts))
        else:
            raw_pts = random.randint(min_pts, max_pts)

        # Hard clamp against Admin's remaining budget
        remaining_rupees = float(config.get("remainingBudgetRupees") or 0.0)
        max_affordable_pts = int(math.floor(remaining_rupees * rate))
        if max_affordable_pts <= 0:
            return 0
        return max(1, min(raw_pts, max_affordable_pts))

    async def issue_order_scratch_card(
        self, order: Dict[str, Any], *, trigger_source: str = "on_order_placed"
    ) -> Optional[Dict[str, Any]]:
        """Issue a scratch card to the customer strictly according to Admin Panel campaign rules."""
        config = await self.get_campaign_config()
        if not config["isActive"]:
            logger.info("Loyalty scratch card skipped: campaign is paused by Admin.")
            return None

        if config["issueTrigger"] != trigger_source:
            return None

        if config["remainingBudgetRupees"] <= 0:
            logger.info("Loyalty scratch card skipped: Admin campaign budget exhausted.")
            return None

        order_key = str(order.get("_id") or order.get("id") or order.get("code") or "").strip()
        order_code = str(order.get("code") or order_key).strip()
        if not order_key:
            return None

        customer = order.get("customer") or {}
        user_id = str(order.get("userId") or order.get("user_id") or customer.get("id") or "").strip()
        if not user_id:
            logger.warning("Could not resolve userId for order %s scratch card.", order_code)
            return None

        order_amount = self._order_amount(order)
        if config["minOrderValueRupees"] > 0 and order_amount < config["minOrderValueRupees"]:
            logger.info(
                "Loyalty scratch card skipped for order %s: amount ₹%.2f < Admin min ₹%.2f",
                order_code,
                order_amount,
                config["minOrderValueRupees"],
            )
            return None

        # Idempotency check: never issue duplicate cards for the same order
        existing = await database.collection(LOYALTY_SCRATCH_CARDS).find_one(
            {"$or": [{"orderId": order_key}, {"orderCode": order_code}]}
        )
        if existing:
            return existing

        points = self._calculate_awarded_points(order_amount, config)
        if points <= 0:
            logger.info("Loyalty scratch card skipped for order %s: remaining budget allows 0 points.", order_code)
            return None

        rate = int(config["pointsPerRupee"])
        # Silent Backend Margin Guard cap: ensure loyalty reward never erodes ₹50 floor
        try:
            from app.services.margin_guard_service import margin_guard_service
            cap_res = await margin_guard_service.cap_loyalty_reward_points(
                points=points,
                points_per_rupee=rate,
                order=order,
                trigger_source=trigger_source,
            )
            if not cap_res.get("eligibleForScratchCard", True) or int(cap_res["cappedPoints"]) <= 0:
                logger.info("Loyalty scratch card ineligible (< ₹5 reward threshold) for order %s.", order_code)
                return None
            points = int(cap_res["cappedPoints"])
        except Exception as mg_err:
            logger.debug("Margin guard loyalty cap skipped for %s: %s", order_code, mg_err)

        worth_rupees = _points_worth_rupees(points, rate)

        policy = config["unlockPolicy"]
        is_prepaid = self._is_prepaid_order(order)
        order_status = str(order.get("status") or "").strip().lower()
        is_already_delivered = order_status in ("delivered", "completed")
        unlocked_for_redemption = (
            is_already_delivered
            or policy == "instant_with_cancel_clawback"
            or (policy == "prepaid_instant_cod_on_delivery" and is_prepaid)
        )

        card_id = f"sc-{uuid.uuid4().hex[:10]}"
        now = _iso(utcnow())

        card_doc: Dict[str, Any] = {
            "_id": card_id,
            "id": card_id,
            "userId": user_id,
            "orderId": order_key,
            "orderCode": order_code,
            "orderAmount": order_amount,
            "points": points,
            "pointsPerRupee": rate,
            "worthRupees": worth_rupees,
            "status": "unscratched",
            "unlockedForRedemption": unlocked_for_redemption,
            "unlockPolicy": policy,
            "rewardMode": config["rewardMode"],
            "title": config["title"],
            "caption": f"Order #{order_code} Reward",
            "createdAt": now,
            "scratchedAt": None,
            "unlockedAt": now if unlocked_for_redemption else None,
        }

        await database.collection(LOYALTY_SCRATCH_CARDS).insert_one(card_doc)

        await database.collection(LOYALTY_CAMPAIGN).update_one(
            {"_id": GLOBAL_CAMPAIGN_ID},
            {
                "$inc": {
                    "cardsIssued": 1,
                    "totalCardsIssued": 1,
                    "committedBudgetRupees": worth_rupees,
                },
                "$set": {"updatedAt": now},
            },
            upsert=True,
        )

        logger.info(
            "Issued scratch card %s (%d pts = ₹%.2f, unlocked=%s) for order %s",
            card_id,
            points,
            worth_rupees,
            unlocked_for_redemption,
            order_code,
        )
        return card_doc

    def _serialize_card(self, d: Dict[str, Any], default_rate: int = DEFAULT_POINTS_PER_RUPEE) -> Dict[str, Any]:
        status = str(d.get("status") or "unscratched")
        is_scratched = status == "scratched"
        is_voided = status == "voided"
        pts = int(d.get("points") or 0)
        rate = max(1, int(d.get("pointsPerRupee") or default_rate))
        worth = float(d.get("worthRupees") if d.get("worthRupees") is not None else _points_worth_rupees(pts, rate))
        unlocked = bool(d.get("unlockedForRedemption", True))

        return {
            "id": str(d.get("id") or d.get("_id")),
            "orderId": str(d.get("orderId") or ""),
            "orderCode": str(d.get("orderCode") or ""),
            # Only reveal exact points after scratch (no pre-scratch leak)
            "points": pts if is_scratched else None,
            "worthRupees": worth if is_scratched else None,
            "reward": (
                "Voided (Order Cancelled)"
                if is_voided
                else f"{pts} Points" if is_scratched else "Scratch to reveal"
            ),
            "caption": (
                "Cancelled order reversal"
                if is_voided
                else (
                    f"Worth ₹{worth:.2f}"
                    + ("" if unlocked else " • Unlocks on delivery")
                    if is_scratched
                    else str(d.get("caption") or "Order Loyalty Reward")
                )
            ),
            "status": status,
            "scratched": is_scratched,
            "unlockedForRedemption": unlocked,
            "createdAt": str(d.get("createdAt") or ""),
            "scratchedAt": d.get("scratchedAt"),
        }

    async def get_user_cards(self, user_id: str) -> List[Dict[str, Any]]:
        """List non-voided scratch cards of a user, newest first."""
        clean_uid = str(user_id).strip()
        config = await self.get_campaign_config()
        docs = await database.find_many(LOYALTY_SCRATCH_CARDS, {"userId": clean_uid})
        docs.sort(key=lambda d: str(d.get("createdAt") or ""), reverse=True)
        return [
            self._serialize_card(d, config["pointsPerRupee"])
            for d in docs
            if str(d.get("status") or "") != "voided"
        ]

    async def get_order_card(self, user_id: str, order_id: str) -> Optional[Dict[str, Any]]:
        """Fetch scratch card for a specific order (scoped to customer)."""
        clean_uid = str(user_id).strip()
        clean_oid = str(order_id).strip()
        config = await self.get_campaign_config()
        card = await database.collection(LOYALTY_SCRATCH_CARDS).find_one(
            {
                "userId": clean_uid,
                "$or": [{"orderId": clean_oid}, {"orderCode": clean_oid}],
            }
        )
        if not card:
            return None
        return self._serialize_card(card, config["pointsPerRupee"])

    async def scratch_card(self, user_id: str, card_id: str) -> Dict[str, Any]:
        """Atomically reveal a scratch card and credit loyalty points to available or pending balance."""
        clean_uid = str(user_id).strip()
        clean_cid = str(card_id).strip()
        config = await self.get_campaign_config()

        async with self._card_lock(clean_cid):
            card = await database.collection(LOYALTY_SCRATCH_CARDS).find_one(
                {"$or": [{"_id": clean_cid}, {"id": clean_cid}]}
            )
            if not card:
                raise ValueError("Scratch card not found")
            if str(card.get("userId")) != clean_uid:
                raise ValueError("Not authorized to scratch this card")
            if card.get("status") == "voided":
                raise ValueError("This reward was voided because the order was cancelled")

            rate = max(1, int(card.get("pointsPerRupee") or config["pointsPerRupee"]))
            points = int(card.get("points") or 0)
            worth_rupees = float(card.get("worthRupees") if card.get("worthRupees") is not None else _points_worth_rupees(points, rate))
            unlocked = bool(card.get("unlockedForRedemption", True))

            if card.get("status") == "scratched":
                account = await self.get_or_create_account(clean_uid)
                avail = int(account.get("pointsBalance") or 0)
                pend = int(account.get("pendingPoints") or 0)
                return {
                    "ok": True,
                    "alreadyScratched": True,
                    "cardId": clean_cid,
                    "card": self._serialize_card(card, rate),
                    "points": points,
                    "pointsAwarded": points,
                    "worthRupees": worth_rupees,
                    "rupeeValue": worth_rupees,
                    "unlockedForRedemption": unlocked,
                    "totalPointsBalance": avail,
                    "newTotalPoints": avail,
                    "pendingPoints": pend,
                    "totalWorthRupees": _points_worth_rupees(avail, rate),
                }

            now = _iso(utcnow())
            updated_card = await database.collection(LOYALTY_SCRATCH_CARDS).find_one_and_update(
                {"_id": card["_id"], "userId": clean_uid, "status": "unscratched"},
                {"$set": {"status": "scratched", "scratchedAt": now}},
            )
            if not updated_card:
                account = await self.get_or_create_account(clean_uid)
                avail = int(account.get("pointsBalance") or 0)
                pend = int(account.get("pendingPoints") or 0)
                return {
                    "ok": True,
                    "alreadyScratched": True,
                    "cardId": clean_cid,
                    "card": self._serialize_card({**card, "status": "scratched"}, rate),
                    "points": points,
                    "pointsAwarded": points,
                    "worthRupees": worth_rupees,
                    "rupeeValue": worth_rupees,
                    "unlockedForRedemption": unlocked,
                    "totalPointsBalance": avail,
                    "newTotalPoints": avail,
                    "pendingPoints": pend,
                    "totalWorthRupees": _points_worth_rupees(avail, rate),
                }

            async with self._user_lock(clean_uid):
                await self.get_or_create_account(clean_uid)
                inc_fields: Dict[str, Any] = {"lifetimeEarned": points}
                if unlocked:
                    inc_fields["pointsBalance"] = points
                else:
                    inc_fields["pendingPoints"] = points
                await database.collection(LOYALTY_ACCOUNTS).update_one(
                    {"_id": clean_uid},
                    {"$inc": inc_fields, "$set": {"updatedAt": now}},
                    upsert=True,
                )

            await database.collection(LOYALTY_LEDGER).insert_one(
                {
                    "_id": f"lgt-{uuid.uuid4().hex[:12]}",
                    "userId": clean_uid,
                    "kind": "scratch_card",
                    "cardId": clean_cid,
                    "orderId": card.get("orderId"),
                    "orderCode": card.get("orderCode"),
                    "points": points,
                    "unlocked": unlocked,
                    "rupeesEquivalent": worth_rupees,
                    "description": (
                        f"Scratched reward for Order #{card.get('orderCode')}"
                        + ("" if unlocked else " (Pending delivery)")
                    ),
                    "createdAt": now,
                }
            )

            await database.collection(LOYALTY_CAMPAIGN).update_one(
                {"_id": GLOBAL_CAMPAIGN_ID},
                {
                    "$inc": {
                        "cardsScratched": 1,
                        "totalCardsScratched": 1,
                        "pointsAwarded": points,
                        "totalPointsAwarded": points,
                    },
                    "$set": {"updatedAt": now},
                },
                upsert=True,
            )

            updated_account = await self.get_or_create_account(clean_uid)
            avail = int(updated_account.get("pointsBalance") or 0)
            pend = int(updated_account.get("pendingPoints") or 0)
            try:
                await self._mirror_admin_loyalty(clean_uid, avail, now)
            except Exception:
                pass

            return {
                "ok": True,
                "alreadyScratched": False,
                "cardId": clean_cid,
                "card": self._serialize_card(updated_card, rate),
                "points": points,
                "pointsAwarded": points,
                "worthRupees": worth_rupees,
                "rupeeValue": worth_rupees,
                "unlockedForRedemption": unlocked,
                "totalPointsBalance": avail,
                "newTotalPoints": avail,
                "pendingPoints": pend,
                "totalWorthRupees": _points_worth_rupees(avail, rate),
            }

    async def handle_order_delivered(self, order: Dict[str, Any]) -> None:
        """Upon delivery completion:
        1. If Admin issueTrigger is 'on_delivered', generate card now.
        2. Unlock any scratched pendingPoints for this order (e.g. COD) into pointsBalance.
        """
        order_key = str(order.get("_id") or order.get("id") or "").strip()
        order_code = str(order.get("code") or order_key).strip()
        if not order_key:
            return

        config = await self.get_campaign_config()
        if config["issueTrigger"] == "on_delivered":
            await self.issue_order_scratch_card(order, trigger_source="on_delivered")

        card = await database.collection(LOYALTY_SCRATCH_CARDS).find_one(
            {"$or": [{"orderId": order_key}, {"orderCode": order_code}]}
        )
        if not card or card.get("status") == "voided" or card.get("unlockedForRedemption"):
            return

        now = _iso(utcnow())
        clean_uid = str(card.get("userId") or "").strip()
        pts = int(card.get("points") or 0)

        async with self._card_lock(str(card["_id"])):
            fresh_card = await database.collection(LOYALTY_SCRATCH_CARDS).find_one({"_id": card["_id"]})
            if not fresh_card or fresh_card.get("unlockedForRedemption") or fresh_card.get("status") == "voided":
                return

            # Re-verify safe margin cap post-delivery for still-unscratched cards
            if fresh_card.get("status") == "unscratched" and pts > 0:
                try:
                    from app.services.margin_guard_service import margin_guard_service
                    rate = int(config.get("pointsPerRupee") or 10)
                    cap_res = await margin_guard_service.cap_loyalty_reward_points(
                        points=pts,
                        points_per_rupee=rate,
                        order=order,
                    )
                    capped_pts = int(cap_res["cappedPoints"])
                    if capped_pts < pts:
                        pts = capped_pts
                        await database.collection(LOYALTY_SCRATCH_CARDS).update_one(
                            {"_id": card["_id"]},
                            {
                                "$set": {
                                    "points": pts,
                                    "worthRupees": _points_worth_rupees(pts, rate),
                                }
                            },
                        )
                except Exception:
                    pass

            await database.collection(LOYALTY_SCRATCH_CARDS).update_one(
                {"_id": card["_id"]},
                {"$set": {"unlockedForRedemption": True, "unlockedAt": now}},
            )

            # If user already scratched while pending, promote pendingPoints -> pointsBalance
            if fresh_card.get("status") == "scratched" and clean_uid and pts > 0:
                async with self._user_lock(clean_uid):
                    account = await self.get_or_create_account(clean_uid)
                    cur_pending = int(account.get("pendingPoints") or 0)
                    move_pts = min(pts, cur_pending)
                    if move_pts > 0:
                        await database.collection(LOYALTY_ACCOUNTS).update_one(
                            {"_id": clean_uid},
                            {
                                "$inc": {"pendingPoints": -move_pts, "pointsBalance": move_pts},
                                "$set": {"updatedAt": now},
                            },
                        )
                    await database.collection(LOYALTY_LEDGER).insert_one(
                        {
                            "_id": f"lgt-{uuid.uuid4().hex[:12]}",
                            "userId": clean_uid,
                            "kind": "delivery_unlock",
                            "cardId": str(card.get("id") or card["_id"]),
                            "orderId": order_key,
                            "orderCode": order_code,
                            "points": move_pts,
                            "description": f"Order #{order_code} delivered — {move_pts} points unlocked for wallet redemption",
                            "createdAt": now,
                        }
                    )

    async def void_order_scratch_card(self, order_id: str, order_code: str = "") -> None:
        """Void order's scratch card when an order is cancelled before pickup, releasing committed budget."""
        clean_oid = str(order_id or "").strip()
        clean_code = str(order_code or clean_oid).strip()
        if not clean_oid:
            return

        card = await database.collection(LOYALTY_SCRATCH_CARDS).find_one(
            {"$or": [{"orderId": clean_oid}, {"orderCode": clean_code}]}
        )
        if not card or card.get("status") == "voided":
            return

        async with self._card_lock(str(card["_id"])):
            fresh = await database.collection(LOYALTY_SCRATCH_CARDS).find_one({"_id": card["_id"]})
            if not fresh or fresh.get("status") == "voided":
                return

            prev_status = str(fresh.get("status") or "unscratched")
            pts = int(fresh.get("points") or 0)
            worth = float(fresh.get("worthRupees") or 0.0)
            uid = str(fresh.get("userId") or "").strip()
            was_unlocked = bool(fresh.get("unlockedForRedemption", True))
            now = _iso(utcnow())

            await database.collection(LOYALTY_SCRATCH_CARDS).update_one(
                {"_id": fresh["_id"]},
                {"$set": {"status": "voided", "voidedAt": now, "unlockedForRedemption": False}},
            )

            # Release committed budget
            await database.collection(LOYALTY_CAMPAIGN).update_one(
                {"_id": GLOBAL_CAMPAIGN_ID},
                {"$inc": {"committedBudgetRupees": -worth}, "$set": {"updatedAt": now}},
            )

            if prev_status == "scratched" and uid and pts > 0:
                new_pts_after = None
                async with self._user_lock(uid):
                    account = await self.get_or_create_account(uid)
                    if not was_unlocked:
                        deduct = min(pts, int(account.get("pendingPoints") or 0))
                        if deduct > 0:
                            await database.collection(LOYALTY_ACCOUNTS).update_one(
                                {"_id": uid},
                                {"$inc": {"pendingPoints": -deduct, "lifetimeEarned": -deduct}, "$set": {"updatedAt": now}},
                            )
                    else:
                        avail = int(account.get("pointsBalance") or 0)
                        deduct = min(pts, avail)
                        if deduct > 0:
                            await database.collection(LOYALTY_ACCOUNTS).update_one(
                                {"_id": uid},
                                {"$inc": {"pointsBalance": -deduct, "lifetimeEarned": -deduct}, "$set": {"updatedAt": now}},
                            )
                            new_pts_after = max(0, avail - deduct)

                    await database.collection(LOYALTY_LEDGER).insert_one(
                        {
                            "_id": f"lgt-{uuid.uuid4().hex[:12]}",
                            "userId": uid,
                            "kind": "order_cancelled_reversal",
                            "cardId": str(fresh.get("id") or fresh["_id"]),
                            "orderId": clean_oid,
                            "orderCode": clean_code,
                            "points": -pts,
                            "rupeesEquivalent": -worth,
                            "description": f"Order #{clean_code} cancelled — scratch reward reversed",
                            "createdAt": now,
                        }
                    )
                if new_pts_after is not None:
                    try:
                        await self._mirror_admin_loyalty(uid, new_pts_after, now)
                    except Exception:
                        pass

    async def redeem_points_to_wallet(self, user: User, points: int) -> Dict[str, Any]:
        """Atomically convert customer loyalty points to QuickPress Wallet Cash at Admin-configured rate."""
        user_id = str(user.id).strip()
        config = await self.get_campaign_config()
        rate = max(1, int(config["pointsPerRupee"]))
        min_redeem = max(1, int(config["minRedeemPoints"]))
        points_to_redeem = int(points)

        if points_to_redeem < min_redeem:
            raise ValueError(f"Minimum {min_redeem} loyalty points required to convert")

        paise = _points_to_paise(points_to_redeem, rate)
        rupees = _paise_to_rupees(paise)
        if rupees <= 0:
            raise ValueError("Redemption amount must be greater than ₹0")

        now = _iso(utcnow())
        async with self._user_lock(user_id):
            account = await self.get_or_create_account(user_id)
            current_points = int(account.get("pointsBalance") or 0)
            if points_to_redeem > current_points:
                raise ValueError(f"Insufficient points. You have {current_points} available points.")

            # Debit loyalty account first under lock, rollback if wallet credit fails
            await database.collection(LOYALTY_ACCOUNTS).update_one(
                {"_id": user_id},
                {
                    "$inc": {"pointsBalance": -points_to_redeem, "lifetimeRedeemed": points_to_redeem},
                    "$set": {"updatedAt": now},
                },
            )

            ref_code = f"loyalty-redeem-{uuid.uuid4().hex[:10]}"
            try:
                wallet_doc, _tx = await wallet_repository.credit(
                    user,
                    rupees,
                    kind="loyalty-redemption",
                    title="Loyalty Points Converted",
                    description=f"Converted {points_to_redeem} Loyalty Points to ₹{rupees:.2f} Wallet Cash ({rate} pts = ₹1)",
                    method="wallet",
                    reference=ref_code,
                )
            except Exception:
                # Exact financial rollback on failure
                await database.collection(LOYALTY_ACCOUNTS).update_one(
                    {"_id": user_id},
                    {
                        "$inc": {"pointsBalance": points_to_redeem, "lifetimeRedeemed": -points_to_redeem},
                        "$set": {"updatedAt": _iso(utcnow())},
                    },
                )
                raise

        await database.collection(LOYALTY_LEDGER).insert_one(
            {
                "_id": f"lgt-{uuid.uuid4().hex[:12]}",
                "userId": user_id,
                "kind": "wallet_redemption",
                "points": -points_to_redeem,
                "rupeesEquivalent": rupees,
                "pointsPerRupee": rate,
                "reference": ref_code,
                "description": f"Converted {points_to_redeem} points to ₹{rupees:.2f} wallet cash",
                "createdAt": now,
            }
        )

        await database.collection(LOYALTY_CAMPAIGN).update_one(
            {"_id": GLOBAL_CAMPAIGN_ID},
            {
                "$inc": {
                    "pointsRedeemed": points_to_redeem,
                    "totalPointsRedeemed": points_to_redeem,
                    "spentBudget": rupees,
                    "spentBudgetRupees": rupees,
                },
                "$set": {"updatedAt": now},
            },
            upsert=True,
        )

        updated_account = await self.get_or_create_account(user_id)
        points_left = int(updated_account.get("pointsBalance") or 0)
        pending_left = int(updated_account.get("pendingPoints") or 0)
        try:
            await self._mirror_admin_loyalty(user_id, points_left, now)
        except Exception:
            pass
        new_worth = _points_worth_rupees(points_left, rate)
        new_wallet_bal = float(wallet_doc.get("balance") or 0.0)

        return {
            "ok": True,
            # Canonical response fields
            "redeemedPoints": points_to_redeem,
            "creditedRupees": rupees,
            "remainingPoints": points_left,
            "pendingPoints": pending_left,
            "walletBalance": new_wallet_bal,
            "newWorthRupees": new_worth,
            "pointsPerRupee": rate,
            # Backward-compatible aliases
            "pointsRedeemed": points_to_redeem,
            "rupeesCredited": rupees,
            "newPointsBalance": points_left,
            "newPointsWorth": new_worth,
            "newWalletBalance": new_wallet_bal,
            "message": f"Transferred {points_to_redeem} points (₹{rupees:.2f}) into your QuickPress Wallet!",
        }

    async def get_dashboard(self, user: User) -> Dict[str, Any]:
        """Full customer loyalty state: balance, pending, value in ₹, rate & scratch cards."""
        user_id = str(user.id).strip()
        config = await self.get_campaign_config()
        rate = int(config["pointsPerRupee"])
        account = await self.get_or_create_account(user_id)
        points = int(account.get("pointsBalance") or 0)
        pending_points = int(account.get("pendingPoints") or 0)
        worth = _points_worth_rupees(points, rate)
        pending_worth = _points_worth_rupees(pending_points, rate)
        cards = await self.get_user_cards(user_id)
        unscratched_count = sum(1 for c in cards if not c.get("scratched"))

        return {
            "pointsBalance": points,
            "pendingPoints": pending_points,
            "worthRupees": worth,
            "pendingWorthRupees": pending_worth,
            "conversionRateLabel": config["conversionRateLabel"],
            "pointsPerRupee": rate,
            "minRedeemPoints": config["minRedeemPoints"],
            "scratchCards": cards,
            "unscratchedCount": unscratched_count,
            "campaignActive": config["isActive"],
        }


loyalty_repository = LoyaltyRepository()

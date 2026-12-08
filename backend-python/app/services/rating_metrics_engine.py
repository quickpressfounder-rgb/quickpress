"""Zomato-Style Rating Metrics, Captain Payout & Partner Commission Modifier Engine.

Unifies:
1. Bayesian / Verified Customer Rating Calculation (prevents fake 5.0★ on <5 review profiles).
2. Color-Coded Zomato Rating Pills (top_rated >=4.5, good >=4.0, average >=3.0, poor <3.0, new <5 reviews).
3. Captain Rating Tiers -> Per-Trip Quality Bonus (+₹5 to +₹10), Dispatch Wave 0 Priority, & Optional Low-Rating Fee.
4. Partner Store Rating Modifiers -> Commission Rate Discount (-1.5% for 4.7★+), Settlement Quality Bonus, & Low-Quality Watch.
"""

from __future__ import annotations

import logging
from collections import Counter
from datetime import datetime, timezone
from typing import Any, Dict, Iterable, List, Optional

from app.db.client import database

logger = logging.getLogger("quickpress.rating_metrics")

RATING_SETTINGS_COLLECTION = "rating_incentive_rules"
RATING_SETTINGS_DOC_ID = "global_rating_incentive_config"

DEFAULT_RATING_INCENTIVE_CONFIG: Dict[str, Any] = {
    "enabled": True,
    "minReviewsForEstablished": 5,
    "bayesianPriorRating": 4.2,
    "bayesianPriorWeight": 5,
    # Captain Rating Tiers & Payout Rules (Option A: 0% base cut + rewards for high rating)
    "platinumMinRating": 4.8,
    "platinumMinTrips": 10,
    "platinumPerTripBonus": 10.0,
    "goldMinRating": 4.5,
    "goldMinTrips": 5,
    "goldPerTripBonus": 5.0,
    "silverMinRating": 4.0,
    "criticalMaxRating": 3.5,
    "lowRatingMinTrips": 5,
    "lowRatingCommissionRate": 0.0,  # 0% default per Option A; Admin can raise e.g. 0.05
    "lowRatingHoldWave0": True,
    "fiveStarInstantBonus": 5.0,  # Instant bonus credited when customer gives 5★ + review
    # Partner Rating Modifiers
    "partnerSuperMinRating": 4.7,
    "partnerSuperMinReviews": 5,
    "partnerSuperCommissionDiscountPct": 1.5,
    "partnerSuperQualityBonusPerOrder": 5.0,
    "partnerLowMaxRating": 3.6,
    "partnerLowCommissionSurchargePct": 2.0,
}


class RatingMetricsEngine:
    """Admin-configurable Zomato-style rating metrics & financial incentive engine."""

    def __init__(self) -> None:
        self._config: Dict[str, Any] = dict(DEFAULT_RATING_INCENTIVE_CONFIG)
        self._initialized: bool = False

    async def initialize(self) -> None:
        try:
            doc = await database.find_one(RATING_SETTINGS_COLLECTION, {"_id": RATING_SETTINGS_DOC_ID})
            if doc:
                merged = dict(DEFAULT_RATING_INCENTIVE_CONFIG)
                for k, v in doc.items():
                    if k not in ("_id", "updatedAt"):
                        merged[k] = v
                self._config = merged
            self._initialized = True
        except Exception as exc:
            logger.debug("Using default rating incentive config (%s)", exc)

    def get_config(self) -> Dict[str, Any]:
        return dict(self._config)

    async def update_config(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        merged = dict(self._config)
        for k, v in (payload or {}).items():
            if k in DEFAULT_RATING_INCENTIVE_CONFIG and v is not None:
                default_val = DEFAULT_RATING_INCENTIVE_CONFIG[k]
                if isinstance(default_val, bool):
                    merged[k] = bool(v)
                elif isinstance(default_val, int):
                    merged[k] = int(v)
                elif isinstance(default_val, float):
                    merged[k] = float(v)
                else:
                    merged[k] = v
        self._config = merged
        try:
            await database.collection(RATING_SETTINGS_COLLECTION).update_one(
                {"_id": RATING_SETTINGS_DOC_ID},
                {
                    "$set": {
                        **merged,
                        "updatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                    }
                },
                upsert=True,
            )
        except Exception as exc:
            logger.warning("Failed persisting rating incentive config: %s", exc)
        return self.get_config()

    def extract_top_tags(self, reviews: Iterable[Dict[str, Any]], limit: int = 4) -> List[str]:
        counter: Counter[str] = Counter()
        for rev in reviews:
            for tag in rev.get("tags") or []:
                clean = str(tag or "").strip()
                if clean:
                    counter[clean] += 1
        return [tag for tag, _ in counter.most_common(limit)]

    def compute_badge_tone(self, rating: float, reviews_count: int) -> str:
        min_req = int(self._config.get("minReviewsForEstablished", 5))
        if reviews_count < min_req:
            return "new"
        if rating >= 4.5:
            return "top_rated"
        if rating >= 4.0:
            return "good"
        if rating >= 3.0:
            return "average"
        return "poor"

    def compute_bayesian_rating(self, raw_sum_stars: float, reviews_count: int) -> Dict[str, Any]:
        """Compute raw average, Zomato-style Bayesian weighted score, and badge tone."""
        count = max(0, int(reviews_count or 0))
        min_req = int(self._config.get("minReviewsForEstablished", 5))
        prior = float(self._config.get("bayesianPriorRating", 4.2))
        weight = int(self._config.get("bayesianPriorWeight", 5))

        is_new = count < min_req
        raw_avg = round(raw_sum_stars / count, 1) if count > 0 else 0.0
        if is_new:
            display_rating = raw_avg
        else:
            display_rating = round(((prior * weight) + raw_sum_stars) / max(1, weight + count), 1)

        badge_tone = self.compute_badge_tone(display_rating, count)
        return {
            "rawAverage": raw_avg,
            "displayRating": display_rating,
            "reviewsCount": count,
            "isNewRating": is_new,
            "badgeTone": badge_tone,
            "badgeLabel": "New" if is_new else f"{display_rating:.1f}",
        }

    def compute_captain_tier(
        self,
        rating: float,
        reviews_count: int = 0,
        completed_trips: Optional[int] = None,
    ) -> Dict[str, Any]:
        """Map Captain rating & volume into Zomato-style Captain Payout Tiers."""
        trips = int(completed_trips if completed_trips is not None else reviews_count)
        r = float(rating or 0.0)
        min_req = int(self._config.get("minReviewsForEstablished", 5))
        plat_min = float(self._config.get("platinumMinRating", 4.8))
        plat_trips = int(self._config.get("platinumMinTrips", 10))
        gold_min = float(self._config.get("goldMinRating", 4.5))
        gold_trips = int(self._config.get("goldMinTrips", 5))
        silver_min = float(self._config.get("silverMinRating", 4.0))
        crit_max = float(self._config.get("criticalMaxRating", 3.5))
        low_min_trips = int(self._config.get("lowRatingMinTrips", 5))

        is_new = reviews_count < min_req and trips < gold_trips
        if is_new:
            return {
                "tier": "New Captain",
                "tierKey": "new",
                "badgeColor": "#64748B",
                "perTripBonus": 0.0,
                "commissionRateOverride": 0.0,
                "dispatchBoost": 0.0,
                "holdWave0": False,
                "nextTier": "Gold Captain",
                "ratingNeeded": gold_min,
                "perksSummary": f"Complete {max(1, min_req - reviews_count)} rated deliveries to unlock Gold & Platinum quality bonuses.",
            }

        if r >= plat_min and trips >= plat_trips:
            bonus = float(self._config.get("platinumPerTripBonus", 10.0))
            return {
                "tier": "Platinum Captain",
                "tierKey": "platinum",
                "badgeColor": "#0F766E",
                "perTripBonus": bonus,
                "commissionRateOverride": 0.0,
                "dispatchBoost": 0.5,
                "holdWave0": False,
                "nextTier": None,
                "ratingNeeded": None,
                "perksSummary": f"+₹{int(bonus)} Quality Bonus per trip · 0% Commission · First Wave 0 Priority",
            }

        if r >= gold_min and trips >= gold_trips:
            bonus = float(self._config.get("goldPerTripBonus", 5.0))
            return {
                "tier": "Gold Captain",
                "tierKey": "gold",
                "badgeColor": "#D97706",
                "perTripBonus": bonus,
                "commissionRateOverride": 0.0,
                "dispatchBoost": 0.3,
                "holdWave0": False,
                "nextTier": "Platinum Captain",
                "ratingNeeded": plat_min,
                "perksSummary": f"+₹{int(bonus)} Quality Bonus per trip · 0% Commission · Dispatch Priority Boost",
            }

        if r >= silver_min:
            return {
                "tier": "Silver Captain",
                "tierKey": "silver",
                "badgeColor": "#24963F",
                "perTripBonus": 0.0,
                "commissionRateOverride": 0.0,
                "dispatchBoost": 0.1,
                "holdWave0": False,
                "nextTier": "Gold Captain",
                "ratingNeeded": gold_min,
                "perksSummary": "0% Commission · Reach 4.5★ to unlock +₹5–₹10 Quality Bonus per delivery.",
            }

        low_fee = float(self._config.get("lowRatingCommissionRate", 0.0))
        if r < crit_max and (reviews_count >= low_min_trips or trips >= low_min_trips):
            return {
                "tier": "Critical Audit",
                "tierKey": "critical",
                "badgeColor": "#DC2626",
                "perTripBonus": 0.0,
                "commissionRateOverride": low_fee,
                "dispatchBoost": -0.5,
                "holdWave0": bool(self._config.get("lowRatingHoldWave0", True)),
                "nextTier": "Silver Captain",
                "ratingNeeded": silver_min,
                "perksSummary": "Wave 0 priority & bonuses paused until rating recovers above 3.8★.",
            }

        return {
            "tier": "Coaching Watch",
            "tierKey": "bronze",
            "badgeColor": "#EA580C",
            "perTripBonus": 0.0,
            "commissionRateOverride": low_fee,
            "dispatchBoost": -0.2,
            "holdWave0": False,
            "nextTier": "Silver Captain",
            "ratingNeeded": silver_min,
            "perksSummary": "Maintain polite pickup & on-time arrival to climb back to 4.0★+.",
        }

    def compute_partner_rating_modifier(
        self,
        rating: float,
        reviews_count: int = 0,
    ) -> Dict[str, Any]:
        """Compute Zomato-style Store Quality modifier for Partner Commission & Search Ranking."""
        r = float(rating or 0.0)
        count = int(reviews_count or 0)
        min_req = int(self._config.get("partnerSuperMinReviews", 5))
        super_min = float(self._config.get("partnerSuperMinRating", 4.7))
        discount_pct = float(self._config.get("partnerSuperCommissionDiscountPct", 1.5))
        bonus_per_order = float(self._config.get("partnerSuperQualityBonusPerOrder", 5.0))
        low_max = float(self._config.get("partnerLowMaxRating", 3.6))
        surcharge_pct = float(self._config.get("partnerLowCommissionSurchargePct", 2.0))

        if count < min_req:
            return {
                "ratingTier": "New Store",
                "ratingTierKey": "new",
                "badgeTone": "new",
                "commissionDeltaPct": 0.0,
                "qualityBonusPerOrder": 0.0,
                "searchRankMultiplier": 1.0,
                "lowRatingAlert": False,
                "benefitText": f"Collect {max(1, min_req - count)} verified reviews to unlock Super Partner commission discounts.",
            }

        if r >= super_min:
            return {
                "ratingTier": "Super Partner",
                "ratingTierKey": "super",
                "badgeTone": "top_rated",
                "commissionDeltaPct": -abs(discount_pct),
                "qualityBonusPerOrder": bonus_per_order,
                "searchRankMultiplier": 1.25,
                "lowRatingAlert": False,
                "benefitText": f"-{discount_pct:.1f}% commission discount + ₹{int(bonus_per_order)}/order quality bonus active.",
            }

        if r >= 4.0:
            return {
                "ratingTier": "Trusted Partner",
                "ratingTierKey": "trusted",
                "badgeTone": "good" if r < 4.5 else "top_rated",
                "commissionDeltaPct": 0.0,
                "qualityBonusPerOrder": 0.0,
                "searchRankMultiplier": 1.1 if r >= 4.4 else 1.0,
                "lowRatingAlert": False,
                "benefitText": f"Reach {super_min:.1f}★ to unlock -{discount_pct:.1f}% Super Partner commission discount.",
            }

        if r < low_max:
            return {
                "ratingTier": "Quality Watch",
                "ratingTierKey": "watch",
                "badgeTone": "poor" if r < 3.0 else "average",
                "commissionDeltaPct": abs(surcharge_pct),
                "qualityBonusPerOrder": 0.0,
                "searchRankMultiplier": 0.75,
                "lowRatingAlert": True,
                "benefitText": f"Store rating below {low_max:.1f}★ triggers +{surcharge_pct:.1f}% quality audit surcharge until >=4.0★.",
            }

        return {
            "ratingTier": "Standard Quality",
            "ratingTierKey": "standard",
            "badgeTone": "average",
            "commissionDeltaPct": 0.0,
            "qualityBonusPerOrder": 0.0,
            "searchRankMultiplier": 0.95,
            "lowRatingAlert": False,
            "benefitText": f"Improve wash & pressing ratings to reach {super_min:.1f}★ Super Partner perks.",
        }


rating_metrics_engine = RatingMetricsEngine()


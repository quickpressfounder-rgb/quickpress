"""Tests for the Zomato-Style Rating, Captain Payout, Partner Commission & Wave 0 Hold System."""

from unittest.mock import AsyncMock, MagicMock, patch
import pytest

from app.models.user import User
from app.db.review_repositories import ReviewRepository, SubmitReviewPayload
from app.services.commission_engine import CommissionEngine
from app.services.rating_metrics_engine import RatingMetricsEngine
from app.services.zomato_dispatch_engine import ZomatoDispatchEngine


def test_bayesian_rating_threshold_and_badge_tones():
    engine = RatingMetricsEngine()

    # Fewer than 5 verified reviews -> marked New, never shown as inflated 5.0
    new_res = engine.compute_bayesian_rating(raw_sum_stars=15.0, reviews_count=3)
    assert new_res["isNewRating"] is True
    assert new_res["badgeTone"] == "new"
    assert new_res["badgeLabel"] == "New"

    # At 5 reviews of 5.0 each with prior 4.2 weight 5: (4.2*5 + 25) / 10 = 4.6
    est_res = engine.compute_bayesian_rating(raw_sum_stars=25.0, reviews_count=5)
    assert est_res["isNewRating"] is False
    assert est_res["displayRating"] == 4.6
    assert est_res["badgeTone"] == "top_rated"
    assert est_res["badgeLabel"] == "4.6"

    # Poor band below 3.0 after >=5 reviews
    poor_res = engine.compute_bayesian_rating(raw_sum_stars=10.0, reviews_count=20)
    assert poor_res["displayRating"] < 3.0
    assert poor_res["badgeTone"] == "poor"


def test_captain_tier_progression_and_critical_hold():
    engine = RatingMetricsEngine()

    new_cap = engine.compute_captain_tier(rating=5.0, reviews_count=2, completed_trips=2)
    assert new_cap["tier"] == "New Captain"
    assert new_cap["perTripBonus"] == 0.0
    assert new_cap["holdWave0"] is False

    gold_cap = engine.compute_captain_tier(rating=4.6, reviews_count=6, completed_trips=6)
    assert gold_cap["tier"] == "Gold Captain"
    assert gold_cap["perTripBonus"] == 5.0
    assert gold_cap["dispatchBoost"] == 0.3

    platinum_cap = engine.compute_captain_tier(rating=4.85, reviews_count=12, completed_trips=12)
    assert platinum_cap["tier"] == "Platinum Captain"
    assert platinum_cap["perTripBonus"] == 10.0
    assert platinum_cap["dispatchBoost"] == 0.5

    critical_cap = engine.compute_captain_tier(rating=3.2, reviews_count=6, completed_trips=8)
    assert critical_cap["tier"] == "Critical Audit"
    assert critical_cap["perTripBonus"] == 0.0
    assert critical_cap["holdWave0"] is True


def test_wave0_hold_excludes_critical_audit_captain():
    dispatch = ZomatoDispatchEngine()
    dispatch.nearest_pod_radius_km = 0.8
    dispatch.nearest_pod_top_k = 1

    critical_rider = {"_id": "rdr-crit", "rating": 3.1, "holdWave0": True}
    silver_rider = {"_id": "rdr-good", "rating": 4.4, "holdWave0": False}

    # Even though critical_rider is closer (0.2km vs 0.6km), holdWave0 excludes them from Wave 0
    nearest, deferred = dispatch.split_wave1_nearest_pod([
        (critical_rider, 0.2),
        (silver_rider, 0.6),
    ])

    nearest_ids = [r["_id"] for r, _ in nearest]
    deferred_ids = [r["_id"] for r, _ in deferred]
    assert nearest_ids == ["rdr-good"]
    assert deferred_ids == ["rdr-crit"]


def test_partner_commission_rating_modifiers():
    comm_engine = CommissionEngine()
    base_rules = {
        "commission": {
            "standardRate": 0.18,
            "silverRate": 0.15,
            "goldRate": 0.12,
            "silverThreshold": 50,
            "goldThreshold": 150,
            "customPartnerOverrides": {},
        }
    }

    super_partner = comm_engine.calculate_partner_tier(
        monthly_order_count=10,
        rules=base_rules,
        partner_id="p-super",
        partner_rating=4.8,
        partner_reviews_count=10,
    )
    assert super_partner["tier"] == "Standard"
    assert super_partner["ratingTier"] == "Super Partner"
    assert super_partner["ratingModifierPct"] == -1.5
    assert super_partner["commissionRatePct"] == 16.5
    assert super_partner["qualityBonusPerOrder"] == 5.0
    assert super_partner["lowRatingAlert"] is False

    watch_partner = comm_engine.calculate_partner_tier(
        monthly_order_count=10,
        rules=base_rules,
        partner_id="p-watch",
        partner_rating=3.2,
        partner_reviews_count=8,
    )
    assert watch_partner["ratingTier"] == "Quality Watch"
    assert watch_partner["ratingModifierPct"] == 2.0
    assert watch_partner["commissionRatePct"] == 20.0
    assert watch_partner["qualityBonusPerOrder"] == 0.0
    assert watch_partner["lowRatingAlert"] is True


def test_extract_top_tags():
    engine = RatingMetricsEngine()
    tags = engine.extract_top_tags(
        [
            {"tags": ["Crisp Ironing", "Polite Captain"]},
            {"tags": ["Crisp Ironing", "Fresh Fragrance"]},
            {"tags": ["Crisp Ironing", "On-time Delivery"]},
        ],
        limit=2,
    )
    assert tags == ["Crisp Ironing", "Polite Captain"] or len(tags) == 2 and tags[0] == "Crisp Ironing"


@pytest.mark.asyncio
async def test_submit_review_credits_tip_and_five_star_bonus_idempotently():
    repo = ReviewRepository()
    user = User(id="usr-1", phone="9999999999", role="customer", display_name="Riya")
    order_doc = {
        "_id": "ord-review-1",
        "code": "QP-9991",
        "userId": "usr-1",
        "partnerId": "p-1",
        "assignedRiderId": "rdr-1",
    }

    fake_collection = MagicMock()
    fake_collection.insert_one = AsyncMock(return_value=None)
    fake_collection.update_one = AsyncMock(return_value=None)
    fake_collection.update_many = AsyncMock(return_value=None)

    find_one_calls = {"reviewed": False}

    async def fake_find_one(collection_name, query):
        if collection_name == "customer_orders":
            return order_doc
        if collection_name == "order_reviews":
            if find_one_calls["reviewed"]:
                return {"_id": "rev-cust-1", "orderId": "ord-review-1"}
            return None
        if collection_name in ("partner_profiles", "catalog_partners"):
            return {"_id": "p-1", "rating": 4.5, "reviewsCount": 5}
        if collection_name == "rider_profiles":
            return {"_id": "rdr-1", "rating": 4.6, "totalReviews": 6, "totalDeliveries": 8}
        return None

    async def fake_find_many(collection_name, query=None):
        if collection_name == "partner_reviews":
            return [{"rating": 5, "tags": ["Crisp Ironing"]}]
        if collection_name == "rider_reviews":
            return [{"rating": 5, "tags": ["Polite Captain"]}]
        if collection_name == "rider_wallet_transactions":
            return []
        return []

    wallet_credit_mock = AsyncMock(return_value={"ok": True})

    with (
        patch("app.db.review_repositories.database.find_one", side_effect=fake_find_one),
        patch("app.db.review_repositories.database.find_many", side_effect=fake_find_many),
        patch("app.db.review_repositories.database.collection", return_value=fake_collection),
        patch("app.db.rider_repositories.rider_wallet_repository.credit", wallet_credit_mock),
    ):
        payload = SubmitReviewPayload(
            storeRating=5,
            storeFeedback="Amazing pressing",
            storeTags=["Crisp Ironing"],
            riderRating=5,
            riderFeedback="Super fast",
            riderTags=["Polite Captain"],
            tipAmount=20.0,
        )
        res = await repo.submit_review("ord-review-1", user, payload)
        assert res["orderId"] == "ord-review-1"
        assert res["tipCreditedAmount"] == 20.0
        assert res["qualityBonusCreditedAmount"] == 5.0

        # Must credit both ₹20 tip and ₹5 5-star instant quality bonus once each
        assert wallet_credit_mock.await_count == 2
        kinds = [call.kwargs["kind"] for call in wallet_credit_mock.await_args_list]
        amounts = [call.kwargs["amount"] for call in wallet_credit_mock.await_args_list]
        assert kinds == ["tip", "quality_bonus"]
        assert amounts == [20.0, 5.0]

        # Duplicate review must raise ValueError and never double-credit
        find_one_calls["reviewed"] = True
        with pytest.raises(ValueError, match="already reviewed"):
            await repo.submit_review("ord-review-1", user, payload)
        assert wallet_credit_mock.await_count == 2

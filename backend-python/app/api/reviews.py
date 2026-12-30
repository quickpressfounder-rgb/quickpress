"""Reviews and Ratings API for QuickPress."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.core.deps import current_user, require_roles
from app.db.review_repositories import (
    ReviewResponse,
    SubmitReviewPayload,
    review_repository,
)
from app.models.user import Role, User
from app.services.rating_metrics_engine import rating_metrics_engine
from app.services.reviews_analytics_service import build_reviews_command_dataset

router = APIRouter(tags=["reviews"])


@router.post("/orders/{order_id}/review", response_model=ReviewResponse)
async def submit_order_review(
    order_id: str,
    payload: SubmitReviewPayload,
    user: User = Depends(current_user),
) -> ReviewResponse:
    """Submit a rating and review for an order (both store and rider)."""
    try:
        doc = await review_repository.submit_review(order_id, user, payload)
        return ReviewResponse(**doc)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except Exception as exc:
        import logging
        logging.getLogger(__name__).exception("Failed to submit order review: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Unable to submit review right now. Please try again.",
        ) from exc


@router.get("/orders/{order_id}/review")
async def get_order_review(
    order_id: str,
    user: User = Depends(current_user),
) -> Optional[Dict[str, Any]]:
    """Check if the user has already reviewed the order."""
    review = await review_repository.get_by_order(order_id, user.id)
    return review


@router.get("/partners/{partner_id}/reviews")
async def get_partner_reviews(partner_id: str) -> List[Dict[str, Any]]:
    """Get all reviews for a partner store."""
    return await review_repository.list_partner_reviews(partner_id)


@router.get("/riders/{rider_id}/reviews")
async def get_rider_reviews(rider_id: str) -> List[Dict[str, Any]]:
    """Get all reviews for a delivery captain."""
    return await review_repository.list_rider_reviews(rider_id)


@router.get("/orders/{order_id}/reviews-360")
async def get_360_order_reviews(order_id: str) -> Dict[str, Any]:
    """Get full 360-degree mutual ratings and reviews exchanged between Customer, Partner, and Captain."""
    return await review_repository.get_360_reviews_by_order(order_id)


@router.get("/reviews/admin")
async def get_all_reviews_admin(limit: int = 100) -> List[Dict[str, Any]]:
    """Admin endpoint to audit all mutual reviews across Customer, Partner, and Captain."""
    return await review_repository.list_all_reviews(limit=limit)


@router.get("/reviews/admin/command")
async def get_reviews_command_center(
    timeframe: str = Query("all"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    role: str = Query("all"),
    city: str = Query("all"),
    partner_id: str = Query("all"),
    rider_id: str = Query("all"),
    rating_filter: str = Query("all"),
    q: str = Query(""),
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Admin: Unified 360° Reviews & Per-Partner / Per-Rider Rating Leaderboards."""
    return await build_reviews_command_dataset(
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        role=role,
        city=city,
        partner_id=partner_id,
        rider_id=rider_id,
        rating_filter=rating_filter,
        q=q,
    )


@router.get("/partners/{partner_id}/rating-tier")
async def get_partner_rating_tier(partner_id: str) -> Dict[str, Any]:
    """Return store Bayesian rating, Zomato pill tone, top tags & commission modifier."""
    return await review_repository.get_partner_rating_profile(partner_id)


@router.get("/riders/{rider_id}/rating-tier")
async def get_rider_rating_tier(rider_id: str) -> Dict[str, Any]:
    """Return Captain rating tier (Platinum/Gold/Silver/New), per-trip bonus & dispatch boost."""
    return await review_repository.get_rider_rating_profile(rider_id)


@router.get("/admin/rating-incentives/config")
async def get_rating_incentives_config(
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Get live Zomato-style rating tier, captain quality bonus & partner commission modifier config."""
    return rating_metrics_engine.get_config()


@router.patch("/admin/rating-incentives/config")
async def update_rating_incentives_config(
    payload: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Update live rating payout & commission rules from Admin Console (no restart required)."""
    return await rating_metrics_engine.update_config(payload)


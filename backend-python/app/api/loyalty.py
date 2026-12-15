"""Loyalty Program API Router — Admin-Governed Scratch Cards & Wallet Conversion.

Endpoints:
  GET  /api/loyalty/dashboard             Customer loyalty balance, ₹ worth, rate & cards
  GET  /api/loyalty/order-card/{order_id} Customer scratch card earned for a specific order
  POST /api/loyalty/scratch/{card_id}     Customer scratches a card (atomic reveal)
  POST /api/loyalty/redeem                Convert loyalty points to real Wallet Cash (default 10 pts = ₹1)
  GET  /api/loyalty/admin/config          Admin reads campaign budget, rules & live metrics
  PUT  /api/loyalty/admin/config          Admin updates budget, generation mode & limits
"""

from __future__ import annotations

from typing import Any, Dict, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.core.deps import current_user, optional_user
from app.db.loyalty_repositories import loyalty_repository
from app.models.user import User

router = APIRouter(prefix="/loyalty", tags=["loyalty"])


class RedeemPointsPayload(BaseModel):
    points: int = Field(ge=1, description="Number of loyalty points to convert into real wallet cash")


class CampaignConfigPayload(BaseModel):
    # Canonical Admin Finance Engine fields
    isActive: Optional[bool] = None
    title: Optional[str] = None
    description: Optional[str] = None
    totalBudgetRupees: Optional[float] = None
    targetOrdersCount: Optional[int] = None
    pointsPerRupee: Optional[int] = None
    minPointsPerCard: Optional[int] = None
    maxPointsPerCard: Optional[int] = None
    rewardMode: Optional[str] = None
    orderRewardPercent: Optional[float] = None
    fixedPointsPerCard: Optional[int] = None
    minOrderValueRupees: Optional[float] = None
    minRedeemPoints: Optional[int] = None
    issueTrigger: Optional[str] = None
    unlockPolicy: Optional[str] = None
    # Backward-compatible aliases
    enabled: Optional[bool] = None
    campaignName: Optional[str] = None
    totalBudget: Optional[float] = None
    targetUserCount: Optional[int] = None
    minPoints: Optional[int] = None
    maxPoints: Optional[int] = None


@router.get("/dashboard")
async def get_loyalty_dashboard(user: User = Depends(current_user)) -> Dict[str, Any]:
    """Fetch customer's loyalty balance, ₹ worth, conversion ratio, and scratch cards."""
    return await loyalty_repository.get_dashboard(user)


@router.get("/order-card/{order_id}")
async def get_order_scratch_card(
    order_id: str, user: User = Depends(current_user)
) -> Dict[str, Any]:
    """Fetch scratch card or positive QuickPress Plus delivery savings banner when card is suppressed."""
    from app.db.client import database

    card = await loyalty_repository.get_order_card(user.id, order_id)
    config = await loyalty_repository.get_campaign_config()

    order = await database.find_one(
        "customer_orders",
        {"$or": [{"_id": order_id}, {"id": order_id}, {"code": order_id}]},
    ) or await database.find_one(
        "orders",
        {"$or": [{"_id": order_id}, {"id": order_id}, {"code": order_id}]},
    )
    delivery_savings = 0.0
    is_free_delivery = False
    if isinstance(order, dict):
        totals = order.get("totals") or {}
        snap = order.get("financialSnapshot") or {}
        pricing = order.get("pricing") or {}
        subsidy = float(snap.get("deliverySubsidy") or pricing.get("deliverySubsidy") or totals.get("deliverySavings") or 0.0)
        is_free_delivery = bool(snap.get("isFreeDelivery") or pricing.get("isFreeDelivery") or subsidy > 0 or (float(totals.get("delivery") or 0.0) == 0.0 and float(pricing.get("actualDeliveryFee") or 0.0) > 0))
        if subsidy > 0:
            delivery_savings = round(subsidy, 2)
        elif is_free_delivery:
            delivery_savings = round(float(snap.get("actualDeliveryFee") or pricing.get("actualDeliveryFee") or 40.0), 2)

    eligible = card is not None
    plus_savings_pill = (
        f"You saved ₹{int(round(delivery_savings))} on Delivery with QuickPress Plus!"
        if (not eligible and delivery_savings > 0)
        else None
    )

    return {
        "ok": True,
        "eligible": eligible,
        "card": card,
        "deliverySavings": delivery_savings,
        "isFreeDelivery": is_free_delivery,
        "plusSavingsBanner": plus_savings_pill,
        "pointsPerRupee": config["pointsPerRupee"],
        "conversionRateLabel": config["conversionRateLabel"],
        "campaignActive": config["isActive"],
    }


@router.post("/scratch/{card_id}")
async def scratch_card(card_id: str, user: User = Depends(current_user)) -> Dict[str, Any]:
    """Customer scratches a card to reveal & credit points atomically."""
    try:
        return await loyalty_repository.scratch_card(user.id, card_id)
    except ValueError as err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(err))


@router.post("/redeem")
async def redeem_to_wallet(
    payload: RedeemPointsPayload, user: User = Depends(current_user)
) -> Dict[str, Any]:
    """Convert customer loyalty points to real QuickPress Wallet cash at Admin-configured rate."""
    try:
        return await loyalty_repository.redeem_points_to_wallet(user, payload.points)
    except ValueError as err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(err))


@router.get("/admin/config")
async def get_admin_campaign_config(
    user: Optional[User] = Depends(optional_user),
) -> Dict[str, Any]:
    """Admin endpoint to fetch loyalty budget, rule engine & live distribution telemetry."""
    config = await loyalty_repository.get_campaign_config()
    return {"ok": True, "config": config}


@router.put("/admin/config")
async def update_admin_campaign_config(
    payload: CampaignConfigPayload,
    user: Optional[User] = Depends(optional_user),
) -> Dict[str, Any]:
    """Admin endpoint to update budget, reward generation mode, conversion ratio, and triggers."""
    admin_id = getattr(user, "id", None) or getattr(user, "email", None) or "super_admin"
    updated = await loyalty_repository.update_campaign_config(
        payload.model_dump(exclude_unset=True), admin_id=str(admin_id)
    )
    return {
        "ok": True,
        "config": updated,
        "message": "Loyalty campaign configuration updated successfully",
    }

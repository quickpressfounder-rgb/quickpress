"""Garment Defect & Pre-wash Inspection API Routes for QuickPress.

Endpoints:
- POST /api/partner/orders/{order_id}/defects            (Partner logs pre-wash defect)
- GET  /api/partner/orders/{order_id}/defects            (Partner views defect list)
- GET  /api/orders/{order_id}/defects                    (Customer/public tracking view)
- POST /api/orders/{order_id}/defects/{defect_id}/respond (Customer responds to defect)
- GET  /api/admin/orders/{order_id}/defects              (Admin QC inspection audit)
- POST /api/admin/orders/{order_id}/defects/{defect_id}/override (Admin dispute override)
"""
from __future__ import annotations

import logging
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status

from app.core.deps import current_user, require_roles
from app.db.partner_repositories import PartnerAccessError, partner_repository
from app.models.defect import (
    AdminDefectOverridePayload,
    CustomerDefectDecisionPayload,
    GarmentDefect,
    LogDefectPayload,
)
from app.models.user import Role, User
from app.services import order_lifecycle as lifecycle
from app.services.defect_service import defect_service

logger = logging.getLogger("quickpress.api.defects")

router = APIRouter(tags=["garment-defects"])


async def _authorize_defect_order_read(order_id: str, user: User) -> None:
    order = await lifecycle.find_order(order_id)
    if not order:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")
    role_val = getattr(user.role, "value", str(user.role)).lower()
    if role_val == Role.admin.value:
        return
    if role_val == Role.partner.value:
        try:
            pid = await partner_repository.resolve_partner_id(user)
            lifecycle.assert_partner(order, pid)
            return
        except (PartnerAccessError, lifecycle.OrderAuthorizationError) as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    cust_uid = str(order.get("userId") or order.get("user_id") or (order.get("customer") or {}).get("id") or "")
    if cust_uid and cust_uid != str(user.id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to access this order's defects")


# -----------------------------------------------------------------------------
# 1. Partner Endpoints
# -----------------------------------------------------------------------------

@router.post(
    "/partner/orders/{order_id}/defects",
    response_model=GarmentDefect,
    status_code=status.HTTP_201_CREATED,
    summary="Partner reports a pre-wash defect or stain",
)
async def partner_report_defect(
    order_id: str,
    payload: LogDefectPayload,
    user: User = Depends(require_roles(Role.partner, Role.admin)),
) -> GarmentDefect:
    """Partner uploads photo & notes for a pre-existing stain or tear on a garment."""
    role_val = getattr(user.role, "value", str(user.role)).lower()
    actor_id = user.id
    if role_val == Role.partner.value:
        try:
            actor_id = await partner_repository.resolve_partner_id(user)
            order = await lifecycle.find_order(order_id)
            if not order:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")
            lifecycle.assert_partner(order, actor_id)
        except (PartnerAccessError, lifecycle.OrderAuthorizationError) as exc:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    actor_name = getattr(user, "display_name", None) or getattr(user, "phone", None) or "Partner Store"

    return await defect_service.log_defect(
        order_id=order_id,
        actor_id=actor_id,
        actor_role=role_val,
        actor_name=actor_name,
        payload=payload,
    )


@router.get(
    "/partner/orders/{order_id}/defects",
    response_model=List[GarmentDefect],
    summary="Partner retrieves all logged defects for an order",
)
async def partner_get_defects(
    order_id: str,
    user: User = Depends(require_roles(Role.partner, Role.admin)),
) -> List[GarmentDefect]:
    await _authorize_defect_order_read(order_id, user)
    return await defect_service.get_defects(order_id)


# -----------------------------------------------------------------------------
# 2. Customer Endpoints (Order Tracking View & Decision Response)
# -----------------------------------------------------------------------------

@router.get(
    "/orders/{order_id}/defects",
    response_model=List[GarmentDefect],
    summary="Customer or tracking view of garment defects",
)
@router.get(
    "/customer/orders/{order_id}/defects",
    response_model=List[GarmentDefect],
)
async def customer_get_defects(
    order_id: str,
    user: User = Depends(current_user),
) -> List[GarmentDefect]:
    await _authorize_defect_order_read(order_id, user)
    return await defect_service.get_defects(order_id)


@router.post(
    "/orders/{order_id}/defects/{defect_id}/respond",
    response_model=GarmentDefect,
    summary="Customer approves wash or requests item return",
)
@router.post(
    "/customer/orders/{order_id}/defects/{defect_id}/respond",
    response_model=GarmentDefect,
)
async def customer_respond_defect(
    order_id: str,
    defect_id: str,
    payload: CustomerDefectDecisionPayload,
    user: User = Depends(require_roles(Role.customer, Role.admin)),
) -> GarmentDefect:
    await _authorize_defect_order_read(order_id, user)
    return await defect_service.customer_respond(
        order_id=order_id,
        defect_id=defect_id,
        customer_id=user.id,
        customer_phone=user.phone,
        payload=payload,
    )


# -----------------------------------------------------------------------------
# 3. Admin QC & Audit Override Endpoints
# -----------------------------------------------------------------------------

@router.get(
    "/admin/orders/{order_id}/defects",
    response_model=List[GarmentDefect],
    summary="Admin QC view of all garment defects and photos",
)
async def admin_get_defects(
    order_id: str,
    user: User = Depends(require_roles(Role.admin)),
) -> List[GarmentDefect]:
    return await defect_service.get_defects(order_id)


@router.post(
    "/admin/orders/{order_id}/defects/{defect_id}/override",
    response_model=GarmentDefect,
    summary="Admin dispute override for a garment defect",
)
async def admin_override_defect(
    order_id: str,
    defect_id: str,
    payload: AdminDefectOverridePayload,
    user: User = Depends(require_roles(Role.admin)),
) -> GarmentDefect:
    return await defect_service.admin_override(
        order_id=order_id,
        defect_id=defect_id,
        admin_id=user.id,
        payload=payload,
    )

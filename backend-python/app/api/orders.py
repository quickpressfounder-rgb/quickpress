"""Orders API — Sprint 2.4 (Order Creation).

    POST /api/orders              create the order from the signed-in cart
    GET  /api/orders              the customer's orders, newest first
    GET  /api/orders/{order_id}   one order (also accepts the order number)
    GET  /api/orders/history      Sprint 2.5 — searchable / filterable history
    POST /api/orders/{order_id}/cancel   cancel before pickup
    POST /api/orders/{order_id}/reorder  one tap reorder into the cart

Validation lives in the repository: an empty cart, a missing/invalid address or a
repeated idempotency key can never create an order.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status

from app.core.deps import current_user, optional_user
from app.db.address_repositories import address_repository
from app.db.order_repositories import delivery_estimate, order_repository
from app.db.reorder_repositories import reorder_repository
from app.models.availability import ReorderResponse

from app.models.order import (
    OrderAddress,
    OrderResponse,
    PlaceOrderPayload,
    PlaceOrderResponse,
)
from app.models.user import User

router = APIRouter(tags=["orders"])


def _place_order_response(orders: List[OrderResponse] | OrderResponse) -> PlaceOrderResponse:
    order_list = orders if isinstance(orders, list) else [orders]
    primary = order_list[0]
    return PlaceOrderResponse(
        orderId=primary.id,
        orderNumber=primary.code,
        pickupEstimate=f"{primary.pickup.date} · {primary.pickup.slot}",
        deliveryEstimate=f"{primary.delivery.date} · {primary.delivery.slot}",
        order=primary,
        orders=order_list,
        splitGroupId=primary.splitGroupId,
    )


@router.post("/orders", response_model=PlaceOrderResponse, status_code=status.HTTP_201_CREATED)
async def place_order(
    payload: PlaceOrderPayload,
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
    x_idempotency_key: Optional[str] = Header(None, alias="X-Idempotency-Key"),
    user: User = Depends(current_user),
) -> PlaceOrderResponse:
    if not payload.idempotencyKey:
        payload.idempotencyKey = idempotency_key or x_idempotency_key

    if payload.idempotencyKey:
        from app.core.idempotency import idempotency_engine
        idemp = await idempotency_engine.acquire_or_wait("order", f"{user.id}:{payload.idempotencyKey}")
        if idemp.is_duplicate:
            if idemp.cached_data:
                if isinstance(idemp.cached_data, dict) and isinstance(idemp.cached_data.get("orders"), list):
                    cached_orders = [OrderResponse.model_validate(o) for o in idemp.cached_data["orders"]]
                    return _place_order_response(cached_orders)
                cached_order = OrderResponse.model_validate(idemp.cached_data)
                return _place_order_response(cached_order)
            if idemp.is_processing:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="A transaction with this idempotency key is currently processing. Please do not double submit.",
                )

    duplicate_bundle = await order_repository.find_recent_duplicate_bundle(user.id, payload.idempotencyKey)
    if duplicate_bundle:
        # Same request replayed — return the original order(s) instead of creating duplicates.
        if payload.idempotencyKey:
            from app.core.idempotency import idempotency_engine
            cache_payload: Dict[str, Any] = (
                {"orders": [o.model_dump(mode="json") for o in duplicate_bundle], "splitGroupId": duplicate_bundle[0].splitGroupId}
                if len(duplicate_bundle) > 1
                else duplicate_bundle[0].model_dump(mode="json")
            )
            await idempotency_engine.complete(
                "order",
                f"{user.id}:{payload.idempotencyKey}",
                cache_payload,
            )
        return _place_order_response(duplicate_bundle)

    if payload.address is None:
        saved = (
            await address_repository.get(user.id, payload.addressId)
            if payload.addressId
            else await address_repository.default(user.id)
        )
        if saved is None:
            if payload.idempotencyKey:
                from app.core.idempotency import idempotency_engine
                await idempotency_engine.release("order", f"{user.id}:{payload.idempotencyKey}")
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Select a pickup address before placing the order",
            )
        payload.address = OrderAddress(
            label=saved.label,
            line=saved.line,
            city=saved.cityLine,
            phone=saved.phone,
            latitude=saved.latitude,
            longitude=saved.longitude,
            lat=saved.latitude,
            lng=saved.longitude,
        )

    if payload.delivery is None:
        payload.delivery = delivery_estimate(payload.pickup)

    try:
        orders = await order_repository.create_bundle(
            user, payload, require_verified_online_payment=True
        )
        if payload.idempotencyKey:
            from app.core.idempotency import idempotency_engine
            cache_payload = (
                {"orders": [o.model_dump(mode="json") for o in orders], "splitGroupId": orders[0].splitGroupId}
                if len(orders) > 1
                else orders[0].model_dump(mode="json")
            )
            await idempotency_engine.complete(
                "order",
                f"{user.id}:{payload.idempotencyKey}",
                cache_payload,
            )
    except Exception as error:
        if payload.idempotencyKey:
            from app.core.idempotency import idempotency_engine
            await idempotency_engine.release("order", f"{user.id}:{payload.idempotencyKey}")
        if isinstance(error, ValueError):
            msg = str(error)
            if any(
                k in msg.lower()
                for k in ("verified online payment", "verified payment", "not been verified", "already been used", "already been claimed", "does not cover", "does not match order total")
            ):
                raise HTTPException(status_code=status.HTTP_402_PAYMENT_REQUIRED, detail=msg)
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=msg)
        raise
    return _place_order_response(orders)


@router.get("/orders", response_model=List[OrderResponse])
async def list_orders(user: Optional[User] = Depends(optional_user)) -> List[OrderResponse]:
    if not user:
        return []
    return await order_repository.list(user.id)


# Registered before `/orders/{order_id}` so "history" is never read as an id.
@router.get("/orders/history", response_model=List[OrderResponse])
async def order_history(
    q: str | None = None,
    status_filter: str | None = Query(default=None, alias="status"),
    date_from: str | None = Query(default=None, alias="from"),
    date_to: str | None = Query(default=None, alias="to"),
    partner_id: str | None = Query(default=None, alias="partnerId"),
    user: Optional[User] = Depends(optional_user),
) -> List[OrderResponse]:
    """Completed, cancelled and active orders with search + filters."""
    if not user:
        return []
    return await order_repository.history(
        user.id,
        q=q,
        status=status_filter,
        date_from=date_from,
        date_to=date_to,
        partner_id=partner_id,
    )


@router.get("/orders/{order_id}", response_model=OrderResponse)
async def get_order(order_id: str, user: User = Depends(current_user)) -> OrderResponse:
    order = await order_repository.by_id(user.id, order_id)
    if order is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")
    return order


@router.post("/orders/{order_id}/reorder", response_model=ReorderResponse)
async def reorder_order(order_id: str, user: User = Depends(current_user)) -> ReorderResponse:
    """Smart reorder — restore, reprice and validate every line of a past order."""
    order = await order_repository.by_id(user.id, order_id)
    if order is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")
    return await reorder_repository.reorder(user, order)




@router.post("/orders/{order_id}/cancel", response_model=OrderResponse)
async def cancel_order(
    order_id: str, body: dict | None = None, user: User = Depends(current_user)
) -> OrderResponse:
    try:
        order = await order_repository.cancel(user.id, order_id, str((body or {}).get("reason", "")))
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error))
    if order is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")
    return order


@router.get("/orders/{order_id}/tracking", response_model=OrderResponse)
async def track_order(order_id: str, user: User = Depends(current_user)) -> OrderResponse:
    return await get_order(order_id, user)


@router.patch("/orders/{order_id}/delivery-preferences", response_model=OrderResponse)
async def update_order_delivery_preferences(
    order_id: str,
    body: dict,
    user: User = Depends(current_user),
) -> OrderResponse:
    """Persist live delivery instruction chips and captain tip pledge during tracking."""
    raw_instructions = body.get("deliveryInstructions")
    instructions_list = (
        [str(x) for x in raw_instructions] if isinstance(raw_instructions, list) else None
    )
    raw_tip = body.get("tipAmount")
    tip_val = int(raw_tip) if raw_tip is not None else None
    order = await order_repository.update_delivery_preferences(
        user.id,
        order_id,
        delivery_instructions=instructions_list,
        tip_amount=tip_val,
    )
    if order is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Order not found")
    return order


# =========================================================================
#  Phase 2 Rule 1: AI Pre-Wash Garment Damage Inspection & Liability Shield
# =========================================================================

@router.post("/orders/{order_id}/prewash-inspection")
async def record_prewash_inspection(
    order_id: str,
    body: dict,
    user: User = Depends(current_user),
) -> dict:
    """Phase 2 Rule 1: Computer Vision & Pre-Wash Damage Proof Recording.
    
    Allows Captain or Partner to record pre-wash photo evidence and fabric flaws,
    stamping photographic liability protection to shield laundromats from fraudulent claims.
    """
    from app.services.garment_inspection_ai import garment_inspection_engine

    photo_url = str(body.get("photoUrl") or "").strip()
    if not photo_url:
        raise HTTPException(status_code=400, detail="photoUrl is required for garment inspection.")

    category = str(body.get("garmentCategory") or "general")
    flaws = body.get("detectedFlaws") or []
    notes = str(body.get("notes") or "")
    role_str = getattr(user.role, "value", str(user.role))

    report = await garment_inspection_engine.inspect_garment(
        order_id=order_id,
        photo_url=photo_url,
        garment_category=category,
        detected_flaws=flaws,
        notes=notes,
        reported_by=role_str,
        reporter_id=user.id,
    )
    return {"ok": True, "inspection": report}


@router.get("/orders/{order_id}/prewash-inspection")
async def get_prewash_inspection(
    order_id: str,
    user: Optional[User] = Depends(optional_user),
) -> dict:
    """Fetch recorded inspection and liability certificate for an order."""
    from app.services.garment_inspection_ai import garment_inspection_engine
    inspection = await garment_inspection_engine.get_inspection_report(order_id)
    if not inspection:
        raise HTTPException(status_code=404, detail="No prewash inspection recorded for this order.")
    return {"ok": True, "inspection": inspection}


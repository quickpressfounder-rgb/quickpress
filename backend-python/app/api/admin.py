"""Admin API — Sprint 5.2 (MongoDB integration).

Every list endpoint supports pagination + search/filters via `database.paginate`.
All mutating actions write an `admin_audit_logs` entry. Reads fall back to the
seeded demo data (ADMIN_SEED) applied on startup, so the admin panel is never
blank even against a brand new database.
"""

from __future__ import annotations

import os
import re
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Body, Depends, Header, HTTPException, Query, Response, status
from pydantic import BaseModel


from fastapi.security import HTTPAuthorizationCredentials

from app.core.deps import bearer_scheme, current_user, require_roles
from app.core.redis_cache import hybrid_cache
from app.db.client import database


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()

from app.models.admin import (
    AddCustomerNotePayload,
    AddPartnerNotePayload,
    AddRiderNotePayload,
    AdjustCustomerLoyaltyPayload,
    AdjustCustomerWalletPayload,
    AdjustPartnerWalletPayload,
    AdjustRiderWalletPayload,
    Admin2FAPayload,
    AdminLoginPayload,
    AdminPartnerUpdatePayload,
    AdminRiderUpdatePayload,
    AssignPartnerPayload,
    AssignRiderPayload,
    BlockPartnerPayload,
    BlockRiderPayload,
    BroadcastPayload,
    BulkServiceActionPayload,
    CancelOrderPayload,
    CategoryPayload,
    CityPayload,
    CouponPayload,
    CreatePartnerPayload,
    CreateSupportTicketPayload,
    MarkOrderPaymentPaidPayload,
    PromoteRecordedServicePayload,
    SendCustomerNotificationPayload,
    SendPartnerNotificationPayload,
    SendRiderNotificationPayload,
    ServicePayload,
    SettingsUpdatePayload,
    StaffPayload,
    StaffPermissionsPayload,
    StaffRegisterPayload,
    StaffStatusPayload,
    StaffVerifyEmailPayload,
    SupportAssignPayload,
    SupportCompensatePayload,
    SupportReplyPayload,
    SupportStatusPayload,
    SuspendPartnerPayload,
    UpdateCustomerTagsPayload,
    UpdateOrderStatusPayload,
    UpdatePartnerCommissionPayload,
    UpdatePartnerKycPayload,
    UpdatePartnerTagsPayload,
    RiderChangeRequestDecisionPayload,
    VerifyRiderDocumentPayload,
)
from app.models.user import Role, User
from app.db.admin_repositories import (
    admin_customer_repository,
    admin_dashboard_repository,
    admin_order_repository,
    admin_partner_repository,
    admin_partner_service_repository,
    admin_refund_repository,
    admin_rider_repository,
    admin_settings_repository,
    admin_wallet_repository,
    analytics_repository,
    area_repository,
    audit_repository,
    banner_repository,
    category_repository,
    city_repository,
    coupon_repository,
    notification_repository,
    service_repository,
    staff_repository,
    state_repository,
    support_repository,
)

# Every /api/admin/* endpoint is admin-only. The guard lives on the router so a
# new handler cannot accidentally ship with authentication but no authorization.
router = APIRouter(
    prefix="/admin",
    tags=["admin"],
    dependencies=[Depends(require_roles(Role.admin))],
)


async def _actor(user: Optional[User]) -> str:
    return user.display_name or user.id if user else "admin"


# ---------------------------------------------------------------- dashboard
@router.get("/dashboard")
async def dashboard(
    date: str = Query("today"),
    city: Optional[str] = Query(None),
    service: Optional[str] = Query(None),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    user: User = Depends(current_user),
):
    return await admin_dashboard_repository.summary(
        date_filter=date,
        city=city,
        service=service,
        date_from=date_from,
        date_to=date_to,
    )


@router.get("/dashboard/activity")
async def dashboard_activity(user: User = Depends(current_user)):
    return await admin_dashboard_repository.activity()


@router.get("/dashboard/latest-orders")
async def dashboard_latest_orders(
    city: Optional[str] = Query(None),
    limit: int = Query(default=8, ge=1, le=50),
    user: User = Depends(current_user),
):
    return await admin_dashboard_repository.latest_orders(city=city, limit=limit)


@router.get("/dashboard/revenue-series")
async def dashboard_revenue_series(
    city: Optional[str] = Query(None),
    service: Optional[str] = Query(None),
    period: str = Query("7d"),
    user: User = Depends(current_user),
):
    return await admin_dashboard_repository.revenue_series(city=city, service=service, period=period)


@router.get("/dashboard/orders-series")
async def dashboard_orders_series(
    city: Optional[str] = Query(None),
    service: Optional[str] = Query(None),
    period: str = Query("7d"),
    user: User = Depends(current_user),
):
    return await admin_dashboard_repository.orders_series(city=city, service=service, period=period)


@router.get("/dashboard/system-health")
async def dashboard_system_health(user: User = Depends(current_user)):
    return await admin_dashboard_repository.system_health()


# -------------------------------------------------------------------- automations
@router.get("/automations/activity")
async def get_automation_activity(
    type: Optional[str] = Query(default=None, description="Automation engine type (dispatch, otp, sla, finance, surge, guard, notification)"),
    severity: Optional[str] = Query(default=None, description="Event severity (info, success, warning, danger)"),
    order_id: Optional[str] = Query(default=None, description="Filter by order id"),
    limit: int = Query(default=50, ge=1, le=100),
    user: User = Depends(current_user),
):
    """Retrieve real-time automation audit logs for the Admin Surveillance Console."""
    from app.db.automation_repositories import automation_repository
    return await automation_repository.list_events(
        automation_type=type, severity=severity, order_id=order_id, limit=limit
    )


@router.get("/automations/stats")
async def get_automation_stats(user: User = Depends(current_user)):
    """Retrieve 24h health, execution counts, and success rates for all 7 automation engines."""
    from app.db.automation_repositories import automation_repository
    return await automation_repository.get_stats()


@router.post("/automations/trigger")
async def trigger_automation_engine(
    payload: Dict[str, Any],
    user: User = Depends(current_user),
):
    """Manually invoke an automation engine for simulation, testing, or operations intervention."""
    from app.services.automation_service import automation_service
    engine = str(payload.get("engine", "")).lower().strip()
    order_id = str(payload.get("orderId", "")).strip()

    if engine == "otp" and order_id:
        res = await automation_service.generate_order_otps(order_id)
        return {"success": True, "engine": "otp", "result": res}
    elif engine == "dispatch" and order_id:
        leg = str(payload.get("leg", "pickup"))
        res = await automation_service.dispatch_order_automatically(order_id, leg)
        return {"success": True, "engine": "dispatch", "result": res}
    elif engine == "sla" and order_id:
        res = await automation_service.schedule_laundry_sla(order_id)
        return {"success": True, "engine": "sla", "result": res}
    elif engine == "finance" and order_id:
        res = await automation_service.execute_financial_settlement(order_id)
        return {"success": True, "engine": "finance", "result": res}
    elif engine == "surge":
        city = str(payload.get("city", "Kasganj"))
        res = await automation_service.evaluate_zone_surge(city)
        return {"success": True, "engine": "surge", "result": res}
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown or unsupported automation engine: {engine}",
        )



# -------------------------------------------------------------------- orders
class OrderNotePayload(BaseModel):
    note: str


class OrderNotifyPayload(BaseModel):
    target: str = "customer"  # customer | partner | rider
    channel: str = "whatsapp"  # whatsapp | push
    title: str = "QuickPress Order Update"
    message: str


class BulkOrderDispatchPayload(BaseModel):
    orderIds: List[str]


@router.get("/orders")
async def list_orders(status_filter: Optional[str] = Query(default=None, alias="status"), user: User = Depends(current_user)):
    return await admin_order_repository.list(status_filter)


@router.get("/orders/kpi/{kpi_key}")
async def get_orders_kpi_detail_route(
    kpi_key: str,
    timeframe: str = Query("all"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    city: str = Query("all"),
    service: str = Query("all"),
    fleet_track: str = Query("all"),
    payment_mode: str = Query("all"),
    search: str = Query(""),
    limit: int = Query(300, ge=1, le=500),
    user: User = Depends(current_user),
):
    from app.services.orders_analytics_service import get_orders_kpi_drilldown

    return await get_orders_kpi_drilldown(
        kpi_key,
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        city=city,
        service=service,
        fleet_track=fleet_track,
        payment_mode=payment_mode,
        search=search,
        limit=limit,
    )


@router.post("/orders/bulk-dispatch")
async def bulk_auto_dispatch_orders_route(
    payload: BulkOrderDispatchPayload,
    user: User = Depends(current_user),
):
    from app.services.smart_2ride_engine import smart_2ride_engine

    actor_name = await _actor(user)
    dispatched: List[str] = []
    skipped: List[Dict[str, str]] = []

    for oid in payload.orderIds[:50]:
        order = await admin_order_repository.find(oid)
        if order is None:
            skipped.append({"orderId": oid, "reason": "Order not found"})
            continue
        if order.get("usesOwnRiders") is True or order.get("deliveryFleetMode") == "partner_own_fleet":
            skipped.append({"orderId": str(order.get("code") or oid), "reason": "Partner Own-Fleet order"})
            continue
        st = str(order.get("status") or "").lower()
        if st in ("delivered", "delivery_otp_verified", "cancelled", "canceled", "rejected", "refunded"):
            skipped.append({"orderId": str(order.get("code") or oid), "reason": f"Terminal status ({st})"})
            continue
        canon_id = str(order["_id"])
        try:
            if st in ("ready_for_delivery", "ready", "processing_completed", "delivery_rider_assigning", "delivery_rider_reassigning", "delivery_reassignment_required"):
                await smart_2ride_engine.create_ride_2_delivery(canon_id)
            else:
                await smart_2ride_engine.create_ride_1_pickup(canon_id)
            dispatched.append(str(order.get("code") or canon_id))
        except Exception as err:
            skipped.append({"orderId": str(order.get("code") or oid), "reason": str(err)[:120]})

    await audit_repository.log(actor_name, "orders.bulk_dispatch", f"{len(dispatched)} orders", {"dispatched": dispatched, "skipped": skipped})
    return {"ok": True, "dispatchedCount": len(dispatched), "dispatched": dispatched, "skipped": skipped}


@router.get("/orders/{order_id}")
async def get_order(order_id: str, user: User = Depends(current_user)):
    from app.db.client import database
    order = await admin_order_repository.find(order_id)
    if order is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Order {order_id} does not exist")

    canonical_id = str(order["_id"])
    audit_trail = await admin_order_repository.events(canonical_id)

    # Fetch rides and settlement associated with this order
    rides = await database.find_many("rides", {"orderId": canonical_id})
    settlement = await database.find_one("order_settlements", {"orderId": canonical_id})

    # Fetch rides, settlement, financials, and partner profile associated with this order
    fin_doc = await database.find_one("order_financials", {"$or": [{"orderId": canonical_id}, {"_id": canonical_id}]})
    partner_id_val = str((order.get("partner") or {}).get("id") or order.get("partnerId") or order.get("partner_id") or "").strip()
    partner_doc = None
    if partner_id_val:
        partner_doc = await database.find_one(
            "partner_profiles",
            {"$or": [{"_id": partner_id_val}, {"partnerId": partner_id_val}, {"id": partner_id_val}]},
        )

    ride_fare_sum = 0.0
    for r in rides:
        if str(r.get("status") or "").upper() in ("CANCELLED", "EXPIRED", "NO_RIDER_FOUND"):
            continue
        f_val = float(
            r.get("riderTotalEarnings")
            or r.get("estimatedEarning")
            or r.get("roundTripTotalFare")
            or r.get("baseFare")
            or 0.0
        )
        if f_val > 0:
            ride_fare_sum = round(ride_fare_sum + f_val, 2)

    from app.db.admin_repositories import _compute_real_order_financials, resolve_own_rider_staff, sanitize_service_label, status_label
    from app.services.orders_analytics_service import compute_order_sla_flags, format_order_audit_events
    from app.db.rider_earnings_ledger import rider_earnings_ledger
    real_financials = _compute_real_order_financials(
        order,
        fin_doc=fin_doc,
        settlement_doc=settlement,
        partner_doc=partner_doc,
        ride_fare=ride_fare_sum if ride_fare_sum > 0 else None,
    )

    # Detailed Rider 1 (Pickup Captain) and Rider 2 (Delivery Captain) resolution
    reassignment = order.get("reassignment")
    if not reassignment and order.get("meta", {}).get("reassignment"):
        reassignment = order.get("meta", {}).get("reassignment")

    rider1_info = None
    rider2_info = None

    if reassignment:
        r1_id = reassignment.get("originalRiderId") or order.get("originalRiderId") or order.get("pickupRiderId")
        if r1_id:
            r1_doc = await database.find_one("rider_profiles", {"$or": [{"_id": r1_id}, {"riderId": r1_id}]}) or {}
            pickup_ride = next((r for r in rides if r.get("rideType") == "pickup" and r.get("riderId") == r1_id), None)
            r1_payout = float(
                (pickup_ride or {}).get("riderTotalEarnings")
                or (pickup_ride or {}).get("estimatedEarning")
                or reassignment.get("pickupLegPayout")
                or 0.0
            )
            rider1_info = {
                "id": r1_id,
                "name": r1_doc.get("fullName") or r1_doc.get("name") or "Rider 1 (Pickup Captain)",
                "phone": r1_doc.get("phone") or "",
                "vehicle": r1_doc.get("vehicleType") or "Bike",
                "plate": r1_doc.get("vehicleNumber") or r1_doc.get("plate") or "",
                "payout": r1_payout,
                "role": "Pickup Only (Opted out at store)",
            }
        r2_id = (
            reassignment.get("assignedTransferRiderId")
            or order.get("transferRiderId")
            or order.get("deliveryRiderId")
            or (order.get("deliveryRider") or {}).get("id")
        )
        if r2_id and r2_id != r1_id:
            r2_doc = await database.find_one("rider_profiles", {"$or": [{"_id": r2_id}, {"riderId": r2_id}]}) or {}
            del_ride = next((r for r in rides if r.get("rideType") in ("delivery", "handover_delivery") and r.get("riderId") == r2_id), None)
            r2_payout = float(
                (del_ride or {}).get("riderTotalEarnings")
                or (del_ride or {}).get("estimatedEarning")
                or reassignment.get("deliveryLegPayout")
                or 0.0
            )
            rider2_info = {
                "id": r2_id,
                "name": r2_doc.get("fullName") or r2_doc.get("name") or "Rider 2 (Delivery Captain)",
                "phone": r2_doc.get("phone") or "",
                "vehicle": r2_doc.get("vehicleType") or "Bike",
                "plate": r2_doc.get("vehicleNumber") or r2_doc.get("plate") or "",
                "payout": r2_payout,
                "role": "Delivery Only",
            }
    elif not real_financials["usesOwnRiders"]:
        # Single Continuous Ride: Captain 1 handles both pickup and delivery legs!
        c1_id = order.get("assignedRiderId") or order.get("riderId") or (order.get("rider") or {}).get("id")
        if not c1_id and rides:
            for r in rides:
                if r.get("riderId"):
                    c1_id = r["riderId"]
                    break
        if c1_id:
            c1_doc = await database.find_one("rider_profiles", {"$or": [{"_id": c1_id}, {"riderId": c1_id}]}) or {}
            total_fare = float(real_financials.get("riderPayout") or 0.0)
            rider1_info = {
                "id": c1_id,
                "name": c1_doc.get("fullName") or c1_doc.get("name") or (order.get("rider") or {}).get("name") or "Captain 1 (Continuous Ride)",
                "phone": c1_doc.get("phone") or "",
                "vehicle": c1_doc.get("vehicleType") or "Bike",
                "plate": c1_doc.get("vehicleNumber") or c1_doc.get("plate") or "",
                "payout": total_fare,
                "role": "Continuous Ride (Full Pickup & Doorstep Delivery)",
            }

    # Sanitize ObjectIds in rides
    sanitized_rides = []
    for r in rides:
        rc = dict(r)
        if "_id" in rc:
            rc["_id"] = str(rc["_id"])
        sanitized_rides.append(rc)

    # Return real stored settlement if present (never construct synthetic percentages)
    sanitized_settlement = None
    if settlement:
        sanitized_settlement = dict(settlement)
        if "_id" in sanitized_settlement:
            sanitized_settlement["_id"] = str(sanitized_settlement["_id"])

    otp_block = order.get("otp") if isinstance(order.get("otp"), dict) else {}
    def _extract_otp(key: str) -> Optional[str]:
        val = otp_block.get(key)
        if isinstance(val, dict):
            return val.get("code")
        return val

    dispatch_otp = (
        order.get("dispatchOtp")
        or (reassignment or {}).get("dispatchOtp")
        or (reassignment or {}).get("handoverOtp")
        or _extract_otp("dispatch")
    )
    pickup_otp = order.get("pickupOtp") or _extract_otp("pickup")
    delivery_otp = order.get("deliveryOtp") or _extract_otp("delivery")

    from app.db.review_repositories import review_repository
    reviews_360 = await review_repository.get_360_reviews_by_order(canonical_id)

    from app.services import order_lifecycle as lifecycle
    _ADMIN_STAGES = [
        ("placed", "Order Placed", (lifecycle.PLACED, lifecycle.PENDING, "placed", "pending_partner_acceptance", "new", "ORDER_CREATED")),
        ("partner_accepted", "Partner Store Accepted", (lifecycle.PARTNER_ACCEPTED, "partner_accepted", "accepted", "store_accepted", "rider_searching")),
        ("rider_assigned", "Delivery Captain Dispatched", (lifecycle.PICKUP_RIDER_ASSIGNED, lifecycle.RIDER_ASSIGNED, lifecycle.RIDER_SEARCHING, lifecycle.PICKUP_RIDER_ACCEPTED, lifecycle.RIDER_ACCEPTED, "pickup_rider_assigning", "rider_pickup_assigning", "pickup_rider_assigned", "rider_assigned", "pickup_otp_pending", "arrived_pickup")),
        ("picked_up", "Picked Up from Customer", (lifecycle.PICKED_UP, lifecycle.AT_PARTNER, "picked_up", "pickup_otp_verified", "pickup_confirmed", "in_transit_to_store", "at_partner", "at_store", "dropped_at_partner", "store_drop_confirmed")),
        ("processing", "Laundry Processing / Ironing", (lifecycle.PROCESSING, lifecycle.IRONING, "processing", "processing_started", "in_wash", "washing", "dry_cleaning", "ironing", "sorting", "drying", "quality_check", "packed")),
        ("ready", "Processed & Ready for Delivery", (lifecycle.READY_FOR_DELIVERY, lifecycle.READY, lifecycle.COMPLETED, "ready_for_delivery", "ready", "processing_completed", "completed", "delivery_rider_assigning", "delivery_rider_reassigning", "delivery_reassignment_required", "delivery_rider_assigned", "delivery_rider_accepted", "delivery_rider_2_assigned", "handover_rider_assigned", "dispatch_otp_pending")),
        ("out_for_delivery", "Out for Doorstep Delivery", (lifecycle.OUT_FOR_DELIVERY, lifecycle.DELIVERY_RIDER_ASSIGNED, lifecycle.DELIVERY_RIDER_ACCEPTED, lifecycle.DELIVERY_OTP_PENDING, "out_for_delivery", "dispatch_otp_verified", "arrived_at_customer", "delivery_otp_pending")),
        ("delivered", "Delivered to Customer", (lifecycle.DELIVERED, "delivered", "delivery_otp_verified")),
    ]
    admin_timeline = lifecycle._timeline(order, _ADMIN_STAGES)

    items_list = order.get("items") or []
    resolved_service_label = sanitize_service_label(order=order, items=items_list)
    clean_items = []
    for it in items_list:
        if isinstance(it, dict):
            it_copy = dict(it)
            it_srv = sanitize_service_label(it_copy.get("serviceName") or it_copy.get("service"), items=[it_copy])
            if it_srv == "Standard Laundry" and resolved_service_label != "Standard Laundry":
                it_srv = resolved_service_label
            it_copy["serviceName"] = it_srv
            it_copy["service"] = it_srv
            clean_items.append(it_copy)
        else:
            clean_items.append(it)

    own_staff = resolve_own_rider_staff(order)
    customer_id_val = str(order.get("userId") or order.get("user_id") or (order.get("customer") or {}).get("id") or "")
    partner_block = order.get("partner") if isinstance(order.get("partner"), dict) else {}
    addr_block = order.get("address") if isinstance(order.get("address"), dict) else {}
    partner_lat = (partner_doc or {}).get("latitude") if (partner_doc or {}).get("latitude") is not None else (partner_doc or {}).get("lat", partner_block.get("latitude"))
    partner_lng = (partner_doc or {}).get("longitude") if (partner_doc or {}).get("longitude") is not None else (partner_doc or {}).get("lng", partner_block.get("longitude"))
    cust_lat = addr_block.get("lat") if addr_block.get("lat") is not None else addr_block.get("latitude")
    cust_lng = addr_block.get("lng") if addr_block.get("lng") is not None else addr_block.get("longitude")
    rider_ledger_entries = await rider_earnings_ledger.get_by_order(canonical_id)
    if not rider_ledger_entries and order.get("code"):
        rider_ledger_entries = await rider_earnings_ledger.get_by_order(str(order.get("code")))
    sla_flags = compute_order_sla_flags(order, {"rider": (rider1_info or {}).get("name") or "Unassigned", "paymentMode": order.get("paymentMode"), "paymentReceived": real_financials["paymentReceived"], "financials": real_financials})
    formatted_audit = format_order_audit_events(audit_trail, fallback_order=order)
    resolved_bag_tag = (
        order.get("bagTag")
        or ((order.get("garmentVerification") or {}).get("doorstepPickup") or {}).get("bagTag")
        or ((order.get("garmentVerification") or {}).get("partnerIntake") or {}).get("bagTagReceived")
    )
    payment_block = order.get("payment") if isinstance(order.get("payment"), dict) else {}
    resolved_txn_id = (
        payment_block.get("transactionId")
        or payment_block.get("razorpayPaymentId")
        or payment_block.get("paymentId")
        or (sanitized_settlement or {}).get("utr")
        or (fin_doc or {}).get("transactionRef")
        or ""
    )
    resolved_stl_status = (
        "SETTLED"
        if (order.get("bankSettledAt") or ((sanitized_settlement or {}).get("adminSettled") is True) or ((sanitized_settlement or {}).get("bankDisbursed") is True))
        else ("REVERSED" if (real_financials["isCancelled"] or real_financials["isRefunded"]) else ("ACCRUING" if order.get("settledAt") else "PENDING"))
    )

    return {
        **{k: v for k, v in order.items() if k != "_id"},
        "id": canonical_id,
        "userId": customer_id_val,
        "items": clean_items,
        "serviceLabel": resolved_service_label,
        "statusLabel": status_label(order),
        "timeline": admin_timeline,
        "auditTrail": formatted_audit,
        "rides": sanitized_rides,
        "riderLedger": rider_ledger_entries,
        "settlement": sanitized_settlement,
        "settlementStatus": resolved_stl_status,
        "transactionId": resolved_txn_id,
        "financials": real_financials,
        "paymentReceived": real_financials["paymentReceived"],
        "bagTag": resolved_bag_tag,
        "custody": order.get("custody", "partner" if reassignment else "customer"),
        "reassignment": reassignment,
        "isReassigned": bool(reassignment),
        "isContinuousRide": not bool(reassignment),
        "continuousRideStatus": (
            "Own Store Fleet"
            if real_financials["usesOwnRiders"]
            else (
                "Split Handover Ride (Captain 1 ➔ Captain 2)"
                if reassignment
                else "Full Continuous Ride (Captain 1)"
            )
        ),
        "ownRiderStaff": own_staff,
        "partnerTrack": str(order.get("partnerType") or (partner_doc or {}).get("partnerType") or "independent"),
        "partnerData": {
            "id": str((partner_doc or {}).get("_id") or partner_id_val or ""),
            "name": (partner_doc or {}).get("businessName") or (partner_doc or {}).get("name") or partner_block.get("name") or "Partner Laundry Hub",
            "phone": (partner_doc or {}).get("phone") or partner_block.get("phone") or "",
            "address": (partner_doc or {}).get("address") or partner_block.get("address") or "",
            "city": (partner_doc or {}).get("city") or partner_block.get("city") or addr_block.get("city") or "",
            "lat": partner_lat,
            "lng": partner_lng,
            "partnerType": str(order.get("partnerType") or (partner_doc or {}).get("partnerType") or "independent"),
            "deliveryFleetMode": str(order.get("deliveryFleetMode") or (partner_doc or {}).get("deliveryFleetMode") or ("partner_own_fleet" if real_financials["usesOwnRiders"] else "quickpress_fleet")),
        },
        "customerCoords": {"lat": cust_lat, "lng": cust_lng} if (cust_lat is not None and cust_lng is not None) else None,
        "slaFlags": sla_flags,
        "dispatchOtp": dispatch_otp,
        "pickupOtp": pickup_otp,
        "deliveryOtp": delivery_otp,
        "rider1": rider1_info,
        "rider2": rider2_info,
        "reviews360": reviews_360,
    }


@router.post("/orders/{order_id}/note")
async def add_order_note_route(
    order_id: str,
    payload: OrderNotePayload,
    user: User = Depends(current_user),
):
    from app.services.orders_analytics_service import format_order_audit_events

    actor_name = await _actor(user)
    try:
        raw_events = await admin_order_repository.add_note(order_id, payload.note, admin_actor=actor_name)
    except LookupError as err:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(err))
    except ValueError as err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(err))
    return {"ok": True, "auditTrail": format_order_audit_events(raw_events)}


@router.post("/orders/{order_id}/notify")
async def notify_order_party_route(
    order_id: str,
    payload: OrderNotifyPayload,
    user: User = Depends(current_user),
):
    from app.db.client import database
    from app.config import get_settings
    from app.core.whatsapp_service import whatsapp_service
    from app.services import order_lifecycle as lifecycle
    from app.services.orders_analytics_service import format_order_audit_events

    order = await admin_order_repository.find(order_id)
    if order is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Order {order_id} does not exist")

    target_role = payload.target.strip().lower()
    if target_role not in ("customer", "partner", "rider"):
        raise HTTPException(status_code=400, detail="target must be customer, partner, or rider")

    cust_block = order.get("customer") if isinstance(order.get("customer"), dict) else {}
    prt_block = order.get("partner") if isinstance(order.get("partner"), dict) else {}
    rdr_block = order.get("rider") if isinstance(order.get("rider"), dict) else {}

    if target_role == "customer":
        target_id = str(order.get("userId") or order.get("user_id") or cust_block.get("id") or "")
        phone = str(cust_block.get("phone") or order.get("customerPhone") or "")
        name = str(cust_block.get("name") or order.get("customerName") or "Customer")
    elif target_role == "partner":
        target_id = str(prt_block.get("id") or order.get("partnerId") or "")
        phone = str(prt_block.get("phone") or order.get("partnerPhone") or "")
        name = str(prt_block.get("name") or order.get("partnerName") or "Partner Store")
    else:
        target_id = str(order.get("deliveryRiderId") or order.get("riderId") or rdr_block.get("id") or "")
        phone = str(rdr_block.get("phone") or (order.get("deliveryRider") or {}).get("phone") or "")
        name = str(rdr_block.get("name") or (order.get("deliveryRider") or {}).get("name") or "Delivery Captain")

    delivery_status = "dispatched"
    wa_err: Optional[str] = None
    ch = payload.channel.strip().lower()
    if ch == "whatsapp":
        settings = get_settings()
        if not phone:
            raise HTTPException(status_code=400, detail=f"No phone number available for {target_role}.")
        ok, _msg_id, err = await whatsapp_service.send_admin_message(
            phone=phone,
            recipient_name=name,
            template_name=settings.whatsapp_broadcast_template,
            message_body=payload.message,
            order_id=str(order.get("code") or order["_id"]),
            title=payload.title or f"Order #{order.get('code') or order['_id']}",
            mode="template" if settings.whatsapp_use_templates else "text",
        )
        delivery_status = "sent" if ok else "failed"
        wa_err = err
    else:
        await database.insert_one("user_notifications", {
            "_id": f"unotif_{order['_id']}_{target_role}_{int(datetime.now(timezone.utc).timestamp())}",
            "userId": target_id,
            "role": target_role,
            "title": payload.title,
            "body": payload.message,
            "read": False,
            "createdAt": datetime.now(timezone.utc).isoformat(),
        })

    actor_name = await _actor(user)
    await lifecycle.record_event(
        order,
        "ADMIN_OUTREACH",
        actor_id=actor_name,
        actor_role="admin",
        metadata={"note": f"[{ch.upper()} -> {target_role.title()}] {payload.message[:140]}", "adminActor": actor_name},
    )
    await audit_repository.log(actor_name, "order.notify", str(order["_id"]), {"target": target_role, "channel": ch, "status": delivery_status})
    events = await admin_order_repository.events(str(order["_id"]))
    return {"ok": delivery_status != "failed", "deliveryStatus": delivery_status, "error": wa_err, "auditTrail": format_order_audit_events(events)}


@router.get("/orders/{order_id}/invoice")
async def get_admin_order_invoice(
    order_id: str,
    user: User = Depends(current_user),
):
    """Retrieve full GST Tax Invoice JSON breakdown for an order in admin panel."""
    from app.db.invoice_repositories import InvoiceError, invoice_repository
    try:
        return await invoice_repository.for_order(user, order_id)
    except InvoiceError as err:
        raise HTTPException(status_code=err.status_code, detail=err.message)


@router.get("/orders/{order_id}/invoice/pdf")
async def get_admin_order_invoice_pdf(
    order_id: str,
    token: Optional[str] = None,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
) -> Response:
    """Stream 3-page Tax Invoice & Payment Summary PDF matching Rapido enterprise design for Admin."""
    from app.db.invoice_repositories import InvoiceError, invoice_repository
    auth_user: Optional[User] = None
    tok = credentials.credentials if credentials and credentials.credentials else token
    if tok:
        try:
            auth_user = await current_user(HTTPAuthorizationCredentials(scheme="Bearer", credentials=tok))
        except Exception:
            pass
    try:
        invoice = await invoice_repository.for_order(auth_user, order_id)
        pdf_bytes, file_name = await invoice_repository.get_pdf_bytes(auth_user, invoice.id)
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": f'inline; filename="{file_name}"'},
        )
    except InvoiceError as err:
        raise HTTPException(status_code=err.status_code, detail=err.message)


@router.get("/orders/{order_id}/events")
async def order_events(order_id: str, user: User = Depends(current_user)):
    order = await admin_order_repository.find(order_id)
    if order is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Order {order_id} does not exist")
    return await admin_order_repository.events(str(order["_id"]))


@router.get("/orders/{order_id}/rider-ledger")
async def get_order_rider_ledger(order_id: str, user: User = Depends(current_user)):
    """Fetch the immutable rider earnings ledger entries (Leg 1 Pickup, Leg 2 Delivery, Reassignment transfers)."""
    from app.db.rider_earnings_ledger import rider_earnings_ledger
    canonical_id = f"ord-{order_id}" if not order_id.startswith("ord") and not order_id.startswith("QP") else order_id
    entries = await rider_earnings_ledger.get_by_order(canonical_id)
    if not entries and canonical_id != order_id:
        entries = await rider_earnings_ledger.get_by_order(order_id)
    return {"orderId": order_id, "entries": entries}


@router.post("/orders/{order_id}/assign-rider")
async def assign_rider(order_id: str, payload: AssignRiderPayload, user: User = Depends(current_user)):
    try:
        if payload.riderId in ("rdr-auto", "auto", ""):
            from app.services.smart_2ride_engine import smart_2ride_engine
            # Trigger smart auto-dispatch for the order
            await smart_2ride_engine.create_ride_1_pickup(order_id)
            row = await admin_order_repository.detail(order_id)
        else:
            row = await admin_order_repository.assign_rider(order_id, payload.riderId)
    except LookupError as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error))
    await audit_repository.log(await _actor(user), "order.assign_rider", order_id, {"riderId": payload.riderId})
    return row


@router.post("/orders/{order_id}/assign-partner")
async def assign_partner(order_id: str, payload: AssignPartnerPayload, user: User = Depends(current_user)):
    try:
        row = await admin_order_repository.assign_partner(order_id, payload.partnerId)
    except LookupError as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error))
    await audit_repository.log(await _actor(user), "order.assign_partner", order_id, {"partnerId": payload.partnerId})
    return row


@router.post("/orders/{order_id}/cancel")
async def cancel_order(order_id: str, payload: CancelOrderPayload, user: User = Depends(current_user)):
    try:
        row = await admin_order_repository.cancel(order_id, payload.reason or "Cancelled by admin")
    except LookupError as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error))
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(error))
    await audit_repository.log(await _actor(user), "order.cancel", order_id, {"reason": payload.reason})
    return row


@router.post("/orders/{order_id}/status")
async def update_order_status(order_id: str, payload: UpdateOrderStatusPayload, user: User = Depends(current_user)):
    try:
        row = await admin_order_repository.update_status(
            order_id,
            payload.status,
            payload.reason,
            mark_payment_paid=payload.markPaymentPaid,
            payment_method=payload.paymentMethod,
            collected_by=payload.collectedBy,
            transaction_ref=payload.transactionRef,
            admin_actor=await _actor(user),
        )
    except LookupError as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error))
    except Exception as error:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(error))
    await audit_repository.log(
        await _actor(user),
        "order.update_status",
        order_id,
        {
            "status": payload.status,
            "reason": payload.reason,
            "markPaymentPaid": payload.markPaymentPaid,
            "paymentMethod": payload.paymentMethod,
            "collectedBy": payload.collectedBy,
        },
    )
    return row


@router.post("/orders/{order_id}/mark-payment-paid")
async def mark_order_payment_paid(
    order_id: str,
    payload: MarkOrderPaymentPaidPayload,
    user: User = Depends(current_user),
):
    actor_name = await _actor(user)
    try:
        row = await admin_order_repository.mark_payment_paid(
            order_id,
            payment_method=payload.paymentMethod,
            collected_by=payload.collectedBy,
            transaction_ref=payload.transactionRef,
            reason=payload.reason,
            admin_actor=actor_name,
        )
    except LookupError as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error))
    except ValueError as error:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(error))
    await audit_repository.log(
        actor_name,
        "order.mark_payment_paid",
        order_id,
        {
            "paymentMethod": payload.paymentMethod,
            "collectedBy": payload.collectedBy,
            "transactionRef": payload.transactionRef,
            "reason": payload.reason,
        },
    )
    return row



# ----------------------------------------------------------------- customers
from app.services.customers_analytics_service import (  # noqa: E402
    build_customers_command_dataset,
    compute_order_discount,
    get_customers_kpi_drilldown,
)


@router.get("/customers/stats")
async def customer_stats(user: User = Depends(current_user)):
    return await admin_customer_repository.dashboard_stats()


@router.get("/customers/command")
async def customers_command_center(
    timeframe: str = Query("all"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    segment: str = Query("all"),
    status: str = Query("all"),
    city: str = Query("all"),
    sort_by: str = Query("newest"),
    q: str = Query(""),
    user: User = Depends(current_user),
):
    return await build_customers_command_dataset(
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        segment=segment,
        status=status,
        city=city,
        sort_by=sort_by,
        q=q,
    )


@router.get("/customers/kpi/{kpi_key}")
async def customers_kpi_detail(
    kpi_key: str,
    timeframe: str = Query("all"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    segment: str = Query("all"),
    status: str = Query("all"),
    city: str = Query("all"),
    q: str = Query(""),
    limit: int = Query(300, ge=1, le=500),
    user: User = Depends(current_user),
):
    try:
        return await get_customers_kpi_drilldown(
            kpi_key,
            timeframe=timeframe,
            date_from=date_from,
            date_to=date_to,
            segment=segment,
            status=status,
            city=city,
            q=q,
            limit=limit,
        )
    except ValueError as err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(err))


@router.get("/customers")
async def list_customers(
    page: int = Query(default=1, ge=1),
    pageSize: int = Query(default=20, ge=1, le=100),
    q: Optional[str] = None,
    city: Optional[str] = None,
    status: Optional[str] = None,
    segment: Optional[str] = None,
    user: User = Depends(current_user),
):
    return await admin_customer_repository.list(page, pageSize, q=q, city=city, status=status, segment=segment)


@router.get("/customers/{customer_id}")
async def get_customer(customer_id: str, user: User = Depends(current_user)):
    customer = await admin_customer_repository.detail(customer_id)
    if customer is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found")
    return customer


@router.get("/customers/{customer_id}/360")
async def get_customer_360(customer_id: str, user: User = Depends(current_user)):
    try:
        return await admin_customer_repository.get_customer_360(customer_id)
    except LookupError as err:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(err))


@router.put("/customers/{customer_id}")
async def update_customer(customer_id: str, payload: Dict[str, Any] = Body(...), user: User = Depends(current_user)):
    from app.services.crm_sync_service import sync_customer_profile

    actor = await _actor(user)
    return await sync_customer_profile(customer_id, payload, admin_id=user.id, admin_name=actor)


@router.post("/customers/{customer_id}/block")
async def block_customer(
    customer_id: str,
    payload: Optional[Dict[str, Any]] = Body(default=None),
    user: User = Depends(current_user),
):
    from app.services.crm_sync_service import sync_entity_status

    actor = await _actor(user)
    reason = str((payload or {}).get("reason") or "Blocked via Customer 360")
    await sync_entity_status("customer", customer_id, "blocked", reason=reason, admin_id=user.id, admin_name=actor)
    return {"ok": True, "id": customer_id, "blocked": True, "status": "Blocked"}


@router.post("/customers/{customer_id}/suspend")
async def suspend_customer(
    customer_id: str,
    payload: Optional[Dict[str, Any]] = Body(default=None),
    user: User = Depends(current_user),
):
    from app.services.crm_sync_service import sync_entity_status

    actor = await _actor(user)
    reason = str((payload or {}).get("reason") or "Suspended via Customer 360")
    await sync_entity_status("customer", customer_id, "suspended", reason=reason, admin_id=user.id, admin_name=actor)
    return {"ok": True, "id": customer_id, "suspended": True, "status": "Suspended"}


@router.post("/customers/{customer_id}/unblock")
@router.post("/customers/{customer_id}/activate")
async def unblock_customer(customer_id: str, user: User = Depends(current_user)):
    from app.services.crm_sync_service import sync_entity_status

    actor = await _actor(user)
    await sync_entity_status("customer", customer_id, "active", reason="Activated via Customer 360", admin_id=user.id, admin_name=actor)
    return {"ok": True, "id": customer_id, "blocked": False, "status": "Active"}


@router.post("/customers/{customer_id}/wallet/adjust")
async def adjust_customer_wallet(customer_id: str, payload: AdjustCustomerWalletPayload, user: User = Depends(current_user)):
    from app.services.crm_sync_service import sync_wallet_adjustment

    actor = await _actor(user)
    amt = float(payload.amount)
    if amt == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Adjustment amount cannot be zero")
    tx_type = "credit" if amt > 0 else "debit"
    try:
        res = await sync_wallet_adjustment(
            "customer",
            customer_id,
            abs(amt),
            tx_type,
            payload.reason,
            admin_id=user.id,
            admin_name=actor,
        )
        await audit_repository.log(actor, "customer.wallet_adjust", customer_id, {"amount": amt, "reason": payload.reason})
        return {"ok": True, **res}
    except ValueError as err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(err))


@router.post("/customers/{customer_id}/loyalty/adjust")
async def adjust_customer_loyalty(customer_id: str, payload: AdjustCustomerLoyaltyPayload, user: User = Depends(current_user)):
    from app.services.crm_sync_service import sync_loyalty_adjustment

    actor = await _actor(user)
    try:
        res = await sync_loyalty_adjustment(
            customer_id,
            int(payload.points),
            payload.reason,
            admin_id=user.id,
            admin_name=actor,
        )
        await audit_repository.log(actor, "customer.loyalty_adjust", customer_id, {"points": payload.points, "reason": payload.reason})
        return res
    except ValueError as err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(err))


@router.post("/customers/{customer_id}/notes")
async def add_customer_note(customer_id: str, payload: AddCustomerNotePayload, user: User = Depends(current_user)):
    try:
        res = await admin_customer_repository.add_note(customer_id, payload.note, user.display_name or "Super Admin")
        await audit_repository.log(await _actor(user), "customer.add_note", customer_id, {"note": payload.note})
        return res
    except LookupError as err:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(err))


@router.post("/customers/{customer_id}/notices")
async def post_customer_notice(
    customer_id: str,
    payload: Dict[str, Any] = Body(...),
    user: User = Depends(current_user),
):
    from app.core.fcm import send_fcm_push
    from app.services.crm_sync_service import resolve_entity_records

    message = str(payload.get("message") or "").strip()
    title = str(payload.get("title") or "Account Notice").strip()
    severity = str(payload.get("severity") or "warning").strip().lower()
    send_push = bool(payload.get("sendPush", True))
    if not message:
        raise HTTPException(status_code=400, detail="Notice message is required")

    actor = await _actor(user)
    ts = now_iso()
    cid, _, linked_uids = await resolve_entity_records("customer", customer_id)
    notice_doc = {
        "_id": f"ntc-{uuid.uuid4().hex[:8]}",
        "id": f"ntc-{uuid.uuid4().hex[:8]}",
        "userId": cid,
        "title": title,
        "message": message,
        "severity": severity,
        "author": actor,
        "createdAt": ts,
    }
    await database.insert_one("customer_notices", notice_doc)
    fcm_count = 0
    if send_push:
        await database.insert_one("notifications", {
            "_id": f"ntf-{uuid.uuid4().hex[:10]}",
            "user_id": cid,
            "role": "customer",
            "kind": "system",
            "category": "system",
            "title": title,
            "description": message,
            "created_at": ts,
            "read": False,
        })
        try:
            fcm_count = await send_fcm_push(
                list({cid, customer_id, *linked_uids}),
                title=title,
                body=message,
                data={"type": "account_notice", "severity": severity},
                role="customer",
            )
        except Exception:
            fcm_count = 0

    await audit_repository.log(actor, "customer.notice", cid, {"title": title, "severity": severity})
    return {"ok": True, "notice": notice_doc, "fcmDeliveredCount": fcm_count}


@router.post("/customers/{customer_id}/kyc")
async def update_customer_kyc(
    customer_id: str,
    payload: Dict[str, Any] = Body(...),
    user: User = Depends(current_user),
):
    from app.services.crm_sync_service import invalidate_crm_and_admin_caches, resolve_entity_records

    actor = await _actor(user)
    ts = now_iso()
    cid, existing, linked_uids = await resolve_entity_records("customer", customer_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Customer not found")

    patch: Dict[str, Any] = {"updatedAt": ts}
    for k in ("kycStatus", "idType", "idNumber", "kycNotes", "emailVerified", "phoneVerified", "gstin"):
        if k in payload and payload[k] is not None:
            patch[k] = payload[k]
    if str(patch.get("kycStatus") or "").lower() == "verified":
        patch["verifiedAt"] = ts
        patch["verifiedBy"] = actor

    id_set = list({cid, customer_id, *linked_uids})
    await database.update("users", {"_id": {"$in": id_set}}, patch)
    await database.update("customers", {"_id": {"$in": id_set}}, patch)
    await audit_repository.log(actor, "customer.kyc_update", cid, {"kycStatus": patch.get("kycStatus")})
    await invalidate_crm_and_admin_caches(cid)
    return {"ok": True, "customerId": cid, "kyc": patch}


@router.post("/customers/{customer_id}/tags")
async def update_customer_tags(customer_id: str, payload: UpdateCustomerTagsPayload, user: User = Depends(current_user)):
    res = await admin_customer_repository.update_tags(customer_id, payload.tags)
    await audit_repository.log(await _actor(user), "customer.update_tags", customer_id, {"tags": payload.tags})
    return res


@router.post("/customers/{customer_id}/send-notification")
async def send_customer_notification(customer_id: str, payload: SendCustomerNotificationPayload, user: User = Depends(current_user)):
    from app.core.fcm import send_fcm_push
    from app.services.crm_sync_service import resolve_entity_records

    actor = await _actor(user)
    ts = now_iso()
    cid, _, linked_uids = await resolve_entity_records("customer", customer_id)
    target_ids = list({cid, customer_id, *linked_uids})

    notif_id = f"ntf-{uuid.uuid4().hex[:10]}"
    await database.insert_one("notifications", {
        "_id": notif_id,
        "user_id": cid,
        "role": "customer",
        "kind": "system",
        "category": "system",
        "title": payload.title,
        "description": payload.body,
        "created_at": ts,
        "read": False,
    })

    fcm_count = 0
    try:
        fcm_count = await send_fcm_push(
            target_ids,
            title=payload.title,
            body=payload.body,
            data={"type": "admin_direct_push", "notificationId": notif_id},
            role="customer",
        )
    except Exception:
        fcm_count = 0

    await database.insert_one("crm_communications", {
        "_id": f"comm-{uuid.uuid4().hex[:10]}",
        "id": f"comm-{uuid.uuid4().hex[:10]}",
        "entityType": "customer",
        "entityId": cid,
        "channel": "push",
        "title": payload.title,
        "message": payload.body,
        "sentBy": actor,
        "createdAt": ts,
        "deliveryStatus": "sent" if fcm_count > 0 else "in_app_saved",
        "fcmDeliveredCount": fcm_count,
    })

    await audit_repository.log(actor, "customer.send_notification", cid, {"title": payload.title, "fcmDeliveredCount": fcm_count})
    return {
        "ok": True,
        "sent": True,
        "customerId": cid,
        "notificationId": notif_id,
        "inAppSaved": True,
        "fcmDeliveredCount": fcm_count,
    }


@router.post("/customers/{customer_id}/send-whatsapp")
async def send_customer_direct_whatsapp(
    customer_id: str,
    payload: Dict[str, Any] = Body(...),
    user: User = Depends(current_user),
):
    from app.services.crm_sync_service import resolve_entity_records

    cid, primary, _ = await resolve_entity_records("customer", customer_id)
    phone = str(payload.get("phone") or primary.get("phone") or "").strip()
    message = str(payload.get("message") or "").strip()
    title = str(payload.get("title") or "QuickPress Customer Update").strip()
    if not phone:
        raise HTTPException(status_code=400, detail="Customer phone number missing")
    if not message:
        raise HTTPException(status_code=400, detail="WhatsApp message cannot be empty")

    ok, msg_id, err = await whatsapp_service.send_admin_message(
        phone=phone,
        recipient_name=str(primary.get("name") or primary.get("display_name") or "Customer"),
        template_name="quickpress_announcement",
        message_body=message,
        order_id=cid,
        title=title,
    )
    if not ok:
        raise HTTPException(status_code=502, detail=err or "WhatsApp dispatch failed")

    actor = await _actor(user)
    ts = now_iso()
    await database.insert_one("crm_communications", {
        "_id": f"comm-{uuid.uuid4().hex[:10]}",
        "id": f"comm-{uuid.uuid4().hex[:10]}",
        "entityType": "customer",
        "entityId": cid,
        "channel": "whatsapp",
        "title": title,
        "message": message,
        "sentBy": actor,
        "createdAt": ts,
        "deliveryStatus": "sent",
        "messageId": msg_id or "",
    })
    await audit_repository.log(actor, "customer.send_whatsapp", cid, {"phone": phone})
    return {"ok": True, "customerId": cid, "phone": phone, "messageId": msg_id}


@router.post("/customers/{customer_id}/send-email")
async def send_customer_direct_email(
    customer_id: str,
    payload: Dict[str, Any] = Body(...),
    user: User = Depends(current_user),
):
    from app.core.email_service import send_custom_admin_email
    from app.services.crm_sync_service import resolve_entity_records

    cid, primary, _ = await resolve_entity_records("customer", customer_id)
    to_email = str(payload.get("email") or primary.get("email") or "").strip()
    subject = str(payload.get("subject") or "Update from QuickPress").strip()
    message = str(payload.get("message") or "").strip()
    if not to_email or "@" not in to_email:
        raise HTTPException(status_code=400, detail="Valid customer email address is required")
    if not message:
        raise HTTPException(status_code=400, detail="Email body cannot be empty")

    actor = await _actor(user)
    email_res = await send_custom_admin_email(
        to_email=to_email,
        subject=subject,
        html_or_text_message=message,
        recipient_name=str(primary.get("name") or primary.get("display_name") or "Customer"),
        audience="customer",
        category="admin_360",
        sent_by=actor,
    )
    if not (email_res or {}).get("ok"):
        raise HTTPException(status_code=502, detail=(email_res or {}).get("error") or "Email dispatch failed")

    ts = now_iso()
    await database.insert_one("crm_communications", {
        "_id": f"comm-{uuid.uuid4().hex[:10]}",
        "id": f"comm-{uuid.uuid4().hex[:10]}",
        "entityType": "customer",
        "entityId": cid,
        "channel": "email",
        "title": subject,
        "message": message,
        "sentBy": actor,
        "createdAt": ts,
        "deliveryStatus": "sent",
    })
    await audit_repository.log(actor, "customer.send_email", cid, {"email": to_email, "subject": subject})
    return {"ok": True, "customerId": cid, "email": to_email, "result": email_res}


@router.post("/customers/{customer_id}/refund")
async def issue_customer_360_refund(
    customer_id: str,
    payload: Dict[str, Any] = Body(...),
    user: User = Depends(current_user),
):
    from app.core.fcm import send_fcm_push
    from app.services.crm_sync_service import invalidate_crm_and_admin_caches, resolve_entity_records

    actor = await _actor(user)
    cid, primary, linked_uids = await resolve_entity_records("customer", customer_id)
    if not primary:
        raise HTTPException(status_code=404, detail="Customer not found")

    order_id = str(payload.get("orderId") or "—").strip() or "—"
    amount = float(payload.get("amount") or 0.0)
    method = str(payload.get("method") or "wallet").strip().lower()
    reason = str(payload.get("reason") or "Admin Customer 360 Refund").strip()
    notes = str(payload.get("notes") or "").strip()
    send_push = bool(payload.get("sendPush", True))
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Refund amount must be greater than 0")

    result = await admin_refund_repository.initiate(
        order_id=order_id,
        user_id=cid,
        customer_name=str(primary.get("name") or primary.get("display_name") or "Customer"),
        customer_phone=str(primary.get("phone") or ""),
        amount=amount,
        method=method,
        reason=reason,
        notes=notes,
        admin_actor=actor,
    )
    if send_push:
        try:
            await send_fcm_push(
                list({cid, customer_id, *linked_uids}),
                title="Refund Credited — QuickPress",
                body=f"₹{amount:,.2f} has been refunded ({'QuickPress Wallet' if method == 'wallet' else 'Original Payment Method'}) for #{order_id}.",
                data={"type": "refund_processed", "orderId": order_id},
                role="customer",
            )
        except Exception:
            pass

    await audit_repository.log(actor, "customer.refund", cid, {"orderId": order_id, "amount": amount, "method": method})
    await invalidate_crm_and_admin_caches(cid)
    return {"ok": True, "refund": result}


@router.get("/customers/{customer_id}/export-history")
async def export_customer_full_history(customer_id: str, user: User = Depends(current_user)):
    try:
        c360 = await admin_customer_repository.get_customer_360(customer_id)
    except LookupError as err:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(err))
    return {
        "ok": True,
        "exportedAt": now_iso(),
        **c360,
    }


@router.post("/customers/{customer_id}/logout-sessions")
async def logout_customer_sessions(customer_id: str, user: User = Depends(current_user)):
    from app.services.crm_sync_service import revoke_entity_sessions

    actor = await _actor(user)
    res = await revoke_entity_sessions("customer", customer_id, admin_id=user.id, admin_name=actor)
    return {"ok": True, "invalidated": True, "customerId": customer_id, **res}



# ------------------------------------------------------------------ partners
@router.get("/partners/command")
async def get_partners_command(
    timeframe: str = Query("all"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    city: str = Query("all"),
    pincode: str = Query("all"),
    track: str = Query("all"),
    gst_type: str = Query("all"),
    fleet: str = Query("all"),
    status_filter: str = Query("all", alias="status"),
    kyc_status: str = Query("all", alias="kycStatus"),
    q: str = Query(""),
    user: User = Depends(current_user),
):
    from app.services.partners_analytics_service import build_partners_command_dataset

    return await build_partners_command_dataset(
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        city=city,
        pincode=pincode,
        track=track,
        gst_type=gst_type,
        fleet=fleet,
        status_filter=status_filter,
        kyc_status=kyc_status,
        q=q,
    )


@router.get("/partners/kpi/{kpi_key}")
async def get_partners_kpi(
    kpi_key: str,
    timeframe: str = Query("all"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    city: str = Query("all"),
    pincode: str = Query("all"),
    track: str = Query("all"),
    gst_type: str = Query("all"),
    fleet: str = Query("all"),
    status_filter: str = Query("all", alias="status"),
    kyc_status: str = Query("all", alias="kycStatus"),
    search: str = Query(""),
    limit: int = Query(300, ge=1, le=500),
    user: User = Depends(current_user),
):
    from app.services.partners_analytics_service import get_partners_kpi_drilldown

    return await get_partners_kpi_drilldown(
        kpi_key,
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        city=city,
        pincode=pincode,
        track=track,
        gst_type=gst_type,
        fleet=fleet,
        status_filter=status_filter,
        kyc_status=kyc_status,
        search=search,
        limit=limit,
    )


@router.get("/partners/requests-history")
async def get_partner_requests_and_audit_history(
    status_filter: str = Query("all", alias="status"),
    partner_id: Optional[str] = Query(None),
    q: str = Query(""),
    user: User = Depends(current_user),
):
    from app.services.partners_analytics_service import get_partner_requests_history

    return await get_partner_requests_history(status_filter=status_filter, partner_id=partner_id, q=q)


@router.get("/partners/stats")
async def get_partner_stats(user: User = Depends(current_user)):
    return await admin_partner_repository.dashboard_stats()


@router.get("/partners")
async def list_partners(
    page: int = Query(default=1, ge=1),
    pageSize: int = Query(default=20, ge=1, le=100),
    q: Optional[str] = None,
    status_filter: Optional[str] = Query(default=None, alias="status"),
    kyc_status: Optional[str] = Query(default=None, alias="kycStatus"),
    city: Optional[str] = None,
    zone: Optional[str] = None,
    user: User = Depends(current_user),
):
    return await admin_partner_repository.list(page, pageSize, q=q, status=status_filter, kyc_status=kyc_status, city=city, zone=zone)


@router.post("/partners")
async def create_partner(payload: CreatePartnerPayload, user: User = Depends(current_user)):
    try:
        res = await admin_partner_repository.create(payload.model_dump(), user.id)
    except ValueError as err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(err))
    try:
        from app.core.redis_cache import hybrid_cache
        await hybrid_cache.delete("finance:payouts:overview")
    except Exception:
        pass
    await audit_repository.log(await _actor(user), "partner.create", res.get("_id") or "", payload.model_dump())
    return res


@router.put("/partners/{partner_id}")
async def update_partner(partner_id: str, payload: AdminPartnerUpdatePayload, user: User = Depends(current_user)):
    from app.db.client import database
    from app.services.crm_sync_service import sync_partner_profile

    actor = await _actor(user)
    patch = {k: v for k, v in payload.model_dump().items() if v is not None}
    await sync_partner_profile(partner_id, patch, admin_id=user.id, admin_name=actor)
    return (
        await database.find_one("partner_profiles", {"_id": partner_id})
        or await database.find_one("partner_profiles", {"partnerId": partner_id})
    )


@router.get("/partners/{partner_id}/360")
async def get_partner_360(partner_id: str, user: User = Depends(current_user)):
    return await admin_partner_repository.get_partner_360(partner_id)


@router.get("/partners/{partner_id}/activities")
async def get_partner_activities(
    partner_id: str,
    category: Optional[str] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    user: User = Depends(current_user),
):
    return await admin_partner_repository.get_partner_activities(partner_id, category=category, limit=limit)


@router.get("/partners/{partner_id}")
async def get_partner(partner_id: str, user: User = Depends(current_user)):
    partner = await admin_partner_repository.get_partner_360(partner_id)
    if partner is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Partner not found")
    return partner



@router.post("/partners/{partner_id}/approve")
async def approve_partner(partner_id: str, body: Optional[Dict[str, Any]] = None, user: User = Depends(current_user)):
    pan_override = (body or {}).get("pan") if isinstance(body, dict) else None
    try:
        res = await admin_partner_repository.approve(partner_id, user.id, pan_override=pan_override)
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))
    try:
        from app.core.redis_cache import hybrid_cache
        await hybrid_cache.delete_pattern("finance:*")
        await hybrid_cache.delete_pattern("crm:*")
    except Exception:
        pass
    await audit_repository.log(await _actor(user), "partner.approve", partner_id, {"panProvided": bool(pan_override)})
    return res


@router.post("/partners/{partner_id}/resend-agreement")
async def resend_partner_agreement_admin(partner_id: str, user: User = Depends(current_user)):
    """Resend Master Merchant Agreement signing invitation to store owner from Admin Console."""
    profile = (
        await database.find_one("partner_profiles", {"$or": [{"_id": partner_id}, {"partnerId": partner_id}]})
        or await database.find_one("admin_partners", {"$or": [{"_id": partner_id}, {"partnerId": partner_id}]})
    )
    if not profile:
        raise HTTPException(status_code=404, detail="Partner store profile not found")
    raw_email = str(profile.get("email") or "").strip().lower()
    if not raw_email or "@" not in raw_email:
        raise HTTPException(status_code=400, detail="Partner profile does not have a valid email address.")

    import uuid
    from app.core.email_service import send_partner_agreement_signing_invitation_email

    agreement_token = profile.get("agreementToken") or f"ag_{uuid.uuid4().hex}"
    if not profile.get("agreementToken"):
        await database.update("partner_profiles", {"$or": [{"_id": partner_id}, {"partnerId": partner_id}]}, {"agreementToken": agreement_token})
        await database.update("admin_partners", {"$or": [{"_id": partner_id}, {"partnerId": partner_id}]}, {"agreementToken": agreement_token})

    signing_url = f"https://withquickpress.com/partner/agreement/sign?token={agreement_token}"
    store_name = profile.get("businessName") or profile.get("storeName") or "Store Partner"
    owner_name = profile.get("ownerName") or "Store Owner"
    city = profile.get("city") or "Operating Territory"
    category = profile.get("category") or "Laundry & Dry Cleaning Specialist"

    await send_partner_agreement_signing_invitation_email(
        partner_email=raw_email,
        owner_name=owner_name,
        store_name=store_name,
        partner_id=partner_id,
        city=city,
        signing_url=signing_url,
        category=category,
    )
    await audit_repository.log(await _actor(user), "partner.resend_agreement", partner_id, {"email": raw_email})
    return {"ok": True, "message": f"Merchant agreement signing link successfully dispatched to {raw_email}"}


@router.post("/partners/{partner_id}/suspend")
async def suspend_partner(partner_id: str, payload: SuspendPartnerPayload, user: User = Depends(current_user)):
    res = await admin_partner_repository.suspend(
        partner_id,
        payload.reason,
        payload.startDate or now_iso()[:10],
        payload.endDate or now_iso()[:10],
        payload.internalNote or "",
        user.id,
    )
    await audit_repository.log(await _actor(user), "partner.suspend", partner_id, {"reason": payload.reason})
    return res


@router.post("/partners/{partner_id}/block")
async def block_partner(partner_id: str, payload: BlockPartnerPayload, user: User = Depends(current_user)):
    res = await admin_partner_repository.block(partner_id, payload.reason, payload.internalNote or "", user.id)
    await audit_repository.log(await _actor(user), "partner.block", partner_id, {"reason": payload.reason})
    return res


@router.post("/partners/{partner_id}/unblock")
async def unblock_partner(partner_id: str, body: dict | None = None, user: User = Depends(current_user)):
    reason = (body or {}).get("reason") or "Admin unblocked access"
    res = await admin_partner_repository.unblock(partner_id, reason, user.id)
    await audit_repository.log(await _actor(user), "partner.unblock", partner_id, {"reason": reason})
    return res


@router.post("/partners/{partner_id}/activate")
async def activate_partner(partner_id: str, user: User = Depends(current_user)):
    res = await admin_partner_repository.approve(partner_id, user.id)
    await audit_repository.log(await _actor(user), "partner.activate", partner_id)
    return res


@router.post("/partners/{partner_id}/reject")
async def reject_partner(partner_id: str, payload: dict | None = None, user: User = Depends(current_user)):
    reason = (payload or {}).get("reason") or "Application rejected by admin"
    res = await admin_partner_repository.update_kyc(partner_id, "rejected", reason, user.id)
    await audit_repository.log(await _actor(user), "partner.reject", partner_id, {"reason": reason})
    return res


@router.post("/partners/{partner_id}/kyc")
async def update_partner_kyc(partner_id: str, payload: UpdatePartnerKycPayload, user: User = Depends(current_user)):
    res = await admin_partner_repository.update_kyc(partner_id, payload.status, payload.reason, user.id)
    try:
        from app.core.redis_cache import hybrid_cache
        await hybrid_cache.delete("finance:payouts:overview")
    except Exception:
        pass
    await audit_repository.log(await _actor(user), "partner.update_kyc", partner_id, {"status": payload.status})
    return res


@router.post("/partners/{partner_id}/commission")
async def update_partner_commission(partner_id: str, payload: UpdatePartnerCommissionPayload, user: User = Depends(current_user)):
    res = await admin_partner_repository.update_commission(partner_id, payload.commissionRate, payload.serviceRates, user.id)
    try:
        from app.core.redis_cache import hybrid_cache
        await hybrid_cache.delete("finance:payouts:overview")
    except Exception:
        pass
    await audit_repository.log(await _actor(user), "partner.update_commission", partner_id, {"rate": payload.commissionRate})
    return res


@router.post("/partners/{partner_id}/wallet/adjust")
async def adjust_partner_wallet(partner_id: str, payload: AdjustPartnerWalletPayload, user: User = Depends(current_user)):
    try:
        res = await admin_partner_repository.adjust_wallet(partner_id, payload.amount, payload.type or "credit", payload.reason, user.id)
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))
    await audit_repository.log(await _actor(user), "partner.adjust_wallet", partner_id, {"amount": payload.amount, "reason": payload.reason})
    return res


@router.post("/partners/{partner_id}/notes")
async def add_partner_note(partner_id: str, payload: AddPartnerNotePayload, user: User = Depends(current_user)):
    actor = await _actor(user)
    res = await admin_partner_repository.add_note(partner_id, payload.note, actor)
    await audit_repository.log(actor, "partner.add_note", partner_id)
    return res


@router.post("/partners/{partner_id}/tags")
async def update_partner_tags(partner_id: str, payload: UpdatePartnerTagsPayload, user: User = Depends(current_user)):
    res = await admin_partner_repository.update_tags(partner_id, payload.tags)
    await audit_repository.log(await _actor(user), "partner.update_tags", partner_id, {"tags": payload.tags})
    return res


@router.post("/partners/{partner_id}/notify")
async def send_partner_notification(partner_id: str, payload: SendPartnerNotificationPayload, user: User = Depends(current_user)):
    await audit_repository.log(await _actor(user), "partner.send_notification", partner_id, {"title": payload.title})
    return {"ok": True, "sent": True, "partnerId": partner_id}



# -------------------------------------------------------------------- riders
@router.get("/riders/command")
async def get_riders_command(
    timeframe: str = Query("all"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    dateFrom: Optional[str] = Query(None),
    dateTo: Optional[str] = Query(None),
    city: str = Query("all"),
    pincode: str = Query("all"),
    fleet: str = Query("all"),
    employer_partner_id: str = Query("all"),
    employerPartnerId: str = Query("all"),
    vehicle: str = Query("all"),
    live_state: str = Query("all"),
    liveState: str = Query("all"),
    status_filter: str = Query("all", alias="status"),
    kyc_status: str = Query("all", alias="kycStatus"),
    q: str = Query(""),
    user: User = Depends(current_user),
):
    from app.services.riders_analytics_service import build_riders_command_dataset

    return await build_riders_command_dataset(
        timeframe=timeframe,
        date_from=date_from or dateFrom,
        date_to=date_to or dateTo,
        city=city,
        pincode=pincode,
        fleet=fleet,
        employer_partner_id=employer_partner_id if employer_partner_id != "all" else employerPartnerId,
        vehicle=vehicle,
        live_state=live_state if live_state != "all" else liveState,
        status_filter=status_filter,
        kyc_status=kyc_status,
        q=q,
    )


@router.get("/riders/kpi/{kpi_key}")
async def get_riders_kpi(
    kpi_key: str,
    timeframe: str = Query("all"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    dateFrom: Optional[str] = Query(None),
    dateTo: Optional[str] = Query(None),
    city: str = Query("all"),
    pincode: str = Query("all"),
    fleet: str = Query("all"),
    employer_partner_id: str = Query("all"),
    employerPartnerId: str = Query("all"),
    vehicle: str = Query("all"),
    live_state: str = Query("all"),
    liveState: str = Query("all"),
    status_filter: str = Query("all", alias="status"),
    kyc_status: str = Query("all", alias="kycStatus"),
    search: str = Query(""),
    limit: int = Query(300, ge=1, le=500),
    user: User = Depends(current_user),
):
    from app.services.riders_analytics_service import get_riders_kpi_drilldown

    return await get_riders_kpi_drilldown(
        kpi_key,
        timeframe=timeframe,
        date_from=date_from or dateFrom,
        date_to=date_to or dateTo,
        city=city,
        pincode=pincode,
        fleet=fleet,
        employer_partner_id=employer_partner_id if employer_partner_id != "all" else employerPartnerId,
        vehicle=vehicle,
        live_state=live_state if live_state != "all" else liveState,
        status_filter=status_filter,
        kyc_status=kyc_status,
        search=search,
        limit=limit,
    )


@router.get("/riders/requests-history")
async def get_rider_requests_history_route(
    status_filter: str = Query("all", alias="status"),
    fleet: str = Query("all"),
    rider_id: Optional[str] = Query(None, alias="riderId"),
    q: str = Query(""),
    user: User = Depends(current_user),
):
    from app.services.riders_analytics_service import get_rider_requests_history

    return await get_rider_requests_history(
        status_filter=status_filter,
        fleet_filter=fleet,
        rider_id=rider_id,
        q=q,
    )


@router.get("/riders/stats")
async def rider_stats(user: User = Depends(current_user)):
    return await admin_rider_repository.dashboard_stats()


@router.get("/riders")
async def list_riders(
    page: int = Query(default=1, ge=1),
    pageSize: int = Query(default=20, ge=1, le=100),
    q: Optional[str] = None,
    status_filter: Optional[str] = Query(default=None, alias="status"),
    city: Optional[str] = None,
    vehicle_type: Optional[str] = None,
    kyc_status: Optional[str] = None,
    live_state: Optional[str] = None,
    user: User = Depends(current_user),
):
    return await admin_rider_repository.list(
        page,
        pageSize,
        q=q,
        status=status_filter,
        city=city,
        vehicle_type=vehicle_type,
        kyc_status=kyc_status,
        live_state=live_state,
    )


@router.get("/riders/{rider_id}")
async def get_rider(rider_id: str, user: User = Depends(current_user)):
    rider = await admin_rider_repository.detail(rider_id)
    if rider is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rider not found")
    return rider


@router.get("/riders/{rider_id}/360")
async def get_rider_360(rider_id: str, user: User = Depends(current_user)):
    try:
        return await admin_rider_repository.get_rider_360(rider_id)
    except LookupError as err:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(err))


@router.post("/riders/{rider_id}/wallet/adjust")
async def adjust_rider_wallet(rider_id: str, payload: AdjustRiderWalletPayload, user: User = Depends(current_user)):
    signed_amt = float(payload.amount)
    if str(payload.type or "credit").lower() == "debit" and signed_amt > 0 and not payload.isCodSettlement:
        signed_amt = -signed_amt
    res = await admin_rider_repository.adjust_wallet(
        rider_id,
        signed_amt,
        payload.reason,
        admin_id=user.id,
        is_cod_settlement=bool(payload.isCodSettlement),
    )
    await audit_repository.log(await _actor(user), "rider.wallet_adjust", rider_id, {"amount": signed_amt, "reason": payload.reason, "isCodSettlement": bool(payload.isCodSettlement)})
    return res


@router.post("/riders/{rider_id}/notify")
async def send_rider_notification(rider_id: str, payload: SendRiderNotificationPayload, user: User = Depends(current_user)):
    await audit_repository.log(await _actor(user), "rider.send_notification", rider_id, {"title": payload.title})
    return {"ok": True, "sent": True, "riderId": rider_id}


@router.post("/riders/{rider_id}/logout-sessions")
async def logout_rider_sessions(rider_id: str, user: User = Depends(current_user)):
    from app.services.crm_sync_service import revoke_entity_sessions

    actor = await _actor(user)
    res = await revoke_entity_sessions("rider", rider_id, admin_id=user.id, admin_name=actor)
    return {"ok": True, "invalidated": True, "riderId": rider_id, **res}


@router.post("/riders/{rider_id}/notes")
async def add_rider_note(rider_id: str, payload: AddRiderNotePayload, user: User = Depends(current_user)):
    actor = await _actor(user)
    res = await admin_rider_repository.add_note(rider_id, payload.note, actor)
    await audit_repository.log(actor, "rider.add_note", rider_id)
    return res


@router.put("/riders/{rider_id}")
async def update_rider(rider_id: str, payload: AdminRiderUpdatePayload, user: User = Depends(current_user)):
    from app.db.client import database
    from app.services.crm_sync_service import sync_rider_profile

    actor = await _actor(user)
    patch = {k: v for k, v in payload.model_dump().items() if v is not None}
    await sync_rider_profile(rider_id, patch, admin_id=user.id, admin_name=actor)
    return (
        await database.find_one("rider_profiles", {"_id": rider_id})
        or await database.find_one("rider_profiles", {"riderId": rider_id})
    )


async def _rider_transition(
    rider_id: str,
    new_status: str,
    action: str,
    user: User,
    reason: str | None = None,
    rejected_docs: list | None = None,
):
    rider = await admin_rider_repository.set_status(
        rider_id,
        new_status,
        reason=reason,
        rejected_documents=rejected_docs,
    )
    if rider is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rider not found")
    await audit_repository.log(await _actor(user), f"rider.{action}", rider_id, {"reason": reason, "rejectedDocuments": rejected_docs})
    return rider


@router.post("/riders/{rider_id}/approve")
async def approve_rider(rider_id: str, user: User = Depends(current_user)):
    rid_clean = str(rider_id).strip()
    id_query = {"$or": [
        {"_id": rid_clean},
        {"id": rid_clean},
        {"riderId": rid_clean},
        {"rider_id": rid_clean},
        {"userId": rid_clean},
    ]}
    profile = (
        await database.find_one("rider_profiles", id_query)
        or await database.find_one("admin_riders", id_query)
        or await database.find_one("riders", id_query)
        or {}
    )
    # Admin approval ratifies the SLA agreement and immediately activates the rider
    now_iso = datetime.now(timezone.utc).isoformat()
    admin_name = getattr(user, "username", "Admin Operations")
    approval_updates = {
        "agreementStatus": "APPROVED",
        "agreementApproved": True,
        "isVerified": True,
        "isApproved": True,
        "isOnboarded": True,
        "status": "active",
        "kycStatus": "verified",
        "approvedAt": now_iso,
        "approvedBy": admin_name,
    }
    await database.update("rider_profiles", id_query, approval_updates)
    await database.update("admin_riders", id_query, approval_updates)
    await database.update("riders", id_query, approval_updates)

    # Also activate linked user in users table
    user_id = profile.get("userId") or profile.get("user_id") or rid_clean
    phone = profile.get("phone")
    user_changes = {"is_verified": True, "is_onboarded": True, "status": "active"}
    await database.update("users", {"_id": user_id}, user_changes)
    await database.update("users", {"linked_id": user_id}, user_changes)
    if phone:
        clean_phone = phone.replace("+91", "").replace(" ", "").replace("-", "").strip()
        await database.update("users", {"$or": [{"phone": phone}, {"phone": clean_phone}, {"phone": f"+91{clean_phone}"}], "role": "rider"}, user_changes)

    try:
        import asyncio
        rider_email = str(profile.get("email") or "").strip().lower()
        if rider_email and "@" in rider_email:
            from app.core.email_service import send_rider_welcome_email
            asyncio.create_task(
                send_rider_welcome_email(
                    rider_email=rider_email,
                    rider_name=str(profile.get("name") or profile.get("fullName") or "Captain"),
                )
            )
    except Exception:
        pass

    await database.insert_one("rider_approval_requests", {
        "_id": f"req-appr-{rid_clean}-{uuid.uuid4().hex[:6]}",
        "riderId": rid_clean,
        "riderName": str(profile.get("fullName") or profile.get("name") or "Captain"),
        "phone": str(profile.get("phone") or ""),
        "city": str(profile.get("city") or "Kasganj"),
        "riderType": str(profile.get("riderType") or "quickpress_fleet"),
        "employerPartnerId": str(profile.get("employerPartnerId") or ""),
        "requestType": "onboarding_kyc",
        "label": "Captain Onboarding & KYC Approved",
        "status": "approved",
        "reviewedBy": admin_name,
        "submittedAt": str(profile.get("createdAt") or now_iso),
        "reviewedAt": now_iso,
        "createdAt": now_iso,
    })

    return await _rider_transition(rid_clean, "active", "approve", user)


@router.post("/riders/{rider_id}/resend-agreement")
async def resend_rider_agreement_admin(rider_id: str, user: User = Depends(current_user)):
    rid_clean = str(rider_id).strip()
    id_query = {"$or": [
        {"_id": rid_clean},
        {"id": rid_clean},
        {"riderId": rid_clean},
        {"rider_id": rid_clean},
        {"userId": rid_clean},
    ]}
    profile = (
        await database.find_one("rider_profiles", id_query)
        or await database.find_one("admin_riders", id_query)
        or await database.find_one("riders", id_query)
    )
    if not profile:
        raise HTTPException(status_code=404, detail="Rider profile not found")
    raw_email = str(profile.get("email") or "").strip().lower()
    if not raw_email or "@" not in raw_email:
        raise HTTPException(status_code=400, detail="Rider profile does not have a valid email address.")
    
    agreement_token = profile.get("agreementToken") or f"ag_{uuid.uuid4().hex}"
    if not profile.get("agreementToken"):
        await database.update("rider_profiles", id_query, {"agreementToken": agreement_token})
        await database.update("admin_riders", id_query, {"agreementToken": agreement_token})
        await database.update("riders", id_query, {"agreementToken": agreement_token})
        
    signing_url = f"https://withquickpress.com/agreement/sign?token={agreement_token}"
    from app.core.email_service import send_rider_agreement_signing_invitation_email
    full_name = profile.get("fullName") or profile.get("name") or "Delivery Captain"
    city = profile.get("city") or profile.get("preferredCity") or "Operating Territory"
    kit_name = profile.get("kitName") or "Standard Captain Starter Kit"
    payment_mode = "Part Payment" if profile.get("kitPaymentType") == "part" else "Full Payment"
    
    await send_rider_agreement_signing_invitation_email(
        rider_email=raw_email,
        rider_name=full_name,
        rider_id=rider_id,
        city=city,
        signing_url=signing_url,
        kit_name=kit_name,
        payment_mode=payment_mode,
    )
    return {"ok": True, "message": f"Agreement signing invitation email resent to {raw_email}"}


@router.post("/riders/{rider_id}/suspend")
async def suspend_rider(rider_id: str, body: dict | None = None, user: User = Depends(current_user)):
    from app.db.client import database
    reason = (body or {}).get("reason") or "Policy / Compliance Violation"
    now_iso = datetime.now(timezone.utc).isoformat()
    await database.update("rider_profiles", {"_id": rider_id}, {"suspensionReason": reason, "suspendedAt": now_iso, "appealStatus": "none"})
    await database.update("rider_profiles", {"riderId": rider_id}, {"suspensionReason": reason, "suspendedAt": now_iso, "appealStatus": "none"})
    return await _rider_transition(rider_id, "suspended", "suspend", user, reason=reason)


@router.post("/riders/{rider_id}/activate")
async def activate_rider(rider_id: str, user: User = Depends(current_user)):
    from app.db.client import database
    now_iso = datetime.now(timezone.utc).isoformat()
    await database.update("rider_profiles", {"_id": rider_id}, {"suspensionReason": None, "suspendedAt": None, "appealStatus": "approved", "reactivatedAt": now_iso})
    await database.update("rider_profiles", {"riderId": rider_id}, {"suspensionReason": None, "suspendedAt": None, "appealStatus": "approved", "reactivatedAt": now_iso})
    return await _rider_transition(rider_id, "active", "activate", user)


@router.post("/riders/{rider_id}/reject")
async def reject_rider(rider_id: str, body: dict | None = None, user: User = Depends(current_user)):
    reason = (body or {}).get("reason") or "Documents verification failed"
    rejected_docs = (body or {}).get("rejectedDocuments") or []
    res = await _rider_transition(
        rider_id,
        "rejected",
        "reject",
        user,
        reason=reason,
        rejected_docs=rejected_docs,
    )
    now_str = datetime.now(timezone.utc).isoformat()
    await database.insert_one("rider_approval_requests", {
        "_id": f"req-rej-{rider_id}-{uuid.uuid4().hex[:6]}",
        "riderId": rider_id,
        "riderName": str((res or {}).get("name") or "Captain"),
        "phone": str((res or {}).get("phone") or ""),
        "city": str((res or {}).get("city") or "Kasganj"),
        "riderType": str((res or {}).get("riderType") or "quickpress_fleet"),
        "requestType": "kyc_decision",
        "label": "Captain KYC / Application Rejected",
        "status": "rejected",
        "rejectionReason": reason,
        "rejectedDocuments": rejected_docs,
        "reason": reason,
        "reviewedBy": await _actor(user),
        "submittedAt": now_str,
        "reviewedAt": now_str,
        "createdAt": now_str,
    })
    return res


@router.post("/riders/{rider_id}/block")
async def block_rider(rider_id: str, payload: BlockRiderPayload, user: User = Depends(current_user)):
    from app.services.crm_sync_service import revoke_entity_sessions

    actor = await _actor(user)
    now_str = datetime.now(timezone.utc).isoformat()
    reason = payload.reason or "Permanent compliance or safety block"
    await database.update("rider_profiles", {"$or": [{"_id": rider_id}, {"riderId": rider_id}]}, {"blockReason": reason, "blockedAt": now_str})
    res = await _rider_transition(rider_id, "blocked", "block", user, reason=reason)
    await revoke_entity_sessions("rider", rider_id, admin_id=user.id, admin_name=actor)
    await database.insert_one("rider_approval_requests", {
        "_id": f"req-blk-{rider_id}-{uuid.uuid4().hex[:6]}",
        "riderId": rider_id,
        "riderName": str((res or {}).get("name") or "Captain"),
        "riderType": str((res or {}).get("riderType") or "quickpress_fleet"),
        "requestType": "fleet_block",
        "label": "Rider Permanently Blocked",
        "status": "rejected",
        "rejectionReason": reason,
        "reason": reason,
        "reviewedBy": actor,
        "submittedAt": now_str,
        "reviewedAt": now_str,
        "createdAt": now_str,
    })
    return res


@router.post("/riders/{rider_id}/unblock")
async def unblock_rider(rider_id: str, user: User = Depends(current_user)):
    actor = await _actor(user)
    now_str = datetime.now(timezone.utc).isoformat()
    await database.update(
        "rider_profiles",
        {"$or": [{"_id": rider_id}, {"riderId": rider_id}]},
        {"blockReason": None, "suspensionReason": None, "blockedAt": None, "suspendedAt": None, "unblockedAt": now_str},
    )
    res = await _rider_transition(rider_id, "active", "unblock", user)
    await database.insert_one("rider_approval_requests", {
        "_id": f"req-unblk-{rider_id}-{uuid.uuid4().hex[:6]}",
        "riderId": rider_id,
        "riderName": str((res or {}).get("name") or "Captain"),
        "riderType": str((res or {}).get("riderType") or "quickpress_fleet"),
        "requestType": "fleet_unblock",
        "label": "Rider Unblocked & Restored",
        "status": "approved",
        "reviewedBy": actor,
        "submittedAt": now_str,
        "reviewedAt": now_str,
        "createdAt": now_str,
    })
    return res


@router.post("/riders/{rider_id}/change-request/approve")
async def admin_approve_rider_change_request(rider_id: str, user: User = Depends(current_user)):
    actor = await _actor(user)
    now_str = datetime.now(timezone.utc).isoformat()
    id_query = {"$or": [{"_id": rider_id}, {"id": rider_id}, {"riderId": rider_id}]}
    profile = await database.find_one("rider_profiles", id_query)
    if not profile:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rider profile not found")

    canon_id = str(profile.get("_id") or rider_id)
    pcr = profile.get("pendingChangeRequest")
    bcr = profile.get("pendingBankChangeRequest")
    applied: Dict[str, Any] = {}
    prev_vals: Dict[str, Any] = {}

    if isinstance(pcr, dict) and pcr.get("requestedValues"):
        for k, v in pcr["requestedValues"].items():
            prev_vals[k] = profile.get(k)
            applied[k] = v
        await database.update("rider_profiles", {"_id": canon_id}, {**applied, "pendingChangeRequest": None, "updatedAt": now_str})
        await database.update("admin_riders", {"_id": canon_id}, applied)
        if pcr.get("id"):
            await database.update_one("rider_approval_requests", {"_id": str(pcr["id"])}, {"$set": {"status": "approved", "reviewedAt": now_str, "reviewedBy": actor}}, upsert=False)

    if isinstance(bcr, dict) and bcr.get("requestedValues"):
        from app.core.field_crypto import decrypt_kyc_value, encrypt_kyc_fields

        bank_vals = dict(bcr["requestedValues"])
        for k, v in bank_vals.items():
            prev_vals[k] = profile.get(k)
            applied[k] = decrypt_kyc_value(v) if k == "accountNumber" else v
        enc_bank_vals = {**bank_vals, **encrypt_kyc_fields(bank_vals)}
        await database.update("rider_bank_accounts", {"_id": canon_id}, {**enc_bank_vals, "updatedAt": now_str}, upsert=True)
        await database.update("rider_profiles", {"_id": canon_id}, {**enc_bank_vals, "pendingBankChangeRequest": None, "updatedAt": now_str})
        if bcr.get("id"):
            await database.update_one("rider_approval_requests", {"_id": str(bcr["id"])}, {"$set": {"status": "approved", "reviewedAt": now_str, "reviewedBy": actor}}, upsert=False)

    await audit_repository.log(actor, "rider.change_request_approve", canon_id, {"requestedChanges": applied, "previousValues": prev_vals})
    return {"ok": True, "riderId": canon_id, "applied": applied}


@router.post("/riders/{rider_id}/change-request/reject")
async def admin_reject_rider_change_request(rider_id: str, payload: RiderChangeRequestDecisionPayload, user: User = Depends(current_user)):
    actor = await _actor(user)
    now_str = datetime.now(timezone.utc).isoformat()
    reason = payload.reason or "Change request rejected by Admin"
    id_query = {"$or": [{"_id": rider_id}, {"id": rider_id}, {"riderId": rider_id}]}
    profile = await database.find_one("rider_profiles", id_query)
    if not profile:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rider profile not found")

    canon_id = str(profile.get("_id") or rider_id)
    for cr_key in ("pendingChangeRequest", "pendingBankChangeRequest"):
        cr = profile.get(cr_key)
        if isinstance(cr, dict) and cr.get("id"):
            await database.update_one("rider_approval_requests", {"_id": str(cr["id"])}, {"$set": {"status": "rejected", "rejectionReason": reason, "reviewedAt": now_str, "reviewedBy": actor}}, upsert=False)

    await database.update("rider_profiles", {"_id": canon_id}, {
        "pendingChangeRequest": None,
        "pendingBankChangeRequest": None,
        "changeRequestRejectionReason": reason,
        "updatedAt": now_str,
    })
    await audit_repository.log(actor, "rider.change_request_reject", canon_id, {"reason": reason})
    return {"ok": True, "riderId": canon_id, "reason": reason}


@router.delete("/riders/{rider_id}")
async def delete_rider(rider_id: str, user: User = Depends(current_user)):
    """Permanently delete a rider and associated records."""
    profile = await database.find_one("rider_profiles", {"$or": [{"_id": rider_id}, {"riderId": rider_id}]})
    phone = (profile or {}).get("phone")
    user_id = (profile or {}).get("userId")

    await database.delete_many("rider_profiles", {"$or": [{"_id": rider_id}, {"riderId": rider_id}]})
    await database.delete_many("admin_riders", {"$or": [{"_id": rider_id}, {"riderId": rider_id}]})
    await database.delete_many("riders", {"$or": [{"_id": rider_id}, {"rider_id": rider_id}]})
    await database.delete_many("rider_wallets", {"$or": [{"_id": rider_id}, {"riderId": rider_id}]})
    await database.delete_many("rider_shifts", {"$or": [{"_id": rider_id}, {"riderId": rider_id}]})
    await database.delete_many("rider_payouts", {"$or": [{"_id": rider_id}, {"riderId": rider_id}]})

    if user_id:
        await database.delete_many("users", {"_id": user_id, "role": "rider"})
    if phone:
        clean_phone = phone.replace("+91", "").replace(" ", "").replace("-", "").strip()
        await database.delete_many("users", {"$or": [{"phone": phone}, {"phone": clean_phone}, {"phone": f"+91{clean_phone}"}], "role": "rider"})

    await audit_repository.log(await _actor(user), "rider.delete", rider_id)
    return {"ok": True, "deleted": rider_id}


# ----------------------------------------------------------------- analytics
@router.get("/analytics")
async def analytics(
    range: str = Query(default="all"),
    city: Optional[str] = Query(default=None),
    user: User = Depends(current_user),
):
    """GET /api/admin/analytics — Live nationwide GMV, dynamic growth velocity, category economics, and city metrics."""
    return await analytics_repository.summary(time_range=range, city=city)


@router.get("/analytics/export")
async def export_analytics_report(
    type: str = Query(default="financial_pl"),
    city: Optional[str] = Query(default=None),
    user: User = Depends(current_user),
):
    """GET /api/admin/analytics/export — Downloadable dynamic CSV report from real MongoDB database."""
    csv_data, filename = await analytics_repository.export_report_csv(report_type=type, city=city)
    return Response(
        content=csv_data,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# --------------------------------------------------------------------- cities
@router.get("/cities/command")
async def get_cities_command(
    timeframe: str = Query("all"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    state: str = Query("all"),
    tier: str = Query("all"),
    status_filter: str = Query("all", alias="status"),
    q: str = Query(""),
    user: User = Depends(current_user),
):
    from app.services.cities_analytics_service import build_cities_command_dataset

    return await build_cities_command_dataset(
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        state=state,
        tier=tier,
        status_filter=status_filter,
        q=q,
    )


@router.get("/cities/kpi/{kpi_key}")
async def get_cities_kpi_detail(
    kpi_key: str,
    timeframe: str = Query("all"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    state: str = Query("all"),
    tier: str = Query("all"),
    status_filter: str = Query("all", alias="status"),
    search: str = Query(""),
    limit: int = Query(300, ge=1, le=500),
    user: User = Depends(current_user),
):
    from app.services.cities_analytics_service import get_cities_kpi_drilldown

    return await get_cities_kpi_drilldown(
        kpi_key,
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        state=state,
        tier=tier,
        status_filter=status_filter,
        search=search,
        limit=limit,
    )


@router.get("/cities/lookup-pincode/{pincode}")
async def lookup_pincode_route(pincode: str, user: User = Depends(current_user)):
    from app.services.cities_analytics_service import lookup_pincode_hierarchy

    return await lookup_pincode_hierarchy(pincode)


@router.get("/cities/stats")
async def city_stats(user: User = Depends(current_user)):
    return await city_repository.dashboard_stats()


@router.get("/cities/intelligence")
async def city_intelligence(user: User = Depends(current_user)):
    return await city_repository.get_intelligence()


@router.get("/cities")
async def list_cities(user: User = Depends(current_user)):
    return await city_repository.list()


@router.get("/cities/{city_id}/360")
async def get_city_360(
    city_id: str,
    timeframe: str = Query("all"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    user: User = Depends(current_user),
):
    from app.services.cities_analytics_service import get_city_deep_dashboard

    try:
        return await get_city_deep_dashboard(
            city_id,
            timeframe=timeframe,
            date_from=date_from,
            date_to=date_to,
        )
    except LookupError as err:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(err))


@router.patch("/cities/{city_id}/radius")
async def update_city_radius(city_id: str, payload: dict, user: User = Depends(current_user)):
    city = await city_repository.update_radius(city_id, payload)
    if city is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="City not found")
    await audit_repository.log(await _actor(user), "city.update_radius", city_id, payload)
    return city


@router.post("/cities/{city_id}/zones")
async def add_city_zone(city_id: str, payload: dict, user: User = Depends(current_user)):
    city = await city_repository.add_zone(city_id, payload)
    if city is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="City not found")
    await audit_repository.log(await _actor(user), "city.add_zone", city_id, payload)
    return city


@router.put("/cities/{city_id}/zones/{zone_id}")
async def update_city_zone(city_id: str, zone_id: str, payload: dict, user: User = Depends(current_user)):
    city = await city_repository.update_zone(city_id, zone_id, payload)
    if city is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="City or Zone not found")
    await audit_repository.log(await _actor(user), "city.update_zone", f"{city_id}:{zone_id}", payload)
    return city


@router.delete("/cities/{city_id}/zones/{zone_id}")
async def delete_city_zone(city_id: str, zone_id: str, user: User = Depends(current_user)):
    city = await city_repository.delete_zone(city_id, zone_id)
    if city is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="City not found")
    await audit_repository.log(await _actor(user), "city.delete_zone", f"{city_id}:{zone_id}")
    return city


@router.post("/partners/{partner_id}/assign-zone")
async def assign_partner_territory(partner_id: str, payload: dict, user: User = Depends(current_user)):
    partner = await city_repository.assign_partner_territory(
        partner_id=partner_id,
        state=payload.get("state"),
        city=payload.get("city"),
        sector=payload.get("sector"),
        zone_id=payload.get("zoneId"),
        lat=payload.get("latitude") or payload.get("lat"),
        lng=payload.get("longitude") or payload.get("lng"),
        service_radius_km=payload.get("serviceRadiusKm") or payload.get("radiusKm"),
    )
    if partner is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Partner not found")
    await audit_repository.log(await _actor(user), "partner.assign_territory", partner_id, payload)
    return partner


@router.get("/cities/{city_id}/pincodes")
@router.get("/cities/{city_id}/pincodes-intelligence")
async def city_pincodes_intelligence(city_id: str, user: User = Depends(current_user)):
    return await city_repository.get_city_pincodes_intelligence(city_id)



@router.post("/cities/{city_id}/pincodes")
async def add_city_pincode(city_id: str, payload: dict, user: User = Depends(current_user)):
    pin = str(payload.get("pincode") or "").strip()
    if len(pin) != 6 or not pin.isdigit():
        raise HTTPException(status_code=400, detail="Valid 6-digit pincode is required.")
    reassign = bool(payload.get("reassignFromCity"))
    if not reassign:
        conflicts = await city_repository.check_pincode_conflicts([pin], exclude_city_id=city_id)
        if conflicts:
            c0 = conflicts[0]
            raise HTTPException(
                status_code=409,
                detail=f"Pincode {pin} is already mapped to {c0['city']} ({c0['state']}). Confirm reassignment to move it.",
            )
    city = await city_repository.add_batch_pincodes(city_id, [payload], reassign_conflicts=reassign)
    if city is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="City not found")
    await audit_repository.log(await _actor(user), "city.add_pincode", city_id, payload)
    return city


@router.post("/cities/{city_id}/pincodes/batch")
async def add_batch_city_pincodes(city_id: str, payload: dict, user: User = Depends(current_user)):
    raw_items = payload.get("items") or payload.get("pincodes") or []
    items: List[Dict[str, Any]] = []
    for it in raw_items:
        if isinstance(it, dict):
            pin = str(it.get("pincode") or "").strip()
            if len(pin) == 6 and pin.isdigit():
                items.append(it)
        else:
            pin = str(it or "").strip()
            if len(pin) == 6 and pin.isdigit():
                items.append({
                    "pincode": pin,
                    "areaName": payload.get("areaName") or "",
                    "baseFee": float(payload.get("baseFee") or 20.0),
                    "surgeMultiplier": float(payload.get("surgeMultiplier") or 1.0),
                    "status": payload.get("status") or "Active",
                })
    if not items:
        raise HTTPException(status_code=400, detail="Provide at least one valid 6-digit pincode.")
    reassign = bool(payload.get("reassignFromCity"))
    if not reassign:
        conflicts = await city_repository.check_pincode_conflicts([i["pincode"] for i in items], exclude_city_id=city_id)
        if conflicts:
            summary = ", ".join(f"{c['pincode']} ({c['city']}/{c['state']})" for c in conflicts[:4])
            raise HTTPException(
                status_code=409,
                detail=f"Pincode conflict detected: {summary}. Enable reassignFromCity to move.",
            )
    city = await city_repository.add_batch_pincodes(city_id, items, reassign_conflicts=reassign)
    if city is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="City not found")
    await audit_repository.log(await _actor(user), "city.add_batch_pincodes", city_id, {"count": len(items)})
    return city


@router.put("/cities/{city_id}/pincodes/{pincode}")
async def update_city_pincode(city_id: str, pincode: str, payload: dict, user: User = Depends(current_user)):
    city = await city_repository.update_pincode(city_id, pincode, payload)
    if city is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="City not found")
    await audit_repository.log(await _actor(user), "city.update_pincode", f"{city_id}:{pincode}", payload)
    return city


@router.get("/dispatch/config")
async def get_dispatch_config(user: User = Depends(current_user)):
    from app.services.zomato_dispatch_engine import zomato_dispatch_engine
    return zomato_dispatch_engine.get_config()


@router.patch("/dispatch/config")
async def update_dispatch_config(payload: dict, user: User = Depends(current_user)):
    from app.services.zomato_dispatch_engine import zomato_dispatch_engine
    cfg = zomato_dispatch_engine.update_config(payload)
    await audit_repository.log(await _actor(user), "dispatch.update_config", "global", payload)
    return cfg


@router.get("/dispatch/live-waves")
async def get_live_dispatch_waves(user: User = Depends(current_user)):
    from app.services.zomato_dispatch_engine import zomato_dispatch_engine
    return zomato_dispatch_engine.get_live_waves()


@router.get("/fare-engine/config")
async def get_fare_engine_config(user: User = Depends(current_user)):
    from app.services.distance_rate_engine import distance_rate_engine
    return distance_rate_engine.get_config()


@router.put("/fare-engine/config")
async def update_fare_engine_config(payload: dict, user: User = Depends(current_user)):
    from app.services.distance_rate_engine import distance_rate_engine
    cfg = await distance_rate_engine.update_config(payload)
    await audit_repository.log(await _actor(user), "fare_engine.update_config", "global", payload)
    return cfg


@router.post("/fare-engine/simulate")
async def simulate_fare_calculation(payload: dict, user: User = Depends(current_user)):
    from app.services.distance_rate_engine import distance_rate_engine
    return distance_rate_engine.simulate_fare(payload)


@router.post("/fare-engine/reset-defaults")
async def reset_fare_engine_defaults(user: User = Depends(current_user)):
    from app.services.distance_rate_engine import distance_rate_engine
    cfg = await distance_rate_engine.reset_defaults()
    await audit_repository.log(await _actor(user), "fare_engine.reset_defaults", "global")
    return cfg



@router.delete("/cities/{city_id}/pincodes/{pincode}")
async def delete_city_pincode(city_id: str, pincode: str, user: User = Depends(current_user)):
    city = await city_repository.delete_pincode(city_id, pincode)
    if city is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="City not found")
    await audit_repository.log(await _actor(user), "city.delete_pincode", f"{city_id}:{pincode}")
    return city


@router.post("/partners/{partner_id}/assign-pincodes")
async def assign_partner_pincodes(partner_id: str, payload: dict, user: User = Depends(current_user)):
    pincodes = payload.get("servicePincodes") or payload.get("pincodes") or []
    if isinstance(pincodes, str):
        pincodes = [p.strip() for p in pincodes.split(",") if p.strip()]
    partner = await city_repository.assign_partner_pincodes(
        partner_id=partner_id,
        pincodes=pincodes,
        primary_pincode=payload.get("pincode") or payload.get("primaryPincode") or (pincodes[0] if pincodes else None),
        city=payload.get("city"),
        state=payload.get("state"),
    )
    if partner is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Partner not found")
    await audit_repository.log(await _actor(user), "partner.assign_pincodes", partner_id, payload)
    return partner


@router.post("/riders/{rider_id}/assign-pincodes")
async def assign_rider_pincodes(rider_id: str, payload: dict, user: User = Depends(current_user)):
    pincodes = payload.get("operatingPincodes") or payload.get("pincodes") or []
    if isinstance(pincodes, str):
        pincodes = [p.strip() for p in pincodes.split(",") if p.strip()]
    rider = await city_repository.assign_rider_pincodes(
        rider_id=rider_id,
        pincodes=pincodes,
        primary_pincode=payload.get("pincode") or payload.get("primaryPincode") or (pincodes[0] if pincodes else None),
        city=payload.get("city"),
        state=payload.get("state"),
    )
    if rider is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rider not found")
    await audit_repository.log(await _actor(user), "rider.assign_pincodes", rider_id, payload)
    return rider


@router.post("/cities", status_code=status.HTTP_201_CREATED)
async def create_city(payload: CityPayload, user: User = Depends(current_user)):
    data = payload.model_dump(exclude_unset=True)
    city_name = data.get("city") or data.get("name") or "New City"
    data["city"] = city_name
    data["name"] = city_name
    data.setdefault("state", payload.state or "Uttar Pradesh")
    data.setdefault("country", payload.country or "India")
    data.setdefault("tier", payload.tier or "Tier-2")
    data.setdefault("status", payload.status or "Live")
    data.setdefault("deliveryRadiusKm", payload.deliveryRadiusKm or 15.0)
    data.setdefault("baseDeliveryFee", payload.baseDeliveryFee or 20.0)
    data.setdefault("surgeMultiplier", payload.surgeMultiplier or 1.0)
    data.setdefault("pincodes", payload.pincodes or [])
    city = await city_repository.create(data)
    await audit_repository.log(await _actor(user), "city.create", city["_id"])
    return city


@router.put("/cities/{city_id}")
async def update_city(city_id: str, payload: CityPayload, user: User = Depends(current_user)):
    city = await city_repository.update(city_id, payload.model_dump(exclude_unset=True))
    if city is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="City not found")
    await audit_repository.log(await _actor(user), "city.update", city_id)
    return city


@router.patch("/cities/{city_id}/status")
async def toggle_city_status(city_id: str, payload: dict, user: User = Depends(current_user)):
    new_status = payload.get("status", "Live")
    city = await city_repository.update(city_id, {"status": new_status})
    if city is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="City not found")
    await audit_repository.log(await _actor(user), f"city.status_{new_status.lower()}", city_id)
    return city


@router.delete("/cities/{city_id}")
async def delete_city(city_id: str, user: User = Depends(current_user)):
    removed = await city_repository.delete(city_id)
    if not removed:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="City not found")
    await audit_repository.log(await _actor(user), "city.delete", city_id)
    return {"deleted": True, "cityId": city_id}


@router.get("/areas")
async def list_areas(city_id: Optional[str] = Query(default=None, alias="cityId"), user: User = Depends(current_user)):
    return await area_repository.list(city_id=city_id)


@router.post("/areas", status_code=status.HTTP_201_CREATED)
async def create_area(payload: dict, user: User = Depends(current_user)):
    area = await area_repository.create(payload)
    await audit_repository.log(await _actor(user), "area.create", area["_id"])
    return area


@router.put("/areas/{area_id}")
async def update_area(area_id: str, payload: dict, user: User = Depends(current_user)):
    area = await area_repository.update(area_id, payload)
    if area is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Area not found")
    await audit_repository.log(await _actor(user), "area.update", area_id)
    return area


@router.delete("/areas/{area_id}")
async def delete_area(area_id: str, user: User = Depends(current_user)):
    removed = await area_repository.delete(area_id)
    if not removed:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Area not found")
    await audit_repository.log(await _actor(user), "area.delete", area_id)
    return {"ok": True}


@router.get("/states")
async def list_states(user: User = Depends(current_user)):
    from app.services.cities_analytics_service import build_cities_command_dataset

    ds = await build_cities_command_dataset()
    return ds["states"]


@router.post("/states")
async def create_state(payload: Dict[str, Any], user: User = Depends(current_user)):
    state_name = str(payload.get("state") or payload.get("name") or "").strip()
    if not state_name:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="State name is required")
    saved_state = await state_repository.upsert({
        "state": state_name,
        "code": str(payload.get("code") or "").strip().upper(),
        "region": str(payload.get("region") or "India").strip(),
        "tier": payload.get("tier", "Tier-2"),
        "capital": str(payload.get("capital") or "").strip(),
        "status": payload.get("status", "Live"),
    })
    created_city = None
    first_city = str(payload.get("city") or payload.get("initialCity") or "").strip()
    if first_city:
        created_city = await city_repository.create({
            "city": first_city,
            "name": first_city,
            "state": state_name,
            "tier": payload.get("tier", "Tier-2"),
            "status": payload.get("status", "Live"),
            "deliveryRadiusKm": float(payload.get("deliveryRadiusKm") or 15.0),
            "baseDeliveryFee": float(payload.get("baseDeliveryFee") or 25.0),
            "pincodes": [str(p).strip() for p in (payload.get("pincodes") or []) if len(str(p).strip()) == 6],
        })
    await audit_repository.log(await _actor(user), "state.create", state_name)
    return {
        **saved_state,
        "citiesCount": 1 if created_city else 0,
        "liveCities": 1 if created_city else 0,
        "partners": 0,
        "riders": 0,
        "customers": 0,
        "orders": 0,
        "sales": 0,
        **({"city": created_city} if created_city else {}),
    }


@router.delete("/states/{state_id}")
async def delete_state_route(state_id: str, user: User = Depends(current_user)):
    try:
        removed = await state_repository.delete(state_id)
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))
    if not removed:
        raise HTTPException(status_code=404, detail="State not found")
    await audit_repository.log(await _actor(user), "state.delete", state_id)
    return {"deleted": True, "stateId": state_id}


# ------------------------------------------------------------------- services
@router.get("/services/command")
async def get_services_command(
    timeframe: str = Query("all"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    dateFrom: Optional[str] = Query(None),
    dateTo: Optional[str] = Query(None),
    city: str = Query("all"),
    pincode: str = Query("all"),
    category: str = Query("all"),
    partner_id: str = Query("all"),
    partnerId: str = Query("all"),
    source: str = Query("all"),
    status_filter: str = Query("all", alias="status"),
    q: str = Query(""),
    user: User = Depends(current_user),
):
    from app.services.services_analytics_service import build_services_command_dataset

    return await build_services_command_dataset(
        timeframe=timeframe,
        date_from=date_from or dateFrom,
        date_to=date_to or dateTo,
        city=city,
        pincode=pincode,
        category=category,
        partner_id=partner_id if partner_id != "all" else partnerId,
        source=source,
        status_filter=status_filter,
        q=q,
    )


@router.get("/services/kpi/{kpi_key}")
async def get_services_kpi(
    kpi_key: str,
    timeframe: str = Query("all"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    dateFrom: Optional[str] = Query(None),
    dateTo: Optional[str] = Query(None),
    city: str = Query("all"),
    pincode: str = Query("all"),
    category: str = Query("all"),
    partner_id: str = Query("all"),
    partnerId: str = Query("all"),
    source: str = Query("all"),
    status_filter: str = Query("all", alias="status"),
    search: str = Query(""),
    limit: int = Query(300, ge=1, le=500),
    user: User = Depends(current_user),
):
    from app.services.services_analytics_service import get_services_kpi_drilldown

    return await get_services_kpi_drilldown(
        kpi_key,
        timeframe=timeframe,
        date_from=date_from or dateFrom,
        date_to=date_to or dateTo,
        city=city,
        pincode=pincode,
        category=category,
        partner_id=partner_id if partner_id != "all" else partnerId,
        source=source,
        status_filter=status_filter,
        q=search,
        limit=limit,
    )


@router.post("/services/promote-recorded", status_code=status.HTTP_201_CREATED)
async def promote_recorded_service(
    payload: PromoteRecordedServicePayload,
    user: User = Depends(current_user),
):
    from app.services.services_analytics_service import promote_recorded_service_to_master

    try:
        res = await promote_recorded_service_to_master(
            name=payload.name,
            category=payload.category or "Garment Care",
            unit=payload.unit or "pc",
            price=float(payload.price or 0.0),
            turnaround_hours=int(payload.turnaroundHours or 24),
            sync_to_partners=bool(payload.syncToPartners),
        )
    except ValueError as err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(err))
    srv = res.get("service") or {}
    await audit_repository.log(await _actor(user), "service.promote_recorded", str(srv.get("_id") or srv.get("id") or payload.name))
    return res


@router.get("/services/stats")
async def service_stats(user: User = Depends(current_user)):
    from app.services.services_analytics_service import build_services_command_dataset

    cmd = await build_services_command_dataset()
    sm = cmd["summary"]
    svcs = cmd["services"]
    donut = cmd["charts"]["categoryDonut"]
    top_vol = max(svcs, key=lambda x: x["financials"]["totalOrders"], default=None)
    top_cat = donut[0] if donut else None
    area_wise = [
        {
            "city": a["city"],
            "totalOrders": a["ordersCount"],
            "completedOrders": a["deliveredOrders"],
            "grossRevenue": a["gmv"],
            "topService": a["topServiceName"],
            "topServiceOrders": a["ordersCount"],
            "topServiceRevenue": a["gmv"],
            "partnerCount": a["partnerCount"],
        }
        for a in cmd["leaderboards"]["topAreasPincodes"]
    ]
    return {
        "totalServices": sm["totalServices"],
        "activeServices": sm["activeServices"],
        "inactiveServices": sm["pausedServices"],
        "totalCategories": sm["totalCategories"],
        "totalServiceRevenue": sm["serviceGmv"],
        "totalOrdersDelivered": sm["totalOrders"],
        "topGrossingService": sm["bestServiceName"],
        "topGrossingRevenue": sm["bestServiceGmv"],
        "topOrderService": top_vol["name"] if top_vol else "—",
        "topOrderServiceOrders": top_vol["financials"]["totalOrders"] if top_vol else 0,
        "topCategory": top_cat["label"] if top_cat else "—",
        "topCategoryRevenue": top_cat["value"] if top_cat else 0.0,
        "averageAdoptionRate": sm["averageAdoptionRate"],
        "activeRidersDispatching": sm["topRiderCountTotal"],
        "activePartnerStores": sm["totalPartnerStores"],
        "areaWiseStats": area_wise,
    }


@router.get("/services/intelligence")
async def services_intelligence(user: User = Depends(current_user)):
    from app.services.services_analytics_service import build_services_command_dataset

    cmd = await build_services_command_dataset()
    return cmd["services"]


@router.get("/services")
async def list_services(user: User = Depends(current_user)):
    return await service_repository.list()


@router.get("/services/categories")
async def list_categories(user: User = Depends(current_user)):
    return await category_repository.list()


@router.get("/services/categories/intelligence")
async def categories_intelligence(user: User = Depends(current_user)):
    from app.services.services_analytics_service import get_categories_intelligence_dataset

    return await get_categories_intelligence_dataset()


@router.get("/services/{service_id}/360")
async def get_service_360(
    service_id: str,
    timeframe: str = Query("all"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    dateFrom: Optional[str] = Query(None),
    dateTo: Optional[str] = Query(None),
    city: str = Query("all"),
    user: User = Depends(current_user),
):
    from app.services.services_analytics_service import get_service_360_detail

    try:
        return await get_service_360_detail(
            service_id,
            timeframe=timeframe,
            date_from=date_from or dateFrom,
            date_to=date_to or dateTo,
            city=city,
        )
    except LookupError as err:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(err))


@router.get("/services/pricing")
async def services_pricing(user: User = Depends(current_user)):
    services = await service_repository.list()
    settings_doc = await admin_settings_repository.get()
    return [
        {
            "id": s["_id"],
            "item": s.get("name"),
            "service": s.get("name"),
            "city": settings_doc.get("defaultCity", ""),
            "price": s.get("price"),
            "commission": settings_doc.get("defaultCommission", ""),
        }
        for s in services
    ]


@router.post("/services", status_code=status.HTTP_201_CREATED)
async def create_service(payload: ServicePayload, user: User = Depends(current_user)):
    categories = await category_repository.list()
    cat_id = payload.categoryId
    cat_name = payload.category or "Wash & Fold"
    if cat_id:
        for c in categories:
            if str(c.get("_id")) == str(cat_id) or str(c.get("id")) == str(cat_id):
                cat_name = c.get("name", cat_name)
                break
    elif payload.category:
        for c in categories:
            if (c.get("name", "").strip().lower() == payload.category.strip().lower()) or (str(c.get("_id") or "").lower() == payload.category.strip().lower()):
                cat_id = str(c.get("_id") or c.get("id"))
                cat_name = c.get("name")
                break
        if not cat_id and categories:
            cat_id = str(categories[0].get("_id") or categories[0].get("id"))
    elif categories:
        cat_id = str(categories[0].get("_id") or categories[0].get("id"))
        cat_name = categories[0].get("name", "Wash & Fold")

    master_price = max(0.0, float(payload.price or 0))
    service = await service_repository.create(
        {
            "name": payload.name or "New Service",
            "categoryId": cat_id or "c1",
            "category": cat_name,
            "unit": payload.unit or "pc",
            "price": master_price,
            "partnerManaged": True if master_price <= 0 else bool(payload.partnerManaged),
            "expressPrice": payload.expressPrice,
            "turnaroundHours": payload.turnaroundHours or payload.sla or 24,
            "image": payload.image or "",
            "icon": payload.icon or "Layers",
            "description": payload.description or "",
            "status": payload.status or "Active",
            "popular": bool(payload.popular),
            "minQuantity": int(payload.minQuantity or 1),
            "expressAvailable": bool(payload.expressAvailable),
        }
    )
    if payload.syncToPartners and master_price > 0 and service.get("_id"):
        try:
            await admin_partner_service_repository.sync_master_to_partners(
                master_service_id=str(service["_id"]),
                override_price=False,
            )
        except Exception as exc:
            logging.getLogger("quickpress.admin").warning("Auto-sync to partners failed: %s", exc)

    await audit_repository.log(await _actor(user), "service.create", service["_id"])
    return service


@router.put("/services/{service_id}")
async def update_service(service_id: str, payload: ServicePayload, user: User = Depends(current_user)):
    update_data = payload.model_dump(exclude_unset=True)
    sync_flag = bool(update_data.pop("syncToPartners", False))
    service = await service_repository.update(service_id, update_data)
    if service is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Service not found")
    if sync_flag:
        try:
            await admin_partner_service_repository.sync_master_to_partners(
                master_service_id=str(service.get("_id") or service.get("id") or service_id),
                override_price=True,
            )
        except Exception as exc:
            logging.getLogger("quickpress.admin").warning("Post-update sync failed: %s", exc)
    await audit_repository.log(await _actor(user), "service.update", service_id)
    return service


@router.patch("/services/{service_id}/status")
async def toggle_master_service_status(service_id: str, payload: dict, user: User = Depends(current_user)):
    raw_status = str(payload.get("status") or ("Active" if payload.get("active", True) else "Inactive"))
    service = await service_repository.update(service_id, {"status": raw_status})
    if service is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Service not found")
    await audit_repository.log(await _actor(user), f"service.status.{raw_status.lower()}", service_id)
    return service


@router.post("/services/bulk-action")
async def bulk_service_action(payload: BulkServiceActionPayload, user: User = Depends(current_user)):
    res = await service_repository.bulk_action(
        service_ids=payload.serviceIds,
        action=payload.action,
        override_price=bool(payload.overridePrice),
    )
    await audit_repository.log(await _actor(user), f"service.bulk.{payload.action}", ",".join(payload.serviceIds[:5]))
    return res


@router.delete("/services/{service_id}")
async def delete_master_service(service_id: str, user: User = Depends(current_user)):
    res = await service_repository.delete_cascade(service_id)
    if not res.get("ok"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Service not found")
    await audit_repository.log(await _actor(user), "service.delete_cascade", service_id)
    return res


@router.post("/services/categories", status_code=status.HTTP_201_CREATED)
async def create_category(payload: CategoryPayload, user: User = Depends(current_user)):
    name = str(payload.name or "New Category").strip()
    category = await category_repository.create(
        {
            "name": name,
            "description": payload.description or "",
            "icon": payload.icon or "Layers",
            "status": payload.status or "Active",
            "sortOrder": payload.sortOrder,
            "image": payload.image or "",
        }
    )
    await audit_repository.log(await _actor(user), "category.create", category["_id"])
    return category


@router.put("/services/categories/{category_id}")
async def update_category(category_id: str, payload: CategoryPayload, user: User = Depends(current_user)):
    updated = await category_repository.update(category_id, payload.model_dump(exclude_unset=True))
    if updated is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Category not found")
    await audit_repository.log(await _actor(user), "category.update", category_id)
    return updated


@router.delete("/services/categories/{category_id}")
async def delete_category(category_id: str, user: User = Depends(current_user)):
    res = await category_repository.delete(category_id)
    if not res.get("ok"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Category not found")
    await audit_repository.log(await _actor(user), "category.delete", category_id)
    return res


@router.get("/partner-services")
async def list_partner_services(
    partner_id: Optional[str] = Query(default=None, alias="partnerId"),
    city: Optional[str] = Query(default=None),
    user: User = Depends(current_user),
):
    return await admin_partner_service_repository.list(partner_id=partner_id, city=city)


@router.patch("/partner-services/{service_id}/status")
async def toggle_partner_service_status(
    service_id: str,
    payload: dict,
    user: User = Depends(current_user),
):
    action = payload.get("action", payload.get("status", "activate")).lower()
    updated = await admin_partner_service_repository.toggle_status(service_id, action)
    if updated is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Partner service not found")
    await audit_repository.log(await _actor(user), f"partner_service.{action}", service_id)
    return updated


@router.put("/partner-services/{service_id}")
async def update_partner_service_rate(
    service_id: str,
    payload: dict,
    user: User = Depends(current_user),
):
    updated = await admin_partner_service_repository.update_rate(
        service_id=service_id,
        price=payload.get("price"),
        turnaround_hours=payload.get("turnaroundHours"),
        min_quantity=payload.get("minQuantity"),
        express_available=payload.get("expressAvailable"),
        enabled=payload.get("enabled"),
    )
    if updated is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Partner service not found")
    await audit_repository.log(await _actor(user), "partner_service.rate_update", service_id)
    return updated


@router.delete("/partner-services/{service_id}")
async def delete_partner_service_rate(service_id: str, user: User = Depends(current_user)):
    removed = await admin_partner_service_repository.remove_partner_service(service_id)
    if not removed:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Partner service not found")
    await audit_repository.log(await _actor(user), "partner_service.delete", service_id)
    return {"ok": True}


@router.post("/services/{service_id}/sync-to-partners")
async def sync_master_service_to_partners(
    service_id: str,
    payload: Optional[dict] = None,
    user: User = Depends(current_user),
):
    override_price = bool((payload or {}).get("overridePrice", False))
    try:
        result = await admin_partner_service_repository.sync_master_to_partners(
            master_service_id=service_id,
            override_price=override_price,
        )
        await audit_repository.log(await _actor(user), "service.sync_to_partners", service_id)
        return result
    except LookupError as err:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(err))


# -------------------------------------------------------------------- coupons
@router.get("/coupons/stats")
async def coupon_stats(user: User = Depends(current_user)):
    return await coupon_repository.stats()


@router.get("/coupons/referral-settings")
async def get_coupon_referral_settings(user: User = Depends(current_user)):
    return await coupon_repository.referral_settings()


@router.put("/coupons/referral-settings")
async def update_coupon_referral_settings(payload: dict, user: User = Depends(current_user)):
    return await coupon_repository.update_referral_settings(payload)


@router.get("/coupons/referral-list")
async def list_coupon_referrals(user: User = Depends(current_user)):
    return await coupon_repository.referrals_list()


@router.get("/coupons")
async def list_coupons(city: Optional[str] = Query(None), user: User = Depends(current_user)):
    return await coupon_repository.list(city=city)


@router.get("/coupons/all/redemptions")
async def get_all_coupon_redemptions(user: User = Depends(current_user)):
    return await coupon_repository.get_redemptions("all")


@router.get("/coupons/{coupon_id}/redemptions")
async def get_coupon_redemptions(coupon_id: str, user: User = Depends(current_user)):
    return await coupon_repository.get_redemptions(coupon_id)


@router.post("/coupons", status_code=status.HTTP_201_CREATED)
async def create_coupon(payload: CouponPayload, user: User = Depends(current_user)):
    data = payload.model_dump(exclude_unset=True)
    coupon = await coupon_repository.create(data)
    await audit_repository.log(await _actor(user), "coupon.create", coupon["_id"])
    await hybrid_cache.delete("catalog:offers")
    return coupon


@router.put("/coupons/{coupon_id}")
async def update_coupon(coupon_id: str, payload: CouponPayload, user: User = Depends(current_user)):
    coupon = await coupon_repository.update(coupon_id, payload.model_dump(exclude_unset=True))
    if coupon is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Coupon not found")
    await audit_repository.log(await _actor(user), "coupon.update", coupon_id)
    await hybrid_cache.delete("catalog:offers")
    return coupon


@router.patch("/coupons/{coupon_id}/status")
async def update_coupon_status(coupon_id: str, payload: dict, user: User = Depends(current_user)):
    status_val = payload.get("status", "Active")
    coupon = await coupon_repository.update(coupon_id, {"status": status_val})
    if coupon is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Coupon not found")
    await audit_repository.log(await _actor(user), "coupon.status", coupon_id, {"status": status_val})
    await hybrid_cache.delete("catalog:offers")
    return coupon


@router.delete("/coupons/{coupon_id}")
async def delete_coupon(coupon_id: str, user: User = Depends(current_user)):
    removed = await coupon_repository.delete(coupon_id)
    if not removed:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Coupon not found")
    await audit_repository.log(await _actor(user), "coupon.delete", coupon_id)
    await hybrid_cache.delete("catalog:offers")
    return {"ok": True}


# -------------------------------------------------------------------- banners
@router.get("/banners")
async def list_banners(user: User = Depends(current_user)):
    return await banner_repository.list()


@router.post("/banners", status_code=status.HTTP_201_CREATED)
async def create_banner(payload: dict, user: User = Depends(current_user)):
    banner = await banner_repository.create(payload)
    await audit_repository.log(await _actor(user), "banner.create", banner["_id"])
    await hybrid_cache.delete("catalog:banners")
    return banner


@router.put("/banners/{banner_id}")
async def update_banner(banner_id: str, payload: dict, user: User = Depends(current_user)):
    banner = await banner_repository.update(banner_id, payload)
    if banner is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Banner not found")
    await audit_repository.log(await _actor(user), "banner.update", banner_id)
    await hybrid_cache.delete("catalog:banners")
    return banner


@router.delete("/banners/{banner_id}")
async def delete_banner(banner_id: str, user: User = Depends(current_user)):
    removed = await banner_repository.delete(banner_id)
    if not removed:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Banner not found")
    await audit_repository.log(await _actor(user), "banner.delete", banner_id)
    await hybrid_cache.delete("catalog:banners")
    return {"ok": True}


# ---------------------------------------------------------------------- staff & RBAC
def _normalize_staff_perms(raw_perms: Optional[List[str]]) -> List[str]:
    out: List[str] = []
    seen = set()
    for p in (raw_perms or []):
        tok = str(p or "").strip()
        if not tok:
            continue
        if tok.lower().endswith(":view"):
            tok = tok[:-5] + ":read"
        low = tok.lower()
        if low not in seen:
            seen.add(low)
            out.append(tok)
    return out


async def _find_linked_admin_user_doc(existing_staff: dict) -> Optional[dict]:
    from app.db.client import database

    admin_role_values = [
        Role.super_admin.value,
        Role.admin.value,
        Role.operations.value,
        Role.support.value,
        Role.finance.value,
        Role.verification.value,
    ]
    for cand_id in (existing_staff.get("userId"), existing_staff.get("_id"), existing_staff.get("id")):
        if not cand_id:
            continue
        u = await database.find_one("users", {"_id": str(cand_id), "role": {"$in": admin_role_values}})
        if u:
            return u
    clean_email = str(existing_staff.get("email") or "").strip().lower()
    if clean_email:
        u = await database.find_one(
            "users",
            {
                "email": {"$regex": f"^{re.escape(clean_email)}$", "$options": "i"},
                "role": {"$in": admin_role_values},
            },
        )
        if u:
            return u
    return None


async def _emit_staff_access_event(target_ids: List[str], reason: str) -> None:
    try:
        from app.core.socket_manager import socket_manager
        for uid in set(str(x) for x in target_ids if x):
            await socket_manager.emit_to_room(
                f"user:{uid}",
                "staff.access_updated",
                {"reason": reason, "userId": uid},
            )
    except Exception:
        pass


def _normalize_staff_out(doc: Dict[str, Any]) -> Dict[str, Any]:
    from app.core.rbac_guard import normalize_area_fields

    out = dict(doc)
    out.pop("passwordHash", None)
    out.pop("password_hash", None)
    out["id"] = str(out.get("_id") or out.get("id") or "")
    perms = _normalize_staff_perms(list(out.get("permissions") or []))
    role_name = str(out.get("role") or "Operations Admin")
    is_super = "super" in role_name.lower() or "all" in [p.lower() for p in perms] or "*" in perms
    all_cities, allowed_cities, allowed_pins, scope_label = normalize_area_fields(
        all_cities=out.get("allCities"),
        allowed_cities=out.get("allowedCities"),
        allowed_pincodes=out.get("allowedPincodes"),
        scope=out.get("scope"),
    )
    out["permissions"] = perms
    out["isSuperAdmin"] = is_super
    out["allCities"] = True if is_super else all_cities
    out["allowedCities"] = [] if out["allCities"] else allowed_cities
    out["allowedPincodes"] = [] if out["allCities"] else allowed_pins
    out["scope"] = "All India Cities" if out["allCities"] else scope_label
    return out


async def _load_staff_facets_cities() -> List[str]:
    from app.db.client import database

    cities_set = set()
    for col, keys in (
        ("cities", ("city", "name")),
        ("partner_profiles", ("city",)),
        ("rider_profiles", ("city",)),
    ):
        try:
            docs = await database.find_many(col, {}, limit=500) or []
            for d in docs:
                for k in keys:
                    val = str(d.get(k) or "").strip()
                    if val and val.lower() not in ("all", "unassigned"):
                        cities_set.add(val)
        except Exception:
            pass
    return sorted(cities_set)


def _ensure_super_for_privilege(request_user: User, role_name: Optional[str], permissions: Optional[List[str]]) -> None:
    from app.core.rbac_guard import get_active_staff_context

    ctx = get_active_staff_context() or {}
    actor_is_super = request_user.role.value == "super_admin" or bool(ctx.get("isSuperAdmin"))
    if actor_is_super:
        return
    wants_super_role = bool(role_name and "super" in role_name.lower())
    wants_all_perm = any(str(p).strip().lower() in ("all", "*") for p in (permissions or []))
    if wants_super_role or wants_all_perm:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Super Admin can assign Super Admin role or unrestricted 'all' permissions.",
        )


@router.get("/staff/command")
async def staff_command(
    q: str = Query(""),
    role: str = Query("all"),
    status_filter: str = Query("all", alias="status"),
    city: str = Query("all"),
    user: User = Depends(current_user),
):
    from datetime import datetime, timezone, timedelta
    from app.db.client import database
    from app.core.rbac_guard import has_action_permission

    ist = timezone(timedelta(hours=5, minutes=30))
    today_ist = datetime.now(ist).strftime("%Y-%m-%d")

    raw_members = await database.find_many("admin_staff") or []

    all_members = [_normalize_staff_out(m) for m in raw_members]
    all_logs = await database.find_sorted("admin_audit_logs", {}, sort=[("createdAt", -1), ("at", -1)], limit=400) or []
    facet_cities = await _load_staff_facets_cities()
    for m in all_members:
        for c in m.get("allowedCities") or []:
            if c and c not in facet_cities:
                facet_cities.append(c)
    facet_cities = sorted(set(facet_cities))

    q_l = q.strip().lower()
    role_l = role.strip().lower()
    st_l = status_filter.strip().lower()
    city_l = city.strip().lower()

    filtered = []
    for m in all_members:
        if role_l not in ("", "all") and str(m.get("role") or "").lower() != role_l:
            continue
        if st_l not in ("", "all"):
            mst = str(m.get("status") or "").lower()
            if st_l == "pending" and "pend" not in mst:
                continue
            elif st_l != "pending" and mst != st_l:
                continue
        if city_l not in ("", "all"):
            if m.get("allCities"):
                pass
            elif not any(city_l == c.lower() for c in (m.get("allowedCities") or [])):
                continue
        if q_l:
            hay = " ".join([
                str(m.get("name") or ""),
                str(m.get("email") or ""),
                str(m.get("phone") or ""),
                str(m.get("role") or ""),
                str(m.get("scope") or ""),
                " ".join(m.get("allowedCities") or []),
            ]).lower()
            if q_l not in hay:
                continue
        filtered.append(m)

    payment_auth_cnt = sum(
        1
        for m in all_members
        if m.get("isSuperAdmin")
        or any(
            has_action_permission(m.get("permissions") or [], mod, "payment")
            for mod in ("finance", "finance-engine", "wallet", "orders", "customers", "partners", "riders", "support")
        )
    )
    city_restricted_cnt = sum(1 for m in all_members if not m.get("allCities", True))
    pending_cnt = sum(1 for m in all_members if "pend" in str(m.get("status") or "").lower())
    active_cnt = sum(1 for m in all_members if str(m.get("status") or "").lower() == "active")
    today_logs_cnt = sum(
        1 for lg in all_logs if str(lg.get("createdAt") or lg.get("at") or "")[:10] == today_ist
    )

    return {
        "ok": True,
        "todayIst": today_ist,
        "summary": {
            "totalStaff": len(all_members),
            "activeStaff": active_cnt,
            "cityRestrictedStaff": city_restricted_cnt,
            "paymentAuthorizedStaff": payment_auth_cnt,
            "pendingStaff": pending_cnt,
            "totalAuditLogs": len(all_logs),
            "todayAuditLogs": today_logs_cnt,
        },
        "members": filtered,
        "allMembersCount": len(all_members),
        "roles": sorted({str(m.get("role") or "Operations Admin") for m in all_members}),
        "facets": {"cities": facet_cities},
    }


@router.get("/staff/kpi/{kpi_key}")
async def staff_kpi_detail(
    kpi_key: str,
    q: str = Query(""),
    city: str = Query("all"),
    user: User = Depends(current_user),
):
    from app.core.rbac_guard import has_action_permission

    cmd = await staff_command(q=q, role="all", status_filter="all", city=city, user=user)
    members = cmd["members"]
    summary = cmd["summary"]

    meta_map = {
        "total_staff": {"title": "Total Admin & Operations Staff", "formula": "All enrolled accounts in admin_staff directory", "isMembers": True},
        "active_staff": {"title": "Active Staff Operators", "formula": "Staff accounts currently verified and Active", "isMembers": True},
        "city_restricted": {"title": "City & Area Restricted Staff", "formula": "Operators scoped to specific operating cities or pincodes", "isMembers": True},
        "payment_authorized": {"title": "Payment-Authorized Staff", "formula": "Staff holding Finance, Wallet, Settlement, Refund or Compensation payment rights", "isMembers": True},
        "pending_staff": {"title": "Pending Verification & Approval", "formula": "Newly registered or unapproved staff awaiting Super Admin activation", "isMembers": True},
        "audit_logs": {"title": "Immutable Security Audit Trail", "formula": "Append-only un-deletable operational and RBAC logs", "isMembers": False},
    }
    meta = meta_map.get(kpi_key) or meta_map["total_staff"]

    if kpi_key == "active_staff":
        rows = [m for m in members if str(m.get("status") or "").lower() == "active"]
        val = summary["activeStaff"]
    elif kpi_key == "city_restricted":
        rows = [m for m in members if not m.get("allCities", True)]
        val = summary["cityRestrictedStaff"]
    elif kpi_key == "payment_authorized":
        rows = [
            m
            for m in members
            if m.get("isSuperAdmin")
            or any(
                has_action_permission(m.get("permissions") or [], mod, "payment")
                for mod in ("finance", "finance-engine", "wallet", "orders", "customers", "partners", "riders", "support")
            )
        ]
        val = summary["paymentAuthorizedStaff"]
    elif kpi_key == "pending_staff":
        rows = [m for m in members if "pend" in str(m.get("status") or "").lower()]
        val = summary["pendingStaff"]
    elif kpi_key == "audit_logs":
        rows = await staff_logs(city=city, q=q, user=user)
        val = summary["totalAuditLogs"]
    else:
        rows = members
        val = summary["totalStaff"]

    return {
        "ok": True,
        "kpiKey": kpi_key,
        "meta": meta,
        "headlineValue": val,
        "isMembersList": meta["isMembers"],
        "rows": rows,
        "facets": cmd["facets"],
    }


@router.get("/staff")
async def list_staff(user: User = Depends(current_user)):
    from app.db.client import database
    members = await database.find_many("admin_staff") or []
    return [_normalize_staff_out(m) for m in members]


async def _send_staff_access_email(member_doc: dict) -> dict:
    try:
        from app.core.email_service import _render_base_email, dispatch_email

        email = str(member_doc.get("email") or "").strip().lower()
        name = str(member_doc.get("name") or "Team Member")
        role_label = str(member_doc.get("role") or "Operations Admin")
        scope_label = str(member_doc.get("scope") or "All India Cities")
        if not email or "@" not in email:
            return {"ok": False, "error": "Missing email"}
        console_url = os.getenv("ADMIN_CONSOLE_URL", "https://ops.withquickpress.com").strip().rstrip("/")
        html = _render_base_email(
            preheader_text=f"Your QuickPress Operations Console access ({role_label}) is ready via Cloudflare Zero Trust.",
            badge_label="QuickPress Staff Access",
            headline="Welcome to QuickPress Operations",
            subheadline=f"{role_label} · {scope_label}",
            content_html=f"""
              <p style="font-size:15px;color:#171717;margin-top:0;">Hello <strong>{name}</strong>,</p>
              <p style="font-size:14px;color:#475569;line-height:1.6;">
                Your staff access on the QuickPress Operations Console has been activated for <strong>{email}</strong>.
              </p>
              <div style="background:#fafafa;border:1px solid #e5e5e5;border-radius:10px;padding:16px;margin:18px 0;">
                <p style="margin:4px 0;font-size:13px;color:#171717;"><strong>Role:</strong> {role_label}</p>
                <p style="margin:4px 0;font-size:13px;color:#171717;"><strong>Territory Scope:</strong> {scope_label}</p>
                <p style="margin:4px 0;font-size:13px;color:#171717;"><strong>Sign-In Method:</strong> Open the console link below, enter <code>{email}</code> on the Cloudflare Zero Trust gate, and verify with your Cloudflare Email OTP. Your workspace opens automatically.</p>
              </div>
              <p style="margin-top:16px;">
                <a href="{console_url}" style="display:inline-block;background:#286cf0;color:#ffffff;text-decoration:none;font-weight:700;font-size:13px;padding:10px 18px;border-radius:8px;">Open Operations Console</a>
              </p>
            """,
        )
        return await dispatch_email(
            to=email,
            subject=f"QuickPress Staff Console Access Ready — {role_label}",
            html=html,
            text=f"Hello {name}, open {console_url} and sign in with {email} using Cloudflare Zero Trust Email OTP.",
            recipient_name=name,
            audience="admin",
            category="staff_invite",
            metadata={"role": role_label, "scope": scope_label},
        )
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


@router.post("/staff", status_code=status.HTTP_201_CREATED)
async def create_staff(payload: StaffPayload, user: User = Depends(current_user)):
    from app.core.admin_security import hash_password
    from app.core.rbac_guard import normalize_area_fields
    from app.db.client import database

    email = str(payload.email or "").strip().lower()
    name = str(payload.name or "New Staff Member").strip()

    if not email:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Email address is required.")

    email_regex = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
    if not re.match(email_regex, email):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please enter a valid email address.")

    _ensure_super_for_privilege(user, payload.role, payload.permissions)

    existing = await database.find_one(
        "admin_staff",
        {"$or": [{"email": email}, {"email": {"$regex": f"^{re.escape(email)}$", "$options": "i"}}]},
    )
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A staff administrator with email '{email}' already exists in the directory.",
        )

    staff_id = f"stf_{uuid.uuid4().hex[:10]}"
    raw_password = str(payload.password or "").strip()
    if payload.password and raw_password and len(raw_password) < 6:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Password must be at least 6 characters long.")
    pwd_hash = hash_password(raw_password) if len(raw_password) >= 6 else None
    now = now_iso()

    perms = _normalize_staff_perms(payload.permissions) or ["orders:read", "orders:edit", "partners:read", "riders:read", "support:read"]
    all_cities, allowed_cities, allowed_pins, scope_label = normalize_area_fields(
        all_cities=payload.allCities,
        allowed_cities=payload.allowedCities,
        allowed_pincodes=payload.allowedPincodes,
        scope=payload.scope,
    )

    # Link or create an admin-scoped User row without colliding with Customer/Partner/Rider users
    admin_role_values = [Role.super_admin.value, Role.admin.value, Role.operations.value, Role.support.value, Role.finance.value, Role.verification.value]
    is_super_new = "super" in str(payload.role or "").lower() or "all" in [p.lower() for p in perms] or "*" in perms
    assigned_user_role = Role.super_admin.value if is_super_new else Role.admin.value
    existing_admin_user = await database.find_one(
        "users",
        {"email": {"$regex": f"^{re.escape(email)}$", "$options": "i"}, "role": {"$in": admin_role_values}},
    )
    collision_any = await database.find_one("users", {"_id": staff_id})
    linked_user_id = (
        str(existing_admin_user.get("_id") or existing_admin_user.get("id"))
        if existing_admin_user
        else (f"usr_stf_{uuid.uuid4().hex[:8]}" if collision_any else staff_id)
    )

    member_doc: Dict[str, Any] = {
        "_id": staff_id,
        "id": staff_id,
        "userId": linked_user_id,
        "name": name,
        "email": email,
        "phone": payload.phone or "",
        "role": payload.role or "Operations Admin",
        "scope": "All India Cities" if is_super_new else scope_label,
        "allCities": True if is_super_new else all_cities,
        "allowedCities": [] if is_super_new else allowed_cities,
        "allowedPincodes": [] if is_super_new else allowed_pins,
        "permissions": perms,
        "lastActive": "Invited" if str(payload.status or "Active").lower() == "active" else "Just now",
        "status": payload.status or "Active",
        "isVerified": True,
        "createdAt": now,
        "updatedAt": now,
    }
    if pwd_hash:
        member_doc["passwordHash"] = pwd_hash
    await database.update_one("admin_staff", {"_id": staff_id}, {"$set": member_doc}, upsert=True)

    user_doc: Dict[str, Any] = {
        "_id": linked_user_id,
        "id": linked_user_id,
        "phone": member_doc["phone"],
        "email": email,
        "display_name": name,
        "role": assigned_user_role,
        "status": "active" if str(member_doc["status"]).lower() == "active" else "suspended",
        "is_verified": True,
        "is_onboarded": True,
        "updated_at": now,
    }
    if not existing_admin_user:
        user_doc["created_at"] = now
    if pwd_hash:
        user_doc["password_hash"] = pwd_hash
    await database.update_one("users", {"_id": linked_user_id}, {"$set": user_doc}, upsert=True)

    invite_result: Dict[str, Any] = {"ok": False, "skipped": True}
    if payload.sendInviteEmail is not False and str(member_doc["status"]).lower() == "active" and not os.getenv("PYTEST_CURRENT_TEST"):
        import asyncio
        try:
            invite_result = await asyncio.wait_for(_send_staff_access_email(member_doc), timeout=4.0)
        except Exception as inv_exc:
            invite_result = {"ok": False, "error": str(inv_exc)}

    await audit_repository.log(
        await _actor(user),
        "staff.create",
        staff_id,
        meta={
            "name": name,
            "email": email,
            "role": member_doc["role"],
            "scope": member_doc["scope"],
            "allCities": member_doc["allCities"],
            "allowedCities": member_doc["allowedCities"],
            "permissions": perms,
            "permissionType": "rbac",
        },
    )
    out = _normalize_staff_out(member_doc)
    out["inviteEmailSent"] = bool(invite_result.get("ok"))
    return out


@router.put("/staff/{staff_id}")
async def update_staff(staff_id: str, payload: StaffPayload, user: User = Depends(current_user)):
    from app.core.admin_security import hash_password
    from app.core.rbac_guard import get_active_staff_context, normalize_area_fields
    from app.db.client import database

    existing = await database.find_one("admin_staff", {"_id": staff_id}) or await database.find_one("admin_staff", {"id": staff_id})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Staff member not found")

    _ensure_super_for_privilege(user, payload.role, payload.permissions)
    ctx = get_active_staff_context() or {}
    actor_is_super = user.role.value == "super_admin" or bool(ctx.get("isSuperAdmin"))
    if "super" in str(existing.get("role") or "").lower() and not actor_is_super:
        raise HTTPException(status_code=403, detail="Only Super Admin can modify a Super Admin account.")

    target_id = existing.get("_id") or existing.get("id") or staff_id
    update_dict = payload.model_dump(exclude_unset=True)
    update_dict.pop("sendInviteEmail", None)
    if "password" in update_dict and update_dict["password"]:
        raw_pw = str(update_dict.pop("password")).strip()
        if len(raw_pw) < 6:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Password must be at least 6 characters long.")
        update_dict["passwordHash"] = hash_password(raw_pw)
    else:
        update_dict.pop("password", None)

    if "permissions" in update_dict:
        update_dict["permissions"] = _normalize_staff_perms(update_dict["permissions"])

    if any(k in update_dict for k in ("allCities", "allowedCities", "allowedPincodes", "scope")):
        all_c, ac_list, ap_list, sc_label = normalize_area_fields(
            all_cities=update_dict.get("allCities", existing.get("allCities")),
            allowed_cities=update_dict.get("allowedCities", existing.get("allowedCities")),
            allowed_pincodes=update_dict.get("allowedPincodes", existing.get("allowedPincodes")),
            scope=update_dict.get("scope"),
        )
        update_dict["allCities"] = all_c
        update_dict["allowedCities"] = ac_list
        update_dict["allowedPincodes"] = ap_list
        update_dict["scope"] = sc_label

    update_dict["updatedAt"] = now_iso()

    await database.update_one("admin_staff", {"_id": target_id}, {"$set": update_dict})
    updated = await database.find_one("admin_staff", {"_id": target_id})

    linked_u = await _find_linked_admin_user_doc(updated or existing)
    linked_uid = str((linked_u or {}).get("_id") or existing.get("userId") or target_id)
    sync_user: dict = {}
    if "name" in update_dict:
        sync_user["display_name"] = update_dict["name"]
    if "phone" in update_dict:
        sync_user["phone"] = update_dict["phone"]
    if "passwordHash" in update_dict:
        sync_user["password_hash"] = update_dict["passwordHash"]
    if "role" in update_dict or "permissions" in update_dict:
        cur_doc = updated or existing
        cur_perms = [str(p).strip().lower() for p in (cur_doc.get("permissions") or [])]
        is_sup = "super" in str(cur_doc.get("role") or "").lower() or "all" in cur_perms or "*" in cur_perms
        sync_user["role"] = Role.super_admin.value if is_sup else Role.admin.value
    if "status" in update_dict:
        sync_user["status"] = "active" if str(update_dict["status"]).lower() == "active" else "suspended"
    if sync_user and linked_u:
        sync_user["updated_at"] = now_iso()
        await database.update_one("users", {"_id": linked_uid}, {"$set": sync_user})
        if sync_user.get("status") == "suspended":
            try:
                from app.db.repositories import refresh_tokens
                await refresh_tokens.revoke_all_for_user(linked_uid)
            except Exception:
                pass

    await _emit_staff_access_event([linked_uid, str(target_id)], "profile_updated")

    audit_meta = {k: v for k, v in update_dict.items() if k != "passwordHash"}
    audit_meta["permissionType"] = "rbac"
    audit_meta["staffName"] = (updated or existing).get("name")
    await audit_repository.log(await _actor(user), "staff.update", staff_id, meta=audit_meta)
    return _normalize_staff_out(updated or existing)


@router.put("/staff/{staff_id}/permissions")
async def update_staff_permissions(staff_id: str, payload: StaffPermissionsPayload, user: User = Depends(current_user)):
    from app.core.rbac_guard import get_active_staff_context, normalize_area_fields
    from app.db.client import database

    existing = await database.find_one("admin_staff", {"_id": staff_id}) or await database.find_one("admin_staff", {"id": staff_id})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Staff member not found")

    clean_perms = _normalize_staff_perms(payload.permissions)
    _ensure_super_for_privilege(user, None, clean_perms)
    ctx = get_active_staff_context() or {}
    actor_is_super = user.role.value == "super_admin" or bool(ctx.get("isSuperAdmin"))
    if "super" in str(existing.get("role") or "").lower() and not actor_is_super:
        raise HTTPException(status_code=403, detail="Only Super Admin can edit Super Admin permissions.")

    all_c, ac_list, ap_list, sc_label = normalize_area_fields(
        all_cities=payload.allCities if payload.allCities is not None else existing.get("allCities"),
        allowed_cities=payload.allowedCities if payload.allowedCities is not None else existing.get("allowedCities"),
        allowed_pincodes=payload.allowedPincodes if payload.allowedPincodes is not None else existing.get("allowedPincodes"),
        scope=payload.scope,
    )

    target_id = existing.get("_id") or existing.get("id") or staff_id
    now = now_iso()
    await database.update_one(
        "admin_staff",
        {"_id": target_id},
        {
            "$set": {
                "permissions": clean_perms,
                "allCities": all_c,
                "allowedCities": ac_list,
                "allowedPincodes": ap_list,
                "scope": sc_label,
                "updatedAt": now,
            }
        },
    )
    linked_u = await _find_linked_admin_user_doc(existing)
    linked_uid = str((linked_u or {}).get("_id") or existing.get("userId") or target_id)
    if linked_u:
        is_sup = "super" in str(existing.get("role") or "").lower() or "all" in [p.lower() for p in clean_perms] or "*" in clean_perms
        await database.update_one(
            "users",
            {"_id": linked_uid},
            {"$set": {"role": Role.super_admin.value if is_sup else Role.admin.value, "updated_at": now}},
        )
    await _emit_staff_access_event([linked_uid, str(target_id)], "permissions_updated")
    await audit_repository.log(
        await _actor(user),
        "staff.update_permissions",
        staff_id,
        meta={
            "permissions": clean_perms,
            "allCities": all_c,
            "allowedCities": ac_list,
            "allowedPincodes": ap_list,
            "scope": sc_label,
            "staffName": existing.get("name"),
            "permissionType": "rbac",
        },
    )
    return {
        "ok": True,
        "permissions": clean_perms,
        "allCities": all_c,
        "allowedCities": ac_list,
        "allowedPincodes": ap_list,
        "scope": sc_label,
    }


@router.put("/staff/{staff_id}/status")
async def update_staff_status(staff_id: str, payload: StaffStatusPayload, user: User = Depends(current_user)):
    from app.core.rbac_guard import get_active_staff_context
    from app.db.client import database

    existing = await database.find_one("admin_staff", {"_id": staff_id}) or await database.find_one("admin_staff", {"id": staff_id})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Staff member not found")

    ctx = get_active_staff_context() or {}
    actor_is_super = user.role.value == "super_admin" or bool(ctx.get("isSuperAdmin"))
    if "super" in str(existing.get("role") or "").lower() and not actor_is_super:
        raise HTTPException(status_code=403, detail="Only Super Admin can change Super Admin status.")

    target_id = existing.get("_id") or existing.get("id") or staff_id
    now = now_iso()
    new_status = payload.status
    await database.update_one(
        "admin_staff",
        {"_id": target_id},
        {"$set": {"status": new_status, "updatedAt": now}},
    )
    linked_u = await _find_linked_admin_user_doc(existing)
    linked_uid = str((linked_u or {}).get("_id") or existing.get("userId") or target_id)
    user_status = "active" if new_status.lower() in ("active", "approved") else "suspended"
    if linked_u:
        await database.update_one("users", {"_id": linked_uid}, {"$set": {"status": user_status, "updated_at": now}})
    if user_status != "active":
        try:
            from app.db.repositories import refresh_tokens
            await refresh_tokens.revoke_all_for_user(linked_uid)
        except Exception:
            pass
    await _emit_staff_access_event([linked_uid, str(target_id)], f"status_{user_status}")

    await audit_repository.log(
        await _actor(user),
        "staff.status_change",
        staff_id,
        meta={"status": new_status, "reason": payload.reason, "staffName": existing.get("name"), "permissionType": "rbac"},
    )
    return {"ok": True, "status": new_status}


@router.delete("/staff/{staff_id}")
async def delete_staff(staff_id: str, user: User = Depends(current_user)):
    from app.core.rbac_guard import get_active_staff_context
    from app.db.client import database

    existing = await database.find_one("admin_staff", {"_id": staff_id}) or await database.find_one("admin_staff", {"id": staff_id})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Staff member not found")

    ctx = get_active_staff_context() or {}
    if existing.get("email") and str(existing.get("email")).lower() == str(user.email or "").lower():
        raise HTTPException(status_code=400, detail="You cannot remove your own currently signed-in account.")
    actor_is_super = user.role.value == "super_admin" or bool(ctx.get("isSuperAdmin"))
    if "super" in str(existing.get("role") or "").lower():
        if not actor_is_super:
            raise HTTPException(status_code=403, detail="Only Super Admin can remove a Super Admin account.")
        all_staff = await database.find_many("admin_staff", {}) or []
        other_active_supers = sum(
            1
            for s in all_staff
            if str(s.get("_id") or s.get("id")) != str(existing.get("_id") or existing.get("id"))
            and str(s.get("status") or "").strip().lower() == "active"
            and "super" in str(s.get("role") or "").lower()
        )
        if other_active_supers < 1:
            raise HTTPException(status_code=400, detail="Cannot remove the last active Super Admin account.")

    target_id = existing.get("_id") or existing.get("id") or staff_id
    linked_u = await _find_linked_admin_user_doc(existing)
    linked_uid = str((linked_u or {}).get("_id") or existing.get("userId") or target_id)
    await database.delete_many("admin_staff", {"_id": target_id})
    if linked_u:
        await database.update_one("users", {"_id": linked_uid}, {"$set": {"status": "blocked", "active_session_id": f"revoked_{uuid.uuid4().hex[:8]}"}})
    try:
        from app.db.repositories import refresh_tokens
        await refresh_tokens.revoke_all_for_user(linked_uid)
    except Exception:
        pass
    await _emit_staff_access_event([linked_uid, str(target_id)], "staff_deleted")
    await audit_repository.log(
        await _actor(user),
        "staff.delete",
        staff_id,
        meta={"staffName": existing.get("name"), "email": existing.get("email"), "permissionType": "rbac"},
    )
    return {"ok": True}


@router.post("/staff/{staff_id}/send-invite")
async def send_staff_invite_email(staff_id: str, user: User = Depends(current_user)):
    from app.db.client import database

    existing = await database.find_one("admin_staff", {"_id": staff_id}) or await database.find_one("admin_staff", {"id": staff_id})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Staff member not found")
    res = await _send_staff_access_email(existing)
    await audit_repository.log(
        await _actor(user),
        "staff.send_invite",
        staff_id,
        meta={"email": existing.get("email"), "staffName": existing.get("name"), "permissionType": "rbac"},
    )
    return {"ok": True, **res}


@router.get("/staff/roles")
async def staff_roles(user: User = Depends(current_user)):
    from app.db.client import database
    members = await database.find_many("admin_staff") or []
    role_defs = [
        {
            "id": "RO-1",
            "name": "Super Admin",
            "members": sum(1 for m in members if m.get("role") == "Super Admin"),
            "permissions": ["all", "*"],
        },
        {
            "id": "RO-2",
            "name": "Operations Admin",
            "members": sum(1 for m in members if m.get("role") == "Operations Admin"),
            "permissions": [
                "dashboard:read", "orders:read", "orders:edit", "crm:read", "cities:read", "cities:edit",
                "partners:read", "partners:edit", "riders:read", "riders:edit", "customers:read", "support:read", "support:edit",
            ],
        },
        {
            "id": "RO-3",
            "name": "Finance & Payments Lead",
            "members": sum(1 for m in members if "finance" in str(m.get("role") or "").lower()),
            "permissions": [
                "dashboard:read", "finance-engine:read", "finance-engine:edit", "finance-engine:payment",
                "wallet:read", "wallet:payment", "orders:read", "orders:payment", "customers:read", "customers:payment",
                "partners:read", "partners:payment", "riders:read", "riders:payment", "delivery-kits:read",
                "delivery-kits:payment", "referrals:read", "referrals:payment", "memberships:read",
                "memberships:payment", "analytics:read",
            ],
        },
        {
            "id": "RO-4",
            "name": "City Operations Lead",
            "members": sum(1 for m in members if "city" in str(m.get("role") or "").lower()),
            "permissions": [
                "dashboard:read", "orders:read", "orders:edit", "partners:read", "partners:edit",
                "riders:read", "riders:edit", "customers:read", "support:read", "support:edit", "leads:read", "leads:edit",
            ],
        },
        {
            "id": "RO-5",
            "name": "Support Lead",
            "members": sum(1 for m in members if "support" in str(m.get("role") or "").lower()),
            "permissions": [
                "dashboard:read", "orders:read", "customers:read", "partners:read", "riders:read",
                "support:read", "support:edit", "reviews:read", "notifications:read", "notifications:edit",
            ],
        },
        {
            "id": "RO-6",
            "name": "Read-Only Auditor",
            "members": sum(1 for m in members if "auditor" in str(m.get("role") or "").lower() or "viewer" in str(m.get("role") or "").lower()),
            "permissions": [
                "dashboard:read", "orders:read", "customers:read", "partners:read", "riders:read",
                "finance-engine:read", "wallet:read", "analytics:read", "staff:read",
            ],
        },
    ]
    return role_defs


@router.get("/staff/logs")
async def staff_logs(
    actor: Optional[str] = None,
    action: Optional[str] = None,
    city: Optional[str] = None,
    permission_type: Optional[str] = None,
    timeframe: str = Query("all"),
    q: Optional[str] = None,
    user: User = Depends(current_user),
):
    from datetime import datetime, timezone, timedelta
    from app.db.client import database

    ist = timezone(timedelta(hours=5, minutes=30))
    now_ist = datetime.now(ist).date()
    start_date: Optional[str] = None
    tf = (timeframe or "all").strip().lower()
    if tf == "today":
        start_date = now_ist.isoformat()
    elif tf == "7d":
        start_date = (now_ist - timedelta(days=6)).isoformat()
    elif tf == "30d":
        start_date = (now_ist - timedelta(days=29)).isoformat()

    logs = await database.find_sorted("admin_audit_logs", {}, sort=[("createdAt", -1), ("at", -1)], limit=800) or []
    act_l = (actor or "").strip().lower()
    actn_l = (action or "").strip().lower()
    city_l = (city or "").strip().lower()
    pt_l = (permission_type or "").strip().lower()
    q_l = (q or "").strip().lower()

    out = []
    for log in logs:
        ts_raw = str(log.get("at") or log.get("createdAt") or "")
        if start_date and ts_raw[:10] < start_date:
            continue
        l_actor = str(log.get("actor") or "Super Admin")
        l_actor_id = str(log.get("actorId") or "admin")
        l_actor_email = str(log.get("actorEmail") or "")
        l_action = str(log.get("action") or "system.action")
        l_target = str(log.get("target") or "—")
        meta = log.get("meta") if isinstance(log.get("meta"), dict) else {}
        l_city = str(log.get("city") or meta.get("city") or "").strip()
        l_ptype = str(log.get("permissionType") or meta.get("permissionType") or "edit").lower()
        l_scope = str(log.get("actorScope") or meta.get("actorScope") or "")
        l_role = str(log.get("actorRole") or meta.get("actorRole") or "")

        if act_l not in ("", "all") and act_l not in l_actor.lower() and act_l not in l_actor_id.lower() and act_l not in l_actor_email.lower():
            continue
        if actn_l not in ("", "all") and actn_l not in l_action.lower():
            continue
        if pt_l not in ("", "all") and pt_l != l_ptype:
            continue
        if city_l not in ("", "all") and city_l not in l_city.lower() and city_l not in l_scope.lower():
            continue
        if q_l:
            hay = f"{l_actor} {l_actor_email} {l_action} {l_target} {l_city} {l_ptype} {meta}".lower()
            if q_l not in hay:
                continue

        out.append({
            "id": str(log.get("_id") or log.get("id") or ""),
            "actor": l_actor,
            "actorId": l_actor_id,
            "actorEmail": l_actor_email,
            "actorRole": l_role,
            "actorScope": l_scope,
            "action": l_action,
            "permissionType": l_ptype,
            "module": str(log.get("module") or l_action.split(".")[0]),
            "target": l_target,
            "city": l_city,
            "meta": meta,
            "immutable": bool(log.get("immutable", True)),
            "entryHash": str(log.get("entryHash") or ""),
            "at": ts_raw or now_iso(),
        })
    return out[:400]


# -------------------------------------------------------------------- support
@router.get("/support/desk/{desk}")
async def get_support_desk_command(
    desk: str,
    timeframe: str = Query("all"),
    date_from: str = Query(""),
    date_to: str = Query(""),
    status_filter: str = Query("all", alias="status"),
    priority: str = Query("all"),
    category: str = Query("all"),
    city: str = Query("all"),
    tab: str = Query("all"),
    q: str = Query(""),
    user: User = Depends(current_user),
):
    from app.services.support_analytics_service import build_support_desk_dataset

    return await build_support_desk_dataset(
        desk,
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        status=status_filter,
        priority=priority,
        category=category,
        city=city,
        tab=tab,
        q=q,
    )


@router.get("/support/desk/{desk}/kpi/{kpi_key}")
async def get_support_desk_kpi(
    desk: str,
    kpi_key: str,
    timeframe: str = Query("all"),
    date_from: str = Query(""),
    date_to: str = Query(""),
    status_filter: str = Query("all", alias="status"),
    priority: str = Query("all"),
    category: str = Query("all"),
    city: str = Query("all"),
    q: str = Query(""),
    limit: int = Query(300, ge=10, le=1000),
    user: User = Depends(current_user),
):
    from app.services.support_analytics_service import get_support_desk_kpi_drilldown

    return await get_support_desk_kpi_drilldown(
        desk,
        kpi_key,
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        status=status_filter,
        priority=priority,
        category=category,
        city=city,
        q=q,
        limit=limit,
    )


@router.post("/support/upload")
async def upload_admin_support_photo(
    payload: Dict[str, Any] = Body(...),
    user: User = Depends(current_user),
):
    from app.core.cloudinary import upload_image

    image_data = str(payload.get("image") or "").strip()
    if not image_data:
        raise HTTPException(status_code=422, detail="No image provided")
    url = await upload_image(
        image_data,
        kind="support_ticket",
        public_id=f"adm-{user.id}-{uuid.uuid4().hex[:8]}",
    )
    return {"url": url, "field": "attachmentUrl"}


@router.post("/support/legal/from-fraud/{report_id}")
async def promote_fraud_report_to_legal_ticket(
    report_id: str,
    user: User = Depends(current_user),
):
    doc = await support_repository._ensure_legal_ticket_from_fraud(report_id)
    if doc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Fraud report not found")
    return await support_repository.get(str(doc.get("_id") or report_id))


@router.get("/support")
async def list_support(
    role: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    priority: Optional[str] = Query(default=None),
    category: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    user: User = Depends(current_user),
):
    """GET /api/admin/support — Omnichannel helpdesk ticket directory."""
    return await support_repository.list(role=role, status=status, priority=priority, category=category, q=q)


@router.get("/support/stats")
async def support_stats(user: User = Depends(current_user)):
    """GET /api/admin/support/stats — Real-time Helpdesk KPIs and SLA metrics."""
    return await support_repository.get_stats()


@router.post("/support")
async def create_support_ticket(payload: CreateSupportTicketPayload, user: User = Depends(current_user)):
    """POST /api/admin/support — Manually log a new ticket from phone / email / walk-in."""
    ticket = await support_repository.create(payload, user)
    await audit_repository.log(await _actor(user), "support.create_ticket", ticket["id"], payload.model_dump())
    return ticket


@router.get("/support/{ticket_id}")
async def get_support(ticket_id: str, user: User = Depends(current_user)):
    """GET /api/admin/support/{ticket_id} — Conversation thread, user 360, and linked order."""
    ticket = await support_repository.get(ticket_id)
    if ticket is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")
    return ticket


@router.post("/support/{ticket_id}/reply")
async def reply_support(ticket_id: str, payload: SupportReplyPayload, user: User = Depends(current_user)):
    """POST /api/admin/support/{ticket_id}/reply — Send official reply (with optional photos) or internal note."""
    try:
        result = await support_repository.reply(
            ticket_id,
            payload.body or "",
            is_internal=bool(payload.isInternal),
            admin_user=user,
            attachment_url=payload.attachmentUrl,
            photos=payload.photos,
            attachment_name=payload.attachmentName,
        )
    except ValueError as err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(err))
    if result is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")
    await audit_repository.log(
        await _actor(user),
        "support.reply",
        ticket_id,
        {"isInternal": payload.isInternal, "hasPhotos": bool(payload.photos or payload.attachmentUrl)},
    )
    return result


@router.post("/support/{ticket_id}/status")
async def update_support_status(ticket_id: str, payload: SupportStatusPayload, user: User = Depends(current_user)):
    """POST /api/admin/support/{ticket_id}/status — Update ticket lifecycle status with audit reason."""
    result = await support_repository.update_status(
        ticket_id=ticket_id,
        new_status=payload.status,
        admin_user=user,
        resolution_reason=payload.resolutionReason,
        resolution_notes=payload.resolutionNotes,
    )
    if result is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")
    await audit_repository.log(
        await _actor(user),
        "support.update_status",
        ticket_id,
        {
            "status": payload.status,
            "resolutionReason": payload.resolutionReason,
            "resolutionNotes": payload.resolutionNotes,
        },
    )
    return result


@router.post("/support/{ticket_id}/assign")
async def assign_support_ticket(ticket_id: str, payload: SupportAssignPayload, user: User = Depends(current_user)):
    """POST /api/admin/support/{ticket_id}/assign — Assign ticket to ops agent."""
    result = await support_repository.assign(ticket_id, payload.assignee, user)
    if result is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")
    await audit_repository.log(await _actor(user), "support.assign", ticket_id, {"assignee": payload.assignee})
    return result


@router.post("/support/{ticket_id}/compensate")
async def compensate_support_ticket(ticket_id: str, payload: SupportCompensatePayload, user: User = Depends(current_user)):
    """POST /api/admin/support/{ticket_id}/compensate — Instant wallet compensation credit for customer."""
    try:
        result = await support_repository.compensate(ticket_id, payload.amount, payload.reason, user)
        if result is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")
        await audit_repository.log(await _actor(user), "support.compensate", ticket_id, {"amount": payload.amount, "reason": payload.reason})
        return result
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/support/{ticket_id}/close")
async def close_support(
    ticket_id: str,
    payload: Optional[SupportStatusPayload] = None,
    user: User = Depends(current_user),
):
    """POST /api/admin/support/{ticket_id}/close — Mark ticket resolved and closed with audit reason."""
    reason = payload.resolutionReason if payload else None
    notes = payload.resolutionNotes if payload else None
    ticket = await support_repository.close(
        ticket_id=ticket_id,
        admin_user=user,
        resolution_reason=reason,
        resolution_notes=notes,
    )
    if ticket is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")
    await audit_repository.log(
        await _actor(user),
        "support.close",
        ticket_id,
        {"status": "Closed", "resolutionReason": reason, "resolutionNotes": notes},
    )
    return ticket


# ------------------------------------------------------------------- settings
@router.get("/settings/scopes")
async def get_settings_scopes(user: User = Depends(current_user)):
    """GET /api/admin/settings/scopes — Returns all available scopes (Global + Live Cities)."""
    return await admin_settings_repository.get_available_scopes()


@router.get("/settings")
async def get_settings_(
    scope: str = Query(default="global"),
    city_id: Optional[str] = Query(default=None, alias="cityId"),
    user: User = Depends(current_user),
):
    return await admin_settings_repository.get(scope=scope, city_id=city_id)


@router.put("/settings")
async def update_settings(
    payload: Dict[str, Any] = Body(...),
    scope: str = Query(default="global"),
    city_id: Optional[str] = Query(default=None, alias="cityId"),
    user: User = Depends(current_user),
):
    from app.core.rbac_guard import get_active_staff_context, has_action_permission

    company_patch = payload.get("company") if isinstance(payload.get("company"), dict) else {}
    bank_keys = {"bankAccountName", "bankName", "bankAccountNumber", "bankIfsc", "bankBranch", "corporateUpiId"}
    touches_bank = False
    if company_patch and any(k in company_patch for k in bank_keys):
        prev_company = await admin_settings_repository.get_company_profile()
        touches_bank = any(
            str(company_patch.get(k) or "") != str(prev_company.get(k) or "")
            for k in bank_keys
            if k in company_patch
        )
    if touches_bank:
        ctx = get_active_staff_context() or {}
        is_super = user.role.value == "super_admin" or bool(ctx.get("isSuperAdmin"))
        perms = list(ctx.get("permissions") or [])
        if not is_super and not (
            has_action_permission(perms, "settings", "payment")
            or has_action_permission(perms, "finance-engine", "payment")
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Permission denied: updating corporate bank/UPI remittance details requires 'settings:payment' or Super Admin.",
            )

    target = f"city:{city_id}" if scope == "city" and city_id else "platform"
    settings_doc = await admin_settings_repository.update(
        payload,
        scope=scope,
        city_id=city_id,
    )
    await audit_repository.log(
        await _actor(user),
        "settings.update",
        target,
        meta={"permissionType": "payment" if touches_bank else "edit", "city": city_id or "global"},
    )
    return settings_doc


@router.get("/settings/company-profile")
async def get_company_profile_endpoint(user: User = Depends(current_user)):
    """GET /api/admin/settings/company-profile — Returns active corporate legal profile and statutory details."""
    return await admin_settings_repository.get_company_profile()


@router.put("/settings/company-profile")
async def update_company_profile_endpoint(
    payload: Dict[str, Any] = Body(...),
    user: User = Depends(current_user),
):
    """PUT /api/admin/settings/company-profile — Updates company legal profile, GSTIN, CIN, PAN, address, and statutory details."""
    from app.core.rbac_guard import get_active_staff_context, has_action_permission

    bank_keys = {"bankAccountName", "bankName", "bankAccountNumber", "bankIfsc", "bankBranch", "corporateUpiId"}
    prev_company = await admin_settings_repository.get_company_profile()
    touches_bank = any(
        str(payload.get(k) or "") != str(prev_company.get(k) or "")
        for k in bank_keys
        if k in payload
    )
    if touches_bank:
        ctx = get_active_staff_context() or {}
        is_super = user.role.value == "super_admin" or bool(ctx.get("isSuperAdmin"))
        perms = list(ctx.get("permissions") or [])
        if not is_super and not (
            has_action_permission(perms, "settings", "payment")
            or has_action_permission(perms, "finance-engine", "payment")
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Permission denied: updating corporate bank/UPI remittance details requires 'settings:payment' or Super Admin.",
            )

    settings_doc = await admin_settings_repository.update({"company": payload}, scope="global")
    await audit_repository.log(
        await _actor(user),
        "company_profile.update",
        "platform",
        meta={"permissionType": "payment" if touches_bank else "edit", "city": "global", **payload},
    )
    return settings_doc.get("company", payload)


@router.post("/settings/upload-asset")
async def upload_settings_asset(
    payload: Dict[str, Any] = Body(...),
    user: User = Depends(current_user),
):
    """Upload company seal, authorized signature, or statutory PDF/image certificate."""
    from app.core.cloudinary import upload_image

    file_data = str(payload.get("fileData") or payload.get("image") or "").strip()
    kind = str(payload.get("kind") or "company_legal").strip().lower()
    if not file_data:
        raise HTTPException(status_code=422, detail="No file data provided")
    url = await upload_image(
        file_data,
        kind="company_legal",
        public_id=f"qp-{kind}-{uuid.uuid4().hex[:8]}",
        resource_type="auto",
    )
    await audit_repository.log(
        await _actor(user),
        "company_profile.upload_asset",
        kind,
        meta={"permissionType": "edit", "city": "global", "kind": kind},
    )
    return {"ok": True, "url": url, "kind": kind}


# --------------------------------------------------------------------- wallet
@router.get("/wallet/all-wallets")
async def get_all_wallets(user: User = Depends(current_user)):
    return await admin_wallet_repository.all_wallets()


@router.post("/wallet/adjust")
async def adjust_any_wallet(payload: dict, user: User = Depends(current_user)):
    account_id = str(payload.get("accountId") or payload.get("id"))
    role = str(payload.get("role") or "customer").lower()
    amount = float(payload.get("amount") or 0.0)
    kind = str(payload.get("type") or payload.get("kind") or "credit").lower()
    reason = str(payload.get("reason") or "Manual Admin Adjustment")
    res = await admin_wallet_repository.adjust_wallet(account_id, role, amount, kind, reason, user.id)
    await audit_repository.log(await _actor(user), "wallet.manual_adjust", account_id, payload)
    return res


@router.post("/wallet/toggle-block")
async def toggle_wallet_block(payload: dict, user: User = Depends(current_user)):
    account_id = str(payload.get("accountId") or payload.get("id"))
    role = str(payload.get("role") or "customer").lower()
    block = bool(payload.get("block", True))
    reason = str(payload.get("reason") or "Administrative Security Action")
    res = await admin_wallet_repository.toggle_wallet_block(account_id, role, block, reason, user.id)
    await audit_repository.log(await _actor(user), f"wallet.{'block' if block else 'unblock'}", account_id, payload)
    return res


@router.get("/wallet/{account_id}/history")
async def get_account_wallet_history(account_id: str, user: User = Depends(current_user)):
    return await admin_wallet_repository.account_history(account_id)



@router.get("/wallet")
async def wallet(user: User = Depends(current_user)):
    return await admin_wallet_repository.wallet()


@router.get("/wallet/kpis")
async def wallet_kpis(user: User = Depends(current_user)):
    return await admin_wallet_repository.kpis()


@router.get("/wallet/all-wallets")
async def wallet_all_wallets(user: User = Depends(current_user)):
    return await admin_wallet_repository.all_wallets()


@router.get("/wallet/accounts")
async def wallet_accounts(user: User = Depends(current_user)):
    return await admin_wallet_repository.all_wallets()


@router.get("/wallet/revenue-split")
async def wallet_revenue_split(user: User = Depends(current_user)):
    return await admin_wallet_repository.revenue_split()


@router.get("/wallet/partner-earnings")
async def wallet_partner_earnings(user: User = Depends(current_user)):
    return await admin_wallet_repository.partner_earnings()


@router.get("/wallet/rider-earnings")
async def wallet_rider_earnings(user: User = Depends(current_user)):
    return await admin_wallet_repository.rider_earnings()


@router.get("/wallet/withdrawals")
async def wallet_withdrawals(user: User = Depends(current_user)):
    return await admin_wallet_repository.withdrawals()


@router.get("/wallet/refunds")
async def wallet_refunds(user: User = Depends(current_user)):
    return await admin_wallet_repository.refunds()


@router.get("/wallet/transactions")
async def wallet_transactions(user: User = Depends(current_user)):
    return await admin_wallet_repository.transactions()


@router.post("/wallet/withdrawals/{withdrawal_id}/approve")
async def approve_withdrawal(withdrawal_id: str, user: User = Depends(current_user)):
    result = await admin_wallet_repository.set_withdrawal_status(withdrawal_id, "Approved")
    if result is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Withdrawal not found")
    await audit_repository.log(await _actor(user), "wallet.withdrawal.approve", withdrawal_id)
    return {"ok": True, "id": withdrawal_id, "action": "approve"}


@router.post("/wallet/withdrawals/{withdrawal_id}/reject")
async def reject_withdrawal(withdrawal_id: str, user: User = Depends(current_user)):
    result = await admin_wallet_repository.set_withdrawal_status(withdrawal_id, "Rejected")
    if result is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Withdrawal not found")
    await audit_repository.log(await _actor(user), "wallet.withdrawal.reject", withdrawal_id)
    return {"ok": True, "id": withdrawal_id, "action": "reject"}


# --------------------------------------------------------------------- refunds
@router.get("/refunds")
async def list_admin_refunds(user: User = Depends(current_user)):
    return await admin_refund_repository.list()


@router.get("/refunds/stats")
async def admin_refunds_stats(user: User = Depends(current_user)):
    return await admin_refund_repository.get_stats()


@router.post("/refunds/initiate")
async def initiate_admin_refund(payload: dict, user: User = Depends(current_user)):
    actor = await _actor(user)
    order_id = str(payload.get("orderId") or "—")
    user_id = str(payload.get("userId") or payload.get("customerId") or "")
    customer_name = str(payload.get("customerName") or "Customer")
    customer_phone = str(payload.get("customerPhone") or "")
    amount = float(payload.get("amount") or 0.0)
    method = str(payload.get("method") or "wallet").lower()
    reason = str(payload.get("reason") or "Order Cancellation")
    notes = str(payload.get("notes") or "")

    if amount <= 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Refund amount must be greater than 0")

    result = await admin_refund_repository.initiate(
        order_id=order_id,
        user_id=user_id,
        customer_name=customer_name,
        customer_phone=customer_phone,
        amount=amount,
        method=method,
        reason=reason,
        notes=notes,
        admin_actor=actor,
    )
    await audit_repository.log(actor, "refund.initiate", result.get("_id", "—"), meta={"orderId": order_id, "amount": amount, "method": method})
    return result


@router.post("/refunds/{refund_id}/approve")
async def approve_admin_refund(refund_id: str, user: User = Depends(current_user)):
    actor = await _actor(user)
    result = await admin_refund_repository.approve(refund_id, actor)
    if result is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Refund record not found")
    await audit_repository.log(actor, "refund.approve", refund_id)
    return {"ok": True, "refundId": refund_id, "status": "Completed"}


@router.post("/refunds/{refund_id}/reject")
async def reject_admin_refund(refund_id: str, payload: dict, user: User = Depends(current_user)):
    actor = await _actor(user)
    reason = str(payload.get("reason") or "Refund claim rejected by administration")
    result = await admin_refund_repository.reject(refund_id, reason, actor)
    if result is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Refund record not found")
    await audit_repository.log(actor, "refund.reject", refund_id, meta={"reason": reason})
    return {"ok": True, "refundId": refund_id, "status": "Rejected"}


# -------------------------------------------------------------- notifications
@router.get("/notifications/command")
async def get_notifications_command(
    timeframe: str = Query("all"),
    date_from: str = Query(""),
    date_to: str = Query(""),
    audience: str = Query("all"),
    category: str = Query("all"),
    city: str = Query("all"),
    q: str = Query(""),
    user: User = Depends(current_user),
):
    from app.services.messaging_audience_service import build_notifications_command_dataset

    return await build_notifications_command_dataset(
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        audience=audience,
        category=category,
        city=city,
        q=q,
    )


@router.get("/notifications/kpi/{kpi_key}")
async def get_notifications_kpi(
    kpi_key: str,
    timeframe: str = Query("all"),
    date_from: str = Query(""),
    date_to: str = Query(""),
    audience: str = Query("all"),
    category: str = Query("all"),
    city: str = Query("all"),
    q: str = Query(""),
    user: User = Depends(current_user),
):
    from app.services.messaging_audience_service import get_notifications_kpi_drilldown

    return await get_notifications_kpi_drilldown(
        kpi_key,
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        audience=audience,
        category=category,
        city=city,
        q=q,
    )


@router.get("/notifications/recipients/search")
async def search_notification_recipients(
    audience: str = Query("all"),
    city: str = Query("all"),
    pincode: str = Query("all"),
    area: str = Query("all"),
    customer_type: str = Query("all"),
    partner_type: str = Query("all"),
    rider_type: str = Query("all"),
    q: str = Query(""),
    limit: int = Query(100, ge=1, le=500),
    user: User = Depends(current_user),
):
    from app.services.messaging_audience_service import resolve_messaging_recipients

    rows, meta = await resolve_messaging_recipients(
        audience=audience,
        city=city,
        pincode=pincode,
        area=area,
        customer_type=customer_type,
        partner_type=partner_type,
        rider_type=rider_type,
        search=q,
        limit=limit,
    )
    return {"items": rows, **meta}


@router.get("/notifications/activity-log")
async def list_notification_activity_logs(
    audience: str = Query("all"),
    category: str = Query("all"),
    timeframe: str = Query("all"),
    date_from: str = Query(""),
    date_to: str = Query(""),
    q: str = Query(""),
    limit: int = Query(200, ge=1, le=500),
    user: User = Depends(current_user),
):
    from app.services.messaging_audience_service import list_messaging_activity_logs

    items = await list_messaging_activity_logs(
        channel_group="notification",
        audience=audience,
        category=category,
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        q=q,
        limit=limit,
    )
    return {"items": items, "count": len(items)}


@router.get("/notifications/campaigns")
async def list_notification_campaigns(user: User = Depends(current_user)):
    return await notification_repository.list_campaigns()


@router.get("/notifications/area-stats")
async def list_notification_area_stats(user: User = Depends(current_user)):
    return await notification_repository.get_area_stats()


@router.get("/notifications")
async def list_notifications(user: User = Depends(current_user)):
    return await notification_repository.list()


@router.post("/notifications/broadcast")
async def broadcast_notification(payload: BroadcastPayload, user: User = Depends(current_user)):
    from app.services.messaging_audience_service import extract_admin_actor

    actor_details = extract_admin_actor(user)
    result = await notification_repository.broadcast(
        payload.audience or "All",
        payload.title or "Announcement",
        payload.message or "",
        category=payload.category,
        channel=payload.channel,
        city=payload.city or "all",
        segment=payload.segment or "all",
        coupon_code=payload.couponCode,
        deep_link=payload.deepLink,
        priority=payload.priority or "normal",
        audiences=payload.audiences,
        recipient_ids=payload.recipientIds,
        pincode=payload.pincode or "all",
        area=payload.area or "all",
        partner_type=payload.partnerType or "all",
        rider_type=payload.riderType or "all",
        image_url=payload.imageUrl,
        actor=actor_details,
    )
    await audit_repository.log(
        await _actor(user),
        "notifications.broadcast",
        payload.audience or "All",
        {
            "title": payload.title,
            "city": payload.city,
            "pincode": payload.pincode,
            "segment": payload.segment,
            "recipientIdsCount": len(payload.recipientIds or []),
            "couponCode": payload.couponCode,
            "sentByName": actor_details["name"],
            "sentByEmail": actor_details["email"],
        },
    )
    return result


# -------------------------------------------------------------- 3-role simplified communications desk
from app.models.admin import RoleCommunicationSendPayload


@router.get("/communications/desk/{role}")
async def get_role_communication_desk_data(
    role: str,
    timeframe: str = Query("all"),
    date_from: str = Query(""),
    date_to: str = Query(""),
    city: str = Query("all"),
    pincode: str = Query("all"),
    segment: str = Query("all"),
    channel: str = Query("all"),
    status_filter: str = Query("all", alias="status"),
    q: str = Query(""),
    user: User = Depends(current_user),
):
    from app.services.messaging_audience_service import build_role_communication_desk

    return await build_role_communication_desk(
        role,
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        city=city,
        pincode=pincode,
        segment=segment,
        channel=channel,
        status_filter=status_filter,
        q=q,
    )


@router.get("/communications/desk/{role}/kpi/{kpi_key}")
async def get_role_communication_kpi_detail(
    role: str,
    kpi_key: str,
    timeframe: str = Query("all"),
    date_from: str = Query(""),
    date_to: str = Query(""),
    city: str = Query("all"),
    pincode: str = Query("all"),
    segment: str = Query("all"),
    q: str = Query(""),
    user: User = Depends(current_user),
):
    from app.services.messaging_audience_service import get_role_communication_kpi_drilldown

    return await get_role_communication_kpi_drilldown(
        role,
        kpi_key,
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        city=city,
        pincode=pincode,
        segment=segment,
        q=q,
    )


@router.post("/communications/desk/{role}/send")
async def send_role_communication(
    role: str,
    payload: RoleCommunicationSendPayload,
    user: User = Depends(current_user),
):
    from app.core import email_service
    from app.core.sms_service import sms_service
    from app.core.whatsapp_service import whatsapp_service
    from app.services.messaging_audience_service import (
        extract_admin_actor,
        record_messaging_activity_log,
        resolve_messaging_recipients,
    )

    clean_role = role.strip().lower()
    if clean_role == "fleet":
        clean_role = "rider"
    if clean_role not in ("customer", "partner", "rider"):
        raise HTTPException(status_code=422, detail="Invalid communication role desk.")

    clean_channel = (payload.channel or "").strip().lower()
    if clean_channel not in ("push", "whatsapp", "sms", "email"):
        raise HTTPException(status_code=422, detail="Channel must be push, whatsapp, sms, or email.")

    clean_body = (payload.body or "").strip()
    if not clean_body:
        raise HTTPException(status_code=422, detail="Message body cannot be empty.")

    clean_title = (payload.title or payload.subject or "").strip()
    if clean_channel in ("push", "email") and not clean_title:
        raise HTTPException(
            status_code=422,
            detail="Subject is required for Email." if clean_channel == "email" else "Title is required for Push notification.",
        )

    is_individual = (payload.mode or "").strip().lower() == "individual"
    selected_ids = [str(i).strip() for i in (payload.recipientIds or []) if str(i).strip()]
    if is_individual and not selected_ids:
        raise HTTPException(status_code=422, detail="Select at least 1 recipient first.")

    actor_details = extract_admin_actor(user)
    clean_type = (payload.messageType or "Direct").strip() or "Direct"
    role_title = f"{clean_role.capitalize()}s"

    # 1. Push / In-App Notification
    if clean_channel == "push":
        res = await notification_repository.broadcast(
            role_title,
            clean_title,
            clean_body,
            category=clean_type,
            channel="All Channels",
            city=payload.city or "all",
            segment=(payload.segment or "all") if clean_role == "customer" else "all",
            partner_type=(payload.segment or "all") if clean_role == "partner" else "all",
            rider_type=(payload.segment or "all") if clean_role == "rider" else "all",
            coupon_code=payload.couponCode,
            deep_link=payload.ctaUrl,
            audiences=[clean_role],
            recipient_ids=selected_ids if is_individual else None,
            pincode=payload.pincode or "all",
            actor=actor_details,
        )
        return {
            "ok": True,
            "role": clean_role,
            "channel": "push",
            "total": int(res.get("reached") or 0),
            "sent": int(res.get("reached") or 0),
            "failed": 0,
            "sentByName": actor_details["name"],
        }

    # Resolve role-scoped recipients with required contact info
    recipients, _ = await resolve_messaging_recipients(
        audience=clean_role,
        audiences=[clean_role],
        recipient_ids=selected_ids if is_individual else None,
        city=payload.city or "all",
        pincode=payload.pincode or "all",
        customer_type=(payload.segment or "all") if clean_role == "customer" else "all",
        partner_type=(payload.segment or "all") if clean_role == "partner" else "all",
        rider_type=(payload.segment or "all") if clean_role == "rider" else "all",
        search=payload.q or "",
        require_email=(clean_channel == "email"),
        require_phone=(clean_channel in ("whatsapp", "sms")),
        limit=2000,
    )
    if not recipients:
        raise HTTPException(
            status_code=400,
            detail=f"No {clean_role} recipients found with a valid {'email address' if clean_channel == 'email' else 'phone number'}.",
        )

    # 2. WhatsApp dispatch
    if clean_channel == "whatsapp":
        wa_targets = [
            {"phone": str(r["phone"]), "name": str(r.get("name") or role_title), "role": clean_role}
            for r in recipients
            if r.get("phone")
        ]
        summary = await whatsapp_service.send_bulk_whatsapp(
            recipients=wa_targets,
            template_name="quickpress_announcement",
            title=clean_title or "QuickPress",
            message_body=clean_body,
            coupon_code=payload.couponCode,
            mode="auto",
            extra_metadata={
                "audience": clean_role,
                "sentByName": actor_details["name"],
                "sentByEmail": actor_details["email"],
            },
        )
        await record_messaging_activity_log(
            channel_group="notification",
            action_type="role_whatsapp_send",
            actor=actor_details,
            category=clean_type,
            audiences=[clean_role],
            title=clean_title or "WhatsApp",
            message_preview=clean_body,
            city=payload.city or "all",
            pincode=payload.pincode or "all",
            customer_type=payload.segment or "all",
            recipient_count=int(summary.get("total") or 0),
            delivered_count=int(summary.get("sent") or 0),
            failed_count=int(summary.get("failed") or 0),
            recipient_samples=[r["phone"] for r in wa_targets[:6]],
        )
        return {
            "ok": True,
            "role": clean_role,
            "channel": "whatsapp",
            "total": int(summary.get("total") or 0),
            "sent": int(summary.get("sent") or 0),
            "failed": int(summary.get("failed") or 0),
            "sentByName": actor_details["name"],
        }

    # 3. Transactional / Cohort SMS dispatch
    if clean_channel == "sms":
        sent_cnt = 0
        fail_cnt = 0
        samples: List[str] = []
        for r in recipients:
            ph = str(r.get("phone") or "").strip()
            if not ph:
                continue
            ok, _, _ = await sms_service.send_transactional_sms(
                phone=ph,
                message=clean_body,
                purpose=clean_type.lower(),
                extra_metadata={
                    "audience": clean_role,
                    "sentByName": actor_details["name"],
                    "sentByEmail": actor_details["email"],
                },
            )
            if ok:
                sent_cnt += 1
            else:
                fail_cnt += 1
            if len(samples) < 6:
                samples.append(ph)

        await record_messaging_activity_log(
            channel_group="notification",
            action_type="role_sms_send",
            actor=actor_details,
            category=clean_type,
            audiences=[clean_role],
            title=f"SMS ({len(recipients)})",
            message_preview=clean_body,
            city=payload.city or "all",
            pincode=payload.pincode or "all",
            customer_type=payload.segment or "all",
            recipient_count=sent_cnt + fail_cnt,
            delivered_count=sent_cnt,
            failed_count=fail_cnt,
            recipient_samples=samples,
        )
        return {
            "ok": True,
            "role": clean_role,
            "channel": "sms",
            "total": sent_cnt + fail_cnt,
            "sent": sent_cnt,
            "failed": fail_cnt,
            "sentByName": actor_details["name"],
        }

    # 4. Email dispatch
    sent_cnt = 0
    fail_cnt = 0
    samples = []
    type_lower = clean_type.lower()
    email_cat = "alert" if type_lower in ("notice", "alert") else ("onboarding" if type_lower == "agreement" else "manual")
    cc_list = [x.strip() for x in (payload.cc or "").split(",") if "@" in x]

    for r in recipients:
        em = str(r.get("email") or "").strip().lower()
        if not em or "@" not in em:
            continue
        res = await email_service.send_custom_admin_email(
            to_email=em,
            subject=clean_title,
            html_or_text_message=clean_body,
            recipient_name=str(r.get("name") or role_title),
            audience=clean_role,
            category=email_cat,
            sent_by=actor_details["name"],
            sent_by_email=actor_details["email"],
            sent_by_role=actor_details["role"],
            cc=cc_list or None,
            email_type=type_lower,
            coupon_code=payload.couponCode,
            cta_url=payload.ctaUrl,
            city=payload.city or "all",
            pincode=payload.pincode or "all",
            segment=payload.segment or "all",
        )
        if res.get("ok"):
            sent_cnt += 1
        else:
            fail_cnt += 1
        if len(samples) < 6:
            samples.append(em)

    await record_messaging_activity_log(
        channel_group="email",
        action_type="role_email_send",
        actor=actor_details,
        category=clean_type,
        audiences=[clean_role],
        title=clean_title,
        message_preview=clean_body,
        city=payload.city or "all",
        pincode=payload.pincode or "all",
        customer_type=payload.segment or "all",
        recipient_count=sent_cnt + fail_cnt,
        delivered_count=sent_cnt,
        failed_count=fail_cnt,
        recipient_samples=samples,
    )
    return {
        "ok": True,
        "role": clean_role,
        "channel": "email",
        "total": sent_cnt + fail_cnt,
        "sent": sent_cnt,
        "failed": fail_cnt,
        "sentByName": actor_details["name"],
    }


# -------------------------------------------------------------- referrals & loyalty
from app.db.referral_repositories import referral_repository
from app.models.referral import (
    AdminMultiRoleReferralOverview,
    AdminReferralListResponse,
    AdminReferralStats,
    ReferralProgramSettings,
    ReferralRuleItem,
    UpdateReferralRulePayload,
    UpdateReferralSettingsPayload,
)


@router.get("/referrals/settings", response_model=ReferralProgramSettings)
async def get_referral_settings(user: User = Depends(current_user)) -> ReferralProgramSettings:
    """GET /api/admin/referrals/settings — fetch current dynamic referral program rules."""
    return await referral_repository.get_settings()


@router.put("/referrals/settings", response_model=ReferralProgramSettings)
async def update_referral_settings(
    payload: UpdateReferralSettingsPayload, user: User = Depends(current_user)
) -> ReferralProgramSettings:
    """PUT /api/admin/referrals/settings — modify discount %, max cap, reward amount, or toggle active."""
    updated = await referral_repository.update_settings(payload, user)
    await audit_repository.log(
        await _actor(user),
        "referral.settings.update",
        "global_referral_config",
        payload.model_dump(exclude_unset=True),
    )
    return updated


@router.get("/referrals/stats", response_model=AdminReferralStats)
async def get_referral_stats(user: User = Depends(current_user)) -> AdminReferralStats:
    """GET /api/admin/referrals/stats — referral KPI metrics."""
    return await referral_repository.admin_stats()


@router.get("/referrals/list", response_model=AdminReferralListResponse)
async def get_referrals_list(user: User = Depends(current_user)) -> AdminReferralListResponse:
    """GET /api/admin/referrals/list — full table of referral conversions and rewards."""
    return await referral_repository.admin_list()


# -----------------------------------------------------------------------------
# Multi-Role Referral System Endpoints (Partner, Rider & Customer)
# -----------------------------------------------------------------------------

@router.get("/referrals/multi-role/overview", response_model=AdminMultiRoleReferralOverview)
async def get_multi_role_referral_overview(
    role: Optional[str] = Query(default=None),
    city: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    user: User = Depends(current_user),
) -> AdminMultiRoleReferralOverview:
    """Unified Multi-Role (Partner, Rider, Customer) referral overview with rules & live ledger."""
    return await referral_repository.get_admin_multi_role_overview(role=role, city=city, status=status)


@router.get("/referrals/multi-role/rules", response_model=List[ReferralRuleItem])
async def get_admin_multi_role_rules(user: User = Depends(current_user)) -> List[ReferralRuleItem]:
    """Fetch all referral rules across roles and cities."""
    return await referral_repository.get_multi_role_rules()


@router.post("/referrals/multi-role/rules", response_model=ReferralRuleItem)
async def upsert_admin_multi_role_rule(
    payload: UpdateReferralRulePayload, user: User = Depends(current_user)
) -> ReferralRuleItem:
    """Create or update referral rule for specific role and city."""
    rule = await referral_repository.upsert_multi_role_rule(payload)
    await audit_repository.log(
        await _actor(user),
        "referral.rule.upsert",
        rule.id,
        payload.model_dump(exclude_unset=True),
    )
    return rule


@router.delete("/referrals/multi-role/rules/{rule_id}")
async def delete_admin_multi_role_rule(
    rule_id: str, user: User = Depends(current_user)
) -> dict:
    """Deletes or deactivates a city/role referral rule."""
    ok = await referral_repository.delete_multi_role_rule(rule_id)
    await audit_repository.log(
        await _actor(user),
        "referral.rule.delete",
        rule_id,
        {"deleted": ok},
    )
    return {"ok": ok, "deletedId": rule_id}


@router.post("/referrals/multi-role/ledger/{ledger_id}/action")
async def perform_referral_ledger_action(
    ledger_id: str, payload: dict, user: User = Depends(current_user)
) -> dict:
    """Admin manual override on referral ledger entry (unlock, credit, cancel)."""
    action = str(payload.get("action", "")).lower().strip()
    try:
        result = await referral_repository.admin_action_ledger_item(ledger_id, action)
        await audit_repository.log(
            await _actor(user),
            f"referral.ledger.{action}",
            ledger_id,
            {"action": action, "result": result},
        )
        return result
    except ReferralConflict as err:
        raise HTTPException(status_code=err.status_code, detail=err.message) from err


# -----------------------------------------------------------------------------
# Memberships Management — Admin Control & Engine
# -----------------------------------------------------------------------------

from app.db.admin_membership_repository import admin_membership_repository
from app.models.membership import (
    AdminGrantPayload,
    AdminPlanPayload,
    MembershipHistoryResponse,
    MembershipPlan,
    MembershipStatsResponse,
    MembershipSubscriberItem,
    MembershipSubscribersResponse,
)


@router.get("/memberships/stats", response_model=MembershipStatsResponse)
async def get_membership_stats(user: User = Depends(current_user)) -> MembershipStatsResponse:
    """GET /api/admin/memberships/stats — Membership KPIs (Total, Active, MRR, Top tier)."""
    return await admin_membership_repository.get_stats()


@router.get("/memberships/plans", response_model=List[MembershipPlan])
async def list_membership_plans(
    include_inactive: bool = True,
    user: User = Depends(current_user),
) -> List[MembershipPlan]:
    """GET /api/admin/memberships/plans — List all plans with perks and pricing."""
    return await admin_membership_repository.list_plans(include_inactive=include_inactive)


@router.post("/memberships/plans", response_model=MembershipPlan)
async def create_membership_plan(
    payload: AdminPlanPayload,
    user: User = Depends(current_user),
) -> MembershipPlan:
    """POST /api/admin/memberships/plans — Create a new plan with custom perks."""
    return await admin_membership_repository.create_plan(payload, user)


@router.get("/memberships/plans/{plan_id}", response_model=MembershipPlan)
async def get_membership_plan(
    plan_id: str,
    user: User = Depends(current_user),
) -> MembershipPlan:
    """GET /api/admin/memberships/plans/{plan_id} — Get details of a single plan."""
    plan = await admin_membership_repository.get_plan(plan_id)
    if not plan:
        raise HTTPException(status_code=404, detail="Membership plan not found")
    return plan


@router.put("/memberships/plans/{plan_id}", response_model=MembershipPlan)
async def update_membership_plan(
    plan_id: str,
    payload: AdminPlanPayload,
    user: User = Depends(current_user),
) -> MembershipPlan:
    """PUT /api/admin/memberships/plans/{plan_id} — Update pricing, perks, or status."""
    updated = await admin_membership_repository.update_plan(plan_id, payload, user)
    if not updated:
        raise HTTPException(status_code=404, detail="Membership plan not found")
    return updated


@router.delete("/memberships/plans/{plan_id}")
async def delete_membership_plan(
    plan_id: str,
    user: User = Depends(current_user),
) -> dict:
    """DELETE /api/admin/memberships/plans/{plan_id} — Archive or delete a plan."""
    ok = await admin_membership_repository.delete_plan(plan_id, user)
    if not ok:
        raise HTTPException(status_code=404, detail="Membership plan not found")
    return {"ok": True, "message": f"Membership plan '{plan_id}' archived/deleted successfully"}


@router.get("/memberships/subscribers", response_model=MembershipSubscribersResponse)
async def list_membership_subscribers(
    q: Optional[str] = None,
    status: Optional[str] = None,
    plan_id: Optional[str] = None,
    include_all: bool = False,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(current_user),
) -> MembershipSubscribersResponse:
    """GET /api/admin/memberships/subscribers — Searchable customer subscription & account directory."""
    return await admin_membership_repository.list_subscribers(
        q=q, status=status, plan_id=plan_id, include_all=include_all, limit=limit, offset=offset
    )


@router.post("/memberships/subscribers/{user_id}/grant", response_model=MembershipSubscriberItem)
async def grant_membership_to_subscriber(
    user_id: str,
    payload: AdminGrantPayload,
    user: User = Depends(current_user),
) -> MembershipSubscriberItem:
    """POST /api/admin/memberships/subscribers/{user_id}/grant — Admin manually grants/activates plan."""
    return await admin_membership_repository.grant_membership(user_id, payload, user)


@router.post("/memberships/subscribers/{user_id}/extend", response_model=MembershipSubscriberItem)
async def extend_membership_for_subscriber(
    user_id: str,
    payload: AdminGrantPayload,
    user: User = Depends(current_user),
) -> MembershipSubscriberItem:
    """POST /api/admin/memberships/subscribers/{user_id}/extend — Explicitly add validity days onto active plan."""
    extend_payload = payload.model_copy(update={"extend": True})
    return await admin_membership_repository.grant_membership(user_id, extend_payload, user)


@router.post("/memberships/subscribers/{user_id}/revoke")
async def revoke_membership_from_subscriber(
    user_id: str,
    reason: Optional[str] = None,
    payload: Optional[Dict[str, Any]] = Body(default=None),
    user: User = Depends(current_user),
) -> dict:
    """POST /api/admin/memberships/subscribers/{user_id}/revoke — Revoke customer membership."""
    eff_reason = reason or (payload.get("reason") if isinstance(payload, dict) else None)
    ok = await admin_membership_repository.revoke_membership(user_id, eff_reason, user)
    if not ok:
        raise HTTPException(status_code=404, detail="Customer membership not found")
    return {"ok": True, "message": "Membership revoked successfully"}


@router.post("/memberships/subscribers/{user_id}/account-status")
async def update_subscriber_account_status(
    user_id: str,
    payload: Dict[str, Any] = Body(...),
    user: User = Depends(current_user),
) -> dict:
    """POST /api/admin/memberships/subscribers/{user_id}/account-status — Activate or deactivate any customer account."""
    from app.services.crm_sync_service import sync_entity_status

    status_val = str(payload.get("status") or "").strip().lower()
    if status_val in ("deactivate", "deactivated"):
        status_val = "suspended"
    elif status_val in ("activate", "activated"):
        status_val = "active"
    reason_val = payload.get("reason") or f"Customer account updated to {status_val} from Memberships Hub"
    return await sync_entity_status(
        "customer",
        user_id,
        status_val,
        reason=reason_val,
        admin_id=user.id,
        admin_name=user.display_name or user.email or "Admin",
    )


@router.get("/memberships/transactions", response_model=MembershipHistoryResponse)
async def list_membership_transactions(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(current_user),
) -> MembershipHistoryResponse:
    """GET /api/admin/memberships/transactions — Subscription revenue audit ledger."""
    return await admin_membership_repository.list_transactions(limit=limit, offset=offset)


# ----------------------------------------------------------- Admin Security Controls


@router.get("/security/events")
async def list_security_events(
    limit: int = Query(default=50, ge=1, le=200),
    user: User = Depends(current_user),
) -> dict:
    """GET /api/admin/security/events — Real-time authentication & security audit logs."""
    from app.db.client import database
    events = await database.find_many("admin_security_events", limit=limit)
    events.sort(key=lambda x: str(x.get("timestamp") or ""), reverse=True)
    rate_limits = await database.find_many("admin_rate_limits", limit=50)
    return {
        "ok": True,
        "events": events,
        "activeLockouts": [r for r in rate_limits if float(r.get("lockedUntil") or 0) > time.time()],
    }


@router.post("/security/unlock-ip")
async def unlock_client_ip(
    payload: dict,
    user: User = Depends(current_user),
) -> dict:
    """POST /api/admin/security/unlock-ip — Manually unlock an IP address."""
    from app.db.client import database
    ip = str(payload.get("ip") or "").strip()
    if not ip:
        raise HTTPException(status_code=400, detail="Client IP is required")
    await database.delete_many("admin_rate_limits", {"_id": ip})
    return {"ok": True, "message": f"IP '{ip}' successfully unlocked."}


@router.post("/security/change-pin")
async def change_admin_pin(
    payload: dict,
    user: User = Depends(current_user),
) -> dict:
    """POST /api/admin/security/change-pin — Update Admin Security Passcode."""
    from app.config import get_settings
    from app.core.admin_security import constant_time_compare
    from app.db.client import database
    import hmac

    current_pin = str(payload.get("currentPin") or "").strip()
    new_pin = str(payload.get("newPin") or "").strip()

    settings = get_settings()
    expected_pin = settings.admin_security_pin.strip()

    if not constant_time_compare(current_pin, expected_pin):
        raise HTTPException(status_code=401, detail="Current Admin Passcode is incorrect.")

    if len(new_pin) < 4:
        raise HTTPException(status_code=400, detail="New Passcode must be at least 4 digits/characters.")

    settings.admin_security_pin = new_pin
    # Persist in Supabase settings
    await database.update_one(
        "admin_settings",
        {"_id": "security_config"},
        {"_id": "security_config", "adminSecurityPin": new_pin, "updatedAt": datetime.now(timezone.utc).isoformat()},
        upsert=True,
    )
    return {"ok": True, "message": "Admin Security Passcode successfully updated."}


# =========================================================================
#  9-Point Admin Security Engine Routes (RBAC, Sessions, Sudo, History)
# =========================================================================

@router.get("/security/sessions")
async def get_active_sessions(
    user: User = Depends(current_user),
) -> dict:
    """GET /api/admin/security/sessions — IP, device & session monitoring."""
    from app.core.admin_security import list_admin_active_sessions
    is_super = getattr(user.role, "value", str(user.role)) in ("super_admin", "admin")
    admin_id_filter = None if is_super else user.id
    sessions = await list_admin_active_sessions(admin_id=admin_id_filter)
    return {"ok": True, "count": len(sessions), "sessions": sessions}


@router.post("/security/sessions/{session_id}/terminate")
async def terminate_session(
    session_id: str,
    user: User = Depends(current_user),
) -> dict:
    """POST /api/admin/security/sessions/{session_id}/terminate — Remote session kill."""
    from app.core.admin_security import terminate_admin_session
    terminated = await terminate_admin_session(session_id)
    return {"ok": True, "terminated": terminated, "message": f"Session {session_id} terminated."}


@router.post("/security/sudo-confirm")
async def confirm_sudo_mode(
    payload: dict,
    user: User = Depends(current_user),
) -> dict:
    """POST /api/admin/security/sudo-confirm — Sensitive action re-authentication."""
    from app.core.admin_security import confirm_sudo_with_password
    password = str(payload.get("password") or "").strip()
    if not password:
        raise HTTPException(status_code=400, detail="Password is required for sensitive action re-authentication.")

    token = await confirm_sudo_with_password(user.id, password)
    return {
        "ok": True,
        "sudoToken": token,
        "expiresInSeconds": 900,
        "message": "Sudo mode active for 15 minutes.",
    }


@router.get("/security/login-history")
async def get_login_history(
    limit: int = Query(default=50, ge=1, le=100),
    user: User = Depends(current_user),
) -> dict:
    """GET /api/admin/security/login-history — Chronological access logs."""
    from app.core.admin_security import list_admin_login_history
    is_super = getattr(user.role, "value", str(user.role)) in ("super_admin", "admin")
    admin_id_filter = None if is_super else user.id
    history = await list_admin_login_history(admin_id=admin_id_filter, limit=limit)
    return {"ok": True, "count": len(history), "history": history}


@router.post("/orders/{order_id}/refund")
async def issue_order_refund(
    order_id: str,
    payload: dict,
    x_sudo_token: Optional[str] = Header(None, alias="X-Sudo-Token"),
    user: User = Depends(current_user),
) -> dict:
    """POST /api/admin/orders/{order_id}/refund — Strictly segregated Finance-only refund execution."""
    from app.core.admin_security import PERM_FINANCE_REFUND, check_admin_permission, verify_sudo_token
    from app.services.dual_control_service import dual_control_service, HighImpactActionType

    # 1. RBAC & Segregation of Duties Check: Support Agents CANNOT issue refunds!
    check_admin_permission(user, PERM_FINANCE_REFUND)

    if x_sudo_token:
        is_valid = await verify_sudo_token(user.id, x_sudo_token)
        if not is_valid:
            raise HTTPException(status_code=403, detail="Sudo Mode verification failed: Invalid or expired sudo token.")

    amount = float(payload.get("amount") or 0.0)
    reason = str(payload.get("reason") or "Customer dissatisfaction").strip()
    refund_attribution = str(payload.get("refundAttribution") or "partner_fault").strip().lower()
    if refund_attribution not in ("partner_fault", "platform_goodwill"):
        refund_attribution = "partner_fault"
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Refund amount must be greater than zero.")

    # Guard: Never issue monetary refunds or book refund loss for unpaid COD / uncaptured orders
    order_doc = await database.find_one("customer_orders", {"_id": order_id}) or await database.find_one("customer_orders", {"code": order_id})
    fin_doc = await database.find_one("order_financials", {"_id": (order_doc or {}).get("_id") or order_id})
    if order_doc:
        from app.services.order_finance_guards import is_order_cancelled_or_refunded, is_order_payment_received
        if not is_order_payment_received(order_doc, fin_doc=fin_doc) and not is_order_cancelled_or_refunded(order_doc, fin_doc=fin_doc):
            raise HTTPException(
                status_code=400,
                detail="Cannot process monetary refund: Customer payment has not been received yet (unpaid/COD pending).",
            )
        order_id = str(order_doc.get("_id") or order_id)

    # 2. Point 9 / Phase 2: If refund is >= ₹5,000, enforce Four-Eyes Dual-Control approval!
    if amount >= dual_control_service.HIGH_VALUE_REFUND_THRESHOLD_INR:
        admin_name = getattr(user, "name", None) or getattr(user, "email", "Admin")
        ticket = await dual_control_service.create_request(
            action_type=HighImpactActionType.HIGH_VALUE_REFUND.value,
            initiator_admin_id=user.id,
            initiator_admin_name=admin_name,
            payload={"orderId": order_id, "amount": amount, "refundAttribution": refund_attribution},
            reason=reason,
            target_entity_id=order_id,
        )
        return {
            "ok": True,
            "requiresDualControl": True,
            "status": "PENDING_SECOND_APPROVAL",
            "message": f"Refund of ₹{amount} exceeds ₹5,000 threshold. Dual-Control ticket {ticket['requestId']} created for second admin approval.",
            "ticket": ticket,
        }

    # Standard refund under threshold executed by Finance role
    from app.services.unified_finance_service import unified_finance_service

    refund_result = None
    try:
        refund_result = await unified_finance_service.process_refund(
            order_id=order_id,
            refund_amount=amount,
            reason=reason,
            refund_attribution=refund_attribution,
            admin_id=user.id,
        )
    except ValueError:
        refund_result = None

    grand = float(((order_doc or {}).get("totals") or {}).get("grandTotal") or (order_doc or {}).get("total") or 0.0)
    is_full_refund = grand <= 0.0 or amount >= grand - 0.01
    order_updates: Dict[str, Any] = {
        "refundStatus": "APPROVED",
        "refundAmount": amount,
        "refundAttribution": refund_attribution,
        "refundReason": reason,
        "paymentStatus": "refunded" if is_full_refund else "partially_refunded",
        "refundedByAdminId": user.id,
        "refundedAt": datetime.now(timezone.utc).isoformat(),
    }
    if is_full_refund and str((order_doc or {}).get("status") or "").lower() != "cancelled":
        order_updates["status"] = "refunded"

    await database.update("customer_orders", {"_id": order_id}, order_updates)
    try:
        from app.core.redis_cache import hybrid_cache
        await hybrid_cache.delete("finance:payouts:overview")
    except Exception:
        pass
    return {
        "ok": True,
        "requiresDualControl": False,
        "status": "REFUND_PROCESSED",
        "orderId": order_id,
        "amount": amount,
        "refundAttribution": refund_attribution,
        "creditNote": (refund_result or {}).get("creditNote"),
        "message": f"Refund of ₹{amount} ({refund_attribution}) processed successfully by Finance role.",
    }

 
 
# ----------------------------------------------------------- Global Server-Side Search
@router.get("/search")
async def global_search(
    q: str = Query(default="", max_length=100),
    limit: int = Query(default=10, ge=1, le=50),
    user: User = Depends(current_user),
) -> dict:
    """GET /api/admin/search — Unified server-side search across Orders, Customers, Partners, Riders."""
    from app.db.client import database
    query_str = q.strip().lower()
    if not query_str:
        return {"orders": [], "customers": [], "partners": [], "riders": []}
    
    results = {
        "orders": [],
        "customers": [],
        "partners": [],
        "riders": [],
    }

    # 1. Orders
    all_orders = await database.find_many("customer_orders")
    for o in all_orders:
        o_id = str(o.get("_id") or o.get("id") or "")
        code = str(o.get("code") or "")
        c_name = str((o.get("customer") or {}).get("name") or "")
        c_phone = str((o.get("customer") or {}).get("phone") or "")
        if query_str in o_id.lower() or query_str in code.lower() or query_str in c_name.lower() or query_str in c_phone:
            results["orders"].append({
                "id": o_id,
                "code": code or o_id[:8],
                "customer": c_name or "Customer",
                "phone": c_phone,
                "status": o.get("status", "placed"),
                "amount": (o.get("totals") or {}).get("grandTotal", 0),
            })
            if len(results["orders"]) >= limit:
                break

    # 2. Customers
    all_users = await database.find_many("users")
    for u in all_users:
        u_id = str(u.get("_id") or u.get("id") or "")
        name = str(u.get("name") or u.get("fullName") or u.get("display_name") or "")
        phone = str(u.get("phone") or u.get("mobile") or "")
        email = str(u.get("email") or "")
        if query_str in u_id.lower() or query_str in name.lower() or query_str in phone or query_str in email.lower():
            results["customers"].append({
                "id": u_id,
                "name": name or "QuickPress User",
                "phone": phone,
                "email": email,
                "role": u.get("role", "customer"),
            })
            if len(results["customers"]) >= limit:
                break

    # 3. Partners
    all_partners = await database.find_many("partner_profiles")
    for p in all_partners:
        p_id = str(p.get("_id") or p.get("id") or "")
        name = str(p.get("storeName") or p.get("name") or "")
        phone = str(p.get("phone") or "")
        city = str(p.get("city") or "")
        if query_str in p_id.lower() or query_str in name.lower() or query_str in phone or query_str in city.lower():
            results["partners"].append({
                "id": p_id,
                "name": name or "QuickPress Partner",
                "phone": phone,
                "city": city,
                "status": p.get("status", "active"),
            })
            if len(results["partners"]) >= limit:
                break

    # 4. Riders
    all_riders = await database.find_many("rider_profiles")
    for r in all_riders:
        r_id = str(r.get("_id") or r.get("id") or r.get("riderId") or "")
        name = str(r.get("fullName") or r.get("name") or "")
        phone = str(r.get("phone") or "")
        vehicle = str(r.get("vehicle") or r.get("vehicleNumber") or "")
        if query_str in r_id.lower() or query_str in name.lower() or query_str in phone or query_str in vehicle.lower():
            results["riders"].append({
                "id": r_id,
                "name": name or "Delivery Captain",
                "phone": phone,
                "vehicle": vehicle,
                "isOnline": bool(r.get("isOnline")),
            })
            if len(results["riders"]) >= limit:
                break

    total_hits = sum(len(v) for v in results.values())
    return {"ok": True, "query": q, "total": total_hits, "results": results}


# ============================================================================
# Partner Change Requests & Approvals Workflow (Store Name, PAN, Bank, Services)
# ============================================================================

@router.get("/partner-approvals")
async def list_partner_approvals(
    status: str = Query("all"),
    user: User = Depends(require_roles(Role.admin, Role.super_admin)),
) -> dict:
    """Lists all partner change requests awaiting or completed admin verification."""
    from app.services.approval_engine import approval_engine
    requests = await approval_engine.list_admin_requests(status_filter=status)
    return {"ok": True, "count": len(requests), "requests": requests}


@router.post("/partner-approvals/{request_id}/approve")
async def approve_partner_change_request(
    request_id: str,
    user: User = Depends(require_roles(Role.admin, Role.super_admin)),
) -> dict:
    """Approves a partner change request and merges updates into live databases."""
    from app.services.approval_engine import approval_engine
    admin_name = getattr(user, "name", None) or getattr(user, "email", "Admin")
    try:
        updated = await approval_engine.approve_request(request_id, admin_name=admin_name)
        try:
            import asyncio
            p_id = str(updated.get("partnerId") or "")
            p_doc = await database.find_one("partner_profiles", {"$or": [{"_id": p_id}, {"partnerId": p_id}]}) or {}
            p_email = str(p_doc.get("email") or "").strip().lower()
            if p_email and "@" in p_email:
                from app.core.email_service import send_partner_approval_status_email
                asyncio.create_task(
                    send_partner_approval_status_email(
                        partner_email=p_email,
                        business_name=str(p_doc.get("businessName") or p_doc.get("storeName") or "Partner Store"),
                        request_type=str(updated.get("requestType") or "profile_update"),
                        status="approved",
                    )
                )
        except Exception:
            pass
        return {"ok": True, "message": "Partner change request approved successfully.", "request": updated}
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.post("/partner-approvals/{request_id}/reject")
async def reject_partner_change_request(
    request_id: str,
    body: Optional[dict] = None,
    user: User = Depends(require_roles(Role.admin, Role.super_admin)),
) -> dict:
    """Rejects a partner change request with feedback reason."""
    from app.services.approval_engine import approval_engine
    admin_name = getattr(user, "name", None) or getattr(user, "email", "Admin")
    reason = str((body or {}).get("reason") or "Verification failed / Invalid details.")
    try:
        updated = await approval_engine.reject_request(request_id, admin_name=admin_name, reason=reason)
        try:
            import asyncio
            p_id = str(updated.get("partnerId") or "")
            p_doc = await database.find_one("partner_profiles", {"$or": [{"_id": p_id}, {"partnerId": p_id}]}) or {}
            p_email = str(p_doc.get("email") or "").strip().lower()
            if p_email and "@" in p_email:
                from app.core.email_service import send_partner_approval_status_email
                asyncio.create_task(
                    send_partner_approval_status_email(
                        partner_email=p_email,
                        business_name=str(p_doc.get("businessName") or p_doc.get("storeName") or "Partner Store"),
                        request_type=str(updated.get("requestType") or "profile_update"),
                        status="rejected",
                        reason=reason,
                    )
                )
        except Exception:
            pass
        return {"ok": True, "message": "Partner change request rejected.", "request": updated}
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


# =========================================================================
#  Phase 2 Rule 4: Admin Four-Eyes (Dual-Control) Authorization Endpoints
# =========================================================================

@router.get("/dual-control/pending")
async def list_pending_dual_control(
    user: User = Depends(require_roles(Role.admin, Role.super_admin)),
) -> dict:
    """Lists high-impact actions currently pending second admin approval."""
    from app.services.dual_control_service import dual_control_service
    requests = await dual_control_service.list_pending_requests()
    return {"ok": True, "count": len(requests), "requests": requests}


@router.post("/dual-control/request")
async def create_dual_control_ticket(
    body: dict,
    user: User = Depends(require_roles(Role.admin, Role.super_admin)),
) -> dict:
    """Creates a high-impact operation ticket (Four-Eyes Principle)."""
    from app.services.dual_control_service import dual_control_service
    action_type = str(body.get("actionType") or "").strip()
    reason = str(body.get("reason") or "").strip()
    payload = body.get("payload") or {}
    target_id = str(body.get("targetEntityId") or "").strip()

    if not action_type or not reason:
        raise HTTPException(status_code=400, detail="actionType and reason are required.")

    admin_name = getattr(user, "name", None) or getattr(user, "email", "Admin")
    ticket = await dual_control_service.create_request(
        action_type=action_type,
        initiator_admin_id=user.id,
        initiator_admin_name=admin_name,
        payload=payload,
        reason=reason,
        target_entity_id=target_id,
    )
    return {"ok": True, "message": "Dual-control ticket created. Requires approval from a second admin.", "ticket": ticket}


@router.post("/dual-control/{request_id}/approve")
async def approve_dual_control_ticket(
    request_id: str,
    user: User = Depends(require_roles(Role.admin, Role.super_admin)),
) -> dict:
    """Approves a high-impact operation ticket. Rejects self-approval by initiator."""
    from app.services.dual_control_service import dual_control_service
    admin_name = getattr(user, "name", None) or getattr(user, "email", "Admin")
    approved = await dual_control_service.approve_request(
        request_id=request_id,
        approver_admin_id=user.id,
        approver_admin_name=admin_name,
    )
    return {"ok": True, "message": "Dual-control ticket successfully approved and executed.", "ticket": approved}


@router.post("/dual-control/{request_id}/reject")
async def reject_dual_control_ticket(
    request_id: str,
    body: Optional[dict] = None,
    user: User = Depends(require_roles(Role.admin, Role.super_admin)),
) -> dict:
    """Rejects a dual-control ticket."""
    from app.services.dual_control_service import dual_control_service
    admin_name = getattr(user, "name", None) or getattr(user, "email", "Admin")
    reason = str((body or {}).get("reason") or "Declined by second admin.")
    rejected = await dual_control_service.reject_request(
        request_id=request_id,
        rejector_admin_id=user.id,
        rejector_admin_name=admin_name,
        rejection_reason=reason,
    )
    return {"ok": True, "message": "Dual-control ticket rejected.", "ticket": rejected}


# =========================================================================
#  Phase 2 Rule 5: DPDP Act 2023 Compliance & Data Retention Maintenance
# =========================================================================

@router.post("/dpdp/anonymize-batch")
async def run_dpdp_anonymization(
    body: Optional[dict] = None,
    user: User = Depends(require_roles(Role.super_admin)),
) -> dict:
    """Runs automated PII scrubbing on delivered orders older than retention threshold (default 180 days)."""
    from app.services.dpdp_anonymization_service import dpdp_anonymization_service
    retention_days = int((body or {}).get("retentionDays") or 180)
    result = await dpdp_anonymization_service.run_batch_anonymization(retention_days=retention_days)
    return {"ok": True, "result": result}


@router.get("/treasury/verify-health")
async def verify_treasury_health_alias(
    user: User = Depends(require_roles(Role.admin)),
) -> dict:
    """Live treasury audit: validates zero-loss double-entry balance across all orders."""
    from app.db.reconciliation_repository import reconciliation_repository
    return await reconciliation_repository.verify_treasury_health()


# ─── Anti-Fraud & Security Review Desk ──────────────────────────────────────────

@router.get("/fraud-reports")
async def admin_list_fraud_reports(
    status: Optional[str] = Query(None),
    user: User = Depends(require_roles(Role.admin)),
) -> List[Dict[str, Any]]:
    """Admin: List all submitted fraud incident reports."""
    try:
        query: Dict[str, Any] = {}
        if status and status.lower() != "all":
            query["status"] = status.lower()
        docs = await database.find_many("fraud_reports", query)
        docs = docs or []
        docs.sort(key=lambda x: str(x.get("createdAt", "")), reverse=True)
        return docs
    except Exception as err:
        logger.warning(f"Error fetching admin fraud reports: {err}")
        return []


@router.patch("/fraud-reports/{report_id}")
async def admin_update_fraud_report(
    report_id: str,
    payload: Dict[str, Any] = Body(...),
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Admin: Update status and notes on a fraud report."""
    changes = {
        **payload,
        "updatedAt": now_iso(),
    }
    updated = await database.update("fraud_reports", {"_id": report_id}, changes)
    if not updated:
        updated = await database.update("fraud_reports", {"id": report_id}, changes)
    if not updated:
        raise HTTPException(status_code=404, detail="Fraud report not found.")
    return {"ok": True, "ticketId": report_id, "updated": changes}


@router.delete("/fraud-reports/{report_id}")
async def admin_delete_fraud_report(
    report_id: str,
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Admin: Delete a fraud report."""
    res = await database.delete_one("fraud_reports", {"_id": report_id})
    if not res:
        res = await database.delete_one("fraud_reports", {"id": report_id})
    return {"ok": True, "deleted": report_id}


# ============================================================================
# CAREERS & OPEN POSITIONS ADMIN CMS
# ============================================================================

@router.get("/careers/jobs")
async def admin_list_careers_jobs(
    user: User = Depends(require_roles(Role.admin)),
) -> List[Dict[str, Any]]:
    """Admin: List all job postings with live applicant counts."""
    try:
        roles = await database.find_many("careers_jobs") or []
        apps = await database.find_many("job_applications") or []
        counts: Dict[str, int] = {}
        for app_doc in apps:
            rid = str(app_doc.get("roleId") or "").strip().lower()
            rtitle = str(app_doc.get("roleTitle") or "").strip().lower()
            if rid:
                counts[rid] = counts.get(rid, 0) + 1
            if rtitle:
                counts[f"title:{rtitle}"] = counts.get(f"title:{rtitle}", 0) + 1

        enriched: List[Dict[str, Any]] = []
        for role in roles:
            item = dict(role)
            rid = str(item.get("id") or item.get("_id") or "").strip().lower()
            rtitle = str(item.get("title") or "").strip().lower()
            item["applicantsCount"] = max(
                counts.get(rid, 0),
                counts.get(f"title:{rtitle}", 0),
            )
            enriched.append(item)
        enriched.sort(key=lambda x: (int(x.get("priority") or 99), str(x.get("createdAt") or "")))
        return enriched
    except Exception as e:
        logger.warning(f"Error fetching admin career jobs: {e}")
        return []


def _slugify_career_job_title(raw_slug: Optional[str], title: str) -> str:
    import re
    base = (raw_slug or "").strip() or (title or "").strip() or "role"
    cleaned = re.sub(r"[^a-z0-9]+", "-", base.lower()).strip("-")
    return cleaned or "role"


def _clean_str_list(raw: Any) -> List[str]:
    if not isinstance(raw, list):
        return []
    return [str(x).strip() for x in raw if str(x).strip()]


async def _ensure_unique_career_slug(candidate: str, exclude_job_id: Optional[str] = None) -> str:
    existing = await database.find_many("careers_jobs") or []
    taken = {
        _slugify_career_job_title(doc.get("slug"), str(doc.get("title") or ""))
        for doc in existing
        if doc.get("_id") != exclude_job_id and doc.get("id") != exclude_job_id
    }
    if candidate not in taken:
        return candidate
    suffix = 2
    while f"{candidate}-{suffix}" in taken:
        suffix += 1
    return f"{candidate}-{suffix}"


@router.post("/careers/jobs", status_code=201)
async def admin_create_career_job(
    payload: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Admin: Create a detailed job opening with requirements, skills & compensation."""
    title = str(payload.get("title") or "Open Role").strip()
    base_slug = _slugify_career_job_title(payload.get("slug"), title)
    slug = await _ensure_unique_career_slug(base_slug)
    job_id = str(payload.get("id") or f"job-{slug[:40]}").strip()

    doc = {
        "_id": job_id,
        "id": job_id,
        "slug": slug,
        "title": title,
        "department": str(payload.get("department") or "Engineering").strip(),
        "location": str(payload.get("location") or "Kasganj / Remote").strip(),
        "workMode": str(payload.get("workMode") or "On-site").strip(),
        "type": str(payload.get("type") or "Full-Time").strip(),
        "openingsCount": max(1, int(payload.get("openingsCount") or 1)),
        "experience": str(payload.get("experience") or "1–3 Years").strip(),
        "qualification": str(payload.get("qualification") or "").strip(),
        "salaryRange": str(payload.get("salaryRange") or "").strip(),
        "salaryMin": float(payload["salaryMin"]) if payload.get("salaryMin") not in (None, "") else None,
        "salaryMax": float(payload["salaryMax"]) if payload.get("salaryMax") not in (None, "") else None,
        "applicationDeadline": str(payload.get("applicationDeadline") or "").strip(),
        "applyUrl": str(payload.get("applyUrl") or "").strip(),
        "hiringManager": str(payload.get("hiringManager") or "").strip(),
        "skills": _clean_str_list(payload.get("skills")),
        "requirements": _clean_str_list(payload.get("requirements")),
        "responsibilities": _clean_str_list(payload.get("responsibilities")),
        "benefits": _clean_str_list(payload.get("benefits")),
        "desc": str(payload.get("desc") or "").strip(),
        "priority": int(payload.get("priority") or 1),
        "isActive": bool(payload.get("isActive", True)),
        "createdAt": now_iso(),
        "updatedAt": now_iso(),
    }
    await database.insert("careers_jobs", doc)
    return {"ok": True, "job": doc}


@router.put("/careers/jobs/{job_id}")
async def admin_update_career_job(
    job_id: str,
    payload: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Admin: Update an existing job opening with full requirements & compensation."""
    changes = dict(payload)
    if "title" in changes or "slug" in changes:
        existing = await database.find_one("careers_jobs", {"_id": job_id}) or await database.find_one("careers_jobs", {"id": job_id}) or {}
        next_title = str(changes.get("title") or existing.get("title") or "role")
        base_slug = _slugify_career_job_title(changes.get("slug") or existing.get("slug"), next_title)
        changes["slug"] = await _ensure_unique_career_slug(base_slug, exclude_job_id=job_id)
    for list_field in ("skills", "requirements", "responsibilities", "benefits"):
        if list_field in changes:
            changes[list_field] = _clean_str_list(changes[list_field])
    if "openingsCount" in changes:
        changes["openingsCount"] = max(1, int(changes["openingsCount"] or 1))
    changes["updatedAt"] = now_iso()
    updated = await database.update("careers_jobs", {"_id": job_id}, changes)
    if not updated:
        updated = await database.update("careers_jobs", {"id": job_id}, changes)
    if not updated:
        raise HTTPException(status_code=404, detail="Job opening not found.")
    return {"ok": True, "jobId": job_id, "updated": changes}


@router.delete("/careers/jobs/{job_id}")
async def admin_delete_career_job(
    job_id: str,
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Admin: Delete a job opening."""
    res = await database.delete_one("careers_jobs", {"_id": job_id})
    if not res:
        res = await database.delete_one("careers_jobs", {"id": job_id})
    return {"ok": True, "deleted": job_id}


# ============================================================================
# JOB APPLICATIONS ADMIN DESK
# ============================================================================

@router.get("/careers/applications")
async def admin_list_job_applications(
    status: Optional[str] = Query(None),
    user: User = Depends(require_roles(Role.admin)),
) -> List[Dict[str, Any]]:
    """Admin: List candidate job applications."""
    try:
        query: Dict[str, Any] = {}
        if status and status.lower() != "all":
            query["status"] = status.lower()
        docs = await database.find_many("job_applications", query)
        docs = docs or []
        docs.sort(key=lambda x: str(x.get("createdAt", "")), reverse=True)
        return docs
    except Exception as e:
        logger.warning(f"Error fetching admin job applications: {e}")
        return []


@router.patch("/careers/applications/{app_id}")
async def admin_update_job_application(
    app_id: str,
    payload: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Admin: Update status and interview/evaluation notes for an application."""
    changes = {
        **payload,
        "updatedAt": now_iso(),
    }
    updated = await database.update("job_applications", {"_id": app_id}, changes)
    if not updated:
        updated = await database.update("job_applications", {"id": app_id}, changes)
    if not updated:
        raise HTTPException(status_code=404, detail="Application not found.")
    return {"ok": True, "applicationId": app_id, "updated": changes}


@router.delete("/careers/applications/{app_id}")
async def admin_delete_job_application(
    app_id: str,
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Admin: Delete an application docket."""
    res = await database.delete_one("job_applications", {"_id": app_id})
    if not res:
        res = await database.delete_one("job_applications", {"id": app_id})
    return {"ok": True, "deleted": app_id}


# ============================================================================
# CONTACT INQUIRIES & CONSULTATIONS ADMIN DESK
# ============================================================================

@router.get("/contact-inquiries")
async def admin_list_contact_inquiries(
    status: Optional[str] = Query(None),
    user: User = Depends(require_roles(Role.admin)),
) -> List[Dict[str, Any]]:
    """Admin: List all public contact inquiries and consultation requests."""
    try:
        query: Dict[str, Any] = {}
        if status and status.lower() != "all":
            query["status"] = status.lower()
        docs = await database.find_many("contact_inquiries", query)
        docs = docs or []
        docs.sort(key=lambda x: str(x.get("createdAt", "")), reverse=True)
        return docs
    except Exception as e:
        logger.warning(f"Error fetching admin contact inquiries: {e}")
        return []


@router.patch("/contact-inquiries/{inquiry_id}")
async def admin_update_contact_inquiry(
    inquiry_id: str,
    payload: Dict[str, Any],
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Admin: Update status and response notes on an inquiry."""
    changes = {
        **payload,
        "updatedAt": now_iso(),
    }
    updated = await database.update("contact_inquiries", {"_id": inquiry_id}, changes)
    if not updated:
        updated = await database.update("contact_inquiries", {"id": inquiry_id}, changes)
    if not updated:
        raise HTTPException(status_code=404, detail="Inquiry not found.")
    return {"ok": True, "inquiryId": inquiry_id, "updated": changes}


@router.delete("/contact-inquiries/{inquiry_id}")
async def admin_delete_contact_inquiry(
    inquiry_id: str,
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Admin: Delete an inquiry docket."""
    res = await database.delete_one("contact_inquiries", {"_id": inquiry_id})
    if not res:
        res = await database.delete_one("contact_inquiries", {"id": inquiry_id})
    return {"ok": True, "deleted": inquiry_id}


# ============================================================================
# UNIFIED WEBSITE & ONBOARDING LEADS HUB + PIPELINE + COOKIE CONSENT AUDIT
# ============================================================================

from app.core.whatsapp_service import whatsapp_service  # noqa: E402
from app.services.leads_analytics_service import (  # noqa: E402
    LEAD_CATEGORY_LABELS as _CATEGORY_LABELS,
    LEAD_COLLECTION_WHITELIST as _LEAD_COLLECTION_WHITELIST,
    build_leads_command_dataset,
    classify_contact_inquiry_category as _classify_contact_inquiry_category,
    classify_status_bucket as _classify_lead_status_bucket,
    find_lead_document as _find_lead_doc,
    get_lead_360_detail,
    get_leads_kpi_drilldown,
    normalize_lead_record as _normalize_lead_record,
)


async def _emit_lead_event(lead_id: str, action: str, extra: Optional[Dict[str, Any]] = None) -> None:
    try:
        from app.services.socket_service import sio

        await sio.emit(
            "lead:updated",
            {"leadId": lead_id, "action": action, **(extra or {})},
            room="admins",
        )
    except Exception:
        pass


@router.get("/leads")
async def admin_list_unified_leads(
    category: Optional[str] = Query("all"),
    status: Optional[str] = Query("all"),
    search: Optional[str] = Query(None),
    timeframe: Optional[str] = Query("all"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    status_bucket: Optional[str] = Query("all"),
    city: Optional[str] = Query("all"),
    assigned_to: Optional[str] = Query("all"),
    callback_only: bool = Query(False),
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Admin: Unified category-wise leads hub aggregated across all public website & onboarding forms."""
    cmd = await build_leads_command_dataset(
        timeframe=timeframe or "all",
        date_from=date_from,
        date_to=date_to,
        category=category or "all",
        status_bucket=status_bucket or "all",
        status=status or "all",
        city=city or "all",
        assigned_to=assigned_to or "all",
        callback_only=callback_only,
        q=search or "",
    )
    items = cmd["items"]
    return {
        "leads": items,
        "total": cmd["summary"]["allTimeTotal"],
        "filteredTotal": len(items),
        "categoryCounts": cmd["categoryCounts"],
        "categories": cmd["categories"],
        "summary": cmd["summary"],
        "todayIst": cmd["todayIst"],
    }


@router.get("/leads/command")
async def admin_leads_command(
    timeframe: str = Query("all"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    category: str = Query("all"),
    status_bucket: str = Query("all"),
    status: str = Query("all"),
    city: str = Query("all"),
    assigned_to: str = Query("all"),
    callback_only: bool = Query(False),
    q: str = Query(""),
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Admin: Eyris Leads Command dataset with IST Today/Pending/Success KPIs, charts & filters."""
    return await build_leads_command_dataset(
        timeframe=timeframe,
        date_from=date_from,
        date_to=date_to,
        category=category,
        status_bucket=status_bucket,
        status=status,
        city=city,
        assigned_to=assigned_to,
        callback_only=callback_only,
        q=q,
    )


@router.get("/leads/kpi/{kpi_key}")
async def admin_leads_kpi_detail(
    kpi_key: str,
    timeframe: str = Query("all"),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    category: str = Query("all"),
    status_bucket: str = Query("all"),
    status: str = Query("all"),
    city: str = Query("all"),
    assigned_to: str = Query("all"),
    callback_only: bool = Query(False),
    q: str = Query(""),
    limit: int = Query(300, ge=1, le=500),
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Admin: Dedicated KPI drill-down dataset for any of the 6 Leads KPIs."""
    try:
        return await get_leads_kpi_drilldown(
            kpi_key,
            timeframe=timeframe,
            date_from=date_from,
            date_to=date_to,
            category=category,
            status_bucket=status_bucket,
            status=status,
            city=city,
            assigned_to=assigned_to,
            callback_only=callback_only,
            q=q,
            limit=limit,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/leads/detail/{source_collection}/{lead_id}")
async def admin_lead_detail_360(
    source_collection: str,
    lead_id: str,
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Admin: Full Lead 360 detail with structured form answers, follow-up timeline & linked accounts."""
    if source_collection not in _LEAD_COLLECTION_WHITELIST:
        raise HTTPException(status_code=400, detail="Unsupported lead source collection.")
    detail = await get_lead_360_detail(source_collection, lead_id)
    if not detail:
        raise HTTPException(status_code=404, detail="Lead record not found.")
    return detail


@router.post("/leads/manual", status_code=201)
async def admin_create_manual_lead(
    payload: Dict[str, Any] = Body(...),
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Admin: Log a direct phone, WhatsApp, or walk-in inbound lead into `admin_leads`."""
    full_name = str(payload.get("fullName") or "").strip()
    if len(full_name) < 2:
        raise HTTPException(status_code=400, detail="Full name / Business name is required.")

    raw_cat = str(payload.get("category") or "direct_lead").strip().lower()
    category = raw_cat if raw_cat in _CATEGORY_LABELS else "direct_lead"
    raw_status = str(payload.get("status") or "new").strip().lower() or "new"
    actor = await _actor(user)
    ts = now_iso()
    lead_id = f"QP-LEAD-{uuid.uuid4().hex[:6].upper()}"

    doc: Dict[str, Any] = {
        "_id": lead_id,
        "id": lead_id,
        "sourceCollection": "admin_leads",
        "category": category,
        "subCategory": str(payload.get("subCategory") or "Direct Entry").strip(),
        "fullName": full_name,
        "phone": str(payload.get("phone") or "").strip(),
        "email": str(payload.get("email") or "").strip(),
        "city": str(payload.get("city") or "Kasganj").strip(),
        "subject": str(payload.get("subject") or "Direct Inbound Inquiry").strip(),
        "message": str(payload.get("message") or "").strip(),
        "priority": str(payload.get("priority") or "normal").strip().lower(),
        "assignedTo": str(payload.get("assignedTo") or actor).strip(),
        "assignedToName": str(payload.get("assignedToName") or payload.get("assignedTo") or actor).strip(),
        "nextFollowUpAt": str(payload.get("nextFollowUpAt") or "").strip(),
        "isConsultation": bool(payload.get("isConsultation")),
        "consentAccepted": True,
        "status": raw_status,
        "adminNotes": str(payload.get("adminNotes") or "").strip(),
        "followUpHistory": [
            {
                "id": f"fup-{uuid.uuid4().hex[:8]}",
                "type": "created",
                "fromStatus": "",
                "toStatus": raw_status,
                "note": str(payload.get("subject") or payload.get("message") or "Manual lead created from Admin Console").strip(),
                "actor": actor,
                "at": ts,
            }
        ],
        "createdBy": actor,
        "createdAt": ts,
        "updatedAt": ts,
        "updatedBy": actor,
    }
    await database.insert_one("admin_leads", doc)
    await audit_repository.log(actor, "lead.create_manual", lead_id, {"category": category, "status": raw_status})
    await _emit_lead_event(lead_id, "created", {"sourceCollection": "admin_leads"})
    return {"ok": True, "lead": _normalize_lead_record(doc, "admin_leads")}


@router.patch("/leads/{source_collection}/{lead_id}")
async def admin_update_unified_lead(
    source_collection: str,
    lead_id: str,
    payload: Dict[str, Any] = Body(...),
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Admin: Update status, assignee, priority, follow-up date & internal notes with audit timeline."""
    if source_collection not in _LEAD_COLLECTION_WHITELIST:
        raise HTTPException(status_code=400, detail="Unsupported lead source collection.")

    existing = await _find_lead_doc(source_collection, lead_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Lead record not found.")

    actor = await _actor(user)
    ts = now_iso()
    prev_status = str(existing.get("status") or "new").lower()
    next_status = str(payload.get("status") or prev_status).strip().lower()
    follow_up_note = str(payload.get("followUpNote") or "").strip()
    admin_notes = payload.get("adminNotes")

    changes: Dict[str, Any] = {
        "updatedAt": ts,
        "updatedBy": actor,
    }
    allowed_fields = (
        "status",
        "adminNotes",
        "assignedTo",
        "assignedToName",
        "priority",
        "nextFollowUpAt",
        "city",
        "phone",
        "email",
        "fullName",
        "isConsultation",
    )
    for k in allowed_fields:
        if k in payload and payload[k] is not None:
            changes[k] = payload[k]

    if "status" in changes:
        changes["status"] = next_status
        bucket = _classify_lead_status_bucket(next_status)
        if bucket == "in_progress":
            changes["lastContactedAt"] = ts
        elif bucket == "success":
            changes["lastContactedAt"] = existing.get("lastContactedAt") or ts
            changes["resolvedAt"] = ts
            if next_status in {"converted", "contract_active", "onboarded", "hired"}:
                changes["convertedAt"] = ts

    history = list(existing.get("followUpHistory") or [])
    note_summary = follow_up_note
    if not note_summary and admin_notes is not None and str(admin_notes).strip() != str(existing.get("adminNotes") or "").strip():
        note_summary = str(admin_notes).strip()
    if next_status != prev_status or note_summary or payload.get("assignedToName"):
        history_entry: Dict[str, Any] = {
            "id": f"fup-{uuid.uuid4().hex[:8]}",
            "type": "status_change" if next_status != prev_status else "note",
            "fromStatus": prev_status,
            "toStatus": next_status,
            "note": note_summary or f"Status updated from {prev_status} to {next_status}",
            "actor": actor,
            "at": ts,
        }
        if payload.get("assignedToName"):
            history_entry["assignedTo"] = str(payload["assignedToName"])
        history.insert(0, history_entry)
        changes["followUpHistory"] = history[:60]

    filter_key = {"_id": existing["_id"]} if existing.get("_id") is not None else {"id": lead_id}
    updated = await database.update(source_collection, filter_key, changes)
    if not updated:
        updated = await database.update(source_collection, {"id": lead_id}, changes)
    if not updated and source_collection == "b2b_partners":
        updated = await database.update(source_collection, {"b2bId": lead_id}, changes)
    if not updated:
        raise HTTPException(status_code=404, detail="Lead record not found.")

    fresh_doc = await _find_lead_doc(source_collection, lead_id) or {**existing, **changes}
    await audit_repository.log(
        actor,
        "lead.update",
        lead_id,
        {"sourceCollection": source_collection, "fromStatus": prev_status, "toStatus": next_status},
    )
    await _emit_lead_event(lead_id, "updated", {"sourceCollection": source_collection, "status": next_status})

    return {
        "ok": True,
        "id": lead_id,
        "sourceCollection": source_collection,
        "updated": changes,
        "lead": _normalize_lead_record(fresh_doc, source_collection),
    }


@router.post("/leads/{source_collection}/{lead_id}/send-whatsapp")
async def admin_send_lead_whatsapp(
    source_collection: str,
    lead_id: str,
    payload: Dict[str, Any] = Body(...),
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Admin: Dispatch WhatsApp follow-up to lead contact & log outreach in Lead 360 timeline."""
    if source_collection not in _LEAD_COLLECTION_WHITELIST:
        raise HTTPException(status_code=400, detail="Unsupported lead source collection.")

    doc = await _find_lead_doc(source_collection, lead_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Lead record not found.")

    norm = _normalize_lead_record(doc, source_collection)
    phone = str(payload.get("phone") or norm.get("phone") or "").strip()
    if not phone:
        raise HTTPException(status_code=400, detail="Lead phone number is missing.")

    message = str(payload.get("message") or norm.get("defaultWhatsappText") or "").strip()
    if not message:
        raise HTTPException(status_code=400, detail="WhatsApp message cannot be empty.")

    title = str(payload.get("title") or "QuickPress Inquiry Update").strip()
    ok, msg_id, err = await whatsapp_service.send_admin_message(
        phone=phone,
        recipient_name=str(norm.get("fullName") or "Lead"),
        template_name="quickpress_announcement",
        message_body=message,
        order_id=lead_id,
        title=title,
    )
    if not ok:
        raise HTTPException(status_code=502, detail=err or "WhatsApp dispatch failed.")

    actor = await _actor(user)
    ts = now_iso()
    prev_status = str(norm.get("status") or "new").lower()
    auto_advance = bool(payload.get("markContacted", True)) and _classify_lead_status_bucket(prev_status) == "pending"
    next_status = "contacted" if auto_advance else prev_status

    history = list(doc.get("followUpHistory") or [])
    history.insert(0, {
        "id": f"fup-{uuid.uuid4().hex[:8]}",
        "type": "whatsapp",
        "fromStatus": prev_status,
        "toStatus": next_status,
        "note": f"WhatsApp Sent: {message}",
        "messageId": msg_id or "",
        "actor": actor,
        "at": ts,
    })

    changes: Dict[str, Any] = {
        "whatsappCount": int(doc.get("whatsappCount") or 0) + 1,
        "lastContactedAt": ts,
        "followUpHistory": history[:60],
        "updatedAt": ts,
        "updatedBy": actor,
    }
    if auto_advance:
        changes["status"] = next_status

    filter_key = {"_id": doc["_id"]} if doc.get("_id") is not None else {"id": lead_id}
    await database.update(source_collection, filter_key, changes)
    await audit_repository.log(actor, "lead.whatsapp", lead_id, {"sourceCollection": source_collection, "status": next_status})
    await _emit_lead_event(lead_id, "whatsapp_sent", {"sourceCollection": source_collection, "status": next_status})

    fresh_doc = await _find_lead_doc(source_collection, lead_id) or {**doc, **changes}
    return {
        "ok": True,
        "messageId": msg_id,
        "phone": phone,
        "lead": _normalize_lead_record(fresh_doc, source_collection),
    }


@router.delete("/leads/{source_collection}/{lead_id}")
async def admin_delete_unified_lead(
    source_collection: str,
    lead_id: str,
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Admin: Delete a lead docket from its source collection."""
    if source_collection not in _LEAD_COLLECTION_WHITELIST:
        raise HTTPException(status_code=400, detail="Unsupported lead source collection.")

    res = await database.delete_one(source_collection, {"_id": lead_id})
    if not res:
        res = await database.delete_one(source_collection, {"id": lead_id})
    if not res and source_collection == "b2b_partners":
        res = await database.delete_one(source_collection, {"b2bId": lead_id})

    actor = await _actor(user)
    await audit_repository.log(actor, "lead.delete", lead_id, {"sourceCollection": source_collection})
    await _emit_lead_event(lead_id, "deleted", {"sourceCollection": source_collection})
    return {"ok": True, "deleted": lead_id, "sourceCollection": source_collection}


@router.get("/cookie-consents")
async def admin_list_cookie_consents(
    user: User = Depends(require_roles(Role.admin)),
) -> Dict[str, Any]:
    """Admin: Audit log of website visitor cookie consent preferences."""
    try:
        docs = await database.find_many("cookie_consents", {}) or []
    except Exception as e:
        logger.warning(f"Error fetching cookie consents: {e}")
        docs = []

    docs.sort(key=lambda x: str(x.get("createdAt", "")), reverse=True)
    total = len(docs)
    accepted_all = sum(1 for d in docs if d.get("consentStatus") == "accepted_all")
    rejected_non_essential = sum(1 for d in docs if d.get("consentStatus") == "rejected_non_essential")
    custom_prefs = sum(1 for d in docs if d.get("consentStatus") == "custom_preferences")
    analytics_granted = sum(1 for d in docs if d.get("analytics") is True)

    return {
        "consents": docs[:200],
        "summary": {
            "total": total,
            "acceptedAll": accepted_all,
            "rejectedNonEssential": rejected_non_essential,
            "customPreferences": custom_prefs,
            "analyticsOptInRate": round((analytics_granted / total) * 100, 1) if total > 0 else 0.0,
        },
    }









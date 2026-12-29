"""Order Notification Dispatcher — Real-time in-app notifications for QuickPress.

Dispatches notifications across all roles (Customer, Partner, Rider, Admin)
upon order creation and lifecycle status transitions.
"""

from __future__ import annotations

import asyncio
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from app.db.client import database
from app.models.notification import CATEGORY_BY_KIND


def category_for(kind: str) -> str:
    return CATEGORY_BY_KIND.get(kind, "order")


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


async def _dispatch_external_pushes(
    recipient_id: str,
    *,
    title: str,
    body: str,
    deep_link: str,
    data: Dict[str, Any],
    role: str = "customer",
) -> None:
    """Dispatches OneSignal, FCM, and Native WebPush concurrently without blocking or crashing."""
    if not recipient_id:
        return

    async def _safe_onesignal():
        try:
            from app.core.onesignal import send_onesignal_notification
            await send_onesignal_notification(
                recipient_id,
                title=title,
                body=body,
                data=data,
                url=deep_link,
            )
        except Exception:
            pass

    async def _safe_fcm():
        try:
            from app.core.fcm import send_fcm_push
            await send_fcm_push(
                recipient_id,
                title=title,
                body=body,
                data=data,
                role=role,
            )
        except Exception:
            pass

    async def _safe_webpush():
        try:
            from app.core.webpush import send_native_webpush
            await send_native_webpush(
                recipient_id,
                title=title,
                body=body,
                data=data,
            )
        except Exception:
            pass

    await asyncio.gather(_safe_onesignal(), _safe_fcm(), _safe_webpush(), return_exceptions=True)


async def send_customer_notification(
    user_id: str,
    *,
    kind: str,
    title: str,
    description: str = "",
    order_id: Optional[str] = None,
    order_code: Optional[str] = None,
) -> Dict[str, Any]:
    """Insert an in-app notification and trigger concurrent real FCM push for the customer."""
    if not user_id:
        return {}
    doc = {
        "_id": f"ntf-{uuid.uuid4().hex[:16]}",
        "user_id": str(user_id),
        "role": "customer",
        "kind": kind,
        "category": category_for(kind) if kind else "order",
        "title": title,
        "description": description,
        "created_at": _now_iso(),
        "read": False,
        "read_at": None,
        "order_id": order_id,
        "order_code": order_code,
    }
    await database.collection("notifications").insert_one(doc)

    deep_link = f"/track/{order_id}" if order_id else "/history"
    await _dispatch_external_pushes(
        user_id,
        title=title,
        body=description,
        deep_link=deep_link,
        data={"orderId": str(order_id or ""), "orderCode": str(order_code or ""), "url": deep_link, "kind": kind},
        role="customer",
    )

    return doc


async def send_partner_notification(
    partner_id: str,
    *,
    title: str,
    description: str = "",
    kind: str = "order",
    category: Optional[str] = None,
    order_id: Optional[str] = None,
    order_code: Optional[str] = None,
    extra_data: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    """Insert an in-app notification and trigger concurrent real FCM push & realtime Socket for the partner."""
    if not partner_id:
        return {}
    now = _now_iso()
    p_str = str(partner_id).strip()
    effective_category = category or ("order" if "order" in kind else "wallet" if "payout" in kind else "system")

    # Resolve linked user_id if this is a partner profile ID
    linked_user_id = ""
    try:
        profile = await database.find_one("partner_profiles", {"$or": [{"_id": p_str}, {"partnerId": p_str}]})
        if profile and profile.get("userId"):
            linked_user_id = str(profile["userId"])
    except Exception:
        pass

    doc = {
        "_id": f"pntf-{uuid.uuid4().hex[:16]}",
        "user_id": p_str,
        "accountId": p_str,
        "partner_id": p_str,
        "partnerId": p_str,
        "linked_user_id": linked_user_id,
        "role": "partner",
        "kind": kind,
        "category": effective_category,
        "title": title,
        "description": description,
        "message": description,
        "created_at": now,
        "createdAt": now,
        "read": False,
        "read_at": None,
        "order_id": order_id,
        "orderId": order_id,
        "order_code": order_code,
        "orderCode": order_code,
    }
    await database.collection("notifications").insert_one(doc)

    # Real-time Socket.IO emission to partner console
    try:
        from app.services.socket_service import sio, EVENT_NOTIFICATION_CREATED
        socket_payload = {
            "id": doc["_id"],
            "title": title,
            "body": description,
            "description": description,
            "message": description,
            "date": now,
            "time": "Just now",
            "read": False,
            "kind": kind,
            "category": effective_category,
            "orderId": order_id,
            "orderCode": order_code,
        }
        await sio.emit(EVENT_NOTIFICATION_CREATED, socket_payload, room=f"partner:{p_str}")
        await sio.emit("notification:created", socket_payload, room=f"partner:{p_str}")
        if p_str.upper().startswith("PRT-"):
            raw_num = p_str[4:]
            await sio.emit(EVENT_NOTIFICATION_CREATED, socket_payload, room=f"partner:{raw_num}")
            await sio.emit("notification:created", socket_payload, room=f"partner:{raw_num}")
        if linked_user_id:
            await sio.emit(EVENT_NOTIFICATION_CREATED, socket_payload, room=f"user:{linked_user_id}")
            await sio.emit("notification:created", socket_payload, room=f"user:{linked_user_id}")
        await sio.emit(EVENT_NOTIFICATION_CREATED, socket_payload, room="partners")
        await sio.emit("notification:created", socket_payload, room="partners")
    except Exception:
        pass

    is_new_partner_order = kind == "order-new" or str((extra_data or {}).get("type") or "").lower() in (
        "order.created",
        "order-new",
    )
    if is_new_partner_order:
        focus_ref = str(order_code or order_id or "").strip()
        deep_link = f"/orders?tab=new&focusOrder={focus_ref}" if focus_ref else "/orders?tab=new"
    else:
        deep_link = f"/orders/{order_id}" if order_id else "/orders"
    push_data: Dict[str, Any] = {
        "orderId": str(order_id or ""),
        "orderCode": str(order_code or ""),
        "url": deep_link,
        "role": "partner",
        "kind": kind,
        **(extra_data or {}),
    }
    await _dispatch_external_pushes(
        p_str,
        title=title,
        body=description,
        deep_link=deep_link,
        data=push_data,
        role="partner",
    )
    if linked_user_id and linked_user_id != p_str:
        await _dispatch_external_pushes(
            linked_user_id,
            title=title,
            body=description,
            deep_link=deep_link,
            data=push_data,
            role="partner",
        )

    return doc


async def send_rider_notification(
    rider_id: str,
    *,
    title: str,
    message: str = "",
    order_id: Optional[str] = None,
    order_code: Optional[str] = None,
    kind: str = "rider-assigned",
    extra_data: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    """Insert an in-app notification and trigger real FCM push for the assigned rider."""
    if not rider_id:
        return {}
    now = _now_iso()
    time_str = datetime.now(timezone.utc).strftime("%I:%M %p")
    doc = {
        "_id": f"rntf-{uuid.uuid4().hex[:16]}",
        "accountId": str(rider_id),
        "riderId": str(rider_id),
        "kind": kind,
        "title": title,
        "message": message,
        "description": message,
        "date": now,
        "time": time_str,
        "read": False,
        "orderId": order_id,
        "orderCode": order_code,
    }
    await database.collection("rider_notifications").insert_one(doc)
    await database.collection("notifications").insert_one(
        {
            "_id": doc["_id"],
            "user_id": str(rider_id),
            "role": "rider",
            "kind": kind,
            "category": "order",
            "title": title,
            "description": message,
            "created_at": now,
            "read": False,
            "order_id": order_id,
            "order_code": order_code,
        }
    )

    deep_link = f"/deliveries/{order_id}" if order_id else "/deliveries"
    rider_push_data: Dict[str, Any] = {
        "orderId": str(order_id or ""),
        "orderCode": str(order_code or ""),
        "url": deep_link,
        "role": "rider",
        "kind": kind,
        **(extra_data or {}),
    }
    await _dispatch_external_pushes(
        rider_id,
        title=title,
        body=message,
        deep_link=deep_link,
        data=rider_push_data,
        role="rider",
    )

    return doc


async def send_admin_notification(
    *,
    title: str,
    description: str = "",
    order_id: Optional[str] = None,
    order_code: Optional[str] = None,
) -> Dict[str, Any]:
    """Insert an admin alert notification."""
    now = _now_iso()
    doc = {
        "_id": f"antf-{uuid.uuid4().hex[:16]}",
        "accountId": "admin",
        "role": "admin",
        "kind": "order",
        "title": title,
        "description": description,
        "createdAt": now,
        "created_at": now,
        "read": False,
        "orderId": order_id,
        "orderCode": order_code,
    }
    await database.collection("admin_notifications").insert_one(doc)
    return doc


async def dispatch_order_created_notifications(order: Dict[str, Any]) -> None:
    """Dispatches notifications across roles concurrently when an order is first placed."""
    try:
        user_id = str(order.get("userId") or (order.get("customer") or {}).get("id") or "")
        code = str(order.get("code") or order.get("_id") or "")
        order_id = str(order.get("_id") or "")
        totals = order.get("totals") or {}
        grand_total = totals.get("grandTotal") or 0
        customer = order.get("customer") or {}
        customer_name = customer.get("name") or "Customer"
        partner = order.get("partner") or {}
        partner_id = str(partner.get("id") or order.get("partner_id") or order.get("partnerId") or "")
        partner_name = str(partner.get("name") or "Store Partner")

        tasks = []
        # 1. Customer Notification (In-App)
        if user_id:
            tasks.append(
                send_customer_notification(
                    user_id,
                    kind="order-new",
                    title=f"Order #{code} Placed Successfully",
                    description=f"Your order of ₹{grand_total} has been confirmed. Waiting for {partner_name} to accept.",
                    order_id=order_id,
                    order_code=code,
                )
            )

        # 1.1 Customer Email & WhatsApp Dispatch
        customer_email = customer.get("email") or order.get("customerEmail")
        customer_phone = customer.get("phone") or order.get("customerPhone")
        if (not customer_email or not customer_phone) and user_id:
            try:
                user_doc = await database.find_one("users", {"_id": user_id}) or {}
                if not customer_email:
                    customer_email = user_doc.get("email")
                if not customer_phone:
                    customer_phone = user_doc.get("phone")
            except Exception:
                pass

        if customer_email:
            try:
                from app.core.email_service import send_order_confirmation_email
                order_copy = dict(order)
                order_copy["customerEmail"] = customer_email
                tasks.append(send_order_confirmation_email(order_copy))
            except Exception as eml_err:
                print(f"[Notifications] Error queueing confirmation email: {eml_err}")

        # 2. Partner Notification (Full rich payload for Zomato-style background ring & FullScreenIntent card)
        if partner_id:
            pickup_info = order.get("pickup") or {}
            addr_info = pickup_info.get("address") or order.get("pickupAddress") or order.get("address") or {}
            customer_area = ""
            if isinstance(addr_info, dict):
                customer_area = str(addr_info.get("line") or addr_info.get("formatted") or addr_info.get("address") or addr_info.get("city") or "")
            elif isinstance(addr_info, str):
                customer_area = addr_info
            items_list = order.get("items") or []
            total_pieces = sum(int(it.get("qty") or it.get("quantity") or 1) for it in items_list) if items_list else int(order.get("itemCount") or 1)
            tasks.append(
                send_partner_notification(
                    partner_id,
                    title=f"New Order #{code} Received!",
                    description=f"New laundry order of ₹{grand_total} from {customer_name}. Please accept or reject.",
                    kind="order-new",
                    order_id=order_id,
                    order_code=code,
                    extra_data={
                        "type": "order.created",
                        "kind": "order-new",
                        "amount": str(grand_total),
                        "customerName": str(customer_name),
                        "customerArea": customer_area,
                        "itemCount": str(total_pieces),
                        "serviceLabel": str(pickup_info.get("serviceLabel") or order.get("serviceLabel") or "Laundry Care"),
                        "pickupSlot": str(pickup_info.get("slot") or order.get("slot") or "Scheduled"),
                        "isExpress": "true" if (order.get("isExpress") or pickup_info.get("express")) else "false",
                        "ring_bell": "true",
                        "wake_screen": "true",
                    },
                )
            )

        # 3. Admin Notification
        tasks.append(
            send_admin_notification(
                title=f"New Order #{code} Placed",
                description=f"Customer {customer_name} placed order #{code} for ₹{grand_total} with {partner_name}.",
                order_id=order_id,
                order_code=code,
            )
        )

        await asyncio.gather(*tasks, return_exceptions=True)
    except Exception as e:
        # Notifications should never crash the main transaction
        print(f"[Notifications] Error dispatching order created: {e}")


async def _expand_stop_ring_targets(role: str, target_ids: List[str]) -> tuple[List[str], List[str]]:
    """Expand recipient IDs (linked userId, profile ID, and phone variants) for Socket.IO and FCM stop-ring fanout."""
    fcm_targets: List[str] = []
    seen_fcm: set[str] = set()
    rooms: List[str] = []
    seen_rooms: set[str] = set()

    def _add_fcm(val: Any) -> None:
        s = str(val or "").strip()
        if s and s not in seen_fcm:
            seen_fcm.add(s)
            fcm_targets.append(s)

    def _add_room(room: str) -> None:
        if room and room not in seen_rooms:
            seen_rooms.add(room)
            rooms.append(room)

    norm_role = "partner" if role == "partner" else "rider"
    for raw_id in target_ids:
        tid = str(raw_id or "").strip()
        if not tid:
            continue
        _add_fcm(tid)
        _add_room(f"{norm_role}:{tid}")
        if norm_role == "rider":
            _add_room(f"rider_{tid}")
        elif tid.upper().startswith("PRT-"):
            raw_num = tid[4:]
            _add_room(f"partner:{raw_num}")

        try:
            if norm_role == "rider":
                rp = await database.find_one(
                    "rider_profiles",
                    {"$or": [{"_id": tid}, {"riderId": tid}, {"rider_id": tid}, {"userId": tid}]},
                )
                if rp:
                    for key in ("_id", "riderId", "rider_id", "userId"):
                        _add_fcm(rp.get(key))
                        val = str(rp.get(key) or "").strip()
                        if val:
                            _add_room(f"rider:{val}")
                            _add_room(f"rider_{val}")
                    uid = str(rp.get("userId") or "").strip()
                    if uid:
                        _add_room(f"user:{uid}")
                    phone = str(rp.get("phone") or rp.get("mobile") or "").replace(" ", "").strip()
                    if phone:
                        clean_ph = phone.lstrip("+")
                        for ph_var in (phone, clean_ph, clean_ph[-10:] if len(clean_ph) >= 10 else ""):
                            if ph_var:
                                _add_room(f"rider:{ph_var}")
                                _add_room(f"rider:+{ph_var}" if not ph_var.startswith("+") else f"rider:{ph_var}")
                                _add_room(f"rider_{ph_var}")
            else:
                pp = await database.find_one(
                    "partner_profiles",
                    {"$or": [{"_id": tid}, {"partnerId": tid}, {"userId": tid}]},
                )
                if pp:
                    for key in ("_id", "partnerId", "userId"):
                        _add_fcm(pp.get(key))
                        val = str(pp.get(key) or "").strip()
                        if val:
                            _add_room(f"partner:{val}")
                    uid = str(pp.get("userId") or "").strip()
                    if uid:
                        _add_room(f"user:{uid}")
        except Exception:
            pass

    _add_room("partners" if norm_role == "partner" else "riders")
    return fcm_targets, rooms


async def emit_order_stop_ring_all_channels(
    *,
    role: str,
    target_ids: List[str],
    order_id: str = "",
    order_code: str = "",
    ride_id: str = "",
    claimed_by: str = "",
    reason: str = "",
    fire_fcm_async: bool = True,
) -> None:
    """Broadcast instantaneous ring-stop over Socket.IO rooms AND high-priority data FCM."""
    norm_role = "partner" if role == "partner" else "rider"
    fcm_targets, rooms = await _expand_stop_ring_targets(norm_role, target_ids)
    payload: Dict[str, str] = {
        "orderId": str(order_id or ""),
        "orderCode": str(order_code or ""),
        "rideId": str(ride_id or ""),
        "role": norm_role,
        "kind": "order-stop-ring",
        "type": "order.stop_ring",
    }
    if claimed_by:
        payload["claimedBy"] = str(claimed_by)
    if reason:
        payload["reason"] = str(reason)

    try:
        from app.services.socket_service import sio
        for room in rooms:
            if norm_role == "rider" and claimed_by:
                await sio.emit("ride.claimed", payload, room=room)
                await sio.emit("order.claimed", payload, room=room)
            await sio.emit("order.stop_ring", payload, room=room)
    except Exception:
        pass

    if not fcm_targets:
        return
    try:
        from app.core.fcm import send_fcm_push
        target_arg: Any = fcm_targets[0] if len(fcm_targets) == 1 else fcm_targets
        coro = send_fcm_push(
            target_arg,
            title="",
            body="",
            data=payload,
            role=norm_role,
        )
        if fire_fcm_async:
            asyncio.create_task(coro)
        else:
            await coro
    except Exception:
        pass


def validate_and_normalize_device_permissions(device_perms: Any) -> Dict[str, Any]:
    """Validate optional client permission snapshot and stamp verification metadata."""
    now_iso = _now_iso()
    if not isinstance(device_perms, dict) or not device_perms:
        return {
            "permissionsVerified": False,
            "permissionsVerifiedAt": None,
            "devicePermissions": None,
        }

    notifications_granted = bool(device_perms.get("notificationsGranted"))
    if not notifications_granted:
        raise ValueError(
            "Notification and background alert permission must be granted before submitting onboarding."
        )

    platform = str(device_perms.get("platform") or "web").strip().lower()
    snapshot = {
        "platform": platform,
        "notificationsGranted": True,
        "overlayGranted": bool(device_perms.get("overlayGranted")),
        "fullScreenIntentGranted": bool(device_perms.get("fullScreenIntentGranted")),
        "batteryExempt": bool(device_perms.get("batteryExempt")),
        "locationGranted": bool(device_perms.get("locationGranted")),
        "cameraGranted": bool(device_perms.get("cameraGranted")),
        "fcmTokenSynced": bool(device_perms.get("fcmTokenSynced")),
        "verifiedAt": str(device_perms.get("verifiedAt") or now_iso),
    }
    return {
        "permissionsVerified": True,
        "permissionsVerifiedAt": now_iso,
        "devicePermissions": snapshot,
    }


async def _push_stop_ring(
    recipient_id: str,
    *,
    role: str,
    order_id: str,
    order_code: str,
) -> None:
    if not recipient_id:
        return
    await emit_order_stop_ring_all_channels(
        role=role,
        target_ids=[recipient_id],
        order_id=order_id,
        order_code=order_code,
        fire_fcm_async=False,
    )


async def dispatch_order_transition_notifications(
    order: Dict[str, Any],
    target: str,
    *,
    actor_id: str = "",
    actor_role: str = "system",
    metadata: Optional[Dict[str, Any]] = None,
    changes: Optional[Dict[str, Any]] = None,
) -> None:
    """Dispatches notifications across roles for order status transitions."""
    try:
        user_id = str(order.get("userId") or (order.get("customer") or {}).get("id") or "")
        code = str(order.get("code") or order.get("_id") or "")
        order_id = str(order.get("_id") or "")
        partner = order.get("partner") or {}
        partner_id = str(partner.get("id") or order.get("partner_id") or order.get("partnerId") or "")
        partner_name = str(partner.get("name") or "Store Partner")
        customer = order.get("customer") or {}
        customer_name = customer.get("name") or "Customer"
        rider = (changes or {}).get("rider") or order.get("rider") or {}
        rider_id = str(rider.get("id") or "")
        rider_name = str(rider.get("name") or "Delivery Rider")

        # Resolve customer contact info
        customer_email = customer.get("email") or order.get("customerEmail")
        customer_phone = customer.get("phone") or order.get("customerPhone")
        if (not customer_email or not customer_phone) and user_id:
            try:
                user_doc = await database.find_one("users", {"_id": user_id}) or {}
                if not customer_email:
                    customer_email = user_doc.get("email")
                if not customer_phone:
                    customer_phone = user_doc.get("phone")
            except Exception:
                pass

        # Resolve OTP codes safely whether dict or scalar string
        otp = order.get("otp") or {}
        p_raw = otp.get("pickup") if isinstance(otp, dict) else None
        d_raw = otp.get("delivery") if isinstance(otp, dict) else None

        pickup_val = (p_raw.get("code") if isinstance(p_raw, dict) else p_raw) or ""
        delivery_val = (d_raw.get("code") if isinstance(d_raw, dict) else d_raw) or ""

        pickup_otp = str(order.get("pickupOtp") or pickup_val or "")
        delivery_otp = str(order.get("deliveryOtp") or delivery_val or "")
        reason = str(
            (changes or {}).get("cancelledReason")
            or (metadata or {}).get("reason")
            or ""
        ).strip()
        is_admin_override = bool((metadata or {}).get("adminOverride") or str(actor_role or "").lower() == "admin")
        suppress_alarm = bool((metadata or {}).get("suppressAlarm") or is_admin_override)
        suppress_extra: Dict[str, str] = (
            {
                "suppressAlarm": "true",
                "adminOverride": "true" if is_admin_override else "false",
                "actorRole": str(actor_role or "admin"),
            }
            if suppress_alarm
            else {}
        )

        tasks = []
        if suppress_alarm:
            if partner_id:
                tasks.append(_push_stop_ring(partner_id, role="partner", order_id=order_id, order_code=code))
            if rider_id:
                tasks.append(_push_stop_ring(rider_id, role="rider", order_id=order_id, order_code=code))

        # ---------------- PARTNER_ACCEPTED ----------------
        if target == "partner_accepted":
            if partner_id:
                tasks.append(_push_stop_ring(partner_id, role="partner", order_id=order_id, order_code=code))
            if user_id:
                tasks.append(
                    send_customer_notification(
                        user_id,
                        kind="partner-accepted",
                        title=f"Order #{code} Accepted",
                        description=f"{partner_name} has accepted your order and is preparing for pickup.",
                        order_id=order_id,
                        order_code=code,
                    )
                )
            tasks.append(
                send_admin_notification(
                    title=f"Order #{code} Accepted",
                    description=f"{partner_name} accepted order #{code}.",
                    order_id=order_id,
                    order_code=code,
                )
            )

            # Instantly offload order offer dispatch to background worker queue (skip if partner uses own fleet)
            if not (order.get("deliveryFleetMode") == "partner_own_fleet" or order.get("usesOwnRiders") is True):
                try:
                    from app.core.async_queue import async_task_queue
                    from app.services.smart_2ride_engine import smart_2ride_engine

                    async_task_queue.enqueue(smart_2ride_engine.create_ride_1_pickup, order_id)
                except Exception as dispatch_err:
                    print(f"[RiderDispatch] Auto dispatch on partner_accepted error: {dispatch_err}")

        # ---------------- RIDER_ASSIGNED ----------------
        elif target in ("rider_assigned", "pickup_rider_assigned"):
            if user_id:
                tasks.append(
                    send_customer_notification(
                        user_id,
                        kind="rider-assigned",
                        title=f"Rider Assigned for #{code}",
                        description=f"{rider_name} has been assigned to pick up your laundry.",
                        order_id=order_id,
                        order_code=code,
                    )
                )
            if rider_id:
                tasks.append(
                    send_rider_notification(
                        rider_id,
                        title=f"New Pickup Task: #{code}",
                        message=f"You have been assigned to pick up Order #{code} from {customer_name}.",
                        order_id=order_id,
                        extra_data=suppress_extra or None,
                    )
                )
            tasks.append(
                send_admin_notification(
                    title=f"Rider Assigned for #{code}",
                    description=f"{rider_name} assigned to Order #{code}.",
                    order_id=order_id,
                    order_code=code,
                )
            )

        # ---------------- RIDER_ACCEPTED ----------------
        elif target in ("rider_accepted", "pickup_rider_accepted"):
            if user_id:
                tasks.append(
                    send_customer_notification(
                        user_id,
                        kind="rider-assigned",
                        title=f"Rider on the Way for #{code}",
                        description=f"{rider_name} is arriving for pickup. Pickup OTP: {pickup_otp}.",
                        order_id=order_id,
                        order_code=code,
                    )
                )
            # Pickup OTP is shown strictly inside Customer App & In-App notification (not dispatched via WhatsApp).
            if partner_id:
                tasks.append(
                    send_partner_notification(
                        partner_id,
                        title=f"Rider en route for #{code}",
                        description=f"{rider_name} accepted pickup for #{code}.",
                        order_id=order_id,
                        order_code=code,
                        extra_data=suppress_extra or None,
                    )
                )

        # ---------------- PICKED_UP ----------------
        elif target == "picked_up":
            if user_id:
                tasks.append(
                    send_customer_notification(
                        user_id,
                        kind="pickup-completed",
                        title=f"Order #{code} Picked Up",
                        description=f"Your clothes have been picked up by {rider_name} and are on the way to {partner_name}.",
                        order_id=order_id,
                        order_code=code,
                    )
                )
            if partner_id:
                tasks.append(
                    send_partner_notification(
                        partner_id,
                        title=f"Order #{code} Picked Up",
                        description=f"{rider_name} picked up #{code} and is bringing garments to your store.",
                        order_id=order_id,
                        order_code=code,
                        extra_data=suppress_extra or None,
                    )
                )
            tasks.append(
                send_admin_notification(
                    title=f"Order #{code} Picked Up",
                    description=f"{rider_name} completed pickup for Order #{code}.",
                    order_id=order_id,
                    order_code=code,
                )
            )

        # ---------------- AT_PARTNER / AT_STORE ----------------
        elif target in ("at_partner", "at_store"):
            if user_id:
                tasks.append(
                    send_customer_notification(
                        user_id,
                        kind="processing",
                        title=f"Order #{code} Reached Store",
                        description=f"Your garments have reached {partner_name} store for inspection.",
                        order_id=order_id,
                        order_code=code,
                    )
                )
            if partner_id:
                tasks.append(
                    send_partner_notification(
                        partner_id,
                        title=f"Order #{code} Arrived at Store",
                        description=f"Order #{code} has arrived at store. Please start cleaning.",
                        order_id=order_id,
                        order_code=code,
                        extra_data=suppress_extra or None,
                    )
                )

        # ---------------- PROCESSING ----------------
        elif target in ("processing", "processing_started"):
            if user_id:
                tasks.append(
                    send_customer_notification(
                        user_id,
                        kind="processing",
                        title=f"Order #{code} is being Cleaned",
                        description=f"{partner_name} is actively washing and pressing your garments with care.",
                        order_id=order_id,
                        order_code=code,
                    )
                )
            tasks.append(
                send_admin_notification(
                    title=f"Order #{code} in Processing",
                    description=f"{partner_name} started cleaning Order #{code}.",
                    order_id=order_id,
                    order_code=code,
                )
            )

        # ---------------- COMPLETED (READY) ----------------
        elif target in ("completed", "ready_for_delivery", "processing_completed"):
            if user_id:
                tasks.append(
                    send_customer_notification(
                        user_id,
                        kind="processing",
                        title=f"Order #{code} is Ready!",
                        description="Your laundry is washed, pressed, packed and ready for delivery.",
                        order_id=order_id,
                        order_code=code,
                    )
                )
            tasks.append(
                send_admin_notification(
                    title=f"Order #{code} Ready",
                    description=f"{partner_name} finished processing Order #{code}.",
                    order_id=order_id,
                    order_code=code,
                )
            )

        # ---------------- OUT_FOR_DELIVERY ----------------
        elif target == "out_for_delivery":
            if user_id:
                tasks.append(
                    send_customer_notification(
                        user_id,
                        kind="out-for-delivery",
                        title=f"Order #{code} is Out for Delivery!",
                        description=f"{rider_name} is on the way with your fresh laundry. Share Delivery OTP: {delivery_otp}.",
                        order_id=order_id,
                        order_code=code,
                    )
                )
            # Delivery OTP is displayed strictly inside Customer App & In-App notification (not dispatched via WhatsApp).
            if partner_id:
                tasks.append(
                    send_partner_notification(
                        partner_id,
                        title=f"Order #{code} Out for Delivery",
                        description=f"{rider_name} is delivering Order #{code} to {customer_name}.",
                        order_id=order_id,
                        order_code=code,
                        extra_data=suppress_extra or None,
                    )
                )
            tasks.append(
                send_admin_notification(
                    title=f"Order #{code} Out for Delivery",
                    description=f"Order #{code} is out for delivery with {rider_name}.",
                    order_id=order_id,
                    order_code=code,
                )
            )

        # ---------------- DELIVERED ----------------
        elif target == "delivered":
            if user_id:
                tasks.append(
                    send_customer_notification(
                        user_id,
                        kind="delivered",
                        title=f"Order #{code} Delivered!",
                        description="Your laundry has been successfully delivered. Thank you for choosing QuickPress!",
                        order_id=order_id,
                        order_code=code,
                    )
                )
            # Order delivery invoice email is dispatched cleanly once from order_lifecycle.py with idempotency.
            if partner_id:
                tasks.append(
                    send_partner_notification(
                        partner_id,
                        title=f"Order #{code} Delivered Successfully",
                        description=f"Order #{code} has been delivered to customer. Store earnings credited.",
                        kind="delivered",
                        order_id=order_id,
                        order_code=code,
                        extra_data=suppress_extra or None,
                    )
                )
            if rider_id:
                tasks.append(
                    send_rider_notification(
                        rider_id,
                        title=f"Order #{code} Delivered",
                        message=f"Order #{code} delivery completed. Earnings added to your wallet.",
                        order_id=order_id,
                        extra_data=suppress_extra or None,
                    )
                )
            tasks.append(
                send_admin_notification(
                    title=f"Order #{code} Delivered",
                    description=f"Order #{code} was delivered successfully by {rider_name}.",
                    order_id=order_id,
                    order_code=code,
                )
            )

        # ---------------- CANCELLED ----------------
        elif target == "cancelled":
            cancelled_at_val = str(order.get("cancelledAt") or _now_iso())
            cancel_detail = f"Reason: {reason}" if reason else "If amount was deducted, it will be refunded to your wallet."
            cancel_extra = {
                "type": "order.cancelled",
                "kind": "order-cancelled",
                "cancelledAt": cancelled_at_val,
                "cancelledBy": str(actor_role or "system"),
                "reason": str(reason or "Order cancelled"),
                **(suppress_extra or {}),
            }
            # Collect ALL riders who accepted or were assigned (Leg-1 pickup or Leg-2 delivery)
            pickup_rider_dict = order.get("pickupRider") if isinstance(order.get("pickupRider"), dict) else {}
            delivery_rider_dict = order.get("deliveryRider") if isinstance(order.get("deliveryRider"), dict) else {}
            accepted_rider_ids = list(
                dict.fromkeys(
                    str(x).strip()
                    for x in [
                        rider_id,
                        order.get("riderId"),
                        order.get("assignedRiderId"),
                        order.get("pickupRiderId"),
                        pickup_rider_dict.get("id"),
                        order.get("deliveryRiderId"),
                        delivery_rider_dict.get("id"),
                    ]
                    if x and str(x).strip()
                )
            )
            if user_id:
                tasks.append(
                    send_customer_notification(
                        user_id,
                        kind="order-cancelled",
                        title=f"Order #{code} Cancelled",
                        description=f"Your order #{code} has been cancelled. {cancel_detail}",
                        order_id=order_id,
                        order_code=code,
                    )
                )
            if customer_email or user_id:
                try:
                    from app.core.email_service import send_order_cancellation_email
                    order_copy = dict(order)
                    if customer_email:
                        order_copy["customerEmail"] = customer_email
                    payment_info = order.get("payment") or {}
                    totals_info = order.get("totals") or {}
                    is_prepaid = bool(payment_info.get("paid"))
                    ref_amt = float(order.get("refundAmount") or (totals_info.get("grandTotal") if is_prepaid else 0.0) or 0.0)
                    ref_dest = "QuickPress Wallet / Original Payment" if is_prepaid else "No charge deducted (Pay on Delivery)"
                    tasks.append(
                        send_order_cancellation_email(
                            order_copy,
                            reason=reason or "Order Cancelled",
                            refund_amount=ref_amt,
                            refund_method=ref_dest,
                        )
                    )
                except Exception as eml_err:
                    print(f"[Notifications] Error queueing cancellation email: {eml_err}")
            if partner_id and str(actor_role or "").lower() != "partner":
                tasks.append(
                    send_partner_notification(
                        partner_id,
                        title=f"Order #{code} Cancelled",
                        description=f"Order #{code} was cancelled. {reason or ''}",
                        kind="order-cancelled",
                        order_id=order_id,
                        order_code=code,
                        extra_data=cancel_extra,
                    )
                )
            elif partner_id:
                tasks.append(_push_stop_ring(partner_id, role="partner", order_id=order_id, order_code=code))
            # Only ring/notify Captains who had accepted or been assigned to this order
            for target_rid in accepted_rider_ids:
                tasks.append(
                    send_rider_notification(
                        target_rid,
                        title=f"Order #{code} Cancelled",
                        message=f"Order #{code} delivery task was cancelled.",
                        order_id=order_id,
                        order_code=code,
                        kind="order-cancelled",
                        extra_data={**cancel_extra, "riderAccepted": "true"},
                    )
                )
            tasks.append(
                send_admin_notification(
                    title=f"Order #{code} Cancelled",
                    description=f"Order #{code} was cancelled by {actor_role}. {reason or ''}",
                    order_id=order_id,
                    order_code=code,
                )
            )

        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
    except Exception as e:
        print(f"[Notifications] Error dispatching order transition ({target}): {e}")


async def push_defect_alert_to_customer(order: Dict[str, Any], defect: Dict[str, Any]) -> None:
    """Sends notification to customer when a pre-wash defect/stain is tagged by store."""
    try:
        user_id = str(order.get("userId") or (order.get("customer") or {}).get("id") or "")
        code = order.get("code") or order.get("orderCode") or order.get("_id")
        order_id = str(order.get("_id") or order.get("id"))
        item_name = defect.get("item_name") or "garment"
        defect_type = (defect.get("defect_type") or "stain").replace("_", " ").title()

        if user_id:
            await send_customer_notification(
                user_id,
                kind="defect-tagged",
                title=f"⚠️ Pre-wash Notice: Order #{code}",
                description=f"Store noticed a pre-existing {defect_type} on your {item_name}. Please review photo in app.",
                order_id=order_id,
                order_code=code,
                data={"defect_id": defect.get("defect_id"), "type": "defect_tagged"},
            )
    except Exception as e:
        print(f"[Notifications] Error sending defect alert: {e}")

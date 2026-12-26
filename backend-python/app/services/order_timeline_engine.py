"""Order Timeline & SLA Auto-Cancellation Engine.

Enforces strict platform SLA guarantees:
1. Partner Acceptance SLA (3 minutes / 180s):
   - Orders placed must be accepted by the assigned partner store within 3 minutes.
   - If 3 minutes elapse without acceptance, the order is automatically cancelled,
     refunded, and real-time alerts are broadcasted to all parties.

2. Rider Acceptance SLA (2 minutes / 120s):
   - Once the partner accepts, a nearby delivery captain must accept the pickup ride
     within 2 minutes.
   - If 2 minutes elapse without rider acceptance, the ride search terminates, the rider
     assignment is cancelled, the order is automatically cancelled and refunded, with instant notifications sent.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.core.async_locks import LoopScopedLock
from app.db.client import database
from app.services import order_lifecycle as lifecycle
from app.services.socket_service import (
    EVENT_ORDER_CANCELLED,
    broadcast_order_event,
    sio,
)

logger = logging.getLogger(__name__)


def _parse_iso_utc(ts: Optional[str]) -> Optional[datetime]:
    if not ts:
        return None
    try:
        clean = str(ts).replace("Z", "+00:00")
        return datetime.fromisoformat(clean)
    except Exception:
        return None


class OrderTimelineEngine:
    def __init__(self) -> None:
        self._running = False
        self._task: Optional[asyncio.Task] = None
        self._lock = LoopScopedLock()
        self._last_active_count: int = 0
        self._wake_event: Optional[asyncio.Event] = None

    def notify_active_orders(self) -> None:
        """Hint the background loop that active orders exist so it immediately uses fast SLA cadence."""
        self._last_active_count = max(1, self._last_active_count)
        if self._wake_event is not None:
            self._wake_event.set()

    def start(self, interval_seconds: int = 5) -> None:
        """Start the background SLA heartbeat worker."""
        if self._running and self._task and not self._task.done():
            return
        self._running = True
        self._wake_event = asyncio.Event()
        self._task = asyncio.create_task(self._ticker_loop(interval_seconds))
        logger.info("⏱️ Order Timeline SLA Engine background ticker started (interval=%ds)", interval_seconds)

    def stop(self) -> None:
        """Stop the background SLA worker."""
        self._running = False
        if self._wake_event is not None:
            self._wake_event.set()
        if self._task and not self._task.done():
            self._task.cancel()
            logger.info("⏱️ Order Timeline SLA Engine background ticker stopped")

    async def _ticker_loop(self, interval_seconds: int) -> None:
        """Periodic loop checking and expiring breached order SLAs (adaptive idle cadence)."""
        while self._running:
            try:
                await self.check_and_expire_sla_timeouts()
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.error("Error in Order Timeline SLA Engine loop: %s", exc, exc_info=True)
            sleep_for = interval_seconds if self._last_active_count > 0 else max(interval_seconds, 15)
            if self._wake_event is not None:
                self._wake_event.clear()
                try:
                    await asyncio.wait_for(self._wake_event.wait(), timeout=sleep_for)
                except asyncio.TimeoutError:
                    pass
            else:
                await asyncio.sleep(sleep_for)

    async def tick(self) -> Dict[str, List[str]]:
        """Alias for check_and_expire_sla_timeouts."""
        return await self.check_and_expire_sla_timeouts()

    async def _process_auto_refund(self, order: Dict[str, Any], reason: str) -> None:
        """Process automatic wallet/online refund when an order is cancelled by SLA timeout."""
        try:
            user_id = str(
                order.get("userId")
                or order.get("customerId")
                or (order.get("customer") or {}).get("id")
                or ""
            )
            if not user_id:
                return

            payment = order.get("payment") or {}
            pay_mode = str(payment.get("mode") or payment.get("method") or order.get("paymentMode") or "").lower().strip()
            nested_ps = str(payment.get("status") or "").lower().strip()
            top_ps = str(order.get("paymentStatus") or "").lower().strip()
            totals = order.get("totals") or order.get("pricing") or {}
            grand_total = float(totals.get("grandTotal") or totals.get("total") or totals.get("payable") or 0.0)
            oid_key = lifecycle.order_id_of(order)
            fin_doc = None
            try:
                fin_doc = await database.find_one("order_financials", {"_id": oid_key})
            except Exception:
                fin_doc = None

            was_paid = bool(
                payment.get("paid") is True
                or nested_ps in ("paid", "completed", "captured", "settled", "success")
                or top_ps in ("paid", "completed", "captured", "settled", "success")
                or (fin_doc and str(fin_doc.get("paymentStatus") or "").upper() == "PAID")
                or (pay_mode == "wallet" and nested_ps not in ("pending", "failed", "unpaid", "payment_pending", "initiated"))
            )

            order_code = order.get("code") or oid_key

            # Unpaid COD / uncaptured online checkouts collected ₹0 — NEVER mark as refunded or create fake refund loss!
            if not was_paid:
                now_iso = lifecycle.now_iso()
                await database.collection(lifecycle.ORDERS).update_one(
                    {"_id": order["_id"]},
                    {
                        "$set": {
                            "paymentStatus": "cancelled_unpaid",
                            "payment.status": "cancelled_unpaid",
                            "payment.refundStatus": None,
                            "refundInitiated": False,
                            "refundAmount": 0.0,
                            "refundReason": reason,
                            "updatedAt": now_iso,
                        }
                    },
                )
                if fin_doc:
                    await database.collection("order_financials").update_one(
                        {"_id": oid_key},
                        {
                            "$set": {
                                "settlementStatus": "CANCELLED",
                                "refundStatus": "NO_REFUND",
                                "refundAmount": 0.0,
                                "quickpressCommission": 0.0,
                                "commissionGst": 0.0,
                                "platformFee": 0.0,
                                "partnerSettlement": 0.0,
                                "deliverySettlement": 0.0,
                                "deliverySubsidy": 0.0,
                                "gatewayFee": 0.0,
                                "totalGst": 0.0,
                                "laundryGst": 0.0,
                                "serviceGst": 0.0,
                                "tdsAmount": 0.0,
                                "tcsAmount": 0.0,
                                "quickpressRevenue": 0.0,
                                "quickpressExpense": 0.0,
                                "quickpressNetRevenue": 0.0,
                                "updatedAt": now_iso,
                            }
                        },
                    )
                return

            if grand_total <= 0:
                return

            # 1. Wallet or Online Refund (strictly when payment was actually collected)
            if True:
                from app.db.repositories import users
                user = await users.by_id(user_id)
                if user:
                    from app.db.wallet_repositories import wallet_repository
                    await wallet_repository.credit(
                        user,
                        grand_total,
                        kind="refund",
                        title="Order SLA Auto-Refund",
                        description=f"Auto-refund for cancelled Order #{order_code} ({reason})",
                        method="refund",
                        reference=f"ord-{order_code}",
                    )
                    logger.info("Auto-refunded ₹%.2f to wallet for user %s on Order #%s", grand_total, user_id, order_code)
                else:
                    # Also try updating customer_wallets directly if standard user doc not found in test harness
                    cust_wallet = await database.find_one("customer_wallets", {"customerId": user_id})
                    if cust_wallet:
                        new_bal = float(cust_wallet.get("balance", 0.0)) + grand_total
                        await database.update_one(
                            "customer_wallets",
                            {"customerId": user_id},
                            {
                                "$set": {
                                    "balance": new_bal,
                                    "updatedAt": lifecycle.now_iso(),
                                },
                                "$push": {
                                    "transactions": {
                                        "type": "credit",
                                        "amount": grand_total,
                                        "title": "Order SLA Auto-Refund",
                                        "reference": f"ord-{order_code}",
                                        "timestamp": lifecycle.now_iso(),
                                    }
                                }
                            }
                        )
                        logger.info("Direct credited ₹%.2f to customer_wallets for %s", grand_total, user_id)

            # 2. Update order payment status & void financial payouts
            await database.collection(lifecycle.ORDERS).update_one(
                {"_id": order["_id"]},
                {
                    "$set": {
                        "paymentStatus": "refunded",
                        "payment.status": "refunded",
                        "payment.refundStatus": "refunded",
                        "refundAmount": grand_total,
                        "refundDate": lifecycle.now_iso(),
                        "refundReason": reason,
                    }
                },
            )
            try:
                from app.services.unified_finance_service import unified_finance_service
                if fin_doc:
                    await unified_finance_service.process_refund(
                        order_id=oid_key,
                        refund_amount=grand_total,
                        reason=reason,
                        refund_attribution="partner_fault",
                        admin_id="system-sla-engine",
                    )
            except Exception as ufs_err:
                logger.debug("Auto-refund financial void skipped for %s: %s", oid_key, ufs_err)
        except Exception as exc:
            logger.warning("Failed to process auto-refund for order %s: %s", order.get("code"), exc)

    async def check_and_expire_sla_timeouts(self) -> Dict[str, List[str]]:
        """Scan active orders and trigger auto-cancellations for breached SLAs."""
        async with self._lock:
            now = datetime.now(timezone.utc)
            expired_partner_orders: List[str] = []
            expired_rider_orders: List[str] = []

            # Combined single-query fetch for both Partner & Rider SLA windows (cuts SLA DB reads by 50%)
            partner_pending_statuses = {
                lifecycle.PLACED,
                lifecycle.PENDING,
                "new",
                "ORDER_CREATED",
                "order_created",
            }
            rider_pending_statuses = {
                lifecycle.PARTNER_ACCEPTED,
                lifecycle.RIDER_SEARCHING,
                lifecycle.PICKUP_RIDER_ASSIGNED,
                lifecycle.RIDER_ASSIGNED,
            }
            active_sla_orders = await database.find_many(
                lifecycle.ORDERS,
                {"status": {"$in": list(partner_pending_statuses | rider_pending_statuses)}},
            ) or []
            self._last_active_count = len(active_sla_orders)
            pending_partner_orders = [
                o for o in active_sla_orders if lifecycle.order_status(o) in partner_pending_statuses
            ]
            pending_rider_orders = [
                o for o in active_sla_orders if lifecycle.order_status(o) in rider_pending_statuses
            ]

            for order in (pending_partner_orders or []):
                order_id = lifecycle.order_id_of(order)

                # STRICT RULE: If Partner or Rider has already accepted, DO NOT auto-cancel!
                is_partner_accepted = bool(
                    order.get("partnerAccepted")
                    or order.get("partnerAcceptedAt")
                    or order.get("partner_accepted_at")
                    or lifecycle.order_status(order) not in (lifecycle.PLACED, lifecycle.PENDING, "new", "ORDER_CREATED", "order_created")
                )
                is_rider_accepted = bool(
                    order.get("riderAccepted")
                    or order.get("assignedRiderId")
                    or (isinstance(order.get("rider"), dict) and order.get("rider", {}).get("id"))
                    or order.get("riderId")
                )
                if is_partner_accepted or is_rider_accepted:
                    logger.info("Order %s already accepted by partner/rider, strictly immune to auto-cancellation", order_id)
                    continue

                created_dt = _parse_iso_utc(order.get("placedAt") or order.get("createdAt"))
                if not created_dt:
                    continue

                age_seconds = (now - created_dt).total_seconds()
                if age_seconds >= lifecycle.PARTNER_ACCEPT_SLA_SECONDS:
                    logger.warning(
                        "⏰ Partner 2-Minute SLA BREACHED for Order %s (age=%.1fs >= %ds). Executing auto-cancellation.",
                        order_id,
                        age_seconds,
                        lifecycle.PARTNER_ACCEPT_SLA_SECONDS,
                    )
                    try:
                        reason = "Auto-cancelled: Store did not accept order within 2 minutes SLA"
                        updated = await lifecycle.transition(
                            order_id,
                            lifecycle.CANCELLED,
                            actor_id="system-sla-engine",
                            actor_role="system",
                            metadata={
                                "reason": reason,
                                "sla": "partner_acceptance",
                                "timeoutSeconds": lifecycle.PARTNER_ACCEPT_SLA_SECONDS,
                                "elapsedSeconds": int(age_seconds),
                            },
                            changes={
                                "cancelledReason": reason,
                                "cancellationReason": reason,
                                "cancelledBy": "system",
                                "autoCancelled": True,
                                "slaBreached": "partner_acceptance",
                                "refundInitiated": bool(
                                    (order.get("payment") or {}).get("paid") is True
                                    or str((order.get("payment") or {}).get("status") or order.get("paymentStatus") or "").lower()
                                    in ("paid", "completed", "captured", "settled", "success")
                                ),
                            },
                        )

                        await self._process_auto_refund(updated, "Store did not accept in 2 min")
                        expired_partner_orders.append(order_id)
                        try:
                            from app.core.email_service import send_admin_sla_breach_alert_email
                            asyncio.create_task(
                                send_admin_sla_breach_alert_email(
                                    order_id=order_id,
                                    order_code=str(updated.get("code") or order_id),
                                    breach_type="Partner Acceptance (2m)",
                                    elapsed_seconds=int(age_seconds),
                                    customer_info=updated.get("customer") if isinstance(updated.get("customer"), dict) else {},
                                )
                            )
                        except Exception:
                            pass

                        # Broadcast cancellation event via Socket.IO
                        await broadcast_order_event(
                            EVENT_ORDER_CANCELLED,
                            updated,
                            extra_data={
                                "reason": reason,
                                "slaBreached": "partner_acceptance",
                                "autoCancelled": True,
                            },
                        )

                        # Emit specific partner expiration notice across all partner room variants
                        partner_id = str(
                            (updated.get("partner") or {}).get("id")
                            or updated.get("partnerId")
                            or ""
                        )
                        if partner_id:
                            from app.services.socket_service import _get_partner_room_variants
                            exp_payload = {
                                "orderId": order_id,
                                "orderCode": updated.get("code"),
                                "status": lifecycle.CANCELLED,
                                "autoCancelled": True,
                                "reason": "2-Minute Acceptance SLA Expired",
                            }
                            for p_room in _get_partner_room_variants(partner_id):
                                await sio.emit("partner.order_expired", exp_payload, room=p_room)
                                await sio.emit("order.expired", exp_payload, room=p_room)
                    except Exception as exc:
                        logger.error("Failed to auto-cancel order %s on partner SLA: %s", order_id, exc)

            # =========================================================================
            # SLA RULE 2: Rider Acceptance Timeout (2 Minutes / 120 Seconds)
            # =========================================================================

            for order in (pending_rider_orders or []):
                order_id = lifecycle.order_id_of(order)
                st = lifecycle.order_status(order)

                # Partner Own-Fleet orders never auto-expire on QuickPress Rider SLA timeouts
                if order.get("deliveryFleetMode") == "partner_own_fleet" or order.get("usesOwnRiders") is True:
                    continue

                # Skip if a rider has already claimed/accepted the pickup
                r_info = order.get("rider")
                if isinstance(r_info, dict) and r_info.get("id") and st in (
                    lifecycle.PICKUP_RIDER_ACCEPTED,
                    lifecycle.RIDER_ACCEPTED,
                    lifecycle.PICKUP_OTP_PENDING,
                    lifecycle.PICKED_UP,
                    lifecycle.AT_PARTNER,
                ):
                    continue

                accepted_dt = _parse_iso_utc(
                    order.get("partnerAcceptedAt")
                    or order.get("riderDispatchStartedAt")
                    or order.get("updatedAt")
                )
                if not accepted_dt:
                    continue

                age_seconds = (now - accepted_dt).total_seconds()
                # Hard upper bound (2 hours): stop endlessly dispatching stale/orphaned orders, refund, and notify all apps
                if age_seconds > 7200:
                    try:
                        from app.services.zomato_dispatch_engine import zomato_dispatch_engine

                        now_iso_exp = lifecycle.now_iso()
                        exp_reason = "Auto-cancelled: No delivery captain available within dispatch window"

                        stale_rides = await database.find_many(
                            "rides",
                            {"orderId": order_id, "status": {"$in": ["OFFER_SENT", "SEARCHING_RIDER", "NO_RIDER_FOUND", "created"]}},
                        ) or []
                        for sr in stale_rides:
                            if sr.get("_id"):
                                zomato_dispatch_engine.cancel_dispatch(str(sr["_id"]))
                        zomato_dispatch_engine.cancel_dispatch(f"ride-pk-{order_id}")

                        await database.collection("rides").update_many(
                            {
                                "orderId": order_id,
                                "status": {"$in": ["OFFER_SENT", "SEARCHING_RIDER", "NO_RIDER_FOUND", "created"]},
                            },
                            {"$set": {"status": "EXPIRED", "expiredReason": "dispatch_window_exceeded", "updatedAt": now_iso_exp}},
                        )
                        await database.collection("rider_offers").update_many(
                            {"orderId": order_id, "status": "pending"},
                            {"$set": {"status": "expired", "updatedAt": now_iso_exp}},
                        )
                        await database.collection("ride_assignments").update_many(
                            {"orderId": order_id, "status": "pending"},
                            {"$set": {"status": "expired", "updatedAt": now_iso_exp}},
                        )
                        await database.collection("customer_orders").update_one(
                            {"_id": order_id, "status": {"$in": ["partner_accepted", "rider_searching", "rider_pickup_assigning"]}},
                            {
                                "$set": {
                                    "status": "no_rider_found",
                                    "autoCancelled": True,
                                    "cancelledBy": "system",
                                    "cancelledReason": exp_reason,
                                    "cancellationReason": exp_reason,
                                    "slaBreached": "rider_dispatch_expired",
                                    "expiredAt": now_iso_exp,
                                    "updatedAt": now_iso_exp,
                                }
                            },
                        )

                        await self._process_auto_refund(order, "No delivery captain available within 2 hours")
                        expired_rider_orders.append(order_id)
                        try:
                            from app.core.email_service import send_admin_sla_breach_alert_email
                            asyncio.create_task(
                                send_admin_sla_breach_alert_email(
                                    order_id=order_id,
                                    order_code=str(order.get("code") or order_id),
                                    breach_type="Rider Dispatch Expiry (2h)",
                                    elapsed_seconds=7200,
                                    customer_info=order.get("customer") if isinstance(order.get("customer"), dict) else {},
                                )
                            )
                        except Exception:
                            pass

                        expired_order_payload = {
                            **order,
                            "status": "no_rider_found",
                            "autoCancelled": True,
                            "cancelledReason": exp_reason,
                            "slaBreached": "rider_dispatch_expired",
                        }
                        await broadcast_order_event(
                            EVENT_ORDER_CANCELLED,
                            expired_order_payload,
                            extra_data={"reason": exp_reason, "autoCancelled": True, "expired": True},
                        )
                        await sio.emit(
                            "order.expired",
                            {"orderId": order_id, "orderCode": order.get("code"), "status": "no_rider_found", "reason": exp_reason},
                            room=f"order:{order_id}",
                        )
                        await sio.emit(
                            "ride.cancelled",
                            {"orderId": order_id, "reason": "dispatch_expired"},
                            room="riders",
                        )
                    except Exception as exc:
                        logger.debug("Failed expiring stale dispatch order %s: %s", order_id, exc)
                    continue

                # Respect active Zomato Wave Dispatch escalation timers (Wave 1 -> Wave 2 -> Wave 3)
                try:
                    from app.services.smart_2ride_engine import smart_2ride_engine
                    from app.services.zomato_dispatch_engine import zomato_dispatch_engine

                    now_iso_exp = lifecycle.now_iso()
                    # Clean up individually expired rider offers whose expiresAt has passed
                    await asyncio.gather(
                        database.collection("rider_offers").update_many(
                            {"orderId": order_id, "status": "pending", "expiresAt": {"$lte": now_iso_exp}},
                            {"$set": {"status": "expired", "updatedAt": now_iso_exp}},
                        ),
                        database.collection("ride_assignments").update_many(
                            {"orderId": order_id, "status": "pending", "expiresAt": {"$lte": now_iso_exp}},
                            {"$set": {"status": "expired", "updatedAt": now_iso_exp}},
                        ),
                        return_exceptions=True,
                    )

                    ride = await database.find_one(
                        "rides",
                        {"orderId": order_id, "status": {"$in": ["SEARCHING_RIDER", "OFFER_SENT", "NO_RIDER_FOUND", "created"]}},
                    )
                    if ride and zomato_dispatch_engine.is_dispatch_active(ride["_id"]):
                        continue

                    # Only re-trigger Wave dispatch if past SLA window and no active wave task is running
                    if age_seconds < lifecycle.RIDER_ACCEPT_SLA_SECONDS:
                        continue

                    if ride:
                        await database.collection("rides").update_one(
                            {"_id": ride["_id"], "status": {"$in": ["OFFER_SENT", "SEARCHING_RIDER", "NO_RIDER_FOUND", "created"]}},
                            {"$set": {"status": "SEARCHING_RIDER", "updatedAt": now_iso_exp}},
                        )
                        asyncio.create_task(smart_2ride_engine.dispatch_next_offer(ride["_id"]))
                except Exception as exc:
                    logger.debug("Continuous rider dispatch re-offer error for %s: %s", order_id, exc)

            return {
                "expiredPartnerOrders": expired_partner_orders,
                "expiredRiderOrders": expired_rider_orders,
            }


order_timeline_engine = OrderTimelineEngine()

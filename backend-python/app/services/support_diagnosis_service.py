"""Real-time diagnostic and self-serve resolution service for Zomato-style support.

Evaluates live database state (orders, rides, wallets, refunds, KYC) across
Customer, Partner, and Rider roles before opening a ticket, exposes factual
instant explanations, and runs safe self-serve actions (pre-pickup cancel,
dispatch re-trigger, timestamped unreachable audit checkpoints).
"""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.db.client import database
from app.models.support import (
    QuickDiagnoseAction,
    QuickDiagnosePayload,
    QuickDiagnoseResponse,
    SelfServeActionPayload,
    SelfServeActionResponse,
)
from app.models.user import User
from app.services import order_lifecycle as lifecycle
from app.services.smart_2ride_engine import RIDES_COLLECTION, smart_2ride_engine

logger = logging.getLogger(__name__)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _norm_status(raw: Any) -> str:
    return str(raw or "").strip().lower().replace(" ", "_")


def _fmt_status(raw: Any) -> str:
    txt = str(raw or "open").strip().replace("_", " ").replace("-", " ")
    return txt.title() if txt else "Open"


async def _find_order_by_any(ref: Optional[str]) -> Optional[Dict[str, Any]]:
    if not ref:
        return None
    clean = str(ref).strip()
    if not clean:
        return None
    order = await lifecycle.find_order(clean)
    if order:
        return order
    for coll in ("customer_orders", "orders"):
        doc = await database.find_one(
            coll,
            {"$or": [{"_id": clean}, {"id": clean}, {"code": clean}, {"orderNumber": clean}]},
        )
        if doc:
            return doc
    return None


def _is_pickup_verified(order: Dict[str, Any], rides: List[Dict[str, Any]]) -> bool:
    otp_obj = order.get("otp") if isinstance(order.get("otp"), dict) else {}
    pickup_meta = order.get("pickup") if isinstance(order.get("pickup"), dict) else {}
    if (
        order.get("pickupOtpVerified")
        or order.get("pickedUpAt")
        or (isinstance(otp_obj.get("pickup"), dict) and otp_obj["pickup"].get("verified"))
        or pickup_meta.get("verifiedAt")
    ):
        return True
    for r in rides:
        rs = str(r.get("status") or "").strip().upper()
        if rs in ("PICKED_UP", "IN_TRANSIT", "AT_STORE", "HANDOVER_COMPLETE", "COMPLETED", "DELIVERED"):
            return True
    st = _norm_status(order.get("status") or order.get("canonicalStatus"))
    return st in (
        "picked_up",
        "at_store",
        "processing",
        "washing",
        "ironing",
        "ready",
        "ready_for_delivery",
        "out_for_delivery",
        "delivered",
        "completed",
    )


class SupportDiagnosisService:
    async def quick_diagnose(
        self, user: User, payload: QuickDiagnosePayload
    ) -> QuickDiagnoseResponse:
        role = payload.role or "customer"
        if role == "partner":
            return await self._diagnose_partner(user, payload)
        if role == "rider":
            return await self._diagnose_rider(user, payload)
        return await self._diagnose_customer(user, payload)

    async def _diagnose_customer(
        self, user: User, payload: QuickDiagnosePayload
    ) -> QuickDiagnoseResponse:
        issue = _norm_status(payload.issueType)
        ref = payload.orderId or payload.orderNumber
        order = await _find_order_by_any(ref)

        if not order:
            return QuickDiagnoseResponse(
                issueType=payload.issueType,
                headline="Tell us how we can help",
                summary="Select an order above or share a quick detail below to start a fast support chat.",
                severity="info",
                facts=[
                    {"label": "Support Desk", "value": "Online (under 2 min reply)"},
                    {"label": "Channel", "value": "Live Chat & Photo Verification"},
                ],
                canSelfResolve=False,
                requiresPhoto=issue in ("wash_quality", "wash-quality", "missing_garment", "missing-garment", "damaged"),
                suggestedCategory=payload.issueType if payload.issueType in ("payment", "refund", "general", "partner-complaint") else "order",
                suggestedPriority="medium",
                quickReplies=[
                    "Where is my current order?",
                    "Need help with wallet or payment",
                    "I have a question about pickup slots",
                ],
                actions=[
                    QuickDiagnoseAction(
                        id="escalate",
                        label="Start Live Chat",
                        kind="escalate",
                        variant="primary",
                    )
                ],
            )

        oid = str(order.get("_id") or order.get("id") or ref)
        code = str(order.get("code") or order.get("orderNumber") or oid)
        status_norm = _norm_status(order.get("status") or order.get("canonicalStatus"))
        rides = await database.find_many(RIDES_COLLECTION, {"orderId": oid}) or []
        pickup_ride = next((r for r in rides if str(r.get("rideType") or "").lower() == "pickup"), None)
        delivery_ride = next((r for r in rides if str(r.get("rideType") or "").lower() == "delivery"), None)
        active_ride = delivery_ride if status_norm in ("ready", "ready_for_delivery", "out_for_delivery") else (pickup_ride or delivery_ride)
        rider_assigned = bool(active_ride and active_ride.get("riderId"))
        rider_name = (active_ride or {}).get("riderName") or "Captain"
        store_name = (
            order.get("partnerName")
            or (order.get("partner") or {}).get("name")
            or "Partner Laundry"
        )
        payment = order.get("payment") if isinstance(order.get("payment"), dict) else {}
        pay_mode = str(payment.get("mode") or order.get("paymentMode") or "cod").upper()
        paid_flag = bool(payment.get("paid"))
        grand_total = float(
            (order.get("totals") or {}).get("grandTotal")
            or (order.get("pricing") or {}).get("finalTotal")
            or order.get("total")
            or 0
        )
        items = order.get("items") or []
        garment_count = sum(int(it.get("quantity") or 1) for it in items if isinstance(it, dict)) or len(items)
        picked_up = _is_pickup_verified(order, rides)
        own_fleet = order.get("deliveryFleetMode") == "partner_own_fleet" or order.get("usesOwnRiders") is True

        facts: List[Dict[str, str]] = [
            {"label": "Order", "value": f"#{code}"},
            {"label": "Live Stage", "value": _fmt_status(status_norm)},
            {"label": "Laundry Partner", "value": str(store_name)},
        ]
        if garment_count:
            facts.append({"label": "Items", "value": f"{garment_count} garment(s)"})

        snapshot: Dict[str, Any] = {
            "orderId": oid,
            "orderNumber": code,
            "status": status_norm,
            "pickedUp": picked_up,
            "riderAssigned": rider_assigned,
            "ownFleet": own_fleet,
            "paymentMode": pay_mode,
            "paid": paid_flag,
        }

        # 1. Delay / Where is my rider?
        if issue in ("delay", "pickup_delay", "rider_late", "where_is_order", "order"):
            if status_norm in ("placed", "pending", "pending_partner_acceptance"):
                return QuickDiagnoseResponse(
                    issueType=payload.issueType,
                    orderId=oid,
                    orderNumber=code,
                    headline=f"#{code} is waiting for store confirmation",
                    summary=f"{store_name} is reviewing your bag details before dispatching a pickup rider. You can cancel anytime right now for a full refund.",
                    severity="info",
                    facts=facts,
                    canSelfResolve=True,
                    suggestedCategory="delay",
                    suggestedPriority="medium",
                    quickReplies=[
                        "Please ask the store to accept my order faster",
                        "I want to cancel this order",
                    ],
                    actions=[
                        QuickDiagnoseAction(
                            id="cancel_pre_pickup",
                            label="Cancel Order Free",
                            kind="self_serve",
                            variant="secondary",
                            actionKey="cancel_pre_pickup",
                        ),
                        QuickDiagnoseAction(
                            id="escalate",
                            label="Chat with Support",
                            kind="escalate",
                            variant="primary",
                        ),
                    ],
                    snapshot=snapshot,
                )

            if not picked_up and not rider_assigned and not own_fleet:
                return QuickDiagnoseResponse(
                    issueType=payload.issueType,
                    orderId=oid,
                    orderNumber=code,
                    headline="Searching for a nearby Delivery Captain",
                    summary="Your order is accepted by the store and waiting for a Captain pickup. Re-triggering dispatch pings all available Captains nearby immediately.",
                    severity="warning",
                    facts=facts + [{"label": "Captain", "value": "Searching nearby"}],
                    canSelfResolve=True,
                    suggestedCategory="delay",
                    suggestedPriority="high",
                    quickReplies=[
                        "Re-ping Captains for faster pickup",
                        "Cancel order instead",
                    ],
                    actions=[
                        QuickDiagnoseAction(
                            id="retrigger_dispatch",
                            label="Re-ping Nearby Captains",
                            kind="self_serve",
                            variant="primary",
                            actionKey="retrigger_dispatch",
                        ),
                        QuickDiagnoseAction(
                            id="cancel_pre_pickup",
                            label="Cancel Pre-Pickup",
                            kind="self_serve",
                            variant="secondary",
                            actionKey="cancel_pre_pickup",
                        ),
                    ],
                    snapshot=snapshot,
                )

            return QuickDiagnoseResponse(
                issueType=payload.issueType,
                orderId=oid,
                orderNumber=code,
                headline=(
                    f"{rider_name} is assigned to #{code}"
                    if rider_assigned
                    else f"#{code} is currently {_fmt_status(status_norm)}"
                ),
                summary=(
                    f"Order is in {_fmt_status(status_norm)} stage with {store_name}."
                    + (f" Captain {rider_name} is handling the active leg." if rider_assigned else "")
                ),
                severity="info",
                facts=facts + ([{"label": "Assigned Captain", "value": str(rider_name)}] if rider_assigned else []),
                canSelfResolve=False,
                suggestedCategory="delay",
                suggestedPriority="medium",
                quickReplies=[
                    "Share live ETA for my pickup/delivery",
                    "Captain is delayed beyond expected time",
                    "Need urgent delivery callback",
                ],
                actions=[
                    QuickDiagnoseAction(
                        id="escalate",
                        label="Chat with Priority Support",
                        kind="escalate",
                        variant="primary",
                    )
                ],
                snapshot=snapshot,
            )

        # 2. Cancel / Modify pre-pickup
        if issue in ("cancel", "cancellation", "modify"):
            if status_norm == "cancelled":
                return QuickDiagnoseResponse(
                    issueType=payload.issueType,
                    orderId=oid,
                    orderNumber=code,
                    headline=f"#{code} is already cancelled",
                    summary="No further pickup will happen. Paid online amounts are refunded directly to your QuickPress Wallet.",
                    severity="info",
                    facts=facts,
                    canSelfResolve=False,
                    suggestedCategory="refund",
                    suggestedPriority="low",
                    quickReplies=["Check refund credit in wallet"],
                    actions=[
                        QuickDiagnoseAction(
                            id="view_wallet",
                            label="Open Wallet",
                            kind="navigate",
                            variant="primary",
                            targetPath="/wallet",
                        )
                    ],
                    snapshot=snapshot,
                )

            if not picked_up and status_norm != "delivered":
                return QuickDiagnoseResponse(
                    issueType=payload.issueType,
                    orderId=oid,
                    orderNumber=code,
                    headline=f"Instant cancellation eligible for #{code}",
                    summary=(
                        f"Your pickup OTP has not been verified yet. You can cancel in 1 tap right now"
                        + (f" and receive ₹{grand_total:.0f} back in your wallet instantly." if paid_flag or pay_mode == "WALLET" else " with zero fee.")
                    ),
                    severity="info",
                    facts=facts + [{"label": "Pickup OTP", "value": "Not Verified (Free Cancel)"}],
                    canSelfResolve=True,
                    suggestedCategory="refund",
                    suggestedPriority="medium",
                    quickReplies=["Cancel and refund my order"],
                    actions=[
                        QuickDiagnoseAction(
                            id="cancel_pre_pickup",
                            label="Cancel Order Now",
                            kind="self_serve",
                            variant="danger",
                            actionKey="cancel_pre_pickup",
                        ),
                        QuickDiagnoseAction(
                            id="escalate",
                            label="Change Bag / Time via Chat",
                            kind="escalate",
                            variant="secondary",
                        ),
                    ],
                    snapshot=snapshot,
                )

            return QuickDiagnoseResponse(
                issueType=payload.issueType,
                orderId=oid,
                orderNumber=code,
                headline="Clothes already picked up",
                summary=f"Because pickup OTP was verified and garments are with {store_name}, self-serve cancellation is locked. Connect with Support if you need an urgent hold.",
                severity="warning",
                facts=facts + [{"label": "Pickup OTP", "value": "Verified"}],
                canSelfResolve=False,
                suggestedCategory="order",
                suggestedPriority="high",
                quickReplies=[
                    "Request urgent return before washing starts",
                    "I added wrong instructions",
                ],
                actions=[
                    QuickDiagnoseAction(
                        id="escalate",
                        label="Request Store Hold in Chat",
                        kind="escalate",
                        variant="primary",
                    )
                ],
                snapshot=snapshot,
            )

        # 3. Payment / Refund
        if issue in ("payment", "refund", "payment_refund"):
            refund_txs = await database.find_many(
                "wallet_transactions",
                {"user_id": user.id, "kind": "refund"},
            ) or []
            matched_refund = next(
                (t for t in refund_txs if code in str(t.get("description") or "") or oid in str(t.get("reference") or "")),
                None,
            )
            refund_status_txt = (
                f"₹{float(matched_refund.get('amount') or 0):.2f} credited to QuickPress Wallet"
                if matched_refund
                else ("Paid online" if paid_flag else f"{pay_mode} (unpaid / pay on delivery)")
            )
            return QuickDiagnoseResponse(
                issueType=payload.issueType,
                orderId=oid,
                orderNumber=code,
                headline="Payment & Refund Check",
                summary=(
                    f"Order #{code} ({pay_mode}): {refund_status_txt}. "
                    "Bank/UPI gateway reversals settle within 3-5 business days; wallet refunds credit immediately."
                ),
                severity="info",
                facts=facts + [
                    {"label": "Order Total", "value": f"₹{grand_total:.2f}"},
                    {"label": "Payment State", "value": refund_status_txt},
                ],
                canSelfResolve=False,
                suggestedCategory="refund" if status_norm == "cancelled" or matched_refund else "payment",
                suggestedPriority="medium",
                quickReplies=[
                    "Money deducted twice during payment",
                    "Refund not reflected in my bank yet",
                    "Need GST invoice / receipt copy",
                ],
                actions=[
                    QuickDiagnoseAction(
                        id="open_wallet",
                        label="Check Wallet Ledger",
                        kind="navigate",
                        variant="secondary",
                        targetPath="/wallet",
                    ),
                    QuickDiagnoseAction(
                        id="escalate",
                        label="Talk to Billing Support",
                        kind="escalate",
                        variant="primary",
                    ),
                ],
                snapshot=snapshot,
            )

        # 4. Wash Quality / Missing / Damaged Garment -> Mandatory Photo Verification
        if issue in ("wash_quality", "wash-quality", "missing_garment", "missing-garment", "damaged", "garment"):
            return QuickDiagnoseResponse(
                issueType=payload.issueType,
                orderId=oid,
                orderNumber=code,
                headline="Photo verification speeds up claims",
                summary="Upload 1-3 clear garment or bag tag photos so Quality Care can inspect with the store immediately and process any eligible re-wash or compensation.",
                severity="urgent",
                facts=facts + [{"label": "Proof Required", "value": "Garment / Tag Photo"}],
                canSelfResolve=False,
                requiresPhoto=True,
                suggestedCategory="missing-garment" if "missing" in issue else "wash-quality",
                suggestedPriority="high",
                quickReplies=[
                    "One or more garments are missing from the bag",
                    "Stain not removed / re-wash needed",
                    "Garment color bleed or fabric damage",
                ],
                actions=[
                    QuickDiagnoseAction(
                        id="photo_claim",
                        label="Upload Photo & Start Claim Chat",
                        kind="photo_claim",
                        variant="primary",
                        requiresPhoto=True,
                    )
                ],
                snapshot=snapshot,
            )

        return QuickDiagnoseResponse(
            issueType=payload.issueType,
            orderId=oid,
            orderNumber=code,
            headline=f"Support ready for Order #{code}",
            summary=f"Current stage: {_fmt_status(status_norm)} at {store_name}. Pick a quick question or start live chat.",
            severity="info",
            facts=facts,
            suggestedCategory="order",
            quickReplies=[
                "Where is my order right now?",
                "Issue with garment quality or count",
                "Help with payment or invoice",
            ],
            actions=[
                QuickDiagnoseAction(
                    id="escalate",
                    label="Open Support Chat",
                    kind="escalate",
                    variant="primary",
                )
            ],
            snapshot=snapshot,
        )

    async def _diagnose_partner(
        self, user: User, payload: QuickDiagnosePayload
    ) -> QuickDiagnoseResponse:
        from app.db.partner_repositories import partner_repository, partner_wallet_repository

        issue = _norm_status(payload.issueType)
        partner_id = "partner_demo_1"
        try:
            partner_id = await partner_repository.resolve_partner_id(user)
        except Exception:
            partner_id = user.id

        order = await _find_order_by_any(payload.orderId or payload.orderNumber)
        if issue in ("payout", "payout_settlement", "settlement", "payment", "wallet"):
            w = await partner_wallet_repository.wallet(partner_id)
            balance = float((w or {}).get("balance") or (w or {}).get("currentBalance") or (w or {}).get("pendingBalance") or 0)
            total_earn = float((w or {}).get("totalEarned") or (w or {}).get("totalEarnings") or 0)
            txs = await partner_wallet_repository.transactions(partner_id) or []
            partner_doc = (
                await database.find_one("partner_profiles", {"$or": [{"_id": partner_id}, {"partnerId": partner_id}]})
                or await database.find_one("partners", {"_id": partner_id})
                or {}
            )
            bank_verified = bool(
                (partner_doc.get("bankAccount") or {}).get("accountNumber")
                or (partner_doc.get("kyc") or {}).get("bankVerified")
            )
            return QuickDiagnoseResponse(
                issueType=payload.issueType,
                headline="Store Wallet & Payout Check",
                summary=(
                    f"Available store balance: ₹{balance:,.2f}. Payouts settle automatically to your verified bank every 7 days "
                    + ("and instant withdrawal is active." if bank_verified else "once bank details are verified.")
                ),
                severity="info" if bank_verified else "warning",
                facts=[
                    {"label": "Current Balance", "value": f"₹{balance:,.2f}"},
                    {"label": "Total Earned", "value": f"₹{total_earn:,.2f}"},
                    {"label": "Recent Entries", "value": f"{len(txs)} ledger item(s)"},
                    {"label": "Bank Setup", "value": "Verified" if bank_verified else "Action Required"},
                ],
                canSelfResolve=False,
                suggestedCategory="payout",
                suggestedPriority="medium" if bank_verified else "high",
                quickReplies=[
                    "When will my next weekly settlement clear?",
                    "An order payout is missing from ledger",
                    "Need help updating store bank account",
                ],
                actions=[
                    QuickDiagnoseAction(
                        id="escalate",
                        label="Chat with Partner Finance",
                        kind="escalate",
                        variant="primary",
                    )
                ],
                snapshot={"partnerId": partner_id, "balance": balance, "bankVerified": bank_verified},
            )

        if order:
            oid = str(order.get("_id") or order.get("id"))
            code = str(order.get("code") or order.get("orderNumber") or oid)
            status_norm = _norm_status(order.get("status") or order.get("canonicalStatus"))
            rides = await database.find_many(RIDES_COLLECTION, {"orderId": oid}) or []
            open_ride = next(
                (r for r in rides if str(r.get("status") or "").upper() in ("SEARCHING", "PENDING", "ACCEPTED", "ARRIVED", "PICKED_UP")),
                None,
            )
            rider_assigned = bool(open_ride and open_ride.get("riderId"))
            own_fleet = order.get("deliveryFleetMode") == "partner_own_fleet" or order.get("usesOwnRiders") is True
            facts = [
                {"label": "Order", "value": f"#{code}"},
                {"label": "Status", "value": _fmt_status(status_norm)},
                {"label": "Fleet Mode", "value": "Own Riders" if own_fleet else "QuickPress Fleet"},
                {"label": "Captain", "value": str((open_ride or {}).get("riderName") or ("Not needed" if own_fleet else "Searching"))},
            ]
            snapshot = {"orderId": oid, "orderNumber": code, "status": status_norm, "ownFleet": own_fleet, "riderAssigned": rider_assigned}

            if issue in ("rider_delay", "rider-pickup-delay", "no_rider", "dispatch", "delivery") and not own_fleet and not rider_assigned:
                return QuickDiagnoseResponse(
                    issueType=payload.issueType,
                    orderId=oid,
                    orderNumber=code,
                    headline=f"Re-trigger Flash Dispatch for #{code}",
                    summary="No Captain has locked this leg yet. Tap Re-trigger Dispatch to broadcast immediately to nearby available Captains.",
                    severity="warning",
                    facts=facts,
                    canSelfResolve=True,
                    suggestedCategory="dispatch",
                    suggestedPriority="high",
                    quickReplies=[
                        "Broadcast again to nearby Captains",
                        "Order is packed and ready at counter",
                    ],
                    actions=[
                        QuickDiagnoseAction(
                            id="retrigger_dispatch",
                            label="Re-trigger Rider Broadcast",
                            kind="self_serve",
                            variant="primary",
                            actionKey="retrigger_dispatch",
                        ),
                        QuickDiagnoseAction(
                            id="escalate",
                            label="Chat with Fleet Ops",
                            kind="escalate",
                            variant="secondary",
                        ),
                    ],
                    snapshot=snapshot,
                )

            if issue in ("garment_damage", "damage", "weight_discrepancy", "missing"):
                return QuickDiagnoseResponse(
                    issueType=payload.issueType,
                    orderId=oid,
                    orderNumber=code,
                    headline="Upload incoming garment proof for store protection",
                    summary="Attach clear pre-wash photos right away so store liability stays protected during review.",
                    severity="urgent",
                    facts=facts,
                    requiresPhoto=True,
                    suggestedCategory="order",
                    suggestedPriority="high",
                    quickReplies=[
                        "Pre-existing stain/tear noticed during count",
                        "Weight or item count mismatch at counter",
                    ],
                    actions=[
                        QuickDiagnoseAction(
                            id="photo_claim",
                            label="Attach Proof & Chat",
                            kind="photo_claim",
                            variant="primary",
                            requiresPhoto=True,
                        )
                    ],
                    snapshot=snapshot,
                )

            if issue in ("customer_unreachable", "customer-issue"):
                return QuickDiagnoseResponse(
                    issueType=payload.issueType,
                    orderId=oid,
                    orderNumber=code,
                    headline="Record unreachable customer checkpoint",
                    summary="Log a timestamped unreachable record before escalating so your SLA score is protected.",
                    severity="warning",
                    facts=facts,
                    canSelfResolve=True,
                    suggestedCategory="customer-issue",
                    suggestedPriority="high",
                    quickReplies=["Customer phone unreachable after 3 calls"],
                    actions=[
                        QuickDiagnoseAction(
                            id="log_unreachable",
                            label="Log Unreachable Audit",
                            kind="self_serve",
                            variant="secondary",
                            actionKey="log_unreachable_checkpoint",
                        ),
                        QuickDiagnoseAction(
                            id="escalate",
                            label="Chat with Store Desk",
                            kind="escalate",
                            variant="primary",
                        ),
                    ],
                    snapshot=snapshot,
                )

        return QuickDiagnoseResponse(
            issueType=payload.issueType,
            headline="Merchant Help Desk Ready",
            summary="Start a real-time chat with QuickPress Merchant Support or attach counter photos.",
            severity="info",
            facts=[
                {"label": "Partner Desk", "value": "Live Chat Connected"},
                {"label": "Target Response", "value": "Under 2 minutes"},
            ],
            suggestedCategory="general",
            quickReplies=[
                "Captain delayed for counter pickup",
                "Customer garment count discrepancy",
                "Question about settlement or GST",
            ],
            actions=[
                QuickDiagnoseAction(
                    id="escalate",
                    label="Start Live Partner Chat",
                    kind="escalate",
                    variant="primary",
                )
            ],
        )

    async def _diagnose_rider(
        self, user: User, payload: QuickDiagnosePayload
    ) -> QuickDiagnoseResponse:
        from app.db.rider_repositories import rider_profile_repository

        issue = _norm_status(payload.issueType)
        rider_id = user.id
        try:
            rider_id = await rider_profile_repository.resolve_rider_id(user)
        except Exception:
            pass

        wallet = (
            await database.find_one(
                "rider_wallets",
                {"$or": [{"_id": rider_id}, {"riderId": rider_id}, {"userId": user.id}, {"_id": user.id}]},
            )
            or {}
        )
        bal = float(wallet.get("balance") or wallet.get("walletBalance") or 0)
        cod = float(wallet.get("codCollected") or wallet.get("codFloat") or 0)

        order = await _find_order_by_any(payload.orderId or payload.orderNumber)
        oid = str((order or {}).get("_id") or (order or {}).get("id") or "")
        code = str((order or {}).get("code") or (order or {}).get("orderNumber") or oid)

        if issue in ("payout", "payout_wallet", "wallet", "cod", "earning"):
            return QuickDiagnoseResponse(
                issueType=payload.issueType,
                orderId=oid or None,
                orderNumber=code or None,
                headline="Captain Wallet & COD Float Audit",
                summary=(
                    f"Available earnings: ₹{bal:,.2f} · Pending COD float: ₹{cod:,.2f}. "
                    "Pickup payouts credit when Store confirms Handover OTP; Delivery payouts credit right at Customer OTP."
                ),
                severity="info",
                facts=[
                    {"label": "Wallet Balance", "value": f"₹{bal:,.2f}"},
                    {"label": "COD Collected", "value": f"₹{cod:,.2f}"},
                    {"label": "Commission", "value": "0% (100% Captain Keep)"},
                ],
                canSelfResolve=False,
                suggestedCategory="payout",
                suggestedPriority="high" if bal <= 0 and oid else "medium",
                quickReplies=[
                    "Pickup payout did not credit after store drop",
                    "Need help clearing COD float limit",
                    "Withdrawal pending in bank",
                ],
                actions=[
                    QuickDiagnoseAction(
                        id="escalate",
                        label="Chat with Fleet Finance",
                        kind="escalate",
                        variant="primary",
                    )
                ],
                snapshot={"riderId": rider_id, "balance": bal, "codCollected": cod},
            )

        if issue in ("customer_issue", "customer-issue", "unreachable", "address_issue"):
            return QuickDiagnoseResponse(
                issueType=payload.issueType,
                orderId=oid or None,
                orderNumber=code or None,
                headline="Customer Unreachable / OTP Protocol",
                summary="Call from masked dialer and tap Log Unreachable Attempt so GPS + timestamp are stamped before leaving doorstep.",
                severity="warning",
                facts=[
                    {"label": "Active Trip", "value": f"#{code}" if code else "Current Trip"},
                    {"label": "Protocol", "value": "3 calls + GPS timestamp"},
                ],
                canSelfResolve=bool(oid),
                suggestedCategory="customer-issue",
                suggestedPriority="high",
                quickReplies=[
                    "Customer phone switched off / not picking up",
                    "Customer not sharing OTP at door",
                    "Pin location is different from house address",
                ],
                actions=[
                    *(
                        [
                            QuickDiagnoseAction(
                                id="log_unreachable",
                                label="Log Unreachable + GPS Proof",
                                kind="self_serve",
                                variant="secondary",
                                actionKey="log_unreachable_checkpoint",
                            )
                        ]
                        if oid
                        else []
                    ),
                    QuickDiagnoseAction(
                        id="escalate",
                        label="Chat with Fleet Ops",
                        kind="escalate",
                        variant="primary",
                    ),
                ],
                snapshot={"riderId": rider_id, "orderId": oid, "orderNumber": code},
            )

        if issue in ("store_partner", "store-partner", "store_wait", "store_refusal"):
            return QuickDiagnoseResponse(
                issueType=payload.issueType,
                orderId=oid or None,
                orderNumber=code or None,
                headline="Store Handover / Delay Support",
                summary="If the store is closed or taking longer than 15 minutes for handover OTP, capture a storefront photo and ping Fleet Ops immediately.",
                severity="warning",
                facts=[
                    {"label": "Order Ref", "value": f"#{code}" if code else "Active Store Drop"},
                    {"label": "Wait Protection", "value": "Upload storefront/bag photo"},
                ],
                requiresPhoto=True,
                suggestedCategory="store-partner",
                suggestedPriority="high",
                quickReplies=[
                    "Store shutter closed at arrival",
                    "Store partner delaying handover OTP verification",
                    "Store refused to accept laundry bag",
                ],
                actions=[
                    QuickDiagnoseAction(
                        id="photo_claim",
                        label="Upload Store Photo & Chat",
                        kind="photo_claim",
                        variant="primary",
                        requiresPhoto=True,
                    )
                ],
                snapshot={"riderId": rider_id, "orderId": oid, "orderNumber": code},
            )

        return QuickDiagnoseResponse(
            issueType=payload.issueType,
            orderId=oid or None,
            orderNumber=code or None,
            headline="Captain Live Fleet Desk Ready",
            summary="Share trip details, live GPS pin, or a photo so Fleet Ops resolves your trip blocker without losing ride count.",
            severity="info",
            facts=[
                {"label": "Fleet Desk", "value": "24/7 Priority Line"},
                {"label": "Active Order", "value": f"#{code}" if code else "General Trip"},
            ],
            suggestedCategory="trip" if oid else "general",
            suggestedPriority="medium",
            quickReplies=[
                "Need live navigation / address assistance",
                "Payment or trip fare question",
                "Vehicle or KYC document update",
            ],
            actions=[
                QuickDiagnoseAction(
                    id="escalate",
                    label="Connect to Fleet Ops Chat",
                    kind="escalate",
                    variant="primary",
                )
            ],
        )

    async def execute_self_serve(
        self, user: User, payload: SelfServeActionPayload
    ) -> SelfServeActionResponse:
        key = _norm_status(payload.actionKey)

        if key == "cancel_pre_pickup":
            if not payload.orderId:
                raise ValueError("orderId is required to cancel an order")
            from app.db.order_repositories import order_repository

            order = await order_repository.cancel(
                user.id,
                payload.orderId,
                payload.reason or "Cancelled via Zomato-style self-serve support",
            )
            if order is None:
                raise ValueError("Order not found or cannot be cancelled")
            return SelfServeActionResponse(
                ok=True,
                actionKey=key,
                title=f"Order #{order.code} Cancelled",
                message="Your order has been cancelled cleanly. Any online/wallet payment is refunded to your QuickPress Wallet immediately.",
                resolved=True,
                ticketId=payload.ticketId,
                data={"orderId": order.id, "orderCode": order.code, "status": "cancelled"},
            )

        if key == "retrigger_dispatch":
            if not payload.orderId:
                raise ValueError("orderId is required to re-trigger dispatch")
            order = await _find_order_by_any(payload.orderId)
            if not order:
                raise ValueError("Order not found")
            if order.get("deliveryFleetMode") == "partner_own_fleet" or order.get("usesOwnRiders") is True:
                return SelfServeActionResponse(
                    ok=True,
                    actionKey=key,
                    title="Own-Fleet Order",
                    message="This store handles pickup/delivery with its own in-house riders.",
                    resolved=False,
                    ticketId=payload.ticketId,
                )

            oid = str(order.get("_id") or order.get("id"))
            code = str(order.get("code") or order.get("orderNumber") or oid)
            rides = await database.find_many(RIDES_COLLECTION, {"orderId": oid}) or []
            searching_ride = next(
                (r for r in rides if str(r.get("status") or "").upper() in ("SEARCHING", "PENDING", "OPEN")),
                None,
            )
            st_norm = _norm_status(order.get("status") or order.get("canonicalStatus"))

            if searching_ride:
                await smart_2ride_engine.dispatch_next_offer(str(searching_ride["_id"]))
                msg = f"Fresh broadcast sent to nearby online Captains for #{code}."
            elif st_norm in ("ready", "ready_for_delivery"):
                created = await smart_2ride_engine.create_ride_2_delivery(oid)
                msg = (
                    f"Delivery ride created and broadcast to nearby Captains for #{code}."
                    if created
                    else f"#{code} already has an active delivery leg."
                )
            elif st_norm in ("accepted", "confirmed", "pickup_assigned", "searching_rider", "looking_for_rider"):
                created = await smart_2ride_engine.create_ride_1_pickup(oid)
                msg = (
                    f"Pickup ride broadcast started for #{code}."
                    if created
                    else f"#{code} already has an active pickup search."
                )
            else:
                msg = f"Order #{code} is currently {_fmt_status(st_norm)}, so no open dispatch re-trigger is needed."

            return SelfServeActionResponse(
                ok=True,
                actionKey=key,
                title="Captain Broadcast Refreshed",
                message=msg,
                resolved=bool(searching_ride),
                ticketId=payload.ticketId,
                data={"orderId": oid, "orderCode": code},
            )

        if key == "log_unreachable_checkpoint":
            if not payload.orderId:
                raise ValueError("orderId is required to log an unreachable checkpoint")
            order = await _find_order_by_any(payload.orderId)
            if not order:
                raise ValueError("Order not found")
            oid = str(order.get("_id") or order.get("id"))
            code = str(order.get("code") or order.get("orderNumber") or oid)
            now = _now_iso()
            logs = list(order.get("reachabilityLogs") or [])
            logs.append({
                "id": f"chk-{uuid.uuid4().hex[:8]}",
                "byUserId": user.id,
                "role": payload.role,
                "reason": payload.reason or "Customer unreachable at phone/doorstep",
                "loggedAt": now,
            })
            coll = "customer_orders" if await database.find_one("customer_orders", {"_id": oid}) else "orders"
            await database.update(coll, {"_id": oid}, {"reachabilityLogs": logs, "updatedAt": now})
            return SelfServeActionResponse(
                ok=True,
                actionKey=key,
                title="Checkpoint Logged",
                message=f"Timestamped unreachable log #{len(logs)} recorded on Order #{code}. Your trip/store SLA is protected.",
                resolved=False,
                ticketId=payload.ticketId,
                data={"orderId": oid, "count": len(logs), "loggedAt": now},
            )

        raise ValueError(f"Unsupported self-serve action: {payload.actionKey}")


support_diagnosis_service = SupportDiagnosisService()

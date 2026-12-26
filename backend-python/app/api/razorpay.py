"""Razorpay gateway routes — Phase 5 · Sprint 5.6.

Endpoints:
- GET  /api/payments/razorpay/config
- POST /api/payments/razorpay/order
- POST /api/payments/razorpay/verify
- POST /api/payments/razorpay/failure
- POST /api/payments/razorpay/simulate
- POST /api/payments/razorpay/webhook
- GET  /api/payments/gateway
- GET  /api/payments/gateway/{payment_id}
- POST /api/payments/{payment_id}/refund
- GET  /api/refunds
- GET  /api/refunds/{refund_id}
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status

from app.config import get_settings
from app.core.deps import current_user
from app.db import payment_repositories as repo
from app.db.client import database
from app.models.payment import (
    CheckoutQrResponse,
    CreateOrderPayload,
    GatewayPayment,
    PaymentFailurePayload,
    PaymentStatusResponse,
    PaymentVerificationResult,
    RazorpayConfig,
    RazorpayOrderResult,
    RazorpaySuccessPayload,
    RazorpayTokensResponse,
    RefundRequestPayload,
    SimulateCheckoutPayload,
)
from app.models.user import User
from app.services import razorpay_client

logger = logging.getLogger(__name__)

router = APIRouter(tags=["razorpay-payments"])

WEBHOOK_EVENTS_COLL = "processed_webhook_events"


def _fail(error: repo.PaymentError) -> HTTPException:
    return HTTPException(status_code=error.status_code, detail=error.message)


@router.get("/payments/razorpay/config", response_model=RazorpayConfig)
async def razorpay_config() -> RazorpayConfig:
    """Publishable Razorpay client configuration."""
    return RazorpayConfig(**repo.config())


@router.post("/payments/razorpay/order", response_model=RazorpayOrderResult)
async def create_order(
    payload: CreateOrderPayload,
    user: User = Depends(current_user),
) -> RazorpayOrderResult:
    """Create a server-side Razorpay order and debit any requested wallet portion."""
    try:
        result = await repo.create_order(user, payload.model_dump())
    except repo.PaymentError as error:
        raise _fail(error) from error
    return RazorpayOrderResult(**result)


@router.post("/payments/razorpay/verify", response_model=PaymentVerificationResult)
async def verify_payment(
    payload: RazorpaySuccessPayload,
    user: User = Depends(current_user),
) -> PaymentVerificationResult:
    """Verify Razorpay payment signature cryptographically server-to-server."""
    try:
        result = await repo.verify_payment(user, payload.model_dump())
    except repo.PaymentError as error:
        raise _fail(error) from error
    return PaymentVerificationResult(**result)


@router.get("/payments/razorpay/tokens", response_model=RazorpayTokensResponse)
async def list_razorpay_tokens(user: User = Depends(current_user)) -> RazorpayTokensResponse:
    """List RBI-tokenized saved cards / UPI instruments for the logged-in user."""
    try:
        return RazorpayTokensResponse(**await repo.list_saved_tokens(user))
    except repo.PaymentError as error:
        raise _fail(error) from error


@router.delete("/payments/razorpay/tokens/{token_id}")
async def delete_razorpay_token(token_id: str, user: User = Depends(current_user)) -> dict:
    """Delete a saved Razorpay token."""
    try:
        return await repo.delete_saved_token(user, token_id)
    except repo.PaymentError as error:
        raise _fail(error) from error


@router.post("/payments/razorpay/{payment_id}/qr", response_model=CheckoutQrResponse)
async def create_checkout_qr(payment_id: str, user: User = Depends(current_user)) -> CheckoutQrResponse:
    """Generate a single-use Razorpay Dynamic UPI QR linked to an in-app payment."""
    try:
        return CheckoutQrResponse(**await repo.create_checkout_qr(user, payment_id))
    except repo.PaymentError as error:
        raise _fail(error) from error


@router.get("/payments/razorpay/{payment_id}/status", response_model=PaymentStatusResponse)
async def get_checkout_payment_status(payment_id: str, user: User = Depends(current_user)) -> PaymentStatusResponse:
    """Poll and reconcile live payment state from Razorpay (Dynamic QR & UPI App Switch fallback)."""
    try:
        return PaymentStatusResponse(**await repo.check_payment_status(user, payment_id))
    except repo.PaymentError as error:
        raise _fail(error) from error


@router.post("/payments/razorpay/failure")
async def record_failure(
    payload: PaymentFailurePayload,
    user: User = Depends(current_user),
) -> dict:
    """Persist client-reported failure or checkout dismissal."""
    try:
        return await repo.record_failure(user, payload.model_dump())
    except repo.PaymentError as error:
        raise _fail(error) from error


@router.post("/payments/razorpay/simulate", response_model=RazorpaySuccessPayload)
async def simulate_checkout(
    payload: SimulateCheckoutPayload,
    user: User = Depends(current_user),
) -> RazorpaySuccessPayload:
    """TEST-MODE ONLY mock signature generator for local automated test suites."""
    try:
        return RazorpaySuccessPayload(**await repo.simulate_checkout(user, payload.gatewayOrderId))
    except repo.PaymentError as error:
        raise _fail(error) from error


@router.post("/payments/razorpay/webhook")
async def razorpay_webhook(
    request: Request,
    x_razorpay_signature: str = Header("", alias="x-razorpay-signature"),
) -> dict:
    """Public Razorpay server-to-server webhook handler.

    Verifies HMAC-SHA256 signature using RAZORPAY_WEBHOOK_SECRET and updates
    payment/order states idempotently.
    """
    raw_body = await request.body()
    try:
        payload = await request.json()
    except Exception:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid JSON payload.")

    import os
    cfg = razorpay_client.get_pg_config()
    secret = (os.getenv("RAZORPAY_WEBHOOK_SECRET") if "RAZORPAY_WEBHOOK_SECRET" in os.environ else (cfg.get("webhook_secret") or "")).strip()
    settings = get_settings()
    is_prod = (os.getenv("APP_ENV") or getattr(settings, "app_env", "") or "").lower() in ("production", "prod")

    if (is_prod or settings.razorpay_is_production) and not secret:
        logger.error("Razorpay webhook received in production/live mode but RAZORPAY_WEBHOOK_SECRET is unconfigured!")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Payment gateway webhook secret is unconfigured.",
        )

    if secret:
        if not x_razorpay_signature or not razorpay_client.verify_webhook_signature(
            raw_body=raw_body,
            signature=x_razorpay_signature,
            secret=secret,
        ):
            logger.warning("Razorpay webhook signature mismatch.")
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid webhook signature.")

    event_id = payload.get("event_id") or payload.get("id") or f"evt_{hash(raw_body)}"
    event_type = payload.get("event") or ""

    # Idempotency check
    existing = await database.find_one(WEBHOOK_EVENTS_COLL, {"_id": event_id})
    if existing:
        logger.info("Razorpay webhook event %s already processed. Skipping.", event_id)
        return {"ok": True, "status": "already_processed", "eventId": event_id}

    try:
        await database.collection(WEBHOOK_EVENTS_COLL).insert_one(
            {
                "_id": event_id,
                "event_type": event_type,
                "gateway": "razorpay",
                "payload": payload,
                "processed_at": repo.now_iso(),
            }
        )
    except Exception as exc:
        err_str = str(exc).lower()
        if "duplicate" in err_str or "11000" in err_str or "unique" in err_str:
            logger.info("Razorpay webhook event %s already processed (concurrent duplicate). Skipping.", event_id)
            return {"ok": True, "status": "already_processed", "eventId": event_id}
        raise

    logger.info("Processing Razorpay webhook event: %s (%s)", event_type, event_id)

    # Handle payment, QR Code, UPI Payment Link, and Refund events
    payload_data = payload.get("payload") or {}
    entity = payload_data.get("payment", {}).get("entity", {}) or {}
    order_entity = payload_data.get("order", {}).get("entity", {}) or {}
    qr_entity = payload_data.get("qr_code", {}).get("entity", {}) or {}
    plink_entity = payload_data.get("payment_link", {}).get("entity", {}) or {}
    refund_entity = payload_data.get("refund", {}).get("entity", {}) or {}

    rzp_payment_id = entity.get("id")
    rzp_order_id = entity.get("order_id") or order_entity.get("id")
    rzp_qr_id = qr_entity.get("id") or entity.get("qr_code_id") or plink_entity.get("id")
    notes = {
        **(order_entity.get("notes") or {}),
        **(entity.get("notes") or {}),
        **(qr_entity.get("notes") or {}),
        **(plink_entity.get("notes") or {}),
    }
    acquirer = entity.get("acquirer_data") or {}
    utr = acquirer.get("rrn") or acquirer.get("upi_transaction_id") or entity.get("vpa")
    captured_amount = (
        float(entity["amount"]) / 100.0
        if entity.get("amount")
        else (float(qr_entity["payments_amount_received"]) / 100.0 if qr_entity.get("payments_amount_received") else None)
    )

    doorstep_match = None
    if not (rzp_qr_id or notes.get("qrFlow") == "rider_doorstep" or notes.get("flow") == "checkout_qr") and (
        rzp_order_id or rzp_payment_id
    ):
        or_clauses = []
        if rzp_order_id:
            or_clauses.append({"gatewayOrderId": rzp_order_id})
        if rzp_payment_id:
            or_clauses.append({"_id": rzp_payment_id})
        if or_clauses:
            doorstep_match = await database.find_one(repo.DOORSTEP_QRS, {"$or": or_clauses})

    if event_type in ("qr_code.credited", "payment_link.paid") or (
        event_type == "payment.captured"
        and (
            rzp_qr_id
            or notes.get("qrFlow") == "rider_doorstep"
            or notes.get("flow") == "checkout_qr"
            or doorstep_match is not None
        )
    ):
        if notes.get("flow") == "checkout_qr" or (notes.get("paymentId") and notes.get("qrFlow") != "rider_doorstep"):
            await repo.reconcile_checkout_qr(
                notes.get("paymentId"),
                qr_id=rzp_qr_id,
                gateway_payment_id=rzp_payment_id,
                utr=utr,
            )
            logger.info("Razorpay webhook confirmed checkout QR paymentId=%s qr=%s", notes.get("paymentId"), rzp_qr_id)
        else:
            await repo.mark_order_qr_paid(
                notes.get("orderId") or (doorstep_match or {}).get("orderId"),
                qr_id=rzp_qr_id or (doorstep_match or {}).get("_id"),
                gateway_order_id=rzp_order_id or (doorstep_match or {}).get("gatewayOrderId"),
                gateway_payment_id=rzp_payment_id,
                utr=utr,
                amount=captured_amount,
                rider_id=notes.get("riderId") or (doorstep_match or {}).get("riderId"),
            )
            logger.info(
                "Razorpay webhook confirmed doorstep QR payment for order=%s qr=%s rzp_order=%s",
                notes.get("orderId") or (doorstep_match or {}).get("orderId"),
                rzp_qr_id or (doorstep_match or {}).get("_id"),
                rzp_order_id,
            )

    elif event_type in ("payment.captured", "order.paid") and rzp_order_id:
        purpose = str(notes.get("purpose") or "").strip()
        link = await database.find_one(repo.ORDER_SECRETS, {"_id": rzp_order_id})
        if link:
            payment_doc = await repo._payment_doc(link["paymentId"])
            if payment_doc:
                if payment_doc.get("status") != "paid":
                    payment_doc["status"] = "paid"
                    payment_doc["signatureVerified"] = True
                    payment_doc["gatewayPaymentId"] = rzp_payment_id or payment_doc.get("gatewayPaymentId")
                    payment_doc["updatedAt"] = repo.now_iso()
                    await repo._save_payment(payment_doc)
                await repo.fulfill_verified_payment(payment_doc, gateway_payment_id=rzp_payment_id)
                logger.info("Razorpay webhook fulfilled gateway payment %s", payment_doc["_id"])
        else:
            # Check Captain COD Deposit orders
            deposit_order = await database.find_one("rider_deposit_orders", {"_id": rzp_order_id})
            if deposit_order or purpose == "captain_cod_deposit":
                resolved_rider_id = (deposit_order or {}).get("riderId") or notes.get("riderId") or notes.get("rider_id")
                dep_amount = float((deposit_order or {}).get("amount") or captured_amount or notes.get("amount") or 0)
                if resolved_rider_id and dep_amount > 0 and rzp_payment_id:
                    from app.api.rider import record_verified_rider_cod_deposit
                    await record_verified_rider_cod_deposit(
                        resolved_id=str(resolved_rider_id),
                        amount=dep_amount,
                        order_id=rzp_order_id,
                        payment_id=str(rzp_payment_id),
                    )
                    logger.info("Razorpay webhook reconciled captain COD deposit rider=%s order=%s", resolved_rider_id, rzp_order_id)

            # Check Membership subscription orders
            mem_order = await database.find_one("membership_orders", {"_id": rzp_order_id})
            if mem_order or purpose.startswith("QuickPress Membership"):
                mem_user_id = (mem_order or {}).get("userId") or notes.get("userId")
                plan_id = (mem_order or {}).get("planId") or notes.get("planId")
                billing_cycle = (mem_order or {}).get("billingCycle") or notes.get("billingCycle") or "monthly"
                if mem_user_id and plan_id and rzp_payment_id:
                    user_doc = await database.collection("users").find_one({"_id": mem_user_id})
                    if user_doc:
                        from app.api.membership import fulfill_verified_membership_order
                        await fulfill_verified_membership_order(
                            user=User.from_document(user_doc),
                            plan_id=str(plan_id),
                            billing_cycle=str(billing_cycle),
                            payment_id=str(rzp_payment_id),
                            order_id=rzp_order_id,
                        )
                        logger.info("Razorpay webhook activated membership user=%s plan=%s", mem_user_id, plan_id)

            # Check Captain Delivery Kit orders
            kit_order = await database.find_one("rider_kit_pending_orders", {"_id": rzp_order_id})
            if kit_order or purpose == "QUICKPRESS_CAPTAIN_DELIVERY_KIT":
                rider_phone = (kit_order or {}).get("riderPhone") or notes.get("riderPhone")
                if rider_phone and rzp_payment_id:
                    from app.api.rider_delivery_kit import fulfill_verified_kit_order
                    await fulfill_verified_kit_order(
                        rider_phone=str(rider_phone),
                        razorpay_order_id=rzp_order_id,
                        razorpay_payment_id=str(rzp_payment_id),
                        rider_name=str((kit_order or {}).get("riderName") or notes.get("riderName") or "Captain"),
                        rider_id=(kit_order or {}).get("riderId"),
                        city=str((kit_order or {}).get("city") or notes.get("city") or "Kasganj"),
                        kit_id=str((kit_order or {}).get("kitId") or "kit_standard"),
                        payment_type=str((kit_order or {}).get("paymentType") or notes.get("paymentType") or "FULL_PAYMENT"),
                        tshirt_size=str((kit_order or {}).get("tshirtSize") or notes.get("tshirtSize") or "L"),
                        delivery_preference=str((kit_order or {}).get("deliveryPreference") or "home_delivery"),
                        shipping_address=(kit_order or {}).get("shippingAddress") or {},
                    )
                    logger.info("Razorpay webhook fulfilled rider delivery kit phone=%s order=%s", rider_phone, rzp_order_id)

    elif event_type == "payment.failed" and rzp_order_id:
        failure_reason = entity.get("error_description") or "Payment failed at Razorpay."
        link = await database.find_one(repo.ORDER_SECRETS, {"_id": rzp_order_id})
        if link:
            payment_doc = await repo._payment_doc(link["paymentId"])
            if payment_doc and payment_doc.get("status") not in ("paid", "failed"):
                payment_doc["status"] = "failed"
                payment_doc["failureReason"] = failure_reason
                await repo._save_payment(payment_doc)
                logger.info("Razorpay webhook marked payment %s as failed", payment_doc["_id"])
                try:
                    import asyncio
                    from app.core.email_service import send_payment_failed_alert_email
                    asyncio.create_task(
                        send_payment_failed_alert_email(
                            order_code=str(payment_doc.get("orderId") or payment_doc.get("_id") or rzp_order_id),
                            amount=float(payment_doc.get("amount") or (entity.get("amount") or 0) / 100.0),
                            reason=failure_reason,
                            customer_id=str(payment_doc.get("accountId") or ""),
                            customer_email=entity.get("email"),
                            customer_phone=entity.get("contact"),
                            gateway_order_id=rzp_order_id,
                        )
                    )
                except Exception:
                    pass
        for pending_coll in ("rider_deposit_orders", "membership_orders", "rider_kit_pending_orders"):
            await database.collection(pending_coll).update_one(
                {"_id": rzp_order_id, "status": "created"},
                {"$set": {"status": "failed", "failureReason": failure_reason, "updatedAt": repo.now_iso()}},
            )

    elif event_type in ("refund.processed", "refund.failed") and refund_entity.get("id"):
        gw_refund_id = str(refund_entity["id"])
        new_refund_status = "processed" if event_type == "refund.processed" else "failed"
        await database.collection(repo.REFUNDS).update_one(
            {"gatewayRefundId": gw_refund_id},
            {"$set": {"status": new_refund_status, "updatedAt": repo.now_iso()}},
        )
        logger.info("Razorpay webhook updated refund %s -> %s", gw_refund_id, new_refund_status)

    return {"ok": True, "status": "processed", "event": event_type}


# Gateway payment history
@router.get("/payments/gateway")
async def list_gateway_payments(user: User = Depends(current_user)) -> dict:
    return await repo.payments_for(user)


@router.get("/payments/gateway/{payment_id}", response_model=GatewayPayment)
async def get_gateway_payment(
    payment_id: str,
    user: User = Depends(current_user),
) -> GatewayPayment:
    try:
        return GatewayPayment(**await repo.payment_by_id(payment_id, user))
    except repo.PaymentError as error:
        raise _fail(error) from error


@router.post("/payments/{payment_id}/refund")
async def refund_payment(
    payment_id: str,
    payload: RefundRequestPayload,
    user: User = Depends(current_user),
) -> dict:
    try:
        return await repo.create_refund(user, payment_id, payload.model_dump())
    except repo.PaymentError as error:
        raise _fail(error) from error


@router.get("/refunds")
async def list_refunds(user: User = Depends(current_user)) -> dict:
    return await repo.list_refunds(user.id)


@router.get("/refunds/{refund_id}")
async def get_refund(refund_id: str, user: User = Depends(current_user)) -> dict:
    try:
        return await repo.refund_by_id(refund_id)
    except repo.PaymentError as error:
        raise _fail(error) from error

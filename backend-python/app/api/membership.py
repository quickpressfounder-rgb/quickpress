"""Customer membership API — Sprint 2.9.

    GET  /api/membership           current plan, expiry, remaining days, benefits
    GET  /api/membership/plans     Free / Silver / Gold / Premium catalogue
    POST /api/membership/subscribe subscribe, renew or upgrade a plan
    POST /api/membership/cancel    cancel the active membership
    GET  /api/membership/history   subscription / renewal / payment ledger
    GET  /api/membership/benefits  benefit catalogue + the caller's active set

Every route requires a bearer token and is scoped to `current_user`.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.security import HTTPAuthorizationCredentials

from app.core.deps import bearer_scheme, current_user, optional_user
from app.db.client import database
from app.db.membership_repositories import MembershipConflict, membership_repository
from app.models.membership import (
    CancelPayload,
    CancelResponse,
    MembershipBenefitsResponse,
    MembershipHistoryResponse,
    MembershipPlansResponse,
    MembershipResponse,
    MembershipRazorpayOrderPayload,
    MembershipRazorpayOrderResponse,
    MembershipRazorpayVerifyPayload,
    MembershipRazorpayVerifyResponse,
    SubscribePayload,
    SubscribeResponse,
)
from app.models.user import Role, User, utcnow
from app.services import razorpay_client

logger = logging.getLogger(__name__)

router = APIRouter(tags=["membership"])


@router.get("/membership/transactions/{tx_id}/invoice/pdf")
@router.get("/membership/invoice/{tx_id}/pdf")
async def download_membership_invoice_pdf(
    tx_id: str,
    token: Optional[str] = None,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
) -> Response:
    """Download an 18% GST Tax Invoice PDF for a QuickPress Plus subscription transaction."""
    tok = credentials.credentials if credentials and credentials.credentials else token
    if not tok:
        raise HTTPException(status_code=401, detail="Authentication required to download subscription invoice.")
    user = await current_user(HTTPAuthorizationCredentials(scheme="Bearer", credentials=tok))
    tx = await database.find_one("membership_transactions", {"_id": tx_id, "user_id": user.id})
    if not tx:
        raise HTTPException(status_code=404, detail="Subscription transaction not found.")
    from app.services.invoice_pdf_generator import generate_subscription_invoice_pdf

    user_doc = await database.find_one("users", {"_id": user.id}) or {
        "name": getattr(user, "display_name", None) or "Valued Member",
        "phone": user.phone,
    }
    pdf_bytes = await asyncio.to_thread(generate_subscription_invoice_pdf, tx, user_doc)
    safe_name = f"QuickPress-Plus-{tx_id}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}"'},
    )


@router.get("/membership/plans", response_model=MembershipPlansResponse)
async def membership_plans(
    user: Optional[User] = Depends(optional_user),
) -> MembershipPlansResponse:
    return await membership_repository.plans(user)


@router.get("/membership/benefits", response_model=MembershipBenefitsResponse)
async def membership_benefits(
    user: Optional[User] = Depends(optional_user),
) -> MembershipBenefitsResponse:
    return await membership_repository.benefits(user)


@router.get("/membership/history", response_model=MembershipHistoryResponse)
async def membership_history(user: User = Depends(current_user)) -> MembershipHistoryResponse:
    return await membership_repository.history(user)


@router.get("/membership", response_model=MembershipResponse)
async def membership_dashboard(
    user: Optional[User] = Depends(optional_user),
) -> MembershipResponse:
    return await membership_repository.current(user)


@router.post("/membership/subscribe", response_model=SubscribeResponse)
async def subscribe_membership(
    payload: SubscribePayload, user: User = Depends(current_user)
) -> SubscribeResponse:
    plan = await membership_repository._plan_by_id(payload.planId)
    if plan is None:
        raise HTTPException(status_code=404, detail="That membership plan doesn't exist.")

    cycle = payload.billingCycle or "monthly"
    if cycle == "yearly":
        required_amount = float(plan.yearlyPrice or 0)
    elif cycle == "quarterly":
        required_amount = float(plan.quarterlyPrice if plan.quarterlyPrice > 0 else (plan.monthlyPrice * 3))
    else:
        required_amount = float(plan.monthlyPrice or 0)

    if required_amount > 0 and user.role != Role.admin:
        ref = str(payload.paymentReference or "").strip()
        if not ref:
            raise HTTPException(
                status_code=402,
                detail="Paid membership plans require verified Razorpay payment.",
            )
        mem_order = await database.find_one(
            MEMBERSHIP_ORDERS,
            {
                "userId": user.id,
                "$or": [{"_id": ref}, {"paymentId": ref}],
                "status": "paid",
                "signatureVerified": True,
            },
        )
        gw_payment = None
        if not mem_order:
            gw_payment = await database.find_one(
                "gateway_payments",
                {
                    "accountId": user.id,
                    "$or": [{"_id": ref}, {"gatewayPaymentId": ref}],
                    "status": "paid",
                    "signatureVerified": True,
                },
            )
        if mem_order:
            if str(mem_order.get("planId") or "") != plan.id:
                raise HTTPException(status_code=402, detail="Payment order belongs to a different membership plan.")
        elif gw_payment:
            if (
                gw_payment.get("orderId")
                or gw_payment.get("consumedByOrderId")
                or gw_payment.get("consumedByWallet")
                or gw_payment.get("consumedByMembership")
            ):
                raise HTTPException(status_code=402, detail="Payment reference has already been consumed.")
            if float(gw_payment.get("amount") or 0) + 1.0 < required_amount:
                raise HTTPException(status_code=402, detail="Payment amount does not cover selected membership plan.")
            await database.collection("gateway_payments").update_one(
                {"_id": gw_payment["_id"]},
                {"$set": {"consumedByMembership": True}},
            )
        else:
            raise HTTPException(
                status_code=402,
                detail="Paid membership plans require verified Razorpay payment.",
            )

    try:
        return await membership_repository.subscribe(
            user, payload.planId, payload.billingCycle, payload.paymentReference
        )
    except MembershipConflict as error:
        raise HTTPException(status_code=error.status_code, detail=error.message) from error


@router.post("/membership/cancel", response_model=CancelResponse)
async def cancel_membership(
    payload: CancelPayload | None = None, user: User = Depends(current_user)
) -> CancelResponse:
    try:
        return await membership_repository.cancel(user, payload.reason if payload else None)
    except MembershipConflict as error:
        raise HTTPException(status_code=error.status_code, detail=error.message) from error


MEMBERSHIP_ORDERS = "membership_orders"


async def fulfill_verified_membership_order(
    user: User,
    plan_id: str,
    billing_cycle: str,
    payment_id: str,
    order_id: Optional[str] = None,
) -> MembershipRazorpayVerifyResponse:
    """Idempotently activate a verified membership order (safe across client verify + webhook)."""
    now_iso = utcnow().isoformat()
    if order_id:
        await database.collection(MEMBERSHIP_ORDERS).update_one(
            {"_id": order_id},
            {
                "$set": {
                    "status": "paid",
                    "paymentId": payment_id,
                    "signatureVerified": True,
                    "paidAt": now_iso,
                    "updatedAt": now_iso,
                }
            },
        )

    existing_tx = await database.find_one(
        "membership_transactions",
        {"user_id": user.id, "payment_reference": payment_id},
    )
    if existing_tx:
        dash = await membership_repository.current(user)
        return MembershipRazorpayVerifyResponse(
            ok=True,
            message="Membership already activated for this payment.",
            membership=dash.membership,
            transaction=None,
        )

    try:
        sub_res = await membership_repository.subscribe(
            user,
            plan_id,
            billing_cycle,
            payment_reference=payment_id,
        )
        try:
            import asyncio
            from app.core.email_service import send_membership_activated_email
            tx_obj = sub_res.transaction.model_dump() if hasattr(sub_res.transaction, "model_dump") else (dict(sub_res.transaction) if sub_res.transaction else {})
            tx_doc = await database.find_one("membership_transactions", {"user_id": user.id, "payment_reference": payment_id}) or tx_obj
            u_doc = await database.find_one("users", {"_id": user.id}) or {
                "_id": user.id,
                "name": getattr(user, "display_name", None) or "Valued Member",
                "email": getattr(user, "email", None),
                "phone": getattr(user, "phone", None),
            }
            if tx_doc:
                asyncio.create_task(send_membership_activated_email(u_doc, tx_doc))
        except Exception as eml_err:
            logging.getLogger(__name__).debug("Membership email hook skipped: %s", eml_err)
        return MembershipRazorpayVerifyResponse(
            ok=True,
            message=sub_res.message or "Membership activated successfully!",
            membership=sub_res.membership,
            transaction=sub_res.transaction,
        )
    except MembershipConflict as error:
        if error.status_code == 409:
            dash = await membership_repository.current(user)
            return MembershipRazorpayVerifyResponse(
                ok=True,
                message="Membership already active.",
                membership=dash.membership,
                transaction=None,
            )
        raise


@router.post("/membership/razorpay/create-order", response_model=MembershipRazorpayOrderResponse)
async def create_membership_razorpay_order(
    payload: MembershipRazorpayOrderPayload,
    user: User = Depends(current_user),
) -> MembershipRazorpayOrderResponse:
    plan = await membership_repository._plan_by_id(payload.planId)
    if plan is None:
        raise HTTPException(status_code=404, detail="Membership plan not found.")

    billing_cycle = payload.billingCycle
    if billing_cycle == "yearly":
        amount = plan.yearlyPrice
    elif billing_cycle == "quarterly":
        amount = plan.quarterlyPrice if plan.quarterlyPrice > 0 else (plan.monthlyPrice * 3)
    else:
        amount = plan.monthlyPrice

    if amount <= 0:
        raise HTTPException(status_code=400, detail="Cannot create payment order for free plan.")

    cfg = razorpay_client.get_pg_config()
    key_id = cfg.get("key_id") or ""
    order_id = f"morder_{user.id[:8]}_{int(utcnow().timestamp())}"

    if cfg.get("is_configured"):
        try:
            rzp_order = await razorpay_client.create_order(
                amount=float(amount),
                currency="INR",
                receipt=f"mrcpt_{user.id[:8]}",
                notes={
                    "userId": user.id,
                    "planId": plan.id,
                    "billingCycle": billing_cycle,
                    "purpose": f"QuickPress Membership: {plan.name}",
                },
            )
            order_id = str(rzp_order.get("id") or "")
            if not order_id:
                raise RuntimeError("Empty order ID from Razorpay")
        except Exception as exc:
            logger.error("Failed to create Razorpay order for membership: %s", exc)
            raise HTTPException(status_code=502, detail=f"Payment gateway order creation failed: {exc}") from exc

    now_iso = utcnow().isoformat()
    await database.collection(MEMBERSHIP_ORDERS).update_one(
        {"_id": order_id},
        {
            "$set": {
                "userId": user.id,
                "planId": plan.id,
                "planName": plan.name,
                "billingCycle": billing_cycle,
                "amount": float(amount),
                "currency": "INR",
                "status": "created",
                "signatureVerified": False,
                "createdAt": now_iso,
                "updatedAt": now_iso,
            }
        },
        upsert=True,
    )

    return MembershipRazorpayOrderResponse(
        ok=True,
        keyId=key_id,
        gatewayOrderId=order_id,
        amount=float(amount),
        currency="INR",
        planId=plan.id,
        planName=plan.name,
        billingCycle=billing_cycle,
    )


@router.post("/membership/razorpay/verify-payment", response_model=MembershipRazorpayVerifyResponse)
async def verify_membership_razorpay_payment(
    payload: MembershipRazorpayVerifyPayload,
    user: User = Depends(current_user),
) -> MembershipRazorpayVerifyResponse:
    from app.config import get_settings

    settings = get_settings()
    cfg = razorpay_client.get_pg_config()

    if not payload.razorpayOrderId or not payload.razorpayPaymentId or not payload.razorpaySignature:
        raise HTTPException(
            status_code=400,
            detail="Razorpay order ID, payment ID, and signature are required.",
        )

    order_rec = await database.find_one(MEMBERSHIP_ORDERS, {"_id": payload.razorpayOrderId})
    if order_rec and order_rec.get("userId") and order_rec.get("userId") != user.id:
        raise HTTPException(status_code=403, detail="Membership order belongs to another account.")

    # Never allow pay_simulated_ or signature bypass when Razorpay is configured or in production
    is_live_or_configured = bool(cfg.get("is_configured")) or settings.app_env.lower() in ("production", "prod")
    if is_live_or_configured and payload.razorpayPaymentId.startswith("pay_simulated_"):
        raise HTTPException(status_code=400, detail="Simulated payment IDs are rejected in live mode.")

    verified = razorpay_client.verify_signature(
        payload.razorpayOrderId,
        payload.razorpayPaymentId,
        payload.razorpaySignature,
    )
    if not verified:
        logger.warning("Rejected invalid Razorpay membership signature for user=%s order=%s", user.id, payload.razorpayOrderId)
        raise HTTPException(status_code=400, detail="Invalid Razorpay payment signature.")

    claimed_other = await database.find_one(
        "membership_transactions",
        {"payment_reference": payload.razorpayPaymentId, "user_id": {"$ne": user.id}},
    )
    if claimed_other:
        raise HTTPException(status_code=409, detail="This Razorpay payment ID has already been claimed.")

    plan_id = str((order_rec or {}).get("planId") or payload.planId)
    billing_cycle = str((order_rec or {}).get("billingCycle") or payload.billingCycle)

    try:
        return await fulfill_verified_membership_order(
            user=user,
            plan_id=plan_id,
            billing_cycle=billing_cycle,
            payment_id=payload.razorpayPaymentId,
            order_id=payload.razorpayOrderId,
        )
    except MembershipConflict as error:
        raise HTTPException(status_code=error.status_code, detail=error.message) from error


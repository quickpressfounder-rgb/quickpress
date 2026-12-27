"""Production payment / wallet / settlement / withdrawal repository.

Phase 5 · Sprint 5.6 — mirrors the mock engine (`backend/src/mock/payments-core.ts`)
one-to-one, but persists through `app/db/client.py` (MongoDB Atlas or the
in-memory store) and calls the real Razorpay REST API via
`app/services/razorpay_client.py`. `app/services/wallet_ledger.py` supplies the
double-entry ledger primitives.

Collections
-----------
`gateway_payments`   one document per payment attempt (wallet / razorpay / mixed).
`gateway_refunds`    refund requests raised against a payment.
`wallet_ledger`      append-only wallet ledger (see wallet_ledger.py).
`settlements`        partner / rider payout periods.
`withdrawals`        partner / rider withdrawal requests.
`gateway_order_secrets` maps a Razorpay order id to the account/payment so a
                     webhook or verify call can find its way back.
"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import logging
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from app.db.client import database
from app.models.user import Role, User
from app.services import razorpay_client, wallet_ledger as ledger

logger = logging.getLogger(__name__)

CURRENCY = "INR"
MIN_WITHDRAWAL = 100.0
COMMISSION_RATE = 0.18

PAYMENTS = "gateway_payments"
REFUNDS = "gateway_refunds"
SETTLEMENTS = "settlements"
WITHDRAWALS = "withdrawals"
ORDER_SECRETS = "gateway_order_secrets"
DOORSTEP_QRS = "gateway_qr_codes"
ORDERS = "customer_orders"
# TEST-MODE ONLY fallback signing secret (reused from razorpay_client so
# simulate_checkout and verify_signature never diverge).
LOCAL_TEST_SECRET = razorpay_client.LOCAL_TEST_SECRET

money = ledger.money
now_iso = ledger.now_iso
date_label = ledger.date_label
new_id = ledger.new_id


class PaymentError(Exception):
    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def role_of(user: User) -> str:
    return "customer" if user.role == Role.admin else user.role.value


def config() -> Dict[str, Any]:
    from app.config import get_settings

    settings = get_settings()
    key_id = settings.razorpay_key_id
    mode = "live" if key_id.startswith("rzp_live_") else "test" if key_id.startswith("rzp_test_") else "disabled"
    return {
        "keyId": key_id,
        "enabled": bool(key_id) and settings.razorpay_configured,
        "currency": CURRENCY,
        "mode": mode if mode != "disabled" else "test",
    }


# --------------------------------------------------------------------- utils

async def _payment_doc(payment_id: str) -> Optional[Dict[str, Any]]:
    return await database.find_one(PAYMENTS, {"_id": payment_id})


async def _save_payment(document: Dict[str, Any]) -> Dict[str, Any]:
    document["updatedAt"] = now_iso()
    await database.collection(PAYMENTS).update_one(
        {"_id": document["_id"]}, {"$set": document}, upsert=True
    )
    return document


def _signing_secret() -> str:
    """Secret used for Checkout signature HMAC.

    Real `RAZORPAY_KEY_SECRET` when configured. Without credentials the service
    falls back to a local TEST-ONLY secret so the signature path is still
    exercised end-to-end in preview; production/live never uses the fallback,
    it returns "" and verification always fails closed.
    """
    from app.config import get_settings

    settings = get_settings()
    if settings.razorpay_key_secret:
        return settings.razorpay_key_secret
    if settings.app_env.lower() == "production" or config()["mode"] == "live":
        return ""
    return LOCAL_TEST_SECRET


def _assert_access(user: Optional[User], payment: Dict[str, Any]) -> None:
    """A payment is visible to its own account and to admins — nobody else."""
    if user is None:
        raise PaymentError("Authentication required.", 401)
    if user.role == Role.admin:
        return
    if payment.get("accountId") != user.id:
        raise PaymentError("This payment belongs to another account.", 403)


async def mark_order_paid(order_id: Optional[str], payment: Dict[str, Any]) -> None:
    """Flip the canonical order(s)' payment block to paid. Never touches status.

    The order lifecycle (status / events / rider assignment) is untouched: only
    `payment.paid`, `payment.mode` and the settled payment reference change.
    """
    target_ids: List[str] = []
    raw_multi = payment.get("consumedOrderIds")
    if isinstance(raw_multi, list) and raw_multi:
        target_ids.extend([str(oid) for oid in raw_multi if oid])
    if order_id and str(order_id) not in target_ids:
        target_ids.append(str(order_id))
    if not target_ids:
        return

    orders_found: List[Dict[str, Any]] = []
    for oid in target_ids:
        doc = await database.find_one(ORDERS, {"_id": oid}) or await database.find_one(
            ORDERS, {"code": str(oid).replace("ord-", "")}
        )
        if doc:
            orders_found.append(doc)
    if not orders_found:
        return

    combined_ord_total = sum(float((o.get("totals") or {}).get("grandTotal") or 0.0) for o in orders_found)
    pay_total = float(payment.get("amount") or 0.0)
    if combined_ord_total > 0 and pay_total + 1.0 < combined_ord_total:
        logger.warning(
            "Skipping mark_order_paid on %s: paid ₹%.2f < order total ₹%.2f",
            ",".join(target_ids),
            pay_total,
            combined_ord_total,
        )
        return

    for order in orders_found:
        block = dict(order.get("payment") or {})
        if block.get("paid") and block.get("gatewayPaymentId") == payment.get("gatewayPaymentId"):
            continue
        block["paid"] = True
        block["mode"] = "online"
        block["paymentId"] = payment.get("_id")
        block["gatewayPaymentId"] = payment.get("gatewayPaymentId")
        await database.collection(ORDERS).update_one(
            {"_id": order["_id"]}, {"$set": {"payment": block, "updatedAt": now_iso()}}
        )


async def mark_order_qr_paid(
    order_id: Optional[str],
    *,
    qr_id: Optional[str] = None,
    gateway_order_id: Optional[str] = None,
    gateway_payment_id: Optional[str] = None,
    utr: Optional[str] = None,
    amount: Optional[float] = None,
    rider_id: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """Idempotently confirm a Razorpay Dynamic QR / UPI Link doorstep payment.

    Sets paymentStatus='paid', paymentMode='razorpay_qr', and cashCollectedByRider=False
    so delivery settlement never adds digital UPI funds into Rider COD Cash-in-Hand.
    Emits real-time Socket.IO 'order.payment_confirmed' to the Rider & Customer rooms.
    """
    if not order_id and not qr_id and not gateway_order_id:
        return None

    qr_doc = None
    if qr_id:
        qr_doc = await database.find_one(DOORSTEP_QRS, {"_id": qr_id})
    if not qr_doc and gateway_order_id:
        qr_doc = await database.find_one(DOORSTEP_QRS, {"gatewayOrderId": gateway_order_id})
    if not order_id and qr_doc:
        order_id = qr_doc.get("orderId")

    if not order_id:
        return None

    order = (
        await database.find_one(ORDERS, {"_id": order_id})
        or await database.find_one(ORDERS, {"id": order_id})
        or await database.find_one(ORDERS, {"code": str(order_id).replace("ord-", "")})
    )
    if not order:
        return None

    canonical_id = str(order["_id"])
    resolved_rider = rider_id or order.get("riderId") or (qr_doc or {}).get("riderId")
    now = now_iso()

    existing_block = dict(order.get("payment") or {})
    if (
        str(order.get("paymentStatus") or "").lower() == "paid"
        and str(order.get("paymentMode") or "").lower() == "razorpay_qr"
        and existing_block.get("gatewayPaymentId") == gateway_payment_id
        and gateway_payment_id
    ):
        return {
            "orderId": canonical_id,
            "paymentId": gateway_payment_id,
            "utr": existing_block.get("utr") or utr,
            "qrId": existing_block.get("qrId") or qr_id,
            "amount": amount or existing_block.get("amount"),
            "alreadyPaid": True,
        }

    resolved_amount = float(
        amount
        or (qr_doc or {}).get("amount")
        or (order.get("totals") or {}).get("grandTotal")
        or (order.get("pricing") or {}).get("finalTotal")
        or order.get("total_amount")
        or order.get("amount")
        or 0.0
    )

    payment_block = {
        **existing_block,
        "paid": True,
        "mode": "razorpay_qr",
        "method": "razorpay_upi",
        "qrId": qr_id or existing_block.get("qrId"),
        "gatewayPaymentId": gateway_payment_id or existing_block.get("gatewayPaymentId") or f"pay_{qr_id or canonical_id}",
        "utr": utr or existing_block.get("utr"),
        "amount": resolved_amount,
        "paidAt": now,
    }

    await database.collection(ORDERS).update_one(
        {"_id": canonical_id},
        {
            "$set": {
                "paymentStatus": "paid",
                "paymentMode": "razorpay_qr",
                "cashCollectedByRider": False,
                "qrId": payment_block["qrId"],
                "qrPaymentId": payment_block["gatewayPaymentId"],
                "qrUtr": payment_block.get("utr"),
                "payment": payment_block,
                "updatedAt": now,
            }
        },
    )

    if payment_block.get("qrId"):
        await database.collection(DOORSTEP_QRS).update_one(
            {"_id": payment_block["qrId"]},
            {
                "$set": {
                    "status": "paid",
                    "gatewayPaymentId": payment_block["gatewayPaymentId"],
                    "utr": payment_block.get("utr"),
                    "paidAt": now,
                    "updatedAt": now,
                }
            },
            upsert=False,
        )

    await database.collection("order_financials").update_one(
        {"_id": canonical_id},
        {
            "$set": {
                "paymentStatus": "PAID",
                "paymentGateway": "razorpay_qr",
                "qrPaymentId": payment_block["gatewayPaymentId"],
                "qrId": payment_block["qrId"],
                "utr": payment_block.get("utr"),
                "collectedAt": now,
                "updatedAt": now,
            }
        },
        upsert=False,
    )

    event_payload = {
        "orderId": canonical_id,
        "orderCode": order.get("code"),
        "riderId": resolved_rider,
        "paid": True,
        "method": "razorpay_upi",
        "paymentMode": "razorpay_qr",
        "paymentId": payment_block["gatewayPaymentId"],
        "qrId": payment_block["qrId"],
        "utr": payment_block.get("utr"),
        "amount": resolved_amount,
        "paidAt": now,
    }

    try:
        from app.services.socket_service import sio

        await sio.emit("order.payment_confirmed", event_payload, room=f"order:{canonical_id}")
        if resolved_rider:
            await sio.emit("order.payment_confirmed", event_payload, room=f"rider:{resolved_rider}")
            await sio.emit("order.payment_confirmed", event_payload, room=f"rider_{resolved_rider}")
        customer_id = order.get("customerId")
        if customer_id:
            await sio.emit("order.payment_confirmed", event_payload, room=f"customer:{customer_id}")
        await sio.emit("order.payment_confirmed", event_payload, room="admins")
    except Exception:
        pass

    return event_payload


def _payment_out(document: Dict[str, Any]) -> Dict[str, Any]:
    return {k: v for k, v in document.items() if k != "_id"} | {"id": document["_id"]}


# ----------------------------------------------------------------- ordering

async def ensure_razorpay_customer(user: User) -> Optional[str]:
    """Ensure a Razorpay Customer ID (`cust_...`) is linked to this user for tokenization."""
    user_doc = await database.find_one("users", {"_id": user.id})
    existing = str((user_doc or {}).get("razorpayCustomerId") or "").strip()
    if existing.startswith("cust_"):
        return existing

    name = getattr(user, "display_name", None) or (user_doc or {}).get("name") or "QuickPress Customer"
    email = getattr(user, "email", None) or (user_doc or {}).get("email")
    contact = getattr(user, "phone", None) or (user_doc or {}).get("phone")
    if not contact and not email:
        return None

    try:
        cust = await razorpay_client.create_or_fetch_customer(
            name=name,
            email=email,
            contact=contact,
            notes={"userId": user.id},
        )
        cust_id = str(cust.get("id") or "").strip()
        if cust_id.startswith("cust_"):
            await database.collection("users").update_one(
                {"_id": user.id},
                {"$set": {"razorpayCustomerId": cust_id, "updatedAt": now_iso()}},
            )
            return cust_id
    except Exception as exc:
        logger.warning("Could not ensure Razorpay customer for user %s: %s", user.id, exc)
    return None


def _format_rzp_token(tok: Dict[str, Any]) -> Dict[str, Any]:
    token_id = str(tok.get("id") or "").strip()
    method = str(tok.get("method") or "card").lower()
    card = tok.get("card") or {}
    vpa_obj = tok.get("vpa") or {}
    last4 = str(card.get("last4") or "")
    network = str(card.get("network") or "CARD").upper()
    card_type = str(card.get("type") or "credit").lower()
    exp_mm = str(card.get("expiry_month") or "").zfill(2) if card.get("expiry_month") else ""
    exp_yy = str(card.get("expiry_year") or "")
    holder = str(card.get("name") or "")
    vpa = str(vpa_obj.get("username") or "")
    label = f"{network} •••• {last4}" if last4 else (vpa or token_id)
    return {
        "id": token_id,
        "tokenId": token_id,
        "method": method,
        "last4": last4,
        "network": network,
        "cardType": card_type,
        "issuer": str(card.get("issuer") or ""),
        "expiryMonth": exp_mm,
        "expiryYear": exp_yy,
        "holderName": holder,
        "vpa": vpa,
        "label": label,
    }


async def list_saved_tokens(user: User) -> Dict[str, Any]:
    """Return tokenized cards/UPI handles stored in Razorpay for the customer."""
    customer_id = await ensure_razorpay_customer(user)
    if not customer_id:
        return {"ok": True, "customerId": None, "items": []}

    raw_tokens = await razorpay_client.fetch_customer_tokens(customer_id)
    formatted = [_format_rzp_token(t) for t in raw_tokens if t.get("id")]
    return {"ok": True, "customerId": customer_id, "items": formatted}


async def delete_saved_token(user: User, token_id: str) -> Dict[str, Any]:
    """Delete a tokenized saved card/instrument from Razorpay."""
    customer_id = await ensure_razorpay_customer(user)
    if customer_id and token_id:
        await razorpay_client.delete_customer_token(customer_id, token_id)
    return {"ok": True, "deleted": True}


async def create_order(user: User, payload: Dict[str, Any]) -> Dict[str, Any]:
    amount = money(payload.get("amount") or 0)
    if amount <= 0:
        raise PaymentError("Payment amount must be greater than ₹0.", 400)

    account_id = user.id
    requested_order_id = str(payload.get("orderId") or "").strip() or None
    if requested_order_id:
        existing_ord = await database.find_one(ORDERS, {"_id": requested_order_id}) or await database.find_one(
            ORDERS, {"code": requested_order_id.replace("ord-", "")}
        )
        if existing_ord:
            if existing_ord.get("userId") and existing_ord.get("userId") != account_id and user.role != Role.admin:
                raise PaymentError("This order belongs to another account.", 403)
            already_paid = bool((existing_ord.get("payment") or {}).get("paid"))
            ord_total = float((existing_ord.get("totals") or {}).get("grandTotal") or 0.0)
            if not already_paid and ord_total > 0 and amount + 1.0 < ord_total:
                raise PaymentError("Payment amount cannot be less than the order total.", 400)

    requested_wallet = money(max(0.0, float(payload.get("walletAmount") or 0)))
    current_balance = await ledger.balance(account_id)
    wallet_applied = money(min(requested_wallet, current_balance, amount))
    payable = money(amount - wallet_applied)
    cfg = config()
    created_at = now_iso()
    payment_id = new_id("pay")
    razorpay_customer_id = await ensure_razorpay_customer(user) if payable > 0 else None

    gateway_order_id = ""
    if payable > 0:
        order_notes = {
            "accountId": account_id,
            "orderId": payload.get("orderId") or "",
            "purpose": payload.get("purpose") or "QuickPress Order",
        }
        if razorpay_customer_id:
            order_notes["razorpayCustomerId"] = razorpay_customer_id
        if isinstance(payload.get("notes"), dict):
            for k, v in payload["notes"].items():
                if v is not None:
                    order_notes[str(k)] = v
        if cfg["enabled"]:
            try:
                order = await razorpay_client.create_order(
                    amount=payable,
                    currency=CURRENCY,
                    receipt=f"rcpt_{payment_id}",
                    notes=order_notes,
                )
                gateway_order_id = str(order.get("id") or "")
                if not gateway_order_id:
                    raise PaymentError("Payment gateway returned an empty order id.", 502)
            except PaymentError:
                raise
            except Exception as exc:
                raise PaymentError(f"Unable to initiate Razorpay payment order: {exc}", 502) from exc
        else:
            gateway_order_id = f"order_{payment_id}"
    else:
        order_notes = {
            "accountId": account_id,
            "orderId": payload.get("orderId") or "",
            "purpose": payload.get("purpose") or "Order payment",
        }

    payment = {
        "_id": payment_id,
        "orderId": payload.get("orderId"),
        "accountId": account_id,
        "razorpayCustomerId": razorpay_customer_id,
        "gateway": "mixed" if wallet_applied > 0 and payable > 0 else ("razorpay" if payable > 0 else "wallet"),
        "status": "created" if payable > 0 else "paid",
        "amount": amount,
        "walletAmount": wallet_applied,
        "gatewayAmount": payable,
        "currency": CURRENCY,
        "gatewayOrderId": gateway_order_id or None,
        "gatewayPaymentId": None,
        "signatureVerified": payable <= 0,
        "purpose": payload.get("purpose") or "Order payment",
        "notes": order_notes,
        "failureReason": None,
        "refundedAmount": 0,
        "createdAt": created_at,
        "updatedAt": created_at,
    }

    if wallet_applied > 0:
        await ledger.append_entry(
            account_id=account_id,
            role=role_of(user),
            direction="debit",
            reason="order-payment",
            amount=wallet_applied,
            note="Wallet share of a mixed payment" if payable > 0 else "Wallet payment",
            payment_id=payment_id,
            order_id=payload.get("orderId"),
            reference=gateway_order_id or payment_id,
        )

    await database.collection(PAYMENTS).insert_one(payment)
    if gateway_order_id:
        await database.collection(ORDER_SECRETS).insert_one(
            {"_id": gateway_order_id, "paymentId": payment_id, "accountId": account_id}
        )

    return {
        "ok": True,
        "paymentId": payment_id,
        "gatewayOrderId": gateway_order_id,
        "keyId": cfg["keyId"],
        "currency": CURRENCY,
        "amount": amount,
        "walletApplied": wallet_applied,
        "payableAmount": payable,
        "amountInPaise": round(payable * 100),
        "fullyPaidByWallet": payable <= 0,
        "receipt": f"rcpt_{payment_id}",
        "customerId": razorpay_customer_id,
        "notes": {
            "accountId": account_id,
            "purpose": payment["purpose"],
            "orderId": payload.get("orderId") or "",
        },
    }


async def create_checkout_qr(user: User, payment_id: str) -> Dict[str, Any]:
    """Create a real single-use Razorpay Dynamic UPI QR linked to an in-app payment."""
    import time

    payment = await _payment_doc(payment_id)
    if not payment:
        raise PaymentError("Payment not found.", 404)
    _assert_access(user, payment)

    payable = money(payment.get("gatewayAmount") if payment.get("gatewayAmount") is not None else payment.get("amount"))
    if payable <= 0:
        raise PaymentError("No online amount left to pay via QR.", 400)

    if payment.get("qrId") and payment.get("qrString"):
        existing_exp = int(payment.get("qrExpiresAt") or 0)
        if existing_exp > int(time.time()) + 30:
            return {
                "ok": True,
                "paymentId": payment_id,
                "qrId": payment["qrId"],
                "entity": payment.get("qrEntity") or "qr_code",
                "qrString": payment["qrString"],
                "imageUrl": payment.get("qrImageUrl") or "",
                "amount": payable,
                "expiresAt": existing_exp,
            }

    close_by_ts = int(time.time()) + 1200  # 20 minutes (>= Razorpay 15m expire_by minimum)
    notes = {
        "flow": "checkout_qr",
        "paymentId": payment_id,
        "accountId": payment["accountId"],
        "orderId": payment.get("orderId") or "",
        "purpose": payment.get("purpose") or "QuickPress Checkout",
    }
    try:
        qr_res = await razorpay_client.create_dynamic_qr_code(
            amount=payable,
            name=payment.get("purpose") or "QuickPress Order",
            description=f"QuickPress {payment_id}",
            close_by_ts=close_by_ts,
            notes=notes,
            gateway_order_id=payment.get("gatewayOrderId"),
            contact=getattr(user, "phone", None),
            email=getattr(user, "email", None),
        )
    except razorpay_client.RazorpayError as exc:
        raise PaymentError(exc.message, exc.status_code or 502) from exc

    qr_id = str(qr_res.get("id") or "")
    qr_entity = str(qr_res.get("entity") or "qr_code")
    qr_string = str(qr_res.get("qr_string") or "")
    image_url = str(qr_res.get("image_url") or "")
    expires_at = int(qr_res.get("close_by") or close_by_ts)

    payment["qrId"] = qr_id
    payment["qrEntity"] = qr_entity
    payment["qrString"] = qr_string
    payment["qrImageUrl"] = image_url
    payment["qrExpiresAt"] = expires_at
    await _save_payment(payment)

    if qr_id:
        await database.collection(DOORSTEP_QRS).update_one(
            {"_id": qr_id},
            {
                "$set": {
                    "_id": qr_id,
                    "paymentId": payment_id,
                    "accountId": payment["accountId"],
                    "orderId": payment.get("orderId"),
                    "flow": "checkout_qr",
                    "entity": qr_entity,
                    "amount": payable,
                    "status": "active",
                    "updatedAt": now_iso(),
                }
            },
            upsert=True,
        )

    return {
        "ok": True,
        "paymentId": payment_id,
        "qrId": qr_id,
        "entity": qr_entity,
        "qrString": qr_string,
        "imageUrl": image_url,
        "amount": payable,
        "expiresAt": expires_at,
    }


async def reconcile_checkout_qr(
    payment_id: Optional[str],
    *,
    qr_id: Optional[str] = None,
    gateway_payment_id: Optional[str] = None,
    utr: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """Idempotently confirm an in-sheet Razorpay Dynamic QR / UPI Link checkout payment."""
    if not payment_id and qr_id:
        qr_doc = await database.find_one(DOORSTEP_QRS, {"_id": qr_id})
        if qr_doc:
            payment_id = qr_doc.get("paymentId")
    if not payment_id:
        return None

    payment = await _payment_doc(str(payment_id))
    if not payment:
        return None

    if payment.get("status") != "paid":
        payment["status"] = "paid"
        payment["signatureVerified"] = True
        payment["gatewayPaymentId"] = gateway_payment_id or payment.get("gatewayPaymentId") or f"pay_{qr_id or payment_id}"
        if utr:
            payment["utr"] = utr
        await _save_payment(payment)

    if payment.get("qrId") or qr_id:
        resolved_qr = str(payment.get("qrId") or qr_id)
        await database.collection(DOORSTEP_QRS).update_one(
            {"_id": resolved_qr},
            {
                "$set": {
                    "status": "paid",
                    "gatewayPaymentId": payment.get("gatewayPaymentId"),
                    "utr": utr,
                    "paidAt": now_iso(),
                    "updatedAt": now_iso(),
                }
            },
            upsert=False,
        )

    await fulfill_verified_payment(payment, gateway_payment_id=payment.get("gatewayPaymentId"))

    try:
        from app.services.socket_service import sio
        ev = {
            "paymentId": payment["_id"],
            "gatewayPaymentId": payment.get("gatewayPaymentId"),
            "status": "paid",
            "verified": True,
            "utr": utr,
        }
        await sio.emit("checkout.payment_confirmed", ev, room=f"customer:{payment['accountId']}")
        await sio.emit("checkout.payment_confirmed", ev, room=f"payment:{payment['_id']}")
    except Exception:
        pass

    return _payment_out(payment)


async def check_payment_status(user: User, payment_id: str) -> Dict[str, Any]:
    """Check and reconcile payment status with Razorpay (handles QR polling and UPI Intent return)."""
    payment = await _payment_doc(payment_id)
    if not payment:
        raise PaymentError("Payment not found.", 404)
    _assert_access(user, payment)

    if payment.get("status") != "paid":
        # 1. Reconcile Dynamic QR / Payment Link if present
        if payment.get("qrId") and config()["enabled"]:
            try:
                qr_status = await razorpay_client.fetch_qr_payments(
                    str(payment["qrId"]),
                    entity_type=str(payment.get("qrEntity") or "qr_code"),
                )
                if qr_status.get("paid"):
                    gw_item = qr_status.get("payment") or {}
                    gw_pid = str(gw_item.get("id") or "") or None
                    acq = gw_item.get("acquirer_data") or {}
                    utr = acq.get("rrn") or acq.get("upi_transaction_id") or gw_item.get("vpa")
                    await reconcile_checkout_qr(payment_id, qr_id=str(payment["qrId"]), gateway_payment_id=gw_pid, utr=utr)
                    payment = await _payment_doc(payment_id) or payment
            except Exception as exc:
                logger.warning("Checkout QR reconcile error for %s: %s", payment_id, exc)

        # 2. Reconcile standard/custom Razorpay order payments (handles slow UPI callback after app switch)
        if payment.get("status") != "paid" and payment.get("gatewayOrderId") and config()["enabled"]:
            try:
                order_payments = await razorpay_client.fetch_order_payments(str(payment["gatewayOrderId"]))
                captured = next(
                    (p for p in order_payments if str(p.get("status") or "").lower() == "captured"),
                    None,
                )
                if captured:
                    payment["status"] = "paid"
                    payment["signatureVerified"] = True
                    payment["gatewayPaymentId"] = str(captured.get("id") or "")
                    await _save_payment(payment)
                    await fulfill_verified_payment(payment, user=user, gateway_payment_id=payment["gatewayPaymentId"])
            except Exception as exc:
                logger.warning("Order payment reconcile error for %s: %s", payment_id, exc)

    return {
        "ok": True,
        "paymentId": payment["_id"],
        "status": str(payment.get("status") or "created"),
        "verified": bool(payment.get("signatureVerified")) and payment.get("status") == "paid",
        "gatewayPaymentId": payment.get("gatewayPaymentId"),
        "payment": _payment_out(payment),
    }


async def fulfill_verified_payment(
    payment: Dict[str, Any],
    *,
    user: Optional[User] = None,
    gateway_payment_id: Optional[str] = None,
) -> None:
    """Idempotently fulfill wallet top-up, membership, and/or order status for a verified payment."""
    resolved_gw_id = str(gateway_payment_id or payment.get("gatewayPaymentId") or payment["_id"])
    purpose_str = str(payment.get("purpose") or "").lower()

    # 1. Wallet Top-up handling (wallet_repository.credit deduplicates by reference=payment['_id'])
    if any(k in purpose_str for k in ("top-up", "topup", "add-funds", "add funds", "wallet")):
        try:
            from app.db.wallet_repositories import wallet_repository
            user_doc = await database.collection("users").find_one({"_id": payment["accountId"]})
            target_user = User.from_document(user_doc) if user_doc else user
            if target_user:
                await wallet_repository.credit(
                    target_user,
                    payment["amount"],
                    kind="add-funds",
                    title="Money added to wallet",
                    description="Added via Razorpay Online Payment",
                    method="razorpay",
                    reference=payment["_id"],
                )
        except Exception:
            await ledger.append_entry(
                account_id=payment["accountId"],
                role=role_of(user) if user else "customer",
                direction="credit",
                reason="wallet-topup",
                amount=payment["amount"],
                note="Wallet top-up via Razorpay",
                payment_id=payment["_id"],
                reference=resolved_gw_id,
            )

    # 2. Membership Subscription handling
    elif "membership" in purpose_str:
        try:
            from app.db.membership_repositories import MembershipConflict, membership_repository
            user_doc = await database.collection("users").find_one({"_id": payment["accountId"]})
            target_user = User.from_document(user_doc) if user_doc else user
            if target_user:
                notes = payment.get("notes") or {}
                plan_id = str(notes.get("planId") or "").strip()
                cycle = str(notes.get("billingCycle") or notes.get("cycle") or "monthly").strip()
                if not plan_id:
                    for p in ("platinum", "elite", "silver", "gold", "premium", "vip"):
                        if p in purpose_str:
                            plan_id = p
                            break
                if "yearly" in purpose_str:
                    cycle = "yearly"
                if plan_id:
                    try:
                        await membership_repository.subscribe(
                            target_user,
                            plan_id,
                            billing_cycle=cycle,
                            payment_reference=resolved_gw_id,
                        )
                    except MembershipConflict:
                        pass  # idempotent if already activated
        except Exception:
            pass

    await mark_order_paid(payment.get("orderId"), payment)


async def verify_payment(user: User, payload: Dict[str, Any]) -> Dict[str, Any]:
    payment = await _payment_doc(str(payload.get("paymentId") or ""))
    if not payment:
        raise PaymentError("Payment not found.", 404)
    _assert_access(user, payment)

    # Idempotency: a replayed verify call must not re-write the payment nor add
    # another ledger entry. The already-verified record is returned as-is.
    if payment.get("status") == "paid" and payment.get("signatureVerified"):
        return {
            "ok": True,
            "verified": True,
            "message": "Payment already verified.",
            "payment": _payment_out(payment),
        }

    payable = money(
        payment.get("gatewayAmount")
        if payment.get("gatewayAmount") is not None
        else max(0.0, money(payment.get("amount")) - money(payment.get("walletAmount")))
    )
    needs_gateway_sig = payable > 0 or bool(payment.get("gatewayOrderId")) or payment.get("gateway") in ("razorpay", "mixed")

    gateway_payment_id = str(payment.get("gatewayPaymentId") or "")
    expected_order_id = str(payment.get("gatewayOrderId") or "")
    rzp_order_id = str(payload.get("razorpay_order_id") or expected_order_id or "").strip()
    rzp_payment_id = str(payload.get("razorpay_payment_id") or "").strip()
    given_sig = str(payload.get("razorpay_signature") or "").strip()

    if needs_gateway_sig:
        from app.config import get_settings
        settings = get_settings()
        is_live_or_prod = settings.app_env.lower() in ("production", "prod") or config()["mode"] == "live"
        secret = _signing_secret()
        if not secret or not rzp_order_id or not rzp_payment_id or not given_sig:
            verified = False
        elif is_live_or_prod and rzp_payment_id.startswith("pay_simulated_"):
            verified = False
        elif expected_order_id and rzp_order_id != expected_order_id:
            verified = False
        else:
            replay_doc = await database.find_one(
                PAYMENTS,
                {
                    "_id": {"$ne": payment["_id"]},
                    "gatewayPaymentId": rzp_payment_id,
                    "signatureVerified": True,
                },
            )
            if replay_doc:
                raise PaymentError("This Razorpay payment ID has already been claimed.", 409)
            verified = razorpay_client.verify_signature(
                rzp_order_id,
                rzp_payment_id,
                given_sig,
                key_secret=secret,
            )
        gateway_payment_id = rzp_payment_id or gateway_payment_id
    else:
        verified = True

    payment["gatewayPaymentId"] = gateway_payment_id or None
    payment["signatureVerified"] = verified
    payment["status"] = "paid" if verified else "failed"
    payment["failureReason"] = None if verified else "Signature verification failed."
    await _save_payment(payment)

    if not verified:
        if money(payment.get("walletAmount")) > 0:
            await ledger.append_entry(
                account_id=payment["accountId"],
                role=role_of(user),
                direction="credit",
                reason="refund",
                amount=payment["walletAmount"],
                note="Wallet share returned after a failed payment",
                payment_id=payment["_id"],
            )
        return {
            "ok": False,
            "verified": False,
            "message": "Signature verification failed. The payment was not accepted.",
            "payment": _payment_out(payment),
        }

    await fulfill_verified_payment(payment, user=user, gateway_payment_id=gateway_payment_id)

    return {
        "ok": True,
        "verified": True,
        "message": "Payment verified and captured.",
        "payment": _payment_out(payment),
    }


async def simulate_checkout(user: User, gateway_order_id: str) -> Dict[str, Any]:
    """Produce the payload Razorpay Checkout would return — TEST MODE ONLY.

    Never available in production or against a live key: minting signatures
    server-side would let anyone mark a payment as paid.
    """
    from app.config import get_settings

    settings = get_settings()
    if settings.app_env.lower() == "production" or config()["mode"] == "live":
        raise PaymentError("Simulated checkout is disabled on this environment.", 403)

    secret = _signing_secret()
    if not secret:
        raise PaymentError("Simulated checkout is disabled on this environment.", 403)
    link = await database.find_one(ORDER_SECRETS, {"_id": gateway_order_id})
    if not link:
        raise PaymentError("Unknown gateway order.", 404)
    payment = await _payment_doc(link["paymentId"])
    if not payment:
        raise PaymentError("Payment not found.", 404)
    _assert_access(user, payment)

    razorpay_payment_id = f"pay_{uuid.uuid4().hex[:14]}"
    message = f"{gateway_order_id}|{razorpay_payment_id}".encode()
    signature = hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()
    return {
        "paymentId": payment["_id"],
        "razorpay_order_id": gateway_order_id,
        "razorpay_payment_id": razorpay_payment_id,
        "razorpay_signature": signature,
    }


async def record_failure(user: User, payload: Dict[str, Any]) -> Dict[str, Any]:
    payment = await _payment_doc(str(payload.get("paymentId") or ""))
    if not payment:
        raise PaymentError("Payment not found.", 404)
    _assert_access(user, payment)

    if (
        money(payment.get("walletAmount")) > 0
        and payment.get("status") not in ("failed", "cancelled")
    ):
        await ledger.append_entry(
            account_id=payment["accountId"],
            role=role_of(user),
            direction="credit",
            reason="refund",
            amount=payment["walletAmount"],
            note="Wallet share returned — gateway payment did not complete",
            payment_id=payment["_id"],
        )

    payment["status"] = "cancelled" if payload.get("code") == "checkout_dismissed" else "failed"
    payment["failureReason"] = payload.get("reason") or "Payment failed at the gateway."
    await _save_payment(payment)
    if payment["status"] == "failed":
        try:
            from app.core.email_service import send_payment_failed_alert_email
            asyncio.create_task(
                send_payment_failed_alert_email(
                    order_code=str(payment.get("orderId") or payment.get("_id") or ""),
                    amount=float(payment.get("amount") or 0.0),
                    reason=str(payment["failureReason"]),
                    customer_name=getattr(user, "display_name", None) or "Customer",
                    customer_email=getattr(user, "email", None),
                    customer_id=user.id,
                    customer_phone=getattr(user, "phone", None),
                    gateway_order_id=str(payment.get("gatewayOrderId") or ""),
                )
            )
        except Exception:
            pass
    return {"ok": True, "payment": _payment_out(payment)}


async def payments_for(user: User) -> Dict[str, Any]:
    docs = await database.find_sorted(PAYMENTS, {"accountId": user.id}, sort=[("createdAt", -1)])
    return {"items": [_payment_out(d) for d in docs]}


async def payment_by_id(payment_id: str, user: Optional[User] = None) -> Dict[str, Any]:
    doc = await _payment_doc(payment_id)
    if not doc:
        raise PaymentError("Payment not found.", 404)
    if user is not None:
        _assert_access(user, doc)
    return _payment_out(doc)


# ------------------------------------------------------------------- refunds

async def create_refund(user: User, payment_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    payment = await _payment_doc(payment_id)
    if not payment:
        raise PaymentError("Payment not found.", 404)
    _assert_access(user, payment)
    if payment.get("status") not in ("paid", "partially_refunded"):
        raise PaymentError("Only captured payments can be refunded.", 409)

    # Duplicate protection: one open refund request per payment at a time.
    existing = await database.find_many(REFUNDS, {"paymentId": payment_id})
    if any(r.get("status") in ("requested", "approved", "processing") for r in existing):
        raise PaymentError("A refund is already in progress for this payment.", 409)

    refundable = money(payment["amount"] - payment.get("refundedAmount", 0))
    amount = money(min(float(payload.get("amount") or refundable), refundable))
    if amount <= 0:
        raise PaymentError("Nothing left to refund.", 400)

    created_at = now_iso()
    refund = {
        "_id": new_id("rfnd"),
        "paymentId": payment_id,
        "orderId": payment.get("orderId"),
        "accountId": payment["accountId"],
        "amount": amount,
        "reason": payload.get("reason") or "Customer requested a refund",
        "status": "requested",
        "gatewayRefundId": None,
        "destination": payload.get("destination") or "source",
        "createdAt": created_at,
        "updatedAt": created_at,
        "dateLabel": date_label(created_at),
        "timeline": [{"label": "Refund requested", "at": created_at}],
    }
    await database.collection(REFUNDS).insert_one(refund)
    return {"ok": True, "refund": _payment_out(refund)}


async def refund_by_id(refund_id: str) -> Dict[str, Any]:
    doc = await database.find_one(REFUNDS, {"_id": refund_id})
    if not doc:
        raise PaymentError("Refund not found.", 404)
    return _payment_out(doc)


async def list_refunds(account_id: Optional[str] = None) -> Dict[str, Any]:
    query = {"accountId": account_id} if account_id else {}
    docs = await database.find_sorted(REFUNDS, query, sort=[("createdAt", -1)])
    return {"items": [_payment_out(d) for d in docs]}


async def approve_refund(refund_id: str, owner: Optional[User]) -> Dict[str, Any]:
    refund = await database.find_one(REFUNDS, {"_id": refund_id})
    if not refund:
        raise PaymentError("Refund not found.", 404)
    processed_at = now_iso()

    if refund.get("destination") == "wallet" and owner is not None:
        await ledger.append_entry(
            account_id=owner.id,
            role=role_of(owner),
            direction="credit",
            reason="refund",
            amount=refund["amount"],
            note=f"Refund for payment {refund['paymentId']}",
            payment_id=refund["paymentId"],
            order_id=refund.get("orderId"),
            reference=refund["_id"],
        )
    else:
        # Source refunds call Razorpay so the money returns to the original customer instrument.
        payment = await _payment_doc(refund["paymentId"])
        gateway_payment_id = (payment or {}).get("gatewayPaymentId")
        if gateway_payment_id and config()["enabled"]:
            try:
                await razorpay_client.create_refund(
                    payment_id=gateway_payment_id,
                    amount=refund["amount"],
                    notes={"refundId": refund_id, "reason": refund.get("reason") or "QuickPress Refund"},
                )
            except Exception as e:
                pass

    refund["status"] = "processed"
    refund["gatewayRefundId"] = refund.get("gatewayRefundId") or f"rfnd_{uuid.uuid4().hex[:14]}"
    refund["updatedAt"] = processed_at
    refund["timeline"] = [
        *refund.get("timeline", []),
        {"label": "Approved by operations", "at": processed_at},
        {"label": "Refund processed by Razorpay", "at": processed_at},
    ]
    await database.collection(REFUNDS).update_one({"_id": refund_id}, {"$set": refund})

    payment = await _payment_doc(refund["paymentId"])
    if payment:
        payment["refundedAmount"] = money(payment.get("refundedAmount", 0) + refund["amount"])
        payment["status"] = "refunded" if payment["refundedAmount"] >= payment["amount"] else "partially_refunded"
        await _save_payment(payment)

    return {"ok": True, "refund": _payment_out(refund)}


async def reject_refund(refund_id: str, reason: str) -> Dict[str, Any]:
    refund = await database.find_one(REFUNDS, {"_id": refund_id})
    if not refund:
        raise PaymentError("Refund not found.", 404)
    at = now_iso()
    refund["status"] = "rejected"
    refund["updatedAt"] = at
    refund["timeline"] = [*refund.get("timeline", []), {"label": f"Rejected — {reason or 'no reason given'}", "at": at}]
    await database.collection(REFUNDS).update_one({"_id": refund_id}, {"$set": refund})
    return {"ok": True, "refund": _payment_out(refund)}


# --------------------------------------------------------------------- seed

async def _seed_settlements_if_needed(user: User) -> None:
    # No-op in production / live real-data mode: only real order deliveries create settlements.
    return
    role = user.role.value
    seeded_at = datetime.now(timezone.utc)
    gross_base = 12_400 if role == "partner" else 6_200
    orders_base = 62 if role == "partner" else 88
    for week in range(1, 4):
        end = seeded_at - timedelta(days=week * 7)
        start = end - timedelta(days=6)
        gross = money(gross_base - week * (900 if role == "partner" else 400))
        commission = money(gross * COMMISSION_RATE)
        incentives = 350 if role == "rider" else 0
        status = "pending" if week == 1 else "settled"
        await database.collection(SETTLEMENTS).insert_one(
            {
                "_id": f"stl_seed_{user.id}_{week}",
                "accountId": user.id,
                "role": role,
                "periodStart": start.isoformat(),
                "periodEnd": end.isoformat(),
                "periodLabel": f"{date_label(start.isoformat())} – {date_label(end.isoformat())}",
                "orders": orders_base - week * (4 if role == "partner" else 6),
                "grossAmount": gross,
                "commission": commission,
                "taxDeducted": money(commission * 0.18),
                "incentives": incentives,
                "netAmount": money(gross - commission - commission * 0.18 + incentives),
                "status": status,
                "utr": None if week == 1 else f"UTR{900000 + week}",
                "settledAt": None if week == 1 else end.isoformat(),
                "createdAt": end.isoformat(),
            }
        )


# ---------------------------------------------------------------- settlement

async def settlements_for(user: User) -> Dict[str, Any]:
    docs = await database.find_sorted(SETTLEMENTS, {"accountId": user.id}, sort=[("createdAt", -1)])
    items = [_payment_out(d) for d in docs]
    return {
        "items": items,
        "totalSettled": money(sum(i["netAmount"] for i in items if i["status"] == "settled")),
        "totalPending": money(
            sum(i["netAmount"] for i in items if i["status"] not in ("settled", "rejected"))
        ),
        "currency": CURRENCY,
    }


async def all_settlements() -> Dict[str, Any]:
    docs = await database.find_sorted(SETTLEMENTS, {}, sort=[("createdAt", -1)])
    return {"items": [_payment_out(d) for d in docs]}


async def approve_settlement(settlement_id: str, utr: Optional[str], owner: Optional[User]) -> Dict[str, Any]:
    settlement = await database.find_one(SETTLEMENTS, {"_id": settlement_id})
    if not settlement:
        raise PaymentError("Settlement not found.", 404)
    if settlement.get("status") == "settled":
        raise PaymentError("This settlement is already paid out.", 409)

    if owner is not None:
        await ledger.append_entry(
            account_id=owner.id,
            role=role_of(owner),
            direction="credit",
            reason="settlement",
            amount=settlement["netAmount"],
            note=f"Settlement {settlement['periodLabel']}",
            reference=utr or settlement_id,
        )

    at = now_iso()
    final_utr = utr or f"UTR{uuid.uuid4().int % 900000 + 100000}"
    settlement["status"] = "settled"
    settlement["utr"] = final_utr
    settlement["settledAt"] = at
    await database.collection(SETTLEMENTS).update_one({"_id": settlement_id}, {"$set": settlement})

    # Sync with Finance Engine disbursals & order_settlements so Dashboard Pending Payouts decrements immediately
    try:
        from app.core.redis_cache import hybrid_cache
        from app.services.settlement_engine import (
            mark_partner_payout_disbursed,
            mark_rider_payout_disbursed,
        )

        s_role = str(settlement.get("role") or (role_of(owner) if owner else "partner")).lower()
        entity_id = str(
            settlement.get("partnerId")
            or settlement.get("accountId")
            or (owner.id if owner else "")
        ).strip()
        net_amt = float(settlement.get("netAmount") or settlement.get("grossAmount") or 0.0)
        order_ids = [str(settlement["orderId"])] if settlement.get("orderId") else None
        if entity_id and net_amt > 0:
            is_rider = s_role in {"rider", "captain", "driver"}
            await database.insert_one(
                "financial_payout_disbursals",
                {
                    "entityId": entity_id,
                    "entityType": "rider" if is_rider else "partner",
                    "amount": net_amt,
                    "utr": final_utr,
                    "mode": "IMPS",
                    "notes": f"Wallet Settlement Approved ({settlement.get('periodLabel') or settlement_id})",
                    "orderIds": order_ids or [],
                    "status": "PAID",
                    "paidBy": "super_admin",
                    "paidAt": at,
                    "createdAt": at,
                },
            )
            if is_rider:
                await mark_rider_payout_disbursed(
                    entity_id,
                    final_utr,
                    at,
                    paid_amount=net_amt,
                    order_ids=order_ids,
                )
            else:
                await mark_partner_payout_disbursed(
                    entity_id,
                    final_utr,
                    at,
                    paid_amount=net_amt,
                    order_ids=order_ids,
                )
            await hybrid_cache.delete_pattern("finance:*")
    except Exception:
        pass

    return {"ok": True, "settlement": _payment_out(settlement)}


async def reject_settlement(settlement_id: str, reason: str) -> Dict[str, Any]:
    settlement = await database.find_one(SETTLEMENTS, {"_id": settlement_id})
    if not settlement:
        raise PaymentError("Settlement not found.", 404)
    settlement["status"] = "rejected"
    settlement["utr"] = None
    await database.collection(SETTLEMENTS).update_one({"_id": settlement_id}, {"$set": settlement})
    return {"ok": True, "settlement": _payment_out(settlement)}


# --------------------------------------------------------------- withdrawals

async def withdrawals_for(user: User) -> Dict[str, Any]:
    docs = await database.find_sorted(WITHDRAWALS, {"accountId": user.id}, sort=[("requestedAt", -1)])
    items = [_payment_out(d) for d in docs]
    return {
        "items": items,
        "available": await ledger.balance(user.id),
        "pendingAmount": money(
            sum(i["amount"] for i in items if i["status"] in ("requested", "approved", "processing"))
        ),
        "minimumAmount": MIN_WITHDRAWAL,
        "currency": CURRENCY,
    }


async def create_withdrawal(user: User, payload: Dict[str, Any]) -> Dict[str, Any]:
    amount = money(payload.get("amount") or 0)
    if amount < MIN_WITHDRAWAL:
        raise PaymentError(f"Minimum withdrawal is ₹{int(MIN_WITHDRAWAL)}.", 400)
    if amount > await ledger.balance(user.id):
        raise PaymentError("Withdrawal exceeds the available balance.", 400)

    # Hold the funds immediately (pending debit) so they cannot be spent twice.
    await ledger.append_entry(
        account_id=user.id,
        role=role_of(user),
        direction="debit",
        reason="withdrawal",
        amount=amount,
        note="Withdrawal requested",
        status="pending",
    )

    requested_at = now_iso()
    request = {
        "_id": new_id("wdr"),
        "accountId": user.id,
        "role": "rider" if user.role == Role.rider else "partner",
        "amount": amount,
        "method": payload.get("method") or "bank",
        "destination": payload.get("destination") or "Primary bank account",
        "status": "requested",
        "requestedAt": requested_at,
        "processedAt": None,
        "rejectionReason": None,
        "reference": None,
        "dateLabel": date_label(requested_at),
    }
    await database.collection(WITHDRAWALS).insert_one(request)
    return {"ok": True, "request": _payment_out(request)}


async def all_withdrawals() -> Dict[str, Any]:
    docs = await database.find_sorted(WITHDRAWALS, {}, sort=[("requestedAt", -1)])
    return {"items": [_payment_out(d) for d in docs]}


async def approve_withdrawal(withdrawal_id: str, reference: Optional[str]) -> Dict[str, Any]:
    request = await database.find_one(WITHDRAWALS, {"_id": withdrawal_id})
    if not request:
        raise PaymentError("Withdrawal not found.", 404)
    at = now_iso()
    request["status"] = "paid"
    request["processedAt"] = at
    request["reference"] = reference or f"NEFT{uuid.uuid4().int % 900000 + 100000}"
    await database.collection(WITHDRAWALS).update_one({"_id": withdrawal_id}, {"$set": request})
    await ledger.settle_pending_hold(request["accountId"], "withdrawal", request["amount"], outcome="success")
    return {"ok": True, "request": _payment_out(request)}


async def reject_withdrawal(withdrawal_id: str, reason: str, owner: Optional[User]) -> Dict[str, Any]:
    request = await database.find_one(WITHDRAWALS, {"_id": withdrawal_id})
    if not request:
        raise PaymentError("Withdrawal not found.", 404)

    await ledger.settle_pending_hold(request["accountId"], "withdrawal", request["amount"], outcome="failed")
    if owner is not None:
        await ledger.append_entry(
            account_id=owner.id,
            role=role_of(owner),
            direction="credit",
            reason="adjustment",
            amount=request["amount"],
            note=f"Withdrawal rejected — {reason or 'no reason given'}",
            reference=request["_id"],
        )

    at = now_iso()
    request["status"] = "rejected"
    request["rejectionReason"] = reason or "Rejected by operations"
    request["processedAt"] = at
    await database.collection(WITHDRAWALS).update_one({"_id": withdrawal_id}, {"$set": request})
    return {"ok": True, "request": _payment_out(request)}


# ------------------------------------------------------------------ earnings

async def earnings_for(user: User, orders: int, gross: float) -> Dict[str, Any]:
    settlements = await settlements_for(user)
    entries = (await ledger.ledger_for(user.id, limit=10_000))["entries"]
    credits = [e for e in entries if e.get("direction") == "credit" and e.get("status") == "success"]

    now = datetime.now(timezone.utc)

    def since(delta: timedelta) -> float:
        total = 0.0
        for entry in credits:
            try:
                created = datetime.fromisoformat(str(entry["createdAt"]).replace("Z", "+00:00"))
            except ValueError:
                continue
            if now - created <= delta:
                total += money(entry.get("amount"))
        return money(total)

    series = []
    for index in range(7):
        at = now - timedelta(days=6 - index)
        series.append(
            {
                "label": at.strftime("%a"),
                "amount": money((gross / 7) * (0.7 + ((index * 13) % 7) / 10)),
            }
        )

    return {
        "today": since(timedelta(days=1)) or money(gross / 30),
        "week": since(timedelta(days=7)) or money(gross / 4),
        "month": since(timedelta(days=30)) or gross,
        "lifetime": money(gross + settlements["totalSettled"]),
        "orders": orders,
        "averagePerOrder": money(gross / orders) if orders > 0 else 0,
        "commissionRate": COMMISSION_RATE,
        "pendingSettlement": settlements["totalPending"],
        "currency": CURRENCY,
        "series": series,
    }


def rider_incentives() -> Dict[str, Any]:
    expires = (datetime.now(timezone.utc) + timedelta(days=3)).isoformat()
    from app.services.financial_engine import financial_engine
    cfg = financial_engine.config
    t1 = int(cfg.get("incentiveTier1Trips", 5))
    r1 = int(cfg.get("incentiveTier1Reward", 100))
    t2 = int(cfg.get("incentiveTier2Trips", 10))
    r2 = int(cfg.get("incentiveTier2Reward", 250))
    streak_trips = int(cfg.get("weeklyStreakTrips", 50))
    streak_reward = int(cfg.get("weeklyStreakReward", 800))
    return {
        "items": [
            {
                "id": "inc-daily",
                "title": f"Complete {t1} deliveries today",
                "description": f"Finish {t1} deliveries before midnight to unlock ₹{r1} daily bonus.",
                "target": t1,
                "progress": min(t1, 3),
                "reward": r1,
                "status": "active",
                "expiresAt": expires,
            },
            {
                "id": "inc-daily-champ",
                "title": f"Complete {t2} deliveries milestone",
                "description": f"Finish {t2} deliveries to unlock ₹{r2} bonus.",
                "target": t2,
                "progress": min(t2, 3),
                "reward": r2,
                "status": "active",
                "expiresAt": expires,
            },
            {
                "id": "inc-weekend",
                "title": f"Weekly streak ({streak_trips} deliveries)",
                "description": f"Complete {streak_trips} deliveries this week to unlock ₹{streak_reward}.",
                "target": streak_trips,
                "progress": min(streak_trips, 15),
                "reward": streak_reward,
                "status": "active",
                "expiresAt": expires,
            },
        ]
    }


# --------------------------------------------------------------------- admin

async def admin_dashboard() -> Dict[str, Any]:
    payments = await database.find_sorted(PAYMENTS, {}, sort=[("createdAt", -1)])
    refunds = await database.find_sorted(REFUNDS, {})
    settlements = await database.find_sorted(SETTLEMENTS, {})
    withdrawals = await database.find_sorted(WITHDRAWALS, {})
    all_ledger = await database.find_sorted("wallet_ledger", {})

    captured = [p for p in payments if p.get("status") in ("paid", "partially_refunded")]
    failed = [p for p in payments if p.get("status") == "failed"]
    processed_refunds = [r for r in refunds if r.get("status") == "processed"]
    gross_volume = money(sum(p["amount"] for p in captured))
    total = len(captured) + len(failed)

    balances: Dict[str, float] = {}
    for entry in all_ledger:
        if entry.get("status") != "success":
            continue
        account = entry["accountId"]
        delta = money(entry["amount"]) if entry["direction"] == "credit" else -money(entry["amount"])
        balances[account] = money(balances.get(account, 0) + delta)
    wallet_float = money(sum(balances.values()))

    now = datetime.now(timezone.utc)
    series = []
    for index in range(7):
        at = now - timedelta(days=6 - index)
        label = at.strftime("%a")

        def in_window(iso: str) -> bool:
            try:
                created = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
            except ValueError:
                return False
            return abs((created - at).total_seconds()) < 43_200

        series.append(
            {
                "label": label,
                "captured": money(sum(p["amount"] for p in captured if in_window(p["createdAt"]))),
                "refunded": money(sum(r["amount"] for r in processed_refunds if in_window(r["createdAt"]))),
            }
        )

    return {
        "kpis": {
            "grossVolume": gross_volume,
            "successfulPayments": len(captured),
            "failedPayments": len(failed),
            "successRate": round((len(captured) / total) * 100) if total > 0 else 100,
            "refundedAmount": money(sum(r["amount"] for r in processed_refunds)),
            "refundCount": len(refunds),
            "walletFloat": wallet_float,
            "pendingSettlements": len([s for s in settlements if s.get("status") == "pending"]),
            "pendingWithdrawals": len([w for w in withdrawals if w.get("status") == "requested"]),
            "currency": CURRENCY,
        },
        "recentPayments": [_payment_out(p) for p in payments[:12]],
        "gatewayMode": config()["mode"],
        "series": series,
    }


async def wallet_monitor(accounts: List[User]) -> Dict[str, Any]:
    rows = []
    for account in accounts:
        if account.role == Role.admin:
            continue
        entries = (await ledger.ledger_for(account.id, limit=10_000))["entries"]
        credit = money(sum(e["amount"] for e in entries if e["direction"] == "credit"))
        debit = money(sum(e["amount"] for e in entries if e["direction"] == "debit"))
        balance = await ledger.balance(account.id)
        rows.append(
            {
                "accountId": account.id,
                "name": account.display_name or account.id,
                "role": role_of(account),
                "balance": balance,
                "pending": await ledger.pending_amount(account.id),
                "lifetimeCredit": credit,
                "lifetimeDebit": debit,
                "lastActivityAt": entries[0]["createdAt"] if entries else None,
                "flagged": balance > 50_000 or balance < 0,
            }
        )
    rows.sort(key=lambda r: r["balance"], reverse=True)
    return {"rows": rows, "float": money(sum(r["balance"] for r in rows))}

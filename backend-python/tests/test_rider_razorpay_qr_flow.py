"""End-to-End Integration Tests for Rider Doorstep Razorpay Dynamic Auto-QR & Confirmation.

Covers:
1. Single-use QR generation, exact amount locking, idempotent reuse, and unauthorized rider 403 block.
2. Forged Razorpay webhook rejection (401) + valid HMAC-signed qr_code.credited confirmation.
3. Financial & COD Float integrity: digital Razorpay QR never increments rider floatingCash, blocks duplicate collect-cash (409), and settles delivery cleanly.
4. Physical Cash fallback closes active QR cleanly (status='closed_cash') and increments floatingCash accurately.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import uuid
from typing import Dict, List

import anyio
import pytest
from fastapi.testclient import TestClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.repositories import users as user_repository
from app.db.rider_repositories import rider_profile_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus
from app.services import order_lifecycle as lifecycle


def _auth(user: User) -> Dict[str, str]:
    token, _ = create_access_token(user.id, user.role.value)
    return {"Authorization": f"Bearer {token}"}


async def _make_user(role: Role, name: str, phone: str) -> User:
    user = User(
        id=str(uuid.uuid4()),
        firebase_uid=f"uid-rqr-{uuid.uuid4().hex[:8]}",
        role=role,
        phone=phone,
        email=f"{uuid.uuid4().hex[:8]}@quickpress.in",
        display_name=name,
        status=UserStatus.active,
        is_verified=True,
        is_onboarded=True,
    )
    return await user_repository.create(user)


@pytest.fixture()
def client():
    with TestClient(create_app()) as test_client:
        yield test_client


@pytest.fixture()
def qr_env(monkeypatch):
    run_tag = uuid.uuid4().hex[:6]
    rider1_id = f"CAP-QR1-{run_tag}"
    rider2_id = f"CAP-QR2-{run_tag}"
    webhook_secret = f"whsec_test_{run_tag}"
    monkeypatch.setenv("RAZORPAY_WEBHOOK_SECRET", webhook_secret)
    monkeypatch.setenv("APP_ENV", "test")

    created_users: List[str] = []
    created_orders: List[str] = []
    created_qrs: List[str] = []

    async def setup():
        customer = await _make_user(Role.customer, "QR Cust", f"+9195100{uuid.uuid4().int % 100000:05d}")
        rider1 = await _make_user(Role.rider, "QR Captain 1", f"+9195200{uuid.uuid4().int % 100000:05d}")
        rider2 = await _make_user(Role.rider, "QR Captain 2", f"+9195300{uuid.uuid4().int % 100000:05d}")
        created_users.extend([customer.id, rider1.id, rider2.id])

        await rider_profile_repository.link_account(rider1.id, rider1_id)
        await rider_profile_repository.link_account(rider2.id, rider2_id)
        for rid, ruser in [(rider1_id, rider1), (rider2_id, rider2)]:
            await database.collection("rider_profiles").update_one(
                {"_id": rid},
                {
                    "$set": {
                        "_id": rid,
                        "riderId": rid,
                        "userId": ruser.id,
                        "fullName": ruser.display_name,
                        "phone": ruser.phone,
                        "city": "Kasganj",
                        "isVerified": True,
                        "verified": True,
                        "isOnboarded": True,
                        "verificationStatus": "approved",
                        "status": "active",
                        "isOnline": True,
                        "floatingCash": 0.0,
                        "cashInHand": 0.0,
                    }
                },
                upsert=True,
            )

        async def create_delivery_order(amount: float, suffix: str) -> str:
            oid = f"ord-qr-{suffix}-{run_tag}"
            ocode = f"QPQR{suffix}{run_tag[:3]}".upper()
            now = lifecycle.now_iso()
            await database.collection("customer_orders").update_one(
                {"_id": oid},
                {
                    "$set": {
                        "_id": oid,
                        "id": oid,
                        "code": ocode,
                        "customerId": customer.id,
                        "customerName": "QR Cust",
                        "partnerId": f"prt-qr-{run_tag}",
                        "riderId": rider1_id,
                        "deliveryRiderId": rider1_id,
                        "status": lifecycle.OUT_FOR_DELIVERY,
                        "paymentMode": "cod",
                        "paymentStatus": "pending",
                        "payment": {"paid": False, "mode": "cod"},
                        "dispatchOtpVerified": True,
                        "totals": {"grandTotal": amount},
                        "pricing": {"finalTotal": amount},
                        "amount": amount,
                        "address": {"line": "Civil Lines, Kasganj", "latitude": 27.8130, "longitude": 78.6470},
                        "otp": {"delivery": {"code": "4829", "verified": False}},
                        "createdAt": now,
                        "updatedAt": now,
                    }
                },
                upsert=True,
            )
            await database.collection("rides").update_one(
                {"_id": f"ride-del-{oid}"},
                {
                    "$set": {
                        "_id": f"ride-del-{oid}",
                        "orderId": oid,
                        "orderCode": ocode,
                        "rideType": "delivery",
                        "riderId": rider1_id,
                        "status": "STARTED",
                        "fare": 35.0,
                        "estimatedEarning": 35.0,
                        "otp": {"delivery": {"code": "4829", "verified": False}},
                    }
                },
                upsert=True,
            )
            await database.collection("order_financials").update_one(
                {"_id": oid},
                {"$set": {"_id": oid, "orderId": oid, "paymentStatus": "PENDING", "grandTotal": amount}},
                upsert=True,
            )
            created_orders.append(oid)
            return oid

        ord_qr = await create_delivery_order(444.0, "A")
        ord_cash = await create_delivery_order(315.0, "B")
        return {
            "rider1": rider1,
            "rider1_id": rider1_id,
            "rider2": rider2,
            "ord_qr": ord_qr,
            "ord_cash": ord_cash,
            "webhook_secret": webhook_secret,
        }

    env = anyio.run(setup)
    yield env

    async def teardown():
        for oid in created_orders:
            await database.collection("customer_orders").delete_many({"_id": oid})
            await database.collection("rides").delete_many({"orderId": oid})
            await database.collection("order_financials").delete_many({"_id": oid})
            await database.collection("gateway_qr_codes").delete_many({"orderId": oid})
        for rid in (rider1_id, rider2_id):
            await database.collection("rider_profiles").delete_many({"_id": rid})
            await database.collection("rider_wallet_transactions").delete_many({"riderId": rid})
        for uid in created_users:
            await database.collection("users").delete_many({"_id": uid})

    anyio.run(teardown)


def test_razorpay_qr_lifecycle_and_cod_float_protection(client: TestClient, qr_env):
    rider1 = qr_env["rider1"]
    rider2 = qr_env["rider2"]
    rider1_id = qr_env["rider1_id"]
    ord_qr = qr_env["ord_qr"]
    webhook_secret = qr_env["webhook_secret"]

    # 1. Unauthorized rider must be blocked
    forbid = client.post(f"/api/rider/orders/{ord_qr}/razorpay-qr", headers=_auth(rider2))
    assert forbid.status_code == 403

    # 2. Assigned rider auto-generates QR idempotently
    r1 = client.post(f"/api/rider/orders/{ord_qr}/razorpay-qr", headers=_auth(rider1))
    assert r1.status_code == 200, r1.text
    qr1 = r1.json()
    assert qr1["ok"] is True
    assert qr1["alreadyPaid"] is False
    assert qr1["amount"] == 444.0
    assert qr1["qrId"]
    assert qr1["qrString"] or qr1["qrImageUrl"]
    if str(qr1.get("qrString") or "").startswith("upi://"):
        assert "444.00" in qr1["qrString"]

    r2 = client.post(f"/api/rider/orders/{ord_qr}/razorpay-qr", headers=_auth(rider1))
    assert r2.status_code == 200
    assert r2.json()["qrId"] == qr1["qrId"]

    # 3. Before payment -> status poll returns paid=False
    s_before = client.get(
        f"/api/rider/orders/{ord_qr}/razorpay-qr/status?qrId={qr1['qrId']}",
        headers=_auth(rider1),
    )
    assert s_before.status_code == 200
    assert s_before.json()["paid"] is False

    # 4. Forged webhook signature must fail closed (401)
    wh_body = json.dumps({
        "event_id": f"evt_{uuid.uuid4().hex[:8]}",
        "event": "qr_code.credited",
        "payload": {
            "qr_code": {"entity": {"id": qr1["qrId"], "notes": {"orderId": ord_qr, "riderId": rider1_id}}},
            "payment": {"entity": {"id": "pay_live_qr_999", "amount": 44400, "acquirer_data": {"rrn": "434618291042"}}},
        },
    }).encode("utf-8")

    bad_wh = client.post(
        "/api/payments/razorpay/webhook",
        content=wh_body,
        headers={"Content-Type": "application/json", "x-razorpay-signature": "forged_sig"},
    )
    assert bad_wh.status_code == 401

    # 5. Valid Razorpay HMAC webhook confirms QR automatically
    valid_sig = hmac.new(webhook_secret.encode("utf-8"), wh_body, hashlib.sha256).hexdigest()
    good_wh = client.post(
        "/api/payments/razorpay/webhook",
        content=wh_body,
        headers={"Content-Type": "application/json", "x-razorpay-signature": valid_sig},
    )
    assert good_wh.status_code == 200, good_wh.text
    assert good_wh.json()["ok"] is True

    # 6. Auto-poll status immediately detects paid=True with UTR & paymentMode='razorpay_qr'
    s_after = client.get(
        f"/api/rider/orders/{ord_qr}/razorpay-qr/status?qrId={qr1['qrId']}",
        headers=_auth(rider1),
    )
    assert s_after.status_code == 200
    assert s_after.json()["paid"] is True
    assert s_after.json()["method"] == "razorpay_upi"
    assert s_after.json()["utr"] == "434618291042"

    # 7. Calling collect-cash after QR paid must return 409 Conflict (no double charge!)
    dup_cash = client.post(f"/api/rider/orders/{ord_qr}/collect-cash", headers=_auth(rider1))
    assert dup_cash.status_code == 409

    # 8. Delivery OTP completion MUST succeed with ZERO floatingCash added to rider
    deliv = client.post(
        f"/api/rider/orders/{ord_qr}/verify-delivery-otp",
        json={"otp": "4829", "latitude": 27.8130, "longitude": 78.6470},
        headers=_auth(rider1),
    )
    assert deliv.status_code == 200, deliv.text

    async def check_ledger():
        rider_doc = await database.find_one("rider_profiles", {"_id": rider1_id})
        fin_doc = await database.find_one("order_financials", {"_id": ord_qr})
        return rider_doc, fin_doc

    rider_doc, fin_doc = anyio.run(check_ledger)
    assert float(rider_doc.get("floatingCash") or 0.0) == 0.0
    assert fin_doc["paymentStatus"] == "PAID"
    assert fin_doc["paymentGateway"] == "razorpay_qr"


def test_cash_fallback_closes_open_qr_and_records_float(client: TestClient, qr_env):
    rider1 = qr_env["rider1"]
    rider1_id = qr_env["rider1_id"]
    ord_cash = qr_env["ord_cash"]

    qr_res = client.post(f"/api/rider/orders/{ord_cash}/razorpay-qr", headers=_auth(rider1))
    assert qr_res.status_code == 200
    qr_id = qr_res.json()["qrId"]

    cash_res = client.post(f"/api/rider/orders/{ord_cash}/collect-cash", headers=_auth(rider1))
    assert cash_res.status_code == 200, cash_res.text

    async def verify_cash_state():
        qr_doc = await database.find_one("gateway_qr_codes", {"_id": qr_id})
        rider_doc = await database.find_one("rider_profiles", {"_id": rider1_id})
        return qr_doc, rider_doc

    qr_doc, rider_doc = anyio.run(verify_cash_state)
    assert qr_doc["status"] == "closed_cash"
    assert float(rider_doc.get("floatingCash") or 0.0) == 315.0

    # Arrival at Customer + Delivery OTP must succeed cleanly after collect-cash
    arr = client.post(
        f"/api/rider/orders/{ord_cash}/arrived-customer",
        json={"latitude": 27.8130, "longitude": 78.6470},
        headers=_auth(rider1),
    )
    assert arr.status_code == 200, arr.text
    assert arr.json()["status"] == "ARRIVED_AT_CUSTOMER"

    deliv = client.post(
        f"/api/rider/orders/{ord_cash}/verify-delivery-otp",
        json={
            "otp": "4829",
            "latitude": 27.8130,
            "longitude": 78.6470,
            "requirePaymentConfirmed": True,
            "cashCollected": True,
        },
        headers=_auth(rider1),
    )
    assert deliv.status_code == 200, deliv.text
    assert deliv.json()["status"] == "DELIVERED"


def test_upi_intent_gateway_order_webhook_confirms_without_qr_notes(client: TestClient, qr_env):
    rider1 = qr_env["rider1"]
    rider1_id = qr_env["rider1_id"]
    webhook_secret = qr_env["webhook_secret"]
    ord_intent = f"ord-intent-{uuid.uuid4().hex[:6]}"
    gw_order_id = f"order_gw_{uuid.uuid4().hex[:8]}"
    qr_id = f"upiqr_{gw_order_id}"
    now = lifecycle.now_iso()

    async def seed_intent_order():
        await database.collection("customer_orders").update_one(
            {"_id": ord_intent},
            {
                "$set": {
                    "_id": ord_intent,
                    "id": ord_intent,
                    "code": f"QPINT{uuid.uuid4().hex[:4].upper()}",
                    "customerId": "cust-intent-1",
                    "riderId": rider1_id,
                    "deliveryRiderId": rider1_id,
                    "status": lifecycle.OUT_FOR_DELIVERY,
                    "paymentMode": "cod",
                    "paymentStatus": "pending",
                    "payment": {"paid": False, "mode": "cod"},
                    "dispatchOtpVerified": True,
                    "totals": {"grandTotal": 225.0},
                    "pricing": {"finalTotal": 225.0},
                    "amount": 225.0,
                    "address": {"line": "Kasganj Market", "latitude": 27.8130, "longitude": 78.6470},
                    "otp": {"delivery": {"code": "7319", "verified": False}},
                    "createdAt": now,
                    "updatedAt": now,
                }
            },
            upsert=True,
        )
        await database.collection("gateway_qr_codes").update_one(
            {"_id": qr_id},
            {
                "$set": {
                    "_id": qr_id,
                    "orderId": ord_intent,
                    "riderId": rider1_id,
                    "entity": "upi_intent_qr",
                    "gatewayOrderId": gw_order_id,
                    "qrString": "upi://pay?pa=quickpress@icici&am=225.00",
                    "amount": 225.0,
                    "status": "active",
                    "createdAt": now,
                    "updatedAt": now,
                }
            },
            upsert=True,
        )

    anyio.run(seed_intent_order)
    try:
        wh_body = json.dumps({
            "event_id": f"evt_intent_{uuid.uuid4().hex[:8]}",
            "event": "payment.captured",
            "payload": {
                "payment": {
                    "entity": {
                        "id": f"pay_intent_{uuid.uuid4().hex[:8]}",
                        "order_id": gw_order_id,
                        "amount": 22500,
                        "acquirer_data": {"rrn": "511982001234"},
                    }
                }
            },
        }).encode("utf-8")
        sig = hmac.new(webhook_secret.encode("utf-8"), wh_body, hashlib.sha256).hexdigest()
        res = client.post(
            "/api/payments/razorpay/webhook",
            content=wh_body,
            headers={"Content-Type": "application/json", "x-razorpay-signature": sig},
        )
        assert res.status_code == 200, res.text

        status_res = client.get(
            f"/api/rider/orders/{ord_intent}/razorpay-qr/status?qrId={qr_id}",
            headers=_auth(rider1),
        )
        assert status_res.status_code == 200, status_res.text
        body = status_res.json()
        assert body["paid"] is True
        assert body["method"] == "razorpay_upi"
        assert body["utr"] == "511982001234"
    finally:
        async def cleanup():
            await database.collection("customer_orders").delete_many({"_id": ord_intent})
            await database.collection("gateway_qr_codes").delete_many({"_id": qr_id})
        anyio.run(cleanup)


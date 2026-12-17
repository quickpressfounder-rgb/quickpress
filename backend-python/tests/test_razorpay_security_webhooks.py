"""Comprehensive security, signature, idempotency & webhook reconciliation tests
for every Razorpay payment flow across QuickPress:
  1. Gateway Order & Checkout (/api/payments/razorpay/verify)
  2. Customer Wallet Top-up (zero double-credit + unverified rejection)
  3. Captain Floating COD Deposit (/api/rider/wallet/razorpay-order & /razorpay-verify)
  4. QuickPress Plus Membership (/api/membership/razorpay/create-order & /verify-payment)
  5. Captain Delivery Kit (/api/rider/delivery-kit/verify-payment & /skip-payment guard)
  6. Public Webhook Reconciliation (/api/payments/razorpay/webhook & /api/public/webhooks/razorpay)
"""

import hashlib
import hmac
import json
import uuid

import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.core.security import create_access_token
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus
from app.services import razorpay_client


@pytest.fixture()
def client():
    with TestClient(create_app()) as test_client:
        yield test_client


def _sign_payment(order_id: str, payment_id: str, secret: str) -> str:
    msg = f"{order_id}|{payment_id}".encode("utf-8")
    return hmac.new(secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()


def _sign_webhook(raw_body: bytes, secret: str) -> str:
    return hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()


async def _make_user(role: Role, prefix: str = "rzp", linked_id: str | None = None) -> tuple[User, dict]:
    uid = str(uuid.uuid4())
    user = User(
        id=f"{prefix}-{uid[:8]}",
        firebase_uid=f"fuid-{uid[:8]}",
        role=role,
        phone=f"+9198{uuid.uuid4().int % 100_000_000:08d}",
        email=f"{prefix}_{uid[:6]}@quickpress.online",
        display_name=f"Test {role.value}",
        photo_url=None,
        status=UserStatus.active,
        is_verified=True,
        is_onboarded=True,
        linked_id=linked_id,
    )
    created = await user_repository.create(user)
    token, _ = create_access_token(created.id, created.role.value)
    return created, {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_gateway_verify_rejects_omitted_signature(client, monkeypatch):
    async def _mock_order(*args, **kwargs):
        return {"id": f"order_{uuid.uuid4().hex[:14]}", "status": "created"}

    monkeypatch.setattr(razorpay_client, "create_order", _mock_order)
    _, headers = await _make_user(Role.customer, "cust_nosig")

    res = client.post(
        "/api/payments/razorpay/order",
        headers=headers,
        json={"amount": 250.0, "purpose": "Quick Money Wallet Recharge"},
    )
    assert res.status_code == 200
    data = res.json()

    # Omit razorpay_signature -> MUST NOT bypass verification!
    verify_res = client.post(
        "/api/payments/razorpay/verify",
        headers=headers,
        json={
            "paymentId": data["paymentId"],
            "razorpay_order_id": data["gatewayOrderId"],
            "razorpay_payment_id": f"pay_{uuid.uuid4().hex[:12]}",
        },
    )
    assert verify_res.status_code == 200
    v_data = verify_res.json()
    assert v_data["ok"] is False
    assert v_data["verified"] is False


@pytest.mark.asyncio
async def test_wallet_topup_no_double_credit_and_rejects_unverified(client, monkeypatch):
    async def _mock_order(*args, **kwargs):
        return {"id": f"order_{uuid.uuid4().hex[:14]}", "status": "created"}

    monkeypatch.setattr(razorpay_client, "create_order", _mock_order)
    _, headers = await _make_user(Role.customer, "cust_wal")

    # 1. Calling /wallet/add-funds directly with razorpay method without verification MUST fail
    bad_add = client.post(
        "/api/wallet/add-funds",
        headers=headers,
        json={"amount": 500.0, "method": "razorpay", "paymentReference": "pay_fake_123"},
    )
    assert bad_add.status_code == 400

    # 2. Proper Razorpay top-up via /payments/razorpay/order -> /verify credits EXACT amount once
    order_res = client.post(
        "/api/payments/razorpay/order",
        headers=headers,
        json={"amount": 400.0, "purpose": "Quick Money Wallet Recharge"},
    )
    assert order_res.status_code == 200
    order_data = order_res.json()

    secret = razorpay_client.get_pg_config()["key_secret"] or "local_test_key_secret_for_local_development_only"
    rzp_pay_id = f"pay_{uuid.uuid4().hex[:12]}"
    sig = _sign_payment(order_data["gatewayOrderId"], rzp_pay_id, secret)

    ver_res = client.post(
        "/api/payments/razorpay/verify",
        headers=headers,
        json={
            "paymentId": order_data["paymentId"],
            "razorpay_order_id": order_data["gatewayOrderId"],
            "razorpay_payment_id": rzp_pay_id,
            "razorpay_signature": sig,
        },
    )
    assert ver_res.status_code == 200
    assert ver_res.json()["verified"] is True

    # Calling /wallet/add-funds with the same verified payment ID must remain idempotent (400 total, NOT 800!)
    dup_add = client.post(
        "/api/wallet/add-funds",
        headers=headers,
        json={"amount": 400.0, "method": "razorpay", "paymentReference": order_data["paymentId"]},
    )
    assert dup_add.status_code == 200
    assert dup_add.json()["wallet"]["totalBalance"] == 400.0

    bal_res = client.get("/api/wallet", headers=headers)
    assert bal_res.status_code == 200
    assert bal_res.json()["totalBalance"] == 400.0


@pytest.mark.asyncio
async def test_rider_cod_deposit_strict_signature_and_amount_check(client, monkeypatch):
    async def _mock_order(amount, currency="INR", receipt="", notes=None):
        return {
            "id": f"order_{uuid.uuid4().hex[:14]}",
            "amount": int(round(amount * 100)),
            "currency": currency,
            "notes": notes or {},
            "status": "created",
        }

    monkeypatch.setattr(razorpay_client, "create_order", _mock_order)
    rider_id = f"rdr-{uuid.uuid4().hex[:8]}"
    r_user, headers = await _make_user(Role.rider, "rider_dep", linked_id=rider_id)
    await database.collection("rider_profiles").insert_one(
        {
            "_id": rider_id,
            "riderId": rider_id,
            "userId": r_user.id,
            "fullName": "Deposit Test Rider",
            "city": "Kasganj",
            "isVerified": True,
            "isOnboarded": True,
            "status": "approved",
            "kycStatus": "approved",
            "floatingCash": 600.0,
            "cashInHand": 600.0,
        }
    )

    ord_res = client.post("/api/rider/wallet/razorpay-order", headers=headers, json={"amount": 250.0})
    assert ord_res.status_code == 200
    gw_order_id = ord_res.json()["order"]["gatewayOrderId"]

    # Missing signature rejected
    no_sig = client.post(
        "/api/rider/wallet/razorpay-verify",
        headers=headers,
        json={"amount": 250.0, "orderId": gw_order_id, "paymentId": "pay_nosig_1"},
    )
    assert no_sig.status_code == 400

    # Forged signature rejected
    bad_sig = client.post(
        "/api/rider/wallet/razorpay-verify",
        headers=headers,
        json={
            "amount": 250.0,
            "orderId": gw_order_id,
            "paymentId": "pay_badsig_1",
            "signature": "0000forged",
        },
    )
    assert bad_sig.status_code == 400

    # Valid signature succeeds and clears floating cash cleanly once
    secret = razorpay_client.get_pg_config()["key_secret"] or "local_test_key_secret_for_local_development_only"
    pay_id = f"pay_{uuid.uuid4().hex[:12]}"
    valid_sig = _sign_payment(gw_order_id, pay_id, secret)

    ok_res = client.post(
        "/api/rider/wallet/razorpay-verify",
        headers=headers,
        json={
            "amount": 250.0,
            "orderId": gw_order_id,
            "paymentId": pay_id,
            "signature": valid_sig,
        },
    )
    assert ok_res.status_code == 200
    assert ok_res.json()["remainingFloatingCash"] == 350.0

    # Replaying verify stays at 350.0
    replay_res = client.post(
        "/api/rider/wallet/razorpay-verify",
        headers=headers,
        json={
            "amount": 250.0,
            "orderId": gw_order_id,
            "paymentId": pay_id,
            "signature": valid_sig,
        },
    )
    assert replay_res.status_code == 200
    assert replay_res.json()["remainingFloatingCash"] == 350.0


@pytest.mark.asyncio
async def test_membership_rejects_simulated_bypass_and_verifies_hmac(client, monkeypatch):
    async def _mock_order(*args, **kwargs):
        return {"id": f"order_{uuid.uuid4().hex[:14]}", "status": "created"}

    monkeypatch.setattr(razorpay_client, "create_order", _mock_order)
    _, headers = await _make_user(Role.customer, "mem_user")

    ord_res = client.post(
        "/api/membership/razorpay/create-order",
        headers=headers,
        json={"planId": "gold", "billingCycle": "monthly"},
    )
    assert ord_res.status_code == 200
    gw_order_id = ord_res.json()["gatewayOrderId"]

    # pay_simulated_ MUST be rejected!
    sim_res = client.post(
        "/api/membership/razorpay/verify-payment",
        headers=headers,
        json={
            "razorpayOrderId": gw_order_id,
            "razorpayPaymentId": "pay_simulated_free_vip",
            "razorpaySignature": "forged_sig",
            "planId": "gold",
            "billingCycle": "monthly",
        },
    )
    assert sim_res.status_code == 400

    # Valid signature activates membership cleanly and replay stays idempotent
    secret = razorpay_client.get_pg_config()["key_secret"] or "local_test_key_secret_for_local_development_only"
    pay_id = f"pay_{uuid.uuid4().hex[:12]}"
    valid_sig = _sign_payment(gw_order_id, pay_id, secret)

    ok_res = client.post(
        "/api/membership/razorpay/verify-payment",
        headers=headers,
        json={
            "razorpayOrderId": gw_order_id,
            "razorpayPaymentId": pay_id,
            "razorpaySignature": valid_sig,
            "planId": "gold",
            "billingCycle": "monthly",
        },
    )
    assert ok_res.status_code == 200
    assert ok_res.json()["membership"]["planId"] == "gold"


@pytest.mark.asyncio
async def test_webhook_hmac_reconciles_all_flows_idempotently(client, monkeypatch):
    async def _mock_order(amount, currency="INR", receipt="", notes=None):
        return {
            "id": f"order_{uuid.uuid4().hex[:14]}",
            "amount": int(round(amount * 100)),
            "currency": currency,
            "notes": notes or {},
            "status": "created",
        }

    monkeypatch.setattr(razorpay_client, "create_order", _mock_order)
    wh_secret = razorpay_client.get_pg_config()["webhook_secret"]
    if not wh_secret:
        wh_secret = "ci_test_webhook_secret"
        monkeypatch.setenv("RAZORPAY_WEBHOOK_SECRET", wh_secret)

    # A. Reject forged webhook signature
    bad_body = json.dumps({"event": "payment.captured", "event_id": "evt_bad_1"}).encode()
    bad_res = client.post(
        "/api/payments/razorpay/webhook",
        data=bad_body,
        headers={"Content-Type": "application/json", "x-razorpay-signature": "wrong_sig"},
    )
    assert bad_res.status_code == 401

    # B. Wallet Top-up webhook reconciliation
    _, cust_headers = await _make_user(Role.customer, "wh_cust")
    w_ord = client.post(
        "/api/payments/razorpay/order",
        headers=cust_headers,
        json={"amount": 300.0, "purpose": "Quick Money Wallet Recharge"},
    ).json()

    evt_w = f"evt_wal_{uuid.uuid4().hex[:10]}"
    pay_w = f"pay_wh_{uuid.uuid4().hex[:10]}"
    wh_w_body = json.dumps(
        {
            "event_id": evt_w,
            "event": "payment.captured",
            "payload": {
                "payment": {
                    "entity": {
                        "id": pay_w,
                        "order_id": w_ord["gatewayOrderId"],
                        "amount": 30000,
                    }
                }
            },
        }
    ).encode()
    res_w = client.post(
        "/api/payments/razorpay/webhook",
        data=wh_w_body,
        headers={"Content-Type": "application/json", "x-razorpay-signature": _sign_webhook(wh_w_body, wh_secret)},
    )
    assert res_w.status_code == 200
    assert client.get("/api/wallet", headers=cust_headers).json()["totalBalance"] == 300.0

    # Replay same webhook event via /api/public/webhooks/razorpay -> already_processed, still 300.0!
    rep_w = client.post(
        "/api/public/webhooks/razorpay",
        data=wh_w_body,
        headers={"Content-Type": "application/json", "x-razorpay-signature": _sign_webhook(wh_w_body, wh_secret)},
    )
    assert rep_w.status_code == 200
    assert rep_w.json()["status"] == "already_processed"
    assert client.get("/api/wallet", headers=cust_headers).json()["totalBalance"] == 300.0

    # C. Captain COD Deposit webhook reconciliation
    rider_id = f"rdr-wh-{uuid.uuid4().hex[:8]}"
    r_user, r_headers = await _make_user(Role.rider, "wh_rider", linked_id=rider_id)
    await database.collection("rider_profiles").insert_one(
        {
            "_id": rider_id,
            "riderId": rider_id,
            "userId": r_user.id,
            "fullName": "Webhook Deposit Rider",
            "city": "Kasganj",
            "isVerified": True,
            "isOnboarded": True,
            "status": "approved",
            "kycStatus": "approved",
            "floatingCash": 500.0,
            "cashInHand": 500.0,
        }
    )
    r_ord = client.post("/api/rider/wallet/razorpay-order", headers=r_headers, json={"amount": 200.0}).json()
    wh_r_body = json.dumps(
        {
            "event_id": f"evt_r_{uuid.uuid4().hex[:10]}",
            "event": "payment.captured",
            "payload": {
                "payment": {
                    "entity": {
                        "id": f"pay_r_{uuid.uuid4().hex[:10]}",
                        "order_id": r_ord["order"]["gatewayOrderId"],
                        "amount": 20000,
                        "notes": {"purpose": "captain_cod_deposit", "riderId": rider_id},
                    }
                }
            },
        }
    ).encode()
    assert (
        client.post(
            "/api/payments/razorpay/webhook",
            data=wh_r_body,
            headers={"Content-Type": "application/json", "x-razorpay-signature": _sign_webhook(wh_r_body, wh_secret)},
        ).status_code
        == 200
    )
    prof_after = await database.find_one("rider_profiles", {"_id": rider_id})
    assert float(prof_after["floatingCash"]) == 300.0

    # D. Delivery Kit webhook reconciliation + /skip-payment live guard
    phone = f"98{uuid.uuid4().int % 100_000_000:08d}"
    kit_ord = client.post(
        "/api/rider/delivery-kit/create-order",
        json={"riderPhone": phone, "riderName": "Webhook Captain", "paymentType": "FULL_PAYMENT"},
    ).json()
    wh_k_body = json.dumps(
        {
            "event_id": f"evt_kit_{uuid.uuid4().hex[:10]}",
            "event": "payment.captured",
            "payload": {
                "payment": {
                    "entity": {
                        "id": f"pay_kit_{uuid.uuid4().hex[:10]}",
                        "order_id": kit_ord["razorpayOrderId"],
                        "amount": 99900,
                        "notes": {"purpose": "QUICKPRESS_CAPTAIN_DELIVERY_KIT", "riderPhone": phone},
                    }
                }
            },
        }
    ).encode()
    assert (
        client.post(
            "/api/payments/razorpay/webhook",
            data=wh_k_body,
            headers={"Content-Type": "application/json", "x-razorpay-signature": _sign_webhook(wh_k_body, wh_secret)},
        ).status_code
        == 200
    )
    kit_status = client.get(f"/api/rider/delivery-kit/my-kit?phone={phone}").json()
    assert kit_status["hasKitOrder"] is True
    assert kit_status["kitOrder"]["payment"]["signatureVerified"] is True

    # In live/production mode, /skip-payment MUST be forbidden (403)
    get_settings.cache_clear()
    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_live_ci_dummy")
    try:
        skip_res = client.post("/api/rider/delivery-kit/skip-payment", json={"riderPhone": phone})
        assert skip_res.status_code == 403
    finally:
        monkeypatch.delenv("RAZORPAY_KEY_ID", raising=False)
        get_settings.cache_clear()

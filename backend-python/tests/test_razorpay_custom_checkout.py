"""Tests for Zomato-style Razorpay Custom Checkout endpoints:
1. Razorpay customer linkage & customerId propagation in /api/payments/razorpay/order
2. Tokenized saved card listing & deletion (/api/payments/razorpay/tokens)
3. Dynamic in-drawer UPI QR creation & caching (/api/payments/razorpay/{payment_id}/qr)
4. Live payment status polling & reconciliation (/api/payments/razorpay/{payment_id}/status)
5. Webhook reconciliation for checkout_qr events (/api/payments/razorpay/webhook)
"""

import hashlib
import hmac
import json
import uuid

import pytest
from fastapi.testclient import TestClient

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


async def _create_customer(prefix: str = "cust_rzp") -> tuple[User, dict]:
    uid = str(uuid.uuid4())
    user = User(
        id=f"{prefix}-{uid[:8]}",
        firebase_uid=f"fuid-{uid[:8]}",
        role=Role.customer,
        phone=f"+9198{uuid.uuid4().int % 100_000_000:08d}",
        email=f"{prefix}_{uid[:6]}@quickpress.online",
        display_name="Custom Checkout Customer",
        photo_url=None,
        status=UserStatus.active,
        is_verified=True,
        is_onboarded=True,
    )
    created = await user_repository.create(user)
    token, _ = create_access_token(created.id, created.role.value)
    return created, {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_order_returns_customer_id_and_lists_deletes_tokens(client, monkeypatch):
    cust_id = f"cust_{uuid.uuid4().hex[:14]}"
    tok_id = f"token_{uuid.uuid4().hex[:12]}"

    async def _fake_cust(**kwargs):
        return {"id": cust_id, "entity": "customer"}

    async def _fake_tokens(cid: str):
        assert cid == cust_id
        return [
            {
                "id": tok_id,
                "method": "card",
                "card": {
                    "last4": "4242",
                    "network": "Visa",
                    "type": "credit",
                    "issuer": "HDFC",
                    "expiry_month": 12,
                    "expiry_year": 2029,
                    "name": "AMAN SHARMA",
                },
            }
        ]

    deleted_calls: list[tuple[str, str]] = []

    async def _fake_delete_token(cid: str, tid: str):
        deleted_calls.append((cid, tid))
        return True

    async def _fake_order(*args, **kwargs):
        return {"id": f"order_{uuid.uuid4().hex[:14]}", "status": "created"}

    monkeypatch.setattr(razorpay_client, "create_or_fetch_customer", _fake_cust)
    monkeypatch.setattr(razorpay_client, "fetch_customer_tokens", _fake_tokens)
    monkeypatch.setattr(razorpay_client, "delete_customer_token", _fake_delete_token)
    monkeypatch.setattr(razorpay_client, "create_order", _fake_order)

    user, headers = await _create_customer("tokcust")

    order_res = client.post(
        "/api/payments/razorpay/order",
        headers=headers,
        json={"amount": 199.0, "purpose": "QuickPress Order"},
    )
    assert order_res.status_code == 200
    order_data = order_res.json()
    assert order_data["customerId"] == cust_id

    tokens_res = client.get("/api/payments/razorpay/tokens", headers=headers)
    assert tokens_res.status_code == 200
    tok_body = tokens_res.json()
    assert tok_body["ok"] is True
    assert tok_body["customerId"] == cust_id
    assert len(tok_body["items"]) == 1
    assert tok_body["items"][0]["tokenId"] == tok_id
    assert tok_body["items"][0]["last4"] == "4242"
    assert tok_body["items"][0]["network"] == "VISA"

    del_res = client.delete(f"/api/payments/razorpay/tokens/{tok_id}", headers=headers)
    assert del_res.status_code == 200
    assert del_res.json()["deleted"] is True
    assert deleted_calls == [(cust_id, tok_id)]


@pytest.mark.asyncio
async def test_checkout_dynamic_qr_create_and_webhook_reconcile(client, monkeypatch):
    async def _fake_cust(**kwargs):
        return {"id": f"cust_{uuid.uuid4().hex[:12]}"}

    async def _fake_order(*args, **kwargs):
        return {"id": f"order_{uuid.uuid4().hex[:14]}", "status": "created"}

    qr_id = f"qr_{uuid.uuid4().hex[:12]}"

    async def _fake_qr(**kwargs):
        return {
            "id": qr_id,
            "entity": "qr_code",
            "qr_string": "upi://pay?pa=quickpress@icici&pn=QuickPress&am=349.00",
            "image_url": "https://rzp.io/i/mockqr.png",
            "close_by": 9999999999,
        }

    monkeypatch.setattr(razorpay_client, "create_or_fetch_customer", _fake_cust)
    monkeypatch.setattr(razorpay_client, "create_order", _fake_order)
    monkeypatch.setattr(razorpay_client, "create_dynamic_qr_code", _fake_qr)

    user, headers = await _create_customer("qrcust")

    order_res = client.post(
        "/api/payments/razorpay/order",
        headers=headers,
        json={"amount": 349.0, "purpose": "Quick Money Wallet Recharge"},
    )
    assert order_res.status_code == 200
    payment_id = order_res.json()["paymentId"]

    qr_res = client.post(f"/api/payments/razorpay/{payment_id}/qr", headers=headers)
    assert qr_res.status_code == 200
    qr_data = qr_res.json()
    assert qr_data["ok"] is True
    assert qr_data["paymentId"] == payment_id
    assert qr_data["qrId"] == qr_id
    assert qr_data["qrString"].startswith("upi://pay")

    status_before = client.get(f"/api/payments/razorpay/{payment_id}/status", headers=headers)
    assert status_before.status_code == 200
    assert status_before.json()["verified"] is False

    # Reconcile via signed Razorpay qr_code.credited webhook
    secret = "test_webhook_secret_custom_qr"
    monkeypatch.setenv("RAZORPAY_WEBHOOK_SECRET", secret)
    gw_pid = f"pay_{uuid.uuid4().hex[:14]}"
    webhook_payload = {
        "event_id": f"evt_{uuid.uuid4().hex[:12]}",
        "event": "qr_code.credited",
        "payload": {
            "qr_code": {
                "entity": {
                    "id": qr_id,
                    "payments_amount_received": 34900,
                    "notes": {
                        "flow": "checkout_qr",
                        "paymentId": payment_id,
                    },
                }
            },
            "payment": {
                "entity": {
                    "id": gw_pid,
                    "amount": 34900,
                    "qr_code_id": qr_id,
                    "acquirer_data": {"rrn": "412345678901"},
                }
            },
        },
    }
    raw_body = json.dumps(webhook_payload).encode("utf-8")
    sig = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()

    wh_res = client.post(
        "/api/payments/razorpay/webhook",
        content=raw_body,
        headers={"Content-Type": "application/json", "x-razorpay-signature": sig},
    )
    assert wh_res.status_code == 200

    status_after = client.get(f"/api/payments/razorpay/{payment_id}/status", headers=headers)
    assert status_after.status_code == 200
    st = status_after.json()
    assert st["verified"] is True
    assert st["status"] == "paid"
    assert st["gatewayPaymentId"] == gw_pid


@pytest.mark.asyncio
async def test_payment_status_reconciles_live_qr_and_order_payments(client, monkeypatch):
    async def _fake_cust(**kwargs):
        return {"id": f"cust_{uuid.uuid4().hex[:12]}"}

    async def _fake_order(*args, **kwargs):
        return {"id": f"order_{uuid.uuid4().hex[:14]}", "status": "created"}

    gw_pid = f"pay_{uuid.uuid4().hex[:14]}"

    async def _fake_order_payments(order_id: str):
        return [{"id": gw_pid, "status": "captured", "amount": 25000}]

    monkeypatch.setattr(razorpay_client, "create_or_fetch_customer", _fake_cust)
    monkeypatch.setattr(razorpay_client, "create_order", _fake_order)
    monkeypatch.setattr(razorpay_client, "fetch_order_payments", _fake_order_payments)
    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_test_customsdk123")
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", "rzp_test_secret123")
    from app.config import get_settings
    get_settings.cache_clear()

    user, headers = await _create_customer("statuscust")
    try:
        order_res = client.post(
            "/api/payments/razorpay/order",
            headers=headers,
            json={"amount": 250.0, "purpose": "QuickPress Order"},
        )
        assert order_res.status_code == 200
        payment_id = order_res.json()["paymentId"]

        res = client.get(f"/api/payments/razorpay/{payment_id}/status", headers=headers)
        assert res.status_code == 200
        body = res.json()
        assert body["verified"] is True
        assert body["status"] == "paid"
        assert body["gatewayPaymentId"] == gw_pid

        # Clean up fake payment doc check
        doc = await database.collection("gateway_payments").find_one({"_id": payment_id})
        assert doc is not None
        assert doc.get("signatureVerified") is True
    finally:
        monkeypatch.undo()
        get_settings.cache_clear()


@pytest.mark.asyncio
async def test_dynamic_qr_clamps_expiry_and_uses_upi_intent_fallback(monkeypatch):
    import httpx
    import time
    from app.config import get_settings

    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_test_customsdk123")
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", "rzp_test_secret123")
    get_settings.cache_clear()

    seen_calls: list[tuple[str, dict]] = []

    class _FakeResp:
        def __init__(self, code: int, payload: dict):
            self.status_code = code
            self._payload = payload

        def json(self):
            return self._payload

    class _FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, **kwargs):
            if url.endswith("/payments/qr_codes"):
                seen_calls.append(("qr_codes", kwargs.get("json") or {}))
                return _FakeResp(400, {"error": {"description": "URL not found"}})
            if url.endswith("/payments/create/ajax"):
                seen_calls.append(("create_ajax", kwargs.get("data") or {}))
                return _FakeResp(
                    200,
                    {
                        "payment_id": "pay_mock_intent_qr_1",
                        "data": {
                            "intent_url": "upi://pay?am=199.00&cu=INR&pa=qp.rzp@rxairtel&tr=MOCKTR"
                        },
                    },
                )
            raise AssertionError(f"Unexpected URL: {url}")

        async def get(self, url, **kwargs):
            if url.endswith("/payments/pay_mock_intent_qr_1"):
                return _FakeResp(200, {"id": "pay_mock_intent_qr_1", "status": "captured", "amount": 19900})
            raise AssertionError(f"Unexpected GET URL: {url}")

    monkeypatch.setattr(httpx, "AsyncClient", _FakeAsyncClient)

    try:
        now = int(time.time())
        qr = await razorpay_client.create_dynamic_qr_code(
            amount=199.0,
            name="QuickPress Order",
            description="Test UPI QR",
            close_by_ts=now + 600,  # Under Razorpay 15m limit -> must be clamped >= now + 1200
            gateway_order_id="order_test_123",
            contact="9876543210",
        )
        assert qr["entity"] == "upi_intent_qr"
        assert qr["id"] == "pay_mock_intent_qr_1"
        assert qr["qr_string"].startswith("upi://pay?")
        assert qr["close_by"] >= now + 1190
        assert seen_calls[0][0] == "qr_codes"
        assert seen_calls[0][1]["close_by"] >= now + 1190
        assert seen_calls[1][0] == "create_ajax"
        assert seen_calls[1][1]["order_id"] == "order_test_123"

        poll = await razorpay_client.fetch_qr_payments("pay_mock_intent_qr_1", entity_type="upi_intent_qr")
        assert poll["paid"] is True
        assert poll["status"] == "closed"
    finally:
        monkeypatch.undo()
        get_settings.cache_clear()


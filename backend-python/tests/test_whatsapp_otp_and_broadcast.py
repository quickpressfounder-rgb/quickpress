"""Unit tests for Meta WhatsApp Business Cloud API OTP, Security & Admin Broadcast integration."""

from __future__ import annotations

import hashlib
import hmac
import json
from types import SimpleNamespace
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.api.whatsapp_api import _verify_meta_signature
from app.core.admin_security import verify_admin_2fa_challenge
from app.core.whatsapp_service import (
    WhatsAppService,
    _build_template_payload,
    _sanitize_wa_phone,
    get_recommended_meta_templates,
)
from app.db.omni_channel_repositories import OmniChannelRepository
from app.main import create_app


class _MemCollection:
    def __init__(self) -> None:
        self.docs: dict[str, dict] = {}

    async def insert_one(self, doc: dict) -> None:
        self.docs[str(doc["_id"])] = dict(doc)

    async def update_one(self, query: dict, update: dict, upsert: bool = False) -> None:
        key = str(query.get("_id"))
        payload = dict(update.get("$set") or {})
        if key in self.docs:
            self.docs[key].update(payload)
        elif upsert:
            self.docs[key] = {"_id": key, **payload}

    async def find_one(self, query: dict):
        key = str(query.get("_id"))
        doc = self.docs.get(key)
        return dict(doc) if doc else None

    async def delete_one(self, query: dict) -> None:
        key = str(query.get("_id"))
        self.docs.pop(key, None)


class _MemDb:
    def __init__(self) -> None:
        self.cols: dict[str, _MemCollection] = {}

    def collection(self, name: str) -> _MemCollection:
        return self.cols.setdefault(name, _MemCollection())


def test_build_auth_template_payload():
    payload = _build_template_payload(
        template_name="quickpress_login_otp",
        language_code="en_US",
        body_params=["482913"],
        otp_copy_code="482913",
    )
    assert payload["type"] == "template"
    tpl = payload["template"]
    assert tpl["name"] == "quickpress_login_otp"
    assert tpl["language"] == {"code": "en_US"}
    assert tpl["components"][0] == {
        "type": "body",
        "parameters": [{"type": "text", "text": "482913"}],
    }
    assert tpl["components"][1] == {
        "type": "button",
        "sub_type": "url",
        "index": "0",
        "parameters": [{"type": "text", "text": "482913"}],
    }


def test_recommended_meta_templates_complete():
    templates = get_recommended_meta_templates("en_US")
    names = {t["name"]: t["category"] for t in templates}
    assert names["quickpress_login_otp"] == "AUTHENTICATION"
    assert names["order_confirmed"] == "UTILITY"
    assert names["captain_assigned"] == "UTILITY"
    assert names["pickup_otp"] == "UTILITY"
    assert names["clothes_inspected"] == "UTILITY"
    assert names["out_for_delivery"] == "UTILITY"
    assert names["order_delivered"] == "UTILITY"
    assert names["quickpress_announcement"] == "UTILITY"
    assert names["quickpress_promo_offer"] == "MARKETING"


@pytest.mark.asyncio
async def test_whatsapp_login_otp_store_and_verify_flow(monkeypatch):
    mem_db = _MemDb()
    repo = OmniChannelRepository()
    monkeypatch.setattr("app.db.omni_channel_repositories.database", mem_db)
    monkeypatch.setattr("app.core.whatsapp_service.omni_channel_repo", repo)

    fake_settings = SimpleNamespace(
        whatsapp_configured=False,
        whatsapp_phone_number_id="",
        whatsapp_access_token="",
        whatsapp_business_account_id="",
        whatsapp_template_language="en_US",
        whatsapp_use_templates=True,
        whatsapp_otp_template_name="quickpress_login_otp",
        whatsapp_broadcast_template="quickpress_announcement",
        whatsapp_promo_template="quickpress_promo_offer",
        otp_ttl_seconds=300,
        app_env="development",
    )
    monkeypatch.setattr("app.core.whatsapp_service.get_settings", lambda: fake_settings)

    svc = WhatsAppService()
    ok, provider, err = await svc.send_login_otp_whatsapp("9876543210", role="customer")
    assert ok is True
    assert err is None
    assert provider == "whatsapp_simulation"

    otp_doc = await mem_db.collection("phone_otp_verifications").find_one({"_id": "otp:919876543210"})
    assert otp_doc is not None
    code = otp_doc["code"]
    assert len(code) == 6 and code.isdigit()

    # Wrong OTP fails and does not consume valid OTP yet
    ok_bad, _ = await svc.verify_login_otp_code("+919876543210", "000000")
    assert ok_bad is False

    # Correct OTP succeeds and invalidates record so reuse is blocked
    ok_good, _ = await svc.verify_login_otp_code("+919876543210", code)
    assert ok_good is True

    ok_reuse, _ = await svc.verify_login_otp_code("+919876543210", code)
    assert ok_reuse is False


@pytest.mark.asyncio
async def test_bulk_whatsapp_deduplicates_phones(monkeypatch):
    mem_db = _MemDb()
    repo = OmniChannelRepository()
    monkeypatch.setattr("app.db.omni_channel_repositories.database", mem_db)
    monkeypatch.setattr("app.core.whatsapp_service.omni_channel_repo", repo)

    fake_settings = SimpleNamespace(
        whatsapp_configured=False,
        whatsapp_phone_number_id="",
        whatsapp_access_token="",
        whatsapp_business_account_id="",
        whatsapp_template_language="en_US",
        whatsapp_use_templates=True,
        whatsapp_broadcast_template="quickpress_announcement",
        whatsapp_promo_template="quickpress_promo_offer",
        whatsapp_order_confirmed_template="order_confirmed",
        whatsapp_clothes_inspected_template="clothes_inspected",
        whatsapp_order_delivered_template="order_delivered",
        app_env="development",
    )
    monkeypatch.setattr("app.core.whatsapp_service.get_settings", lambda: fake_settings)

    svc = WhatsAppService()
    summary = await svc.send_bulk_whatsapp(
        recipients=[
            {"phone": "9876543210", "name": "User One"},
            {"phone": "+919876543210", "name": "User One Duplicate"},
            {"phone": "9123456789", "name": "User Two"},
            {"phone": "123", "name": "Invalid"},
        ],
        template_name="quickpress_announcement",
        title="Service Active",
        message_body="Express pickup is now live!",
    )
    assert summary["total"] == 2
    assert summary["sent"] == 2
    assert summary["failed"] == 0
    assert _sanitize_wa_phone("09876543210") == "919876543210"


def test_template_param_sanitizes_newlines_and_tabs():
    payload = _build_template_payload(
        "quickpress_announcement",
        "en_US",
        ["Line1\nLine2\t\tExtra   Spaces", "Body\r\nText"],
    )
    params = payload["template"]["components"][0]["parameters"]
    assert params[0]["text"] == "Line1 Line2 Extra Spaces"
    assert params[1]["text"] == "Body Text"


def test_meta_webhook_hmac_signature_verification(monkeypatch):
    secret = "meta_app_secret_test_123"
    body = json.dumps({"entry": [{"changes": [{"value": {"statuses": []}}]}]}).encode("utf-8")
    good_sig = "sha256=" + hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()

    assert _verify_meta_signature(body, good_sig, secret) is True
    assert _verify_meta_signature(body, "sha256=badhex", secret) is False
    assert _verify_meta_signature(body, None, secret) is False

    fake_settings = SimpleNamespace(
        whatsapp_app_secret=secret,
        whatsapp_webhook_verify_token="quickpress_meta_verify_2026",
        whatsapp_configured=True,
        app_env="production",
    )
    monkeypatch.setattr("app.api.whatsapp_api.get_settings", lambda: fake_settings)

    with TestClient(create_app()) as client:
        # Missing / invalid signature rejected with 401
        res_bad = client.post(
            "/api/whatsapp/webhook",
            content=body,
            headers={"Content-Type": "application/json", "X-Hub-Signature-256": "sha256=invalid"},
        )
        assert res_bad.status_code == 401

        # Valid HMAC signature accepted
        res_good = client.post(
            "/api/whatsapp/webhook",
            content=body,
            headers={"Content-Type": "application/json", "X-Hub-Signature-256": good_sig},
        )
        assert res_good.status_code == 200
        assert res_good.json() == {"status": "ok"}


@pytest.mark.asyncio
async def test_admin_2fa_rejects_706513_bypass_in_production(monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")

    async def fake_find_one(col, query):
        return {
            "_id": "chg_test_prod",
            "email": "admin@quickpress.online",
            "otp": "948271",
            "expiresAt": 9999999999.0,
        }

    async def fake_noop(*args, **kwargs):
        return None

    monkeypatch.setattr("app.core.admin_security.database.find_one", fake_find_one)
    monkeypatch.setattr("app.core.admin_security.check_email_otp_limits", fake_noop)
    monkeypatch.setattr("app.core.admin_security.record_failed_otp", fake_noop)

    with pytest.raises(HTTPException) as exc:
        await verify_admin_2fa_challenge("chg_test_prod", "706513")
    assert exc.value.status_code == 400



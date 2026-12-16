"""Unit tests for backend-backed support dial & WhatsApp public contact endpoints."""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

from app.api.public import redirect_public_support_dial
from app.main import create_app


def test_support_contact_default_and_admin_override() -> None:
    app = create_app()
    client = TestClient(app)

    res = client.get("/api/public/support-contact")
    assert res.status_code == 200
    payload = res.json()
    assert payload["dialUri"].startswith("tel:+")
    assert payload["whatsappBaseUri"].startswith("https://wa.me/")
    assert payload["available"] is True

    fake_col = SimpleNamespace(
        find_one=AsyncMock(
            side_effect=[
                {"_id": "global", "company": {"supportPhone": "+91 98111 22333"}},
                None,
            ]
        )
    )
    fake_db = SimpleNamespace(get_collection=lambda _name: fake_col)

    with patch("app.api.public.database", fake_db):
        res_override = client.get("/api/public/support-contact")
    assert res_override.status_code == 200
    assert res_override.json()["dialUri"] == "tel:+919811122333"


@pytest.mark.asyncio
async def test_support_contact_dial_redirect_routes() -> None:
    call_res = await redirect_public_support_dial(channel="call", text=None)
    assert call_res.status_code == 302
    assert call_res.headers["location"].startswith("tel:+")

    app = create_app()
    client = TestClient(app)
    wa_res = client.get(
        "/api/public/support-contact/dial?channel=whatsapp&text=Order+Help",
        follow_redirects=False,
    )
    assert wa_res.status_code == 302
    assert wa_res.headers["location"].startswith("https://wa.me/")
    assert "text=Order+Help" in wa_res.headers["location"] or "text=Order%20Help" in wa_res.headers["location"]

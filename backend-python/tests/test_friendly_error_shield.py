"""Verification tests ensuring raw server/vendor/Nginx errors never leak in production."""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from fastapi import HTTPException
from httpx import ASGITransport, AsyncClient
from pydantic import BaseModel

from app.main import create_app


@pytest.mark.asyncio
async def test_production_masks_internal_http_and_unhandled_exceptions():
    fake_settings = SimpleNamespace(
        app_env="production",
        api_prefix="/api",
        cors_origin_list=["https://withquickpress.com", "https://app.withquickpress.com"],
        sentry_dsn="",
    )
    with patch("app.main.get_settings", return_value=fake_settings):
        prod_app = create_app()

        class ProbePayload(BaseModel):
            count: int

        @prod_app.get("/_test_vendor_502")
        async def _vendor_502():
            raise HTTPException(
                status_code=502,
                detail="Google Reverse Geocoding failed [REQUEST_DENIED]: You must enable Billing on https://console.cloud.google.com",
            )

        @prod_app.get("/_test_crash_500")
        async def _crash_500():
            raise RuntimeError("psycopg2.OperationalError: password authentication failed for user quickpress_app")

        @prod_app.post("/_test_val_422")
        async def _val_422(payload: ProbePayload):
            return {"ok": True, "count": payload.count}

        transport = ASGITransport(app=prod_app, raise_app_exceptions=False)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            r502 = await client.get("/_test_vendor_502")
            assert r502.status_code == 502
            body502 = r502.json()
            assert "REQUEST_DENIED" not in body502["detail"]
            assert "Billing" not in body502["detail"]
            assert "console.cloud.google" not in body502["detail"]

            r500 = await client.get("/_test_crash_500")
            assert r500.status_code == 500
            body500 = r500.json()
            assert "psycopg2" not in body500["detail"]
            assert "quickpress_app" not in body500["detail"]

            r422 = await client.post("/_test_val_422", json={"count": "bad-value"})
            assert r422.status_code == 422
            detail422 = r422.json()["detail"]
            assert isinstance(detail422, list) and detail422
            assert "input" not in detail422[0]
            assert "url" not in detail422[0]


def test_nginx_and_static_friendly_error_pages_hide_internals():
    repo_root = Path(__file__).resolve().parents[2]
    nginx_conf = (repo_root / "scripts" / "quickpress_nginx.conf").read_text(encoding="utf-8")
    assert "server_tokens off;" in nginx_conf
    assert "/__qp_error/404.html" in nginx_conf
    assert "/__qp_error/50x.html" in nginx_conf
    assert "/__qp_error/429.html" in nginx_conf

    for name in ("404.html", "50x.html", "429.html"):
        html = (repo_root / "scripts" / "error-pages" / name).read_text(encoding="utf-8")
        lower = html.lower()
        assert "quickpress" in lower
        assert "nginx" not in lower
        assert "502 bad gateway" not in lower
        assert "traceback" not in lower


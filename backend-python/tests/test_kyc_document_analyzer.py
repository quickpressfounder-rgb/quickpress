"""Automated tests for KYC Document Identification & Quality Verification Engine."""

from __future__ import annotations

import base64
import io
import random
from unittest.mock import AsyncMock, patch

import pytest
from httpx import ASGITransport, AsyncClient
from PIL import Image, ImageDraw

from app.core.security import create_access_token
from app.db.client import database
from app.db.repositories import users
from app.main import app
from app.models.user import Role
from app.services.kyc_document_analyzer import analyze_kyc_document, is_valid_verhoeff


def _make_sharp_card_data_url(width: int = 800, height: int = 500) -> str:
    """Create a synthetic textured card-sized image that passes sharpness & brightness gates."""
    rng = random.Random(42)
    img = Image.new("RGB", (width, height), color=(235, 238, 242))
    draw = ImageDraw.Draw(img)
    for y in range(20, height - 20, 22):
        for x in range(20, width - 20, 28):
            shade = rng.randint(15, 95)
            draw.rectangle([x, y, x + 16, y + 10], fill=(shade, shade + 10, shade + 20))
    draw.rectangle([10, 10, width - 10, height - 10], outline=(10, 120, 60), width=4)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=92)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/jpeg;base64,{b64}"


def _make_blurry_blank_data_url() -> str:
    img = Image.new("RGB", (640, 400), color=(180, 180, 180))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=85)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/jpeg;base64,{b64}"


def test_verhoeff_aadhaar_validation():
    # Generate a mathematically valid 12-digit Verhoeff number starting with 2..9
    from app.services.kyc_document_analyzer import _VERHOEFF_D, _VERHOEFF_P

    prefix = "49123456789"
    c = 0
    for idx, ch in enumerate(reversed(prefix), start=1):
        c = _VERHOEFF_D[c][_VERHOEFF_P[idx % 8][int(ch)]]
    # Find valid check digit
    inv = next(d for d in range(10) if _VERHOEFF_D[c][_VERHOEFF_P[0][d]] == 0)
    valid_aadhaar = f"{prefix}{inv}"
    assert is_valid_verhoeff(valid_aadhaar) is True
    assert is_valid_verhoeff(f"{prefix}{(inv + 1) % 10}") is False
    assert is_valid_verhoeff("111111111111") is False


@pytest.mark.asyncio
async def test_analyze_rejects_blurry_blank_photo():
    res = await analyze_kyc_document(
        image=_make_blurry_blank_data_url(),
        expected_doc_type="aadhaar_front",
    )
    assert res["verified"] is False
    assert res["quality"]["isBlurry"] is True
    assert "blurry" in res["message"].lower()


@pytest.mark.asyncio
async def test_analyze_detects_aadhaar_front_vs_back_swap():
    sharp_card = _make_sharp_card_data_url()
    ocr_back_text = (
        "Unique Identification Authority of India\n"
        "Address: S/O Ramesh Kumar, 12 Gandhi Market, Kasganj, Uttar Pradesh - 207123\n"
        "help@uidai.gov.in 1947\n"
        "4912 3456 7895\n"
    )
    with patch("app.services.kyc_document_analyzer._run_tesseract_ocr", return_value=ocr_back_text):
        swapped = await analyze_kyc_document(
            image=sharp_card,
            expected_doc_type="aadhaar_front",
            client_qr_detected=True,
        )
    assert swapped["verified"] is False
    assert swapped["detectedDocType"] == "aadhaar_back"
    assert "back side" in swapped["message"].lower()


@pytest.mark.asyncio
async def test_analyze_verifies_matching_aadhaar_front_and_rejects_mismatch_digits():
    sharp_card = _make_sharp_card_data_url()
    # Compute valid Verhoeff number ending with check digit
    from app.services.kyc_document_analyzer import _VERHOEFF_D, _VERHOEFF_P

    prefix = "49123456789"
    c = 0
    for idx, ch in enumerate(reversed(prefix), start=1):
        c = _VERHOEFF_D[c][_VERHOEFF_P[idx % 8][int(ch)]]
    check = next(d for d in range(10) if _VERHOEFF_D[c][_VERHOEFF_P[0][d]] == 0)
    aadhaar_ok = f"{prefix}{check}"

    ocr_front_text = (
        "GOVERNMENT OF INDIA\n"
        "Ramesh Kumar\n"
        "DOB: 12/05/1990\n"
        "MALE\n"
        f"{aadhaar_ok[:4]} {aadhaar_ok[4:8]} {aadhaar_ok[8:]}\n"
    )
    with patch("app.services.kyc_document_analyzer._run_tesseract_ocr", return_value=ocr_front_text):
        ok_res = await analyze_kyc_document(
            image=sharp_card,
            expected_doc_type="aadhaar_front",
            expected_number=aadhaar_ok,
        )
        assert ok_res["verified"] is True
        assert ok_res["detectedDocType"] == "aadhaar_front"
        assert ok_res["extracted"]["aadhaarNumber"] == aadhaar_ok

        mismatch_res = await analyze_kyc_document(
            image=sharp_card,
            expected_doc_type="aadhaar_front",
            expected_number="998877665544",
        )
        assert mismatch_res["verified"] is False
        assert "does not match entered aadhaar" in mismatch_res["message"].lower()


@pytest.mark.asyncio
async def test_endpoint_document_analyze_gemini_and_auth():
    partner_user = await users.upsert_from_firebase(
        firebase_uid="test_kyc_doc_partner_uid",
        role=Role.partner,
        phone="+919876543219",
        email="kyc.tester@quickpress.test",
        display_name="KYC Tester",
        photo_url=None,
    )
    token, _ = create_access_token(partner_user.id, partner_user.role.value)
    headers = {"Authorization": f"Bearer {token}"}
    transport = ASGITransport(app=app)

    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            unauth = await client.post(
                "/api/partner/verify/document-analyze",
                json={"image": _make_sharp_card_data_url(), "expectedDocType": "pan_card"},
            )
            assert unauth.status_code in (401, 403)

            with (
                patch.dict("os.environ", {"GEMINI_API_KEY": "fake-key"}),
                patch(
                    "app.services.kyc_document_analyzer._analyze_with_gemini",
                    new_callable=AsyncMock,
                    return_value={
                        "detectedDocType": "pan_card",
                        "confidence": 0.98,
                        "isBlurry": False,
                        "hasGlare": False,
                        "allCornersReadable": True,
                        "panNumber": "ABCDE1234F",
                        "ownerName": "RAMESH KUMAR",
                        "engine": "gemini_vision",
                    },
                ),
            ):
                resp = await client.post(
                    "/api/partner/verify/document-analyze",
                    headers=headers,
                    json={
                        "image": _make_sharp_card_data_url(),
                        "expectedDocType": "pan_card",
                        "expectedNumber": "ABCDE1234F",
                    },
                )
                assert resp.status_code == 200
                data = resp.json()
                assert data["verified"] is True
                assert data["detectedDocType"] == "pan_card"
                assert data["extracted"]["panNumber"] == "ABCDE1234F"
                assert data["engine"] == "gemini_vision"
    finally:
        await database.collection("users").delete_many({"_id": partner_user.id})

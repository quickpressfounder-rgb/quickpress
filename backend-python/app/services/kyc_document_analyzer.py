"""KYC Document Identification, Quality & Field Extraction Engine.

Supports:
- Document types: ``aadhaar_front``, ``aadhaar_back``, ``pan_card``, ``cheque``
- Primary engine (when configured): Gemini Flash Vision / OpenAI Vision JSON extraction
- Self-hosted fallback (always available): Pillow image quality metrics (resolution,
  Laplacian sharpness, brightness/glare), optional client-side UIDAI QR hint,
  Tesseract OCR (English + Hindi), Verhoeff Aadhaar checksum, and Indian KYC regexes.
"""

from __future__ import annotations

import base64
import io
import json
import logging
import os
import re
from typing import Any, Dict, List, Optional, Tuple

import httpx
from PIL import Image, ImageFilter, ImageStat

from app.config import get_settings

logger = logging.getLogger("quickpress.kyc_analyzer")

SUPPORTED_DOC_TYPES = ("aadhaar_front", "aadhaar_back", "pan_card", "cheque")

# Official UIDAI Verhoeff dihedral group D5 tables
_VERHOEFF_D = (
    (0, 1, 2, 3, 4, 5, 6, 7, 8, 9),
    (1, 2, 3, 4, 0, 6, 7, 8, 9, 5),
    (2, 3, 4, 0, 1, 7, 8, 9, 5, 6),
    (3, 4, 0, 1, 2, 8, 9, 5, 6, 7),
    (4, 0, 1, 2, 3, 9, 5, 6, 7, 8),
    (5, 9, 8, 7, 6, 0, 4, 3, 2, 1),
    (6, 5, 9, 8, 7, 1, 0, 4, 3, 2),
    (7, 6, 5, 9, 8, 2, 1, 0, 4, 3),
    (8, 7, 6, 5, 9, 3, 2, 1, 0, 4),
    (9, 8, 7, 6, 5, 4, 3, 2, 1, 0),
)
_VERHOEFF_P = (
    (0, 1, 2, 3, 4, 5, 6, 7, 8, 9),
    (1, 5, 7, 6, 2, 8, 3, 0, 9, 4),
    (5, 8, 0, 3, 7, 9, 6, 1, 4, 2),
    (8, 9, 1, 6, 0, 4, 3, 5, 2, 7),
    (9, 4, 5, 3, 1, 2, 6, 8, 7, 0),
    (4, 2, 8, 6, 5, 7, 3, 9, 0, 1),
    (2, 7, 9, 3, 8, 0, 6, 4, 1, 5),
    (7, 0, 4, 6, 9, 1, 3, 2, 5, 8),
)


def is_valid_verhoeff(digits: str) -> bool:
    """Validate a 12-digit Aadhaar number using the official UIDAI Verhoeff checksum."""
    clean = re.sub(r"\D", "", digits or "")
    if len(clean) != 12 or clean[0] in ("0", "1") or len(set(clean)) == 1:
        return False
    c = 0
    for idx, ch in enumerate(reversed(clean)):
        c = _VERHOEFF_D[c][_VERHOEFF_P[idx % 8][int(ch)]]
    return c == 0


async def _load_image_bytes(image_data_or_url: str) -> Tuple[bytes, str]:
    raw = (image_data_or_url or "").strip()
    if raw.startswith("data:image/"):
        header, _, b64_part = raw.partition(",")
        mime = header.split(";")[0].replace("data:", "") or "image/jpeg"
        return base64.b64decode(b64_part), mime
    if raw.startswith("http://") or raw.startswith("https://"):
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(raw)
            resp.raise_for_status()
            mime = resp.headers.get("content-type", "image/jpeg").split(";")[0]
            return resp.content, mime
    return base64.b64decode(raw), "image/jpeg"


def assess_image_quality(img_bytes: bytes) -> Dict[str, Any]:
    """Compute resolution, sharpness variance, and brightness metrics via Pillow."""
    with Image.open(io.BytesIO(img_bytes)) as img:
        rgb = img.convert("RGB")
        width, height = rgb.size
        # Downscale cleanly for fast consistent edge-variance measurement
        sample = rgb.copy()
        sample.thumbnail((960, 960))
        gray = sample.convert("L")
        stat_gray = ImageStat.Stat(gray)
        brightness = float(stat_gray.mean[0]) if stat_gray.mean else 128.0
        contrast_std = float(stat_gray.stddev[0]) if stat_gray.stddev else 0.0

        # Discrete Laplacian kernel via Pillow for edge sharpness
        lap = gray.filter(
            ImageFilter.Kernel(
                (3, 3),
                [0, 1, 0, 1, -4, 1, 0, 1, 0],
                scale=1,
                offset=128,
            )
        )
        lap_std = float(ImageStat.Stat(lap).stddev[0])
        blur_score = round(lap_std * lap_std, 2)

        is_too_small = width < 300 or height < 180
        is_blurry = blur_score < 28.0 or contrast_std < 12.0
        is_too_dark = brightness < 36.0
        has_glare = brightness > 236.0

        return {
            "width": width,
            "height": height,
            "blurScore": blur_score,
            "contrastStd": round(contrast_std, 2),
            "brightness": round(brightness, 2),
            "isTooSmall": is_too_small,
            "isBlurry": is_blurry,
            "isTooDark": is_too_dark,
            "hasGlare": has_glare,
        }


def _extract_fields_from_ocr_text(
    text: str,
    *,
    client_qr_detected: bool = False,
    client_qr_text: str = "",
) -> Dict[str, Any]:
    """Classify document type & extract Indian KYC numbers from OCR text."""
    combined = f"{text or ''}\n{client_qr_text or ''}"
    upper = combined.upper()
    compact_text = re.sub(r"\s+", " ", upper).strip()

    # 1. Extract Aadhaar 12-digit or masked last-4
    aadhaar_number = ""
    aadhaar_last4 = ""
    for match in re.finditer(r"(?<!\d)([2-9]\d{3})[\s\-]?(\d{4})[\s\-]?(\d{4})(?!\d)", combined):
        cand = f"{match.group(1)}{match.group(2)}{match.group(3)}"
        if is_valid_verhoeff(cand):
            aadhaar_number = cand
            aadhaar_last4 = cand[-4:]
            break
        if not aadhaar_last4:
            aadhaar_last4 = cand[-4:]

    if not aadhaar_last4:
        masked_match = re.search(
            r"(?:X{4}|x{4}|\*{4}|[•●]{4})[\s\-]?(?:X{4}|x{4}|\*{4}|[•●]{4})[\s\-]?(\d{4})",
            combined,
        )
        if masked_match:
            aadhaar_last4 = masked_match.group(1)

    # 2. Extract PAN
    pan_match = re.search(r"\b([A-Z]{5}[0-9]{4}[A-Z])\b", compact_text)
    pan_number = pan_match.group(1) if pan_match else ""

    # 3. Extract IFSC & Pincode
    ifsc_match = re.search(r"\b([A-Z]{4}0[A-Z0-9]{6})\b", compact_text)
    ifsc_code = ifsc_match.group(1) if ifsc_match else ""
    pin_match = re.search(r"\b([1-9][0-9]{5})\b", compact_text)
    pincode = pin_match.group(1) if pin_match else ""

    # 4. Score document class signals
    front_signals = 0
    back_signals = 0
    pan_signals = 0
    cheque_signals = 0

    for kw in (
        "GOVERNMENT OF INDIA",
        "GOVT OF INDIA",
        "UNIQUE IDENTIFICATION",
        "AADHAAR",
        "MERA AADHAAR",
        "MERI PEHCHAN",
        "DOB",
        "YEAR OF BIRTH",
        "MALE",
        "FEMALE",
        "YOB",
        "भारत सरकार",
        "आधार",
        "जन्म",
        "पुरुष",
        "महिला",
    ):
        if kw in compact_text:
            front_signals += 1

    if aadhaar_number or aadhaar_last4:
        front_signals += 2

    for kw in (
        "ADDRESS",
        "UNIQUE IDENTIFICATION AUTHORITY",
        "HELP@UIDAI",
        "UIDAI.GOV.IN",
        "1947",
        "C/O",
        "S/O",
        "D/O",
        "W/O",
        "पता",
        "आत्मज",
        "पत्नी",
    ):
        if kw in compact_text:
            back_signals += 1

    if pincode and ("ADDRESS" in compact_text or "C/O" in compact_text or "S/O" in compact_text or "पता" in compact_text):
        back_signals += 2

    has_uidai_qr = bool(
        client_qr_detected
        or ("PRINTLETTERBARCODEDATA" in upper)
        or (len(re.sub(r"\D", "", client_qr_text or "")) >= 200)
    )
    if has_uidai_qr:
        # QR appears most strongly on Aadhaar Back (or e-Aadhaar card)
        back_signals += 2 if back_signals >= 1 or front_signals <= 1 else 1

    for kw in (
        "INCOME TAX DEPARTMENT",
        "PERMANENT ACCOUNT NUMBER",
        "GOVT. OF INDIA",
        "GOVT OF INDIA",
        "आयकर विभाग",
    ):
        if kw in compact_text:
            pan_signals += 1
    if pan_number:
        pan_signals += 3

    for kw in ("IFSC", "RUPEES", "BEARER", "PAY ", "A/C NO", "ACCOUNT", "CHEQUE", "VALID FOR", "CBS"):
        if kw in compact_text:
            cheque_signals += 1
    if ifsc_code:
        cheque_signals += 3

    scores = {
        "aadhaar_front": front_signals,
        "aadhaar_back": back_signals,
        "pan_card": pan_signals,
        "cheque": cheque_signals,
    }
    best_type = max(scores, key=lambda k: scores[k])
    best_score = scores[best_type]

    # Disambiguate Aadhaar Front vs Aadhaar Back when both have shared UIDAI header keywords
    if best_type in ("aadhaar_front", "aadhaar_back"):
        has_dob_gender = any(k in compact_text for k in ("DOB", "YEAR OF BIRTH", "YOB", "MALE", "FEMALE", "जन्म", "पुरुष", "महिला"))
        has_addr = any(k in compact_text for k in ("ADDRESS", "C/O", "S/O", "D/O", "W/O", "पता"))
        if has_addr and not has_dob_gender:
            best_type = "aadhaar_back"
        elif has_dob_gender and not has_addr:
            best_type = "aadhaar_front"

    if best_score < 2:
        detected = "invalid_other"
        confidence = 0.25
    else:
        detected = best_type
        confidence = min(0.96, 0.45 + (best_score * 0.1))

    return {
        "detectedDocType": detected,
        "confidence": round(confidence, 2),
        "aadhaarNumber": aadhaar_number,
        "aadhaarLast4": aadhaar_last4,
        "panNumber": pan_number,
        "ifscCode": ifsc_code,
        "pincode": pincode,
        "hasQrCode": has_uidai_qr,
        "rawSignals": scores,
    }


def _run_tesseract_ocr(img_bytes: bytes) -> str:
    """Run local Tesseract OCR cleanly across English + Hindi when installed."""
    try:
        import pytesseract  # type: ignore
    except ImportError:
        return ""

    try:
        with Image.open(io.BytesIO(img_bytes)) as img:
            rgb = img.convert("RGB")
            # Upscale small captures slightly for cleaner OCR digit extraction
            w, h = rgb.size
            if max(w, h) < 1200:
                scale = 1200.0 / float(max(w, h))
                rgb = rgb.resize((int(w * scale), int(h * scale)))
            gray = rgb.convert("L")
            try:
                return pytesseract.image_to_string(gray, lang="eng+hin", config="--psm 6") or ""
            except Exception:
                return pytesseract.image_to_string(gray, lang="eng", config="--psm 6") or ""
    except Exception as exc:
        logger.warning("Tesseract OCR failed: %s", exc)
        return ""


async def _analyze_with_gemini(
    img_bytes: bytes,
    mime_type: str,
    expected_doc_type: str,
    api_key: str,
) -> Optional[Dict[str, Any]]:
    """Call Gemini Flash multimodal API for structured Indian KYC classification."""
    b64 = base64.b64encode(img_bytes).decode("ascii")
    prompt = (
        "You are an Indian KYC document verification AI for QuickPress.\n"
        f"The user is attempting to upload/scan: '{expected_doc_type}'.\n"
        "Inspect the photo carefully and return strict JSON ONLY with these keys:\n"
        "{\n"
        '  "detectedDocType": "aadhaar_front" | "aadhaar_back" | "pan_card" | "cheque" | "selfie_or_person" | "invalid_other",\n'
        '  "confidence": 0.0 to 1.0,\n'
        '  "isBlurry": boolean,\n'
        '  "hasGlare": boolean,\n'
        '  "allCornersReadable": boolean,\n'
        '  "aadhaarNumber": "12 digits if fully visible else empty string",\n'
        '  "aadhaarLast4": "last 4 digits if visible even if masked else empty string",\n'
        '  "panNumber": "10-char PAN if visible else empty string",\n'
        '  "ifscCode": "11-char IFSC if visible else empty string",\n'
        '  "ownerName": "cardholder name if visible else empty string",\n'
        '  "hasQrCode": boolean,\n'
        '  "reason": "short user-facing explanation if invalid/wrong side/blurry else empty string"\n'
        "}\n"
        "Rules: aadhaar_front must show person photo + name/DOB/gender + Aadhaar number; "
        "aadhaar_back shows QR code and/or residential address + UIDAI helpline."
    )
    url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={api_key}"
    payload = {
        "contents": [
            {
                "parts": [
                    {"text": prompt},
                    {"inline_data": {"mime_type": mime_type or "image/jpeg", "data": b64}},
                ]
            }
        ],
        "generationConfig": {
            "temperature": 0.1,
            "response_mime_type": "application/json",
        },
    }
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(url, json=payload)
            if resp.status_code != 200:
                logger.warning("Gemini Vision returned HTTP %s", resp.status_code)
                return None
            data = resp.json()
            text = (
                data.get("candidates", [{}])[0]
                .get("content", {})
                .get("parts", [{}])[0]
                .get("text", "")
            )
            parsed = json.loads(text)
            if isinstance(parsed, dict) and parsed.get("detectedDocType"):
                parsed["engine"] = "gemini_vision"
                return parsed
    except Exception as exc:
        logger.warning("Gemini Vision KYC error: %s", exc)
    return None


async def _analyze_with_openai(
    img_bytes: bytes,
    mime_type: str,
    expected_doc_type: str,
    api_key: str,
) -> Optional[Dict[str, Any]]:
    """Call OpenAI gpt-4o-mini Vision API for structured Indian KYC classification."""
    b64 = base64.b64encode(img_bytes).decode("ascii")
    data_uri = f"data:{mime_type or 'image/jpeg'};base64,{b64}"
    prompt = (
        f"Classify this Indian KYC document image (user claims it is '{expected_doc_type}'). "
        "Respond with strict JSON only containing keys: detectedDocType "
        "(aadhaar_front | aadhaar_back | pan_card | cheque | selfie_or_person | invalid_other), "
        "confidence (0..1), isBlurry (bool), hasGlare (bool), allCornersReadable (bool), "
        "aadhaarNumber, aadhaarLast4, panNumber, ifscCode, ownerName, hasQrCode (bool), reason."
    )
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                "https://api.openai.com/v1/chat/completions",
                headers={"Authorization": f"Bearer {api_key}"},
                json={
                    "model": "gpt-4o-mini",
                    "response_format": {"type": "json_object"},
                    "messages": [
                        {
                            "role": "user",
                            "content": [
                                {"type": "text", "text": prompt},
                                {"type": "image_url", "image_url": {"url": data_uri, "detail": "high"}},
                            ],
                        }
                    ],
                    "max_tokens": 350,
                    "temperature": 0.1,
                },
            )
            if resp.status_code != 200:
                logger.warning("OpenAI Vision returned HTTP %s", resp.status_code)
                return None
            content = resp.json()["choices"][0]["message"]["content"]
            parsed = json.loads(content)
            if isinstance(parsed, dict) and parsed.get("detectedDocType"):
                parsed["engine"] = "openai_vision"
                return parsed
    except Exception as exc:
        logger.warning("OpenAI Vision KYC error: %s", exc)
    return None


def _friendly_doc_label(doc_type: str) -> str:
    return {
        "aadhaar_front": "Aadhaar Card (Front)",
        "aadhaar_back": "Aadhaar Card (Back)",
        "pan_card": "PAN Card",
        "cheque": "Cancelled Cheque / Passbook",
        "selfie_or_person": "Selfie / Person Photo",
        "invalid_other": "Unrecognized Image",
    }.get(doc_type, doc_type)


def _evaluate_match(
    *,
    expected_doc_type: str,
    expected_number: str,
    ai_result: Dict[str, Any],
    quality: Dict[str, Any],
) -> Tuple[bool, str]:
    """Validate classification, image clarity, and optional entered number consistency."""
    detected = str(ai_result.get("detectedDocType") or "invalid_other")

    if quality.get("isTooSmall"):
        return False, "Image resolution is too low. Please hold camera closer so text is sharp."
    if quality.get("isTooDark"):
        return False, "Photo is too dark. Please turn on flash or move to better lighting."
    if quality.get("isBlurry") or ai_result.get("isBlurry"):
        return False, "Photo appears blurry. Hold your phone steady and scan again."
    if quality.get("hasGlare") or ai_result.get("hasGlare"):
        return False, "Strong flash glare detected. Tilt the card slightly to remove reflections."

    if detected == "selfie_or_person":
        return False, f"This looks like a face photo, not {_friendly_doc_label(expected_doc_type)}. Please scan the physical document."

    if detected != expected_doc_type:
        if expected_doc_type == "aadhaar_front" and detected == "aadhaar_back":
            return False, "You scanned the Back side of Aadhaar. Please flip and scan the Front side (with your photo & 12-digit number)."
        if expected_doc_type == "aadhaar_back" and detected == "aadhaar_front":
            return False, "You scanned the Front side of Aadhaar. Please flip and scan the Back side (with QR code & address)."
        if detected == "invalid_other":
            reason = str(ai_result.get("reason") or "").strip()
            return False, reason or f"Could not identify a valid {_friendly_doc_label(expected_doc_type)}. Keep all 4 corners inside the frame."
        return False, f"Detected {_friendly_doc_label(detected)} instead of {_friendly_doc_label(expected_doc_type)}."

    # Cross-check entered Aadhaar / PAN numbers if already typed by user
    clean_expected = re.sub(r"\s+", "", expected_number or "").upper()
    if expected_doc_type in ("aadhaar_front", "aadhaar_back") and len(re.sub(r"\D", "", clean_expected)) == 12:
        exp_digits = re.sub(r"\D", "", clean_expected)
        det_full = re.sub(r"\D", "", str(ai_result.get("aadhaarNumber") or ""))
        det_last4 = re.sub(r"\D", "", str(ai_result.get("aadhaarLast4") or ""))
        if len(det_full) == 12 and det_full != exp_digits:
            return False, f"Scanned Aadhaar number ends with {det_full[-4:]}, which does not match entered Aadhaar ({exp_digits[-4:]})."
        if len(det_last4) == 4 and det_last4 != exp_digits[-4:]:
            return False, f"Scanned Aadhaar ends with {det_last4}, which does not match entered Aadhaar ({exp_digits[-4:]})."

    if expected_doc_type == "pan_card" and len(clean_expected) == 10:
        det_pan = re.sub(r"\s+", "", str(ai_result.get("panNumber") or "")).upper()
        if len(det_pan) == 10 and det_pan != clean_expected:
            return False, f"Scanned PAN ({det_pan}) does not match entered PAN ({clean_expected})."

    return True, f"{_friendly_doc_label(expected_doc_type)} identified & verified ✓"


async def analyze_kyc_document(
    *,
    image: str,
    expected_doc_type: str,
    expected_number: str = "",
    client_qr_detected: bool = False,
    client_qr_text: str = "",
) -> Dict[str, Any]:
    """Identify document type, verify clarity, and extract Indian KYC fields."""
    if expected_doc_type not in SUPPORTED_DOC_TYPES:
        raise ValueError(f"Unsupported document type: {expected_doc_type}")

    img_bytes, mime_type = await _load_image_bytes(image)
    quality = assess_image_quality(img_bytes)

    settings = get_settings()
    gemini_key = (settings.gemini_api_key or os.getenv("GEMINI_API_KEY") or "").strip()
    openai_key = (settings.openai_api_key or os.getenv("OPENAI_API_KEY") or "").strip()
    provider = (settings.kyc_vision_provider or "auto").strip().lower()

    ai_result: Optional[Dict[str, Any]] = None
    if provider in ("auto", "gemini") and gemini_key:
        ai_result = await _analyze_with_gemini(img_bytes, mime_type, expected_doc_type, gemini_key)
    if ai_result is None and provider in ("auto", "openai") and openai_key:
        ai_result = await _analyze_with_openai(img_bytes, mime_type, expected_doc_type, openai_key)

    if ai_result is None:
        ocr_text = _run_tesseract_ocr(img_bytes)
        ai_result = _extract_fields_from_ocr_text(
            ocr_text,
            client_qr_detected=client_qr_detected,
            client_qr_text=client_qr_text,
        )
        ai_result["engine"] = "tesseract_ocr" if ocr_text.strip() else "local_heuristics"

    # Preserve client-side QR detection signal even if vision model didn't mention it
    has_qr = bool(ai_result.get("hasQrCode") or client_qr_detected)
    verified, message = _evaluate_match(
        expected_doc_type=expected_doc_type,
        expected_number=expected_number,
        ai_result=ai_result,
        quality=quality,
    )

    det_aadhaar = re.sub(r"\D", "", str(ai_result.get("aadhaarNumber") or ""))
    det_last4 = re.sub(r"\D", "", str(ai_result.get("aadhaarLast4") or ""))
    if not det_last4 and len(det_aadhaar) >= 4:
        det_last4 = det_aadhaar[-4:]

    return {
        "ok": True,
        "verified": verified,
        "matchesExpected": ai_result.get("detectedDocType") == expected_doc_type,
        "expectedDocType": expected_doc_type,
        "detectedDocType": str(ai_result.get("detectedDocType") or "invalid_other"),
        "confidence": float(ai_result.get("confidence") or 0.0),
        "engine": str(ai_result.get("engine") or "tesseract_ocr"),
        "quality": {
            "width": quality["width"],
            "height": quality["height"],
            "blurScore": quality["blurScore"],
            "brightness": quality["brightness"],
            "isBlurry": bool(quality["isBlurry"] or ai_result.get("isBlurry")),
            "hasGlare": bool(quality["hasGlare"] or ai_result.get("hasGlare")),
            "isTooDark": bool(quality["isTooDark"]),
        },
        "extracted": {
            "aadhaarNumber": det_aadhaar if is_valid_verhoeff(det_aadhaar) else "",
            "aadhaarLast4": det_last4,
            "panNumber": re.sub(r"\s+", "", str(ai_result.get("panNumber") or "")).upper(),
            "ifscCode": re.sub(r"\s+", "", str(ai_result.get("ifscCode") or "")).upper(),
            "ownerName": str(ai_result.get("ownerName") or "").strip(),
            "hasQrCode": has_qr,
        },
        "message": message,
    }


"""Validation tests for public fraud report evidence upload size limits."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import create_app


def test_fraud_report_rejects_oversized_evidence() -> None:
    app = create_app()
    client = TestClient(app)

    oversized_payload = {
        "reporterName": "Ankit Verma",
        "reporterPhone": "9876543210",
        "scamCategory": "payment_scam",
        "suspectInfo": "fraud@upi",
        "description": "Suspect sent a fake refund QR link on WhatsApp.",
        "evidenceUrl": "data:image/png;base64," + ("A" * 3_100_000),
    }
    res = client.post("/api/public/fraud-reports", json=oversized_payload)
    assert res.status_code in (413, 422)

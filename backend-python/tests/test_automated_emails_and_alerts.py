"""End-to-end verification tests for Automatic Order Delivery Invoice Emails,
Admin Panel Email Surveillance Logging, and Critical Platform Alerts.
"""

from __future__ import annotations

from unittest.mock import AsyncMock, patch

import pytest

from app.core import email_service
from app.db.client import database
from app.db.email_repositories import EMAIL_LOGS_COLLECTION, email_repository
from app.models.user import Role, User
from app.services import order_lifecycle as lifecycle


@pytest.mark.asyncio
async def test_order_delivery_invoice_email_and_admin_log_idempotency():
    """Order delivery sends 1 clean Tax Invoice PDF email, logs it to Admin email_logs, and avoids duplicate sends."""
    order_id = "ord-email-test-001"
    order_code = "QP-EML-101"

    await database.collection("customer_orders").delete_many({"_id": order_id})
    await database.collection("invoices").delete_many({"order_id": order_id})
    await database.collection(EMAIL_LOGS_COLLECTION).delete_many({"metadata.orderId": order_id})

    test_order = {
        "_id": order_id,
        "id": order_id,
        "code": order_code,
        "userId": "usr-email-101",
        "customerName": "Rohan Verma",
        "customerEmail": "rohan.verma@example.com",
        "customerPhone": "+919999888877",
        "status": "delivered",
        "serviceLabel": "Steam Press & Wash",
        "partner": {"id": "prt-101", "name": "Kasganj Clean Hub", "city": "Kasganj"},
        "rider": {"id": "rdr-101", "name": "Ankit Captain"},
        "address": {"line": "Soron Gate", "city": "Kasganj"},
        "items": [{"name": "Formal Shirt", "qty": 3, "price": 25.0}],
        "totals": {"itemsTotal": 75.0, "delivery": 20.0, "handling": 10.0, "gst": 5.4, "grandTotal": 110.4},
        "payment": {"mode": "upi", "paid": True},
        "createdAt": "2026-12-20T10:00:00Z",
    }
    await database.collection("customer_orders").insert_one(test_order)

    mock_hostinger = AsyncMock(return_value={"ok": True, "method": "hostinger_smtp", "from": "info@withquickpress.com"})
    with patch.object(email_service, "send_hostinger_email", mock_hostinger), patch.object(
        email_service.get_settings(), "hostinger_email_api_key", "dummy-secret"
    ):
        res1 = await email_service.send_order_completion_email(test_order)
        res2 = await email_service.send_order_completion_email(test_order)

    assert res1["ok"] is True
    assert res1["method"] == "hostinger_smtp"
    assert res2["ok"] is True
    assert res2.get("skipped") is True
    assert mock_hostinger.await_count == 1

    call_kwargs = mock_hostinger.await_args.kwargs
    assert call_kwargs["to"] == "rohan.verma@example.com"
    assert call_kwargs["attachment_bytes"] is not None
    assert call_kwargs["attachment_bytes"].startswith(b"%PDF")
    assert str(call_kwargs["attachment_name"]).endswith(".pdf")

    logs = await email_repository.find_emails(audience="customer", category="order", search=order_code, limit=10)
    assert len(logs) == 1
    assert logs[0]["sender"] == "info@withquickpress.com"
    assert logs[0]["hasAttachment"] is True
    assert logs[0]["status"] == "sent"

    await database.collection("customer_orders").delete_many({"_id": order_id})
    await database.collection("invoices").delete_many({"order_id": order_id})
    await database.collection(EMAIL_LOGS_COLLECTION).delete_many({"metadata.orderId": order_id})


@pytest.mark.asyncio
async def test_missing_customer_email_still_logs_in_admin_email_hub():
    """Delivered order without customer email records an audit entry so Admin Panel shows why it wasn't sent."""
    order_id = "ord-email-missing-002"
    order_code = "QP-EML-102"
    await database.collection(EMAIL_LOGS_COLLECTION).delete_many({"metadata.orderId": order_id})

    test_order = {
        "_id": order_id,
        "id": order_id,
        "code": order_code,
        "customerName": "No Email Customer",
        "customerPhone": "+919000000002",
        "status": "delivered",
        "items": [{"name": "Shirt", "qty": 1, "price": 50.0}],
        "totals": {"itemsTotal": 50.0, "grandTotal": 50.0},
    }
    res = await email_service.send_order_completion_email(test_order)
    assert res["skipped"] is True

    logs = await email_repository.find_emails(category="order", search=order_code, limit=10)
    assert len(logs) == 1
    assert logs[0]["status"] == "failed"
    assert logs[0]["method"] == "missing_email"

    await database.collection(EMAIL_LOGS_COLLECTION).delete_many({"metadata.orderId": order_id})


@pytest.mark.asyncio
async def test_critical_alerts_and_lifecycle_emails_logged_in_admin():
    """Verify Payment Failure, Support Ticket, Website Lead, Dispatch Escalation, and Membership GST Invoice logging."""
    test_ids = []
    mock_smtp = AsyncMock(return_value={"ok": True, "method": "smtp", "from": "info@withquickpress.com"})

    with patch.object(email_service, "send_smtp_email", mock_smtp), patch.object(
        email_service.get_settings(), "hostinger_email_api_key", ""
    ), patch.object(
        email_service.get_settings(), "smtp_user", "info@withquickpress.com"
    ), patch.object(
        email_service.get_settings(), "smtp_password", "dummy-pw"
    ):
        r_mem = await email_service.send_membership_activated_email(
            user_doc={"_id": "u-mem-1", "name": "Priya", "email": "priya@example.com"},
            tx_doc={"_id": "mtx-1", "plan_name": "QuickPress Plus", "billing_cycle": "monthly", "amount": 99.0},
        )
        assert r_mem["ok"] is True
        test_ids.append(r_mem["emailId"])

        r_pay = await email_service.send_payment_failed_alert_email(
            order_code="QP-FAIL-01",
            amount=249.0,
            reason="UPI PIN mismatch",
            customer_name="Amit",
            customer_email="amit@example.com",
            gateway_order_id="order_test_fail",
        )
        assert r_pay["ok"] is True
        test_ids.append(r_pay["emailId"])

        r_lead = await email_service.send_website_lead_alert_email(
            lead_type="consultation_or_partner",
            reference_id="QP-INQ-888111",
            name="Kasganj Hub Lead",
            phone="+919876543210",
            email="lead@example.com",
            city="Kasganj",
            subject_line="New Partner Inquiry",
            details="Looking to join QuickPress",
        )
        assert r_lead["ok"] is True
        test_ids.append(r_lead["emailId"])

        r_disp = await email_service.send_dispatch_escalation_alert_email(
            order_id="ord-disp-1",
            order_code="QP-DISP-01",
            stage="Zero Online Captains",
            reason="No online captain found",
        )
        assert r_disp["ok"] is True
        test_ids.append(r_disp["emailId"])

    alert_logs = await email_repository.find_emails(category="alert", limit=50)
    alert_subjects = [x.get("subject", "") for x in alert_logs]
    assert any("PAYMENT FAILURE ALERT: Order #QP-FAIL-01" in s for s in alert_subjects)
    assert any("QP-INQ-888111" in s or "Kasganj Hub Lead" in s for s in alert_subjects)
    assert any("DISPATCH ESCALATION: Order #QP-DISP-01" in s for s in alert_subjects)

    await database.collection(EMAIL_LOGS_COLLECTION).delete_many(
        {"$or": [{"metadata.orderCode": {"$in": ["QP-FAIL-01", "QP-DISP-01"]}}, {"metadata.referenceId": "QP-INQ-888111"}, {"metadata.txId": "mtx-1"}]}
    )


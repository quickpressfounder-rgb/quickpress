"""Automated verification tests for Notifications Hub, Multi-Role Email Hub & Sender Activity Audit."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus


async def _seed_messaging_fixtures() -> dict[str, str]:
    for col in (
        "users",
        "partner_profiles",
        "rider_profiles",
        "customer_orders",
        "user_memberships",
        "cities",
        "admin_notification_campaigns",
        "notifications",
        "partner_notifications",
        "rider_notifications",
        "email_logs",
        "email_campaigns",
        "admin_messaging_activity_logs",
        "whatsapp_logs",
        "sms_logs",
        "merchant_agreements",
    ):
        await database.delete_many(col, {})

    now_iso = datetime.now(timezone.utc).isoformat()

    admin = await user_repository.create(
        User(
            id=f"msg-adm-{uuid.uuid4().hex[:8]}",
            firebase_uid=f"uid-{uuid.uuid4().hex[:8]}",
            role=Role.admin,
            phone="+919800011111",
            email="comms.lead@withquickpress.com",
            display_name="Priya Admin",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )

    # 3 Customers: 0 orders, 1 order (first_time), 2 orders (repeat_customers)
    await database.insert_all(
        "users",
        [
            {
                "_id": "cust-zero",
                "id": "cust-zero",
                "role": "customer",
                "display_name": "Aarav Zero",
                "email": "aarav.zero@example.org",
                "phone": "+919811100001",
                "city": "Kasganj",
                "pincode": "207123",
                "area": "Soron Gate",
                "createdAt": now_iso,
            },
            {
                "_id": "cust-first",
                "id": "cust-first",
                "role": "customer",
                "display_name": "Ananya First",
                "email": "ananya.first@example.org",
                "phone": "+919811100002",
                "city": "Kasganj",
                "pincode": "207123",
                "area": "Laxmi Ganj",
                "createdAt": now_iso,
            },
            {
                "_id": "cust-repeat",
                "id": "cust-repeat",
                "role": "customer",
                "display_name": "Vikram Repeat",
                "email": "vikram.repeat@example.org",
                "phone": "+919811100003",
                "city": "Kanpur",
                "pincode": "208001",
                "area": "Swaroop Nagar",
                "createdAt": now_iso,
            },
        ],
    )

    await database.insert_all(
        "customer_orders",
        [
            {
                "_id": "QP-FIRST-1",
                "id": "QP-FIRST-1",
                "customerId": "cust-first",
                "status": "delivered",
                "totals": {"grandTotal": 299},
                "city": "Kasganj",
                "pickupAddress": {"city": "Kasganj", "pincode": "207123", "area": "Laxmi Ganj"},
                "createdAt": now_iso,
            },
            {
                "_id": "QP-REP-1",
                "id": "QP-REP-1",
                "customerId": "cust-repeat",
                "status": "delivered",
                "totals": {"grandTotal": 499},
                "city": "Kanpur",
                "pickupAddress": {"city": "Kanpur", "pincode": "208001", "area": "Swaroop Nagar"},
                "createdAt": now_iso,
            },
            {
                "_id": "QP-REP-2",
                "id": "QP-REP-2",
                "customerId": "cust-repeat",
                "status": "delivered",
                "totals": {"grandTotal": 650},
                "city": "Kanpur",
                "pickupAddress": {"city": "Kanpur", "pincode": "208001", "area": "Swaroop Nagar"},
                "createdAt": now_iso,
            },
        ],
    )

    # Partner Store & Captain Rider + Agreements
    await database.insert_one(
        "partner_profiles",
        {
            "_id": "PRT-KAS-1",
            "id": "PRT-KAS-1",
            "userId": "u-prt-1",
            "businessName": "Neha Laundry Hub",
            "ownerName": "Neha Gupta",
            "email": "neha.hub@example.org",
            "phone": "+919822200001",
            "city": "Kasganj",
            "pincode": "207123",
            "area": "Soron Gate",
            "status": "active",
            "kycStatus": "verified",
            "fleetMode": "qp_fleet",
            "agreementAccepted": True,
            "agreementSignedAt": now_iso,
            "createdAt": now_iso,
        },
    )
    await database.insert_one(
        "rider_profiles",
        {
            "_id": "CAP-KAS-1",
            "id": "CAP-KAS-1",
            "userId": "u-rid-1",
            "name": "Captain Arjun",
            "email": "arjun.captain@example.org",
            "phone": "+919833300001",
            "city": "Kasganj",
            "pincode": "207123",
            "area": "Station Road",
            "status": "active",
            "kycStatus": "verified",
            "fleetType": "captain",
            "isOnline": True,
            "agreementSigned": True,
            "agreementSignedAt": now_iso,
            "createdAt": now_iso,
        },
    )
    await database.insert_one(
        "cities",
        {
            "_id": "city-kas",
            "city": "Kasganj",
            "status": "Live",
            "pincodes": ["207123"],
        },
    )

    token, _ = create_access_token(admin.id, admin.role.value)
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_notifications_multi_role_targeting_and_audit(monkeypatch):
    headers = await _seed_messaging_fixtures()

    async def fake_send_push(*args, **kwargs):
        return 1

    async def fake_noop(*args, **kwargs):
        return {"ok": True}

    monkeypatch.setattr("app.core.fcm.send_fcm_push", fake_send_push)
    monkeypatch.setattr("app.core.fcm.send_topic_push", fake_send_push)
    monkeypatch.setattr("app.core.onesignal.send_onesignal_broadcast", fake_noop)
    monkeypatch.setattr("app.core.webpush.send_native_webpush", fake_send_push)

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Recipient Search by Customer Type (first_time vs repeat_customers)
        r_first = await client.get(
            "/api/admin/notifications/recipients/search",
            headers=headers,
            params={"audience": "customer", "customer_type": "first_time"},
        )
        assert r_first.status_code == 200
        first_items = r_first.json()["items"]
        assert len(first_items) == 1
        assert first_items[0]["id"] == "cust-first"

        r_rep = await client.get(
            "/api/admin/notifications/recipients/search",
            headers=headers,
            params={"audience": "customer", "customer_type": "repeat_customers"},
        )
        assert r_rep.status_code == 200
        assert [i["id"] for i in r_rep.json()["items"]] == ["cust-repeat"]

        # 2. Area Offer Broadcast (Kasganj, 207123, All 3 roles)
        r_area = await client.post(
            "/api/admin/notifications/broadcast",
            headers=headers,
            json={
                "title": "Kasganj Express 20% Offer",
                "message": "Book pickup today in 207123 for 20% off.",
                "audience": "All Users",
                "audiences": ["customer", "partner", "rider"],
                "category": "Offer",
                "city": "Kasganj",
                "pincode": "207123",
                "couponCode": "KAS20",
            },
        )
        assert r_area.status_code == 200
        bdata = r_area.json()
        assert bdata["ok"] is True
        # Kasganj has cust-zero, cust-first, PRT-KAS-1 (u-prt-1), CAP-KAS-1 (u-rid-1) => 4 recipients
        assert bdata["reached"] == 4
        assert bdata["sentByName"] == "Priya Admin"

        # Partner notification persisted cleanly
        partner_notifs = await database.find_many("partner_notifications", {}, limit=20)
        assert len(partner_notifs) == 1
        assert partner_notifs[0]["title"] == "Kasganj Express 20% Offer"

        # 3. Individual multi-select targeting across customer + partner IDs
        r_ind = await client.post(
            "/api/admin/notifications/broadcast",
            headers=headers,
            json={
                "title": "Direct Operational Check",
                "message": "Direct note for selected users.",
                "audience": "All Users",
                "audiences": ["customer", "partner"],
                "recipientIds": ["cust-repeat", "PRT-KAS-1"],
                "category": "Notice",
            },
        )
        assert r_ind.status_code == 200
        assert r_ind.json()["reached"] == 2

        # 4. Command Hub & KPI Drilldown include sender attribution and activity audit logs
        r_cmd = await client.get("/api/admin/notifications/command", headers=headers)
        assert r_cmd.status_code == 200
        cmd = r_cmd.json()
        assert cmd["summary"]["todaySent"] >= 2
        assert cmd["summary"]["offersAndAnnouncements"] >= 1
        assert len(cmd["activityLogs"]) >= 2
        assert cmd["activityLogs"][0]["sentByName"] == "Priya Admin"
        assert cmd["activityLogs"][0]["sentByEmail"] == "comms.lead@withquickpress.com"

        r_kpi = await client.get(
            "/api/admin/notifications/kpi/offers_announcements", headers=headers
        )
        assert r_kpi.status_code == 200
        assert r_kpi.json()["headlineValue"] >= 1


@pytest.mark.asyncio
async def test_emails_hub_bulk_campaigns_agreements_and_audit(monkeypatch):
    headers = await _seed_messaging_fixtures()

    sent_mailboxes: list[tuple[str, str]] = []

    async def fake_dispatch_email(*, to: str, subject: str, **kwargs):
        sent_mailboxes.append((to, subject))
        log_id = f"eml-{uuid.uuid4().hex[:8]}"
        meta = kwargs.get("metadata") or {}
        await database.insert_one(
            "email_logs",
            {
                "_id": log_id,
                "id": log_id,
                "recipient": to,
                "recipientName": kwargs.get("recipient_name") or to,
                "audience": kwargs.get("audience") or "customer",
                "category": kwargs.get("category") or "manual",
                "emailType": meta.get("emailType") or "manual",
                "city": meta.get("city") or "",
                "pincode": meta.get("pincode") or "",
                "subject": subject,
                "htmlBody": kwargs.get("html") or "<p>ok</p>",
                "plainText": kwargs.get("text") or "ok",
                "status": "sent",
                "method": "smtp",
                "sender": "info@withquickpress.com",
                "sentByName": meta.get("sentByName") or "Priya Admin",
                "sentByEmail": meta.get("sentByEmail") or "comms.lead@withquickpress.com",
                "sentByRole": meta.get("sentByRole") or "admin",
                "createdAt": datetime.now(timezone.utc).isoformat(),
            },
        )
        return {"ok": True, "email_id": log_id}

    monkeypatch.setattr("app.core.email_service.dispatch_email", fake_dispatch_email)

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Search email recipients for Partners & Riders
        r_search = await client.get(
            "/api/admin/emails/recipients/search",
            headers=headers,
            params={"audience": "partner"},
        )
        assert r_search.status_code == 200
        assert r_search.json()["items"][0]["email"] == "neha.hub@example.org"

        # 2. Bulk Notice across Customer + Partner + Rider in Kasganj 207123
        r_bulk = await client.post(
            "/api/admin/emails/bulk-send",
            headers=headers,
            json={
                "audience": "all",
                "audiences": ["customer", "partner", "rider"],
                "city": "Kasganj",
                "pincode": "207123",
                "emailType": "notice",
                "category": "alert",
                "subject": "Kasganj Hub Operations Notice",
                "message": "Morning pickups start 7 AM.",
            },
        )
        assert r_bulk.status_code == 200
        bdata = r_bulk.json()
        assert bdata["ok"] is True
        assert bdata["sent"] == 4
        assert bdata["sentByName"] == "Priya Admin"

        # 3. Email Campaigns resolution for first_time customer cohort
        r_camp = await client.post(
            "/api/admin/emails/campaigns",
            headers=headers,
            json={
                "title": "First Time Wash Voucher",
                "audience": "first_time",
                "emailType": "offer",
                "subject": "Special 30% Second Order Voucher",
                "message": "Enjoy 30% savings.",
                "couponCode": "SECOND30",
            },
        )
        assert r_camp.status_code == 200
        assert r_camp.json()["totalRecipients"] == 1

        # 4. Agreements filtered by role (partner vs rider vs all)
        r_agr_all = await client.get("/api/admin/emails/agreements", headers=headers)
        assert r_agr_all.status_code == 200
        roles_returned = {i.get("role") for i in r_agr_all.json()["items"]}
        assert "partner" in roles_returned and "rider" in roles_returned

        r_agr_rider = await client.get(
            "/api/admin/emails/agreements", headers=headers, params={"role": "rider"}
        )
        assert r_agr_rider.status_code == 200
        assert all(i.get("role") == "rider" for i in r_agr_rider.json()["items"])

        # 5. Emails Command Summary & Activity Log verification
        r_cmd = await client.get("/api/admin/emails/command", headers=headers)
        assert r_cmd.status_code == 200
        ecmd = r_cmd.json()
        assert ecmd["summary"]["todaySent"] >= 4
        assert ecmd["summary"]["noticesAndAgreements"] >= 4
        assert len(ecmd["activityLogs"]) >= 2
        assert ecmd["activityLogs"][0]["sentByName"] == "Priya Admin"

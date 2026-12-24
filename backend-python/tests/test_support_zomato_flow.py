"""Real E2E tests for Zomato-style QuickPress Support across Customer, Partner, and Rider.

Exercises real FastAPI routes + real repositories against the workspace database
with zero mocks:
1. Live diagnosis (`POST /api/help/quick-diagnose`) for Customer, Partner, and Rider
2. Verified pre-pickup self-serve cancellation & unreachable audit checkpoint
3. Mandatory photo-proof detection on wash-quality / garment-damage issues
4. Partner ticket create -> reply -> Admin reply sync -> resolve with CSAT rating
5. Rider ticket create -> reply with GPS/photo -> resolve with CSAT rating
"""

from __future__ import annotations

import uuid
import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import create_access_token
from app.db.admin_repositories import support_repository as admin_support_repo
from app.db.client import database
from app.main import app
from app.models.user import Role, User, UserStatus, utcnow


async def _seed_user(role: Role, prefix: str, display_name: str) -> tuple[User, str]:
    uid = f"usr-{prefix}-{uuid.uuid4().hex[:8]}"
    user = User(
        id=uid,
        firebase_uid=f"fb-{uid}",
        phone=f"+9198{uuid.uuid4().int % 100000000:08d}",
        display_name=display_name,
        email=f"{uid}@quickpress.test",
        role=role,
        status=UserStatus.active,
        is_verified=True,
    )
    await database.collection("users").update_one(
        {"_id": uid},
        {"$set": user.model_dump()},
        upsert=True,
    )
    token, _ = create_access_token(uid, role.value)
    return user, token


@pytest.mark.asyncio
async def test_customer_quick_diagnose_pre_pickup_cancel_and_resolve():
    cust, cust_token = await _seed_user(Role.customer, "custsup", "Anil Kumar")
    order_id = f"ord-{uuid.uuid4().hex[:8]}"
    order_code = f"QP-{uuid.uuid4().int % 9000 + 1000}"
    now = utcnow().isoformat()

    await database.collection("customer_orders").insert_one({
        "_id": order_id,
        "id": order_id,
        "code": order_code,
        "orderNumber": order_code,
        "userId": cust.id,
        "customerId": cust.id,
        "partnerId": "prt-test-1",
        "partnerName": "Sparkle Wash Hub",
        "status": "placed",
        "canonicalStatus": "placed",
        "items": [{"id": "svc-shirt", "name": "Formal Shirt", "qty": 2, "quantity": 2, "price": 45}],
        "totals": {"grandTotal": 90},
        "payment": {"mode": "cod", "paid": False},
        "createdAt": now,
        "updatedAt": now,
    })

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Pre-pickup cancel diagnosis offers self-serve cancellation
        diag_res = await client.post(
            "/api/help/quick-diagnose",
            headers={"Authorization": f"Bearer {cust_token}"},
            json={"role": "customer", "issueType": "cancel", "orderId": order_id},
        )
        assert diag_res.status_code == 200
        diag = diag_res.json()
        assert diag["canSelfResolve"] is True
        assert any(a.get("actionKey") == "cancel_pre_pickup" for a in diag["actions"])

        # 2. Wash-quality diagnosis enforces photo verification
        qual_res = await client.post(
            "/api/help/quick-diagnose",
            headers={"Authorization": f"Bearer {cust_token}"},
            json={"role": "customer", "issueType": "wash-quality", "orderId": order_id},
        )
        assert qual_res.status_code == 200
        assert qual_res.json()["requiresPhoto"] is True

        # 3. Execute self-serve pre-pickup cancel
        cancel_res = await client.post(
            "/api/help/self-serve",
            headers={"Authorization": f"Bearer {cust_token}"},
            json={"role": "customer", "actionKey": "cancel_pre_pickup", "orderId": order_id},
        )
        assert cancel_res.status_code == 200, cancel_res.text
        assert cancel_res.json()["ok"] is True
        assert cancel_res.json()["resolved"] is True

        updated_ord = await database.find_one("customer_orders", {"_id": order_id})
        assert updated_ord is not None
        assert str(updated_ord.get("status")).lower() == "cancelled"

        # 4. Create ticket & resolve with CSAT rating
        tkt_res = await client.post(
            "/api/help/tickets",
            headers={"Authorization": f"Bearer {cust_token}"},
            json={
                "category": "wash-quality",
                "subject": f"Wash Quality (#{order_code})",
                "description": "Minor stain noticed on collar",
                "photos": ["https://cdn.example.com/collar.jpg"],
                "orderId": order_id,
            },
        )
        assert tkt_res.status_code == 201
        tid = tkt_res.json()["id"]

        res_close = await client.post(
            f"/api/help/tickets/{tid}/resolve",
            headers={"Authorization": f"Bearer {cust_token}"},
            json={"rating": 5, "feedback": "Quick help"},
        )
        assert res_close.status_code == 200
        closed = res_close.json()
        assert closed["status"] == "resolved"
        assert closed["csatRating"] == 5
        assert closed["csatFeedback"] == "Quick help"


@pytest.mark.asyncio
async def test_partner_ticket_chat_admin_sync_and_csat_resolve():
    partner_user, partner_token = await _seed_user(Role.partner, "ptrsup", "Metro Drycleaners")
    admin_user, _ = await _seed_user(Role.admin, "admsup", "Lead Desk")
    partner_id = f"PRT-{uuid.uuid4().hex[:6].upper()}"

    await database.collection("partner_profiles").insert_one({
        "_id": partner_id,
        "id": partner_id,
        "partnerId": partner_id,
        "userId": partner_user.id,
        "businessName": "Metro Drycleaners",
        "phone": partner_user.phone,
        "city": "Kasganj",
    })
    await database.collection("partner_wallets").insert_one({
        "_id": partner_id,
        "accountId": partner_id,
        "partnerId": partner_id,
        "balance": 1240.5,
        "currentBalance": 1240.5,
        "totalEarned": 9800.0,
    })

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Partner live payout diagnosis returns real store wallet balance
        diag = await client.post(
            "/api/help/quick-diagnose",
            headers={"Authorization": f"Bearer {partner_token}"},
            json={"role": "partner", "issueType": "payout_settlement"},
        )
        assert diag.status_code == 200
        djson = diag.json()
        assert "Store Wallet" in djson["headline"]
        assert djson["snapshot"]["balance"] == pytest.approx(1240.5)

        # 2. Partner creates support ticket
        create_res = await client.post(
            "/api/partner/tickets",
            headers={"Authorization": f"Bearer {partner_token}"},
            json={
                "category": "garment_damage",
                "categoryLabel": "Garment & Quality",
                "subject": "Pre-existing tear on blazer sleeve",
                "description": "Photographed at counter before wash cycle.",
                "photos": ["https://cdn.example.com/blazer-tear.jpg"],
                "priority": "high",
            },
        )
        assert create_res.status_code == 200
        tkt = create_res.json()["ticket"]
        tid = tkt["id"]
        assert len(tkt["replies"]) >= 2

        # 3. Admin replies via admin_support_repo -> visible in Partner GET /tickets/{id}
        await admin_support_repo.reply(
            ticket_id=tid,
            body="Proof logged on file; proceed with dry clean after notifying customer.",
            is_internal=False,
            admin_user=admin_user,
        )
        partner_detail = await client.get(
            f"/api/partner/tickets/{tid}",
            headers={"Authorization": f"Bearer {partner_token}"},
        )
        assert partner_detail.status_code == 200
        replies = partner_detail.json().get("replies") or []
        assert any("Proof logged on file" in r.get("body", "") for r in replies)

        # 4. Partner sends reply & resolves with rating
        reply_res = await client.post(
            f"/api/partner/tickets/{tid}/reply",
            headers={"Authorization": f"Bearer {partner_token}"},
            json={"body": "Understood, customer informed."},
        )
        assert reply_res.status_code == 200

        close_res = await client.post(
            f"/api/partner/tickets/{tid}/resolve",
            headers={"Authorization": f"Bearer {partner_token}"},
            json={"rating": 5, "feedback": "Fast merchant desk"},
        )
        assert close_res.status_code == 200
        assert close_res.json()["ticket"]["status"] == "resolved"
        assert close_res.json()["ticket"]["csatRating"] == 5


@pytest.mark.asyncio
async def test_rider_diagnose_unreachable_checkpoint_and_resolve():
    rider_user, rider_token = await _seed_user(Role.rider, "rdrsup", "Captain Suresh")
    order_id = f"ord-rdr-{uuid.uuid4().hex[:6]}"
    now = utcnow().isoformat()

    await database.collection("rider_wallets").insert_one({
        "_id": rider_user.id,
        "balance": 640.0,
        "codCollected": 180.0,
    })
    await database.collection("customer_orders").insert_one({
        "_id": order_id,
        "id": order_id,
        "code": "QP-7741",
        "status": "out_for_delivery",
        "partnerId": "prt-test-2",
        "createdAt": now,
    })

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Wallet diagnosis shows live captain earnings + COD
        diag = await client.post(
            "/api/help/quick-diagnose",
            headers={"Authorization": f"Bearer {rider_token}"},
            json={"role": "rider", "issueType": "payout_wallet"},
        )
        assert diag.status_code == 200
        assert diag.json()["snapshot"]["balance"] == pytest.approx(640.0)
        assert diag.json()["snapshot"]["codCollected"] == pytest.approx(180.0)

        # 2. Log unreachable checkpoint writes real audit note on order
        chk_res = await client.post(
            "/api/help/self-serve",
            headers={"Authorization": f"Bearer {rider_token}"},
            json={
                "role": "rider",
                "actionKey": "log_unreachable_checkpoint",
                "orderId": order_id,
                "reason": "Doorbell unanswered after 3 calls",
            },
        )
        assert chk_res.status_code == 200
        assert chk_res.json()["data"]["count"] == 1
        ord_doc = await database.find_one("customer_orders", {"_id": order_id})
        assert ord_doc is not None and len(ord_doc.get("reachabilityLogs") or []) == 1

        # 3. Create Rider ticket, reply with GPS, and resolve with rating
        tkt_res = await client.post(
            "/api/rider/tickets",
            headers={"Authorization": f"Bearer {rider_token}"},
            json={
                "category": "customer-issue",
                "subject": "Customer Unreachable · #QP-7741",
                "description": "Waiting at gate",
                "orderId": order_id,
                "location": {"lat": 27.805, "lng": 78.645, "address": "Kasganj Gate"},
            },
        )
        assert tkt_res.status_code == 200
        tid = tkt_res.json()["ticket"]["id"]

        rep = await client.post(
            f"/api/rider/tickets/{tid}/reply",
            headers={"Authorization": f"Bearer {rider_token}"},
            json={"body": "Spoke to security guard", "photos": ["https://cdn.example.com/gate.jpg"]},
        )
        assert rep.status_code == 200

        res = await client.post(
            f"/api/rider/tickets/{tid}/resolve",
            headers={"Authorization": f"Bearer {rider_token}"},
            json={"rating": 4, "feedback": "Ops answered quickly"},
        )
        assert res.status_code == 200
        assert res.json()["ticket"]["status"] == "resolved"
        assert res.json()["ticket"]["csatRating"] == 4

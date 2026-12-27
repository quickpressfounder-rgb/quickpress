"""Automated verification tests for Staff RBAC (Read/Edit/Payment/Delete), City/PIN Area Scoping, and Immutable Audit Logs."""

from __future__ import annotations

from datetime import datetime, timezone
import uuid

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus


async def _create_operator(
    *,
    role_enum: Role,
    staff_role_label: str,
    permissions: list[str],
    all_cities: bool,
    allowed_cities: list[str],
    allowed_pincodes: list[str],
    enroll_staff: bool = True,
    name: str = "Ops Operator",
) -> tuple[str, dict[str, str]]:
    uid = uuid.uuid4().hex[:8]
    user_id = f"staff-usr-{uid}"
    email = f"staff-{uid}@withquickpress.com"
    user = await user_repository.create(
        User(
            id=user_id,
            firebase_uid=f"fb-{uid}",
            role=role_enum,
            phone=f"+9195{uuid.uuid4().int % 100_000_000:08d}",
            email=email,
            display_name=name,
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    if enroll_staff:
        now = datetime.now(timezone.utc).isoformat()
        await database.insert_one(
            "admin_staff",
            {
                "_id": user_id,
                "id": user_id,
                "name": name,
                "email": email,
                "phone": user.phone,
                "role": staff_role_label,
                "permissions": permissions,
                "allCities": all_cities,
                "allowedCities": allowed_cities,
                "allowedPincodes": allowed_pincodes,
                "scope": "All India Cities"
                if all_cities
                else f"{', '.join(allowed_cities)} · PIN: {', '.join(allowed_pincodes)}",
                "status": "Active",
                "lastActive": "Now",
                "createdAt": now,
                "updatedAt": now,
            },
        )
    token, _ = create_access_token(user.id, user.role.value)
    return user_id, {"Authorization": f"Bearer {token}"}


async def _reset_rbac_collections() -> None:
    for col in (
        "users",
        "admin_staff",
        "admin_audit_logs",
        "orders",
        "customer_orders",
        "customers",
    ):
        await database.delete_many(col, {})


async def _seed_multi_city_records() -> None:
    now = datetime.now(timezone.utc).isoformat()
    await database.insert_one(
        "users",
        {
            "_id": "cust-kasganj-1",
            "id": "cust-kasganj-1",
            "name": "Aarav Kasganj",
            "phone": "+919800001001",
            "email": "aarav@example.in",
            "role": "customer",
            "city": "Kasganj",
            "pincode": "207123",
            "status": "active",
            "createdAt": now,
        },
    )
    await database.insert_one(
        "users",
        {
            "_id": "cust-kanpur-1",
            "id": "cust-kanpur-1",
            "name": "Meera Kanpur",
            "phone": "+919800001002",
            "email": "meera@example.in",
            "role": "customer",
            "city": "Kanpur",
            "pincode": "208001",
            "status": "active",
            "createdAt": now,
        },
    )
    for col in ("orders", "customer_orders"):
        await database.insert_one(
            col,
            {
                "_id": "ord-kasganj-1",
                "id": "ord-kasganj-1",
                "code": "QP-KAS-101",
                "customerId": "cust-kasganj-1",
                "customerName": "Aarav Kasganj",
                "city": "Kasganj",
                "pincode": "207123",
                "status": "RECEIVED_BY_PARTNER",
                "totalAmount": 250.0,
                "finalAmount": 250.0,
                "createdAt": now,
            },
        )
        await database.insert_one(
            col,
            {
                "_id": "ord-kanpur-1",
                "id": "ord-kanpur-1",
                "code": "QP-KNP-202",
                "customerId": "cust-kanpur-1",
                "customerName": "Meera Kanpur",
                "city": "Kanpur",
                "pincode": "208001",
                "status": "RECEIVED_BY_PARTNER",
                "totalAmount": 420.0,
                "finalAmount": 420.0,
                "createdAt": now,
            },
        )


@pytest.mark.asyncio
async def test_staff_rbac_area_scoping_payment_locks_and_immutable_audit():
    await _reset_rbac_collections()
    await _seed_multi_city_records()

    super_id, super_headers = await _create_operator(
        role_enum=Role.super_admin,
        staff_role_label="Super Admin",
        permissions=["all", "*"],
        all_cities=True,
        allowed_cities=[],
        allowed_pincodes=[],
        enroll_staff=True,
        name="Root Super Admin",
    )

    kasganj_ops_id, kasganj_ops_headers = await _create_operator(
        role_enum=Role.admin,
        staff_role_label="City Ops Manager",
        permissions=["orders:read", "orders:edit", "customers:read", "staff:read"],
        all_cities=False,
        allowed_cities=["Kasganj"],
        allowed_pincodes=["207123"],
        enroll_staff=True,
        name="Kasganj City Ops",
    )

    auditor_id, auditor_headers = await _create_operator(
        role_enum=Role.admin,
        staff_role_label="Read-Only Auditor",
        permissions=[
            "orders:read",
            "customers:read",
            "staff:read",
            "finance-engine:read",
        ],
        all_cities=True,
        allowed_cities=[],
        allowed_pincodes=[],
        enroll_staff=True,
        name="Compliance Auditor",
    )

    finance_id, finance_headers = await _create_operator(
        role_enum=Role.admin,
        staff_role_label="Finance Controller",
        permissions=[
            "finance-engine:read",
            "finance-engine:payment",
            "customers:read",
            "customers:payment",
        ],
        all_cities=True,
        allowed_cities=[],
        allowed_pincodes=[],
        enroll_staff=True,
        name="Finance Officer",
    )

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Super Admin sees orders across BOTH Kasganj & Kanpur
        r_super_orders = await client.get("/api/admin/orders", headers=super_headers)
        assert r_super_orders.status_code == 200
        super_order_ids = {str(o.get("id") or o.get("_id")) for o in r_super_orders.json()}
        assert "ord-kasganj-1" in super_order_ids
        assert "ord-kanpur-1" in super_order_ids

        # 2. Area-restricted Kasganj Ops ONLY sees Kasganj orders & customers; Kanpur query returns 403
        r_ops_orders = await client.get("/api/admin/orders", headers=kasganj_ops_headers)
        assert r_ops_orders.status_code == 200
        ops_order_ids = {str(o.get("id") or o.get("_id")) for o in r_ops_orders.json()}
        assert "ord-kasganj-1" in ops_order_ids
        assert "ord-kanpur-1" not in ops_order_ids

        r_ops_custs = await client.get("/api/admin/customers", headers=kasganj_ops_headers)
        assert r_ops_custs.status_code == 200
        cust_payload = r_ops_custs.json()
        cust_rows = cust_payload.get("items") if isinstance(cust_payload, dict) else cust_payload
        cust_cities = {str(c.get("city") or "") for c in (cust_rows or [])}
        assert "Kasganj" in cust_cities
        assert "Kanpur" not in cust_cities

        r_ops_cross_city = await client.get("/api/admin/orders?city=Kanpur", headers=kasganj_ops_headers)
        assert r_ops_cross_city.status_code == 403

        # 3. Granular Edit vs Payment & Delete checks for Kasganj Ops
        r_ops_edit_ok = await client.post(
            "/api/admin/orders/ord-kasganj-1/status",
            headers=kasganj_ops_headers,
            json={"status": "PROCESSING", "reason": "Tagged and verified"},
        )
        assert r_ops_edit_ok.status_code == 200

        r_ops_pay_cust_denied = await client.post(
            "/api/admin/customers/cust-kasganj-1/wallet/adjust",
            headers=kasganj_ops_headers,
            json={"amount": 50, "reason": "Attempt unauthorized credit"},
        )
        assert r_ops_pay_cust_denied.status_code == 403

        r_ops_pay_fin_denied = await client.post(
            "/api/finance-v2/payouts/disburse",
            headers=kasganj_ops_headers,
            json={"entityType": "partner", "entityId": "p1", "amount": 100, "utr": "UTR123", "mode": "IMPS"},
        )
        assert r_ops_pay_fin_denied.status_code == 403

        r_ops_staff_create_denied = await client.post(
            "/api/admin/staff",
            headers=kasganj_ops_headers,
            json={"name": "Rogue Staff", "email": "rogue@withquickpress.com", "role": "Super Admin", "permissions": ["all"]},
        )
        assert r_ops_staff_create_denied.status_code == 403

        # 4. Read-Only Auditor can read Finance Overview & Orders, but cannot edit orders
        r_aud_read = await client.get("/api/finance-v2/overview", headers=auditor_headers)
        assert r_aud_read.status_code == 200
        r_aud_edit_denied = await client.post(
            "/api/admin/orders/ord-kasganj-1/status",
            headers=auditor_headers,
            json={"status": "READY", "reason": "Auditor edit should fail"},
        )
        assert r_aud_edit_denied.status_code == 403

        # 5. Finance Controller WITH customers:payment can adjust wallet
        r_fin_pay_ok = await client.post(
            "/api/admin/customers/cust-kasganj-1/wallet/adjust",
            headers=finance_headers,
            json={"amount": 25, "reason": "Authorized compensation credit"},
        )
        assert r_fin_pay_ok.status_code == 200

        # 6. Immutable Audit Logs CANNOT be deleted or mutated via any HTTP verb
        assert (await client.delete("/api/admin/staff/logs", headers=super_headers)).status_code == 403
        assert (await client.delete("/api/admin/staff/logs/log-1", headers=super_headers)).status_code == 403
        assert (await client.put("/api/admin/staff/logs", headers=super_headers, json={})).status_code == 403
        assert (await client.patch("/api/admin/staff/logs/log-1", headers=super_headers, json={})).status_code == 403

        # 7. Staff Command Center, KPI drilldowns, & Immutable Audit filters work end-to-end
        r_cmd = await client.get("/api/admin/staff/command", headers=super_headers)
        assert r_cmd.status_code == 200
        cmd = r_cmd.json()
        assert cmd["summary"]["totalStaff"] >= 4
        assert cmd["summary"]["cityRestrictedStaff"] >= 1
        assert cmd["summary"]["paymentAuthorizedStaff"] >= 2
        assert cmd["summary"]["totalAuditLogs"] >= 3

        r_kpi_restricted = await client.get("/api/admin/staff/kpi/city_restricted", headers=super_headers)
        assert r_kpi_restricted.status_code == 200
        restricted_ids = {str(r.get("id") or r.get("_id")) for r in r_kpi_restricted.json()["rows"]}
        assert kasganj_ops_id in restricted_ids

        r_logs = await client.get("/api/admin/staff/logs", headers=super_headers)
        assert r_logs.status_code == 200
        logs = r_logs.json()
        assert any(l.get("permissionType") == "rbac" and "rbac.denied" in l.get("action", "") for l in logs)
        assert any(l.get("entryHash") and l.get("immutable") is True for l in logs)
        assert any(l.get("actor") == "Kasganj City Ops" and l.get("actorScope") for l in logs)

        # 8. Super Admin updates Kasganj Ops permissions & cities live
        r_perm_upd = await client.put(
            f"/api/admin/staff/{kasganj_ops_id}/permissions",
            headers=super_headers,
            json={
                "permissions": ["orders:read", "orders:edit", "orders:payment"],
                "allCities": False,
                "allowedCities": ["Kasganj", "Kanpur"],
                "allowedPincodes": ["207123", "208001"],
            },
        )
        assert r_perm_upd.status_code == 200
        assert r_perm_upd.json()["allowedCities"] == ["Kasganj", "Kanpur"]

        # Verify updated city access now includes Kanpur
        r_ops_cross_ok = await client.get("/api/admin/orders?city=Kanpur", headers=kasganj_ops_headers)
        assert r_ops_cross_ok.status_code == 200
        # Keep super_id/auditor_id/finance_id referenced cleanly
        assert super_id and auditor_id and finance_id


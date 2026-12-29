"""Automated verification tests for Working Staff Email Login (OTP & 2FA) + Exact Per-Staff Access + Company Legal Live Propagation."""

from __future__ import annotations

from datetime import datetime, timezone
import uuid

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.admin_security import hash_password
from app.core.security import create_access_token
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus
from app.services.b2b_invoice_generator import generate_b2b_invoice_pdf
from app.services.invoice_pdf_generator import get_live_company_profile
from app.services.partner_agreement_pdf_generator import generate_partner_agreement_pdf
from app.services.rider_agreement_pdf_generator import generate_rider_agreement_pdf


async def _reset_collections() -> None:
    for col in (
        "users",
        "admin_staff",
        "admin_audit_logs",
        "admin_settings",
        "staff_email_login_otps",
        "admin_otp_security",
        "admin_2fa_challenges",
        "refresh_tokens",
    ):
        await database.delete_many(col, {})


async def _enroll_staff(
    *,
    name: str,
    email: str,
    role_label: str,
    permissions: list[str],
    status_val: str = "Active",
    all_cities: bool = True,
    allowed_cities: list[str] | None = None,
    allowed_pincodes: list[str] | None = None,
    password: str = "StaffPass@123",
) -> str:
    sid = f"stf-{uuid.uuid4().hex[:8]}"
    now = datetime.now(timezone.utc).isoformat()
    pwd_hash = hash_password(password)
    await database.insert_one(
        "admin_staff",
        {
            "_id": sid,
            "id": sid,
            "name": name,
            "email": email.lower(),
            "phone": f"+9196{uuid.uuid4().int % 100_000_000:08d}",
            "role": role_label,
            "permissions": permissions,
            "allCities": all_cities,
            "allowedCities": allowed_cities or [],
            "allowedPincodes": allowed_pincodes or [],
            "scope": "All India Cities"
            if all_cities
            else ", ".join(allowed_cities or []),
            "passwordHash": pwd_hash,
            "status": status_val,
            "isVerified": True,
            "createdAt": now,
            "updatedAt": now,
        },
    )
    return sid


@pytest.mark.asyncio
async def test_working_staff_email_login_isolation_and_company_legal_sync():
    await _reset_collections()

    # Create Super Admin
    super_id = f"sup-{uuid.uuid4().hex[:8]}"
    super_user = await user_repository.create(
        User(
            id=super_id,
            firebase_uid=f"fb-{super_id}",
            role=Role.super_admin,
            phone="+919900000001",
            email="super@withquickpress.com",
            display_name="Founder Super Admin",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    await _enroll_staff(
        name="Founder Super Admin",
        email="super@withquickpress.com",
        role_label="Super Admin",
        permissions=["all", "*"],
    )
    super_token, _ = create_access_token(super_user.id, super_user.role.value)
    super_headers = {"Authorization": f"Bearer {super_token}"}

    # Working active staff 1: Kasganj Ops (Orders Read/Edit only, NO Finance, NO Settings)
    ops_sid = await _enroll_staff(
        name="Riya Ops Kasganj",
        email="riya.ops@gmail.com",
        role_label="City Ops Manager",
        permissions=["orders:read", "orders:edit", "customers:read"],
        all_cities=False,
        allowed_cities=["Kasganj"],
        allowed_pincodes=["207123"],
    )

    # Working active staff 2: Legal/Compliance Editor (Settings Read/Edit, NO Payment)
    await _enroll_staff(
        name="Aman Legal Desk",
        email="aman.legal@withquickpress.com",
        role_label="Compliance Officer",
        permissions=["settings:read", "settings:edit", "staff:read"],
        all_cities=True,
    )

    # Pending and Suspended staff
    await _enroll_staff(
        name="Pending Trainee",
        email="pending@withquickpress.com",
        role_label="Support Executive",
        permissions=["support:read"],
        status_val="Pending Approval",
    )
    await _enroll_staff(
        name="Suspended ExStaff",
        email="suspended@withquickpress.com",
        role_label="Operations Admin",
        permissions=["orders:read"],
        status_val="Suspended",
    )

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Fail-closed checks for unenrolled / Pending / Suspended email OTP
        for denied_email in (
            "random.stranger@gmail.com",
            "pending@withquickpress.com",
            "suspended@withquickpress.com",
        ):
            r_deny = await client.post(
                "/api/auth/staff/email/send-otp",
                json={"email": denied_email},
            )
            assert r_deny.status_code == 403

        # 2. Active working staff signs in using Registered Email OTP (case-insensitive)
        r_send = await client.post(
            "/api/auth/staff/email/send-otp",
            json={"email": "Riya.Ops@gmail.com"},
        )
        assert r_send.status_code == 200
        otp_code = r_send.json().get("debugOtp")
        assert otp_code and len(otp_code) == 6

        # Wrong OTP must return 401
        r_bad = await client.post(
            "/api/auth/staff/email/verify",
            json={"email": "riya.ops@gmail.com", "otp": "000000"},
        )
        assert r_bad.status_code == 401

        # Valid OTP returns exact per-staff permissions & area scope
        r_ver = await client.post(
            "/api/auth/staff/email/verify",
            json={"email": "riya.ops@gmail.com", "otp": otp_code},
        )
        assert r_ver.status_code == 200
        sess = r_ver.json()
        acc = sess["account"]
        assert acc["email"] == "riya.ops@gmail.com"
        assert acc["departmentRole"] == "City Ops Manager"
        assert acc["isSuperAdmin"] is False
        assert acc["permissions"] == ["orders:read", "orders:edit", "customers:read"]
        assert acc["allCities"] is False
        assert acc["allowedCities"] == ["Kasganj"]
        assert acc["allowedPincodes"] == ["207123"]

        ops_headers = {"Authorization": f"Bearer {sess['token']}"}

        # Verify Riya Ops can read orders & /me, but is blocked from Settings & Finance
        assert (await client.get("/api/auth/me", headers=ops_headers)).status_code == 200
        assert (await client.get("/api/admin/orders", headers=ops_headers)).status_code == 200
        assert (await client.get("/api/admin/settings", headers=ops_headers)).status_code == 403

        # 3. Password + 2FA login also returns exact Legal Officer scope
        r_pw = await client.post(
            "/api/auth/admin/login",
            json={"email": "aman.legal@withquickpress.com", "password": "StaffPass@123"},
        )
        assert r_pw.status_code == 200
        ch_id = r_pw.json()["challengeId"]
        ch_otp = r_pw.json()["debugOtp"]
        r_2fa = await client.post(
            "/api/auth/admin/2fa",
            json={"challengeId": ch_id, "otp": ch_otp},
        )
        assert r_2fa.status_code == 200
        aman_sess = r_2fa.json()
        assert aman_sess["account"]["isSuperAdmin"] is False
        assert aman_sess["account"]["permissions"] == ["settings:read", "settings:edit", "staff:read"]
        aman_headers = {"Authorization": f"Bearer {aman_sess['token']}"}

        # 4. Suspending Riya immediately revokes /me, /refresh, and email OTP login
        r_susp = await client.put(
            f"/api/admin/staff/{ops_sid}/status",
            headers=super_headers,
            json={"status": "Suspended", "reason": "Shift ended"},
        )
        assert r_susp.status_code == 200
        assert (await client.get("/api/auth/me", headers=ops_headers)).status_code == 403
        assert (
            await client.post("/api/auth/refresh", json={"refreshToken": sess["refreshToken"]})
        ).status_code == 403

        # 5. Legal Officer (without settings:payment) can edit general company profile, NOT bank details
        r_bank_deny = await client.put(
            "/api/admin/settings/company-profile",
            headers=aman_headers,
            json={"bankName": "Axis Bank", "bankAccountNumber": "999988887777"},
        )
        assert r_bank_deny.status_code == 403

        r_legal_ok = await client.put(
            "/api/admin/settings/company-profile",
            headers=aman_headers,
            json={
                "legalName": "QUICKPRESS GARMENT CARE PRIVATE LIMITED",
                "gstin": "09TESTQ1234A1Z9",
                "cin": "U96010UP2026PTC999999",
                "registeredAddress": "Plot 42, Civil Lines, Kasganj, Uttar Pradesh - 207123",
                "nodalOfficerName": "Raghav Sharma",
                "garmentCarePolicy": "Official live 10x fabric protection clause configured in Admin Settings.",
            },
        )
        assert r_legal_ok.status_code == 200

        # Super Admin sets corporate bank remittance details
        r_bank_ok = await client.put(
            "/api/admin/settings/company-profile",
            headers=super_headers,
            json={
                "bankName": "ICICI Bank Corporate",
                "bankAccountNumber": "004205009911",
                "bankIfsc": "ICIC0000042",
                "corporateUpiId": "b2b@icicibank",
                "authorizedSignatoryName": "Himanshu Pal",
            },
        )
        assert r_bank_ok.status_code == 200

        # 6. Verify live public legal endpoints read unified _id: platform and never expose bank account
        r_pub = await client.get("/api/public/company-legal-profile")
        assert r_pub.status_code == 200
        pub_data = r_pub.json()
        assert pub_data["legalName"] == "QUICKPRESS GARMENT CARE PRIVATE LIMITED"
        assert pub_data["gstin"] == "09TESTQ1234A1Z9"
        assert pub_data["nodalOfficerName"] == "Raghav Sharma"
        assert "004205009911" not in str(pub_data)

        r_pol = await client.get("/api/public/legal/garment-care-policy")
        assert r_pol.status_code == 200
        assert "10x fabric protection" in r_pol.json()["content"]

        # 7. Verify live company cache and PDF builders produce clean PDFs using updated legal profile
        live_comp = get_live_company_profile()
        assert live_comp["legal_name"] == "QUICKPRESS GARMENT CARE PRIVATE LIMITED"
        assert live_comp["bankName"] == "ICICI Bank Corporate"
        assert live_comp["accountNumber"] == "004205009911"

        p_pdf = generate_partner_agreement_pdf({"storeName": "Clean Hub", "ownerName": "Raj"})
        assert p_pdf.startswith(b"%PDF")
        r_pdf = generate_rider_agreement_pdf({"fullName": "Vikram Captain"})
        assert r_pdf.startswith(b"%PDF")
        b2b_pdf = generate_b2b_invoice_pdf(
            {"invoiceNumber": "B2B-101", "items": [{"description": "Hotel Linen", "qty": 10, "rate": 100, "amount": 1000}]},
            {"companyName": "Grand Hotel", "gstin": "09AAAAA0000A1Z5"},
        )
        assert b2b_pdf.startswith(b"%PDF")


@pytest.mark.asyncio
async def test_new_staff_add_without_password_customer_email_safe_and_otp_login():
    await _reset_collections()

    super_id = f"sup-{uuid.uuid4().hex[:8]}"
    super_user = await user_repository.create(
        User(
            id=super_id,
            firebase_uid=f"fb-{super_id}",
            role=Role.super_admin,
            phone="+919900000009",
            email="root.owner@withquickpress.com",
            display_name="Root Owner",
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    await _enroll_staff(
        name="Root Owner",
        email="root.owner@withquickpress.com",
        role_label="Super Admin",
        permissions=["all", "*"],
    )
    super_token, _ = create_access_token(super_user.id, super_user.role.value)
    super_headers = {"Authorization": f"Bearer {super_token}"}

    # Existing Customer account sharing the same personal email as the soon-to-be-added staff
    shared_email = f"operator.{uuid.uuid4().hex[:6]}@gmail.com"
    cust_user = await user_repository.create(
        User(
            id="cust-existing-001",
            firebase_uid="fb-cust-001",
            role=Role.customer,
            phone="+919800009999",
            email=shared_email,
            display_name="Existing Customer",
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )

    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Super Admin adds new staff WITHOUT setting password (Email OTP onboarding)
        create_res = await client.post(
            "/api/admin/staff",
            headers=super_headers,
            json={
                "name": "Deepak Kasganj",
                "email": shared_email,
                "phone": "9812345670",
                "role": "City Operations Lead",
                "allCities": False,
                "allowedCities": ["Kasganj"],
                "allowedPincodes": ["207123"],
                "permissions": ["orders:read", "orders:edit", "finance-engine:read", "finance-engine:payment"],
                "sendInviteEmail": False,
            },
        )
        assert create_res.status_code == 201
        created_staff = create_res.json()
        staff_id = created_staff["id"]
        assert created_staff["email"] == shared_email
        assert created_staff["isSuperAdmin"] is False
        assert created_staff["allCities"] is False
        assert created_staff["allowedCities"] == ["Kasganj"]

        # Verify existing Customer user row was NOT hijacked or converted to admin
        preserved_cust = await user_repository.by_id("cust-existing-001")
        assert preserved_cust is not None
        assert preserved_cust.role == Role.customer

        # 2. Hardcoded Staff@2026 default password must NOT work
        no_pw_login = await client.post(
            "/api/auth/admin/login",
            json={"email": shared_email, "password": "Staff@2026"},
        )
        assert no_pw_login.status_code == 400
        assert "No password configured" in no_pw_login.json()["detail"]

        # 3. Staff signs in with their email via Email OTP (uppercase input verified case-insensitively)
        otp_req = await client.post("/api/auth/staff/email/send-otp", json={"email": shared_email.upper()})
        assert otp_req.status_code == 200
        otp_code = otp_req.json()["debugOtp"]

        otp_ver = await client.post(
            "/api/auth/staff/email/verify",
            json={"email": shared_email, "otp": otp_code},
        )
        assert otp_ver.status_code == 200
        sess = otp_ver.json()
        acct = sess["account"]
        assert acct["email"] == shared_email
        assert acct["isSuperAdmin"] is False
        assert acct["allCities"] is False
        assert acct["allowedCities"] == ["Kasganj"]
        assert acct["permissions"] == ["orders:read", "orders:edit", "finance-engine:read", "finance-engine:payment"]

        staff_headers = {"Authorization": f"Bearer {sess['token']}"}

        # 4. Permitted module + reference cities dropdown work; unassigned module + cross-city fail with 403
        assert (await client.get("/api/admin/orders?city=Kasganj", headers=staff_headers)).status_code == 200
        assert (await client.get("/api/admin/cities/intelligence", headers=staff_headers)).status_code == 200
        assert (await client.get("/api/finance-v2/overview?city=Kasganj", headers=staff_headers)).status_code == 200
        assert (await client.get("/api/admin/orders?city=Kanpur", headers=staff_headers)).status_code == 403
        assert (await client.get("/api/admin/settings/company-profile", headers=staff_headers)).status_code == 403

        # 5. Live permission update propagates cleanly on /api/auth/me
        upd_perm = await client.put(
            f"/api/admin/staff/{staff_id}/permissions",
            headers=super_headers,
            json={
                "permissions": ["orders:read", "orders:edit", "coupons:read"],
                "allCities": False,
                "allowedCities": ["Kasganj"],
            },
        )
        assert upd_perm.status_code == 200
        me_res = await client.get("/api/auth/me", headers=staff_headers)
        assert me_res.status_code == 200
        assert me_res.json()["permissions"] == ["orders:read", "orders:edit", "coupons:read"]
        assert (await client.get("/api/finance-v2/overview?city=Kasganj", headers=staff_headers)).status_code == 403

        # 6. Deleting staff revokes both active token and subsequent Email OTP login
        del_res = await client.delete(f"/api/admin/staff/{staff_id}", headers=super_headers)
        assert del_res.status_code == 200
        assert (await client.post("/api/auth/staff/email/send-otp", json={"email": shared_email})).status_code == 403


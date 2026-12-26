"""End-to-end verification that Finance Engine rule changes propagate everywhere:
1. Safety Guard (`delivery.targetPlatformProfit` & `delivery.marginProtectionEnabled`) across quote & cart, with zero internal key leaks.
2. Collab Commission & MOV defaults (`collab.franchiseCollab`, `regionalChain`, `independent`) across partner creation, cart, and order checkout.
3. Zone / Area overrides (`delivery.cityAreaPricing`) + DistanceRateEngine + Captain `GET /api/rider/rate-card`.
4. Penalty aliases (`storeRejection`, `customerLateCancel`) synced across penalty engine & cancellation refund engine.
"""

from __future__ import annotations

import uuid
import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import create_access_token
from app.db.admin_repositories import admin_partner_repository
from app.db.cart_repositories import cart_repository
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.order import OrderAddress, OrderPaymentPayload, OrderPickup, PlaceOrderPayload
from app.models.user import Role, User, UserStatus
from app.db.order_repositories import order_repository
from app.services.commission_engine import commission_engine
from app.services.distance_rate_engine import distance_rate_engine
from app.services.margin_guard_service import INTERNAL_MARGIN_KEYS
from app.services.unified_finance_service import unified_finance_service


async def _reset_finance_state() -> None:
    await database.collection("financial_rules").delete_many({})
    await database.collection("admin_settings").delete_many({})
    await database.collection("cart_settings").delete_many({})
    unified_finance_service._rules_cache = None
    await distance_rate_engine.reset_defaults()


def _auth(user: User) -> dict[str, str]:
    token, _ = create_access_token(user.id, user.role.value)
    return {"Authorization": f"Bearer {token}"}


def _assert_no_margin_leak(payload):
    if hasattr(payload, "model_dump"):
        payload = payload.model_dump()
    if isinstance(payload, dict):
        for k, v in payload.items():
            assert k not in INTERNAL_MARGIN_KEYS, f"Leaked margin guard key: {k}"
            _assert_no_margin_leak(v)
    elif isinstance(payload, list):
        for item in payload:
            _assert_no_margin_leak(item)


async def _make_user(role: Role, city: str = "Kasganj") -> User:
    return await user_repository.create(
        User(
            id=f"{role.value}-{uuid.uuid4().hex[:8]}",
            firebase_uid=f"uid-{uuid.uuid4().hex[:8]}",
            role=role,
            phone=f"+9194{uuid.uuid4().int % 100_000_000:08d}",
            email=f"{role.value}-{uuid.uuid4().hex[:6]}@withquickpress.com",
            display_name=f"Test {role.value}",
            city=city,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )


@pytest.mark.asyncio
async def test_safety_guard_and_margin_protection_toggle_propagate_everywhere():
    await _reset_finance_state()
    await database.collection("customer_carts").delete_many({})

    try:
        admin = await _make_user(Role.admin)
        cust = await _make_user(Role.customer)

        async with AsyncClient(transport=ASGITransport(app=create_app()), base_url="http://test") as client:
            # 1. Set higher Safety Guard Profit Floor = ₹85
            resp = await client.put(
                "/api/finance-engine/rules",
                headers=_auth(admin),
                json={
                    "reason": "Raise safety guard floor to 85",
                    "rules": {
                        "delivery": {
                            "baseFee": 25.0,
                            "freeDeliveryThreshold": 300.0,
                            "marginProtectionEnabled": True,
                            "targetPlatformProfit": 85.0,
                        },
                        "fees": {"platformFee": 15.0, "handlingFee": 0.0, "handlingFeeEnabled": False},
                        "pricing": {"platformFee": 15.0, "handlingFee": 0.0, "minimumOrderValue": 99.0},
                    },
                },
            )
            assert resp.status_code == 200

            # ₹320 basket qualifies for freeDeliveryThreshold=300,
            # commission=25% (₹80) + ₹15 fee - ₹40 ride cost - ~₹7 PG = ₹48 < ₹85 floor!
            # Margin Guard must charge the shortfall so projected net >= ₹85, and never leak floor!
            quote_guarded = await unified_finance_service.calculate_checkout_price(
                items=[{"price": 320.0, "quantity": 1, "name": "Wash & Fold"}],
                distance_km=2.0,
                is_member=False,
                payment_mode="upi",
            )
            _assert_no_margin_leak(quote_guarded)
            assert quote_guarded["isFreeDelivery"] is False
            assert quote_guarded["customerDeliveryFee"] > 0.0

            charges_guarded = await cart_repository.charges(cust.id, items_subtotal=320, distance_km=2.0)
            _assert_no_margin_leak(charges_guarded)
            assert charges_guarded.delivery > 0

            # 2. Disable Margin Protection Engine -> same ₹320 order gets unrestricted Free Delivery
            resp_off = await client.put(
                "/api/finance-engine/rules",
                headers=_auth(admin),
                json={
                    "reason": "Disable safety guard temporarily",
                    "rules": {"delivery": {"marginProtectionEnabled": False}},
                },
            )
            assert resp_off.status_code == 200

            quote_unrestricted = await unified_finance_service.calculate_checkout_price(
                items=[{"price": 320.0, "quantity": 1, "name": "Wash & Fold"}],
                distance_km=2.0,
                is_member=False,
                payment_mode="upi",
            )
            _assert_no_margin_leak(quote_unrestricted)
            assert quote_unrestricted["isFreeDelivery"] is True
            assert quote_unrestricted["customerDeliveryFee"] == 0.0

            charges_free = await cart_repository.charges(cust.id, items_subtotal=320, distance_km=2.0)
            assert charges_free.delivery == 0
    finally:
        await _reset_finance_state()


@pytest.mark.asyncio
async def test_collab_defaults_area_overrides_rider_rate_card_and_penalties_propagate():
    await _reset_finance_state()
    await database.collection("customer_carts").delete_many({})

    try:
        admin = await _make_user(Role.admin)
        cust = await _make_user(Role.customer)
        rider_user = await _make_user(Role.rider, city="Kasganj")
        await database.collection("rider_profiles").insert_one(
            {
                "_id": rider_user.id,
                "riderId": rider_user.id,
                "userId": rider_user.id,
                "city": "Kasganj",
                "preferredArea": "Bilram Gate",
                "status": "approved",
                "isVerified": True,
            }
        )

        async with AsyncClient(transport=ASGITransport(app=create_app()), base_url="http://test") as client:
            # 1. Configure Collab defaults, Area Override, Rider Rate Card & Penalties from Rules API
            put_res = await client.put(
                "/api/finance-engine/rules",
                headers=_auth(admin),
                json={
                    "reason": "Configure collab, area override, rider rates & penalties",
                    "rules": {
                        "pricing": {"platformFee": 15.0, "handlingFee": 0.0, "minimumOrderValue": 99.0},
                        "collab": {
                            "franchiseCollab": {
                                "defaultCommissionPercent": 13.0,
                                "minCommissionPercent": 12.0,
                                "maxCommissionPercent": 15.0,
                                "washMov": 399.0,
                                "dryCleanExpressMov": 549.0,
                                "defaultSubsidyOwner": "partner",
                                "requireVerifiedNoc": True,
                            }
                        },
                        "delivery": {
                            "baseFee": 25.0,
                            "freeDeliveryThreshold": 499.0,
                            "marginProtectionEnabled": True,
                            "targetPlatformProfit": 50.0,
                            "cityAreaPricing": [
                                {
                                    "id": "del-bilram",
                                    "city": "Kasganj",
                                    "area": "Bilram Gate",
                                    "baseFee": 32.0,
                                    "perKmRate": 9.0,
                                    "minFee": 28.0,
                                    "minimumOrderValue": 199.0,
                                    "freeDeliveryThreshold": 599.0,
                                    "partnerCommissionPercent": 21.0,
                                    "riderBasePay": 55.0,
                                    "riderPerKmRate": 10.0,
                                    "minimumFloor": 45.0,
                                    "active": True,
                                }
                            ],
                        },
                        "riderPayout": {
                            "singleRiderMode": True,
                            "roundTripBaseFare": 48.0,
                            "roundTripExtraKmRate": 9.0,
                            "roundTripMinFare": 45.0,
                            "waitingRatePerMin": 3.5,
                            "freeWaitingMinutes": 4,
                            "minimumFloor": 45.0,
                            "maximumCap": 720.0,
                        },
                        "penalties": {
                            "storeRejection": 225.0,
                            "customerLateCancel": 65.0,
                        },
                    },
                },
            )
            assert put_res.status_code == 200

            # 2. Verify DistanceRateEngine & Captain GET /api/rider/rate-card reflect updated rules immediately
            dist_cfg = distance_rate_engine.get_config()
            assert dist_cfg["waitingFeePerMinute"] == pytest.approx(3.5)
            assert dist_cfg["minimumFare"] == pytest.approx(45.0)
            assert dist_cfg["maximumFareCap"] == pytest.approx(720.0)
            assert dist_cfg["cityOverrides"]["Kasganj"]["roundTripBaseFare"] == pytest.approx(55.0)

            rc_resp = await client.get("/api/rider/rate-card", headers=_auth(rider_user))
            assert rc_resp.status_code == 200
            rc = rc_resp.json()
            assert rc["baseFare"] == pytest.approx(55.0)
            assert rc["perKmRate"] == pytest.approx(10.0)
            assert rc["waitingPerMinRate"] == pytest.approx(3.5)
            assert rc["waitingFreeMinutes"] == 4
            assert rc["minimumFloor"] == pytest.approx(45.0)
            assert rc["maximumCap"] == pytest.approx(720.0)

            # 3. Admin-created Franchise Collab partner inherits live Collab rules (13% commission, ₹399 MOV)
            partner_res = await admin_partner_repository.create(
                {
                    "businessName": "Tumbledry Bilram Collab",
                    "ownerName": "Amit Collab",
                    "phone": f"+9195{uuid.uuid4().int % 100_000_000:08d}",
                    "email": f"collab-{uuid.uuid4().hex[:6]}@tumbledry.in",
                    "city": "Kasganj",
                    "zone": "Bilram Gate",
                    "partnerType": "franchise_collab",
                    "parentBrandName": "Tumbledry",
                    "franchiseNocVerified": True,
                    "gstRegistrationType": "unregistered",
                    "pan": "ABCDE1234F",
                },
                admin_id=admin.id,
            )
            pid = partner_res["id"]
            assert partner_res["commissionPercent"] == pytest.approx(13.0)
            assert partner_res["minimumOrderValue"] == pytest.approx(399.0)

            resolved = await commission_engine.resolve_partner_commission_rate(partner_id=pid)
            assert resolved["commissionRatePct"] == pytest.approx(13.0)

            # Custom store override + revert back to live collab track default
            await unified_finance_service.set_partner_custom_commission(pid, 12.0, "Special Franchise SLA", admin.id)
            resolved_custom = await commission_engine.resolve_partner_commission_rate(partner_id=pid)
            assert resolved_custom["commissionRatePct"] == pytest.approx(12.0)

            reverted = await unified_finance_service.remove_partner_custom_commission(pid, admin.id)
            assert reverted["revertedRatePct"] == pytest.approx(13.0)
            resolved_reverted = await commission_engine.resolve_partner_commission_rate(partner_id=pid)
            assert resolved_reverted["commissionRatePct"] == pytest.approx(13.0)

            # 4. Cart & Order creation enforce updated Collab ₹399 MOV & Bilram Gate area rules
            area_charges = await cart_repository.charges(
                cust.id,
                items_subtotal=360,
                distance_km=2.0,
                partner_id=pid,
                customer_city="Kasganj",
                customer_area="Bilram Gate",
            )
            assert area_charges.minimumOrderValue == pytest.approx(399.0)

            svc_id = f"svc-{uuid.uuid4().hex[:8]}"
            await database.collection("partner_services").insert_one(
                {
                    "_id": svc_id,
                    "partnerId": pid,
                    "name": "Wash & Fold",
                    "categoryName": "Laundry",
                    "unit": "kg",
                    "price": 120,
                    "enabled": True,
                    "isActive": True,
                    "approvalStatus": "approved",
                }
            )
            await database.collection("customer_carts").insert_one(
                {
                    "_id": f"{cust.id}:{pid}:{svc_id}",
                    "userId": cust.id,
                    "itemId": svc_id,
                    "serviceId": svc_id,
                    "partnerId": pid,
                    "partnerName": "Tumbledry Bilram Collab",
                    "categoryName": "Laundry",
                    "name": "Wash & Fold",
                    "unit": "kg",
                    "price": 120,
                    "qty": 3,  # ₹360 < ₹399 updated Collab MOV
                    "createdAt": 1,
                }
            )

            under_mov_payload = PlaceOrderPayload(
                addressId="",
                address=OrderAddress(label="Home", line="12 Main Market, Bilram Gate", city="Kasganj", cityLine="Bilram Gate, Kasganj", phone=cust.phone),
                pickup=OrderPickup(date="Today", slot="10:00 AM - 12:00 PM", express=False),
                payment=OrderPaymentPayload(mode="cod", label="Pay on Delivery"),
                customerName="Cust",
                customerPhone=cust.phone,
            )
            with pytest.raises(ValueError, match="399"):
                await order_repository.create(cust, under_mov_payload)

            # 5. Penalty aliases & cancellation fee propagation
            pen_res = await unified_finance_service.apply_penalty(
                partner_id=pid,
                rider_id=None,
                order_id=None,
                penalty_type="storeRejection",
                reason="Store timeout test",
                admin_id=admin.id,
            )
            assert pen_res["penalty"]["amount"] == pytest.approx(225.0)

            canc_res = await unified_finance_service.calculate_cancellation_refund("ord-fake-1", "PICKUP_ARRIVED")
            assert canc_res["cancellationFee"] == pytest.approx(65.0)
    finally:
        await _reset_finance_state()


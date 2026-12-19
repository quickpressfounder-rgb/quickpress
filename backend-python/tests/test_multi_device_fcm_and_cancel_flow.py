"""Tests for multi-device FCM token registration & multicast push + order cancel lifecycle cleanup."""

import uuid
from types import SimpleNamespace

import pytest

from app.core import fcm
from app.db.client import database
from app.db.repositories import users as user_repository
from app.models.user import Role, User, UserStatus


@pytest.mark.asyncio
async def test_multi_device_fcm_registers_and_targets_both_phones(monkeypatch):
    # 1. Create a partner user + linked partner_profile
    uid = uuid.uuid4().hex[:8]
    partner_id = f"PRT-MULTI-{uid}"
    user = await user_repository.create(
        User(
            id=f"usr-p1-{uid}",
            firebase_uid=f"fuid-p1-{uid}",
            role=Role.partner,
            phone=f"+9197{uuid.uuid4().int % 100_000_000:08d}",
            email=f"p1_{uid}@quickpress.online",
            display_name="Multi Phone Partner",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
            linked_id=partner_id,
        )
    )
    await database.collection("partner_profiles").insert_one(
        {"_id": partner_id, "partnerId": partner_id, "userId": user.id, "businessName": "Test Multi Laundry"}
    )

    # Phone 1 registers token
    await fcm.register_fcm_token(partner_id, "token_phone_1", "android")
    # Phone 2 logs in (say via partnerId or linked user) and registers token
    await fcm.register_fcm_token(user.id, "token_phone_2", "android")

    # Verify BOTH tokens are preserved on BOTH users and partner_profiles!
    u_doc = await database.find_one("users", {"_id": user.id})
    p_doc = await database.find_one("partner_profiles", {"_id": partner_id})
    assert "token_phone_1" in (u_doc.get("fcm_tokens") or [])
    assert "token_phone_2" in (u_doc.get("fcm_tokens") or [])
    assert "token_phone_1" in (p_doc.get("fcm_tokens") or [])
    assert "token_phone_2" in (p_doc.get("fcm_tokens") or [])

    # Verify send_fcm_push dispatches multicast to BOTH Phone 1 and Phone 2!
    sent_tokens = []

    class _FakeMulticastMsg:
        def __init__(self, tokens=None, **kwargs):
            self.tokens = tokens

    class _FakeResp:
        def __init__(self, count):
            self.success_count = count

    fake_messaging = SimpleNamespace(
        Notification=lambda **kw: kw,
        AndroidConfig=lambda **kw: kw,
        APNSConfig=lambda **kw: kw,
        APNSPayload=lambda **kw: kw,
        Aps=lambda **kw: kw,
        ApsAlert=lambda **kw: kw,
        WebpushConfig=lambda **kw: kw,
        WebpushNotification=lambda **kw: kw,
        WebpushFCMOptions=lambda **kw: kw,
        Message=lambda **kw: kw,
        MulticastMessage=_FakeMulticastMsg,
        send=lambda msg: sent_tokens.append(msg),
        send_each_for_multicast=lambda m: (sent_tokens.extend(m.tokens), _FakeResp(len(m.tokens)))[1],
    )

    import firebase_admin
    monkeypatch.setattr(fcm, "_firebase_app", lambda: object())
    monkeypatch.setattr(firebase_admin, "messaging", fake_messaging, raising=False)
    import sys
    monkeypatch.setitem(sys.modules, "firebase_admin.messaging", fake_messaging)

    count = await fcm.send_fcm_push(
        partner_id,
        title="New Order #QP999",
        body="Tap to accept",
        data={"orderId": "ord-999", "orderCode": "QP999", "kind": "order-new"},
        role="partner",
    )
    assert count == 2
    assert "token_phone_1" in sent_tokens
    assert "token_phone_2" in sent_tokens


@pytest.mark.asyncio
async def test_rider_multi_device_fcm_and_cancel_clears_active_dispatch(monkeypatch):
    from app.services import order_lifecycle as lifecycle
    from app.db.rider_repositories import rider_delivery_repository

    uid = uuid.uuid4().hex[:8]
    rider_id = f"rdr-can-{uid}"
    rider_user = await user_repository.create(
        User(
            id=f"usr-r-{uid}",
            firebase_uid=f"fuid-r-{uid}",
            role=Role.rider,
            phone=f"+9196{uuid.uuid4().int % 100_000_000:08d}",
            email=f"r_{uid}@quickpress.online",
            display_name="Cancel Test Rider",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
            linked_id=rider_id,
        )
    )
    await database.collection("rider_profiles").insert_one(
        {"_id": rider_id, "riderId": rider_id, "userId": rider_user.id, "fullName": "Cancel Test Rider"}
    )

    # Register two devices for the same rider
    await fcm.register_fcm_token(rider_id, "rider_dev_1", "android")
    await fcm.register_fcm_token(rider_user.id, "rider_dev_2", "android")
    r_doc = await database.find_one("rider_profiles", {"_id": rider_id})
    assert set(["rider_dev_1", "rider_dev_2"]).issubset(set(r_doc.get("fcm_tokens") or []))

    # Create order -> accept by rider -> cancel order -> verify canonical status is cancelled and offers purged
    order_id = f"ord-can-{uid}"
    await database.collection(lifecycle.ORDERS).insert_one(
        {
            "_id": order_id,
            "code": f"QP{uid[:4].upper()}",
            "status": lifecycle.PICKUP_RIDER_ASSIGNED,
            "customerId": f"cust-{uid}",
            "partner": {"id": f"PRT-{uid}", "name": "Test Laundry"},
            "rider": {"id": rider_id, "name": "Cancel Test Rider"},
            "riderId": rider_id,
            "assignedRiderId": rider_id,
            "totals": {"grandTotal": 199.0},
            "createdAt": lifecycle.now_iso(),
            "updatedAt": lifecycle.now_iso(),
        }
    )
    await database.collection("rider_offers").insert_one(
        {"_id": f"off-{uid}", "orderId": order_id, "riderId": rider_id, "status": "pending"}
    )

    await lifecycle.transition(order_id, lifecycle.CANCELLED, actor_role="customer", changes={"cancelledReason": "Changed plan"})

    res = await rider_delivery_repository.list(rider_id)
    matched = [i for i in res["items"] if i["id"] == order_id or i.get("orderId") == order_id]
    assert matched, "Expected order in repository list"
    assert matched[0]["status"].lower() in ("cancelled", "canceled")
    # Pending rider offer must no longer remain pending after cancellation
    leftover_offer = await database.find_one("rider_offers", {"orderId": order_id, "status": "pending"})
    assert leftover_offer is None


@pytest.mark.asyncio
async def test_rider_history_handles_malformed_address_and_rating_safely():
    from app.services import order_lifecycle as lifecycle
    from app.db.rider_repositories import rider_delivery_repository

    uid = uuid.uuid4().hex[:8]
    rider_id = f"rdr-hist-{uid}"
    order_id = f"ord-hist-{uid}"
    await database.collection(lifecycle.ORDERS).insert_one(
        {
            "_id": order_id,
            "code": f"QPH{uid[:3].upper()}",
            "status": lifecycle.DELIVERED,
            "customerId": f"cust-{uid}",
            "partner": {"id": f"PRT-{uid}", "name": "Test Cleaners"},
            "rider": {"id": rider_id, "name": "Hist Rider"},
            "riderId": rider_id,
            "assignedRiderId": rider_id,
            "address": "Legacy Flat 4, Kasganj",
            "rating": {"stars": 5, "comment": "Great"},
            "bagCount": "2 bags",
            "totals": {"grandTotal": 250.0},
            "createdAt": lifecycle.now_iso(),
            "updatedAt": lifecycle.now_iso(),
            "deliveredAt": lifecycle.now_iso(),
        }
    )

    rows = await rider_delivery_repository.history(rider_id)
    assert any(r["id"] == order_id for r in rows)
    row = next(r for r in rows if r["id"] == order_id)
    assert row["outcome"] == "completed"
    assert row["rating"] == 5.0
    assert "Kasganj" in row["dropAddress"]


@pytest.mark.asyncio
async def test_smart_2ride_cod_limit_blocks_only_cod_delivery_not_pickup():
    from app.services.smart_2ride_engine import smart_2ride_engine

    uid = uuid.uuid4().hex[:8]
    rid = f"rdr-cod-{uid}"
    await database.collection("rider_profiles").insert_one(
        {
            "_id": rid,
            "riderId": rid,
            "fullName": "COD Limit Test",
            "city": "Kasganj",
            "isOnline": True,
            "lat": 27.808,
            "lng": 78.645,
            "floatingCash": 3640.0,
            "maxCodLimit": 3000.0,
        }
    )

    pickup_candidates = await smart_2ride_engine.find_ranked_eligible_riders(
        target_lat=27.808,
        target_lng=78.645,
        radius_km=8.0,
        city="Kasganj",
        excluded_rider_ids=[],
        enforce_cod_limit=False,
    )
    assert any(str(r.get("_id")) == rid for r, _ in pickup_candidates)

    cod_candidates = await smart_2ride_engine.find_ranked_eligible_riders(
        target_lat=27.808,
        target_lng=78.645,
        radius_km=8.0,
        city="Kasganj",
        excluded_rider_ids=[],
        enforce_cod_limit=True,
    )
    assert not any(str(r.get("_id")) == rid for r, _ in cod_candidates)


@pytest.mark.asyncio
async def test_cart_endpoint_forwards_payment_mode_to_charges(monkeypatch):
    from app.db.cart_repositories import cart_repository
    from app.models.cart import CartChargesResponse

    seen_modes = []

    async def _fake_lines(uid):
        return []

    async def _fake_store(items):
        return None

    async def _fake_charges(user_id=None, *, items_subtotal=None, distance_km=2.0, partner_id=None, payment_mode="upi"):
        seen_modes.append(payment_mode)
        return CartChargesResponse(pickup=0, delivery=25, handling=15, gstRate=0.0, serviceGstRate=0.18, discount=0)

    monkeypatch.setattr(cart_repository, "lines", _fake_lines)
    monkeypatch.setattr(cart_repository, "_store", _fake_store)
    monkeypatch.setattr(cart_repository, "charges", _fake_charges)

    await cart_repository.cart("u-test", 0, payment_mode="cod")
    await cart_repository.summary("u-test", 0, payment_mode="upi")
    assert seen_modes == ["cod", "upi"]



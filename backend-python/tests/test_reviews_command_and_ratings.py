"""Automated verification tests for 360° Mutual Reviews Command & Filterable Partner/Rider Ratings."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import uuid

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.security import create_access_token
from app.db.client import database
from app.db.repositories import users as user_repository
from app.main import create_app
from app.models.user import Role, User, UserStatus
from app.services.reviews_analytics_service import build_reviews_command_dataset

IST = timezone(timedelta(hours=5, minutes=30))


async def _admin_headers() -> dict[str, str]:
    admin = await user_repository.create(
        User(
            id=f"rev-adm-{uuid.uuid4().hex[:8]}",
            firebase_uid=f"uid-{uuid.uuid4().hex[:8]}",
            role=Role.admin,
            phone=f"+9192{uuid.uuid4().int % 100_000_000:08d}",
            email=f"rev-admin-{uuid.uuid4().hex[:6]}@withquickpress.com",
            display_name="Review Ops Admin",
            photo_url=None,
            status=UserStatus.active,
            is_verified=True,
            is_onboarded=True,
        )
    )
    token, _ = create_access_token(admin.id, admin.role.value)
    return {"Authorization": f"Bearer {token}"}


async def _seed_reviews():
    for col in (
        "order_reviews",
        "partner_reviews",
        "rider_reviews",
        "customer_reviews",
        "partner_profiles",
        "rider_profiles",
        "customer_orders",
        "users",
    ):
        await database.delete_many(col, {})

    now_iso = datetime.now(IST).astimezone(timezone.utc).isoformat()
    old_iso = (datetime.now(IST) - timedelta(days=20)).astimezone(timezone.utc).isoformat()

    await database.insert_one("partner_profiles", {
        "_id": "PRT-101",
        "partnerCode": "PRT-101",
        "businessName": "Kasganj Wash Hub",
        "city": "Kasganj",
    })
    await database.insert_one("partner_profiles", {
        "_id": "PRT-202",
        "partnerCode": "PRT-202",
        "businessName": "Agra Clean Co",
        "city": "Agra",
    })

    await database.insert_one("rider_profiles", {
        "_id": "RDR-101",
        "riderCode": "CAP-101",
        "fullName": "Rahul Captain",
        "city": "Kasganj",
    })
    await database.insert_one("rider_profiles", {
        "_id": "RDR-202",
        "riderCode": "CAP-202",
        "fullName": "Aman Rider",
        "city": "Agra",
    })

    await database.insert_one("order_reviews", {
        "_id": "rev-1",
        "id": "rev-1",
        "orderId": "ord-1",
        "orderCode": "QP2001",
        "partnerId": "PRT-101",
        "riderId": "CAP-101",
        "customerName": "Ankit",
        "storeName": "Kasganj Wash Hub",
        "riderName": "Rahul Captain",
        "sourceRole": "customer",
        "storeRating": 5,
        "storeFeedback": "Super fresh ironing",
        "storeTags": ["Fresh Scent"],
        "riderRating": 5,
        "riderFeedback": "On time pickup",
        "riderTags": ["Polite"],
        "tipAmount": 25,
        "city": "Kasganj",
        "createdAt": now_iso,
    })

    await database.insert_one("order_reviews", {
        "_id": "rev-2",
        "id": "rev-2",
        "orderId": "ord-2",
        "orderCode": "QP2002",
        "partnerId": "PRT-202",
        "riderId": "CAP-202",
        "customerName": "Neha",
        "storeName": "Agra Clean Co",
        "riderName": "Aman Rider",
        "sourceRole": "partner",
        "riderRating": 2,
        "riderFeedback": "Reached store late",
        "customerRating": 5,
        "customerFeedback": "Quick confirmation",
        "city": "Agra",
        "createdAt": old_iso,
    })


@pytest.mark.asyncio
async def test_reviews_command_partner_and_rider_ratings_with_filters():
    await _seed_reviews()

    full = await build_reviews_command_dataset()
    assert full["ok"] is True
    assert full["summary"]["totalReviews"] == 2
    assert full["summary"]["flaggedLowCount"] == 1
    assert full["summary"]["tipsTotalAmount"] == 25.0
    assert len(full["partnerRatings"]) >= 1
    assert len(full["riderRatings"]) >= 2

    # Filter specifically by city=Kasganj and ratingFilter=5
    kasganj_only = await build_reviews_command_dataset(city="Kasganj", rating_filter="5")
    assert kasganj_only["summary"]["totalReviews"] == 1
    assert kasganj_only["partnerRatings"][0]["partnerId"] == "PRT-101"
    assert kasganj_only["riderRatings"][0]["riderId"] == "CAP-101"

    # Filter low ratings only (<=3 stars)
    low_only = await build_reviews_command_dataset(rating_filter="3_or_less")
    assert low_only["summary"]["totalReviews"] == 1
    assert low_only["reviews"][0]["orderCode"] == "QP2002"
    assert low_only["riderRatings"][0]["lowStarCount"] == 1

    # Verify HTTP API endpoint returns 200 cleanly
    headers = await _admin_headers()
    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r = await client.get("/api/reviews/admin/command?city=Agra", headers=headers)
        assert r.status_code == 200
        body = r.json()
        assert body["summary"]["totalReviews"] == 1
        assert body["reviews"][0]["city"] == "Agra"


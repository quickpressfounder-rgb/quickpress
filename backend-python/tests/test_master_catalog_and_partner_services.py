"""Verify 100% DB-driven Service Catalog (Zero Hardcoded Seeds) & Partner -> Storefront sync."""

from __future__ import annotations

from unittest.mock import AsyncMock, patch

import pytest

from app.api.public import get_public_services, get_public_services_by_category
from app.db.catalog_repositories import CatalogRepository
from app.db.master_service_catalog import MASTER_CATEGORIES, MASTER_SERVICES, get_grouped_master_catalog


def test_zero_hardcoded_master_categories_or_services():
    assert MASTER_CATEGORIES == []
    assert MASTER_SERVICES == []
    grouped = get_grouped_master_catalog()
    assert grouped["totalCategories"] == 0
    assert grouped["totalServices"] == 0


@pytest.mark.asyncio
async def test_public_services_category_api_returns_only_real_db_rows():
    # Empty DB -> strictly 0 categories & 0 services (no fake fallbacks)
    with patch("app.api.public.database.find_many", AsyncMock(return_value=[])):
        empty_payload = await get_public_services_by_category()
        assert empty_payload["ok"] is True
        assert empty_payload["totalCategories"] == 0
        assert empty_payload["totalServices"] == 0
        assert await get_public_services() == []

    # Admin-created category & service appear cleanly
    async def _fake_find_many(coll, query=None):
        if coll == "admin_categories":
            return [{"_id": "cat-real-1", "name": "Wash & Fold", "slug": "wash", "status": "Active", "sortOrder": 1}]
        if coll == "admin_services":
            return [{"_id": "svc-real-1", "name": "Wash & Fold", "categoryId": "cat-real-1", "price": 60, "unit": "kg", "turnaroundHours": 24, "status": "Active"}]
        return []

    with patch("app.api.public.database.find_many", AsyncMock(side_effect=_fake_find_many)):
        cat_payload = await get_public_services_by_category()
        assert cat_payload["totalCategories"] == 1
        assert cat_payload["totalServices"] == 1
        assert cat_payload["categories"][0]["services"][0]["name"] == "Wash & Fold"


@pytest.mark.asyncio
async def test_customer_storefront_shows_only_partner_selected_services_with_custom_prices():
    repo = CatalogRepository()
    partner_doc = {"_id": "PRT-TEST-99", "partnerId": "PRT-TEST-99", "businessName": "Noida Fresh Care"}
    partner_svcs = [
        {
            "_id": "svc-1",
            "partnerId": "PRT-TEST-99",
            "name": "Leather Jacket Care",
            "category": "leather-care",
            "categoryId": "cat-leather",
            "price": 555,
            "unit": "pc",
            "turnaroundHours": 72,
            "isActive": True,
            "enabled": True,
            "approvalStatus": "approved",
        },
        {
            "_id": "svc-2",
            "partnerId": "PRT-TEST-99",
            "name": "Shoe Care",
            "category": "shoe-care",
            "categoryId": "cat-shoe",
            "price": 199,
            "unit": "pair",
            "turnaroundHours": 48,
            "isActive": True,
            "enabled": True,
            "approvalStatus": "approved",
        },
    ]

    with (
        patch.object(repo, "partner_document", AsyncMock(return_value=partner_doc)),
        patch("app.db.catalog_repositories.database.find_many", AsyncMock(return_value=partner_svcs)),
    ):
        result = await repo.partner_services("PRT-TEST-99")
        assert result is not None
        assert len(result) == 2
        assert result[0].name == "Leather Jacket Care"
        assert result[0].basePrice == 555
        assert result[1].basePrice == 199


def test_partner_catalog_route_path_registered():
    from app.api.partner import public_router, router

    public_paths = {route.path for route in public_router.routes}
    authed_paths = {route.path for route in router.routes}
    assert "/partner/catalog" in public_paths
    assert "/partner/catalog" in authed_paths


@pytest.mark.asyncio
async def test_operational_seed_never_seeds_hardcoded_partner_services():
    from app.db.admin_seed import ensure_admin_operational_seed

    partner_service_writes: list[tuple[str, dict]] = []
    deleted_ids: list[str] = []

    async def _fake_update_one(coll, query, update, upsert=False):
        if coll == "partner_services":
            partner_service_writes.append((coll, update))
        if coll in ("partner_profiles", "admin_partners", "catalog_partners"):
            assert "$setOnInsert" in update
            assert update["$setOnInsert"].get("services") == []
        return None

    async def _fake_delete_one(coll, query):
        if coll == "partner_services" and "_id" in query:
            deleted_ids.append(query["_id"])
        return 1

    with (
        patch("app.db.admin_seed.database.update_one", AsyncMock(side_effect=_fake_update_one)),
        patch("app.db.admin_seed.database.delete_one", AsyncMock(side_effect=_fake_delete_one)),
    ):
        await ensure_admin_operational_seed()

    assert partner_service_writes == []
    assert deleted_ids == ["srv_kas_1", "srv_kas_2", "srv_kas_3", "srv_kas_4"]


@pytest.mark.asyncio
async def test_identical_service_names_in_different_categories_stay_distinct():
    repo = CatalogRepository()
    cats = [
        {"_id": "cat-wash", "title": "Wash & Fold", "status": "Active", "sortOrder": 1},
        {"_id": "cat-dry", "title": "Dry Clean", "status": "Active", "sortOrder": 2},
    ]
    partners = [{"_id": "PRT-1", "partnerId": "PRT-1", "businessName": "Test Hub", "city": "Kasganj", "status": "active", "isVerified": True, "isApproved": True}]
    ps_rows = [
        {"_id": "ps-1", "partnerId": "PRT-1", "name": "Shirt", "categoryId": "cat-wash", "category": "Wash & Fold", "price": 29, "unit": "pc", "isActive": True, "enabled": True, "approvalStatus": "approved"},
        {"_id": "ps-2", "partnerId": "PRT-1", "name": "Shirt", "categoryId": "cat-dry", "category": "Dry Clean", "price": 79, "unit": "pc", "isActive": True, "enabled": True, "approvalStatus": "approved"},
    ]

    async def _fake_find_many(coll, query=None, sort_key=None):
        if coll == "admin_categories":
            return cats
        if coll == "partner_services":
            return ps_rows
        if coll == "admin_services":
            return []
        if coll == "admin_deleted_services":
            return []
        return []

    with (
        patch.object(repo, "_approved_partner_profiles", AsyncMock(return_value=partners)),
        patch("app.db.catalog_repositories.database.find_many", AsyncMock(side_effect=_fake_find_many)),
        patch("app.db.catalog_repositories.hybrid_cache.get", AsyncMock(return_value=None)),
        patch("app.db.catalog_repositories.hybrid_cache.set", AsyncMock(return_value=None)),
    ):
        cards = await repo.services(popular_only=True, city="Kasganj")
        assert len(cards) == 2
        by_cat = {c.categoryName: c for c in cards}
        assert "Wash & Fold" in by_cat
        assert "Dry Clean" in by_cat
        assert by_cat["Wash & Fold"].price == 29
        assert by_cat["Dry Clean"].price == 79


@pytest.mark.asyncio
async def test_unpriced_master_services_hidden_until_partner_rates_approved():
    repo = CatalogRepository()
    cats = [
        {"_id": "cat-wash", "title": "Wash & Fold", "status": "Active", "sortOrder": 1},
    ]
    partners = [
        {"_id": "PRT-1", "partnerId": "PRT-1", "businessName": "Test Hub", "city": "Kasganj", "status": "active", "isVerified": True, "isApproved": True}
    ]
    master_rows = [
        {"_id": "s-master-1", "name": "Shirt", "categoryId": "cat-wash", "category": "Wash & Fold", "price": 0, "unit": "pc", "status": "Active", "popular": True, "partnerManaged": True}
    ]
    partner_rows = [
        {"_id": "ps-draft-0", "partnerId": "PRT-1", "name": "Trouser", "categoryId": "cat-wash", "category": "Wash & Fold", "price": 0, "unit": "pc", "isActive": True, "enabled": True, "approvalStatus": "approved"},
        {"_id": "ps-pending", "partnerId": "PRT-1", "name": "Kurta", "categoryId": "cat-wash", "category": "Wash & Fold", "price": 45, "unit": "pc", "isActive": False, "enabled": False, "pendingApproval": True, "approvalStatus": "pending"},
    ]

    async def _fake_find_many(coll, query=None, sort_key=None):
        if coll == "admin_categories":
            return cats
        if coll == "admin_services":
            return master_rows
        if coll == "partner_services":
            return partner_rows
        if coll == "admin_deleted_services":
            return []
        return []

    with (
        patch.object(repo, "_approved_partner_profiles", AsyncMock(return_value=partners)),
        patch.object(repo, "partner_document", AsyncMock(return_value=partners[0])),
        patch("app.db.catalog_repositories.database.find_many", AsyncMock(side_effect=_fake_find_many)),
        patch("app.db.catalog_repositories.hybrid_cache.get", AsyncMock(return_value=None)),
        patch("app.db.catalog_repositories.hybrid_cache.set", AsyncMock(return_value=None)),
    ):
        assert await repo.services(popular_only=True, city="Kasganj") == []
        assert await repo.partner_services("PRT-1") == []

        # Once partner sets & admin approves ₹35 rate, Shirt appears in storefront & partner services
        partner_rows.append(
            {"_id": "ps-approved", "partnerId": "PRT-1", "masterServiceId": "s-master-1", "name": "Shirt", "categoryId": "cat-wash", "category": "Wash & Fold", "price": 35, "unit": "pc", "isActive": True, "enabled": True, "pendingApproval": False, "approvalStatus": "approved"}
        )
        cards = await repo.services(popular_only=True, city="Kasganj")
        assert len(cards) == 1
        assert cards[0].title == "Shirt"
        assert cards[0].price == 35
        ps_list = await repo.partner_services("PRT-1")
        assert ps_list is not None
        assert len(ps_list) == 1
        assert ps_list[0].basePrice == 35


@pytest.mark.asyncio
async def test_home_recommendations_returns_live_services():
    from httpx import ASGITransport, AsyncClient
    from app.main import app

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/api/recommendations")
        assert resp.status_code == 200
        data = resp.json()
        assert isinstance(data, list)
        for item in data:
            assert "id" in item
            assert "title" in item
            assert "price" in item


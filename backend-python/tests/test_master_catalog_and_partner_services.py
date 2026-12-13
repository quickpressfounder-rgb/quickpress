"""Verify complete category-wise Master Service Catalog & Partner onboarding -> profile/storefront sync."""

from __future__ import annotations

from unittest.mock import AsyncMock, patch

import pytest

from app.api.public import get_public_services, get_public_services_by_category
from app.db.catalog_repositories import CatalogRepository
from app.db.master_service_catalog import (
    MASTER_CATEGORIES,
    MASTER_SERVICES,
    get_grouped_master_catalog,
    resolve_master_service,
)


def test_master_catalog_covers_all_9_categories_without_empty_groups():
    grouped = get_grouped_master_catalog()
    assert grouped["totalCategories"] == 9
    assert grouped["totalServices"] == len(MASTER_SERVICES)
    assert grouped["totalServices"] >= 50

    seen_ids = set()
    for cat in grouped["categories"]:
        assert cat["count"] >= 3, f"Category {cat['title']} should have at least 3 services"
        for s in cat["services"]:
            assert s["id"] not in seen_ids
            seen_ids.add(s["id"])
            assert s["categoryId"] == cat["id"]
            assert s["category"] == cat["slug"]
            assert s["price"] > 0

    # Resolver matches both exact names and IDs
    assert resolve_master_service("Leather Jacket & Coat Conditioning Spa")["categoryId"] == "c9"
    assert resolve_master_service("s-curt-door")["category"] == "curtain-care"


@pytest.mark.asyncio
async def test_public_services_category_api_returns_all_categories():
    with patch("app.api.public.database.find_many", AsyncMock(return_value=[])):
        cat_payload = await get_public_services_by_category()
        assert cat_payload["ok"] is True
        assert cat_payload["totalCategories"] == 9
        assert len(cat_payload["categories"]) == 9
        assert cat_payload["totalServices"] == len(MASTER_SERVICES)

        flat_list = await get_public_services()
        assert len(flat_list) == len(MASTER_SERVICES)


@pytest.mark.asyncio
async def test_customer_storefront_shows_only_partner_selected_services_with_custom_prices():
    repo = CatalogRepository()
    partner_doc = {"_id": "PRT-TEST-99", "partnerId": "PRT-TEST-99", "businessName": "Noida Fresh Care"}
    partner_svcs = [
        {
            "_id": "svc-1",
            "partnerId": "PRT-TEST-99",
            "name": "Leather Jacket & Coat Conditioning Spa",
            "category": "leather-care",
            "categoryId": "c9",
            "price": 555,  # custom partner price overriding master ₹499
            "unit": "pc",
            "turnaroundHours": 72,
            "isActive": True,
            "enabled": True,
            "approvalStatus": "approved",
        },
        {
            "_id": "svc-2",
            "partnerId": "PRT-TEST-99",
            "name": "Sneakers & Sports Shoes Deep Clean",
            "category": "shoe-care",
            "categoryId": "c5",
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
        assert result[0].name == "Leather Jacket & Coat Conditioning Spa"
        assert result[0].basePrice == 555
        assert result[0].category == "leather-care"
        assert result[0].categoryId == "c9"
        assert result[1].basePrice == 199


def test_partner_catalog_route_path_registered():
    from app.api.partner import public_router, router

    public_paths = {route.path for route in public_router.routes}
    authed_paths = {route.path for route in router.routes}
    assert "/partner/catalog" in public_paths
    assert "/partner/catalog" in authed_paths



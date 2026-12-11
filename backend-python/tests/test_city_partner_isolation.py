"""Verify strict city partner & availability isolation (no cross-city Kasganj leaks to Noida)."""

from __future__ import annotations

from unittest.mock import AsyncMock, patch

import pytest
from httpx import ASGITransport, AsyncClient

from app.db.catalog_repositories import CatalogRepository
from app.main import app


@pytest.mark.asyncio
async def test_catalog_partners_and_services_do_not_leak_across_cities():
    repo = CatalogRepository()

    kasganj_partner = {
        "_id": "PRT-KAS-1",
        "partnerId": "PRT-KAS-1",
        "businessName": "Kasganj Clean Hub",
        "city": "Kasganj",
        "area": "Civil Lines, Kasganj",
        "isVerified": True,
        "status": "open",
        "isOnline": True,
    }
    kasganj_service = {
        "_id": "SVC-1",
        "partnerId": "PRT-KAS-1",
        "name": "Wash & Fold",
        "price": 69,
        "unit": "kg",
        "isActive": True,
        "enabled": True,
        "approvalStatus": "approved",
    }

    with (
        patch.object(repo, "_approved_partner_profiles", AsyncMock(return_value=[kasganj_partner])),
        patch("app.db.catalog_repositories.hybrid_cache.get", AsyncMock(return_value=None)),
        patch("app.db.catalog_repositories.hybrid_cache.set", AsyncMock(return_value=True)),
        patch(
            "app.db.catalog_repositories.database.find_many",
            AsyncMock(
                side_effect=lambda col, *_args, **_kwargs: (
                    [kasganj_service]
                    if col == "partner_services"
                    else []
                )
            ),
        ),
    ):
        kasganj_cards = await repo.partner_cards(city="Kasganj")
        assert len(kasganj_cards) == 1
        assert kasganj_cards[0].city == "Kasganj"

        noida_cards = await repo.partner_cards(city="Noida")
        assert noida_cards == []

        noida_services = await repo.services(city="Noida")
        assert noida_services == []


@pytest.mark.asyncio
async def test_check_location_availability_returns_unavailable_for_city_with_zero_partners():
    from app.models.catalog import PartnerCardResponse

    kasganj_card = PartnerCardResponse(
        id="PRT-KAS-1",
        name="Kasganj Clean Hub",
        logo="store-1",
        image="store-1",
        rating=4.9,
        reviews="10",
        reviewsCount=10,
        distanceKm=1.1,
        eta="20 min pickup",
        pickupTime="20 min",
        deliveryTime="24 hrs",
        minPrice=49,
        minOrderValue=99,
        services=["Wash & Fold"],
        servicesCount=1,
        open=True,
        status="open",
        city="Kasganj",
        area="Civil Lines",
        cover="store-1",
        verified=True,
        popularity=10,
        joinedDaysAgo=10,
        pickupMinutes=20,
        tagline="Clean laundry",
    )

    async def fake_partners(*, city=None, **_kwargs):
        if city and "kasganj" in city.lower():
            return [kasganj_card]
        if city:
            return []
        return [kasganj_card]

    with (
        patch("app.api.availability.database.find_many", AsyncMock(return_value=[{"city": "Kasganj", "status": "live"}, {"city": "Noida", "status": "live"}])),
        patch("app.api.availability.catalog.partners", side_effect=fake_partners),
    ):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            res_noida = await client.get("/api/customer/availability/check-location", params={"city": "Noida", "area": "Sector 62"})
            assert res_noida.status_code == 200
            body_noida = res_noida.json()
            assert body_noida["available"] is False
            assert body_noida["partnerCount"] == 0
            assert body_noida["partners"] == []

            res_kasganj = await client.get("/api/customer/availability/check-location", params={"city": "Kasganj"})
            assert res_kasganj.status_code == 200
            body_kasganj = res_kasganj.json()
            assert body_kasganj["available"] is True
            assert body_kasganj["partnerCount"] == 1


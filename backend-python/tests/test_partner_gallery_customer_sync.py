"""Unit tests verifying Partner shop gallery uploads sync to Customer PartnerDetailResponse."""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

from app.db.catalog_repositories import CatalogRepository


@pytest.mark.asyncio
async def test_partner_detail_returns_gallery_items_from_profile_and_admin() -> None:
    repo = CatalogRepository()

    partner_doc = {
        "_id": "PRT-KAS-101",
        "businessName": "Kasganj Steam Care",
        "ownerName": "Ramesh",
        "address": "Soron Gate",
        "city": "Kasganj",
        "phone": "+91 9810011122",
        "status": "active",
        "isVerified": True,
        "gallery": [
            "https://res.cloudinary.com/demo/image/upload/v1/shop-front.jpg",
            {
                "id": "custom-2",
                "url": "https://res.cloudinary.com/demo/image/upload/v1/steam-table.jpg",
                "caption": "Steam Finishing Area",
            },
            "https://res.cloudinary.com/demo/image/upload/v1/shop-front.jpg",  # duplicate skipped
        ],
    }

    async def fake_find_one(coll: str, _query: dict | None = None):
        if coll == "partner_settings":
            return {"isStoreOpen": True, "pickupRadiusKm": 8}
        if coll == "admin_partners":
            return {
                "_id": "PRT-KAS-101",
                "gallery": [
                    "https://res.cloudinary.com/demo/image/upload/v1/packing-desk.jpg",
                ],
            }
        return None

    fake_db = SimpleNamespace(find_one=AsyncMock(side_effect=fake_find_one))

    with (
        patch.object(repo, "partner_document", AsyncMock(return_value=partner_doc)),
        patch.object(repo, "partner_services", AsyncMock(return_value=[])),
        patch.object(repo, "partner_reviews", AsyncMock(return_value=[])),
        patch("app.db.catalog_repositories.database", fake_db),
    ):
        detail = await repo.partner_detail("PRT-KAS-101")

    assert detail is not None
    assert len(detail.gallery) == 3
    assert detail.gallery[0].image == "https://res.cloudinary.com/demo/image/upload/v1/shop-front.jpg"
    assert detail.gallery[1].id == "custom-2"
    assert detail.gallery[1].caption == "Steam Finishing Area"
    assert detail.gallery[2].image == "https://res.cloudinary.com/demo/image/upload/v1/packing-desk.jpg"


"""Verify Admin Services Global Cascade Add/Delete, Live Orders KPIs, Category Intelligence, and Service 360."""

from __future__ import annotations

from unittest.mock import AsyncMock, patch

import pytest

from app.api.public import get_public_services_by_category
from app.db.admin_repositories import AdminPartnerServiceRepository, AdminServiceRepository, CategoryRepository


class _FakeDB:
    """In-memory async DB harness faithfully modeling QuickPress JSONB collections."""

    def __init__(self):
        self.cols = {
            "admin_categories": [],
            "categories": [],
            "admin_services": [],
            "services": [],
            "admin_deleted_services": [],
            "partner_profiles": [
                {"_id": "PRT-KAS-01", "partnerId": "PRT-KAS-01", "businessName": "Kasganj Clean Hub", "city": "Kasganj"}
            ],
            "partners": [{"_id": "PRT-KAS-01", "partnerId": "PRT-KAS-01", "services": []}],
            "catalog_partners": [{"_id": "PRT-KAS-01", "partnerId": "PRT-KAS-01", "services": []}],
            "partner_services": [],
            "customer_orders": [],
            "users": [],
            "riders": [],
            "rider_profiles": [],
        }

    async def find_many(self, collection, query=None):
        docs = list(self.cols.get(collection, []))
        if not query:
            return docs
        return [d for d in docs if all(str(d.get(k)) == str(v) for k, v in query.items())]

    async def find_sorted(self, collection, query=None, sort=None):
        return await self.find_many(collection, query)

    async def find_one(self, collection, query):
        res = await self.find_many(collection, query)
        return res[0] if res else None

    async def insert(self, collection, doc):
        self.cols.setdefault(collection, []).append(dict(doc))
        return doc

    async def update(self, collection, query, patch_doc):
        for idx, d in enumerate(self.cols.get(collection, [])):
            if all(str(d.get(k)) == str(v) for k, v in query.items()):
                merged = {**d, **patch_doc}
                self.cols[collection][idx] = merged
                return merged
        return None

    async def update_one(self, collection, query, update_doc, upsert=False):
        payload = update_doc.get("$set", update_doc)
        existing = await self.update(collection, query, payload)
        if existing is None and upsert:
            doc = {**query, **payload}
            self.cols.setdefault(collection, []).append(doc)
        return True

    async def delete_one(self, collection, query):
        before = len(self.cols.get(collection, []))
        self.cols[collection] = [
            d for d in self.cols.get(collection, []) if not all(str(d.get(k)) == str(v) for k, v in query.items())
        ]
        return len(self.cols.get(collection, [])) < before

    async def delete_many(self, collection, query):
        await self.delete_one(collection, query)
        return True


@pytest.mark.asyncio
async def test_admin_add_and_delete_cascade_with_zero_hardcoded_seeds():
    db = _FakeDB()
    cat_repo = CategoryRepository()
    svc_repo = AdminServiceRepository()
    ps_repo = AdminPartnerServiceRepository()

    with (
        patch("app.db.admin_repositories.database", db),
        patch("app.api.public.database", db),
        patch("app.db.admin_repositories._bust_catalog_caches", AsyncMock()),
    ):
        # Initially 0 hardcoded categories and 0 hardcoded services
        empty_public = await get_public_services_by_category()
        assert empty_public["totalCategories"] == 0
        assert empty_public["totalServices"] == 0

        # 1. Admin creates real category + custom service
        cat = await cat_repo.create({"name": "Premium Care"})
        created = await svc_repo.create({
            "name": "Kashmiri Pashmina Shawl Spa",
            "categoryId": cat["_id"],
            "category": cat["name"],
            "price": 399,
            "unit": "pc",
            "turnaroundHours": 72,
        })
        assert created["name"] == "Kashmiri Pashmina Shawl Spa"

        # 2. Immediately visible in Partner Catalog & Public Category API
        public_cat = await get_public_services_by_category()
        assert public_cat["totalCategories"] == 1
        assert public_cat["totalServices"] == 1
        assert any(s["name"] == "Kashmiri Pashmina Shawl Spa" for s in public_cat["services"])

        # 3. Sync to partner stores succeeds from admin_services
        sync_res = await ps_repo.sync_master_to_partners(created["_id"], override_price=False)
        assert sync_res["created"] == 1
        assert len(db.cols["partner_services"]) == 1
        assert "Kashmiri Pashmina Shawl Spa" in db.cols["partner_profiles"][0]["services"]

        # 4. Delete Cascade removes everywhere cleanly
        del_res = await svc_repo.delete_cascade(created["_id"])
        assert del_res["ok"] is True
        assert del_res["deletedPartnerServices"] == 1
        assert del_res["updatedPartners"] == 1
        assert len(db.cols["partner_services"]) == 0
        assert "Kashmiri Pashmina Shawl Spa" not in db.cols["partner_profiles"][0]["services"]

        public_after = await get_public_services_by_category()
        assert public_after["totalServices"] == 0


@pytest.mark.asyncio
async def test_live_dashboard_stats_and_service_360_real_orders_metrics():
    db = _FakeDB()
    db.cols["partner_services"] = [
        {"_id": "ps-1", "partnerId": "PRT-KAS-01", "name": "Shoe Care", "price": 299, "enabled": True}
    ]
    db.cols["customer_orders"] = [
        {
            "_id": "ord-1",
            "status": "delivered",
            "city": "Kasganj",
            "serviceLabel": "Shoe Care",
            "partner": {"id": "PRT-KAS-01", "name": "Kasganj Clean Hub", "city": "Kasganj"},
            "totals": {"grandTotal": 299},
            "items": [{"id": "ps-1", "name": "Shoe Care"}],
        },
        {
            "_id": "ord-2",
            "status": "processing",
            "city": "Kasganj",
            "serviceLabel": "Dry Cleaning",
            "partner": {"id": "PRT-KAS-01", "name": "Kasganj Clean Hub", "city": "Kasganj"},
            "totals": {"grandTotal": 350},
            "items": [],
        },
    ]

    svc_repo = AdminServiceRepository()
    cat_repo = CategoryRepository()

    with (
        patch("app.db.admin_repositories.database", db),
        patch("app.db.admin_repositories._bust_catalog_caches", AsyncMock()),
    ):
        # Even before creating admin services, KPIs aggregate live delivered GMV, order count & adoption!
        stats = await svc_repo.dashboard_stats()
        assert stats["totalServiceRevenue"] == 299.0
        assert stats["totalOrdersDelivered"] == 2
        assert stats["averageAdoptionRate"] == 100.0

        # Once admin creates "Shoe Care", 360 & category intelligence link those live orders immediately
        c = await cat_repo.create({"name": "Footwear"})
        s = await svc_repo.create({"name": "Shoe Care", "categoryId": c["_id"], "category": c["name"], "price": 299})

        cat_intel = await svc_repo.get_category_intelligence()
        assert len(cat_intel) == 1
        assert cat_intel[0]["totalOrders"] == 1
        assert cat_intel[0]["grossRevenue"] == 299.0

        s360 = await svc_repo.get_service_360(s["_id"])
        assert s360["partnerStoresCount"] == 1
        assert s360["partnerAdoptionRate"] == 100.0
        assert s360["stageFunnel"]["delivered"] == 1
        assert s360["areaStats"][0]["city"] == "Kasganj"

"""Verify Admin Services Global Cascade Add/Delete, Category Intelligence, and Service 360 Analytics."""

from __future__ import annotations

from unittest.mock import AsyncMock, patch

import pytest

from app.api.public import get_public_services_by_category
from app.db.admin_repositories import AdminPartnerServiceRepository, AdminServiceRepository
from app.db.master_service_catalog import MASTER_CATEGORIES, MASTER_SERVICES


class _FakeDB:
    """In-memory async DB harness faithfully modeling QuickPress JSONB collections."""

    def __init__(self):
        self.cols = {
            "admin_categories": [
                {"_id": c["id"], "id": c["id"], "name": c["title"], "slug": c["slug"], "status": "Active", "sortOrder": c["sortOrder"]}
                for c in MASTER_CATEGORIES
            ],
            "admin_services": [
                {
                    "_id": s["id"],
                    "id": s["id"],
                    "name": s["name"],
                    "categoryId": s["categoryId"],
                    "category": s["categoryTitle"],
                    "unit": s["unit"],
                    "price": s["price"],
                    "turnaroundHours": s["turnaroundHours"],
                    "status": "Active",
                }
                for s in MASTER_SERVICES
            ],
            "services": [],
            "admin_deleted_services": [],
            "admin_catalog_meta": [{"_id": "master_seed_v2"}],
            "partner_profiles": [{"_id": "PRT-KAS-01", "partnerId": "PRT-KAS-01", "businessName": "Kasganj Clean Hub", "city": "Kasganj"}],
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
        out = []
        for d in docs:
            ok = True
            for k, v in query.items():
                if str(d.get(k)) != str(v):
                    ok = False
                    break
            if ok:
                out.append(d)
        return out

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
async def test_admin_add_and_delete_cascade_everywhere():
    db = _FakeDB()
    svc_repo = AdminServiceRepository()
    ps_repo = AdminPartnerServiceRepository()

    with (
        patch("app.db.admin_repositories.database", db),
        patch("app.api.public.database", db),
        patch("app.db.admin_repositories._bust_catalog_caches", AsyncMock()),
    ):
        # 1. Admin creates a brand new custom service
        created = await svc_repo.create({
            "name": "Kashmiri Pashmina Shawl Spa",
            "categoryId": "c4",
            "category": "Premium & Bridal Care",
            "price": 399,
            "unit": "pc",
            "turnaroundHours": 72,
        })
        assert created["name"] == "Kashmiri Pashmina Shawl Spa"

        # 2. Immediately visible in Partner Catalog & Public Category API
        public_cat = await get_public_services_by_category()
        assert any(s["name"] == "Kashmiri Pashmina Shawl Spa" for s in public_cat["services"])

        # 3. Sync to partner stores succeeds from admin_services
        sync_res = await ps_repo.sync_master_to_partners(created["_id"], override_price=False)
        assert sync_res["created"] == 1
        assert len(db.cols["partner_services"]) == 1
        assert "Kashmiri Pashmina Shawl Spa" in db.cols["partner_profiles"][0]["services"]

        # 4. Deleting from Admin deletes from admin_services, services, partner_services, partner_profiles, AND tombstones master
        del_res = await svc_repo.delete_cascade(created["_id"])
        assert del_res["ok"] is True
        assert del_res["deletedPartnerServices"] == 1
        assert del_res["updatedPartners"] == 1
        assert len(db.cols["partner_services"]) == 0
        assert "Kashmiri Pashmina Shawl Spa" not in db.cols["partner_profiles"][0]["services"]

        public_after = await get_public_services_by_category()
        assert not any(s["name"] == "Kashmiri Pashmina Shawl Spa" for s in public_after["services"])

        # 5. Deleting a built-in MASTER_SERVICES item hides it via tombstone so it never resurrects
        builtin_del = await svc_repo.delete_cascade("s-bag-jacket")
        assert builtin_del["ok"] is True
        public_after_builtin = await get_public_services_by_category()
        assert not any(s["id"] == "s-bag-jacket" for s in public_after_builtin["services"])


@pytest.mark.asyncio
async def test_category_intelligence_and_real_zero_adoption_metrics():
    db = _FakeDB()
    db.cols["customer_orders"] = [
        {
            "_id": "ord-1",
            "status": "delivered",
            "city": "Kasganj",
            "serviceLabel": "Wash & Fold (Per Kg)",
            "partner": {"id": "PRT-KAS-01", "name": "Kasganj Clean Hub", "city": "Kasganj"},
            "totals": {"grandTotal": 250},
        },
        {
            "_id": "ord-2",
            "status": "processing",
            "city": "Kasganj",
            "serviceLabel": "Wash & Fold (Per Kg)",
            "partner": {"id": "PRT-KAS-01", "name": "Kasganj Clean Hub", "city": "Kasganj"},
            "totals": {"grandTotal": 180},
        },
    ]
    svc_repo = AdminServiceRepository()

    with patch("app.db.admin_repositories.database", db):
        cat_intel = await svc_repo.get_category_intelligence()
        assert len(cat_intel) == 9
        wash_cat = next(c for c in cat_intel if c["id"] == "c1")
        assert wash_cat["totalOrders"] == 2
        assert wash_cat["grossRevenue"] == 250.0
        assert wash_cat["topServiceName"] == "Wash & Fold (Per Kg)"

        s360 = await svc_repo.get_service_360("s-wf-kg")
        # Real adoption is 0/1 when no partner_services exist (no fake 100% fallback!)
        assert s360["partnerStoresCount"] == 0
        assert s360["partnerAdoptionRate"] == 0.0
        assert s360["stageFunnel"]["delivered"] == 1
        assert s360["stageFunnel"]["processing"] == 1
        assert s360["assignedRiders"] == []
        assert s360["areaStats"][0]["city"] == "Kasganj"


"""Regression tests preventing ghost cart accumulation (354-shirt bug) and duplicate order notifications."""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.db.cart_repositories import CartRepository
from app.db.order_repositories import OrderRepository
from app.models.cart import CartItemPayload
from app.models.order import OrderAddress, OrderLine, OrderPaymentPayload, OrderPickup, PlaceOrderPayload


class _InMemoryCollection:
    def __init__(self, rows: list[dict] | None = None) -> None:
        self.rows: list[dict] = list(rows or [])

    async def find_one(self, query: dict) -> dict | None:
        for row in self.rows:
            if all(row.get(k) == v for k, v in query.items()):
                return dict(row)
        return None

    async def insert_one(self, doc: dict) -> None:
        self.rows.append(dict(doc))

    async def update_one(self, query: dict, update: dict, upsert: bool = False) -> None:
        for row in self.rows:
            if all(row.get(k) == v for k, v in query.items()):
                row.update(update.get("$set", {}))
                return
        if upsert:
            self.rows.append({**query, **update.get("$set", {})})

    async def delete_many(self, query: dict) -> int:
        before = len(self.rows)
        self.rows = [r for r in self.rows if not all(r.get(k) == v for k, v in query.items())]
        return before - len(self.rows)

    async def count_documents(self, _query: dict) -> int:
        return 0


class _FakeDb:
    def __init__(self) -> None:
        self.cols: dict[str, _InMemoryCollection] = {
            "customer_carts": _InMemoryCollection(),
            "partner_services": _InMemoryCollection(
                [
                    {
                        "_id": "svc-shirt",
                        "id": "svc-shirt",
                        "partnerId": "prt-1",
                        "name": "Shirt Steam Press",
                        "price": 25,
                        "unit": "piece",
                        "enabled": True,
                        "approvalStatus": "approved",
                    }
                ]
            ),
            "partner_profiles": _InMemoryCollection(
                [{"_id": "prt-1", "partnerId": "prt-1", "businessName": "Clean Hub", "state": "Uttar Pradesh"}]
            ),
            "orders": _InMemoryCollection(),
            "counters": _InMemoryCollection([{"_id": "order", "value": 2000}]),
            "users": _InMemoryCollection(),
            "customers": _InMemoryCollection(),
        }

    def collection(self, name: str) -> _InMemoryCollection:
        return self.cols.setdefault(name, _InMemoryCollection())

    async def find_one(self, name: str, query: dict) -> dict | None:
        if "$or" in query:
            col = self.collection(name)
            for row in col.rows:
                for opt in query["$or"]:
                    if all(row.get(k) == v for k, v in opt.items()):
                        return dict(row)
            return None
        return await self.collection(name).find_one(query)

    async def find_many(self, name: str, query: dict | None = None) -> list[dict]:
        col = self.collection(name)
        if not query:
            return [dict(r) for r in col.rows]
        return [dict(r) for r in col.rows if all(r.get(k) == v for k, v in query.items())]


@pytest.mark.asyncio
async def test_add_item_with_replace_sets_exact_qty_instead_of_accumulating() -> None:
    fake_db = _FakeDb()
    repo = CartRepository()
    await fake_db.collection("customer_carts").insert_one(
        {
            "_id": "cust-1:svc-shirt",
            "userId": "cust-1",
            "itemId": "svc-shirt",
            "partnerId": "prt-1",
            "name": "Shirt Steam Press",
            "price": 25,
            "qty": 350,
            "createdAt": 1,
        }
    )

    with patch("app.db.cart_repositories.database", fake_db):
        res = await repo.add_item(
            "cust-1",
            CartItemPayload(id="svc-shirt", itemId="svc-shirt", partnerId="prt-1", qty=4, price=25, replace=True),
        )

    assert res.qty == 4
    lines = await repo.lines("cust-1") if False else fake_db.collection("customer_carts").rows
    assert lines[0]["qty"] == 4


@pytest.mark.asyncio
async def test_order_creation_uses_exact_checkout_items_over_stale_db_cart_and_notifies_once() -> None:
    fake_db = _FakeDb()
    cart_repo = CartRepository()
    order_repo = OrderRepository()
    order_repo._counter_synced = True

    # Simulate 350 leftover ghost shirts sitting in stale DB cart before checkout
    await fake_db.collection("customer_carts").insert_one(
        {
            "_id": "cust-1:svc-shirt",
            "userId": "cust-1",
            "itemId": "svc-shirt",
            "serviceId": "svc-shirt",
            "partnerId": "prt-1",
            "name": "Shirt Steam Press",
            "price": 25,
            "unit": "piece",
            "qty": 350,
            "createdAt": 1,
        }
    )

    payload = PlaceOrderPayload(
        items=[OrderLine(id="svc-shirt", name="Shirt Steam Press", qty=4, price=25, unit="piece")],
        partnerId="prt-1",
        address=OrderAddress(label="Home", line="Civil Lines", city="Kasganj", phone="9999999999"),
        pickup=OrderPickup(date="today", slot="morning"),
        payment=OrderPaymentPayload(mode="cod", label="Cash on delivery"),
        customerName="Test Customer",
        customerPhone="9999999999",
    )
    user = SimpleNamespace(id="cust-1", display_name="Test Customer", phone="9999999999", email="")

    dispatched_calls: list[dict] = []

    async def fake_dispatch(doc: dict) -> None:
        dispatched_calls.append(doc)

    scheduled_coros: list = []

    def fake_create_task(coro):
        scheduled_coros.append(coro)
        return MagicMock()

    with (
        patch("app.db.cart_repositories.database", fake_db),
        patch("app.db.order_repositories.database", fake_db),
        patch("app.db.order_repositories.cart_repository", cart_repo),
        patch("app.services.order_notifications.dispatch_order_created_notifications", fake_dispatch),
        patch("app.services.socket_service.broadcast_order_event", AsyncMock()),
        patch("app.db.loyalty_repositories.loyalty_repository.issue_order_scratch_card", AsyncMock()),
        patch("asyncio.create_task", side_effect=fake_create_task),
    ):
        order = await order_repo.create(user, payload)
        for coro in scheduled_coros:
            await coro

    assert sum(it.qty for it in order.items) == 4
    assert order.totals.itemsTotal == 100
    assert len(dispatched_calls) == 1, f"Expected single dispatch, got {len(dispatched_calls)}"


@pytest.mark.asyncio
async def test_preflight_min_order_rejection_preserves_cart_and_falls_back_phone() -> None:
    fake_db = _FakeDb()
    cart_repo = CartRepository()
    order_repo = OrderRepository()
    order_repo._counter_synced = True

    await fake_db.collection("customer_carts").insert_one(
        {
            "_id": "cust-1:svc-shirt",
            "userId": "cust-1",
            "itemId": "svc-shirt",
            "serviceId": "svc-shirt",
            "partnerId": "prt-1",
            "name": "Shirt Steam Press",
            "price": 25,
            "unit": "piece",
            "qty": 3,
            "createdAt": 1,
        }
    )

    user = SimpleNamespace(id="cust-1", display_name="Test Customer", phone="9999999999", email="")
    under_min_payload = PlaceOrderPayload(
        items=[OrderLine(id="svc-shirt", name="Shirt Steam Press", qty=3, price=25, unit="piece")],
        partnerId="prt-1",
        address=OrderAddress(label="Home", line="Civil Lines", city="Kasganj", phone=""),
        pickup=OrderPickup(date="today", slot="morning"),
        payment=OrderPaymentPayload(mode="cod", label="Cash on delivery"),
        customerName="Test Customer",
        customerPhone="9999999999",
    )

    with (
        patch("app.db.cart_repositories.database", fake_db),
        patch("app.db.order_repositories.database", fake_db),
        patch("app.db.order_repositories.cart_repository", cart_repo),
    ):
        with pytest.raises(ValueError, match="Minimum order amount"):
            await order_repo.create(user, under_min_payload)

    # Cart rows MUST NOT be wiped on a failed 422 pre-flight rejection
    remaining_cart = await fake_db.collection("customer_carts").find_one({"_id": "cust-1:svc-shirt"})
    assert remaining_cart is not None and remaining_cart["qty"] == 3

    # With qty=4 and empty address.phone, customerPhone fallback allows order creation
    valid_payload = PlaceOrderPayload(
        items=[OrderLine(id="svc-shirt", name="Shirt Steam Press", qty=4, price=25, unit="piece")],
        partnerId="prt-1",
        address=OrderAddress(label="Home", line="Civil Lines", city="Kasganj", phone=""),
        pickup=OrderPickup(date="today", slot="morning"),
        payment=OrderPaymentPayload(mode="cod", label="Cash on delivery"),
        customerName="Test Customer",
        customerPhone="9999999999",
    )
    with (
        patch("app.db.cart_repositories.database", fake_db),
        patch("app.db.order_repositories.database", fake_db),
        patch("app.db.order_repositories.cart_repository", cart_repo),
        patch("app.services.order_notifications.dispatch_order_created_notifications", AsyncMock()),
        patch("app.services.socket_service.broadcast_order_event", AsyncMock()),
        patch("app.db.loyalty_repositories.loyalty_repository.issue_order_scratch_card", AsyncMock()),
        patch("asyncio.create_task", side_effect=lambda c: (c.close(), MagicMock())[1]),
    ):
        created = await order_repo.create(user, valid_payload)
        assert created.address.phone == "9999999999"
        assert created.totals.itemsTotal == 100



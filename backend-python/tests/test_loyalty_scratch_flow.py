"""End-to-end tests for Admin-controlled Loyalty Scratch Cards & 10 pts = ₹1 Wallet conversion."""

from __future__ import annotations

import asyncio
import copy
from typing import Any, Dict, List, Optional
from unittest.mock import AsyncMock, patch

import pytest

from app.db.loyalty_repositories import LoyaltyRepository
from app.models.user import User


def _match_query(doc: Dict[str, Any], query: Dict[str, Any]) -> bool:
    for key, val in query.items():
        if key == "$or":
            if not any(_match_query(doc, branch) for branch in val):
                return False
        else:
            if doc.get(key) != val:
                return False
    return True


def _apply_update(doc: Dict[str, Any], update: Dict[str, Any]) -> None:
    if "$set" in update:
        doc.update(copy.deepcopy(update["$set"]))
    if "$inc" in update:
        for k, delta in update["$inc"].items():
            cur = doc.get(k) or 0
            doc[k] = round(cur + delta, 4) if isinstance(cur, float) or isinstance(delta, float) else cur + delta


class _FakeCollection:
    def __init__(self, rows: List[Dict[str, Any]]) -> None:
        self.rows = rows

    async def find_one(self, query: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        for doc in self.rows:
            if _match_query(doc, query):
                return copy.deepcopy(doc)
        return None

    async def insert_one(self, document: Dict[str, Any]) -> Dict[str, Any]:
        doc = copy.deepcopy(document)
        self.rows.append(doc)
        return doc

    async def update_one(self, query: Dict[str, Any], update: Dict[str, Any], upsert: bool = False):
        for doc in self.rows:
            if _match_query(doc, query):
                _apply_update(doc, update)
                return doc
        if upsert:
            new_doc = {k: v for k, v in query.items() if not str(k).startswith("$")}
            _apply_update(new_doc, update)
            self.rows.append(new_doc)
            return new_doc
        return None

    async def find_one_and_update(self, query: Dict[str, Any], update: Dict[str, Any], **_kwargs):
        return await self.update_one(query, update, upsert=False)


class _FakeDatabase:
    def __init__(self) -> None:
        self.collections: Dict[str, List[Dict[str, Any]]] = {}

    def collection(self, name: str) -> _FakeCollection:
        return _FakeCollection(self.collections.setdefault(name, []))

    async def find_many(self, name: str, query: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
        rows = self.collections.get(name, [])
        if not query:
            return [copy.deepcopy(d) for d in rows]
        return [copy.deepcopy(d) for d in rows if _match_query(d, query)]


def _make_user(uid: str = "cust-1") -> User:
    return User(id=uid, name="Tester", phone="9999999999", role="customer")


@pytest.mark.asyncio
async def test_admin_rules_percent_budget_cap_scratch_and_wallet_conversion():
    fake_db = _FakeDatabase()
    repo = LoyaltyRepository()
    user = _make_user("cust-1")

    wallet_credits: List[Dict[str, Any]] = []

    async def fake_wallet_credit(u, amount, **kwargs):
        wallet_credits.append({"userId": u.id, "amount": amount, **kwargs})
        prev_bal = sum(c["amount"] for c in wallet_credits)
        return {"_id": f"wlt-{u.id}", "balance": round(prev_bal, 2)}, {"id": "wtx-1"}

    with (
        patch("app.db.loyalty_repositories.database", fake_db),
        patch("app.db.loyalty_repositories.wallet_repository.credit", side_effect=fake_wallet_credit),
    ):
        # 1. Admin configures order_percent = 5%, rate = 10 pts/₹, min 20, max 120, minOrder ₹100
        cfg = await repo.update_campaign_config(
            {
                "isActive": True,
                "totalBudgetRupees": 100.0,
                "targetOrdersCount": 20,
                "pointsPerRupee": 10,
                "rewardMode": "order_percent",
                "orderRewardPercent": 5.0,
                "minPointsPerCard": 20,
                "maxPointsPerCard": 120,
                "minOrderValueRupees": 100.0,
                "minRedeemPoints": 10,
                "issueTrigger": "on_order_placed",
                "unlockPolicy": "prepaid_instant_cod_on_delivery",
            },
            admin_id="admin-1",
        )
        assert cfg["isActive"] is True
        assert cfg["conversionRateLabel"] == "10 Points = ₹1 Real Cash"

        # 2. Order below minOrderValueRupees is skipped
        skipped = await repo.issue_order_scratch_card(
            {"_id": "ord-low", "code": "ORDLOW", "userId": "cust-1", "totals": {"grandTotal": 80}, "payment": {"mode": "upi", "paid": True}},
            trigger_source="on_order_placed",
        )
        assert skipped is None

        # 3. Order ₹200 (prepaid UPI): 5% of ₹200 = ₹10 * 10 pts/₹ = 100 pts (within [20, 120])
        card = await repo.issue_order_scratch_card(
            {"_id": "ord-1", "code": "ORD001", "userId": "cust-1", "totals": {"grandTotal": 200}, "payment": {"mode": "upi", "paid": True}},
            trigger_source="on_order_placed",
        )
        assert card is not None
        assert card["points"] == 100
        assert card["worthRupees"] == 10.0

        # Idempotent: issuing again returns the same card
        card_dup = await repo.issue_order_scratch_card(
            {"_id": "ord-1", "code": "ORD001", "userId": "cust-1", "totals": {"grandTotal": 200}, "payment": {"mode": "upi", "paid": True}},
            trigger_source="on_order_placed",
        )
        assert card_dup["id"] == card["id"]

        # 4. Pre-scratch query hides points
        hidden_list = await repo.get_user_cards("cust-1")
        assert len(hidden_list) == 1
        assert hidden_list[0]["scratched"] is False
        assert hidden_list[0]["points"] is None
        assert hidden_list[0]["reward"] == "Scratch to reveal"

        # 5. Concurrent double scratch only credits once
        r1, r2 = await asyncio.gather(
            repo.scratch_card("cust-1", card["id"]),
            repo.scratch_card("cust-1", card["id"]),
        )
        assert r1["totalPointsBalance"] == 100
        assert r2["totalPointsBalance"] == 100
        assert (r1["alreadyScratched"] != r2["alreadyScratched"])

        # 6. Convert 50 points at 10 pts = ₹1 -> exact ₹5.00 Wallet Cash
        redeem = await repo.redeem_points_to_wallet(user, 50)
        assert redeem["redeemedPoints"] == 50
        assert redeem["creditedRupees"] == 5.0
        assert redeem["remainingPoints"] == 50
        assert redeem["walletBalance"] == 5.0
        assert wallet_credits[0]["kind"] == "loyalty-redemption"
        assert wallet_credits[0]["amount"] == 5.0

        # 7. Over-redemption is blocked
        with pytest.raises(ValueError, match="Insufficient"):
            await repo.redeem_points_to_wallet(user, 60)

        # 8. Remaining budget hard cap check: reduce budget to ₹12.50 total (₹10 committed on ord-1 => ₹2.50 = 25 pts left)
        await repo.update_campaign_config({"totalBudgetRupees": 12.5, "rewardMode": "fixed", "fixedPointsPerCard": 100})
        capped = await repo.issue_order_scratch_card(
            {"_id": "ord-2", "code": "ORD002", "userId": "cust-1", "totals": {"grandTotal": 200}, "payment": {"mode": "upi", "paid": True}},
        )
        assert capped is not None
        assert capped["points"] == 25
        assert capped["worthRupees"] == 2.5


@pytest.mark.asyncio
async def test_cod_pending_delivery_unlock_and_cancel_reversal():
    fake_db = _FakeDatabase()
    repo = LoyaltyRepository()

    with patch("app.db.loyalty_repositories.database", fake_db):
        await repo.update_campaign_config(
            {
                "isActive": True,
                "totalBudgetRupees": 500.0,
                "rewardMode": "fixed",
                "fixedPointsPerCard": 40,
                "minOrderValueRupees": 0,
                "unlockPolicy": "prepaid_instant_cod_on_delivery",
            }
        )

        # COD order card scratches into pendingPoints until delivered
        cod_card = await repo.issue_order_scratch_card(
            {"_id": "ord-cod", "code": "ORDCOD", "userId": "cust-2", "totals": {"grandTotal": 250}, "payment": {"mode": "cod", "paid": False}}
        )
        assert cod_card is not None
        reveal = await repo.scratch_card("cust-2", cod_card["id"])
        assert reveal["unlockedForRedemption"] is False
        assert reveal["totalPointsBalance"] == 0
        assert reveal["pendingPoints"] == 40

        # Delivery unlocks pendingPoints into redeemable balance
        await repo.handle_order_delivered({"_id": "ord-cod", "code": "ORDCOD"})
        dash = await repo.get_dashboard(_make_user("cust-2"))
        assert dash["pointsBalance"] == 40
        assert dash["pendingPoints"] == 0
        assert dash["worthRupees"] == 4.0

        # Cancelled order voids card and reverses pending points
        cod_cancel = await repo.issue_order_scratch_card(
            {"_id": "ord-canc", "code": "ORDCAN", "userId": "cust-2", "totals": {"grandTotal": 250}, "payment": {"mode": "cod", "paid": False}}
        )
        await repo.scratch_card("cust-2", cod_cancel["id"])
        await repo.void_order_scratch_card("ord-canc", "ORDCAN")

        dash_after_cancel = await repo.get_dashboard(_make_user("cust-2"))
        assert dash_after_cancel["pointsBalance"] == 40
        assert dash_after_cancel["pendingPoints"] == 0
        # Voided card is excluded from active customer cards
        assert len(dash_after_cancel["scratchCards"]) == 1


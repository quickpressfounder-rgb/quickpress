"""Regression tests for Rider online/offline persistence and room-scoped socket broadcasts."""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

from app.api import rider as rider_api
from app.db.rider_repositories import RiderProfileRepository
from app.services import socket_service


@pytest.mark.asyncio
async def test_broadcast_rider_status_never_leaks_to_other_riders() -> None:
    emitted: list[tuple[str, dict, str | None]] = []

    async def fake_emit(event: str, payload: dict, room: str | None = None, **_kwargs):
        emitted.append((event, payload, room))

    with patch.object(socket_service.sio, "emit", AsyncMock(side_effect=fake_emit)):
        await socket_service.broadcast_rider_status(
            rider_id="CAP-901234",
            is_online=True,
            status="online",
            extra={"rawRiderId": "rdr-901234"},
        )

    assert emitted
    rooms = [r for _, _, r in emitted]
    assert None not in rooms, "Duty toggle must never broadcast globally without a room"
    assert "riders" not in rooms, "Duty toggle must never broadcast to shared 'riders' room"
    assert "admins" in rooms
    assert "rider:CAP-901234" in rooms
    assert "rider_CAP-901234" in rooms
    assert "rider:rdr-901234" in rooms


@pytest.mark.asyncio
async def test_set_online_false_syncs_all_collections() -> None:
    repo = RiderProfileRepository()
    updates: list[tuple[str, dict, dict]] = []

    profile_doc = {
        "_id": "rdr-901234",
        "riderId": "CAP-901234",
        "fullName": "Ramesh Kumar",
        "status": "active",
        "isOnboarded": True,
        "isVerified": True,
        "isOnline": True,
    }

    async def fake_find_one(coll: str, _query: dict | None = None):
        if coll == "rider_profiles":
            return profile_doc
        return None

    async def fake_update(coll: str, query: dict, patch_doc: dict, **_kwargs):
        updates.append((coll, query, patch_doc))
        return patch_doc

    fake_db = SimpleNamespace(
        find_one=AsyncMock(side_effect=fake_find_one),
        update=AsyncMock(side_effect=fake_update),
    )

    with (
        patch("app.db.rider_repositories.database", fake_db),
        patch.object(socket_service, "broadcast_rider_status", AsyncMock()) as mock_broadcast,
    ):
        res = await repo.set_online("CAP-901234", False)

    assert res["isOnline"] is False
    assert res["status"] == "offline"
    updated_colls = {c: p for c, _, p in updates}
    assert updated_colls["rider_profiles"]["isOnline"] is False
    assert updated_colls["riders"]["isOnline"] is False
    assert updated_colls["riders"]["is_available"] is False
    assert updated_colls["admin_riders"]["isOnline"] is False
    assert updated_colls["rider_settings"]["isOnline"] is False
    assert updated_colls["live_locations"]["status"] == "offline"
    assert updated_colls["live_locations"]["isOnline"] is False
    mock_broadcast.assert_awaited_once()
    assert mock_broadcast.call_args.kwargs["is_online"] is False


@pytest.mark.asyncio
async def test_get_profile_keeps_offline_false_even_if_admin_rider_stale_true() -> None:
    fake_user = SimpleNamespace(
        id="usr-1",
        phone="9876543210",
        name="Ramesh Kumar",
        email="ramesh@example.com",
        city="Kasganj",
        is_verified=True,
        is_onboarded=True,
        suspensionReason=None,
        appealStatus="none",
        appealDetails="",
        appealSubmittedAt="",
    )

    profile_doc = {
        "_id": "CAP-901234",
        "riderId": "CAP-901234",
        "fullName": "Ramesh Kumar",
        "status": "active",
        "isVerified": True,
        "isOnboarded": True,
        "isOnline": False,
    }
    stale_admin_doc = {
        "_id": "CAP-901234",
        "isOnline": True,
        "liveState": "online",
    }

    async def fake_find_one(coll: str, _query: dict | None = None):
        if coll == "admin_riders":
            return stale_admin_doc
        return None

    fake_db = SimpleNamespace(
        find_one=AsyncMock(side_effect=fake_find_one),
        update=AsyncMock(return_value={}),
    )

    with (
        patch.object(rider_api, "_rider_id", AsyncMock(return_value="CAP-901234")),
        patch.object(rider_api.rider_profile_repository, "get", AsyncMock(return_value=profile_doc)),
        patch.object(rider_api.rider_delivery_repository, "_orders_for", AsyncMock(return_value=[])),
        patch.object(rider_api, "database", fake_db),
    ):
        pub = await rider_api.get_profile(fake_user)

    assert pub["isOnline"] is False


@pytest.mark.asyncio
async def test_push_location_while_offline_keeps_live_location_offline() -> None:
    fake_user = SimpleNamespace(id="usr-1")
    updates: list[tuple[str, dict, dict]] = []

    async def fake_find_one(coll: str, _query: dict | None = None):
        if coll == "rider_profiles":
            return {"_id": "CAP-901234", "fullName": "Ramesh", "isOnline": False}
        return None

    async def fake_find_many(_coll: str, _query: dict | None = None):
        return []

    async def fake_update(coll: str, query: dict, patch_doc: dict, **_kwargs):
        updates.append((coll, query, patch_doc))
        return patch_doc

    fake_db = SimpleNamespace(
        find_one=AsyncMock(side_effect=fake_find_one),
        find_many=AsyncMock(side_effect=fake_find_many),
        update=AsyncMock(side_effect=fake_update),
    )

    with (
        patch.object(rider_api, "_rider_id", AsyncMock(return_value="CAP-901234")),
        patch.object(rider_api, "database", fake_db),
    ):
        await rider_api.push_location({"lat": 27.806, "lng": 78.645}, fake_user)

    live_loc = next(p for c, _, p in updates if c == "live_locations")
    assert live_loc["isOnline"] is False
    assert live_loc["status"] == "offline"


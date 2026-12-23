"""Regression tests for Partner Store Offline, Timed Break (30m/60m), and Auto-Schedule Engine."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import pytest

from app.models.partner import PartnerProfileResponse
from app.db.partner_repositories import PartnerRepository
from app.services.partner_auto_schedule_engine import IST, PartnerAutoScheduleEngine


class _FakeCol:
    def __init__(self, rows: dict[str, dict]) -> None:
        self.rows = rows


class _FakeDb:
    def __init__(self) -> None:
        self.cols: dict[str, dict[str, dict]] = {}

    async def find_one(self, col: str, query: dict):
        store = self.cols.setdefault(col, {})
        key = str(query.get("_id") or query.get("partnerId") or "")
        doc = store.get(key)
        return dict(doc) if doc else None

    async def find_many(self, col: str, query: dict | None = None):
        store = self.cols.setdefault(col, {})
        return [dict(v) for v in store.values()]

    async def insert(self, col: str, doc: dict):
        store = self.cols.setdefault(col, {})
        key = str(doc.get("_id") or doc.get("partnerId") or "")
        store[key] = dict(doc)
        return dict(doc)

    async def update(self, col: str, query: dict, patch: dict, upsert: bool = False):
        store = self.cols.setdefault(col, {})
        key = str(query.get("_id") or query.get("partnerId") or "")
        cur = store.get(key)
        if cur is None:
            if not upsert:
                return None
            cur = {"_id": key}
        cur.update(dict(patch))
        store[key] = cur
        return dict(cur)


def test_partner_profile_response_preserves_online_and_pause_fields():
    model = PartnerProfileResponse(
        partnerId="prt-2001",
        isOnline=False,
        isStoreOpen=False,
        acceptingNewOrders=False,
        pauseMode="manual",
        pauseReason="Manual Hold",
        autoResumeAt=None,
    )
    dumped = model.model_dump()
    assert dumped["isOnline"] is False
    assert dumped["isStoreOpen"] is False
    assert dumped["pauseMode"] == "manual"
    assert dumped["pauseReason"] == "Manual Hold"


@pytest.mark.asyncio
async def test_manual_offline_never_auto_resumes_in_open_hours_or_next_day(monkeypatch):
    fake_db = _FakeDb()
    repo = PartnerRepository()
    engine = PartnerAutoScheduleEngine()

    monkeypatch.setattr("app.db.partner_repositories.database", fake_db)
    monkeypatch.setattr("app.services.partner_auto_schedule_engine.database", fake_db)
    monkeypatch.setattr("app.services.partner_auto_schedule_engine.partner_repository", repo)

    async def noop_broadcast(**kwargs):
        return None

    monkeypatch.setattr("app.services.socket_service.broadcast_partner_status", noop_broadcast)

    await fake_db.insert("partner_profiles", {"_id": "prt-1", "partnerId": "prt-1", "businessName": "Hub 1", "isOnline": True})
    await fake_db.insert(
        "partner_settings",
        {
            "_id": "prt-1",
            "partnerId": "prt-1",
            "isStoreOpen": True,
            "acceptingNewOrders": True,
            "openingTime": "08:00",
            "closingTime": "21:00",
            "weeklyOff": "None",
            "autoScheduleEnabled": True,
        },
    )

    # Partner turns store manually offline
    await repo.toggle_status("prt-1", False, reason="Manual Hold", pause_mode="manual", source="partner")

    # 2 minutes later during open hours -> must stay offline
    now_open = datetime.now(timezone.utc).astimezone(IST).replace(hour=14, minute=0, second=0, microsecond=0)
    changed_same_day = await engine.evaluate_partner_status("prt-1", now_ist=now_open)
    assert changed_same_day is False
    settings_now = await fake_db.find_one("partner_settings", {"_id": "prt-1"})
    assert settings_now["isStoreOpen"] is False
    assert settings_now["pauseMode"] == "manual"

    # Next day morning during open hours -> Manual Hold MUST STILL stay offline!
    next_morning = now_open + timedelta(days=1)
    changed_next_day = await engine.evaluate_partner_status("prt-1", now_ist=next_morning)
    assert changed_next_day is False
    settings_next = await fake_db.find_one("partner_settings", {"_id": "prt-1"})
    assert settings_next["isStoreOpen"] is False


@pytest.mark.asyncio
@pytest.mark.parametrize("duration_mins", [30, 60])
async def test_timed_break_stays_offline_until_duration_expires(monkeypatch, duration_mins):
    fake_db = _FakeDb()
    repo = PartnerRepository()
    engine = PartnerAutoScheduleEngine()

    monkeypatch.setattr("app.db.partner_repositories.database", fake_db)
    monkeypatch.setattr("app.services.partner_auto_schedule_engine.database", fake_db)
    monkeypatch.setattr("app.services.partner_auto_schedule_engine.partner_repository", repo)

    async def noop_broadcast(**kwargs):
        return None

    monkeypatch.setattr("app.services.socket_service.broadcast_partner_status", noop_broadcast)

    await fake_db.insert("partner_profiles", {"_id": "prt-2", "partnerId": "prt-2", "businessName": "Hub 2", "isOnline": True})
    await fake_db.insert(
        "partner_settings",
        {
            "_id": "prt-2",
            "partnerId": "prt-2",
            "isStoreOpen": True,
            "acceptingNewOrders": True,
            "openingTime": "08:00",
            "closingTime": "21:00",
            "weeklyOff": "None",
            "autoScheduleEnabled": True,
        },
    )

    doc = await repo.toggle_status(
        "prt-2",
        False,
        reason=f"Break ({duration_mins} min)",
        duration_minutes=duration_mins,
        pause_mode="timed",
        source="partner",
    )
    assert doc["isOnline"] is False
    assert doc["pauseMode"] == "timed"
    resume_dt = datetime.fromisoformat(doc["autoResumeAt"].replace("Z", "+00:00")).astimezone(IST)

    # 2 minutes into break -> MUST stay offline
    early_check = resume_dt - timedelta(minutes=duration_mins - 2)
    assert await engine.evaluate_partner_status("prt-2", now_ist=early_check) is False
    assert (await fake_db.find_one("partner_settings", {"_id": "prt-2"}))["isStoreOpen"] is False

    # 1 minute before expiry -> MUST STILL stay offline
    just_before = resume_dt - timedelta(minutes=1)
    assert await engine.evaluate_partner_status("prt-2", now_ist=just_before) is False
    assert (await fake_db.find_one("partner_settings", {"_id": "prt-2"}))["isStoreOpen"] is False

    # After full 30m / 60m duration -> auto-resumes ONLINE cleanly
    after_expiry = resume_dt + timedelta(seconds=5)
    assert await engine.evaluate_partner_status("prt-2", now_ist=after_expiry) is True
    final_settings = await fake_db.find_one("partner_settings", {"_id": "prt-2"})
    final_profile = await fake_db.find_one("partner_profiles", {"_id": "prt-2"})
    assert final_settings["isStoreOpen"] is True
    assert final_settings["pauseMode"] is None
    assert final_settings["autoResumeAt"] is None
    assert final_profile["isOnline"] is True


@pytest.mark.asyncio
async def test_store_online_offline_notifications_suppressed():
    """Verify Partner Notifications tab & unread count exclude Store Online/Offline alerts."""
    from app.db.client import database
    from app.db.notification_repositories import notification_repository

    col = "notifications"
    await database.delete_many(col, {})

    await database.insert(
        col,
        {
            "_id": "ntf-status-1",
            "partnerId": "prt-notif-test",
            "role": "partner",
            "kind": "alert",
            "category": "system",
            "title": "Store is Online — Accepting Orders",
            "description": "Your laundry store is now active.",
            "read": False,
        },
    )
    await database.insert(
        col,
        {
            "_id": "ntf-status-2",
            "partnerId": "prt-notif-test",
            "role": "partner",
            "kind": "alert",
            "category": "store_status",
            "title": "Store Offline / Paused",
            "description": "Manual pause",
            "read": False,
        },
    )
    await database.insert(
        col,
        {
            "_id": "ntf-order-1",
            "partnerId": "prt-notif-test",
            "role": "partner",
            "kind": "order_created",
            "category": "order",
            "title": "New Order #QP-9001 Received",
            "description": "Pickup scheduled",
            "read": False,
        },
    )

    items = await notification_repository.list_for_partner("usr-test", partner_id="prt-notif-test")
    assert len(items) == 1
    assert items[0]["id"] == "ntf-order-1"
    unread = await notification_repository.unread_count_for_partner("usr-test", partner_id="prt-notif-test")
    assert unread == 1


@pytest.mark.asyncio
async def test_manual_hold_never_attaches_timer_or_auto_resumes(monkeypatch):
    """Verify Manual Hold strips stray durationMinutes, clears autoResumeAt, and never auto-opens."""
    from app.api.partner import _parse_pause_inputs

    is_online, reason, duration_minutes, pause_mode = _parse_pause_inputs({
        "isOnline": False,
        "reason": "Manual Hold",
        "pauseMode": "manual",
        "durationMinutes": 30,
    })
    assert is_online is False
    assert reason == "Manual Hold"
    assert pause_mode == "manual"
    assert duration_minutes is None

    fake_db = _FakeDb()
    repo = PartnerRepository()
    engine = PartnerAutoScheduleEngine()

    monkeypatch.setattr("app.db.partner_repositories.database", fake_db)
    monkeypatch.setattr("app.services.partner_auto_schedule_engine.database", fake_db)
    monkeypatch.setattr("app.services.partner_auto_schedule_engine.partner_repository", repo)

    async def noop_broadcast(**kwargs):
        return None

    monkeypatch.setattr("app.services.socket_service.broadcast_partner_status", noop_broadcast)

    await fake_db.insert("partner_profiles", {"_id": "prt-3", "isOnline": True, "isStoreOpen": True})
    await fake_db.insert(
        "partner_settings",
        {
            "_id": "prt-3",
            "partnerId": "prt-3",
            "isStoreOpen": True,
            "openingTime": "08:00",
            "closingTime": "21:00",
            "autoScheduleEnabled": True,
        },
    )

    # First pause for 30 min, then switch to Manual Hold before expiry -> timer must be wiped cleanly
    timed_doc = await repo.toggle_status("prt-3", False, reason="Short Break", duration_minutes=30, pause_mode="timed")
    assert timed_doc["pauseMode"] == "timed"
    assert timed_doc["autoResumeAt"] is not None

    manual_doc = await repo.toggle_status("prt-3", False, reason="Manual Hold", duration_minutes=duration_minutes, pause_mode="manual")
    assert manual_doc["pauseMode"] == "manual"
    assert manual_doc["autoResumeAt"] is None

    # Even if evaluating with a stale timed snapshot from earlier, engine must check fresh DB and NOT auto-open!
    stale_snapshot = {
        "_id": "prt-3",
        "partnerId": "prt-3",
        "isStoreOpen": False,
        "pauseMode": "timed",
        "autoResumeAt": "2020-01-01T00:00:00+00:00",
    }
    assert await engine.evaluate_partner_status("prt-3", settings_doc=stale_snapshot) is False
    assert (await fake_db.find_one("partner_profiles", {"_id": "prt-3"}))["isOnline"] is False


@pytest.mark.asyncio
async def test_partner_approval_syncs_online_status_for_customer_and_partner():
    """Admin approval must unify partner_profiles, partner_settings, and catalog_partners so Customer never sees Offline."""
    import uuid
    from app.db.client import database
    from app.db.admin_repositories import admin_partner_repository
    from app.db.catalog_repositories import catalog

    pid = f"prt-sync-{uuid.uuid4().hex[:8]}"
    await database.insert(
        "partner_profiles",
        {
            "_id": pid,
            "partnerId": pid,
            "businessName": "Sync Cleaners",
            "city": "Kasganj",
            "pan": "ABCDE1234F",
            "status": "under_verification",
            "isVerified": False,
            "isOnline": False,
            "isStoreOpen": False,
        },
    )
    await database.insert(
        "partner_settings",
        {
            "_id": pid,
            "partnerId": pid,
            "isStoreOpen": False,
            "acceptingNewOrders": False,
            "openingTime": "00:00",
            "closingTime": "23:59",
            "weeklyOff": "None",
            "autoScheduleEnabled": False,
        },
    )

    try:
        res = await admin_partner_repository.approve(pid, "adm-test-sync")
        assert res["ok"] is True

        prof = await database.find_one("partner_profiles", {"_id": pid})
        sett = await database.find_one("partner_settings", {"_id": pid})
        cat = await database.find_one("catalog_partners", {"_id": pid})
        assert prof["isOnline"] is True
        assert prof["isStoreOpen"] is True
        assert prof["isOpen"] is True
        assert sett["isStoreOpen"] is True
        assert cat["isOnline"] is True
        assert cat["isOpen"] is True
        assert cat["status"] == "open"

        cards = await catalog.partner_cards()
        match = next((c for c in cards if c.id == pid), None)
        assert match is not None
        assert match.open is True
        assert match.status == "open"
    finally:
        await database.delete("partner_profiles", {"_id": pid})
        await database.delete("partner_settings", {"_id": pid})
        await database.delete("catalog_partners", {"_id": pid})
        await database.delete("partners", {"_id": pid})
        await database.delete("admin_partners", {"_id": pid})
        await database.delete("partner_verifications", {"partnerId": pid})


@pytest.mark.asyncio
async def test_split_brain_profile_and_settings_self_heals_without_toggle():
    """Legacy split-brain (profile.isOnline=False while settings.isStoreOpen=True) self-heals on profile/schedule read."""
    import uuid
    from app.db.client import database
    from app.db.partner_repositories import partner_repository
    from app.db.catalog_repositories import catalog

    pid = f"prt-heal-{uuid.uuid4().hex[:8]}"
    await database.insert(
        "partner_profiles",
        {
            "_id": pid,
            "partnerId": pid,
            "businessName": "Heal Cleaners",
            "city": "Kasganj",
            "status": "active",
            "isVerified": True,
            "isOnline": False,
            "isStoreOpen": False,
        },
    )
    await database.insert(
        "partner_settings",
        {
            "_id": pid,
            "partnerId": pid,
            "isStoreOpen": True,
            "acceptingNewOrders": True,
            "autoScheduleEnabled": False,
            "manualOverride": False,
        },
    )

    try:
        prof = await partner_repository.profile(pid)
        assert prof["isOnline"] is True
        assert prof["isStoreOpen"] is True

        cat = await database.find_one("catalog_partners", {"_id": pid})
        assert cat is not None
        assert cat["isOnline"] is True
        assert cat["isOpen"] is True

        cards = await catalog.partner_cards()
        match = next((c for c in cards if c.id == pid), None)
        assert match is not None
        assert match.open is True
    finally:
        await database.delete("partner_profiles", {"_id": pid})
        await database.delete("partner_settings", {"_id": pid})
        await database.delete("catalog_partners", {"_id": pid})
        await database.delete("partners", {"_id": pid})

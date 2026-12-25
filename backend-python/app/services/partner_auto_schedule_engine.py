"""QuickPress Partner Auto Online / Offline Schedule Engine.

Automates store operating hours based on partner's configured registration timings:
- Auto Online at scheduled opening time (e.g. 08:00 AM)
- Auto Offline at scheduled closing time (e.g. 09:00 PM)
- Auto Offline on scheduled weekly off days (e.g. Sunday)
- Full support for Manual Override: If a partner manually switches Offline in the
  middle of the day (for maintenance, break, personal errands), the engine
  strictly respects the partner's manual choice and DOES NOT forcefully turn them
  online until either:
    1. The partner manually turns store back online, OR
    2. The partner clicks 'Resume Auto Schedule', OR
    3. The next business day's scheduled opening time arrives.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.core.async_locks import LoopScopedLock
from app.db.client import database
from app.db.partner_repositories import PROFILES, SETTINGS, partner_repository
from app.services.socket_service import broadcast_partner_status

logger = logging.getLogger(__name__)

# Indian Standard Time (UTC+05:30) is the national operating timezone for QuickPress
IST = timezone(timedelta(hours=5, minutes=30))


def get_current_ist() -> datetime:
    """Return current datetime converted to Indian Standard Time."""
    return datetime.now(timezone.utc).astimezone(IST)


def calculate_schedule_window(
    opening_time: str,
    closing_time: str,
    weekly_off: str = "None",
    now_ist: Optional[datetime] = None,
) -> Tuple[bool, str, str]:
    """
    Evaluates whether current IST time is within operating hours.
    Returns:
        (is_open: bool, status_text: str, next_transition: str)
    """
    current_now = now_ist if now_ist is not None else get_current_ist()
    current_day = current_now.strftime("%A")  # e.g. "Friday"
    current_hm = current_now.strftime("%H:%M")  # e.g. "10:45"
    today_date = current_now.strftime("%Y-%m-%d")

    clean_off = (weekly_off or "None").strip()
    is_weekly_off = clean_off.lower() != "none" and clean_off.lower() == current_day.lower()

    if is_weekly_off:
        return (
            False,
            f"Closed for Weekly Off ({clean_off})",
            f"Opens tomorrow at {opening_time}",
        )

    open_hm = opening_time.strip() if opening_time else "08:00"
    close_hm = closing_time.strip() if closing_time else "21:00"

    try:
        if open_hm <= close_hm:
            # Standard single-day window (e.g. 08:00 to 21:00)
            if open_hm <= current_hm < close_hm:
                return (
                    True,
                    f"Open (Operating {open_hm} – {close_hm})",
                    f"Closes today at {close_hm}",
                )
            elif current_hm < open_hm:
                return (
                    False,
                    f"Closed (Opens at {open_hm})",
                    f"Opens today at {open_hm}",
                )
            else:
                return (
                    False,
                    f"Closed (Closed at {close_hm})",
                    f"Opens tomorrow at {open_hm}",
                )
        else:
            # Overnight shift (e.g. 20:00 to 04:00)
            if current_hm >= open_hm or current_hm < close_hm:
                return (
                    True,
                    f"Open (Overnight {open_hm} – {close_hm})",
                    f"Closes at {close_hm}",
                )
            else:
                return (
                    False,
                    f"Closed (Opens at {open_hm})",
                    f"Opens today at {open_hm}",
                )
    except Exception as err:
        logger.warning("Error calculating schedule window: %s", err)
        return True, "Open (Standard Schedule)", ""


class PartnerAutoScheduleEngine:
    def __init__(self) -> None:
        self._running = False
        self._task: Optional[asyncio.Task] = None
        self._lock = LoopScopedLock()

    def start(self, interval_seconds: int = 20) -> None:
        """Start the background partner auto online/offline ticker."""
        if self._running and self._task and not self._task.done():
            return
        self._running = True
        self._task = asyncio.create_task(self._ticker_loop(interval_seconds))
        logger.info(
            "⏰ Partner Auto Online/Offline Engine started (interval=%ds)", interval_seconds
        )

    def stop(self) -> None:
        """Stop the background auto schedule worker."""
        self._running = False
        if self._task and not self._task.done():
            self._task.cancel()
            logger.info("⏰ Partner Auto Online/Offline Engine stopped")

    async def _ticker_loop(self, interval_seconds: int) -> None:
        """Periodic loop scanning partner operating schedules."""
        while self._running:
            try:
                await self.evaluate_all_active_partners(use_cache=True)
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.error("Error in Partner Auto Schedule Engine loop: %s", exc, exc_info=True)
            await asyncio.sleep(interval_seconds)

    async def evaluate_all_active_partners(self, use_cache: bool = False) -> int:
        """Scan all partner stores and transition them according to scheduled hours & overrides."""
        async with self._lock:
            settings_list: Optional[List[Dict[str, Any]]] = None
            cache_key = "partner_schedule:all_settings"
            if use_cache:
                try:
                    from app.core.redis_cache import hybrid_cache
                    cached = await hybrid_cache.get(cache_key)
                    if isinstance(cached, list):
                        settings_list = cached
                except Exception:
                    settings_list = None

            if settings_list is None:
                try:
                    # Find all partners with settings
                    settings_list = await database.find_many(SETTINGS, {})
                    if use_cache:
                        try:
                            from app.core.redis_cache import hybrid_cache
                            await hybrid_cache.set(cache_key, settings_list, ttl_seconds=120)
                        except Exception:
                            pass
                except Exception as err:
                    logger.error("Failed to query partner_settings: %s", err)
                    return 0

            profiles_map: Dict[str, Dict[str, Any]] = {}
            catalog_map: Dict[str, Dict[str, Any]] = {}
            try:
                all_profiles, all_catalog = await asyncio.gather(
                    database.find_many(PROFILES, {}),
                    database.find_many("catalog_partners", {}),
                )
                for p in all_profiles:
                    if isinstance(p, dict):
                        for k in (p.get("_id"), p.get("partnerId")):
                            if k:
                                profiles_map[str(k)] = p
                for c in all_catalog:
                    if isinstance(c, dict):
                        for k in (c.get("_id"), c.get("partnerId"), c.get("id")):
                            if k:
                                catalog_map[str(k)] = c
            except Exception as map_err:
                logger.debug("Could not prefetch partner profiles/catalog for schedule reconciliation: %s", map_err)

            transitions_count = 0
            for doc in settings_list:
                try:
                    partner_id = str(doc.get("partnerId") or doc.get("_id"))
                    if not partner_id:
                        continue
                    changed = await self.evaluate_partner_status(
                        partner_id,
                        doc,
                        profile_doc=profiles_map.get(partner_id),
                        catalog_doc=catalog_map.get(partner_id),
                    )
                    if changed:
                        transitions_count += 1
                except Exception as p_err:
                    logger.debug("Error evaluating partner %s: %s", doc.get("_id"), p_err)

            if transitions_count > 0 and use_cache:
                try:
                    from app.core.redis_cache import hybrid_cache
                    await hybrid_cache.delete(cache_key)
                except Exception:
                    pass

            return transitions_count

    async def evaluate_partner_status(
        self,
        partner_id: str,
        settings_doc: Optional[Dict[str, Any]] = None,
        now_ist: Optional[datetime] = None,
        profile_doc: Optional[Dict[str, Any]] = None,
        catalog_doc: Optional[Dict[str, Any]] = None,
    ) -> bool:
        """
        Evaluates a single partner's operational status against their schedule.
        Returns True if a status transition or cross-collection reconciliation was performed.
        """
        if settings_doc is None:
            settings_doc = await database.find_one(SETTINGS, {"_id": partner_id}) or {}

        # Never auto-open partners that are still pending verification, rejected, suspended, or blocked
        if isinstance(profile_doc, dict):
            prof_status = str(profile_doc.get("status") or "").strip().lower()
            is_verified = bool(
                profile_doc.get("isVerified")
                or profile_doc.get("isApproved")
                or prof_status in ("active", "approved")
            )
            if (
                prof_status in ("under_verification", "pending", "pending_verification", "rejected", "suspended", "blocked", "inactive")
                or not is_verified
            ):
                if (
                    settings_doc.get("isStoreOpen")
                    or profile_doc.get("isOnline")
                    or (isinstance(catalog_doc, dict) and (catalog_doc.get("isOnline") or catalog_doc.get("isOpen")))
                ):
                    await partner_repository.toggle_status(
                        partner_id, False, reason="Store pending or inactive", source="auto_schedule"
                    )
                    return True
                return False

        # 0. Check explicit timed break (`pauseMode == "timed"` + `autoResumeAt`)
        pause_mode = str(settings_doc.get("pauseMode") or "").strip().lower()
        auto_resume_raw = settings_doc.get("autoResumeAt")
        current_store_open = bool(settings_doc.get("isStoreOpen", True))
        if not current_store_open and pause_mode == "timed" and auto_resume_raw:
            try:
                resume_dt = datetime.fromisoformat(str(auto_resume_raw).replace("Z", "+00:00"))
                if resume_dt.tzinfo is None:
                    resume_dt = resume_dt.replace(tzinfo=timezone.utc)
                now_utc = (
                    now_ist.astimezone(timezone.utc)
                    if now_ist is not None
                    else datetime.now(timezone.utc)
                )
                if now_utc < resume_dt:
                    # Break still active — keep strictly offline!
                    return False

                # Re-verify latest DB settings before auto-resuming in case partner switched to Manual Hold
                fresh_doc = await database.find_one(SETTINGS, {"_id": partner_id}) or settings_doc
                fresh_mode = str(fresh_doc.get("pauseMode") or "").strip().lower()
                if bool(fresh_doc.get("isStoreOpen", True)) or fresh_mode != "timed":
                    return False

                # Timed break finished -> bring store back online cleanly
                await partner_repository.toggle_status(
                    partner_id,
                    True,
                    reason="Scheduled timed break ended",
                    source="auto_schedule",
                )
                logger.info("⏰ Partner %s timed break expired; store auto-resumed ONLINE.", partner_id)
                return True
            except Exception as parse_err:
                logger.warning("Invalid autoResumeAt '%s' for %s: %s", auto_resume_raw, partner_id, parse_err)
                return False

        # 1. Check if auto scheduling is enabled (default True)
        auto_enabled = bool(settings_doc.get("autoScheduleEnabled", True))
        if not auto_enabled:
            return False

        opening_time = str(settings_doc.get("openingTime") or "08:00")
        closing_time = str(settings_doc.get("closingTime") or "21:00")
        weekly_off = str(settings_doc.get("weeklyOff") or "None")

        current_ist = now_ist if now_ist is not None else get_current_ist()
        today_date_str = current_ist.strftime("%Y-%m-%d")

        # 2. Check scheduled window
        is_scheduled_open, status_text, next_trans = calculate_schedule_window(
            opening_time, closing_time, weekly_off, now_ist=current_ist
        )

        # 3. Check Manual Override & Pause Modes:
        has_manual_override = bool(settings_doc.get("manualOverride", False))
        override_action = settings_doc.get("manualOverrideAction")  # "offline" or "online"
        override_date = settings_doc.get("manualOverrideDate")

        # Permanent manual hold: NEVER auto-open regardless of schedule or midnight rollover!
        if not current_store_open and (
            pause_mode == "manual"
            or (has_manual_override and override_action == "offline" and pause_mode != "closing_today")
        ):
            if settings_doc.get("scheduleStatusText") != "Manually Paused (Offline)":
                await database.update(
                    SETTINGS,
                    {"_id": partner_id},
                    {
                        "scheduleStatusText": "Manually Paused (Offline)",
                        "nextScheduledTransition": "Stays offline until you switch Live",
                    },
                )
            return False

        if has_manual_override:
            if override_action == "offline" and override_date == today_date_str and is_scheduled_open:
                if settings_doc.get("scheduleStatusText") != "Closed for Today":
                    await database.update(
                        SETTINGS,
                        {"_id": partner_id},
                        {
                            "scheduleStatusText": "Closed for Today",
                            "nextScheduledTransition": f"Resumes auto-schedule tomorrow at {opening_time}",
                        },
                    )
                return False

            if override_action == "online" and current_store_open:
                within_recent_grace = False
                raw_override_at = settings_doc.get("manualOverrideAt")
                if raw_override_at:
                    try:
                        ov_dt = datetime.fromisoformat(str(raw_override_at).replace("Z", "+00:00"))
                        if ov_dt.tzinfo is None:
                            ov_dt = ov_dt.replace(tzinfo=timezone.utc)
                        now_utc = (
                            current_ist.astimezone(timezone.utc)
                            if now_ist is not None
                            else datetime.now(timezone.utc)
                        )
                        within_recent_grace = (now_utc - ov_dt) < timedelta(hours=2)
                    except Exception:
                        within_recent_grace = False

                if not is_scheduled_open and (override_date == today_date_str or within_recent_grace):
                    if settings_doc.get("scheduleStatusText") != "Live (Manual Override)":
                        await database.update(
                            SETTINGS,
                            {"_id": partner_id},
                            {
                                "scheduleStatusText": "Live (Manual Override)",
                                "nextScheduledTransition": "Stays live until you close or next schedule cycle",
                            },
                        )
                    return False

                if is_scheduled_open:
                    # Scheduled operating hours have begun; hand control back cleanly to normal schedule
                    await database.update(
                        SETTINGS,
                        {"_id": partner_id},
                        {
                            "manualOverride": False,
                            "manualOverrideAction": None,
                            "manualOverrideDate": None,
                            "manualOverrideAt": None,
                            "pauseMode": None,
                        },
                    )
                    has_manual_override = False

        # Clear "closing_today" or stale override once the day rolls over
        if has_manual_override and override_date != today_date_str:
            await database.update(
                SETTINGS,
                {"_id": partner_id},
                {
                    "manualOverride": False,
                    "manualOverrideAction": None,
                    "manualOverrideDate": None,
                    "manualOverrideAt": None,
                    "pauseMode": None,
                },
            )

        # 4. Determine target state
        target_open = is_scheduled_open

        # If already in the target state, ensure status text AND cross-collection flags are synced
        if current_store_open == target_open:
            if (
                settings_doc.get("scheduleStatusText") != status_text
                or settings_doc.get("nextScheduledTransition") != next_trans
                or settings_doc.get("isOpen") is not target_open
            ):
                await database.update(
                    SETTINGS,
                    {"_id": partner_id},
                    {
                        "isOpen": target_open,
                        "scheduleStatusText": status_text,
                        "nextScheduledTransition": next_trans,
                    },
                )
            if isinstance(profile_doc, dict):
                drift_detected = (
                    profile_doc.get("isOnline") is not target_open
                    or profile_doc.get("isStoreOpen") is not target_open
                    or profile_doc.get("isOpen") is not target_open
                    or not isinstance(catalog_doc, dict)
                    or catalog_doc.get("isOnline") is not target_open
                    or catalog_doc.get("isOpen") is not target_open
                    or catalog_doc.get("status") != ("open" if target_open else "closed")
                )
                if drift_detected:
                    await partner_repository.toggle_status(
                        partner_id,
                        target_open,
                        reason="Cross-collection status sync",
                        source="auto_schedule",
                    )
                    return True
            return False

        # 5. Perform automatic transition!
        now_iso = datetime.now(timezone.utc).isoformat()
        reason = (
            f"Auto Online at {opening_time} (Schedule Window: {opening_time} – {closing_time})"
            if target_open
            else f"Auto Offline at {closing_time} (Schedule Window: {opening_time} – {closing_time})"
        )

        # Update partner settings with status text & timestamp
        await database.update(
            SETTINGS,
            {"_id": partner_id},
            {
                "isStoreOpen": target_open,
                "acceptingNewOrders": target_open,
                "scheduleStatusText": status_text,
                "nextScheduledTransition": next_trans,
                "lastAutoTransitionAt": now_iso,
                "lastAutoTransitionReason": reason,
                "updatedAt": now_iso,
            },
            upsert=True,
        )

        # Sync across partner collections (profiles, catalog_partners, live_locations)
        await partner_repository.toggle_status(partner_id, target_open, source="auto_schedule")

        # Log to Partner Audit Trail
        from app.services.partner_activity_logger import log_partner_activity

        asyncio.create_task(
            log_partner_activity(
                partner_id=partner_id,
                category="store_status",
                event="STORE_AUTO_SCHEDULE_TRIGGERED",
                title=f"Store Automatically {'Opened' if target_open else 'Closed'}",
                description=reason,
                actor="QuickPress Auto-Schedule Engine",
                tone="success" if target_open else "neutral",
                metadata={
                    "openingTime": opening_time,
                    "closingTime": closing_time,
                    "weeklyOff": weekly_off,
                    "isStoreOpen": target_open,
                    "trigger": "scheduled_timer",
                },
            )
        )

        logger.info(
            "⏰ Partner %s auto transitioned to %s: %s",
            partner_id,
            "ONLINE" if target_open else "OFFLINE",
            reason,
        )
        return True


# Global singleton instance
partner_auto_schedule_engine = PartnerAutoScheduleEngine()

/**
 * Automatic QuickPress token refresh.
 *
 * The transport already retries a single 401 after rotating the JWT. This
 * module keeps the access token *ahead* of expiry so screens never see the
 * 401 at all:
 *
 *   • schedules a refresh ~2 minutes before `expiresAt` (chunked safely below
 *     the 32-bit `setTimeout` max delay of ~24.85 days so long-lived 30-day
 *     tokens never integer-overflow into an immediate refresh loop)
 *   • refreshes when the tab regains focus near expiry
 *   • refreshes when the device comes back online near expiry
 *
 * Firebase remains the identity provider — refresh only rotates the QuickPress
 * JWT pair issued by FastAPI (POST /api/auth/refresh).
 */

import type { AccountRole } from "@/shared/types";

import { refreshSession } from "./auth-service";
import { readSession, sessionExpiresAt, subscribeSession } from "./session-store";

const EARLY_MS = 2 * 60 * 1000; // refresh 2 minutes before expiry
const MIN_DELAY_MS = 5 * 1000;
const MAX_TIMER_CHUNK_MS = 12 * 60 * 60 * 1000; // 12h chunk prevents 32-bit setTimeout overflow
const MIN_REFRESH_COOLDOWN_MS = 60 * 1000;

/**
 * Start the refresh loop for one role. Returns a stop function; safe to call
 * on the server (no-op) and safe to call more than once.
 */
export function startSessionAutoRefresh(role: AccountRole): () => void {
  if (typeof window === "undefined") return () => {};

  let timer: number | null = null;
  let stopped = false;
  let running = false;
  let lastAttemptAt = 0;

  const clear = () => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
  };

  const isRefreshDue = () => {
    const expiresAt = sessionExpiresAt(role);
    return expiresAt !== null && expiresAt - EARLY_MS <= Date.now();
  };

  const refreshNow = async () => {
    if (stopped || running || !readSession(role)) return;
    if (!isRefreshDue()) {
      schedule();
      return;
    }
    const now = Date.now();
    if (now - lastAttemptAt < MIN_REFRESH_COOLDOWN_MS) {
      schedule();
      return;
    }
    lastAttemptAt = now;
    running = true;
    try {
      await refreshSession(role);
    } catch {
      /* offline / revoked — the transport 401 path handles the fallback */
    } finally {
      running = false;
      schedule();
    }
  };

  const schedule = () => {
    clear();
    if (stopped || !readSession(role)) return;
    const expiresAt = sessionExpiresAt(role);
    if (expiresAt === null) return;
    const rawRemaining = expiresAt - EARLY_MS - Date.now();
    if (rawRemaining > MAX_TIMER_CHUNK_MS) {
      // Sleep in 12h chunks so 30-day tokens never overflow 32-bit setTimeout (~24.8 days)
      timer = window.setTimeout(schedule, MAX_TIMER_CHUNK_MS);
      return;
    }
    const sinceLast = Date.now() - lastAttemptAt;
    const cooldownWait = sinceLast < MIN_REFRESH_COOLDOWN_MS ? MIN_REFRESH_COOLDOWN_MS - sinceLast : 0;
    const delay = Math.max(MIN_DELAY_MS, rawRemaining, cooldownWait);
    timer = window.setTimeout(() => void refreshNow(), delay);
  };

  const onVisible = () => {
    if (document.visibilityState !== "visible") return;
    if (isRefreshDue()) void refreshNow();
    else schedule();
  };

  const onOnline = () => onVisible();

  const unsubscribe = subscribeSession(schedule);
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("online", onOnline);

  let removeCapacitorListener: (() => void) | undefined;
  if (typeof window !== "undefined") {
    import("@capacitor/app")
      .then(({ App }) => {
        if (stopped) return;
        const handle = App.addListener("appStateChange", ({ isActive }) => {
          if (isActive) onVisible();
        });
        removeCapacitorListener = () => {
          handle.then((h) => h.remove()).catch(() => {});
        };
      })
      .catch(() => {});
  }

  schedule();

  return () => {
    stopped = true;
    clear();
    unsubscribe();
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("online", onOnline);
    removeCapacitorListener?.();
  };
}

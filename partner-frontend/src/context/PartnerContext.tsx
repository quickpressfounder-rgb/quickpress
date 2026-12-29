import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import type { PartnerSession } from "@/shared/types/partner";
import {
  getStoredPartnerSession,
  logout as logoutPartner,
  restorePartnerSession,
  startPartnerAutoRefresh,
} from "@/api/partner/partner-auth-api";
import {
  toggleStoreStatus,
  fetchBusinessSettings,
  fetchPartnerProfile,
  getCachedPartnerProfile,
  type ToggleStoreStatusOptions,
} from "@/api/partner/partner-profile-api";
import { initPartnerSocket, subscribePartnerStatus } from "@/lib/partner-socket";
import { clearSession, hasActiveSessionToken, readSession, writeSession } from "@/api/core/session-store";
import { clearRestrictionNotice } from "@/api/core/account-restriction";
import { isOperationalRoute, usePartnerOperationalSession } from "@/lib/auth-guard";
import { syncStoreStatusNotification } from "@/lib/order-alarm";
import { playPartnerOrderChime } from "@/lib/partner-order-alert-sound";
import { syncPartnerFcmTokenWithIdentity } from "@/api/core/native-push";

type PartnerContextValue = {
  session: PartnerSession | null;
  phone: string;
  isOnline: boolean;
  isStoreOpen: boolean;
  pauseMode: string | null;
  pauseReason: string | null;
  autoResumeAt: string | null;
  remainingSeconds: number;
  countdownLabel: string | null;
  /** True while the stored Firebase + JWT session is being restored on boot. */
  hydrating: boolean;
  setPhone: (phone: string) => void;
  setOnline: (next: boolean, options?: ToggleStoreStatusOptions) => Promise<void>;
  toggleOnline: () => Promise<void>;
  signIn: (session: PartnerSession) => void;
  signOut: () => void;
};

const PENDING_PHONE_KEY = "qp.partner.pendingPhone";
const ONLINE_STORAGE_KEY = "qp.partner.isOnline";
const PAUSE_MODE_STORAGE_KEY = "qp_partner_pause_mode_v1";
const AUTO_RESUME_STORAGE_KEY = "qp_store_auto_resume_at";

function formatCountdownClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const remSecs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(remSecs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(remSecs).padStart(2, "0")}`;
}

function computeRemainingSeconds(online: boolean, mode: string | null, targetIso: string | null): number {
  if (online || mode !== "timed" || !targetIso) return 0;
  const targetMs = new Date(targetIso).getTime();
  if (!Number.isFinite(targetMs)) return 0;
  return Math.max(0, Math.ceil((targetMs - Date.now()) / 1000));
}

function persistPauseStorage(online: boolean, mode: string | null, resumeAt: string | null) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ONLINE_STORAGE_KEY, online ? "1" : "0");
    if (!online && mode) {
      window.localStorage.setItem(PAUSE_MODE_STORAGE_KEY, mode);
    } else {
      window.localStorage.removeItem(PAUSE_MODE_STORAGE_KEY);
    }
    if (!online && mode === "timed" && resumeAt) {
      window.localStorage.setItem(AUTO_RESUME_STORAGE_KEY, resumeAt);
    } else {
      window.localStorage.removeItem(AUTO_RESUME_STORAGE_KEY);
    }
  } catch {}
}

function getStoredPhone(): string {
  if (typeof window === "undefined") return "";
  return (
    window.sessionStorage.getItem(PENDING_PHONE_KEY) ||
    window.localStorage.getItem(PENDING_PHONE_KEY) ||
    window.localStorage.getItem("qp.partner.rememberedPhone") ||
    ""
  );
}

const PartnerContext = createContext<PartnerContextValue | null>(null);

export function PartnerProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<PartnerSession | null>(null);
  const { active: isOperationalSessionActive, sessionRevision, pathname } = usePartnerOperationalSession();
  const [phone, setPhoneState] = useState("");
  const [hydrating, setHydrating] = useState(true);
  const [isOnline, setIsOnlineState] = useState<boolean>(false);
  const [pauseMode, setPauseMode] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const onlineStored = window.localStorage.getItem(ONLINE_STORAGE_KEY);
      if (onlineStored !== "0") return null;
      return window.localStorage.getItem(PAUSE_MODE_STORAGE_KEY) || "manual";
    } catch {
      return null;
    }
  });
  const [pauseReason, setPauseReason] = useState<string | null>(null);
  const [autoResumeAt, setAutoResumeAt] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const onlineStored = window.localStorage.getItem(ONLINE_STORAGE_KEY);
      const modeStored = window.localStorage.getItem(PAUSE_MODE_STORAGE_KEY);
      if (onlineStored !== "0" || modeStored !== "timed") return null;
      return window.localStorage.getItem(AUTO_RESUME_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [remainingSeconds, setRemainingSeconds] = useState<number>(() =>
    computeRemainingSeconds(isOnline, pauseMode, autoResumeAt),
  );

  const setPhone = useCallback((newPhone: string) => {
    setPhoneState(newPhone);
    if (typeof window !== "undefined") {
      if (newPhone) {
        window.sessionStorage.setItem(PENDING_PHONE_KEY, newPhone);
        window.localStorage.setItem(PENDING_PHONE_KEY, newPhone);
      } else {
        window.sessionStorage.removeItem(PENDING_PHONE_KEY);
        window.localStorage.removeItem(PENDING_PHONE_KEY);
      }
    }
  }, []);

  // Auto login: stored QuickPress JWT + live Firebase user → signed in.
  useEffect(() => {
    let active = true;

    // Synchronize stored session immediately so UI renders in 0ms; validate Firebase/JWT silently in background
    const initialSession = getStoredPartnerSession();
    if (initialSession) {
      setSession(initialSession);
      setPhoneState(initialSession.phone || "");
      setHydrating(false);
    } else {
      const ph = getStoredPhone();
      if (ph) setPhoneState(ph);
    }

    if (typeof window !== "undefined") {
      const stored = window.localStorage.getItem(ONLINE_STORAGE_KEY);
      if (stored !== null) setIsOnlineState(stored === "1");
    }

    void restorePartnerSession()
      .then((restored) => {
        if (!active) return;
        if (restored) {
          setSession(restored);
          setPhone(restored.phone || "");
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active && !initialSession) setHydrating(false);
      });
    return () => {
      active = false;
    };
  }, [setPhone]);

  // Sync real store status & break schedule from backend (reconciled profile + settings)
  useEffect(() => {
    const activeToken = hasActiveSessionToken("partner");
    if (!isOperationalRoute() || (!session && !activeToken) || !activeToken) return;
    let active = true;
    void Promise.allSettled([fetchPartnerProfile(), fetchBusinessSettings()])
      .then(([profRes, settingsRes]) => {
        if (!active) return;
        const prof = profRes.status === "fulfilled" ? profRes.value : null;
        const settings = settingsRes.status === "fulfilled" ? settingsRes.value : null;
        if (!prof && !settings) return;
        const profileOnline = prof ? (prof.isOnline ?? prof.isStoreOpen) : undefined;
        const settingsOpen = settings ? settings.isStoreOpen : undefined;
        // Skip overwriting an explicit local toggle within the last 4 seconds
        if (Date.now() - lastLocalToggleAtRef.current < 4000) return;
        const online =
          profileOnline !== undefined
            ? Boolean(profileOnline)
            : Boolean(settingsOpen ?? false);
        const nextPauseMode = online ? null : (prof?.pauseMode ?? "manual");
        const nextAutoResume = !online && nextPauseMode === "timed" ? (prof?.autoResumeAt ?? null) : null;
        setIsOnlineState(online);
        setPauseMode(nextPauseMode);
        setPauseReason(online ? null : (prof?.pauseReason ?? null));
        setAutoResumeAt(nextAutoResume);
        setRemainingSeconds(computeRemainingSeconds(online, nextPauseMode, nextAutoResume));
        persistPauseStorage(online, nextPauseMode, nextAutoResume);
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [session, isOperationalSessionActive, sessionRevision, pathname]);

  // Realtime Socket.IO listener for store status
  useEffect(() => {
    const activeToken = hasActiveSessionToken("partner");
    if (typeof window === "undefined" || !isOperationalRoute() || (!session && !activeToken) || !activeToken) return;
    initPartnerSocket();
    const unsub = subscribePartnerStatus((data) => {
      const incomingPid = String(data?.partnerId || data?.id || "").trim().replace(/^prt-/i, "").toUpperCase();
      const cached = getCachedPartnerProfile();
      const knownIds = [
        session?.partnerId,
        (session as any)?.account?.linkedId,
        (session as any)?.account?.partnerId,
        cached?.partnerId,
        typeof window !== "undefined" ? window.localStorage.getItem("qp_partner_id") : "",
      ]
        .map((v) => String(v || "").trim().replace(/^prt-/i, "").toUpperCase())
        .filter(Boolean);

      // Strictly ignore status events belonging to any other Partner store
      if (!incomingPid || (knownIds.length > 0 && !knownIds.includes(incomingPid))) {
        return;
      }

      if (data && typeof data.isOnline === "boolean") {
        const online = data.isOnline;
        const nextPauseMode = online ? null : (data.pauseMode ?? "manual");
        const nextAutoResume = !online && nextPauseMode === "timed" ? (data.autoResumeAt ?? null) : null;
        setIsOnlineState(online);
        setPauseMode(nextPauseMode);
        setPauseReason(online ? null : (data.pauseReason ?? null));
        setAutoResumeAt(nextAutoResume);
        setRemainingSeconds(computeRemainingSeconds(online, nextPauseMode, nextAutoResume));
        persistPauseStorage(online, nextPauseMode, nextAutoResume);
      }
    });
    return unsub;
  }, [session, isOperationalSessionActive, sessionRevision, pathname]);

  // Listen to custom cross-window / cross-screen store status events
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleCustomStatus = (e: any) => {
      if (e?.detail && typeof e.detail.isOnline === "boolean") {
        const online = e.detail.isOnline;
        const nextMode = online ? null : (e.detail.pauseMode ?? null);
        const nextResume = !online && nextMode === "timed" ? (e.detail.autoResumeAt ?? null) : null;
        setIsOnlineState(online);
        if ("pauseMode" in e.detail) setPauseMode(nextMode);
        if ("pauseReason" in e.detail) setPauseReason(online ? null : (e.detail.pauseReason ?? null));
        if ("autoResumeAt" in e.detail || nextMode !== "timed") {
          setAutoResumeAt(nextResume);
          setRemainingSeconds(computeRemainingSeconds(online, nextMode, nextResume));
        }
      }
    };
    window.addEventListener("qp:partner-status-updated", handleCustomStatus);
    return () => window.removeEventListener("qp:partner-status-updated", handleCustomStatus);
  }, []);

  const activeToggleAbortRef = useRef<AbortController | null>(null);
  const lastLocalToggleAtRef = useRef<number>(0);

  const setOnline = useCallback(async (next: boolean, options?: ToggleStoreStatusOptions) => {
    lastLocalToggleAtRef.current = Date.now();
    const mins = !next && options?.durationMinutes && options.durationMinutes > 0 ? options.durationMinutes : undefined;
    const effPauseMode = next ? null : (mins ? "timed" : (options?.pauseMode ?? "manual"));
    const effReason = next ? null : (options?.reason ?? (effPauseMode === "closing_today" ? "Closing for Today" : "Manual Hold"));
    const effAutoResume = !next && mins ? new Date(Date.now() + mins * 60000).toISOString() : null;

    // 1. Instant optimistic state update (< 1ms) + Play Alerts On chime & haptic vibration on ON/OFF
    setIsOnlineState(next);
    setPauseMode(effPauseMode);
    setPauseReason(effReason);
    setAutoResumeAt(effAutoResume);
    setRemainingSeconds(computeRemainingSeconds(next, effPauseMode, effAutoResume));
    syncStoreStatusNotification(next);
    if (typeof window !== "undefined") {
      try {
        playPartnerOrderChime();
      } catch {}
    }
    if (typeof window !== "undefined") {
      try {
        persistPauseStorage(next, effPauseMode, effAutoResume);
        window.dispatchEvent(
          new CustomEvent("qp:partner-status-updated", {
            detail: {
              isOnline: next,
              pauseMode: effPauseMode,
              pauseReason: effReason,
              autoResumeAt: effAutoResume,
            },
          }),
        );
      } catch {}
    }

    // 2. Abort prior in-flight toggle if user clicked rapidly
    if (activeToggleAbortRef.current) {
      activeToggleAbortRef.current.abort();
    }
    const controller = new AbortController();
    activeToggleAbortRef.current = controller;

    // 3. Server persistence (sets manualOverride + pauseMode + autoResumeAt in DB)
    try {
      const updated = await toggleStoreStatus(next, controller.signal, {
        ...options,
        ...(effPauseMode ? { pauseMode: effPauseMode } : {}),
        ...(effReason ? { reason: effReason } : {}),
      });
      if (controller.signal.aborted) return;
      const serverOnline = updated.isOnline ?? updated.isStoreOpen ?? next;
      const serverMode = serverOnline ? null : (updated.pauseMode ?? effPauseMode);
      const serverResume = !serverOnline && serverMode === "timed" ? (updated.autoResumeAt ?? effAutoResume) : null;
      setIsOnlineState(serverOnline);
      setPauseMode(serverMode);
      setPauseReason(serverOnline ? null : (updated.pauseReason ?? effReason));
      setAutoResumeAt(serverResume);
      setRemainingSeconds(computeRemainingSeconds(serverOnline, serverMode, serverResume));
      persistPauseStorage(serverOnline, serverMode, serverResume);
    } catch (err: any) {
      if (err?.name === "AbortError" || controller.signal.aborted) return;
      console.warn("[PartnerContext] Background store status sync:", err?.message || err);
    }
  }, []);

  // Live 1-second timer for timed pauses (30 min / 1 hr) anchored to wall-clock `autoResumeAt`.
  // Strictly NEVER runs or triggers for Manual Hold (`pauseMode === "manual"`) or Closing for Today.
  const firedExpiryForRef = useRef<string | null>(null);
  useEffect(() => {
    if (isOnline || pauseMode !== "timed" || !autoResumeAt) {
      firedExpiryForRef.current = null;
      setRemainingSeconds(0);
      return;
    }

    const targetMs = new Date(autoResumeAt).getTime();
    if (!Number.isFinite(targetMs)) {
      setRemainingSeconds(0);
      return;
    }

    const tick = () => {
      const rem = Math.max(0, Math.ceil((targetMs - Date.now()) / 1000));
      setRemainingSeconds(rem);
      if (rem <= 0 && firedExpiryForRef.current !== autoResumeAt) {
        firedExpiryForRef.current = autoResumeAt;
        void setOnline(true);
      }
    };

    tick();
    const id = window.setInterval(tick, 1000);
    const onWake = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      tick();
    };
    window.addEventListener("focus", onWake);
    window.addEventListener("pageshow", onWake);
    document.addEventListener("visibilitychange", onWake);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", onWake);
      window.removeEventListener("pageshow", onWake);
      document.removeEventListener("visibilitychange", onWake);
    };
  }, [isOnline, pauseMode, autoResumeAt, setOnline]);

  // Listen to system notification "Go Online" action clicks
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleGoOnline = () => {
      console.log("[PartnerContext] Received qp:partner:go_online event from notification");
      void setOnline(true);
    };
    window.addEventListener("qp:partner:go_online", handleGoOnline);

    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === "QP_GO_ONLINE") {
        console.log("[PartnerContext] Received QP_GO_ONLINE from ServiceWorker");
        void setOnline(true);
      }
    };
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", handleSwMessage);
    }

    return () => {
      window.removeEventListener("qp:partner:go_online", handleGoOnline);
      if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", handleSwMessage);
      }
    };
  }, [setOnline]);

  // Real-time synchronization of system status notification (Exact Zomato Style) & Authenticated FCM Token Binding
  useEffect(() => {
    if (!hydrating && session) {
      syncStoreStatusNotification(isOnline);
      void syncPartnerFcmTokenWithIdentity(session);
    }
  }, [isOnline, hydrating, session]);

  // Token refresh: keeps the access token valid while the app stays open.
  useEffect(() => startPartnerAutoRefresh(), []);

  const toggleOnline = useCallback(async () => {
    await setOnline(!isOnline);
  }, [isOnline, setOnline]);

  const signIn = useCallback((next: PartnerSession) => {
    setSession(next);
    if (next.phone !== undefined) {
      setPhone(next.phone);
    }
    const curr = readSession("partner");
    if (curr && curr.account) {
      const nextStatus = next.isVerified ? "active" : (curr.status || "pending");
      const nextLinkedId = next.partnerId || curr.account.linkedId;
      writeSession(
        {
          ...curr,
          status: nextStatus,
          isVerified: Boolean(next.isVerified),
          isOnboarded: Boolean(next.isOnboarded),
          account: {
            ...curr.account,
            name: next.businessName || curr.account.name,
            ...(next.phone ? { phone: next.phone } : {}),
            ...(next.email ? { email: next.email } : {}),
            ...(nextLinkedId ? { linkedId: nextLinkedId } : {}),
            isVerified: Boolean(next.isVerified),
            isOnboarded: Boolean(next.isOnboarded),
            status: next.isVerified ? "active" : (curr.account.status || "pending"),
          },
        },
        "partner",
      );
    }
  }, [setPhone]);
  const signOut = useCallback(() => {
    clearRestrictionNotice("partner");
    clearSession("partner");
    setSession(null);
    syncStoreStatusNotification(true);
    try {
      (window as any).QuickPressNativeBridge?.clearPartnerIdentity?.();
      (window as any).QuickPressMerchantBridge?.clearPartnerIdentity?.();
    } catch {}
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem("quickpress:partner:cached_orders");
        window.localStorage.removeItem("qp.partner.cachedOrders");
        window.localStorage.removeItem("qp.partner.cachedDashboard");
        window.localStorage.removeItem("qp.partner.profile_cache");
        window.localStorage.removeItem("qp.partner.pendingPhone");
        window.localStorage.removeItem("qp.partner.isOnline");
        window.localStorage.removeItem(PAUSE_MODE_STORAGE_KEY);
        window.localStorage.removeItem(AUTO_RESUME_STORAGE_KEY);
        window.sessionStorage.removeItem("qp.partner.pendingPhone");
      } catch {}
    }
    void logoutPartner().catch(() => undefined);
  }, []);

  const countdownLabel =
    !isOnline && pauseMode === "timed" && remainingSeconds > 0
      ? formatCountdownClock(remainingSeconds)
      : null;

  const value = useMemo<PartnerContextValue>(
    () => ({
      session,
      phone,
      isOnline,
      isStoreOpen: isOnline,
      pauseMode,
      pauseReason,
      autoResumeAt,
      remainingSeconds,
      countdownLabel,
      hydrating,
      setPhone,
      setOnline,
      toggleOnline,
      signIn,
      signOut,
    }),
    [
      session,
      phone,
      isOnline,
      pauseMode,
      pauseReason,
      autoResumeAt,
      remainingSeconds,
      countdownLabel,
      hydrating,
      setPhone,
      setOnline,
      toggleOnline,
      signIn,
      signOut,
    ],
  );

  return <PartnerContext.Provider value={value}>{children}</PartnerContext.Provider>;
}

export function usePartnerContext() {
  const ctx = useContext(PartnerContext);
  if (!ctx) {
    throw new Error("usePartnerContext must be used inside <PartnerProvider>");
  }
  return ctx;
}

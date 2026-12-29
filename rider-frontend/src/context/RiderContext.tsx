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

import type { RiderSession } from "@/shared/types/rider";
import {
  logout as logoutRider,
  restoreRiderSession,
  startRiderAutoRefresh,
} from "@/api/rider/rider-auth-api";
import { updateRiderStatus } from "@/api/rider/rider-dashboard-api";
import {
  clearSession,
  readSession,
  sessionGeneration,
  subscribeSession,
  writeSession,
} from "@/api/core/session-store";
import { clearRestrictionNotice, emitAccountRestricted } from "@/api/core/account-restriction";
import { apiGetJson } from "@/api/core/transport";
import { initRiderSocket, subscribeRiderStatus, disconnectRiderSocket, syncRiderSocketAuth } from "@/lib/rider-socket";
import { onesignalLogin, onesignalLogout } from "@/api/core/onesignal";
import { setCaptainOnlineStatus, stopFloatingBubble, stopBackgroundOrderRing } from "@/lib/captain-device-opt";
import { stopOrderAlertSound, stopOrderCancelledBell } from "@/lib/captain-audio";
import { syncRiderFcmTokenWithIdentity } from "@/api/core/native-push";
import { toast } from "sonner";
import { formatCaptainId } from "@/lib/format-ids";

function isStatusEventForSession(data: any, sess: RiderSession | null): boolean {
  if (!data || !sess) return false;
  const eventRawIds = [data.riderId, data.id, data.rawRiderId]
    .map((v) => String(v || "").trim())
    .filter(Boolean);
  if (eventRawIds.length === 0) return false;

  const sessionCandidates = new Set<string>();
  const rawSelf = [
    sess.riderId,
    (sess as any).id,
    (sess as any).account?.linkedId,
    (sess as any).account?.id,
  ];
  for (const val of rawSelf) {
    const str = String(val || "").trim();
    if (!str) continue;
    sessionCandidates.add(str.toUpperCase());
    const formatted = formatCaptainId(str);
    if (formatted) sessionCandidates.add(formatted.toUpperCase());
  }

  return eventRawIds.some((id) => {
    const up = id.toUpperCase();
    const fmt = formatCaptainId(id).toUpperCase();
    return sessionCandidates.has(up) || (Boolean(fmt) && sessionCandidates.has(fmt));
  });
}

type RiderContextValue = {
  session: RiderSession | null;
  phone: string;
  isOnline: boolean;
  /** True while the stored Firebase + JWT session is being restored on boot. */
  hydrating: boolean;
  setPhone: (phone: string) => void;
  setOnline: (next: boolean) => Promise<void>;
  syncOnlineState: (next: boolean, fetchEpoch?: number) => void;
  getDutyEpoch: () => number;
  toggleOnline: () => Promise<void>;
  signIn: (session: RiderSession) => void;
  signOut: () => void;
};

const RiderContext = createContext<RiderContextValue | null>(null);

const PENDING_PHONE_KEY = "qp.rider.pendingPhone";
const ONLINE_STORAGE_KEY = "qp.rider.isOnline";

export function RiderProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<RiderSession | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const stored = readSession("rider") || readSession();
      if (stored) {
        const acc = (stored as any).account || stored;
        const rawName = acc.name ?? acc.fullName ?? (stored as any).fullName;
        const cleanName =
          rawName && rawName !== "Delivery Captain" && rawName !== "Delivery Partner"
            ? rawName
            : (typeof window !== "undefined" ? localStorage.getItem("qp_rider_government_name") || "" : "");
        const rawId = acc.linkedId ?? acc.id ?? (stored as any).riderId ?? (stored as any).id;
        const cleanId =
          rawId && rawId !== "CP-9821" && rawId !== "CAP-100101"
            ? rawId
            : "";
        const rawStatus = String((stored as any).status || acc.status || "").trim().toLowerCase();
        const kycStatus = String((stored as any).kycStatus || acc.kycStatus || "").trim().toLowerCase();
        const isSuspended = rawStatus === "suspended" || rawStatus === "blocked" || Boolean((stored as any).isSuspended);
        const isRejected = rawStatus === "rejected" || kycStatus === "rejected";
        const isVerifiedVal = Boolean(
          !isSuspended &&
            !isRejected &&
            (acc.isVerified === true ||
              acc.is_verified === true ||
              (stored as any).isVerified === true ||
              rawStatus === "approved" ||
              (rawStatus === "active" && (kycStatus === "verified" || kycStatus === "approved")))
        );
        const explicitNotRegistered = rawStatus === "not_registered" || acc.isOnboarded === false || (stored as any).isOnboarded === false;
        const isOnboardedVal = Boolean(
          !explicitNotRegistered &&
            (acc.isOnboarded === true ||
              acc.is_onboarded === true ||
              (stored as any).isOnboarded === true ||
              isVerifiedVal ||
              Boolean(acc.linkedId && acc.linkedId !== acc.id))
        );

        return {
          riderId: acc.linkedId && acc.linkedId !== acc.id ? String(acc.linkedId) : cleanId,
          userId: String(acc.id || (stored as any).userId || ""),
          phone: acc.phone ?? (stored as any).phone ?? (typeof window !== "undefined" ? localStorage.getItem("qp_rider_phone") || "" : ""),
          fullName: cleanName,
          isVerified: isVerifiedVal,
          isOnboarded: isOnboardedVal,
          isNewRider: !isOnboardedVal,
          status: rawStatus || (isVerifiedVal ? "active" : isOnboardedVal ? "pending_verification" : "not_registered"),
          kycStatus: kycStatus || (isVerifiedVal ? "verified" : isRejected ? "rejected" : isOnboardedVal ? "pending" : "not_submitted"),
          isSuspended,
          token: stored.token,
          refreshToken: stored.refreshToken,
          riderType: acc.riderType || (stored as any).riderType || "quickpress_fleet",
          isOwnFleetStaff:
            String(acc.riderType || (stored as any).riderType || "").toLowerCase() ===
            "partner_own_fleet",
          employerPartnerId: acc.employerPartnerId || (stored as any).employerPartnerId || "",
          employerPartnerName: acc.employerPartnerName || (stored as any).employerPartnerName || "",
        };
      }
    } catch {
      /* ignore */
    }
    return null;
  });

  const [phone, setPhoneState] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    return (
      window.sessionStorage.getItem(PENDING_PHONE_KEY) ||
      window.localStorage.getItem(PENDING_PHONE_KEY) ||
      ""
    );
  });

  const [isOnline, setOnlineState] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    const stored = window.localStorage.getItem(ONLINE_STORAGE_KEY);
    return stored === "1";
  });

  const [hydrating, setHydrating] = useState(false);
  const signedOutRef = useRef(false);
  const isOnlineRef = useRef(isOnline);
  const dutyEpochRef = useRef(0);
  const lastManualDutyChangeAtRef = useRef(0);
  useEffect(() => {
    isOnlineRef.current = isOnline;
  }, [isOnline]);

  const getDutyEpoch = useCallback(() => dutyEpochRef.current, []);

  // Sync with external session store clears (e.g. 401 refresh failure or logout from another screen)
  useEffect(() => {
    return subscribeSession(() => {
      const latest = readSession("rider") || readSession();
      if (!latest?.token) {
        signedOutRef.current = true;
        setSession(null);
      }
    });
  }, []);

  const setPhone = useCallback((value: string) => {
    setPhoneState(value);
    if (typeof window !== "undefined") {
      try {
        window.sessionStorage.setItem(PENDING_PHONE_KEY, value);
        window.localStorage.setItem(PENDING_PHONE_KEY, value);
      } catch {
        /* ignore */
      }
    }
  }, []);

  // Background restore / sync
  useEffect(() => {
    let active = true;
    const bootGen = sessionGeneration();
    void restoreRiderSession()
      .then((restored) => {
        if (!active || signedOutRef.current || sessionGeneration() !== bootGen) return;
        const stillStored = readSession("rider") || readSession();
        if (!stillStored?.token) {
          setSession(null);
          return;
        }
        if (restored) {
          if (restored.isSuspended || restored.status === "suspended" || restored.status === "blocked") {
            setCaptainOnlineStatus(false);
            stopFloatingBubble();
            emitAccountRestricted({
              code: "ACCOUNT_RESTRICTED",
              restricted: true,
              accountStatus: restored.status === "blocked" ? "blocked" : "suspended",
              role: "rider",
              entityId: restored.riderId,
              name: restored.fullName,
              phone: restored.phone,
              reason: "Your Captain account is restricted by QuickPress Trust & Safety.",
              message: "Your Captain account is restricted. Please view notice or contact Support.",
            });
            setSession(restored);
            return;
          }
          setSession(restored);
          if (restored.phone) setPhone(restored.phone);
          if (restored.riderId) {
            void onesignalLogin(restored.riderId);
          }
          void syncRiderFcmTokenWithIdentity(restored);
        } else {
          // If backend session restore returned null (token expired/invalidated), clear stale React state
          const localSess = readSession("rider") || readSession();
          if (!localSess || !localSess.token) {
            setSession(null);
          }
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setHydrating(false);
      });
    return () => {
      active = false;
    };
  }, [setPhone]);

  // Sync real online state from backend ONLY when registered and approved
  useEffect(() => {
    if (!session?.token || !session.isOnboarded || !session.isVerified || session.isSuspended) {
      return;
    }
    let active = true;
    const reqEpoch = dutyEpochRef.current;
    void apiGetJson<{ isOnline?: boolean; ok?: boolean }>("/api/rider/status")
      .then((res) => {
        if (!active || !res) return;
        if (dutyEpochRef.current !== reqEpoch) return;
        if (Date.now() - lastManualDutyChangeAtRef.current < 4000) return;
        if (typeof res.isOnline === "boolean") {
          isOnlineRef.current = res.isOnline;
          setOnlineState(res.isOnline);
          if (!res.isOnline) {
            setCaptainOnlineStatus(false);
            stopFloatingBubble();
          } else {
            setCaptainOnlineStatus(true);
          }
          if (typeof window !== "undefined") {
            try {
              window.localStorage.setItem(ONLINE_STORAGE_KEY, res.isOnline ? "1" : "0");
            } catch {}
          }
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [session?.token, session?.isOnboarded, session?.isVerified, session?.isSuspended]);

  // Real-time Socket.IO status event listener (scoped strictly to THIS rider)
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!session?.token || !session.isOnboarded || !session.isVerified || session.isSuspended) {
      return;
    }
    initRiderSocket();
    const unsub = subscribeRiderStatus((data) => {
      if (!isStatusEventForSession(data, session)) return;
      if (Date.now() - lastManualDutyChangeAtRef.current < 2500) return;
      if (typeof data.isOnline === "boolean") {
        isOnlineRef.current = data.isOnline;
        setOnlineState(data.isOnline);
        if (!data.isOnline) {
          setCaptainOnlineStatus(false);
          stopFloatingBubble();
        } else {
          setCaptainOnlineStatus(true);
        }
        try {
          window.localStorage.setItem(ONLINE_STORAGE_KEY, data.isOnline ? "1" : "0");
        } catch {}
      }
    });
    return unsub;
  }, [session, session?.token, session?.isOnboarded, session?.isVerified, session?.isSuspended]);

  // Token refresh: keeps the access token valid while the app stays open.
  useEffect(() => startRiderAutoRefresh(), []);

  const syncOnlineState = useCallback((next: boolean, fetchEpoch?: number) => {
    if (fetchEpoch !== undefined && fetchEpoch !== dutyEpochRef.current) return;
    if (Date.now() - lastManualDutyChangeAtRef.current < 4000) return;
    const normalized = Boolean(next);
    if (normalized === isOnlineRef.current) return;
    isOnlineRef.current = normalized;
    setOnlineState(normalized);
    if (!normalized) {
      setCaptainOnlineStatus(false);
      stopFloatingBubble();
    } else {
      setCaptainOnlineStatus(true);
      void syncRiderFcmTokenWithIdentity();
    }
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(ONLINE_STORAGE_KEY, normalized ? "1" : "0");
      } catch {
        /* ignore */
      }
    }
  }, []);

  const setOnlineWithBackend = useCallback(async (next: boolean) => {
    const prev = isOnlineRef.current;
    const epoch = ++dutyEpochRef.current;
    lastManualDutyChangeAtRef.current = Date.now();

    isOnlineRef.current = next;
    setOnlineState(next);
    if (!next) {
      setCaptainOnlineStatus(false);
      stopFloatingBubble();
    } else {
      setCaptainOnlineStatus(true);
      void syncRiderFcmTokenWithIdentity();
    }
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(ONLINE_STORAGE_KEY, next ? "1" : "0");
      } catch {
        /* ignore */
      }
    }

    try {
      const res = await updateRiderStatus(next);
      if (dutyEpochRef.current === epoch && res && typeof res.isOnline === "boolean") {
        isOnlineRef.current = res.isOnline;
        setOnlineState(res.isOnline);
        if (!res.isOnline) {
          setCaptainOnlineStatus(false);
          stopFloatingBubble();
        } else {
          setCaptainOnlineStatus(true);
        }
        if (typeof window !== "undefined") {
          try {
            window.localStorage.setItem(ONLINE_STORAGE_KEY, res.isOnline ? "1" : "0");
          } catch {}
        }
      }
    } catch (err) {
      if (dutyEpochRef.current === epoch) {
        isOnlineRef.current = prev;
        setOnlineState(prev);
        if (!prev) {
          setCaptainOnlineStatus(false);
          stopFloatingBubble();
        } else {
          setCaptainOnlineStatus(true);
        }
        if (typeof window !== "undefined") {
          try {
            window.localStorage.setItem(ONLINE_STORAGE_KEY, prev ? "1" : "0");
          } catch {}
        }
      }
      console.warn("[RiderContext] Failed to persist online status to backend:", err);
      throw err;
    }
  }, []);

  const toggleOnline = useCallback(async () => {
    await setOnlineWithBackend(!isOnlineRef.current);
  }, [setOnlineWithBackend]);

  const signIn = useCallback(
    (next: RiderSession) => {
      signedOutRef.current = false;
      setSession(next);
      if (next.phone) setPhone(next.phone);
      if (next.riderId) {
        void onesignalLogin(next.riderId);
      }
      if (typeof window !== "undefined" && next.token) {
        const existing = readSession("rider") as any;
        const resolvedStatus =
          next.status ||
          (next.isSuspended
            ? "suspended"
            : next.isVerified
            ? "active"
            : next.isOnboarded
            ? "pending_verification"
            : "not_registered");
        const resolvedKyc =
          next.kycStatus ||
          (next.isVerified ? "verified" : next.isOnboarded ? "pending" : "not_submitted");
        writeSession(
          {
            ...(existing || {}),
            token: next.token,
            refreshToken: next.refreshToken ?? existing?.refreshToken ?? "",
            sessionId: next.sessionId ?? existing?.sessionId,
            expiresAt: existing?.expiresAt || new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
            isVerified: next.isVerified,
            isOnboarded: next.isOnboarded,
            isSuspended: next.isSuspended,
            status: resolvedStatus,
            kycStatus: resolvedKyc,
            riderId: next.riderId,
            phone: next.phone,
            riderType: next.riderType || existing?.riderType || "quickpress_fleet",
            employerPartnerId: next.employerPartnerId ?? existing?.employerPartnerId ?? "",
            employerPartnerName: next.employerPartnerName ?? existing?.employerPartnerName ?? "",
            account: {
              ...(existing?.account || {}),
              id: next.userId || existing?.account?.id || next.riderId,
              linkedId: next.riderId || undefined,
              role: "rider",
              phone: next.phone,
              name: next.fullName,
              isVerified: next.isVerified,
              isOnboarded: next.isOnboarded,
              status: resolvedStatus,
              kycStatus: resolvedKyc,
              riderType: next.riderType || existing?.account?.riderType || "quickpress_fleet",
              employerPartnerId: next.employerPartnerId ?? existing?.account?.employerPartnerId ?? "",
              employerPartnerName: next.employerPartnerName ?? existing?.account?.employerPartnerName ?? "",
            },
          },
          "rider"
        );
        syncRiderSocketAuth({ ...next, account: { id: next.userId || next.riderId, phone: next.phone, linkedId: next.riderId } });
        void syncRiderFcmTokenWithIdentity(next);
      }
    },
    [setPhone],
  );
  const forceLocalSignOut = useCallback((reasonMessage?: string) => {
    signedOutRef.current = true;
    const msg =
      reasonMessage ||
      "Aapki Captain ID dusre phone me login ho gayi hai, isliye is phone se logout kar diya gaya hai.";
    try {
      stopOrderAlertSound();
      stopOrderCancelledBell();
      stopBackgroundOrderRing();
    } catch {}
    disconnectRiderSocket();
    setCaptainOnlineStatus(false);
    stopFloatingBubble();
    try {
      (window as any).QuickPressRiderBridge?.clearRiderIdentity?.();
    } catch {}
    setOnlineState(false);
    setPhoneState("");
    setSession(null);
    clearSession("rider");
    clearSession();
    void onesignalLogout();
    if (typeof window !== "undefined") {
      try {
        window.sessionStorage.setItem("qp_rider_forced_logout_reason", msg);
        window.localStorage.removeItem("quickpress.session.rider");
        window.localStorage.removeItem("quickpress.remember.rider");
        window.localStorage.removeItem("qp.session.rider");
        window.localStorage.removeItem("qp.rider.activeOrder");
        window.localStorage.removeItem("qp.rider.pendingPhone");
        window.localStorage.removeItem("qp.rider.isOnline");
        window.localStorage.removeItem("qp_rider_token");
        window.localStorage.removeItem("qp_access_token");
        window.localStorage.removeItem("qp_active_rider_order");
        window.localStorage.removeItem("qp_active_delivery_order");
        window.localStorage.removeItem("qp_rider_profile_photo");
        window.localStorage.removeItem("qp_rider_profile_cache");
        window.localStorage.removeItem("qp_rider_government_name");
        window.localStorage.removeItem("qp_rider_name");
        window.localStorage.removeItem("qp_rider_id");
        window.localStorage.removeItem("qp_rider_phone");
        window.localStorage.removeItem("qp_cached_rider_orders_v1");
        window.sessionStorage.removeItem("quickpress.session.rider");
        window.sessionStorage.removeItem("qp.rider.pendingPhone");
        window.sessionStorage.removeItem("qp.rider.authMode");
        window.sessionStorage.removeItem("qp_rider_token");
        window.sessionStorage.removeItem("qp_rider_government_name");
        window.sessionStorage.removeItem("qp_rider_id");
      } catch {}
      try {
        toast.error(msg, { duration: 8000 });
      } catch {}
      if (!window.location.pathname.startsWith("/auth")) {
        window.location.replace("/auth");
      }
    }
  }, []);

  // Listen for instant single-device forced logout events from Socket / FCM / 401 refresh
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onTerminated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      forceLocalSignOut(detail?.message);
    };
    window.addEventListener("qp:rider:session_terminated", onTerminated);

    // Check native Android forced-logout flag set while app was killed/backgrounded
    try {
      const nativeReason = String(
        (window as any).QuickPressRiderBridge?.consumeForceLogoutReason?.() || ""
      ).trim();
      if (nativeReason) {
        forceLocalSignOut(nativeReason);
      }
    } catch {}

    return () => {
      window.removeEventListener("qp:rider:session_terminated", onTerminated);
    };
  }, [forceLocalSignOut]);

  const signOut = useCallback(() => {
    signedOutRef.current = true;
    clearRestrictionNotice("rider");
    const currentRefresh = (readSession("rider") || readSession())?.refreshToken;
    disconnectRiderSocket();
    setCaptainOnlineStatus(false);
    stopFloatingBubble();
    try {
      (window as any).QuickPressRiderBridge?.clearRiderIdentity?.();
    } catch {}
    setOnlineState(false);
    setPhoneState("");
    setSession(null);
    clearSession("rider");
    clearSession();
    void onesignalLogout();
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem("quickpress.session.rider");
        window.localStorage.removeItem("quickpress.remember.rider");
        window.localStorage.removeItem("qp.session.rider");
        window.localStorage.removeItem("qp.rider.activeOrder");
        window.localStorage.removeItem("qp.rider.pendingPhone");
        window.localStorage.removeItem("qp.rider.isOnline");
        window.localStorage.removeItem("qp_rider_token");
        window.localStorage.removeItem("qp_access_token");
        window.localStorage.removeItem("qp_active_rider_order");
        window.localStorage.removeItem("qp_rider_profile_photo");
        window.localStorage.removeItem("qp_rider_profile_cache");
        window.localStorage.removeItem("qp_rider_government_name");
        window.localStorage.removeItem("qp_rider_name");
        window.localStorage.removeItem("qp_rider_id");
        window.localStorage.removeItem("qp_rider_phone");
        window.localStorage.removeItem("qp_cached_rider_orders_v1");
        window.sessionStorage.removeItem("quickpress.session.rider");
        window.sessionStorage.removeItem("qp.rider.pendingPhone");
        window.sessionStorage.removeItem("qp.rider.authMode");
        window.sessionStorage.removeItem("qp_rider_token");
        window.sessionStorage.removeItem("qp_rider_government_name");
        window.sessionStorage.removeItem("qp_rider_id");
      } catch {}
    }
    void logoutRider(currentRefresh).catch(() => undefined);
  }, []);

  const value = useMemo<RiderContextValue>(
    () => ({
      session,
      phone,
      isOnline,
      hydrating,
      setPhone,
      setOnline: setOnlineWithBackend,
      syncOnlineState,
      getDutyEpoch,
      toggleOnline,
      signIn,
      signOut,
    }),
    [session, phone, isOnline, hydrating, setPhone, setOnlineWithBackend, syncOnlineState, getDutyEpoch, toggleOnline, signIn, signOut],
  );

  return <RiderContext.Provider value={value}>{children}</RiderContext.Provider>;
}

export function useRiderContext() {
  const ctx = useContext(RiderContext);
  if (!ctx) {
    throw new Error("useRiderContext must be used inside <RiderProvider>");
  }
  return ctx;
}

/**
 * QuickPress Rider Captain Authentication Service — Native Backend Auth & OneSignal.
 *
 * Direct Phone OTP and JWT session management without 3rd party auth lock-in.
 * Upon login, automatically syncs external rider ID with OneSignal push engine.
 */

import type { AccountRole, AuthSession, RequestOtpResult } from "@/shared/types";
import { ApiError } from "./errors";
import { activeSessionRole, clearSession, readSession, sessionGeneration, writeSession } from "./session-store";
import { apiGetJson, apiPostJson } from "./transport";
import { clearRestrictionNotice, emitAccountRestricted } from "./account-restriction";
import { onesignalLogin, onesignalLogout } from "./onesignal";

import {
  firebaseSignOut,
  signInWithGoogleIdToken,
} from "./firebase-auth";
import { isFirebaseConfigured } from "./firebase-config";

export const AUTH_ENDPOINTS = {
  sendOtp: "/api/auth/phone/send-otp",
  verifyOtp: "/api/auth/phone/verify",
  google: "/api/auth/google",
  apple: "/api/auth/apple",
  me: "/api/auth/me",
  logout: "/api/auth/logout",
  refresh: "/api/auth/refresh",
} as const;

export type AuthMode = "native";

export function authMode(): AuthMode {
  return "native";
}

function role(explicit?: AccountRole): AccountRole {
  return (explicit ?? (activeSessionRole() as AccountRole)) satisfies AccountRole;
}

function decodeSidFromJwt(token?: string): string {
  if (!token || typeof window === "undefined") return "";
  try {
    const rawPart = token.split(".")[1];
    if (!rawPart) return "";
    const b64 = rawPart.replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(window.atob(b64));
    return String(json?.sid || "").trim();
  } catch {
    return "";
  }
}

function emitForcedSessionTermination(message: string) {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(
      new CustomEvent("qp:rider:session_terminated", {
        detail: { reason: "logged_in_other_device", message },
      }),
    );
  } catch {}
}

function persist(session: AuthSession): AuthSession {
  const sid = session.sessionId || decodeSidFromJwt(session.token);
  const next = sid ? { ...session, sessionId: sid } : session;
  writeSession(next, next.account.role);
  if (next.account?.id) {
    void onesignalLogin(next.account.id);
    void import("./native-push")
      .then((m) => m.syncRiderFcmTokenWithIdentity(next))
      .catch(() => undefined);
  }
  return next;
}

/* ------------------------------------------------------------------ phone */

/** POST /api/auth/phone/send-otp — Sends OTP via Meta WhatsApp Cloud API (or optional SMS fallback). */
export async function sendPhoneOtp(
  phone: string,
  explicitRole?: AccountRole,
  channel?: "whatsapp" | "sms" | string,
): Promise<RequestOtpResult> {
  const audit = await apiPostJson<{ ok: true; expiresInSeconds: number; isNewAccount: boolean }>(
    AUTH_ENDPOINTS.sendOtp,
    { phone, role: role(explicitRole), ...(channel ? { channel } : {}) },
    { anonymous: true, timeoutMs: 35000 },
  );
  return {
    ok: true,
    devOtp: "",
    expiresInSeconds: audit?.expiresInSeconds ?? 60,
    isNewAccount: audit?.isNewAccount ?? false,
  };
}

/** POST /api/auth/phone/verify — verifies OTP and returns Rider JWT AuthSession. */
export async function verifyPhoneOtp(
  phone: string,
  code: string,
  explicitRole?: AccountRole,
  referralCode?: string,
): Promise<AuthSession> {
  const session = await apiPostJson<AuthSession>(
    AUTH_ENDPOINTS.verifyOtp,
    {
      phone,
      code,
      role: role(explicitRole),
      referral_code: referralCode ? referralCode.trim().toUpperCase() : undefined,
    },
    { anonymous: true, timeoutMs: 35000 },
  );
  return persist(session);
}

/* --------------------------------------------------------------- social */

export async function signInWithGoogle(
  explicitRole?: AccountRole,
  referralCode?: string,
): Promise<AuthSession> {
  throw new ApiError("unconfigured", "Please use Phone OTP authentication");
}

export async function signInWithApple(
  explicitRole?: AccountRole,
  referralCode?: string,
): Promise<AuthSession> {
  throw new ApiError("unconfigured", "Please use Phone OTP authentication");
}

/* ------------------------------------------------------------- session */

/** GET /api/auth/me */
export async function fetchCurrentUser(): Promise<AuthSession["account"]> {
  return apiGetJson<AuthSession["account"]>(AUTH_ENDPOINTS.me, { timeoutMs: 35000 });
}

let activeRefreshPromise: Promise<AuthSession | null> | null = null;

/** POST /api/auth/refresh — rotates the access token using the refresh token (with concurrency mutex). */
export async function refreshSession(explicitRole?: AccountRole): Promise<AuthSession | null> {
  if (activeRefreshPromise) {
    return activeRefreshPromise;
  }

  activeRefreshPromise = (async () => {
    const target = role(explicitRole);
    const current = readSession(target);
    if (!current?.refreshToken) return null;
    const gen = sessionGeneration();
    try {
      const next = await apiPostJson<AuthSession>(
        AUTH_ENDPOINTS.refresh,
        { refresh_token: current.refreshToken },
        { anonymous: true, timeoutMs: 35000 },
      );
      if (sessionGeneration() !== gen || !readSession(target)) {
        return null;
      }
      return persist(next);
    } catch (err: any) {
      if (sessionGeneration() !== gen || !readSession(target)) {
        return null;
      }
      if (err instanceof ApiError && err.restriction) {
        emitAccountRestricted(err.restriction);
        return null;
      }
      if (err instanceof ApiError && (err.status === 401 || err.kind === "unauthorized")) {
        const msg = String(err.message || "").toLowerCase();
        if (
          msg.includes("another device") ||
          msg.includes("terminated") ||
          msg.includes("revoked") ||
          msg.includes("not found") ||
          msg.includes("suspended") ||
          msg.includes("blocked")
        ) {
          clearSession(target);
          if (target === "rider" && (msg.includes("another device") || msg.includes("terminated") || msg.includes("revoked"))) {
            emitForcedSessionTermination(
              "Aapki Captain ID dusre phone me login ho gayi hai, isliye is phone se logout kar diya gaya hai.",
            );
          }
          return null;
        }
      }
      // Network timeout / restart / transient: preserve current session only if still signed in
      return readSession(target) ? current : null;
    } finally {
      activeRefreshPromise = null;
    }
  })();

  return activeRefreshPromise;
}

function isExpired(session: AuthSession, skewMs = 60_000): boolean {
  const at = Date.parse(session.expiresAt);
  return Number.isFinite(at) ? at - skewMs <= Date.now() : false;
}

/**
 * Splash → Stored JWT Session → Fast API /api/auth/me → Home | Auth.
 */
export async function restoreSession(explicitRole?: AccountRole): Promise<AuthSession | null> {
  const target = role(explicitRole);
  const stored = readSession(target);
  if (!stored) return null;

  if (isExpired(stored)) return refreshSession(target);

  const gen = sessionGeneration();
  try {
    const account = await fetchCurrentUser();
    if (sessionGeneration() !== gen || !readSession(target)) {
      return null;
    }
    if (!account || !account.id) {
      return stored;
    }
    const acctStatusLower = String(account.status || "").toLowerCase();
    if (acctStatusLower === "suspended" || acctStatusLower === "blocked") {
      return persist({
        ...stored,
        status: acctStatusLower,
        account: { ...stored.account, ...account, status: acctStatusLower },
      });
    }
    clearRestrictionNotice(target);
    return persist({ ...stored, account });
  } catch (error: any) {
    if (sessionGeneration() !== gen || !readSession(target)) {
      return null;
    }
    if (error instanceof ApiError && error.restriction) {
      emitAccountRestricted(error.restriction);
      return {
        ...stored,
        status: error.restriction.accountStatus,
        account: { ...stored.account, status: error.restriction.accountStatus },
      };
    }
    if (error instanceof ApiError && (error.status === 401 || error.kind === "unauthorized")) {
      const msgLower = String(error.message || "").toLowerCase();
      if (target === "rider" && msgLower.includes("another device")) {
        clearSession(target);
        emitForcedSessionTermination(
          "Aapki Captain ID dusre phone me login ho gayi hai, isliye is phone se logout kar diya gaya hai.",
        );
        return null;
      }
      const refreshed = await refreshSession(target);
      if (refreshed && sessionGeneration() === gen) return refreshed;
      clearSession(target);
      return null;
    }
    // Keep user logged in across restarts and network glitches only if not logged out mid-flight
    return readSession(target) ? stored : null;
  }
}

/** POST /api/auth/logout — revokes the refresh token, signs out Firebase/OneSignal, and clears session. */
export async function logout(explicitRole?: AccountRole, refreshTokenOverride?: string): Promise<void> {
  const target = role(explicitRole);
  const refreshToken = refreshTokenOverride ?? readSession(target)?.refreshToken;
  clearRestrictionNotice(target);
  clearSession(target);
  if (refreshToken) {
    try {
      await apiPostJson(AUTH_ENDPOINTS.logout, { refresh_token: refreshToken });
    } catch {
      /* ignore */
    }
  }
  await Promise.allSettled([onesignalLogout(), firebaseSignOut()]);
}

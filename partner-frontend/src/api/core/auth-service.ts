/**
 * QuickPress Partner Authentication Service — Native Backend Auth & OneSignal.
 *
 * Direct Phone OTP and JWT session management without 3rd party auth lock-in.
 * Upon login, automatically syncs external partner ID with OneSignal push engine.
 */

import type { AccountRole, AuthSession, RequestOtpResult } from "@/shared/types";
import { ApiError } from "./errors";
import { isOnline } from "./network";
import { activeSessionRole, clearSession, readSession, writeSession } from "./session-store";
import { apiGetJson, apiPostJson } from "./transport";
import { clearRestrictionNotice, emitAccountRestricted } from "./account-restriction";
import { onesignalLogin, onesignalLogout } from "./onesignal";
import {
  consumeGoogleRedirectIdToken,
  signInWithGoogleIdToken,
  warmUpGoogleAuth,
} from "./firebase-auth";

export { warmUpGoogleAuth };
import { isFirebaseConfigured } from "./firebase-config";

export const AUTH_ENDPOINTS = {
  sendOtp: "/api/auth/phone/send-otp",
  verifyOtp: "/api/auth/phone/verify",
  sendEmailOtp: "/api/auth/email/send-otp",
  verifyEmailOtp: "/api/auth/email/verify",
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

function persist(session: AuthSession): AuthSession {
  writeSession(session, session.account.role);
  if (session.account?.id) {
    void onesignalLogin(session.account.id);
    void import("./native-push")
      .then((m) => m.syncPartnerFcmTokenWithIdentity(session))
      .catch(() => undefined);
  }
  return session;
}

/* ------------------------------------------------------------------ phone */

/** POST /api/auth/phone/send-otp — Sends OTP via Meta WhatsApp Cloud API or configured SMS gateway. */
export async function sendPhoneOtp(
  phone: string,
  explicitRole?: AccountRole,
): Promise<RequestOtpResult> {
  const audit = await apiPostJson<{ ok: true; expiresInSeconds: number; isNewAccount: boolean }>(
    AUTH_ENDPOINTS.sendOtp,
    { phone, role: role(explicitRole) },
    { anonymous: true, timeoutMs: 35000 },
  );
  return {
    ok: true,
    devOtp: "",
    expiresInSeconds: audit?.expiresInSeconds ?? 60,
    isNewAccount: audit?.isNewAccount ?? false,
  };
}

/** POST /api/auth/phone/verify — verifies OTP and returns Partner JWT AuthSession. */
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
    { anonymous: true },
  );
  return persist(session);
}

/* ------------------------------------------------------------------ email */

/** POST /api/auth/email/send-otp — Sends login OTP to a registered partner/user email. */
export async function sendEmailLoginOtp(
  email: string,
  explicitRole?: AccountRole,
): Promise<RequestOtpResult> {
  const audit = await apiPostJson<{ ok: true; expiresInSeconds: number; isNewAccount: boolean }>(
    AUTH_ENDPOINTS.sendEmailOtp,
    { email: email.trim().toLowerCase(), role: role(explicitRole) },
    { anonymous: true, timeoutMs: 35000 },
  );
  return {
    ok: true,
    devOtp: "",
    expiresInSeconds: audit?.expiresInSeconds ?? 300,
    isNewAccount: false,
  };
}

/** POST /api/auth/email/verify — Verifies login Email OTP and issues JWT AuthSession. */
export async function verifyEmailLoginOtp(
  email: string,
  code: string,
  explicitRole?: AccountRole,
): Promise<AuthSession> {
  const session = await apiPostJson<AuthSession>(
    AUTH_ENDPOINTS.verifyEmailOtp,
    {
      email: email.trim().toLowerCase(),
      code: code.trim(),
      role: role(explicitRole),
    },
    { anonymous: true },
  );
  return persist(session);
}

/* --------------------------------------------------------------- social */

export async function signInWithGoogle(
  explicitRole?: AccountRole,
  referralCode?: string,
): Promise<AuthSession> {
  const idToken = await signInWithGoogleIdToken();
  const session = await apiPostJson<AuthSession>(
    AUTH_ENDPOINTS.google,
    {
      id_token: idToken,
      role: role(explicitRole),
      referral_code: referralCode ? referralCode.trim().toUpperCase() : undefined,
    },
    { anonymous: true, timeoutMs: 25000 },
  );
  return persist(session);
}

export async function completeGoogleRedirectLogin(
  explicitRole?: AccountRole,
  referralCode?: string,
): Promise<AuthSession | null> {
  const idToken = await consumeGoogleRedirectIdToken();
  if (!idToken) return null;
  const session = await apiPostJson<AuthSession>(
    AUTH_ENDPOINTS.google,
    {
      id_token: idToken,
      role: role(explicitRole),
      referral_code: referralCode ? referralCode.trim().toUpperCase() : undefined,
    },
    { anonymous: true, timeoutMs: 25000 },
  );
  return persist(session);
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
  return apiGetJson<AuthSession["account"]>(AUTH_ENDPOINTS.me);
}

let activeRefreshPromise: Promise<AuthSession | null> | null = null;

/** POST /api/auth/refresh — rotates the access token using the refresh token (with concurrency mutex). */
export async function refreshSession(explicitRole?: AccountRole): Promise<AuthSession | null> {
  if (activeRefreshPromise) {
    return activeRefreshPromise;
  }

  activeRefreshPromise = (async () => {
    const targetRole = role(explicitRole);
    const current = readSession(targetRole);
    if (!current?.refreshToken) return current || null;
    try {
      const next = await apiPostJson<AuthSession>(
        AUTH_ENDPOINTS.refresh,
        { refresh_token: current.refreshToken },
        { anonymous: true, timeoutMs: 35000 },
      );
      return persist(next);
    } catch (err: any) {
      if (err instanceof ApiError && err.restriction) {
        emitAccountRestricted(err.restriction);
        return null;
      }
      if (err instanceof ApiError && (err.status === 401 || err.status === 403 || err.kind === "unauthorized")) {
        const msg = String(err.message || "").toLowerCase();
        if (msg.includes("terminated") || msg.includes("not found") || msg.includes("suspended") || msg.includes("blocked") || msg.includes("revoked")) {
          clearSession(targetRole);
          return null;
        }
      }
      // Network timeout / server restarting / transient: preserve current session
      return current;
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

  if (isExpired(stored)) {
    const refreshed = await refreshSession(target);
    if (refreshed) return refreshed;
    if (!isOnline()) return stored;
  }

  try {
    const account = await fetchCurrentUser();
    if (!account || !account.id) {
      if (stored.account?.id) return stored;
      clearSession(target);
      return null;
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
    const isStoredVerified = Boolean(
      stored.account?.isVerified ||
      (stored as any).isVerified ||
      stored.account?.status === "active" ||
      stored.account?.status === "approved" ||
      (stored as any).status === "active" ||
      (stored as any).status === "approved" ||
      account.isVerified ||
      account.status === "active" ||
      account.status === "approved"
    );
    const isStoredOnboarded = Boolean(
      stored.account?.isOnboarded ||
      (stored as any).isOnboarded ||
      account.isOnboarded ||
      isStoredVerified ||
      account.linkedId ||
      stored.account?.linkedId
    );
    const resolvedLinkedId = account.linkedId || stored.account?.linkedId;
    const mergedAccount = {
      ...stored.account,
      ...account,
      name: (account.name && account.name !== "QuickPress User") ? account.name : (stored.account?.name || account.name),
      ...(resolvedLinkedId ? { linkedId: resolvedLinkedId } : {}),
      isOnboarded: isStoredOnboarded,
      isVerified: isStoredVerified,
      status: isStoredVerified ? "active" : (account.status || stored.account?.status || "pending"),
    };
    return persist({
      ...stored,
      isOnboarded: isStoredOnboarded,
      isVerified: isStoredVerified,
      status: isStoredVerified ? "active" : (stored.status || account.status || "pending"),
      account: mergedAccount,
    });
  } catch (error: any) {
    if (error instanceof ApiError && (error.status === 401 || error.kind === "unauthorized")) {
      const refreshed = await refreshSession(target);
      if (refreshed) return refreshed;
      clearSession(target);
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
    if (error instanceof ApiError && error.status === 403) {
      clearSession(target);
      return null;
    }
    // Network errors, server reboots or offline: preserve stored session
    return stored;
  }
}

/** POST /api/auth/logout — revokes the refresh token and clears session. */
export async function logout(explicitRole?: AccountRole): Promise<void> {
  const target = role(explicitRole);
  const current = readSession(target);
  const refreshToken = current?.refreshToken;
  clearRestrictionNotice(target);
  clearSession(target);
  if (refreshToken) {
    try {
      await apiPostJson(AUTH_ENDPOINTS.logout, { refresh_token: refreshToken });
    } catch {
      /* ignore */
    }
  }
  await onesignalLogout();
}

/** Authentication API client for QuickPress Admin & Staff Console. */
import type { Account, AuthSession } from "@/shared/types";
import { apiGetJson, apiPostJson } from "@/api/core/transport";
import { clearSession, readSession, writeSession } from "@/api/core/session-store";

import {
  adminLoginWithGoogle,
  adminSignOut,
  rememberAdminLogin,
  refreshAdminSession,
  restoreAdminSession,
  startAdminAutoRefresh,
} from "@/api/admin/admin-auth-api";

export type AdminSession = {
  token: string;
  email: string;
  name: string;
  role: string;
  twoFactorRequired: boolean;
};

export type TwoFactorChallenge = {
  twoFactorRequired: boolean;
  challengeId: string;
  emailMasked: string;
  expiresInSeconds: number;
  message: string;
  debugOtp?: string;
};

export type StaffRegisterResponse = {
  ok: boolean;
  email: string;
  message: string;
  debugOtp?: string;
};

export type StaffVerifyResponse = {
  ok: boolean;
  verified: boolean;
  message: string;
};

/**
 * Step 1: Login with Business Email & Password.
 * Returns a 2FA OTP Challenge.
 */
export async function adminEmailPasswordLogin(input: {
  email: string;
  password: string;
}): Promise<TwoFactorChallenge> {
  return apiPostJson<TwoFactorChallenge>(
    "/api/auth/admin/login",
    { email: input.email.trim().toLowerCase(), password: input.password },
    { anonymous: true },
  );
}

export type StaffEmailOtpResponse = {
  ok: boolean;
  email: string;
  emailMasked: string;
  expiresInSeconds: number;
  channel: string;
  message: string;
  debugOtp?: string;
};

/** Step 1 (Passwordless Staff OTP): Request 6-digit login code sent to registered staff email. */
export async function sendStaffEmailOtp(email: string): Promise<StaffEmailOtpResponse> {
  return apiPostJson<StaffEmailOtpResponse>(
    "/api/auth/staff/email/send-otp",
    { email: email.trim().toLowerCase() },
    { anonymous: true },
  );
}

/** Step 2 (Passwordless Staff OTP): Verify 6-digit OTP and store scoped admin session. */
export async function verifyStaffEmailOtpCode(input: {
  email: string;
  otp: string;
}): Promise<AuthSession> {
  const session = await apiPostJson<AuthSession>(
    "/api/auth/staff/email/verify",
    { email: input.email.trim().toLowerCase(), otp: input.otp.trim() },
    { anonymous: true },
  );
  writeSession(session, "admin");
  return session;
}

/** Refresh live logged-in staff account details (/api/auth/me). */
export async function fetchMyAdminAccount(): Promise<Account | null> {
  const account = await apiGetJson<Account>("/api/auth/me");
  const current = readSession("admin");
  if (current && account) {
    writeSession({ ...current, account }, "admin");
  }
  return account;
}

/** POST /api/auth/admin/2fa — Verify 2FA OTP Challenge and establish session. */
export async function verifyAdminTwoFactor(input: {
  challengeId: string;
  otp: string;
}): Promise<AdminSession & { account?: Account }> {
  const session = await apiPostJson<AuthSession>(
    "/api/auth/admin/2fa",
    { challengeId: input.challengeId, otp: input.otp.trim() },
    { anonymous: true },
  );
  writeSession(session, "admin");
  return {
    token: session.token,
    email: session.account?.email || "",
    name: session.account?.name || session.account?.email || "Staff Member",
    role: session.account?.departmentRole || session.account?.role || "Operations Staff",
    twoFactorRequired: false,
    ...(session.account ? { account: session.account } : {}),
  };
}

/**
 * Onboard/Register a new Staff member with Corporate Business Email.
 */
export async function registerStaff(input: {
  name: string;
  email: string;
  phone?: string;
  password: string;
  role?: string;
  scope?: string;
}): Promise<StaffRegisterResponse> {
  return apiPostJson<StaffRegisterResponse>(
    "/api/auth/staff/register",
    input,
    { anonymous: true },
  );
}

/**
 * Verify Staff Corporate Email with OTP code.
 */
export async function verifyStaffEmailOtp(input: {
  email: string;
  otp: string;
}): Promise<StaffVerifyResponse> {
  return apiPostJson<StaffVerifyResponse>(
    "/api/auth/staff/verify-email",
    input,
    { anonymous: true },
  );
}

/** POST /api/auth/logout — clears stored JWT session and Firebase context. */
export async function adminLogout(): Promise<{ ok: boolean }> {
  await adminSignOut().catch(async () => {
    await apiPostJson("/api/auth/logout").catch(() => null);
    clearSession("admin");
  });
  return { ok: true };
}

/**
 * Cloudflare Zero Trust Single Sign-On (SSO) Auto-Authentication.
 * Reads perimeter identity headers forwarded by Cloudflare Access and issues authenticated JWT session.
 */
export async function authenticateCloudflareZeroTrust(): Promise<AuthSession> {
  const session = await apiGetJson<AuthSession>("/api/auth/admin/cf-sso", { anonymous: true });
  writeSession(session, "admin");
  return session;
}

export {
  adminLoginWithGoogle,
  rememberAdminLogin,
  refreshAdminSession,
  restoreAdminSession,
  startAdminAutoRefresh,
};


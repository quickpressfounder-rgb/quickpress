/** Authentication API client for QuickPress Admin & Staff Console (Cloudflare Zero Trust SSO). */
import type { Account, AuthSession } from "@/shared/types";
import { apiBaseUrl } from "@/api/customer/api/config";
import { apiGetJson, apiPostJson } from "@/api/core/transport";
import { clearSession, readSession, writeSession } from "@/api/core/session-store";

import {
  adminSignOut,
  refreshAdminSession,
  restoreAdminSession,
  startAdminAutoRefresh,
} from "@/api/admin/admin-auth-api";

export class ZeroTrustAccessError extends Error {
  readonly status: number;
  readonly verifiedEmail: string | null;

  constructor(message: string, status = 401, verifiedEmail: string | null = null) {
    super(message);
    this.name = "ZeroTrustAccessError";
    this.status = status;
    this.verifiedEmail = verifiedEmail;
  }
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

/** POST /api/auth/logout — clears stored JWT session. */
export async function adminLogout(): Promise<{ ok: boolean }> {
  await adminSignOut().catch(async () => {
    await apiPostJson("/api/auth/logout").catch(() => null);
    clearSession("admin");
  });
  return { ok: true };
}

function extractEmailFromText(text: string): string | null {
  const match = text.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
  return match?.[1]?.toLowerCase() ?? null;
}

/**
 * Cloudflare Zero Trust Single Sign-On (SSO) Auto-Authentication.
 * Sends a same-origin request on *.withquickpress.com so Cloudflare Access
 * cookies (`CF_Authorization`) and `CF-Access-Jwt-Assertion` headers reach FastAPI intact.
 */
export async function authenticateCloudflareZeroTrust(devEmailOverride?: string): Promise<AuthSession> {
  const base = apiBaseUrl();
  const url = `${base}/api/auth/admin/cf-sso`;

  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (import.meta.env.DEV && typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host === "localhost" || host === "127.0.0.1") {
      const candidateEmail =
        devEmailOverride?.trim() ||
        (import.meta.env["VITE_DEV_CF_EMAIL"] as string | undefined)?.trim() ||
        readSession("admin")?.account?.email ||
        "";
      if (candidateEmail) {
        headers["cf-access-authenticated-user-email"] = candidateEmail;
      }
    }
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      credentials: "include",
      redirect: "manual",
      headers,
    });
  } catch {
    throw new ZeroTrustAccessError(
      "Could not reach Cloudflare Zero Trust authentication endpoint. Please retry or re-verify your Cloudflare session.",
      401,
      null,
    );
  }

  // If Cloudflare Access returned a 302 login redirect on the XHR call, reload full page
  // so Cloudflare edge intercepts navigation cleanly and prompts Email OTP.
  if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
    if (typeof window !== "undefined") {
      window.location.reload();
    }
    throw new ZeroTrustAccessError(
      "Cloudflare Zero Trust session expired. Redirecting to Cloudflare verification...",
      401,
      null,
    );
  }

  if (!response.ok) {
    let detail = `Cloudflare Zero Trust authentication failed (${response.status})`;
    try {
      const errJson = await response.json();
      if (errJson && typeof errJson === "object") {
        detail = String(errJson.detail || errJson.message || detail);
      }
    } catch {
      /* ignore */
    }
    const headerEmail = response.headers.get("X-CF-Verified-Email");
    const verifiedEmail = headerEmail?.trim().toLowerCase() || extractEmailFromText(detail);
    throw new ZeroTrustAccessError(detail, response.status, verifiedEmail);
  }

  const session = (await response.json()) as AuthSession;
  writeSession(session, "admin");
  return session;
}

export {
  refreshAdminSession,
  restoreAdminSession,
  startAdminAutoRefresh,
};

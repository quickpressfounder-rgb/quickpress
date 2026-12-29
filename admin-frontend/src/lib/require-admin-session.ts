/**
 * Route guard for the QuickPress Admin console.
 * Verifies the active Cloudflare Zero Trust SSO session (`GET /api/auth/admin/cf-sso`)
 * and binds the scoped staff RBAC session without rendering a secondary login form.
 */
import { clearSession, readSession, sessionExpiresAt, writeSession } from "@/api/core/session-store";
import {
  authenticateCloudflareZeroTrust,
  ZeroTrustAccessError,
} from "../api/auth";

let verifiedForTab = false;

export function markZeroTrustSessionReset(): void {
  verifiedForTab = false;
}

export async function requireAdminSession(): Promise<void> {
  if (typeof window === "undefined") return;

  const session = readSession("admin");
  const expiresAt = sessionExpiresAt("admin");
  const expired = typeof expiresAt === "number" && expiresAt <= Date.now();

  if (session?.token && !expired && verifiedForTab) {
    return;
  }

  if (expired) {
    clearSession("admin");
  }

  try {
    const cfSession = await authenticateCloudflareZeroTrust();
    if (cfSession?.token) {
      writeSession(cfSession, "admin");
      verifiedForTab = true;
      return;
    }
  } catch (err) {
    clearSession("admin");
    verifiedForTab = false;
    if (err instanceof ZeroTrustAccessError) {
      throw err;
    }
    const msg = err instanceof Error ? err.message : "Cloudflare Zero Trust verification required.";
    throw new ZeroTrustAccessError(msg, 401, null);
  }

  clearSession("admin");
  verifiedForTab = false;
  throw new ZeroTrustAccessError(
    "Cloudflare Zero Trust verification required. Open ops.withquickpress.com and verify via Cloudflare Email OTP.",
    401,
    null,
  );
}

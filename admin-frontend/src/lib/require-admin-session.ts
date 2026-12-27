/**
 * Route guard for the QuickPress Admin console.
 * Uses native Cloudflare Zero Trust perimeter authentication.
 *
 * If a valid local session exists, execution proceeds without delay.
 * If no local session is present, it auto-verifies with Cloudflare Access (/api/auth/admin/cf-sso).
 * If the user's email is verified in admin_staff, the session is created and the role console loads directly.
 */
import { readSession, sessionExpiresAt, writeSession } from "@/api/core/session-store";
import { authenticateCloudflareZeroTrust, refreshAdminSession } from "../api/auth";

export async function requireAdminSession(): Promise<void> {
  if (typeof window === "undefined") return;

  const session = readSession("admin");
  const expiresAt = sessionExpiresAt("admin");
  const expired = typeof expiresAt === "number" && expiresAt <= Date.now();

  if (session?.token && !expired) {
    return;
  }

  // Try token refresh first if a session exists
  if (session?.refreshToken) {
    try {
      const refreshed = await refreshAdminSession();
      if (refreshed?.token) {
        return;
      }
    } catch {
      /* continue to CF SSO / interactive staff login */
    }
  }

  // Seamless Cloudflare Zero Trust perimeter verification if active
  try {
    const cfSession = await authenticateCloudflareZeroTrust();
    if (cfSession?.token) {
      writeSession(cfSession, "admin");
      return;
    }
  } catch (err: any) {
    if (
      import.meta.env.DEV ||
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1"
    ) {
      return;
    }

    const msg = String(err?.message || "");
    if (err?.status === 403 || msg.includes("Staff Directory") || msg.includes("enrolled") || msg.includes("suspended")) {
      throw new Error(msg || "Your email is not enrolled or active in the QuickPress Staff Directory.");
    }

    throw new Error("Staff authentication required. Please sign in with your registered staff email.");
  }
}

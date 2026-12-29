/**
 * Route guard for the QuickPress Admin console.
 * Verifies stored JWT session or Cloudflare Zero Trust SSO,
 * and redirects unauthenticated visitors cleanly to /auth.
 */
import { redirect } from "@tanstack/react-router";
import { clearSession, readSession, sessionExpiresAt, writeSession } from "@/api/core/session-store";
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
      clearSession("admin");
    }
  } else if (session) {
    clearSession("admin");
  }

  // Seamless Cloudflare Zero Trust perimeter verification when active
  try {
    const cfSession = await authenticateCloudflareZeroTrust();
    if (cfSession?.token) {
      writeSession(cfSession, "admin");
      return;
    }
  } catch (err: any) {
    const msg = String(err?.message || "");
    const isDirectoryDenied =
      err?.status === 403 ||
      msg.includes("Staff Directory") ||
      msg.includes("enrolled") ||
      msg.includes("suspended");

    const currentPath =
      typeof window !== "undefined"
        ? `${window.location.pathname}${window.location.search}`
        : undefined;

    throw redirect({
      to: "/auth" as any,
      search: {
        ...(currentPath && currentPath !== "/auth" && currentPath !== "/"
          ? { redirect: currentPath }
          : {}),
        ...(isDirectoryDenied && msg ? { error: msg } : {}),
      } as any,
    });
  }

  throw redirect({ to: "/auth" as any });
}

import { redirect } from "@tanstack/react-router";
import { readRestrictionNotice } from "../api/core/account-restriction";
import { readSession } from "../api/core/session-store";
import { areAllCaptainPermissionsGranted } from "./captain-device-opt";

function isSessionBlockedOrSuspended(sess: any): boolean {
  if (typeof window !== "undefined" && readRestrictionNotice("rider")) {
    return true;
  }
  if (!sess) return false;
  const acc = sess.account || sess;
  const status = String(sess.status || acc.status || "").trim().toLowerCase();
  return status === "suspended" || status === "blocked" || Boolean(sess.isSuspended);
}

/**
 * Checks if rider has submitted registration documents / profile (Step 1-6 KYC completed).
 */
export function isRiderOnboarded(sess: any): boolean {
  if (!sess || !sess.token) return false;

  const acc = sess.account || sess;
  const status = String(sess.status || acc.status || "").trim().toLowerCase();
  if (status === "not_registered") return false;

  // Explicit false flags always mean not onboarded
  if (acc.isOnboarded === false || acc.is_onboarded === false || sess.isOnboarded === false) {
    return false;
  }

  // Explicit true flags mean onboarded
  if (acc.isOnboarded === true || acc.is_onboarded === true || sess.isOnboarded === true) {
    return true;
  }

  // Linked to an established rider document ID (must not be the auth user ID)
  const linkedId = acc.linkedId || sess.riderId;
  const authUserId = acc.id || sess.id;
  if (linkedId && typeof linkedId === "string" && linkedId.trim().length > 3 && linkedId !== authUserId) {
    return true;
  }

  return false;
}

/**
 * Checks if the current rider session is fully verified and approved by admin.
 */
export function isRiderApproved(sess: any): boolean {
  if (!sess || !sess.token) return false;

  // Rider MUST be onboarded before they can ever be considered approved
  if (!isRiderOnboarded(sess)) return false;

  const acc = sess.account || sess;
  const status = String(sess.status || acc.status || "").trim().toLowerCase();
  const kycStatus = String(
    sess.kycStatus || acc.kycStatus || sess.kyc_status || acc.kyc_status || ""
  ).trim().toLowerCase();

  // Suspension, blocking, or rejection blocks operational access
  if (
    status === "suspended" ||
    status === "blocked" ||
    sess.isSuspended ||
    status === "rejected" ||
    kycStatus === "rejected" ||
    status === "not_registered"
  ) {
    return false;
  }

  // Must be verified or approved status
  if (
    acc.isVerified === true ||
    acc.is_verified === true ||
    sess.isVerified === true ||
    sess.isApproved === true ||
    status === "approved" ||
    (status === "active" && (kycStatus === "verified" || kycStatus === "approved"))
  ) {
    return true;
  }

  // Pending verification is NOT approved yet
  return false;
}

/**
 * Resolves the canonical destination route for an authenticated Captain session.
 * Clears suspended/blocked sessions and returns "/auth" to break redirect loops.
 */
export function resolvePostAuthDestination(sess: any): "/auth" | "/suspended" | "/registration" | "/verification" | "/permissions" | "/dashboard" {
  if (isSessionBlockedOrSuspended(sess)) {
    return "/suspended";
  }
  if (!sess || !sess.token) return "/auth";
  if (!areAllCaptainPermissionsGranted()) return "/permissions";
  if (!isRiderOnboarded(sess)) return "/registration";
  if (!isRiderApproved(sess)) return "/verification";
  return "/dashboard";
}

const PUBLIC_UNAUTH_PREFIXES = ["/auth", "/otp", "/language", "/onboarding", "/agreement/sign", "/support", "/help", "/suspended"];
const SESSION_ONLY_PREFIXES = ["/permissions", "/registration", "/verification"];

/**
 * Evaluates a target pathname against the current Captain session state for SSR hydration
 * and reactive route protection. Returns a redirect target if access is not allowed, or null if allowed.
 */
export function getRouteGateRedirect(
  pathname: string,
  sess: any,
): "/auth" | "/suspended" | "/registration" | "/verification" | "/permissions" | "/dashboard" | null {
  const path = (pathname || "/").replace(/\/+$/, "") || "/";
  if (path === "/") return null;

  if (path === "/suspended" || path.startsWith("/suspended/")) {
    return null;
  }

  if (isSessionBlockedOrSuspended(sess)) {
    return "/suspended";
  }

  if (path === "/auth" || path === "/otp") {
    if (sess && sess.token) {
      const dest = resolvePostAuthDestination(sess);
      return dest !== "/auth" ? dest : null;
    }
    return null;
  }

  if (PUBLIC_UNAUTH_PREFIXES.some((p) => path === p || path.startsWith(p + "/"))) {
    return null;
  }

  // Must have a valid non-suspended session for /registration, /verification, and all operational routes
  if (!sess || !sess.token) {
    return "/auth";
  }

  if (SESSION_ONLY_PREFIXES.some((p) => path === p || path.startsWith(p + "/"))) {
    if (path.startsWith("/permissions")) {
      return null;
    }
    if (!areAllCaptainPermissionsGranted()) {
      return "/permissions";
    }
    if (path.startsWith("/registration")) {
      if (isRiderApproved(sess)) return "/dashboard";
      // Allow /registration if not yet onboarded or when editing/resubmitting
      return null;
    }
    if (path.startsWith("/verification")) {
      if (!isRiderOnboarded(sess)) return "/registration";
      if (isRiderApproved(sess)) return resolvePostAuthDestination(sess);
      return null;
    }
    return null;
  }

  // All remaining routes are operational (/dashboard, /orders, /wallet, /menu, /profile, etc.)
  if (!areAllCaptainPermissionsGranted()) return "/permissions";
  if (!isRiderOnboarded(sess)) return "/registration";
  if (!isRiderApproved(sess)) return "/verification";
  return null;
}

/**
 * Strict Route Guard for all Rider / Captain operational screens (/dashboard, /orders, /wallet, /menu, /profile, etc.).
 * 1. Blocks unauthenticated access and immediately redirects to /auth.
 * 2. Clears suspended/blocked sessions and redirects to /auth.
 * 3. Enforces device notification & background alert permissions BEFORE onboarding/operations.
 * 4. If rider is NOT registered/onboarded, redirects to /registration.
 * 5. If rider is registered (including rejected) and NOT yet approved by admin, redirects to /verification.
 */
export function requireRiderAuth() {
  if (typeof window === "undefined") return;
  const sess = readSession("rider") || readSession();

  if (isSessionBlockedOrSuspended(sess)) {
    throw redirect({ to: "/suspended" });
  }

  if (!sess || !sess.token) {
    throw redirect({ to: "/auth" });
  }

  if (!areAllCaptainPermissionsGranted()) {
    throw redirect({ to: "/permissions" });
  }

  // Unregistered rider must complete registration first
  if (!isRiderOnboarded(sess)) {
    throw redirect({ to: "/registration" });
  }

  // Rejected or pending rider must wait on verification screen (never reach operational dashboard/menu)
  if (!isRiderApproved(sess)) {
    throw redirect({ to: "/verification" });
  }
}

/**
 * Guard for registration & verification waiting screens.
 * Ensures the rider has an active authenticated non-suspended session.
 */
export function requireRiderSession() {
  if (typeof window === "undefined") return;
  const sess = readSession("rider") || readSession();

  if (isSessionBlockedOrSuspended(sess)) {
    throw redirect({ to: "/suspended" });
  }

  if (!sess || !sess.token) {
    throw redirect({ to: "/auth" });
  }
}

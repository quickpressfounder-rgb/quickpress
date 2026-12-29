import { useEffect, useState } from "react";
import { redirect, useRouterState } from "@tanstack/react-router";
import { readRestrictionNotice } from "../api/core/account-restriction";
import { hasActiveSessionToken, readSession, subscribeSession } from "../api/core/session-store";
import { partnerRoutes } from "../navigation/partner-routes";
import { areAllMerchantPermissionsGranted } from "./merchant-device-opt";

/**
 * Checks if the partner session or restriction notice is suspended or blocked.
 */
export function isPartnerSuspended(sess: any): boolean {
  if (typeof window !== "undefined" && readRestrictionNotice("partner")) {
    return true;
  }
  if (!sess) return false;
  const acc = sess.account || sess;
  const status = String(sess.status || acc.status || "").toLowerCase();
  return (
    status === "suspended" ||
    status === "blocked" ||
    sess.isSuspended === true ||
    sess.isBlocked === true ||
    acc.isSuspended === true ||
    acc.isBlocked === true
  );
}

/**
 * Checks if partner has completed onboarding / registration profile submission.
 */
export function isPartnerOnboarded(sess: any): boolean {
  if (!sess || !sess.token) return false;

  const acc = sess.account || sess;

  // If approved/verified, partner is definitely onboarded
  if (
    sess.isVerified === true ||
    acc.isVerified === true ||
    sess.isApproved === true ||
    acc.isApproved === true ||
    String(sess.status).toLowerCase() === "approved" ||
    String(acc.status).toLowerCase() === "approved"
  ) {
    return true;
  }

  // Linked to an established partner store document ID (must not be the auth user ID)
  const linkedId = acc.linkedId || sess.partnerId;
  const authUserId = acc.id || sess.id;
  if (
    linkedId &&
    typeof linkedId === "string" &&
    linkedId.trim().length > 3 &&
    linkedId !== authUserId &&
    sess.status !== "not_registered" &&
    acc.status !== "not_registered"
  ) {
    return true;
  }

  // Explicit true flags mean onboarded
  if (acc.isOnboarded === true || acc.is_onboarded === true || sess.isOnboarded === true) {
    return true;
  }

  // Explicit false flags mean not onboarded when no linked store or verification exists
  if (acc.isOnboarded === false || acc.is_onboarded === false || sess.isOnboarded === false) {
    return false;
  }

  return false;
}

/**
 * Checks if the current partner session is fully verified and approved by admin.
 */
export function isPartnerApproved(sess: any): boolean {
  if (!sess || !sess.token) return false;

  const acc = sess.account || sess;
  const status = String(sess.status || acc.status || "").toLowerCase();
  const kycStatus = String(
    sess.kycStatus || acc.kycStatus || sess.kyc_status || acc.kyc_status || ""
  ).toLowerCase();

  // Suspension, rejection, or not_registered blocks approval
  if (
    isPartnerSuspended(sess) ||
    status === "rejected" ||
    kycStatus === "rejected" ||
    status === "not_registered"
  ) {
    return false;
  }

  // Must have completed onboarding before they can be considered approved
  if (!isPartnerOnboarded(sess)) {
    return false;
  }

  // Explicit approval / verification flags
  if (
    sess.isVerified === true ||
    acc.isVerified === true ||
    sess.isApproved === true ||
    acc.isApproved === true ||
    status === "approved" ||
    kycStatus === "verified" ||
    kycStatus === "approved" ||
    (status === "active" && (sess.isVerified === true || acc.isVerified === true || kycStatus === "verified" || kycStatus === "approved"))
  ) {
    return true;
  }

  return false;
}

/**
 * Strict Route Guard for all partner operational screens (/orders, /earnings, /settings, etc.).
 * 1. Blocks unauthenticated access and immediately redirects to /auth.
 * 2. If partner is suspended -> redirects to /suspended.
 * 3. If partner has NOT completed onboarding -> redirects to /registration.
 * 4. If partner is onboarded but NOT approved -> redirects to /registration-submitted.
 * 5. Only allows access when partner is both onboarded & approved.
 */
export function requirePartnerAuth() {
  if (typeof window === "undefined") return;
  const sess = readSession("partner");
  if (isPartnerSuspended(sess)) {
    throw redirect({ to: partnerRoutes.suspended });
  }
  if (!sess || !sess.token) {
    throw redirect({ to: partnerRoutes.auth });
  }
  if (!areAllMerchantPermissionsGranted()) {
    const currentPath = `${window.location.pathname || partnerRoutes.orders}${window.location.search || ""}`;
    throw redirect({
      to: partnerRoutes.permissions,
      search: { next: isPartnerOnboarded(sess) ? currentPath : partnerRoutes.registration },
    });
  }
  if (!isPartnerOnboarded(sess)) {
    throw redirect({ to: partnerRoutes.registration });
  }
  if (!isPartnerApproved(sess)) {
    throw redirect({ to: partnerRoutes.registrationSubmitted });
  }
}

/**
 * Resolves the strict post-login destination for a Partner account:
 * Auth -> Mandatory Permissions -> Registration -> Verification Wait -> Orders.
 */
export function resolvePartnerPostAuthTarget(sess: any, preferredApprovedPath: string = partnerRoutes.orders): {
  to: string;
  search?: Record<string, string>;
} {
  if (isPartnerSuspended(sess)) {
    return { to: partnerRoutes.suspended };
  }
  if (!sess || !sess.token) {
    return { to: partnerRoutes.auth };
  }
  const nextAfterPerm = !isPartnerOnboarded(sess)
    ? partnerRoutes.registration
    : !isPartnerApproved(sess)
      ? partnerRoutes.registrationSubmitted
      : preferredApprovedPath;

  if (!areAllMerchantPermissionsGranted()) {
    return { to: partnerRoutes.permissions, search: { next: nextAfterPerm } };
  }
  return { to: nextAfterPerm };
}

/**
 * Requires an active authenticated session for non-guest screens.
 */
export function requirePartnerSession() {
  if (typeof window === "undefined") return;
  const sess = readSession("partner");
  if (isPartnerSuspended(sess)) {
    throw redirect({ to: partnerRoutes.suspended });
  }
  if (!sess || !sess.token) {
    throw redirect({ to: partnerRoutes.auth });
  }
}

/**
 * Route Guard for /registration-submitted.
 * If partner is ALREADY verified or possesses an active approved store,
 * immediately redirects to /orders so they NEVER see the approval flash screen.
 */
export function requirePendingVerification() {
  if (typeof window === "undefined") return;
  const sess = readSession("partner");
  if (isPartnerSuspended(sess)) {
    throw redirect({ to: partnerRoutes.suspended });
  }
  if (!sess || !sess.token) {
    throw redirect({ to: partnerRoutes.auth });
  }
  if (!isPartnerOnboarded(sess)) {
    throw redirect({ to: partnerRoutes.registration });
  }
  if (isPartnerApproved(sess)) {
    throw redirect({ to: partnerRoutes.orders });
  }
}

export function isPartnerOperationalPath(path: string): boolean {
  if (
    path === "/auth" ||
    path.startsWith("/auth") ||
    path.startsWith("/otp") ||
    path.startsWith("/permissions") ||
    path.startsWith("/registration") ||
    path.startsWith("/suspended")
  ) {
    return false;
  }
  return true;
}

/**
 * Returns true only when the app is on an operational authenticated screen.
 * Disables background polling, socket alerts, and API fetches on /auth, /otp, /registration, etc.
 */
export function isOperationalRoute(): boolean {
  if (typeof window === "undefined") return false;
  return isPartnerOperationalPath(window.location.pathname || "/");
}

/**
 * Reactive session + route state for root-mounted Partner providers so fresh
 * OTP login or post-auth navigation activates sockets, polling, and data loads
 * immediately without requiring an app restart.
 */
export function usePartnerOperationalSession() {
  const pathname = useRouterState({
    select: (s) => s.location.pathname || "/",
  });
  const [sessionRevision, setSessionRevision] = useState(0);

  useEffect(() => {
    return subscribeSession(() => {
      setSessionRevision((n) => n + 1);
    });
  }, []);

  const hasToken = hasActiveSessionToken("partner");
  const isOperational = isPartnerOperationalPath(pathname);
  return {
    pathname,
    sessionRevision,
    hasToken,
    isOperational,
    active: hasToken && isOperational,
  };
}

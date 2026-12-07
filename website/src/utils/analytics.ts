/**
 * Google Analytics 4 (GA4) helper for the QuickPress React SPA.
 * Measurement ID: G-BJKRK9YGKP
 */

export const GA_MEASUREMENT_ID = "G-BJKRK9YGKP";

type GtagParams = Record<string, string | number | boolean | undefined>;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    [key: `ga-disable-${string}`]: boolean | undefined;
  }
}

export function isAnalyticsDisabled(): boolean {
  if (typeof window === "undefined") return true;
  if (window[`ga-disable-${GA_MEASUREMENT_ID}`] === true) return true;
  try {
    const raw = window.localStorage.getItem("quickpress_cookie_consent");
    if (raw) {
      const parsed = JSON.parse(raw) as { analytics?: boolean };
      if (parsed.analytics === false) return true;
    }
  } catch {
    // Ignore storage parse failures
  }
  return false;
}

export function syncAnalyticsConsent(analyticsAllowed: boolean): void {
  if (typeof window === "undefined") return;
  window[`ga-disable-${GA_MEASUREMENT_ID}`] = !analyticsAllowed;
  if (typeof window.gtag === "function") {
    window.gtag("consent", "update", {
      analytics_storage: analyticsAllowed ? "granted" : "denied",
    });
    if (analyticsAllowed) {
      trackPageView(window.location.pathname || "/");
    }
  }
}

export function trackPageView(page: string, pathOverride?: string): void {
  if (typeof window === "undefined" || isAnalyticsDisabled()) return;
  if (typeof window.gtag !== "function") return;
  const pagePath =
    pathOverride ||
    `${window.location.pathname}${window.location.search}${window.location.hash}` ||
    "/";
  window.gtag("event", "page_view", {
    page_title: typeof document !== "undefined" ? document.title : "QuickPress",
    page_location: window.location.href,
    page_path: pagePath,
    qp_page: page,
  });
}

export function trackEvent(eventName: string, params?: GtagParams): void {
  if (typeof window === "undefined" || isAnalyticsDisabled()) return;
  if (typeof window.gtag !== "function") return;
  window.gtag("event", eventName, params || {});
}


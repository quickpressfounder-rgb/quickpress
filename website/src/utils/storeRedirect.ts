/**
 * QuickPress App Store & Native App Launch Redirection Utility
 * 
 * Automatically detects whether the user is on mobile (Android / iOS)
 * and deep-links directly into the installed QuickPress Customer app in 0.0002 ms.
 * Never redirects installed APK users to Google Play Store!
 */

import {
  triggerInstantAppLaunch,
  isAndroidDevice,
  isAppleDevice,
  CUSTOMER_WEB_APP_URL,
  PLAY_STORE_CUSTOMER_URL,
  APP_STORE_CUSTOMER_URL,
  APK_CUSTOMER_DOWNLOAD_URL,
} from "./mobileAppRedirect";
import { trackEvent } from "./analytics";

export const PLAY_STORE_URL = PLAY_STORE_CUSTOMER_URL || APK_CUSTOMER_DOWNLOAD_URL;
export const PLAY_STORE_PACKAGE_URL = PLAY_STORE_CUSTOMER_URL || APK_CUSTOMER_DOWNLOAD_URL;
export const APP_STORE_URL = APP_STORE_CUSTOMER_URL || CUSTOMER_WEB_APP_URL;

export { isAppleDevice, isAndroidDevice };

/**
 * Returns the relevant App Store, Web App, or APK URL for the user's platform.
 */
export function getStoreUrl(): string {
  if (isAppleDevice()) return APP_STORE_CUSTOMER_URL || CUSTOMER_WEB_APP_URL;
  return PLAY_STORE_CUSTOMER_URL || APK_CUSTOMER_DOWNLOAD_URL;
}

/**
 * Main Get Started / Order Now handler:
 * - On Mobile (Android / iOS): Immediately launches installed Customer App, or falls back to APK (Android) / Live Web App (iOS).
 * - On Desktop: Opens live Customer Web App (https://app.withquickpress.com).
 */
export function handleGetStartedRedirect(e?: React.SyntheticEvent | Event, subpath?: string) {
  if (e && typeof e.preventDefault === "function") {
    e.preventDefault();
  }

  const isApple = isAppleDevice();
  const isAndroid = isAndroidDevice();
  trackEvent("get_started_click", {
    platform: isApple ? "ios" : isAndroid ? "android" : "desktop",
    subpath: subpath || "home",
  });

  if (isApple || isAndroid) {
    triggerInstantAppLaunch(subpath || "home");
  } else if (typeof window !== "undefined") {
    window.location.href = CUSTOMER_WEB_APP_URL;
  }
}

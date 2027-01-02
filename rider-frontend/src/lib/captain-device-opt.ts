/**
 * Captain Device & Permissions Bridge for QuickPress Rider.
 * Connects web frontend to native Android FloatingBubbleService,
 * background GPS, battery optimization bypass, and overlay permissions.
 */

declare global {
  interface Window {
    QuickPressNativeBridge?: any;
    QuickPressRiderBridge?: any;
    __qpNavigate?: (route: string) => void;
  }
}

export function getBridge(): any {
  if (typeof window === "undefined") return null;
  return (window as any).QuickPressNativeBridge || (window as any).QuickPressRiderBridge || null;
}

export function isNativeAndroidApp(): boolean {
  return typeof window !== "undefined" && Boolean(getBridge());
}

/**
 * Returns true strictly inside the QuickPress Captain Android APK (Capacitor Android WebView
 * or native bridge). Standard desktop/mobile web browsers return false so Rider remains Android-only.
 */
export function isAndroidCaptainRuntime(): boolean {
  if (typeof window === "undefined") return false;
  if (isNativeAndroidApp()) return true;
  const cap = (window as any).Capacitor;
  if (cap?.isNativePlatform?.() && cap?.getPlatform?.() === "android") {
    return true;
  }
  if (
    typeof navigator !== "undefined" &&
    /; wv\)/i.test(navigator.userAgent || "") &&
    /android/i.test(navigator.userAgent || "") &&
    (window.location.protocol === "capacitor:" || window.location.hostname === "localhost")
  ) {
    return true;
  }
  return false;
}

export function startBackgroundOrderRing(orderCode?: string, amount?: string, customerName?: string, pickupAddress?: string): void {
  const bridge = getBridge();
  if (bridge && typeof bridge.startBackgroundOrderRing === "function") {
    try {
      bridge.startBackgroundOrderRing(
        orderCode || "OFFER-TEST",
        amount || "₹65",
        customerName || "Customer",
        pickupAddress || "Kasganj Hub"
      );
    } catch (e) {
      console.warn("[CaptainOpt] startBackgroundOrderRing error:", e);
    }
  }
}

export function stopBackgroundOrderRing(): void {
  const bridge = getBridge();
  if (bridge && typeof bridge.stopBackgroundOrderRing === "function") {
    try {
      bridge.stopBackgroundOrderRing();
    } catch (e) {
      console.warn("[CaptainOpt] stopBackgroundOrderRing error:", e);
    }
  }
}

export function requestAllCaptainPermissions(): void {
  const bridge = getBridge();
  if (bridge) {
    if (typeof bridge.requestLocationPermission === "function") bridge.requestLocationPermission();
    if (typeof bridge.requestIgnoreBatteryOptimization === "function") bridge.requestIgnoreBatteryOptimization();
    if (typeof bridge.requestOverlayPermission === "function") bridge.requestOverlayPermission();
  }
}

export function hasCompletedCaptainPermissions(): boolean {
  if (typeof window === "undefined") return false;
  return (
    areAllCaptainPermissionsGranted() &&
    (localStorage.getItem("qp_captain_permissions_allowed") === "1" ||
      localStorage.getItem("qp_permissions_onboarded") === "true")
  );
}

export function setCaptainPermissionsCompleted(): void {
  if (typeof window === "undefined") return;
  if (!areAllCaptainPermissionsGranted()) return;
  localStorage.setItem("qp_captain_permissions_allowed", "1");
  localStorage.setItem("qp_permissions_onboarded", "true");
}

export function setCaptainOnlineStatus(online: boolean): void {
  if (typeof window === "undefined") return;
  const bridge = getBridge();
  if (bridge && typeof bridge.setCaptainOnlineStatus === "function") {
    try {
      bridge.setCaptainOnlineStatus(online);
    } catch (err) {
      console.warn("[CaptainOpt] setCaptainOnlineStatus error:", err);
    }
  }
}

export function startFloatingBubble(): void {
  if (typeof window === "undefined") return;
  const bridge = getBridge();
  if (bridge && typeof bridge.startFloatingBubble === "function") {
    try {
      bridge.startFloatingBubble();
    } catch (err) {
      console.warn("[CaptainOpt] startFloatingBubble error:", err);
    }
  }
}

export function stopFloatingBubble(): void {
  if (typeof window === "undefined") return;
  const bridge = getBridge();
  if (bridge && typeof bridge.stopFloatingBubble === "function") {
    try {
      bridge.stopFloatingBubble();
    } catch (err) {
      console.warn("[CaptainOpt] stopFloatingBubble error:", err);
    }
  }
}

export function isFloatingBubbleRunning(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = getBridge();
  if (bridge && typeof bridge.isFloatingBubbleRunning === "function") {
    try {
      return Boolean(bridge.isFloatingBubbleRunning());
    } catch {
      return false;
    }
  }
  return false;
}

export function canDrawOverlays(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = getBridge();
  if (bridge && typeof bridge.canDrawOverlays === "function") {
    try {
      return Boolean(bridge.canDrawOverlays());
    } catch {
      return false;
    }
  }
  return false;
}

export function requestOverlayPermission(): void {
  if (typeof window === "undefined") return;
  const bridge = getBridge();
  if (bridge && typeof bridge.requestOverlayPermission === "function") {
    try {
      bridge.requestOverlayPermission();
      return;
    } catch (err) {
      console.warn("[CaptainOpt] requestOverlayPermission error:", err);
    }
  }
}

export function isBatteryOptimizationIgnored(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = getBridge();
  if (bridge && typeof bridge.isBatteryOptimizationIgnored === "function") {
    try {
      return Boolean(bridge.isBatteryOptimizationIgnored());
    } catch {
      return false;
    }
  }
  return false;
}

export function requestIgnoreBatteryOptimization(): void {
  if (typeof window === "undefined") return;
  const bridge = getBridge();
  if (bridge && typeof bridge.requestIgnoreBatteryOptimization === "function") {
    try {
      bridge.requestIgnoreBatteryOptimization();
      return;
    } catch (err) {
      console.warn("[CaptainOpt] Battery opt request error:", err);
    }
  }
}

export function areNotificationsEnabled(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = getBridge();
  if (bridge && typeof bridge.areNotificationsEnabled === "function") {
    try {
      return Boolean(bridge.areNotificationsEnabled());
    } catch {
      return false;
    }
  }
  return false;
}

export function openNotificationSettings(): void {
  if (typeof window === "undefined") return;
  const bridge = getBridge();
  if (bridge && typeof bridge.openNotificationSettings === "function") {
    try {
      bridge.openNotificationSettings();
    } catch (err) {
      console.warn("[CaptainOpt] Notification settings error:", err);
    }
  }
}

export function isLocationGranted(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = getBridge();
  if (bridge && typeof bridge.isLocationGranted === "function") {
    try {
      return Boolean(bridge.isLocationGranted());
    } catch {
      return false;
    }
  }
  return false;
}

export function requestLocationPermission(): void {
  if (typeof window === "undefined") return;
  const bridge = getBridge();
  if (bridge && typeof bridge.requestLocationPermission === "function") {
    try {
      bridge.requestLocationPermission();
    } catch (err) {
      console.warn("[CaptainOpt] Location request error:", err);
    }
  }
}

export function isBackgroundLocationGranted(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = getBridge();
  if (bridge && typeof bridge.isBackgroundLocationGranted === "function") {
    try {
      return Boolean(bridge.isBackgroundLocationGranted());
    } catch {
      return false;
    }
  }
  return isLocationGranted();
}

export function requestBackgroundLocationPermission(): void {
  if (typeof window === "undefined") return;
  const bridge = getBridge();
  if (bridge && typeof bridge.requestBackgroundLocationPermission === "function") {
    try {
      bridge.requestBackgroundLocationPermission();
      return;
    } catch (err) {
      console.warn("[CaptainOpt] Background location request error:", err);
    }
  }
  requestLocationPermission();
}

export function isCameraGranted(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = getBridge();
  if (bridge && typeof bridge.isCameraGranted === "function") {
    try {
      return Boolean(bridge.isCameraGranted());
    } catch {
      return false;
    }
  }
  return false;
}

export function areAllCaptainPermissionsGranted(): boolean {
  if (typeof window === "undefined" || !isNativeAndroidApp()) return false;
  const notif = areNotificationsEnabled();
  const battery = isBatteryOptimizationIgnored();
  const overlay = canDrawOverlays() && canUseFullScreenIntent();
  const bgLoc = isBackgroundLocationGranted() || isLocationGranted();
  const camera = isCameraGranted();
  return Boolean(battery && notif && overlay && bgLoc && camera);
}

export function getCaptainPermissionSnapshot() {
  const bridge = getBridge();
  let fcmTokenSynced = false;
  try {
    const tok =
      (bridge && typeof bridge.getNativeFcmToken === "function" && bridge.getNativeFcmToken()) ||
      window.localStorage.getItem("qp.rider.nativeFcmToken");
    fcmTokenSynced = Boolean(tok && String(tok).trim().length > 10);
  } catch {}
  return {
    platform: "android" as const,
    notificationsGranted: areNotificationsEnabled(),
    overlayGranted: canDrawOverlays(),
    fullScreenIntentGranted: canUseFullScreenIntent(),
    batteryExempt: isBatteryOptimizationIgnored(),
    locationGranted: isBackgroundLocationGranted() || isLocationGranted(),
    cameraGranted: isCameraGranted(),
    fcmTokenSynced,
    verifiedAt: new Date().toISOString(),
  };
}

export function requestCameraPermission(): void {
  if (typeof window === "undefined") return;
  const bridge = getBridge();
  if (bridge && typeof bridge.requestCameraPermission === "function") {
    try {
      bridge.requestCameraPermission();
    } catch (err) {
      console.warn("[CaptainOpt] Camera request error:", err);
    }
  }
}

export function openAppSettings(): void {
  if (typeof window === "undefined") return;
  const bridge = getBridge();
  if (bridge && typeof bridge.openAppSettings === "function") {
    try {
      bridge.openAppSettings();
    } catch (err) {
      console.warn("[CaptainOpt] Open app settings error:", err);
    }
  }
}

export function bringAppToFront(targetRoute: string = "/orders"): void {
  if (typeof window === "undefined") return;
  const bridge = getBridge();
  if (bridge && typeof bridge.bringAppToFront === "function") {
    try {
      bridge.bringAppToFront(targetRoute);
    } catch (err) {
      console.warn("[CaptainOpt] bringAppToFront error:", err);
    }
  }
}

export function registerGlobalNavigationHook(navigateFn: (route: string) => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.__qpNavigate = navigateFn;
  const handler = (e: any) => {
    if (e.detail?.route) {
      navigateFn(e.detail.route);
    }
  };
  window.addEventListener("qp:navigate", handler);
  return () => {
    window.removeEventListener("qp:navigate", handler);
    delete window.__qpNavigate;
  };
}

export function canUseFullScreenIntent(): boolean {
  if (typeof window === "undefined" || !isNativeAndroidApp()) return false;
  const bridge = getBridge();
  if (bridge && typeof bridge.canUseFullScreenIntent === "function") {
    try {
      return Boolean(bridge.canUseFullScreenIntent());
    } catch {
      return false;
    }
  }
  return false;
}

export function requestFullScreenIntentPermission(): void {
  if (typeof window === "undefined") return;
  const bridge = getBridge();
  if (bridge && typeof bridge.requestFullScreenIntentPermission === "function") {
    try {
      bridge.requestFullScreenIntentPermission();
    } catch {}
  }
}

export function consumePendingOfferAction(): {
  action: "accept_offer" | "view_offer";
  code: string;
  offerId: string;
} | null {
  if (typeof window === "undefined") return null;
  const bridge = getBridge();
  if (bridge && typeof bridge.consumePendingOfferAction === "function") {
    try {
      const raw = String(bridge.consumePendingOfferAction() || "").trim();
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed?.action && (parsed?.code || parsed?.offerId)) {
        return {
          action: parsed.action === "accept_offer" ? "accept_offer" : "view_offer",
          code: String(parsed.code || ""),
          offerId: String(parsed.offerId || ""),
        };
      }
    } catch {}
  }
  return null;
}

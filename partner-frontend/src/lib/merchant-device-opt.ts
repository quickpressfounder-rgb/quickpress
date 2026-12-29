/**
 * QuickPress Merchant Device Optimization Manager.
 * Handles Android Battery Optimization Ignore, Lockscreen Overlay,
 * Notification Channels, Camera & Location Permissions.
 */

export function isNativeAndroidApp(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean((window as any).QuickPressNativeBridge || (window as any).QuickPressMerchantBridge);
}

function getMerchantBridge(): any {
  if (typeof window === "undefined") return null;
  return (window as any).QuickPressNativeBridge || (window as any).QuickPressMerchantBridge || null;
}

type NavigateFn = (toRoute: string) => void;
let partnerNavHook: NavigateFn | null = null;

export function registerPartnerNavigationHook(fn: NavigateFn): () => void {
  partnerNavHook = fn;
  return () => {
    if (partnerNavHook === fn) {
      partnerNavHook = null;
    }
  };
}

export function navigatePartnerSpa(toRoute: string): void {
  if (typeof window === "undefined") return;
  const target = String(toRoute || "/orders").trim() || "/orders";
  if (partnerNavHook) {
    try {
      partnerNavHook(target);
      return;
    } catch {}
  }
  try {
    window.history.pushState({}, "", target);
    window.dispatchEvent(new PopStateEvent("popstate"));
  } catch {
    window.location.href = target;
  }
}

export function isBatteryOptimizationIgnored(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = getMerchantBridge();
  if (bridge && typeof bridge.isBatteryOptimizationIgnored === "function") {
    try {
      return Boolean(bridge.isBatteryOptimizationIgnored());
    } catch {
      return false;
    }
  }
  return !isNativeAndroidApp();
}

export function requestIgnoreBatteryOptimization(): void {
  if (typeof window === "undefined") return;
  const bridge = getMerchantBridge();
  if (bridge && typeof bridge.requestIgnoreBatteryOptimization === "function") {
    try {
      bridge.requestIgnoreBatteryOptimization();
    } catch (err) {
      console.warn("[MerchantOpt] Battery opt request error:", err);
    }
  }
}

export function canDrawOverlays(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = getMerchantBridge();
  if (bridge && typeof bridge.canDrawOverlays === "function") {
    try {
      return Boolean(bridge.canDrawOverlays());
    } catch {
      return false;
    }
  }
  return !isNativeAndroidApp();
}

export function requestOverlayPermission(): void {
  if (typeof window === "undefined") return;
  const bridge = getMerchantBridge();
  if (bridge && typeof bridge.requestOverlayPermission === "function") {
    try {
      bridge.requestOverlayPermission();
    } catch (err) {
      console.warn("[MerchantOpt] Overlay request error:", err);
    }
  }
}

export function areNotificationsEnabled(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = getMerchantBridge();
  if (bridge && typeof bridge.areNotificationsEnabled === "function") {
    try {
      return Boolean(bridge.areNotificationsEnabled());
    } catch {
      return false;
    }
  }
  if (typeof window !== "undefined" && "Notification" in window) {
    return Notification.permission === "granted";
  }
  return false;
}

export function openNotificationSettings(): void {
  if (typeof window === "undefined") return;
  const bridge = getMerchantBridge();
  if (bridge && typeof bridge.openNotificationSettings === "function") {
    try {
      bridge.openNotificationSettings();
      return;
    } catch {}
  }
  if (typeof window !== "undefined" && "Notification" in window && Notification.permission !== "granted") {
    void Notification.requestPermission().then((perm) => {
      if (perm === "granted") {
        import("@/api/core/firebase-messaging").then((m) => m.requestPushNotificationPermission()).catch(() => {});
      }
    });
  }
}

export function isLocationGranted(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = getMerchantBridge();
  if (bridge && typeof bridge.isLocationGranted === "function") {
    try {
      return Boolean(bridge.isLocationGranted());
    } catch {
      return false;
    }
  }
  return window.localStorage.getItem("qp_loc_granted") === "true";
}

export function requestLocationPermission(onResolved?: (granted: boolean) => void): void {
  if (typeof window === "undefined") return;
  const bridge = getMerchantBridge();
  if (bridge && typeof bridge.requestLocationPermission === "function") {
    try {
      bridge.requestLocationPermission();
      return;
    } catch {}
  }
  if (typeof window !== "undefined" && "geolocation" in navigator) {
    navigator.geolocation.getCurrentPosition(
      () => {
        try { window.localStorage.setItem("qp_loc_granted", "true"); } catch {}
        onResolved?.(true);
      },
      () => {
        onResolved?.(false);
      },
      { timeout: 6000 }
    );
  }
}

export function isCameraGranted(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = getMerchantBridge();
  if (bridge && typeof bridge.isCameraGranted === "function") {
    try {
      return Boolean(bridge.isCameraGranted());
    } catch {
      return false;
    }
  }
  return window.localStorage.getItem("qp_cam_granted") === "true";
}

export function requestCameraPermission(onResolved?: (granted: boolean) => void): void {
  if (typeof window === "undefined") return;
  const bridge = getMerchantBridge();
  if (bridge && typeof bridge.requestCameraPermission === "function") {
    try {
      bridge.requestCameraPermission();
      return;
    } catch {}
  }
  if (typeof window !== "undefined" && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    navigator.mediaDevices.getUserMedia({ video: true }).then((stream) => {
      try { window.localStorage.setItem("qp_cam_granted", "true"); } catch {}
      stream.getTracks().forEach((track) => track.stop());
      onResolved?.(true);
    }).catch(() => {
      onResolved?.(false);
    });
  }
}

export function openAppSettings(): void {
  if (typeof window === "undefined") return;
  const bridge = getMerchantBridge();
  if (bridge && typeof bridge.openAppSettings === "function") {
    try {
      bridge.openAppSettings();
    } catch {}
  }
}

export function requestAllPermissions(): void {
  if (typeof window === "undefined") return;
  const bridge = getMerchantBridge();
  if (bridge && typeof bridge.requestAllPermissions === "function") {
    try {
      bridge.requestAllPermissions();
    } catch {}
  }
  if ("Notification" in window && Notification.permission !== "granted") {
    void Notification.requestPermission().then((perm) => {
      if (perm === "granted") {
        import("@/api/core/firebase-messaging").then((m) => m.requestPushNotificationPermission()).catch(() => {});
      }
    });
  }
  if ("geolocation" in navigator) {
    navigator.geolocation.getCurrentPosition(
      () => {
        try { window.localStorage.setItem("qp_loc_granted", "true"); } catch {}
      },
      () => {},
      { timeout: 6000 }
    );
  }
}

export function areAllMerchantPermissionsGranted(): boolean {
  if (typeof window === "undefined") return false;
  const notif = areNotificationsEnabled();
  if (!isNativeAndroidApp()) {
    return Boolean(notif);
  }
  const battery = isBatteryOptimizationIgnored();
  const overlay = canDrawOverlays();
  const fsi = canUseFullScreenIntent();
  const location = isLocationGranted();
  const camera = isCameraGranted();
  return Boolean(battery && notif && overlay && fsi && location && camera);
}

export function getMerchantPermissionSnapshot() {
  const isNative = isNativeAndroidApp();
  const bridge = getMerchantBridge();
  let fcmTokenSynced = false;
  try {
    const tok =
      (bridge && typeof bridge.getNativeFcmToken === "function" && bridge.getNativeFcmToken()) ||
      window.localStorage.getItem("qp.partner.nativeFcmToken");
    fcmTokenSynced = Boolean(tok && String(tok).trim().length > 10);
  } catch {}
  return {
    platform: (isNative ? "android" : "web") as "android" | "web",
    notificationsGranted: areNotificationsEnabled(),
    overlayGranted: isNative ? canDrawOverlays() : true,
    fullScreenIntentGranted: isNative ? canUseFullScreenIntent() : true,
    batteryExempt: isNative ? isBatteryOptimizationIgnored() : true,
    locationGranted: isLocationGranted(),
    cameraGranted: isCameraGranted(),
    fcmTokenSynced,
    verifiedAt: new Date().toISOString(),
  };
}

export function hasCompletedPermissionsOnboarding(): boolean {
  if (typeof window === "undefined") return false;
  return areAllMerchantPermissionsGranted() && localStorage.getItem("qp_permissions_onboarded") === "true";
}

export function setPermissionsOnboardingCompleted(): void {
  if (typeof window === "undefined") return;
  try {
    if (areAllMerchantPermissionsGranted()) {
      localStorage.setItem("qp_permissions_onboarded", "true");
    }
  } catch {}
}

export function canUseFullScreenIntent(): boolean {
  if (typeof window === "undefined") return true;
  const bridge = getMerchantBridge();
  if (bridge && typeof bridge.canUseFullScreenIntent === "function") {
    try {
      return Boolean(bridge.canUseFullScreenIntent());
    } catch {
      return true;
    }
  }
  return true;
}

export function requestFullScreenIntentPermission(): void {
  if (typeof window === "undefined") return;
  const bridge = getMerchantBridge();
  if (bridge && typeof bridge.requestFullScreenIntentPermission === "function") {
    try {
      bridge.requestFullScreenIntentPermission();
    } catch {}
  }
}

export function consumePendingOrderAction(): { action: "accept_order" | "view_order"; code: string } | null {
  if (typeof window === "undefined") return null;
  const bridge = getMerchantBridge();
  if (bridge && typeof bridge.consumePendingOrderAction === "function") {
    try {
      const raw = String(bridge.consumePendingOrderAction() || "").trim();
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed?.action && parsed?.code) {
        return {
          action: parsed.action === "accept_order" ? "accept_order" : "view_order",
          code: String(parsed.code),
        };
      }
    } catch {}
  }
  return null;
}

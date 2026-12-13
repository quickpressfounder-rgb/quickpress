/**
 * QuickPress Merchant Device Optimization Manager.
 * Handles Android Battery Optimization Ignore, Lockscreen Overlay,
 * Notification Channels, Camera & Location Permissions.
 */

export function isNativeAndroidApp(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean((window as any).QuickPressNativeBridge);
}

export function isBatteryOptimizationIgnored(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = (window as any).QuickPressNativeBridge;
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
  const bridge = (window as any).QuickPressNativeBridge;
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
  const bridge = (window as any).QuickPressNativeBridge;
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
  const bridge = (window as any).QuickPressNativeBridge;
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
  const bridge = (window as any).QuickPressNativeBridge;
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
  const bridge = (window as any).QuickPressNativeBridge;
  if (bridge && typeof bridge.openNotificationSettings === "function") {
    try {
      bridge.openNotificationSettings();
      return;
    } catch {}
  }
  if (typeof window !== "undefined" && "Notification" in window && Notification.permission !== "granted") {
    void Notification.requestPermission();
  }
}

export function isLocationGranted(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = (window as any).QuickPressNativeBridge;
  if (bridge && typeof bridge.isLocationGranted === "function") {
    try {
      return Boolean(bridge.isLocationGranted());
    } catch {
      return false;
    }
  }
  if (typeof window !== "undefined" && window.localStorage.getItem("qp_loc_granted") === "true") {
    return true;
  }
  return false;
}

export function requestLocationPermission(): void {
  if (typeof window === "undefined") return;
  const bridge = (window as any).QuickPressNativeBridge;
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
      },
      () => {},
      { timeout: 5000 }
    );
  }
}

export function isCameraGranted(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = (window as any).QuickPressNativeBridge;
  if (bridge && typeof bridge.isCameraGranted === "function") {
    try {
      return Boolean(bridge.isCameraGranted());
    } catch {
      return false;
    }
  }
  if (typeof window !== "undefined" && window.localStorage.getItem("qp_cam_granted") === "true") {
    return true;
  }
  return false;
}

export function requestCameraPermission(): void {
  if (typeof window === "undefined") return;
  const bridge = (window as any).QuickPressNativeBridge;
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
    }).catch(() => {});
  }
}

export function openAppSettings(): void {
  if (typeof window === "undefined") return;
  const bridge = (window as any).QuickPressNativeBridge;
  if (bridge && typeof bridge.openAppSettings === "function") {
    try {
      bridge.openAppSettings();
    } catch {}
  }
}

export function requestAllPermissions(): void {
  if (typeof window === "undefined") return;
  const bridge = (window as any).QuickPressNativeBridge;
  if (bridge && typeof bridge.requestAllPermissions === "function") {
    try {
      bridge.requestAllPermissions();
    } catch {}
  }
  // Also request web notifications if supported
  if ("Notification" in window && Notification.permission === "default") {
    void Notification.requestPermission();
  }
  if ("geolocation" in navigator) {
    navigator.geolocation.getCurrentPosition(() => {}, () => {});
  }
}

export function areAllMerchantPermissionsGranted(): boolean {
  if (typeof window === "undefined") return false;
  const battery = isBatteryOptimizationIgnored() || localStorage.getItem("qp_perm_battery") === "true";
  const notif = areNotificationsEnabled() || localStorage.getItem("qp_perm_notifications") === "true";
  const overlay = canDrawOverlays() || localStorage.getItem("qp_perm_overlay") === "true";
  const location = isLocationGranted() || localStorage.getItem("qp_perm_location") === "true";
  const camera = isCameraGranted() || localStorage.getItem("qp_perm_camera") === "true";

  return Boolean(battery && notif && overlay && location && camera);
}

export function hasCompletedPermissionsOnboarding(): boolean {
  if (typeof window === "undefined") return false;
  return localStorage.getItem("qp_permissions_onboarded") === "true";
}

export function setPermissionsOnboardingCompleted(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem("qp_permissions_onboarded", "true");
  } catch {}
}

export function canUseFullScreenIntent(): boolean {
  if (typeof window === "undefined") return true;
  const bridge = (window as any).QuickPressNativeBridge;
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
  const bridge = (window as any).QuickPressNativeBridge;
  if (bridge && typeof bridge.requestFullScreenIntentPermission === "function") {
    try {
      bridge.requestFullScreenIntentPermission();
    } catch {}
  }
}

export function consumePendingOrderAction(): { action: "accept_order" | "view_order"; code: string } | null {
  if (typeof window === "undefined") return null;
  const bridge = (window as any).QuickPressNativeBridge;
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

/**
 * QuickPress Rider / Captain — Native Android Firebase Cloud Messaging (FCM) Client.
 * Web browser push service workers are disabled; Captain runs exclusively on Android APK.
 */

import { readToken } from "./session-store";
import { apiPostJson, apiDeleteJson } from "./transport";

let currentToken: string | null = null;

export function isPushNotificationSupported(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = (window as any).QuickPressNativeBridge || (window as any).QuickPressRiderBridge;
  return Boolean(bridge && typeof bridge.getNativeFcmToken === "function");
}

export function getNotificationPermission(): NotificationPermission {
  return isPushNotificationSupported() ? "granted" : "denied";
}

export async function syncNativeFcmToken(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  try {
    const bridge = (window as any).QuickPressNativeBridge || (window as any).QuickPressRiderBridge;
    if (!bridge || typeof bridge.getNativeFcmToken !== "function") return null;

    const nativeToken = bridge.getNativeFcmToken();
    if (nativeToken && typeof nativeToken === "string" && nativeToken.trim().length > 10) {
      const cleanToken = nativeToken.trim();
      currentToken = cleanToken;
      if (!readToken()) {
        return cleanToken;
      }
      console.log("[Rider-FCM] Syncing native Android FCM token to backend:", cleanToken.slice(0, 18) + "...");
      try {
        await apiPostJson("/api/notifications/fcm-token", {
          token: cleanToken,
          device: "android",
          deviceType: "android",
          role: "rider",
        });
      } catch (apiErr) {
        console.debug("[Rider-FCM] Native token sync notice:", apiErr);
      }
      return cleanToken;
    }
  } catch (err) {
    console.debug("[Rider-FCM] syncNativeFcmToken error:", err);
  }
  return null;
}

export async function requestPushNotificationPermission(): Promise<string | null> {
  const native = await syncNativeFcmToken();
  if (native) {
    return native;
  }

  const isNative =
    typeof window !== "undefined" &&
    Boolean((window as any).QuickPressNativeBridge || (window as any).QuickPressRiderBridge);

  if (isNative) {
    await new Promise((r) => setTimeout(r, 600));
    const retryNative = await syncNativeFcmToken();
    if (retryNative) return retryNative;
  }

  return null;
}

export async function setupForegroundMessageListener(
  _onCustomMessage?: (payload: any) => void
): Promise<(() => void) | null> {
  // Foreground FCM delivery in Captain APK is handled natively via QuickPressFirebaseService.java & MainActivity.java
  return null;
}

export async function unregisterPushNotifications(): Promise<void> {
  if (currentToken) {
    try {
      await apiDeleteJson("/api/notifications/fcm-token", {
        params: { token: currentToken },
      });
    } catch {
      // Best-effort cleanup
    }
    currentToken = null;
  }
}

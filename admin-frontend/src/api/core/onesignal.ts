/**
 * OneSignal Web Push Notification Engine — QuickPress Admin.
 */

export const ONESIGNAL_APP_ID =
  (typeof import.meta !== "undefined" &&
    typeof (import.meta as any).env?.VITE_ONESIGNAL_APP_ID === "string" &&
    (import.meta as any).env.VITE_ONESIGNAL_APP_ID.trim()) ||
  "";

declare global {
  interface Window {
    OneSignalDeferred?: Array<(OneSignal: any) => void | Promise<void>>;
    OneSignal?: any;
  }
}

let isInitialized = false;

export function initOneSignal(): void {
  if (typeof window === "undefined" || isInitialized || !ONESIGNAL_APP_ID) return;
  isInitialized = true;

  window.OneSignalDeferred = window.OneSignalDeferred || [];
  window.OneSignalDeferred.push(async function (OneSignal: any) {
    try {
      await OneSignal.init({
        appId: ONESIGNAL_APP_ID,
        allowLocalhostAsSecureOrigin: true,
        notifyButton: {
          enable: false,
        },
      });
    } catch (err: any) {
      const isUnconfigured =
        String(err?.message || "").includes("not configured") ||
        String(err?.message || "").includes("App not configured");
      if (!isUnconfigured) {
        console.warn("[OneSignal-Admin] Init warning:", err);
      }
    }
  });
}

export async function onesignalLogin(adminId: string): Promise<void> {
  if (typeof window === "undefined" || !adminId) return;

  initOneSignal();
  window.OneSignalDeferred = window.OneSignalDeferred || [];
  window.OneSignalDeferred.push(async function (OneSignal: any) {
    try {
      await OneSignal.login(adminId);
    } catch (err) {
      console.warn("[OneSignal-Admin] Login error:", err);
    }
  });
}

export async function onesignalLogout(): Promise<void> {
  if (typeof window === "undefined") return;

  window.OneSignalDeferred = window.OneSignalDeferred || [];
  window.OneSignalDeferred.push(async function (OneSignal: any) {
    try {
      await OneSignal.logout();
    } catch (err) {
      console.warn("[OneSignal-Admin] Logout error:", err);
    }
  });
}

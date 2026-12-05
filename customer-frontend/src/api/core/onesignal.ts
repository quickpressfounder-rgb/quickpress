/**
 * OneSignal Web & Mobile Push Notification Engine — QuickPress.
 *
 * Provides:
 * 1. Safe client initialization only when a valid VITE_ONESIGNAL_APP_ID is present.
 * 2. User identification (login / logout) mapping to Backend JWT user ID.
 * 3. Synchronization of subscription IDs with FastAPI Backend.
 */
import { apiBaseUrl } from "../customer/api/config";

function readEnvAppId(): string {
  try {
    const val = (import.meta as any).env?.VITE_ONESIGNAL_APP_ID;
    return typeof val === "string" ? val.trim() : "";
  } catch {
    return "";
  }
}

let activeAppId: string = readEnvAppId();

export const ONESIGNAL_APP_ID = activeAppId;

declare global {
  interface Window {
    OneSignalDeferred?: Array<(OneSignal: any) => void | Promise<void>>;
    OneSignal?: any;
  }
}

let isInitialized = false;

export function isOneSignalEnabled(): boolean {
  const currentId = activeAppId || readEnvAppId();
  return Boolean(
    typeof window !== "undefined" &&
    currentId &&
    currentId.length > 10
  );
}

/**
 * Initializes OneSignal Web SDK safely using environment variables or backend config.
 */
export async function initOneSignal(): Promise<void> {
  if (typeof window === "undefined" || isInitialized) return;

  if (!activeAppId) {
    activeAppId = readEnvAppId();
  }

  // If not configured in client environment, dynamically resolve from backend endpoint
  if (!activeAppId) {
    try {
      const res = await fetch(`${apiBaseUrl().replace(/\/+$/, "")}/api/notifications/onesignal/config`);
      const data = await res.json();
      if (data?.appId) {
        activeAppId = String(data.appId).trim();
      }
    } catch { }
  }

  if (!activeAppId || activeAppId.length <= 10) return;
  isInitialized = true;

  // Dynamically load OneSignal Web SDK v16 script if not already in document
  if (typeof document !== "undefined" && !document.getElementById("onesignal-sdk")) {
    const s = document.createElement("script");
    s.id = "onesignal-sdk";
    s.src = "https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js";
    s.defer = true;
    document.head.appendChild(s);
  }

  window.OneSignalDeferred = window.OneSignalDeferred || [];
  window.OneSignalDeferred.push(async function (OneSignal: any) {
    try {
      if (!OneSignal || typeof OneSignal.init !== "function") return;
      await OneSignal.init({
        appId: activeAppId,
        allowLocalhostAsSecureOrigin: true,
        notifyButton: {
          enable: false,
        },
      });

      // Listen for subscription changes and sync with backend
      OneSignal.User?.PushSubscription?.addEventListener?.("change", async (event: any) => {
        const subscriptionId = event?.current?.id;
        if (subscriptionId) {
          await syncPlayerIdWithBackend(subscriptionId);
        }
      });
    } catch (err) {
      console.debug("[OneSignal] Init notice:", err);
    }
  });
}

/**
 * Syncs the OneSignal player / subscription ID with the Python backend.
 */
async function syncPlayerIdWithBackend(playerId: string): Promise<void> {
  try {
    const token =
      localStorage.getItem("qp_access_token") ||
      sessionStorage.getItem("qp_access_token");
    if (!token) return;

    await fetch(`${apiBaseUrl().replace(/\/+$/, "")}/api/notifications/onesignal/player-id`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ playerId, deviceType: "web" }),
    });
  } catch {
    // Non-blocking sync
  }
}

/**
 * Logs in the user in OneSignal using the Backend User ID as external_id.
 */
export async function onesignalLogin(userId: string): Promise<void> {
  if (!isOneSignalEnabled() || !userId) return;

  initOneSignal();
  window.OneSignalDeferred = window.OneSignalDeferred || [];
  window.OneSignalDeferred.push(async function (OneSignal: any) {
    try {
      if (typeof OneSignal?.login === "function") {
        await OneSignal.login(userId);
        const subscriptionId = OneSignal.User?.PushSubscription?.id;
        if (subscriptionId) {
          await syncPlayerIdWithBackend(subscriptionId);
        }
      }
    } catch (err) {
      console.debug("[OneSignal] Login notice:", err);
    }
  });
}

/**
 * Logs out the user from OneSignal on sign-out.
 */
export async function onesignalLogout(): Promise<void> {
  if (!isOneSignalEnabled()) return;

  window.OneSignalDeferred = window.OneSignalDeferred || [];
  window.OneSignalDeferred.push(async function (OneSignal: any) {
    try {
      if (typeof OneSignal?.logout === "function") {
        await OneSignal.logout();
      }
    } catch (err) {
      console.debug("[OneSignal] Logout notice:", err);
    }
  });
}

/**
 * Requests push notification permission from the user.
 */
export async function requestOneSignalPermission(): Promise<boolean> {
  if (!isOneSignalEnabled()) return false;

  initOneSignal();
  return new Promise((resolve) => {
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async function (OneSignal: any) {
      try {
        const permission = await OneSignal.Notifications.requestPermission();
        resolve(permission === true || permission === "granted");
      } catch {
        resolve(false);
      }
    });
  });
}

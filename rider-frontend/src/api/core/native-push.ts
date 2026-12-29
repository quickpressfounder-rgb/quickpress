import { Capacitor } from "@capacitor/core";
import { apiPostJson } from "./transport";
import { readSession } from "./session-store";

let isInitialized = false;
const NATIVE_FCM_TOKEN_KEY = "qp.rider.nativeFcmToken";

function getBridge(): any {
  if (typeof window === "undefined") return null;
  return (window as any).QuickPressNativeBridge || (window as any).QuickPressRiderBridge || null;
}

function getStoredOrBridgeFcmToken(): string {
  if (typeof window === "undefined") return "";
  try {
    const bridgeTok = String(getBridge()?.getNativeFcmToken?.() || "").trim();
    if (bridgeTok) {
      window.localStorage.setItem(NATIVE_FCM_TOKEN_KEY, bridgeTok);
      return bridgeTok;
    }
  } catch {}
  try {
    return String(window.localStorage.getItem(NATIVE_FCM_TOKEN_KEY) || "").trim();
  } catch {
    return "";
  }
}

let retryScheduled = false;

export async function syncRiderFcmTokenWithIdentity(sessionLike?: any): Promise<void> {
  if (typeof window === "undefined") return;
  const storedSession = sessionLike || readSession("rider") || readSession();
  const riderId = String(
    storedSession?.riderId || storedSession?.account?.linkedId || storedSession?.account?.id || ""
  ).trim();
  const userId = String(storedSession?.userId || storedSession?.account?.id || "").trim();
  const phone = String(storedSession?.phone || storedSession?.account?.phone || "").trim();
  const authToken = String(storedSession?.token || "").trim();

  if ((!riderId && !userId && !phone) || !authToken) return;

  try {
    const bridge = getBridge();
    if (bridge?.setRiderAuthIdentity) {
      bridge.setRiderAuthIdentity(riderId, userId, phone, authToken);
    } else if (bridge?.setRiderIdentity) {
      bridge.setRiderIdentity(riderId, userId, phone);
    }
  } catch {}

  const token = getStoredOrBridgeFcmToken();
  if (!token) {
    if (!retryScheduled) {
      retryScheduled = true;
      setTimeout(() => {
        retryScheduled = false;
        void syncRiderFcmTokenWithIdentity(storedSession);
      }, 2000);
    }
    return;
  }

  try {
    const platform = Capacitor.isNativePlatform() ? Capacitor.getPlatform() : "android";
    await apiPostJson("/api/notifications/fcm-token", {
      token,
      device: platform,
      deviceType: platform,
      role: "rider",
      ...(riderId ? { riderId } : {}),
      ...(userId ? { userId } : {}),
      ...(phone ? { phone } : {}),
    });
  } catch (err) {
    console.debug("[NativePush] Rider identity token sync notice:", err);
  }
}

export async function initCapacitorPush(role: "customer" | "partner" | "rider" = "rider"): Promise<void> {
  if (typeof window === "undefined" || !Capacitor.isNativePlatform()) {
    return;
  }

  void syncRiderFcmTokenWithIdentity();

  if (isInitialized) {
    return;
  }
  isInitialized = true;

  try {
    const { PushNotifications } = await import("@capacitor/push-notifications");
    let permStatus = await PushNotifications.checkPermissions();

    if (permStatus.receive === "prompt") {
      permStatus = await PushNotifications.requestPermissions();
    }

    if (permStatus.receive !== "granted") {
      console.log(`[NativePush] Permission not granted: ${permStatus.receive}`);
      return;
    }

    // Register with Apple APNs / Google FCM
    await PushNotifications.register();

    // On registration success, persist & sync device token with authenticated captain identity
    await PushNotifications.addListener("registration", async (token) => {
      console.log(`[NativePush] Rider device token registered (${Capacitor.getPlatform()}):`, token.value);
      try {
        window.localStorage.setItem(NATIVE_FCM_TOKEN_KEY, token.value);
      } catch {}
      await syncRiderFcmTokenWithIdentity();
    });

    // On registration error
    await PushNotifications.addListener("registrationError", (error) => {
      console.warn("[NativePush] Error registering device token:", error);
    });

    // When a notification is received in foreground
    await PushNotifications.addListener("pushNotificationReceived", async (notification) => {
      const data = (notification?.data || {}) as Record<string, any>;
      if (data["kind"] === "order-stop-ring" || data["type"] === "order.stop_ring") {
        try {
          getBridge()?.stopBackgroundOrderRing?.();
        } catch {}
        try {
          const { stopOrderAlertSound } = await import("@/lib/captain-audio");
          stopOrderAlertSound();
        } catch {}
        return;
      }
      if (
        data["kind"] === "session-terminated" ||
        data["type"] === "rider.session_replaced" ||
        data["type"] === "session.terminated"
      ) {
        try {
          const current = readSession("rider") || readSession();
          const activeSid = String(data["activeSessionId"] || "").trim();
          let mySid = String((current as any)?.sessionId || "").trim();
          if (!mySid && current?.token) {
            const rawPart = current.token.split(".")[1];
            if (rawPart) {
              const j = JSON.parse(window.atob(rawPart.replace(/-/g, "+").replace(/_/g, "/")));
              mySid = String(j?.sid || "").trim();
            }
          }
          if (activeSid && mySid && mySid === activeSid) {
            return;
          }
          window.dispatchEvent(
            new CustomEvent("qp:rider:session_terminated", {
              detail: {
                ...data,
                reason: "logged_in_other_device",
                message:
                  "Aapki Captain ID dusre phone me login ho gayi hai, isliye is phone se logout kar diya gaya hai.",
              },
            }),
          );
        } catch {}
        return;
      }
      const suppressAlarm =
        String(data["suppressAlarm"] || "").toLowerCase() === "true" ||
        String(data["adminOverride"] || "").toLowerCase() === "true" ||
        String(data["actorRole"] || "").toLowerCase() === "admin";
      const isUrgentDispatch =
        !suppressAlarm &&
        (data["channel_id"] === "quickpress_urgent_dispatch" ||
          data["channel_id"] === "quickpress_urgent_dispatch_v2" ||
          String(data["ring_bell"] || "").toLowerCase() === "true" ||
          String(data["wake_screen"] || "").toLowerCase() === "true" ||
          ["new_order_offer", "order.rider_offer", "order.offer", "dispatch.offer"].includes(
            String(data["type"] || "")
          ) ||
          ["order-new", "rider-offer"].includes(String(data["kind"] || "")));

      console.log("[NativePush] Notification received in foreground:", notification);
      if (isUrgentDispatch) {
        try {
          const { playOrderAlertSound } = await import("@/lib/captain-audio");
          playOrderAlertSound();
        } catch {}
      }
      try {
        const { toast } = await import("sonner");
        toast.info(notification.title || "QuickPress Ride Dispatch", {
          description: notification.body || "New pickup offer received",
        });
      } catch {}
    });

    // When user taps on notification (banner, shade, lock screen)
    await PushNotifications.addListener("pushNotificationActionPerformed", (action) => {
      console.log("[NativePush] Notification action performed:", action);
      const data = action.notification.data || {};
      const targetUrl = data.url || (data.orderId ? `/orders` : "/");
      if (typeof window !== "undefined" && targetUrl) {
        if ((window as any).__qpNavigate) {
          (window as any).__qpNavigate(targetUrl);
        } else {
          window.location.href = targetUrl;
        }
      }
    });
  } catch (err) {
    console.debug("[NativePush] Capacitor Push init notice:", err);
  }
}

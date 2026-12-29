import { Capacitor } from "@capacitor/core";
import { apiPostJson } from "./transport";
import { readSession } from "./session-store";

let isInitialized = false;
const NATIVE_FCM_TOKEN_KEY = "qp.partner.nativeFcmToken";

function getStoredOrBridgeFcmToken(): string {
  if (typeof window === "undefined") return "";
  try {
    const bridgeTok = String((window as any).QuickPressNativeBridge?.getNativeFcmToken?.() || "").trim();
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

export async function syncPartnerFcmTokenWithIdentity(sessionLike?: any): Promise<void> {
  if (typeof window === "undefined") return;
  const storedSession = sessionLike || readSession("partner");
  const partnerId = String(
    storedSession?.partnerId || storedSession?.account?.linkedId || storedSession?.account?.id || ""
  ).trim();
  const userId = String(storedSession?.account?.id || storedSession?.userId || "").trim();
  const phone = String(storedSession?.phone || storedSession?.account?.phone || "").trim();
  const authToken = String(storedSession?.token || "").trim();

  if ((!partnerId && !userId && !phone) || !authToken) return;
  try {
    const bridge = (window as any).QuickPressNativeBridge || (window as any).QuickPressMerchantBridge;
    if (bridge?.setPartnerAuthIdentity) {
      bridge.setPartnerAuthIdentity(partnerId, userId, phone, authToken);
    } else if (bridge?.setPartnerIdentity) {
      bridge.setPartnerIdentity(partnerId, userId, phone);
    }
  } catch {}
  const token = getStoredOrBridgeFcmToken();
  if (!token) {
    if (!retryScheduled) {
      retryScheduled = true;
      setTimeout(() => {
        retryScheduled = false;
        void syncPartnerFcmTokenWithIdentity(storedSession);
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
      role: "partner",
      ...(partnerId ? { partnerId } : {}),
      ...(userId ? { userId } : {}),
      ...(phone ? { phone } : {}),
    });
  } catch (err) {
    console.debug("[NativePush] Identity token sync notice:", err);
  }
}

export async function initCapacitorPush(role: "customer" | "partner" | "rider" = "partner"): Promise<void> {
  if (typeof window === "undefined" || !Capacitor.isNativePlatform()) {
    return;
  }

  // Always attempt identity re-sync when called with active login
  void syncPartnerFcmTokenWithIdentity();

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

    // On registration success, persist and sync device token with authenticated partner identity
    await PushNotifications.addListener("registration", async (token) => {
      console.log(`[NativePush] Partner device token registered (${Capacitor.getPlatform()}):`, token.value);
      try {
        window.localStorage.setItem(NATIVE_FCM_TOKEN_KEY, token.value);
      } catch {}
      await syncPartnerFcmTokenWithIdentity();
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
          const { stopOrderAlarm } = await import("@/lib/order-alarm");
          stopOrderAlarm();
        } catch {}
        return;
      }
      const suppressAlarm =
        String(data["suppressAlarm"] || "").toLowerCase() === "true" ||
        String(data["adminOverride"] || "").toLowerCase() === "true" ||
        String(data["actorRole"] || "").toLowerCase() === "admin";
      const isUrgentOrder =
        !suppressAlarm &&
        (data["channel_id"] === "quickpress_urgent_dispatch" ||
          data["channel_id"] === "quickpress_urgent_dispatch_v2" ||
          String(data["ring_bell"] || "").toLowerCase() === "true" ||
          String(data["wake_screen"] || "").toLowerCase() === "true" ||
          ["new_order_offer", "order.created"].includes(String(data["type"] || "")) ||
          data["kind"] === "order-new");

      console.log("[NativePush] Notification received in foreground:", notification);
      if (isUrgentOrder) {
        try {
          const { startOrderAlarm } = await import("@/lib/order-alarm");
          startOrderAlarm(
            data["orderCode"] || data["code"] || data["orderId"] || "NEW",
            data["amount"],
            data["customerName"]
          );
          if (typeof window !== "undefined") {
            window.dispatchEvent(
              new CustomEvent("qp:partner:force_sync", {
                detail: {
                  orderId: data["orderId"] || "",
                  orderCode: data["orderCode"] || data["code"] || "",
                  redirectToOrders: true,
                },
              })
            );
          }
        } catch {}
      }
      try {
        const { toast } = await import("sonner");
        toast.info(notification.title || "QuickPress Order Alert", {
          description: notification.body || "New order update received",
        });
      } catch {}
    });

    // When user taps on notification (banner, shade, lock screen)
    await PushNotifications.addListener("pushNotificationActionPerformed", async (action) => {
      console.log("[NativePush] Notification action performed:", action);
      const data = action.notification.data || {};
      const orderCode = String(data.orderCode || data.code || data.orderId || "").trim();
      const targetUrl =
        data.url ||
        (data.kind === "order-new" || data.type === "order.created"
          ? `/orders?tab=new${orderCode ? `&focusOrder=${encodeURIComponent(orderCode)}` : ""}`
          : data.orderId
            ? `/orders?tab=new&focusOrder=${encodeURIComponent(orderCode)}`
            : "/orders");
      if (typeof window !== "undefined") {
        if (action.actionId === "accept" && orderCode) {
          const { stopOrderAlarm } = await import("@/lib/order-alarm");
          stopOrderAlarm();
          window.dispatchEvent(
            new CustomEvent("qp:partner:accept_order", { detail: { code: orderCode } })
          );
        }
        const { navigatePartnerSpa } = await import("@/lib/merchant-device-opt");
        navigatePartnerSpa(targetUrl);
      }
    });
  } catch (err) {
    console.debug("[NativePush] Capacitor Push init notice:", err);
  }
}

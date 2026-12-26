/**
 * Real-time Socket.IO client for Rider Cockpit.
 * Listens for instant order dispatches ('order.rider_offer', 'new_order_offer')
 * and triggers immediate audible siren bell alerts for the delivery captain.
 */

import { io, type Socket } from "socket.io-client";
import { readSession } from "../api/core/session-store";

let socket: Socket | null = null;
const offerListeners = new Set<(offer: any) => void>();
const statusListeners = new Set<(status: any) => void>();
const orderListeners = new Set<(order: any) => void>();
const walletListeners = new Set<(wallet: any) => void>();
const notificationListeners = new Set<(notif: any) => void>();
const supportListeners = new Set<(ev: any) => void>();
const paymentListeners = new Set<(payment: any) => void>();
const activeOrderRooms = new Set<string>();

const PRODUCTION_SOCKET_URL = "https://api.withquickpress.com";

function getSocketUrl(): string {
  if (typeof window === "undefined") return PRODUCTION_SOCKET_URL;
  const custom = import.meta.env["VITE_SOCKET_URL"] || import.meta.env["VITE_API_BASE_URL"];
  if (custom && typeof custom === "string" && custom.trim()) {
    const clean = custom.trim().replace(/\/+$/, "");
    if (clean.startsWith("http://") && window.location.protocol === "https:") {
      return clean.replace("http://", "https://");
    }
    return clean;
  }
  const isCapacitor = Boolean(
    (window as any).Capacitor?.isNativePlatform?.() ||
    (window as any).Capacitor !== undefined ||
    window.location.protocol === "capacitor:"
  );
  if (isCapacitor || window.location.protocol === "https:") {
    return PRODUCTION_SOCKET_URL;
  }
  return PRODUCTION_SOCKET_URL;
}

function joinRiderRooms(s: Socket) {
  if (!s || !s.connected) return;
  const session: any = readSession("rider") || readSession();
  const riderId = session?.["riderId"] || session?.["account"]?.["riderId"] || session?.["account"]?.["linkedId"] || "";
  const phone = (session?.["account"]?.["phone"] || session?.["phone"] || "").replace("+", "").trim();
  const userId = session?.["account"]?.["id"] || session?.["account"]?.["user_id"] || session?.["userId"] || "";

  if (riderId) {
    s.emit("join", `rider:${riderId}`);
    s.emit("room.join", `rider:${riderId}`);
  }
  if (phone) {
    s.emit("join", `rider:${phone}`);
    s.emit("join", `rider:+${phone}`);
    s.emit("join", `phone:${phone}`);
  }
  if (userId) {
    s.emit("join", `rider:${userId}`);
    s.emit("join", `user:${userId}`);
    s.emit("join", `customer:${userId}`);
  }
  s.emit("join", "riders");
  activeOrderRooms.forEach((oid) => {
    if (oid) {
      s.emit("join", `order:${oid}`);
      s.emit("room.join", `order:${oid}`);
    }
  });
}

export function joinRiderOrderRoom(orderId?: string | null): () => void {
  const cleanId = String(orderId || "").trim();
  if (!cleanId) return () => {};
  activeOrderRooms.add(cleanId);
  const s = initRiderSocket();
  if (s && s.connected) {
    s.emit("join", `order:${cleanId}`);
    s.emit("room.join", `order:${cleanId}`);
  }
  return () => {
    activeOrderRooms.delete(cleanId);
  };
}

function decodeSidFromToken(token?: string): string {
  if (!token || typeof window === "undefined") return "";
  try {
    const rawPart = token.split(".")[1];
    if (!rawPart) return "";
    const b64 = rawPart.replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(window.atob(b64));
    return String(json?.sid || "").trim();
  } catch {
    return "";
  }
}

export function disconnectRiderSocket(): void {
  if (socket) {
    try {
      socket.disconnect();
    } catch {}
    socket = null;
  }
}

export function syncRiderSocketAuth(sessionData?: any): void {
  const session: any = sessionData || readSession("rider") || readSession();
  const token = session?.["token"] || "";
  const riderId = session?.["riderId"] || session?.["account"]?.["riderId"] || session?.["account"]?.["linkedId"] || "";
  const phone = (session?.["account"]?.["phone"] || session?.["phone"] || "").replace("+", "").trim();
  const userId = session?.["account"]?.["id"] || session?.["account"]?.["user_id"] || session?.["userId"] || "";
  if (socket) {
    socket.auth = { role: "rider", riderId, userId, phone, token };
    if (socket.connected) {
      socket.disconnect();
      socket.connect();
    } else {
      socket.connect();
    }
    return;
  }
  initRiderSocket();
}

export function initRiderSocket(): Socket | null {
  if (typeof window === "undefined") return null;
  if (socket && socket.connected) return socket;

  const url = getSocketUrl();
  const session: any = readSession("rider") || readSession();
  const riderId = session?.["riderId"] || session?.["account"]?.["riderId"] || session?.["account"]?.["linkedId"] || "";
  const phone = (session?.["account"]?.["phone"] || session?.["phone"] || "").replace("+", "").trim();
  const userId = session?.["account"]?.["id"] || session?.["account"]?.["user_id"] || session?.["userId"] || "";
  const token = session?.["token"] || "";

  try {
    if (!socket) {
      socket = io(url, {
        transports: ["polling", "websocket"],
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 5000,
        timeout: 10000,
        auth: {
          role: "rider",
          riderId,
          userId,
          phone,
          token,
        },
      });

      socket.on("connect", () => {
        console.log("[RiderSocket] Connected to realtime dispatch gateway:", socket?.id);
        joinRiderRooms(socket!);
      });

      const recentOffersMap = new Map<string, number>();
      const handleOffer = (data: any) => {
        if (!data) return;
        const offerKey = String(data.orderId || data.rideId || data.id || data.offerId || "");
        if (offerKey) {
          const lastTime = recentOffersMap.get(offerKey) || 0;
          const now = Date.now();
          if (now - lastTime < 1500) {
            // Drop duplicate burst event for same order within 1.5 seconds
            return;
          }
          recentOffersMap.set(offerKey, now);
        }
        console.log("[RiderSocket] Realtime order offer received:", data);
        offerListeners.forEach((listener) => {
          try {
            listener(data);
          } catch (err) {
            console.error("[RiderSocket] Error in offer listener:", err);
          }
        });
      };

      const handleStatus = (data: any) => {
        console.log("[RiderSocket] Realtime rider status update received:", data);
        statusListeners.forEach((listener) => {
          try {
            listener(data);
          } catch (err) {
            console.error("[RiderSocket] Error in status listener:", err);
          }
        });
      };

      const handleOrderEvent = (data: any) => {
        console.log("[RiderSocket] Realtime order event received:", data);
        orderListeners.forEach((listener) => {
          try {
            listener(data);
          } catch (err) {
            console.error("[RiderSocket] Error in order listener:", err);
          }
        });
      };

      const handleWalletEvent = (data: any) => {
        console.log("[RiderSocket] Realtime wallet event received:", data);
        walletListeners.forEach((listener) => {
          try {
            listener(data);
          } catch (err) {
            console.error("[RiderSocket] Error in wallet listener:", err);
          }
        });
      };

      const handleNotifEvent = (data: any) => {
        console.log("[RiderSocket] Realtime notification received:", data);
        notificationListeners.forEach((listener) => {
          try {
            listener(data);
          } catch (err) {
            console.error("[RiderSocket] Error in notif listener:", err);
          }
        });
      };

      // Order Offer & Direct Trip Assignment events
      socket.on("order.trip_assigned", (data) => {
        console.log("[RiderSocket] Direct Trip Assigned event:", data);
        handleOrderEvent({ ...data, event: "order.trip_assigned" });
        handleOffer({ ...data, autoAssigned: true });
      });
      socket.on("order.rider_assigned", (data) => {
        console.log("[RiderSocket] Rider Assigned event:", data);
        handleOrderEvent({ ...data, event: "order.rider_assigned" });
      });
      socket.on("ride.claimed", (data) => {
        console.log("[RiderSocket] Ride Claimed event:", data);
        handleOrderEvent({ ...data, event: "ride.claimed" });
      });
      socket.on("order.claimed", (data) => {
        console.log("[RiderSocket] Order Claimed event:", data);
        handleOrderEvent({ ...data, event: "order.claimed" });
      });
      socket.on("order.stop_ring", (data) => {
        console.log("[RiderSocket] Instant Stop Ring event:", data);
        handleOrderEvent({ ...(data || {}), event: "order.stop_ring" });
      });
      socket.on("order.rider_offer", handleOffer);
      socket.on("new_order_offer", handleOffer);
      socket.on("order.offer", handleOffer);
      socket.on("dispatch.offer", handleOffer);
      socket.on("order.rider_searching", (data) => {
        handleOrderEvent(data);
      });
      socket.on("order.partner_accepted", (data) => {
        handleOrderEvent(data);
      });

      socket.on("rider.session_replaced", (data: any) => {
        try {
          const sess: any = readSession("rider") || readSession();
          if (!sess?.token) return;
          const mySid = String(sess?.sessionId || decodeSidFromToken(sess?.token) || "").trim();
          const activeSid = String(data?.activeSessionId || "").trim();
          if (activeSid && mySid && mySid === activeSid) {
            return;
          }
          console.warn("[RiderSocket] Session replaced on another device; forcing immediate logout.");
          disconnectRiderSocket();
          window.dispatchEvent(
            new CustomEvent("qp:rider:session_terminated", {
              detail: {
                ...(data || {}),
                reason: "logged_in_other_device",
                message:
                  data?.message ||
                  "Aapki Captain ID dusre phone me login ho gayi hai, isliye is phone se logout kar diya gaya hai.",
              },
            }),
          );
        } catch {}
      });
      socket.on("session.terminated", (data: any) => {
        try {
          const sess: any = readSession("rider") || readSession();
          if (!sess?.token) return;
          const mySid = String(sess?.sessionId || decodeSidFromToken(sess?.token) || "").trim();
          const activeSid = String(data?.activeSessionId || "").trim();
          if (activeSid && mySid && mySid === activeSid) {
            return;
          }
          disconnectRiderSocket();
          window.dispatchEvent(
            new CustomEvent("qp:rider:session_terminated", {
              detail: {
                ...(data || {}),
                reason: "logged_in_other_device",
                message:
                  data?.message ||
                  "Aapki Captain ID dusre phone me login ho gayi hai, isliye is phone se logout kar diya gaya hai.",
              },
            }),
          );
        } catch {}
      });

      // Rider status & online & approval events
      socket.on("rider.status_changed", handleStatus);
      socket.on("rider.online_status", handleStatus);
      socket.on("rider:status_updated", handleStatus);
      socket.on("rider:approved", handleStatus);
      socket.on("rider.approved", handleStatus);
      socket.on("rider:agreement_approved", handleStatus);

      // Order Lifecycle events
      socket.on("order.rider_assigned", handleOrderEvent);
      socket.on("order.partner_accepted", handleOrderEvent);
      socket.on("order.pickup_otp_pending", handleOrderEvent);
      socket.on("order.picked_up", handleOrderEvent);
      socket.on("order.at_partner", handleOrderEvent);
      socket.on("order.handover_confirmed", handleOrderEvent);
      socket.on("order.processing", handleOrderEvent);
      socket.on("order.processing_started", handleOrderEvent);
      socket.on("order.ready", handleOrderEvent);
      socket.on("order.ready_for_delivery", handleOrderEvent);
      socket.on("order.dispatch_otp_pending", handleOrderEvent);
      socket.on("order.dispatch_verified", handleOrderEvent);
      socket.on("order.out_for_delivery", handleOrderEvent);
      socket.on("order.delivery_otp_pending", handleOrderEvent);
      socket.on("order.delivered", handleOrderEvent);
      socket.on("order.completed", handleOrderEvent);
      socket.on("order.cancelled", (data) => handleOrderEvent({ ...data, event: "order.cancelled" }));
      socket.on("ride.cancelled", (data) => handleOrderEvent({ ...data, event: "ride.cancelled" }));
      socket.on("order.expired", (data) => handleOrderEvent({ ...data, event: "order.expired" }));
      socket.on("ride.expired", (data) => handleOrderEvent({ ...data, event: "ride.expired" }));
      socket.on("offer.expired", (data) => handleOrderEvent({ ...data, event: "offer.expired" }));
      socket.on("order.status_changed", handleOrderEvent);
      socket.on("order.payment_confirmed", (data) => {
        paymentListeners.forEach((listener) => {
          try {
            listener(data);
          } catch (err) {
            console.error("[RiderSocket] Error in payment listener:", err);
          }
        });
        handleOrderEvent({ ...(data || {}), event: "order.payment_confirmed" });
      });

      // Wallet events
      socket.on("wallet.updated", handleWalletEvent);

      // Notification events
      socket.on("admin_broadcast", handleNotifEvent);
      socket.on("notification_created", handleNotifEvent);

      // Live Support Chat events
      const handleSupportEvent = (data: any, eventName: string) => {
        supportListeners.forEach((listener) => {
          try {
            listener({ ...(data || {}), __event: eventName });
          } catch (err) {
            console.error("[RiderSocket] Error in support listener:", err);
          }
        });
      };
      socket.on("support:message", (d) => handleSupportEvent(d, "support:message"));
      socket.on("support_message", (d) => handleSupportEvent(d, "support_message"));
      socket.on("support:ticket_updated", (d) => handleSupportEvent(d, "support:ticket_updated"));

      socket.on("disconnect", (reason) => {
        console.log("[RiderSocket] Disconnected from gateway:", reason);
      });
    } else if (!socket.connected) {
      socket.connect();
    }

    return socket;
  } catch (err) {
    console.warn("[RiderSocket] Failed to initialize socket client:", err);
    return null;
  }
}

export function subscribeRiderOffers(callback: (offer: any) => void): () => void {
  offerListeners.add(callback);
  initRiderSocket();

  return () => {
    offerListeners.delete(callback);
  };
}

export function subscribeRiderStatus(callback: (status: any) => void): () => void {
  statusListeners.add(callback);
  initRiderSocket();

  return () => {
    statusListeners.delete(callback);
  };
}

export function subscribeRiderOrders(callback: (order: any) => void): () => void {
  orderListeners.add(callback);
  initRiderSocket();

  return () => {
    orderListeners.delete(callback);
  };
}

export function subscribeRiderWallet(callback: (wallet: any) => void): () => void {
  walletListeners.add(callback);
  initRiderSocket();

  return () => {
    walletListeners.delete(callback);
  };
}

export function subscribeRiderNotifications(callback: (notif: any) => void): () => void {
  notificationListeners.add(callback);
  initRiderSocket();

  return () => {
    notificationListeners.delete(callback);
  };
}

export function subscribeRiderSupport(callback: (event: any) => void): () => void {
  supportListeners.add(callback);
  initRiderSocket();

  return () => {
    supportListeners.delete(callback);
  };
}

export function subscribeOrderPayment(callback: (payment: any) => void): () => void {
  paymentListeners.add(callback);
  initRiderSocket();

  return () => {
    paymentListeners.delete(callback);
  };
}

export function emitRiderLocation(data: {
  lat: number;
  lng: number;
  orderId?: string;
  orderCode?: string;
  heading?: number;
  speed?: number;
}): void {
  const s = socket && socket.connected ? socket : initRiderSocket();
  if (!s) return;

  const session: any = readSession("rider") || readSession();
  const riderId =
    session?.["riderId"] ||
    session?.["account"]?.["riderId"] ||
    session?.["account"]?.["linkedId"] ||
    "";

  const payload = {
    riderId,
    orderId: data.orderId,
    orderCode: data.orderCode,
    id: data.orderId,
    code: data.orderCode,
    coords: { lat: data.lat, lng: data.lng },
    lat: data.lat,
    lng: data.lng,
    latitude: data.lat,
    longitude: data.lng,
    heading: data.heading,
    speed: data.speed,
    at: new Date().toISOString(),
  };

  s.emit("update_location", payload);
  s.emit("captain_location_update", payload);
  s.emit("location.update", payload);
  s.emit("rider.location", payload);
}



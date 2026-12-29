// QuickPress Partner — Firebase Cloud Messaging Service Worker
// Listens for background incoming order notifications and status updates.

importScripts("https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js");

self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  if (!event.data) return;

  try {
    const payload = event.data.json();
    const notification = payload.notification || {};
    const data = payload.data || {};
    const kind = String(data.kind || "").toLowerCase();
    const type = String(data.type || "").toLowerCase();

    if (kind === "order-stop-ring" || type === "order.stop_ring") {
      event.waitUntil(
        (async () => {
          const allNotifs = await self.registration.getNotifications();
          for (const n of allNotifs) {
            const nData = n.data || {};
            if (!data.orderId || nData.orderId === data.orderId || n.tag === `partner_order_${data.orderId}`) {
              n.close();
            }
          }
          const clientList = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
          for (const client of clientList) {
            client.postMessage({ type: "QP_STOP_RING", orderId: data.orderId, orderCode: data.orderCode });
          }
        })()
      );
      return;
    }

    const title = notification.title || data.title || "⚡ New Order Received!";
    const body = notification.body || data.body || data.message || "A new order requires partner acceptance.";
    const icon = notification.icon || data.icon || "/favicon.png";
    const orderRef = data.orderCode || data.orderId || "";
    const isNewOrder = kind === "order-new" || type === "order.created";
    const clickUrl =
      data.url ||
      (isNewOrder && orderRef
        ? `/orders?tab=new&focusOrder=${encodeURIComponent(orderRef)}`
        : "/orders?tab=new");

    const options = {
      body: body,
      icon: icon,
      badge: "/favicon.png",
      vibrate: [300, 100, 300, 100, 300],
      tag: data.orderId ? `partner_order_${data.orderId}` : "quickpress_partner_notification",
      renotify: true,
      requireInteraction: true,
      data: {
        url: clickUrl,
        orderId: data.orderId,
        orderCode: data.orderCode || orderRef,
        ...data,
      },
      actions: [
        { action: "accept", title: "Accept Order" },
        { action: "view", title: "Open Orders" },
        { action: "dismiss", title: "Dismiss" },
      ],
    };

    event.waitUntil(
      Promise.all([
        self.registration.showNotification(title, options),
        ...(isNewOrder
          ? [
              self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
                for (const client of clientList) {
                  client.postMessage({
                    type: "QP_NEW_ORDER_PUSH",
                    orderId: data.orderId,
                    orderCode: data.orderCode || orderRef,
                  });
                }
              }),
            ]
          : []),
      ])
    );
  } catch (err) {
    console.debug("[Partner-FCM-SW] Error parsing push payload:", err);
  }
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  if (event.action === "dismiss") {
    return;
  }

  const targetUrl = (event.notification.data && event.notification.data.url) || "/orders?tab=new";

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url && "focus" in client) {
            client.focus();
            client.postMessage({ type: "QP_STOP_RING" });
            if (event.action === "go_online") {
              client.postMessage({ type: "QP_GO_ONLINE" });
            } else if (event.action === "accept" && (event.notification.data?.orderId || event.notification.data?.orderCode)) {
              client.postMessage({
                type: "QP_ACCEPT_ORDER",
                orderId: event.notification.data.orderId || event.notification.data.orderCode,
                orderCode: event.notification.data.orderCode,
              });
            }
            if ("navigate" in client && targetUrl) {
              return client.navigate(targetUrl);
            }
            return client;
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      })
  );
});

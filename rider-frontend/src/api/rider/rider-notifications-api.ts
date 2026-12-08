// Rider notifications data layer — backed by FastAPI and MongoDB.
import { apiGetJson, apiPostJson } from "../core/transport";
import type { RiderNotification, RiderNotificationKind } from "@/shared/types/rider";

export type RawNotification = {
  id?: string;
  _id?: string;
  title: string;
  message?: string;
  description?: string;
  body?: string;
  date?: string;
  createdAt?: string;
  time?: string;
  read?: boolean;
  kind?: string;
  orderId?: string;
  ticketId?: string;
  url?: string;
  route?: string;
};

const KIND_MAP: Record<string, RiderNotificationKind> = {
  order: "new-order",
  "new-order": "new-order",
  "partner-accepted": "new-order",
  "pickup-scheduled": "pickup-reminder",
  "pickup-reminder": "pickup-reminder",
  "pickup-completed": "delivery-reminder",
  "delivery-reminder": "delivery-reminder",
  processing: "delivery-reminder",
  "out-for-delivery": "delivery-reminder",
  delivered: "delivery-reminder",
  payment: "payment",
  payout: "payment",
  settlement: "payment",
  withdrawal: "payment",
  cod: "payment",
  earning: "payment",
  earnings: "payment",
  incentive: "payment",
  bonus: "payment",
  surge: "payment",
  wallet: "payment",
  cashback: "payment",
  system: "system",
  ticket: "system",
  support: "system",
  kyc: "system",
  verification: "system",
  agreement: "system",
  offer: "system",
};

export async function fetchRiderNotifications(): Promise<RiderNotification[]> {
  try {
    const items = await apiGetJson<RawNotification[]>("/api/rider/notifications");
    if (!Array.isArray(items)) return [];

    return items.map((item) => {
      const normalizedKind = String(item.kind ?? "system").trim().toLowerCase();
      const rawDate = item.date || item.createdAt;
      const computedTime =
        item.time ||
        (rawDate
          ? new Date(rawDate).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
          : "Recently");

      return {
        id: item.id || item._id || String(Math.random()),
        kind: KIND_MAP[normalizedKind] ?? "system",
        rawKind: normalizedKind,
        title: item.title,
        body: item.message || item.description || item.body || "",
        time: computedTime,
        ...(rawDate ? { date: rawDate } : {}),
        unread: !item.read,
        ...(item.orderId ? { orderId: item.orderId } : {}),
        ...(item.ticketId ? { ticketId: item.ticketId } : {}),
        ...(item.url || item.route ? { route: item.url || item.route } : {}),
      };
    });
  } catch (error) {
    console.warn("[rider-notifications-api] Failed to fetch notifications:", error);
    return [];
  }
}

export async function fetchUnreadCount(): Promise<number> {
  try {
    const res = await apiGetJson<{ ok: boolean; count: number }>("/api/rider/notifications/unread-count");
    return typeof res?.count === "number" ? res.count : 0;
  } catch {
    return 0;
  }
}

export async function markRiderNotificationRead(notificationId: string): Promise<void> {
  try {
    await apiPostJson(`/api/rider/notifications/${encodeURIComponent(notificationId)}/read`);
  } catch (err) {
    console.warn("[rider-notifications-api] Failed to mark read:", err);
  }
}

export async function markAllRiderNotificationsRead(): Promise<void> {
  try {
    await apiPostJson("/api/rider/notifications/read-all");
  } catch (err) {
    console.warn("[rider-notifications-api] Failed to mark all read:", err);
  }
}

export async function sendTestNotification(title?: string, message?: string): Promise<void> {
  await apiPostJson("/api/rider/notifications/test", {
    title: title || "QuickPress Captain Dispatch Notice",
    message: message || "High-priority Captain Notification Pipeline connected & operational.",
    kind: "order",
  });
}

/**
 * Customer realtime: live order lifecycle + rider location.
 *
 * Covers Order Created → Partner Accepted → Rider Assigned → Rider Reached
 * Shop → Pickup Complete → Washing Started → Washing Finished → Ironing
 * Started → Out For Delivery → Rider Live Location → Delivered.
 */

import { useCallback, useState } from "react";

import {
  ORDER_EVENT_LABELS,
  ORDER_LIFECYCLE_EVENTS,
  SOCKET_EVENTS,
  rooms,
  type AnyRealtimePayload,
  type LocationEventPayload,
  type OrderEventPayload,
} from "@/api/core/socket-events";

import { useRealtimeEvent, useRealtimeRoom } from "./use-realtime";

export type OrderTimelineEntry = {
  event: string;
  label: string;
  at: string;
  message?: string | undefined;
};

export type RiderLocation = { lat: number; lng: number; heading?: number; speed?: number; at: string };

export type CustomerOrderRealtime = {
  status: string | null;
  etaMinutes: number | null;
  timeline: OrderTimelineEntry[];
  riderLocation: RiderLocation | null;
  lastEvent: OrderEventPayload | null;
};

export function useCustomerOrderRealtime(
  orderId: string | null | undefined,
  customerId?: string | null,
  orderCode?: string | null,
): CustomerOrderRealtime {
  const [statusState, setStatusState] = useState<{
    status: string | null;
    etaMinutes: number | null;
    lastEvent: OrderEventPayload | null;
  }>({ status: null, etaMinutes: null, lastEvent: null });
  const [timeline, setTimeline] = useState<OrderTimelineEntry[]>([]);
  const [riderLocation, setRiderLocation] = useState<RiderLocation | null>(null);

  useRealtimeRoom([
    orderId ? rooms.order(orderId) : "",
    orderCode && orderCode !== orderId ? rooms.order(orderCode) : "",
    customerId ? rooms.customer(customerId) : "",
  ]);

  const onOrderEvent = useCallback(
    (payload: AnyRealtimePayload, event: string) => {
      const order = payload as any;
      const targetId = order?.orderId || order?.id || order?.orderCode || order?.code;
      if (orderId && targetId) {
        const matches = targetId === orderId || (orderCode && targetId === orderCode);
        if (!matches) return;
      }
      setStatusState({
        status: order.status ?? event.replace("order.", ""),
        etaMinutes: order.etaMinutes ?? null,
        lastEvent: order,
      });
      setTimeline((current) => {
        // Duplicate prevention at the view layer too — same event never twice.
        if (current.some((entry) => entry.event === event)) return current;
        return [
          ...current,
          {
            event,
            label: ORDER_EVENT_LABELS[event] ?? event,
            at: order.at ?? new Date().toISOString(),
            message: order.message,
          },
        ];
      });
    },
    [orderId, orderCode],
  );

  useRealtimeEvent(ORDER_LIFECYCLE_EVENTS as string[], onOrderEvent);

  useRealtimeEvent([SOCKET_EVENTS.locationUpdated, "captain_location_update", "rider.location", "order:eta_updated"], (payload) => {
    const location = payload as any;
    if (!location) return;
    const targetOrderId = location.orderId || location.id || location.orderCode || location.code;
    if (orderId && targetOrderId) {
      const matches = targetOrderId === orderId || (orderCode && targetOrderId === orderCode);
      if (!matches) return;
    }
    if (location.etaMinutes !== undefined && location.etaMinutes !== null && !Number.isNaN(Number(location.etaMinutes))) {
      const nextEta = Math.max(0, Math.round(Number(location.etaMinutes)));
      setStatusState((prev) => (prev.etaMinutes === nextEta ? prev : { ...prev, etaMinutes: nextEta }));
    }
    const lat = Number(location.lat ?? location.latitude ?? location.coords?.lat);
    const lng = Number(location.lng ?? location.longitude ?? location.coords?.lng);
    if (!isNaN(lat) && !isNaN(lng) && lat !== 0 && lng !== 0) {
      setRiderLocation({
        lat,
        lng,
        ...(location.heading === undefined ? {} : { heading: Number(location.heading) }),
        ...(location.speedKmph !== undefined ? { speed: Number(location.speedKmph) } : (location.speed !== undefined ? { speed: Number(location.speed) } : {})),
        at: location.at ?? location.updatedAt ?? new Date().toISOString(),
      });
    }
  });

  return { ...statusState, timeline, riderLocation };
}

/**
 * Rider orders data layer — talks to the shared QuickPress backend.
 *
 *   GET  /api/rider/orders
 *   GET  /api/rider/orders/{id}
 *   POST /api/rider/orders/{id}/accept | pickup | drop-at-partner
 *   POST /api/rider/orders/{id}/start-delivery | deliver
 *
 * Signatures are unchanged, so every rider screen keeps working as-is.
 */

import type { RiderHistoryEntry, RiderOrder } from "@/shared/types/rider";

import { ApiError } from "../core/errors";
import { apiGetJson, apiPostJson, apiDeleteJson } from "../core/transport";
import { offlineSyncQueue } from "@/lib/offline-sync-queue";
import { riderLocationEngine } from "@/lib/rider-location-service";
import { safeStorage } from "@/lib/safe-storage";

async function collectLiveGpsTelemetry(override?: {
  lat?: number | undefined;
  lng?: number | undefined;
}): Promise<{ latitude?: number; longitude?: number; accuracy?: number; isMock: boolean }> {
  if (
    typeof override?.lat === "number" &&
    typeof override?.lng === "number" &&
    (Math.abs(override.lat) > 0.001 || Math.abs(override.lng) > 0.001)
  ) {
    return {
      latitude: override.lat,
      longitude: override.lng,
      isMock: Boolean(riderLocationEngine.getCurrentLocation()?.isMock),
    };
  }

  const snap = riderLocationEngine.getCurrentLocation();
  if (
    snap &&
    typeof snap.lat === "number" &&
    typeof snap.lng === "number" &&
    (Math.abs(snap.lat) > 0.001 || Math.abs(snap.lng) > 0.001)
  ) {
    return {
      latitude: snap.lat,
      longitude: snap.lng,
      ...(typeof snap.accuracy === "number" ? { accuracy: snap.accuracy } : {}),
      isMock: Boolean(snap.isMock),
    };
  }

  if (typeof navigator !== "undefined" && "geolocation" in navigator) {
    try {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 6000,
          maximumAge: 15000,
        });
      });
      return {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        ...(typeof pos.coords.accuracy === "number" ? { accuracy: pos.coords.accuracy } : {}),
        isMock: Boolean(
          (pos.coords as any).isMock ||
            (pos.coords as any).isFromMockProvider ||
            (pos.coords as any).mocked
        ),
      };
    } catch {
      const refreshedSnap = riderLocationEngine.getCurrentLocation();
      if (
        refreshedSnap &&
        typeof refreshedSnap.lat === "number" &&
        typeof refreshedSnap.lng === "number" &&
        (Math.abs(refreshedSnap.lat) > 0.001 || Math.abs(refreshedSnap.lng) > 0.001)
      ) {
        return {
          latitude: refreshedSnap.lat,
          longitude: refreshedSnap.lng,
          ...(typeof refreshedSnap.accuracy === "number" ? { accuracy: refreshedSnap.accuracy } : {}),
          isMock: Boolean(refreshedSnap.isMock),
        };
      }
      // Let backend enforce missing GPS if device location is unavailable
    }
  }

  return { isMock: Boolean(snap?.isMock) };
}

const RIDER_ORDERS_CACHE_KEY = "qp_cached_rider_orders_v1";

function readCachedRiderOrders(): RiderOrder[] {
  return safeStorage.getArray<RiderOrder>(RIDER_ORDERS_CACHE_KEY, []);
}

function writeCachedRiderOrders(orders: RiderOrder[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(RIDER_ORDERS_CACHE_KEY, JSON.stringify(orders));
  } catch {}
}

/** GET /api/rider/orders with 120 FPS offline-first cache */
export async function fetchRiderOrders(): Promise<RiderOrder[]> {
  try {
    const res = await apiGetJson<RiderOrder[] | { items: RiderOrder[] }>("/api/rider/orders?page_size=100");
    const items = Array.isArray(res) ? res : (res && Array.isArray((res as any).items) ? (res as any).items : []);
    if (items.length > 0) {
      writeCachedRiderOrders(items);
    }
    return items;
  } catch {
    return readCachedRiderOrders();
  }
}

export const WAITING_ORDERS_KEY = "qp_waiting_orders";
export const OPEN_WAITING_TAB_FLAG_KEY = "qp_open_tab_once";

/** Counts total individual garments across line items rather than line-item count. */
export function countOrderGarments(items: unknown, fallback: number | string = 0): number {
  if (Array.isArray(items) && items.length > 0) {
    const sum = items.reduce(
      (acc, it: any) => acc + Math.max(1, Number(it?.qty ?? it?.quantity ?? 1) || 1),
      0
    );
    if (sum > 0) return sum;
  }
  return Number(fallback || 0);
}

export function upsertWaitingOrderFromPayload(payload: any, fallback?: any, openWaitingTab = false): any[] {
  if (typeof window === "undefined") return [];
  const mergedSource = { ...(fallback || {}), ...(payload || {}) };
  const id = String(
    payload?.orderId ||
      payload?.id ||
      payload?._id ||
      fallback?.orderId ||
      fallback?.id ||
      ""
  ).trim();
  if (!id) return [];

  const nowIso = new Date().toISOString();
  const estMins = Number(
    mergedSource.processingEstimateMinutes ||
      (mergedSource as any)?.processingTimeline?.effectiveDurationHours * 60 ||
      120
  );
  const procStarted =
    mergedSource.processingStartedAt ||
    (mergedSource as any)?.processingTimeline?.processingStartedAt ||
    mergedSource.droppedAtStoreAt ||
    mergedSource.droppedAtPartnerAt ||
    mergedSource.updatedAt ||
    nowIso;
  const estReady =
    mergedSource.expectedReadyAt ||
    mergedSource.estimatedReadyAt ||
    (mergedSource as any)?.processingTimeline?.expectedReadyAt ||
    new Date(Date.parse(procStarted) + estMins * 60 * 1000).toISOString();

  const entry = {
    orderId: id,
    orderCode: String(
      mergedSource.orderCode || mergedSource.code || id.slice(-6).toUpperCase()
    ),
    partnerName:
      mergedSource.partnerName ||
      mergedSource.partner?.name ||
      "QuickPress Partner Store",
    partnerAddress:
      mergedSource.partnerAddress ||
      mergedSource.partner?.address ||
      "",
    customerName:
      mergedSource.customerName ||
      mergedSource.customer?.name ||
      "Customer",
    dropAddress:
      mergedSource.deliveryAddress ||
      mergedSource.dropAddress ||
      mergedSource.pickupAddress ||
      "",
    status: String(
      mergedSource.canonicalStatus || mergedSource.status || "processing_started"
    ).toLowerCase(),
    pickupPayout: Number(
      mergedSource.pickupLegPayout ||
        (Number(mergedSource.roundTripTotalFare || mergedSource.fare || 0) > 0
          ? Number(mergedSource.roundTripTotalFare || mergedSource.fare) / 2
          : 35)
    ),
    garmentsCount: countOrderGarments(
      mergedSource.items,
      mergedSource.garmentsCount || mergedSource.itemCount || 0
    ),
    processingStartedAt: procStarted,
    estimatedReadyAt: estReady,
    processingEstimateMinutes: estMins,
    rawOrder: { ...mergedSource, partnerHandoverConfirmed: true },
  };

  try {
    const raw = localStorage.getItem(WAITING_ORDERS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(parsed) ? parsed : [];
    const existing = list.find((w: any) => String(w.orderId || w.id) === id);
    const combined = {
      ...(existing || {}),
      ...entry,
      rawOrder: { ...(existing?.rawOrder || {}), ...entry.rawOrder },
    };
    const nextList = [combined, ...list.filter((w: any) => String(w.orderId || w.id) !== id)];
    localStorage.setItem(WAITING_ORDERS_KEY, JSON.stringify(nextList));
    if (openWaitingTab) {
      localStorage.setItem(OPEN_WAITING_TAB_FLAG_KEY, "waiting");
    }
    window.dispatchEvent(new CustomEvent("qp:waiting_orders_updated"));
    if (openWaitingTab) {
      window.dispatchEvent(new CustomEvent("qp:open_waiting_tab"));
    }
    return nextList;
  } catch {
    return [entry];
  }
}

/** GET /api/rider/orders/{id} with offline fallback */
export async function fetchRiderOrder(orderId: string): Promise<RiderOrder> {
  try {
    return await apiGetJson<RiderOrder>(`/api/rider/orders/${orderId}`);
  } catch (err) {
    const cached = readCachedRiderOrders().find((o) => o.orderId === orderId || (o as any).id === orderId);
    if (cached) return { ...(cached as any), _fromOfflineCache: true } as RiderOrder;
    throw err;
  }
}

/** POST /api/rider/orders/{id}/accept — rider acknowledges the assignment. */
export async function acceptRiderOrder(orderId: string) {
  try {
    const order = await apiPostJson<RiderOrder>(`/api/rider/orders/${orderId}/accept`);
    return { ok: true as const, orderId, order };
  } catch (err: any) {
    const isConflict =
      err?.status === 409 ||
      err?.status === 403 ||
      err?.kind === "conflict" ||
      /already accepted|already assigned|another|claimed|not available/i.test(err?.message || "");

    if (isConflict) {
      // Trip claimed by another Captain or no longer available - DO NOT enqueue offline sync!
      throw err;
    }

    offlineSyncQueue.enqueue(`/api/rider/orders/${orderId}/accept`, undefined, `Accept order ${orderId}`);
    const cached = readCachedRiderOrders().find((o) => o.orderId === orderId || (o as any).id === orderId);
    return { ok: true as const, orderId, order: (cached ? { ...cached, status: "accepted" as any } : null) as any };
  }
}

/** POST /api/rider/orders/{id}/reject */
export async function rejectRiderOrder(orderId: string) {
  try {
    const order = await apiPostJson<RiderOrder>(`/api/rider/orders/${orderId}/reject`, {
      reason: "Declined by rider",
    });
    return { ok: true as const, orderId, order };
  } catch {
    return { ok: false as const, orderId, order: null };
  }
}

function shouldEnqueueOffline(err: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  if (err instanceof ApiError) {
    return err.kind === "network" || err.kind === "timeout";
  }
  const msg = String((err as any)?.message || "").toLowerCase();
  return msg.includes("network") || msg.includes("failed to fetch") || msg.includes("timeout");
}

/** POST /api/rider/orders/{id}/pickup — laundry collected from the customer with optional bag tag and garment piece count */
export async function confirmPickup(
  orderId: string,
  otp: string,
  options?: {
    bagTag?: string;
    verifiedPieces?: number;
    notes?: string;
    bagPhotoUrl?: string;
    lat?: number;
    lng?: number;
  }
) {
  const gps = await collectLiveGpsTelemetry(options);
  const payload = {
    otp,
    bagTag: options?.bagTag,
    verifiedPieces: options?.verifiedPieces,
    notes: options?.notes,
    bagPhotoUrl: options?.bagPhotoUrl,
    ...gps,
  };
  try {
    const order = await apiPostJson<RiderOrder>(`/api/rider/orders/${orderId}/pickup`, payload);
    return { ok: true as const, orderId, order };
  } catch (err) {
    if (!shouldEnqueueOffline(err)) throw err;
    offlineSyncQueue.enqueue(`/api/rider/orders/${orderId}/pickup`, payload, `Pickup order ${orderId}`);
    const cached = readCachedRiderOrders().find((o) => o.orderId === orderId || (o as any).id === orderId);
    return { ok: true as const, orderId, order: (cached ? { ...cached, status: "picked_up" as any } : null) as any };
  }
}

/** POST /api/rider/orders/{id}/confirm-doorstep-pickup — Option 4: tag QR/Bag and verify piece count */
export async function confirmDoorstepPickup(
  orderId: string,
  payload: {
    bagTag: string;
    verifiedPieces: number;
    notes?: string;
    bagPhotoUrl?: string;
  }
) {
  try {
    const res = await apiPostJson<{ ok: boolean; doorstepPickup: any; bagTag: string }>(
      `/api/rider/orders/${orderId}/confirm-doorstep-pickup`,
      payload
    );
    return res;
  } catch (err) {
    if (!shouldEnqueueOffline(err)) throw err;
    offlineSyncQueue.enqueue(
      `/api/rider/orders/${orderId}/confirm-doorstep-pickup`,
      payload,
      `Doorstep pickup verify ${orderId}`
    );
    return { ok: true, doorstepPickup: { ...payload, verified: true }, bagTag: payload.bagTag };
  }
}

export interface RouteBatchSummary {
  riderId: string;
  totalActiveOrders: number;
  totalPickups: number;
  totalDeliveries: number;
  totalPiecesCarried: number;
  hasPriorityOverride?: boolean;
  stops: Array<{
    sequence: number;
    stopId?: string;
    orderId: string;
    orderCode?: string;
    type: "pickup" | "drop_partner" | "pickup_partner" | "delivery" | "drop_store" | string;
    stopType?: string;
    title: string;
    targetName: string;
    contactName?: string;
    address: string;
    phone: string;
    contactPhone?: string;
    lat: number;
    lng: number;
    distanceKm: number;
    bagTag: string;
    piecesCount: number;
    status: string;
    isNextStop: boolean;
    isNext?: boolean;
    priorityOverride?: boolean;
    otpRequired?: string;
  }>;
  inventoryBags: Array<{
    orderId: string;
    bagTag: string;
    piecesCount: number;
    customerName: string;
    deliveryAddress: string;
    status: string;
  }>;
}

/** GET /api/rider/route-batch — Option 5: Fetch sequenced multi-order batch and on-bike cargo manifest */
export async function fetchRouteBatch(lat?: number, lng?: number): Promise<RouteBatchSummary> {
  try {
    const query = lat != null && lng != null ? `?lat=${lat}&lng=${lng}` : "";
    return await apiGetJson<RouteBatchSummary>(`/api/rider/route-batch${query}`);
  } catch {
    return {
      riderId: "",
      totalActiveOrders: 0,
      totalPickups: 0,
      totalDeliveries: 0,
      totalPiecesCarried: 0,
      stops: [],
      inventoryBags: [],
    };
  }
}

/** POST /api/rider/route-batch/prioritize — Make this stop the top-priority next stop */
export async function prioritizeRouteStop(orderId: string, stopType: string): Promise<any> {
  try {
    return await apiPostJson("/api/rider/route-batch/prioritize", { orderId, stopType });
  } catch (err) {
    console.warn("Failed to prioritize route stop:", err);
    throw err;
  }
}

/** DELETE /api/rider/route-batch/prioritize — Reset priority order to auto-geographical TSP */
export async function clearRouteStopPriority(): Promise<any> {
  try {
    return await apiDeleteJson("/api/rider/route-batch/prioritize");
  } catch (err) {
    console.warn("Failed to clear route priority:", err);
    throw err;
  }
}

/** GET /api/rider/offers — live pending ride/laundry offers dispatched to this rider */
export async function fetchRiderOffers(): Promise<any[]> {
  try {
    const res = await apiGetJson<any[]>("/api/rider/offers");
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

/** POST /api/rider/orders/{id}/drop-at-partner */
export async function confirmDropAtPartner(orderId: string, optOut: boolean = false) {
  const gps = await collectLiveGpsTelemetry();
  const payload = {
    ...(optOut ? { opt_out: true, unable_to_deliver: true } : {}),
    ...gps,
  };
  try {
    const order = await apiPostJson<RiderOrder>(
      `/api/rider/orders/${orderId}/drop-at-partner`,
      payload
    );
    return { ok: true as const, orderId, order };
  } catch (err) {
    if (!shouldEnqueueOffline(err)) throw err;
    offlineSyncQueue.enqueue(`/api/rider/orders/${orderId}/drop-at-partner`, payload, `Drop at partner ${orderId}`);
    const cached = readCachedRiderOrders().find((o) => o.orderId === orderId || (o as any).id === orderId);
    return { ok: true as const, orderId, order: (cached ? { ...cached, status: "at_store" as any } : null) as any };
  }
}

/** POST /api/rider/orders/{id}/start-delivery — handover from partner to rider. */
export async function startDelivery(orderId: string, otp?: string) {
  const gps = await collectLiveGpsTelemetry();
  const payload = {
    ...(otp ? { otp } : {}),
    ...gps,
  };
  try {
    const order = await apiPostJson<RiderOrder>(
      `/api/rider/orders/${orderId}/start-delivery`,
      payload
    );
    return { ok: true as const, orderId, order };
  } catch (err) {
    if (!shouldEnqueueOffline(err)) throw err;
    offlineSyncQueue.enqueue(`/api/rider/orders/${orderId}/start-delivery`, payload, `Start delivery ${orderId}`);
    const cached = readCachedRiderOrders().find((o) => o.orderId === orderId || (o as any).id === orderId);
    return { ok: true as const, orderId, order: (cached ? { ...cached, status: "out_for_delivery" as any } : null) as any };
  }
}

/**
 * POST /api/rider/orders/{id}/deliver
 *
 * If the rider is still marked "ready for delivery" the backend advances the
 * order to out-for-delivery first, so one tap always works.
 */
export async function confirmDelivery(
  orderId: string,
  otp: string,
  options?: {
    garmentVerified?: boolean;
    verifiedPieces?: number;
    notes?: string;
    requirePaymentConfirmed?: boolean;
    cashCollected?: boolean;
  }
) {
  const gps = await collectLiveGpsTelemetry();
  const payload = {
    otp,
    garmentVerified: options?.garmentVerified ?? true,
    verifiedPieces: options?.verifiedPieces,
    notes: options?.notes,
    ...gps,
    ...(options?.requirePaymentConfirmed !== undefined
      ? { requirePaymentConfirmed: options.requirePaymentConfirmed }
      : {}),
    ...(options?.cashCollected !== undefined ? { cashCollected: options.cashCollected } : {}),
  };
  try {
    const order = await apiPostJson<RiderOrder>(`/api/rider/orders/${orderId}/deliver`, payload);
    return { ok: true as const, orderId, order };
  } catch (err) {
    if (!shouldEnqueueOffline(err)) throw err;
    offlineSyncQueue.enqueue(`/api/rider/orders/${orderId}/deliver`, payload, `Deliver order ${orderId}`);
    const cached = readCachedRiderOrders().find((o) => o.orderId === orderId || (o as any).id === orderId);
    return { ok: true as const, orderId, order: (cached ? { ...cached, status: "delivered" as any } : null) as any };
  }
}

/** Checkpoint 2: Rider confirms garment piece count with customer at doorstep before OTP verification. */
export async function confirmDoorstepGarments(
  orderId: string,
  options?: { verifiedPieces?: number; notes?: string }
) {
  return apiPostJson<{
    ok: boolean;
    doorstepDelivery: {
      verified: boolean;
      verifiedAt: string;
      verifiedBy: string;
      piecesDelivered: number;
      expectedPieces: number;
      hasDiscrepancy: boolean;
      notes: string;
      customerConfirmed: boolean;
    };
  }>(`/api/rider/orders/${orderId}/confirm-doorstep-garments`, options || {});
}

import { readSession } from "../core/session-store";

/** GET /api/rider/orders?scope=history — completed / cancelled trips. */
export async function fetchRiderHistory(): Promise<RiderHistoryEntry[]> {
  try {
    const sess = readSession("rider") || readSession();
    const riderId =
      (sess as any)?.account?.linkedId ??
      (sess as any)?.account?.id ??
      (sess as any)?.riderId ??
      (sess as any)?.id ??
      "";
    const params: Record<string, string> = { scope: "history" };
    if (riderId) params["rider_id"] = riderId;

    let res = await apiGetJson<any>("/api/rider/orders", {
      params,
    }).catch(() => null);

    if (!res || (Array.isArray(res) && res.length === 0)) {
      try {
        const hRes = await apiGetJson<any>("/api/rider/history", { params }).catch(() => null);
        if (Array.isArray(hRes) && hRes.length > 0) res = hRes;
      } catch {}
    }

    const orders = Array.isArray(res) ? res : res && Array.isArray((res as any).items) ? (res as any).items : [];

    return orders.map((order: any) => {
        const dist = Number(order.distanceKm ?? 0);
        const dur = Number(order.durationMinutes ?? 0);
        const pTransit = Number(order.pickupTransitMinutes ?? (dur > 0 ? Math.max(4, Math.round(dist * 1.5)) : 0));
        const sProc = Number(order.storeProcessingMinutes ?? (dur > 0 ? Math.max(8, Math.round(dur * 0.35)) : 0));
        const dTransit = Number(order.deliveryTransitMinutes ?? (dur > 0 ? Math.max(4, dur - pTransit - sProc) : 0));
        const amount = Number(
          order.amount ??
          order.deliverySettlement ??
          order.riderAmount ??
          order.financialSnapshot?.actualDeliveryFee ??
          order.financialSnapshot?.deliveryFee ??
          order.estimatedEarning ??
          order.riderPayout ??
          order.fare ??
          0
        );

        const outcome = ((): "completed" | "processing" | "cancelled" | "missed" | "excluded" => {
          const raw = String(order.outcome || order.status || "").toLowerCase();
          if (raw === "excluded") return "excluded";
          if (raw === "completed" || raw === "delivered" || raw === "delivery_otp_verified") return "completed";
          if (raw === "cancelled") return "cancelled";
          if (raw === "missed" || raw === "rejected" || raw === "declined" || raw === "expired" || raw === "claimed_by_other") return "missed";
          return "processing";
        })();

        return {
          id: order.id || order._id,
          code: order.code || order.orderCode || (order.id ? String(order.id).slice(-6).toUpperCase() : "ORD"),
          customerName: order.customerName || order.customer?.name || "Customer",
          customerPhone: order.customerPhone || order.customer?.phone || "",
          partnerName: order.partnerName || order.partner?.name || order.storeName || "Partner Store",
          partnerPhone: order.partnerPhone || order.partner?.phone || order.storePhone || "",
          pickupAddress: order.pickupAddress || order.pickupLocation?.address || order.pickupTitle || "",
          pickupPhone: order.pickupPhone || order.partnerPhone || "",
          pickupTime: order.pickupTime || order.pickedUpAt,
          acceptedTime: order.acceptedTime || order.assignedAt,
          arrivedPickupTime: order.arrivedPickupTime || order.arrivedAtPickupAt,
          pickupOtp: order.pickupOtp || (typeof order.otp?.pickup === "object" ? order.otp?.pickup?.code : order.otp?.pickup) || "",
          storeName: order.storeName || order.partnerName || "Partner Store",
          storeAddress: order.storeAddress || order.partnerAddress || "",
          storePhone: order.storePhone || order.partnerPhone || "",
          storeArrivalTime: order.storeArrivalTime,
          storeDispatchTime: order.storeDispatchTime || order.dispatchedAt,
          dispatchOtp: order.dispatchOtp || (typeof order.otp?.dispatch === "object" ? order.otp?.dispatch?.code : order.otp?.dispatch) || "",
          bagCount: Number(order.bagCount || (order.items ? order.items.length : 1)),
          itemSummary: order.itemSummary || (order.items ? `${order.items.length} items` : ""),
          storeNotes: order.storeNotes || "",
          dropAddress: order.dropAddress || order.deliveryAddress || order.dropLocation?.address || order.dropTitle || "",
          deliveryArrivalTime: order.deliveryArrivalTime,
          deliveredTime: order.deliveredTime || order.deliveredAt,
          deliveryOtp: order.deliveryOtp || (typeof order.otp?.delivery === "object" ? order.otp?.delivery?.code : order.otp?.delivery) || "",
          date: order.date || order.placedAt || order.deliveredAt || order.createdAt || new Date().toISOString(),
          amount: amount,
          pickupLegSettled: Boolean(order.pickupLegSettled),
          orderTotal: Number(order.orderTotal || order.total_amount || order.amount || 0),
          distanceKm: dist,
          durationMinutes: dur,
          pickupTransitMinutes: pTransit,
          storeProcessingMinutes: sProc,
          deliveryTransitMinutes: dTransit,
          outcome,
          paymentType: order.paymentType || (order.paymentMode === "cod" ? "Cash on Delivery" : "Prepaid UPI"),
          paymentStatus: order.paymentStatus || (order.paymentMode === "cod" ? "COD COLLECTED" : "PAID ONLINE"),
          rideType: order.rideType || (order.type === "delivery" ? "Delivery Leg" : "Pickup Leg"),
          rating: Number(order.rating || 0),
          feedback: order.feedback || "",
          baseFare: Number(
            order.baseFare ??
            order.financialSnapshot?.actualDeliveryFee ??
            order.deliverySettlement ??
            amount ??
            0
          ),
          distanceBonus: Number(order.distanceBonus || 0),
          surgeBonus: Number(order.surgeBonus || 0),
          bagSurcharge: Number(order.bagSurcharge || 0),
          tipAmount: Number(order.tipAmount || 0),
          serviceCharges: Number(order.serviceCharges || 0),
          customerDeliveryFee: Number(order.customerDeliveryFee || 0),
          customerGst: Number(order.customerGst || 0),
          reviewed: Boolean(order.reviewed || order.riderReview),
          riderReview: order.riderReview || null,
        };
      });

  } catch {
    return [];
  }
}

export async function updateOrderStatus(orderId: string, status: string, otp?: string) {
  if (status === "delivered" && otp) {
    return confirmDelivery(orderId, otp);
  }
  return apiPostJson(`/api/rider/orders/${orderId}/status`, { status, otp });
}

/** POST /api/rider/orders/{id}/arrived — rider reached pickup location */
export async function confirmArrivalAtPickup(orderId: string) {
  const gps = await collectLiveGpsTelemetry();
  return apiPostJson<{ ok: boolean; status: string; orderId: string }>(`/api/rider/orders/${orderId}/arrived`, gps);
}

/** POST /api/rider/orders/{id}/arrived-store — rider reached partner store */
export async function confirmArrivalAtStore(orderId: string) {
  const gps = await collectLiveGpsTelemetry();
  return apiPostJson<{ ok: boolean; status: string; orderId: string }>(`/api/rider/orders/${orderId}/arrived-store`, gps);
}

/** POST /api/rider/orders/{id}/arrived-customer — rider reached customer delivery location */
export async function confirmArrivalAtCustomer(orderId: string) {
  const gps = await collectLiveGpsTelemetry();
  return apiPostJson<{ ok: boolean; status: string; orderId: string }>(`/api/rider/orders/${orderId}/arrived-customer`, gps);
}

/** POST /api/rider/orders/{id}/collect-cash — rider confirmed cash collection */
export async function collectCashPayment(orderId: string) {
  return apiPostJson<{ ok: boolean; message: string; orderId: string }>(`/api/rider/orders/${orderId}/collect-cash`);
}

export interface RazorpayQrResponse {
  ok: boolean;
  alreadyPaid?: boolean;
  orderId: string;
  qrId: string;
  entity?: string;
  qrString: string;
  qrImageUrl?: string;
  amount: number;
  expiresAt?: number;
  status: string;
  mode?: "live" | "test" | string;
  paymentId?: string;
  utr?: string;
}

export interface RazorpayQrStatusResponse {
  ok: boolean;
  paid: boolean;
  orderId: string;
  method?: "razorpay_upi" | "cash" | string;
  paymentMode?: string;
  paymentId?: string;
  utr?: string;
  qrId?: string;
  status?: string;
  amount?: number;
}

/** POST /api/rider/orders/{id}/razorpay-qr — auto-generate single-use Razorpay Dynamic QR */
export async function generateOrderRazorpayQr(orderId: string): Promise<RazorpayQrResponse> {
  return apiPostJson<RazorpayQrResponse>(
    `/api/rider/orders/${encodeURIComponent(orderId)}/razorpay-qr`
  );
}

/** GET /api/rider/orders/{id}/razorpay-qr/status — live Razorpay QR payment polling */
export async function checkOrderRazorpayQrStatus(
  orderId: string,
  qrId?: string
): Promise<RazorpayQrStatusResponse> {
  const qs = qrId ? `?qrId=${encodeURIComponent(qrId)}` : "";
  return apiGetJson<RazorpayQrStatusResponse>(
    `/api/rider/orders/${encodeURIComponent(orderId)}/razorpay-qr/status${qs}`
  );
}

/** POST /api/rider/orders/{id}/razorpay-qr/simulate — TEST-MODE ONLY simulation */
export async function simulateOrderRazorpayQrPaid(
  orderId: string,
  qrId?: string
): Promise<RazorpayQrStatusResponse> {
  return apiPostJson<RazorpayQrStatusResponse>(
    `/api/rider/orders/${encodeURIComponent(orderId)}/razorpay-qr/simulate`,
    { qrId }
  );
}

/** POST /api/rider/orders/{id}/rate-customer — rider rates customer */
export async function rateCustomerOrder(orderId: string, rating: number, tags: string[] = [], comment = "") {
  return apiPostJson<{ ok: boolean; message: string; orderId: string }>(`/api/rider/orders/${orderId}/rate-customer`, {
    rating,
    tags,
    comment,
  });
}

export interface RiderReviewPayload {
  customerRating: number;
  customerFeedback?: string;
  customerTags?: string[];
  storeRating?: number;
  storeFeedback?: string;
  storeTags?: string[];
}

/** POST /api/rider/orders/{id}/review — Captain rates Customer & Partner Store */
export async function submitRiderOrderReview(
  orderId: string,
  payload: RiderReviewPayload
): Promise<{ ok: boolean; message: string; review: any }> {
  return apiPostJson<{ ok: boolean; message: string; review: any }>(
    `/api/rider/orders/${encodeURIComponent(orderId)}/review`,
    payload
  );
}

/** GET /api/rider/orders/{id}/review — check if Captain has reviewed */
export async function fetchRiderOrderReview(orderId: string): Promise<any> {
  return apiGetJson<any>(`/api/rider/orders/${encodeURIComponent(orderId)}/review`);
}


/** POST /api/rider/orders/{id}/unable-to-deliver */
export async function reportUnableToDeliver(
  orderId: string,
  payload: {
    reason: string;
    remarks?: string;
    location?: { lat: number; lng: number; address?: string };
  }
) {
  return apiPostJson<{
    ok: boolean;
    status: string;
    handoverOtp: string;
    pickupLegPayout: number;
    deliveryLegPayout: number;
    message: string;
  }>(`/api/rider/orders/${orderId}/unable-to-deliver`, payload);
}

/** POST /api/rider/orders/{id}/verify-handover-otp */
export async function verifyHandoverOtp(orderId: string, otp: string) {
  return apiPostJson<{
    ok: boolean;
    status: string;
    orderId: string;
    transferredTo: string;
    deliveryPayout?: number;
    message: string;
  }>(`/api/rider/orders/${orderId}/verify-handover-otp`, { otp });
}

/** GET /api/rider/orders/{id}/handover-status */
export async function fetchHandoverStatus(orderId: string) {
  return apiGetJson<{
    ok: boolean;
    orderId: string;
    status: string;
    handoverOtp?: string;
    reason?: string;
    pickupLegPayout?: number;
    deliveryLegPayout?: number;
    transferRider?: {
      id: string;
      name: string;
      phone: string;
      vehicleNumber?: string;
    } | null;
  }>(`/api/rider/orders/${orderId}/handover-status`);
}

/** GET /api/rider/orders/{id}/dispatch-otp — Rider 2 queries their 4-digit Dispatch OTP to show to Partner */
export async function fetchDispatchOtp(orderId: string) {
  return apiGetJson<{
    ok: boolean;
    orderId: string;
    dispatchOtp?: string;
    isVerified?: boolean;
    partnerName?: string;
    partnerAddress?: string;
    partnerPhone?: string;
    custody?: string;
    status?: string;
    partnerHandoverConfirmed?: boolean;
    processingEstimateMinutes?: number;
    estimatedReadyAt?: string;
    processingStartedAt?: string;
  }>(`/api/rider/orders/${orderId}/dispatch-otp`);
}

/** POST /api/rider/orders/{id}/cancel-trip — Rider cancels an accepted trip before pickup (breakdown, emergency) */
export async function cancelTripByRider(orderId: string, reason: string) {
  return apiPostJson<{
    ok: boolean;
    rideId: string;
    orderId: string;
    status: string;
    message: string;
  }>(`/api/rider/orders/${orderId}/cancel-trip`, { reason });
}

/** Re-exported so screens can show backend error copy without importing core. */
export { ApiError };

const PICKUP_SUPERSEDED_STATUSES = new Set([
  "processing_started",
  "processing",
  "washing",
  "drying",
  "dry_cleaning",
  "ironing",
  "quality_check",
  "packed",
  "processing_completed",
  "ready_for_delivery",
  "ready",
  "ready-for-delivery",
  "delivery_rider_assigning",
  "delivery_rider_assigned",
  "delivery_rider_2_assigned",
  "delivery_rider_accepted",
  "dispatch_otp_pending",
  "dispatch_otp_verified",
  "out_for_delivery",
  "delivery_otp_pending",
  "delivery_otp_verified",
  "delivery_failed",
  "delivery_rider_reassigning",
  "delivery_reassignment_required",
  "handover_rider_assigned",
  "handover_otp_pending",
  "delivered",
  "completed",
  "cancelled",
  "failed",
]);

/** True once an order has moved past store handover into processing/delivery/reassignment or terminal states. */
export function isPickupLegSupersededStatus(
  status?: string | null,
  partnerHandoverConfirmed?: boolean
): boolean {
  const s = String(status || "").trim().toLowerCase();
  if (
    partnerHandoverConfirmed &&
    (s === "at_partner" || s === "at-partner" || s === "at_store" || s === "store_drop_confirmed" || s === "store_received")
  ) {
    return true;
  }
  return PICKUP_SUPERSEDED_STATUSES.has(s);
}




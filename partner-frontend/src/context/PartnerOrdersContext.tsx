import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

import type { PartnerOrder, PartnerOrderStatus } from "@/shared/types/partner";
import {
  acceptPartnerOrder,
  completePartnerOrder,
  confirmHandoverOrder,
  extendOrderPrepTime,
  fetchPartnerOrders,
  ownFleetDeliverOrder,
  ownFleetOutForDeliveryOrder,
  ownFleetPickupOrder,
  rejectPartnerOrder,
  startProcessingOrder,
  verifyPartnerDispatchOtp,
} from "@/api/partner/partner-orders-api";
import { toast } from "sonner";

import { HIGH_VALUE_THRESHOLD, type ManagedOrder, type OrderStage } from "../data/partner-orders-mock";
import {
  getUnifiedStatusLabel,
  getZomatoStageForStatus,
  normalizeOrderStatus,
} from "@/shared/types/order";
import { isPartnerSocketConnected, rebindPartnerSocket, subscribePartnerOrders } from "@/lib/partner-socket";
import { hasActiveSessionToken, readSession } from "@/api/core/session-store";
import { usePartnerOperationalSession } from "@/lib/auth-guard";
import {
  PartnerOrderCancelledAlertModal,
  type PartnerCancelledOrderAlert,
} from "../components/orders/PartnerOrderCancelledAlertModal";
import { partnerRoutes } from "../navigation/partner-routes";

/* ------------------------------------------------------------------ */
/* Filter / sort vocabulary                                            */
/* ------------------------------------------------------------------ */

export type OrderFilterId =
  | "today"
  | "tomorrow"
  | "completed"
  | "cancelled"
  | "refunded"
  | "cod"
  | "online"
  | "high_value";

export const ORDER_FILTERS: { id: OrderFilterId; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "tomorrow", label: "Tomorrow" },
  { id: "completed", label: "Completed" },
  { id: "refunded", label: "Refunded" },
  { id: "cod", label: "COD" },
  { id: "online", label: "Online Payment" },
  { id: "high_value", label: "High Value" },
];

export type OrderSortId = "latest" | "oldest" | "amount" | "nearest";

export const ORDER_SORTS: { id: OrderSortId; label: string }[] = [
  { id: "latest", label: "Latest" },
  { id: "oldest", label: "Oldest" },
  { id: "amount", label: "Highest Amount" },
  { id: "nearest", label: "Nearest Pickup" },
];

export function matchesFilter(order: ManagedOrder, filter: OrderFilterId) {
  switch (filter) {
    case "today":
      return order.pickupDay === "today";
    case "tomorrow":
      return order.pickupDay === "tomorrow";
    case "completed":
      return order.stage === "completed";
    case "cancelled":
      return order.stage === "cancelled";
    case "refunded":
      return (
        order.stage === "refunded" ||
        order.paymentStatus === "refunded" ||
        (order as any).refund_status === "completed" ||
        (order as any).refund_status === "processed" ||
        (order as any).refund_status === "refunded" ||
        Boolean((order as any).refund_id) ||
        Boolean((order as any).refundAmount && (order as any).refundAmount > 0) ||
        Boolean(order.refundStatus && order.refundStatus !== "none")
      );
    case "cod":
      return order.paymentMode === "cod";
    case "online":
      return order.paymentMode === "online";
    case "high_value":
      return order.amount >= HIGH_VALUE_THRESHOLD;
    default:
      return true;
  }
}

export function matchesQuery(order: ManagedOrder, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;

  // Clean alphanumeric and digits
  const qClean = q.replace(/^[#\s]+/, "");
  const digits = q.replace(/\D/g, "");

  // Match order code or ID (with or without #)
  const code = (order.code || "").toLowerCase();
  const id = (order.id || "").toLowerCase();
  if (code.includes(q) || code.includes(qClean) || id.includes(q) || id.includes(qClean)) {
    return true;
  }

  // Match customer name
  const custName = (order.customerName || "").toLowerCase();
  if (custName.includes(q) || custName.includes(qClean)) {
    return true;
  }

  // Match customer phone (3+ digits)
  const custPhone = (order.customerPhone || "").replace(/\D/g, "");
  if (digits.length >= 3 && custPhone.includes(digits)) {
    return true;
  }

  // Match item names or services
  if (Array.isArray(order.items)) {
    const hasMatchingItem = order.items.some((it) => {
      const itName = (it.name || "").toLowerCase();
      const itService = (it.service || "").toLowerCase();
      return itName.includes(q) || itService.includes(q);
    });
    if (hasMatchingItem) return true;
  }

  if (Array.isArray(order.services)) {
    const hasMatchingService = order.services.some((s) => (s || "").toLowerCase().includes(q));
    if (hasMatchingService) return true;
  }

  // Match pickup/delivery address
  const pickupAddr = (order.pickupAddress || "").toLowerCase();
  const deliveryAddr = (order.deliveryAddress || "").toLowerCase();
  if (pickupAddr.includes(q) || deliveryAddr.includes(q)) {
    return true;
  }

  // Match rider name
  const riderName = String(order.assignedRider || (order as any).rider?.name || "").toLowerCase();
  if (riderName && riderName.includes(q)) {
    return true;
  }

  return false;
}

export function sortOrders(list: ManagedOrder[], sort: OrderSortId) {
  const copy = [...list];
  switch (sort) {
    case "oldest":
      return copy.sort((a, b) => b.placedMinutesAgo - a.placedMinutesAgo);
    case "amount":
      return copy.sort((a, b) => b.amount - a.amount);
    case "nearest":
      return copy.sort((a, b) => a.distanceKm - b.distanceKm);
    case "latest":
    default:
      return copy.sort((a, b) => a.placedMinutesAgo - b.placedMinutesAgo);
  }
}

/* ------------------------------------------------------------------ */
/* Backend → view-model adapter                                        */
/* ------------------------------------------------------------------ */

const STATUS_TO_STAGE: Record<string, OrderStage> = {
  placed: "new",
  pending_partner_acceptance: "new",
  pending: "new",
  new: "new",
  accepted: "accepted",
  partner_accepted: "accepted",
  rider_searching: "accepted",
  rider_pickup_assigning: "accepted",
  pickup_rider_assigned: "pickup_pending",
  rider_assigned: "pickup_pending",
  rider_going_to_pickup: "pickup_pending",
  pickup_rider_accepted: "pickup_pending",
  rider_accepted: "pickup_pending",
  pickup_otp_pending: "pickup_pending",
  pickup_pending: "pickup_pending",
  arrived_pickup: "picked",
  pickup_otp_verified: "picked",
  picked: "picked",
  picked_up: "picked",
  in_transit_to_store: "picked",
  at_partner: "at_partner",
  "at-partner": "at_partner",
  at_store: "at_partner",
  "at-store": "at_partner",
  store_received: "at_partner",
  store_drop_confirmed: "at_partner",
  processing_started: "washing",
  processing: "washing",
  sorting: "washing",
  washing: "washing",
  drying: "washing",
  ironing: "ironing",
  dry_cleaning: "dry_cleaning",
  quality_check: "processing",
  packed: "ready",
  processing_completed: "ready",
  ready: "ready",
  ready_for_delivery: "ready",
  delivery_rider_assigning: "ready",
  delivery_rider_assigned: "ready",
  delivery_rider_2_assigned: "ready",
  delivery_rider_accepted: "ready",
  dispatch_otp_pending: "ready",
  dispatch_otp_verified: "out_for_delivery",
  out_for_delivery: "out_for_delivery",
  delivery_otp_pending: "out_for_delivery",
  delivery_failed: "out_for_delivery",
  delivery_rider_reassigning: "out_for_delivery",
  delivery_reassignment_required: "out_for_delivery",
  delivery_otp_verified: "completed",
  completed: "ready",
  delivered: "completed",
  cancelled: "cancelled",
  expired: "cancelled",
  no_rider_found: "cancelled",
  rejected: "cancelled",
  store_rejected: "cancelled",
  pickup_failed: "cancelled",
  customer_unavailable: "cancelled",
  payment_failed: "cancelled",
  cancelled_by_customer: "cancelled",
  cancelled_by_partner: "cancelled",
  cancelled_by_admin: "cancelled",
  refund_pending: "refunded",
  refunded: "refunded",
  refund_completed: "refunded",
  refund_processed: "refunded",
};

function toManagedOrder(order: PartnerOrder | any): ManagedOrder {
  const timeline = Array.isArray(order?.timeline) ? order.timeline : [];
  const items = Array.isArray(order?.items) ? order.items : [];
  const cancelledEntry = timeline.find((entry: any) => /reject|cancel/i.test(entry.label));
  const rawStatus = String(order?.canonicalStatus || order?.status || order?.stage || "new").toLowerCase().trim();
  const isCancelledByMeta = Boolean(
    order?.autoCancelled ||
    order?.cancelledBy ||
    order?.cancelledAt ||
    order?.cancelledReason ||
    order?.cancellationReason ||
    order?.payment?.status === "refunded" ||
    order?.paymentStatus === "refunded"
  );
  const effectiveStatus = (rawStatus === "cancelled" || isCancelledByMeta) ? "cancelled" : rawStatus;
  const canonicalStatus = normalizeOrderStatus(rawStatus, isCancelledByMeta ? "cancelled" : order?.canonicalStatus);
  const statusLabel = getUnifiedStatusLabel(rawStatus, canonicalStatus, order?.statusLabel);
  const zomatoStage = order?.zomatoStage || getZomatoStageForStatus(rawStatus, canonicalStatus);

  const isAcceptedByMeta = Boolean(
    order?.partnerAccepted ||
    order?.partnerAcceptedAt ||
    order?.partner_accepted_at ||
    order?.assignedRider ||
    order?.rider ||
    order?.riderName
  );

  let stage: OrderStage = STATUS_TO_STAGE[effectiveStatus] ?? "new";
  if (
    effectiveStatus === "completed" &&
    (order?.deliveredAt || order?.deliveryOtpVerified)
  ) {
    stage = "completed";
  }
  if (stage === "new" && isAcceptedByMeta) {
    stage = "accepted";
  }

  const rawAmount = Number(
    order?.amount ??
    order?.payableAmount ??
    order?.grandTotal ??
    order?.total ??
    order?.charges?.total ??
    0
  );
  const custName =
    order?.customerName ||
    order?.customer?.name ||
    order?.user?.name ||
    "QuickPress Customer";
  const custPhone =
    order?.customerPhone ||
    order?.customer?.phone ||
    order?.address?.phone ||
    "";
  const addressStr =
    order?.address ||
    order?.pickupAddress ||
    order?.deliveryAddress ||
    (typeof order?.address === "object" ? order?.address?.formatted || order?.address?.line || "" : "") ||
    "Customer Doorstep";
  const slotStr = order?.slot || order?.pickupTime || order?.pickup?.slot || "Today";
  const codeStr = String(order?.code || order?.order_code || order?.id || order?.orderId || "").trim();
  const idStr = String(order?.id || order?.orderId || order?._id || codeStr).trim();

  return {
    id: idStr,
    code: codeStr,
    stage,
    status: effectiveStatus,
    canonicalStatus,
    statusLabel,
    zomatoStage,
    customerName: custName,
    customerRating: 5.0,
    customerPhone: custPhone,
    customerOrders: 1,
    pickupAddress: addressStr,
    deliveryAddress: addressStr,
    pickupTime: slotStr,
    pickupDay: "today",
    deliveryEta: slotStr,
    distanceKm: 0,
    services: order?.serviceLabel ? [order.serviceLabel] : (Array.isArray(order?.services) ? order.services : ["Laundry Service"]),
    itemCount: order?.itemCount || items.reduce((sum: number, it: any) => sum + (it.qty || 1), 0) || 1,
    amount: rawAmount,
    paymentStatus: (effectiveStatus === "cancelled" || isCancelledByMeta) ? "refunded" : (order?.paymentMode === "cod" ? "pending" : "paid"),
    paymentMode: order?.paymentMode || order?.payment?.mode || "cod",
    placedAt: order?.placedAt || order?.createdAt || "Recently",
    placedMinutesAgo: 0,
    specialInstructions: order?.specialInstructions || order?.instructions || "",
    items: items.map((item: any) => ({
      id: item.id || item._id || "",
      name: item.name || "Laundry Service Item",
      service: order?.serviceLabel || "Laundry",
      qty: item.qty || 1,
      price: item.price || 0,
    })),
    charges: {
      subtotal: rawAmount,
      pickupFee: 0,
      taxes: 0,
      discount: 0,
      total: rawAmount,
    },
    timeline: timeline.map((entry: any) => ({ id: entry.id || "", label: entry.label || "", time: entry.time || "" })),
    invoiceNo: null,
    cancelReason: (effectiveStatus === "cancelled" || isCancelledByMeta)
      ? (order?.cancelledReason || order?.cancellationReason || cancelledEntry?.label || "Cancelled")
      : null,
    assignedRider: order?.riderName || order?.rider?.name || null,
    deliveryFleetMode: order?.deliveryFleetMode || (order?.usesOwnRiders ? "partner_own_fleet" : "quickpress_fleet"),
    usesOwnRiders: Boolean(order?.usesOwnRiders || order?.deliveryFleetMode === "partner_own_fleet"),
    partnerSelfDeliveryPayout:
      typeof order?.partnerSelfDeliveryPayout === "number" ? order.partnerSelfDeliveryPayout : 0,
    partnerAcceptedAt: order?.partnerAcceptedAt || order?.partner_accepted_at || null,
    cancelledBy: order?.cancelledBy || null,
    slaBreached: order?.slaBreached || null,
    autoCancelled: Boolean(order?.autoCancelled),
    isExpress: Boolean(
      order?.isExpress ||
      order?.pickup?.express ||
      order?.serviceLabel?.toLowerCase().includes("express") ||
      order?.is_express
    ),
    expressFee: Number(order?.expressFee || order?.express_fee) || 0,
    partnerExpressBonus: Number(order?.partnerExpressBonus || order?.partner_express_bonus) || 0,
    expressPartnerSharePercent: Number(order?.expressPartnerSharePercent || order?.express_partner_share_percent) || 20,
    expectedReadyAt: order?.expectedReadyAt || (order?.processingTimeline || {})?.expectedReadyAt || null,
    estimatedReadyAt: order?.estimatedReadyAt || order?.expectedReadyAt || (order?.processingTimeline || {})?.expectedReadyAt || null,
    processingStartedAt: order?.processingStartedAt || (order?.processingTimeline || {})?.processingStartedAt || null,
    processingEstimateMinutes: Number(order?.processingEstimateMinutes) || 120,
    droppedAtPartnerAt: order?.droppedAtPartnerAt || null,
    droppedAtStoreAt: order?.droppedAtStoreAt || null,
    receivedAtStoreAt: order?.receivedAtStoreAt || null,
    custody: order?.custody || null,
    dispatchOtp: order?.dispatchOtp || (typeof order?.otp?.dispatch === "object" ? order?.otp?.dispatch?.code : order?.otp?.dispatch) || null,
    riderHandoverInitiated: Boolean(
      order?.riderHandoverInitiated ||
      order?.droppedAtPartnerAt ||
      order?.droppedAtStoreAt ||
      effectiveStatus === "at_partner" ||
      effectiveStatus === "at_store" ||
      effectiveStatus === "store_received" ||
      effectiveStatus === "store_drop_confirmed"
    ),
    partnerHandoverConfirmed: Boolean(
      order?.partnerHandoverConfirmed ||
      effectiveStatus === "store_received" ||
      effectiveStatus === "processing" ||
      effectiveStatus === "processing_started" ||
      effectiveStatus === "washing" ||
      effectiveStatus === "dry_cleaning" ||
      effectiveStatus === "ironing"
    ),
    partnerAccepted: Boolean(order?.partnerAccepted || isAcceptedByMeta),
  } as any;
}

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */

import { startOrderAlarm, stopOrderAlarm } from "../lib/order-alarm";
import { isPartnerApproved } from "../lib/auth-guard";
import { navigatePartnerSpa } from "../lib/merchant-device-opt";
import {
  acquirePartnerWakeLock,
  releasePartnerWakeLock,
  preWarmPartnerAudio,
  testPartnerSoundAndVibration,
  playPartnerOrderCancelledBell,
  stopPartnerOrderCancelledBell,
} from "../lib/partner-order-alert-sound";

type OrdersStore = {
  orders: ManagedOrder[];
  isLoading: boolean;
  isRefreshing: boolean;
  isOffline: boolean;
  error: string | null;
  incomingOrder: ManagedOrder | null;
  isAlarmMuted: boolean;
  toggleAlarmMute: () => void;
  dismissIncomingOrder: () => void;
  refresh: () => Promise<void>;
  acceptOrder: (orderId: string, prepTimeMinutes?: number) => Promise<void>;
  extendOrderTime: (orderId: string, additionalMinutes?: number, reason?: string) => Promise<void>;
  rejectOrder: (orderId: string, reason: string) => Promise<void>;
  confirmHandover: (orderId: string) => Promise<void>;
  confirmedHandoverIds: Set<string>;
  startProcessing: (orderId: string) => Promise<void>;
  completeOrder: (orderId: string) => Promise<void>;
  verifyDispatchOtp: (orderId: string, otp: string) => Promise<void>;
  ownFleetPickup: (
    orderId: string,
    payload: {
      otp: string;
      riderName?: string;
      riderPhone?: string;
      bagTag?: string;
      verifiedPieces?: number;
      notes?: string;
    },
  ) => Promise<void>;
  ownFleetOutForDelivery: (
    orderId: string,
    payload?: { riderName?: string; riderPhone?: string },
  ) => Promise<void>;
  ownFleetDeliver: (
    orderId: string,
    payload: { otp: string; verifiedPieces?: number; cashCollected?: boolean },
  ) => Promise<void>;
  counts: Record<OrderStage, number>;
  testIncomingOrderAlarm: () => void;
};

const PartnerOrdersContext = createContext<OrdersStore | null>(null);

let cachedPartnerOrders: ManagedOrder[] | null = null;

const CACHE_KEY = "qp.partner.cachedOrders";

function getCachedOrders(): ManagedOrder[] {
  return [];
}

const CACHED_ORDERS_KEY = "quickpress:partner:cached_orders";
const ACCEPTED_ORDERS_KEY = "qp_partner_accepted_orders_v2";
const SEEN_ORDERS_KEY = "qp_partner_seen_orders_v2";
const CANCELLED_ORDERS_KEY = "qp_partner_cancelled_orders_v2";
const PROCESSING_ORDERS_KEY = "qp_partner_processing_orders_v2";
const READY_ORDERS_KEY = "qp_partner_ready_orders_v2";
const HANDOVER_CONFIRMED_ORDERS_KEY = "qp_partner_handover_confirmed_orders_v2";

function readPersistedSet(key: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch {
    return new Set();
  }
}

function writePersistedSet(key: string, set: Set<string>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(Array.from(set)));
  } catch { }
}

function readCachedOrders(): ManagedOrder[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CACHED_ORDERS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function writeCachedOrders(list: ManagedOrder[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CACHED_ORDERS_KEY, JSON.stringify(list));
  } catch { }
}

export function PartnerOrdersProvider({ children }: { children: ReactNode }) {
  const [orders, setOrders] = useState<ManagedOrder[]>(() => readCachedOrders());
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [incomingOrder, setIncomingOrder] = useState<ManagedOrder | null>(null);
  const [isAlarmMuted, setIsAlarmMuted] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem("qp_partner_alarm_muted") === "1";
    } catch {
      return false;
    }
  });
  const isAlarmMutedRef = useRef(isAlarmMuted);
  isAlarmMutedRef.current = isAlarmMuted;

  const [seenOrderIds, setSeenOrderIds] = useState<Set<string>>(() => readPersistedSet(SEEN_ORDERS_KEY));

  // Stable references for state to avoid recreating callbacks
  const incomingOrderRef = useRef<ManagedOrder | null>(null);
  incomingOrderRef.current = incomingOrder;
  const ordersRef = useRef<ManagedOrder[]>(orders);
  ordersRef.current = orders;
  const selfCancelledIdsRef = useRef<Set<string>>(new Set());
  const cancelledBellAlertedRef = useRef<Set<string>>(new Set());
  const pendingNotifActionRef = useRef<{ action: "accept" | "view"; code: string } | null>(null);
  const [cancelledOrderAlert, setCancelledOrderAlert] = useState<PartnerCancelledOrderAlert | null>(null);

  const seenOrderIdsRef = useRef<Set<string>>(seenOrderIds);
  seenOrderIdsRef.current = seenOrderIds;

  const acceptedOrderIds = useRef<Set<string>>(readPersistedSet(ACCEPTED_ORDERS_KEY));
  const processingOrderIds = useRef<Set<string>>(readPersistedSet(PROCESSING_ORDERS_KEY));
  const readyOrderIds = useRef<Set<string>>(readPersistedSet(READY_ORDERS_KEY));
  const cancelledOrderIds = useRef<Set<string>>(readPersistedSet(CANCELLED_ORDERS_KEY));
  const confirmedHandoverIds = useRef<Set<string>>(readPersistedSet(HANDOVER_CONFIRMED_ORDERS_KEY));
  const [confirmedHandoverIdsState, setConfirmedHandoverIdsState] = useState<Set<string>>(
    () => readPersistedSet(HANDOVER_CONFIRMED_ORDERS_KEY)
  );
  const lastSocketAwarePollRef = useRef<number>(0);

  const {
    active: isOperationalSessionActive,
    sessionRevision,
    pathname,
  } = usePartnerOperationalSession();

  // Stop any lingering alarm sirens immediately on mount
  useEffect(() => {
    stopOrderAlarm();
  }, []);

  const isOperationalRoute = useCallback(() => {
    if (typeof window === "undefined") return false;
    const path = window.location.pathname;
    // Strictly disable on onboarding, auth, registration submitted, or suspended screens
    if (
      path.includes("/registration") ||
      path.includes("/auth") ||
      path.includes("/otp") ||
      path.includes("/permissions") ||
      path.includes("/suspended") ||
      path.includes("/registration-submitted")
    ) {
      return false;
    }
    return true;
  }, []);

  const focusPartnerOrdersRoute = useCallback(
    (code?: string, orderId?: string) => {
      if (typeof window === "undefined" || !isOperationalRoute()) return;
      const sess = readSession("partner");
      if (!isPartnerApproved(sess)) return;
      const focusRef = encodeURIComponent(String(code || orderId || "").trim());
      const targetUrl = focusRef
        ? `${partnerRoutes.orders}?tab=new&focusOrder=${focusRef}`
        : `${partnerRoutes.orders}?tab=new`;
      window.dispatchEvent(
        new CustomEvent("qp:partner:open_orders_tab", { detail: { code, orderId } })
      );
      if (!window.location.pathname.startsWith(partnerRoutes.orders)) {
        navigatePartnerSpa(targetUrl);
      }
    },
    [isOperationalRoute],
  );

  const load = useCallback(
    async (opts: { refreshing?: boolean; silent?: boolean } = {}) => {
      // Do not fetch orders or ring alarm if on registration/auth/splash pages or unauthenticated
      if (!isOperationalRoute() || !hasActiveSessionToken("partner")) {
        stopOrderAlarm();
        setIsLoading(false);
        return;
      }

      if (opts.refreshing) setIsRefreshing(true);
      else if (!opts.silent && orders.length === 0) setIsLoading(true);
      setError(null);
      try {
        const remote = await fetchPartnerOrders();
        const mapped = remote.map(toManagedOrder);

        const STAGE_RANK = {
          new: 0,
          accepted: 1,
          pickup_pending: 2,
          picked: 3,
          at_partner: 4,
          processing: 5,
          washing: 5,
          dry_cleaning: 5,
          ironing: 5,
          ready: 6,
          out_for_delivery: 7,
          completed: 8,
          cancelled: 9,
          refunded: 9,
        } as const;
        const getStageRank = (st: string): number =>
          (STAGE_RANK as Record<string, number>)[st] ?? 0;

        // Reconcile with persisted sets without ever regressing Out-for-Delivery / Delivered orders back to Ready
        let readySetDirty = false;
        let procSetDirty = false;
        const reconciled = mapped.map((o) => {
          const rank = getStageRank(o.stage);
          if (o.stage === "cancelled" || o.stage === "refunded" || cancelledOrderIds.current.has(o.id)) {
            if (readyOrderIds.current.delete(o.id)) readySetDirty = true;
            if (processingOrderIds.current.delete(o.id)) procSetDirty = true;
            return { ...o, stage: (o.stage === "refunded" ? "refunded" : "cancelled") as OrderStage };
          }
          if (rank >= STAGE_RANK.out_for_delivery) {
            if (readyOrderIds.current.delete(o.id)) readySetDirty = true;
            if (processingOrderIds.current.delete(o.id)) procSetDirty = true;
            return o;
          }
          if (readyOrderIds.current.has(o.id) && rank < STAGE_RANK.ready) {
            return { ...o, stage: "ready" as OrderStage };
          }
          if (processingOrderIds.current.has(o.id) && rank < STAGE_RANK.processing) {
            return { ...o, stage: "washing" as OrderStage };
          }
          if ((acceptedOrderIds.current.has(o.id) || (o as any).partnerAccepted) && o.stage === "new") {
            return { ...o, stage: "accepted" as OrderStage };
          }
          return o;
        });
        if (readySetDirty) writePersistedSet(READY_ORDERS_KEY, readyOrderIds.current);
        if (procSetDirty) writePersistedSet(PROCESSING_ORDERS_KEY, processingOrderIds.current);

        // Deduplicate orders strictly by id (Requirement 4: No duplicate orders)
        const dedupMap = new Map<string, ManagedOrder>();
        for (const o of reconciled) {
          if (!dedupMap.has(o.id)) {
            dedupMap.set(o.id, o);
          }
        }
        const deduped = Array.from(dedupMap.values());

        // Monotonic progression rule: Never step back an order that already progressed forward
        setOrders((prev) => {
          const prevMap = new Map(prev.map((p) => [p.id, p]));
          const next = deduped.map((item) => {
            const prevItem = prevMap.get(item.id);
            if (
              prevItem &&
              item.stage !== "cancelled" &&
              item.stage !== "refunded" &&
              getStageRank(prevItem.stage) > getStageRank(item.stage)
            ) {
              return { ...item, stage: prevItem.stage };
            }
            return item;
          });
          writeCachedOrders(next);
          return next;
        });

        if (reconciled.length === 0) {
          stopOrderAlarm();
          setIncomingOrder(null);
        }

        // Check for real new unacknowledged orders only if on operational route
        if (isOperationalRoute()) {
          const unacknowledgedNew = reconciled.find(
            (o) =>
              o.stage === "new" &&
              !seenOrderIdsRef.current.has(o.id) &&
              !acceptedOrderIds.current.has(o.id) &&
              !cancelledOrderIds.current.has(o.id) &&
              !(o as any).partnerAccepted &&
              !(o as any).partnerAcceptedAt &&
              !(o as any).suppressAlarm &&
              o.amount > 0
          );

          if (unacknowledgedNew) {
            seenOrderIdsRef.current.add(unacknowledgedNew.id);
            writePersistedSet(SEEN_ORDERS_KEY, seenOrderIdsRef.current);
            setSeenOrderIds((prev) => new Set([...prev, unacknowledgedNew.id]));
            setIncomingOrder((current) => current || unacknowledgedNew);
            if (!isAlarmMutedRef.current) {
              startOrderAlarm(
                unacknowledgedNew.code,
                unacknowledgedNew.amount,
                unacknowledgedNew.customerName
              );
            }
            focusPartnerOrdersRoute(unacknowledgedNew.code, unacknowledgedNew.id);
          }
        }
      } catch (err: any) {
        // If unauthorized, forbidden (no partner profile), or 404, purge local orders & cache
        if (err?.status === 401 || err?.status === 403 || err?.status === 404 || err?.kind === "unauthorized") {
          setOrders([]);
          writeCachedOrders([]);
          acceptedOrderIds.current.clear();
          processingOrderIds.current.clear();
          readyOrderIds.current.clear();
          cancelledOrderIds.current.clear();
          stopOrderAlarm();
          setIncomingOrder(null);
        }
        if (orders.length === 0) {
          setError(err instanceof Error ? err.message : "Failed to load orders");
        }
      } finally {
        if (opts.refreshing) setIsRefreshing(false);
        setIsLoading(false);
      }
    },
    [isOperationalRoute, focusPartnerOrdersRoute],
  );

  // Initial load & immediate sync on fresh login or route activation
  useEffect(() => {
    if (isOperationalSessionActive && hasActiveSessionToken("partner") && isOperationalRoute()) {
      void load();
    }
  }, [load, isOperationalRoute, isOperationalSessionActive, sessionRevision, pathname]);

  // Pre-warm audio and unlock audio context immediately on mount
  useEffect(() => {
    preWarmPartnerAudio();
  }, []);

  // Screen WakeLock: Keep merchant console screen active and prevent sleep
  useEffect(() => {
    if (isOperationalSessionActive && hasActiveSessionToken("partner") && isOperationalRoute()) {
      void acquirePartnerWakeLock();
    }
    return () => {
      void releasePartnerWakeLock();
    };
  }, [isOperationalRoute, isOperationalSessionActive, sessionRevision, pathname]);

  // Real-time Socket.IO subscription for 0ms latency live order events
  useEffect(() => {
    if (!isOperationalSessionActive || !hasActiveSessionToken("partner") || !isOperationalRoute()) return;
    rebindPartnerSocket();

    const unsub = subscribePartnerOrders((data) => {
      console.log("[PartnerOrdersContext] Fast Socket order event received:", data);

      const rawOrder = data?.order || data;
      const orderId = String(rawOrder?.id || rawOrder?._id || data?.orderId || "").trim();
      const code = String(rawOrder?.code || data?.code || orderId).trim();
      const status = String(rawOrder?.status || data?.status || "new").toLowerCase().trim();
      const evtNameLower = String(data?.event || data?.type || "").toLowerCase();
      const isManualAdminUpdate = Boolean(
        data?.adminOverride ||
        data?.suppressAlarm ||
        rawOrder?.suppressAlarm ||
        String(data?.actorRole || "").toLowerCase() === "admin"
      );

      if (evtNameLower === "order.stop_ring") {
        stopOrderAlarm();
        if (!orderId || incomingOrderRef.current?.id === orderId || incomingOrderRef.current?.code === code) {
          setIncomingOrder(null);
        }
        if (orderId) {
          acceptedOrderIds.current.add(orderId);
          writePersistedSet(ACCEPTED_ORDERS_KEY, acceptedOrderIds.current);
        }
        void load({ silent: true });
        return;
      }

      // Check if this is an incoming order event requiring store acceptance
      const isNewOrder =
        !isManualAdminUpdate &&
        (status === "pending_partner_acceptance" ||
          status === "created" ||
          status === "new" ||
          status === "placed" ||
          !status);

      if (isOperationalRoute() && isNewOrder && (orderId || code)) {
        if (
          (!orderId || !seenOrderIdsRef.current.has(orderId)) &&
          (!orderId || !acceptedOrderIds.current.has(orderId)) &&
          (!orderId || !cancelledOrderIds.current.has(orderId))
        ) {
          console.log("[PartnerOrdersContext] INSTANT ZERO-LAG ORDER DISPLAY for:", code);
          if (orderId) seenOrderIdsRef.current.add(orderId);
          setSeenOrderIds((prev) => new Set([...prev, orderId || code]));

          // Build ManagedOrder from payload immediately so modal and list update with 0ms delay
          const managed = toManagedOrder(rawOrder);
          if (orderId) managed.id = orderId;
          if (code) managed.code = code;
          const payloadAmount = Number(data?.amount || rawOrder?.amount || (rawOrder?.totals?.grandTotal) || 0);
          if (payloadAmount > 0) managed.amount = payloadAmount;
          managed.stage = "new";

          // Open clean high-focus incoming order sheet, continuous sound alert & immediate redirect to /orders
          setIncomingOrder(managed);
          if (!isAlarmMutedRef.current) {
            startOrderAlarm(managed.code, managed.amount, managed.customerName);
          }
          focusPartnerOrdersRoute(managed.code, managed.id);

          setOrders((prev) => {
            const existingIdx = prev.findIndex((o) => o.id === managed.id || o.code === managed.code);
            let next: ManagedOrder[];
            if (existingIdx >= 0) {
              next = [...prev];
              next[existingIdx] = { ...next[existingIdx], ...managed };
            } else {
              next = [managed, ...prev];
            }
            writeCachedOrders(next);
            return next;
          });

          // Dispatch DOM custom event so dashboard KPI cards and other screens update instantly
          if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("qp:partner:new_order", { detail: managed }));
          }

          // Background silent sync to populate any server-computed fields
          void load({ silent: true });
        }
      } else if (orderId) {
        // Lifecycle event (accepted, in transit, ready, delivered, cancelled, expired)
        const isCancelEvt =
          status === "cancelled" ||
          status === "no_rider_found" ||
          status === "expired" ||
          data?.event === "order.cancelled" ||
          data?.event === "order.expired" ||
          data?.event === "partner.order_expired";

        if (isCancelEvt) {
          cancelledOrderIds.current.add(orderId);
          writePersistedSet(CANCELLED_ORDERS_KEY, cancelledOrderIds.current);
          if (incomingOrderRef.current?.id === orderId || incomingOrderRef.current?.code === code) {
            stopOrderAlarm();
            setIncomingOrder(null);
          }

          // Check store relevance, freshness (<= 120s so 3h old cancels never ring), non-self cancel, & dedup
          const session = readSession("partner");
          const myPartnerId = String(
            (session as any)?.partnerId ||
            (session as any)?.account?.partnerId ||
            (session as any)?.account?.id ||
            ""
          ).trim();
          const evtPartnerId = String(data?.partnerId || rawOrder?.partnerId || rawOrder?.partner?.id || "").trim();
          const knownInStore =
            ordersRef.current.some((o) => o.id === orderId || (code && o.code === code)) ||
            incomingOrderRef.current?.id === orderId ||
            incomingOrderRef.current?.code === code;
          const matchesStore = Boolean(
            (myPartnerId && evtPartnerId && myPartnerId === evtPartnerId) || knownInStore
          );
          const actorRole = String(data?.cancelledBy || data?.actorRole || "").toLowerCase();
          const isSelfCancelled = actorRole === "partner" || selfCancelledIdsRef.current.has(orderId);
          const cancelTsRaw = data?.cancelledAt || data?.at || data?.timestamp;
          const cancelTsMs = cancelTsRaw ? Date.parse(String(cancelTsRaw)) : NaN;
          const isFreshCancel = !Number.isFinite(cancelTsMs) || Date.now() - cancelTsMs <= 120_000;

          let alreadyAlerted = cancelledBellAlertedRef.current.has(orderId);
          if (!alreadyAlerted && typeof window !== "undefined") {
            try {
              const rawAlerted = window.localStorage.getItem("qp_partner_cancel_bell_alerted_v1");
              if (rawAlerted) {
                const map = JSON.parse(rawAlerted) as Record<string, number>;
                if (map[orderId] && map[orderId] > Date.now()) alreadyAlerted = true;
              }
            } catch { }
          }

          if (isManualAdminUpdate) {
            stopOrderAlarm();
            if (incomingOrderRef.current?.id === orderId || incomingOrderRef.current?.code === code) {
              setIncomingOrder(null);
            }
          }

          if (matchesStore && !isSelfCancelled && !isManualAdminUpdate && isFreshCancel && !alreadyAlerted && isOperationalRoute()) {
            cancelledBellAlertedRef.current.add(orderId);
            if (typeof window !== "undefined") {
              try {
                const rawAlerted = window.localStorage.getItem("qp_partner_cancel_bell_alerted_v1");
                const map: Record<string, number> = rawAlerted ? JSON.parse(rawAlerted) : {};
                const nowMs = Date.now();
                for (const [k, exp] of Object.entries(map)) {
                  if (exp <= nowMs) delete map[k];
                }
                map[orderId] = nowMs + 24 * 60 * 60 * 1000;
                window.localStorage.setItem("qp_partner_cancel_bell_alerted_v1", JSON.stringify(map));
              } catch { }
            }
            stopOrderAlarm();
            if (!isAlarmMutedRef.current) {
              playPartnerOrderCancelledBell();
            }
            const existingOrder = ordersRef.current.find((o) => o.id === orderId || (code && o.code === code));
            setCancelledOrderAlert({
              orderId,
              code: code || existingOrder?.code || orderId.slice(-6).toUpperCase(),
              customerName: String(
                data?.customerName || rawOrder?.customerName || rawOrder?.customer?.name || existingOrder?.customerName || ""
              ),
              amount: Number(data?.amount || rawOrder?.amount || existingOrder?.amount || 0),
              cancelledBy: actorRole || "customer",
              reason: String(data?.cancelledReason || data?.reason || rawOrder?.cancelledReason || ""),
            });
          }
        }
        const evtName = String(data?.event || "").toLowerCase();
        const resolvedStatus =
          evtName === "order.delivered" || status === "delivery_otp_verified"
            ? "delivered"
            : evtName === "order.out_for_delivery" || evtName === "order.dispatch_verified" || status === "dispatch_otp_verified"
              ? "out_for_delivery"
              : evtName === "order.ready_for_delivery" || evtName === "order.ready"
                ? "ready_for_delivery"
                : evtName === "order.handover_confirmed" || evtName === "order.processing_started"
                  ? "processing_started"
                  : evtName === "order.at_partner" || evtName === "order.at_store" || evtName === "at_store"
                    ? "at_partner"
                    : status;
        const newStage = STATUS_TO_STAGE[resolvedStatus];
        if (newStage) {
          if (newStage !== "new") {
            stopOrderAlarm();
            if (incomingOrderRef.current?.id === orderId || incomingOrderRef.current?.code === code) {
              setIncomingOrder(null);
            }
          }
          if (newStage === "out_for_delivery" || newStage === "completed") {
            readyOrderIds.current.delete(orderId);
            processingOrderIds.current.delete(orderId);
            writePersistedSet(READY_ORDERS_KEY, readyOrderIds.current);
            writePersistedSet(PROCESSING_ORDERS_KEY, processingOrderIds.current);
          }
          setOrders((prev) => {
            const idx = prev.findIndex((o) => o.id === orderId || o.code === code);
            const handoverFields =
              newStage === "at_partner"
                ? {
                  riderHandoverInitiated: true,
                  droppedAtPartnerAt:
                    data?.droppedAtPartnerAt ||
                    data?.reachedStoreAt ||
                    data?.droppedAtStoreAt ||
                    new Date().toISOString(),
                  partnerHandoverConfirmed: Boolean(data?.partnerHandoverConfirmed),
                }
                : newStage === "processing" || newStage === "washing"
                  ? { riderHandoverInitiated: true, partnerHandoverConfirmed: true }
                  : {};
            if (idx === -1) {
              if (!rawOrder || (!rawOrder.id && !rawOrder._id && !orderId)) return prev;
              const constructed = {
                ...toManagedOrder(rawOrder),
                ...(orderId ? { id: orderId } : {}),
                ...(code ? { code } : {}),
                stage: newStage,
                status: resolvedStatus as any,
                canonicalStatus: resolvedStatus,
                ...handoverFields,
              } as any;
              const next = [constructed, ...prev];
              writeCachedOrders(next);
              return next;
            }
            const next = [...prev];
            const existingOrder = next[idx];
            if (!existingOrder) return prev;
            if (
              newStage === "at_partner" &&
              existingOrder.stage !== "at_partner" &&
              !Boolean(data?.partnerHandoverConfirmed)
            ) {
              toast.info(
                `Captain arrived at store for Order #${code || existingOrder.code || orderId.slice(-6)} — Please confirm handover.`,
              );
            }
            next[idx] = {
              ...existingOrder,
              stage: newStage,
              status: resolvedStatus as any,
              canonicalStatus: resolvedStatus,
              ...(data?.dispatchOtp ? { dispatchOtp: String(data.dispatchOtp) } : {}),
              ...handoverFields,
            } as any;
            writeCachedOrders(next);
            return next;
          });
        }
      }

      // Reconcile complete database records in parallel
      void load({ silent: true });
    });
    return () => unsub();
  }, [load, isOperationalRoute, isOperationalSessionActive, sessionRevision, pathname]);

  // Active fast polling when screen is active + tab visibility and Capacitor appStateChange listener for instant refresh on focus/resume
  useEffect(() => {
    if (!isOperationalSessionActive || !hasActiveSessionToken("partner") || !isOperationalRoute()) return;

    // Refresh immediately on tab focus or screen wake
    const handleVisibilityChange = () => {
      if ((document.visibilityState === "visible" || typeof document === "undefined") && hasActiveSessionToken("partner") && isOperationalRoute()) {
        rebindPartnerSocket();
        void load({ silent: false });
      }
    };

    window.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleVisibilityChange);

    let removeCapacitorListener: (() => void) | undefined;
    if (typeof window !== "undefined") {
      import("@capacitor/app")
        .then(({ App }) => {
          const handle = App.addListener("appStateChange", ({ isActive }) => {
            if (isActive && hasActiveSessionToken("partner") && isOperationalRoute()) {
              rebindPartnerSocket();
              void load({ silent: false });
            }
          });
          removeCapacitorListener = () => {
            handle.then((h) => h.remove()).catch(() => { });
          };
        })
        .catch(() => { });
    }

    // Socket-aware polling: 12s safety sync when real-time socket is active (cuts rush API load 6x),
    // 3s fast fallback only when socket is disconnected, 10s when tab is backgrounded.
    const pollInterval = setInterval(() => {
      if (hasActiveSessionToken("partner") && isOperationalRoute()) {
        const hidden = typeof document !== "undefined" && document.visibilityState !== "visible";
        const sockOk = isPartnerSocketConnected();
        if (hidden || sockOk) {
          // Use internal throttle timestamp check via lighter frequency unless disconnected
          const now = Date.now();
          if (now - lastSocketAwarePollRef.current < (hidden ? 15000 : 12000)) {
            return;
          }
          lastSocketAwarePollRef.current = now;
        } else {
          lastSocketAwarePollRef.current = Date.now();
        }
        void load({ silent: true });
      }
    }, 3000);

    return () => {
      clearInterval(pollInterval);
      window.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleVisibilityChange);
      removeCapacitorListener?.();
    };
  }, [load, isOperationalRoute, isOperationalSessionActive, sessionRevision, pathname]);

  // Stop alarm on unmount
  useEffect(() => {
    return () => {
      stopOrderAlarm();
      void releasePartnerWakeLock();
    };
  }, []);

  useEffect(() => {
    const sync = () => setIsOffline(!window.navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  const refresh = useCallback(() => load({ refreshing: true }), [load]);

  const acceptOrder = useCallback(
    async (orderId: string, prepTimeMinutes: number = 20) => {
      stopOrderAlarm();
      setIncomingOrder(null);
      acceptedOrderIds.current.add(orderId);
      writePersistedSet(ACCEPTED_ORDERS_KEY, acceptedOrderIds.current);

      // INSTANTANEOUS OPTIMISTIC ACTION (0ms lag):
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId || o.code === orderId
            ? {
              ...o,
              stage: "accepted" as OrderStage,
              status: "partner_accepted",
              canonicalStatus: "partner_accepted",
              partnerAccepted: true,
              partnerAcceptedAt: new Date().toISOString(),
              prepTimeMinutes,
              estimatedReadyAt: new Date(Date.now() + prepTimeMinutes * 60000).toISOString(),
            } as any
            : o
        )
      );

      try {
        const res = await acceptPartnerOrder(orderId, prepTimeMinutes);
        if (res) {
          const managed = toManagedOrder(res);
          setOrders((prev) =>
            prev.map((o) => (o.id === orderId || o.code === orderId ? { ...o, ...managed, partnerAccepted: true } : o))
          );
        }
      } catch (err) {
        console.error("[PartnerOrdersContext] accept error:", err);
      }
      void load({ refreshing: true });
    },
    [load],
  );

  const extendOrderTime = useCallback(
    async (orderId: string, additionalMinutes: number = 10, reason: string = "") => {
      setOrders((prev) =>
        prev.map((o) => {
          if (o.id !== orderId) return o;
          const currentPrep = Number(o.prepTimeMinutes || 20);
          const newPrep = currentPrep + additionalMinutes;
          const prevReady = o.estimatedReadyAt ? new Date(o.estimatedReadyAt).getTime() : Date.now();
          const newReadyTime = Math.max(prevReady, Date.now()) + additionalMinutes * 60000;
          return {
            ...o,
            prepTimeMinutes: newPrep,
            estimatedReadyAt: new Date(newReadyTime).toISOString(),
          };
        })
      );

      try {
        await extendOrderPrepTime(orderId, additionalMinutes, reason);
      } catch (err) {
        console.error("[PartnerOrdersContext] extend prep time error:", err);
      }
      void load({ refreshing: true });
    },
    [load],
  );

  const rejectOrder = useCallback(
    async (orderId: string, reason: string) => {
      selfCancelledIdsRef.current.add(orderId);
      stopOrderAlarm();
      setIncomingOrder(null);
      cancelledOrderIds.current.add(orderId);
      writePersistedSet(CANCELLED_ORDERS_KEY, cancelledOrderIds.current);

      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId || o.code === orderId
            ? {
              ...o,
              stage: "cancelled" as OrderStage,
              status: "cancelled",
              canonicalStatus: "cancelled",
              cancelReason: reason || "Rejected by store",
            } as any
            : o
        )
      );

      try {
        const res = await rejectPartnerOrder(orderId, reason);
        if (res) {
          const managed = toManagedOrder(res);
          setOrders((prev) =>
            prev.map((o) => (o.id === orderId || o.code === orderId ? { ...o, ...managed, stage: "cancelled" } : o))
          );
        }
      } catch (err) {
        console.error("[PartnerOrdersContext] reject error:", err);
      }
      void load({ refreshing: true });
    },
    [load],
  );

  // Listen to system notification action buttons: "ACCEPT ORDER" and "VIEW"
  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleAcceptFromNotification = (e: any) => {
      const targetCode = String(e?.detail?.code || "").trim();
      if (!targetCode) return;
      console.log("[PartnerOrdersContext] Received qp:partner:accept_order from system notification:", targetCode);
      stopOrderAlarm();
      focusPartnerOrdersRoute(targetCode);

      const match = ordersRef.current.find((o) => o.code === targetCode || o.id === targetCode);
      pendingNotifActionRef.current = null;
      // Backend /accept resolves both canonical orderId and human orderCode directly even on cold start
      void acceptOrder(match?.id || targetCode, 20);
    };

    const handleViewFromNotification = (e: any) => {
      const targetCode = String(e?.detail?.code || "").trim();
      if (!targetCode) return;
      console.log("[PartnerOrdersContext] Received qp:partner:view_order from system notification:", targetCode);
      focusPartnerOrdersRoute(targetCode);
      void load({ refreshing: true });
    };

    const handleForceSync = (e: any) => {
      const detail = e?.detail || {};
      if (detail?.redirectToOrders) {
        focusPartnerOrdersRoute(detail?.orderCode, detail?.orderId);
      }
      void load({ silent: true });
    };

    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === "QP_STOP_RING") {
        stopOrderAlarm();
        setIncomingOrder(null);
        void load({ silent: true });
        return;
      }
      if (event.data?.type === "QP_ACCEPT_ORDER" && event.data?.orderId) {
        console.log("[PartnerOrdersContext] Received QP_ACCEPT_ORDER from ServiceWorker:", event.data.orderId);
        stopOrderAlarm();
        focusPartnerOrdersRoute(event.data.orderCode, event.data.orderId);
        void acceptOrder(event.data.orderId);
      }
    };
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", handleSwMessage);
    }

    window.addEventListener("qp:partner:accept_order", handleAcceptFromNotification);
    window.addEventListener("qp:partner:view_order", handleViewFromNotification);
    window.addEventListener("qp:partner:force_sync", handleForceSync);
    (window as any).__qpPartnerOrdersReady = true;

    // Consume any pending lockscreen Accept / View action queued before React mounted (cold start)
    void import("@/lib/merchant-device-opt").then(({ consumePendingOrderAction }) => {
      const pending = consumePendingOrderAction();
      if (!pending) return;
      if (pending.action === "accept_order") {
        handleAcceptFromNotification({ detail: { code: pending.code } });
      } else {
        handleViewFromNotification({ detail: { code: pending.code } });
      }
    }).catch(() => { });

    return () => {
      (window as any).__qpPartnerOrdersReady = false;
      window.removeEventListener("qp:partner:accept_order", handleAcceptFromNotification);
      window.removeEventListener("qp:partner:view_order", handleViewFromNotification);
      window.removeEventListener("qp:partner:force_sync", handleForceSync);
      if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", handleSwMessage);
      }
    };
  }, [acceptOrder, focusPartnerOrdersRoute, load]);

  const confirmHandover = useCallback(
    async (orderId: string) => {
      confirmedHandoverIds.current.add(orderId);
      writePersistedSet(HANDOVER_CONFIRMED_ORDERS_KEY, confirmedHandoverIds.current);
      setConfirmedHandoverIdsState(new Set(confirmedHandoverIds.current));
      processingOrderIds.current.add(orderId);
      writePersistedSet(PROCESSING_ORDERS_KEY, processingOrderIds.current);

      const nowIso = new Date().toISOString();
      const targetOrder = orders.find((o) => o.id === orderId || o.code === orderId);
      const estMins = Number((targetOrder as any)?.processingEstimateMinutes || (targetOrder?.isExpress ? 120 : 180));
      const expectedIso = (targetOrder as any)?.expectedReadyAt || new Date(Date.now() + estMins * 60_000).toISOString();

      // Confirming store handover starts processing & SLA countdown immediately so "Mark Ready" is available anytime.
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId || o.code === orderId
            ? {
              ...o,
              stage: "washing" as OrderStage,
              status: "processing",
              canonicalStatus: "processing",
              partnerHandoverConfirmed: true,
              processingStartedAt: (o as any).processingStartedAt || nowIso,
              expectedReadyAt: (o as any).expectedReadyAt || expectedIso,
              estimatedReadyAt: (o as any).estimatedReadyAt || expectedIso,
              processingEstimateMinutes: estMins,
            } as any
            : o
        )
      );

      try {
        await confirmHandoverOrder(orderId);
        toast.success("Handover Confirmed! Processing timer started — mark ready anytime.");
      } catch (err: any) {
        console.error("[PartnerOrdersContext] confirmHandover error:", err);
        toast.error(err?.message || "Wait for Captain to drop clothes at store before confirming handover.");
      }
      void load({ refreshing: true });
    },
    [load, orders],
  );

  const startProcessing = useCallback(
    async (orderId: string) => {
      processingOrderIds.current.add(orderId);
      writePersistedSet(PROCESSING_ORDERS_KEY, processingOrderIds.current);

      // INSTANTANEOUS OPTIMISTIC ACTION (0ms lag):
      // Immediately advances to "washing" so the next step button ("Mark Ready for Delivery") appears!
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId || o.code === orderId
            ? { ...o, stage: "washing" as OrderStage, status: "processing", canonicalStatus: "processing" } as any
            : o
        )
      );

      try {
        await startProcessingOrder(orderId);
      } catch (err) {
        console.error("[PartnerOrdersContext] startProcessing error:", err);
      }
      void load({ refreshing: true });
    },
    [load],
  );

  const completeOrder = useCallback(
    async (orderId: string) => {
      readyOrderIds.current.add(orderId);
      writePersistedSet(READY_ORDERS_KEY, readyOrderIds.current);

      // INSTANTANEOUS OPTIMISTIC ACTION (0ms lag):
      // Immediately advances to "ready"
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId || o.code === orderId
            ? { ...o, stage: "ready" as OrderStage, status: "ready_for_delivery", canonicalStatus: "ready_for_delivery" } as any
            : o
        )
      );

      try {
        await completePartnerOrder(orderId);
      } catch (err) {
        console.error("[PartnerOrdersContext] completeOrder error:", err);
      }
      void load({ refreshing: true });
    },
    [load],
  );

  const verifyDispatchOtp = useCallback(
    async (orderId: string, otp: string) => {
      const cleanOtp = otp.trim();
      await verifyPartnerDispatchOtp(orderId, cleanOtp);
      readyOrderIds.current.delete(orderId);
      processingOrderIds.current.delete(orderId);
      writePersistedSet(READY_ORDERS_KEY, readyOrderIds.current);
      writePersistedSet(PROCESSING_ORDERS_KEY, processingOrderIds.current);
      setOrders((prev) =>
        prev.map((o) => {
          if (o.id === orderId || o.code === orderId) {
            readyOrderIds.current.delete(o.id);
            processingOrderIds.current.delete(o.id);
            return {
              ...o,
              stage: "out_for_delivery" as OrderStage,
              status: "out_for_delivery",
              canonicalStatus: "out_for_delivery",
              dispatchOtpVerified: true,
            } as any;
          }
          return o;
        })
      );
      writePersistedSet(READY_ORDERS_KEY, readyOrderIds.current);
      writePersistedSet(PROCESSING_ORDERS_KEY, processingOrderIds.current);
      void load({ refreshing: true });
    },
    [load],
  );

  const ownFleetPickup = useCallback(
    async (
      orderId: string,
      payload: {
        otp: string;
        riderName?: string;
        riderPhone?: string;
        bagTag?: string;
        verifiedPieces?: number;
        notes?: string;
      },
    ) => {
      const updated = await ownFleetPickupOrder(orderId, payload);
      setOrders((prev) =>
        prev.map((o) => {
          if (o.id === orderId || o.code === orderId) {
            return {
              ...o,
              stage: "at_partner" as OrderStage,
              status: updated.status || "at_store",
              canonicalStatus: "at_store",
              handoverConfirmed: true,
              partnerHandoverConfirmed: true,
              assignedRider: payload.riderName?.trim() || o.assignedRider || "Store Rider",
            } as any;
          }
          return o;
        })
      );
      void load({ refreshing: true });
    },
    [load],
  );

  const ownFleetOutForDelivery = useCallback(
    async (
      orderId: string,
      payload?: { riderName?: string; riderPhone?: string },
    ) => {
      const updated = await ownFleetOutForDeliveryOrder(orderId, payload);
      readyOrderIds.current.delete(orderId);
      processingOrderIds.current.delete(orderId);
      setOrders((prev) =>
        prev.map((o) => {
          if (o.id === orderId || o.code === orderId) {
            readyOrderIds.current.delete(o.id);
            processingOrderIds.current.delete(o.id);
            return {
              ...o,
              stage: "out_for_delivery" as OrderStage,
              status: updated.status || "out_for_delivery",
              canonicalStatus: "out_for_delivery",
              dispatchOtpVerified: true,
              assignedRider: payload?.riderName?.trim() || o.assignedRider || "Store Rider",
            } as any;
          }
          return o;
        })
      );
      writePersistedSet(READY_ORDERS_KEY, readyOrderIds.current);
      writePersistedSet(PROCESSING_ORDERS_KEY, processingOrderIds.current);
      void load({ refreshing: true });
    },
    [load],
  );

  const ownFleetDeliver = useCallback(
    async (
      orderId: string,
      payload: { otp: string; verifiedPieces?: number; cashCollected?: boolean },
    ) => {
      const updated = await ownFleetDeliverOrder(orderId, payload);
      readyOrderIds.current.delete(orderId);
      processingOrderIds.current.delete(orderId);
      setOrders((prev) =>
        prev.map((o) => {
          if (o.id === orderId || o.code === orderId) {
            readyOrderIds.current.delete(o.id);
            processingOrderIds.current.delete(o.id);
            return {
              ...o,
              stage: "completed" as OrderStage,
              status: updated.status || "delivered",
              canonicalStatus: "delivered",
            } as any;
          }
          return o;
        })
      );
      writePersistedSet(READY_ORDERS_KEY, readyOrderIds.current);
      writePersistedSet(PROCESSING_ORDERS_KEY, processingOrderIds.current);
      void load({ refreshing: true });
    },
    [load],
  );

  const toggleAlarmMute = useCallback(() => {
    setIsAlarmMuted((prev) => {
      const next = !prev;
      if (next) {
        stopOrderAlarm();
      }
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem("qp_partner_alarm_muted", next ? "1" : "0");
        } catch { }
      }
      return next;
    });
  }, []);

  const dismissIncomingOrder = useCallback(() => {
    stopOrderAlarm();
    setIncomingOrder(null);
  }, []);

  const testIncomingOrderAlarm = useCallback(() => {
    testPartnerSoundAndVibration();
  }, []);

  const counts = useMemo(() => {
    const base: Record<OrderStage, number> = {
      new: 0,
      accepted: 0,
      pickup_pending: 0,
      picked: 0,
      at_partner: 0,
      processing: 0,
      washing: 0,
      dry_cleaning: 0,
      ironing: 0,
      ready: 0,
      out_for_delivery: 0,
      completed: 0,
      cancelled: 0,
      refunded: 0,
    };
    for (const order of orders) {
      if (order && order.stage) {
        base[order.stage] = (base[order.stage] || 0) + 1;
      }
    }
    return base;
  }, [orders]);

  const value = useMemo(
    () => ({
      orders,
      isLoading,
      isRefreshing,
      isOffline,
      error,
      incomingOrder,
      isAlarmMuted,
      toggleAlarmMute,
      dismissIncomingOrder,
      refresh,
      acceptOrder,
      extendOrderTime,
      rejectOrder,
      confirmHandover,
      confirmedHandoverIds: confirmedHandoverIdsState,
      startProcessing,
      completeOrder,
      verifyDispatchOtp,
      ownFleetPickup,
      ownFleetOutForDelivery,
      ownFleetDeliver,
      counts,
      testIncomingOrderAlarm,
    }),
    [
      orders,
      isLoading,
      isRefreshing,
      isOffline,
      error,
      incomingOrder,
      isAlarmMuted,
      toggleAlarmMute,
      dismissIncomingOrder,
      refresh,
      acceptOrder,
      extendOrderTime,
      rejectOrder,
      confirmHandover,
      confirmedHandoverIdsState,
      startProcessing,
      completeOrder,
      verifyDispatchOtp,
      ownFleetPickup,
      ownFleetOutForDelivery,
      ownFleetDeliver,
      counts,
      testIncomingOrderAlarm,
    ],
  );

  // Fulfill cold-start pending notification action once orders finish hydrating
  useEffect(() => {
    const pending = pendingNotifActionRef.current;
    if (!pending || orders.length === 0) return;
    const match = orders.find((o) => o.code === pending.code || o.id === pending.code);
    if (!match) return;
    pendingNotifActionRef.current = null;
    if (pending.action === "accept") {
      void acceptOrder(match.id, 20);
    } else if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("qp:partner:open_orders_tab", { detail: { code: match.code } }));
      if (!window.location.pathname.startsWith(partnerRoutes.orders)) {
        window.history.pushState({}, "", partnerRoutes.orders);
        window.dispatchEvent(new PopStateEvent("popstate"));
      }
    }
  }, [orders, acceptOrder]);

  return (
    <PartnerOrdersContext.Provider value={value}>
      {children}
      <PartnerOrderCancelledAlertModal
        alert={cancelledOrderAlert}
        onDismiss={() => {
          stopPartnerOrderCancelledBell();
          stopOrderAlarm();
          setCancelledOrderAlert(null);
        }}
      />
    </PartnerOrdersContext.Provider>
  );
}

export function usePartnerOrders() {
  const ctx = useContext(PartnerOrdersContext);
  if (!ctx) throw new Error("usePartnerOrders must be used inside <PartnerOrdersProvider>");
  return ctx;
}

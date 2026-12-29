import { useNavigate } from "@tanstack/react-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Bike,
  CheckCircle2,
  ChevronRight,
  Clock,
  MapPin,
  Minus,
  Navigation,
  Package,
  Shirt,
  X,
  XCircle,
  Sparkles,
  Zap,
} from "lucide-react";
import { RiderBottomNav } from "../components/RiderBottomNav";
import { RiderTripDetailModal } from "../components/trips/RiderTripDetailModal";
import {
  RiderWaitingOrderDetailModal,
  type WaitingDetailOrder,
} from "../components/trips/RiderWaitingOrderDetailModal";
import { SmartRouteBatchModal } from "../components/trips/SmartRouteBatchModal";
import { CaptainRouteBookingModal } from "../components/navigation/CaptainRouteBookingModal";
import {
  acceptRiderOrder,
  countOrderGarments,
  fetchRiderOffers,
  fetchRiderOrder,
  fetchRiderOrders,
  isPickupLegSupersededStatus,
  rejectRiderOrder,
  upsertWaitingOrderFromPayload,
  OPEN_WAITING_TAB_FLAG_KEY,
} from "../api/rider/rider-orders-api";
import { useRiderContext } from "../context/RiderContext";
import { useLanguage } from "../lib/i18n";
import { getUnifiedStatusLabel } from "@/shared/types/order";
import { subscribeRiderOffers, subscribeRiderOrders } from "../lib/rider-socket";
import {
  playOrderAlertSound,
  playSuccessChime,
  playTripAssignedBell,
  speakLaundryReadyForDelivery,
  speakText,
  stopOrderAlertSound,
  triggerHaptic,
  unlockAudioContext,
} from "../lib/captain-audio";
import { toast } from "sonner";
import { GoToPickupHUD, type ActiveOrderData } from "../components/dashboard/GoToPickupHUD";
import { stopBackgroundOrderRing } from "../lib/captain-device-opt";
import { CaptainSidebarDrawer } from "../components/layout/CaptainSidebarDrawer";
import { ScreenErrorBoundary } from "../components/common/ScreenErrorBoundary";

export interface OrderOfferItem {
  id: string;
  orderId?: string | undefined;
  orderCode?: string | undefined;
  type?: string | undefined;
  rideType?: string | undefined;
  singleRiderMode?: boolean | undefined;
  roundTripTotalFare?: number | undefined;
  payoutStatus?: string | undefined;
  isTransfer?: boolean | undefined;
  isReassigned?: boolean | undefined;
  isReassignedBonus?: boolean | undefined;
  extraBonusPercent?: number | undefined;
  extraBonusAmount?: number | undefined;
  pickupTitle?: string | undefined;
  pickupAddress: string;
  dropTitle?: string | undefined;
  dropAddress: string;
  pickupDistanceKm?: number | undefined;
  dropDistanceKm?: number | undefined;
  fare?: number | undefined;
  amount?: number | undefined;
  customerName?: string | undefined;
  customerPhone?: string | undefined;
  partnerName?: string | undefined;
  partnerPhone?: string | undefined;
  partnerAddress?: string | undefined;
  pickupOtp?: string | undefined;
  deliveryOtp?: string | undefined;
  dispatchOtp?: string | undefined;
  pickupCoords?: { lat: number; lng: number } | undefined;
  dropCoords?: { lat: number; lng: number } | undefined;
  customerCoords?: { lat: number; lng: number } | undefined;
  partnerCoords?: { lat: number; lng: number } | undefined;
  paymentMode?: string | undefined;
  items?: any[] | undefined;
  placedAt?: string | undefined;
  dispatchedAt?: string | undefined;
  expiresAt?: string | undefined;
  expiresInSeconds?: number | undefined;
  isRouteMatch?: boolean | undefined;
  routeBadge?: string | undefined;
  isExpress?: boolean | undefined;
  isOwnFleetTask?: boolean | undefined;
  employerPartnerName?: string | undefined;
  expressFee?: number | undefined;
  riderExpressBonus?: number | undefined;
  expressRiderSharePercent?: number | undefined;
  isMissed?: boolean | undefined;
  missedReason?: string | undefined;
  wave?: number | undefined;
  proximityTier?: string | undefined;
  proximityBadge?: string | undefined;
  city?: string | undefined;
}

const ACTIVE_ORDER_STORAGE_KEY = "qp_active_rider_order";
const WAITING_ORDERS_STORAGE_KEY = "qp_waiting_orders";

type OrdersHeaderTab = "available" | "waiting" | "active";

interface WaitingOrderItem {
  orderId: string;
  orderCode: string;
  partnerName: string;
  partnerAddress?: string;
  customerName?: string;
  dropAddress?: string;
  status: string;
  pickupPayout?: number;
  garmentsCount?: number;
  processingStartedAt: string;
  estimatedReadyAt?: string;
  processingEstimateMinutes?: number;
  rawOrder?: any;
}

const WAITING_STATUSES = new Set([
  "store_drop_confirmed",
  "store_received",
  "store_processing",
  "processing",
  "processing_started",
  "sorting",
  "washing",
  "drying",
  "dry_cleaning",
  "ironing",
  "quality_check",
  "packed",
]);

function formatTimerClock(secs: number): string {
  const safe = Math.max(0, Math.floor(secs));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const rem = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

const ACTIVE_DELIVERY_STATUSES = new Set([
  "ready_for_delivery",
  "ready",
  "ready-for-delivery",
  "delivery_rider_assigning",
  "delivery_rider_assigned",
  "delivery_rider_2_assigned",
  "delivery_rider_accepted",
  "handover_rider_assigned",
  "handover_otp_pending",
  "dispatch",
  "dispatch_otp_pending",
  "dispatch_otp_verified",
  "out_for_delivery",
  "arrived_at_customer",
  "delivery_otp_pending",
]);

const TERMINAL_CLEAR_WAITING_STATUSES = new Set([
  "delivery_rider_reassigning",
  "delivery_reassignment_required",
  "delivery_failed",
  "delivered",
  "delivery_otp_verified",
  "completed",
  "cancelled",
  "failed",
]);

function areWaitingListsEqual(a: WaitingOrderItem[], b: WaitingOrderItem[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (!x || !y) return false;
    if (
      x.orderId !== y.orderId ||
      x.status !== y.status ||
      x.estimatedReadyAt !== y.estimatedReadyAt ||
      x.processingStartedAt !== y.processingStartedAt ||
      x.pickupPayout !== y.pickupPayout ||
      x.garmentsCount !== y.garmentsCount
    ) {
      return false;
    }
  }
  return true;
}

function sameRiderIdentity(a?: string | null, b?: string | null): boolean {
  const na = String(a || "").trim().toLowerCase();
  const nb = String(b || "").trim().toLowerCase();
  if (!na || !nb) return false;
  if (na === nb) return true;
  const norm = (s: string) => s.replace(/^(cap-|rdr-)/, "");
  return norm(na) === norm(nb);
}

function buildActiveOrderFromPayload(payload: any, orderId: string, forceDelivery = false): ActiveOrderData {
  const canon = String(payload?.canonicalStatus || payload?.status || "").toLowerCase();
  const isDelivery = forceDelivery || payload?.rideType === "delivery" || payload?.taskType === "delivery" || ACTIVE_DELIVERY_STATUSES.has(canon);
  const cLoc = payload?.pickupLocation || payload?.customerLocation || payload?.deliveryLocation;
  const pLoc = payload?.partnerLocation || payload?.storeLocation;
  const cLat = payload?.customerCoords?.lat ?? payload?.deliveryLocation?.latitude ?? cLoc?.latitude ?? cLoc?.lat;
  const cLng = payload?.customerCoords?.lng ?? payload?.deliveryLocation?.longitude ?? cLoc?.longitude ?? cLoc?.lng;
  const pLat = payload?.partnerCoords?.lat ?? pLoc?.latitude ?? pLoc?.lat;
  const pLng = payload?.partnerCoords?.lng ?? pLoc?.longitude ?? pLoc?.lng;
  const validCoord = (lat: any, lng: any) =>
    lat != null && lng != null && (Math.abs(Number(lat)) > 0.001 || Math.abs(Number(lng)) > 0.001)
      ? { lat: Number(lat), lng: Number(lng) }
      : undefined;
  const customerCoords = validCoord(cLat, cLng);
  const partnerCoords = validCoord(pLat, pLng);

  const pOtp = (typeof payload?.otp?.pickup === "object" ? payload?.otp?.pickup?.code : payload?.otp?.pickup) || payload?.pickupOtp;
  const dOtp = (typeof payload?.otp?.delivery === "object" ? payload?.otp?.delivery?.code : payload?.otp?.delivery) || payload?.deliveryOtp;
  const dispOtp = (typeof payload?.otp?.dispatch === "object" ? payload?.otp?.dispatch?.code : payload?.otp?.dispatch) || payload?.handoverOtp || payload?.dispatchOtp;

  return {
    orderId,
    orderCode: payload?.orderCode || payload?.code || orderId.slice(-6).toUpperCase(),
    customerName: payload?.customerName || "Customer",
    customerPhone: payload?.customerPhone || "",
    partnerName: payload?.partnerName || "QuickPress Partner Store",
    partnerPhone: payload?.partnerPhone || "",
    partnerAddress: payload?.partnerAddress || payload?.dropAddress || "",
    pickupAddress: isDelivery
      ? (payload?.partnerAddress || payload?.partnerName || payload?.pickupAddress || "Partner Store")
      : (payload?.pickupAddress || payload?.pickupTitle || "Customer Pickup Location"),
    pickupTitle: isDelivery ? (payload?.partnerName || "Partner Store") : (payload?.pickupTitle || "Pickup Location"),
    dropAddress: isDelivery
      ? (payload?.deliveryAddress || payload?.dropAddress || "Customer Delivery Address")
      : (payload?.dropAddress || payload?.dropTitle || "QuickPress Partner Hub"),
    dropTitle: isDelivery ? (payload?.customerName || "Customer Delivery") : (payload?.dropTitle || "Partner Hub"),
    distanceMeters: Math.round(Number(payload?.pickupDistanceKm || payload?.distanceKm || 1.2) * 1000),
    pickupDistanceKm: Number(payload?.pickupDistanceKm || payload?.distanceKm || 1.2),
    dropDistanceKm: Number(payload?.dropDistanceKm || 2.5),
    fare: Number(payload?.estimatedEarning || payload?.fare || 0),
    amount: Number(
      payload?.totalAmount ??
      payload?.payableAmount ??
      payload?.grandTotal ??
      payload?.codAmount ??
      payload?.amount ??
      0
    ),
    totalAmount: Number(
      payload?.totalAmount ??
      payload?.payableAmount ??
      payload?.grandTotal ??
      payload?.codAmount ??
      payload?.amount ??
      0
    ),
    payableAmount: Number(
      payload?.payableAmount ??
      payload?.totalAmount ??
      payload?.grandTotal ??
      payload?.codAmount ??
      payload?.amount ??
      0
    ),
    bagTag: payload?.bagTag || payload?.bag_tag || payload?.garmentVerification?.doorstepPickup?.bagTag || "",
    paymentMode: payload?.paymentMode || payload?.payment?.mode || "cod",
    items: payload?.items || [],
    placedAt: payload?.placedAt || new Date().toISOString(),
    startOtp: pOtp ? String(pOtp) : "",
    deliveryOtp: dOtp ? String(dOtp) : "",
    dispatchOtp: dispOtp ? String(dispOtp) : "",
    customerCoords,
    partnerCoords,
    pickupCoords: validCoord(payload?.pickupCoords?.lat, payload?.pickupCoords?.lng) || (isDelivery ? partnerCoords : customerCoords),
    dropCoords: validCoord(payload?.dropCoords?.lat, payload?.dropCoords?.lng) || (isDelivery ? customerCoords : partnerCoords),
    rideId: payload?.rideId || payload?.rideDoc?._id || undefined,
    taskType: isDelivery ? "delivery" : (payload?.taskType || "pickup"),
    assignedRiderId: payload?.assignedRiderId || undefined,
    deliveryRiderId: payload?.deliveryRiderId || undefined,
    pickupRiderId: payload?.pickupRiderId || undefined,
    rideType: isDelivery ? "delivery" : (payload?.rideType || "pickup"),
    currentLeg: isDelivery ? "store_to_customer" : "pickup_to_store",
    stage:
      canon === "out_for_delivery" || canon === "dispatch_otp_verified" || canon === "delivery_otp_pending"
        ? "in_trip"
        : canon === "ready_for_delivery" || canon === "ready" || canon === "ready-for-delivery" || canon === "delivery_rider_accepted" || canon === "delivery_rider_2_assigned"
          ? "ready_pickup_store"
          : (payload?.stage as any),
    dedicatedOtpMode:
      canon === "out_for_delivery" || canon === "dispatch_otp_verified" || canon === "delivery_otp_pending" || payload?.dispatchOtpVerified
        ? "delivery"
        : payload?.dedicatedOtpMode,
    status: canon || payload?.status,
  };
}

export function RiderOrdersScreen() {
  const navigate = useNavigate();
  const { session, isOnline } = useRiderContext();
  const isOwnFleetStaff =
    String(session?.riderType || "").toLowerCase() === "partner_own_fleet" ||
    Boolean(session?.isOwnFleetStaff);
  const { t } = useLanguage();

  const [activeOrder, setActiveOrder] = useState<ActiveOrderData | null>(null);
  const activeOrderRef = useRef<ActiveOrderData | null>(null);
  activeOrderRef.current = activeOrder;
  const [isHudMinimized, setIsHudMinimized] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [selectedOfferForDetail, setSelectedOfferForDetail] = useState<OrderOfferItem | null>(null);
  const [isBatchModalOpen, setIsBatchModalOpen] = useState(false);
  const [isGoToModalOpen, setIsGoToModalOpen] = useState(false);
  const [isGoToActive, setIsGoToActive] = useState(false);
  const [headerTab, setHeaderTab] = useState<OrdersHeaderTab>(() => {
    if (typeof window !== "undefined") {
      try {
        const pendingTab = localStorage.getItem(OPEN_WAITING_TAB_FLAG_KEY);
        if (pendingTab === "waiting") {
          localStorage.removeItem(OPEN_WAITING_TAB_FLAG_KEY);
          return "waiting";
        }
      } catch { }
      if (window.location.search.includes("tab=waiting")) {
        return "waiting";
      }
    }
    return "available";
  });
  const [waitingOrders, setWaitingOrders] = useState<WaitingOrderItem[]>([]);
  const [selectedWaitingOrder, setSelectedWaitingOrder] = useState<WaitingDetailOrder | null>(null);
  const selectedWaitingOrderRef = useRef<WaitingDetailOrder | null>(null);
  selectedWaitingOrderRef.current = selectedWaitingOrder;
  const readyRungIdsRef = useRef<Map<string, number>>(new Map());

  const triggerReadyAlertForOrder = (ord: any, rId: string) => {
    if (!rId) return;
    if (
      Boolean(ord?.adminOverride || ord?.suppressAlarm) ||
      String(ord?.actorRole || "").toLowerCase() === "admin"
    ) {
      return;
    }
    const rawSt = String(ord?.canonicalStatus || ord?.status || "").toLowerCase();
    if (
      ord?.dispatchOtpVerified ||
      ["out_for_delivery", "dispatch_otp_verified", "delivery_otp_pending", "delivery_otp_verified", "delivered"].includes(rawSt)
    ) {
      return;
    }
    const now = Date.now();
    const prev = readyRungIdsRef.current.get(rId) || 0;
    if (now - prev < 15_000) return;
    readyRungIdsRef.current.set(rId, now);
    try {
      const code = String(ord?.orderCode || ord?.code || rId.slice(-6).toUpperCase());
      const fareLabel = String(Math.round(Number(ord?.estimatedEarning || ord?.fare || 45)));
      const storeName = String(ord?.partnerName || ord?.storeName || "QuickPress Partner Store");
      const subLabel = `${storeName} · ${String(ord?.partnerAddress || "Collect & enter Store Dispatch Code")}`;
      unlockAudioContext();
      triggerHaptic([350, 120, 350, 120, 600]);
      playTripAssignedBell();
      playOrderAlertSound(code, fareLabel, storeName, subLabel);
      speakLaundryReadyForDelivery();
      toast.success(
        t("Order #{code} Ready! Ask Partner Store for Dispatch Code to start delivery.", { code })
      );
    } catch {}
  };

  const promoteReadyOrderToActive = (ord: any, rId: string) => {
    if (!rId) return;
    const curActive = activeOrderRef.current as any;
    const curActiveId = String(curActive?.orderId || curActive?.id || "");
    const curStatus = String(curActive?.canonicalStatus || curActive?.status || "").toLowerCase();
    const isAlreadyOutForDelivery =
      curActiveId === rId &&
      ((curActive?.stage === "in_trip" && curActive?.currentLeg === "store_to_customer") ||
        curActive?.dedicatedOtpMode === "delivery" ||
        curActive?.dispatchOtpVerified ||
        ["out_for_delivery", "dispatch_otp_verified", "delivery_otp_pending", "delivery_otp_verified", "delivered"].includes(curStatus));
    if (isAlreadyOutForDelivery) {
      setWaitingOrders((prev) => prev.filter((w) => w.orderId !== rId));
      return;
    }
    const deliveryOrder = buildActiveOrderFromPayload(
      { ...ord, status: ord?.status || "ready_for_delivery", rideType: "delivery" },
      rId,
      true
    );
    if (!activeOrderRef.current || curActiveId === rId) {
      try {
        localStorage.setItem(ACTIVE_ORDER_STORAGE_KEY, JSON.stringify(deliveryOrder));
        localStorage.setItem("qp_active_delivery_order", JSON.stringify(deliveryOrder));
        window.dispatchEvent(new CustomEvent("qp:active_order_updated", { detail: deliveryOrder }));
      } catch {}
      activeOrderRef.current = deliveryOrder;
      setActiveOrder(deliveryOrder);
      setIsHudMinimized(false);
    }
    setWaitingOrders((prev) => prev.filter((w) => w.orderId !== rId));
  };
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Restore saved active order on client mount safely and listen for instant active order updates
  useEffect(() => {
    const handleActiveOrderUpdate = (e: any) => {
      if (e?.detail) {
        setActiveOrder(e.detail);
        setIsHudMinimized(false);
        setOffers((prev) => prev.filter((o) => o.orderId !== e.detail.orderId && o.id !== e.detail.orderId));
      } else {
        setActiveOrder(null);
        setIsHudMinimized(false);
      }
    };
    const handleActiveOrderSync = (e: any) => {
      if (e?.detail) {
        const next = e.detail;
        const prev = activeOrderRef.current as any;
        const sameSignature =
          prev &&
          String(prev.orderId || prev.id || "") === String(next.orderId || next.id || "") &&
          String(prev.stage || "") === String(next.stage || "") &&
          String(prev.currentLeg || "") === String(next.currentLeg || "") &&
          String(prev.canonicalStatus || prev.status || "") === String(next.canonicalStatus || next.status || "") &&
          Boolean(prev.showDedicatedOtpScreen) === Boolean(next.showDedicatedOtpScreen) &&
          String(prev.dedicatedOtpMode || "") === String(next.dedicatedOtpMode || "") &&
          Boolean(prev.isWaitingPartnerHandoverConfirm) === Boolean(next.isWaitingPartnerHandoverConfirm) &&
          Boolean(prev.isPaid) === Boolean(next.isPaid) &&
          String(prev.paymentStatus || "") === String(next.paymentStatus || "");
        activeOrderRef.current = next;
        if (!sameSignature) {
          setActiveOrder(next);
        }
      }
    };
    window.addEventListener("qp:active_order_updated", handleActiveOrderUpdate);
    window.addEventListener("qp:active_order_sync", handleActiveOrderSync);

    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === ACTIVE_ORDER_STORAGE_KEY) {
        if (!e.newValue) {
          setActiveOrder(null);
        } else {
          try {
            setActiveOrder(JSON.parse(e.newValue));
          } catch { }
        }
      }
    };
    window.addEventListener("storage", handleStorageChange);

    try {
      const saved = localStorage.getItem(ACTIVE_ORDER_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        const isTest = Boolean(
          parsed &&
          (String(parsed.id || "").toUpperCase().includes("TEST") ||
            String(parsed.orderId || "").toUpperCase().includes("TEST") ||
            String(parsed.orderCode || "").toUpperCase().includes("TEST") ||
            String(parsed.customerName || "").toLowerCase().includes("sector 67") ||
            String(parsed.pickupAddress || "").toLowerCase().includes("sector 67"))
        );

        if (isTest) {
          localStorage.removeItem(ACTIVE_ORDER_STORAGE_KEY);
          localStorage.removeItem("qp_active_delivery_order");
          setActiveOrder(null);
        } else {
          setActiveOrder(parsed);

          // Verify with server if order is actually still active
          const targetId = parsed.orderId || parsed.id;
          if (targetId) {
            fetchRiderOrder(targetId)
              .then((serverOrder: any) => {
                if ((serverOrder as any)?._fromOfflineCache) return;
                const s = String(serverOrder?.canonicalStatus || serverOrder?.status || "").toLowerCase();
                if (ACTIVE_DELIVERY_STATUSES.has(s) || String(serverOrder?.taskType || "").toLowerCase() === "delivery") {
                  const upgraded = {
                    ...parsed,
                    ...buildActiveOrderFromPayload(serverOrder, targetId, true),
                  };
                  try {
                    localStorage.setItem(ACTIVE_ORDER_STORAGE_KEY, JSON.stringify(upgraded));
                    localStorage.setItem("qp_active_delivery_order", JSON.stringify(upgraded));
                  } catch { }
                  activeOrderRef.current = upgraded;
                  setActiveOrder(upgraded);
                  return;
                }
                const isPickupLeg =
                  parsed?.rideType !== "delivery" &&
                  parsed?.rideType !== "handover_delivery" &&
                  parsed?.currentLeg !== "store_to_customer" &&
                  String(serverOrder?.taskType || "").toLowerCase() !== "delivery";
                const isPickupHandedOffToStore = isPickupLeg && isPickupLegSupersededStatus(s, Boolean(serverOrder?.partnerHandoverConfirmed));
                const isReassigned = ["delivery_rider_reassigning", "delivery_reassignment_required"].includes(s);
                const isTerminal = ["delivered", "completed", "cancelled", "failed", "delivery_rider_reassigning", "delivery_reassignment_required"].includes(s);
                const isFinished = isTerminal || isPickupHandedOffToStore;
                if (isFinished) {
                  const isWaitingProcessing =
                    isPickupHandedOffToStore &&
                    !isTerminal &&
                    !["ready_for_delivery", "ready", "out_for_delivery", "delivery_otp_pending"].includes(s);
                  if (isWaitingProcessing) {
                    const updatedWaiting = upsertWaitingOrderFromPayload(serverOrder, parsed, true);
                    if (updatedWaiting.length > 0) setWaitingOrders(updatedWaiting);
                    setHeaderTab("waiting");
                  }
                  localStorage.removeItem(ACTIVE_ORDER_STORAGE_KEY);
                  localStorage.removeItem("qp_active_delivery_order");
                  setActiveOrder(null);
                  if (!isPickupHandedOffToStore) {
                    toast.info(
                      isReassigned
                        ? t("Order #{code} delivery was reassigned to another captain.", {
                            code: parsed.orderCode || targetId.slice(-6).toUpperCase(),
                          })
                        : t("Order #{code} was completed.", {
                            code: parsed.orderCode || targetId.slice(-6).toUpperCase(),
                          })
                    );
                  }
                }
              })
              .catch((err: any) => {
                const st = err?.status || err?.statusCode;
                if (st === 404 || st === 410) {
                  localStorage.removeItem(ACTIVE_ORDER_STORAGE_KEY);
                  localStorage.removeItem("qp_active_delivery_order");
                  setActiveOrder(null);
                }
              });
          }
        }
      }
      localStorage.removeItem("qp_test_rider_offer");
    } catch { }

    return () => {
      window.removeEventListener("qp:active_order_updated", handleActiveOrderUpdate);
      window.removeEventListener("qp:active_order_sync", handleActiveOrderSync);
      window.removeEventListener("storage", handleStorageChange);
    };
  }, []);

  const [offers, setOffers] = useState<OrderOfferItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [countdown, setCountdown] = useState(900);
  const offerSeenAtRef = useRef<Record<string, number>>({});

  // Sync waiting orders from localStorage + backend API without blink/flicker
  const syncWaitingOrders = async () => {
    const mergedMap = new Map<string, WaitingOrderItem>();
    try {
      const localRaw = localStorage.getItem(WAITING_ORDERS_STORAGE_KEY);
      const localList = localRaw ? JSON.parse(localRaw) : [];
      if (Array.isArray(localList)) {
        for (const item of localList) {
          const id = String(item.orderId || item.id || "");
          const cachedSt = String(item.status || item?.rawOrder?.status || "").toLowerCase();
          const cachedConfirmed = Boolean(
            item?.partnerHandoverConfirmed ||
            item?.rawOrder?.partnerHandoverConfirmed ||
            WAITING_STATUSES.has(cachedSt) ||
            ACTIVE_DELIVERY_STATUSES.has(cachedSt)
          );
          if (id && (cachedConfirmed || !["at_partner", "at-partner", "at_store"].includes(cachedSt))) {
            mergedMap.set(id, { ...item, orderId: id });
          }
        }
      }
    } catch { }

    try {
      const clearActiveOrderState = () => {
        try {
          localStorage.removeItem(ACTIVE_ORDER_STORAGE_KEY);
          localStorage.removeItem("qp_active_delivery_order");
          window.dispatchEvent(new CustomEvent("qp:active_order_updated", { detail: null }));
        } catch { }
        activeOrderRef.current = null;
        setActiveOrder(null);
        setIsHudMinimized(false);
        try {
          stopOrderAlertSound();
          stopBackgroundOrderRing();
        } catch { }
      };

      const curActive = activeOrderRef.current as any;
      const curActiveId = String(curActive?.orderId || curActive?.id || "");
      let curActiveConfirmedAlive = false;

      const serverOrders = await fetchRiderOrders();
      const confirmedWaitingIds = new Set<string>();
      const myId = session?.riderId || (typeof window !== "undefined" ? localStorage.getItem("qp_rider_id") : "");

      const applyServerOrderToWaiting = (ord: any) => {
        const st = String(ord?.canonicalStatus || ord?.status || "").toLowerCase();
        const id = String(ord?.orderId || ord?.id || ord?._id || "");
        if (!id) return;
        confirmedWaitingIds.add(id);

        const isDeliveryOrd = ACTIVE_DELIVERY_STATUSES.has(st) || String((ord as any).taskType || "").toLowerCase() === "delivery";
        const reassignedAway =
          Boolean((ord as any).riderDeliveryOptOut) ||
          ["delivery_rider_reassigning", "delivery_reassignment_required", "delivery_failed"].includes(st);
        const ordRiderId = String(
          isDeliveryOrd
            ? ((ord as any).deliveryRiderId || (ord as any).transferRiderId || (ord as any).assignedRiderId || (ord as any).riderId || "")
            : ((ord as any).pickupRiderId || (ord as any).assignedRiderId || (ord as any).riderId || "")
        );
        const assignedToMe = !ordRiderId || !myId || sameRiderIdentity(ordRiderId, myId);

        if (TERMINAL_CLEAR_WAITING_STATUSES.has(st) || st === "rejected" || st === "expired" || reassignedAway || !assignedToMe) {
          mergedMap.delete(id);
          if (curActiveId && (curActiveId === id || curActive?.orderCode === ord.orderCode || curActive?.orderCode === ord.code)) {
            if (reassignedAway) {
              toast.info(
                t("Order #{code} delivery was reassigned to another captain.", {
                  code: String(curActive?.orderCode || ord.orderCode || id.slice(-6).toUpperCase()),
                })
              );
            }
            clearActiveOrderState();
          }
          return;
        }

        if (curActiveId && curActiveId === id) {
          curActiveConfirmedAlive = true;
        }

        const partnerConfirmedHandover = Boolean(
          (ord as any).partnerHandoverConfirmed ||
          (ord as any).partner_handover_confirmed ||
          [
            "store_drop_confirmed",
            "store_received",
            "store_processing",
            "processing",
            "processing_started",
            "sorting",
            "washing",
            "drying",
            "dry_cleaning",
            "ironing",
            "quality_check",
            "packed",
          ].includes(st)
        );
        const isAwaitingStoreHandover =
          ["at_partner", "at-partner", "at_store"].includes(st) && !partnerConfirmedHandover;

        if (isAwaitingStoreHandover) {
          mergedMap.delete(id);
          if (curActiveId && curActiveId === id) {
            curActiveConfirmedAlive = true;
            const prevActive: any = activeOrderRef.current || {};
            if (!prevActive.isWaitingPartnerHandoverConfirm || prevActive.stage !== "arrived_store") {
              const awaitingObj = {
                ...prevActive,
                ...buildActiveOrderFromPayload(ord, id, false),
                status: "at_partner",
                canonicalStatus: "at_store",
                stage: "arrived_store",
                isWaitingPartnerHandoverConfirm: true,
                riderHandoverInitiated: true,
                partnerHandoverConfirmed: false,
              };
              try {
                localStorage.setItem(ACTIVE_ORDER_STORAGE_KEY, JSON.stringify(awaitingObj));
                localStorage.setItem("qp_active_delivery_order", JSON.stringify(awaitingObj));
              } catch { }
              activeOrderRef.current = awaitingObj;
              setActiveOrder(awaitingObj);
            }
          }
          return;
        }

        const isWaitingOrOngoingPhase =
          (WAITING_STATUSES.has(st) && partnerConfirmedHandover) ||
          ACTIVE_DELIVERY_STATUSES.has(st) ||
          (Boolean(ord.riderHandoverInitiated || ord.droppedAtPartnerAt || ord.droppedAtStoreAt) && partnerConfirmedHandover);

        if (isWaitingOrOngoingPhase) {
          mergedMap.set(id, {
            orderId: id,
            orderCode: String(ord.orderCode || ord.code || id.slice(-6).toUpperCase()),
            partnerName: ord.partnerName || ord.partner?.name || "QuickPress Partner Store",
            partnerAddress: ord.partnerAddress || ord.partner?.address || "",
            customerName: ord.customerName || ord.customer?.name || "Customer",
            dropAddress: ord.deliveryAddress || ord.dropAddress || "",
            status: st,
            pickupPayout: Number(ord.roundTripTotalFare || ord.pickupLegPayout || ord.fare || 35),
            garmentsCount: countOrderGarments(ord.items, ord.garmentsCount || 0),
            processingStartedAt: ord.processingStartedAt || ord.droppedAtStoreAt || ord.droppedAtPartnerAt || ord.updatedAt || new Date().toISOString(),
            estimatedReadyAt: ord.estimatedReadyAt,
            processingEstimateMinutes: Number(ord.processingEstimateMinutes || 120),
            rawOrder: ord,
          });

          if (ACTIVE_DELIVERY_STATUSES.has(st)) {
            const deliveryOrder = buildActiveOrderFromPayload(ord, id, true);
            if (st === "ready_for_delivery" || st === "ready") {
              const alreadyReadyActive =
                curActiveId === id &&
                ((activeOrderRef.current as any)?.stage === "ready_pickup_store" ||
                  String(activeOrderRef.current?.status || "").toLowerCase() === "ready_for_delivery" ||
                  String(activeOrderRef.current?.status || "").toLowerCase() === "ready");
              if (!alreadyReadyActive) {
                triggerReadyAlertForOrder(ord, id);
              }
            }
            if (!activeOrderRef.current) {
              try {
                localStorage.setItem(ACTIVE_ORDER_STORAGE_KEY, JSON.stringify(deliveryOrder));
                localStorage.setItem("qp_active_delivery_order", JSON.stringify(deliveryOrder));
              } catch { }
              activeOrderRef.current = deliveryOrder;
              setActiveOrder(deliveryOrder);
              if (!selectedWaitingOrderRef.current && headerTab !== "waiting") {
                setIsHudMinimized(false);
              } else {
                setIsHudMinimized(true);
              }
            } else if (curActiveId === id) {
              const curRank = String(activeOrderRef.current?.status || "").toLowerCase();
              const curPaid = String((activeOrderRef.current as any)?.paymentStatus || "").toLowerCase() === "paid";
              const srvPaid = String((ord as any)?.paymentStatus || "").toLowerCase() === "paid";
              if (curRank !== st || (!curPaid && srvPaid)) {
                const mergedActive = {
                  ...activeOrderRef.current,
                  ...deliveryOrder,
                  ...(curPaid ? { paymentStatus: "paid", isPaid: true } : {}),
                };
                try {
                  localStorage.setItem(ACTIVE_ORDER_STORAGE_KEY, JSON.stringify(mergedActive));
                  localStorage.setItem("qp_active_delivery_order", JSON.stringify(mergedActive));
                } catch { }
                activeOrderRef.current = mergedActive;
                setActiveOrder(mergedActive);
              }
            }
          }
        }
      };

      if (Array.isArray(serverOrders)) {
        for (const ord of serverOrders as any[]) {
          applyServerOrderToWaiting(ord);
        }
      }

      // Per-order fallback reconciliation so cached waiting items still refresh if the list call fails or omits an order
      const unconfirmedIds = Array.from(mergedMap.keys()).filter((id) => !confirmedWaitingIds.has(id)).slice(0, 5);
      if (unconfirmedIds.length > 0) {
        const fallbackResults = await Promise.allSettled(unconfirmedIds.map((id) => fetchRiderOrder(id)));
        fallbackResults.forEach((res) => {
          if (res.status === "fulfilled" && res.value) {
            applyServerOrderToWaiting(res.value);
          }
        });
      }

      try {
        localStorage.setItem(WAITING_ORDERS_STORAGE_KEY, JSON.stringify(Array.from(mergedMap.values())));
      } catch { }

      // If current activeOrder was not confirmed live in serverOrders, verify it explicitly so cancelled/terminal orders never stick in Active tab
      if (curActiveId && !curActiveConfirmedAlive) {
        try {
          const srvOrd: any = await fetchRiderOrder(curActiveId);
          if ((srvOrd as any)?._fromOfflineCache) return;
          const st = String(srvOrd?.canonicalStatus || srvOrd?.status || "").toLowerCase();
          if (ACTIVE_DELIVERY_STATUSES.has(st) || String(srvOrd?.taskType || "").toLowerCase() === "delivery") {
            const upgraded = {
              ...(curActive || {}),
              ...buildActiveOrderFromPayload(srvOrd, curActiveId, true),
            };
            try {
              localStorage.setItem(ACTIVE_ORDER_STORAGE_KEY, JSON.stringify(upgraded));
              localStorage.setItem("qp_active_delivery_order", JSON.stringify(upgraded));
            } catch { }
            activeOrderRef.current = upgraded;
            setActiveOrder(upgraded);
            return;
          }
          const isCurPickup =
            curActive?.rideType !== "delivery" &&
            curActive?.rideType !== "handover_delivery" &&
            curActive?.currentLeg !== "store_to_customer" &&
            String(srvOrd?.taskType || "").toLowerCase() !== "delivery";
          const curHandedOver = isCurPickup && isPickupLegSupersededStatus(st, Boolean(srvOrd?.partnerHandoverConfirmed));
          if (
            TERMINAL_CLEAR_WAITING_STATUSES.has(st) ||
            st === "rejected" ||
            st === "expired" ||
            Boolean(srvOrd?.autoCancelled) ||
            curHandedOver
          ) {
            if (["delivery_rider_reassigning", "delivery_reassignment_required"].includes(st)) {
              toast.info(
                t("Order #{code} delivery was reassigned to another captain.", {
                  code: String(curActive?.orderCode || srvOrd?.orderCode || curActiveId.slice(-6).toUpperCase()),
                })
              );
            }
            clearActiveOrderState();
          }
        } catch (err: any) {
          if (err?.status === 404 || err?.statusCode === 404 || err?.status === 410 || err?.statusCode === 410) {
            clearActiveOrderState();
          }
        }
      }
    } catch { }

    const nextList = Array.from(mergedMap.values());
    setWaitingOrders((prev) => (areWaitingListsEqual(prev, nextList) ? prev : nextList));
  };

  useEffect(() => {
    void syncWaitingOrders();
    const onWaitingUpdate = () => void syncWaitingOrders();
    const onOpenWaiting = () => {
      try {
        localStorage.removeItem(OPEN_WAITING_TAB_FLAG_KEY);
      } catch { }
      setHeaderTab("waiting");
      void syncWaitingOrders();
    };
    window.addEventListener("qp:waiting_orders_updated", onWaitingUpdate);
    window.addEventListener("qp:open_waiting_tab", onOpenWaiting);
    const onReadyDispatch = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      const rId = String(detail?.orderId || detail?.id || "");
      if (!rId) return;
      triggerReadyAlertForOrder(detail, rId);
      promoteReadyOrderToActive(detail, rId);
      void syncWaitingOrders();
    };
    window.addEventListener("qp:rider:order_ready_dispatch", onReadyDispatch);
    return () => {
      window.removeEventListener("qp:waiting_orders_updated", onWaitingUpdate);
      window.removeEventListener("qp:open_waiting_tab", onOpenWaiting);
      window.removeEventListener("qp:rider:order_ready_dispatch", onReadyDispatch);
    };
  }, []);

  // Only tick waiting-order countdown when waiting tab is visible and HUD isn't open
  useEffect(() => {
    if (headerTab !== "waiting" || waitingOrders.length === 0 || (activeOrder && !isHudMinimized)) {
      return;
    }
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [headerTab, waitingOrders.length, activeOrder, isHudMinimized]);

  const loadOffers = async (isBackground = false) => {
    if (!isBackground) setIsLoading(true);
    try {
      const rawOffers = await fetchRiderOffers();
      if (Array.isArray(rawOffers) && rawOffers.length > 0) {
        // Read active order id from state or localStorage
        let currentActiveId = activeOrder?.orderId || activeOrder?.id;
        if (!currentActiveId && typeof window !== "undefined") {
          try {
            const saved = localStorage.getItem(ACTIVE_ORDER_STORAGE_KEY);
            if (saved) {
              const p = JSON.parse(saved);
              currentActiveId = p?.orderId || p?.id;
            }
          } catch { }
        }

        let declinedMap: Record<string, number> = {};
        let acceptedMap: Record<string, number> = {};
        const nowTs = Date.now();
        try {
          declinedMap = JSON.parse(localStorage.getItem("qp_declined_offers_v1") || "{}") || {};
          acceptedMap = JSON.parse(localStorage.getItem("qp_accepted_legs_v1") || "{}") || {};
        } catch { }

        const validRawOffers = rawOffers.filter((r: any) => {
          if (r.is_demo || r.isDemo || String(r.orderCode || r.code || "").toUpperCase() === "MOCK_DEMO") {
            return false;
          }
          const tId = String(r.orderId || r.rideId || r.id || "");
          const oId = String(r.offerId || "").trim();
          const leg = String(r.rideType || (r.type === "delivery" || r.type === "handover_delivery" ? "delivery" : "pickup"));
          const legKey = tId ? `${tId}:${leg}` : "";
          const tCode = String(r.orderCode || r.code || "").toUpperCase();
          if (currentActiveId && (tId === currentActiveId || (activeOrder?.orderCode && tCode === activeOrder.orderCode.toUpperCase()))) {
            return false;
          }
          if (
            (tId && declinedMap[tId] && declinedMap[tId] > nowTs) ||
            (legKey && declinedMap[legKey] && declinedMap[legKey] > nowTs) ||
            (oId && declinedMap[oId] && declinedMap[oId] > nowTs) ||
            (legKey && acceptedMap[legKey] && acceptedMap[legKey] > nowTs)
          ) {
            return false;
          }
          // Do not offer any order that is already cancelled, completed, expired, or rejected
          const st = String(r.status || r.orderStatus || "").toLowerCase();
          if (["cancelled", "canceled", "delivered", "completed", "rejected", "expired", "failed"].includes(st) || Boolean(r.autoCancelled)) {
            return false;
          }
          const isDelivery = r.rideType === "delivery" || r.type === "delivery" || r.type === "handover_delivery";
          const pickedStatuses = [
            "picked",
            "picked_up",
            "pickup_otp_verified",
            "in_transit_to_store",
            "at_partner",
            "at_store",
            "store_drop_confirmed",
            "store_received",
            "store_processing",
            "processing",
            "washing",
            "drying",
            "ironing",
            "packed",
            "ready_for_delivery",
            "delivered",
            "completed",
            "cancelled"
          ];
          if (!isDelivery && (pickedStatuses.includes(st) || r.riderHandoverInitiated || r.droppedAtStoreAt || r.droppedAtPartnerAt || r.pickedUpAt)) {
            return false;
          }
          return true;
        });
        const formatted: OrderOfferItem[] = validRawOffers.map((r: any) => {
          const c_lat = r.customerCoords?.lat ?? r.pickupCoords?.lat ?? r.pickupLocation?.latitude ?? r.pickupLocation?.lat ?? r.customerLocation?.lat;
          const c_lng = r.customerCoords?.lng ?? r.pickupCoords?.lng ?? r.pickupLocation?.longitude ?? r.pickupLocation?.lng ?? r.customerLocation?.lng;
          const p_lat = r.partnerCoords?.lat ?? r.dropCoords?.lat ?? r.partnerLocation?.latitude ?? r.partnerLocation?.lat ?? r.dropLocation?.lat;
          const p_lng = r.partnerCoords?.lng ?? r.dropCoords?.lng ?? r.partnerLocation?.longitude ?? r.partnerLocation?.lng ?? r.dropLocation?.lng;

          const custCoords = c_lat != null && c_lng != null ? { lat: Number(c_lat), lng: Number(c_lng) } : undefined;
          const partCoords = p_lat != null && p_lng != null ? { lat: Number(p_lat), lng: Number(p_lng) } : undefined;

          const pOtp = r.pickupOtp || (typeof r.otp?.pickup === "object" ? r.otp?.pickup?.code : r.otp?.pickup);
          const dOtp = r.deliveryOtp || (typeof r.otp?.delivery === "object" ? r.otp?.delivery?.code : r.otp?.delivery);
          const dispOtp = r.dispatchOtp || (typeof r.otp?.dispatch === "object" ? r.otp?.dispatch?.code : r.otp?.dispatch);

          return {
            id: r.offerId || r.id || r._id,
            orderId: r.orderId || r.rideId || r.id,
            orderCode: r.orderCode || r.code || (r.orderId ? String(r.orderId).slice(-6).toUpperCase() : undefined),
            type: r.type || r.rideType || "bike",
            rideType: r.rideType || (r.type === "delivery" || r.type === "handover_delivery" ? "delivery" : "pickup"),
            isTransfer: Boolean(r.isTransfer),
            isReassigned: Boolean(r.isReassigned),
            isReassignedBonus: Boolean(r.isReassignedBonus),
            extraBonusPercent: Number(r.extraBonusPercent || 0),
            extraBonusAmount: Number(r.extraBonusAmount || 0),
            pickupTitle: r.pickupTitle || r.pickupName || (r.rideType === "delivery" ? (r.partnerName || "Partner Store") : "Customer Pickup"),
            pickupAddress: r.pickupAddress || r.pickupLocation?.address || "Pickup Address",
            dropTitle: r.dropTitle || r.dropName || (r.rideType === "delivery" ? (r.customerName || "Customer Delivery") : (r.partnerName || "Partner Store")),
            dropAddress: r.dropAddress || r.dropLocation?.address || "Delivery Address",
            pickupDistanceKm: Number(r.pickupDistanceKm ?? r.distanceKm ?? 0.8),
            dropDistanceKm: Number(r.dropDistanceKm ?? r.distanceKm ?? 2.5),
            fare: Number(r.roundTripTotalFare || r.estimatedEarning || r.fare || 40),
            singleRiderMode: Boolean(r.singleRiderMode ?? true),
            roundTripTotalFare: Number(r.roundTripTotalFare || r.estimatedEarning || r.fare || 40),
            payoutStatus: r.payoutStatus || r.riderPayoutStatus,
            amount: Number(r.amount || r.total_amount || 0),
            paymentMode: r.paymentMode || r.payment_method || "cod",
            customerName: r.customerName || "Customer",
            customerPhone: r.customerPhone || "",
            partnerName: r.partnerName || "QuickPress Partner Store",
            partnerPhone: r.partnerPhone || "",
            partnerAddress: r.partnerAddress || "",
            pickupOtp: pOtp ? String(pOtp) : undefined,
            deliveryOtp: dOtp ? String(dOtp) : undefined,
            dispatchOtp: dispOtp ? String(dispOtp) : undefined,
            customerCoords: custCoords,
            partnerCoords: partCoords,
            pickupCoords: r.rideType === "delivery" ? partCoords : custCoords,
            dropCoords: r.rideType === "delivery" ? custCoords : partCoords,
            items: r.items || [],
            placedAt: r.placedAt || r.createdAt,
            dispatchedAt: r.dispatchedAt || r.createdAt,
            expiresAt: r.expiresAt,
            expiresInSeconds: 900, // 15 minutes SLA
            isRouteMatch: Boolean(r.isRouteMatch),
            routeBadge: r.routeBadge || undefined,
            isExpress: Boolean(r.isExpress || r.express || (r.rideDoc && r.rideDoc.isExpress)),
            expressFee: (r.isExpress || r.express || r.rideDoc?.isExpress) ? Number(r.expressFee ?? r.rideDoc?.expressFee ?? 0) : 0,
            riderExpressBonus: (r.isExpress || r.express || r.rideDoc?.isExpress) ? Number(r.riderExpressBonus ?? r.rideDoc?.riderExpressBonus ?? 0) : 0,
            expressRiderSharePercent: Number(r.expressRiderSharePercent || 80),
            wave: typeof r.wave === "number" ? r.wave : undefined,
            proximityTier: r.proximityTier || undefined,
            proximityBadge: r.proximityBadge || undefined,
            city: r.city || r.pickupLocation?.city || undefined,
            isOwnFleetTask: Boolean(r.isOwnFleetTask || r.usesOwnRiders),
            employerPartnerName: r.employerPartnerName || r.partnerName || undefined,
          };
        });
        const nowRecordTs = Date.now();
        formatted.forEach((f) => {
          const k = String(f.orderId || f.id);
          if (k && !offerSeenAtRef.current[k]) offerSeenAtRef.current[k] = nowRecordTs;
        });
        setOffers((prev) => {
          const nextMap = new Map<string, OrderOfferItem>();
          formatted.forEach((item) => nextMap.set(String(item.orderId || item.id), item));
          // Keep existing non-expired offers across wave switches so cards never blink or disappear
          for (const existing of prev) {
            const k = String(existing.orderId || existing.id);
            if (nextMap.has(k)) continue;
            const expMs = existing.expiresAt ? Date.parse(existing.expiresAt) : NaN;
            const notExpired = !Number.isFinite(expMs) || expMs > nowRecordTs;
            if (existing.isMissed || notExpired) {
              nextMap.set(k, existing);
            }
          }
          const merged = Array.from(nextMap.values());
          if (
            prev.length === merged.length &&
            prev.every(
              (p, idx) =>
                (p.orderId || p.id) === (merged[idx]?.orderId || merged[idx]?.id) &&
                p.fare === merged[idx]?.fare &&
                Boolean(p.isMissed) === Boolean(merged[idx]?.isMissed)
            )
          ) {
            return prev;
          }
          return merged;
        });
      } else {
        // Preserve non-expired or missed offers across transient empty polls
        const nowKeepTs = Date.now();
        setOffers((prev) => {
          if (prev.length === 0) return prev;
          const kept = prev.filter((o) => {
            if (o.isMissed) return true;
            const expMs = o.expiresAt ? Date.parse(o.expiresAt) : NaN;
            return !Number.isFinite(expMs) || expMs > nowKeepTs;
          });
          return kept.length === prev.length ? prev : kept;
        });
      }
    } catch {
      if (!isBackground) setOffers((prev) => (prev.length === 0 ? prev : []));
    } finally {
      if (!isBackground) setIsLoading(false);
    }
  };

  useEffect(() => {
    loadOffers();

    void syncWaitingOrders();
    const handleSync = () => {
      if (!activeOrderRef.current) {
        loadOffers(true);
      }
      void syncWaitingOrders();
    };
    window.addEventListener("visibilitychange", handleSync);
    window.addEventListener("focus", handleSync);
    const handleOfferArrived = () => {
      if (!activeOrderRef.current) {
        setHeaderTab("available");
      }
      loadOffers(true);
    };
    window.addEventListener("qp:rider:offer_arrived", handleOfferArrived);
    window.addEventListener("qp:rider:view_offer", handleOfferArrived);

    let removeCapacitorListener: (() => void) | undefined;
    if (typeof window !== "undefined") {
      import("@capacitor/app")
        .then(({ App }) => {
          const handle = App.addListener("appStateChange", ({ isActive }) => {
            if (isActive) {
              if (!activeOrderRef.current) loadOffers(true);
              void syncWaitingOrders();
            }
          });
          removeCapacitorListener = () => {
            handle.then((h) => h.remove()).catch(() => { });
          };
        })
        .catch(() => { });
    }

    const timer = setInterval(() => {
      if (!activeOrderRef.current) {
        loadOffers(true);
      }
      void syncWaitingOrders();
    }, 4000);

    return () => {
      clearInterval(timer);
      window.removeEventListener("visibilitychange", handleSync);
      window.removeEventListener("focus", handleSync);
      window.removeEventListener("qp:rider:offer_arrived", handleOfferArrived);
      window.removeEventListener("qp:rider:view_offer", handleOfferArrived);
      removeCapacitorListener?.();
    };
  }, []);

  // 15-minute SLA Countdown Timer based on offer dispatch/expiry time (never older customer placedAt)
  useEffect(() => {
    if (offers.length === 0 || activeOrder) return;
    const topOffer = offers[0];
    if (topOffer?.isMissed) {
      setCountdown(0);
      return;
    }
    const nowTs = Date.now();
    let initialRemaining = 900;
    const expMs = topOffer?.expiresAt ? Date.parse(topOffer.expiresAt) : NaN;
    if (Number.isFinite(expMs) && expMs > nowTs) {
      initialRemaining = Math.max(60, Math.min(900, Math.floor((expMs - nowTs) / 1000)));
    } else if (topOffer?.dispatchedAt) {
      const dispMs = Date.parse(topOffer.dispatchedAt);
      if (Number.isFinite(dispMs)) {
        const elapsed = Math.max(0, Math.floor((nowTs - dispMs) / 1000));
        initialRemaining = Math.max(60, 900 - elapsed);
      }
    } else {
      const offerKey = String(topOffer?.orderId || topOffer?.id || "");
      const seenAt = offerSeenAtRef.current[offerKey] || nowTs;
      const elapsed = Math.max(0, Math.floor((nowTs - seenAt) / 1000));
      initialRemaining = Math.max(60, 900 - elapsed);
    }
    setCountdown(initialRemaining);

    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          void loadOffers(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [offers[0]?.id, offers[0]?.isMissed, offers[0]?.expiresAt, offers[0]?.dispatchedAt, Boolean(activeOrder)]);

  // Real-time Socket.IO subscription for order lifecycle updates
  useEffect(() => {
    const unsub = subscribeRiderOrders((eventData: any) => {
      console.log("[RiderOrdersScreen] Realtime order update:", eventData);
      const ev = eventData?.event || eventData?.type;
      const targetOrderId = eventData?.orderId || eventData?.order?._id;

      if (ev === "ride.claimed" || ev === "order.claimed" || ev === "order.stop_ring") {
        stopOrderAlertSound();
        stopBackgroundOrderRing();
        const claimedBy = String(eventData?.claimedBy || eventData?.riderId || "");
        const myRiderId = session?.riderId || (typeof window !== "undefined" ? localStorage.getItem("qp_rider_id") : "");
        if (targetOrderId) {
          if (claimedBy && myRiderId && sameRiderIdentity(claimedBy, myRiderId)) {
            setOffers((prev) => prev.filter((o) => o.orderId !== targetOrderId && o.id !== targetOrderId));
            void syncWaitingOrders();
            void loadOffers(true);
          } else {
            setOffers((prev) =>
              prev.map((o) =>
                o.orderId === targetOrderId || o.id === targetOrderId
                  ? { ...o, isMissed: true, missedReason: t("Sorry, this order was accepted by another captain.") }
                  : o
              )
            );
          }
        }
      } else {
        const stEvtLower = String(eventData?.canonicalStatus || eventData?.status || "").toLowerCase();
        const isPartnerReadyEvent =
          stEvtLower === "ready_for_delivery" ||
          stEvtLower === "ready" ||
          stEvtLower === "ready-for-delivery" ||
          Boolean(eventData?.dispatchOtpPending);
        const isGenuineTerminalCompletion =
          ev === "order.completed" &&
          !isPartnerReadyEvent &&
          (stEvtLower === "delivered" || stEvtLower === "delivery_otp_verified" || Boolean(eventData?.deliveredAt || eventData?.completedAt));
        if (
          ev === "order.cancelled" ||
          ev === "ride.cancelled" ||
          ev === "rider.ride_cancelled" ||
          ev === "order.delivered" ||
          isGenuineTerminalCompletion ||
          stEvtLower === "cancelled"
        ) {
          const cId = String(targetOrderId || eventData?.id || eventData?._id || "");
          const cRideId = String(eventData?.rideId || "");
          const cCode = String(eventData?.code || eventData?.orderCode || "").toUpperCase();
          const matchesIdOrCode = (obj: any) => {
            if (!obj) return false;
            const oId = String(obj.orderId || obj.id || obj._id || "");
            const oRide = String(obj.rideId || "");
            const oCode = String(obj.orderCode || obj.code || "").toUpperCase();
            if (ev === "ride.cancelled" && cRideId && oRide && cRideId !== oRide) {
              return false;
            }
            return Boolean(
              (cId && (oId === cId || oRide === cId)) ||
              (cRideId && (oId === cRideId || oRide === cRideId)) ||
              (cCode && oCode === cCode)
            );
          };
          if (cId || cRideId || cCode) {
            setOffers((prev) => prev.filter((o) => !matchesIdOrCode(o)));
            setWaitingOrders((prev) => {
              const next = prev.filter((w) => !matchesIdOrCode(w));
              try {
                localStorage.setItem(WAITING_ORDERS_STORAGE_KEY, JSON.stringify(next));
              } catch { }
              return next;
            });
            setActiveOrder((prev) => {
              if (matchesIdOrCode(prev)) {
                try {
                  localStorage.removeItem(ACTIVE_ORDER_STORAGE_KEY);
                  localStorage.removeItem("qp_active_delivery_order");
                  window.dispatchEvent(new CustomEvent("qp:active_order_updated", { detail: null }));
                } catch { }
                activeOrderRef.current = null;
                setIsHudMinimized(false);
                try {
                  stopOrderAlertSound();
                  stopBackgroundOrderRing();
                } catch { }
                return null;
              }
              return prev;
            });
          }
        }
      }

      // Handle direct trip assigned event (when explicitly assigned to this captain)
      if (ev === "order.trip_assigned" || ev === "order.rider_assigned") {
        const tId = eventData?.orderId || eventData?.id;
        const myRiderId = session?.riderId || (typeof window !== "undefined" ? localStorage.getItem("qp_rider_id") : "");
        const assignedRider = eventData?.riderId || eventData?.rider?.id || eventData?.assignedRiderId;

        if (tId && (!assignedRider || sameRiderIdentity(assignedRider, myRiderId))) {
          const directOrder = buildActiveOrderFromPayload(eventData, tId, false);
          try {
            localStorage.setItem(ACTIVE_ORDER_STORAGE_KEY, JSON.stringify(directOrder));
            localStorage.setItem("qp_active_delivery_order", JSON.stringify(directOrder));
          } catch { }
          activeOrderRef.current = directOrder;
          setActiveOrder(directOrder);
          setIsHudMinimized(false);
          setOffers((prev) => prev.filter((o) => o.orderId !== tId && o.id !== tId));
          return;
        } else if (tId && assignedRider && !sameRiderIdentity(assignedRider, myRiderId)) {
          // Assigned to another captain, remove from our queue
          setOffers((prev) => prev.filter((o) => o.orderId !== tId && o.id !== tId));
        }
      }

      const stEvt = String(eventData?.status || "").toLowerCase();
      if (
        ev === "order.ready" ||
        ev === "order.ready_for_delivery" ||
        stEvt === "ready_for_delivery" ||
        stEvt === "ready"
      ) {
        const myRiderId = session?.riderId || (typeof window !== "undefined" ? localStorage.getItem("qp_rider_id") : "");
        const targetRider = String(
          eventData?.assignedRiderId || eventData?.autoAssignedRiderId || eventData?.riderId || eventData?.rider?.id || ""
        );
        const rId = String(targetOrderId || eventData?.id || eventData?._id || "");
        if (rId && (!targetRider || !myRiderId || sameRiderIdentity(targetRider, myRiderId))) {
          triggerReadyAlertForOrder(eventData, rId);
          promoteReadyOrderToActive(eventData, rId);
          void syncWaitingOrders();
        }
      } else if (
        ev === "order.dispatch_verified" ||
        ev === "order.out_for_delivery" ||
        stEvt === "out_for_delivery"
      ) {
        try {
          stopOrderAlertSound();
          stopBackgroundOrderRing();
        } catch {}
      } else if (
        ev === "order.handover_confirmed" ||
        ev === "order.processing" ||
        ev === "order.processing_started" ||
        (WAITING_STATUSES.has(stEvt) && Boolean(eventData?.partnerHandoverConfirmed || (stEvt !== "at_partner" && stEvt !== "at_store")))
      ) {
        const hId = String(targetOrderId || eventData?.orderId || eventData?.id || eventData?._id || "");
        const curActive = activeOrderRef.current;
        const curId = String(curActive?.orderId || (curActive as any)?.id || "");
        const curIsPickup =
          Boolean(curActive) &&
          curActive?.rideType !== "delivery" &&
          curActive?.rideType !== "handover_delivery" &&
          (curActive as any)?.currentLeg !== "store_to_customer";
        if (hId) {
          const updatedList = upsertWaitingOrderFromPayload(
            eventData,
            curId === hId ? curActive : undefined,
            curId === hId && curIsPickup
          );
          if (updatedList.length > 0) setWaitingOrders(updatedList);
        }
        if (curId && hId && curId === hId && curIsPickup) {
          try {
            localStorage.removeItem(ACTIVE_ORDER_STORAGE_KEY);
            localStorage.removeItem("qp_active_delivery_order");
          } catch {}
          activeOrderRef.current = null;
          setActiveOrder(null);
          setIsHudMinimized(false);
          setHeaderTab("waiting");
        }
        void syncWaitingOrders();
      }

      loadOffers(true);
    });
    return () => {
      unsub();
    };
  }, [session?.riderId]);

  // Subscribe to live WebSocket offers for 0-latency Live Queue updates
  useEffect(() => {
    const unsubscribe = subscribeRiderOffers((rawOffer: any) => {
      const c_lat = rawOffer.customerCoords?.lat ?? rawOffer.pickupCoords?.lat ?? rawOffer.pickupLocation?.latitude ?? rawOffer.pickupLocation?.lat;
      const c_lng = rawOffer.customerCoords?.lng ?? rawOffer.pickupCoords?.lng ?? rawOffer.pickupLocation?.longitude ?? rawOffer.pickupLocation?.lng;
      const p_lat = rawOffer.partnerCoords?.lat ?? rawOffer.dropCoords?.lat ?? rawOffer.partnerLocation?.latitude ?? rawOffer.partnerLocation?.lat;
      const p_lng = rawOffer.partnerCoords?.lng ?? rawOffer.dropCoords?.lng ?? rawOffer.partnerLocation?.longitude ?? rawOffer.partnerLocation?.lng;

      const custCoords = c_lat != null && c_lng != null ? { lat: Number(c_lat), lng: Number(c_lng) } : undefined;
      const partCoords = p_lat != null && p_lng != null ? { lat: Number(p_lat), lng: Number(p_lng) } : undefined;

      const newOffer: OrderOfferItem = {
        id: rawOffer.id || rawOffer._id || `off-${Date.now()}`,
        orderId: rawOffer.orderId || rawOffer.id,
        orderCode: rawOffer.orderCode || rawOffer.code || (rawOffer.orderId ? String(rawOffer.orderId).slice(-6).toUpperCase() : undefined),
        type: rawOffer.type || "bike",
        rideType: rawOffer.rideType || (rawOffer.type === "delivery" || rawOffer.type === "handover_delivery" ? "delivery" : "pickup"),
        pickupTitle: rawOffer.pickupTitle || (rawOffer.rideType === "delivery" ? (rawOffer.partnerName || "Partner Store") : "Customer Pickup"),
        pickupAddress: rawOffer.pickupAddress || "",
        dropTitle: rawOffer.dropTitle || (rawOffer.rideType === "delivery" ? (rawOffer.customerName || "Customer Delivery") : (rawOffer.partnerName || "Partner Store")),
        dropAddress: rawOffer.dropAddress || "",
        pickupDistanceKm: rawOffer.pickupDistanceKm || 0.5,
        dropDistanceKm: rawOffer.dropDistanceKm || 2.5,
        fare: Number(rawOffer.fare || rawOffer.estimatedEarning || 45.0),
        amount: Number(rawOffer.amount || rawOffer.total_amount || 0),
        paymentMode: rawOffer.paymentMode || rawOffer.payment_method || "cod",
        customerName: rawOffer.customerName || "Customer",
        customerPhone: rawOffer.customerPhone || "",
        partnerName: rawOffer.partnerName || "QuickPress Partner Store",
        partnerPhone: rawOffer.partnerPhone || "",
        partnerAddress: rawOffer.partnerAddress || "",
        pickupOtp: rawOffer.pickupOtp ? String(rawOffer.pickupOtp) : undefined,
        deliveryOtp: rawOffer.deliveryOtp ? String(rawOffer.deliveryOtp) : undefined,
        dispatchOtp: rawOffer.dispatchOtp ? String(rawOffer.dispatchOtp) : undefined,
        customerCoords: custCoords,
        partnerCoords: partCoords,
        pickupCoords: rawOffer.rideType === "delivery" ? partCoords : custCoords,
        dropCoords: rawOffer.rideType === "delivery" ? custCoords : partCoords,
        items: rawOffer.items || [],
        placedAt: rawOffer.placedAt || rawOffer.createdAt,
        dispatchedAt: rawOffer.dispatchedAt || rawOffer.createdAt || new Date().toISOString(),
        expiresAt: rawOffer.expiresAt,
        expiresInSeconds: 900,
        isExpress: Boolean(rawOffer.isExpress || rawOffer.express || (rawOffer.rideDoc && rawOffer.rideDoc.isExpress)),
        expressFee: (rawOffer.isExpress || rawOffer.express || rawOffer.rideDoc?.isExpress) ? Number(rawOffer.expressFee ?? rawOffer.rideDoc?.expressFee ?? 0) : 0,
        riderExpressBonus: (rawOffer.isExpress || rawOffer.express || rawOffer.rideDoc?.isExpress) ? Number(rawOffer.riderExpressBonus ?? rawOffer.rideDoc?.riderExpressBonus ?? 0) : 0,
        expressRiderSharePercent: Number(rawOffer.expressRiderSharePercent || 80),
        wave: typeof rawOffer.wave === "number" ? rawOffer.wave : undefined,
        proximityTier: rawOffer.proximityTier || undefined,
        proximityBadge: rawOffer.proximityBadge || undefined,
        city: rawOffer.city || rawOffer.pickupLocation?.city || undefined,
        isOwnFleetTask: Boolean(rawOffer.isOwnFleetTask || rawOffer.usesOwnRiders),
        employerPartnerName: rawOffer.employerPartnerName || rawOffer.partnerName || undefined,
      };

      // Add offer to Live Queue instantly with deduplication (GlobalOrderDispatchListener handles ringtone)
      const targetId = String(newOffer.orderId || newOffer.id || "");
      let currentActiveId = activeOrder?.orderId || activeOrder?.id;
      if (!currentActiveId && typeof window !== "undefined") {
        try {
          const saved = localStorage.getItem(ACTIVE_ORDER_STORAGE_KEY);
          if (saved) {
            const p = JSON.parse(saved);
            currentActiveId = p?.orderId || p?.id;
          }
        } catch { }
      }
      if (currentActiveId && (targetId === currentActiveId || (activeOrder?.orderCode && newOffer.orderCode === activeOrder.orderCode))) {
        return;
      }
      const st = String(rawOffer.status || rawOffer.orderStatus || "").toLowerCase();
      const isDelivery = newOffer.rideType === "delivery";
      if (!isDelivery && ["picked", "picked_up", "at_partner", "at_store", "store_drop_confirmed", "store_received", "store_processing", "processing", "washing", "ironing", "ready_for_delivery", "completed", "cancelled"].includes(st)) {
        return;
      }

      const k = String(newOffer.orderId || newOffer.id || "");
      if (k) offerSeenAtRef.current[k] = Date.now();
      setOffers((prev) => {
        const exists = prev.some((o) => o.orderId === newOffer.orderId || o.id === newOffer.id);
        if (exists) {
          return prev.map((o) => (o.orderId === newOffer.orderId || o.id === newOffer.id ? newOffer : o));
        }
        return [newOffer, ...prev];
      });
    });

    return () => {
      unsubscribe();
    };
  }, []);

  // Handle Accept: Immediately transitions to Go to Pickup HUD
  const handleAccept = async (offer: OrderOfferItem) => {
    try {
      stopOrderAlertSound();
      stopBackgroundOrderRing();
      unlockAudioContext();
      triggerHaptic();
      playSuccessChime();
      speakText("ऑर्डर स्वीकार कर लिया गया है। पिकअप के लिए प्रस्थान करें।");
      window.dispatchEvent(new CustomEvent("qp:rider:offer_accepted", { detail: offer }));
    } catch { }

    const targetId = offer.orderId || offer.id;
    toast.success(
      t("Order Accepted for {pickup}! Moving to pickup...", {
        pickup: offer.pickupTitle || t("Pickup"),
      })
    );

    // Remove from queue
    setOffers((prev) => prev.filter((o) => o.id !== offer.id));

    const newActiveOrder: ActiveOrderData = {
      orderId: targetId,
      orderCode: offer.orderCode || targetId.slice(-6).toUpperCase(),
      customerName: offer.customerName || "Customer",
      customerPhone: offer.customerPhone || "",
      partnerName: offer.partnerName || "QuickPress Partner Store",
      partnerPhone: offer.partnerPhone || "",
      partnerAddress: offer.partnerAddress || offer.dropAddress,
      pickupAddress: offer.pickupAddress || offer.pickupTitle || "Customer Pickup Location",
      pickupTitle: offer.pickupTitle || "Pickup Location",
      dropAddress: offer.dropAddress || offer.dropTitle || "QuickPress Partner Hub",
      dropTitle: offer.dropTitle || "Partner Hub",
      distanceMeters: Math.round((offer.pickupDistanceKm || 1.2) * 1000),
      pickupDistanceKm: offer.pickupDistanceKm || 1.2,
      dropDistanceKm: offer.dropDistanceKm || 2.5,
      fare: offer.roundTripTotalFare || offer.fare || 40.0,
      singleRiderMode: offer.singleRiderMode ?? true,
      roundTripTotalFare: offer.roundTripTotalFare || offer.fare || 40.0,
      payoutStatus: offer.payoutStatus || "PENDING_DELIVERY",
      amount: offer.amount || offer.fare || 40.0,
      paymentMode: offer.paymentMode || "cod",
      items: offer.items || [],
      placedAt: offer.placedAt || new Date().toISOString(),
      startOtp: offer.pickupOtp || "",
      deliveryOtp: offer.deliveryOtp || "",
      dispatchOtp: offer.dispatchOtp || "",
      customerCoords: offer.customerCoords,
      partnerCoords: offer.partnerCoords,
      pickupCoords: offer.pickupCoords,
      dropCoords: offer.dropCoords,
      rideType: offer.rideType || (offer.type === "delivery" || offer.type === "handover_delivery" ? "delivery" : "pickup"),
      isOwnFleetTask: Boolean(offer.isOwnFleetTask || isOwnFleetStaff),
      employerPartnerName: offer.employerPartnerName || session?.employerPartnerName,
    };

    // Call Real Backend API to claim trip (skip for simulated test orders)
    if (targetId.startsWith("TEST-")) {
      try {
        localStorage.setItem(ACTIVE_ORDER_STORAGE_KEY, JSON.stringify(newActiveOrder));
      } catch { }
      setActiveOrder(newActiveOrder);
      setIsHudMinimized(false);
      return;
    }

    try {
      const res = await acceptRiderOrder(targetId);
      if (res.ok && res.order) {
        const ord = res.order as any;
        const pickupOtp =
          (typeof ord.otp?.pickup === "object" ? ord.otp?.pickup?.code : ord.otp?.pickup) ||
          ord.pickupOtp ||
          newActiveOrder.startOtp;
        const deliveryOtp =
          (typeof ord.otp?.delivery === "object" ? ord.otp?.delivery?.code : ord.otp?.delivery) ||
          ord.deliveryOtp ||
          newActiveOrder.deliveryOtp;
        const dispatchOtp =
          (typeof ord.otp?.dispatch === "object" ? ord.otp?.dispatch?.code : ord.otp?.dispatch) ||
          ord.dispatchOtp ||
          newActiveOrder.dispatchOtp;

        const c_loc = ord.pickupLocation || ord.customerLocation || ord.deliveryLocation;
        const p_loc = ord.partnerLocation || ord.storeLocation;
        const c_lat = ord.customerCoords?.lat ?? c_loc?.latitude ?? c_loc?.lat;
        const c_lng = ord.customerCoords?.lng ?? c_loc?.longitude ?? c_loc?.lng;
        const p_lat = ord.partnerCoords?.lat ?? p_loc?.latitude ?? p_loc?.lat;
        const p_lng = ord.partnerCoords?.lng ?? p_loc?.longitude ?? p_loc?.lng;

        const custCoords = c_lat != null && c_lng != null ? { lat: Number(c_lat), lng: Number(c_lng) } : newActiveOrder.customerCoords;
        const partCoords = p_lat != null && p_lng != null ? { lat: Number(p_lat), lng: Number(p_lng) } : newActiveOrder.partnerCoords;

        const updatedActiveOrder: ActiveOrderData = {
          ...newActiveOrder,
          orderCode: ord.code || ord.orderCode || targetId.slice(-6).toUpperCase(),
          startOtp: pickupOtp ? String(pickupOtp) : newActiveOrder.startOtp,
          deliveryOtp: deliveryOtp ? String(deliveryOtp) : newActiveOrder.deliveryOtp,
          dispatchOtp: dispatchOtp ? String(dispatchOtp) : newActiveOrder.dispatchOtp,
          customerCoords: custCoords,
          partnerCoords: partCoords,
          pickupCoords: ord.rideType === "delivery" ? partCoords : custCoords,
          dropCoords: ord.rideType === "delivery" ? custCoords : partCoords,
          customerName: ord.customerName || newActiveOrder.customerName,
          customerPhone: ord.customerPhone || newActiveOrder.customerPhone,
          partnerName: ord.partnerName || newActiveOrder.partnerName,
          partnerPhone: ord.partnerPhone || newActiveOrder.partnerPhone,
          partnerAddress: ord.partnerAddress || newActiveOrder.partnerAddress,
          pickupAddress: ord.pickupAddress || newActiveOrder.pickupAddress,
          dropAddress: ord.deliveryAddress || ord.dropAddress || newActiveOrder.dropAddress,
          paymentMode: ord.paymentMode || ord.payment?.mode || newActiveOrder.paymentMode,
          amount: Number(
            ord.totalAmount ??
            ord.payableAmount ??
            ord.grandTotal ??
            ord.codAmount ??
            ord.amount ??
            newActiveOrder.amount
          ),
          totalAmount: Number(
            ord.totalAmount ??
            ord.payableAmount ??
            ord.grandTotal ??
            ord.codAmount ??
            ord.amount ??
            newActiveOrder.totalAmount ??
            newActiveOrder.amount
          ),
          payableAmount: Number(
            ord.payableAmount ??
            ord.totalAmount ??
            ord.grandTotal ??
            ord.codAmount ??
            ord.amount ??
            newActiveOrder.payableAmount ??
            newActiveOrder.amount
          ),
          bagTag: ord.bagTag || ord.bag_tag || newActiveOrder.bagTag || "",
          fare: Number(ord.estimatedEarning ?? ord.fare ?? newActiveOrder.fare),
          isOwnFleetTask: Boolean(ord.isOwnFleetTask || ord.usesOwnRiders || newActiveOrder.isOwnFleetTask),
          employerPartnerName: ord.employerPartnerName || ord.partnerName || newActiveOrder.employerPartnerName,
        };
        setActiveOrder(updatedActiveOrder);
        setIsHudMinimized(false);
        try {
          localStorage.setItem(ACTIVE_ORDER_STORAGE_KEY, JSON.stringify(updatedActiveOrder));
        } catch { }
      } else {
        toast.error(t("Trip could not be claimed or is no longer available."));
        try {
          localStorage.removeItem(ACTIVE_ORDER_STORAGE_KEY);
        } catch { }
        setActiveOrder(null);
        loadOffers(false);
      }
    } catch (err: any) {
      console.warn("[RiderOrdersScreen] Failed to claim order:", err);
      try {
        localStorage.removeItem(ACTIVE_ORDER_STORAGE_KEY);
      } catch { }
      setActiveOrder(null);

      const isConflict =
        err?.status === 409 ||
        err?.status === 403 ||
        err?.kind === "conflict" ||
        /already accepted|already assigned|another|claimed|not available/i.test(err?.message || "");

      if (isConflict) {
        toast.error(t("Yeh trip kisi aur Captain ne accept kar li!"), { duration: 4000 });
      } else {
        toast.error(t("Trip could not be claimed or is no longer available."));
      }
      loadOffers(false);
    }
  };

  // Handle Reject
  const handleReject = async (offer: OrderOfferItem) => {
    stopOrderAlertSound();
    stopBackgroundOrderRing();
    triggerHaptic(60);
    const targetId = offer.orderId || offer.id;
    try {
      window.dispatchEvent(new CustomEvent("qp:rider:offer_declined", { detail: offer }));
    } catch { }
    setOffers((prev) => prev.filter((o) => o.id !== offer.id));
    if (!targetId.startsWith("TEST-")) {
      await rejectRiderOrder(targetId).catch(() => { });
    }
  };

  // Handle Dismiss Missed Order
  const handleDismissMissed = (offer: OrderOfferItem) => {
    triggerHaptic(20);
    setOffers((prev) => prev.filter((o) => o.id !== offer.id));
  };

  // Open Google Maps Road Turn-by-Turn Navigation for Offer
  const handleOpenGoogleMaps = (offer: OrderOfferItem) => {
    triggerHaptic(40);
    const target = offer.pickupCoords || offer.customerCoords || offer.partnerCoords;
    if (target && target.lat && target.lng) {
      window.open(
        `https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}&travelmode=two_wheeler`,
        "_blank"
      );
    } else {
      const dest = encodeURIComponent(offer.pickupAddress || offer.pickupTitle || "Kasganj");
      window.open(
        `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=two_wheeler`,
        "_blank"
      );
    }
  };

  const handleTripEnd = useCallback(() => {
    try {
      localStorage.removeItem(ACTIVE_ORDER_STORAGE_KEY);
      localStorage.removeItem("qp_active_delivery_order");
      window.dispatchEvent(new CustomEvent("qp:active_order_updated", { detail: null }));
    } catch { }
    setActiveOrder(null);
    setIsHudMinimized(false);
  }, []);

  const handleOpenDrawer = useCallback(() => setIsDrawerOpen(true), []);
  const handleBackToTrips = useCallback(() => {
    try {
      const savedRaw = localStorage.getItem(ACTIVE_ORDER_STORAGE_KEY);
      if (savedRaw) {
        const parsed = JSON.parse(savedRaw);
        const curId = activeOrderRef.current?.orderId || (activeOrderRef.current as any)?.id;
        const savedId = parsed?.orderId || parsed?.id;
        if (savedId && (!curId || savedId === curId)) {
          activeOrderRef.current = parsed;
          setActiveOrder(parsed);
        }
      }
    } catch { }
    setIsHudMinimized(true);
  }, []);

  const handleResumeActiveOrder = useCallback(() => {
    try {
      const savedRaw = localStorage.getItem(ACTIVE_ORDER_STORAGE_KEY);
      if (savedRaw) {
        const parsed = JSON.parse(savedRaw);
        const curId = activeOrderRef.current?.orderId || (activeOrderRef.current as any)?.id;
        const savedId = parsed?.orderId || parsed?.id;
        if (savedId && (!curId || savedId === curId)) {
          const merged = { ...(activeOrderRef.current || {}), ...parsed };
          activeOrderRef.current = merged;
          setActiveOrder(merged);
        }
      }
    } catch { }
    setIsHudMinimized(false);
  }, []);

  // If an active order is in progress and HUD is not minimized, render the GoToPickupHUD screen
  if (activeOrder && !isHudMinimized) {
    return (
      <ScreenErrorBoundary
        fallbackTitle={t("Active Trip Temporarily Unavailable")}
        onReset={handleTripEnd}
      >
        <CaptainSidebarDrawer
          isOpen={isDrawerOpen}
          onClose={() => setIsDrawerOpen(false)}
          captainName={session?.fullName || "Captain"}
          captainId={session?.riderId || ""}
          rating={4.94}
        />
        <GoToPickupHUD
          order={activeOrder}
          onOpenDrawer={handleOpenDrawer}
          onTripCompleted={handleTripEnd}
          onCancelTrip={handleTripEnd}
          onBackToTrips={handleBackToTrips}
        />
      </ScreenErrorBoundary>
    );
  }

  const totalOrders = offers.length;

  return (
    <div className="relative flex flex-col w-full h-[100dvh] max-w-md mx-auto bg-[#F8F9FA] shadow-2xl overflow-y-auto text-zinc-900 select-none pb-24">
      {/* 1. Clean White Rapido Header + 3-Tab Header Slider (Available / Waiting / Active) */}
      <div
        className="sticky top-0 z-30 bg-white border-b border-zinc-100"
        style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 14px), 52px)" }}
      >
        <div className="flex items-center justify-between px-4 pb-2.5">
          <div className="flex items-center gap-2">
            <h1 className="text-base font-bold text-slate-950 tracking-tight">
              {t("nav.orders", "Trips")}
            </h1>
            {totalOrders > 0 && headerTab === "available" && (
              <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold tabular-nums">
                {totalOrders} {t("Available")}
              </span>
            )}
          </div>
        </div>

        {/* Clean 3-Tab Segmented Slider (Zero Black Fill): Available | Waiting | Active */}
        <div className="px-4 pb-3">
          <div className="grid grid-cols-3 bg-slate-100 p-1 rounded-full text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                setHeaderTab("available");
              }}
              className={`py-2 rounded-full transition cursor-pointer flex items-center justify-center gap-1.5 ${headerTab === "available"
                  ? "bg-white text-emerald-700 font-bold shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
                }`}
            >
              <span>{t("Available")}</span>
              {totalOrders > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold tabular-nums">
                  {totalOrders}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                setHeaderTab("waiting");
                void syncWaitingOrders();
              }}
              className={`py-2 rounded-full transition cursor-pointer flex items-center justify-center gap-1.5 ${headerTab === "waiting"
                  ? "bg-white text-emerald-700 font-bold shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
                }`}
            >
              <span>{t("Waiting")}</span>
              {waitingOrders.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-amber-50 text-amber-700 text-[10px] font-bold tabular-nums">
                  {waitingOrders.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                setHeaderTab("active");
                void syncWaitingOrders();
              }}
              className={`py-2 rounded-full transition cursor-pointer flex items-center justify-center gap-1.5 ${headerTab === "active"
                  ? "bg-white text-emerald-700 font-bold shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
                }`}
            >
              <span>{t("Active")}</span>
              {activeOrder && (
                <span className="size-2 rounded-full bg-emerald-600" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* 2. Top Action Pills (Go To + Route Batch & Bags + Active Trip) */}
      <div className="px-4 py-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar bg-white/85 border-b border-zinc-100 shrink-0">
        <button
          type="button"
          onClick={() => {
            triggerHaptic(20);
            setIsGoToModalOpen(true);
          }}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-bold active:scale-95 transition-all cursor-pointer shrink-0 ${isGoToActive
              ? "bg-blue-700 border-blue-700 text-white"
              : "bg-white hover:bg-zinc-50 border-zinc-200/90 text-zinc-800"
            }`}
        >
          <MapPin className={`size-3.5 ${isGoToActive ? "fill-white text-white" : "fill-zinc-900 text-zinc-900"}`} />
          <span>{isGoToActive ? t("Go To Active") : t("Go To")}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(20);
            setIsBatchModalOpen(true);
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white hover:bg-zinc-50 border border-zinc-200/90 text-xs font-bold text-zinc-800 active:scale-95 transition-all cursor-pointer shrink-0"
        >
          <Bike className="size-3.5 text-zinc-900" />
          <span>{t("Route Batch & Bags")}</span>
        </button>

        {activeOrder && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic(20);
              handleResumeActiveOrder();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold active:scale-95 transition-all cursor-pointer shrink-0"
          >
            <span className="size-2 rounded-full bg-white" />
            <span>
              {t("Active Trip #{code}", {
                code: activeOrder.orderCode || activeOrder.orderId?.slice(-6)?.toUpperCase() || "",
              })}
            </span>
          </button>
        )}
      </div>

      {/* 3. Active Trip In-Progress Card (Shown when HUD is minimized · Zero Black Fill) */}
      {activeOrder && (
        <div className="px-4 pt-2.5">
          <div
            onClick={handleResumeActiveOrder}
            className="p-3.5 rounded-2xl bg-emerald-50/70 text-slate-900 border border-emerald-200 flex items-center justify-between cursor-pointer active:scale-[0.98] transition-all"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="size-9 rounded-full bg-white border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                <Bike className="size-4.5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-950 truncate">
                  {t("Active Trip #{code}", { code: activeOrder.orderCode || "" })}
                </p>
                <p className="text-xs text-slate-600 truncate">{activeOrder.dropTitle || activeOrder.dropAddress}</p>
              </div>
            </div>
            <ChevronRight className="size-4 text-emerald-700 shrink-0" />
          </div>
        </div>
      )}

      {/* 4. Orders List: Available | Waiting | Active */}
      {headerTab === "waiting" ? (
        <div className="flex-1 px-3.5 py-3 space-y-3">
          {waitingOrders.length > 0 ? (
            waitingOrders.map((w) => {
              const targetMs = w.estimatedReadyAt
                ? new Date(w.estimatedReadyAt).getTime()
                : new Date(w.processingStartedAt || nowMs).getTime() +
                (w.processingEstimateMinutes || 120) * 60 * 1000;
              const remainingSecs = Math.max(0, Math.floor((targetMs - nowMs) / 1000));

              return (
                <div
                  key={w.orderId}
                  onClick={() => {
                    triggerHaptic(15);
                    setSelectedWaitingOrder(w);
                  }}
                  className="rounded-[24px] bg-white p-4 text-zinc-900 shadow-xs border border-zinc-200/90 space-y-3.5 cursor-pointer active:scale-[0.99] transition-transform"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-extrabold text-zinc-950 tabular-nums">
                          #{w.orderCode}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-extrabold uppercase tracking-wider">
                          {t(getUnifiedStatusLabel(w.status, w.rawOrder?.canonicalStatus, w.rawOrder?.statusLabel))}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-500 mt-0.5 truncate">
                        {w.partnerName}
                        {w.garmentsCount ? ` · ${w.garmentsCount} ${t("garments")}` : ""}
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-extrabold tabular-nums">
                      ₹{Math.round(w.pickupPayout || 35)} {t("Credited")}
                    </span>
                  </div>

                  {/* Live Store Processing Countdown Timer OR Ready for Dispatch Banner */}
                  {ACTIVE_DELIVERY_STATUSES.has(String(w.status || "").toLowerCase()) ? (
                    <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5 flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-bold text-emerald-900 uppercase tracking-wider">
                          {t("Packed & Ready at Store")}
                        </p>
                        <p className="text-xs text-emerald-800 mt-0.5">
                          {t("Tap Open Delivery & enter Partner Store Dispatch Code")}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (activeOrder && activeOrder.orderId !== w.orderId) {
                            toast.info(
                              t("Finish active trip #{code} first, or clear it to switch.", {
                                code: activeOrder.orderCode || "",
                              })
                            );
                            return;
                          }
                          const deliveryOrder = buildActiveOrderFromPayload(w.rawOrder || w, w.orderId, true);
                          try {
                            localStorage.setItem(ACTIVE_ORDER_STORAGE_KEY, JSON.stringify(deliveryOrder));
                            localStorage.setItem("qp_active_delivery_order", JSON.stringify(deliveryOrder));
                          } catch { }
                          activeOrderRef.current = deliveryOrder;
                          setActiveOrder(deliveryOrder);
                          setIsHudMinimized(false);
                        }}
                        className="px-3.5 py-2 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shrink-0 cursor-pointer"
                      >
                        {t("Open Delivery")}
                      </button>
                    </div>
                  ) : (
                    <div className="bg-[#E8F0FE]/70 border border-[#D2E3FC] rounded-2xl p-3.5 flex items-center justify-between">
                      <div>
                        <p className="text-[11px] font-bold text-blue-900 uppercase tracking-wider">
                          {t("Store Processing Timer")}
                        </p>
                        <p className="text-xs text-blue-800/80 mt-0.5">
                          {t("Tap for order details, call & support")}
                        </p>
                      </div>
                      <span className="font-mono text-2xl font-extrabold text-zinc-950 tabular-nums">
                        {formatTimerClock(remainingSecs)}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between text-xs text-zinc-500 pt-1 border-t border-zinc-100">
                    <span className="truncate pr-2">
                      {w.customerName ? `${w.customerName}` : t("Customer Drop")}
                      {w.dropAddress ? ` · ${w.dropAddress}` : ""}
                    </span>
                    <span className="inline-flex items-center gap-0.5 font-extrabold text-[#048A4C] shrink-0">
                      <span>{t("Open Details")}</span>
                      <ChevronRight className="size-3.5" />
                    </span>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="flex flex-col items-center justify-center p-6 text-center min-h-[45vh]">
              <Clock className="size-8 text-zinc-400 mb-3 stroke-[1.8]" />
              <p className="text-sm font-bold text-zinc-800">{t("No Orders Waiting at Store")}</p>
              <p className="text-xs text-zinc-500 mt-1 max-w-xs">
                {t("After handing over laundry at a Partner Store, your live processing timer appears here until the bell rings.")}
              </p>
            </div>
          )}
        </div>
      ) : headerTab === "active" ? (
        <div className="flex-1 px-3.5 py-3 space-y-3">
          {activeOrder ? (
            <div
              onClick={() => setIsHudMinimized(false)}
              className="rounded-[24px] bg-white p-4 text-zinc-900 shadow-xs border border-zinc-200/90 space-y-3 cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                  #{activeOrder.orderCode || activeOrder.orderId?.slice(-6)?.toUpperCase() || ""} ·{" "}
                  {t(getUnifiedStatusLabel(activeOrder.status, activeOrder.canonicalStatus, activeOrder.statusLabel))}
                </span>
                <span className="text-sm font-extrabold text-zinc-950 tabular-nums">
                  ₹{Math.round(Number(activeOrder.fare || 45))}
                </span>
              </div>
              <p className="text-xs font-bold text-zinc-800 truncate">
                {activeOrder.dropTitle || activeOrder.dropAddress}
              </p>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleResumeActiveOrder();
                }}
                className="w-full h-11 rounded-2xl bg-[#FFC107] hover:bg-[#FBBF24] text-zinc-950 font-extrabold text-sm cursor-pointer"
              >
                {t("Open Live Navigation HUD")}
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center p-6 text-center min-h-[45vh]">
              <Bike className="size-8 text-zinc-400 mb-3 stroke-[1.8]" />
              <p className="text-sm font-bold text-zinc-800">{t("No Active Delivery Right Now")}</p>
            </div>
          )}
        </div>
      ) : totalOrders > 0 ? (
        <div className="flex-1 px-3.5 py-3 space-y-3">
          {offers.map((offer) => {
            const expressBonus = offer.isExpress ? Math.max(0, Number(offer.riderExpressBonus || 0)) : 0;
            const totalFare = Math.round(Number(offer.fare || 45));
            const isCod = String(offer.paymentMode || "").toLowerCase() === "cod";

            return (
              <div key={offer.orderId || offer.id}>
                {/* Smooth White Rapido Offer Card */}
                <div className="rounded-[24px] bg-white p-4 text-zinc-900 shadow-xs border border-zinc-200/90 space-y-3.5">
                  {/* Missed Warning Banner */}
                  {offer.isMissed && (
                    <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-red-50 border border-red-200/80 text-left">
                      <AlertCircle className="size-4 text-red-600 shrink-0 mt-0.5" />
                      <div>
                        <h4 className="text-xs font-extrabold text-red-950">{t("You missed the order")}</h4>
                        <p className="text-[11px] text-red-700 mt-0.5 leading-snug">
                          {offer.missedReason || t("Sorry, this order was accepted by another captain.")}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Fare & Timer Header (for active offers) */}
                  {!offer.isMissed && (
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          {isOwnFleetStaff || offer.isOwnFleetTask ? (
                            <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full">
                              <span>{t("Store Delivery")}</span>
                              {offer.employerPartnerName || offer.partnerName ? (
                                <span className="text-emerald-700 font-semibold">
                                  · {offer.employerPartnerName || offer.partnerName}
                                </span>
                              ) : null}
                            </span>
                          ) : (
                            <span className="text-[24px] font-extrabold text-zinc-950 leading-none tabular-nums">
                              ₹{totalFare}
                            </span>
                          )}
                          {expressBonus > 0 && !(isOwnFleetStaff || offer.isOwnFleetTask) && (
                            <span className="text-[11px] font-extrabold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200 tabular-nums">
                              +₹{expressBonus} {t("Express")}
                            </span>
                          )}
                          {isCod && Number(offer.amount || 0) > 0 && (
                            <span className="text-[11px] font-bold text-zinc-700 bg-zinc-100 px-2 py-0.5 rounded-full tabular-nums">
                              {t("Cash ₹{amount}", { amount: Math.round(Number(offer.amount)) })}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-semibold text-zinc-500 mt-1 tabular-nums">
                          {offer.orderCode ? `#${offer.orderCode}` : t("Order")} ·{" "}
                          {isCod ? t("Cash on Delivery") : t("Paid Online")}
                          {offer.proximityBadge ? ` · ${offer.proximityBadge}` : ""}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {countdown > 0 && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200/80 px-2.5 py-1 rounded-full tabular-nums font-mono">
                            <Clock className="size-3 text-amber-600" />
                            <span>{countdown > 60 ? `${Math.floor(countdown / 60)}m ${countdown % 60}s` : `${countdown}s`}</span>
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => handleOpenGoogleMaps(offer)}
                          className="size-8 rounded-full bg-[#E8F0FE] text-blue-700 hover:bg-blue-100 flex items-center justify-center active:scale-95 transition cursor-pointer"
                          title={t("Navigate")}
                          aria-label={t("Navigate")}
                        >
                          <Navigation className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Smooth Inner Route Container (Pickup -> Drop) */}
                  <div className="bg-[#F8F9FA] rounded-2xl p-3 border border-zinc-100 space-y-2.5">
                    {/* Pickup Point */}
                    <div className="flex items-start gap-2.5">
                      <div className="flex flex-col items-center pt-1">
                        <span className="size-2.5 rounded-full bg-emerald-500 ring-4 ring-emerald-500/15 shrink-0" />
                        <span className="w-[1.5px] h-7 bg-zinc-200 my-0.5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-zinc-900 truncate">
                            {offer.pickupTitle || t("Pickup")}
                          </span>
                          <span className="text-[11px] font-bold text-zinc-500 tabular-nums shrink-0">
                            {offer.pickupDistanceKm || 1.2} km
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                          {offer.pickupAddress || t("Customer Pickup Location")}
                        </p>
                      </div>
                    </div>

                    {/* Drop Point */}
                    <div className="flex items-start gap-2.5">
                      <div className="flex flex-col items-center pt-1">
                        <span className="size-2.5 rounded-full border-2 border-slate-700 bg-white shrink-0" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-zinc-900 truncate">
                            {offer.dropTitle || t("QuickPress Partner Hub")}
                          </span>
                          <span className="text-[11px] font-bold text-zinc-500 tabular-nums shrink-0">
                            {offer.dropDistanceKm || 2.1} km
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                          {offer.dropAddress || t("Partner Hub")}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Action Buttons: Circular (-) + Rapido Yellow Accept */}
                  <div className="flex items-center gap-2.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => (offer.isMissed ? handleDismissMissed(offer) : handleReject(offer))}
                      className="size-11 rounded-full border border-zinc-200/80 bg-zinc-100 hover:bg-zinc-200 text-zinc-700 active:scale-90 transition-all flex items-center justify-center shrink-0 cursor-pointer"
                      title={offer.isMissed ? t("Dismiss") : t("Decline trip")}
                      aria-label={t("Decline or Dismiss")}
                    >
                      <Minus className="size-4.5 stroke-[2.5]" />
                    </button>

                    <button
                      type="button"
                      disabled={offer.isMissed}
                      onClick={() => handleAccept(offer)}
                      className={`flex-1 h-11 rounded-full font-extrabold text-sm transition-all flex items-center justify-center shadow-xs ${offer.isMissed
                          ? "bg-zinc-100 text-zinc-400 cursor-not-allowed"
                          : "bg-[#FFC107] hover:bg-[#FBBF24] active:scale-[0.98] text-zinc-950 cursor-pointer"
                        }`}
                    >
                      <span>{t("orders.accept", "Accept")}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Empty State: Clean Searching Beacon */
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center my-auto min-h-[50vh]">
          <div className="relative flex items-center justify-center size-14 mb-3">
            <span className="absolute size-12 rounded-full bg-emerald-500/20 radar-ring" />
            <span className="relative size-3.5 rounded-full bg-emerald-600" />
          </div>
          <p className="text-sm font-bold text-zinc-800 tracking-tight">
            {t("Searching for orders...")}
          </p>
          <p className="text-xs text-zinc-500 mt-1">
            {isOnline ? t("Keep Duty ON to receive instant pickups") : t("Go ON DUTY to start receiving trips")}
          </p>
        </div>
      )}

      {/* 5. 2-Tab Captain Bottom Navigation */}
      <RiderBottomNav active="orders" ordersBadgeCount={totalOrders} />

      {/* 4. Full Trip Details & Fare Slip Modal */}
      {selectedOfferForDetail && (
        <RiderTripDetailModal
          isOpen={Boolean(selectedOfferForDetail)}
          onClose={() => setSelectedOfferForDetail(null)}
          trip={{
            orderId: selectedOfferForDetail.orderId || selectedOfferForDetail.id,
            orderCode: selectedOfferForDetail.orderCode,
            customerName: selectedOfferForDetail.customerName,
            customerPhone: selectedOfferForDetail.customerPhone,
            pickupAddress: selectedOfferForDetail.pickupAddress,
            pickupTitle: selectedOfferForDetail.pickupTitle,
            dropAddress: selectedOfferForDetail.dropAddress,
            dropTitle: selectedOfferForDetail.dropTitle,
            partnerName: selectedOfferForDetail.partnerName,
            partnerAddress: selectedOfferForDetail.partnerAddress,
            fare: selectedOfferForDetail.fare || 45,
            baseFare: 35,
            distanceKm: (selectedOfferForDetail.pickupDistanceKm || 0.8) + (selectedOfferForDetail.dropDistanceKm || 2.2),
            paymentMode: selectedOfferForDetail.paymentMode,
            amount: selectedOfferForDetail.amount,
            pickupOtp: selectedOfferForDetail.pickupOtp,
            dispatchOtp: selectedOfferForDetail.dispatchOtp,
            deliveryOtp: selectedOfferForDetail.deliveryOtp,
            status: t("Offer Queue"),
          }}
        />
      )}

      {/* Option 5: Sequenced Route Batch & On-Bike Manifest Modal */}
      <SmartRouteBatchModal
        isOpen={isBatchModalOpen}
        onClose={() => setIsBatchModalOpen(false)}
      />

      {/* Route Booking ("Go To" Preferred Destination) Modal */}
      <CaptainRouteBookingModal
        isOpen={isGoToModalOpen}
        onClose={() => setIsGoToModalOpen(false)}
        onStateChange={(st) => setIsGoToActive(Boolean(st?.isActive))}
      />

      {/* Full Waiting Order Detail Modal (Order Details, Partner Call/Message, Rating, Support, Live Timer) */}
      <RiderWaitingOrderDetailModal
        isOpen={Boolean(selectedWaitingOrder)}
        order={
          selectedWaitingOrder
            ? (waitingOrders.find((w) => w.orderId === selectedWaitingOrder.orderId) ||
                selectedWaitingOrder)
            : null
        }
        onClose={() => setSelectedWaitingOrder(null)}
        onRefreshStatus={syncWaitingOrders}
        onOpenDeliveryHud={(w) => {
          setSelectedWaitingOrder(null);
          if (activeOrder && activeOrder.orderId !== w.orderId) {
            toast.info(
              t("Finish active trip #{code} first, or clear it to switch.", {
                code: activeOrder.orderCode || "",
              })
            );
            return;
          }
          const deliveryOrder = buildActiveOrderFromPayload(w.rawOrder || w, w.orderId, true);
          try {
            localStorage.setItem(ACTIVE_ORDER_STORAGE_KEY, JSON.stringify(deliveryOrder));
            localStorage.setItem("qp_active_delivery_order", JSON.stringify(deliveryOrder));
          } catch { }
          activeOrderRef.current = deliveryOrder;
          setActiveOrder(deliveryOrder);
          setIsHudMinimized(false);
        }}
        onTripReassigned={(reassignedId) => {
          setWaitingOrders((prev) => prev.filter((item) => item.orderId !== reassignedId));
          void syncWaitingOrders();
        }}
      />
    </div>
  );
}

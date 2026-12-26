import { useNavigate, useParams } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowLeft,
  Bike,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  HelpCircle,
  MapPin,
  MoreVertical,
  Package,
  PackageCheck,
  Phone,
  Printer,
  ShieldCheck,
  Sparkles,
  Star,
  WashingMachine,
  X,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Toaster } from "@/shared/ui/sonner";
import { GoogleMapView } from "@/shared/ui/google-map";
import {
  assignOwnFleetRider,
  fetchPartnerOrder,
} from "@/api/partner/partner-orders-api";
import {
  fetchPartnerOwnRiders,
  type PartnerOwnRider,
} from "@/api/partner/partner-operations-api";
import { subscribePartnerOrders } from "@/lib/partner-socket";
import type { GarmentDefect } from "@/shared/types/partner";

import { PartnerLayout } from "../components/layout/PartnerLayout";
import {
  computeRemainingProcessingSeconds,
  hasRiderHandedOverToStore,
  isOrderHandoverConfirmed,
} from "../components/orders/order-actions";
import { SwipeSlider } from "../components/ui/SwipeSlider";
import { OrderActionBar } from "../components/orders/OrderActionBar";
import { OwnFleetOrderModal, type OwnFleetModalMode } from "../components/orders/OwnFleetOrderModal";
import { InvoiceSheet } from "../components/orders/OrderSheets";
import { OrderDetailSkeleton } from "../components/orders/OrderSkeletons";
import { OrderSlaCountdown } from "../components/orders/OrderSlaCountdown";
import { OrderTimeline } from "../components/orders/OrderTimeline";
import { PartnerReviewModal } from "../components/orders/PartnerReviewModal";
import { PrewashDefectModal } from "../components/orders/PrewashDefectModal";
import {
  getPartnerOrderStatusLabel,
  STAGE_LABEL,
  formatOrderPlacedTime,
  type ManagedOrder,
} from "../data/partner-orders-mock";
import { usePartnerOrders } from "../context/PartnerOrdersContext";
import { useOrderActionHandler } from "../hooks/use-order-action-handler";
import { partnerRoutes } from "../navigation/partner-routes";
import { printThermalOrderTag } from "../lib/thermal-printer";
import { inr } from "../lib/currency";
import { useLanguage } from "../lib/i18n";

function getDisplayCustomerName(name?: string): string {
  if (!name) return "QuickPress Customer";
  const trimmed = name.trim();
  const digitsOnly = trimmed.replace(/\D/g, "");
  const isPhone = /^[+\d\s\-()]+$/.test(trimmed) && digitsOnly.length >= 10;
  if (isPhone || (trimmed.toLowerCase().includes("customer") && digitsOnly.length >= 10)) {
    return "QuickPress Customer";
  }
  return trimmed;
}

function maskPhone(phone?: string | null): string {
  if (!phone) return "+91 ••••• •••••";
  const digits = phone.replace(/\D/g, "");
  if (digits.length >= 10) {
    return `+91 ${digits.slice(-10, -8)}••• ••${digits.slice(-2)}`;
  }
  return "+91 ••••• •••••";
}

function normalizeRemoteOrder(remote: any): ManagedOrder {
  const timeline = Array.isArray(remote?.timeline) ? remote.timeline : [];
  const items = Array.isArray(remote?.items) ? remote.items : [];
  const cancelledEntry = timeline.find((entry: any) => /reject|cancel/i.test(entry?.label || ""));
  const rawStatus = String(remote?.status || remote?.canonicalStatus || "").toLowerCase();

  const isAlreadyAccepted = Boolean(
    remote?.partnerAccepted ||
    remote?.partnerAcceptedAt ||
    remote?.partner_accepted_at ||
    remote?.assignedRider ||
    remote?.riderName
  );

  const normalizedStage =
    rawStatus === "cancelled" ||
      rawStatus === "rejected" ||
      rawStatus === "store_rejected" ||
      rawStatus === "cancelled_by_customer" ||
      rawStatus === "cancelled_by_partner" ||
      rawStatus === "cancelled_by_admin" ||
      rawStatus === "auto_cancelled" ||
      rawStatus === "payment_failed" ||
      Boolean(remote?.autoCancelled || remote?.cancelledBy || remote?.cancelledReason || remote?.cancellationReason)
      ? "cancelled"
      : rawStatus === "refund_pending" || rawStatus === "refunded"
        ? "refunded"
        : rawStatus === "delivered" || rawStatus === "completed"
          ? "completed"
          : rawStatus === "out_for_delivery" ||
            rawStatus === "delivery_otp_pending" ||
            rawStatus === "dispatch_otp_verified"
            ? "out_for_delivery"
            : rawStatus === "ready_for_delivery" ||
              rawStatus === "ready" ||
              rawStatus === "packed" ||
              rawStatus === "processing_completed"
              ? "ready"
              : rawStatus === "processing_started" ||
                rawStatus === "processing" ||
                rawStatus === "washing" ||
                rawStatus === "sorting" ||
                rawStatus === "dry_cleaning" ||
                rawStatus === "ironing" ||
                rawStatus === "drying"
                ? "processing"
                : rawStatus === "at_store" ||
                  rawStatus === "at_partner" ||
                  rawStatus === "at-store" ||
                  rawStatus === "at-partner" ||
                  rawStatus === "store_received" ||
                  rawStatus === "store_drop_confirmed"
                  ? "at_partner"
                  : rawStatus === "pickup_pending" ||
                    rawStatus === "pickup_rider_assigned" ||
                    rawStatus === "pickup_rider_accepted" ||
                    rawStatus === "picked" ||
                    rawStatus === "picked_up" ||
                    rawStatus === "in_transit_to_store"
                    ? "pickup_pending"
                    : rawStatus === "accepted" || rawStatus === "partner_accepted"
                      ? "accepted"
                      : rawStatus === "new" ||
                        rawStatus === "placed" ||
                        rawStatus === "pending" ||
                        rawStatus === "pending_partner_acceptance" ||
                        rawStatus === "order_created" ||
                        !rawStatus
                        ? (isAlreadyAccepted ? "accepted" : "new")
                        : "new";

  const defects = Array.isArray(remote?.garmentDefects)
    ? remote.garmentDefects
    : Array.isArray(remote?.garment_defects)
      ? remote.garment_defects
      : [];

  return {
    id: remote?.id || remote?.orderId || "",
    code: remote?.code || remote?.id || "",
    stage: normalizedStage as any,
    customerName: remote?.customerName || "QuickPress Customer",
    customerRating: Number(remote?.customerRating || 5.0),
    customerPhone: remote?.customerPhone || "",
    customerOrders: Number(remote?.customerOrders || 1),
    pickupAddress: remote?.address || remote?.pickupAddress || "",
    deliveryAddress: remote?.address || remote?.deliveryAddress || "",
    pickupTime: remote?.slot || remote?.pickupTime || "Today",
    pickupDay: "today",
    deliveryEta: remote?.slot || remote?.deliveryEta || "Tomorrow",
    distanceKm: Number(remote?.distanceKm || 0),
    services: remote?.serviceLabel ? [remote.serviceLabel] : Array.isArray(remote?.services) ? remote.services : [],
    itemCount: remote?.itemCount || items.reduce((sum: number, it: any) => sum + (Number(it?.qty) || 1), 0) || 1,
    amount: Number(remote?.amount || 0),
    paymentStatus:
      remote?.status === "cancelled"
        ? "refunded"
        : remote?.paymentMode === "cod"
          ? "pending"
          : "paid",
    paymentMode: remote?.paymentMode || "cod",
    placedAt: remote?.placedAt || "Recently",
    placedMinutesAgo: 0,
    specialInstructions: remote?.specialInstructions || "",
    items: items.map((item: any) => ({
      id: item?.id || "",
      name: item?.name || "Laundry Item",
      service: item?.service || remote?.serviceLabel || "Laundry",
      qty: Number(item?.qty || 1),
      price: Number(item?.price || 0),
    })),
    charges: remote?.charges || {
      subtotal: Number(remote?.amount || 0),
      pickupFee: 0,
      taxes: 0,
      discount: 0,
      total: Number(remote?.amount || 0),
    },
    timeline: timeline.map((entry: any) => ({
      id: entry?.id || "",
      label: entry?.label || "",
      time: entry?.time || "",
    })),
    invoiceNo: remote?.invoiceNo || null,
    cancelReason:
      remote?.status === "cancelled" ||
        remote?.canonicalStatus === "cancelled" ||
        remote?.canonicalStatus === "refunded"
        ? cancelledEntry?.label ?? remote?.cancelledReason ?? "Cancelled"
        : null,
    assignedRider: remote?.assignedRider || remote?.rider || remote?.riderName || null,
    isExpress: Boolean(remote?.isExpress),
    partnerExpressBonus: Number(remote?.partnerExpressBonus || 0),
    deliveryFleetMode:
      remote?.deliveryFleetMode || (remote?.usesOwnRiders ? "partner_own_fleet" : "quickpress_fleet"),
    usesOwnRiders: Boolean(remote?.usesOwnRiders || remote?.deliveryFleetMode === "partner_own_fleet"),
    partnerSelfDeliveryPayout: Number(remote?.partnerSelfDeliveryPayout || 0),
    garmentDefects: defects,
    hasDefectsReported: Boolean(remote?.hasDefectsReported || defects.length > 0),
  };
}

const PIPELINE_STEPS = [
  { id: "accepted", label: "Accepted" },
  { id: "captain", label: "Captain" },
  { id: "washing", label: "Washing" },
  { id: "ready", label: "Ready" },
] as const;

function getPipelineIndex(stage: string, isPartnerHandoverConfirmed: boolean): number {
  const norm = (stage || "").toLowerCase();
  if (norm === "completed" || norm === "delivered") return 4;
  if (norm === "ready" || norm === "out_for_delivery") return 3;
  if (
    isPartnerHandoverConfirmed ||
    norm === "at_partner" ||
    norm === "processing" ||
    norm === "washing" ||
    norm === "dry_cleaning" ||
    norm === "ironing"
  ) {
    return 2;
  }
  if (norm === "accepted" || norm === "pickup_pending") return 1;
  return 0;
}

function stageRank(stage?: string): number {
  switch ((stage || "").toLowerCase()) {
    case "new":
    case "placed":
    case "pending":
      return 0;
    case "accepted":
    case "partner_accepted":
      return 1;
    case "pickup_pending":
    case "picked":
      return 2;
    case "at_partner":
      return 3;
    case "processing":
    case "washing":
    case "dry_cleaning":
    case "ironing":
      return 4;
    case "ready":
    case "out_for_delivery":
      return 5;
    case "completed":
    case "delivered":
      return 6;
    case "cancelled":
    case "refunded":
      return 7;
    default:
      return 0;
  }
}

export function OrderDetailsScreen({ orderId: propOrderId }: { orderId?: string }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const routeParams = (useParams({ strict: false }) as { orderId?: string }) || {};
  const orderId = propOrderId || routeParams?.orderId;

  const {
    orders,
    isLoading,
    confirmHandover,
    confirmedHandoverIds,
    extendOrderTime,
    ownFleetPickup,
    ownFleetOutForDelivery,
    ownFleetDeliver,
  } = usePartnerOrders();
  const { handleAction, sheetNode, overlay, busy } = useOrderActionHandler();

  const [fetchedOrder, setFetchedOrder] = useState<ManagedOrder | null>(null);
  const [fetchLoading, setFetchLoading] = useState(false);
  const [showInvoiceSheet, setShowInvoiceSheet] = useState(false);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [isDefectModalOpen, setIsDefectModalOpen] = useState(false);
  const [showRiderLocationModal, setShowRiderLocationModal] = useState(false);
  const [viewingPhotoUrl, setViewingPhotoUrl] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [handoverBusy, setHandoverBusy] = useState(false);
  const [extendingEta, setExtendingEta] = useState(false);
  const [ownFleetModalMode, setOwnFleetModalMode] = useState<OwnFleetModalMode | null>(null);
  const [ownRiders, setOwnRiders] = useState<PartnerOwnRider[]>([]);
  const [assigningOwnRider, setAssigningOwnRider] = useState(false);

  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    if (menuOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [menuOpen]);

  const matchedOrder = useMemo(
    () =>
      orders.find(
        (item) =>
          item.id === orderId ||
          item.code === orderId ||
          item.id?.toLowerCase() === orderId?.toLowerCase() ||
          item.code?.toLowerCase() === orderId?.toLowerCase()
      ) || null,
    [orders, orderId]
  );

  const loadRemoteOrder = useCallback(async () => {
    if (!orderId) return;
    try {
      const remote = await fetchPartnerOrder(orderId);
      if (remote) {
        setFetchedOrder(normalizeRemoteOrder(remote));
      }
    } catch {
      // Fallback safely to live context order
    } finally {
      setFetchLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    if (!orderId) return;
    setFetchLoading(true);
    void loadRemoteOrder();
    const interval = window.setInterval(() => void loadRemoteOrder(), 4000);
    const unsub = subscribePartnerOrders((data) => {
      const changedId = data?.orderId || data?.id || data?._id || data?.code;
      if (!changedId || changedId === orderId) {
        void loadRemoteOrder();
      }
    });
    return () => {
      window.clearInterval(interval);
      unsub();
    };
  }, [orderId, loadRemoteOrder]);

  // Merge polled remote order with live PartnerOrdersContext so 0ms optimistic state transitions
  // NEVER wait on the 4-second polling loop or network refetch!
  const order = useMemo(() => {
    if (!fetchedOrder) return matchedOrder;
    if (!matchedOrder) return fetchedOrder;
    const contextAhead = stageRank(matchedOrder.stage) > stageRank(fetchedOrder.stage);
    const contextHandoverNewer =
      Boolean((matchedOrder as any).partnerHandoverConfirmed) &&
      !Boolean((fetchedOrder as any).partnerHandoverConfirmed);
    if (contextAhead || contextHandoverNewer) {
      return {
        ...fetchedOrder,
        stage: matchedOrder.stage,
        status: matchedOrder.status ?? (fetchedOrder as any).status,
        canonicalStatus: matchedOrder.canonicalStatus ?? (fetchedOrder as any).canonicalStatus,
        statusLabel: matchedOrder.statusLabel ?? (fetchedOrder as any).statusLabel,
        cancelReason: matchedOrder.cancelReason ?? fetchedOrder.cancelReason,
        estimatedReadyAt: (matchedOrder as any).estimatedReadyAt ?? (fetchedOrder as any).estimatedReadyAt,
        prepTimeMinutes: (matchedOrder as any).prepTimeMinutes ?? (fetchedOrder as any).prepTimeMinutes,
        dispatchOtp: (matchedOrder as any).dispatchOtp || (fetchedOrder as any).dispatchOtp || "",
        deliveryFleetMode:
          (matchedOrder as any).deliveryFleetMode ?? (fetchedOrder as any).deliveryFleetMode,
        usesOwnRiders: Boolean(
          (matchedOrder as any).usesOwnRiders ?? (fetchedOrder as any).usesOwnRiders
        ),
        partnerSelfDeliveryPayout: Number(
          (matchedOrder as any).partnerSelfDeliveryPayout ??
            (fetchedOrder as any).partnerSelfDeliveryPayout ??
            0
        ),
        partnerHandoverConfirmed:
          (matchedOrder as any).partnerHandoverConfirmed ?? (fetchedOrder as any).partnerHandoverConfirmed,
      } as ManagedOrder;
    }
    return fetchedOrder;
  }, [fetchedOrder, matchedOrder]);
  const isScreenLoading = (isLoading && !order) || (fetchLoading && !order);

  const rawStageLabel = order ? getPartnerOrderStatusLabel(order) || STAGE_LABEL[order.stage] || order.stage || "Active" : "";
  const stageLabel = rawStageLabel ? t(rawStageLabel, rawStageLabel) : "";
  const placedInfo = formatOrderPlacedTime(
    (order as any)?.placedAt || (order as any)?.placedAtRaw || order?.placedAt
  );
  const items = order?.items || [];
  const totalPieces =
    items.reduce((sum, item) => sum + (Number(item.qty) || 1), 0) || order?.itemCount || 1;
  const charges = order?.charges || {
    subtotal: order?.amount || 0,
    pickupFee: 0,
    taxes: 0,
    discount: 0,
    total: order?.amount || 0,
  };
  const timeline = order?.timeline || [];

  const isOrderCancelled = Boolean(
    order?.stage === "cancelled" ||
    (order?.stage as string) === "rejected" ||
    (order as any)?.status === "cancelled" ||
    order?.cancelReason
  );

  const isOwnFleetOrder = Boolean(
    (order as any)?.usesOwnRiders || (order as any)?.deliveryFleetMode === "partner_own_fleet"
  );

  useEffect(() => {
    if (!isOwnFleetOrder) return;
    fetchPartnerOwnRiders()
      .then((list) => setOwnRiders(list.filter((r) => r.isActive)))
      .catch(() => {});
  }, [isOwnFleetOrder]);

  const handleAssignOwnRider = async (staffId: string) => {
    if (!order || !staffId || assigningOwnRider) return;
    setAssigningOwnRider(true);
    try {
      await assignOwnFleetRider(order.id, staffId);
      toast.success(t("Assigned to store rider — order dispatched to their Captain App!", "Assigned to store rider — order dispatched to their Captain App!"));
      await loadRemoteOrder();
    } catch (err: any) {
      toast.error(err?.message || t("Could not assign store rider", "Could not assign store rider"));
    } finally {
      setAssigningOwnRider(false);
    }
  };

  const rawRider =
    order?.assignedRider || (order as any)?.rider || (order as any)?.assigned_rider || null;
  const riderObj = typeof rawRider === "object" && rawRider !== null ? rawRider : null;

  const riderName =
    riderObj?.name ||
    (typeof rawRider === "string" ? rawRider : "") ||
    (order as any)?.riderName ||
    "";
  const riderPhone =
    riderObj?.phone ||
    (order as any)?.riderPhone ||
    (order as any)?.captainPhone ||
    (typeof rawRider === "string" && /^[+\d\s\-()]+$/.test(rawRider) ? rawRider : "") ||
    "";
  const riderVehicle =
    riderObj?.vehicleNumber || riderObj?.vehicle || (order as any)?.riderVehicle || "";

  const hasAssignedRider = Boolean(
    (riderObj && (riderObj.name || riderObj.id || riderObj.phone)) ||
    (riderName && !["pending", "unassigned", "none", "null"].includes(riderName.toLowerCase()))
  );

  const rawStatus = String((order as any)?.status || (order as any)?.canonicalStatus || "")
    .toLowerCase()
    .trim();

  const isRiderHandedOver = hasRiderHandedOverToStore(order);
  const isPartnerHandoverConfirmed = isOrderHandoverConfirmed(order, confirmedHandoverIds);

  const isProcessingStage = Boolean(
    order &&
    (order.stage === "processing" ||
      order.stage === "washing" ||
      order.stage === "dry_cleaning" ||
      order.stage === "ironing")
  );

  const isReadyStage = Boolean(
    order &&
    (order.stage === "ready" || (order.stage as string) === "ready_for_delivery") &&
    !["out_for_delivery", "delivery_otp_pending", "dispatch_otp_verified"].includes(rawStatus)
  );
  const isOutForDeliveryStage = Boolean(
    order &&
    ((order.stage as string) === "out_for_delivery" ||
      (order.stage as string) === "dispatch_otp_verified" ||
      rawStatus === "out_for_delivery" ||
      rawStatus === "delivery_otp_pending" ||
      rawStatus === "dispatch_otp_verified")
  );
  const isCompletedStage = Boolean(
    order &&
    (order.stage === "completed" ||
      (order.stage as string) === "delivered" ||
      (order.stage as string) === "delivery_otp_verified")
  );

  const isReadyToConfirmHandover = Boolean(
    order &&
    !isProcessingStage &&
    !isReadyStage &&
    !isCompletedStage &&
    isRiderHandedOver &&
    !isPartnerHandoverConfirmed
  );
  const isReadyToStartProcessing = Boolean(
    order &&
    !isProcessingStage &&
    !isReadyStage &&
    !isCompletedStage &&
    isRiderHandedOver &&
    isPartnerHandoverConfirmed
  );

  const [processingSecsLeft, setProcessingSecsLeft] = useState<number>(() =>
    computeRemainingProcessingSeconds(order)
  );
  useEffect(() => {
    setProcessingSecsLeft(computeRemainingProcessingSeconds(order));
    if (!isProcessingStage) return;
    const timer = window.setInterval(() => {
      setProcessingSecsLeft(computeRemainingProcessingSeconds(order));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [
    isProcessingStage,
    (order as any)?.expectedReadyAt,
    (order as any)?.estimatedReadyAt,
    (order as any)?.processingEstimateMinutes,
  ]);

  const rLat = Number(
    riderObj?.lat || (order as any)?.rider?.latitude || (order as any)?.rider?.lat
  );
  const rLng = Number(
    riderObj?.lng || (order as any)?.rider?.longitude || (order as any)?.rider?.lng
  );
  const hasRiderCoords = Boolean(rLat && rLng && !Number.isNaN(rLat) && !Number.isNaN(rLng));

  const copyCode = () => {
    if (!order?.code) return;
    void navigator.clipboard?.writeText(order.code);
    toast.success(`${t("Copied", "Copied")} #${order.code}`);
  };

  const handlePrintTag = () => {
    if (!order) return;
    const rawCustomer = getDisplayCustomerName(order.customerName);
    printThermalOrderTag({
      id: order.id,
      code: order.code,
      customerName: rawCustomer === "QuickPress Customer" ? t("QuickPress Customer", "QuickPress Customer") : rawCustomer,
      customerPhone: order.customerPhone,
      placedAt: order.placedAt,
      amount: order.amount,
      paymentMode: order.paymentMode,
      paymentStatus: order.paymentStatus,
      items: order.items,
      itemCount: order.itemCount,
      services: order.services,
      pickupAddress: order.pickupAddress,
      specialInstructions: order.specialInstructions,
    });
    toast.success(`${t("Printing 58mm Bag Tag & Receipt for", "Printing 58mm Bag Tag & Receipt for")} #${order.code}`);
  };

  const handleInitiateCall = (name: string, phone: string, role: string) => {
    const clean = phone.replace(/\s/g, "");
    if (!clean || clean.includes("••")) {
      toast.error(t("Phone number is not available for this order", "Phone number is not available for this order"));
      return;
    }
    if (window.confirm(`${t("Call", "Call")} ${name} (${t(role, role)}) ${t("at", "at")} ${phone}?`)) {
      window.open(`tel:${clean}`);
    }
  };

  const handleDetailsAction = useCallback(
    (targetOrder: ManagedOrder, actionId: any) => {
      if (actionId === "accept") {
        setFetchedOrder((prev) =>
          prev ? ({ ...prev, stage: "accepted" } as ManagedOrder) : prev
        );
      } else if (actionId === "start_washing") {
        setFetchedOrder((prev) =>
          prev ? ({ ...prev, stage: "washing" } as ManagedOrder) : prev
        );
      } else if (actionId === "mark_ready") {
        setFetchedOrder((prev) =>
          prev ? ({ ...prev, stage: "ready" } as ManagedOrder) : prev
        );
      }
      handleAction(targetOrder, actionId);
    },
    [handleAction]
  );

  const handleConfirmShopHandover = async () => {
    if (!order || handoverBusy) return;
    setHandoverBusy(true);
    setFetchedOrder((prev) =>
      prev ? ({ ...prev, stage: "at_partner", partnerHandoverConfirmed: true } as any) : prev
    );
    try {
      await confirmHandover(order.id);
      toast.success(t("Shop handover verified — ready to start washing", "Shop handover verified — ready to start washing"));
      void loadRemoteOrder();
    } catch (err: any) {
      toast.error(err?.message || t("Failed to confirm shop handover", "Failed to confirm shop handover"));
    } finally {
      setHandoverBusy(false);
    }
  };

  const handleExtendEta = async (mins: number) => {
    if (!order || extendingEta) return;
    setExtendingEta(true);
    try {
      await extendOrderTime(order.id, mins, "Stain care / extra drying time");
      toast.success(`${t("Prep ETA extended by", "Prep ETA extended by")} +${mins} ${t("mins", "mins")}`);
      await loadRemoteOrder();
    } catch {
      toast.error(t("Could not update prep ETA", "Could not update prep ETA"));
    } finally {
      setExtendingEta(false);
    }
  };

  const pipelineIndex = order
    ? getPipelineIndex(order.stage, isPartnerHandoverConfirmed)
    : 0;
  const defects = (order?.garmentDefects || []) as GarmentDefect[];
  const expressBonus = Number(order?.partnerExpressBonus || 0);

  return (
    <PartnerLayout
      activeTab="orders"
      hideBottomNav={true}
      title={order ? `${t("Order", "Order")} #${order.code}` : t("Order Details", "Order Details")}
      subtitle={order ? stageLabel : ""}
    >
      <div className="min-h-full bg-[#FAFAFA] pb-28 text-zinc-950">
        {/* Clean Minimalist Sticky Top Header */}
        <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md">
          <div className="app-header-safe mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 pb-3 md:px-6 md:pt-3.5">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => navigate({ to: partnerRoutes.orders })}
                aria-label={t("Back to orders queue", "Back to orders queue")}
                className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50 active:scale-95 transition-all cursor-pointer"
              >
                <ArrowLeft className="size-4" />
              </button>

              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-sm md:text-base font-bold tracking-tight text-slate-950 font-mono tabular-nums">
                    #{order ? order.code || order.id.slice(-6) : orderId?.slice(-6) || t("Order", "Order")}
                  </h1>
                  {order ? (
                    <>
                      <button
                        type="button"
                        onClick={copyCode}
                        className="inline-flex items-center gap-1 rounded-full bg-slate-100 hover:bg-slate-200/70 px-2 py-0.5 text-[11px] font-semibold text-slate-700 cursor-pointer"
                      >
                        <Copy className="size-3" />
                        {t("Copy", "Copy")}
                      </button>
                      <span
                        className={`text-xs font-semibold ${isOrderCancelled
                          ? "text-rose-600"
                          : isCompletedStage || isReadyStage
                            ? "text-emerald-700"
                            : "text-blue-600"
                          }`}
                      >
                        {isOrderCancelled ? t("Cancelled", "Cancelled") : isCompletedStage ? t("Delivered", "Delivered") : stageLabel}
                      </span>
                    </>
                  ) : null}
                </div>

                {order ? (
                  <p className="mt-0.5 text-[11px] font-medium text-zinc-500 tabular-nums truncate">
                    {placedInfo.date}, {placedInfo.time} ·{" "}
                    {order.paymentMode === "online" || order.paymentStatus === "paid"
                      ? t("Online Paid", "Online Paid")
                      : t("Cash on Delivery", "Cash on Delivery")}{" "}
                    · {totalPieces} {t("pcs", "pcs")}
                  </p>
                ) : null}
              </div>
            </div>

            {order ? (
              <div className="flex items-center gap-2 shrink-0">
                <div className="hidden sm:block">
                  <OrderSlaCountdown
                    placedAt={(order as any).placedAt || (order as any).placedAtRaw}
                    deadline={
                      (order as any).partnerAcceptDeadline || (order as any).riderAcceptDeadline
                    }
                    acceptedAt={(order as any).partnerAcceptedAt}
                    stage={order.stage}
                    autoCancelled={(order as any).autoCancelled}
                    cancellationReason={
                      (order as any).cancellationReason || (order as any).cancelledReason
                    }
                  />
                </div>

                <button
                  type="button"
                  onClick={handlePrintTag}
                  className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 px-3 py-2 text-xs font-semibold text-zinc-800 cursor-pointer"
                >
                  <Printer className="size-3.5" />
                  {t("Print Bag QR", "Print Bag QR")}
                </button>

                {/* Kebab Overflow Menu */}
                <div className="relative" ref={menuRef}>
                  <button
                    type="button"
                    onClick={() => setMenuOpen((prev) => !prev)}
                    aria-label={t("More order actions", "More order actions")}
                    className="flex size-9 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                  >
                    <MoreVertical className="size-4" />
                  </button>

                  {menuOpen ? (
                    <div className="absolute right-0 top-full mt-1.5 w-56 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xl z-50 text-xs animate-in fade-in duration-100">
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          setShowInvoiceSheet(true);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-semibold text-zinc-800 hover:bg-zinc-50 cursor-pointer"
                      >
                        <FileText className="size-3.5 text-zinc-500" />
                        {t("View Tax Invoice", "View Tax Invoice")}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          setIsDefectModalOpen(true);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-semibold text-zinc-800 hover:bg-zinc-50 cursor-pointer"
                      >
                        <Camera className="size-3.5 text-amber-600" />
                        {t("Log Pre-Wash Defect", "Log Pre-Wash Defect")}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          handlePrintTag();
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-semibold text-zinc-800 hover:bg-zinc-50 cursor-pointer"
                      >
                        <Printer className="size-3.5 text-zinc-500" />
                        {t("Print 58mm Bag Tag QR", "Print 58mm Bag Tag QR")}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          setShowReviewModal(true);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-semibold text-zinc-800 hover:bg-zinc-50 cursor-pointer"
                      >
                        <Star className="size-3.5 text-amber-500" />
                        {t("Rate Customer / Captain", "Rate Customer / Captain")}
                      </button>
                      <div className="my-1 border-t border-zinc-100" />
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          void navigate({
                            to: partnerRoutes.help,
                            search: { orderCode: order.code, orderId: order.id } as any,
                          });
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <HelpCircle className="size-3.5" />
                        {t("Report Order Issue", "Report Order Issue")}
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        </header>

        {/* Main Content */}
        <div className="mx-auto max-w-6xl px-4 pt-4 md:px-6 md:pt-5">
          {isScreenLoading ? (
            <OrderDetailSkeleton />
          ) : !order ? (
            <div className="rounded-2xl border border-zinc-200 bg-white px-6 py-16 text-center">
              <Package className="mx-auto size-11 text-zinc-300" />
              <h2 className="mt-3 text-sm font-bold text-zinc-950">{t("Order not found", "Order not found")}</h2>
              <p className="mt-1 text-xs text-zinc-500">
                {t("This order may have been archived or reassigned.", "This order may have been archived or reassigned.")}
              </p>
              <button
                type="button"
                onClick={() => navigate({ to: partnerRoutes.orders })}
                className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#16A34A] px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
              >
                <ArrowLeft className="size-3.5" />
                {t("Back to Orders Queue", "Back to Orders Queue")}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* LEFT PRIMARY COLUMN (8 COLS) */}
              <div className="lg:col-span-8 space-y-4">
                {/* 1. Workflow Pipeline + Live Stage Action Box */}
                <section className="rounded-2xl border border-zinc-200 bg-white p-4 md:p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      {t("Order Workflow Pipeline", "Order Workflow Pipeline")}
                    </span>
                    <span className="text-xs font-semibold text-zinc-700">{stageLabel}</span>
                  </div>

                  {/* 4-Step Segmented Progress (Zero Ticks · Zero Black Fill) */}
                  <div className="grid grid-cols-4 gap-2">
                    {PIPELINE_STEPS.map((step, idx) => {
                      const done = idx < pipelineIndex || pipelineIndex >= 4;
                      const active = idx === pipelineIndex && pipelineIndex < 4;
                      return (
                        <div key={step.id} className="space-y-1.5">
                          <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${done
                                ? "w-full bg-emerald-600"
                                : active
                                  ? "w-2/3 bg-blue-600"
                                  : "w-0 bg-slate-200"
                                }`}
                            />
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`size-2 rounded-full shrink-0 ${done
                                ? "bg-emerald-600"
                                : active
                                  ? "bg-blue-600"
                                  : "bg-slate-200"
                                }`}
                            />
                            <span
                              className={`text-[11px] font-semibold truncate ${done
                                ? "text-emerald-700"
                                : active
                                  ? "text-slate-950 font-bold"
                                  : "text-slate-400"
                                }`}
                            >
                              {t(step.label, step.label)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Quick Order Metadata Strip */}
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-center text-xs">
                    <div>
                      <span className="text-[11px] text-slate-400 block">{t("Placed", "Placed")}</span>
                      <span className="font-mono font-semibold text-slate-900">{placedInfo.time}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-400 block">{t("Payment", "Payment")}</span>
                      <span className="font-semibold text-emerald-700">
                        {order.paymentMode === "online" || order.paymentStatus === "paid" ? t("Paid Online", "Paid Online") : t("COD", "COD")}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-400 block">{t("Bag Tag", "Bag Tag")}</span>
                      <span className="font-mono font-bold text-slate-950">
                        {(order as any).bagTag || `#${order.code}`}
                      </span>
                    </div>
                  </div>

                  {/* Contextual Live Action Box */}
                  {isOrderCancelled ? (
                    <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <AlertCircle className="size-4 text-rose-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="text-xs font-bold text-rose-950">{t("Order Cancelled", "Order Cancelled")}</p>
                          <p className="text-[11px] font-medium text-rose-800 mt-0.5">
                            {order.cancelReason ? t(order.cancelReason, order.cancelReason) : t("This order has been closed or refunded.", "This order has been closed or refunded.")}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 inline-flex items-center justify-center rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white">
                        {t("Cancelled", "Cancelled")}
                      </span>
                    </div>
                  ) : order.stage === "new" ? (
                    <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-zinc-950">
                          {t("Incoming request waiting for store acceptance", "Incoming request waiting for store acceptance")}
                        </p>
                        <p className="text-[11px] text-zinc-600 mt-0.5">
                          {t("Accept promptly to dispatch pickup Captain within SLA.", "Accept promptly to dispatch pickup Captain within SLA.")}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleDetailsAction(order, "reject")}
                          className="rounded-xl border border-rose-200 bg-white hover:bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-600 cursor-pointer"
                        >
                          {t("Decline", "Decline")}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDetailsAction(order, "accept")}
                          className="rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white cursor-pointer active:scale-95 transition-all"
                        >
                          {t("Accept Order", "Accept Order")}
                        </button>
                      </div>
                    </div>
                  ) : isReadyStage ? (
                    isOwnFleetOrder ? (
                      <div className="rounded-2xl border border-[#DDE5ED] bg-emerald-50/40 p-4 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-start gap-2.5">
                            <Bike className="size-4.5 text-[#05AC5F] shrink-0 mt-0.5" />
                            <div>
                              <p className="text-xs font-bold text-[#0C0C0C]">
                                {t("Ready for Store Delivery", "Ready for Store Delivery")}
                              </p>
                              <p className="text-[11px] font-medium text-slate-600 mt-0.5">
                                {riderName
                                  ? `${t("Assigned Store Rider:", "Assigned Store Rider:")} ${riderName}`
                                  : t(
                                      "Assign to one of your store riders (Captain App) or dispatch manually below.",
                                      "Assign to one of your store riders (Captain App) or dispatch manually below."
                                    )}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setOwnFleetModalMode("dispatch")}
                            className="shrink-0 rounded-full bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-bold text-white cursor-pointer active:scale-95 transition-all"
                          >
                            {t("Send Store Rider", "Send Store Rider")}
                          </button>
                        </div>
                        {ownRiders.length > 0 && (
                          <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-emerald-200/70">
                            <span className="text-[11px] font-bold text-slate-700">
                              {t("Assign to Staff App:", "Assign to Staff App:")}
                            </span>
                            {ownRiders.map((sr) => (
                              <button
                                key={sr.id}
                                type="button"
                                disabled={assigningOwnRider}
                                onClick={() => void handleAssignOwnRider(sr.id)}
                                className={`rounded-full px-3 py-1 text-[11px] font-bold border transition-all cursor-pointer ${
                                  (riderObj as any)?.id === sr.id
                                    ? "bg-emerald-600 text-white border-emerald-600"
                                    : "bg-white text-slate-800 border-slate-200 hover:border-emerald-400"
                                }`}
                              >
                                {sr.name}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                    <div className="rounded-2xl border border-[#DDE5ED] bg-emerald-50/40 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0C0C0C]">
                          <ShieldCheck className="size-4 text-[#05AC5F]" />
                          {t("Share 4-Digit Store Dispatch Code", "Share 4-Digit Store Dispatch Code")}
                        </span>
                        {String((order as any).dispatchOtp || "").replace(/\D/g, "").slice(0, 4) ? (
                          <button
                            type="button"
                            onClick={() => {
                              const code = String((order as any).dispatchOtp || "").replace(/\D/g, "").slice(0, 4);
                              if (!code) return;
                              navigator.clipboard?.writeText(code);
                              toast.success(`${t("Copied Dispatch Code:", "Copied Dispatch Code:")} ${code}`);
                            }}
                            className="inline-flex items-center gap-1 rounded-full border border-[#DDE5ED] bg-white hover:bg-slate-50 px-3 py-1 text-[11px] font-bold text-[#048A4C] cursor-pointer active:scale-95 transition-all"
                          >
                            <Copy className="size-3" />
                            <span>{t("Copy Code", "Copy Code")}</span>
                          </button>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-2.5">
                        {(
                          String((order as any).dispatchOtp || "")
                            .replace(/\D/g, "")
                            .slice(0, 4) || "----"
                        )
                          .padEnd(4, "-")
                          .split("")
                          .map((digit, idx) => (
                            <span
                              key={idx}
                              className="w-12 h-13 rounded-2xl border border-[#05AC5F]/40 bg-white text-center text-2xl font-bold font-mono text-[#048A4C] flex items-center justify-center shadow-2xs tabular-nums"
                            >
                              {digit}
                            </span>
                          ))}
                      </div>

                      <p className="text-[11px] font-medium text-slate-600 leading-relaxed">
                        {t(
                          "Share this 4-digit Dispatch Code with the Delivery Captain at handover. Once Captain enters it in their app, this order moves to Out for Delivery automatically.",
                          "Share this 4-digit Dispatch Code with the Delivery Captain at handover. Once Captain enters it in their app, this order moves to Out for Delivery automatically."
                        )}
                      </p>
                    </div>
                    )
                  ) : isOutForDeliveryStage ? (
                    isOwnFleetOrder ? (
                      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <Bike className="size-4.5 text-emerald-700 shrink-0" />
                          <div>
                            <p className="text-xs font-bold text-slate-950">
                              {t("Out for Delivery (Own Store Rider)", "Out for Delivery (Own Store Rider)")}
                            </p>
                            <p className="text-[11px] text-slate-600 mt-0.5">
                              {riderName
                                ? `${t("Store Rider", "Store Rider")} ${riderName} ${t("is delivering to customer. Enter Customer Delivery OTP once handed over.", "is delivering to customer. Enter Customer Delivery OTP once handed over.")}`
                                : t("Enter the 4-digit Customer Delivery OTP upon doorstep drop-off.", "Enter the 4-digit Customer Delivery OTP upon doorstep drop-off.")}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setOwnFleetModalMode("deliver")}
                          className="shrink-0 rounded-full bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-bold text-white cursor-pointer active:scale-95 transition-all"
                        >
                          {t("Verify Delivery (OTP)", "Verify Delivery (OTP)")}
                        </button>
                      </div>
                    ) : (
                    <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-4 flex items-center gap-3">
                      <Bike className="size-4.5 text-blue-600 shrink-0" />
                      <div>
                        <p className="text-xs font-bold text-slate-950">
                          {t("Out for Delivery", "Out for Delivery")}
                        </p>
                        <p className="text-[11px] text-slate-600 mt-0.5">
                          {hasAssignedRider
                            ? `${t("Captain", "Captain")} ${riderName} ${t("is delivering garments to the customer.", "is delivering garments to the customer.")}`
                            : t("Captain is delivering garments to the customer. No store action needed.", "Captain is delivering garments to the customer. No store action needed.")}
                        </p>
                      </div>
                    </div>
                    )
                  ) : isCompletedStage ? (
                    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <PackageCheck className="size-4.5 text-emerald-600 shrink-0" />
                        <div>
                          <p className="text-xs font-bold text-slate-950">
                            {t("Order Delivered", "Order Delivered")} ({inr(charges.total || order.amount)})
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowInvoiceSheet(true)}
                        className="rounded-full border border-emerald-200 bg-white hover:bg-emerald-50 px-4 py-2 text-xs font-bold text-slate-900 cursor-pointer"
                      >
                        {t("View Tax Invoice", "View Tax Invoice")}
                      </button>
                    </div>
                  ) : isProcessingStage ? (
                    <div className="rounded-xl border border-blue-200/80 bg-blue-50/50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-xs font-bold text-zinc-950">
                            {t("Garments actively in washing & finishing cycle", "Garments actively in washing & finishing cycle")}
                          </p>
                          <span className="inline-flex items-center gap-1 rounded-full bg-white border border-blue-200 px-2.5 py-0.5 text-[11px] font-bold text-blue-700 tabular-nums">
                            <Clock className="size-3" />
                            {`${Math.floor(processingSecsLeft / 3600)}h ${Math.floor((processingSecsLeft % 3600) / 60)}m ${processingSecsLeft % 60}s`}
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-600 mt-0.5">
                          {t("You can mark Ready anytime as soon as clothes finish — no need to wait for timer.", "You can mark Ready anytime as soon as clothes finish — no need to wait for timer.")}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={extendingEta}
                          onClick={() => handleExtendEta(15)}
                          className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 px-3 py-2 text-xs font-semibold text-zinc-800 cursor-pointer"
                        >
                          <Clock className="size-3.5" />
                          {t("+15m ETA", "+15m ETA")}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDetailsAction(order, "mark_ready")}
                          className="rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-bold text-white cursor-pointer active:scale-95 transition-all"
                        >
                          {t("Mark Ready", "Mark Ready")}
                        </button>
                      </div>
                    </div>
                  ) : isReadyToStartProcessing ? (
                    <div className="rounded-xl border border-zinc-200 bg-zinc-50/80 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-zinc-950">
                          {t("Garments checked in — ready to start wash", "Garments checked in — ready to start wash")}
                        </p>
                        <p className="text-[11px] text-zinc-500 mt-0.5">
                          {t("Verify {count} pieces, tag any defects, and attach Bag Tag QR.", { count: totalPieces }, `Verify ${totalPieces} pieces, tag any defects, and attach Bag Tag QR.`)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDetailsAction(order, "start_washing")}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#2563EB] hover:bg-blue-700 px-5 py-2.5 text-xs font-bold text-white shrink-0 cursor-pointer active:scale-95 transition-all"
                      >
                        <WashingMachine className="size-3.5" />
                        {t("Start Washing", "Start Washing")}
                      </button>
                    </div>
                  ) : isReadyToConfirmHandover ? (
                    <div className="rounded-xl border border-zinc-200 bg-zinc-50/80 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-zinc-950">
                          {t("Captain dropped garments — confirm store intake", "Captain dropped garments — confirm store intake")}
                        </p>
                        <p className="text-[11px] text-zinc-500 mt-0.5">
                          {t("Verify {count} pieces, tag any defects, and start processing timer.", { count: totalPieces }, `Verify ${totalPieces} pieces, tag any defects, and start processing timer.`)}
                        </p>
                      </div>
                      <div className="w-full sm:w-64 shrink-0">
                        <SwipeSlider
                          variant="blue"
                          label={handoverBusy ? t("Confirming...", "Confirming...") : t("Swipe to Confirm Handover", "Swipe to Confirm Handover")}
                          doneLabel={t("Confirmed", "Confirmed")}
                          disabled={handoverBusy}
                          onComplete={handleConfirmShopHandover}
                        />
                      </div>
                    </div>
                  ) : isOwnFleetOrder ? (
                    <div className="rounded-xl border border-zinc-200 bg-zinc-50/80 p-3.5 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <Bike className="size-4 text-zinc-800 shrink-0" />
                          <div>
                            <p className="text-xs font-bold text-zinc-950">
                              {t("Store's Own Rider Pickup", "Store's Own Rider Pickup")}
                            </p>
                            <p className="text-[11px] text-zinc-500 mt-0.5">
                              {riderName
                                ? `${t("Assigned Staff:", "Assigned Staff:")} ${riderName}`
                                : t(
                                    "Send order to a Store Rider's Captain App or enter Pickup OTP manually.",
                                    "Send order to a Store Rider's Captain App or enter Pickup OTP manually."
                                  )}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setOwnFleetModalMode("pickup")}
                          className="shrink-0 rounded-full bg-zinc-950 hover:bg-zinc-800 px-4 py-2 text-xs font-bold text-white cursor-pointer active:scale-95 transition-all"
                        >
                          {t("Verify Pickup (OTP)", "Verify Pickup (OTP)")}
                        </button>
                      </div>
                      {ownRiders.length > 0 && (
                        <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-zinc-200/80">
                          <span className="text-[11px] font-bold text-zinc-700">
                            {t("Dispatch to Staff Captain App:", "Dispatch to Staff Captain App:")}
                          </span>
                          {ownRiders.map((sr) => (
                            <button
                              key={sr.id}
                              type="button"
                              disabled={assigningOwnRider}
                              onClick={() => void handleAssignOwnRider(sr.id)}
                              className={`rounded-full px-3 py-1 text-[11px] font-bold border transition-all cursor-pointer ${
                                (riderObj as any)?.id === sr.id
                                  ? "bg-emerald-600 text-white border-emerald-600"
                                  : "bg-white text-zinc-800 border-zinc-200 hover:border-emerald-400"
                              }`}
                            >
                              {sr.name}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-zinc-200 bg-zinc-50/80 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <Bike className="size-4 text-blue-600 shrink-0" />
                        <div>
                          <p className="text-xs font-bold text-zinc-950">
                            {hasAssignedRider
                              ? t("Captain is picking up & bringing garments to store", "Captain is picking up & bringing garments to store")
                              : t("Assigning pickup Captain to collect garments", "Assigning pickup Captain to collect garments")}
                          </p>
                          <p className="text-[11px] text-zinc-500 mt-0.5">
                            {t("Confirm Handover will unlock automatically once Captain reaches your store.", "Confirm Handover will unlock automatically once Captain reaches your store.")}
                          </p>
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-white border border-zinc-200 px-3 py-1.5 text-[11px] font-semibold text-zinc-600 shrink-0">
                        <Clock className="size-3.5" />
                        {t("Awaiting Store Drop", "Awaiting Store Drop")}
                      </span>
                    </div>
                  )}
                </section>

                {/* 2. Garments & Pre-Wash Defect Inspection Card */}
                <section className="rounded-2xl border border-zinc-200 bg-white overflow-hidden">
                  <div className="flex items-center justify-between px-4 md:px-5 py-3.5 border-b border-zinc-100">
                    <div>
                      <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-900">
                        {t("Garments & Inspection", "Garments & Inspection")}
                      </h2>
                      <p className="text-[11px] font-medium text-zinc-500 mt-0.5 tabular-nums">
                        {totalPieces} {t("total pieces", "total pieces")} ·{" "}
                        {order.services?.length
                          ? order.services.map((s) => t(s, s)).join(", ")
                          : t("Standard Laundry", "Standard Laundry")}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsDefectModalOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 px-3 py-1.5 text-xs font-semibold text-zinc-800 cursor-pointer"
                    >
                      <Camera className="size-3.5 text-amber-600" />
                      {t("Log Defect", "Log Defect")}
                    </button>
                  </div>

                  {items.length > 0 ? (
                    <div className="divide-y divide-zinc-100 text-xs">
                      {items.map((item, idx) => (
                        <div
                          key={item.id || `${item.name}-${idx}`}
                          className="flex items-center justify-between gap-3 px-4 md:px-5 py-3"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-zinc-950 truncate">
                              {item.qty || 1} × {t(item.name, item.name)}
                            </p>
                            {item.service ? (
                              <p className="text-[11px] text-zinc-500 capitalize mt-0.5">
                                {t(item.service, item.service)}
                              </p>
                            ) : null}
                          </div>
                          {item.price > 0 ? (
                            <span className="font-bold text-zinc-900 tabular-nums shrink-0">
                              {inr(item.price * (item.qty || 1))}
                            </span>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="px-4 md:px-5 py-4 text-xs font-medium text-zinc-600">
                      {totalPieces} {t("garment pieces queued under", "garment pieces queued under")}{" "}
                      {order.services?.length
                        ? order.services.map((s) => t(s, s)).join(", ")
                        : t("Laundry Care", "Laundry Care")}.
                    </div>
                  )}

                  {/* Pre-Wash Defects Logged */}
                  {defects.length > 0 ? (
                    <div className="border-t border-amber-200/80 bg-amber-50/70 px-4 md:px-5 py-3 space-y-2">
                      <p className="text-[11px] font-bold text-amber-900">
                        {t("Pre-Wash Defect Log", "Pre-Wash Defect Log")} ({defects.length})
                      </p>
                      <div className="space-y-1.5">
                        {defects.map((defect, idx) => (
                          <div
                            key={defect.defect_id || idx}
                            className="flex items-center justify-between gap-2 text-[11px] text-amber-900"
                          >
                            <span className="font-medium truncate">
                              {defect.item_name ? t(defect.item_name, defect.item_name) : t("Garment", "Garment")}: {defect.description || defect.defect_type}
                            </span>
                            {defect.photo_url ? (
                              <button
                                type="button"
                                onClick={() => setViewingPhotoUrl(defect.photo_url || null)}
                                className="shrink-0 font-bold text-amber-800 underline cursor-pointer"
                              >
                                {t("View Photo", "View Photo")}
                              </button>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {/* Customer Special Instructions */}
                  {order.specialInstructions ? (
                    <div className="border-t border-zinc-100 bg-zinc-50/70 px-4 md:px-5 py-3 flex items-start gap-2 text-xs text-zinc-800">
                      <Sparkles className="size-3.5 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-semibold text-zinc-500">{t("Customer Note:", "Customer Note:")} </span>
                        <span className="font-medium text-zinc-950">
                          {order.specialInstructions}
                        </span>
                      </div>
                    </div>
                  ) : null}
                </section>

                {/* 3. Order Total & Items Summary Card (Zero Commission Split) */}
                <section className="rounded-2xl border border-slate-200 bg-white p-4 md:p-5 space-y-3">
                  <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900">
                      {t("Order Billing Summary", "Order Billing Summary")}
                    </h2>
                    <span className="text-xs font-semibold text-emerald-700">
                      {order.paymentMode === "online" || order.paymentStatus === "paid"
                        ? t("Online Paid", "Online Paid")
                        : t("Cash on Delivery", "Cash on Delivery")}
                    </span>
                  </div>

                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500 font-medium">{t("Garment Subtotal", "Garment Subtotal")}</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {inr(charges.subtotal)}
                      </span>
                    </div>
                    {expressBonus > 0 ? (
                      <div className="flex justify-between">
                        <span className="text-slate-500 font-medium">{t("Express Priority", "Express Priority")}</span>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {inr(expressBonus)}
                        </span>
                      </div>
                    ) : null}
                    {charges.pickupFee > 0 ? (
                      <div className="flex justify-between">
                        <span className="text-slate-500 font-medium">{t("Pickup & Delivery", "Pickup & Delivery")}</span>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {inr(charges.pickupFee)}
                        </span>
                      </div>
                    ) : null}
                    {charges.taxes > 0 ? (
                      <div className="flex justify-between">
                        <span className="text-slate-500 font-medium">{t("Taxes & GST", "Taxes & GST")}</span>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {inr(charges.taxes)}
                        </span>
                      </div>
                    ) : null}
                    {charges.discount > 0 ? (
                      <div className="flex justify-between">
                        <span className="text-slate-500 font-medium">{t("Discount", "Discount")}</span>
                        <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                          -{inr(charges.discount)}
                        </span>
                      </div>
                    ) : null}
                    {isOwnFleetOrder && Number((order as any)?.partnerSelfDeliveryPayout || 0) > 0 ? (
                      <div className="flex justify-between">
                        <span className="text-emerald-700 font-semibold">
                          {t("Own-Fleet Delivery Payout", "Own-Fleet Delivery Payout")}
                        </span>
                        <span className="font-mono font-bold text-emerald-700 tabular-nums">
                          +{inr(Number((order as any).partnerSelfDeliveryPayout))}
                        </span>
                      </div>
                    ) : null}

                    <div className="border-t border-slate-100 pt-2.5 flex items-center justify-between">
                      <span className="text-sm font-bold text-slate-950">{t("Order Total", "Order Total")}</span>
                      <span className="text-base font-bold font-mono text-emerald-700 tabular-nums">
                        {inr(charges.total || order.amount)}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowInvoiceSheet(true)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-full border border-slate-200 bg-white hover:bg-slate-50 py-2.5 px-3 text-xs font-semibold text-slate-800 cursor-pointer"
                    >
                      <FileText className="size-3.5" />
                      {t("Tax Invoice", "Tax Invoice")}
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintTag}
                      className="inline-flex items-center justify-center gap-1.5 rounded-full border border-slate-200 bg-white hover:bg-slate-50 py-2.5 px-3 text-xs font-semibold text-slate-800 cursor-pointer"
                    >
                      <Printer className="size-3.5" />
                      {t("Print 58mm Slip", "Print 58mm Slip")}
                    </button>
                  </div>
                </section>
              </div>

              {/* RIGHT CONTEXT COLUMN (4 COLS) */}
              <div className="lg:col-span-4 space-y-4">
                {/* 4. Assigned Captain Card ONLY (Customer Phone/Address Row Removed) */}
                <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900">
                    {t("Assigned Captain", "Assigned Captain")}
                  </h2>

                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-blue-50 border border-blue-200 text-blue-700 font-bold text-xs">
                        {(riderName || "CP").slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-950 truncate">
                          {hasAssignedRider ? riderName : t("Searching nearby Captain...", "Searching nearby Captain...")}
                        </p>
                        <p className="text-xs font-mono text-slate-500 mt-0.5 truncate">
                          {riderVehicle || t("Fleet Captain", "Fleet Captain")}
                        </p>
                      </div>
                    </div>
                    {riderPhone ? (
                      <button
                        type="button"
                        onClick={() => handleInitiateCall(riderName || t("Captain", "Captain"), riderPhone, "Captain")}
                        className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 px-3 py-2 text-xs font-bold text-emerald-700 shrink-0 cursor-pointer"
                      >
                        <Bike className="size-3.5" />
                        {t("Call", "Call")}
                      </button>
                    ) : null}
                  </div>
                </section>

                {/* 5. Pickup & Drop Route Map Card */}
                <section className="rounded-2xl border border-zinc-200 bg-white overflow-hidden">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-100">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-900">
                      {t("Pickup & Drop Route", "Pickup & Drop Route")}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setShowRiderLocationModal(true)}
                      className="text-[11px] font-semibold text-zinc-600 hover:text-zinc-950 cursor-pointer"
                    >
                      {t("Expand GPS", "Expand GPS")}
                    </button>
                  </div>

                  {hasRiderCoords ? (
                    <div className="h-44 w-full">
                      <GoogleMapView
                        className="h-full w-full"
                        interactive={true}
                        zoom={14}
                        center={{
                          latitude: rLat,
                          longitude: rLng,
                          label: t("Delivery Captain", "Delivery Captain"),
                          tone: "primary",
                        }}
                        markers={[
                          {
                            id: "rider",
                            latitude: rLat,
                            longitude: rLng,
                            label: riderName || t("Captain", "Captain"),
                            tone: "primary",
                          },
                          {
                            id: "store",
                            latitude: Number(
                              (order as any)?.partnerLat || (order as any)?.pickupLat || rLat
                            ),
                            longitude: Number(
                              (order as any)?.partnerLng || (order as any)?.pickupLng || rLng
                            ),
                            label: t("Your Store", "Your Store"),
                            tone: "secondary",
                          },
                        ]}
                      />
                    </div>
                  ) : (
                    <div className="px-4 py-8 text-center bg-zinc-50/70">
                      <MapPin className="size-6 text-zinc-400 mx-auto" />
                      <p className="mt-2 text-xs font-semibold text-zinc-800">
                        {hasAssignedRider ? t("Captain GPS syncing", "Captain GPS syncing") : t("Route loads after Captain assigns", "Route loads after Captain assigns")}
                      </p>
                      <p className="mt-0.5 text-[11px] text-zinc-500">
                        {order.distanceKm ? `${order.distanceKm.toFixed(1)} ${t("km from store", "km from store")}` : t("Live store tracking", "Live store tracking")}
                      </p>
                    </div>
                  )}
                </section>

                {/* 6. Live Timeline + Rate / Help */}
                <section className="rounded-2xl border border-zinc-200 bg-white p-4 space-y-3">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-900 pb-2 border-b border-zinc-100">
                    {t("Live Timeline", "Live Timeline")}
                  </h2>

                  <OrderTimeline order={order} timeline={timeline} stage={order.stage} />

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-zinc-100">
                    <button
                      type="button"
                      onClick={() => setShowReviewModal(true)}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 py-2 px-2.5 text-xs font-semibold text-zinc-800 cursor-pointer"
                    >
                      <Star className="size-3.5 text-amber-500" />
                      {(order as any)?.partnerReviewed ? t("Rated", "Rated") : t("Rate Order", "Rate Order")}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void navigate({
                          to: partnerRoutes.help,
                          search: { orderCode: order.code, orderId: order.id } as any,
                        })
                      }
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 py-2 px-2.5 text-xs font-semibold text-rose-600 cursor-pointer"
                    >
                      <HelpCircle className="size-3.5" />
                      {t("Order Help", "Order Help")}
                    </button>
                  </div>
                </section>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Sticky Action Bar for Active Orders */}
        {order && !isOrderCancelled && !isCompletedStage ? (
          <div className="fixed bottom-0 inset-x-0 z-40 border-t border-zinc-200 bg-white/95 backdrop-blur-md px-4 py-3 shadow-sm">
            <div className="mx-auto max-w-6xl">
              <OrderActionBar
                order={order}
                size="compact"
                onAction={(actionId) => handleDetailsAction(order, actionId)}
                busyAction={busy?.orderId === order.id ? busy.actionId : null}
              />
            </div>
          </div>
        ) : null}
      </div>

      {/* Expanded Live Rider Tracking Modal */}
      {showRiderLocationModal && order ? (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowRiderLocationModal(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100">
              <div>
                <h3 className="text-sm font-bold text-zinc-950">{t("Captain GPS Tracking", "Captain GPS Tracking")}</h3>
                <p className="text-[11px] text-zinc-500">{t("Order", "Order")} #{order.code}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowRiderLocationModal(false)}
                aria-label={t("Close", "Close")}
                className="flex size-8 items-center justify-center rounded-lg border border-zinc-200 text-zinc-500 hover:text-zinc-900 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            {hasRiderCoords ? (
              <div className="h-56 w-full overflow-hidden rounded-xl border border-zinc-200">
                <GoogleMapView
                  className="h-full w-full"
                  interactive={true}
                  zoom={15}
                  center={{ latitude: rLat, longitude: rLng, label: t("Captain", "Captain"), tone: "primary" }}
                  markers={[{ id: "rider", latitude: rLat, longitude: rLng, label: riderName || t("Captain", "Captain"), tone: "primary" }]}
                />
              </div>
            ) : (
              <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-6 text-center space-y-1.5">
                <MapPin className="size-6 text-zinc-400 mx-auto" />
                <p className="text-xs font-bold text-zinc-800">{t("Waiting for Captain GPS signal", "Waiting for Captain GPS signal")}</p>
                <p className="text-[11px] text-zinc-500">
                  {t("Live coordinates appear automatically once the Captain starts navigation.", "Live coordinates appear automatically once the Captain starts navigation.")}
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowRiderLocationModal(false)}
              className="w-full rounded-full bg-[#16A34A] hover:bg-emerald-700 py-2.5 text-xs font-bold text-white cursor-pointer"
            >
              {t("Close", "Close")}
            </button>
          </div>
        </div>
      ) : null}

      {showInvoiceSheet && order ? (
        <InvoiceSheet order={order} onClose={() => setShowInvoiceSheet(false)} />
      ) : null}

      {sheetNode}
      {overlay}

      {order ? (
        <PartnerReviewModal
          isOpen={showReviewModal}
          onClose={() => setShowReviewModal(false)}
          orderId={order.id}
          orderCode={order.code}
          customerName={
            getDisplayCustomerName(order.customerName) === "QuickPress Customer"
              ? t("QuickPress Customer", "QuickPress Customer")
              : getDisplayCustomerName(order.customerName)
          }
          riderName={riderName || t("Delivery Captain", "Delivery Captain")}
          onSuccess={() => {
            if (matchedOrder) (matchedOrder as any).partnerReviewed = true;
            if (fetchedOrder) (fetchedOrder as any).partnerReviewed = true;
          }}
        />
      ) : null}

      {order && isDefectModalOpen ? (
        <PrewashDefectModal
          isOpen={isDefectModalOpen}
          onClose={() => setIsDefectModalOpen(false)}
          orderId={order.id}
          orderCode={order.code}
          availableItems={items.map((it) => ({ id: it.id, name: it.name }))}
          onDefectReported={(newDefect) => {
            setFetchedOrder((prev) =>
              prev
                ? {
                  ...prev,
                  hasDefectsReported: true,
                  garmentDefects: [...(prev.garmentDefects || []), newDefect],
                }
                : prev
            );
          }}
        />
      ) : null}

      {viewingPhotoUrl ? (
        <div
          onClick={() => setViewingPhotoUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-2xl max-h-[90vh] overflow-hidden rounded-2xl bg-zinc-900 border border-zinc-700 p-2"
          >
            <button
              type="button"
              onClick={() => setViewingPhotoUrl(null)}
              aria-label={t("Close photo", "Close photo")}
              className="absolute top-3 right-3 z-10 flex size-8 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black cursor-pointer"
            >
              <X className="size-4" />
            </button>
            <img
              src={viewingPhotoUrl}
              alt={t("Pre-wash defect evidence", "Pre-wash defect evidence")}
              className="max-h-[82vh] w-auto object-contain mx-auto rounded-xl"
            />
          </div>
        </div>
      ) : null}

      {order && ownFleetModalMode ? (
        <OwnFleetOrderModal
          isOpen={Boolean(ownFleetModalMode)}
          mode={ownFleetModalMode}
          orderId={order.id}
          orderCode={order.code}
          customerName={order.customerName}
          paymentMode={order.paymentMode}
          amount={charges.total || order.amount}
          initialRiderName={riderName || undefined}
          initialRiderPhone={riderPhone || undefined}
          onClose={() => setOwnFleetModalMode(null)}
          onConfirmPickup={async (id, payload) => {
            await ownFleetPickup(id, payload);
            await loadRemoteOrder();
          }}
          onConfirmDispatch={async (id, payload) => {
            await ownFleetOutForDelivery(id, payload);
            await loadRemoteOrder();
          }}
          onConfirmDeliver={async (id, payload) => {
            await ownFleetDeliver(id, payload);
            await loadRemoteOrder();
          }}
        />
      ) : null}

      <Toaster />
    </PartnerLayout>
  );
}

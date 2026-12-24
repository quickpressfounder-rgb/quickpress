import { Link, useNavigate } from "@tanstack/react-router";
import {
  Bike,
  ChevronDown,
  Clock,
  FileText,
  IndianRupee,
  Loader2,
  MapPin,
  MoreVertical,
  Package,
  Phone,
  Printer,
  Shirt,
  Star,
  Timer,
  Wallet,
  Zap,
} from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import {
  getPartnerOrderStatusLabel,
  STAGE_TONE,
  formatOrderPlacedTime,
  type ManagedOrder,
  type PaymentStatus,
} from "../../data/partner-orders-mock";
import { partnerRoutes } from "../../navigation/partner-routes";
import { usePartnerOrders } from "../../context/PartnerOrdersContext";
import {
  GarmentSummaryChips,
  OrderSlaAcceptanceTimer,
  DirectContactActions,
  CardStoreDispatchCode,
  PrintBagTagButton,
} from "./OrderQuickTools";
import { OrderActionBar } from "./OrderActionBar";
import type { OrderActionId } from "./order-actions";

import { NeedMoreTimeModal } from "./NeedMoreTimeModal";
import { OwnFleetOrderModal, type OwnFleetModalMode } from "./OwnFleetOrderModal";
import { printThermalOrderTag } from "../../lib/thermal-printer";
import { useLanguage } from "../../lib/i18n";

const PAYMENT_TONE: Record<PaymentStatus, string> = {
  paid: "bg-secondary/10 text-brand-green-dark",
  pending: "bg-primary/15 text-brand-dark",
  refunded: "bg-muted text-muted-foreground",
};

const PAYMENT_LABEL: Record<PaymentStatus, string> = {
  paid: "Paid",
  pending: "Payment pending",
  refunded: "Refunded",
};

export const OrderStatusBadge = React.memo(function OrderStatusBadge({ order }: { order: ManagedOrder }) {
  const { t } = useLanguage();
  const toneKey = (order?.canonicalStatus || order?.stage || "new").toLowerCase();
  const tone = STAGE_TONE[toneKey] || STAGE_TONE[order?.stage || "new"] || "bg-primary/15 text-brand-dark";
  const label = getPartnerOrderStatusLabel(order);
  return (
    <span
      className={`shrink-0 rounded-full px-2.5 py-1 text-[0.62rem] font-bold uppercase tracking-wider transition-colors duration-500 ${tone}`}
    >
      {t(label, label)}
    </span>
  );
});

/** Expandable order card with 120 FPS React.memo and CSS containment */
export const OrderCard = React.memo(function OrderCard({
  order,
  index = 0,
  onAction,
  busyAction,
}: {
  order: ManagedOrder;
  index?: number;
  onAction: (order: ManagedOrder, actionId: OrderActionId) => void;
  busyAction?: OrderActionId | null;
}) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [showNeedMoreTime, setShowNeedMoreTime] = useState(false);
  const [ownFleetModalMode, setOwnFleetModalMode] = useState<OwnFleetModalMode | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const {
    extendOrderTime,
    confirmHandover,
    confirmedHandoverIds,
    ownFleetPickup,
    ownFleetOutForDelivery,
    ownFleetDeliver,
  } = usePartnerOrders();

  const rawStatus = String((order as any).status || (order as any).canonicalStatus || "").toLowerCase().trim();
  const isCancelled = Boolean(
    order.stage === "cancelled" ||
    (order.stage as string) === "refunded" ||
    (order.stage as string) === "rejected" ||
    rawStatus === "cancelled" ||
    rawStatus === "rejected" ||
    rawStatus === "store_rejected" ||
    rawStatus === "refunded" ||
    Boolean(order.cancelReason)
  );
  const isNew = !isCancelled && order.stage === "new";
  const isAccepted = !isCancelled && order.stage === "accepted";
  const isPicked = !isCancelled && (
    order.stage === "picked" ||
    rawStatus === "picked" ||
    rawStatus === "picked_up" ||
    rawStatus === "pickup_otp_verified" ||
    rawStatus === "in_transit_to_store"
  );
  const isProcessing = !isCancelled && (order.stage === "processing" || order.stage === "washing" || order.stage === "ironing" || order.stage === "dry_cleaning");
  const isReady = !isCancelled && (order.stage === "ready" || (order.stage as string) === "ready_for_delivery");
  const isOutForDelivery = !isCancelled && ((order.stage as string) === "out_for_delivery" || (order.stage as string) === "dispatch_otp_verified" || (order.stage as string) === "dispatched");
  const isDelivered = !isCancelled && ((order.stage as string) === "delivered" || (order.stage as string) === "delivery_otp_verified" || order.stage === "completed" || rawStatus === "delivered");
  const isOwnFleet = Boolean(order.usesOwnRiders || order.deliveryFleetMode === "partner_own_fleet");

  // Real Order Handover Lifecycle:
  const isRiderHandedOver = Boolean(
    order.stage === "at_partner" ||
    rawStatus === "at_partner" ||
    rawStatus === "at_store" ||
    rawStatus === "store_received" ||
    rawStatus === "store_drop_confirmed" ||
    (order as any).riderHandoverInitiated === true ||
    Boolean((order as any).droppedAtPartnerAt || (order as any).droppedAtStoreAt) ||
    (order as any).custody === "partner" ||
    (order as any).custody === "partner_store"
  );

  const isPartnerHandoverConfirmed = Boolean(
    (order as any).partnerHandoverConfirmed ||
    confirmedHandoverIds?.has(order.id) ||
    rawStatus === "store_received"
  );

  // Only allow pre-processing handover / start-processing actions before washing actually starts.
  const isPastStoreIntake = isProcessing || isReady || isOutForDelivery || isDelivered || isCancelled;

  // If order is accepted, pickup pending, or picked up by rider, but rider has not yet dropped clothes at store:
  const isAwaitingCaptainDrop = !isPastStoreIntake && (isAccepted || order.stage === "pickup_pending" || isPicked) && !isRiderHandedOver;

  // If rider has dropped clothes at store, but partner hasn't confirmed handover yet:
  const isReadyToConfirmHandover = !isPastStoreIntake && isRiderHandedOver && !isPartnerHandoverConfirmed;

  // If clothes are confirmed received by partner store:
  const isReadyToStartProcessing = !isPastStoreIntake && ((isRiderHandedOver && isPartnerHandoverConfirmed) || (order.stage === "at_partner" && isPartnerHandoverConfirmed));

  // Calculate live prep countdown based on expectedReadyAt / estimatedReadyAt or prepTimeMinutes
  const readyAtIso = (order as any).expectedReadyAt || order.estimatedReadyAt;
  const computeInitialCountdown = () => {
    if (readyAtIso) {
      const diffSecs = Math.floor((new Date(readyAtIso).getTime() - Date.now()) / 1000);
      if (Number.isFinite(diffSecs)) return Math.max(0, diffSecs);
    }
    const mins = Number((order as any).processingEstimateMinutes || order.prepTimeMinutes || 120);
    return mins * 60;
  };

  const [countdown, setCountdown] = useState<number>(computeInitialCountdown);

  useEffect(() => {
    setCountdown(computeInitialCountdown());
  }, [readyAtIso, (order as any).processingEstimateMinutes, order.prepTimeMinutes]);

  // Close kebab dropdown on outside click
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

  // Live Prep Countdown
  useEffect(() => {
    if (!isProcessing) return;
    const interval = setInterval(() => {
      setCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [isProcessing]);

  const formatPrepTime = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const remSecs = secs % 60;
    return `${mins}:${remSecs < 10 ? "0" : ""}${remSecs}`;
  };

  const placedInfo = formatOrderPlacedTime((order as any).placedAt || (order as any).placedAtRaw || order.placedAt);
  const repeatCount = ((order as any).customerRepeatCount || (order.customerRating > 4.5 ? 4 : 2));

  // Rider info
  const rawRider = order.assignedRider || (order as any).rider;
  const riderName = typeof rawRider === "object" ? rawRider?.name : typeof rawRider === "string" ? rawRider : null;

  // Primary Action Button Handler
  const handlePrimaryClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isCancelled) {
      onAction(order, "view_reason");
    } else if (isNew) {
      onAction(order, "accept");
    } else if (isAwaitingCaptainDrop) {
      if (isOwnFleet) {
        setOwnFleetModalMode("pickup");
        return;
      }
      toast.info(
        riderName
          ? `${t("Clothes are with Captain", "Clothes are with Captain")} ${riderName}. ${t("Awaiting store handover.", "Awaiting store handover.")}`
          : t("Captain is picking up clothes. Awaiting handover.", "Captain is picking up clothes. Awaiting handover.")
      );
    } else if (isReadyToConfirmHandover) {
      void confirmHandover(order.id);
    } else if (isReadyToStartProcessing || isAccepted) {
      onAction(order, "start_washing");
    } else if (isProcessing) {
      onAction(order, "mark_ready");
    } else if (isOwnFleet && isReady) {
      setOwnFleetModalMode("dispatch");
    } else if (isOwnFleet && isOutForDelivery) {
      setOwnFleetModalMode("deliver");
    } else {
      navigate({ to: partnerRoutes.orderDetails, params: { orderId: order.id } });
    }
  };

  return (
    <article
      onClick={() => navigate({ to: partnerRoutes.orderDetails, params: { orderId: order.id } })}
      className="contain-render relative overflow-hidden rounded-2xl border border-zinc-200/90 bg-white p-4 sm:p-5 shadow-xs transition-all duration-200 hover:border-zinc-300 hover:shadow-sm cursor-pointer select-none"
      style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}
    >
      {/* ========================================================================= */}
      {/* 1. TOP HEADER: ID: 4002 · 8:03 PM · ⋮                                      */}
      {/* ========================================================================= */}
      <div className="flex items-center justify-between">
        <h3 className="text-base font-black tracking-tight text-zinc-950">
          ID: {order.code || order.id.slice(-4)}
        </h3>

        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-zinc-600">
            {placedInfo.time || "8:03 PM"}
          </span>

          {/* Kebab 3-Dots Action Dropdown */}
          <div className="relative" ref={menuRef} onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              className="flex size-7 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950 transition-colors cursor-pointer"
              title={t("More Actions", "More Actions")}
            >
              <MoreVertical className="size-4.5" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 top-full mt-1 w-48 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xl z-30 text-xs animate-in fade-in duration-100">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate({ to: partnerRoutes.orderDetails, params: { orderId: order.id } });
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-bold text-zinc-800 hover:bg-zinc-100 transition-colors cursor-pointer"
                >
                  <FileText className="size-3.5 text-zinc-500" />
                  <span>{t("View Details", "View Details")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    if (order.customerPhone) {
                      window.open(`tel:${order.customerPhone.replace(/\s/g, "")}`);
                    }
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-bold text-zinc-800 hover:bg-zinc-100 transition-colors cursor-pointer"
                >
                  <Phone className="size-3.5 text-emerald-600" />
                  <span>{t("Call Customer", "Call Customer")}</span>
                </button>
                <div className="my-1 border-t border-zinc-100" />
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    printThermalOrderTag({
                      id: order.id,
                      code: order.code,
                      customerName: order.customerName || t("QuickPress Customer", "QuickPress Customer"),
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
                    toast.success(`${t("Printing Bag Tag for Order", "Printing Bag Tag for Order")} #${order.code}`);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-bold text-zinc-800 hover:bg-zinc-100 transition-colors cursor-pointer"
                >
                  <Printer className="size-3.5 text-zinc-500" />
                  <span>{t("Print Bag Tag", "Print Bag Tag")}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. SUB-ROW: [PREPARING] pill · 4th order by Raj                           */}
      {/* ========================================================================= */}
      <div className="mt-1 flex items-center gap-2.5">
        <span
          className={`rounded px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-white ${isCancelled
            ? "bg-rose-600"
            : isNew
              ? "bg-blue-600"
              : isProcessing
                ? "bg-[#5B63D3]"
                : isReady
                  ? "bg-emerald-600"
                  : isOutForDelivery
                    ? "bg-blue-600"
                    : isDelivered
                      ? "bg-emerald-600"
                      : "bg-[#5B63D3]"
            }`}
        >
          {isCancelled
            ? t("Cancelled", "Cancelled")
            : t(getPartnerOrderStatusLabel(order), getPartnerOrderStatusLabel(order))}
        </span>

        <span className="text-xs font-bold text-[#0284c7]">
          {repeatCount}{t("th order by", "th order by")} {order.customerName}
        </span>
      </div>

      <div className="my-3 border-t border-zinc-100" />

      {/* ========================================================================= */}
      {/* 3. SPECIAL INSTRUCTIONS: () Don't send cutlery, tissues and straws      */}
      {/* ========================================================================= */}
      <div className="rounded-lg border border-rose-300 bg-rose-50/25 px-2.5 py-1.5 flex items-center gap-2 text-xs font-medium text-rose-700">
        <Shirt className="size-3.5 shrink-0 text-rose-600" />
        <span className="truncate">
          {order.specialInstructions || t("Handle with care · Fold neatly & pack in eco-friendly laundry bag", "Handle with care · Fold neatly & pack in eco-friendly laundry bag")}
        </span>
      </div>

      {/* ========================================================================= */}
      {/* 4. ITEMIZED ITEMS LIST: ⊡ 1 x Dal Makhani  ₹200.00                       */}
      {/* ========================================================================= */}
      <div className="mt-3.5 space-y-2.5">
        {order.items && order.items.length > 0 ? (
          order.items.slice(0, 4).map((item, idx) => (
            <div key={idx} className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 min-w-0">
                {/* Green Veg-food style pristine care square icon */}
                <div className="flex size-3.5 shrink-0 items-center justify-center rounded-[2px] border border-emerald-600 p-[1.5px]">
                  <div className="size-1.5 rounded-full bg-emerald-600" />
                </div>
                <span className="font-bold text-zinc-900 truncate">
                  {item.qty || 1} x {t(item.name, item.name)}
                </span>
              </div>
              <span className="shrink-0 font-bold text-zinc-900 font-mono">
                ₹{((item.price || 50) * (item.qty || 1)).toFixed(2)}
              </span>
            </div>
          ))
        ) : (
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex size-3.5 shrink-0 items-center justify-center rounded-[2px] border border-emerald-600 p-[1.5px]">
                <div className="size-1.5 rounded-full bg-emerald-600" />
              </div>
              <span className="font-bold text-zinc-900">
                {order.itemCount || 3} x {t("Garments (Wash & Fold)", "Garments (Wash & Fold)")}
              </span>
            </div>
            <span className="shrink-0 font-bold text-zinc-900 font-mono">
              ₹{order.amount.toFixed(2)}
            </span>
          </div>
        )}
      </div>

      <div className="my-3 border-t border-zinc-100" />

      {/* ========================================================================= */}
      {/* 5. BILL & PAYMENT ROW: Total bill [PAID]  ₹400.50                         */}
      {/* ========================================================================= */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-zinc-700 border-b border-dashed border-zinc-400 pb-0.5">
            {t("Total bill", "Total bill")}
          </span>
          <span className="rounded border border-teal-500 bg-teal-50/50 px-1.5 py-0.2 text-[10px] font-black uppercase tracking-wider text-teal-700">
            {order.paymentMode === "cod" ? t("COD", "COD") : t("PAID", "PAID")}
          </span>
        </div>

        <span className="text-base font-black text-zinc-950 font-mono tracking-tight">
          ₹{order.amount.toFixed(2)}
        </span>
      </div>

      {/* ========================================================================= */}
      {/* 6. RIDER / CAPTAIN CARD (Image 4): Photo, Name, Status, OTP & Call Button */}
      {/* ========================================================================= */}
      {riderName ? (
        <div className="mt-3.5 flex items-center justify-between rounded-xl border border-zinc-200 bg-zinc-50/90 p-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="size-10 rounded-full overflow-hidden border border-zinc-200 bg-zinc-200 shrink-0 flex items-center justify-center">
              <img
                src={(rawRider as any)?.avatar || "/images/rider-default.jpg"}
                alt={riderName}
                className="w-full h-full object-cover"
                onError={(e) => {
                  (e.currentTarget as HTMLElement).style.display = "none";
                }}
              />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-zinc-900 truncate">
                {riderName} {isReady ? t("is waiting at store", "is waiting at store") : t("is on the way", "is on the way")}
              </p>
              {Boolean((order as any).pickupOtp) && !isReady && !isOutForDelivery && !isDelivered && (
                <span className="inline-block mt-0.5 text-[11px] font-black text-emerald-800 bg-emerald-100/80 px-2 py-0.5 rounded">
                  {t("Pickup OTP:", "Pickup OTP:")} {(order as any).pickupOtp}
                </span>
              )}
            </div>
          </div>

          {/* Call Rider Button */}
          {Boolean((rawRider as any)?.phone || order.riderPhone) && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const phone = (rawRider as any)?.phone || order.riderPhone || "";
                if (phone) {
                  window.open(`tel:${phone.replace(/\s/g, "")}`);
                }
              }}
              className="flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-black text-zinc-800 shadow-2xs hover:bg-zinc-50 active:scale-95 transition-all cursor-pointer shrink-0"
            >
              <Phone className="size-3.5 text-zinc-700" />
              <span>{t("Call", "Call")}</span>
            </button>
          )}
        </div>
      ) : !isCancelled && !isDelivered ? (
        <div className="mt-3.5 flex items-center gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50/80 px-3 py-2.5 text-xs text-zinc-700 font-medium">
          <Bike className="size-4 shrink-0 text-zinc-600" />
          <span className="truncate font-semibold text-zinc-800">
            {isOwnFleet
              ? t("Store's own delivery fleet · OTP verified pickup & drop", "Store's own delivery fleet · OTP verified pickup & drop")
              : t("Assigning delivery captain soon", "Assigning delivery captain soon")}
          </span>
        </div>
      ) : null}

      {/* Inline 4-Digit Store Dispatch Code Display when Packed & Ready (Captain enters this code) */}
      {isReady && !isOwnFleet && (
        <CardStoreDispatchCode
          orderCode={order.code}
          dispatchOtp={(order as any).dispatchOtp}
        />
      )}

      {/* ========================================================================= */}
      {/* 7. ACTION ROW (Hidden on Out for Delivery for QuickPress Fleet)          */}
      {/* ========================================================================= */}
      {(!isOutForDelivery || isOwnFleet) && (
        <div className="mt-3.5 flex items-center gap-2">
          {isNew ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAction(order, "reject");
              }}
              className="px-3.5 py-3 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-black text-rose-700 active:scale-[0.98] transition-all cursor-pointer shrink-0"
            >
              {t("Decline", "Decline")}
            </button>
          ) : null}
          <button
            type="button"
            onClick={handlePrimaryClick}
            disabled={busyAction !== null || (isAwaitingCaptainDrop && !isOwnFleet)}
            className={`flex-1 py-3 rounded-xl text-center text-sm font-black text-white shadow-md transition-all active:scale-[0.98] flex items-center justify-center gap-2 ${isCancelled
              ? "bg-rose-600 hover:bg-rose-700 cursor-pointer"
              : isNew
                ? "bg-blue-600 hover:bg-blue-700 cursor-pointer"
                : isDelivered
                  ? "bg-emerald-600 hover:bg-emerald-700 cursor-pointer"
                  : isAwaitingCaptainDrop
                    ? isOwnFleet
                      ? "bg-zinc-950 hover:bg-zinc-800 cursor-pointer"
                      : "bg-amber-600/90 border border-amber-500 cursor-not-allowed text-white shadow-none"
                    : isReadyToConfirmHandover
                      ? "bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-500/30 cursor-pointer"
                      : isReadyToStartProcessing
                        ? "bg-[#1D4ED8] hover:bg-[#1E40AF] cursor-pointer"
                        : isProcessing
                          ? "bg-[#1D4ED8] hover:bg-[#1E40AF] cursor-pointer"
                          : isReady || (isOwnFleet && isOutForDelivery)
                            ? "bg-emerald-600 hover:bg-emerald-700 cursor-pointer"
                            : "bg-zinc-900 hover:bg-zinc-800 cursor-pointer"
              }`}
          >
            {busyAction ? (
              <span className="flex items-center justify-center gap-1.5">
                <Loader2 className="size-4 animate-spin shrink-0" />
                <span>{t("Updating order...", "Updating order...")}</span>
              </span>
            ) : isCancelled ? (
              <span>{t("Cancelled", "Cancelled")}</span>
            ) : isNew ? (
              <span>{t("Accept Order", "Accept Order")}</span>
            ) : isDelivered ? (
              <span>{t("Delivered ✓", "Delivered ✓")}</span>
            ) : isAwaitingCaptainDrop ? (
              isOwnFleet ? (
                <span>{t("Verify Pickup (OTP)", "Verify Pickup (OTP)")}</span>
              ) : (
                <span className="flex items-center gap-1.5 text-xs font-bold truncate px-1">
                  <Bike className="size-4 shrink-0 text-white" />
                  <span className="truncate">
                    {isPicked
                      ? riderName
                        ? `${t("Captain", "Captain")} ${riderName} ${t("Picked Up · En Route to Store", "Picked Up · En Route to Store")}`
                        : t("Clothes Picked Up · En Route to Store", "Clothes Picked Up · En Route to Store")
                      : riderName
                        ? `${t("Captain", "Captain")} ${riderName} ${t("En Route · Awaiting Store Drop", "En Route · Awaiting Store Drop")}`
                        : t("Assigning Captain · Awaiting Store Drop", "Assigning Captain · Awaiting Store Drop")}
                  </span>
                </span>
              )
            ) : isReadyToConfirmHandover ? (
              <span className="flex items-center gap-1.5">
                <Package className="size-4 shrink-0" />
                <span>{t("Confirm Handover from Captain", "Confirm Handover from Captain")}</span>
              </span>
            ) : isReadyToStartProcessing ? (
              <span>{t("Start Processing", "Start Processing")}</span>
            ) : isProcessing ? (
              <span>{t("Order ready", "Order ready")} ({formatPrepTime(countdown)})</span>
            ) : isReady ? (
              <span>
                {isOwnFleet
                  ? t("Send Store Rider", "Send Store Rider")
                  : t("View Details & Dispatch", "View Details & Dispatch")}
              </span>
            ) : isOwnFleet && isOutForDelivery ? (
              <span>{t("Verify Delivery (OTP)", "Verify Delivery (OTP)")}</span>
            ) : (
              <span>{t("View Details", "View Details")}</span>
            )}
          </button>

          {/* Need more time button (only during active processing) */}
          {isProcessing && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowNeedMoreTime(true);
              }}
              className="flex items-center gap-1.5 px-3 py-3 rounded-xl border border-blue-200 bg-blue-50 text-blue-700 text-xs font-black hover:bg-blue-100 active:scale-95 transition-all cursor-pointer shrink-0"
              title={t("Request extra prep time", "Request extra prep time")}
            >
              <Clock className="size-3.5 text-blue-600" />
              <span className="hidden sm:inline">{t("+ Time", "+ Time")}</span>
            </button>
          )}
        </div>
      )}

      {/* Need More Time Modal (Image 5) */}
      <NeedMoreTimeModal
        isOpen={showNeedMoreTime}
        orderId={order.id}
        orderCode={order.code}
        onClose={() => setShowNeedMoreTime(false)}
        onAddTime={async (additionalMinutes) => {
          await extendOrderTime(order.id, additionalMinutes);
          toast.success(
            t("Added +{mins} mins prep time for Order #{code}", {
              mins: additionalMinutes,
              code: order.code || order.id.slice(-4),
            }, `Added +${additionalMinutes} mins prep time for Order #${order.code || order.id.slice(-4)}`)
          );
        }}
      />

      {ownFleetModalMode ? (
        <div onClick={(e) => e.stopPropagation()}>
          <OwnFleetOrderModal
            isOpen={Boolean(ownFleetModalMode)}
            mode={ownFleetModalMode}
            orderId={order.id}
            orderCode={order.code}
            customerName={order.customerName}
            paymentMode={order.paymentMode}
            amount={order.amount}
            initialRiderName={riderName || undefined}
            onClose={() => setOwnFleetModalMode(null)}
            onConfirmPickup={async (id, payload) => {
              await ownFleetPickup(id, payload);
            }}
            onConfirmDispatch={async (id, payload) => {
              await ownFleetOutForDelivery(id, payload);
            }}
            onConfirmDeliver={async (id, payload) => {
              await ownFleetDeliver(id, payload);
            }}
          />
        </div>
      ) : null}
    </article>
  );
});

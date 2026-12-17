import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Bike,
  CheckCircle2,
  Clock,
  Headphones,
  MapPin,
  MessageCircle,
  Package,
  Phone,
  RefreshCw,
  Shirt,
  Star,
  Store,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { getUnifiedStatusLabel } from "@/shared/types/order";
import { triggerHaptic } from "../../lib/captain-audio";
import { useLanguage } from "../../lib/i18n";
import { CaptainReviewModal } from "../dashboard/CaptainReviewModal";
import { CaptainSupportModal } from "../support/CaptainSupportModal";
import { RiderUnableToDeliverModal } from "../orders/RiderUnableToDeliverModal";

export interface WaitingDetailOrder {
  orderId: string;
  orderCode: string;
  partnerName: string;
  partnerAddress?: string;
  partnerPhone?: string;
  customerName?: string;
  customerPhone?: string;
  dropAddress?: string;
  status: string;
  pickupPayout?: number;
  garmentsCount?: number;
  processingStartedAt: string;
  estimatedReadyAt?: string;
  processingEstimateMinutes?: number;
  rawOrder?: any;
}

interface RiderWaitingOrderDetailModalProps {
  isOpen: boolean;
  order: WaitingDetailOrder | null;
  onClose: () => void;
  onOpenDeliveryHud: (order: WaitingDetailOrder) => void;
  onRefreshStatus: () => Promise<void>;
  onTripReassigned?: (orderId: string) => void;
}

function formatClock(secs: number): string {
  const safe = Math.max(0, Math.floor(secs));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const rem = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export function RiderWaitingOrderDetailModal({
  isOpen,
  order,
  onClose,
  onOpenDeliveryHud,
  onRefreshStatus,
  onTripReassigned,
}: RiderWaitingOrderDetailModalProps) {
  const { t } = useLanguage();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [showUnableModal, setShowUnableModal] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [isOpen]);

  if (!isOpen || !order) return null;

  const raw = order.rawOrder || {};
  const statusStr = String(raw.canonicalStatus || order.status || "").toLowerCase();
  const isReadyOrDelivery = [
    "ready_for_delivery",
    "ready",
    "delivery_rider_assigning",
    "delivery_rider_assigned",
    "delivery_rider_2_assigned",
    "delivery_rider_accepted",
    "dispatch_otp_pending",
    "dispatch_otp_verified",
    "out_for_delivery",
    "arrived_at_customer",
    "delivery_otp_pending",
  ].includes(statusStr);
  const isOutForDelivery = [
    "dispatch_otp_verified",
    "out_for_delivery",
    "arrived_at_customer",
    "delivery_otp_pending",
  ].includes(statusStr);

  const estMins = Number(order.processingEstimateMinutes || raw.processingEstimateMinutes || 120);
  const totalSecs = Math.max(60, estMins * 60);
  const targetMs = order.estimatedReadyAt
    ? new Date(order.estimatedReadyAt).getTime()
    : new Date(order.processingStartedAt || nowMs).getTime() + totalSecs * 1000;
  const remainingSecs = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  const progressPct = Math.min(
    100,
    Math.max(5, Math.round(((totalSecs - remainingSecs) / totalSecs) * 100))
  );

  const partnerPhone = String(
    order.partnerPhone ||
      raw.partnerPhone ||
      raw.partner?.phone ||
      raw.storePhone ||
      ""
  ).trim();
  const partnerCoords = raw.partnerCoords || raw.partnerLocation || null;
  const bagTag = String(
    raw.bagTag || raw.bag_tag || raw.garmentVerification?.doorstepPickup?.bagTag || ""
  ).trim();
  const items: any[] = Array.isArray(raw.items) ? raw.items : [];
  const totalPieces =
    items.reduce((sum, it) => sum + Number(it?.qty || it?.quantity || 1), 0) ||
    Number(order.garmentsCount || raw.garmentsCount || 0) ||
    1;
  const payoutAmount = Number(
    raw.roundTripTotalFare || raw.estimatedEarning || raw.fare || order.pickupPayout || 40
  );
  const orderBillAmount = Number(
    raw.payableAmount ?? raw.grandTotal ?? raw.totalAmount ?? raw.amount ?? 0
  );
  const paymentMode = String(raw.paymentMode || raw.payment?.mode || "cod").toUpperCase();

  const handleCallPartner = () => {
    triggerHaptic(25);
    const digits = partnerPhone.replace(/\D/g, "");
    if (!digits) {
      toast.error(t("Partner phone number is unavailable. Tap Support for help."));
      return;
    }
    const clean = digits.length === 10 ? `+91${digits}` : `+${digits}`;
    window.open(`tel:${clean}`, "_self");
  };

  const handleMessagePartner = () => {
    triggerHaptic(25);
    const digits = partnerPhone.replace(/\D/g, "");
    if (!digits) {
      toast.error(t("Partner contact number is unavailable for messaging."));
      return;
    }
    const waDigits = digits.length === 10 ? `91${digits}` : digits;
    const msg = t(
      "Namaste {storeName}, QuickPress Captain here for Order #{code}. Checking pickup/ready status.",
      { storeName: order.partnerName, code: order.orderCode }
    );
    window.open(`https://wa.me/${waDigits}?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
  };

  const handleManualRefresh = async () => {
    triggerHaptic(20);
    setIsRefreshing(true);
    try {
      await onRefreshStatus();
      toast.success(t("Order status synced."));
    } catch {
      toast.error(t("Could not refresh order right now."));
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex flex-col bg-[#F8FAFC] text-slate-950 select-none overflow-y-auto">
        {/* Clean Sticky Daylight Header */}
        <header
          className="sticky top-0 z-20 bg-white border-b border-[#DDE5ED] px-4 pb-3 flex items-center justify-between gap-3"
          style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 12px), 48px)" }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label={t("Close order details")}
              className="size-9 rounded-full border border-[#DDE5ED] bg-white hover:bg-slate-50 flex items-center justify-center shrink-0 active:scale-95 transition-all cursor-pointer"
            >
              <X className="size-4.5 text-slate-900" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold text-[#0C0C0C] tabular-nums">
                  #{order.orderCode}
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[#048A4C] text-[10px] font-bold uppercase tracking-wider truncate">
                  {t(getUnifiedStatusLabel(statusStr, raw.canonicalStatus, raw.statusLabel))}
                </span>
              </div>
              <p className="text-[11px] font-medium text-slate-500 truncate">
                {order.partnerName}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowSupportModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#DDE5ED] bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 shrink-0 cursor-pointer"
          >
            <Headphones className="size-3.5 text-[#05AC5F]" />
            <span>{t("Support")}</span>
          </button>
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 px-4 py-4 space-y-3.5 max-w-md w-full mx-auto pb-28">
          {/* 1. Live Timer / Ready Action Banner */}
          {isReadyOrDelivery ? (
            <div className="rounded-3xl bg-white border border-[#05AC5F]/40 p-4 space-y-3 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="size-9 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-[#05AC5F]">
                    <Bike className="size-4.5" />
                  </div>
                  <div>
                    <p className="text-xs font-extrabold text-[#0C0C0C]">
                      {isOutForDelivery
                        ? t("Out for Customer Delivery")
                        : t("Order Packed & Ready at Store")}
                    </p>
                    <p className="text-[11px] text-slate-600">
                      {isOutForDelivery
                        ? t("Navigate to customer & collect payment / Delivery OTP")
                        : t("Collect clothes from Partner & enter 4-digit Dispatch Code")}
                    </p>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onOpenDeliveryHud(order)}
                className="w-full h-12 rounded-2xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
              >
                <span>
                  {isOutForDelivery
                    ? t("Open Customer Delivery →")
                    : t("Enter Dispatch Code & Start Delivery →")}
                </span>
              </button>
            </div>
          ) : (
            <div className="rounded-3xl bg-white border border-[#DDE5ED] p-4 space-y-3 shadow-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Clock className="size-4 text-[#05AC5F]" />
                  <span className="text-xs font-bold text-slate-700">
                    {t("Store Processing Timer")}
                  </span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-[10px] font-bold text-slate-700">
                  {t("{mins} min SLA", { mins: estMins })}
                </span>
              </div>

              <div className="flex items-baseline justify-between">
                <span className="font-mono text-3xl font-extrabold text-[#0C0C0C] tabular-nums">
                  {formatClock(remainingSecs)}
                </span>
                <span className="text-xs font-semibold text-slate-500">
                  {remainingSecs > 0 ? t("Remaining") : t("Ready Soon")}
                </span>
              </div>

              <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#05AC5F] transition-all duration-700"
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] text-slate-500">
                  {t("Trip remains active here until Customer Delivery completes.")}
                </span>
                <button
                  type="button"
                  disabled={isRefreshing}
                  onClick={handleManualRefresh}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#048A4C] hover:underline shrink-0 ml-2 cursor-pointer"
                >
                  <RefreshCw className={`size-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
                  <span>{t("Refresh")}</span>
                </button>
              </div>
            </div>
          )}

          {/* 2. Partner Store Card + Direct Call & Open Message */}
          <div className="rounded-3xl bg-white border border-[#DDE5ED] p-4 space-y-3 shadow-xs">
            <div className="flex items-start gap-2.5">
              <div className="size-9 rounded-2xl bg-slate-50 border border-[#DDE5ED] flex items-center justify-center shrink-0">
                <Store className="size-4.5 text-slate-800" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                  {t("Partner Laundry Store")}
                </span>
                <p className="text-sm font-bold text-[#0C0C0C] truncate">{order.partnerName}</p>
                <p className="text-xs text-slate-600 mt-0.5 leading-snug">
                  {order.partnerAddress || t("Partner Hub")}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleCallPartner}
                className="h-11 rounded-2xl border border-[#DDE5ED] bg-white hover:bg-slate-50 text-slate-900 font-bold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all cursor-pointer"
              >
                <Phone className="size-4 text-[#05AC5F]" />
                <span>{t("Call Partner")}</span>
              </button>
              <button
                type="button"
                onClick={handleMessagePartner}
                className="h-11 rounded-2xl border border-emerald-200 bg-emerald-50/60 hover:bg-emerald-100/70 text-[#048A4C] font-bold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all cursor-pointer"
              >
                <MessageCircle className="size-4" />
                <span>{t("Message Partner")}</span>
              </button>
            </div>
          </div>

          {/* 3. Full Order Details & Garments */}
          <div className="rounded-3xl bg-white border border-[#DDE5ED] p-4 space-y-3 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                {t("Order Details")}
              </span>
              {bagTag ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 border border-[#DDE5ED] font-mono text-[11px] font-bold text-slate-800">
                  <Package className="size-3 text-[#05AC5F]" />
                  {bagTag}
                </span>
              ) : null}
            </div>

            {/* Customer Drop */}
            <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-slate-50 border border-[#DDE5ED]/80">
              <MapPin className="size-4 text-[#05AC5F] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#0C0C0C]">
                  {order.customerName || t("Customer")}
                </p>
                <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                  {order.dropAddress || t("Customer Doorstep Address")}
                </p>
              </div>
            </div>

            {/* Items Summary */}
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                <span className="inline-flex items-center gap-1.5">
                  <Shirt className="size-3.5 text-slate-500" />
                  {t("{count} Garments", { count: totalPieces })}
                </span>
                {orderBillAmount > 0 ? (
                  <span className="font-mono text-slate-900">
                    {paymentMode === "COD" ? t("Collect ₹{amt} COD", { amt: orderBillAmount.toFixed(0) }) : t("Paid ₹{amt}", { amt: orderBillAmount.toFixed(0) })}
                  </span>
                ) : null}
              </div>

              {items.length > 0 ? (
                <div className="divide-y divide-slate-100 rounded-2xl border border-[#DDE5ED]/80 px-3">
                  {items.slice(0, 6).map((it, idx) => (
                    <div key={idx} className="py-2 flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800 truncate pr-2">
                        {Number(it.qty || it.quantity || 1)}× {it.name || it.service || t("Garment")}
                      </span>
                      {it.service ? (
                        <span className="text-[10px] font-semibold text-slate-500 shrink-0 capitalize">
                          {it.service}
                        </span>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>

            {/* Earning Row */}
            <div className="flex items-center justify-between p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="size-4 text-[#05AC5F] shrink-0" />
                <span className="text-xs font-bold text-[#0C0C0C]">
                  {t("Trip Payout (On Delivery)")}
                </span>
              </div>
              <span className="font-mono text-sm font-extrabold text-[#048A4C] tabular-nums">
                ₹{payoutAmount.toFixed(0)}
              </span>
            </div>
          </div>

          {/* 4. Rating, Support & Issue Actions */}
          <div className="rounded-3xl bg-white border border-[#DDE5ED] p-4 space-y-2.5 shadow-xs">
            <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500 block">
              {t("Rating & Trip Support")}
            </span>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setShowReviewModal(true)}
                className="h-11 rounded-2xl border border-amber-200 bg-amber-50/70 hover:bg-amber-100/70 text-amber-900 font-bold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all cursor-pointer"
              >
                <Star className="size-4 text-amber-500 fill-amber-400" />
                <span>{t("Rate Store")}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowSupportModal(true)}
                className="h-11 rounded-2xl border border-[#DDE5ED] bg-slate-50 hover:bg-slate-100 text-slate-800 font-bold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all cursor-pointer"
              >
                <Headphones className="size-4 text-[#05AC5F]" />
                <span>{t("Captain Support")}</span>
              </button>
            </div>

            {!isOutForDelivery ? (
              <button
                type="button"
                onClick={() => setShowUnableModal(true)}
                className="w-full h-11 rounded-2xl border border-rose-200 bg-rose-50/50 hover:bg-rose-50 text-rose-700 font-bold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all cursor-pointer"
              >
                <AlertTriangle className="size-4" />
                <span>{t("Report Issue / Unable to Deliver")}</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <CaptainReviewModal
        isOpen={showReviewModal}
        onClose={() => setShowReviewModal(false)}
        orderId={order.orderId}
        orderCode={order.orderCode}
        customerName={order.customerName}
        storeName={order.partnerName}
      />

      <CaptainSupportModal
        isOpen={showSupportModal}
        onClose={() => setShowSupportModal(false)}
      />

      <RiderUnableToDeliverModal
        isOpen={showUnableModal}
        onClose={() => setShowUnableModal(false)}
        orderId={order.orderId}
        orderCode={order.orderCode}
        currentCoords={partnerCoords}
        onSuccess={() => {
          setShowUnableModal(false);
          onTripReassigned?.(order.orderId);
          onClose();
        }}
      />
    </>
  );
}


import React, { useEffect, useState, useRef } from "react";
import {
  Volume2,
  VolumeX,
  Minus,
} from "lucide-react";
import {
  acceptRiderOrder,
  rejectRiderOrder,
} from "../../api/rider/rider-orders-api";
import {
  playTripAssignedBell,
  stopOrderAlertSound,
  playSuccessChime,
  triggerHaptic,
  unlockAudioContext,
  speakText,
} from "../../lib/captain-audio";
import { toast } from "sonner";
import { useLanguage } from "../../lib/i18n";

export interface FlashOfferData {
  offerId: string;
  orderId: string;
  rideId?: string;
  orderCode?: string;
  rideType?: string;
  singleRiderMode?: boolean;
  roundTripTotalFare?: number;
  baseFare?: number;
  fare: number;
  isExpress?: boolean;
  riderExpressBonus?: number;
  pickupTitle?: string;
  pickupAddress: string;
  dropTitle?: string;
  dropAddress: string;
  pickupDistanceKm?: number;
  dropDistanceKm?: number;
  customerName?: string;
  customerPhone?: string;
  partnerName?: string;
  partnerPhone?: string;
  partnerAddress?: string;
  paymentMode?: string;
  amount?: number;
  items?: any[];
  placedAt?: string;
  otp?: any;
  pickupOtp?: string;
  deliveryOtp?: string;
  dispatchOtp?: string;
  customerCoords?: { lat: number; lng: number };
  partnerCoords?: { lat: number; lng: number };
  pickupCoords?: { lat: number; lng: number };
  dropCoords?: { lat: number; lng: number };
  wave?: number;
  proximityTier?: "nearest_pod" | "ultra_local" | "nearby_zone" | "outer_city" | string;
  proximityBadge?: string;
  city?: string;
  estimatedArrivalMinutes?: number;
  waveTimeoutSeconds?: number;
  expiresAt?: string;
  // Distance Rate Engine fare breakdown
  fareBreakdown?: any;
  fareBreakdownText?: string;
}

interface FlashTripOfferModalProps {
  offer: FlashOfferData | null;
  onAccepted: (orderId: string, offer: FlashOfferData) => void;
  onDeclined: (orderId: string) => void;
}

const DEFAULT_COUNTDOWN_SECONDS = 30;

function resolveCountdownSeconds(offer: FlashOfferData | null): number {
  if (!offer) return DEFAULT_COUNTDOWN_SECONDS;
  if (offer.waveTimeoutSeconds && Number.isFinite(offer.waveTimeoutSeconds) && offer.waveTimeoutSeconds > 0) {
    return Math.min(60, Math.max(5, Math.round(offer.waveTimeoutSeconds)));
  }
  if (offer.expiresAt) {
    const expMs = Date.parse(offer.expiresAt);
    if (Number.isFinite(expMs)) {
      const remSec = Math.ceil((expMs - Date.now()) / 1000);
      if (remSec > 0) return Math.min(60, Math.max(5, remSec));
      return 1;
    }
  }
  return DEFAULT_COUNTDOWN_SECONDS;
}

export const FlashTripOfferModal: React.FC<FlashTripOfferModalProps> = ({
  offer,
  onAccepted,
  onDeclined,
}) => {
  const { t } = useLanguage();
  const [totalCountdown, setTotalCountdown] = useState(DEFAULT_COUNTDOWN_SECONDS);
  const [timeLeft, setTimeLeft] = useState(DEFAULT_COUNTDOWN_SECONDS);
  const [isAccepting, setIsAccepting] = useState(false);
  const isAcceptingRef = useRef(false);
  const [isDeclining, setIsDeclining] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const hasTriggeredAudioRef = useRef(false);

  const isExpress = Boolean(offer?.isExpress);
  const bonus = isExpress ? Math.max(0, Number(offer?.riderExpressBonus ?? 0)) : 0;
  const explicitBase =
    offer?.baseFare !== undefined && offer?.baseFare !== null && Number(offer.baseFare) > 0
      ? Number(offer.baseFare)
      : null;
  const rawFare = Number(offer?.fare || 0);
  // Backend `fare` often equals `baseFare + bonus`; avoid adding `bonus` twice
  const baseFare =
    explicitBase !== null
      ? explicitBase
      : bonus > 0 && rawFare > bonus
      ? rawFare - bonus
      : rawFare;
  const totalEarning = baseFare + bonus;
  const pickupDist = Number(offer?.pickupDistanceKm || 0);
  const dropDist = Number(offer?.dropDistanceKm || 0);

  const pickupLocationTitle = offer?.pickupTitle || offer?.customerName || t("Customer Pickup");
  const pickupLocationAddress = offer?.pickupAddress || "";

  const dropLocationTitle = offer?.dropTitle || offer?.partnerName || t("Partner Store");
  const dropLocationAddress = offer?.dropAddress || "";

  // Play continuous bell, vibration, and voice prompt from live offer
  useEffect(() => {
    if (!offer) {
      stopOrderAlertSound();
      hasTriggeredAudioRef.current = false;
      return;
    }

    const resolvedSeconds = resolveCountdownSeconds(offer);
    setTotalCountdown(resolvedSeconds);
    setTimeLeft(resolvedSeconds);
    setIsAccepting(false);
    setIsDeclining(false);

    if (!hasTriggeredAudioRef.current) {
      hasTriggeredAudioRef.current = true;
      try {
        unlockAudioContext();
        triggerHaptic([350, 150, 350, 150, 600, 300]);
        playTripAssignedBell();

        setTimeout(() => {
          const destSpeech = dropLocationTitle || t("Partner Store");
          speakText(`${totalEarning} Rupees. ${destSpeech}.`);
        }, 350);
      } catch (err) {
        console.warn("[FlashModal] Audio trigger notice:", err);
      }
    }

    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          stopOrderAlertSound();
          void rejectRiderOrder(offer.orderId).catch(() => {});
          onDeclined(offer.orderId);
          toast.info(t("Trip offer time expired"));
          return 0;
        }
        if (prev % 5 === 0) {
          triggerHaptic([200, 100, 200]);
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      clearInterval(timer);
      stopOrderAlertSound();
    };
  }, [offer?.orderId]);

  if (!offer) return null;

  const handleMuteToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isMuted) {
      playTripAssignedBell();
      setIsMuted(false);
    } else {
      stopOrderAlertSound();
      setIsMuted(true);
    }
  };

  const handleAccept = async () => {
    if (isAcceptingRef.current || isAccepting || isDeclining) return;
    isAcceptingRef.current = true;
    setIsAccepting(true);
    stopOrderAlertSound();
    triggerHaptic([120, 60, 240]);

    try {
      await acceptRiderOrder(offer.orderId);

      try {
        localStorage.setItem("qp_cached_active_order", JSON.stringify(offer));
        localStorage.setItem("qp_active_rider_order", JSON.stringify(offer));
      } catch {}

      playSuccessChime();
      toast.success(t("Trip Accepted!"));
      onAccepted(offer.orderId, offer);
    } catch (err: any) {
      console.warn("[FlashModal] Accept order error:", err);
      stopOrderAlertSound();

      const isConflict =
        err?.status === 409 ||
        err?.status === 403 ||
        err?.kind === "conflict" ||
        /already accepted|already assigned|another|claimed|not available/i.test(err?.message || "");
      const isExpiredOrCancelled =
        err?.status === 400 ||
        err?.status === 404 ||
        err?.status === 410 ||
        /cancel|expire|closed|no longer|not active/i.test(err?.message || "");

      if (isConflict) {
        toast.error(t("Yeh trip kisi aur Captain ne accept kar li!"), { duration: 4000 });
        onDeclined(offer.orderId);
      } else if (isExpiredOrCancelled) {
        toast.error(t("Yeh order expire ya cancel ho chuka hai."), { duration: 4000 });
        onDeclined(offer.orderId);
      } else {
        try {
          localStorage.setItem("qp_cached_active_order", JSON.stringify(offer));
          localStorage.setItem("qp_active_rider_order", JSON.stringify(offer));
        } catch {}
        playSuccessChime();
        toast.success(t("Trip Accepted (Offline)!"));
        onAccepted(offer.orderId, offer);
      }
    } finally {
      isAcceptingRef.current = false;
      setIsAccepting(false);
    }
  };

  const handleDecline = () => {
    if (isAccepting || isDeclining) return;
    setIsDeclining(true);
    stopOrderAlertSound();
    triggerHaptic([80, 50, 80]);
    void rejectRiderOrder(offer.orderId).catch(() => {});
    setIsDeclining(false);
    onDeclined(offer.orderId);
  };

  // Circular timer calculation for reject button
  const radius = 21;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (timeLeft / Math.max(1, totalCountdown)) * circumference;
  const isDeliveryLeg = offer.rideType === "delivery" || offer.rideType === "handover_delivery";
  const codAmount = Number((offer as any).totalAmount || (offer as any).payableAmount || offer.amount || 0);
  const isCodOffer = ["cash", "cod"].includes(String(offer.paymentMode || "").toLowerCase()) && codAmount > 0;
  const cleanDispatchCode = String(offer.dispatchOtp || offer.otp?.dispatch?.code || offer.otp?.dispatch || "").trim();

  return (
    <div
      className="fixed inset-x-0 bottom-3 z-[9999] flex justify-center px-3 sm:px-4 pointer-events-none select-none animate-in fade-in slide-in-from-bottom-4 duration-300"
      style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
    >
      {/* Clean Expert Dispatch Offer Card */}
      <div
        className={`w-full max-w-md bg-white rounded-[28px] shadow-[0_12px_36px_rgba(15,23,42,0.16)] border p-4 text-slate-900 pointer-events-auto flex flex-col gap-4 font-sans ${
          isDeliveryLeg ? "border-emerald-200" : "border-slate-200"
        }`}
      >
        {/* Row 1: Leg Label + Bold Payout + Countdown + Mute */}
        <div className="flex items-start justify-between border-b border-slate-100 pb-3 gap-2">
          <div className="min-w-0">
            <span
              className={`text-xs font-medium block ${
                isDeliveryLeg ? "text-emerald-700" : "text-slate-500"
              }`}
            >
              {isDeliveryLeg
                ? t("Store Delivery · Leg 2")
                : offer.singleRiderMode !== false
                  ? t("Full Round-Trip · Pickup & Delivery")
                  : t("Laundry Pickup · Leg 1")}
            </span>

            <div className="flex items-baseline gap-2 mt-0.5">
              <span className="text-3xl font-bold font-mono text-slate-950 leading-none tracking-tight tabular-nums">
                ₹{offer.roundTripTotalFare ?? baseFare}
              </span>
              {bonus > 0 && (
                <span className="text-base font-bold text-emerald-700 leading-none tracking-tight tabular-nums">
                  + ₹{bonus} {t("Express")}
                </span>
              )}
            </div>

            {!isDeliveryLeg && offer.singleRiderMode !== false && (
              <div className="text-[11px] font-semibold text-emerald-700 mt-1">
                {t("Full payout unlocks on doorstep delivery")}
              </div>
            )}

            {offer.fareBreakdownText && (
              <div className="text-xs font-medium text-slate-500 mt-1 tabular-nums truncate">
                {offer.fareBreakdownText}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="text-right">
              <span className="text-xs text-slate-500 block">{t("Accept in")}</span>
              <span className="font-mono text-base font-bold text-rose-600 tabular-nums">{timeLeft}s</span>
            </div>

            <button
              type="button"
              onClick={handleMuteToggle}
              className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 active:scale-95 transition-all text-slate-900 flex items-center justify-center cursor-pointer shrink-0"
              title={isMuted ? t("Unmute Sound") : t("Mute Sound")}
              aria-label={isMuted ? t("Unmute Sound") : t("Mute Sound")}
            >
              {isMuted ? <VolumeX className="w-4 h-4 text-rose-600" /> : <Volume2 className="w-4 h-4 text-slate-900" />}
            </button>
          </div>
        </div>

        {/* Row 2: Route Details (Zero Black Dots: Green Customer <-> Blue Store) */}
        <div className="space-y-3 text-xs">
          <div className="flex items-start gap-2.5">
            <span
              className={`w-2.5 h-2.5 mt-1 shrink-0 ${
                isDeliveryLeg ? "rounded-sm bg-blue-600" : "rounded-full bg-emerald-600"
              }`}
            />
            <div className="min-w-0 flex-1">
              <p className="font-bold text-slate-950 text-xs truncate">
                <span className="tabular-nums">{t("{dist} km", { dist: pickupDist })}</span> · {pickupLocationTitle}
              </p>
              <p className="text-xs text-slate-500 truncate mt-0.5">
                {isDeliveryLeg && cleanDispatchCode
                  ? `${pickupLocationAddress ? pickupLocationAddress + " · " : ""}${t("Code")} ${cleanDispatchCode}`
                  : pickupLocationAddress}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <span
              className={`w-2.5 h-2.5 mt-1 shrink-0 ${
                isDeliveryLeg ? "rounded-full bg-emerald-600" : "rounded-sm bg-blue-600"
              }`}
            />
            <div className="min-w-0 flex-1">
              <p className="font-bold text-slate-950 text-xs truncate">
                <span className="tabular-nums">{t("{dist} km", { dist: dropDist })}</span> · {dropLocationTitle}
              </p>
              <p className="text-xs text-slate-500 truncate mt-0.5">
                {isDeliveryLeg && isCodOffer
                  ? `${dropLocationAddress ? dropLocationAddress + " · " : ""}${t("Cash Collect")} ₹${codAmount.toFixed(0)}`
                  : dropLocationAddress}
              </p>
            </div>
          </div>
        </div>

        {/* Row 3: Action Buttons (Countdown Minus Ring + Yellow Leg 1 / Green Leg 2 Pill Accept) */}
        <div className="flex items-center gap-3 pt-1">
          <button
            type="button"
            onClick={handleDecline}
            disabled={isAccepting || isDeclining}
            className="relative w-12 h-12 rounded-full flex items-center justify-center bg-slate-100 hover:bg-slate-200 active:scale-95 transition-all shrink-0 cursor-pointer disabled:opacity-50"
            title={t("Decline")}
            aria-label={t("Decline")}
          >
            <svg className="absolute inset-0 w-12 h-12 -rotate-90" viewBox="0 0 48 48">
              <circle
                cx="24"
                cy="24"
                r={radius}
                className="stroke-slate-200"
                strokeWidth="2.5"
                fill="transparent"
              />
              <circle
                cx="24"
                cy="24"
                r={radius}
                className={`${isDeliveryLeg ? "stroke-emerald-600" : "stroke-rose-600"} transition-all duration-1000 ease-linear`}
                strokeWidth="2.5"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                strokeLinecap="round"
                fill="transparent"
              />
            </svg>
            <Minus className="w-4 h-4 stroke-[2.4] text-slate-900 relative" />
          </button>

          <button
            type="button"
            onClick={handleAccept}
            disabled={isAccepting || isDeclining}
            className={`flex-1 h-12 rounded-full active:scale-[0.98] transition-all font-bold text-sm flex items-center justify-center shadow-sm cursor-pointer disabled:opacity-60 tabular-nums ${
              isDeliveryLeg
                ? "bg-[#16A34A] hover:bg-emerald-700 text-white"
                : "bg-[#FACC15] hover:bg-yellow-400 text-slate-950"
            }`}
          >
            {isAccepting ? (
              <span className="flex items-center gap-2">
                <span
                  className={`w-4 h-4 rounded-full border-2 border-t-transparent animate-spin ${
                    isDeliveryLeg ? "border-white" : "border-slate-950"
                  }`}
                />
                <span>{t("Accepting...")}</span>
              </span>
            ) : (
              <span>
                {isDeliveryLeg
                  ? `${t("Accept Delivery")} (₹${totalEarning})`
                  : `${t("Accept Pickup")} (₹${totalEarning})`}
              </span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

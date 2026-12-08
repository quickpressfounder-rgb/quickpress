import React, { useEffect, useState, useRef } from "react";
import {
  Bike,
  Volume2,
  VolumeX,
  Minus,
  Check,
  Package,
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
  const radius = 22;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (timeLeft / Math.max(1, totalCountdown)) * circumference;

  // Zomato Concentric Wave & Nearest-Pod (Option 3) Badge
  const waveNumber = offer.wave || (pickupDist <= 1.8 ? 1 : pickupDist <= 4.0 ? 2 : 3);
  const etaMins = offer.estimatedArrivalMinutes || Math.max(2, Math.round(pickupDist * 2.8));
  const isNearestPod = offer.proximityTier === "nearest_pod" || (waveNumber === 1 && pickupDist <= 0.8);
  const waveBadgeConfig = isNearestPod
    ? {
        badgeText:
          offer.proximityBadge ||
          t("Nearest Priority • {dist} km (~{mins} min arrival)", { dist: pickupDist, mins: etaMins }),
        subText: t("Closest Captain Priority Window"),
        pillClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
        dotClass: "bg-emerald-500 animate-pulse",
      }
    : {
        1: {
          badgeText:
            offer.proximityBadge ||
            t("Ultra-Local • {dist} km (~{mins} min arrival)", { dist: pickupDist, mins: etaMins }),
          subText: t("Priority Pod: Fast pickup near you"),
          pillClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
          dotClass: "bg-emerald-500 animate-pulse",
        },
        2: {
          badgeText:
            offer.proximityBadge ||
            t("Nearby Zone • {dist} km (~{mins} min arrival)", { dist: pickupDist, mins: etaMins }),
          subText: t("Neighboring Zone: Cascaded to nearby fleet"),
          pillClass: "bg-amber-50 text-amber-700 border-amber-200",
          dotClass: "bg-amber-500",
        },
        3: {
          badgeText:
            offer.proximityBadge ||
            t("Citywide Fleet • {dist} km (~{mins} min arrival)", { dist: pickupDist, mins: etaMins }),
          subText: t("Citywide Fleet Dispatch"),
          pillClass: "bg-blue-50 text-blue-700 border-blue-200",
          dotClass: "bg-blue-500",
        },
      }[waveNumber as 1 | 2 | 3] || {
        badgeText: t("Fast Dispatch • {dist} km", { dist: pickupDist }),
        subText: t("Nearest Captain Dispatch"),
        pillClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
        dotClass: "bg-emerald-500",
      };

  return (
    <div
      className="fixed inset-x-0 z-[9999] flex justify-center px-3 sm:px-4 pointer-events-none select-none animate-in fade-in slide-in-from-top-4 duration-300"
      style={{ top: "max(calc(env(safe-area-inset-top, 0px) + 14px), 48px)" }}
    >
      {/* Smooth Rapido Dispatch Offer Card */}
      <div className="w-full max-w-md bg-white rounded-[26px] shadow-[0_14px_40px_rgba(0,0,0,0.16)] border border-zinc-200 p-4 text-zinc-900 pointer-events-auto flex flex-col gap-3 font-sans">
        {/* Clean Distance Pill & Sound Control */}
        <div className="flex items-center justify-between">
          <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold min-w-0 ${waveBadgeConfig.pillClass}`}>
            <span className={`size-2 rounded-full shrink-0 ${waveBadgeConfig.dotClass}`} />
            <span className="truncate tabular-nums">{waveBadgeConfig.badgeText}</span>
          </div>

          <button
            type="button"
            onClick={handleMuteToggle}
            className="size-8 rounded-full bg-zinc-100 hover:bg-zinc-200 active:scale-95 transition-all text-zinc-700 flex items-center justify-center cursor-pointer shrink-0"
            title={isMuted ? t("Unmute Sound") : t("Mute Sound")}
            aria-label={isMuted ? t("Unmute Sound") : t("Mute Sound")}
          >
            {isMuted ? <VolumeX className="size-4 text-rose-600" /> : <Volume2 className="size-4 text-zinc-700" />}
          </button>
        </div>

        {/* Row 1: Vehicle + Bold Tabular Fare + Monospace Timer */}
        <div className="flex items-end justify-between border-b border-zinc-100 pb-2.5">
          <div className="flex flex-col">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-zinc-500">
              <Bike className="size-3.5 text-zinc-600" />
              <span>{offer.rideType === "delivery" ? t("Delivery") : t("Laundry Pickup")}</span>
            </div>

            <div className="flex items-baseline gap-2 mt-0.5">
              <span className="text-[28px] font-extrabold text-zinc-950 leading-none tracking-tight tabular-nums">
                ₹{baseFare}
              </span>
              {bonus > 0 && (
                <span className="text-[18px] font-extrabold text-emerald-600 leading-none tracking-tight tabular-nums">
                  + ₹{bonus} {t("Express")}
                </span>
              )}
            </div>

            {offer.fareBreakdownText && (
              <div className="text-[10px] font-semibold text-zinc-500 mt-1 tabular-nums">
                {offer.fareBreakdownText}
              </div>
            )}
          </div>

          <div className="text-right shrink-0 pl-2">
            <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">
              {t("Accept within")}
            </span>
            <span className="font-mono text-sm font-bold text-rose-600 tabular-nums">{timeLeft}s</span>
          </div>
        </div>

        {/* Row 2: Route Details (Pickup -> Drop) */}
        <div className="flex flex-col gap-2.5 text-xs">
          <div className="flex items-start gap-2.5">
            <span className="size-2.5 rounded-full bg-emerald-500 ring-4 ring-emerald-500/15 mt-1 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="font-extrabold text-zinc-900 text-xs truncate">
                <span className="tabular-nums">{t("{dist} km", { dist: pickupDist })}</span> · {pickupLocationTitle}
              </p>
              <p className="text-[11px] text-zinc-500 truncate mt-0.5">{pickupLocationAddress}</p>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <span className="size-2.5 rounded-[3px] bg-zinc-900 mt-1 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="font-extrabold text-zinc-900 text-xs truncate">
                <span className="tabular-nums">{t("{dist} km", { dist: dropDist })}</span> · {dropLocationTitle}
              </p>
              <p className="text-[11px] text-zinc-500 truncate mt-0.5">{dropLocationAddress}</p>
            </div>
          </div>
        </div>

        {/* Row 3: Action Buttons (Circular Countdown Minus & Yellow Accept Button) */}
        <div className="flex items-center gap-3 pt-1">
          <button
            type="button"
            onClick={handleDecline}
            disabled={isAccepting || isDeclining}
            className="relative size-12 rounded-full flex items-center justify-center bg-zinc-100 hover:bg-zinc-200 active:scale-95 transition-all shrink-0 cursor-pointer disabled:opacity-50"
            title={t("Decline")}
            aria-label={t("Decline")}
          >
            <svg className="absolute inset-0 size-12 -rotate-90">
              <circle
                cx="24"
                cy="24"
                r={radius}
                className="stroke-zinc-200"
                strokeWidth="2.5"
                fill="transparent"
              />
              <circle
                cx="24"
                cy="24"
                r={radius}
                className="stroke-rose-600 transition-all duration-1000 ease-linear"
                strokeWidth="2.5"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                strokeLinecap="round"
                fill="transparent"
              />
            </svg>
            <Minus className="size-5 stroke-[2.6] text-zinc-900 relative" />
          </button>

          <button
            type="button"
            onClick={handleAccept}
            disabled={isAccepting || isDeclining}
            className="flex-1 h-12 rounded-full bg-[#FFC107] hover:bg-[#FBBF24] active:scale-[0.98] transition-all font-extrabold text-sm text-zinc-950 flex items-center justify-center shadow-sm cursor-pointer disabled:opacity-60 tabular-nums"
          >
            {isAccepting ? (
              <span className="flex items-center gap-2">
                <span className="size-4 rounded-full border-2 border-zinc-950 border-t-transparent animate-spin" />
                <span>{t("Accepting...")}</span>
              </span>
            ) : (
              <span>{t("Accept")} (₹{totalEarning})</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

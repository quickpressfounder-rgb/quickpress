import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bike,
  BookOpen,
  CheckCircle2,
  Compass,
  Headphones,
  KeyRound,
  MapPin,
  Wallet,
  X,
} from "lucide-react";

import { useLanguage } from "../../lib/i18n";

export const CAPTAIN_TUTORIAL_STORAGE_KEY = "qp_rider_tutorial_v1_done";
export const CAPTAIN_TUTORIAL_LAUNCH_KEY = "qp_launch_captain_tutorial";
export const CAPTAIN_TUTORIAL_EVENT = "qp:open_captain_tutorial";

export type CaptainTutorialMode = "spotlight" | "cards";

export interface CaptainTutorialDetail {
  mode?: CaptainTutorialMode;
}

export function dispatchCaptainTutorial(mode: CaptainTutorialMode = "spotlight") {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<CaptainTutorialDetail>(CAPTAIN_TUTORIAL_EVENT, {
      detail: { mode },
    }),
  );
}

interface CaptainStepDef {
  id: string;
  targetSelector: string;
  icon: React.ComponentType<{ className?: string }>;
  enBadge: string;
  hiBadge: string;
  enTitle: string;
  hiTitle: string;
  enDesc: string;
  hiDesc: string;
  enTip: string;
  hiTip: string;
}

const CAPTAIN_STEPS: CaptainStepDef[] = [
  {
    id: "go-online",
    targetSelector: '[data-tour="captain-go-online"]',
    icon: Bike,
    enBadge: "Step 1 · Duty Switch",
    hiBadge: "स्टेप 1 · ड्यूटी ऑन करें",
    enTitle: "Swipe to Go Online & Receive Trips",
    hiTitle: "ट्रिप पाने के लिए Swipe Online करें",
    enDesc:
      "Swipe right on Go Online whenever you are ready for pickups and deliveries. Live GPS activates so nearby laundry hubs can send trip rings.",
    hiDesc:
      "पिकअप और डिलीवरी के लिए तैयार होने पर Go Online को दाएं स्वाइप करें। लाइव GPS शुरू होते ही पास के लॉन्ड्री स्टोर से ट्रिप आने लगेंगे।",
    enTip:
      "Stay near active laundromat zones for faster trip offers and less empty travel.",
    hiTip:
      "तेज़ ऑर्डर पाने के लिए सक्रिय लॉन्ड्री स्टोर्स के नजदीक रहें।",
  },
  {
    id: "navigation-geofence",
    targetSelector: '[data-tour="captain-orders-nav"]',
    icon: MapPin,
    enBadge: "Step 2 · Route & 150m Geofence",
    hiBadge: "स्टेप 2 · मैप व 150m GPS नियम",
    enTitle: "Turn-by-Turn Map & 150m Real GPS Rule",
    hiTitle: "रास्ता मैप और 150m असली GPS नियम",
    enDesc:
      "Use the live turn-by-turn map to reach exact Customer and Partner pins — or close the map if you know the road. Every pickup & drop must happen within 150m real GPS.",
    hiDesc:
      "कस्टमर और स्टोर के सटीक पते पर जाने के लिए लाइव मैप देखें — रास्ता पता हो तो मैप बंद भी कर सकते हैं। हर पिकअप व डिलीवरी 150m असली GPS के अंदर होना जरूरी है।",
    enTip:
      "Strict Anti-Spoof Policy: Never use mock/fake GPS. Bypassing triggers Admin alerts and stops ride payout.",
    hiTip:
      "चेतावनी: नकली GPS ऐप कभी इस्तेमाल न करें, वरना राइड पेआउट रुक जाएगा और एडमिन अलर्ट जाएगा।",
  },
  {
    id: "otp-verification",
    targetSelector: '[data-tour="captain-orders-nav"]',
    icon: KeyRound,
    enBadge: "Step 3 · 3-Step OTP & Bags",
    hiBadge: "स्टेप 3 · कपड़ों की गिनती व OTP",
    enTitle: "Verify Garments & OTP at Every Stop",
    hiTitle: "हर स्टॉप पर कपड़े गिनें और OTP मिलाएं",
    enDesc:
      "Count garment bags carefully before entering Customer Pickup OTP, Partner Store Handover OTP, or Final Delivery OTP. Collect Cash or UPI QR on COD drops.",
    hiDesc:
      "कस्टमर Pickup OTP, स्टोर Handover OTP और डिलीवरी OTP डालने से पहले बैग व कपड़े गिनें। COD ऑर्डर में डिलीवरी से पहले कैश या UPI QR से पेमेंट लें।",
    enTip:
      "Verified Pickup, Handover, and Delivery OTPs protect you from wrong bag disputes.",
    hiTip:
      "तीनों OTP सही से वेरिफाई करने पर बैग खोने या कम कपड़े होने का विवाद नहीं होता।",
  },
  {
    id: "wallet-cod",
    targetSelector: '[data-tour="captain-wallet"]',
    icon: Wallet,
    enBadge: "Step 4 · 0% Commission Wallet",
    hiBadge: "स्टेप 4 · 0% कमीशन और कमाई",
    enTitle: "Keep 100% Trip Earnings in Your Wallet",
    hiTitle: "राइड की पूरी कमाई (0% कमीशन)",
    enDesc:
      "QuickPress charges 0% Captain commission on verified rides. Every completed trip credits directly to your Wallet while cash collected updates your COD float.",
    hiDesc:
      "QuickPress कैप्टन से 0% कमीशन लेता है। हर वेरिफाइड राइड का पूरा पैसा सीधे Wallet में जुड़ता है और नकद (COD) हिसाब ऑटो-अपडेट रहता है।",
    enTip:
      "Deposit COD cash on time if your float limit approaches max cap so trip rings continue.",
    hiTip:
      "COD लिमिट पूरी होने से पहले समय पर कैश जमा करें ताकि ऑर्डर आना बंद न हों।",
  },
  {
    id: "unreachable-help",
    targetSelector: '[data-tour="captain-help"]',
    icon: Headphones,
    enBadge: "Step 5 · GPS Checkpoint & SOS",
    hiBadge: "स्टेप 5 · ग्राहक न मिले / 24/7 मदद",
    enTitle: "Customer Unreachable? Log GPS & Call Ops",
    hiTitle: "कस्टमर न मिले तो GPS लॉग और 24/7 सहायता",
    enDesc:
      "If a customer does not open the door, open Captain Help to log a timestamped 150m GPS checkpoint, chat with Fleet Ops, or dial 112 SOS anytime.",
    hiDesc:
      "यदि कस्टमर दरवाजे पर न मिले तो Captain Help से 150m GPS चेकपॉइंट लॉग करें, Fleet Ops से लाइव चैट करें या आपात स्थिति में SOS 112 पर कॉल करें।",
    enTip:
      "Replay this 5-step Duty Tutorial anytime from Menu, Help Centre, or Guidelines.",
    hiTip:
      "आप यह 5-स्टेप ड्यूटी ट्यूटोरियल कभी भी Menu, Help Centre या Guidelines से देख सकते हैं।",
  },
];

function findVisibleTarget(selector: string): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(selector));
  for (const el of nodes) {
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
      continue;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width > 4 && rect.height > 4) {
      return el;
    }
  }
  return null;
}

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

/**
 * Clean 5-Step Bilingual Duty Visual Guide Modal for Captains (usable from Help, Menu, Guidelines)
 */
export function CaptainTutorialCardsModal({
  isOpen,
  onClose,
  onStartLiveTour,
}: {
  isOpen: boolean;
  onClose: () => void;
  onStartLiveTour?: (() => void) | undefined;
}) {
  const { language } = useLanguage();
  const [tourLang, setTourLang] = useState<"en" | "hi">(language === "hi" ? "hi" : "en");
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    setTourLang(language === "hi" ? "hi" : "en");
  }, [language]);

  useEffect(() => {
    if (isOpen) {
      setActiveIndex(0);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const isHi = tourLang === "hi";
  const current = CAPTAIN_STEPS[activeIndex] ?? CAPTAIN_STEPS[0]!;
  const CurrentIcon = current.icon;
  const isLast = activeIndex === CAPTAIN_STEPS.length - 1;

  const markDoneAndClose = () => {
    try {
      window.localStorage.setItem(CAPTAIN_TUTORIAL_STORAGE_KEY, "1");
    } catch {
      // ignore storage errors
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-[#0C0C0C]/55 p-0 sm:p-4"
      onClick={markDoneAndClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isHi ? "कैप्टन ड्यूटी गाइड" : "Captain Duty Guide"}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-[#DDE5ED] bg-white shadow-2xl overflow-hidden text-[#0C0C0C]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#E4E7EC] bg-[#F8F9FB] px-4 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-[#DDE5ED] bg-[#ECFDF3] text-[#05AC5F]">
              <BookOpen className="size-4.5 stroke-[2]" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#0C0C0C] truncate">
                {isHi ? "कैप्टन ड्यूटी गाइड" : "Captain Duty Operations Guide"}
              </p>
              <p className="text-[11px] font-medium text-[#667085]">
                {isHi
                  ? `स्टेप ${activeIndex + 1} / ${CAPTAIN_STEPS.length}`
                  : `Step ${activeIndex + 1} of ${CAPTAIN_STEPS.length}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="inline-flex rounded-lg border border-[#DDE5ED] bg-white p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setTourLang("en")}
                className={`rounded-md px-2 py-1 transition-colors cursor-pointer ${
                  tourLang === "en" ? "bg-[#05AC5F] text-white" : "text-[#475467] hover:text-[#0C0C0C]"
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setTourLang("hi")}
                className={`rounded-md px-2 py-1 transition-colors cursor-pointer ${
                  tourLang === "hi" ? "bg-[#05AC5F] text-white" : "text-[#475467] hover:text-[#0C0C0C]"
                }`}
              >
                हिं
              </button>
            </div>

            <button
              type="button"
              onClick={markDoneAndClose}
              aria-label="Close tutorial"
              className="flex size-8 items-center justify-center rounded-full border border-[#E4E7EC] bg-white text-[#475467] hover:text-[#0C0C0C] cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        {/* Step Pill Switcher */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b border-[#F1F4F7] bg-white px-4 py-2.5">
          {CAPTAIN_STEPS.map((step, idx) => {
            const active = idx === activeIndex;
            const passed = idx < activeIndex;
            return (
              <button
                key={step.id}
                type="button"
                onClick={() => setActiveIndex(idx)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                  active
                    ? "border-[#05AC5F] bg-[#ECFDF3] text-[#048A4C]"
                    : passed
                      ? "border-[#A6F4C5] bg-white text-[#05AC5F]"
                      : "border-[#E4E7EC] bg-[#F8F9FB] text-[#667085] hover:text-[#0C0C0C]"
                }`}
              >
                <span>{idx + 1}</span>
                <span className="max-w-[96px] truncate">
                  {isHi
                    ? step.hiBadge.split("·")[1]?.trim() || step.hiTitle
                    : step.enBadge.split("·")[1]?.trim() || step.enTitle}
                </span>
              </button>
            );
          })}
        </div>

        {/* Active Card Body */}
        <div className="p-5 space-y-4">
          <div className="flex items-start gap-3.5">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-[#DDE5ED] bg-[#ECFDF3] text-[#05AC5F]">
              <CurrentIcon className="size-5 stroke-[2]" />
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#048A4C]">
                {isHi ? current.hiBadge : current.enBadge}
              </p>
              <h3 className="text-base font-bold text-[#0C0C0C] leading-snug">
                {isHi ? current.hiTitle : current.enTitle}
              </h3>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-[#475467]">
            {isHi ? current.hiDesc : current.enDesc}
          </p>

          <div className="rounded-xl border border-[#DDE5ED] bg-[#F8F9FB] px-3.5 py-2.5 flex items-start gap-2.5">
            <CheckCircle2 className="size-4 shrink-0 text-[#05AC5F] mt-0.5" />
            <p className="text-[11.5px] font-medium leading-relaxed text-[#0C0C0C]">
              {isHi ? current.hiTip : current.enTip}
            </p>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E7EC] bg-[#F8F9FB] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]">
          {onStartLiveTour ? (
            <button
              type="button"
              onClick={onStartLiveTour}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDE5ED] bg-white px-3 py-2 text-xs font-bold text-[#048A4C] hover:bg-[#ECFDF3] cursor-pointer"
            >
              <Compass className="size-3.5" />
              <span>{isHi ? "लाइव स्क्रीन टूर" : "Live Screen Tour"}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={markDoneAndClose}
              className="px-2 py-1.5 text-xs font-semibold text-[#667085] hover:text-[#0C0C0C] cursor-pointer"
            >
              {isHi ? "बंद करें" : "Skip"}
            </button>
          )}

          <div className="flex items-center gap-2 ml-auto">
            {activeIndex > 0 && (
              <button
                type="button"
                onClick={() => setActiveIndex((prev) => Math.max(0, prev - 1))}
                className="inline-flex items-center gap-1 rounded-xl border border-[#DDE5ED] bg-white px-3 py-2 text-xs font-bold text-[#0C0C0C] hover:bg-[#F1F4F7] cursor-pointer"
              >
                <ArrowLeft className="size-3.5" />
                <span>{isHi ? "पीछे" : "Back"}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (isLast) {
                  markDoneAndClose();
                } else {
                  setActiveIndex((prev) => Math.min(CAPTAIN_STEPS.length - 1, prev + 1));
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] px-4 py-2 text-xs font-bold text-white cursor-pointer"
            >
              <span>
                {isLast ? (isHi ? "समझ गया" : "Got It") : isHi ? "आगे" : "Next"}
              </span>
              {!isLast && <ArrowRight className="size-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Interactive Live DOM Spotlight Tour + 5-Step Duty Guide for Captain Dashboard
 */
export function CaptainSpotlightTour({
  suppressAutoStart = false,
}: {
  suppressAutoStart?: boolean;
}) {
  const { language } = useLanguage();
  const [tourLang, setTourLang] = useState<"en" | "hi">(language === "hi" ? "hi" : "en");
  const [mode, setMode] = useState<CaptainTutorialMode | null>(null);
  const [manuallyLaunched, setManuallyLaunched] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);

  useEffect(() => {
    setTourLang(language === "hi" ? "hi" : "en");
  }, [language]);

  // Listen for manual replay trigger & cross-route launch flag
  useEffect(() => {
    const handleOpen = (ev: Event) => {
      const detail = (ev as CustomEvent<CaptainTutorialDetail>).detail;
      const requestedMode = detail?.mode || "spotlight";
      setManuallyLaunched(true);
      setStepIndex(0);
      setMode(requestedMode);
    };

    window.addEventListener(CAPTAIN_TUTORIAL_EVENT, handleOpen as EventListener);

    try {
      const pendingLaunch = window.sessionStorage.getItem(CAPTAIN_TUTORIAL_LAUNCH_KEY);
      if (pendingLaunch === "spotlight" || pendingLaunch === "cards") {
        window.sessionStorage.removeItem(CAPTAIN_TUTORIAL_LAUNCH_KEY);
        setManuallyLaunched(true);
        setStepIndex(0);
        setMode(pendingLaunch);
        return () => {
          window.removeEventListener(CAPTAIN_TUTORIAL_EVENT, handleOpen as EventListener);
        };
      }
    } catch {
      // ignore storage errors
    }

    return () => {
      window.removeEventListener(CAPTAIN_TUTORIAL_EVENT, handleOpen as EventListener);
    };
  }, []);

  // Auto-launch once when Captain is offline & idle (never interrupts active trips or offer rings)
  useEffect(() => {
    if (suppressAutoStart) {
      if (mode && !manuallyLaunched) {
        setMode(null);
      }
      return;
    }

    try {
      const done = window.localStorage.getItem(CAPTAIN_TUTORIAL_STORAGE_KEY);
      const pendingLaunch = window.sessionStorage.getItem(CAPTAIN_TUTORIAL_LAUNCH_KEY);
      if (done || pendingLaunch || mode !== null) return;

      const timer = window.setTimeout(() => {
        if (!suppressAutoStart) {
          setManuallyLaunched(false);
          setStepIndex(0);
          setMode("spotlight");
        }
      }, 650);

      return () => window.clearTimeout(timer);
    } catch {
      return;
    }
  }, [suppressAutoStart, mode, manuallyLaunched]);

  const currentStep = CAPTAIN_STEPS[stepIndex] ?? CAPTAIN_STEPS[0]!;

  const measureTarget = useCallback(() => {
    if (mode !== "spotlight") {
      setTargetRect(null);
      return;
    }
    const el = findVisibleTarget(currentStep.targetSelector);
    if (!el) {
      setTargetRect(null);
      return;
    }
    const rect = el.getBoundingClientRect();
    setTargetRect({
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height,
    });
  }, [mode, currentStep.targetSelector]);

  useEffect(() => {
    if (mode !== "spotlight") return;
    const el = findVisibleTarget(currentStep.targetSelector);
    if (el) {
      try {
        el.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
      } catch {
        // ignore scrollIntoView error
      }
    }

    const raf = window.requestAnimationFrame(measureTarget);
    const t1 = window.setTimeout(measureTarget, 220);

    const onViewportChange = () => measureTarget();
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true);

    let observer: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(measureTarget);
      observer.observe(el);
    }

    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t1);
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onViewportChange, true);
      observer?.disconnect();
    };
  }, [mode, stepIndex, currentStep.targetSelector, measureTarget]);

  const finishTour = useCallback(() => {
    try {
      window.localStorage.setItem(CAPTAIN_TUTORIAL_STORAGE_KEY, "1");
    } catch {
      // ignore storage errors
    }
    setMode(null);
    setManuallyLaunched(false);
  }, []);

  const cardPositionStyle = useMemo<React.CSSProperties>(() => {
    if (typeof window === "undefined" || !targetRect) {
      return {
        top: "50%",
        left: "50%",
        transform: "translate(-50%, -50%)",
      };
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cardWidth = Math.min(360, vw - 24);
    const estimatedHeight = 250;

    const targetCenterX = targetRect.left + targetRect.width / 2;
    const clampedLeft = Math.max(12, Math.min(vw - cardWidth - 12, targetCenterX - cardWidth / 2));

    const spaceBelow = vh - (targetRect.top + targetRect.height + 16);
    const spaceAbove = targetRect.top - 16;

    if (spaceBelow >= estimatedHeight) {
      return {
        top: `${Math.min(vh - estimatedHeight - 16, targetRect.top + targetRect.height + 14)}px`,
        left: `${clampedLeft}px`,
        width: `${cardWidth}px`,
      };
    }
    if (spaceAbove >= estimatedHeight) {
      return {
        top: `${Math.max(16, targetRect.top - estimatedHeight - 14)}px`,
        left: `${clampedLeft}px`,
        width: `${cardWidth}px`,
      };
    }
    return {
      top: "50%",
      left: "50%",
      transform: "translate(-50%, -50%)",
      width: `${cardWidth}px`,
    };
  }, [targetRect]);

  if (!mode) return null;

  if (mode === "cards") {
    return (
      <CaptainTutorialCardsModal
        isOpen={true}
        onClose={finishTour}
        onStartLiveTour={() => {
          setStepIndex(0);
          setMode("spotlight");
        }}
      />
    );
  }

  const isHi = tourLang === "hi";
  const StepIcon = currentStep.icon;
  const isLast = stepIndex === CAPTAIN_STEPS.length - 1;

  return (
    <div className="fixed inset-0 z-[75]" role="dialog" aria-modal="true" aria-label="Captain Spotlight Tutorial">
      {/* Click blocker backdrop */}
      <div
        className="fixed inset-0 bg-[#0C0C0C]/55 transition-opacity"
        style={targetRect ? { backgroundColor: "transparent" } : undefined}
        onClick={finishTour}
      />

      {/* Crisp Daylight Emerald Cutout Ring */}
      {targetRect ? (
        <div
          aria-hidden="true"
          className="fixed pointer-events-none rounded-2xl border-2 border-[#05AC5F] transition-all duration-200 ease-out"
          style={{
            top: `${Math.max(4, targetRect.top - 6)}px`,
            left: `${Math.max(4, targetRect.left - 6)}px`,
            width: `${targetRect.width + 12}px`,
            height: `${targetRect.height + 12}px`,
            boxShadow: "0 0 0 9999px rgba(12, 12, 12, 0.56)",
          }}
        />
      ) : null}

      {/* Anchored Tutorial Card */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={cardPositionStyle}
        className="fixed z-[76] w-[calc(100vw-24px)] max-w-[360px] rounded-2xl border border-[#DDE5ED] bg-white shadow-2xl overflow-hidden text-[#0C0C0C]"
      >
        <div className="flex items-center justify-between gap-2 border-b border-[#F1F4F7] bg-[#F8F9FB] px-3.5 py-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-[#DDE5ED] bg-[#ECFDF3] text-[#05AC5F]">
              <StepIcon className="size-3.5 stroke-[2]" />
            </span>
            <span className="truncate text-[11px] font-bold uppercase tracking-wider text-[#048A4C]">
              {isHi ? currentStep.hiBadge : currentStep.enBadge}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="inline-flex rounded-md border border-[#DDE5ED] bg-white p-0.5 text-[10px] font-bold">
              <button
                type="button"
                onClick={() => setTourLang("en")}
                className={`rounded px-1.5 py-0.5 cursor-pointer ${
                  tourLang === "en" ? "bg-[#05AC5F] text-white" : "text-[#667085]"
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setTourLang("hi")}
                className={`rounded px-1.5 py-0.5 cursor-pointer ${
                  tourLang === "hi" ? "bg-[#05AC5F] text-white" : "text-[#667085]"
                }`}
              >
                हिं
              </button>
            </div>

            <button
              type="button"
              onClick={finishTour}
              aria-label="Close spotlight"
              className="flex size-6 items-center justify-center rounded-full border border-[#E4E7EC] bg-white text-[#667085] hover:text-[#0C0C0C] cursor-pointer"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>

        <div className="p-3.5 space-y-2.5">
          <h4 className="text-sm font-bold text-[#0C0C0C] leading-snug">
            {isHi ? currentStep.hiTitle : currentStep.enTitle}
          </h4>
          <p className="text-xs leading-relaxed text-[#475467]">
            {isHi ? currentStep.hiDesc : currentStep.enDesc}
          </p>
          <div className="rounded-xl border border-[#DDE5ED] bg-[#F8F9FB] px-2.5 py-2 text-[11px] font-medium text-[#0C0C0C] leading-snug">
            {isHi ? currentStep.hiTip : currentStep.enTip}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-[#F1F4F7] bg-[#F8F9FB] px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMode("cards")}
              className="text-[11px] font-bold text-[#048A4C] hover:underline cursor-pointer"
            >
              {isHi ? "कार्ड गाइड" : "All 5 Cards"}
            </button>
            <span className="text-[#CBD5E1]">·</span>
            <button
              type="button"
              onClick={finishTour}
              className="text-[11px] font-semibold text-[#667085] hover:text-[#0C0C0C] cursor-pointer"
            >
              {isHi ? "छोड़ें" : "Skip"}
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {stepIndex > 0 && (
              <button
                type="button"
                onClick={() => setStepIndex((prev) => Math.max(0, prev - 1))}
                className="inline-flex h-8 items-center justify-center rounded-lg border border-[#DDE5ED] bg-white px-2.5 text-xs font-bold text-[#0C0C0C] hover:bg-[#F1F4F7] cursor-pointer"
              >
                {isHi ? "पीछे" : "Back"}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (isLast) {
                  finishTour();
                } else {
                  setStepIndex((prev) => Math.min(CAPTAIN_STEPS.length - 1, prev + 1));
                }
              }}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#05AC5F] hover:bg-[#048A4C] px-3.5 text-xs font-bold text-white cursor-pointer"
            >
              <span>
                {isLast
                  ? isHi
                    ? "शुरू करें"
                    : "Done"
                  : isHi
                    ? `आगे (${stepIndex + 1}/${CAPTAIN_STEPS.length})`
                    : `Next (${stepIndex + 1}/${CAPTAIN_STEPS.length})`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}


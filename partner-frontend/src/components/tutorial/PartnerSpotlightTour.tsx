import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BellRing,
  BookOpen,
  CheckCircle2,
  Compass,
  PackageCheck,
  Power,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";

import { useLanguage } from "../../lib/i18n";

export const PARTNER_TUTORIAL_STORAGE_KEY = "qp_partner_tutorial_v1_done";
export const PARTNER_TUTORIAL_LAUNCH_KEY = "qp_launch_partner_tutorial";
export const PARTNER_TUTORIAL_EVENT = "qp:open_partner_tutorial";

export type PartnerTutorialMode = "spotlight" | "cards";

export interface PartnerTutorialDetail {
  mode?: PartnerTutorialMode;
}

export function dispatchPartnerTutorial(mode: PartnerTutorialMode = "spotlight") {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<PartnerTutorialDetail>(PARTNER_TUTORIAL_EVENT, {
      detail: { mode },
    }),
  );
}

interface PartnerStepDef {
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

const PARTNER_STEPS: PartnerStepDef[] = [
  {
    id: "online-switch",
    targetSelector: '[data-tour="partner-online-toggle"]',
    icon: Power,
    enBadge: "Step 1 · Store Live Switch",
    hiBadge: "स्टेप 1 · स्टोर लाइव स्विच",
    enTitle: "Switch Store Online to Receive Orders",
    hiTitle: "ऑर्डर पाने के लिए स्टोर को Online करें",
    enDesc:
      "Use this top Online/Offline switch to open your shop for customers. Only Online stores appear in QuickPress customer search and receive pickup rings.",
    hiDesc:
      "कस्टमर से ऑर्डर लेने के लिए ऊपर दिए Online/Offline बटन का उपयोग करें। केवल Online स्टोर ही QuickPress ऐप में दिखते हैं और ऑर्डर प्राप्त करते हैं।",
    enTip:
      "Need a break? Tap Offline to set a 30/60 min timed pause or close for today.",
    hiTip:
      "ब्रेक चाहिए? Offline पर टैप करके 30/60 मिनट का पॉज़ लगाएं या आज के लिए बंद चुनें।",
  },
  {
    id: "accept-orders",
    targetSelector: '[data-tour="partner-orders-nav"]',
    icon: BellRing,
    enBadge: "Step 2 · Live Order Rings",
    hiBadge: "स्टेप 2 · नए ऑर्डर अलर्ट",
    enTitle: "Accept New Orders Within 3 Minutes",
    hiTitle: "नए ऑर्डर 3 मिनट के अंदर Accept करें",
    enDesc:
      "Incoming pickup requests appear in Live Orders with an alert chime. Accept within the 3-minute SLA timer to confirm pickup before auto-timeout.",
    hiDesc:
      "नए पिकअप ऑर्डर Live Orders में अलर्ट साउंड के साथ आते हैं। ऑटो-टाइमआउट से पहले 3 मिनट के अंदर ऑर्डर Accept करें।",
    enTip:
      "Both QuickPress Fleet and Own-Fleet Partner stores see real-time stage counts here.",
    hiTip:
      "यहाँ QuickPress राइडर और आपके खुद के (Own-Fleet) दोनों ऑर्डर की लाइव स्थिति दिखती है।",
  },
  {
    id: "handover-otp",
    targetSelector: '[data-tour="partner-mode-switch"]',
    icon: ShieldCheck,
    enBadge: "Step 3 · Pre-Wash & Handover OTP",
    hiBadge: "स्टेप 3 · प्री-वॉश जांच व Handover OTP",
    enTitle: "Count Garments & Verify Handover OTP",
    hiTitle: "कपड़े गिनें और Handover OTP वेरिफाई करें",
    enDesc:
      "Count pieces carefully when the Captain or Own-Fleet rider brings bags to your counter, verify the 4-digit Handover OTP, and capture stain/damage photos before washing.",
    hiDesc:
      "काउंटर पर बैग आने पर कपड़े ठीक से गिनें, 4-अंकों का Handover OTP दर्ज करें, और धुलाई शुरू करने से पहले दाग या फटे कपड़ों की फोटो अपलोड करें।",
    enTip:
      "Photo proof protects your store against post-delivery damage disputes.",
    hiTip:
      "धुलाई से पहले की फोटो स्टोर को गलत दावों या विवादों से सुरक्षित रखती है।",
  },
  {
    id: "dispatch-otp",
    targetSelector: '[data-tour="partner-orders-nav"]',
    icon: PackageCheck,
    enBadge: "Step 4 · Pack & Dispatch",
    hiBadge: "स्टेप 4 · पैकिंग व Dispatch OTP",
    enTitle: "Mark Ready & Verify Dispatch OTP",
    hiTitle: "Ready मार्क करें और Dispatch OTP मिलाएं",
    enDesc:
      "Once washing, ironing, and sealing are done, tap Ready for Delivery so the nearest Captain is dispatched. Enter/confirm the 4-digit Dispatch OTP at bag handover.",
    hiDesc:
      "धुलाई, आयरन और पैकिंग पूरी होने पर Ready for Delivery दबाएं ताकि नजदीकी कैप्टन आए। बैग सौंपते समय Dispatch OTP जरूर वेरिफाई करें।",
    enTip:
      "Double-check the order tag code on sealed garment bags before handover.",
    hiTip:
      "बैग सौंपने से पहले सील पैकेट पर लगा ऑर्डर टैग कोड जरूर मिलाएं।",
  },
  {
    id: "settlement-help",
    targetSelector: '[data-tour="partner-wallet-nav"]',
    icon: Wallet,
    enBadge: "Step 5 · Payouts & 24/7 Support",
    hiBadge: "स्टेप 5 · बैंक पेमेंट व 24/7 सहायता",
    enTitle: "7-Day Bank Settlement & Fast Support",
    hiTitle: "7-दिन बैंक पेमेंट और तुरंत सहायता",
    enDesc:
      "Delivered orders settle automatically into weekly 7-day IMPS/NEFT payouts with GST & ledger clarity in Wallet. Use Help Centre for under-2-min live ops chat.",
    hiDesc:
      "डिलीवर हुए ऑर्डर हर 7 दिन में सीधे आपके बैंक खाते (IMPS/NEFT) में सेटल होते हैं। किसी भी मदद के लिए Help Centre में लाइव चैट खोलें।",
    enTip:
      "You can replay this 5-step tutorial anytime from Help Centre or Explore More.",
    hiTip:
      "आप इस 5-स्टेप ट्यूटोरियल को कभी भी Help Centre या Explore More से दोबारा देख सकते हैं।",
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
 * Clean 5-Step Bilingual Visual Guide Modal (usable standalone from Help Centre or via Tour toggle)
 */
export function PartnerTutorialCardsModal({
  isOpen,
  onClose,
  onStartLiveTour,
}: {
  isOpen: boolean;
  onClose: () => void;
  onStartLiveTour?: () => void;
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
  const current = PARTNER_STEPS[activeIndex] ?? PARTNER_STEPS[0]!;
  const CurrentIcon = current.icon;
  const isLast = activeIndex === PARTNER_STEPS.length - 1;

  const markDoneAndClose = () => {
    try {
      window.localStorage.setItem(PARTNER_TUTORIAL_STORAGE_KEY, "1");
    } catch {
      // ignore storage failure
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
        aria-label={isHi ? "पार्टनर स्टोर गाइड" : "Partner Store Guide"}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-[#DDE5ED] bg-white shadow-2xl overflow-hidden text-[#0C0C0C]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#E4E7EC] bg-[#F8F9FB] px-4 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-[#DDE5ED] bg-[#ECFDF3] text-[#05AC5F]">
              <BookOpen className="size-4.5 stroke-[2]" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#0C0C0C] truncate">
                {isHi ? "क्विकप्रेस स्टोर संचालन गाइड" : "QuickPress Store Operations Guide"}
              </p>
              <p className="text-[11px] font-medium text-[#667085]">
                {isHi
                  ? `स्टेप ${activeIndex + 1} / ${PARTNER_STEPS.length}`
                  : `Step ${activeIndex + 1} of ${PARTNER_STEPS.length}`}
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
          {PARTNER_STEPS.map((step, idx) => {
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
                  setActiveIndex((prev) => Math.min(PARTNER_STEPS.length - 1, prev + 1));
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
 * Interactive Live DOM Spotlight Tour + 5-Step Bilingual Guide for Partner Dashboard
 */
export function PartnerSpotlightTour({
  suppressAutoStart = false,
}: {
  suppressAutoStart?: boolean;
}) {
  const { language } = useLanguage();
  const [tourLang, setTourLang] = useState<"en" | "hi">(language === "hi" ? "hi" : "en");
  const [mode, setMode] = useState<PartnerTutorialMode | null>(null);
  const [manuallyLaunched, setManuallyLaunched] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);

  useEffect(() => {
    setTourLang(language === "hi" ? "hi" : "en");
  }, [language]);

  // Listen for manual replay events + cross-route sessionStorage launch flag
  useEffect(() => {
    const handleOpen = (ev: Event) => {
      const detail = (ev as CustomEvent<PartnerTutorialDetail>).detail;
      const requestedMode = detail?.mode || "spotlight";
      setManuallyLaunched(true);
      setStepIndex(0);
      setMode(requestedMode);
    };

    window.addEventListener(PARTNER_TUTORIAL_EVENT, handleOpen as EventListener);

    try {
      const pendingLaunch = window.sessionStorage.getItem(PARTNER_TUTORIAL_LAUNCH_KEY);
      if (pendingLaunch === "spotlight" || pendingLaunch === "cards") {
        window.sessionStorage.removeItem(PARTNER_TUTORIAL_LAUNCH_KEY);
        setManuallyLaunched(true);
        setStepIndex(0);
        setMode(pendingLaunch);
        return () => {
          window.removeEventListener(PARTNER_TUTORIAL_EVENT, handleOpen as EventListener);
        };
      }
    } catch {
      // ignore storage errors
    }

    return () => {
      window.removeEventListener(PARTNER_TUTORIAL_EVENT, handleOpen as EventListener);
    };
  }, []);

  // Auto-launch once for idle first-time partners (never interrupts incoming order rings)
  useEffect(() => {
    if (suppressAutoStart) {
      if (mode && !manuallyLaunched) {
        setMode(null);
      }
      return;
    }

    try {
      const done = window.localStorage.getItem(PARTNER_TUTORIAL_STORAGE_KEY);
      const pendingLaunch = window.sessionStorage.getItem(PARTNER_TUTORIAL_LAUNCH_KEY);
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

  const currentStep = PARTNER_STEPS[stepIndex] ?? PARTNER_STEPS[0]!;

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
        // ignore older browsers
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
      window.localStorage.setItem(PARTNER_TUTORIAL_STORAGE_KEY, "1");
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
      <PartnerTutorialCardsModal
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
  const isLast = stepIndex === PARTNER_STEPS.length - 1;

  return (
    <div className="fixed inset-0 z-[75]" role="dialog" aria-modal="true" aria-label="Partner Spotlight Tutorial">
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
                  setStepIndex((prev) => Math.min(PARTNER_STEPS.length - 1, prev + 1));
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
                    ? `आगे (${stepIndex + 1}/${PARTNER_STEPS.length})`
                    : `Next (${stepIndex + 1}/${PARTNER_STEPS.length})`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}


import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Minus,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { ManagedOrder } from "../../data/partner-orders-mock";
import { inr } from "../../lib/currency";
import { useLanguage } from "../../lib/i18n";

const PARTNER_SLA_SECONDS = 120;

const REJECT_REASONS = [
  "Machines at full capacity",
  "Closing shop shortly",
  "Garment service unavailable",
  "Staff / Captain shortage",
];

export type IncomingOrderModalProps = {
  order: ManagedOrder | null;
  onAccept: (orderId: string, prepTimeMinutes: number) => Promise<void>;
  onReject: (orderId: string, reason: string) => Promise<void>;
  onDismiss?: () => void;
  isMuted?: boolean;
  onToggleMute?: () => void;
};

function sanitizeCustomerName(name?: string): string {
  if (!name) return "QuickPress Customer";
  const trimmed = name.trim();
  const digitsOnly = trimmed.replace(/\D/g, "");
  const looksLikePhone = /^[+\d\s\-()]+$/.test(trimmed) && digitsOnly.length >= 10;
  if (looksLikePhone || (trimmed.toLowerCase().includes("customer") && digitsOnly.length >= 10)) {
    return "QuickPress Customer";
  }
  return trimmed;
}

/**
 * Clean, high-focus incoming order alert overlay ("Order Aate Time").
 * Portal-rendered to document.body with live SLA bar, mute toggle,
 * net store payout breakdown, garment items, prep time selector,
 * decline reason sheet, and instant 1-tap acceptance.
 */
export function IncomingOrderModal({
  order,
  onAccept,
  onReject,
  onDismiss,
  isMuted = false,
  onToggleMute,
}: IncomingOrderModalProps) {
  const { t } = useLanguage();
  const [mounted, setMounted] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(PARTNER_SLA_SECONDS);
  const [showRejectStep, setShowRejectStep] = useState(false);
  const [selectedReason, setSelectedReason] = useState<string>(REJECT_REASONS[0] ?? "Machines at full capacity");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!order) return;
    setSecondsLeft(PARTNER_SLA_SECONDS);
    setShowRejectStep(false);
    setSelectedReason(REJECT_REASONS[0] ?? "Machines at full capacity");
    setSubmitting(false);

    const interval = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [order?.id]);

  const formattedTimer = useMemo(() => {
    const mins = Math.floor(secondsLeft / 60);
    const secs = secondsLeft % 60;
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  }, [secondsLeft]);

  if (!order || !mounted || typeof document === "undefined") return null;

  const progressPct = Math.max(0, Math.min(100, (secondsLeft / PARTNER_SLA_SECONDS) * 100));
  const isUrgent = secondsLeft <= 30;
  const totalAmount = Number(order.amount || order.charges?.total || 0);
  const totalPieces = order.itemCount || order.items?.reduce((s, i) => s + (i.qty || 1), 0) || 1;
  const radius = 21;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (secondsLeft / PARTNER_SLA_SECONDS) * circumference;

  const handleConfirmAccept = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onAccept(order.id, 20);
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmReject = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onReject(order.id, selectedReason);
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="incoming-order-title"
      className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center bg-slate-900/35 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-150 font-sans"
    >
      <div className="relative w-full sm:max-w-md overflow-hidden rounded-t-[28px] sm:rounded-[28px] border border-slate-200 bg-white shadow-2xl animate-in slide-in-from-bottom-5 sm:zoom-in-95 duration-200">
        {/* Live SLA Countdown Strip */}
        <div className="h-1.5 w-full bg-slate-100">
          <div
            className={`h-full transition-all duration-1000 ease-linear rounded-r-full ${
              isUrgent ? "bg-rose-600" : "bg-emerald-600"
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Clean Header (Zero Extra Badges/Descriptions) */}
        <div className="flex items-center justify-between gap-2.5 px-4 py-3.5 border-b border-slate-100">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`size-2.5 shrink-0 rounded-full ${
                isUrgent ? "bg-rose-600 animate-ping" : "bg-emerald-600 animate-pulse"
              }`}
            />
            <div className="min-w-0">
              <h2
                id="incoming-order-title"
                className="text-sm font-bold tracking-tight text-slate-950 truncate"
              >
                {t("New Order Request", "New Order Request")}
              </h2>
              <p className="text-xs font-mono text-slate-500 truncate">
                #{order.code}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className={`font-mono text-sm font-bold px-2 tabular-nums ${isUrgent ? "text-rose-600" : "text-slate-900"}`}>
              {formattedTimer}
            </span>

            {onToggleMute ? (
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={isMuted ? t("Unmute alert alarm", "Unmute alert alarm") : t("Mute alert alarm", "Mute alert alarm")}
                title={isMuted ? t("Unmute alarm", "Unmute alarm") : t("Mute alarm", "Mute alarm")}
                className={`flex size-8 items-center justify-center rounded-full transition-colors cursor-pointer ${
                  isMuted
                    ? "bg-amber-50 border border-amber-200 text-amber-700"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200/70"
                }`}
              >
                {isMuted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
              </button>
            ) : null}

            {onDismiss ? (
              <button
                type="button"
                onClick={onDismiss}
                disabled={submitting}
                aria-label={t("Minimize to queue", "Minimize to queue")}
                title={t("Minimize to queue", "Minimize to queue")}
                className="flex size-8 items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 transition-colors cursor-pointer disabled:opacity-50"
              >
                <X className="size-4" />
              </button>
            ) : null}
          </div>
        </div>

        {/* Body */}
        {showRejectStep ? (
          <div className="p-4 space-y-3.5">
            <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50/70 px-3.5 py-3">
              <AlertCircle className="size-4 text-rose-600 shrink-0 mt-0.5" />
              <p className="text-xs font-semibold text-rose-900 leading-relaxed">
                {t("Select why you cannot fulfill order #{code}.", { code: order.code }, `Select why you cannot fulfill order #${order.code}.`)}
              </p>
            </div>

            <div className="space-y-2">
              {REJECT_REASONS.map((reason) => {
                const active = selectedReason === reason;
                return (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => setSelectedReason(reason)}
                    className={`w-full flex items-center justify-between rounded-2xl border px-3.5 py-3 text-left text-xs font-semibold transition-all cursor-pointer ${
                      active
                        ? "border-emerald-500 bg-emerald-50 text-slate-950 font-bold"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <span>{t(reason, reason)}</span>
                    <span className={`size-2.5 rounded-full ${active ? "bg-emerald-600" : "bg-slate-200"}`} />
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowRejectStep(false)}
                className="flex-1 h-11 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
              >
                {t("Back", "Back")}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleConfirmReject}
                className="flex-1 h-11 rounded-full bg-rose-600 hover:bg-rose-700 text-xs font-bold text-white cursor-pointer disabled:opacity-60"
              >
                {submitting ? t("Declining...", "Declining...") : t("Confirm Decline", "Confirm Decline")}
              </button>
            </div>
          </div>
        ) : (
          <div className="p-4 space-y-3 max-h-[75vh] overflow-y-auto text-xs">
            {/* Single-Line Order Total + Express Inline */}
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-medium text-slate-600">
                  {order.paymentMode === "online" || order.paymentStatus === "paid"
                    ? t("Order Total · Online Paid", "Order Total · Online Paid")
                    : t("Order Total · COD", "Order Total · COD")}
                </p>
                <div className="flex items-baseline gap-2 mt-0.5 whitespace-nowrap">
                  <span className="text-3xl font-bold font-mono tracking-tight text-slate-950 tabular-nums leading-none">
                    {inr(totalAmount)}
                  </span>
                  {order.isExpress ? (
                    <span className="text-xs font-bold text-emerald-700 leading-none">
                      {t("Express", "Express")}
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="text-right shrink-0">
                <p className="font-bold text-slate-950 tabular-nums">
                  {totalPieces} {totalPieces === 1 ? t("Piece", "Piece") : t("Pieces", "Pieces")}
                </p>
                {order.distanceKm ? (
                  <p className="text-xs font-mono text-slate-500 mt-0.5 tabular-nums">
                    {Number(order.distanceKm).toFixed(1)} {t("km away", "km away")}
                  </p>
                ) : null}
              </div>
            </div>

            {/* Garment Items Breakdown */}
            <div className="rounded-2xl border border-slate-200/90 bg-[#F8FAFC] p-3.5 space-y-2">
              <div className="flex items-center justify-between font-bold text-slate-950 border-b border-slate-200/70 pb-1.5">
                <span>{t("Garments", "Garments")}</span>
                <span>{t("Amount", "Amount")}</span>
              </div>

              {order.items && order.items.length > 0 ? (
                <div className="space-y-1.5">
                  {order.items.slice(0, 5).map((item, idx) => (
                    <div
                      key={item.id || `${item.name}-${idx}`}
                      className="flex items-center justify-between text-xs text-slate-800"
                    >
                      <span className="font-medium truncate pr-2">
                        {item.qty || 1}× {t(item.name, item.name)}
                        {item.service ? ` (${t(item.service, item.service)})` : ""}
                      </span>
                      {item.price > 0 ? (
                        <span className="font-mono font-semibold text-slate-950 tabular-nums shrink-0">
                          {inr(item.price * (item.qty || 1))}
                        </span>
                      ) : null}
                    </div>
                  ))}
                  {order.items.length > 5 ? (
                    <p className="text-[11px] font-medium text-slate-500">
                      +{order.items.length - 5} {t("more garment items", "more garment items")}
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="text-xs font-medium text-slate-700">
                  {order.services?.length
                    ? order.services.map((s) => t(s, s)).join(", ")
                    : t("Standard Laundry & Care", "Standard Laundry & Care")}
                </p>
              )}

              {order.specialInstructions ? (
                <div className="pt-2 border-t border-slate-200/70 text-xs font-medium text-amber-800">
                  {t("Note:", "Note:")} {order.specialInstructions}
                </div>
              ) : null}
            </div>

            {/* Pickup Area (Zero Customer Phone Clutter) */}
            {order.pickupAddress ? (
              <div className="rounded-2xl border border-slate-200/90 bg-[#F8FAFC] p-3.5 flex items-center gap-2.5">
                <span className="size-2.5 rounded-full bg-emerald-600 shrink-0" />
                <div className="min-w-0">
                  <p className="font-bold text-slate-950 truncate">{order.pickupAddress}</p>
                  <p className="text-xs text-slate-500 truncate">
                    {order.pickupTime || t("Pickup via Captain", "Pickup via Captain")}
                  </p>
                </div>
              </div>
            ) : null}

            {/* Rider-Style Bottom Controls: Decline Ring + Emerald Pill Accept (Zero Prep Chips) */}
            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowRejectStep(true)}
                aria-label={t("Decline", "Decline")}
                title={t("Decline", "Decline")}
                className="relative size-12 rounded-full flex items-center justify-center bg-slate-100 hover:bg-slate-200/70 active:scale-95 transition-all shrink-0 cursor-pointer disabled:opacity-50"
              >
                <svg className="size-12 -rotate-90 absolute inset-0" viewBox="0 0 48 48">
                  <circle cx="24" cy="24" r={radius} stroke="#E2E8F0" strokeWidth="2.5" fill="transparent" />
                  <circle
                    cx="24"
                    cy="24"
                    r={radius}
                    stroke="#E11D48"
                    strokeWidth="2.5"
                    strokeDasharray={circumference}
                    strokeDashoffset={strokeDashoffset}
                    strokeLinecap="round"
                    fill="transparent"
                    className="transition-all duration-1000 ease-linear"
                  />
                </svg>
                <Minus className="size-4 text-slate-900 relative stroke-[2.4]" />
              </button>

              <button
                type="button"
                disabled={submitting}
                onClick={handleConfirmAccept}
                className="flex-1 h-12 rounded-full bg-[#16A34A] hover:bg-emerald-700 text-sm font-bold text-white shadow-sm transition-all active:scale-[0.98] cursor-pointer disabled:opacity-60 flex items-center justify-center tabular-nums"
              >
                {submitting
                  ? t("Accepting Order...", "Accepting Order...")
                  : `${t("Accept Order", "Accept Order")} (${inr(totalAmount)})`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

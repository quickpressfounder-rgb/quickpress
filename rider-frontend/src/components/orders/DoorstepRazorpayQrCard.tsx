import React, { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { Loader2, RefreshCw } from "lucide-react";
import {
  checkOrderRazorpayQrStatus,
  generateOrderRazorpayQr,
  simulateOrderRazorpayQrPaid,
} from "../../api/rider/rider-orders-api";
import { initRiderSocket, joinRiderOrderRoom } from "../../lib/rider-socket";
import { playSuccessChime, unlockAudioContext } from "../../lib/captain-audio";

export interface DoorstepRazorpayQrCardProps {
  orderId: string;
  orderCode?: string | undefined;
  amount: number;
  compact?: boolean | undefined;
  onPaymentConfirmed: (info: {
    method: "razorpay_upi";
    paymentId: string;
    utr?: string | undefined;
  }) => void;
  t?: (key: string, params?: Record<string, string | number>) => string;
}

type ConfirmedState = {
  paymentId: string;
  utr?: string | undefined;
  amount: number;
};

export function DoorstepRazorpayQrCard({
  orderId,
  orderCode,
  amount,
  compact = false,
  onPaymentConfirmed,
  t = (k) => k,
}: DoorstepRazorpayQrCardProps) {
  const [loadingQr, setLoadingQr] = useState(true);
  const [qrError, setQrError] = useState<string | null>(null);
  const [qrId, setQrId] = useState<string>("");
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [qrImageUrl, setQrImageUrl] = useState<string>("");
  const [qrMode, setQrMode] = useState<string>("live");
  const [expiresAt, setExpiresAt] = useState<number>(0);
  const [secondsLeft, setSecondsLeft] = useState<number>(900);
  const [confirmed, setConfirmed] = useState<ConfirmedState | null>(null);
  const [progressWidth, setProgressWidth] = useState<number>(0);

  const hasConfirmedRef = useRef<boolean>(false);
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onConfirmedLatestRef = useRef(onPaymentConfirmed);
  onConfirmedLatestRef.current = onPaymentConfirmed;
  const qrIdRef = useRef<string>(qrId);
  qrIdRef.current = qrId;
  const amountRef = useRef<number>(amount);
  amountRef.current = amount;
  const loadSeqRef = useRef<number>(0);

  const triggerConfirmation = useCallback(
    (info: { paymentId?: string | undefined; utr?: string | undefined; amount?: number | undefined }) => {
      if (hasConfirmedRef.current) return;
      hasConfirmedRef.current = true;

      const resolvedPaymentId = info.paymentId || `pay_${qrIdRef.current || orderId}`;
      const resolvedAmount = Number(info.amount || amountRef.current);

      try {
        unlockAudioContext();
        playSuccessChime();
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
          navigator.vibrate([45, 35, 90]);
        }
      } catch {
        // Audio/vibration optional
      }

      setConfirmed({
        paymentId: resolvedPaymentId,
        utr: info.utr,
        amount: resolvedAmount,
      });

      // Kick off smooth 2.2s animated fill -> automatic redirect to Delivery OTP
      requestAnimationFrame(() => {
        setProgressWidth(100);
      });

      redirectTimerRef.current = setTimeout(() => {
        onConfirmedLatestRef.current({
          method: "razorpay_upi",
          paymentId: resolvedPaymentId,
          utr: info.utr,
        });
      }, 2200);
    },
    [orderId]
  );

  const loadQr = useCallback(async () => {
    if (!orderId || orderId.startsWith("TEST-")) {
      setLoadingQr(false);
      return;
    }
    const seq = ++loadSeqRef.current;
    setLoadingQr(true);
    setQrError(null);
    try {
      const res = await generateOrderRazorpayQr(orderId);
      if (seq !== loadSeqRef.current || hasConfirmedRef.current) return;
      if (res.alreadyPaid) {
        triggerConfirmation({
          paymentId: res.paymentId,
          utr: res.utr,
          amount: res.amount || amountRef.current,
        });
        return;
      }

      qrIdRef.current = res.qrId || "";
      setQrId(res.qrId || "");
      setQrMode(res.mode || "live");
      setQrImageUrl(res.qrImageUrl || "");
      if (res.expiresAt) {
        setExpiresAt(res.expiresAt);
        setSecondsLeft(Math.max(0, res.expiresAt - Math.floor(Date.now() / 1000)));
      }

      if (res.qrString) {
        const localUrl = await QRCode.toDataURL(res.qrString, {
          width: 320,
          margin: 1.5,
          color: { dark: "#0f172a", light: "#ffffff" },
          errorCorrectionLevel: "M",
        });
        if (seq === loadSeqRef.current) {
          setQrDataUrl(localUrl);
        }
      }
    } catch (err: unknown) {
      if (seq === loadSeqRef.current) {
        setQrError(err instanceof Error ? err.message : "Could not generate Razorpay QR");
      }
    } finally {
      if (seq === loadSeqRef.current) {
        setLoadingQr(false);
      }
    }
  }, [orderId, triggerConfirmation]);

  useEffect(() => {
    hasConfirmedRef.current = false;
    qrIdRef.current = "";
    setQrId("");
    setQrDataUrl("");
    setQrImageUrl("");
    setConfirmed(null);
    setProgressWidth(0);
    void loadQr();
    return () => {
      loadSeqRef.current += 1;
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
    };
  }, [loadQr]);

  // Real-time Socket.IO listener for Razorpay Webhook confirmation push + room join
  useEffect(() => {
    if (!orderId || confirmed) return;
    const leaveOrderRoom = joinRiderOrderRoom(orderId);
    const socket = initRiderSocket();
    if (!socket) {
      return () => {
        leaveOrderRoom();
      };
    }

    const handlePaymentEvent = (evt: any) => {
      if (!evt) return;
      const isPaidEvt =
        Boolean(evt.paid) ||
        String(evt.paymentStatus || "").toLowerCase() === "paid";
      if (!isPaidEvt) return;
      const evtOrderId = String(evt.orderId || evt.id || "");
      const evtCode = String(evt.orderCode || evt.code || "");
      const matches =
        (evtOrderId && evtOrderId === orderId) ||
        (orderCode && evtCode && evtCode.toLowerCase() === orderCode.toLowerCase());
      if (matches) {
        triggerConfirmation({
          paymentId: evt.paymentId || evt.qrPaymentId,
          utr: evt.utr || evt.qrUtr,
          amount: evt.amount,
        });
      }
    };

    const handleSocketConnect = () => {
      socket.emit("join", `order:${orderId}`);
      socket.emit("room.join", `order:${orderId}`);
      if (!orderId.startsWith("TEST-") && !hasConfirmedRef.current) {
        void checkOrderRazorpayQrStatus(orderId, qrIdRef.current || undefined)
          .then((res) => {
            if (res.paid) {
              triggerConfirmation({
                paymentId: res.paymentId,
                utr: res.utr,
                amount: res.amount,
              });
            }
          })
          .catch(() => {});
      }
    };

    socket.on("connect", handleSocketConnect);
    socket.on("order.payment_confirmed", handlePaymentEvent);
    socket.on("order.status_changed", handlePaymentEvent);
    return () => {
      leaveOrderRoom();
      socket.off("connect", handleSocketConnect);
      socket.off("order.payment_confirmed", handlePaymentEvent);
      socket.off("order.status_changed", handlePaymentEvent);
    };
  }, [orderId, orderCode, confirmed, triggerConfirmation]);

  // Silent 2s auto-poll fallback + immediate foreground resume check
  useEffect(() => {
    if (!orderId || orderId.startsWith("TEST-") || confirmed || loadingQr) return;

    let cancelled = false;
    const poll = async () => {
      if (cancelled || hasConfirmedRef.current) return;
      try {
        const res = await checkOrderRazorpayQrStatus(orderId, qrIdRef.current || undefined);
        if (!cancelled && res.paid) {
          triggerConfirmation({
            paymentId: res.paymentId,
            utr: res.utr,
            amount: res.amount,
          });
        }
      } catch {
        // Silent retry on next interval
      }
    };

    const handleVisibility = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void poll();
      }
    };
    window.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleVisibility);

    const interval = setInterval(() => {
      void poll();
    }, 2000);

    return () => {
      cancelled = true;
      clearInterval(interval);
      window.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleVisibility);
    };
  }, [orderId, confirmed, loadingQr, triggerConfirmation]);

  // 1-second expiry countdown
  useEffect(() => {
    if (!expiresAt || confirmed) return;
    const timer = setInterval(() => {
      setSecondsLeft(Math.max(0, expiresAt - Math.floor(Date.now() / 1000)));
    }, 1000);
    return () => clearInterval(timer);
  }, [expiresAt, confirmed]);

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const formattedTimer = `${mins}:${String(secs).padStart(2, "0")}`;

  // ==================== ANIMATED PAYMENT RECEIVED CELEBRATION SCREEN ====================
  if (confirmed) {
    return (
      <div className="rounded-[24px] border border-emerald-200/90 bg-gradient-to-b from-emerald-50/90 via-white to-slate-50/60 p-5 text-center space-y-4 shadow-sm animate-in fade-in zoom-in-95 duration-300">
        {/* Expanding Concentric Ripple Halos + Animated Emerald Rupee Orb */}
        <div className="relative mx-auto size-24 flex items-center justify-center">
          <span className="absolute size-20 rounded-full bg-emerald-400/25 animate-ping" />
          <span className="absolute size-24 rounded-full border border-emerald-300/60 animate-pulse" />
          <div className="relative z-10 size-16 rounded-full bg-gradient-to-br from-emerald-500 to-[#0c831f] text-white flex items-center justify-center shadow-lg shadow-emerald-600/25">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="size-8"
            >
              <path d="M6 3h12" />
              <path d="M6 8h12" />
              <path d="m6 13 8.5 8" />
              <path d="M6 13h3" />
              <path d="M9 13c6.667 0 6.667-10 0-10" />
            </svg>
          </div>
        </div>

        <div>
          <p className="text-xs font-bold text-[#0c831f] tracking-wide">
            {t("Payment Received Automatically")}
          </p>
          <p className="text-3xl font-extrabold text-slate-950 font-mono tabular-nums mt-0.5">
            ₹{confirmed.amount.toFixed(2)}
          </p>
          <p className="text-[11.5px] font-medium text-slate-500 mt-0.5">
            Razorpay UPI{confirmed.utr ? ` · RRN ${confirmed.utr}` : ""}
          </p>
        </div>

        <div className="rounded-2xl bg-white/95 border border-zinc-200/80 px-3.5 py-2.5 text-left space-y-1.5 text-[11.5px]">
          <div className="flex items-center justify-between">
            <span className="text-slate-500 font-medium">{t("Gateway ID")}</span>
            <span className="font-mono font-bold text-slate-900 truncate max-w-[155px]">
              {confirmed.paymentId}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500 font-medium">{t("Rider Cash Float")}</span>
            <span className="font-mono font-bold text-[#0c831f]">
              ₹0.00 (Direct Bank)
            </span>
          </div>
        </div>

        {/* 2.2s Animated Auto-Redirect Bar */}
        <div className="space-y-1.5 pt-1">
          <p className="text-xs font-semibold text-slate-700">
            {t("Opening Delivery OTP screen...")}
          </p>
          <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-[#0c831f] transition-all duration-[2150ms] ease-linear"
              style={{ width: `${progressWidth}%` }}
            />
          </div>
        </div>
      </div>
    );
  }

  // ==================== DESIGNER VIEWFINDER AUTO-QR SCREEN ====================
  return (
    <div className={`rounded-[24px] bg-white border border-zinc-200/90 flex flex-col items-center shadow-xs ${compact ? "p-3 gap-2.5" : "p-4 gap-3.5"}`}>
      <div className="w-full flex items-center justify-between">
        <span className="text-[13.5px] font-bold text-slate-900">
          {t("Scan to Pay Online")}
        </span>
        <span className="text-[11px] font-bold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full">
          Razorpay QR
        </span>
      </div>

      {/* Viewfinder L-Corner Brackets around Razorpay QR */}
      <div
        className={`relative rounded-[20px] bg-white flex items-center justify-center shadow-inner ${
          compact ? "size-36 p-2.5" : "size-52 p-3.5"
        }`}
      >
        <span className="absolute top-0 left-0 size-5 border-t-[3px] border-l-[3px] border-[#0c831f] rounded-tl-2xl" />
        <span className="absolute top-0 right-0 size-5 border-t-[3px] border-r-[3px] border-[#0c831f] rounded-tr-2xl" />
        <span className="absolute bottom-0 left-0 size-5 border-b-[3px] border-l-[3px] border-[#0c831f] rounded-bl-2xl" />
        <span className="absolute bottom-0 right-0 size-5 border-b-[3px] border-r-[3px] border-[#0c831f] rounded-br-2xl" />

        {loadingQr ? (
          <div className="flex flex-col items-center gap-2 text-slate-500">
            <Loader2 className="size-7 animate-spin text-[#0c831f]" />
            <span className="text-[11px] font-semibold">{t("Generating QR...")}</span>
          </div>
        ) : qrError ? (
          <div className="flex flex-col items-center gap-2 text-center px-2">
            <p className="text-xs font-semibold text-rose-600 leading-snug">{qrError}</p>
            <button
              type="button"
              onClick={() => void loadQr()}
              className="px-3 py-1.5 rounded-full bg-slate-100 text-xs font-bold text-slate-800 flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="size-3" />
              <span>{t("Retry")}</span>
            </button>
          </div>
        ) : qrDataUrl || qrImageUrl ? (
          <div className="relative w-full h-full flex items-center justify-center">
            <img
              src={qrDataUrl || qrImageUrl}
              alt={t("Razorpay Dynamic UPI QR")}
              className="w-full h-full object-contain rounded-lg"
            />
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="size-9 rounded-[10px] bg-white border border-zinc-200 shadow-sm flex items-center justify-center font-black text-xs text-[#0c831f]">
                QP
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {/* Zero-Touch Auto-Confirmation Status Pill */}
      {secondsLeft === 0 ? (
        <button
          type="button"
          onClick={() => void loadQr()}
          className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-3.5 py-1.5 text-xs font-semibold text-amber-800 cursor-pointer"
        >
          <RefreshCw className="size-3.5" />
          <span>{t("QR Expired · Tap to Refresh")}</span>
        </button>
      ) : (
        <div className="inline-flex items-center gap-2 rounded-full bg-emerald-50 border border-emerald-200/80 px-3.5 py-1.5 text-[11.5px] font-semibold text-[#065f46]">
          <span className="size-2 rounded-full bg-[#0c831f] animate-pulse" />
          <span>
            {t("Listening automatically")} · <span className="font-mono">{formattedTimer}</span>
          </span>
        </div>
      )}

      {/* Real Official UPI App SVG Logos */}
      <div className="flex items-center justify-center gap-4 pt-0.5">
        {/* Google Pay */}
        <svg viewBox="0 0 48 48" className="size-5">
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
          <path fill="#FBBC05" d="M10.53 28.59a14.5 14.5 0 0 1 0-9.18l-7.98-6.19a24.08 24.08 0 0 0 0 21.56l7.98-6.19z" />
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
        </svg>
        {/* PhonePe */}
        <svg viewBox="0 0 100 100" className="size-5">
          <circle cx="50" cy="50" r="48" fill="#5f259f" />
          <rect x="24" y="34" width="52" height="6" rx="3" fill="#ffffff" />
          <rect x="57" y="34" width="7" height="39" rx="3.5" fill="#ffffff" />
          <path d="M35 37v16c0 7 5.5 12.5 12.5 12.5H58v-6H47.5c-3.5 0-6-2.5-6-6V37H35z" fill="#ffffff" />
        </svg>
        {/* Paytm */}
        <svg viewBox="0 0 132 45" className="h-3.5 w-auto">
          <path d="M10 8h14c6.5 0 11.5 4.5 11.5 11.5S30.5 31 24 31h-6v8h-8V8zm8 7v10h6c3 0 5-2 5-5s-2-5-5-5h-6z" fill="#002970" />
          <path d="M48 18v21h-7v-3.5c-2 2.5-5 4-8.5 4-6 0-10-4-10-9.5 0-6 4.5-9.5 11.5-9.5h7v-1c0-2.5-2-4-5.5-4-3 0-5 1-7 2.5L36 14c3-2 6.5-3 10.5-3 7 0 11.5 3.5 11.5 9z" fill="#002970" />
          <path d="M84 12v6h6v5h-6v11c0 2 1 3 3 3h3v5c-2 .5-4 1-6.5 1-5.5 0-8-3-8-8V23h-4v-5h4v-6h8z" fill="#00BAF2" />
          <path d="M93 18h7v3.5c2-2.5 5-4 8.5-4 3.5 0 6 1.5 7.5 4.5 2-2.5 5-4.5 9-4.5 6 0 9 4 9 10v15h-7.5V27c0-3-1.5-4.5-4-4.5-2.5 0-4.5 1.8-4.5 4.5v16h-7.5V27c0-3-1.5-4.5-4-4.5-2.5 0-4.5 1.8-4.5 4.5v16H93V18z" fill="#00BAF2" />
        </svg>
        {/* BHIM */}
        <svg viewBox="0 0 80 80" className="size-5">
          <path d="M16 14h20l18 26-18 26H16l18-26-18-26z" fill="#00773E" />
          <path d="M44 14h20L46 40l18 26H44L26 40l18-26z" fill="#F37021" />
        </svg>
      </div>

      <p className="text-[11px] font-medium text-slate-500 text-center">
        {t("Updates automatically when customer pays")}
      </p>

      {/* TEST-MODE ONLY Simulation Helper (Hidden in Live Production) */}
      {qrMode !== "live" && !loadingQr && !qrError && (
        <button
          type="button"
          onClick={async () => {
            try {
              const sim = await simulateOrderRazorpayQrPaid(orderId, qrId || undefined);
              if (sim.paid) {
                triggerConfirmation({
                  paymentId: sim.paymentId,
                  utr: sim.utr,
                  amount: sim.amount || amount,
                });
              }
            } catch {
              // Ignored if live blocked
            }
          }}
          className="text-[11px] font-semibold text-blue-600 hover:text-blue-800 underline underline-offset-2 cursor-pointer"
        >
          {t("Simulate Customer UPI Payment (Test Mode)")}
        </button>
      )}
    </div>
  );
}


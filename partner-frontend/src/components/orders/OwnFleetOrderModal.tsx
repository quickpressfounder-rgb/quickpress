import { useState, useEffect } from "react";
import { ShieldCheck, Truck, X } from "lucide-react";

export type OwnFleetModalMode = "pickup" | "dispatch" | "deliver";

interface OwnFleetOrderModalProps {
  isOpen: boolean;
  mode: OwnFleetModalMode;
  orderId: string;
  orderCode: string;
  customerName: string;
  paymentMode?: string;
  amount?: number;
  initialRiderName?: string;
  initialRiderPhone?: string;
  onClose: () => void;
  onConfirmPickup: (
    orderId: string,
    payload: { otp: string; riderName?: string; riderPhone?: string },
  ) => Promise<void>;
  onConfirmDispatch: (
    orderId: string,
    payload: { riderName?: string; riderPhone?: string },
  ) => Promise<void>;
  onConfirmDeliver: (
    orderId: string,
    payload: { otp: string; cashCollected?: boolean },
  ) => Promise<void>;
}

export function OwnFleetOrderModal({
  isOpen,
  mode,
  orderId,
  orderCode,
  customerName,
  paymentMode = "online",
  amount = 0,
  initialRiderName = "",
  initialRiderPhone = "",
  onClose,
  onConfirmPickup,
  onConfirmDispatch,
  onConfirmDeliver,
}: OwnFleetOrderModalProps) {
  const [otp, setOtp] = useState("");
  const [riderName, setRiderName] = useState(initialRiderName);
  const [riderPhone, setRiderPhone] = useState(initialRiderPhone);
  const [cashCollected, setCashCollected] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setOtp("");
      setRiderName(initialRiderName || "");
      setRiderPhone(initialRiderPhone || "");
      setCashCollected(true);
      setErrorMsg(null);
      setSubmitting(false);
    }
  }, [isOpen, orderId, mode, initialRiderName, initialRiderPhone]);

  if (!isOpen) return null;

  const isCod = paymentMode === "cod";
  const needsOtp = mode === "pickup" || mode === "deliver";

  const title =
    mode === "pickup"
      ? "Own-Fleet Doorstep Pickup"
      : mode === "dispatch"
        ? "Dispatch with Store Rider"
        : "Complete Customer Delivery";

  const subtitle =
    mode === "pickup"
      ? "Enter the 4-digit Pickup OTP given by customer when your store rider collects the clothes."
      : mode === "dispatch"
        ? "Your store delivery rider is heading out. Customer receives live tracking notification."
        : "Enter the 4-digit Delivery OTP provided by customer at doorstep handover.";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (needsOtp && otp.trim().length !== 4) {
      setErrorMsg("Please enter a valid 4-digit numeric OTP.");
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      if (mode === "pickup") {
        await onConfirmPickup(orderId, {
          otp: otp.trim(),
          ...(riderName.trim() ? { riderName: riderName.trim() } : {}),
          ...(riderPhone.trim() ? { riderPhone: riderPhone.trim() } : {}),
        });
      } else if (mode === "dispatch") {
        await onConfirmDispatch(orderId, {
          ...(riderName.trim() ? { riderName: riderName.trim() } : {}),
          ...(riderPhone.trim() ? { riderPhone: riderPhone.trim() } : {}),
        });
      } else {
        await onConfirmDeliver(orderId, {
          otp: otp.trim(),
          ...(isCod ? { cashCollected } : {}),
        });
      }
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || "Action failed. Please verify OTP and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-800 mb-1.5">
              <Truck className="size-3" />
              <span>Own-Fleet Store Rider</span>
            </div>
            <h3 className="text-sm font-black text-zinc-950">{title}</h3>
            <p className="text-[11px] font-semibold text-zinc-500 mt-0.5">
              Order #{orderCode} · {customerName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-8 items-center justify-center rounded-full bg-zinc-100 text-zinc-700 hover:bg-zinc-200 cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <p className="text-xs text-zinc-600 leading-relaxed">{subtitle}</p>

        <form onSubmit={handleSubmit} className="space-y-3">
          {needsOtp && (
            <div>
              <label className="block text-[11px] font-bold text-zinc-700 mb-1">
                {mode === "pickup" ? "Customer Pickup OTP (4-digit)" : "Customer Delivery OTP (4-digit)"}
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={4}
                autoFocus
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder="••••"
                className="w-full rounded-xl border border-zinc-300 px-4 py-2.5 text-center font-mono text-lg font-black tracking-[0.4em] text-zinc-950 focus:border-emerald-600 focus:outline-none"
              />
            </div>
          )}

          {(mode === "pickup" || mode === "dispatch") && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-zinc-700 mb-1">
                  Store Rider Name (optional)
                </label>
                <input
                  type="text"
                  value={riderName}
                  onChange={(e) => setRiderName(e.target.value)}
                  placeholder="e.g. Suresh (Store Staff)"
                  className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs font-medium text-zinc-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-700 mb-1">
                  Rider Phone (optional)
                </label>
                <input
                  type="tel"
                  value={riderPhone}
                  onChange={(e) => setRiderPhone(e.target.value)}
                  placeholder="10-digit phone"
                  className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs font-medium text-zinc-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>
            </div>
          )}

          {mode === "deliver" && isCod && (
            <label className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-950 cursor-pointer">
              <input
                type="checkbox"
                checked={cashCollected}
                onChange={(e) => setCashCollected(e.target.checked)}
                className="mt-0.5 size-4 accent-emerald-600"
              />
              <span>
                <strong className="font-bold">Cash Collected (₹{amount}):</strong> Confirm store rider collected ₹{amount} COD cash from customer. QuickPress commission will be adjusted in your settlement cycle.
              </span>
            </label>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-xl border border-zinc-200 py-2.5 text-xs font-bold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || (needsOtp && otp.trim().length !== 4)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 py-2.5 text-xs font-black text-white cursor-pointer"
            >
              <ShieldCheck className="size-4" />
              <span>
                {submitting
                  ? "Saving..."
                  : mode === "pickup"
                    ? "Verify & Mark Picked"
                    : mode === "dispatch"
                      ? "Mark Out for Delivery"
                      : "Verify & Complete"}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}


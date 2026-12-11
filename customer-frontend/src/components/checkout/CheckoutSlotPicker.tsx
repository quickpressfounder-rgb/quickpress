import React from "react";
import { Check, Clock } from "lucide-react";

interface CheckoutSlotPickerProps {
  isExpressActive: boolean;
  onToggleExpress: (val: boolean) => void;
  expressFee: number;
  isExpressEnabled?: boolean;
}

export function CheckoutSlotPicker({
  isExpressActive,
  onToggleExpress,
  expressFee,
  isExpressEnabled = true,
}: CheckoutSlotPickerProps) {
  if (!isExpressEnabled) {
    return null;
  }

  return (
    <section aria-label="Express Pickup Upgrade" className="space-y-1.5">
      <div className="flex items-center justify-between px-0.5">
        <h2 className="text-xs font-semibold text-slate-600 tracking-tight">
          Pickup Speed
        </h2>
      </div>

      {/* Single Clean 15-Min Express Toggle Card */}
      <button
        type="button"
        aria-pressed={isExpressActive}
        onClick={() => onToggleExpress(!isExpressActive)}
        className={`w-full rounded-2xl px-4 py-3.5 border transition-colors cursor-pointer text-left flex items-center justify-between gap-3 ${
          isExpressActive
            ? "bg-emerald-50 border-[#0c831f]"
            : "bg-white border-slate-200 hover:border-slate-300"
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`flex size-8 shrink-0 items-center justify-center rounded-full transition-colors ${
              isExpressActive
                ? "bg-[#0c831f] text-white"
                : "bg-slate-100 text-slate-900"
            }`}
          >
            <Clock className="size-4 stroke-[2]" />
          </div>
          <div className="min-w-0">
            <p
              className={`text-[13.5px] font-bold tracking-tight ${
                isExpressActive ? "text-emerald-950" : "text-slate-900"
              }`}
            >
              15-Min Express
            </p>
            <p className="text-xs text-slate-500 font-medium truncate mt-0.5">
              {isExpressActive
                ? "Priority captain dispatch selected"
                : "Tap to add priority captain dispatch"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span
            className={`text-[13px] font-bold tabular-nums ${
              isExpressActive ? "text-[#0c831f]" : "text-slate-900"
            }`}
          >
            +₹{expressFee}
          </span>
          <div
            className={`size-5 rounded-full flex items-center justify-center border transition-colors ${
              isExpressActive
                ? "bg-[#0c831f] border-[#0c831f] text-white"
                : "border-slate-300 bg-white"
            }`}
          >
            {isExpressActive && <Check className="size-3 stroke-[3]" />}
          </div>
        </div>
      </button>
    </section>
  );
}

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
    <section aria-label="Express Pickup Upgrade">
      {/* Single Clean 15-Min Express Opt-In Card */}
      <button
        type="button"
        aria-pressed={isExpressActive}
        onClick={() => onToggleExpress(!isExpressActive)}
        className={`w-full rounded-[18px] px-3.5 py-3 border transition-colors cursor-pointer text-left flex items-center justify-between gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${
          isExpressActive
            ? "bg-emerald-50 border-[#059669]"
            : "bg-white border-zinc-200/90 hover:border-zinc-300"
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`flex size-8 shrink-0 items-center justify-center rounded-[10px] transition-colors ${
              isExpressActive
                ? "bg-[#059669] text-white"
                : "bg-zinc-100 text-zinc-900"
            }`}
          >
            <Clock className="size-4 stroke-[2.1]" />
          </div>
          <div className="min-w-0">
            <p
              className={`text-[13px] font-extrabold tracking-tight ${
                isExpressActive ? "text-emerald-950" : "text-zinc-950"
              }`}
            >
              15-Min Express Pickup
            </p>
            <p className="text-[11.5px] text-zinc-500 font-medium truncate mt-0.5">
              {isExpressActive
                ? "Priority captain dispatch selected"
                : "Priority captain dispatch to doorstep"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`text-[13px] font-extrabold tabular-nums ${
              isExpressActive ? "text-[#059669]" : "text-zinc-950"
            }`}
          >
            +₹{expressFee}
          </span>
          <div
            className={`size-5 rounded-full flex items-center justify-center border transition-colors ${
              isExpressActive
                ? "bg-[#059669] border-[#059669] text-white"
                : "border-zinc-300 bg-white"
            }`}
          >
            {isExpressActive && <Check className="size-3 stroke-[3]" />}
          </div>
        </div>
      </button>
    </section>
  );
}

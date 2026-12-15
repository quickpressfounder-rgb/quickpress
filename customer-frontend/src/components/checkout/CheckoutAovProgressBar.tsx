import React from "react";

interface CheckoutAovProgressBarProps {
  itemsSubtotal: number;
  freeDeliveryThreshold: number;
  baseDeliveryFee: number;
  isFreeDelivery: boolean;
  distanceBandLabel?: string;
  onAddMore: () => void;
}

export function CheckoutAovProgressBar({
  itemsSubtotal,
  freeDeliveryThreshold,
  baseDeliveryFee,
  isFreeDelivery,
  distanceBandLabel,
  onAddMore,
}: CheckoutAovProgressBarProps) {
  if (itemsSubtotal <= 0 || freeDeliveryThreshold <= 0) return null;

  const percent = isFreeDelivery
    ? 100
    : Math.min(100, Math.round((itemsSubtotal / freeDeliveryThreshold) * 100));
  const shortfall = Math.max(0, freeDeliveryThreshold - itemsSubtotal);

  return (
    <div className="bg-emerald-50 rounded-[14px] border border-emerald-200/90 px-3.5 py-2.5 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        {isFreeDelivery ? (
          <p className="text-xs font-bold text-emerald-900">
            Free doorstep pickup &amp; delivery unlocked
          </p>
        ) : (
          <p className="text-xs font-bold text-emerald-950">
            Add <span className="text-[#059669] tabular-nums">₹{shortfall}</span> more{" "}
            {distanceBandLabel ? (
              <span className="font-semibold text-zinc-600">(₹{freeDeliveryThreshold}+ for {distanceBandLabel} stores) </span>
            ) : null}
            for ₹0 Free Delivery
          </p>
        )}

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-bold text-[#059669] tabular-nums">
            {isFreeDelivery ? `Saved ₹${baseDeliveryFee}` : `₹${itemsSubtotal} / ₹${freeDeliveryThreshold}`}
          </span>
          {!isFreeDelivery && (
            <button
              type="button"
              onClick={onAddMore}
              className="text-xs font-bold text-[#059669] hover:underline cursor-pointer"
            >
              + Add
            </button>
          )}
        </div>
      </div>

      {/* Slim Progress Track */}
      <div className="h-[5px] w-full bg-emerald-200/70 rounded-full overflow-hidden">
        <div
          className="h-full bg-[#059669] rounded-full transition-all duration-300"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

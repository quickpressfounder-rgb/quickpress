import React from "react";

interface CheckoutAovProgressBarProps {
  itemsSubtotal: number;
  freeDeliveryThreshold: number;
  baseDeliveryFee: number;
  isFreeDelivery: boolean;
  onAddMore: () => void;
}

export function CheckoutAovProgressBar({
  itemsSubtotal,
  freeDeliveryThreshold,
  baseDeliveryFee,
  isFreeDelivery,
  onAddMore,
}: CheckoutAovProgressBarProps) {
  if (itemsSubtotal <= 0) return null;

  const percent = isFreeDelivery
    ? 100
    : Math.min(100, Math.round((itemsSubtotal / freeDeliveryThreshold) * 100));
  const shortfall = Math.max(0, freeDeliveryThreshold - itemsSubtotal);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        {isFreeDelivery ? (
          <p className="text-xs font-semibold text-[#0c831f]">
            Free delivery unlocked
          </p>
        ) : (
          <p className="text-xs font-semibold text-slate-900">
            Add <span className="text-[#0c831f] tabular-nums">₹{shortfall}</span> more for free delivery
          </p>
        )}

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-medium text-slate-500 tabular-nums">
            {isFreeDelivery ? `Saved ₹${baseDeliveryFee}` : `₹${itemsSubtotal} / ₹${freeDeliveryThreshold}`}
          </span>
          {!isFreeDelivery && (
            <button
              type="button"
              onClick={onAddMore}
              className="text-xs font-semibold text-[#0c831f] hover:underline cursor-pointer"
            >
              + Add
            </button>
          )}
        </div>
      </div>

      {/* Slim Progress Track */}
      <div className="h-[5px] w-full bg-slate-200 rounded-full overflow-hidden">
        <div
          className="h-full bg-[#0c831f] rounded-full transition-all duration-300"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

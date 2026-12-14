import React from "react";
import { ChevronRight, Minus, Plus, Trash2 } from "lucide-react";
import type { CartLine } from "@/api/customer/cart-store";

interface CheckoutBasketReviewProps {
  items: CartLine[];
  partnerName?: string | undefined;
  onStepItem: (id: string, delta: number) => void;
  onRemoveItem: (id: string) => void;
  onAddMore: () => void;
  getServiceImage: (item: CartLine) => string;
}

export function CheckoutBasketReview({
  items,
  partnerName,
  onStepItem,
  onRemoveItem,
  onAddMore,
  getServiceImage,
}: CheckoutBasketReviewProps) {
  return (
    <section aria-label="Laundry Basket">
      <div className="bg-white rounded-[20px] border border-zinc-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-zinc-100 flex items-center justify-between gap-2">
          <h2 className="text-[11.5px] font-extrabold uppercase tracking-wider text-zinc-600">
            Garments Added
          </h2>
          {partnerName && (
            <span className="text-[11.5px] font-semibold text-zinc-500 truncate">
              {partnerName}
            </span>
          )}
        </div>

        <div className="divide-y divide-zinc-100">
          {items.map((item) => {
            const photoUrl = getServiceImage(item);

            return (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 px-3.5 py-3 bg-white"
              >
                {/* Clean Flat Service Thumbnail */}
                <div className="relative size-11 shrink-0 overflow-hidden rounded-[11px] border border-zinc-200 bg-zinc-50">
                  <img
                    src={photoUrl}
                    alt={item.name}
                    className="size-full object-cover"
                    loading="lazy"
                  />
                </div>

                {/* Title & Unit Rate */}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-bold text-zinc-950">
                    {item.name}
                  </p>
                  <p className="text-[11.5px] font-medium text-zinc-500 tabular-nums mt-0.5">
                    {item.categoryName ? `${item.categoryName} · ` : ""}₹{item.price}/{item.unit || "item"}
                  </p>
                </div>

                {/* Storefront-Synced Stepper & Line Total */}
                <div className="flex items-center gap-2.5 shrink-0">
                  <div className="flex h-[30px] items-center rounded-[9px] border border-[#059669] bg-emerald-50 overflow-hidden">
                    <button
                      type="button"
                      aria-label="Decrease quantity"
                      onClick={() => (item.qty === 1 ? onRemoveItem(item.id) : onStepItem(item.id, -1))}
                      className="w-7 h-full flex items-center justify-center text-[#047857] hover:bg-emerald-100 active:scale-90 cursor-pointer"
                    >
                      {item.qty === 1 ? (
                        <Trash2 className="size-3.5 text-red-600 stroke-[2]" />
                      ) : (
                        <Minus className="size-3.5 stroke-[2.5]" />
                      )}
                    </button>
                    <span className="min-w-[20px] text-center text-xs font-extrabold text-emerald-900 tabular-nums">
                      {item.qty}
                    </span>
                    <button
                      type="button"
                      aria-label="Increase quantity"
                      onClick={() => onStepItem(item.id, 1)}
                      className="w-7 h-full flex items-center justify-center text-[#047857] hover:bg-emerald-100 active:scale-90 cursor-pointer"
                    >
                      <Plus className="size-3.5 stroke-[2.5]" />
                    </button>
                  </div>

                  <span className="text-[13px] font-extrabold text-zinc-950 min-w-10 text-right tabular-nums">
                    ₹{item.price * item.qty}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Add More Items Back to Storefront */}
        <button
          type="button"
          onClick={onAddMore}
          className="w-full px-3.5 py-2.5 bg-zinc-50/80 hover:bg-zinc-100/80 border-t border-zinc-100 flex items-center justify-between gap-2 text-xs font-bold text-[#059669] transition-colors cursor-pointer"
        >
          <span className="truncate">
            + Add more items{partnerName ? ` from ${partnerName}` : ""}
          </span>
          <ChevronRight className="size-3.5 shrink-0 stroke-[2.4]" />
        </button>
      </div>
    </section>
  );
}

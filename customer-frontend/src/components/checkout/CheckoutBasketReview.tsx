import React from "react";
import { Minus, Plus, Trash2 } from "lucide-react";
import type { CartLine } from "@/api/customer/cart-store";

interface CheckoutBasketReviewProps {
  items: CartLine[];
  onStepItem: (id: string, delta: number) => void;
  onRemoveItem: (id: string) => void;
  onAddMore: () => void;
  getServiceImage: (item: CartLine) => string;
}

export function CheckoutBasketReview({
  items,
  onStepItem,
  onRemoveItem,
  onAddMore,
  getServiceImage,
}: CheckoutBasketReviewProps) {
  const totalQty = items.reduce((sum, item) => sum + item.qty, 0);

  return (
    <section aria-label="Laundry Basket" className="space-y-1.5">
      <div className="flex items-center justify-between px-0.5">
        <h2 className="text-xs font-semibold text-slate-600 tracking-tight">
          Your Garments ({totalQty})
        </h2>
        <button
          type="button"
          onClick={onAddMore}
          className="text-xs font-semibold text-[#0c831f] hover:bg-emerald-50 px-1.5 py-0.5 rounded-md transition-colors cursor-pointer"
        >
          + Add items
        </button>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
        {items.map((item) => {
          const photoUrl = getServiceImage(item);

          return (
            <div
              key={item.id}
              className="flex items-center justify-between gap-3 px-4 py-3 bg-white"
            >
              {/* Clean Flat Service Thumbnail */}
              <div className="relative size-11 shrink-0 overflow-hidden rounded-[10px] border border-slate-200 bg-slate-50">
                <img
                  src={photoUrl}
                  alt={item.name}
                  className="size-full object-cover"
                  loading="lazy"
                />
              </div>

              {/* Title & Unit Rate */}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-semibold text-slate-900">
                  {item.name}
                </p>
                <p className="text-xs font-medium text-slate-500 tabular-nums mt-0.5">
                  {item.categoryName ? `${item.categoryName} · ` : ""}₹{item.price} / {item.unit || "item"}
                </p>
              </div>

              {/* Tabular Stepper & Line Total */}
              <div className="flex items-center gap-2.5 shrink-0">
                <div className="flex h-[30px] items-center rounded-lg border border-slate-300 bg-white overflow-hidden">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    onClick={() => (item.qty === 1 ? onRemoveItem(item.id) : onStepItem(item.id, -1))}
                    className="w-7 h-full flex items-center justify-center text-[#0c831f] hover:bg-slate-50 active:scale-90 cursor-pointer"
                  >
                    {item.qty === 1 ? (
                      <Trash2 className="size-3.5 text-red-600 stroke-[2]" />
                    ) : (
                      <Minus className="size-3.5 stroke-[2.5]" />
                    )}
                  </button>
                  <span className="min-w-[22px] text-center text-xs font-bold text-slate-900 tabular-nums">
                    {item.qty}
                  </span>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    onClick={() => onStepItem(item.id, 1)}
                    className="w-7 h-full flex items-center justify-center text-[#0c831f] hover:bg-slate-50 active:scale-90 cursor-pointer"
                  >
                    <Plus className="size-3.5 stroke-[2.5]" />
                  </button>
                </div>

                <span className="text-[13.5px] font-bold text-slate-900 min-w-11 text-right tabular-nums">
                  ₹{item.price * item.qty}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

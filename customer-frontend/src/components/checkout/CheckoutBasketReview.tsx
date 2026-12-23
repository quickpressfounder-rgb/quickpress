import React from "react";
import { AlertTriangle, ChevronRight, Minus, Plus, Store, Trash2 } from "lucide-react";
import type { CartLine } from "@/api/customer/cart-store";

export interface BasketPartnerSection {
  partnerId: string;
  partnerName: string;
  distanceKm?: number | undefined;
  isOnline?: boolean | undefined;
  items: CartLine[];
  subtotal: number;
  deliveryFee?: number | undefined;
}

interface CheckoutBasketReviewProps {
  items: CartLine[];
  partnerGroups?: BasketPartnerSection[] | undefined;
  partnerName?: string | undefined;
  onStepItem: (id: string, delta: number) => void;
  onRemoveItem: (id: string) => void;
  onAddMore: (partnerId?: string) => void;
  getServiceImage: (item: CartLine) => string;
}

export function CheckoutBasketReview({
  items,
  partnerGroups,
  partnerName,
  onStepItem,
  onRemoveItem,
  onAddMore,
  getServiceImage,
}: CheckoutBasketReviewProps) {
  const sections: BasketPartnerSection[] =
    partnerGroups && partnerGroups.length > 0
      ? partnerGroups
      : [
          {
            partnerId: items[0]?.partnerId || "default",
            partnerName: partnerName || items[0]?.partnerName || "QuickPress Partner",
            isOnline: true,
            items,
            subtotal: items.reduce((s, it) => s + it.price * it.qty, 0),
          },
        ];

  const isMultiStore = sections.length > 1;

  return (
    <section aria-label="Laundry Basket" className="space-y-2.5">
      {isMultiStore && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/75 px-3.5 py-2.5 flex items-start justify-between gap-2">
          <div>
            <p className="text-[12px] font-extrabold text-emerald-950">
              Multi-Store Checkout · {sections.length} Separate Orders
            </p>
            <p className="text-[11px] font-medium text-emerald-800 mt-0.5 leading-snug">
              Pay once below. Each store receives its own pickup request, rider &amp; tracking code.
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-white border border-emerald-200 px-2 py-0.5 text-[10px] font-extrabold text-[#059669]">
            {sections.length} Pickups
          </span>
        </div>
      )}

      {sections.map((section, idx) => {
        const isClosed = section.isOnline === false;
        return (
          <div
            key={section.partnerId || idx}
            className={`bg-white rounded-[20px] border shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden ${
              isClosed ? "border-rose-300" : "border-zinc-200/90"
            }`}
          >
            <div className="px-3.5 py-2.5 border-b border-zinc-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Store className="size-3.5 text-[#059669] shrink-0" />
                <h2 className="text-[11.5px] font-extrabold uppercase tracking-wider text-zinc-700 truncate">
                  {isMultiStore ? `Order ${idx + 1} · ${section.partnerName}` : "Garments Added"}
                </h2>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!isMultiStore && (section.partnerName || partnerName) && (
                  <span className="text-[11.5px] font-semibold text-zinc-500 truncate max-w-[160px]">
                    {section.partnerName || partnerName}
                  </span>
                )}
                {isMultiStore && typeof section.distanceKm === "number" && (
                  <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-bold text-zinc-600 tabular-nums">
                    {section.distanceKm.toFixed(1)} km · ₹{section.subtotal}
                  </span>
                )}
              </div>
            </div>

            {isClosed && (
              <div className="px-3.5 py-2 bg-rose-50 border-b border-rose-200 flex items-center gap-2 text-[11.5px] font-semibold text-rose-800">
                <AlertTriangle className="size-3.5 shrink-0 text-rose-600" />
                <span>
                  {section.partnerName} is currently offline — remove its items to place order.
                </span>
              </div>
            )}

            <div className="divide-y divide-zinc-100">
              {section.items.map((item) => {
                const photoUrl = getServiceImage(item);

                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-3 bg-white"
                  >
                    <div className="relative size-11 shrink-0 overflow-hidden rounded-[11px] border border-zinc-200 bg-zinc-50">
                      <img
                        src={photoUrl}
                        alt={item.name}
                        className="size-full object-cover"
                        loading="lazy"
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-bold text-zinc-950">
                        {item.name}
                      </p>
                      <p className="text-[11.5px] font-medium text-zinc-500 tabular-nums mt-0.5">
                        {item.categoryName ? `${item.categoryName} · ` : ""}₹{item.price}/{item.unit || "item"}
                      </p>
                    </div>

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

            <button
              type="button"
              onClick={() => onAddMore(section.partnerId !== "default" ? section.partnerId : undefined)}
              className="w-full px-3.5 py-2.5 bg-zinc-50/80 hover:bg-zinc-100/80 border-t border-zinc-100 flex items-center justify-between gap-2 text-xs font-bold text-[#059669] transition-colors cursor-pointer"
            >
              <span className="truncate">
                + Add more items{section.partnerName ? ` from ${section.partnerName}` : ""}
              </span>
              <ChevronRight className="size-3.5 shrink-0 stroke-[2.4]" />
            </button>
          </div>
        );
      })}
    </section>
  );
}

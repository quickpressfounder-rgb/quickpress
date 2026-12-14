import React from "react";
import { MapPin, Phone } from "lucide-react";
import type { Address } from "@/api/customer/cart-api";

interface CheckoutAddressCardProps {
  selectedPickup?: Address | null;
  selectedDelivery?: Address | null;
  sameAsPickup: boolean;
  setSameAsPickup: (val: boolean) => void;
  onOpenPickupPicker: () => void;
  onOpenDeliveryPicker: () => void;
  customerName: string;
  customerPhone: string;
  onOpenContactModal: () => void;
  isRefreshing?: boolean;
}

export function CheckoutAddressCard({
  selectedPickup,
  selectedDelivery,
  sameAsPickup,
  setSameAsPickup,
  onOpenPickupPicker,
  onOpenDeliveryPicker,
  customerName,
  customerPhone,
  onOpenContactModal,
  isRefreshing = false,
}: CheckoutAddressCardProps) {
  const contactSummary = customerName
    ? customerPhone
      ? `${customerName} · +91 ${customerPhone}`
      : customerName
    : customerPhone
    ? `+91 ${customerPhone}`
    : "Add receiver name & mobile number";

  return (
    <section aria-label="Delivery Address & Contact">
      <div className="bg-white rounded-[20px] border border-zinc-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.03)] p-3.5">
        {/* Pickup Address Row */}
        {isRefreshing && !selectedPickup ? (
          <div className="animate-pulse space-y-2 py-1">
            <div className="h-3.5 w-28 bg-zinc-200 rounded" />
            <div className="h-3 w-48 bg-zinc-100 rounded" />
          </div>
        ) : (
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-emerald-50 text-[#059669] mt-0.5">
                <MapPin className="size-4 stroke-[2.2]" />
              </div>
              {selectedPickup ? (
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[13.5px] font-extrabold text-zinc-950 tracking-tight">
                      Pickup at {selectedPickup.label || "Home"}
                    </span>
                    {selectedPickup.isDefault && (
                      <span className="text-[11px] font-medium text-zinc-500">
                        · Default
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-600 leading-snug mt-0.5 line-clamp-2">
                    {selectedPickup.line}
                    {selectedPickup.city ? `, ${selectedPickup.city}` : ""}
                    {selectedPickup.pincode ? ` · ${selectedPickup.pincode}` : ""}
                  </p>
                </div>
              ) : (
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-extrabold text-zinc-950">Select Pickup Address</p>
                  <p className="text-xs text-zinc-500 mt-0.5">Choose your doorstep pickup location</p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenPickupPicker}
              className="text-xs font-bold text-[#059669] hover:bg-emerald-50 px-1.5 py-1 rounded-md transition-colors cursor-pointer shrink-0"
            >
              {selectedPickup ? "Change" : "Select"}
            </button>
          </div>
        )}

        {/* Compact Single-Line Receiver Contact Row */}
        <div className="mt-2.5 pt-2.5 border-t border-zinc-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <Phone className="size-3.5 shrink-0 text-zinc-500 stroke-[2]" />
            <p className="truncate text-xs font-semibold text-zinc-900 tabular-nums">
              {contactSummary}
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenContactModal}
            className="text-xs font-bold text-[#059669] hover:bg-emerald-50 px-1.5 py-0.5 rounded-md transition-colors cursor-pointer shrink-0"
          >
            Edit
          </button>
        </div>

        {/* Return Garments Switch */}
        <div className="mt-2.5 pt-2.5 border-t border-zinc-100 flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-zinc-600">
            Return garments to same address
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={sameAsPickup}
            aria-label="Return garments to same address"
            onClick={() => setSameAsPickup(!sameAsPickup)}
            className={`relative h-[20px] w-[36px] shrink-0 rounded-full transition-colors cursor-pointer ${
              sameAsPickup ? "bg-[#059669]" : "bg-zinc-300"
            }`}
          >
            <span
              className={`absolute top-[2px] left-[2px] size-4 rounded-full bg-white shadow-xs transition-transform ${
                sameAsPickup ? "translate-x-4" : "translate-x-0"
              }`}
            />
          </button>
        </div>

        {/* Dropoff Address (if different from pickup) */}
        {!sameAsPickup && (
          <div className="mt-2.5 pt-2.5 border-t border-dashed border-zinc-200 flex items-start justify-between gap-3 animate-in fade-in duration-150">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-zinc-950">
                {selectedDelivery?.label || "Dropoff"} (Return)
              </p>
              {selectedDelivery ? (
                <p className="text-xs text-zinc-600 truncate mt-0.5">
                  {selectedDelivery.line}
                  {selectedDelivery.city ? `, ${selectedDelivery.city}` : ""}
                </p>
              ) : (
                <p className="text-xs text-zinc-500 mt-0.5">Select return address</p>
              )}
            </div>
            <button
              type="button"
              onClick={onOpenDeliveryPicker}
              className="text-xs font-bold text-[#059669] hover:bg-emerald-50 px-1.5 py-0.5 rounded-md cursor-pointer shrink-0"
            >
              Change
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

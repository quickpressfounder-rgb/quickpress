import React from "react";
import { MapPin, User } from "lucide-react";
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

function getInitials(name: string): string {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  const first = parts[0];
  const last = parts[parts.length - 1];
  if (!first) return "";
  if (parts.length === 1 || !last) return first.slice(0, 2).toUpperCase();
  return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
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
  const initials = getInitials(customerName);

  return (
    <section aria-label="Delivery Address & Contact">
      <div className="bg-white rounded-2xl border border-slate-200 p-4">
        {/* Pickup Address Row */}
        {isRefreshing && !selectedPickup ? (
          <div className="animate-pulse space-y-2 py-1">
            <div className="h-3.5 w-24 bg-slate-200 rounded" />
            <div className="h-3 w-48 bg-slate-100 rounded" />
          </div>
        ) : (
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-900 mt-0.5">
                <MapPin className="size-4 stroke-[2]" />
              </div>
              {selectedPickup ? (
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-bold text-slate-900 tracking-tight">
                      {selectedPickup.label || "Home"}
                    </span>
                    {selectedPickup.isDefault && (
                      <span className="text-[11px] font-medium text-slate-500">
                        · Default
                      </span>
                    )}
                  </div>
                  <p className="text-[13px] text-slate-600 leading-snug mt-0.5 line-clamp-2">
                    {selectedPickup.line}
                    {selectedPickup.city ? `, ${selectedPickup.city}` : ""}
                    {selectedPickup.pincode ? ` • ${selectedPickup.pincode}` : ""}
                  </p>
                </div>
              ) : (
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-900">Select Pickup Address</p>
                  <p className="text-xs text-slate-500 mt-0.5">Choose your doorstep pickup location</p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenPickupPicker}
              className="text-xs font-semibold text-[#0c831f] hover:bg-emerald-50 px-1.5 py-1 rounded-md transition-colors cursor-pointer shrink-0"
            >
              {selectedPickup ? "Change" : "Select"}
            </button>
          </div>
        )}

        <div className="h-px bg-slate-100 my-3" />

        {/* Receiver Contact Row */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="flex size-8.5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-900 text-xs font-bold">
              {initials || <User className="size-4 stroke-[2]" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-slate-900">
                {customerName ? customerName : "Add Contact Name"}
              </p>
              <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                {customerPhone ? `+91 ${customerPhone}` : "Mobile number required"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenContactModal}
            className="text-xs font-semibold text-[#0c831f] hover:bg-emerald-50 px-1.5 py-1 rounded-md transition-colors cursor-pointer shrink-0"
          >
            Edit
          </button>
        </div>

        <div className="h-px bg-slate-100 my-3" />

        {/* Return Garments Switch */}
        <div className="flex items-center justify-between gap-3">
          <span className="text-[12.5px] font-medium text-slate-600">
            Return garments to same address
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={sameAsPickup}
            aria-label="Return garments to same address"
            onClick={() => setSameAsPickup(!sameAsPickup)}
            className={`relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors cursor-pointer ${
              sameAsPickup ? "bg-[#0c831f]" : "bg-slate-300"
            }`}
          >
            <span
              className={`absolute top-[2px] left-[2px] size-[18px] rounded-full bg-white shadow-xs transition-transform ${
                sameAsPickup ? "translate-x-4" : "translate-x-0"
              }`}
            />
          </button>
        </div>

        {/* Dropoff Address (if different from pickup) */}
        {!sameAsPickup && (
          <div className="mt-3 pt-3 border-t border-dashed border-slate-200 flex items-start justify-between gap-3 animate-in fade-in duration-150">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-slate-900">
                {selectedDelivery?.label || "Dropoff"} (Return)
              </p>
              {selectedDelivery ? (
                <p className="text-xs text-slate-600 truncate mt-0.5">
                  {selectedDelivery.line}
                  {selectedDelivery.city ? `, ${selectedDelivery.city}` : ""}
                </p>
              ) : (
                <p className="text-xs text-slate-500 mt-0.5">Select return address</p>
              )}
            </div>
            <button
              type="button"
              onClick={onOpenDeliveryPicker}
              className="text-xs font-semibold text-[#0c831f] hover:bg-emerald-50 px-1.5 py-1 rounded-md cursor-pointer shrink-0"
            >
              Change
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

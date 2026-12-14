import React from "react";
import { ChevronRight, ShieldCheck } from "lucide-react";

interface CheckoutBillBreakdownProps {
  itemsSubtotal: number;
  deliveryFee: number;
  baseDeliveryFee: number;
  isFreeDelivery: boolean;
  handlingFee: number;
  packagingFee: number;
  platformFee: number;
  isSurgeActive: boolean;
  surgeFee: number;
  surgeBaseAmount: number;
  surgeReason: string;
  isSurgeWaived: boolean;
  isExpressActive: boolean;
  expressFee: number;
  memberDiscount: number;
  clubAddon: boolean;
  gst: number;
  couponDiscount: number;
  appliedCoupon: string | null;
  grandTotal: number;
  savings: number;
  onOpenPolicyModal: () => void;
}

export function CheckoutBillBreakdown({
  itemsSubtotal,
  deliveryFee,
  baseDeliveryFee,
  isFreeDelivery,
  handlingFee,
  packagingFee,
  platformFee,
  isSurgeActive,
  surgeFee,
  surgeBaseAmount,
  surgeReason,
  isSurgeWaived,
  isExpressActive,
  expressFee,
  memberDiscount,
  clubAddon,
  gst,
  couponDiscount,
  appliedCoupon,
  grandTotal,
  savings,
  onOpenPolicyModal,
}: CheckoutBillBreakdownProps) {
  const combinedFee = handlingFee + packagingFee + platformFee;

  return (
    <section aria-label="Bill Breakdown" className="space-y-2.5">
      {/* Tabular Bill Ledger Card */}
      <div className="bg-white rounded-[20px] border border-zinc-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-zinc-100">
          <h2 className="text-[11.5px] font-extrabold uppercase tracking-wider text-zinc-600">
            Bill Summary
          </h2>
        </div>

        <div className="px-3.5 py-3 space-y-2 text-[12.5px] text-zinc-600">
          {/* Items Total */}
          <div className="flex justify-between items-center">
            <span>Items Total</span>
            <span className="font-bold text-zinc-950 tabular-nums">₹{itemsSubtotal}</span>
          </div>

          {/* Delivery Fee */}
          <div className="flex justify-between items-center">
            <span>Delivery Fee</span>
            <div className="flex items-center gap-1.5 tabular-nums">
              {isFreeDelivery ? (
                <>
                  <span className="text-xs line-through text-zinc-400">₹{baseDeliveryFee}</span>
                  <span className="font-bold text-[#059669]">FREE</span>
                </>
              ) : (
                <span className="font-bold text-zinc-950">₹{deliveryFee}</span>
              )}
            </div>
          </div>

          {/* Handling, Packaging & Platform Fee */}
          {combinedFee > 0 && (
            <div className="flex justify-between items-center">
              <span>
                {packagingFee > 0
                  ? "Handling, Packaging & Platform Fee"
                  : handlingFee > 0 && platformFee > 0
                  ? "Handling & Platform Fee"
                  : handlingFee > 0
                  ? "Handling Fee"
                  : "Platform Fee"}
              </span>
              <span className="font-bold text-zinc-950 tabular-nums">₹{combinedFee}</span>
            </div>
          )}

          {/* Express Pickup */}
          {isExpressActive && (
            <div className="flex justify-between items-center">
              <span>15-Min Priority Pickup</span>
              <span className="font-bold text-zinc-950 tabular-nums">+₹{expressFee}</span>
            </div>
          )}

          {/* Surge Fee */}
          {isSurgeActive && (
            <div className="flex justify-between items-center">
              <span className="truncate pr-2">
                {surgeReason}
                {isSurgeWaived ? " (Club Waived)" : ""}
              </span>
              <div className="flex items-center gap-1.5 tabular-nums shrink-0">
                {isSurgeWaived ? (
                  <>
                    <span className="text-xs line-through text-zinc-400">₹{surgeBaseAmount}</span>
                    <span className="font-bold text-[#059669]">FREE</span>
                  </>
                ) : (
                  <span className="font-bold text-zinc-950">+₹{surgeFee}</span>
                )}
              </div>
            </div>
          )}

          {/* Club Pass Subscription */}
          {clubAddon && (
            <div className="flex justify-between items-center">
              <span>QuickPress+ Pass (3 Mo)</span>
              <span className="font-bold text-zinc-950 tabular-nums">₹99</span>
            </div>
          )}

          {/* Club Member Discount */}
          {memberDiscount > 0 && (
            <div className="flex justify-between items-center text-[#059669]">
              <span>Club Member Discount (10%)</span>
              <span className="font-bold tabular-nums">-₹{memberDiscount}</span>
            </div>
          )}

          {/* Coupon Discount */}
          {couponDiscount > 0 && (
            <div className="flex justify-between items-center text-[#059669]">
              <span>Coupon ({appliedCoupon || "DISCOUNT"})</span>
              <span className="font-bold tabular-nums">-₹{couponDiscount}</span>
            </div>
          )}

          {/* GST & Taxes */}
          <div className="flex justify-between items-center">
            <span>GST &amp; Taxes</span>
            <span className="font-bold text-zinc-950 tabular-nums">₹{gst}</span>
          </div>

          {/* Grand Total Row */}
          <div className="pt-2.5 mt-1 border-t border-zinc-200 flex justify-between items-baseline">
            <div>
              <p className="text-[13.5px] font-extrabold text-zinc-950">To Pay</p>
              <p className="text-[10.5px] text-zinc-500">Inclusive of all taxes</p>
            </div>
            <span className="text-[17px] font-extrabold text-zinc-950 tabular-nums">
              ₹{grandTotal}
            </span>
          </div>
        </div>

        {/* Mint Savings Footer Strip (Zero Emoji) */}
        {savings > 0 && (
          <div className="bg-emerald-50 border-t border-emerald-200 px-3.5 py-2 flex items-center justify-between text-xs font-bold text-emerald-900">
            <span>Total savings on this order</span>
            <span className="tabular-nums">₹{savings}</span>
          </div>
        )}
      </div>

      {/* Compact Garment Care Guarantee Link Row */}
      <button
        type="button"
        onClick={onOpenPolicyModal}
        className="w-full rounded-[18px] border border-zinc-200/90 bg-white px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-zinc-50 transition-colors cursor-pointer shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
      >
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheck className="size-4 shrink-0 text-[#059669] stroke-[2]" />
          <span className="text-xs font-semibold text-zinc-700 truncate">
            100% Garment Care Guarantee
          </span>
        </div>
        <span className="text-xs font-bold text-[#059669] flex items-center gap-0.5 shrink-0">
          <span>Read policy</span>
          <ChevronRight className="size-3.5 stroke-[2.2]" />
        </span>
      </button>
    </section>
  );
}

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
      <div className="px-0.5">
        <h2 className="text-xs font-semibold text-slate-600 tracking-tight">
          Bill Summary
        </h2>
      </div>

      {/* Tabular Bill Ledger Card */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3.5 space-y-2.5 text-[13px] text-slate-600">
          {/* Items Total */}
          <div className="flex justify-between items-center">
            <span>Items Total</span>
            <span className="font-semibold text-slate-900 tabular-nums">₹{itemsSubtotal}</span>
          </div>

          {/* Delivery Fee */}
          <div className="flex justify-between items-center">
            <span>Delivery Fee</span>
            <div className="flex items-center gap-1.5 tabular-nums">
              {isFreeDelivery ? (
                <>
                  <span className="text-xs line-through text-slate-400">₹{baseDeliveryFee}</span>
                  <span className="font-bold text-[#0c831f]">FREE</span>
                </>
              ) : (
                <span className="font-semibold text-slate-900">₹{deliveryFee}</span>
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
              <span className="font-semibold text-slate-900 tabular-nums">₹{combinedFee}</span>
            </div>
          )}

          {/* Express Pickup */}
          {isExpressActive && (
            <div className="flex justify-between items-center">
              <span>15-Min Priority Pickup</span>
              <span className="font-semibold text-slate-900 tabular-nums">+₹{expressFee}</span>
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
                    <span className="text-xs line-through text-slate-400">₹{surgeBaseAmount}</span>
                    <span className="font-bold text-[#0c831f]">FREE</span>
                  </>
                ) : (
                  <span className="font-semibold text-slate-900">+₹{surgeFee}</span>
                )}
              </div>
            </div>
          )}

          {/* Club Pass Subscription */}
          {clubAddon && (
            <div className="flex justify-between items-center">
              <span>QuickPress Club Pass (3 Mo)</span>
              <span className="font-semibold text-slate-900 tabular-nums">₹99</span>
            </div>
          )}

          {/* Club Member Discount */}
          {memberDiscount > 0 && (
            <div className="flex justify-between items-center text-[#0c831f]">
              <span>Club Member Discount (10%)</span>
              <span className="font-bold tabular-nums">-₹{memberDiscount}</span>
            </div>
          )}

          {/* Coupon Discount */}
          {couponDiscount > 0 && (
            <div className="flex justify-between items-center text-[#0c831f]">
              <span>Coupon ({appliedCoupon || "DISCOUNT"})</span>
              <span className="font-bold tabular-nums">-₹{couponDiscount}</span>
            </div>
          )}

          {/* GST & Taxes */}
          <div className="flex justify-between items-center">
            <span>GST &amp; Taxes</span>
            <span className="font-semibold text-slate-900 tabular-nums">₹{gst}</span>
          </div>

          {/* Grand Total Row */}
          <div className="pt-3 mt-1 border-t border-slate-200 flex justify-between items-baseline">
            <div>
              <p className="text-sm font-bold text-slate-900">To Pay</p>
              <p className="text-[11px] text-slate-500">Inclusive of all taxes</p>
            </div>
            <span className="text-[17px] font-extrabold text-slate-900 tabular-nums">
              ₹{grandTotal}
            </span>
          </div>
        </div>

        {/* Mint Savings Footer Strip (Zero Emoji) */}
        {savings > 0 && (
          <div className="bg-emerald-50 border-t border-emerald-200 px-4 py-2.5 flex items-center justify-between text-xs font-semibold text-emerald-900">
            <span>Total savings on this order</span>
            <span className="tabular-nums font-bold">₹{savings}</span>
          </div>
        )}
      </div>

      {/* Compact Garment Care Guarantee Link Row */}
      <button
        type="button"
        onClick={onOpenPolicyModal}
        className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheck className="size-4 shrink-0 text-[#0c831f] stroke-[2]" />
          <span className="text-xs font-medium text-slate-600 truncate">
            100% Garment Care Guarantee
          </span>
        </div>
        <span className="text-xs font-semibold text-[#0c831f] flex items-center gap-0.5 shrink-0">
          <span>Read policy</span>
          <ChevronRight className="size-3.5 stroke-[2]" />
        </span>
      </button>
    </section>
  );
}

import React from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import { Link } from "@tanstack/react-router";
import {
  formatPaymentPreferenceLabel,
  type RememberedPaymentPreference,
} from "@/api/customer/payment-preference";

interface CheckoutStickyBottomBarProps {
  grandTotal: number;
  placingOrder: boolean;
  selectedPayment?: RememberedPaymentPreference | null | undefined;
  minOrderShortfall?: number;
  minOrderValue?: number;
  onProceed: () => void;
  onOpenPaymentDrawer: () => void;
  onOpenPolicyModal: () => void;
}

export function CheckoutStickyBottomBar({
  grandTotal,
  placingOrder,
  selectedPayment,
  minOrderShortfall = 0,
  minOrderValue = 0,
  onProceed,
  onOpenPaymentDrawer,
  onOpenPolicyModal,
}: CheckoutStickyBottomBarProps) {
  const paymentLabel = formatPaymentPreferenceLabel(selectedPayment);
  const hasSavedOnlineMethod = Boolean(selectedPayment);
  const isBelowMinOrder = minOrderShortfall > 0;
  const ctaText = isBelowMinOrder
    ? `Add ₹${minOrderShortfall} more (Min ₹${Math.round(minOrderValue)})`
    : hasSavedOnlineMethod
      ? selectedPayment?.type === "saved_card"
        ? `Enter CVV & Pay ₹${grandTotal}`
        : `Pay ₹${grandTotal}`
      : `Proceed to Pay ₹${grandTotal}`;

  return (
    <aside className="fixed inset-x-0 bottom-0 z-40 bg-white/95 backdrop-blur-md border-t border-zinc-200 shadow-[0_-6px_18px_rgba(15,23,42,0.05)] px-4 pt-2.5 pb-[max(0.875rem,calc(env(safe-area-inset-bottom,0px)+0.5rem))]">
      <div className="mx-auto max-w-md flex items-center justify-between gap-3">
        {/* Left: Compact Payment Selector */}
        <button
          type="button"
          onClick={onOpenPaymentDrawer}
          className="min-w-0 max-w-[44%] text-left py-0.5 cursor-pointer group"
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
            {hasSavedOnlineMethod ? "Pay using" : "To Pay"}
          </p>
          <div className="flex items-center gap-1 mt-0.5 text-[12.5px] font-extrabold text-zinc-950 group-hover:text-[#059669] transition-colors">
            <span className="truncate">
              {hasSavedOnlineMethod ? paymentLabel : "Select payment method"}
            </span>
            <ChevronDown className="size-3.5 shrink-0 stroke-[2.4]" />
          </div>
        </button>

        {/* Right: Focused Storefront-Matched Primary Pay CTA */}
        <button
          type="button"
          disabled={placingOrder}
          onClick={onProceed}
          className="flex-1 flex h-[46px] min-w-0 items-center justify-center gap-1.5 rounded-[14px] bg-[#059669] hover:bg-[#047857] disabled:opacity-50 px-3.5 text-white font-extrabold text-sm tracking-tight tabular-nums active:scale-98 transition-all cursor-pointer"
        >
          {placingOrder ? (
            <>
              <Loader2 className="size-4 shrink-0 animate-spin" />
              <span className="truncate">Processing...</span>
            </>
          ) : (
            <span className="truncate">{ctaText}</span>
          )}
        </button>
      </div>

      {/* Quiet Micro Legal Disclosure */}
      <p className="mx-auto max-w-md pt-1.5 text-center text-[10.5px] text-zinc-400">
        By placing this order you agree to QuickPress{" "}
        <Link
          to="/legal/$docSlug"
          params={{ docSlug: "terms-of-service" }}
          className="underline hover:text-zinc-600 cursor-pointer"
        >
          Terms
        </Link>
        {" & "}
        <button
          type="button"
          onClick={onOpenPolicyModal}
          className="underline hover:text-zinc-600 cursor-pointer inline"
        >
          Care Policy
        </button>
        .
      </p>
    </aside>
  );
}

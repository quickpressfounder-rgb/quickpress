import React, { useState } from "react";
import { Check, Tag } from "lucide-react";

interface CheckoutCouponsSectionProps {
  appliedCoupon: string | null;
  couponDiscount: number;
  onApplyCoupon: (code: string) => void;
  onRemoveCoupon: () => void;
  clubAddon: boolean;
  onToggleClubAddon: (val: boolean) => void;
  isMember: boolean;
}

const AVAILABLE_PROMOS = [
  { code: "WELCOME50", desc: "Flat ₹50 off" },
  { code: "FIRSTFREE", desc: "Save ₹75" },
];

export function CheckoutCouponsSection({
  appliedCoupon,
  couponDiscount,
  onApplyCoupon,
  onRemoveCoupon,
  clubAddon,
  onToggleClubAddon,
  isMember,
}: CheckoutCouponsSectionProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [customCode, setCustomCode] = useState("");

  return (
    <section aria-label="Coupons and Club" className="space-y-2">
      <div className="px-0.5">
        <h2 className="text-xs font-semibold text-slate-600 tracking-tight">
          Offers &amp; Membership
        </h2>
      </div>

      {/* Coupons Card */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`flex size-8 shrink-0 items-center justify-center rounded-full transition-colors ${
                appliedCoupon
                  ? "bg-emerald-50 text-[#0c831f]"
                  : "bg-slate-100 text-slate-900"
              }`}
            >
              <Tag className="size-3.5 stroke-[2]" />
            </div>
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-slate-900 truncate">
                {appliedCoupon ? `${appliedCoupon} applied` : "Apply Coupon Code"}
              </p>
              <p
                className={`text-xs truncate mt-0.5 ${
                  appliedCoupon ? "font-semibold text-[#0c831f]" : "text-slate-500"
                }`}
              >
                {appliedCoupon
                  ? `You saved ₹${couponDiscount} on this order`
                  : "WELCOME50 • Save ₹50 on first order"}
              </p>
            </div>
          </div>

          {appliedCoupon ? (
            <button
              type="button"
              onClick={onRemoveCoupon}
              className="text-xs font-semibold text-red-600 hover:bg-red-50 px-2 py-1 rounded-md transition-colors cursor-pointer shrink-0"
            >
              Remove
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setDrawerOpen((prev) => !prev)}
              className="text-xs font-semibold text-[#0c831f] hover:bg-emerald-50 px-2 py-1 rounded-md transition-colors cursor-pointer shrink-0"
            >
              {drawerOpen ? "Hide" : "View offers"}
            </button>
          )}
        </div>

        {/* Expandable Clean Offer Drawer */}
        {!appliedCoupon && drawerOpen && (
          <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-3 space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              {AVAILABLE_PROMOS.map((promo) => (
                <button
                  key={promo.code}
                  type="button"
                  onClick={() => {
                    onApplyCoupon(promo.code);
                    setDrawerOpen(false);
                  }}
                  className="bg-white border border-slate-200 hover:border-[#0c831f] rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 tracking-wide truncate">
                      {promo.code}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">{promo.desc}</p>
                  </div>
                  <span className="text-xs font-semibold text-[#0c831f] shrink-0">Apply</span>
                </button>
              ))}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={customCode}
                onChange={(e) => setCustomCode(e.target.value.toUpperCase())}
                placeholder="Enter coupon code"
                className="flex-1 h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold uppercase text-slate-900 placeholder:normal-case placeholder:font-normal placeholder:text-slate-400 focus:border-[#0c831f] focus:outline-hidden"
              />
              <button
                type="button"
                onClick={() => {
                  if (customCode.trim()) {
                    onApplyCoupon(customCode.trim());
                    setCustomCode("");
                    setDrawerOpen(false);
                  }
                }}
                className="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold active:scale-97 transition-all cursor-pointer shrink-0"
              >
                Apply
              </button>
            </div>
          </div>
        )}
      </div>

      {/* QuickPress Club Pass Clean White Hairline Card */}
      {!isMember && (
        <button
          type="button"
          aria-pressed={clubAddon}
          onClick={() => onToggleClubAddon(!clubAddon)}
          className={`w-full rounded-2xl border px-4 py-3.5 text-left transition-colors cursor-pointer flex items-center justify-between gap-3 ${
            clubAddon
              ? "border-[#0c831f] bg-[#fcfffd]"
              : "border-slate-200 bg-white hover:border-slate-300"
          }`}
        >
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-slate-900">
              QuickPress Club — 3 Months{" "}
              <span className="font-medium text-slate-500 tabular-nums">(+₹99)</span>
            </p>
            <p className="text-xs text-slate-500 truncate mt-0.5">
              Free delivery, 10% extra off &amp; zero surge fee
            </p>
          </div>

          <div
            className={`size-5 rounded-full flex items-center justify-center border shrink-0 transition-colors ${
              clubAddon
                ? "bg-[#0c831f] border-[#0c831f] text-white"
                : "border-slate-300 bg-white"
            }`}
          >
            {clubAddon && <Check className="size-3 stroke-[3]" />}
          </div>
        </button>
      )}
    </section>
  );
}

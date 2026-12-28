import React, { useEffect, useState } from "react";
import { ChevronRight, Loader2, Tag } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { fetchCoupons, type Coupon } from "@/api/customer/offers-api";

interface CheckoutCouponsSectionProps {
  appliedCoupon: string | null;
  couponDiscount: number;
  onApplyCoupon: (code: string) => void;
  onRemoveCoupon: () => void;
  isMember: boolean;
  itemsSubtotal?: number;
}

export function CheckoutCouponsSection({
  appliedCoupon,
  couponDiscount,
  onApplyCoupon,
  onRemoveCoupon,
  isMember,
  itemsSubtotal = 0,
}: CheckoutCouponsSectionProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [customCode, setCustomCode] = useState("");
  const [liveCoupons, setLiveCoupons] = useState<Coupon[]>([]);
  const [loadingCoupons, setLoadingCoupons] = useState(true);

  useEffect(() => {
    let active = true;
    fetchCoupons()
      .then((rows) => {
        if (active && Array.isArray(rows)) setLiveCoupons(rows);
      })
      .catch(() => {
        if (active) setLiveCoupons([]);
      })
      .finally(() => {
        if (active) setLoadingCoupons(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const previewHeadline = liveCoupons[0]
    ? `${liveCoupons[0].code} · ${liveCoupons[0].discount}${liveCoupons[0].minOrder > 0 ? ` (min ₹${liveCoupons[0].minOrder})` : ""}`
    : "Tap View offers or enter coupon code";

  return (
    <section aria-label="Coupons and Club">
      {/* Unified Coupons & QuickPress+ Pass Card */}
      <div className="bg-white rounded-[20px] border border-zinc-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-3.5 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`flex size-8 shrink-0 items-center justify-center rounded-[10px] transition-colors ${
                appliedCoupon
                  ? "bg-emerald-50 text-[#059669]"
                  : "bg-zinc-100 text-zinc-900"
              }`}
            >
              <Tag className="size-3.5 stroke-[2]" />
            </div>
            <div className="min-w-0">
              <p className="text-[13px] font-bold text-zinc-950 truncate">
                {appliedCoupon ? `${appliedCoupon} applied` : "Apply Coupon Code"}
              </p>
              <p
                className={`text-xs truncate mt-0.5 ${
                  appliedCoupon ? "font-bold text-[#059669]" : "text-zinc-500"
                }`}
              >
                {appliedCoupon
                  ? `You saved ₹${couponDiscount} on this order`
                  : previewHeadline}
              </p>
            </div>
          </div>

          {appliedCoupon ? (
            <button
              type="button"
              onClick={onRemoveCoupon}
              className="text-xs font-bold text-red-600 hover:bg-red-50 px-2 py-1 rounded-md transition-colors cursor-pointer shrink-0"
            >
              Remove
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setDrawerOpen((prev) => !prev)}
              className="text-xs font-bold text-[#059669] hover:bg-emerald-50 px-2 py-1 rounded-md transition-colors cursor-pointer shrink-0"
            >
              {drawerOpen ? "Hide" : `View offers${liveCoupons.length > 0 ? ` (${liveCoupons.length})` : ""}`}
            </button>
          )}
        </div>

        {/* Expandable Live Admin Offer Drawer */}
        {!appliedCoupon && drawerOpen && (
          <div className="border-t border-zinc-100 bg-zinc-50/70 px-3.5 py-3 space-y-2.5">
            {loadingCoupons ? (
              <div className="flex items-center justify-center py-3 text-xs text-zinc-500 gap-2">
                <Loader2 className="size-3.5 animate-spin" />
                <span>Loading active coupons...</span>
              </div>
            ) : liveCoupons.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {liveCoupons.map((promo) => {
                  const shortfall = promo.minOrder > 0 && itemsSubtotal > 0 && itemsSubtotal < promo.minOrder
                    ? Math.ceil(promo.minOrder - itemsSubtotal)
                    : 0;
                  return (
                    <button
                      key={promo.id || promo.code}
                      type="button"
                      onClick={() => {
                        onApplyCoupon(promo.code);
                        if (shortfall === 0) setDrawerOpen(false);
                      }}
                      className="bg-white border border-zinc-200 hover:border-[#059669] rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-zinc-950 tracking-wide truncate">
                          {promo.code}
                        </p>
                        <p className="text-[11px] font-medium text-emerald-700 truncate">
                          {promo.discount}
                          {promo.minOrder > 0 ? ` · Min ₹${promo.minOrder}` : ""}
                        </p>
                      </div>
                      <span className={`text-xs font-bold shrink-0 ${shortfall > 0 ? "text-amber-600" : "text-[#059669]"}`}>
                        {shortfall > 0 ? `+₹${shortfall}` : "Apply"}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">Enter a promo code below if you have one.</p>
            )}

            <div className="flex gap-2">
              <input
                type="text"
                value={customCode}
                onChange={(e) => setCustomCode(e.target.value.toUpperCase())}
                placeholder="Enter coupon code"
                className="flex-1 h-9 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-semibold uppercase text-zinc-950 placeholder:normal-case placeholder:font-normal placeholder:text-zinc-400 focus:border-[#059669] focus:outline-hidden"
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
                className="h-9 px-4 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-bold active:scale-97 transition-all cursor-pointer shrink-0"
              >
                Apply
              </button>
            </div>
          </div>
        )}

        {/* QuickPress+ Membership Link */}
        {!isMember && (
          <Link
            to="/membership"
            className="w-full border-t border-zinc-100 px-3.5 py-3 text-left transition-colors flex items-center justify-between gap-3 bg-white hover:bg-zinc-50/60"
          >
            <div className="min-w-0">
              <p className="text-[12.5px] font-bold text-zinc-950">
                QuickPress+ Pass{" "}
                <span className="font-medium text-emerald-700">Verified Plans</span>
              </p>
              <p className="text-[11.5px] text-zinc-500 truncate mt-0.5">
                Free delivery, member discounts &amp; zero surge fee
              </p>
            </div>
            <ChevronRight className="size-4 text-zinc-400 shrink-0" />
          </Link>
        )}
      </div>
    </section>
  );
}

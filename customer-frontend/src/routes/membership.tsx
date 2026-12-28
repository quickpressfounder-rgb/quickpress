import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  Check,
  ChevronDown,
  ChevronRight,
  CloudOff,
  CreditCard,
  Loader2,
  Package,
  ShieldCheck,
  SlidersHorizontal,
  Truck,
  X,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { BottomNav } from "@/components/home/BottomNav";
import { FloatingCartBar } from "@/components/cart/FloatingCartBar";
import {
  BlinkitPaymentDrawer,
  type CustomOrderPayParams,
} from "@/components/payment/BlinkitPaymentDrawer";
import { EmptyState } from "@/components/common/EmptyState";
import {
  MembershipHistorySkeleton,
  MembershipSkeleton,
} from "@/components/membership/MembershipSkeletons";
import { NotificationBellAction, ScreenTopBar } from "@/components/rewards/ScreenTopBar";
import { isApiError } from "@/api/core/errors";
import { isOnline, onNetworkChange } from "@/api/customer/api/network";
import {
  cancelMembership,
  fetchMembership,
  fetchMembershipHistory,
  fetchMembershipPlans,
  formatMembershipDate,
  formatMembershipPrice,
  payMembershipWithRazorpay,
  subscribeMembership,
  type BillingCycle,
  type Membership,
  type MembershipHistory,
  type MembershipPlan,
  type MembershipPlanId,
  type MembershipPlans,
} from "@/api/customer/membership-api";
import { apiBaseUrl } from "@/api/customer/api/config";
import { readToken } from "@/api/core/session-store";
import { downloadAuthenticatedFile } from "@/lib/file-download";
import { useAuthGuard } from "@/hooks/useAuthGuard";

export const Route = createFileRoute("/membership")({
  head: () => ({
    meta: [
      { title: "Quick+ — QuickPress" },
      {
        name: "description",
        content:
          "Join Quick+ for ₹0 Pickup & Delivery, flat member discounts, and priority wash queues.",
      },
      { property: "og:title", content: "Quick+ — QuickPress" },
      { property: "og:type", content: "website" },
    ],
  }),
  component: MembershipScreen,
});

type MemberTabId = "overview" | "savings" | "switch" | "billing";
type ExploreTabId = "plans" | "perks" | "calculator" | "compare" | "faqs";

const TIER_ACCENT: Record<
  string,
  { borderTop: string; accentText: string; pillBg: string; pillBorder: string }
> = {
  silver: {
    borderTop: "border-t-[#0284C7]",
    accentText: "text-[#0284C7]",
    pillBg: "bg-sky-50",
    pillBorder: "border-sky-200",
  },
  gold: {
    borderTop: "border-t-[#0C831F]",
    accentText: "text-[#0C831F]",
    pillBg: "bg-emerald-50",
    pillBorder: "border-emerald-200",
  },
  platinum: {
    borderTop: "border-t-[#4338CA]",
    accentText: "text-[#4338CA]",
    pillBg: "bg-indigo-50",
    pillBorder: "border-indigo-200",
  },
  elite: {
    borderTop: "border-t-[#B45309]",
    accentText: "text-[#B45309]",
    pillBg: "bg-amber-50",
    pillBorder: "border-amber-200",
  },
};

function tierAccentFor(planId: string) {
  return TIER_ACCENT[planId.toLowerCase()] ?? TIER_ACCENT["gold"]!;
}

function getCyclePricing(plan: MembershipPlan, cycle: BillingCycle) {
  if (cycle === "yearly") {
    const price = plan.yearlyPrice;
    const baseline = plan.monthlyPrice * 12;
    const savings = plan.yearlySavings || Math.max(0, baseline - price);
    const savePct = baseline > 0 && savings > 0 ? Math.round((savings / baseline) * 100) : 0;
    return {
      price,
      savings,
      savePct,
      periodLabel: "Annual",
      unitSuffix: "/yr",
      validityDays: plan.yearlyValidityDays || 365,
      perMonth: Math.round(price / 12),
    };
  }
  if (cycle === "quarterly") {
    const qPrice =
      plan.quarterlyPrice && plan.quarterlyPrice > 0
        ? plan.quarterlyPrice
        : Math.round(plan.monthlyPrice * 2.7);
    const baseline = plan.monthlyPrice * 3;
    const savings = Math.max(0, baseline - qPrice);
    const savePct = baseline > 0 && savings > 0 ? Math.round((savings / baseline) * 100) : 0;
    return {
      price: qPrice,
      savings,
      savePct,
      periodLabel: "3 Months",
      unitSuffix: "/3 mo",
      validityDays: 90,
      perMonth: Math.round(qPrice / 3),
    };
  }
  return {
    price: plan.monthlyPrice,
    savings: 0,
    savePct: 0,
    periodLabel: "Monthly",
    unitSuffix: "/mo",
    validityDays: plan.validityDays || 30,
    perMonth: plan.monthlyPrice,
  };
}

function formatLimitLabel(value: number | undefined, suffix = ""): string {
  const n = Number(value ?? 0);
  if (n >= 999) return "Unlimited";
  return suffix ? `${n}${suffix}` : String(n);
}

function PlanHeroBanner({
  plan,
  cycle,
  onJumpToPlans,
}: {
  plan: MembershipPlan;
  cycle: BillingCycle;
  onJumpToPlans: () => void;
}) {
  const accent = tierAccentFor(plan.id);
  const badgeText = plan.badge || (plan.popular ? "Most Popular" : "Quick+ Pass");
  const deliveryCap = formatLimitLabel(plan.monthlyOrderLimit, "/mo");
  const pricing = getCyclePricing(plan, cycle);

  return (
    <section
      className={`overflow-hidden rounded-2xl border border-[#DDE5ED] border-t-[3px] ${accent.borderTop} bg-white shadow-2xs`}
    >
      {/* Top Daylight Emerald Band */}
      <div className="border-b border-[#DDE5ED] bg-[#F3FAF6] px-4 py-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="rounded-md bg-[#0C831F] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white">
              Quick+
            </span>
            <span className={`text-[11px] font-bold uppercase tracking-wide ${accent.accentText}`}>
              {plan.name} Tier
            </span>
          </div>
          {badgeText ? (
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold ${accent.accentText} ${accent.pillBg} ${accent.pillBorder}`}
            >
              {badgeText}
            </span>
          ) : null}
        </div>

        <h1 className="mt-2.5 text-[21px] font-extrabold leading-[1.2] tracking-tight text-[#0C0C0C]">
          Zero pickup fees &amp; flat savings on every laundry order.
        </h1>
        <p className="mt-1 text-[12px] font-medium text-slate-600">
          15-Min Express Pickup · 24-Hour Priority Wash · Cancel anytime
        </p>

        <div className="mt-3 flex items-center justify-between gap-3">
          <div className="flex items-baseline gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              {pricing.periodLabel}
            </span>
            <strong className="text-[20px] font-extrabold tracking-tight text-[#0C0C0C] font-mono tabular-nums">
              {formatMembershipPrice(pricing.price)}
            </strong>
            <span className="text-[11px] font-medium text-slate-500">{pricing.unitSuffix}</span>
          </div>

          <button
            type="button"
            onClick={onJumpToPlans}
            className="inline-flex h-8.5 items-center gap-1 rounded-xl bg-[#0C831F] hover:bg-[#096b18] px-3.5 text-[11.5px] font-bold text-white active:scale-[0.98] transition-all cursor-pointer"
          >
            <span>Explore Plans</span>
            <ChevronRight className="size-3.5 stroke-[2.5]" />
          </button>
        </div>
      </div>

      {/* Fact-Based Benefit KPI Strip */}
      <div className="grid grid-cols-3 divide-x divide-[#DDE5ED] bg-white">
        <div className="px-3 py-2.5">
          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            <Zap className="size-3 text-[#0C831F]" />
            <span>Off / Wash</span>
          </div>
          <strong className="mt-0.5 block text-[14.5px] font-extrabold tracking-tight text-[#0C0C0C] font-mono tabular-nums">
            {plan.discountPercent}% OFF
          </strong>
        </div>

        <div className="px-3 py-2.5">
          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            <Truck className="size-3 text-[#0C831F]" />
            <span>Free Delivery</span>
          </div>
          <strong className="mt-0.5 block text-[14.5px] font-extrabold tracking-tight text-[#0C0C0C] font-mono tabular-nums">
            {deliveryCap}
          </strong>
        </div>

        <div className="px-3 py-2.5">
          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            <ShieldCheck className="size-3 text-[#0C831F]" />
            <span>{plan.cashbackPercent > 0 ? "Cashback" : "Min Order"}</span>
          </div>
          <strong className="mt-0.5 block text-[14.5px] font-extrabold tracking-tight text-[#0C0C0C] font-mono tabular-nums">
            {plan.cashbackPercent > 0 ? `+${plan.cashbackPercent}%` : `₹${plan.freeDeliveryMinOrder}`}
          </strong>
        </div>
      </div>
    </section>
  );
}

function PlanSelectorSection({
  plans,
  cycle,
  onChangeCycle,
  selectedPlanId,
  onSelectPlan,
  activePlanId,
  activeCycle,
  pendingPlan,
  onSubscribe,
  showDeck = true,
  showSpecsAndCta = true,
}: {
  plans: MembershipPlan[];
  cycle: BillingCycle;
  onChangeCycle: (c: BillingCycle) => void;
  selectedPlanId: MembershipPlanId;
  onSelectPlan: (id: MembershipPlanId) => void;
  activePlanId?: MembershipPlanId | null;
  activeCycle?: BillingCycle | null;
  pendingPlan: MembershipPlanId | null;
  onSubscribe: (id: MembershipPlanId) => void;
  showDeck?: boolean;
  showSpecsAndCta?: boolean;
}) {
  const selectedPlan = useMemo(
    () => plans.find((p) => p.id === selectedPlanId) || plans[0] || null,
    [plans, selectedPlanId],
  );

  if (!selectedPlan) return null;

  const pricing = getCyclePricing(selectedPlan, cycle);
  const qSave = getCyclePricing(selectedPlan, "quarterly").savePct;
  const ySave = getCyclePricing(selectedPlan, "yearly").savePct;
  const isCurrent = Boolean(activePlanId && activePlanId === selectedPlan.id && activeCycle === cycle);
  const busy = pendingPlan === selectedPlan.id;

  return (
    <div className="space-y-3">
      {/* Compact Tier Pills when Horizontal Plan Deck is collapsed (Perks tab) */}
      {!showDeck ? (
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5">
          {plans.map((p) => {
            const active = p.id === selectedPlan.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectPlan(p.id)}
                className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                  active
                    ? "border-[#0C831F] bg-[#0C831F] text-white"
                    : "border-[#DDE5ED] bg-white text-slate-700 hover:border-slate-300"
                }`}
              >
                {p.name} ({p.discountPercent}% OFF)
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Billing Cycle Selector + Horizontal Snap Plan Slider */}
      {showDeck ? (
      <section className="rounded-2xl border border-[#DDE5ED] bg-white p-3.5 shadow-2xs space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <h2 className="text-[14px] font-extrabold tracking-tight text-[#0C0C0C]">
              Choose Your Quick+ Plan
            </h2>
            <p className="text-[11px] font-medium text-slate-500 mt-0.5">
              Swipe plans or tap a tier · {pricing.periodLabel} ({pricing.validityDays} days)
            </p>
          </div>
          <span className="shrink-0 rounded-full border border-[#DDE5ED] bg-[#F9FAFC] px-2 py-0.5 text-[10px] font-bold text-slate-600 tabular-nums">
            {plans.length} tiers
          </span>
        </div>

        {/* Cycle Segmented Bar */}
        <div className="grid grid-cols-3 gap-1 rounded-xl border border-[#DDE5ED] bg-[#F9FAFC] p-1">
          {(
            [
              { id: "monthly", label: "Monthly", pct: 0 },
              { id: "quarterly", label: "3 Months", pct: qSave },
              { id: "yearly", label: "Annual", pct: ySave },
            ] as { id: BillingCycle; label: string; pct: number }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeCycle(item.id)}
              className={`flex h-8.5 items-center justify-center gap-1 rounded-lg text-[11.5px] transition-all cursor-pointer ${
                cycle === item.id
                  ? "bg-white font-bold text-[#0C0C0C] shadow-2xs border border-[#DDE5ED]"
                  : "font-semibold text-slate-500 hover:text-slate-900"
              }`}
            >
              <span>{item.label}</span>
              {item.pct > 0 ? (
                <span className="text-[10px] font-bold text-[#0C831F]">-{item.pct}%</span>
              ) : null}
            </button>
          ))}
        </div>

        {/* Horizontal Snap Plan Deck */}
        <div className="no-scrollbar -mx-3.5 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-3.5 pb-1">
          {plans.map((plan) => {
            const tierPricing = getCyclePricing(plan, cycle);
            const selected = plan.id === selectedPlan.id;
            const tierAccent = tierAccentFor(plan.id);
            const tierBadge = plan.badge || (plan.popular ? "Popular" : null);

            return (
              <button
                key={plan.id}
                type="button"
                onClick={() => onSelectPlan(plan.id)}
                className={`w-[228px] shrink-0 snap-center rounded-2xl border-t-[3px] ${tierAccent.borderTop} p-3.5 text-left transition-all cursor-pointer flex flex-col justify-between ${
                  selected
                    ? "border-x-[1.5px] border-b-[1.5px] border-x-[#0C831F] border-b-[#0C831F] bg-[#F3FAF6] shadow-2xs"
                    : "border-x border-b border-x-[#DDE5ED] border-b-[#DDE5ED] bg-white hover:border-slate-300"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={`truncate text-[13px] font-extrabold ${
                        selected ? "text-[#0C831F]" : "text-[#0C0C0C]"
                      }`}
                    >
                      {plan.name}
                    </span>
                    {tierBadge ? (
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[9.5px] font-bold ${tierAccent.accentText} ${tierAccent.pillBg} ${tierAccent.pillBorder}`}
                      >
                        {tierBadge}
                      </span>
                    ) : (
                      <span className="shrink-0 text-[10px] font-bold text-slate-500 font-mono">
                        {plan.discountPercent}% OFF
                      </span>
                    )}
                  </div>

                  <div className="mt-2 flex items-baseline gap-1">
                    <span className="text-[22px] font-extrabold text-[#0C0C0C] font-mono tabular-nums tracking-tight">
                      {formatMembershipPrice(tierPricing.price)}
                    </span>
                    <span className="text-[11px] font-medium text-slate-500">
                      {tierPricing.unitSuffix}
                    </span>
                  </div>
                  <p className="text-[10.5px] font-semibold text-[#0C831F] font-mono tabular-nums">
                    ₹{tierPricing.perMonth}/mo eq.
                    {tierPricing.savePct > 0 ? ` · Save ${tierPricing.savePct}%` : ""}
                  </p>

                  <ul className="mt-2.5 space-y-1.5 border-t border-[#DDE5ED]/80 pt-2.5 text-[11px] text-slate-700">
                    <li className="flex items-center gap-1.5">
                      <Check className="size-3.5 shrink-0 text-[#0C831F] stroke-[2.5]" />
                      <span className="truncate font-medium">
                        Flat {plan.discountPercent}% instant discount
                      </span>
                    </li>
                    <li className="flex items-center gap-1.5">
                      <Check className="size-3.5 shrink-0 text-[#0C831F] stroke-[2.5]" />
                      <span className="truncate font-medium">
                        {formatLimitLabel(plan.monthlyOrderLimit)} free deliveries/mo
                      </span>
                    </li>
                    <li className="flex items-center gap-1.5">
                      <Check className="size-3.5 shrink-0 text-[#0C831F] stroke-[2.5]" />
                      <span className="truncate font-medium">
                        {plan.cashbackPercent > 0
                          ? `+${plan.cashbackPercent}% cashback · ₹${plan.freeDeliveryMinOrder} min`
                          : `${formatLimitLabel(plan.freeExpressCount)} express passes`}
                      </span>
                    </li>
                  </ul>
                </div>

                <div
                  className={`mt-3 flex h-8 w-full items-center justify-center rounded-xl text-[11.5px] font-bold transition-colors ${
                    selected
                      ? "bg-[#0C831F] text-white"
                      : "border border-[#DDE5ED] bg-[#F9FAFC] text-slate-800"
                  }`}
                >
                  {selected ? "Selected Plan" : `View ${plan.name}`}
                </div>
              </button>
            );
          })}
        </div>

        {/* Tier Dots Quick Jump */}
        <div className="flex items-center justify-center gap-1.5 pt-0.5">
          {plans.map((p) => {
            const active = p.id === selectedPlan.id;
            return (
              <button
                key={p.id}
                type="button"
                aria-label={`Select ${p.name}`}
                onClick={() => onSelectPlan(p.id)}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  active ? "w-5 bg-[#0C831F]" : "w-1.5 bg-slate-300 hover:bg-slate-400"
                }`}
              />
            );
          })}
        </div>
      </section>
      ) : null}

      {/* Specs Matrix + Short Benefits + Primary Razorpay CTA */}
      {showSpecsAndCta ? (
        <section className="rounded-2xl border border-[#DDE5ED] bg-white p-3.5 shadow-2xs space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-[13.5px] font-extrabold text-[#0C0C0C]">
              {selectedPlan.name} Included Benefits
            </h3>
            <span className="text-[11px] font-medium text-slate-500">
              {selectedPlan.supportTier}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[#DDE5ED] bg-[#DDE5ED]">
            <div className="bg-white p-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Monthly Quota
              </p>
              <p className="mt-0.5 text-xs font-bold text-[#0C0C0C] font-mono tabular-nums">
                {(selectedPlan.monthlyOrderLimit ?? 0) >= 999
                  ? "Unlimited"
                  : `${selectedPlan.monthlyOrderLimit ?? 0} orders / ${selectedPlan.monthlyWeightLimitKg ?? 0} kg`}
              </p>
            </div>
            <div className="bg-white p-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Express Passes
              </p>
              <p className="mt-0.5 text-xs font-bold text-[#0C0C0C] font-mono tabular-nums">
                {formatLimitLabel(selectedPlan.freeExpressCount, " / mo")}
              </p>
            </div>
            <div className="bg-white p-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Min Order &amp; Cashback
              </p>
              <p className="mt-0.5 text-xs font-bold text-[#0C0C0C] font-mono tabular-nums">
                ₹{selectedPlan.freeDeliveryMinOrder} · {selectedPlan.cashbackPercent}%
              </p>
            </div>
            <div className="bg-white p-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Surge Waiver
              </p>
              <p className="mt-0.5 text-xs font-bold text-[#0C0C0C]">
                {selectedPlan.surgeWaiver ? "100% Free" : "Standard"}
              </p>
            </div>
          </div>

          {selectedPlan.benefits.length > 0 ? (
            <ul className="divide-y divide-slate-100">
              {selectedPlan.benefits.map((benefit) => (
                <li
                  key={benefit.id}
                  className="flex items-center justify-between gap-2 py-2 first:pt-0.5 last:pb-0"
                >
                  <div className="flex min-w-0 items-start gap-2">
                    <Check className="mt-0.5 size-3.5 shrink-0 text-[#0C831F] stroke-[2.5]" />
                    <div className="min-w-0">
                      <p className="truncate text-[12.5px] font-semibold text-slate-900">
                        {benefit.title}
                      </p>
                      {benefit.description ? (
                        <p className="truncate text-[11px] text-slate-500">{benefit.description}</p>
                      ) : null}
                    </div>
                  </div>
                  <span className="shrink-0 text-[10.5px] font-bold text-[#0C831F]">Included</span>
                </li>
              ))}
            </ul>
          ) : null}

          <div className="pt-1 space-y-1.5">
            <button
              type="button"
              disabled={busy || isCurrent}
              onClick={() => onSubscribe(selectedPlan.id)}
              className={`flex h-11 w-full items-center justify-center gap-2 rounded-xl text-[13px] font-bold transition-all active:scale-[0.985] disabled:opacity-60 cursor-pointer ${
                isCurrent
                  ? "border border-[#DDE5ED] bg-slate-100 text-slate-500 cursor-default"
                  : "bg-[#0C831F] hover:bg-[#0A6E1A] text-white"
              }`}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              {isCurrent ? (
                "Current Active Plan"
              ) : pricing.price > 0 ? (
                <span>
                  Activate {selectedPlan.name} · {formatMembershipPrice(pricing.price)}
                  {pricing.unitSuffix}
                </span>
              ) : (
                "Switch to Free"
              )}
            </button>
            {!isCurrent && pricing.price > 0 ? (
              <p className="flex items-center justify-center gap-1 text-[10.5px] font-medium text-slate-400">
                <ShieldCheck className="size-3 text-[#0C831F]" />
                <span>Razorpay UPI, Cards &amp; NetBanking · ₹{pricing.perMonth}/mo eq.</span>
              </p>
            ) : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function SavingsCalculatorCard({ plan }: { plan: MembershipPlan }) {
  const [ordersPerMonth, setOrdersPerMonth] = useState(4);
  const avgOrder = 450;
  const orderCap = Number(plan.monthlyOrderLimit ?? 0);
  const applicableDeliveries =
    orderCap >= 999 || orderCap === 0 ? ordersPerMonth : Math.min(ordersPerMonth, orderCap);
  const deliverySaved = applicableDeliveries * 29;
  const discountSaved = Math.round(ordersPerMonth * avgOrder * (plan.discountPercent / 100));
  const cashbackEarned = Math.round(ordersPerMonth * avgOrder * (plan.cashbackPercent / 100));
  const monthlyBenefit = deliverySaved + discountSaved + cashbackEarned;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-[13px] font-bold text-slate-950">Savings Calculator</h3>
        <span className="text-[11px] font-medium text-slate-500">Avg ₹{avgOrder} / order</span>
      </div>

      <div className="mt-2.5 flex items-center justify-between text-xs text-slate-700">
        <span>Orders / month</span>
        <strong className="font-mono text-slate-950 tabular-nums">
          {ordersPerMonth} {ordersPerMonth === 1 ? "order" : "orders"}
        </strong>
      </div>
      <input
        type="range"
        min={1}
        max={15}
        value={ordersPerMonth}
        onChange={(e) => setOrdersPerMonth(Number(e.target.value))}
        aria-label="Estimated monthly laundry orders"
        className="mt-2 w-full accent-[#0C831F] cursor-pointer"
      />

      <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-2.5 text-[11.5px] text-slate-600">
        <div className="flex justify-between">
          <span>Delivery saved ({applicableDeliveries} × ₹29)</span>
          <span className="font-mono font-semibold text-slate-900 tabular-nums">
            ₹{deliverySaved}
          </span>
        </div>
        <div className="flex justify-between">
          <span>{plan.discountPercent}% instant off</span>
          <span className="font-mono font-semibold text-slate-900 tabular-nums">
            ₹{discountSaved}
          </span>
        </div>
        {plan.cashbackPercent > 0 ? (
          <div className="flex justify-between">
            <span>{plan.cashbackPercent}% cashback</span>
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              ₹{cashbackEarned}
            </span>
          </div>
        ) : null}
        <div className="flex justify-between border-t border-dashed border-slate-300 pt-2 text-[12.5px] font-bold text-[#0C831F]">
          <span>Estimated monthly value</span>
          <span className="font-mono tabular-nums">
            ₹{monthlyBenefit.toLocaleString("en-IN")}/mo
          </span>
        </div>
      </div>
    </section>
  );
}

function CompareTiersCard({
  plans,
  selectedPlanId,
}: {
  plans: MembershipPlan[];
  selectedPlanId: MembershipPlanId;
}) {
  if (plans.length < 2) return null;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
      <div className="mb-2.5 flex items-baseline justify-between gap-2">
        <h3 className="text-[13px] font-bold text-slate-950">Compare Tiers</h3>
        <span className="text-[11px] font-medium text-slate-500">Live plans</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[11px]">
          <thead>
            <tr className="border-b border-slate-200 text-slate-900">
              <th className="py-1.5 pr-2 text-left font-semibold text-slate-500">Feature</th>
              {plans.map((p) => (
                <th
                  key={p.id}
                  className={`px-1.5 py-1.5 text-center font-bold ${
                    p.id === selectedPlanId ? "bg-emerald-50 text-[#0C831F]" : ""
                  }`}
                >
                  {p.name.replace(/\s*VIP$/i, "")}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <tr>
              <td className="py-1.5 pr-2 font-semibold text-slate-600">Discount</td>
              {plans.map((p) => (
                <td
                  key={p.id}
                  className={`px-1.5 py-1.5 text-center font-mono tabular-nums ${
                    p.id === selectedPlanId ? "bg-emerald-50 font-bold text-[#0C831F]" : ""
                  }`}
                >
                  {p.discountPercent}%
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-1.5 pr-2 font-semibold text-slate-600">Cashback</td>
              {plans.map((p) => (
                <td
                  key={p.id}
                  className={`px-1.5 py-1.5 text-center font-mono tabular-nums ${
                    p.id === selectedPlanId ? "bg-emerald-50 font-bold text-[#0C831F]" : ""
                  }`}
                >
                  {p.cashbackPercent}%
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-1.5 pr-2 font-semibold text-slate-600">Orders/mo</td>
              {plans.map((p) => (
                <td
                  key={p.id}
                  className={`px-1.5 py-1.5 text-center font-mono tabular-nums ${
                    p.id === selectedPlanId ? "bg-emerald-50 font-bold text-[#0C831F]" : ""
                  }`}
                >
                  {(p.monthlyOrderLimit ?? 0) >= 999 ? "∞" : (p.monthlyOrderLimit ?? 0)}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-1.5 pr-2 font-semibold text-slate-600">Express</td>
              {plans.map((p) => (
                <td
                  key={p.id}
                  className={`px-1.5 py-1.5 text-center font-mono tabular-nums ${
                    p.id === selectedPlanId ? "bg-emerald-50 font-bold text-[#0C831F]" : ""
                  }`}
                >
                  {(p.freeExpressCount ?? 0) >= 999 ? "∞" : (p.freeExpressCount ?? 0)}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-1.5 pr-2 font-semibold text-slate-600">Min Order</td>
              {plans.map((p) => (
                <td
                  key={p.id}
                  className={`px-1.5 py-1.5 text-center font-mono tabular-nums ${
                    p.id === selectedPlanId ? "bg-emerald-50 font-bold text-[#0C831F]" : ""
                  }`}
                >
                  ₹{p.freeDeliveryMinOrder}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-1.5 pr-2 font-semibold text-slate-600">Surge Free</td>
              {plans.map((p) => (
                <td
                  key={p.id}
                  className={`px-1.5 py-1.5 text-center ${
                    p.id === selectedPlanId ? "bg-emerald-50 font-bold text-[#0C831F]" : ""
                  }`}
                >
                  {p.surgeWaiver ? "Yes" : "—"}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

const SHORT_FAQS = [
  {
    q: "How does ₹0 Delivery work?",
    a: "Waived automatically at checkout above your tier's minimum order value.",
  },
  {
    q: "Do discount & cashback stack?",
    a: "Yes. Instant discount applies at checkout; cashback credits after delivery.",
  },
  {
    q: "Can I upgrade or cancel anytime?",
    a: "Yes. Switch tiers or cancel anytime from Quick+ with zero penalty.",
  },
];

function MembershipScreen() {
  const { session } = useAuthGuard();
  const navigate = useNavigate();
  const [membership, setMembership] = useState<Membership | null>(null);
  const [plans, setPlans] = useState<MembershipPlans | null>(null);
  const [history, setHistory] = useState<MembershipHistory | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [memberTab, setMemberTab] = useState<MemberTabId>("overview");
  const [exploreTab, setExploreTab] = useState<ExploreTabId>("plans");
  const plansSectionRef = useRef<HTMLDivElement | null>(null);
  const [cycle, setCycle] = useState<BillingCycle>("quarterly");
  const [selectedPlanId, setSelectedPlanId] = useState<MembershipPlanId>("gold");
  const [pendingPlan, setPendingPlan] = useState<MembershipPlanId | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelSheetOpen, setCancelSheetOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("Too expensive");
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const selectedPlanIdRef = useRef(selectedPlanId);
  selectedPlanIdRef.current = selectedPlanId;
  const plansLoadedRef = useRef(false);

  const load = useCallback(async (options: { refresh?: boolean } = {}) => {
    setError(null);
    try {
      const [currentRes, catalogueRes] = await Promise.allSettled([
        fetchMembership(options.refresh ? { forceRefresh: true } : {}),
        fetchMembershipPlans(options.refresh ? { forceRefresh: true } : {}),
      ]);

      if (currentRes.status === "fulfilled") {
        setMembership(currentRes.value);
      } else {
        setError(
          isApiError(currentRes.reason)
            ? currentRes.reason.userMessage
            : "Couldn't load your membership.",
        );
      }

      if (catalogueRes.status === "fulfilled") {
        plansLoadedRef.current = true;
        setPlans(catalogueRes.value);
        const list = catalogueRes.value.plans;
        if (list.length > 0 && !list.some((p) => p.id === selectedPlanIdRef.current)) {
          const popular = list.find((p) => p.popular) || list[0];
          if (popular) setSelectedPlanId(popular.id);
        }
      } else if (!plansLoadedRef.current) {
        setError((prev) =>
          prev ||
          (isApiError(catalogueRes.reason)
            ? catalogueRes.reason.userMessage
            : "Couldn't load membership plans."),
        );
      }
    } catch {
      /* handled per-settled */
    }
  }, []);

  const loadHistory = useCallback(async (options: { refresh?: boolean } = {}) => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const data = await fetchMembershipHistory(options.refresh ? { forceRefresh: true } : {});
      setHistory(data);
    } catch (caught) {
      setHistoryError(
        isApiError(caught) ? caught.userMessage : "Couldn't load billing history.",
      );
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    setOffline(!isOnline());
    const unsub = onNetworkChange((online) => setOffline(!online));
    void load({ refresh: true });
    const onVisible = () => {
      if (document.visibilityState === "visible") void load({ refresh: true });
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      unsub();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  useEffect(() => {
    if (memberTab === "billing" && !history && !historyLoading) {
      void loadHistory();
    }
  }, [memberTab, history, historyLoading, loadHistory]);

  const [pendingPaymentPlan, setPendingPaymentPlan] = useState<{
    planId: MembershipPlanId;
    billingCycle: BillingCycle;
    planName: string;
    amount: number;
  } | null>(null);

  const handleSubscribe = async (planId: MembershipPlanId, targetCycle: BillingCycle = cycle) => {
    const targetPlan = plans?.plans.find((p) => p.id === planId);
    const pricing = targetPlan ? getCyclePricing(targetPlan, targetCycle) : { price: 0 };

    if (planId !== "free" && pricing.price > 0) {
      setPendingPaymentPlan({
        planId,
        billingCycle: targetCycle,
        planName: targetPlan?.name || "Quick+",
        amount: pricing.price,
      });
      return;
    }

    setPendingPlan(planId);
    try {
      const result = await subscribeMembership(planId, targetCycle);
      toast.success(result.message);
      setHistory(null);
      await load({ refresh: true });
      setMemberTab("overview");
    } catch (caught) {
      toast.error(
        isApiError(caught) ? caught.userMessage : "We couldn't update your membership.",
      );
    } finally {
      setPendingPlan(null);
    }
  };

  const handleConfirmCancel = async () => {
    setCancelling(true);
    try {
      const result = await cancelMembership(cancelReason || "Cancelled by customer in Quick+");
      toast.success(result.message);
      setCancelSheetOpen(false);
      setHistory(null);
      await load({ refresh: true });
    } catch (caught) {
      toast.error(
        isApiError(caught) ? caught.userMessage : "We couldn't cancel your membership.",
      );
    } finally {
      setCancelling(false);
    }
  };

  const activePlans = plans?.plans ?? [];
  const selectedJoinPlan = useMemo(
    () => activePlans.find((p) => p.id === selectedPlanId) || activePlans[0] || null,
    [activePlans, selectedPlanId],
  );

  const isActiveMember = Boolean(membership?.active && membership.planId !== "free");
  const activePlan = membership?.plan ?? null;
  const activeAccent = tierAccentFor(membership?.planId || "gold");
  const activeBillingCycle: BillingCycle = membership?.billingCycle ?? "monthly";

  const totalOrdersQuota = membership?.quota.totalOrders ?? 0;
  const remainingOrdersQuota = membership?.quota.remainingOrders ?? 0;
  const deliveryBarPct =
    totalOrdersQuota >= 999 || totalOrdersQuota === 0
      ? 100
      : Math.min(100, Math.max(4, Math.round((remainingOrdersQuota / totalOrdersQuota) * 100)));

  const expressTotal = membership?.quota.freeExpressTotal ?? 0;
  const expressRemaining = membership?.quota.freeExpressRemaining ?? 0;
  const expressBarPct =
    expressTotal >= 999 || expressTotal === 0
      ? 100
      : Math.min(100, Math.max(4, Math.round((expressRemaining / expressTotal) * 100)));

  const weightTotal = membership?.quota.totalWeightKg ?? 0;
  const weightUsed = membership?.quota.usedWeightKg ?? 0;
  const weightBarPct =
    weightTotal >= 999 || weightTotal === 0
      ? 100
      : Math.min(100, Math.max(weightUsed > 0 ? 4 : 0, Math.round((weightUsed / weightTotal) * 100)));

  const savingsBreakdown = useMemo(() => {
    const orders = membership?.membershipOrders ?? [];
    const discounts = orders.reduce((acc, o) => acc + Number(o.discountSaved || 0), 0);
    const deliveries = orders.reduce((acc, o) => acc + Number(o.deliverySaved || 0), 0);
    const totalSaved = Number(membership?.quota.totalSavings ?? discounts + deliveries);
    const passCost = Number(membership?.amountPaid ?? 0);
    const roiMultiple = passCost > 0 && totalSaved > 0 ? (totalSaved / passCost).toFixed(1) : null;
    const netDelta = totalSaved - passCost;
    const paybackPct =
      passCost > 0 ? Math.min(100, Math.round((totalSaved / passCost) * 100)) : 100;
    return { discounts, deliveries, totalSaved, passCost, roiMultiple, netDelta, paybackPct };
  }, [membership]);

  return (
    <main className="relative min-h-screen overflow-x-hidden bg-[#F8FAFC] text-slate-950 font-sans pb-28">
      <div className="relative mx-auto w-full max-w-md">
        <ScreenTopBar title="quick+" action={<NotificationBellAction />} />

        {offline ? (
          <div className="mx-4 mt-3 flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-600 shadow-2xs">
            <CloudOff className="size-4 shrink-0 text-slate-500" />
            <span>Offline — showing saved Quick+ status</span>
          </div>
        ) : null}

        {(!membership || !plans) && !error ? <MembershipSkeleton /> : null}

        {(!membership || !plans) && error ? (
          <div className="px-4 pb-28 pt-6">
            <EmptyState
              icon={CloudOff}
              title="Quick+ didn't load"
              description={error}
              actionLabel="Try again"
              onAction={() => void load({ refresh: true })}
            />
          </div>
        ) : null}

        {membership && plans ? (
          <div className="px-4 pt-3.5 space-y-3.5">
            {!isActiveMember ? (
              /* ===================== NON-MEMBER (JOIN FLOW) ===================== */
              activePlans.length === 0 ? (
                <EmptyState
                  icon={Package}
                  title="No active plans right now"
                  description="Membership plans are currently paused. Check back soon."
                />
              ) : (
                <>
                  {/* 1. Hero Banner */}
                  {selectedJoinPlan ? (
                    <PlanHeroBanner
                      plan={selectedJoinPlan}
                      cycle={cycle}
                      onJumpToPlans={() => {
                        setExploreTab("plans");
                        plansSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }}
                    />
                  ) : null}

                  {/* 2. Horizontal Slider Tab directly beneath Hero Banner */}
                  <div
                    role="tablist"
                    aria-label="Quick+ Sections"
                    className="no-scrollbar flex items-center gap-1.5 overflow-x-auto rounded-2xl border border-[#DDE5ED] bg-white p-1.5 shadow-2xs"
                  >
                    {(
                      [
                        { id: "plans", label: "All Plans" },
                        { id: "perks", label: "Quotas & Perks" },
                        { id: "calculator", label: "Savings Calc" },
                        { id: "compare", label: "Compare Tiers" },
                        { id: "faqs", label: "FAQs" },
                      ] as { id: ExploreTabId; label: string }[]
                    ).map((tab) => {
                      const active = exploreTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          role="tab"
                          aria-selected={active}
                          type="button"
                          onClick={() => setExploreTab(tab.id)}
                          className={`shrink-0 flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[12px] font-bold transition-all cursor-pointer ${
                            active
                              ? "bg-[#0C831F] text-white shadow-2xs"
                              : "bg-[#F9FAFC] text-slate-600 hover:bg-slate-100 hover:text-[#0C0C0C]"
                          }`}
                        >
                          {tab.id === "calculator" ? (
                            <SlidersHorizontal className="size-3.5" />
                          ) : null}
                          <span>{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* 3. Tabbed Content (Plans Slider Deck, Specs, Calculator, Compare, FAQs) */}
                  <div ref={plansSectionRef} className="space-y-3.5">
                    {exploreTab === "plans" ? (
                      <>
                        <PlanSelectorSection
                          plans={activePlans}
                          cycle={cycle}
                          onChangeCycle={setCycle}
                          selectedPlanId={selectedPlanId}
                          onSelectPlan={setSelectedPlanId}
                          pendingPlan={pendingPlan}
                          onSubscribe={(id) => void handleSubscribe(id, cycle)}
                          showSpecsAndCta
                        />

                        {selectedJoinPlan ? <SavingsCalculatorCard plan={selectedJoinPlan} /> : null}

                        <CompareTiersCard plans={activePlans} selectedPlanId={selectedPlanId} />
                      </>
                    ) : null}

                    {exploreTab === "perks" && selectedJoinPlan ? (
                      <PlanSelectorSection
                        plans={activePlans}
                        cycle={cycle}
                        onChangeCycle={setCycle}
                        selectedPlanId={selectedPlanId}
                        onSelectPlan={setSelectedPlanId}
                        pendingPlan={pendingPlan}
                        onSubscribe={(id) => void handleSubscribe(id, cycle)}
                        showDeck={false}
                        showSpecsAndCta
                      />
                    ) : null}

                    {exploreTab === "calculator" && selectedJoinPlan ? (
                      <SavingsCalculatorCard plan={selectedJoinPlan} />
                    ) : null}

                    {exploreTab === "compare" ? (
                      <CompareTiersCard plans={activePlans} selectedPlanId={selectedPlanId} />
                    ) : null}

                    {(exploreTab === "plans" || exploreTab === "faqs") ? (
                      <section className="rounded-2xl border border-[#DDE5ED] bg-white p-3.5 shadow-2xs">
                        <h3 className="mb-1 text-[13px] font-bold text-[#0C0C0C]">FAQs</h3>
                        <div className="divide-y divide-slate-100">
                          {SHORT_FAQS.map((faq, idx) => (
                            <div key={faq.q} className="py-2 first:pt-1 last:pb-0.5">
                              <button
                                type="button"
                                onClick={() => setOpenFaqIndex(openFaqIndex === idx ? null : idx)}
                                className="flex w-full items-center justify-between gap-3 text-left text-xs font-semibold text-slate-900 cursor-pointer"
                              >
                                <span>{faq.q}</span>
                                <ChevronDown
                                  className={`size-4 shrink-0 text-slate-400 transition-transform duration-200 ${
                                    openFaqIndex === idx ? "rotate-180 text-[#0C831F]" : ""
                                  }`}
                                />
                              </button>
                              {openFaqIndex === idx ? (
                                <p className="mt-1.5 text-[11.5px] leading-relaxed text-slate-600">
                                  {faq.a}
                                </p>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      </section>
                    ) : null}
                  </div>
                </>
              )
            ) : (
              /* ===================== ADVANCED ACTIVE MEMBER CONSOLE ===================== */
              <>
                {/* 1. White Brand Active Pass Card + Live Quotas */}
                <section
                  className={`rounded-2xl border border-slate-200 border-t-[3px] ${activeAccent.borderTop} bg-white p-4 shadow-2xs`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#0C831F]">
                          <span className="size-1.5 rounded-full bg-[#0C831F]" />
                          Active Pass
                        </span>
                        {savingsBreakdown.roiMultiple ? (
                          <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[10px] font-bold text-slate-800 font-mono tabular-nums">
                            {savingsBreakdown.roiMultiple}× Value Recovered
                          </span>
                        ) : null}
                      </div>

                      <h1 className="mt-2 truncate text-[22px] font-extrabold leading-tight tracking-tight text-slate-950">
                        {membership.planName} Member
                      </h1>
                      <p className="mt-0.5 text-xs font-semibold text-slate-600">
                        Valid till {membership.expiresLabel} ·{" "}
                        <span className="font-mono tabular-nums">{membership.remainingDays}d</span> left
                      </p>
                    </div>

                    <div className="shrink-0 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-right">
                      <span className="block text-[9.5px] font-bold uppercase tracking-wider text-[#0C831F]">
                        Saved
                      </span>
                      <strong className="text-base font-extrabold text-slate-950 font-mono tabular-nums">
                        ₹{savingsBreakdown.totalSaved.toLocaleString("en-IN")}
                      </strong>
                    </div>
                  </div>

                  {/* 3 Live Quota Meters */}
                  <div className="mt-3.5 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div>
                      <div className="mb-1 flex justify-between text-[11px] font-semibold text-slate-600">
                        <span>Free Deliveries</span>
                        <strong className="font-bold text-slate-950 font-mono tabular-nums">
                          {totalOrdersQuota >= 999 || totalOrdersQuota === 0
                            ? "Unlimited"
                            : `${remainingOrdersQuota} / ${totalOrdersQuota} left`}
                        </strong>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full rounded-full bg-[#0C831F] transition-all duration-500"
                          style={{ width: `${deliveryBarPct}%` }}
                        />
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 flex justify-between text-[11px] font-semibold text-slate-600">
                        <span>Express Passes</span>
                        <strong className="font-bold text-slate-950 font-mono tabular-nums">
                          {expressTotal >= 999
                            ? "Unlimited"
                            : `${expressRemaining} / ${expressTotal} left`}
                        </strong>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full rounded-full bg-[#0C831F] transition-all duration-500"
                          style={{ width: `${expressBarPct}%` }}
                        />
                      </div>
                    </div>

                    {weightTotal > 0 ? (
                      <div>
                        <div className="mb-1 flex justify-between text-[11px] font-semibold text-slate-600">
                          <span>Monthly Weight</span>
                          <strong className="font-bold text-slate-950 font-mono tabular-nums">
                            {weightTotal >= 999
                              ? "Unlimited"
                              : `${weightUsed} / ${weightTotal} kg used`}
                          </strong>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            className="h-full rounded-full bg-[#0C831F] transition-all duration-500"
                            style={{ width: `${weightBarPct}%` }}
                          />
                        </div>
                      </div>
                    ) : null}
                  </div>
                </section>

                {/* 2. Horizontal Slider Tab directly beneath Active Pass Hero */}
                <div
                  role="tablist"
                  aria-label="Member Workspace Tabs"
                  className="no-scrollbar flex items-center gap-1.5 overflow-x-auto rounded-2xl border border-[#DDE5ED] bg-white p-1.5 shadow-2xs"
                >
                  {(
                    [
                      { id: "overview", label: "Overview" },
                      {
                        id: "savings",
                        label: `Savings (${membership.membershipOrders.length})`,
                      },
                      { id: "switch", label: "Switch Plan" },
                      { id: "billing", label: "Pass & Bill" },
                    ] as { id: MemberTabId; label: string }[]
                  ).map((item) => {
                    const active = memberTab === item.id;
                    return (
                      <button
                        key={item.id}
                        role="tab"
                        aria-selected={active}
                        type="button"
                        onClick={() => setMemberTab(item.id)}
                        className={`shrink-0 rounded-xl px-3.5 py-2 text-[12px] font-bold transition-all cursor-pointer ${
                          active
                            ? "bg-[#0C831F] text-white shadow-2xs"
                            : "bg-[#F9FAFC] text-slate-600 hover:bg-slate-100 hover:text-[#0C0C0C]"
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>

                {/* TAB 1: OVERVIEW (Savings ROI + Live Perks) */}
                {memberTab === "overview" ? (
                  <div className="space-y-3">
                    <section className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
                      <div className="mb-2.5 flex items-baseline justify-between gap-2">
                        <h2 className="text-[13px] font-bold text-slate-950">Savings Breakdown</h2>
                        <span className="text-[11px] font-semibold text-slate-600 font-mono tabular-nums">
                          {savingsBreakdown.passCost > 0
                            ? savingsBreakdown.netDelta >= 0
                              ? `Net +₹${Math.round(savingsBreakdown.netDelta).toLocaleString("en-IN")}`
                              : `${savingsBreakdown.paybackPct}% recovered`
                            : `₹${savingsBreakdown.totalSaved.toLocaleString("en-IN")} saved`}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                          <span className="block text-[10px] text-slate-500">Discounts</span>
                          <strong className="mt-0.5 block text-[13.5px] font-bold text-slate-950 font-mono tabular-nums">
                            ₹{Math.round(savingsBreakdown.discounts).toLocaleString("en-IN")}
                          </strong>
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                          <span className="block text-[10px] text-slate-500">Delivery Saved</span>
                          <strong className="mt-0.5 block text-[13.5px] font-bold text-slate-950 font-mono tabular-nums">
                            ₹{Math.round(savingsBreakdown.deliveries).toLocaleString("en-IN")}
                          </strong>
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                          <span className="block text-[10px] text-slate-500">Pass Cost</span>
                          <strong className="mt-0.5 block text-[13.5px] font-bold text-slate-950 font-mono tabular-nums">
                            ₹{savingsBreakdown.passCost.toLocaleString("en-IN")}
                          </strong>
                        </div>
                      </div>

                      {savingsBreakdown.passCost > 0 ? (
                        <div className="mt-2.5">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className="h-full rounded-full bg-[#0C831F] transition-all duration-500"
                              style={{ width: `${savingsBreakdown.paybackPct}%` }}
                            />
                          </div>
                          <p className="mt-1.5 text-[11px] font-semibold text-[#0C831F]">
                            {savingsBreakdown.netDelta >= 0
                              ? `Pass paid for itself · ₹${Math.round(savingsBreakdown.netDelta).toLocaleString("en-IN")} net profit`
                              : membership.membershipOrders.length === 0
                                ? "Place your next wash order to start recovering your pass cost."
                                : `₹${Math.max(0, Math.round(savingsBreakdown.passCost - savingsBreakdown.totalSaved)).toLocaleString("en-IN")} left to break even`}
                          </p>
                        </div>
                      ) : null}
                    </section>

                    <section className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
                      <div className="mb-2.5 flex items-baseline justify-between gap-2">
                        <h2 className="text-[13px] font-bold text-slate-950">Your Live Perks</h2>
                        <span className="text-[11px] font-medium text-slate-500">Auto-applied</span>
                      </div>

                      <ul className="divide-y divide-slate-100">
                        {membership.benefits.map((benefit) => (
                          <li
                            key={benefit.id}
                            className="flex items-center justify-between gap-2 py-2 first:pt-0.5 last:pb-0"
                          >
                            <div className="flex min-w-0 items-start gap-2">
                              <Check className="mt-0.5 size-3.5 shrink-0 text-[#0C831F] stroke-[2.5]" />
                              <div className="min-w-0">
                                <p className="truncate text-[12.5px] font-semibold text-slate-900">
                                  {benefit.title}
                                </p>
                                {benefit.description ? (
                                  <p className="truncate text-[11px] text-slate-500">
                                    {benefit.description}
                                  </p>
                                ) : null}
                              </div>
                            </div>
                            <span className="shrink-0 text-[10.5px] font-bold text-[#0C831F]">ON</span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  </div>
                ) : null}

                {/* TAB 2: SAVINGS & ORDERS LEDGER */}
                {memberTab === "savings" ? (
                  <section className="space-y-2.5">
                    {membership.membershipOrders.length === 0 ? (
                      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-2xs space-y-3">
                        <span className="mx-auto flex size-10 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-[#0C831F]">
                          <Package className="size-5" />
                        </span>
                        <div>
                          <p className="text-sm font-bold text-slate-950">No Quick+ orders yet</p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Every pickup you place on this pass logs savings here.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => navigate({ to: "/home" })}
                          className="inline-flex h-10 items-center rounded-xl bg-[#0C831F] hover:bg-[#0A6E1A] px-5 text-xs font-bold text-white cursor-pointer"
                        >
                          Book Laundry
                        </button>
                      </div>
                    ) : (
                      membership.membershipOrders.map((ord) => (
                        <button
                          key={ord.orderId}
                          type="button"
                          onClick={() =>
                            navigate({ to: "/track/$orderId", params: { orderId: ord.orderId } })
                          }
                          className="w-full rounded-2xl border border-slate-200 bg-white p-3.5 text-left shadow-2xs transition-colors hover:border-slate-300 cursor-pointer"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="text-xs font-bold text-slate-950 font-mono">
                                #{ord.orderCode} · <span className="capitalize">{ord.status}</span>
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                {formatMembershipDate(ord.placedAt)} · {ord.itemCount} items
                              </p>
                            </div>
                            <div className="text-right">
                              <p className="text-[13px] font-bold text-slate-950 font-mono tabular-nums">
                                ₹{Math.round(ord.totalAmount)}
                              </p>
                              {ord.totalSaved > 0 ? (
                                <p className="text-[11px] font-bold text-[#0C831F] font-mono tabular-nums">
                                  Saved ₹{Math.round(ord.totalSaved)}
                                </p>
                              ) : null}
                            </div>
                          </div>

                          <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] font-semibold text-[#0C831F]">
                            <span>
                              Off: ₹{Math.round(ord.discountSaved)} · Delivery: ₹
                              {Math.round(ord.deliverySaved)}
                            </span>
                            <span className="flex items-center gap-0.5 text-slate-600">
                              Track <ChevronRight className="size-3.5" />
                            </span>
                          </div>
                        </button>
                      ))
                    )}
                  </section>
                ) : null}

                {/* TAB 3: INLINE TIER SWITCHER / UPGRADE */}
                {memberTab === "switch" ? (
                  <section className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs space-y-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="text-[13px] font-bold text-slate-950">Switch or Upgrade Tier</h2>
                      <span className="text-[11px] font-medium text-slate-500">
                        Instant update
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
                      {(
                        [
                          { id: "monthly", label: "Monthly" },
                          { id: "quarterly", label: "3 Months" },
                          { id: "yearly", label: "Annual" },
                        ] as { id: BillingCycle; label: string }[]
                      ).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setCycle(item.id)}
                          className={`h-8 rounded-lg text-[11.5px] transition-all cursor-pointer ${
                            cycle === item.id
                              ? "bg-white font-bold text-slate-950 shadow-2xs"
                              : "font-semibold text-slate-500"
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>

                    <div className="space-y-2">
                      {activePlans.map((p) => {
                        const isCurrent = p.id === membership.planId && cycle === activeBillingCycle;
                        const pPrice = getCyclePricing(p, cycle);
                        const busy = pendingPlan === p.id;
                        return (
                          <div
                            key={p.id}
                            className={`flex items-center justify-between gap-2.5 rounded-xl border p-3 ${
                              isCurrent
                                ? "border-[#0C831F] bg-emerald-50/70"
                                : "border-slate-200 bg-white"
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="truncate text-xs font-bold text-slate-950">
                                {p.name} {isCurrent ? "· Current" : ""}
                              </p>
                              <p className="mt-0.5 truncate text-[11px] text-slate-500">
                                {p.discountPercent}% off · {formatLimitLabel(p.monthlyOrderLimit)}{" "}
                                deliveries
                                {p.cashbackPercent > 0 ? ` · +${p.cashbackPercent}% cash` : ""}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={isCurrent || pendingPlan !== null}
                              onClick={() => void handleSubscribe(p.id, cycle)}
                              className={`shrink-0 h-8 rounded-lg px-3 text-[11.5px] font-bold transition-all cursor-pointer disabled:cursor-default ${
                                isCurrent
                                  ? "border border-slate-200 bg-white text-slate-500"
                                  : "bg-[#0C831F] hover:bg-[#0A6E1A] text-white"
                              }`}
                            >
                              {busy
                                ? "..."
                                : isCurrent
                                  ? "Active"
                                  : `${formatMembershipPrice(pPrice.price)}${pPrice.unitSuffix}`}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ) : null}

                {/* TAB 4: PASS METADATA, RENEWAL, BILLING LEDGER & SAFE CANCEL */}
                {memberTab === "billing" ? (
                  <div className="space-y-3">
                    <section className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs space-y-3">
                      <div className="flex items-baseline justify-between gap-2">
                        <h2 className="text-[13px] font-bold text-slate-950">Pass Details</h2>
                        <span className="text-[11px] font-medium capitalize text-slate-500">
                          {membership.billingCycle || "Monthly"}
                        </span>
                      </div>

                      <div className="divide-y divide-slate-100 text-xs">
                        <div className="flex justify-between py-1.5">
                          <span className="text-slate-500">Started on</span>
                          <strong className="font-semibold text-slate-900 font-mono">
                            {membership.startedLabel}
                          </strong>
                        </div>
                        <div className="flex justify-between py-1.5">
                          <span className="text-slate-500">Valid until</span>
                          <strong className="font-semibold text-slate-900 font-mono">
                            {membership.expiresLabel}
                          </strong>
                        </div>
                        <div className="flex justify-between py-1.5">
                          <span className="text-slate-500">Auto-Renew</span>
                          <strong className="font-semibold text-slate-900">
                            {membership.autoRenew ? "Enabled" : "Off (Manual renew)"}
                          </strong>
                        </div>
                        <div className="flex justify-between py-1.5">
                          <span className="text-slate-500">Support Tier</span>
                          <strong className="font-semibold text-slate-900">
                            {activePlan?.supportTier || "Priority Support"}
                          </strong>
                        </div>
                      </div>

                      {activePlan && activePlan.id !== "free" ? (
                        <button
                          type="button"
                          disabled={pendingPlan !== null}
                          onClick={() => void handleSubscribe(activePlan.id, activeBillingCycle)}
                          className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#0C831F] hover:bg-[#0A6E1A] text-xs font-bold text-white cursor-pointer disabled:opacity-60"
                        >
                          {pendingPlan ? <Loader2 className="size-4 animate-spin" /> : null}
                          <span>
                            Renew Early ·{" "}
                            {formatMembershipPrice(
                              getCyclePricing(activePlan, activeBillingCycle).price,
                            )}
                          </span>
                        </button>
                      ) : null}
                    </section>

                    {historyLoading && !history ? <MembershipHistorySkeleton /> : null}

                    {!historyLoading && historyError && !history ? (
                      <EmptyState
                        icon={CloudOff}
                        title="Billing didn't load"
                        description={historyError}
                        actionLabel="Try again"
                        onAction={() => void loadHistory({ refresh: true })}
                      />
                    ) : null}

                    {history && history.items.length === 0 ? (
                      <EmptyState
                        icon={CreditCard}
                        title="No invoices yet"
                        description="Your Quick+ subscription receipts appear here."
                        actionLabel="View Tiers"
                        onAction={() => setMemberTab("switch")}
                      />
                    ) : null}

                    {history && history.items.length > 0 ? (
                      <div className="space-y-2">
                        {history.items.map((item) => (
                          <article
                            key={item.id}
                            className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="truncate text-xs font-bold capitalize text-slate-950">
                                  {item.planName} · {item.type}
                                </p>
                                <p className="mt-0.5 truncate text-[11px] text-slate-500 font-mono">
                                  {item.subscribedLabel}
                                  {item.paymentReference ? ` · ${item.paymentReference}` : ""}
                                </p>
                              </div>
                              <div className="shrink-0 text-right">
                                <p className="text-xs font-bold text-slate-950 font-mono tabular-nums">
                                  {formatMembershipPrice(item.amount)}
                                </p>
                                <span
                                  className={`mt-0.5 inline-block text-[10px] font-bold uppercase ${
                                    item.paymentStatus === "paid"
                                      ? "text-[#0C831F]"
                                      : "text-slate-500"
                                  }`}
                                >
                                  {item.paymentStatus}
                                </span>
                                {item.amount > 0 && item.paymentStatus === "paid" ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const url = `${apiBaseUrl()}/api/membership/transactions/${encodeURIComponent(item.id)}/invoice/pdf`;
                                      void downloadAuthenticatedFile({
                                        url,
                                        token: readToken(),
                                        fileName: `QuickPress-Plus-${item.id}.pdf`,
                                        mimeType: "application/pdf",
                                      })
                                        .then(() => toast.success("Subscription GST Invoice downloaded"))
                                        .catch((err) => toast.error(err instanceof Error ? err.message : "Could not download invoice"));
                                    }}
                                    className="mt-1 block text-[10px] font-bold text-[#0C831F] hover:underline cursor-pointer"
                                  >
                                    GST Invoice PDF
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          </article>
                        ))}
                      </div>
                    ) : null}

                    {membership.canCancel ? (
                      <button
                        type="button"
                        onClick={() => setCancelSheetOpen(true)}
                        className="h-10 w-full rounded-xl border border-red-200 bg-red-50 text-xs font-bold text-red-700 hover:bg-red-100/70 transition-colors cursor-pointer"
                      >
                        Cancel Quick+ Membership
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </>
            )}
          </div>
        ) : null}
      </div>

      {/* Safe Cancel Confirmation Sheet */}
      {cancelSheetOpen && membership ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 p-0 sm:items-center sm:p-4"
          onClick={() => !cancelling && setCancelSheetOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-t-2xl sm:rounded-2xl border-t sm:border border-slate-200 bg-white p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-[15px] font-extrabold text-slate-950">Cancel Quick+ Pass?</h3>
              <button
                type="button"
                aria-label="Close"
                onClick={() => !cancelling && setCancelSheetOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
            <p className="mt-1.5 text-xs text-slate-600">
              Remaining{" "}
              <strong className="text-slate-900">
                {totalOrdersQuota >= 999 ? "unlimited" : remainingOrdersQuota} free deliveries
              </strong>{" "}
              {activePlan?.discountPercent ? (
                <>
                  &amp; <strong className="text-slate-900">{activePlan.discountPercent}% discount</strong>
                </>
              ) : null}{" "}
              will end immediately.
            </p>

            <p className="mt-3 mb-1.5 text-[11px] font-bold text-slate-500">Reason (optional):</p>
            <div className="mb-4 flex flex-wrap gap-1.5">
              {["Too expensive", "Low usage", "Switching tier", "Other"].map((reason) => {
                const selected = cancelReason === reason;
                return (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => setCancelReason(reason)}
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer ${
                      selected
                        ? "border-slate-950 bg-slate-100 text-slate-950"
                        : "border-slate-200 bg-white text-slate-600"
                    }`}
                  >
                    {reason}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setCancelSheetOpen(false)}
                className="h-10 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900 cursor-pointer"
              >
                Keep Quick+
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={() => void handleConfirmCancel()}
                className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 text-xs font-bold text-red-700 cursor-pointer disabled:opacity-60"
              >
                {cancelling ? <Loader2 className="size-3.5 animate-spin" /> : null}
                <span>Confirm Cancel</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {pendingPaymentPlan ? (
        <BlinkitPaymentDrawer
          isOpen
          onClose={() => setPendingPaymentPlan(null)}
          grandTotal={pendingPaymentPlan.amount}
          customerName={session?.account?.name || "QuickPress Customer"}
          customerPhone={session?.account?.phone || "9999999999"}
          customerEmail={session?.account?.email || undefined}
          purpose={`QuickPress Membership: ${pendingPaymentPlan.planName}`}
          walletBalance={0}
          hideWalletAndCod
          customOrderRunner={async (params: CustomOrderPayParams) => {
            const outcome = await payMembershipWithRazorpay({
              planId: pendingPaymentPlan.planId,
              billingCycle: pendingPaymentPlan.billingCycle,
              amount: pendingPaymentPlan.amount,
              planName: pendingPaymentPlan.planName,
              customerName: session?.account?.name || undefined,
              customerPhone: session?.account?.phone || undefined,
              customerEmail: session?.account?.email || undefined,
              preferredMethod: params.preferredMethod,
              upiAppPackage: params.upiAppPackage,
              vpa: params.vpa,
              bank: params.bank,
              wallet: params.wallet,
              card: params.card,
              customerId: params.customerId,
              tokenId: params.tokenId,
              saveCard: params.saveCard,
            });
            if (outcome.status === "success") {
              return {
                status: "success",
                paymentId: outcome.paymentId || `mem_${Date.now()}`,
                fullyPaidByWallet: false,
              };
            }
            if (outcome.status === "user_dropped") {
              return {
                status: "user_dropped",
                reason: outcome.message || "Payment cancelled.",
              };
            }
            return {
              status: "failed",
              reason: outcome.message || "Membership payment failed.",
            };
          }}
          onPaymentSuccess={async () => {
            const activatedName = pendingPaymentPlan.planName;
            setPendingPaymentPlan(null);
            toast.success(`Quick+ ${activatedName} activated!`);
            setHistory(null);
            await load({ refresh: true });
            setMemberTab("overview");
          }}
          onSelectCod={async () => {}}
        />
      ) : null}

      <FloatingCartBar />
      <BottomNav />
    </main>
  );
}

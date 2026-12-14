import { useMemo, useState } from "react";
import { BarChart3 } from "lucide-react";

import type { ManagedOrder } from "../../data/partner-orders-mock";
import type { CategoryStat } from "../../api/partner/partner-analytics-api";
import { inr } from "../../lib/currency";
import { useLanguage } from "../../lib/i18n";

type GraphDatasetId = "categories" | "garments" | "stages" | "retention";

interface MultiMetricBreakdownGraphProps {
  filteredOrders: ManagedOrder[];
  relevantOrders: ManagedOrder[];
  dayLabels: string[];
  dayDates: string[];
  backendCategories?: CategoryStat[] | undefined;
  backendStageFunnel?: Record<string, number> | undefined;
  analyzedCount?: number | undefined;
  activeFilterCount: number;
  parseOrderDateStr: (order: any) => string;
}

const DATASET_TABS: { id: GraphDatasetId; label: string }[] = [
  { id: "categories", label: "Categories" },
  { id: "garments", label: "Garments & AOV" },
  { id: "stages", label: "Order Stages" },
  { id: "retention", label: "Repeat vs New" },
];

function classifyCategory(order: ManagedOrder): string {
  const svcs = (order.services || []).join(" ").toLowerCase();
  const items = (order.items || []).map((it) => `${it.name || ""} ${it.service || ""}`).join(" ").toLowerCase();
  const combined = `${svcs} ${items}`;
  if (combined.includes("dry") || combined.includes("blazer") || combined.includes("suit") || combined.includes("sherwani")) {
    return "Dry Clean";
  }
  if (combined.includes("shoe") || combined.includes("sneaker") || combined.includes("leather")) {
    return "Shoe & Leather";
  }
  if (combined.includes("blanket") || combined.includes("bed") || combined.includes("curtain") || combined.includes("quilt")) {
    return "Home & Bedding";
  }
  if (combined.includes("steam") || combined.includes("iron") || combined.includes("press")) {
    return "Wash & Iron";
  }
  return "Wash & Fold";
}

/**
 * Interactive multi-dataset graph widget replacing the static Daily Settlement Ledger.
 * Lets partners inspect Categories, Garments & AOV, Order Stage Funnel, and Customer Retention.
 */
export function MultiMetricBreakdownGraph({
  filteredOrders,
  relevantOrders,
  dayLabels,
  dayDates,
  backendCategories,
  backendStageFunnel,
  analyzedCount,
  activeFilterCount,
  parseOrderDateStr,
}: MultiMetricBreakdownGraphProps) {
  const { t } = useLanguage();
  const [activeDataset, setActiveDataset] = useState<GraphDatasetId>("categories");
  const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(null);

  const categoryBars = useMemo(() => {
    const palette = ["#059669", "#2563EB", "#D97706", "#09090B", "#7C3AED"];
    if (backendCategories && backendCategories.length > 0 && activeFilterCount === 0) {
      return backendCategories.slice(0, 5).map((cat, idx) => ({
        label: cat.category,
        value: Math.round(cat.revenue || 0),
        subLabel: `${cat.count || 0} orders (${cat.percentage || 0}%)`,
        color: cat.color || palette[idx % palette.length]!,
      }));
    }

    const map = new Map<string, { revenue: number; count: number }>();
    for (const o of relevantOrders) {
      const cat = classifyCategory(o);
      const cur = map.get(cat) || { revenue: 0, count: 0 };
      cur.revenue += o.amount || 0;
      cur.count += 1;
      map.set(cat, cur);
    }
    const totalRev = Array.from(map.values()).reduce((s, v) => s + v.revenue, 0);
    return Array.from(map.entries())
      .map(([label, v], idx) => ({
        label,
        value: Math.round(v.revenue),
        subLabel: `${v.count} orders (${totalRev > 0 ? Math.round((v.revenue / totalRev) * 100) : 0}%)`,
        color: palette[idx % palette.length]!,
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 5);
  }, [backendCategories, activeFilterCount, relevantOrders]);

  const garmentTrendBars = useMemo(() => {
    return dayDates.map((dateStr, idx) => {
      const dayList = relevantOrders.filter((o) => parseOrderDateStr(o) === dateStr);
      const pcs = dayList.reduce((s, o) => s + (o.itemCount || (o as any).itemsCount || 1), 0);
      const rev = dayList.reduce((s, o) => s + (o.amount || 0), 0);
      const aov = dayList.length > 0 ? Math.round(rev / dayList.length) : 0;
      return {
        label: dayLabels[idx] || dateStr.slice(5),
        value: pcs,
        secondary: aov,
        subLabel: `${pcs} pcs · AOV ${inr(aov)}`,
        color: "#09090B",
      };
    });
  }, [dayDates, dayLabels, relevantOrders, parseOrderDateStr]);

  const stageFunnelBars = useMemo(() => {
    if (backendStageFunnel && activeFilterCount === 0) {
      const incoming = Number(backendStageFunnel["new"] || 0);
      const inProgress =
        Number(backendStageFunnel["accepted"] || 0) +
        Number(backendStageFunnel["washing"] || 0) +
        Number(backendStageFunnel["ironing"] || 0);
      const readyDispatch = Number(backendStageFunnel["ready"] || 0);
      const delivered = Number(backendStageFunnel["completed"] || 0);
      const cancelled = Number(backendStageFunnel["cancelled"] || 0);
      const total = Math.max(1, incoming + inProgress + readyDispatch + delivered + cancelled);
      return [
        { label: "New", value: incoming, subLabel: `${Math.round((incoming / total) * 100)}% of queue`, color: "#D97706" },
        { label: "Cleaning", value: inProgress, subLabel: `${Math.round((inProgress / total) * 100)}% in wash/pickup`, color: "#2563EB" },
        { label: "Ready/Out", value: readyDispatch, subLabel: `${Math.round((readyDispatch / total) * 100)}% dispatch`, color: "#0F172A" },
        { label: "Delivered", value: delivered, subLabel: `${Math.round((delivered / total) * 100)}% fulfilled`, color: "#059669" },
        { label: "Cancelled", value: cancelled, subLabel: `${Math.round((cancelled / total) * 100)}% dropped`, color: "#DC2626" },
      ];
    }

    let incoming = 0;
    let inProgress = 0;
    let readyDispatch = 0;
    let delivered = 0;
    let cancelled = 0;

    for (const o of filteredOrders) {
      const st = String(o.stage || (o as any).status || "").toLowerCase();
      if (st === "cancelled" || st === "refunded") cancelled += 1;
      else if (st === "completed" || st === "delivered") delivered += 1;
      else if (st === "ready" || st === "out_for_delivery" || st === "ready_for_delivery") readyDispatch += 1;
      else if (st === "new" || st === "placed" || st === "pending") incoming += 1;
      else inProgress += 1;
    }

    const total = Math.max(1, filteredOrders.length);
    return [
      { label: "New", value: incoming, subLabel: `${Math.round((incoming / total) * 100)}% of queue`, color: "#D97706" },
      { label: "Cleaning", value: inProgress, subLabel: `${Math.round((inProgress / total) * 100)}% in wash/pickup`, color: "#2563EB" },
      { label: "Ready/Out", value: readyDispatch, subLabel: `${Math.round((readyDispatch / total) * 100)}% dispatch`, color: "#0F172A" },
      { label: "Delivered", value: delivered, subLabel: `${Math.round((delivered / total) * 100)}% fulfilled`, color: "#059669" },
      { label: "Cancelled", value: cancelled, subLabel: `${Math.round((cancelled / total) * 100)}% dropped`, color: "#DC2626" },
    ];
  }, [backendStageFunnel, activeFilterCount, filteredOrders]);

  const retentionBars = useMemo(() => {
    const custOrderCounts = new Map<string, number>();
    for (const o of filteredOrders) {
      const key = o.customerPhone || o.customerName || o.id;
      custOrderCounts.set(key, (custOrderCounts.get(key) || 0) + 1);
    }

    return dayDates.map((dateStr, idx) => {
      const dayList = relevantOrders.filter((o) => parseOrderDateStr(o) === dateStr);
      let repeatCount = 0;
      let newCount = 0;
      for (const o of dayList) {
        const key = o.customerPhone || o.customerName || o.id;
        if ((custOrderCounts.get(key) || 1) > 1) repeatCount += 1;
        else newCount += 1;
      }
      return {
        label: dayLabels[idx] || dateStr.slice(5),
        value: repeatCount + newCount,
        repeatCount,
        newCount,
        subLabel: `${repeatCount} repeat · ${newCount} new`,
        color: "#059669",
      };
    });
  }, [filteredOrders, relevantOrders, dayDates, dayLabels, parseOrderDateStr]);

  const activeBars = useMemo(() => {
    if (activeDataset === "categories") return categoryBars;
    if (activeDataset === "garments") return garmentTrendBars;
    if (activeDataset === "stages") return stageFunnelBars;
    return retentionBars;
  }, [activeDataset, categoryBars, garmentTrendBars, stageFunnelBars, retentionBars]);

  const maxVal = useMemo(() => {
    const vals = activeBars.map((b) => b.value);
    return Math.max(...vals, 1);
  }, [activeBars]);

  const activeHover = hoveredBarIdx !== null && activeBars[hoveredBarIdx] ? activeBars[hoveredBarIdx]! : null;

  const headingMeta: Record<GraphDatasetId, { title: string; subtitle: string; isCurrency?: boolean }> = {
    categories: {
      title: t("Category Revenue Graph", "Category Revenue Graph"),
      subtitle: t("Revenue distribution across service lines", "Revenue distribution across service lines"),
      isCurrency: true,
    },
    garments: {
      title: t("Daily Garments & AOV Graph", "Daily Garments & AOV Graph"),
      subtitle: t("Garment volume processed per day", "Garment volume processed per day"),
    },
    stages: {
      title: t("Order Lifecycle Stage Graph", "Order Lifecycle Stage Graph"),
      subtitle: t("Live distribution across fulfillment milestones", "Live distribution across fulfillment milestones"),
    },
    retention: {
      title: t("Repeat vs New Customers Graph", "Repeat vs New Customers Graph"),
      subtitle: t("Daily returning vs first-time order mix", "Daily returning vs first-time order mix"),
    },
  };

  const currentMeta = headingMeta[activeDataset];

  return (
    <section className="lg:col-span-7 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] flex flex-col justify-between">
      {/* Header + Dataset Switcher */}
      <div className="flex flex-col gap-3 border-b border-zinc-100 pb-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BarChart3 className="size-4 text-zinc-700" />
            <div>
              <h2 className="text-sm font-bold text-zinc-950">{currentMeta.title}</h2>
              <p className="text-[11px] font-medium text-zinc-500 tabular-nums">
                {activeHover
                  ? `${activeHover.label}: ${currentMeta.isCurrency ? inr(activeHover.value) : activeHover.value} · ${activeHover.subLabel}`
                  : currentMeta.subtitle}
              </p>
            </div>
          </div>
        </div>

        {/* Multi-Dataset Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar rounded-xl border border-zinc-200 bg-zinc-50/80 p-1">
          {DATASET_TABS.map((tab) => {
            const isSelected = activeDataset === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveDataset(tab.id);
                  setHoveredBarIdx(null);
                }}
                className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-white text-zinc-950 shadow-2xs"
                    : "text-zinc-500 hover:text-zinc-900"
                }`}
              >
                {t(tab.label, tab.label)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Clean Interactive Column Graph */}
      {activeBars.length === 0 || activeBars.every((b) => b.value === 0) ? (
        <div className="flex h-52 items-center justify-center text-xs font-medium text-zinc-500">
          {t("No order data recorded for this view.", "No order data recorded for this view.")}
        </div>
      ) : (
        <div className="pt-4">
          <div className="relative h-52 flex items-end gap-2 sm:gap-3 border-b border-zinc-200 pb-2 px-1">
            {activeBars.map((bar, idx) => {
              const pct = bar.value > 0 ? Math.max(8, Math.round((bar.value / maxVal) * 100)) : 3;
              const isHovered = hoveredBarIdx === idx;
              const retentionBar = activeDataset === "retention" ? (bar as any) : null;
              const repeatPct =
                retentionBar && retentionBar.value > 0
                  ? Math.round((retentionBar.repeatCount / retentionBar.value) * 100)
                  : 0;

              return (
                <button
                  key={`${bar.label}-${idx}`}
                  type="button"
                  onMouseEnter={() => setHoveredBarIdx(idx)}
                  onMouseLeave={() => setHoveredBarIdx(null)}
                  onClick={() => setHoveredBarIdx((prev) => (prev === idx ? null : idx))}
                  className="group flex-1 min-w-0 h-full flex flex-col justify-end items-center gap-1.5 cursor-pointer"
                >
                  <span
                    className={`text-[10px] font-bold tabular-nums transition-colors ${
                      isHovered ? "text-zinc-950" : "text-zinc-500"
                    }`}
                  >
                    {currentMeta.isCurrency ? inr(bar.value) : bar.value}
                  </span>

                  <div className="w-full max-w-[44px] h-[148px] flex items-end justify-center">
                    {retentionBar && retentionBar.value > 0 ? (
                      <div
                        className="w-full rounded-t-lg overflow-hidden flex flex-col justify-end transition-all duration-300 border border-zinc-200/70"
                        style={{ height: `${pct}%` }}
                      >
                        <div
                          className="w-full bg-zinc-900"
                          style={{ height: `${100 - repeatPct}%` }}
                          title={`New: ${retentionBar.newCount}`}
                        />
                        <div
                          className="w-full bg-emerald-600"
                          style={{ height: `${repeatPct}%` }}
                          title={`Repeat: ${retentionBar.repeatCount}`}
                        />
                      </div>
                    ) : (
                      <div
                        className="w-full rounded-t-lg transition-all duration-300"
                        style={{
                          height: `${pct}%`,
                          backgroundColor: isHovered ? "#059669" : bar.color,
                          opacity: bar.value > 0 ? 1 : 0.2,
                        }}
                      />
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* X-Axis Labels */}
          <div className="mt-2 flex items-start justify-between gap-2 px-1">
            {activeBars.map((bar, idx) => {
              const showLabel = activeBars.length <= 10 || idx === 0 || idx === activeBars.length - 1 || idx % 4 === 0;
              return (
                <div key={`${bar.label}-lbl-${idx}`} className="flex-1 min-w-0 text-center">
                  {showLabel ? (
                    <span className="block truncate text-[10px] font-semibold text-zinc-600 tabular-nums">
                      {bar.label}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>

          {/* Retention Legend or Active Summary Footer */}
          <div className="mt-3 pt-3 border-t border-zinc-100 flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-zinc-500">
            {activeDataset === "retention" ? (
              <div className="flex items-center gap-4">
                <span className="inline-flex items-center gap-1.5 text-zinc-700 font-semibold">
                  <span className="size-2.5 rounded-sm bg-emerald-600" />
                  {t("Repeat Orders", "Repeat Orders")}
                </span>
                <span className="inline-flex items-center gap-1.5 text-zinc-700 font-semibold">
                  <span className="size-2.5 rounded-sm bg-zinc-900" />
                  {t("First-Time Orders", "First-Time Orders")}
                </span>
              </div>
            ) : (
              <span>{t("Tap or hover bars to inspect exact breakdown", "Tap or hover bars to inspect exact breakdown")}</span>
            )}
            <span className="font-semibold text-zinc-700 tabular-nums">
              {analyzedCount ?? relevantOrders.length} {t("orders analyzed", "orders analyzed")}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}


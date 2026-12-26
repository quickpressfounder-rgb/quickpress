import { useState } from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import {
  ArrowRight,
  BadgePercent,
  Banknote,
  Building2,
  Gift,
  IndianRupee,
  Landmark,
  Package,
  Receipt,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  Tag,
  TrendingUp,
  Truck,
  Users,
} from "lucide-react";
import {
  fetchFinanceV2Overview,
  type FinanceKpiKey,
  type FinanceV2Filters,
} from "@/api/finance-v2";
import {
  DEFAULT_FINANCE_FILTERS,
  FinanceGlobalFilterBar,
} from "./FinanceGlobalFilterBar";
import { KpiDrilldownDrawer } from "./KpiDrilldownDrawer";

const KPI_ORDER: Array<{
  key: FinanceKpiKey;
  icon: any;
  isCount?: boolean;
}> = [
  { key: "revenue", icon: IndianRupee },
  { key: "profit", icon: TrendingUp },
  { key: "received", icon: Banknote },
  { key: "orders", icon: ShoppingBag, isCount: true },
  { key: "cash_bank", icon: Landmark },
  { key: "partner_payout", icon: Building2 },
  { key: "rider_payout", icon: Truck },
  { key: "tax", icon: Receipt },
  { key: "membership", icon: Users },
  { key: "discount", icon: BadgePercent },
  { key: "coupon", icon: Tag },
  { key: "refer", icon: Gift },
  { key: "refund", icon: RotateCcw },
];

function formatInr(n: number | undefined) {
  const val = Number(n || 0);
  const abs = Math.abs(val).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  return val < 0 ? `-₹${abs}` : `₹${abs}`;
}

export function OneViewCommandCenter() {
  const [filters, setFilters] = useState<FinanceV2Filters>(DEFAULT_FINANCE_FILTERS);
  const [activeKpi, setActiveKpi] = useState<FinanceKpiKey | null>(null);

  const overviewQuery = useQuery({
    queryKey: ["finance-v2", "overview", filters],
    queryFn: () => fetchFinanceV2Overview(filters),
    placeholderData: keepPreviousData,
  });

  const data = overviewQuery.data;
  const kpis = data?.kpis;
  const dayWise = data?.dayWise || [];
  const cityWise = data?.cityWise || [];

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black tracking-tight text-[#0C0C0C]">
            Business Financial Position — One View
          </h2>
          <p className="text-xs text-zinc-500">
            Real-time money flow across Orders, Partners, Captains, Taxes, Cash &amp; Bank. Tap any KPI card for full end-to-end transaction tracking.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void overviewQuery.refetch()}
          className="inline-flex items-center gap-1.5 h-9 rounded-xl border border-[#DDE5ED] bg-white px-3.5 text-xs font-bold text-zinc-800 hover:bg-[#F9FAFC] cursor-pointer"
        >
          <RefreshCw className={`size-3.5 ${overviewQuery.isFetching ? "animate-spin text-[#05AC5F]" : ""}`} />
          <span>Refresh Data</span>
        </button>
      </div>

      {/* Global Filters */}
      <FinanceGlobalFilterBar
        filters={filters}
        onChange={setFilters}
        availableCities={data?.availableCities || []}
      />

      {/* Error State */}
      {overviewQuery.isError && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800 flex items-center justify-between">
          <span>
            {(overviewQuery.error as Error)?.message || "Could not load Finance V2 summary."}
          </span>
          <button
            type="button"
            onClick={() => void overviewQuery.refetch()}
            className="rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-xs font-bold text-rose-700 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* 13 Tappable Business KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-3.5">
        {KPI_ORDER.map((meta) => {
          const Icon = meta.icon;
          const card = kpis?.[meta.key];
          const val = meta.isCount
            ? Number(card?.count ?? 0).toLocaleString("en-IN")
            : formatInr(card?.amount ?? 0);
          const isNegativeProfit = meta.key === "profit" && Number(card?.amount ?? 0) < 0;

          return (
            <button
              key={meta.key}
              type="button"
              onClick={() => setActiveKpi(meta.key)}
              className="group text-left rounded-2xl border border-[#DDE5ED] bg-white p-4 transition-colors hover:border-[#05AC5F] focus:outline-none focus:ring-2 focus:ring-[#05AC5F]/30 cursor-pointer flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                  {card?.label || meta.key}
                </span>
                <span className="flex size-8 items-center justify-center rounded-xl bg-[#F9FAFC] border border-[#DDE5ED] text-zinc-700 group-hover:border-[#05AC5F]/40 group-hover:text-[#048A4C]">
                  <Icon className="size-4" />
                </span>
              </div>

              <div>
                <p
                  className={`text-2xl font-black tracking-tight tabular-nums ${
                    isNegativeProfit
                      ? "text-rose-700"
                      : meta.key === "profit" || meta.key === "revenue"
                      ? "text-[#048A4C]"
                      : "text-[#0C0C0C]"
                  }`}
                >
                  {overviewQuery.isLoading && !card ? "—" : val}
                </p>
                <p className="mt-1 text-[11px] font-medium text-zinc-500 line-clamp-1">
                  {card?.subtext || "Loading live records..."}
                </p>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-zinc-100 text-[11px] font-bold text-[#048A4C]">
                <span>View end-to-end detail</span>
                <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
              </div>
            </button>
          );
        })}
      </div>

      {/* Day-Wise Financial Ledger & City-Wise Snapshot */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Day-Wise Table (8 cols) */}
        <div className="xl:col-span-8 rounded-2xl border border-[#DDE5ED] bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#DDE5ED] bg-[#F9FAFC] px-5 py-3.5">
            <div>
              <h3 className="text-sm font-black text-[#0C0C0C]">
                Day-Wise Financial Position
              </h3>
              <p className="text-[11px] text-zinc-500">
                Daily orders, revenue, received money, partner/rider payouts, tax, discounts, and net profit
              </p>
            </div>
            <span className="text-[11px] font-bold text-zinc-500">
              {dayWise.length} days
            </span>
          </div>

          {dayWise.length === 0 ? (
            <div className="p-8 text-center text-xs font-semibold text-zinc-500">
              No financial activity recorded for the selected filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-zinc-50 text-zinc-600 font-bold border-b border-zinc-200">
                  <tr>
                    <th className="py-2.5 px-3 whitespace-nowrap">Date (IST)</th>
                    <th className="py-2.5 px-3 text-right">Orders</th>
                    <th className="py-2.5 px-3 text-right">Revenue</th>
                    <th className="py-2.5 px-3 text-right">Received</th>
                    <th className="py-2.5 px-3 text-right">Partner</th>
                    <th className="py-2.5 px-3 text-right">Rider</th>
                    <th className="py-2.5 px-3 text-right">Discount</th>
                    <th className="py-2.5 px-3 text-right">Tax</th>
                    <th className="py-2.5 px-3 text-right">Refund</th>
                    <th className="py-2.5 px-3 text-right">Net Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {dayWise.map((d) => (
                    <tr
                      key={d.date}
                      onClick={() =>
                        setFilters((prev) => ({
                          ...prev,
                          dateFrom: d.date,
                          dateTo: d.date,
                        }))
                      }
                      title="Click row to filter entire dashboard to this date"
                      className="hover:bg-[#F9FAFC] cursor-pointer"
                    >
                      <td className="py-2.5 px-3 font-mono font-bold text-[#0C0C0C] whitespace-nowrap">
                        {d.date}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-zinc-700">
                        {d.orders}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-bold text-[#0C0C0C]">
                        {formatInr(d.revenue)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-zinc-700">
                        {formatInr(d.received)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-zinc-700">
                        {formatInr(d.partnerPayout)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-zinc-700">
                        {formatInr(d.riderPayout)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-amber-700">
                        {formatInr(d.discount)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-zinc-700">
                        {formatInr(d.tax)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-rose-700">
                        {formatInr(d.refund)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right tabular-nums font-black ${
                          d.profit >= 0 ? "text-[#048A4C]" : "text-rose-700"
                        }`}
                      >
                        {formatInr(d.profit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* City-Wise Snapshot (4 cols) */}
        <div className="xl:col-span-4 rounded-2xl border border-[#DDE5ED] bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#DDE5ED] bg-[#F9FAFC] px-5 py-3.5">
            <div>
              <h3 className="text-sm font-black text-[#0C0C0C]">
                City-Wise Position
              </h3>
              <p className="text-[11px] text-zinc-500">
                Tap any city to filter the One-View
              </p>
            </div>
            <Package className="size-4 text-zinc-400" />
          </div>

          {cityWise.length === 0 ? (
            <div className="p-8 text-center text-xs font-semibold text-zinc-500">
              No city order records in scope.
            </div>
          ) : (
            <div className="divide-y divide-zinc-100">
              {cityWise.map((c) => (
                <button
                  key={c.city}
                  type="button"
                  onClick={() =>
                    setFilters((prev) => ({
                      ...prev,
                      city: prev.city === c.city ? "all" : c.city,
                    }))
                  }
                  className="w-full text-left px-5 py-3.5 hover:bg-[#F9FAFC] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-black text-[#0C0C0C] truncate">
                      {c.city}
                    </p>
                    <p className="text-[11px] text-zinc-500 mt-0.5">
                      {c.orders} orders · {c.delivered} delivered · Payout {formatInr(c.partnerPayout + c.riderPayout)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-black text-[#0C0C0C] tabular-nums">
                      {formatInr(c.revenue)}
                    </p>
                    <p
                      className={`text-[11px] font-bold tabular-nums ${
                        c.profit >= 0 ? "text-[#048A4C]" : "text-rose-700"
                      }`}
                    >
                      Profit {formatInr(c.profit)}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* End-to-End KPI Drill-Down Drawer */}
      <KpiDrilldownDrawer
        kpiKey={activeKpi}
        filters={filters}
        onClose={() => setActiveKpi(null)}
      />
    </div>
  );
}


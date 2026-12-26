import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import {
  ArrowRight,
  Package,
  RefreshCw,
} from "lucide-react";
import {
  fetchFinanceV2Overview,
  type FinanceV2Filters,
} from "@/api/finance-v2";
import {
  DEFAULT_FINANCE_FILTERS,
  FinanceGlobalFilterBar,
} from "./FinanceGlobalFilterBar";
import { KPI_LIST, formatInr } from "./kpiMeta";

export function OneViewCommandCenter() {
  const navigate = useNavigate();
  const [filters, setFilters] = useState<FinanceV2Filters>(DEFAULT_FINANCE_FILTERS);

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
          <h2 className="text-lg font-black tracking-tight text-foreground">
            Business Financial Position — One View
          </h2>
          <p className="text-xs text-muted-foreground">
            Real-time money flow across Orders, Partners, Captains, Taxes, Cash &amp; Bank. Tap any KPI card for full end-to-end transaction tracking.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void overviewQuery.refetch()}
          className="inline-flex items-center gap-1.5 h-9 rounded-xl border border-border bg-card px-3.5 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
        >
          <RefreshCw className={`size-3.5 ${overviewQuery.isFetching ? "animate-spin text-primary" : ""}`} />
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
        {KPI_LIST.map((meta) => {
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
              onClick={() =>
                void navigate({
                  to: "/finance-engine/$kpiKey",
                  params: { kpiKey: meta.key },
                  search: {
                    timeframe: filters.timeframe,
                    dateFrom: filters.dateFrom || undefined,
                    dateTo: filters.dateTo || undefined,
                    city: filters.city !== "all" ? filters.city : undefined,
                    partnerTrack: filters.partnerTrack !== "all" ? filters.partnerTrack : undefined,
                    paymentMode: filters.paymentMode !== "all" ? filters.paymentMode : undefined,
                  } as any,
                })
              }
              className="group text-left rounded-2xl border border-border bg-card p-4 shadow-2xs transition-colors hover:border-primary/45 focus:outline-none focus:ring-2 focus:ring-ring/30 cursor-pointer flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  {card?.label || meta.key}
                </span>
                <span className="flex size-8 items-center justify-center rounded-xl bg-background border border-border text-foreground group-hover:border-primary/40 group-hover:text-primary">
                  <Icon className="size-4" />
                </span>
              </div>

              <div>
                <p
                  className={`text-2xl font-black tracking-tight tabular-nums ${
                    isNegativeProfit
                      ? "text-destructive"
                      : meta.key === "profit" || meta.key === "revenue"
                      ? "text-primary"
                      : "text-foreground"
                  }`}
                >
                  {overviewQuery.isLoading && !card ? "—" : val}
                </p>
                <p className="mt-1 text-[11px] font-medium text-muted-foreground line-clamp-1">
                  {card?.subtext || "Loading live records..."}
                </p>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-border/70 text-[11px] font-bold text-primary">
                <span>Open KPI breakdown page</span>
                <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
              </div>
            </button>
          );
        })}
      </div>

      {/* Day-Wise Financial Ledger & City-Wise Snapshot */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Day-Wise Table (8 cols) */}
        <div className="xl:col-span-8 rounded-2xl border border-border bg-background overflow-hidden shadow-2xs">
          <div className="flex items-center justify-between border-b border-border bg-card px-5 py-3.5">
            <div>
              <h3 className="text-sm font-black text-foreground">
                Day-Wise Financial Position
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Daily orders, revenue, received money, partner/rider payouts, tax, discounts, and net profit
              </p>
            </div>
            <span className="text-[11px] font-bold text-muted-foreground">
              {dayWise.length} days
            </span>
          </div>

          {dayWise.length === 0 ? (
            <div className="p-8 text-center text-xs font-semibold text-muted-foreground">
              No financial activity recorded for the selected filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-card text-muted-foreground font-bold border-b border-border">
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
                <tbody className="divide-y divide-border/60">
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
                      className="hover:bg-card cursor-pointer"
                    >
                      <td className="py-2.5 px-3 font-mono font-bold text-foreground whitespace-nowrap">
                        {d.date}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-muted-foreground">
                        {d.orders}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-bold text-foreground">
                        {formatInr(d.revenue)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-foreground/80">
                        {formatInr(d.received)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-foreground/80">
                        {formatInr(d.partnerPayout)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-foreground/80">
                        {formatInr(d.riderPayout)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-amber-700">
                        {formatInr(d.discount)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-foreground/80">
                        {formatInr(d.tax)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-destructive">
                        {formatInr(d.refund)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right tabular-nums font-black ${
                          d.profit >= 0 ? "text-primary" : "text-destructive"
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
        <div className="xl:col-span-4 rounded-2xl border border-border bg-background overflow-hidden shadow-2xs">
          <div className="flex items-center justify-between border-b border-border bg-card px-5 py-3.5">
            <div>
              <h3 className="text-sm font-black text-foreground">
                City-Wise Position
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Tap any city to filter the One-View
              </p>
            </div>
            <Package className="size-4 text-muted-foreground" />
          </div>

          {cityWise.length === 0 ? (
            <div className="p-8 text-center text-xs font-semibold text-muted-foreground">
              No city order records in scope.
            </div>
          ) : (
            <div className="divide-y divide-border/60">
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
                  className="w-full text-left px-5 py-3.5 hover:bg-card transition-colors flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-black text-foreground truncate">
                      {c.city}
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {c.orders} orders · {c.delivered} delivered · Payout {formatInr(c.partnerPayout + c.riderPayout)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-black text-foreground tabular-nums">
                      {formatInr(c.revenue)}
                    </p>
                    <p
                      className={`text-[11px] font-bold tabular-nums ${
                        c.profit >= 0 ? "text-primary" : "text-destructive"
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
    </div>
  );
}


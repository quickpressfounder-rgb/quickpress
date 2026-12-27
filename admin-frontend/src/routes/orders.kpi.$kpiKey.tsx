import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  Download,
  ExternalLink,
  RefreshCw,
  Search,
} from "lucide-react";

import { AdminShell } from "../components/AdminShell";
import {
  AdaptiveDistributionChart,
  OrdersBarChart,
  RevenueAreaChart,
} from "../components/AdminCharts";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import { PanelCard } from "../components/layout/PagePrimitives";
import { OrderFilterToolbar } from "../components/orders/OrderFilterToolbar";
import {
  DEFAULT_ORDERS_FILTERS,
  fetchOrders,
  fetchOrdersKpiDetail,
  type OrdersFilters,
} from "../api/orders";
import {
  ORDERS_KPI_LIST,
  VALID_ORDERS_KPI_KEYS,
  type OrdersKpiKey,
} from "../lib/orders-kpis";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminRoutes } from "../navigation/admin-routes";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/orders/kpi/$kpiKey")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "Orders KPI Breakdown",
      "Deep-dive order velocity, GMV, SLA risks & transaction ledger."
    ),
  component: OrdersKpiDetailPage,
});

function formatMoney(v: number): string {
  const num = Number(v || 0);
  const abs = Math.abs(num);
  return `${num < 0 ? "-" : ""}₹${abs.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function OrdersKpiDetailPage() {
  const { kpiKey } = Route.useParams();
  const navigate = useNavigate();
  const rawSearch = useRouterState({
    select: (s) => (s.location.search || {}) as Record<string, any>,
  });

  const safeKey: OrdersKpiKey = VALID_ORDERS_KPI_KEYS.has(kpiKey)
    ? (kpiKey as OrdersKpiKey)
    : "total_orders";
  const activeMeta =
    ORDERS_KPI_LIST.find((k) => k.key === safeKey) || ORDERS_KPI_LIST[0]!;
  const ActiveIcon = activeMeta.icon;

  const [filters, setFilters] = useState<OrdersFilters>(() => ({
    ...DEFAULT_ORDERS_FILTERS,
    timeframe: (rawSearch["timeframe"] as OrdersFilters["timeframe"]) || "all",
    dateFrom: (rawSearch["dateFrom"] as string) || "",
    dateTo: (rawSearch["dateTo"] as string) || "",
    city: (rawSearch["city"] as string) || "all",
    service: (rawSearch["service"] as string) || "all",
    fleetTrack: (rawSearch["fleetTrack"] as string) || "all",
    paymentMode: (rawSearch["paymentMode"] as string) || "all",
    q: (rawSearch["q"] as string) || "",
  }));

  const [chartShape, setChartShape] = useState<"ring" | "bar">("ring");
  const [tableSearch, setTableSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(tableSearch), 200);
    return () => clearTimeout(t);
  }, [tableSearch]);

  const ordersListQuery = useQuery({
    queryKey: ["admin", "orders"],
    queryFn: fetchOrders,
    staleTime: 60000,
  });

  const kpiQuery = useQuery({
    queryKey: ["admin", "orders", "kpi", safeKey, filters, debouncedSearch],
    queryFn: () => fetchOrdersKpiDetail(safeKey, filters, debouncedSearch || filters.q, 400),
    placeholderData: keepPreviousData,
    staleTime: 20000,
  });

  const cities = useMemo(
    () =>
      Array.from(new Set((ordersListQuery.data || []).map((o) => o.city).filter(Boolean))).sort(),
    [ordersListQuery.data]
  );

  const syncRouteFilters = (next: OrdersFilters) => {
    setFilters(next);
    void navigate({
      to: "/orders/kpi/$kpiKey" as any,
      params: { kpiKey: safeKey } as any,
      search: {
        timeframe: next.timeframe,
        dateFrom: next.dateFrom || undefined,
        dateTo: next.dateTo || undefined,
        city: next.city !== "all" ? next.city : undefined,
        service: next.service !== "all" ? next.service : undefined,
        fleetTrack: next.fleetTrack !== "all" ? next.fleetTrack : undefined,
        paymentMode: next.paymentMode !== "all" ? next.paymentMode : undefined,
      } as any,
      replace: true,
    });
  };

  const switchKpi = (target: OrdersKpiKey) => {
    void navigate({
      to: "/orders/kpi/$kpiKey" as any,
      params: { kpiKey: target } as any,
      search: {
        timeframe: filters.timeframe,
        dateFrom: filters.dateFrom || undefined,
        dateTo: filters.dateTo || undefined,
        city: filters.city !== "all" ? filters.city : undefined,
        service: filters.service !== "all" ? filters.service : undefined,
        fleetTrack: filters.fleetTrack !== "all" ? filters.fleetTrack : undefined,
        paymentMode: filters.paymentMode !== "all" ? filters.paymentMode : undefined,
      } as any,
    });
  };

  const data = kpiQuery.data;
  const isCount = Boolean(data?.isCountHeadline ?? activeMeta.isCount);

  const trajectoryPoints = useMemo(() => {
    const raw = data?.dayBreakdown || [];
    return [...raw]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => ({
        label: d.date,
        value: isCount ? Number(d.count || 0) : Number(d.amount || 0),
        secondary: isCount ? 0 : Number(d.count || 0),
      }));
  }, [data?.dayBreakdown, isCount]);

  const distributionPoints = useMemo(
    () =>
      (data?.cityBreakdown || []).map((c) => ({
        label: c.city,
        value: isCount ? Number(c.count || 0) : Number(c.amount || 0),
      })),
    [data?.cityBreakdown, isCount]
  );

  return (
    <AdminShell
      title={`${activeMeta.label} — Orders Analytics`}
      subtitle="Scoped operational drilldown, trends, city splits & Order 360° navigation"
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
            <button
              type="button"
              onClick={() => void navigate({ to: adminRoutes.orders })}
              className="inline-flex items-center gap-1 rounded-xl border border-border bg-card px-2.5 py-1.5 text-foreground hover:bg-accent cursor-pointer"
            >
              <ArrowLeft className="size-3.5" />
              <span>Orders Command</span>
            </button>
            <span>/</span>
            <span className="text-foreground">{activeMeta.label}</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void kpiQuery.refetch()}
              className="inline-flex items-center gap-1.5 h-8 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
            >
              <RefreshCw className={`size-3.5 ${kpiQuery.isFetching ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (!data?.rows || data.rows.length === 0) return;
                exportCsvData(`orders_kpi_${safeKey}`, data.rows);
              }}
              className="inline-flex items-center gap-1.5 h-8 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground hover:opacity-95 cursor-pointer"
            >
              <Download className="size-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* 8-KPI Instant Switcher */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {ORDERS_KPI_LIST.map((item) => {
            const Icon = item.icon;
            const active = item.key === safeKey;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => switchKpi(item.key)}
                className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  active
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : "bg-card border border-border text-foreground hover:bg-accent"
                }`}
              >
                <Icon className="size-3.5" />
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
        </div>

        <OrderFilterToolbar
          filters={filters}
          cities={cities}
          onChange={syncRouteFilters}
          onReset={() => syncRouteFilters(DEFAULT_ORDERS_FILTERS)}
        />

        {kpiQuery.isError && (
          <div className="flex items-center gap-2 rounded-2xl border border-destructive/35 bg-destructive/10 px-4 py-3 text-xs font-bold text-destructive">
            <AlertCircle className="size-4 shrink-0" />
            <span>Failed to load Orders KPI breakdown. Click Refresh to retry.</span>
          </div>
        )}

        {/* Hero KPI Card + Formula Strip */}
        <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="flex size-10 items-center justify-center rounded-xl border border-border bg-background text-primary shrink-0">
                <ActiveIcon className="size-5" />
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  {data?.title || activeMeta.label}
                </p>
                <p className="mt-1 text-3xl font-black tracking-tight tabular-nums text-foreground">
                  <AnimatedCounter
                    value={Number(data?.headlineValue ?? 0)}
                    format={isCount ? "number" : "inr"}
                  />
                </p>
                <p className="mt-1 text-xs font-medium text-muted-foreground">
                  {data?.formulaText || activeMeta.description}
                </p>
              </div>
            </div>
            <div className="rounded-xl border border-border bg-background px-3 py-2 text-right">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Matched Orders
              </p>
              <p className="text-sm font-black tabular-nums text-foreground">
                {(data?.totalRows ?? 0).toLocaleString("en-IN")}
              </p>
            </div>
          </div>

          {data && data.components.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-border/70">
              {data.components.map((comp) => (
                <div key={comp.label} className="rounded-xl border border-border bg-background p-3.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground truncate">
                    {comp.label}
                  </p>
                  <p
                    className={`mt-1 text-lg font-black tabular-nums ${
                      comp.tone === "positive"
                        ? "text-primary"
                        : comp.tone === "negative"
                        ? "text-destructive"
                        : "text-foreground"
                    }`}
                  >
                    <AnimatedCounter
                      value={Number(comp.amount || 0)}
                      format={comp.isCount ? "number" : "inr"}
                    />
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Trajectory + City Distribution Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <PanelCard
            className="lg:col-span-7"
            title={`${activeMeta.shortLabel} Daily Trajectory`}
            description="Timeline trend across active city, track, service & payment filters"
          >
            {isCount ? (
              <OrdersBarChart data={trajectoryPoints} loading={kpiQuery.isLoading} />
            ) : (
              <RevenueAreaChart data={trajectoryPoints} loading={kpiQuery.isLoading} />
            )}
          </PanelCard>

          <PanelCard
            className="lg:col-span-5"
            title="City Share Breakdown"
            description="Territory contribution in current filter scope"
            actions={
              <div className="flex rounded-lg border border-input bg-background p-0.5 text-[11px] font-bold">
                {(["ring", "bar"] as const).map((shape) => (
                  <button
                    key={shape}
                    type="button"
                    onClick={() => setChartShape(shape)}
                    className={`rounded-md px-2.5 py-1 capitalize cursor-pointer ${
                      chartShape === shape
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground"
                    }`}
                  >
                    {shape}
                  </button>
                ))}
              </div>
            }
          >
            <AdaptiveDistributionChart
              data={distributionPoints}
              loading={kpiQuery.isLoading}
              mode={chartShape}
              centerLabel={activeMeta.shortLabel}
              valueFormat={isCount ? "number" : "inr"}
            />
          </PanelCard>
        </div>

        {/* City & Day Breakdown Tables */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <PanelCard title="City Breakdown" description="Click any city row to toggle city filter">
            {(data?.cityBreakdown || []).length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">No city rows in scope.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      <th className="py-2 text-left">City</th>
                      <th className="py-2 text-right">Orders</th>
                      <th className="py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {(data?.cityBreakdown || []).map((c) => (
                      <tr
                        key={c.city}
                        onClick={() =>
                          syncRouteFilters({
                            ...filters,
                            city: filters.city === c.city ? "all" : c.city,
                          })
                        }
                        className="hover:bg-accent/40 cursor-pointer"
                      >
                        <td className="py-2 font-bold text-foreground">{c.city}</td>
                        <td className="py-2 text-right font-semibold tabular-nums text-muted-foreground">
                          {Number(c.count || 0).toLocaleString("en-IN")}
                        </td>
                        <td className="py-2 text-right font-black tabular-nums text-foreground">
                          {formatMoney(Number(c.amount || 0))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </PanelCard>

          <PanelCard title="Day-Wise Ledger (IST)" description="Click any IST date row to lock exact date">
            {(data?.dayBreakdown || []).length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">No dated rows in scope.</p>
            ) : (
              <div className="overflow-x-auto max-h-72">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      <th className="py-2 text-left">Date (IST)</th>
                      <th className="py-2 text-right">Orders</th>
                      <th className="py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {(data?.dayBreakdown || []).map((d) => (
                      <tr
                        key={d.date}
                        onClick={() =>
                          syncRouteFilters({
                            ...filters,
                            dateFrom: d.date,
                            dateTo: d.date,
                          })
                        }
                        className="hover:bg-accent/40 cursor-pointer"
                      >
                        <td className="py-2 font-mono font-bold text-foreground">{d.date}</td>
                        <td className="py-2 text-right font-semibold tabular-nums text-muted-foreground">
                          {Number(d.count || 0).toLocaleString("en-IN")}
                        </td>
                        <td className="py-2 text-right font-black tabular-nums text-foreground">
                          {formatMoney(Number(d.amount || 0))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </PanelCard>
        </div>

        {/* Full Audit Table with Direct Order 360° Links */}
        <PanelCard
          title="Complete Order Audit Trail"
          description={`Showing ${(data?.rows || []).length} of ${data?.totalRows ?? 0} verified orders`}
          actions={
            <div className="relative w-64">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
              <input
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                placeholder="Filter #QP code, customer, store..."
                className="h-8 w-full rounded-xl border border-input bg-background pl-8 pr-3 text-xs font-semibold text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
            </div>
          }
        >
          {(data?.rows || []).length === 0 ? (
            <p className="py-10 text-center text-xs text-muted-foreground">
              {kpiQuery.isLoading ? "Loading orders..." : "No matching orders in current filter scope."}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    {(data?.columns || []).map((col) => (
                      <th
                        key={col.key}
                        className={`py-2.5 px-3 ${col.key === "amount" ? "text-right" : "text-left"}`}
                      >
                        {col.label}
                      </th>
                    ))}
                    <th className="py-2.5 px-3 text-right">Order 360°</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {(data?.rows || []).map((row, idx) => {
                    const ordRef = String(row["orderCode"] || row["orderId"] || row["id"] || "");
                    return (
                      <tr key={`${ordRef}-${idx}`} className="hover:bg-accent/35 transition-colors">
                        {(data?.columns || []).map((col) => {
                          const cell = row[col.key];
                          if (col.key === "amount") {
                            return (
                              <td
                                key={col.key}
                                className="py-2.5 px-3 text-right font-black tabular-nums text-foreground"
                              >
                                {formatMoney(Number(cell || 0))}
                              </td>
                            );
                          }
                          return (
                            <td
                              key={col.key}
                              className="py-2.5 px-3 font-medium text-foreground max-w-[220px] truncate"
                            >
                              {cell !== undefined && cell !== null && String(cell).trim() !== ""
                                ? String(cell)
                                : "—"}
                            </td>
                          );
                        })}
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          {ordRef ? (
                            <button
                              type="button"
                              onClick={() =>
                                void navigate({
                                  to: "/orders/$orderId" as any,
                                  params: { orderId: ordRef } as any,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-bold text-foreground hover:border-primary/45 hover:text-primary cursor-pointer"
                            >
                              <span>Inspect 360°</span>
                              <ExternalLink className="size-3" />
                            </button>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </PanelCard>
      </div>
    </AdminShell>
  );
}


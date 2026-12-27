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
import { CrmFilterToolbar } from "../components/crm/CrmFilterToolbar";
import {
  DEFAULT_CRM_FILTERS,
  fetchCrmKpiDetail,
  fetchCrmLocations,
  type CrmEntityType,
  type CrmFilters,
} from "../api/crm";
import { CRM_KPI_LIST, VALID_CRM_KPI_KEYS, type CrmKpiKey } from "../lib/crm-kpis";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminRoutes } from "../navigation/admin-routes";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/crm/kpi/$kpiKey")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "CRM KPI Full Breakdown",
      "Deep-dive territory CRM analytics, trends, city breakdowns & audit table."
    ),
  component: CrmKpiDetailPage,
});

function formatMoney(v: number): string {
  const num = Number(v || 0);
  const abs = Math.abs(num);
  return `${num < 0 ? "-" : ""}₹${abs.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function CrmKpiDetailPage() {
  const { kpiKey } = Route.useParams();
  const navigate = useNavigate();
  const rawSearch = useRouterState({
    select: (s) => (s.location.search || {}) as Record<string, any>,
  });

  const safeKey: CrmKpiKey = VALID_CRM_KPI_KEYS.has(kpiKey)
    ? (kpiKey as CrmKpiKey)
    : "accounts";
  const activeMeta =
    CRM_KPI_LIST.find((k) => k.key === safeKey) || CRM_KPI_LIST[0]!;
  const ActiveIcon = activeMeta.icon;

  const [filters, setFilters] = useState<CrmFilters>(() => ({
    ...DEFAULT_CRM_FILTERS,
    timeframe: (rawSearch["timeframe"] as CrmFilters["timeframe"]) || "all",
    dateFrom: (rawSearch["dateFrom"] as string) || "",
    dateTo: (rawSearch["dateTo"] as string) || "",
    state: (rawSearch["state"] as string) || "all",
    city: (rawSearch["city"] as string) || "all",
    pincode: (rawSearch["pincode"] as string) || "all",
    status: (rawSearch["status"] as string) || "all",
    partnerTrack: (rawSearch["partnerTrack"] as string) || "all",
    paymentMode: (rawSearch["paymentMode"] as string) || "all",
  }));

  const [chartShape, setChartShape] = useState<"ring" | "bar">("ring");
  const [tableSearch, setTableSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(tableSearch), 200);
    return () => clearTimeout(t);
  }, [tableSearch]);

  const locationsQuery = useQuery({
    queryKey: ["admin", "crm", "locations"],
    queryFn: () => fetchCrmLocations(false),
    staleTime: 60000,
  });

  const kpiQuery = useQuery({
    queryKey: ["admin", "crm", "kpi", safeKey, filters, debouncedSearch],
    queryFn: () => fetchCrmKpiDetail(safeKey, filters, debouncedSearch, 400),
    placeholderData: keepPreviousData,
    staleTime: 20000,
  });

  const syncRouteFilters = (next: CrmFilters) => {
    setFilters(next);
    void navigate({
      to: "/crm/kpi/$kpiKey" as any,
      params: { kpiKey: safeKey } as any,
      search: {
        timeframe: next.timeframe,
        dateFrom: next.dateFrom || undefined,
        dateTo: next.dateTo || undefined,
        state: next.state !== "all" ? next.state : undefined,
        city: next.city !== "all" ? next.city : undefined,
        pincode: next.pincode !== "all" ? next.pincode : undefined,
        status: next.status !== "all" ? next.status : undefined,
        partnerTrack: next.partnerTrack !== "all" ? next.partnerTrack : undefined,
        paymentMode: next.paymentMode !== "all" ? next.paymentMode : undefined,
      } as any,
      replace: true,
    });
  };

  const switchKpi = (target: CrmKpiKey) => {
    void navigate({
      to: "/crm/kpi/$kpiKey" as any,
      params: { kpiKey: target } as any,
      search: {
        timeframe: filters.timeframe,
        dateFrom: filters.dateFrom || undefined,
        dateTo: filters.dateTo || undefined,
        state: filters.state !== "all" ? filters.state : undefined,
        city: filters.city !== "all" ? filters.city : undefined,
        pincode: filters.pincode !== "all" ? filters.pincode : undefined,
        status: filters.status !== "all" ? filters.status : undefined,
        partnerTrack: filters.partnerTrack !== "all" ? filters.partnerTrack : undefined,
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

  const distributionPoints = useMemo(() => {
    const cb = (data?.cityBreakdown || []).filter((c) => Number(c.amount || 0) > 0);
    if (cb.length > 0 && !isCount) {
      return cb.map((c) => ({ label: c.city, value: Number(c.amount || 0) }));
    }
    const groups = (data?.summaryGroups || []).filter((g) => Number(g.total || 0) > 0);
    if (groups.length > 0) {
      return groups.map((g) => ({ label: g.name, value: Number(g.total || 0) }));
    }
    return (data?.cityBreakdown || []).map((c) => ({
      label: c.city,
      value: isCount ? Number(c.count || 0) : Number(c.amount || 0),
    }));
  }, [data?.cityBreakdown, data?.summaryGroups, isCount]);

  return (
    <AdminShell
      title={`${activeMeta.label} — CRM Analytics`}
      subtitle="Scoped territory drilldown, trends, city splits & direct 360° navigation"
    >
      <div className="space-y-5">
        {/* Top Navigation + Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
            <button
              type="button"
              onClick={() => void navigate({ to: "/crm" as any })}
              className="inline-flex items-center gap-1 rounded-xl border border-border bg-card px-2.5 py-1.5 text-foreground hover:bg-accent cursor-pointer"
            >
              <ArrowLeft className="size-3.5" />
              <span>Enterprise CRM</span>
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
                exportCsvData(`crm_kpi_${safeKey}`, data.rows);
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
          {CRM_KPI_LIST.map((item) => {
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

        {/* Scoped Multi-Axis Toolbar */}
        <CrmFilterToolbar
          filters={filters}
          locations={locationsQuery.data}
          onChange={syncRouteFilters}
          onReset={() => syncRouteFilters(DEFAULT_CRM_FILTERS)}
        />

        {kpiQuery.isError && (
          <div className="flex items-center gap-2 rounded-2xl border border-destructive/35 bg-destructive/10 px-4 py-3 text-xs font-bold text-destructive">
            <AlertCircle className="size-4 shrink-0" />
            <span>Failed to load KPI breakdown data. Click Refresh to retry.</span>
          </div>
        )}

        {/* Hero KPI Card + Component Formula Strip */}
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
                Matched Records
              </p>
              <p className="text-sm font-black tabular-nums text-foreground">
                {(data?.totalRows ?? 0).toLocaleString("en-IN")}
              </p>
            </div>
          </div>

          {data && data.components.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-3 border-t border-border/70">
              {data.components.map((comp) => (
                <div
                  key={comp.label}
                  className="rounded-xl border border-border bg-background p-3.5"
                >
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

        {/* Dual Charts Row */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <PanelCard
            className="lg:col-span-7"
            title={`${activeMeta.shortLabel} Daily Trajectory`}
            description="Timeline trend across current state, city, track & payment filter scope"
          >
            {isCount ? (
              <OrdersBarChart data={trajectoryPoints} loading={kpiQuery.isLoading} />
            ) : (
              <RevenueAreaChart data={trajectoryPoints} loading={kpiQuery.isLoading} />
            )}
          </PanelCard>

          <PanelCard
            className="lg:col-span-5"
            title="Distribution Breakdown"
            description="Share across cities and operational segments"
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

        {/* City Breakdown + Day-Wise Ledger */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <PanelCard
            title="City Breakdown"
            description="Click any city row to filter this KPI breakdown to that territory"
          >
            {(data?.cityBreakdown || []).length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">
                No city breakdown rows in selected scope.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      <th className="py-2 text-left">City</th>
                      <th className="py-2 text-right">Records</th>
                      <th className="py-2 text-right">Impact</th>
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
                            pincode: "all",
                          })
                        }
                        className="hover:bg-accent/40 cursor-pointer transition-colors"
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

          <PanelCard
            title="Day-Wise Ledger (IST)"
            description="Click any IST date row to lock exact date filter"
          >
            {(data?.dayBreakdown || []).length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">
                No dated ledger rows in selected scope.
              </p>
            ) : (
              <div className="overflow-x-auto max-h-72">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      <th className="py-2 text-left">Date (IST)</th>
                      <th className="py-2 text-right">Count</th>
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
                        className="hover:bg-accent/40 cursor-pointer transition-colors"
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

        {/* Full Audit Table */}
        <PanelCard
          title="Complete CRM Drilldown Audit"
          description={`Showing ${(data?.rows || []).length} of ${data?.totalRows ?? 0} verified records`}
          actions={
            <div className="relative w-64">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
              <input
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                placeholder="Filter rows by name, phone, city..."
                className="h-8 w-full rounded-xl border border-input bg-background pl-8 pr-3 text-xs font-semibold text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
            </div>
          }
        >
          {(data?.rows || []).length === 0 ? (
            <p className="py-10 text-center text-xs text-muted-foreground">
              {kpiQuery.isLoading
                ? "Loading verified records..."
                : "No records matched your current filter selection."}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    {(data?.columns || []).map((col) => (
                      <th
                        key={col.key}
                        className={`py-2.5 px-3 ${
                          col.key === "amount" ? "text-right" : "text-left"
                        }`}
                      >
                        {col.label}
                      </th>
                    ))}
                    <th className="py-2.5 px-3 text-right">Drilldown</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {(data?.rows || []).map((row, idx) => {
                    const rowEntityType = row["entityType"] as CrmEntityType | undefined;
                    const rowEntityId = String(row["entityId"] || row["id"] || "");
                    const rowOrderRef = String(row["orderCode"] || row["orderId"] || "");

                    return (
                      <tr
                        key={`${String(row["id"] || idx)}-${idx}`}
                        className="hover:bg-accent/35 transition-colors"
                      >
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
                              className="py-2.5 px-3 font-medium text-foreground max-w-[240px] truncate"
                            >
                              {cell !== undefined && cell !== null && String(cell).trim() !== ""
                                ? String(cell)
                                : "—"}
                            </td>
                          );
                        })}
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          {rowEntityType && rowEntityId ? (
                            <button
                              type="button"
                              onClick={() =>
                                void navigate({
                                  to: "/crm/$entityType/$entityId" as any,
                                  params: {
                                    entityType: rowEntityType,
                                    entityId: rowEntityId,
                                  } as any,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-bold text-foreground hover:border-primary/45 hover:text-primary cursor-pointer"
                            >
                              <span>Open 360°</span>
                              <ExternalLink className="size-3" />
                            </button>
                          ) : rowOrderRef ? (
                            <button
                              type="button"
                              onClick={() =>
                                void navigate({
                                  to: `${adminRoutes.orders}?inspect=${encodeURIComponent(
                                    rowOrderRef
                                  )}` as any,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-bold text-foreground hover:border-primary/45 hover:text-primary cursor-pointer"
                            >
                              <span>Inspect Order</span>
                              <ExternalLink className="size-3" />
                            </button>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">—</span>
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


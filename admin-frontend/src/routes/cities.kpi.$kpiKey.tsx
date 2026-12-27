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
import { CityFilterToolbar } from "../components/cities/CityFilterToolbar";
import {
  DEFAULT_CITIES_FILTERS,
  fetchCitiesCommand,
  fetchCitiesKpiDetail,
  type CitiesFilters,
} from "../api/cities";
import {
  CITIES_KPI_LIST,
  VALID_CITIES_KPI_KEYS,
  type CitiesKpiKey,
} from "../lib/cities-kpis";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminRoutes } from "../navigation/admin-routes";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/cities/kpi/$kpiKey")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "Cities Territory KPI Breakdown",
      "Deep-dive regional performance, pincode breakdown, partner & fleet rankings."
    ),
  component: CitiesKpiDetailPage,
});

function formatMoney(v: number): string {
  const num = Number(v || 0);
  const abs = Math.abs(num);
  return `${num < 0 ? "-" : ""}₹${abs.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function CitiesKpiDetailPage() {
  const { kpiKey } = Route.useParams();
  const navigate = useNavigate();
  const rawSearch = useRouterState({
    select: (s) => (s.location.search || {}) as Record<string, any>,
  });

  const safeKey: CitiesKpiKey = VALID_CITIES_KPI_KEYS.has(kpiKey)
    ? (kpiKey as CitiesKpiKey)
    : "city_gmv";
  const activeMeta =
    CITIES_KPI_LIST.find((k) => k.key === safeKey) || CITIES_KPI_LIST[0]!;
  const ActiveIcon = activeMeta.icon;

  const [filters, setFilters] = useState<CitiesFilters>(() => ({
    ...DEFAULT_CITIES_FILTERS,
    timeframe: (rawSearch["timeframe"] as CitiesFilters["timeframe"]) || "all",
    dateFrom: (rawSearch["dateFrom"] as string) || "",
    dateTo: (rawSearch["dateTo"] as string) || "",
    state: (rawSearch["state"] as string) || "all",
    tier: (rawSearch["tier"] as string) || "all",
    status: (rawSearch["status"] as string) || "all",
    q: (rawSearch["q"] as string) || "",
  }));

  const [chartShape, setChartShape] = useState<"ring" | "bar">("ring");
  const [tableSearch, setTableSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(tableSearch), 200);
    return () => clearTimeout(t);
  }, [tableSearch]);

  const directoryQuery = useQuery({
    queryKey: ["admin", "cities", "command", "all_directory"],
    queryFn: () => fetchCitiesCommand(DEFAULT_CITIES_FILTERS),
    staleTime: 60000,
  });

  const kpiQuery = useQuery({
    queryKey: ["admin", "cities", "kpi", safeKey, filters, debouncedSearch],
    queryFn: () => fetchCitiesKpiDetail(safeKey, filters, debouncedSearch || filters.q, 400),
    placeholderData: keepPreviousData,
    staleTime: 20000,
  });

  const stateNames = useMemo(
    () =>
      Array.from(
        new Set((directoryQuery.data?.states || []).map((s) => s.state).filter(Boolean))
      ).sort(),
    [directoryQuery.data?.states]
  );

  const syncRouteFilters = (next: CitiesFilters) => {
    setFilters(next);
    void navigate({
      to: "/cities/kpi/$kpiKey" as any,
      params: { kpiKey: safeKey } as any,
      search: {
        timeframe: next.timeframe,
        dateFrom: next.dateFrom || undefined,
        dateTo: next.dateTo || undefined,
        state: next.state !== "all" ? next.state : undefined,
        tier: next.tier !== "all" ? next.tier : undefined,
        status: next.status !== "all" ? next.status : undefined,
        q: next.q.trim() || undefined,
      } as any,
      replace: true,
    });
  };

  const switchKpi = (target: CitiesKpiKey) => {
    void navigate({
      to: "/cities/kpi/$kpiKey" as any,
      params: { kpiKey: target } as any,
      search: {
        timeframe: filters.timeframe,
        dateFrom: filters.dateFrom || undefined,
        dateTo: filters.dateTo || undefined,
        state: filters.state !== "all" ? filters.state : undefined,
        tier: filters.tier !== "all" ? filters.tier : undefined,
        status: filters.status !== "all" ? filters.status : undefined,
        q: filters.q.trim() || undefined,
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
        secondary: 0,
      }));
  }, [data?.dayBreakdown, isCount]);

  const distributionPoints = useMemo(
    () =>
      (data?.cityBreakdown || []).map((c) => ({
        label: c.city,
        value: Number(c.amount || 0),
      })),
    [data?.cityBreakdown]
  );

  const handleRowOpen = (row: Record<string, any>) => {
    const entityType = row["entityType"];
    const entityId = row["entityId"];
    if (entityType && entityId) {
      void navigate({
        to: "/crm/$entityType/$entityId" as any,
        params: { entityType: String(entityType), entityId: String(entityId) } as any,
      });
      return;
    }
    const cityId = row["cityId"];
    if (cityId) {
      void navigate({
        to: "/cities/$cityId" as any,
        params: { cityId: String(cityId) } as any,
      });
    }
  };

  return (
    <AdminShell
      title={`${activeMeta.label} — Territory Breakdown`}
      subtitle="Scoped State, City & Pincode telemetry drilldown"
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
            <button
              type="button"
              onClick={() => void navigate({ to: adminRoutes.cities })}
              className="inline-flex items-center gap-1 rounded-xl border border-border bg-card px-2.5 py-1.5 text-foreground hover:bg-accent cursor-pointer"
            >
              <ArrowLeft className="size-3.5" />
              <span>Cities Command</span>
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
                exportCsvData(`cities_kpi_${safeKey}`, data.rows);
              }}
              className="inline-flex items-center gap-1.5 h-8 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground hover:opacity-95 cursor-pointer"
            >
              <Download className="size-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* 6-KPI Switcher Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {CITIES_KPI_LIST.map((item) => {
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

        <CityFilterToolbar
          filters={filters}
          states={stateNames}
          onChange={syncRouteFilters}
          onReset={() => syncRouteFilters(DEFAULT_CITIES_FILTERS)}
          showPincodeLocator={false}
        />

        {kpiQuery.isError ? (
          <div className="flex items-center gap-2 rounded-2xl border border-destructive/35 bg-destructive/10 px-4 py-3 text-xs font-bold text-destructive">
            <AlertCircle className="size-4 shrink-0" />
            <span>Failed to load Cities KPI breakdown. Click Refresh to retry.</span>
          </div>
        ) : null}

        {/* Hero KPI Summary Card */}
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

          {data && data.components.length > 0 ? (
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
          ) : null}
        </div>

        {/* Trajectory + City Contribution Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <PanelCard
            className="lg:col-span-7"
            title={`${activeMeta.shortLabel} Daily Velocity`}
            description="Day-wise territory progression in active scope"
          >
            {isCount ? (
              <OrdersBarChart data={trajectoryPoints} loading={kpiQuery.isLoading} />
            ) : (
              <RevenueAreaChart data={trajectoryPoints} loading={kpiQuery.isLoading} />
            )}
          </PanelCard>

          <PanelCard
            className="lg:col-span-5"
            title="City Contribution Share"
            description="Breakdown across operating city hubs"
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

        {/* Drilldown Ledger Table */}
        <PanelCard
          title="Matched Territory Records"
          description="Tap any row to open the City 360° Console or Store / Captain Dossier"
          actions={
            <div className="relative w-60">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
              <input
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                placeholder="Search rows..."
                className="h-8 w-full rounded-xl border border-input bg-background pl-8 pr-3 text-xs font-semibold text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
            </div>
          }
        >
          {!data?.rows || data.rows.length === 0 ? (
            <div className="py-10 text-center text-xs font-medium text-muted-foreground">
              No records match this KPI &amp; filter scope.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border bg-card text-[11px] font-black uppercase tracking-wider text-muted-foreground">
                    {(data.columns || []).map((col) => (
                      <th
                        key={col.key}
                        className={`py-2.5 px-3 ${col.key === "amount" ? "text-right" : ""}`}
                      >
                        {col.label}
                      </th>
                    ))}
                    <th className="py-2.5 px-3 text-right">Open</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70 text-xs">
                  {data.rows.map((row) => (
                    <tr
                      key={String(row["id"] || Math.random())}
                      onClick={() => handleRowOpen(row)}
                      className="hover:bg-accent/30 cursor-pointer"
                    >
                      {(data.columns || []).map((col) => {
                        const rawVal = row[col.key];
                        const isMoney = col.key === "amount";
                        return (
                          <td
                            key={col.key}
                            className={`py-2.5 px-3 ${
                              isMoney
                                ? "text-right font-black tabular-nums text-foreground"
                                : "font-semibold text-foreground"
                            }`}
                          >
                            {isMoney ? formatMoney(Number(rawVal || 0)) : String(rawVal ?? "—")}
                          </td>
                        );
                      })}
                      <td className="py-2.5 px-3 text-right">
                        <span className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-1 text-[10px] font-bold text-primary">
                          <span>360°</span>
                          <ExternalLink className="size-2.5" />
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </PanelCard>
      </div>
    </AdminShell>
  );
}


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
import { PartnerFilterToolbar } from "../components/partners/PartnerFilterToolbar";
import {
  DEFAULT_PARTNERS_FILTERS,
  fetchPartnersCommand,
  fetchPartnersKpiDetail,
  type PartnersFilters,
} from "../api/partners";
import {
  PARTNERS_KPI_LIST,
  VALID_PARTNERS_KPI_KEYS,
  type PartnersKpiKey,
} from "../lib/partners-kpis";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminRoutes } from "../navigation/admin-routes";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/partners/kpi/$kpiKey")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "Partners KPI Breakdown",
      "Deep-dive store GMV, today vs lifetime payouts, GST alerts & approval audit telemetry."
    ),
  component: PartnersKpiDetailPage,
});

function formatMoney(v: number): string {
  const num = Number(v || 0);
  const abs = Math.abs(num);
  return `${num < 0 ? "-" : ""}₹${abs.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function PartnersKpiDetailPage() {
  const { kpiKey } = Route.useParams();
  const navigate = useNavigate();
  const rawSearch = useRouterState({
    select: (s) => (s.location.search || {}) as Record<string, any>,
  });

  const safeKey: PartnersKpiKey = VALID_PARTNERS_KPI_KEYS.has(kpiKey)
    ? (kpiKey as PartnersKpiKey)
    : "total_partners";
  const activeMeta =
    PARTNERS_KPI_LIST.find((k) => k.key === safeKey) || PARTNERS_KPI_LIST[0]!;
  const ActiveIcon = activeMeta.icon;

  const [filters, setFilters] = useState<PartnersFilters>(() => ({
    ...DEFAULT_PARTNERS_FILTERS,
    timeframe: (rawSearch["timeframe"] as PartnersFilters["timeframe"]) || "all",
    dateFrom: (rawSearch["dateFrom"] as string) || "",
    dateTo: (rawSearch["dateTo"] as string) || "",
    city: (rawSearch["city"] as string) || "all",
    pincode: (rawSearch["pincode"] as string) || "all",
    track: (rawSearch["track"] as string) || "all",
    gstType: (rawSearch["gstType"] as string) || "all",
    fleet: (rawSearch["fleet"] as string) || "all",
    status: (rawSearch["status"] as string) || "all",
    kycStatus: (rawSearch["kycStatus"] as string) || "all",
    q: (rawSearch["q"] as string) || "",
  }));

  const [chartShape, setChartShape] = useState<"ring" | "bar">("ring");
  const [tableSearch, setTableSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(tableSearch), 200);
    return () => clearTimeout(t);
  }, [tableSearch]);

  const facetsQuery = useQuery({
    queryKey: ["admin", "partners", "command", "facets_dir"],
    queryFn: () => fetchPartnersCommand(DEFAULT_PARTNERS_FILTERS),
    staleTime: 60000,
  });

  const kpiQuery = useQuery({
    queryKey: ["admin", "partners", "kpi", safeKey, filters, debouncedSearch],
    queryFn: () => fetchPartnersKpiDetail(safeKey, filters, debouncedSearch || filters.q, 400),
    placeholderData: keepPreviousData,
    staleTime: 20000,
  });

  const syncRouteFilters = (next: PartnersFilters) => {
    setFilters(next);
    void navigate({
      to: "/partners/kpi/$kpiKey" as any,
      params: { kpiKey: safeKey } as any,
      search: {
        timeframe: next.timeframe,
        dateFrom: next.dateFrom || undefined,
        dateTo: next.dateTo || undefined,
        city: next.city !== "all" ? next.city : undefined,
        pincode: next.pincode !== "all" ? next.pincode : undefined,
        track: next.track !== "all" ? next.track : undefined,
        gstType: next.gstType !== "all" ? next.gstType : undefined,
        fleet: next.fleet !== "all" ? next.fleet : undefined,
        status: next.status !== "all" ? next.status : undefined,
        kycStatus: next.kycStatus !== "all" ? next.kycStatus : undefined,
        q: next.q.trim() || undefined,
      } as any,
      replace: true,
    });
  };

  const switchKpi = (target: PartnersKpiKey) => {
    void navigate({
      to: "/partners/kpi/$kpiKey" as any,
      params: { kpiKey: target } as any,
      search: {
        timeframe: filters.timeframe,
        dateFrom: filters.dateFrom || undefined,
        dateTo: filters.dateTo || undefined,
        city: filters.city !== "all" ? filters.city : undefined,
        track: filters.track !== "all" ? filters.track : undefined,
        gstType: filters.gstType !== "all" ? filters.gstType : undefined,
        fleet: filters.fleet !== "all" ? filters.fleet : undefined,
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
        value: isCount ? Number(c.count || 0) : Number(c.amount || 0),
      })),
    [data?.cityBreakdown, isCount]
  );

  return (
    <AdminShell
      title={`${activeMeta.label} — Partners Analytics`}
      subtitle="Scoped Store, Track, GST & Fleet breakdown with Store 360° drilldown"
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
            <button
              type="button"
              onClick={() => void navigate({ to: adminRoutes.partners })}
              className="inline-flex items-center gap-1 rounded-xl border border-border bg-card px-2.5 py-1.5 text-foreground hover:bg-accent cursor-pointer"
            >
              <ArrowLeft className="size-3.5" />
              <span>Partners Command</span>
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
                exportCsvData(`partners_kpi_${safeKey}`, data.rows);
              }}
              className="inline-flex items-center gap-1.5 h-8 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground hover:opacity-95 cursor-pointer"
            >
              <Download className="size-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* 6-KPI Switcher */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {PARTNERS_KPI_LIST.map((item) => {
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

        <PartnerFilterToolbar
          filters={filters}
          cities={facetsQuery.data?.facets.cities || []}
          pincodes={facetsQuery.data?.facets.pincodes || []}
          onChange={syncRouteFilters}
          onReset={() => syncRouteFilters(DEFAULT_PARTNERS_FILTERS)}
        />

        {kpiQuery.isError ? (
          <div className="flex items-center gap-2 rounded-2xl border border-destructive/35 bg-destructive/10 px-4 py-3 text-xs font-bold text-destructive">
            <AlertCircle className="size-4 shrink-0" />
            <span>Failed to load Partners KPI breakdown. Click Refresh to retry.</span>
          </div>
        ) : null}

        {/* Hero KPI Card */}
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

        {/* Trajectory + City Distribution Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <PanelCard
            className="lg:col-span-7"
            title={`${activeMeta.shortLabel} Daily Velocity`}
            description="Timeline progression across scoped Partner stores"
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
            description="City-level contribution in active scope"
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

        {/* Matched Partner Ledger Table */}
        <PanelCard
          title="Matched Stores & Audit Records"
          description="Tap any row to open its full Store 360° Profile"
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
              No records match active filters.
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
                      onClick={() => {
                        const pid = row["partnerId"] || row["id"];
                        if (pid) {
                          void navigate({
                            to: "/partners/$partnerId" as any,
                            params: { partnerId: String(pid) } as any,
                          });
                        }
                      }}
                      className="hover:bg-accent/30 cursor-pointer"
                    >
                      {(data.columns || []).map((col) => {
                        const val = row[col.key];
                        const isAmt =
                          col.key === "amount" ||
                          ["settledPayout", "pendingSettlement", "walletBalance", "todayGmv", "fyGmv"].includes(
                            col.key
                          );
                        const isRate = col.key === "commissionRatePct";
                        return (
                          <td
                            key={col.key}
                            className={`py-2.5 px-3 ${
                              col.key === "amount"
                                ? "text-right font-black tabular-nums"
                                : "font-semibold"
                            }`}
                          >
                            {isAmt && typeof val === "number"
                              ? formatMoney(val)
                              : isRate
                              ? `${val}%`
                              : String(val ?? "—")}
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


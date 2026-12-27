import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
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
  EyrisRevenueOrdersChart,
} from "../components/AdminCharts";
import { PanelCard } from "../components/layout/PagePrimitives";
import { StatusPill } from "../components/AdminUI";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import { RiderFilterToolbar } from "../components/riders/RiderFilterToolbar";
import { RiderRequestsHistoryBox } from "../components/riders/RiderRequestsHistoryBox";
import {
  DEFAULT_RIDERS_FILTERS,
  fetchRidersKpiDetail,
  type RidersFilters,
} from "../api/riders";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import {
  formatRiderFleetType,
  formatRiderInr,
  RIDERS_KPI_LIST,
  VALID_RIDERS_KPI_KEYS,
  type RidersKpiKey,
} from "../lib/riders-kpis";
import { adminRoutes } from "../navigation/admin-routes";

export const Route = createFileRoute("/riders/kpi/$kpiKey")({
  beforeLoad: requireAdminSession,
  head: () =>
    adminHead(
      "Riders KPI Deep Analytics",
      "Full Riders & Own-Fleet KPI breakdown, cohort comparison, city distribution & Rider 360° drilldown."
    ),
  component: RidersKpiBreakdownPage,
});

function RidersKpiBreakdownPage() {
  const { kpiKey } = Route.useParams();
  const navigate = useNavigate();
  const rawSearch = useRouterState({
    select: (s) => (s.location.search || {}) as Record<string, any>,
  });

  const safeKey: RidersKpiKey = VALID_RIDERS_KPI_KEYS.has(kpiKey)
    ? (kpiKey as RidersKpiKey)
    : "total_riders";
  const activeMeta = RIDERS_KPI_LIST.find((m) => m.key === safeKey) ?? RIDERS_KPI_LIST[0]!;
  const ActiveIcon = activeMeta.icon;

  const filters: RidersFilters = useMemo(
    () => ({
      ...DEFAULT_RIDERS_FILTERS,
      timeframe: (rawSearch["timeframe"] as RidersFilters["timeframe"]) || "all",
      dateFrom: (rawSearch["dateFrom"] as string) || "",
      dateTo: (rawSearch["dateTo"] as string) || "",
      city: (rawSearch["city"] as string) || "all",
      pincode: (rawSearch["pincode"] as string) || "all",
      fleet: (rawSearch["fleet"] as string) || "all",
      employerPartnerId: (rawSearch["employerPartnerId"] as string) || "all",
      vehicle: (rawSearch["vehicle"] as string) || "all",
      liveState: (rawSearch["liveState"] as string) || "all",
      status: (rawSearch["status"] as string) || "all",
      kycStatus: (rawSearch["kycStatus"] as string) || "all",
      q: (rawSearch["q"] as string) || "",
    }),
    [rawSearch]
  );

  const [tableSearch, setTableSearch] = useState(filters.q);
  const [debouncedTableSearch, setDebouncedTableSearch] = useState(filters.q);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedTableSearch(tableSearch), 200);
    return () => clearTimeout(t);
  }, [tableSearch]);

  const [distMode, setDistMode] = useState<"ring" | "bar">("ring");

  const syncRouteFilters = (next: RidersFilters) => {
    void navigate({
      to: "/riders/kpi/$kpiKey" as any,
      params: { kpiKey: safeKey } as any,
      search: {
        timeframe: next.timeframe,
        dateFrom: next.dateFrom || undefined,
        dateTo: next.dateTo || undefined,
        city: next.city !== "all" ? next.city : undefined,
        pincode: next.pincode !== "all" ? next.pincode : undefined,
        fleet: next.fleet !== "all" ? next.fleet : undefined,
        employerPartnerId:
          next.employerPartnerId !== "all" ? next.employerPartnerId : undefined,
        vehicle: next.vehicle !== "all" ? next.vehicle : undefined,
        liveState: next.liveState !== "all" ? next.liveState : undefined,
        status: next.status !== "all" ? next.status : undefined,
        kycStatus: next.kycStatus !== "all" ? next.kycStatus : undefined,
        q: next.q.trim() || undefined,
      } as any,
    });
  };

  const switchKpi = (nextKey: RidersKpiKey) => {
    void navigate({
      to: "/riders/kpi/$kpiKey" as any,
      params: { kpiKey: nextKey } as any,
      search: rawSearch as any,
    });
  };

  const kpiQuery = useQuery({
    queryKey: ["admin", "riders", "kpi", safeKey, filters, debouncedTableSearch],
    queryFn: () => fetchRidersKpiDetail(safeKey, filters, debouncedTableSearch, 300),
    placeholderData: keepPreviousData,
    staleTime: 20000,
  });

  const data = kpiQuery.data;
  const isCount = Boolean(data?.isCountHeadline ?? activeMeta.isCount);
  const rows: Array<any> = data?.rows || [];
  const facets = data?.facets || { cities: [], pincodes: [], employerPartners: [] };

  const dailySeries = useMemo(
    () =>
      (data?.dayBreakdown || []).map((d) => ({
        date: d.date,
        orders: Number(d.count || 0),
        revenue: Number(d.amount || 0),
        partnerPayout: 0,
        riderPayout: Number(d.amount || 0),
        profit: 0,
      })),
    [data?.dayBreakdown]
  );

  const cityChartData = useMemo(
    () =>
      (data?.cityBreakdown || []).map((c) => ({
        label: c.group,
        value: isCount ? Number(c.count || 0) : Number(c.amount || 0),
      })),
    [data?.cityBreakdown, isCount]
  );

  const openRider360 = (riderId: string) => {
    void navigate({
      to: "/riders/$riderId" as any,
      params: { riderId } as any,
    });
  };

  return (
    <AdminShell
      title={`${activeMeta.label} — Riders Analytics`}
      subtitle="Scoped QuickPress Captains vs Partner Own-Fleet breakdown, daily trajectory & Rider 360° drilldown"
    >
      <div className="space-y-5">
        {/* Top Breadcrumb + Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-medium text-[#717680]">
            <button
              type="button"
              onClick={() => void navigate({ to: adminRoutes.riders })}
              className="inline-flex items-center gap-1 rounded-lg border border-[#d5d7da] bg-white px-2.5 py-1.5 text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <ArrowLeft className="size-3.5" />
              <span>Riders Command</span>
            </button>
            <span>/</span>
            <span className="text-[#171717] font-semibold">{activeMeta.label}</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void kpiQuery.refetch()}
              disabled={kpiQuery.isFetching}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <RefreshCw className={`size-3.5 ${kpiQuery.isFetching ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (rows.length === 0) return;
                exportCsvData(`riders_kpi_${safeKey}`, rows);
              }}
              disabled={rows.length === 0}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5bd8] disabled:opacity-50 cursor-pointer"
            >
              <Download className="size-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* 6-KPI Switcher Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {RIDERS_KPI_LIST.map((item) => {
            const Icon = item.icon;
            const active = item.key === safeKey;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => switchKpi(item.key)}
                className={`shrink-0 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-[#171717] text-white"
                    : "bg-white border border-[#e5e5e5] text-[#171717] hover:bg-[#fafafa]"
                }`}
              >
                <Icon className="size-3.5" />
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Scoped Filter Toolbar */}
        <RiderFilterToolbar
          filters={filters}
          cities={facets.cities}
          pincodes={facets.pincodes}
          employerPartners={facets.employerPartners}
          onChange={syncRouteFilters}
          onReset={() => syncRouteFilters(DEFAULT_RIDERS_FILTERS)}
        />

        {kpiQuery.isError ? (
          <div className="flex items-center gap-2 rounded-lg border border-[#eb4137]/30 bg-[#eb4137]/5 px-4 py-3 text-xs font-medium text-[#eb4137]">
            <AlertCircle className="size-4 shrink-0" />
            <span>Failed to load Riders KPI breakdown. Click Refresh to retry.</span>
          </div>
        ) : null}

        {/* Hero KPI Card */}
        <div className="rounded-lg border border-[#e5e5e5] bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="flex size-10 items-center justify-center rounded-lg border border-[#e5e5e5] bg-[#fafafa] text-[#286cf0] shrink-0">
                <ActiveIcon className="size-5" />
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#717680]">
                  {data?.meta.title || activeMeta.label}
                </p>
                <p className="mt-1 text-3xl font-bold tracking-tight tabular-nums text-[#171717]">
                  <AnimatedCounter
                    value={Number(data?.headlineValue ?? 0)}
                    format={isCount ? "number" : "inr"}
                  />
                </p>
                <p className="mt-1 text-xs text-[#717680]">
                  {data?.headlineLabel || activeMeta.description}
                </p>
              </div>
            </div>
            {data?.meta.formula ? (
              <div className="rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2.5 py-1 text-[11px] font-medium text-[#717680]">
                {data.meta.formula}
              </div>
            ) : null}
          </div>

          {(data?.subStats || []).length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-[#e5e5e5]">
              {data!.subStats.map((st, idx) => (
                <div key={idx} className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] px-3 py-2.5">
                  <p className="text-[11px] font-medium text-[#717680]">{st.label}</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#171717]">
                    {typeof st.value === "number" ? st.value.toLocaleString("en-IN") : st.value}
                  </p>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        {/* Trajectory & City Distribution Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7">
            <PanelCard
              title="Daily Trajectory"
              description="Captain realized payouts (#286cf0) vs dispatched trips (#8C62FF)"
            >
              <EyrisRevenueOrdersChart data={dailySeries} loading={kpiQuery.isLoading} />
            </PanelCard>
          </div>
          <div className="lg:col-span-5">
            <PanelCard
              title="City Distribution"
              description="Share across operating territories"
              actions={
                <div className="flex items-center rounded-lg border border-[#e5e5e5] bg-[#f5f5f5] p-0.5">
                  <button
                    type="button"
                    onClick={() => setDistMode("ring")}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                      distMode === "ring" ? "bg-white text-[#171717]" : "text-[#717680]"
                    }`}
                  >
                    Ring
                  </button>
                  <button
                    type="button"
                    onClick={() => setDistMode("bar")}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                      distMode === "bar" ? "bg-white text-[#171717]" : "text-[#717680]"
                    }`}
                  >
                    Bar
                  </button>
                </div>
              }
            >
              <AdaptiveDistributionChart
                data={cityChartData}
                loading={kpiQuery.isLoading}
                mode={distMode}
                centerLabel={activeMeta.shortLabel}
                valueFormat={isCount ? "number" : "inr"}
                heightClass="h-80"
              />
            </PanelCard>
          </div>
        </div>

        {/* Cohort / Group Summary */}
        {(data?.summaryGroups || []).length > 0 ? (
          <PanelCard
            title="Cohort & Segment Comparison"
            description="Grouped metrics across active fleets, vehicles or SLA categories"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {data!.summaryGroups.map((g, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] px-4 py-3 flex items-center justify-between"
                >
                  <div>
                    <p className="text-xs font-semibold text-[#171717]">{g.group}</p>
                    <p className="text-[11px] text-[#717680] mt-0.5">
                      {Number(g.count || 0).toLocaleString("en-IN")} records
                    </p>
                  </div>
                  <p className="text-sm font-semibold tabular-nums text-[#286cf0]">
                    {g.amount > 0 ? formatRiderInr(g.amount) : "—"}
                  </p>
                </div>
              ))}
            </div>
          </PanelCard>
        ) : null}

        {/* Interactive Request Box for rider_requests_queue OR Full Ledger Table */}
        {safeKey === "rider_requests_queue" ? (
          <RiderRequestsHistoryBox onOpenRider={openRider360} />
        ) : (
          <PanelCard
            title={`Underlying Riders & Audit Rows (${rows.length})`}
            description="Click any rider row to open complete Rider 360° profile"
            actions={
              <div className="relative w-64">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
                <input
                  value={tableSearch}
                  onChange={(e) => setTableSearch(e.target.value)}
                  placeholder="Filter rows..."
                  className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white pl-8 pr-3 text-xs text-[#171717] placeholder:text-[#717680] focus:border-[#286cf0] focus:outline-none"
                />
              </div>
            }
          >
            <div className="overflow-x-auto rounded-xl border border-[#e5e5e5] bg-white">
              <table className="table-default">
                <thead>
                  <tr>
                    <th>Rider</th>
                    <th>Fleet / Employer Store</th>
                    <th>City &amp; Vehicle</th>
                    <th>Status / KYC</th>
                    <th className="text-right">Trips (Today / All)</th>
                    <th className="text-right">Today</th>
                    <th className="text-right">Lifetime Payout</th>
                    <th className="text-right">COD Float / Flags</th>
                    <th className="text-right">Inspect</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r: any, idx: number) => {
                    const isOwn = String(r.riderType || "").toLowerCase() === "partner_own_fleet";
                    return (
                      <tr
                        key={r.id || idx}
                        onClick={() => openRider360(r.rawId || r.id)}
                        className="cursor-pointer"
                      >
                        <td>
                          <p className="font-semibold text-[#171717]">{r.name}</p>
                          <p className="text-[11px] font-mono text-[#717680]">
                            {r.riderId} · {r.phone || "—"}
                          </p>
                        </td>
                        <td>
                          <span
                            className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                              isOwn
                                ? "border-[#8C62FF]/30 bg-[#8C62FF]/10 text-[#8C62FF]"
                                : "border-[#286cf0]/30 bg-[#286cf0]/10 text-[#286cf0]"
                            }`}
                          >
                            {formatRiderFleetType(r.riderType)}
                          </span>
                          {r.employerPartnerName ? (
                            <p className="text-[11px] text-[#717680] mt-0.5">
                              {r.employerPartnerName}
                            </p>
                          ) : null}
                        </td>
                        <td>
                          <p className="text-xs font-medium text-[#171717]">
                            {r.city} {r.pincode ? `· ${r.pincode}` : ""}
                          </p>
                          <p className="text-[11px] text-[#717680]">
                            {r.vehicle} {r.plate && r.plate !== "—" ? `· ${r.plate}` : ""}
                          </p>
                        </td>
                        <td>
                          <StatusPill status={r.status || "PENDING"} />
                          <p className="text-[11px] text-[#717680] mt-0.5">
                            Live: {r.liveState} · KYC: {r.kycStatus}
                          </p>
                        </td>
                        <td className="text-right tabular-nums">
                          <p className="font-semibold text-[#171717]">
                            {Number(r.todayTrips || 0)} / {Number(r.trips || 0)}
                          </p>
                          <p className="text-[11px] text-[#717680]">
                            {Number(r.distanceKm || 0).toFixed(1)} km
                          </p>
                        </td>
                        <td className="text-right tabular-nums font-medium text-[#171717]">
                          {isOwn ? "₹0" : formatRiderInr(Number(r.todayEarnings || 0))}
                        </td>
                        <td className="text-right tabular-nums">
                          <p className="font-semibold text-[#00a85b]">
                            {isOwn ? "₹0 (Salaried)" : formatRiderInr(Number(r.lifetimeEarnings || 0))}
                          </p>
                          {!isOwn ? (
                            <p className="text-[11px] text-[#717680]">
                              Pending {formatRiderInr(Number(r.pendingPayout || 0))}
                            </p>
                          ) : null}
                        </td>
                        <td className="text-right tabular-nums">
                          <p
                            className={`font-semibold ${
                              r.codOverLimit ? "text-[#eb4137]" : "text-[#171717]"
                            }`}
                          >
                            {formatRiderInr(Number(r.codCashInHand || 0))}
                          </p>
                          {(r.riskFlags || []).length > 0 ? (
                            <p className="text-[11px] text-[#eb4137] font-medium">
                              {(r.riskFlags as string[]).join(" · ")}
                            </p>
                          ) : (
                            <p className="text-[11px] text-[#717680]">
                              {Number(r.openTicketsCount || 0)} open tkt
                            </p>
                          )}
                        </td>
                        <td className="text-right" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => openRider360(r.rawId || r.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2.5 py-1 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                          >
                            <span>360°</span>
                            <ExternalLink className="size-3" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-xs text-[#717680]">
                        No records match this KPI filter scope.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </PanelCard>
        )}
      </div>
    </AdminShell>
  );
}


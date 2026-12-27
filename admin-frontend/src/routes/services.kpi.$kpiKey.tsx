import { createFileRoute, Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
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
import { PanelCard, TappableKpiTile } from "../components/layout/PagePrimitives";
import { ServicesFilterToolbar } from "../components/services/ServicesFilterToolbar";
import {
  DEFAULT_SERVICES_FILTERS,
  fetchServicesCommand,
  fetchServicesKpiDetail,
  type ServicesFilters,
} from "../api/services";
import {
  formatServiceInr,
  SERVICES_KPI_LIST,
  VALID_SERVICES_KPI_KEYS,
  type ServicesKpiKey,
} from "../lib/services-kpis";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/services/kpi/$kpiKey")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "Services KPI Breakdown",
      "Full recorded service sales, units sold, customer reach, area pincode, partner & rider analytics."
    ),
  component: ServicesKpiDetailPage,
});

function ServicesKpiDetailPage() {
  const { kpiKey } = Route.useParams();
  const navigate = useNavigate();
  const rawSearch = useRouterState({
    select: (s) => (s.location.search || {}) as Record<string, any>,
  });

  const safeKey: ServicesKpiKey = VALID_SERVICES_KPI_KEYS.has(kpiKey)
    ? (kpiKey as ServicesKpiKey)
    : "service_gmv";
  const activeMeta =
    SERVICES_KPI_LIST.find((k) => k.key === safeKey) || SERVICES_KPI_LIST[0]!;
  const ActiveIcon = activeMeta.icon;

  const [filters, setFilters] = useState<ServicesFilters>(() => ({
    ...DEFAULT_SERVICES_FILTERS,
    timeframe: (rawSearch["timeframe"] as ServicesFilters["timeframe"]) || "all",
    dateFrom: (rawSearch["dateFrom"] as string) || "",
    dateTo: (rawSearch["dateTo"] as string) || "",
    city: (rawSearch["city"] as string) || "all",
    pincode: (rawSearch["pincode"] as string) || "all",
    category: (rawSearch["category"] as string) || "all",
    partnerId: (rawSearch["partnerId"] as string) || "all",
    source: (rawSearch["source"] as string) || "all",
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

  const facetsQuery = useQuery({
    queryKey: ["admin", "services", "command", "facets_dir"],
    queryFn: () => fetchServicesCommand(DEFAULT_SERVICES_FILTERS),
    staleTime: 60000,
  });

  const kpiQuery = useQuery({
    queryKey: ["admin", "services", "kpi", safeKey, filters, debouncedSearch],
    queryFn: () => fetchServicesKpiDetail(safeKey, filters, debouncedSearch || filters.q, 400),
    placeholderData: keepPreviousData,
    staleTime: 20000,
  });

  const syncRouteFilters = (next: ServicesFilters) => {
    setFilters(next);
    void navigate({
      to: "/services/kpi/$kpiKey" as any,
      params: { kpiKey: safeKey } as any,
      search: {
        timeframe: next.timeframe,
        dateFrom: next.dateFrom || undefined,
        dateTo: next.dateTo || undefined,
        city: next.city !== "all" ? next.city : undefined,
        pincode: next.pincode !== "all" ? next.pincode : undefined,
        category: next.category !== "all" ? next.category : undefined,
        partnerId: next.partnerId !== "all" ? next.partnerId : undefined,
        source: next.source !== "all" ? next.source : undefined,
        status: next.status !== "all" ? next.status : undefined,
        q: next.q.trim() || undefined,
      } as any,
      replace: true,
    });
  };

  const switchKpi = (target: ServicesKpiKey) => {
    void navigate({
      to: "/services/kpi/$kpiKey" as any,
      params: { kpiKey: target } as any,
      search: {
        timeframe: filters.timeframe,
        dateFrom: filters.dateFrom || undefined,
        dateTo: filters.dateTo || undefined,
        city: filters.city !== "all" ? filters.city : undefined,
        pincode: filters.pincode !== "all" ? filters.pincode : undefined,
        category: filters.category !== "all" ? filters.category : undefined,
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
      (data?.summaryGroups || []).map((g) => ({
        label: g.group,
        value: isCount ? Number(g.count || 0) : Math.max(0, Number(g.amount || 0)),
      })),
    [data?.summaryGroups, isCount]
  );

  const rows = useMemo(() => {
    const list = data?.rows || [];
    if (!debouncedSearch.trim()) return list;
    const q = debouncedSearch.trim().toLowerCase();
    return list.filter((row) =>
      Object.values(row).some((val) => String(val ?? "").toLowerCase().includes(q))
    );
  }, [data?.rows, debouncedSearch]);

  const facets = data?.facets || facetsQuery.data?.facets || {
    cities: [],
    pincodes: [],
    categories: [],
    partners: [],
  };

  return (
    <AdminShell
      title={activeMeta.label}
      subtitle={data?.meta.formula || activeMeta.description}
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void navigate({ to: "/services" })}
            className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
          >
            <ArrowLeft className="size-3.5" />
            All Services
          </button>
          <button
            type="button"
            onClick={() => kpiQuery.refetch()}
            disabled={kpiQuery.isRefetching}
            className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
          >
            <RefreshCw className={`size-3.5 ${kpiQuery.isRefetching ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => exportCsvData(`services_kpi_${safeKey}`, rows)}
            disabled={rows.length === 0}
            className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-50 cursor-pointer"
          >
            <Download className="size-3.5" />
            Export CSV
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Breadcrumb */}
        <nav className="flex items-center gap-1.5 text-xs font-medium text-[#717680]">
          <Link to="/services" className="hover:text-[#171717]">
            Services Command Center
          </Link>
          <span>/</span>
          <span className="text-[#171717] font-semibold">{activeMeta.shortLabel}</span>
        </nav>

        {/* KPI Switcher Strip */}
        <div className="flex flex-wrap items-center gap-1.5">
          {SERVICES_KPI_LIST.map((k) => {
            const Icon = k.icon;
            const active = k.key === safeKey;
            return (
              <button
                key={k.key}
                type="button"
                onClick={() => switchKpi(k.key)}
                className={`inline-flex items-center gap-1.5 h-8 rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? "border-[#286cf0] bg-[#286cf0] text-white"
                    : "border-[#e5e5e5] bg-white text-[#717680] hover:text-[#171717] hover:border-[#d5d7da]"
                }`}
              >
                <Icon className="size-3.5" />
                {k.shortLabel}
              </button>
            );
          })}
        </div>

        {/* Scoped Filter Toolbar */}
        <ServicesFilterToolbar
          filters={filters}
          cities={facets.cities}
          pincodes={facets.pincodes}
          categories={facets.categories}
          partners={facets.partners}
          onChange={syncRouteFilters}
          onReset={() => syncRouteFilters(DEFAULT_SERVICES_FILTERS)}
        />

        {/* Hero KPI Tile + SubStats */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-4">
            <TappableKpiTile
              label={activeMeta.label}
              value={
                isCount ? (
                  <AnimatedCounter value={Number(data?.headlineValue || 0)} />
                ) : (
                  <AnimatedCounter value={Number(data?.headlineValue || 0)} format="inr" />
                )
              }
              subtext={data?.headlineLabel || activeMeta.description}
              icon={<ActiveIcon className="size-5" />}
              active
            />
          </div>
          <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-3">
            {(data?.subStats || []).map((st) => (
              <div
                key={st.label}
                className="rounded-lg border border-[#e5e5e5] bg-white p-4 flex flex-col justify-between"
              >
                <p className="text-xs font-medium text-[#717680]">{st.label}</p>
                <p className="text-[18px] font-semibold text-[#171717] mt-2 tabular-nums truncate">
                  {String(st.value)}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Trajectory + Distribution Split */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7">
            <PanelCard
              title="Day-Wise Trend"
              description={isCount ? "Daily volume trajectory" : "Daily INR revenue trajectory"}
            >
              {isCount ? (
                <OrdersBarChart data={trajectoryPoints} loading={kpiQuery.isLoading} />
              ) : (
                <RevenueAreaChart data={trajectoryPoints} loading={kpiQuery.isLoading} />
              )}
            </PanelCard>
          </div>
          <div className="lg:col-span-5">
            <PanelCard
              title="Segment Share"
              description="Contribution split across leading groups"
              actions={
                <div className="flex items-center rounded-lg border border-[#e5e5e5] bg-[#f5f5f5] p-0.5 text-[11px] font-medium">
                  <button
                    type="button"
                    onClick={() => setChartShape("ring")}
                    className={`rounded-md px-2 py-0.5 cursor-pointer ${
                      chartShape === "ring" ? "bg-white text-[#171717] shadow-2xs" : "text-[#717680]"
                    }`}
                  >
                    Ring
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartShape("bar")}
                    className={`rounded-md px-2 py-0.5 cursor-pointer ${
                      chartShape === "bar" ? "bg-white text-[#171717] shadow-2xs" : "text-[#717680]"
                    }`}
                  >
                    Bar
                  </button>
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
        </div>

        {/* Searchable Full Records Audit Table */}
        <PanelCard
          title={`Detailed Breakdown Records (${rows.length})`}
          description="Tap any service, partner or customer row to open its full 360° page"
          actions={
            <div className="relative w-64">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
              <input
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                placeholder="Filter rows..."
                className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white pl-8 pr-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
              />
            </div>
          }
        >
          <div className="overflow-x-auto rounded-lg border border-[#e5e5e5]">
            {safeKey === "top_area_pin" ? (
              <table className="table-default">
                <thead>
                  <tr>
                    <th>Pincode &amp; Area</th>
                    <th>City</th>
                    <th>Top Service</th>
                    <th>Unique Buyers</th>
                    <th>Units Sold</th>
                    <th>Orders</th>
                    <th>Realized GMV</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={`${r.pincode}-${r.city}-${i}`}>
                      <td>
                        <p className="font-semibold text-[#171717]">{r.pincode}</p>
                        <p className="text-[11px] text-[#717680]">{r.areaLabel}</p>
                      </td>
                      <td>{r.city}</td>
                      <td className="font-medium text-[#286cf0]">{r.topServiceName}</td>
                      <td className="tabular-nums">{r.uniqueCustomers}</td>
                      <td className="tabular-nums font-medium">{r.unitsSold}</td>
                      <td className="tabular-nums">{r.ordersCount}</td>
                      <td className="tabular-nums font-semibold text-[#171717]">{formatServiceInr(r.gmv)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : safeKey === "top_partner" ? (
              <table className="table-default">
                <thead>
                  <tr>
                    <th>Partner Store</th>
                    <th>City · PIN</th>
                    <th>Top Service</th>
                    <th>Services</th>
                    <th>Units</th>
                    <th>Orders</th>
                    <th>Partner Net</th>
                    <th>GMV</th>
                    <th className="text-right">360°</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.partnerId}>
                      <td>
                        <p className="font-semibold text-[#171717]">{r.businessName}</p>
                        <p className="text-[11px] font-mono text-[#717680]">{r.partnerId}</p>
                      </td>
                      <td>{r.city} · {r.pincode}</td>
                      <td className="font-medium text-[#286cf0]">{r.topServiceName}</td>
                      <td className="tabular-nums">{r.servicesCount}</td>
                      <td className="tabular-nums">{r.unitsSold}</td>
                      <td className="tabular-nums">{r.ordersCount}</td>
                      <td className="tabular-nums text-[#00a85b] font-medium">{formatServiceInr(r.partnerEarnings)}</td>
                      <td className="tabular-nums font-semibold text-[#171717]">{formatServiceInr(r.gmv)}</td>
                      <td className="text-right">
                        <button
                          type="button"
                          onClick={() =>
                            void navigate({
                              to: "/partners/$partnerId" as any,
                              params: { partnerId: r.partnerId } as any,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2.5 py-1 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                        >
                          Store <ExternalLink className="size-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : safeKey === "top_rider" ? (
              <table className="table-default">
                <thead>
                  <tr>
                    <th>Rider / Captain</th>
                    <th>Fleet Type</th>
                    <th>Top Service</th>
                    <th>Pickup Legs</th>
                    <th>Delivery Legs</th>
                    <th>Orders Handled</th>
                    <th>Units Carried</th>
                    <th>Earnings</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={`${r.riderId}-${i}`}>
                      <td>
                        <p className="font-semibold text-[#171717]">{r.name}</p>
                        <p className="text-[11px] text-[#717680]">{r.vehicle} · {r.plate}</p>
                      </td>
                      <td>{r.fleetType}</td>
                      <td className="font-medium text-[#286cf0]">{r.topServiceName}</td>
                      <td className="tabular-nums">{r.pickupLegs}</td>
                      <td className="tabular-nums">{r.deliveryLegs}</td>
                      <td className="tabular-nums font-semibold text-[#171717]">{r.ordersHandled}</td>
                      <td className="tabular-nums">{r.unitsCarried}</td>
                      <td className="tabular-nums font-semibold text-[#00a85b]">{formatServiceInr(r.earnings)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : safeKey === "unique_customers" ? (
              <table className="table-default">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>City · PIN</th>
                    <th>Top Service</th>
                    <th>Orders</th>
                    <th>Units Bought</th>
                    <th>Total Spend</th>
                    <th className="text-right">CRM</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.customerId}>
                      <td>
                        <p className="font-semibold text-[#171717]">{r.name}</p>
                        <p className="text-[11px] text-[#717680]">{r.phone || r.customerId}</p>
                      </td>
                      <td>{r.city} · {r.pincode}</td>
                      <td className="font-medium text-[#286cf0]">{r.topServiceName}</td>
                      <td className="tabular-nums font-semibold">
                        {r.ordersCount} {r.isRepeat ? <span className="text-[10px] text-[#00a85b]">(Repeat)</span> : null}
                      </td>
                      <td className="tabular-nums">{r.unitsBought}</td>
                      <td className="tabular-nums font-semibold text-[#171717]">{formatServiceInr(r.gmv)}</td>
                      <td className="text-right">
                        <button
                          type="button"
                          onClick={() =>
                            void navigate({
                              to: "/crm/$entityType/$entityId" as any,
                              params: { entityType: "customer", entityId: r.customerId } as any,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2.5 py-1 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                        >
                          Dossier <ExternalLink className="size-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="table-default">
                <thead>
                  <tr>
                    <th>Service</th>
                    <th>Category &amp; Source</th>
                    <th>Units Sold</th>
                    <th>Orders</th>
                    <th>Top PIN / Area</th>
                    <th>Top Partner</th>
                    <th>Top Rider</th>
                    <th>GMV</th>
                    <th className="text-right">360°</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <p className="font-semibold text-[#171717]">{r.service}</p>
                        <p className="text-[11px] font-mono text-[#717680]">{r.id}</p>
                      </td>
                      <td>
                        <p className="text-xs font-medium text-[#171717]">{r.category}</p>
                        <p className="text-[11px] text-[#717680]">{r.sourceType}</p>
                      </td>
                      <td className="tabular-nums font-semibold">{r.unitsSold ?? 0}</td>
                      <td className="tabular-nums">{r.ordersCount ?? 0}</td>
                      <td className="text-xs">{r.topAreaPin || "—"}</td>
                      <td className="text-xs">{r.topPartnerName || "—"}</td>
                      <td className="text-xs">{r.topRiderName || "—"}</td>
                      <td className="tabular-nums font-semibold text-[#171717]">{formatServiceInr(Number(r.gmv || 0))}</td>
                      <td className="text-right">
                        <button
                          type="button"
                          onClick={() =>
                            void navigate({
                              to: "/services/$serviceId",
                              params: { serviceId: r.id },
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2.5 py-1 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                        >
                          Open 360° <ExternalLink className="size-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {rows.length === 0 && !kpiQuery.isLoading ? (
              <div className="py-10 text-center text-xs text-[#717680]">
                No matching records in current filter window.
              </div>
            ) : null}
          </div>
        </PanelCard>
      </div>
    </AdminShell>
  );
}


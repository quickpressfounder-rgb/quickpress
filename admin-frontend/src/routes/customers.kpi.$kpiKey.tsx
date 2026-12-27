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
  RevenueAreaChart,
} from "../components/AdminCharts";
import { StatusPill } from "../components/AdminUI";
import { PanelCard } from "../components/layout/PagePrimitives";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import { CustomersFilterToolbar } from "../components/customers/CustomersFilterToolbar";
import {
  DEFAULT_CUSTOMERS_FILTERS,
  fetchCustomersKpiDetail,
  type AdminCustomer,
  type CustomersFilters,
} from "../api/customers";
import { exportCsvData } from "../lib/crm-pdf-export";
import {
  CUSTOMERS_KPI_LIST,
  formatCustDateTime,
  VALID_CUSTOMERS_KPI_KEYS,
  type CustomersKpiKey,
} from "../lib/customers-kpis";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import { adminRoutes } from "../navigation/admin-routes";

export const Route = createFileRoute("/customers/kpi/$kpiKey")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: () =>
    adminHead(
      "Customer KPI Analytics",
      "Deep customer cohort analytics, VIP retention, Repeat buyers, Lifetime GMV & Risk cohorts."
    ),
  component: CustomersKpiDetailPage,
});

function CustomersKpiDetailPage() {
  const { kpiKey } = Route.useParams();
  const navigate = useNavigate();
  const rawSearch = useRouterState({
    select: (s) => (s.location.search || {}) as Record<string, any>,
  });

  const safeKey: CustomersKpiKey = VALID_CUSTOMERS_KPI_KEYS.has(kpiKey)
    ? (kpiKey as CustomersKpiKey)
    : "total_customers";
  const activeMeta =
    CUSTOMERS_KPI_LIST.find((m) => m.key === safeKey) ?? CUSTOMERS_KPI_LIST[0]!;
  const ActiveIcon = activeMeta.icon;

  const filters: CustomersFilters = useMemo(
    () => ({
      ...DEFAULT_CUSTOMERS_FILTERS,
      timeframe: (rawSearch["timeframe"] as CustomersFilters["timeframe"]) || "all",
      dateFrom: (rawSearch["dateFrom"] as string) || "",
      dateTo: (rawSearch["dateTo"] as string) || "",
      segment: (rawSearch["segment"] as string) || "all",
      status: (rawSearch["status"] as string) || "all",
      city: (rawSearch["city"] as string) || "all",
      sortBy: (rawSearch["sortBy"] as CustomersFilters["sortBy"]) || "spend",
      q: (rawSearch["q"] as string) || "",
    }),
    [rawSearch]
  );

  const [tableSearch, setTableSearch] = useState(filters.q);
  const [debouncedSearch, setDebouncedSearch] = useState(filters.q);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(tableSearch), 180);
    return () => clearTimeout(t);
  }, [tableSearch]);

  const [distMode, setDistMode] = useState<"ring" | "bar">("ring");

  const syncRouteFilters = (next: CustomersFilters) => {
    void navigate({
      to: "/customers/kpi/$kpiKey" as any,
      params: { kpiKey: safeKey } as any,
      search: {
        timeframe: next.timeframe,
        dateFrom: next.dateFrom || undefined,
        dateTo: next.dateTo || undefined,
        segment: next.segment !== "all" ? next.segment : undefined,
        status: next.status !== "all" ? next.status : undefined,
        city: next.city !== "all" ? next.city : undefined,
        sortBy: next.sortBy !== "newest" ? next.sortBy : undefined,
        q: next.q.trim() || undefined,
      } as any,
    });
  };

  const switchKpi = (nextKey: CustomersKpiKey) => {
    void navigate({
      to: "/customers/kpi/$kpiKey" as any,
      params: { kpiKey: nextKey } as any,
      search: rawSearch as any,
    });
  };

  const kpiQuery = useQuery({
    queryKey: ["admin", "customers", "kpi", safeKey, filters, debouncedSearch],
    queryFn: () => fetchCustomersKpiDetail(safeKey, filters, debouncedSearch, 300),
    placeholderData: keepPreviousData,
    staleTime: 15000,
  });

  const data = kpiQuery.data;
  const rows: AdminCustomer[] = data?.rows || [];
  const facets = data?.facets || { cities: [] };

  const trendChartData = useMemo(
    () =>
      (data?.dayBreakdown || []).map((d) => ({
        label: String(d.date || "").slice(5),
        value: Number(activeMeta.isCount ? d.count : d.amount || 0),
        secondary: Number(d.count || 0),
      })),
    [data?.dayBreakdown, activeMeta.isCount]
  );

  const cityChartData = useMemo(
    () =>
      (data?.cityBreakdown || []).map((c) => ({
        label: c.group,
        value: Number(activeMeta.isCount ? c.count : c.amount || 0),
      })),
    [data?.cityBreakdown, activeMeta.isCount]
  );

  return (
    <AdminShell title={`${activeMeta.label} — Customer Analytics`}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-medium text-[#717680]">
            <button
              type="button"
              onClick={() => void navigate({ to: adminRoutes.customers })}
              className="inline-flex items-center gap-1 rounded-lg border border-[#d5d7da] bg-white px-2.5 py-1.5 text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <ArrowLeft className="size-3.5" />
              <span>Customers</span>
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
              disabled={rows.length === 0}
              onClick={() => exportCsvData(`customers_kpi_${safeKey}`, rows)}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5bd8] disabled:opacity-50 cursor-pointer"
            >
              <Download className="size-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* 6-KPI Switcher Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {CUSTOMERS_KPI_LIST.map((item) => {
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

        <CustomersFilterToolbar
          filters={filters}
          cities={facets.cities}
          onChange={syncRouteFilters}
          onReset={() => syncRouteFilters(DEFAULT_CUSTOMERS_FILTERS)}
        />

        {kpiQuery.isError ? (
          <div className="flex items-center gap-2 rounded-lg border border-[#eb4137]/30 bg-[#eb4137]/5 px-4 py-3 text-xs font-medium text-[#eb4137]">
            <AlertCircle className="size-4 shrink-0" />
            <span>Failed to load Customer KPI analytics. Click Refresh to retry.</span>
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
                    format={activeMeta.isCount ? "number" : "inr"}
                  />
                </p>
                <p className="mt-1 text-xs text-[#717680]">{data?.headlineLabel || ""}</p>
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
                <div
                  key={idx}
                  className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] px-3 py-2.5"
                >
                  <p className="text-[11px] font-medium text-[#717680]">{st.label}</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#171717]">
                    {st.value}
                  </p>
                </div>
              ))}
            </div>
          ) : null}

          {(data?.summaryGroups || []).length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {data!.summaryGroups.map((g) => (
                <div
                  key={g.group}
                  className="rounded-lg border border-[#e5e5e5] bg-white px-3 py-2.5"
                >
                  <p className="text-[11px] font-medium text-[#717680]">{g.group}</p>
                  <div className="mt-1 flex items-baseline justify-between gap-2">
                    <span className="text-base font-bold tabular-nums text-[#171717]">
                      {g.count}
                    </span>
                    <span className="text-[11px] font-semibold tabular-nums text-[#286cf0]">
                      ₹{Math.round(g.amount || 0).toLocaleString("en-IN")}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        {/* Analytics Charts Row */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <PanelCard
            title="Daily Cohort Activity & Spend"
            className="xl:col-span-7"
          >
            <RevenueAreaChart
              data={trendChartData}
              loading={kpiQuery.isLoading && !data}
            />
          </PanelCard>

          <PanelCard
            title="City Breakdown"
            className="xl:col-span-5"
            actions={
              <div className="inline-flex rounded-lg border border-[#e5e5e5] bg-[#f5f5f5] p-0.5 text-[11px] font-medium">
                <button
                  type="button"
                  onClick={() => setDistMode("ring")}
                  className={`rounded-md px-2 py-0.5 cursor-pointer ${
                    distMode === "ring" ? "bg-white text-[#171717]" : "text-[#717680]"
                  }`}
                >
                  Ring
                </button>
                <button
                  type="button"
                  onClick={() => setDistMode("bar")}
                  className={`rounded-md px-2 py-0.5 cursor-pointer ${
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
              loading={kpiQuery.isLoading && !data}
              mode={distMode}
              centerLabel={activeMeta.isCount ? "Customers" : "GMV"}
              valueFormat={activeMeta.isCount ? "number" : "inr"}
            />
          </PanelCard>
        </div>

        {/* Matching Customers Table */}
        <PanelCard
          title={`Cohort Customer Records (${rows.length})`}
          actions={
            <div className="relative w-64">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
              <input
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                placeholder="Search customer or city..."
                className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white pl-8 pr-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
              />
            </div>
          }
        >
          <div className="overflow-x-auto">
            <table className="table-default">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Phone & Email</th>
                  <th>City</th>
                  <th>Orders</th>
                  <th>Spend & Savings</th>
                  <th>Last Activity</th>
                  <th>Status</th>
                  <th className="text-right">Customer 360°</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-center py-8 text-xs text-[#717680]">
                      No matching customers found for this KPI view.
                    </td>
                  </tr>
                ) : (
                  rows.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <div className="font-semibold text-[#171717]">{c.name}</div>
                        <div className="font-mono text-[11px] text-[#717680]">{c.id}</div>
                      </td>
                      <td>
                        <div className="text-xs text-[#171717]">{c.phone}</div>
                        <div className="text-[11px] text-[#717680]">{c.email}</div>
                      </td>
                      <td className="text-xs text-[#171717]">{c.city || "Unmapped"}</td>
                      <td>
                        <span className="font-semibold tabular-nums text-[#171717]">
                          {c.orders}
                        </span>{" "}
                        <span className="text-[11px] text-[#717680]">
                          ({c.completedOrders} done)
                        </span>
                      </td>
                      <td>
                        <div className="font-semibold tabular-nums text-[#171717]">
                          {c.spend}
                        </div>
                        <div className="text-[11px] text-[#248b53]">
                          Saved ₹{Number(c.discountClaimed || 0).toLocaleString("en-IN")}
                        </div>
                      </td>
                      <td className="text-xs text-[#717680]">
                        {formatCustDateTime(c.lastLoginTimestamp || c.joined)}
                      </td>
                      <td>
                        <StatusPill status={c.status} />
                      </td>
                      <td className="text-right">
                        <button
                          type="button"
                          onClick={() =>
                            void navigate({
                              to: "/customers/$customerId" as any,
                              params: { customerId: c.id } as any,
                            })
                          }
                          className="inline-flex items-center gap-1 h-7 rounded-md bg-[#286cf0] px-2.5 text-[11px] font-medium text-white hover:bg-[#1e5bd8] cursor-pointer"
                        >
                          <span>360°</span>
                          <ExternalLink className="size-3" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </PanelCard>
      </div>
    </AdminShell>
  );
}


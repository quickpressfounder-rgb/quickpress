import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Calendar,
  CreditCard,
  Download,
  ExternalLink,
  Layers,
  MapPin,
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
import { PanelCard, ScopedFilterBar } from "../components/layout/PagePrimitives";
import { StatusPill } from "../components/AdminUI";
import {
  fetchFinanceV2KpiDetail,
  fetchFinanceV2Overview,
  type FinanceKpiKey,
  type FinanceV2Filters,
} from "../api/finance-v2";
import { fetchDashboardSummary, fetchOrdersSeries } from "../api/dashboard";
import { fetchPartners } from "../api/partners";
import { fetchRiders } from "../api/riders";
import { formatInr } from "../components/finance-v2/kpiMeta";
import {
  DASHBOARD_KPI_LIST,
  VALID_DASHBOARD_KPI_KEYS,
  type DashboardKpiKey,
} from "../lib/dashboard-kpis";
import { adminRoutes } from "../navigation/admin-routes";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/dashboard/$kpiKey")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "KPI Full Breakdown Dashboard",
      "Deep-dive business analytics, charts, day/city breakdowns & audit trail."
    ),
  component: DashboardKpiDetailPage,
});

const MONEY_COLUMNS = new Set([
  "amount",
  "gst",
  "statutory",
  "commission",
  "inflow",
  "cost",
  "orderValue",
]);

function DashboardKpiDetailPage() {
  const { kpiKey } = Route.useParams();
  const navigate = useNavigate();
  const rawSearch = useRouterState({
    select: (s) => (s.location.search || {}) as Record<string, any>,
  });

  const safeKey: DashboardKpiKey = VALID_DASHBOARD_KPI_KEYS.has(kpiKey)
    ? (kpiKey as DashboardKpiKey)
    : "revenue";
  const activeMeta =
    DASHBOARD_KPI_LIST.find((k) => k.key === safeKey) || DASHBOARD_KPI_LIST[0]!;
  const ActiveIcon = activeMeta.icon;

  const [filters, setFilters] = useState<FinanceV2Filters>(() => ({
    timeframe: (rawSearch["timeframe"] as FinanceV2Filters["timeframe"]) || "all",
    dateFrom: (rawSearch["dateFrom"] as string) || "",
    dateTo: (rawSearch["dateTo"] as string) || "",
    city: (rawSearch["city"] as string) || "all",
    partnerTrack: "all",
    paymentMode: (rawSearch["paymentMode"] as FinanceV2Filters["paymentMode"]) || "all",
  }));

  const [datesPopoverOpen, setDatesPopoverOpen] = useState(false);
  const datesRef = useRef<HTMLDivElement | null>(null);
  const [chartShape, setChartShape] = useState<"bar" | "ring">("ring");
  const [payoutTab, setPayoutTab] = useState<"partner" | "rider">("partner");
  const [supplyTab, setSupplyTab] = useState<"captains" | "stores">("captains");
  const [searchText, setSearchText] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchText), 200);
    return () => clearTimeout(t);
  }, [searchText]);

  useEffect(() => {
    setSearchText("");
    setDebouncedSearch("");
  }, [safeKey]);

  useEffect(() => {
    if (!datesPopoverOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (datesRef.current && !datesRef.current.contains(e.target as Node)) {
        setDatesPopoverOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [datesPopoverOpen]);

  const hasCustomDates = Boolean(filters.dateFrom || filters.dateTo);

  const isFinancialSingleKey =
    safeKey !== "fleet_stores" && safeKey !== "payouts";

  const finOverviewQuery = useQuery({
    queryKey: ["finance-v2", "kpi-sub-overview", filters],
    queryFn: () => fetchFinanceV2Overview(filters),
    placeholderData: keepPreviousData,
  });

  const singleFinQuery = useQuery({
    queryKey: ["finance-v2", "dashboard-kpi", safeKey, filters, debouncedSearch],
    queryFn: () =>
      fetchFinanceV2KpiDetail(
        safeKey as FinanceKpiKey,
        filters,
        debouncedSearch,
        400
      ),
    enabled: isFinancialSingleKey,
    placeholderData: keepPreviousData,
  });

  const partnerPayoutQuery = useQuery({
    queryKey: ["finance-v2", "dashboard-kpi-partner-payout", filters, debouncedSearch],
    queryFn: () =>
      fetchFinanceV2KpiDetail("partner_payout", filters, debouncedSearch, 300),
    enabled: safeKey === "payouts",
    placeholderData: keepPreviousData,
  });

  const riderPayoutQuery = useQuery({
    queryKey: ["finance-v2", "dashboard-kpi-rider-payout", filters, debouncedSearch],
    queryFn: () =>
      fetchFinanceV2KpiDetail("rider_payout", filters, debouncedSearch, 300),
    enabled: safeKey === "payouts",
    placeholderData: keepPreviousData,
  });

  const dashSummaryQuery = useQuery({
    queryKey: [
      "admin",
      "dashboard",
      "kpi-supply",
      filters.timeframe,
      filters.dateFrom,
      filters.dateTo,
      filters.city,
    ],
    queryFn: () =>
      fetchDashboardSummary({
        date: hasCustomDates ? "all" : filters.timeframe,
        city: filters.city,
        ...(filters.dateFrom ? { dateFrom: filters.dateFrom } : {}),
        ...(filters.dateTo ? { dateTo: filters.dateTo } : {}),
      }),
    enabled: safeKey === "fleet_stores" || safeKey === "orders",
    placeholderData: keepPreviousData,
  });

  const ridersQuery = useQuery({
    queryKey: ["admin", "riders"],
    queryFn: fetchRiders,
    enabled: safeKey === "fleet_stores",
    staleTime: 30000,
  });

  const partnersQuery = useQuery({
    queryKey: ["admin", "partners", "kpi-supply", filters.city],
    queryFn: () => fetchPartners(1, 200, undefined, undefined, filters.city),
    enabled: safeKey === "fleet_stores",
    staleTime: 30000,
  });

  const ordersSeriesQuery = useQuery({
    queryKey: ["admin", "dashboard", "orders-series-kpi", filters.timeframe, filters.city],
    queryFn: () =>
      fetchOrdersSeries({
        period: filters.timeframe === "30d" ? "30d" : filters.timeframe === "all" ? "all" : "7d",
        city: filters.city,
      }),
    enabled: safeKey === "orders",
    staleTime: 45000,
  });

  const updateFilters = (next: FinanceV2Filters) => {
    setFilters(next);
    void navigate({
      to: "/dashboard/$kpiKey" as any,
      params: { kpiKey: safeKey } as any,
      search: {
        timeframe: next.timeframe,
        dateFrom: next.dateFrom || undefined,
        dateTo: next.dateTo || undefined,
        city: next.city !== "all" ? next.city : undefined,
        paymentMode: next.paymentMode !== "all" ? next.paymentMode : undefined,
      } as any,
      replace: true,
    });
  };

  const switchKpi = (targetKey: DashboardKpiKey) => {
    void navigate({
      to: "/dashboard/$kpiKey" as any,
      params: { kpiKey: targetKey } as any,
      search: {
        timeframe: filters.timeframe,
        dateFrom: filters.dateFrom || undefined,
        dateTo: filters.dateTo || undefined,
        city: filters.city !== "all" ? filters.city : undefined,
        paymentMode: filters.paymentMode !== "all" ? filters.paymentMode : undefined,
      } as any,
    });
  };

  const availableCities = finOverviewQuery.data?.availableCities || [
    "Kasganj",
    "Aligarh",
    "Mathura",
  ];

  // Active data resolution for unified UI sections
  const activeFinData =
    safeKey === "payouts"
      ? payoutTab === "partner"
        ? partnerPayoutQuery.data
        : riderPayoutQuery.data
      : singleFinQuery.data;

  const headlineNumeric = useMemo(() => {
    if (safeKey === "payouts") {
      return (
        Number(partnerPayoutQuery.data?.headlineValue || 0) +
        Number(riderPayoutQuery.data?.headlineValue || 0)
      );
    }
    if (safeKey === "fleet_stores") {
      return Number(dashSummaryQuery.data?.onlineRiders ?? 0);
    }
    return Number(singleFinQuery.data?.headlineValue ?? 0);
  }, [
    safeKey,
    partnerPayoutQuery.data?.headlineValue,
    riderPayoutQuery.data?.headlineValue,
    dashSummaryQuery.data?.onlineRiders,
    singleFinQuery.data?.headlineValue,
  ]);

  const dailyChartPoints = useMemo(() => {
    const raw = activeFinData?.dayBreakdown || [];
    return [...raw]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => ({
        label: d.date,
        value: Number(d.amount || 0),
        secondary: Number(d.count || 0),
      }));
  }, [activeFinData?.dayBreakdown]);

  const distributionItems = useMemo(() => {
    if (safeKey === "fleet_stores") {
      return (dashSummaryQuery.data?.cityBreakdown || []).map((c) => ({
        label: c.city,
        value: Number(c.activeRiders || 0) + Number(c.activePartners || 0),
      }));
    }
    if (activeFinData?.cityBreakdown && activeFinData.cityBreakdown.length > 0) {
      return activeFinData.cityBreakdown
        .filter((c) => Number(c.amount || 0) > 0)
        .map((c) => ({
          label: c.city,
          value: Number(c.amount || 0),
        }));
    }
    return (activeFinData?.summaryGroups || [])
      .filter((g) => Number(g.total || 0) > 0)
      .map((g) => ({
        label: g.name,
        value: Number(g.total || 0),
      }));
  }, [safeKey, dashSummaryQuery.data?.cityBreakdown, activeFinData]);

  const filteredRidersList = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return (ridersQuery.data || []).filter((r) => {
      if (
        filters.city !== "all" &&
        (r.city || "").toLowerCase() !== filters.city.toLowerCase()
      ) {
        return false;
      }
      if (!q) return true;
      return `${r.name} ${r.phone} ${r.city} ${r.vehicle}`.toLowerCase().includes(q);
    });
  }, [ridersQuery.data, filters.city, debouncedSearch]);

  const filteredPartnersList = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return (partnersQuery.data || []).filter((p) => {
      if (
        filters.city !== "all" &&
        (p.city || "").toLowerCase() !== filters.city.toLowerCase()
      ) {
        return false;
      }
      if (!q) return true;
      return `${p.businessName} ${p.ownerName} ${p.phone} ${p.city}`
        .toLowerCase()
        .includes(q);
    });
  }, [partnersQuery.data, filters.city, debouncedSearch]);

  const handleExportCsv = () => {
    if (safeKey === "fleet_stores") {
      const lines = ["Type,Name,City,Status,Metric,Live/KYC"];
      filteredRidersList.forEach((r) =>
        lines.push(
          `Captain,"${r.name}","${r.city}","${r.status}","${r.trips} trips","${r.live}"`
        )
      );
      filteredPartnersList.forEach((p) =>
        lines.push(
          `Store,"${p.businessName}","${p.city}","${p.status}","${p.totalOrders} orders","${p.kycStatus}"`
        )
      );
      const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `QuickPress_Fleet_And_Stores_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }

    if (!activeFinData || activeFinData.rows.length === 0) return;
    const headers = activeFinData.columns.map((c) => c.label);
    const lines = [headers.join(",")];
    for (const r of activeFinData.rows) {
      lines.push(
        activeFinData.columns
          .map((c) => `"${String(r[c.key] ?? "").replace(/"/g, '""')}"`)
          .join(",")
      );
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `QuickPress_KPI_${safeKey}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const isFiltered =
    filters.timeframe !== "all" ||
    hasCustomDates ||
    filters.city !== "all" ||
    filters.paymentMode !== "all";

  return (
    <AdminShell
      title={`${activeMeta.label} — Full Analytics`}
      description={activeMeta.description}
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void navigate({ to: adminRoutes.dashboard })}
            className="inline-flex items-center gap-1.5 h-8.5 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
          >
            <ArrowLeft className="size-3.5" />
            <span>Back to Dashboard</span>
          </button>

          <button
            type="button"
            onClick={() => {
              void singleFinQuery.refetch();
              void partnerPayoutQuery.refetch();
              void riderPayoutQuery.refetch();
              void dashSummaryQuery.refetch();
            }}
            className="inline-flex items-center gap-1.5 h-8.5 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
          >
            <RefreshCw
              className={`size-3.5 ${
                singleFinQuery.isFetching || partnerPayoutQuery.isFetching ? "animate-spin" : ""
              }`}
            />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 h-8.5 rounded-xl bg-primary px-3.5 text-xs font-bold text-primary-foreground hover:bg-primary/90 cursor-pointer"
          >
            <Download className="size-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Breadcrumb + 9-KPI Instant Switcher */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground">
            <button
              type="button"
              onClick={() => void navigate({ to: adminRoutes.dashboard })}
              className="hover:text-foreground cursor-pointer"
            >
              Executive Dashboard
            </button>
            <span>/</span>
            <span className="text-foreground">{activeMeta.label}</span>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {DASHBOARD_KPI_LIST.map((item) => {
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
        </div>

        {/* Single-Line Filter Toolbar */}
        <ScopedFilterBar
          singleLine
          showReset={isFiltered}
          onReset={() =>
            updateFilters({
              timeframe: "all",
              dateFrom: "",
              dateTo: "",
              city: "all",
              partnerTrack: "all",
              paymentMode: "all",
            })
          }
          resetLabel="Reset"
        >
          <div className="flex items-center gap-0.5 rounded-xl border border-input bg-background p-0.5 shrink-0">
            {(
              [
                { id: "today", label: "Today" },
                { id: "yesterday", label: "Yesterday" },
                { id: "7d", label: "7D" },
                { id: "30d", label: "30D" },
                { id: "this_month", label: "Month" },
                { id: "all", label: "All" },
              ] as const
            ).map((d) => {
              const active = !hasCustomDates && filters.timeframe === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() =>
                    updateFilters({
                      ...filters,
                      dateFrom: "",
                      dateTo: "",
                      timeframe: d.id,
                    })
                  }
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold whitespace-nowrap cursor-pointer ${
                    active
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground hover:bg-accent"
                  }`}
                >
                  {d.label}
                </button>
              );
            })}
          </div>

          <div ref={datesRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setDatesPopoverOpen((o) => !o)}
              className={`inline-flex items-center gap-1.5 h-8 rounded-xl border px-2.5 text-xs font-bold whitespace-nowrap cursor-pointer ${
                hasCustomDates
                  ? "border-primary bg-accent text-foreground"
                  : "border-input bg-background text-foreground hover:bg-accent"
              }`}
            >
              <Calendar className="size-3.5 text-muted-foreground" />
              <span>
                {hasCustomDates
                  ? `${filters.dateFrom ? filters.dateFrom.slice(5) : "Start"} → ${filters.dateTo ? filters.dateTo.slice(5) : "End"}`
                  : "Dates"}
              </span>
            </button>

            {datesPopoverOpen && (
              <div className="absolute left-0 top-10 z-40 w-72 rounded-2xl border border-border bg-popover p-3.5 shadow-lg space-y-3">
                <p className="text-xs font-black text-foreground">Custom Date Range (IST)</p>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <input
                    type="date"
                    value={filters.dateFrom || ""}
                    onChange={(e) =>
                      updateFilters({ ...filters, dateFrom: e.target.value })
                    }
                    className="h-8 rounded-lg border border-input bg-background px-2 text-xs font-semibold"
                  />
                  <input
                    type="date"
                    value={filters.dateTo || ""}
                    onChange={(e) =>
                      updateFilters({ ...filters, dateTo: e.target.value })
                    }
                    className="h-8 rounded-lg border border-input bg-background px-2 text-xs font-semibold"
                  />
                </div>
                <div className="flex justify-between text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      updateFilters({ ...filters, dateFrom: "", dateTo: "" });
                      setDatesPopoverOpen(false);
                    }}
                    className="font-bold text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setDatesPopoverOpen(false)}
                    className="rounded-lg bg-primary px-3 py-1 font-bold text-primary-foreground cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 ml-auto shrink-0">
            <div className="flex items-center gap-1 h-8 rounded-xl border border-input bg-background px-2">
              <MapPin className="size-3.5 text-muted-foreground" />
              <select
                value={filters.city}
                onChange={(e) => updateFilters({ ...filters, city: e.target.value })}
                className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
              >
                <option value="all">All Cities</option>
                {availableCities.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            {safeKey !== "fleet_stores" && (
              <div className="flex items-center gap-1 h-8 rounded-xl border border-input bg-background px-2">
                <CreditCard className="size-3.5 text-muted-foreground" />
                <select
                  value={filters.paymentMode}
                  onChange={(e) =>
                    updateFilters({
                      ...filters,
                      paymentMode: e.target.value as FinanceV2Filters["paymentMode"],
                    })
                  }
                  className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
                >
                  <option value="all">All Payments</option>
                  <option value="online">Online / UPI</option>
                  <option value="cod">COD Cash</option>
                  <option value="wallet">Wallet</option>
                </select>
              </div>
            )}
          </div>
        </ScopedFilterBar>

        {/* Hero KPI Card + Formula Components */}
        <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-2xs">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="flex size-11 items-center justify-center rounded-xl border border-border bg-background text-foreground shadow-2xs">
                <ActiveIcon className="size-5" />
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  {activeMeta.label}
                </p>
                <p className="mt-0.5 text-3xl sm:text-4xl font-black tracking-tight tabular-nums text-foreground">
                  <AnimatedCounter
                    value={headlineNumeric}
                    format={activeMeta.isCount ? "number" : "inr"}
                  />
                </p>
                <p className="mt-0.5 text-xs font-medium text-muted-foreground">
                  {safeKey === "payouts"
                    ? `Partner Payout ${formatInr(partnerPayoutQuery.data?.headlineValue)} · Captain Payout ${formatInr(riderPayoutQuery.data?.headlineValue)}`
                    : safeKey === "fleet_stores"
                    ? `Online Captains across ${dashSummaryQuery.data?.activePartners ?? 0} Active Stores (${dashSummaryQuery.data?.pendingPartners ?? 0} Pending KYC)`
                    : activeFinData?.subtext || activeMeta.description}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {safeKey === "payouts" ? (
                <div className="flex rounded-xl border border-input bg-background p-0.5 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setPayoutTab("partner")}
                    className={`rounded-lg px-3 py-1.5 cursor-pointer ${
                      payoutTab === "partner"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Partner Stores
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayoutTab("rider")}
                    className={`rounded-lg px-3 py-1.5 cursor-pointer ${
                      payoutTab === "rider"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Delivery Captains
                  </button>
                </div>
              ) : null}

              <button
                type="button"
                onClick={() =>
                  void navigate({
                    to:
                      safeKey === "fleet_stores"
                        ? adminRoutes.riders
                        : safeKey === "payouts"
                        ? ("/finance-engine?tab=settlements" as any)
                        : safeKey === "tax"
                        ? ("/finance-engine?tab=tax-center" as any)
                        : (`/finance-engine/${safeKey}` as any),
                  })
                }
                className="inline-flex items-center gap-1.5 h-9 rounded-xl border border-border bg-background px-3.5 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
              >
                <span>
                  {safeKey === "fleet_stores" ? "Manage Fleet & Stores" : "Open in Finance Engine"}
                </span>
                <ExternalLink className="size-3.5" />
              </button>
            </div>
          </div>

          {/* Component Strip */}
          {safeKey === "fleet_stores" ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-3 border-t border-border/70">
              {[
                { label: "Total Captains", val: dashSummaryQuery.data?.totalRiders ?? 0 },
                { label: "Online Now", val: dashSummaryQuery.data?.onlineRiders ?? 0 },
                { label: "Available Free", val: dashSummaryQuery.data?.availableRiders ?? 0 },
                { label: "Busy on Trip", val: dashSummaryQuery.data?.busyRiders ?? 0 },
                { label: "Active Stores", val: dashSummaryQuery.data?.activePartners ?? 0 },
                { label: "Pending Store KYC", val: dashSummaryQuery.data?.pendingPartners ?? 0 },
              ].map((c) => (
                <div
                  key={c.label}
                  className="rounded-xl border border-border bg-background p-3.5"
                >
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    {c.label}
                  </p>
                  <p className="mt-1 text-lg font-black tabular-nums text-foreground">
                    <AnimatedCounter value={c.val} />
                  </p>
                </div>
              ))}
            </div>
          ) : (
            activeFinData &&
            activeFinData.components.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-3 border-t border-border/70">
                {activeFinData.components.map((comp) => (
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
                          ? "text-emerald-700"
                          : comp.tone === "negative"
                          ? "text-destructive"
                          : "text-foreground"
                      }`}
                    >
                      {comp.isCount ? (
                        <AnimatedCounter value={comp.amount || 0} />
                      ) : (
                        <AnimatedCounter value={comp.amount || 0} format="inr" />
                      )}
                    </p>
                  </div>
                ))}
              </div>
            )
          )}
        </div>

        {/* Dual Graphs Section inside KPI Page */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <PanelCard
            className="lg:col-span-7"
            title={
              safeKey === "fleet_stores"
                ? "Supply Readiness Overview"
                : safeKey === "orders"
                ? "Order Volume & Cancellation Velocity"
                : `${activeMeta.shortLabel} Daily Trajectory`
            }
            description="Interactive timeline trend across current filter scope"
          >
            {safeKey === "orders" ? (
              <OrdersBarChart
                data={ordersSeriesQuery.data}
                loading={ordersSeriesQuery.isLoading}
              />
            ) : safeKey === "fleet_stores" ? (
              <AdaptiveDistributionChart
                data={(dashSummaryQuery.data?.cityBreakdown || []).map((c) => ({
                  label: c.city,
                  value: Number(c.activeRiders || 0),
                }))}
                loading={dashSummaryQuery.isLoading}
                mode="bar"
                centerLabel="Captains"
                valueFormat="number"
              />
            ) : (
              <RevenueAreaChart
                data={dailyChartPoints}
                loading={singleFinQuery.isLoading || partnerPayoutQuery.isLoading}
              />
            )}
          </PanelCard>

          <PanelCard
            className="lg:col-span-5"
            title="Distribution Breakdown"
            description={
              safeKey === "fleet_stores"
                ? "Active Captains + Partner Hubs per city"
                : "Share across operating cities & groups"
            }
            actions={
              <div className="flex rounded-lg border border-input bg-background p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setChartShape("ring")}
                  className={`rounded-md px-2 py-0.5 cursor-pointer ${
                    chartShape === "ring"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground"
                  }`}
                >
                  Ring
                </button>
                <button
                  type="button"
                  onClick={() => setChartShape("bar")}
                  className={`rounded-md px-2 py-0.5 cursor-pointer ${
                    chartShape === "bar"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground"
                  }`}
                >
                  Bar
                </button>
              </div>
            }
          >
            <AdaptiveDistributionChart
              data={distributionItems}
              loading={
                safeKey === "fleet_stores"
                  ? dashSummaryQuery.isLoading
                  : Boolean(singleFinQuery.isLoading || partnerPayoutQuery.isLoading)
              }
              mode={chartShape}
              centerLabel={safeKey === "fleet_stores" ? "Fleet & Stores" : activeMeta.shortLabel}
              valueFormat={safeKey === "fleet_stores" || activeMeta.isCount ? "number" : "inr"}
            />
          </PanelCard>
        </div>

        {/* Fleet & Stores Directory Table OR Financial Audit Table */}
        {safeKey === "fleet_stores" ? (
          <PanelCard
            title="Live Fleet & Partner Stores Directory"
            description="Inspect individual captain shifts or laundromat partner profiles"
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                  <input
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder="Filter name, phone, city..."
                    className="h-8 w-48 rounded-lg border border-input bg-background pl-8 pr-2.5 text-xs"
                  />
                </div>
                <div className="flex rounded-xl border border-input bg-background p-0.5 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setSupplyTab("captains")}
                    className={`rounded-lg px-2.5 py-1 cursor-pointer ${
                      supplyTab === "captains"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground"
                    }`}
                  >
                    Captains ({filteredRidersList.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSupplyTab("stores")}
                    className={`rounded-lg px-2.5 py-1 cursor-pointer ${
                      supplyTab === "stores"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground"
                    }`}
                  >
                    Stores ({filteredPartnersList.length})
                  </button>
                </div>
              </div>
            }
          >
            {supplyTab === "captains" ? (
              <div className="-mx-5 -my-5 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-card text-muted-foreground font-bold">
                    <tr>
                      <th className="py-2.5 px-4">Captain</th>
                      <th className="py-2.5 px-3">City / Vehicle</th>
                      <th className="py-2.5 px-3">Live Shift</th>
                      <th className="py-2.5 px-3">KYC / Status</th>
                      <th className="py-2.5 px-3 text-right">Trips</th>
                      <th className="py-2.5 px-4 text-right">Profile</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {filteredRidersList.slice(0, 60).map((r) => (
                      <tr key={r.id} className="hover:bg-card">
                        <td className="py-2.5 px-4">
                          <p className="font-bold text-foreground">{r.name}</p>
                          <p className="text-[11px] font-mono text-muted-foreground">{r.phone}</p>
                        </td>
                        <td className="py-2.5 px-3">
                          <p className="font-semibold text-foreground">{r.city || "—"}</p>
                          <p className="text-[11px] text-muted-foreground">{r.vehicle}</p>
                        </td>
                        <td className="py-2.5 px-3">
                          <StatusPill value={r.live} />
                        </td>
                        <td className="py-2.5 px-3">
                          <StatusPill value={r.status} />
                        </td>
                        <td className="py-2.5 px-3 text-right font-black tabular-nums">{r.trips}</td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              void navigate({
                                to: adminRoutes.riders,
                                search: { id: r.id } as any,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-bold hover:bg-accent cursor-pointer"
                          >
                            <span>Open</span>
                            <ExternalLink className="size-3" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="-mx-5 -my-5 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-card text-muted-foreground font-bold">
                    <tr>
                      <th className="py-2.5 px-4">Partner Store</th>
                      <th className="py-2.5 px-3">City / Fleet Mode</th>
                      <th className="py-2.5 px-3">Online</th>
                      <th className="py-2.5 px-3">KYC / Status</th>
                      <th className="py-2.5 px-3 text-right">Orders</th>
                      <th className="py-2.5 px-4 text-right">Profile</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {filteredPartnersList.slice(0, 60).map((p) => (
                      <tr key={p.id} className="hover:bg-card">
                        <td className="py-2.5 px-4">
                          <p className="font-bold text-foreground">{p.businessName}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {p.ownerName} · {p.phone}
                          </p>
                        </td>
                        <td className="py-2.5 px-3">
                          <p className="font-semibold text-foreground">{p.city}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {p.usesOwnRiders ? "Own Fleet" : "QuickPress Fleet"}
                          </p>
                        </td>
                        <td className="py-2.5 px-3">
                          <StatusPill value={p.isOnline ? "Online" : "Offline"} />
                        </td>
                        <td className="py-2.5 px-3">
                          <StatusPill value={p.status} />
                        </td>
                        <td className="py-2.5 px-3 text-right font-black tabular-nums">
                          {p.totalOrders}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              void navigate({
                                to: adminRoutes.partners,
                                search: { id: p.id } as any,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-bold hover:bg-accent cursor-pointer"
                          >
                            <span>Open</span>
                            <ExternalLink className="size-3" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </PanelCard>
        ) : (
          <div className="space-y-5">
            {/* Group + Day Breakdown */}
            {activeFinData && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <PanelCard
                  className="lg:col-span-6"
                  title="Category / Entity Breakdown"
                  description="Grouped contribution for this KPI"
                  icon={<Layers className="size-4" />}
                >
                  {!activeFinData.summaryGroups || activeFinData.summaryGroups.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      No grouped breakdown records.
                    </p>
                  ) : (
                    <div className="-mx-5 -my-5 overflow-x-auto max-h-80 overflow-y-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-border bg-card text-muted-foreground font-bold sticky top-0">
                          <tr>
                            <th className="py-2.5 px-4">Group</th>
                            <th className="py-2.5 px-3 text-right">Count</th>
                            <th className="py-2.5 px-4 text-right">Impact</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {activeFinData.summaryGroups.map((g, idx) => (
                            <tr key={idx} className="hover:bg-card">
                              <td className="py-2.5 px-4 font-bold text-foreground">
                                {g.name}
                                {g.city ? (
                                  <span className="ml-1.5 text-[10px] font-normal text-muted-foreground">
                                    ({g.city})
                                  </span>
                                ) : null}
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums text-muted-foreground">
                                {g.orders}
                              </td>
                              <td
                                className={`py-2.5 px-4 text-right tabular-nums font-black ${
                                  Number(g.total || 0) < 0 ? "text-destructive" : "text-foreground"
                                }`}
                              >
                                {formatInr(g.total)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </PanelCard>

                <PanelCard
                  className="lg:col-span-6"
                  title="Day-Wise Ledger"
                  description="Click any IST date row to lock filter"
                >
                  {!activeFinData.dayBreakdown || activeFinData.dayBreakdown.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      No date breakdown records.
                    </p>
                  ) : (
                    <div className="-mx-5 -my-5 overflow-x-auto max-h-80 overflow-y-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-border bg-card text-muted-foreground font-bold sticky top-0">
                          <tr>
                            <th className="py-2.5 px-4">Date (IST)</th>
                            <th className="py-2.5 px-3 text-right">Records</th>
                            <th className="py-2.5 px-4 text-right">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {activeFinData.dayBreakdown.map((d) => (
                            <tr
                              key={d.date}
                              onClick={() => {
                                if (/^\d{4}-\d{2}-\d{2}$/.test(d.date)) {
                                  updateFilters({
                                    ...filters,
                                    dateFrom: d.date,
                                    dateTo: d.date,
                                  });
                                }
                              }}
                              className="hover:bg-card cursor-pointer"
                            >
                              <td className="py-2.5 px-4 font-mono font-bold text-foreground">
                                {d.date}
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums text-muted-foreground">
                                {d.count}
                              </td>
                              <td
                                className={`py-2.5 px-4 text-right tabular-nums font-black ${
                                  Number(d.amount || 0) < 0 ? "text-destructive" : "text-foreground"
                                }`}
                              >
                                {formatInr(d.amount)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </PanelCard>
              </div>
            )}

            {/* Complete End-to-End Transaction Audit Table */}
            <PanelCard
              title="Complete Transaction Audit Trail"
              description={`Showing ${activeFinData?.rows.length ?? 0} of ${activeFinData?.totalRows ?? 0} verified records`}
              actions={
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                  <input
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder="Search order, store, customer..."
                    className="h-8 w-56 rounded-lg border border-input bg-background pl-8 pr-2.5 text-xs"
                  />
                </div>
              }
            >
              {!activeFinData || activeFinData.rows.length === 0 ? (
                <div className="py-10 text-center text-xs text-muted-foreground">
                  No matching records found in current scope.
                </div>
              ) : (
                <div className="-mx-5 -my-5 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-card text-muted-foreground font-bold">
                      <tr>
                        {activeFinData.columns.map((col) => (
                          <th
                            key={col.key}
                            className={`py-2.5 px-4 whitespace-nowrap ${
                              MONEY_COLUMNS.has(col.key) ? "text-right" : ""
                            }`}
                          >
                            {col.label}
                          </th>
                        ))}
                        <th className="py-2.5 px-4 text-right">Order 360°</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {activeFinData.rows.map((row, idx) => (
                        <tr key={row.id || idx} className="hover:bg-card">
                          {activeFinData.columns.map((col) => {
                            const val = row[col.key];
                            const isMoney = MONEY_COLUMNS.has(col.key);
                            return (
                              <td
                                key={col.key}
                                className={`py-2.5 px-4 whitespace-nowrap ${
                                  isMoney
                                    ? `text-right tabular-nums font-bold ${
                                        Number(val || 0) < 0 ? "text-destructive" : "text-foreground"
                                      }`
                                    : "text-foreground/85"
                                } ${col.key === "ref" ? "font-mono font-bold text-foreground" : ""}`}
                              >
                                {isMoney ? formatInr(Number(val || 0)) : String(val ?? "—")}
                              </td>
                            );
                          })}
                          <td className="py-2.5 px-4 text-right">
                            {row.orderId || row.orderCode ? (
                              <button
                                type="button"
                                onClick={() =>
                                  void navigate({
                                    to: adminRoutes.orders,
                                    search: { inspect: String(row.orderCode || row.orderId) } as any,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-bold hover:bg-accent cursor-pointer"
                              >
                                <span>Inspect</span>
                                <ExternalLink className="size-3" />
                              </button>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </PanelCard>
          </div>
        )}
      </div>
    </AdminShell>
  );
}


import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Building2,
  Calendar,
  Check,
  Clock,
  Coins,
  CreditCard,
  Download,
  Landmark,
  Layers,
  MapPin,
  Navigation,
  RefreshCw,
  ShoppingBag,
  SlidersHorizontal,
  Star,
  Truck,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import {
  FinancialPerformanceChart,
  OrdersBarChart,
  RevenueAreaChart,
} from "../components/AdminCharts";
import { StatusPill } from "../components/AdminUI";
import {
  PanelCard,
  ScopedFilterBar,
  TappableKpiTile,
} from "../components/layout/PagePrimitives";
import {
  fetchDashboardSummary,
  fetchLatestOrderRows,
  fetchOrdersSeries,
  fetchRevenueSeries,
} from "../api/dashboard";
import {
  fetchFinanceV2Overview,
  type FinanceV2Filters,
} from "../api/finance-v2";
import { adminRoutes } from "../navigation/admin-routes";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/dashboard")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: () =>
    adminHead("Executive Dashboard", "One-View Business Health, Dispatch & Financials · QuickPress"),
  component: DashboardPage,
});

type TimeframeOption = "today" | "yesterday" | "7d" | "30d" | "this_month" | "all";
type PaymentModeOption = "all" | "online" | "cod" | "wallet";
type LeaderboardTab = "cities" | "categories" | "stores" | "captains";

export function DashboardPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [dateFilter, setDateFilter] = useState<TimeframeOption>("today");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [cityFilter, setCityFilter] = useState<string>("all");
  const [serviceFilter, setServiceFilter] = useState<string>("all");
  const [paymentMode, setPaymentMode] = useState<PaymentModeOption>("all");

  const [chartWindow, setChartWindow] = useState<"7d" | "30d" | "all">("7d");
  const [financeChartMode, setFinanceChartMode] = useState<"revenue_profit" | "payout_split">(
    "revenue_profit"
  );
  const [rightTab, setRightTab] = useState<LeaderboardTab>("cities");

  const [acknowledgedAlerts, setAcknowledgedAlerts] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem("qp_dashboard_read_alerts");
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const hasCustomDates = Boolean(dateFrom || dateTo);
  const activeTimeframe: TimeframeOption =
    dateFilter === "30d" || dateFilter === "this_month" || dateFilter === "all"
      ? dateFilter
      : dateFilter;

  const finOverviewFilters: FinanceV2Filters = {
    timeframe: hasCustomDates ? "all" : dateFilter,
    city: cityFilter,
    partnerTrack: "all",
    paymentMode,
    ...(dateFrom ? { dateFrom } : {}),
    ...(dateTo ? { dateTo } : {}),
  };

  // Dedicated longer-window Finance V2 query for the Revenue & Net Profit multi-day chart
  const finTrendFilters: FinanceV2Filters = {
    timeframe: hasCustomDates ? "all" : chartWindow,
    city: cityFilter,
    partnerTrack: "all",
    paymentMode,
    ...(dateFrom ? { dateFrom } : {}),
    ...(dateTo ? { dateTo } : {}),
  };

  const summaryQuery = useQuery({
    queryKey: ["admin", "dashboard", "summary", dateFilter, cityFilter, serviceFilter],
    queryFn: () =>
      fetchDashboardSummary({
        date: dateFilter,
        city: cityFilter,
        service: serviceFilter,
      }),
    placeholderData: keepPreviousData,
    staleTime: 25000,
    refetchInterval: 20000,
  });

  const finSummaryQuery = useQuery({
    queryKey: ["finance-v2", "dashboard-summary", finOverviewFilters],
    queryFn: () => fetchFinanceV2Overview(finOverviewFilters),
    placeholderData: keepPreviousData,
    staleTime: 25000,
    refetchInterval: 20000,
  });

  const finTrendQuery = useQuery({
    queryKey: ["finance-v2", "dashboard-trend", finTrendFilters],
    queryFn: () => fetchFinanceV2Overview(finTrendFilters),
    placeholderData: keepPreviousData,
    staleTime: 45000,
  });

  const serviceRevenueSeriesQuery = useQuery({
    queryKey: ["admin", "dashboard", "revenue", chartWindow, cityFilter, serviceFilter],
    queryFn: () =>
      fetchRevenueSeries({
        period: chartWindow,
        city: cityFilter,
        service: serviceFilter,
      }),
    enabled: serviceFilter !== "all",
    staleTime: 45000,
  });

  const ordersSeriesQuery = useQuery({
    queryKey: ["admin", "dashboard", "orders-series", chartWindow, cityFilter, serviceFilter],
    queryFn: () =>
      fetchOrdersSeries({
        period: chartWindow,
        city: cityFilter,
        service: serviceFilter,
      }),
    placeholderData: keepPreviousData,
    staleTime: 45000,
  });

  const latestOrdersQuery = useQuery({
    queryKey: ["admin", "dashboard", "latest-order-rows"],
    queryFn: fetchLatestOrderRows,
    staleTime: 30000,
    refetchInterval: 25000,
  });

  const data = summaryQuery.data;
  const finData = finSummaryQuery.data;
  const finKpis = finData?.kpis;

  const count = (n?: number) => Number(n ?? 0).toLocaleString("en-IN");
  const currency = (n?: number) =>
    `₹${Math.round(Number(n ?? 0)).toLocaleString("en-IN")}`;
  const currencyExact = (n?: number) =>
    `₹${Number(n ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

  const toggleAlertRead = (alertId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setAcknowledgedAlerts((prev) => {
      const next = { ...prev, [alertId]: !prev[alertId] };
      try {
        localStorage.setItem("qp_dashboard_read_alerts", JSON.stringify(next));
      } catch {
        /* ignore */
      }
      if (next[alertId]) toast.success("Incident acknowledged");
      return next;
    });
  };

  const markAllAlertsRead = () => {
    const raw = data?.attentionAlerts || [];
    const next: Record<string, boolean> = { ...acknowledgedAlerts };
    raw.forEach((a) => {
      next[a.id] = true;
    });
    next["sla_delayed"] = true;
    next["pending_partners"] = true;
    next["unassigned_orders"] = true;
    next["pending_payouts"] = true;
    setAcknowledgedAlerts(next);
    try {
      localStorage.setItem("qp_dashboard_read_alerts", JSON.stringify(next));
    } catch {
      /* ignore */
    }
    toast.success("All alerts acknowledged");
  };

  const effectiveAlerts = useMemo(() => {
    const raw = data?.attentionAlerts || [];
    if (raw.length > 0) return raw;
    const list: NonNullable<typeof data>["attentionAlerts"] = [];
    if ((data?.delayedOrders ?? 0) > 0) {
      list.push({
        id: "sla_delayed",
        severity: "warning",
        title: `${data?.delayedOrders} Delayed Orders (SLA)`,
        description: "Orders exceeding dispatch thresholds",
        count: data?.delayedOrders ?? 0,
        actionText: "Open Orders",
        actionRoute: adminRoutes.orders,
      });
    }
    if ((data?.unassignedOrders ?? 0) > 0) {
      list.push({
        id: "unassigned_orders",
        severity: "critical",
        title: `${data?.unassignedOrders} Unassigned Orders`,
        description: "Awaiting partner acceptance or captain assignment",
        count: data?.unassignedOrders ?? 0,
        actionText: "Dispatch",
        actionRoute: adminRoutes.orders,
      });
    }
    if ((data?.pendingPartners ?? 0) > 0) {
      list.push({
        id: "pending_partners",
        severity: "warning",
        title: `${data?.pendingPartners} Partner KYC Pending`,
        description: "New laundromat applications awaiting signoff",
        count: data?.pendingPartners ?? 0,
        actionText: "Review KYC",
        actionRoute: adminRoutes.partners,
      });
    }
    return list;
  }, [data]);

  const activeAlerts = useMemo(
    () => effectiveAlerts.filter((a) => !acknowledgedAlerts[a.id]),
    [effectiveAlerts, acknowledgedAlerts]
  );

  const availableCities = useMemo(() => {
    const set = new Set<string>(["Kasganj", "Aligarh", "Mathura"]);
    (finData?.availableCities || []).forEach((c) => {
      if (c) set.add(c);
    });
    (data?.cityBreakdown || []).forEach((c) => {
      if (c.city) set.add(c.city);
    });
    return Array.from(set);
  }, [finData?.availableCities, data?.cityBreakdown]);

  // Financial & Operational KPIs reconciled cleanly
  const useFinNumbers = serviceFilter === "all";
  const realizedRevenue = useFinNumbers
    ? Number(finKpis?.revenue?.amount ?? data?.periodRevenue ?? data?.todayRevenue ?? 0)
    : Number(data?.periodRevenue ?? data?.todayRevenue ?? 0);
  const netProfit = Number(finKpis?.profit?.amount ?? 0);
  const profitMarginPct =
    realizedRevenue > 0 ? Math.round((netProfit / realizedRevenue) * 1000) / 10 : 0;

  const receivedTotal = Number(finKpis?.received?.amount ?? 0);
  const bankEscrowTotal = Number(
    (finKpis?.cash_bank?.["bankAccountsBalance"] ?? 0) + (finKpis?.cash_bank?.["bankEscrowNet"] ?? 0)
  );
  const cashInHand = Number(finKpis?.cash_bank?.["cashInHand"] ?? 0);
  const cashAndBankTotal = Number(finKpis?.cash_bank?.amount ?? bankEscrowTotal + cashInHand);

  const totalOrdersScoped = useFinNumbers
    ? Number(finKpis?.orders?.count ?? data?.periodOrders ?? 0)
    : Number(data?.periodOrders ?? 0);
  const deliveredScoped = useFinNumbers
    ? Number(finKpis?.orders?.["deliveredCount"] ?? data?.periodDeliveredOrders ?? 0)
    : Number(data?.periodDeliveredOrders ?? 0);
  const fulfillmentRate =
    totalOrdersScoped > 0 ? Math.min(100, Math.round((deliveredScoped / totalOrdersScoped) * 100)) : 0;
  const averageOrderValue =
    totalOrdersScoped > 0 ? Math.round(realizedRevenue / totalOrdersScoped) : 0;

  const onlineRiders = data?.onlineRiders ?? 0;
  const availableRiders = data?.availableRiders ?? 0;
  const busyRiders = data?.busyRiders ?? 0;
  const totalRiders = data?.totalRiders ?? 0;
  const activePartners = data?.activePartners ?? 0;

  const pendingPartnerPayout = Number(finKpis?.partner_payout?.["pendingAmount"] ?? 0);
  const pendingRiderPayout = Number(finKpis?.rider_payout?.["pendingAmount"] ?? 0);
  const totalPendingPayouts = pendingPartnerPayout + pendingRiderPayout;
  const settledPayouts =
    Number(finKpis?.partner_payout?.["settledAmount"] ?? 0) +
    Number(finKpis?.rider_payout?.["settledAmount"] ?? 0);
  const paidRefunds = Number(finKpis?.refund?.amount ?? data?.revenueSnapshot?.refunds ?? 0);

  // Payment Collection Split (Online/UPI vs COD Cash vs Wallet)
  const bankUpiIn = Number(finKpis?.received?.["bankGatewayReceived"] ?? 0);
  const codIn = Number(finKpis?.received?.["codCashReceived"] ?? 0);
  const walletIn = Number(finKpis?.received?.["walletReceived"] ?? 0);
  const mixTotal = Math.max(1, bankUpiIn + codIn + walletIn);
  const onlinePct = Math.round((bankUpiIn / mixTotal) * 100);
  const codPct = Math.round((codIn / mixTotal) * 100);
  const walletPct = Math.max(0, 100 - onlinePct - codPct);

  // Sort dayWise ascending (oldest -> newest) for left-to-right trajectory chart
  const chronologicalDayWise = useMemo(() => {
    const raw = finTrendQuery.data?.dayWise || [];
    return [...raw].sort((a, b) => a.date.localeCompare(b.date));
  }, [finTrendQuery.data?.dayWise]);

  const twoRide = data?.twoRideStatus || {
    ride1: { label: "Customer → Store Pickup", searching: 0, offerSent: 0, assigned: 0, timeout: 0, rejected: 0, noRider: 0 },
    ride2: { label: "Store → Customer Delivery", searching: 0, offerSent: 0, assigned: 0, timeout: 0, rejected: 0, noRider: 0 },
  };

  const isFiltered =
    dateFilter !== "today" ||
    hasCustomDates ||
    cityFilter !== "all" ||
    serviceFilter !== "all" ||
    paymentMode !== "all";

  const resetFilters = () => {
    setDateFilter("today");
    setDateFrom("");
    setDateTo("");
    setCityFilter("all");
    setServiceFilter("all");
    setPaymentMode("all");
    toast.info("Dashboard filters reset to Today & All Operating Hubs");
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["finance-v2"] }),
      ]);
      toast.success("Dashboard metrics refreshed");
    } catch {
      toast.error("Failed to refresh dashboard data");
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleExportDashboardCsv = () => {
    const scopeLabel = hasCustomDates ? `${dateFrom || "start"}_to_${dateTo || "now"}` : dateFilter;
    const lines = [
      ["Section", "Metric / City", "Orders", "Revenue", "Profit / Notes"].join(","),
      ["Summary", `Realized GMV (${scopeLabel})`, String(totalOrdersScoped), String(realizedRevenue), `AOV ₹${averageOrderValue}`].join(","),
      ["Summary", "Net Business Profit", "", String(netProfit), `Margin ${profitMarginPct}%`].join(","),
      ["Summary", "Cash & Bank Liquidity", "", String(cashAndBankTotal), `Bank ₹${bankEscrowTotal} | Cash ₹${cashInHand}`].join(","),
      ["Summary", "Pending Payouts & Refunds", "", String(totalPendingPayouts), `Refunds ₹${paidRefunds}`].join(","),
      ...(finData?.cityWise || []).map((c) =>
        [
          "City",
          `"${String(c.city || "").replace(/"/g, '""')}"`,
          String(c.orders || 0),
          String(c.revenue || 0),
          `"Profit ₹${c.profit} | Delivered ${c.delivered}"`,
        ].join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `QuickPress_Executive_Dashboard_${scopeLabel}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Exported Executive Dashboard CSV");
  };

  const currentDateStr = new Date().toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  const navFinanceSearch = {
    timeframe: activeTimeframe,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    city: cityFilter !== "all" ? cityFilter : undefined,
    paymentMode: paymentMode !== "all" ? paymentMode : undefined,
  };

  return (
    <AdminShell
      title="Executive Dashboard"
      subtitle={`One-view live business health, financials & order flow · ${currentDateStr}`}
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex items-center gap-1.5 h-8.5 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground transition-colors hover:bg-accent cursor-pointer"
          >
            <RefreshCw
              className={`size-3.5 ${
                summaryQuery.isFetching || finSummaryQuery.isFetching || isRefreshing
                  ? "animate-spin text-primary"
                  : ""
              }`}
            />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={handleExportDashboardCsv}
            className="inline-flex items-center gap-1.5 h-8.5 rounded-xl bg-primary px-3.5 text-xs font-bold text-primary-foreground shadow-2xs transition-colors hover:bg-primary/90 cursor-pointer"
          >
            <Download className="size-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* =========================================================================
            1. UNIFIED BUSINESS FILTER BAR
        ========================================================================= */}
        <ScopedFilterBar
          showReset={isFiltered}
          onReset={resetFilters}
          resetLabel="Reset"
        >
          {/* Preset Timeframe Pills */}
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: "today", label: "Today" },
                { id: "yesterday", label: "Yesterday" },
                { id: "7d", label: "7D" },
                { id: "30d", label: "30D" },
                { id: "this_month", label: "This Month" },
                { id: "all", label: "All Time" },
              ] as const
            ).map((d) => {
              const active = !hasCustomDates && dateFilter === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    setDateFrom("");
                    setDateTo("");
                    setDateFilter(d.id);
                    if (d.id === "30d" || d.id === "this_month") setChartWindow("30d");
                    else if (d.id === "all") setChartWindow("all");
                    else setChartWindow("7d");
                  }}
                  className={`rounded-xl px-2.5 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                    active
                      ? "bg-primary text-primary-foreground shadow-2xs"
                      : "bg-background text-foreground border border-border hover:bg-accent"
                  }`}
                >
                  {d.label}
                </button>
              );
            })}
          </div>

          {/* Custom From/To Date Pickers */}
          <div className="flex items-center gap-1.5 rounded-xl border border-border bg-background px-2.5 py-1 text-xs">
            <Calendar className="size-3.5 text-muted-foreground shrink-0" />
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="Start date"
              className="bg-transparent text-xs font-semibold text-foreground focus:outline-none w-[112px]"
            />
            <span className="text-muted-foreground">–</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="End date"
              className="bg-transparent text-xs font-semibold text-foreground focus:outline-none w-[112px]"
            />
          </div>

          {/* City, Service & Payment Mode Dropdowns */}
          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <div className="flex items-center gap-1.5 rounded-xl border border-border bg-background px-2.5 py-1.5">
              <MapPin className="size-3.5 text-primary" />
              <select
                value={cityFilter}
                onChange={(e) => setCityFilter(e.target.value)}
                aria-label="Filter by city"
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

            <div className="flex items-center gap-1.5 rounded-xl border border-border bg-background px-2.5 py-1.5">
              <SlidersHorizontal className="size-3.5 text-primary" />
              <select
                value={serviceFilter}
                onChange={(e) => setServiceFilter(e.target.value)}
                aria-label="Filter by service"
                className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
              >
                <option value="all">All Services</option>
                <option value="Wash & Fold">Wash &amp; Fold</option>
                <option value="Steam Iron">Steam Iron</option>
                <option value="Dry Clean">Dry Clean</option>
                <option value="Premium Saree & Silk Care">Silk &amp; Saree</option>
                <option value="Shoes & Footwear Spa">Footwear Spa</option>
                <option value="Blankets & Home Care">Home Care</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5 rounded-xl border border-border bg-background px-2.5 py-1.5">
              <CreditCard className="size-3.5 text-primary" />
              <select
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value as PaymentModeOption)}
                aria-label="Filter by payment mode"
                className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
              >
                <option value="all">All Payments</option>
                <option value="online">Online / UPI</option>
                <option value="cod">COD Cash</option>
                <option value="wallet">Wallet</option>
              </select>
            </div>
          </div>
        </ScopedFilterBar>

        {/* =========================================================================
            2. CONDITIONAL EXCEPTION & TRIAGE BAR (SHOWN ONLY WHEN ACTION NEEDED)
        ========================================================================= */}
        {activeAlerts.length > 0 && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-rose-200/70">
              <div className="flex items-center gap-2 text-xs font-black text-rose-900">
                <AlertTriangle className="size-4 text-rose-600 shrink-0" />
                <span>Action Required ({activeAlerts.length})</span>
              </div>
              <button
                type="button"
                onClick={markAllAlertsRead}
                className="text-[11px] font-bold text-rose-800 hover:underline cursor-pointer"
              >
                Acknowledge all
              </button>
            </div>

            <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {activeAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-rose-200/80 bg-background px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-foreground truncate">{alert.title}</p>
                    <p className="text-[11px] text-muted-foreground truncate">{alert.description}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => navigate({ to: alert.actionRoute })}
                      className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700 cursor-pointer"
                    >
                      {alert.actionText}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => toggleAlertRead(alert.id, e)}
                      title="Acknowledge"
                      className="rounded-lg p-1 text-muted-foreground hover:bg-muted cursor-pointer"
                    >
                      <Check className="size-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* =========================================================================
            3. CORE 6 ONE-VIEW BUSINESS KPIS (RECONCILED WITH FINANCE V2)
        ========================================================================= */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          <TappableKpiTile
            label="Realized Revenue (GMV)"
            value={currency(realizedRevenue)}
            tone="primary"
            icon={<Coins className="size-4" />}
            onClick={() =>
              void navigate({
                to: "/finance-engine/$kpiKey" as any,
                params: { kpiKey: "revenue" } as any,
                search: navFinanceSearch as any,
              })
            }
            badge={
              data?.revenueTrend ? (
                <span
                  className={`inline-flex items-center gap-0.5 text-[11px] font-bold ${
                    data.revenueTrend.changePct >= 0 ? "text-primary" : "text-destructive"
                  }`}
                >
                  {data.revenueTrend.changePct >= 0 ? (
                    <ArrowUpRight className="size-3.5" />
                  ) : (
                    <ArrowDownRight className="size-3.5" />
                  )}
                  {data.revenueTrend.changePct > 0 ? "+" : ""}
                  {data.revenueTrend.changePct}%
                </span>
              ) : undefined
            }
            subtext={
              <>
                <span>
                  Received <strong className="text-foreground">{currency(receivedTotal)}</strong>
                </span>
                <span>
                  Avg Order <strong className="text-foreground">{currency(averageOrderValue)}</strong>
                </span>
              </>
            }
          />

          <TappableKpiTile
            label="Net Business Profit"
            value={currencyExact(netProfit)}
            tone={netProfit >= 0 ? "primary" : "danger"}
            icon={<Landmark className="size-4" />}
            onClick={() =>
              void navigate({
                to: "/finance-engine/$kpiKey" as any,
                params: { kpiKey: "profit" } as any,
                search: navFinanceSearch as any,
              })
            }
            subtext={
              <>
                <span>
                  Margin{" "}
                  <strong className={netProfit >= 0 ? "text-primary" : "text-destructive"}>
                    {profitMarginPct}%
                  </strong>
                </span>
                <span>
                  Commission <strong className="text-foreground">{currency(data?.platformCommission)}</strong>
                </span>
              </>
            }
          />

          <TappableKpiTile
            label="Cash & Bank Position"
            value={currency(cashAndBankTotal)}
            icon={<Wallet className="size-4" />}
            onClick={() =>
              void navigate({
                to: "/finance-engine/$kpiKey" as any,
                params: { kpiKey: "cash_bank" } as any,
                search: navFinanceSearch as any,
              })
            }
            subtext={
              <>
                <span>
                  Bank / Escrow <strong className="text-foreground">{currency(bankEscrowTotal)}</strong>
                </span>
                <span>
                  Cash Float <strong className="text-foreground">{currency(cashInHand)}</strong>
                </span>
              </>
            }
          />

          <TappableKpiTile
            label="Orders & Fulfillment"
            value={count(totalOrdersScoped)}
            icon={<ShoppingBag className="size-4" />}
            onClick={() => void navigate({ to: adminRoutes.orders })}
            badge={
              data?.ordersTrend ? (
                <span
                  className={`inline-flex items-center gap-0.5 text-[11px] font-bold ${
                    data.ordersTrend.changePct >= 0 ? "text-primary" : "text-destructive"
                  }`}
                >
                  {data.ordersTrend.changePct >= 0 ? (
                    <ArrowUpRight className="size-3.5" />
                  ) : (
                    <ArrowDownRight className="size-3.5" />
                  )}
                  {data.ordersTrend.changePct > 0 ? "+" : ""}
                  {data.ordersTrend.changePct}%
                </span>
              ) : undefined
            }
            subtext={
              <>
                <span>
                  Delivered <strong className="text-foreground">{count(deliveredScoped)} ({fulfillmentRate}%)</strong>
                </span>
                <span>
                  In-Flight <strong className="text-foreground">{count(data?.liveOrders)}</strong>
                </span>
              </>
            }
          />

          <TappableKpiTile
            label="Captains & Stores Ready"
            value={`${count(onlineRiders)} / ${count(totalRiders)}`}
            icon={<Truck className="size-4" />}
            onClick={() => void navigate({ to: adminRoutes.riders })}
            subtext={
              <>
                <span>
                  Free <strong className="text-primary">{count(availableRiders)}</strong> · Busy{" "}
                  <strong className="text-foreground">{count(busyRiders)}</strong>
                </span>
                <span>
                  Stores Open <strong className="text-foreground">{count(activePartners)}</strong>
                </span>
              </>
            }
          />

          <TappableKpiTile
            label="Pending Payouts & Refunds"
            value={currency(totalPendingPayouts)}
            tone={paidRefunds > 0 ? "warning" : "default"}
            icon={<Building2 className="size-4" />}
            onClick={() =>
              void navigate({
                to: "/finance-engine" as any,
                search: { ...navFinanceSearch, tab: "settlements" } as any,
              })
            }
            subtext={
              <>
                <span>
                  Settled <strong className="text-foreground">{currency(settledPayouts)}</strong>
                </span>
                <span>
                  Paid Refunds <strong className="text-destructive">{currency(paidRefunds)}</strong>
                </span>
              </>
            }
          />
        </div>

        {/* =========================================================================
            4. DUAL ANALYTICS GRAPHS (7 + 5 RESPONSIVE BENTO GRID)
        ========================================================================= */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left 7 Cols: Financial Performance Trajectory */}
          <PanelCard
            className="lg:col-span-7"
            title="Revenue & Net Profit Trajectory"
            description={
              serviceFilter !== "all"
                ? `Service trend (${serviceFilter})`
                : "Daily realized revenue vs net operating profit & payout split"
            }
            actions={
              <div className="flex flex-wrap items-center gap-1.5">
                {serviceFilter === "all" && (
                  <div className="flex rounded-xl border border-border bg-background p-0.5 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setFinanceChartMode("revenue_profit")}
                      className={`rounded-lg px-2 py-1 transition-colors cursor-pointer ${
                        financeChartMode === "revenue_profit"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Rev &amp; Profit
                    </button>
                    <button
                      type="button"
                      onClick={() => setFinanceChartMode("payout_split")}
                      className={`rounded-lg px-2 py-1 transition-colors cursor-pointer ${
                        financeChartMode === "payout_split"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Payouts
                    </button>
                  </div>
                )}

                <div className="flex rounded-xl border border-border bg-background p-0.5 text-[11px] font-bold">
                  {(["7d", "30d", "all"] as const).map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setChartWindow(w)}
                      className={`rounded-lg px-2 py-1 transition-colors cursor-pointer ${
                        chartWindow === w
                          ? "bg-accent text-accent-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {w === "7d" ? "7D" : w === "30d" ? "30D" : "All"}
                    </button>
                  ))}
                </div>
              </div>
            }
          >
            {serviceFilter !== "all" ? (
              <RevenueAreaChart
                data={serviceRevenueSeriesQuery.data}
                loading={serviceRevenueSeriesQuery.isLoading}
              />
            ) : (
              <FinancialPerformanceChart
                data={chronologicalDayWise}
                loading={finTrendQuery.isLoading}
                mode={financeChartMode}
              />
            )}
          </PanelCard>

          {/* Right 5 Cols: Order Throughput & Payment Mix */}
          <PanelCard
            className="lg:col-span-5"
            title="Order Volume & Collection Mix"
            description="Orders vs cancellations plus UPI / Cash / Wallet ratio"
          >
            <div className="space-y-4">
              {/* Payment Collection Split Ratio */}
              <div className="rounded-xl border border-border bg-card p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <span className="text-muted-foreground uppercase tracking-wider">
                    Payment Mix ({currency(bankUpiIn + codIn + walletIn)})
                  </span>
                  <span className="text-foreground font-mono">
                    {onlinePct}% UPI · {codPct}% Cash
                  </span>
                </div>

                <div className="h-2.5 w-full rounded-full bg-muted overflow-hidden flex">
                  <div
                    className="bg-primary transition-all duration-300"
                    style={{ width: `${onlinePct}%` }}
                    title={`Online / UPI: ${currency(bankUpiIn)}`}
                  />
                  <div
                    className="bg-amber-500 transition-all duration-300"
                    style={{ width: `${codPct}%` }}
                    title={`COD Cash: ${currency(codIn)}`}
                  />
                  {walletPct > 0 && (
                    <div
                      className="bg-sky-500 transition-all duration-300"
                      style={{ width: `${walletPct}%` }}
                      title={`Wallet: ${currency(walletIn)}`}
                    />
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-primary" />
                    Online/UPI: <strong className="text-foreground">{currency(bankUpiIn)}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-amber-500" />
                    COD Cash: <strong className="text-foreground">{currency(codIn)}</strong>
                  </span>
                  {walletIn > 0 && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2 rounded-full bg-sky-500" />
                      Wallet: <strong className="text-foreground">{currency(walletIn)}</strong>
                    </span>
                  )}
                </div>
              </div>

              <OrdersBarChart
                data={ordersSeriesQuery.data}
                loading={ordersSeriesQuery.isLoading}
              />
            </div>
          </PanelCard>
        </div>

        {/* =========================================================================
            5. ORDER LIFECYCLE PIPELINE + TWO-RIDE DISPATCH PULSE
        ========================================================================= */}
        <PanelCard
          title="Order Lifecycle Pipeline & Two-Ride Dispatch"
          description="Live order distribution across all 9 fulfillment stages and pickup/return rider legs"
          icon={<Layers className="size-4" />}
          actions={
            <button
              type="button"
              onClick={() => void navigate({ to: adminRoutes.orders })}
              className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline cursor-pointer"
            >
              <span>Open Orders Board</span>
              <ArrowRight className="size-3.5" />
            </button>
          }
        >
          <div className="space-y-4">
            {/* 9-Stage Horizontal Pipeline */}
            <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2">
              {(data?.pipeline || []).map((stage, idx) => {
                const active = stage.count > 0;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => void navigate({ to: adminRoutes.orders })}
                    className={`rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                      active
                        ? "border-primary/40 bg-accent/35 hover:border-primary"
                        : "border-border bg-card hover:bg-accent/20"
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono text-muted-foreground">
                      <span>0{idx + 1}</span>
                      {active && <span className="size-1.5 rounded-full bg-primary" />}
                    </div>
                    <p className="mt-1 text-xl font-black text-foreground tabular-nums">
                      {stage.count}
                    </p>
                    <p className="mt-0.5 text-[11px] font-semibold text-muted-foreground line-clamp-1">
                      {stage.label}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Compact Two-Ride Dispatch Strip */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              {[
                {
                  code: "Leg 1",
                  title: "Customer → Store Pickup",
                  metrics: twoRide.ride1,
                },
                {
                  code: "Leg 2",
                  title: "Store → Customer Delivery",
                  metrics: twoRide.ride2,
                },
              ].map((leg) => (
                <div
                  key={leg.code}
                  className="rounded-xl border border-border bg-card px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="flex size-7 items-center justify-center rounded-lg bg-background border border-border text-primary font-black text-[11px]">
                      <Navigation className="size-3.5" />
                    </span>
                    <div>
                      <p className="text-xs font-black text-foreground">
                        {leg.code}: {leg.title}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Searching {leg.metrics.searching} · Offers Sent {leg.metrics.offerSent}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 text-xs tabular-nums">
                    <div className="text-right">
                      <p className="text-[10px] font-bold uppercase text-muted-foreground">
                        Assigned
                      </p>
                      <p className="font-black text-primary">{leg.metrics.assigned}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] font-bold uppercase text-muted-foreground">
                        Issues
                      </p>
                      <p
                        className={`font-black ${
                          leg.metrics.timeout + leg.metrics.rejected + leg.metrics.noRider > 0
                            ? "text-destructive"
                            : "text-muted-foreground"
                        }`}
                      >
                        {leg.metrics.timeout + leg.metrics.rejected + leg.metrics.noRider}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </PanelCard>

        {/* =========================================================================
            6. BOTTOM ONE-VIEW GRID: RECENT ORDERS + TABBED HUBS / LEADERS
        ========================================================================= */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left 6 Cols: Recent Live Orders */}
          <PanelCard
            className="lg:col-span-6"
            title="Recent Orders"
            description="Latest activity — tap any row to inspect 360° timeline & custody"
            actions={
              <button
                type="button"
                onClick={() => void navigate({ to: adminRoutes.orders })}
                className="text-xs font-bold text-primary hover:underline cursor-pointer"
              >
                View All →
              </button>
            }
          >
            {(latestOrdersQuery.data || []).length === 0 ? (
              <div className="py-10 text-center text-xs text-muted-foreground">
                No recent orders available.
              </div>
            ) : (
              <div className="-mx-5 -my-5 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-card text-[11px] font-bold text-muted-foreground">
                    <tr>
                      <th className="py-2.5 px-4">Order</th>
                      <th className="py-2.5 px-3">Customer / City</th>
                      <th className="py-2.5 px-3">Store</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-4 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {(latestOrdersQuery.data || []).slice(0, 7).map((o) => (
                      <tr
                        key={o.id}
                        onClick={() =>
                          void navigate({
                            to: adminRoutes.orders,
                            search: { inspect: o.id } as any,
                          })
                        }
                        className="hover:bg-card/80 transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 px-4 font-mono font-black text-foreground whitespace-nowrap">
                          #{o.code || o.id}
                        </td>
                        <td className="py-2.5 px-3 max-w-[150px]">
                          <p className="font-bold text-foreground truncate">{o.customer}</p>
                          <p className="text-[10px] text-muted-foreground truncate">
                            {o.city || "—"} · {String(o.paymentMode || "cod").toUpperCase()}
                          </p>
                        </td>
                        <td className="py-2.5 px-3 max-w-[140px]">
                          <p className="font-medium text-foreground truncate">{o.partner}</p>
                          <p className="text-[10px] text-muted-foreground truncate">
                            {o.rider || "Unassigned"}
                          </p>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <StatusPill value={o.statusLabel || o.status} />
                        </td>
                        <td className="py-2.5 px-4 text-right font-black text-foreground tabular-nums whitespace-nowrap">
                          {currency(o.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </PanelCard>

          {/* Right 6 Cols: Tabbed Business Performance (Cities / Services / Stores / Captains) */}
          <PanelCard
            className="lg:col-span-6"
            title="Hubs & Performance Leaders"
            description="Switch views across operating cities, categories, partner stores & captains"
            actions={
              <div className="flex rounded-xl border border-border bg-background p-0.5 text-[11px] font-bold">
                {(
                  [
                    { id: "cities", label: "Cities" },
                    { id: "categories", label: "Services" },
                    { id: "stores", label: "Stores" },
                    { id: "captains", label: "Captains" },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setRightTab(t.id)}
                    className={`rounded-lg px-2 py-1 transition-colors cursor-pointer ${
                      rightTab === t.id
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            }
          >
            {rightTab === "cities" && (
              <div className="-mx-5 -my-5 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-card text-[11px] font-bold text-muted-foreground">
                    <tr>
                      <th className="py-2.5 px-4">City</th>
                      <th className="py-2.5 px-3 text-right">Orders</th>
                      <th className="py-2.5 px-3 text-right">Revenue</th>
                      <th className="py-2.5 px-3 text-right">Fleet / Stores</th>
                      <th className="py-2.5 px-4 text-right">SLA</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {(data?.cityBreakdown || []).map((c) => {
                      const finCity = (finData?.cityWise || []).find(
                        (fc) => fc.city.toLowerCase() === (c.city || "").toLowerCase()
                      );
                      return (
                        <tr
                          key={c.city}
                          onClick={() => void navigate({ to: adminRoutes.cities })}
                          className="hover:bg-card/80 transition-colors cursor-pointer"
                        >
                          <td className="py-2.5 px-4 font-bold text-foreground">
                            <p>{c.city}</p>
                            <p className="text-[10px] font-normal text-muted-foreground">
                              Top: {c.topService || "Steam Iron"}
                            </p>
                          </td>
                          <td className="py-2.5 px-3 text-right font-semibold tabular-nums">
                            {finCity?.orders ?? c.orders}
                          </td>
                          <td className="py-2.5 px-3 text-right font-black text-primary tabular-nums">
                            {currency(finCity?.revenue ?? c.revenue)}
                          </td>
                          <td className="py-2.5 px-3 text-right text-muted-foreground tabular-nums">
                            {c.activeRiders}R / {c.activePartners}S
                          </td>
                          <td className="py-2.5 px-4 text-right tabular-nums">
                            {c.delayedOrders > 0 ? (
                              <span className="font-bold text-destructive">{c.delayedOrders} Late</span>
                            ) : (
                              <span className="font-semibold text-primary">On Time</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {rightTab === "categories" && (
              <div className="space-y-3">
                {(data?.categoryBreakdown || []).length === 0 ? (
                  <p className="py-8 text-center text-xs text-muted-foreground">
                    No category breakdown in current scope.
                  </p>
                ) : (
                  (data?.categoryBreakdown || []).slice(0, 6).map((cat) => (
                    <div
                      key={cat.category}
                      onClick={() => void navigate({ to: adminRoutes.services })}
                      className="space-y-1 cursor-pointer group"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-foreground group-hover:text-primary transition-colors">
                          {cat.category}
                        </span>
                        <span className="font-black text-foreground tabular-nums">
                          {currency(cat.revenue)}{" "}
                          <span className="text-[11px] font-medium text-muted-foreground">
                            ({cat.orders} orders · {cat.sharePct}%)
                          </span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                        <div
                          className="h-full rounded-full bg-primary transition-all"
                          style={{ width: `${Math.min(100, Math.max(4, cat.sharePct))}%` }}
                        />
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {rightTab === "stores" && (
              <div className="space-y-2">
                {(data?.topPartners || []).length === 0 ? (
                  <p className="py-8 text-center text-xs text-muted-foreground">
                    No store throughput data yet.
                  </p>
                ) : (
                  (data?.topPartners || []).slice(0, 5).map((partner, idx) => (
                    <div
                      key={partner.id}
                      onClick={() =>
                        void navigate({
                          to: adminRoutes.partners,
                          search: { id: partner.id } as any,
                        })
                      }
                      className="flex items-center justify-between rounded-xl border border-border bg-card px-3.5 py-2.5 hover:border-primary/40 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex size-7 items-center justify-center rounded-lg bg-accent text-accent-foreground font-black text-xs shrink-0">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-foreground truncate">
                            {partner.name}
                          </p>
                          <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                            <span>{partner.city}</span>
                            <span>·</span>
                            <Star className="size-3 text-amber-500 fill-amber-500 shrink-0" />
                            <span>{partner.rating}</span>
                          </p>
                        </div>
                      </div>
                      <div className="text-right text-xs shrink-0 tabular-nums">
                        <p className="font-black text-foreground">{partner.orders} orders</p>
                        <p className="text-[11px] font-bold text-primary">
                          {currency(partner.revenue)}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {rightTab === "captains" && (
              <div className="space-y-2">
                {(data?.topRiders || []).length === 0 ? (
                  <p className="py-8 text-center text-xs text-muted-foreground">
                    No captain trip data yet.
                  </p>
                ) : (
                  (data?.topRiders || []).slice(0, 5).map((rider, idx) => (
                    <div
                      key={rider.id}
                      onClick={() =>
                        void navigate({
                          to: adminRoutes.riders,
                          search: { id: rider.id } as any,
                        })
                      }
                      className="flex items-center justify-between rounded-xl border border-border bg-card px-3.5 py-2.5 hover:border-primary/40 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex size-7 items-center justify-center rounded-lg bg-accent text-accent-foreground font-black text-xs shrink-0">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-foreground truncate">{rider.name}</p>
                          <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                            <span>On-Time: {rider.onTimeRate}</span>
                            <span>·</span>
                            <Star className="size-3 text-amber-500 fill-amber-500 shrink-0" />
                            <span>{rider.rating}</span>
                          </p>
                        </div>
                      </div>
                      <div className="text-right text-xs shrink-0 tabular-nums">
                        <p className="font-black text-foreground">{rider.deliveries} trips</p>
                        <p className="text-[11px] font-semibold text-primary">Active</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </PanelCard>
        </div>
      </div>
    </AdminShell>
  );
}

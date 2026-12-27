import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Check,
  CreditCard,
  Download,
  Layers,
  MapPin,
  Navigation,
  RefreshCw,
  SlidersHorizontal,
  Star,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import {
  EYRIS_CHART_PALETTE,
  EyrisCapsuleSparkline,
  EyrisCategoryDonutChart,
  EyrisRevenueOrdersChart,
  EyrisSegmentationLineChart,
  EyrisStackedBarChart,
} from "../components/AdminCharts";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import { DateRangeControl } from "../components/ui/DateRangeControl";
import { PageHeaderBar, PanelCard, ScopedFilterBar, TappableKpiTile } from "../components/layout/PagePrimitives";
import { fetchDashboardSummary, fetchLatestOrderRows } from "../api/dashboard";
import { fetchFinanceV2Overview, type FinanceV2Filters } from "../api/finance-v2";
import { readSession } from "../api/core/session-store";
import { DASHBOARD_KPI_LIST, type DashboardKpiKey } from "../lib/dashboard-kpis";
import { adminRoutes } from "../navigation/admin-routes";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/dashboard/")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: () =>
    adminHead("Executive Dashboard", "One-View Business Health, Dispatch & Financials · QuickPress"),
  component: DashboardPage,
});

type TimeframeOption = "today" | "yesterday" | "7d" | "30d" | "this_month" | "all";
type PaymentModeOption = "all" | "online" | "cod" | "wallet";
type BottomTab = "orders" | "stores" | "cities" | "captains";

function resolveStageId(stage: { stageId?: number; id?: string }, idx: number): number {
  if (typeof stage.stageId === "number" && stage.stageId >= 1 && stage.stageId <= 11) {
    return stage.stageId;
  }
  const slugMap: Record<string, number> = {
    created: 1,
    accepted: 2,
    ride1: 3,
    picked_up: 4,
    processing: 5,
    ready: 6,
    ride2: 7,
    out_for_delivery: 8,
    delivered: 9,
    cancelled: 10,
    refunded: 11,
  };
  return (stage.id && slugMap[stage.id]) || idx + 1;
}

function getPipelineDotColor(stageId: number, hasItems: boolean): string {
  if (!hasItems) return "bg-[#d5d7da]";
  if (stageId === 10) return "bg-[#eb4137]";
  if (stageId === 11) return "bg-[#f59e0b]";
  if (stageId === 9) return "bg-[#00a85b]";
  return "bg-[#286cf0]";
}

function getStatusDotColor(status: string): string {
  const s = String(status || "").toLowerCase();
  if (s.includes("deliv") || s.includes("complet") || s.includes("paid")) return "bg-[#00a85b]";
  if (s.includes("cancel") || s.includes("fail") || s.includes("refund")) return "bg-[#eb4137]";
  if (s.includes("pend") || s.includes("search") || s.includes("wait")) return "bg-[#f59e0b]";
  return "bg-[#286cf0]";
}

export function DashboardPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [comparisonOn, setComparisonOn] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [dateFilter, setDateFilter] = useState<TimeframeOption>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [cityFilter, setCityFilter] = useState<string>("all");
  const [serviceFilter, setServiceFilter] = useState<string>("all");
  const [paymentMode, setPaymentMode] = useState<PaymentModeOption>("all");

  const [chartWindow, setChartWindow] = useState<"7d" | "30d" | "all">("all");
  const [donutDim, setDonutDim] = useState<"category" | "city">("category");
  const [bottomTab, setBottomTab] = useState<BottomTab>("orders");

  const [acknowledgedAlerts, setAcknowledgedAlerts] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem("qp_dashboard_read_alerts");
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const adminSession = typeof window !== "undefined" ? readSession("admin") : null;
  const adminFirstName = (adminSession?.account?.name || "Admin").split(" ")[0] || "Admin";
  const hasCustomDates = Boolean(dateFrom || dateTo);

  const finOverviewFilters: FinanceV2Filters = {
    timeframe: hasCustomDates ? "all" : dateFilter,
    city: cityFilter,
    partnerTrack: "all",
    paymentMode,
    ...(dateFrom ? { dateFrom } : {}),
    ...(dateTo ? { dateTo } : {}),
  };

  const finTrendFilters: FinanceV2Filters = {
    timeframe: hasCustomDates ? "all" : chartWindow,
    city: cityFilter,
    partnerTrack: "all",
    paymentMode,
    ...(dateFrom ? { dateFrom } : {}),
    ...(dateTo ? { dateTo } : {}),
  };

  const summaryQuery = useQuery({
    queryKey: ["admin", "dashboard", "summary", dateFilter, dateFrom, dateTo, cityFilter, serviceFilter],
    queryFn: () =>
      fetchDashboardSummary({
        date: hasCustomDates ? "all" : dateFilter,
        city: cityFilter,
        service: serviceFilter,
        ...(dateFrom ? { dateFrom } : {}),
        ...(dateTo ? { dateTo } : {}),
      }),
    placeholderData: keepPreviousData,
    staleTime: 25000,
    refetchInterval: 20000,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });

  const finSummaryQuery = useQuery({
    queryKey: ["finance-v2", "dashboard-summary", finOverviewFilters],
    queryFn: () => fetchFinanceV2Overview(finOverviewFilters),
    placeholderData: keepPreviousData,
    staleTime: 25000,
    refetchInterval: 20000,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });

  const finTrendQuery = useQuery({
    queryKey: ["finance-v2", "dashboard-trend", finTrendFilters],
    queryFn: () => fetchFinanceV2Overview(finTrendFilters),
    placeholderData: keepPreviousData,
    staleTime: 45000,
  });

  const latestOrdersQuery = useQuery({
    queryKey: ["admin", "dashboard", "latest-order-rows", cityFilter],
    queryFn: () => fetchLatestOrderRows(cityFilter),
    staleTime: 20000,
    refetchInterval: 25000,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });

  const data = summaryQuery.data;
  const finData = finSummaryQuery.data;
  const finKpis = finData?.kpis;

  const count = (n?: number) => Number(n ?? 0).toLocaleString("en-IN");
  const currency = (n?: number) => `₹${Math.round(Number(n ?? 0)).toLocaleString("en-IN")}`;

  const toggleAlertRead = (alertId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setAcknowledgedAlerts((prev) => {
      const next: Record<string, boolean> = { ...prev, [alertId]: !prev[alertId] };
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

  // Real Reconciled Metrics
  const useFinNumbers = serviceFilter === "all";
  const realizedRevenue = useFinNumbers
    ? Number(finKpis?.revenue?.amount ?? data?.periodRevenue ?? data?.todayRevenue ?? 0)
    : Number(data?.periodRevenue ?? data?.todayRevenue ?? 0);
  const netProfit = Number(finKpis?.profit?.amount ?? 0);
  const profitMarginPct =
    realizedRevenue > 0 ? Math.round((netProfit / realizedRevenue) * 1000) / 10 : 0;

  const receivedTotal = Number(finKpis?.received?.amount ?? 0);
  const bankUpiIn = Number(finKpis?.received?.["bankGatewayReceived"] ?? 0);
  const codIn = Number(finKpis?.received?.["codCashReceived"] ?? 0);
  const walletIn = Number(finKpis?.received?.["walletReceived"] ?? 0);
  const pendingReceivables = Number(finKpis?.received?.["pendingReceivables"] ?? 0);

  const bankEscrowTotal = Number(
    (finKpis?.cash_bank?.["bankAccountsBalance"] ?? 0) +
      (finKpis?.cash_bank?.["bankEscrowNet"] ?? 0)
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
    totalOrdersScoped > 0
      ? Math.min(100, Math.round((deliveredScoped / totalOrdersScoped) * 100))
      : 0;
  const averageOrderValue =
    totalOrdersScoped > 0 ? Math.round(realizedRevenue / totalOrdersScoped) : 0;

  const onlineRiders = data?.onlineRiders ?? 0;
  const availableRiders = data?.availableRiders ?? 0;
  const busyRiders = data?.busyRiders ?? 0;
  const totalRiders = data?.totalRiders ?? 0;
  const activePartners = data?.activePartners ?? 0;

  const partnerPayoutTotal = Number(finKpis?.partner_payout?.amount ?? 0);
  const riderPayoutTotal = Number(finKpis?.rider_payout?.amount ?? 0);
  const combinedPayoutsTotal = partnerPayoutTotal + riderPayoutTotal;
  const totalPendingPayouts =
    Number(finKpis?.partner_payout?.["pendingAmount"] ?? 0) +
    Number(finKpis?.rider_payout?.["pendingAmount"] ?? 0);
  const settledPayouts =
    Number(finKpis?.partner_payout?.["settledAmount"] ?? 0) +
    Number(finKpis?.rider_payout?.["settledAmount"] ?? 0);

  const taxTotal = Number(finKpis?.tax?.amount ?? 0);
  const netTaxPayable = Number(finKpis?.tax?.["netTaxPayable"] ?? 0);
  const challansPaid = Number(finKpis?.tax?.["challansPaid"] ?? 0);

  const paidRefunds = Number(finKpis?.refund?.amount ?? data?.revenueSnapshot?.refunds ?? 0);
  const refundsCount = Number(finKpis?.refund?.count ?? 0);

  const mixTotal = Math.max(1, bankUpiIn + codIn + walletIn);
  const onlinePct = Math.round((bankUpiIn / mixTotal) * 100);
  const codPct = Math.round((codIn / mixTotal) * 100);
  const walletPct = Math.max(0, 100 - onlinePct - codPct);
  const collectionRatePct =
    realizedRevenue > 0 ? Math.min(100, Math.round((receivedTotal / realizedRevenue) * 100)) : 100;

  const chronologicalDayWise = useMemo(() => {
    const raw = finTrendQuery.data?.dayWise || [];
    return [...raw].sort((a, b) => a.date.localeCompare(b.date));
  }, [finTrendQuery.data?.dayWise]);

  const donutRows = useMemo(() => {
    if (donutDim === "city") {
      const finCities = finData?.cityWise || [];
      if (finCities.length > 0) {
        return finCities.slice(0, 4).map((c) => ({
          label: c.city,
          value: Math.round(Number(c.revenue || 0)),
          count: Number(c.orders || 0),
        }));
      }
      return (data?.cityBreakdown || []).slice(0, 4).map((c) => ({
        label: c.city,
        value: Math.round(Number(c.revenue || 0)),
        count: Number(c.orders || 0),
      }));
    }
    return (data?.categoryBreakdown || []).slice(0, 4).map((cat) => ({
      label: cat.category,
      value: Math.round(Number(cat.revenue || 0)),
      count: Number(cat.orders || 0),
    }));
  }, [donutDim, finData?.cityWise, data?.cityBreakdown, data?.categoryBreakdown]);

  const twoRide = data?.twoRideStatus || {
    ride1: { label: "Customer → Store Pickup", searching: 0, offerSent: 0, assigned: 0, timeout: 0, rejected: 0, noRider: 0 },
    ride2: { label: "Store → Customer Delivery", searching: 0, offerSent: 0, assigned: 0, timeout: 0, rejected: 0, noRider: 0 },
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
      ["Section", "Metric / City", "Orders / Count", "Revenue / Value", "Notes"].join(","),
      ["KPI", `Realized Revenue (${scopeLabel})`, String(totalOrdersScoped), String(realizedRevenue), `AOV ₹${averageOrderValue}`].join(","),
      ["KPI", "Net Business Profit", "", String(netProfit), `Margin ${profitMarginPct}%`].join(","),
      ["KPI", "Total Money Received", "", String(receivedTotal), `UPI ₹${bankUpiIn} | Cash ₹${codIn}`].join(","),
      ["KPI", "Cash & Bank Position", "", String(cashAndBankTotal), `Bank ₹${bankEscrowTotal} | Float ₹${cashInHand}`].join(","),
      ["KPI", "Pending Payouts", "", String(totalPendingPayouts), `Total ₹${combinedPayoutsTotal} | Paid ₹${settledPayouts}`].join(","),
      ["KPI", "GST, TCS & TDS Tax", "", String(taxTotal), `Net Payable ₹${netTaxPayable}`].join(","),
      ["KPI", "Paid Refunds", String(refundsCount), String(paidRefunds), ""].join(","),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `QuickPress_Dashboard_${scopeLabel}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Exported Dashboard CSV");
  };

  const openKpiPage = (key: DashboardKpiKey) => {
    void navigate({
      to: "/dashboard/$kpiKey" as any,
      params: { kpiKey: key } as any,
      search: {
        timeframe: hasCustomDates ? "all" : dateFilter,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        city: cityFilter !== "all" ? cityFilter : undefined,
        paymentMode: paymentMode !== "all" ? paymentMode : undefined,
      } as any,
    });
  };

  const kpiMetaByKey = useMemo(() => {
    const map: Record<string, (typeof DASHBOARD_KPI_LIST)[number]> = {};
    for (const item of DASHBOARD_KPI_LIST) map[item.key] = item;
    return map;
  }, []);

  const currentFullDate = new Date().toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const revDelta = data?.revenueTrend?.changePct ?? 0;
  const ordDelta = data?.ordersTrend?.changePct ?? 0;

  return (
    <AdminShell
      title="Executive Dashboard"
      subtitle="Operations, Revenue & Dispatch Health"
    >
      <div className="space-y-4">
        {/* =========================================================================
            ROW 0: EYRIS GREETING HEADER + SINGLE-LINE OPERATIONAL FILTER BAR
        ========================================================================= */}
        <PageHeaderBar
          title={`Hey, ${adminFirstName}`}
          dateLabel={currentFullDate}
          actions={
            <div className="flex items-center gap-2">
              <div className="inline-flex items-center gap-2 h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5">
                <span className="text-xs font-medium text-[#717680]">Comparison:</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={comparisonOn}
                  onClick={() => setComparisonOn((p) => !p)}
                  className={`relative inline-flex h-4 w-8 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                    comparisonOn ? "bg-[#286cf0]" : "bg-[#e5e5e5]"
                  }`}
                >
                  <span
                    className={`inline-block size-3 transform rounded-full bg-white shadow transition-transform ${
                      comparisonOn ? "translate-x-4" : "translate-x-0.5"
                    }`}
                  />
                </button>
              </div>

              <button
                type="button"
                onClick={handleRefresh}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                title="Refresh live data"
              >
                <RefreshCw
                  className={`size-3.5 ${
                    summaryQuery.isFetching || finSummaryQuery.isFetching || isRefreshing
                      ? "animate-spin text-[#286cf0]"
                      : ""
                  }`}
                />
                <span>Refresh</span>
              </button>

              <button
                type="button"
                onClick={handleExportDashboardCsv}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#286cf0] hover:bg-[#1f56c0] px-3 text-xs font-medium text-white cursor-pointer transition-colors"
              >
                <Download className="size-3.5" />
                <span>Export CSV</span>
              </button>
            </div>
          }
        />

        <ScopedFilterBar
          singleLine
          showReset={
            dateFilter !== "all" ||
            hasCustomDates ||
            cityFilter !== "all" ||
            serviceFilter !== "all" ||
            paymentMode !== "all"
          }
          onReset={() => {
            setDateFilter("all");
            setDateFrom("");
            setDateTo("");
            setCityFilter("all");
            setServiceFilter("all");
            setPaymentMode("all");
            setChartWindow("all");
          }}
        >
          {/* Timeframe Switcher */}
          <div className="flex items-center rounded-lg border border-[#e5e5e5] bg-[#f5f5f5] p-0.5 shrink-0">
            {(
              [
                { value: "today", label: "Today" },
                { value: "yesterday", label: "Yesterday" },
                { value: "7d", label: "7D" },
                { value: "30d", label: "30D" },
                { value: "this_month", label: "Month" },
                { value: "all", label: "All" },
              ] as Array<{ value: TimeframeOption; label: string }>
            ).map((pill) => {
              const active = !hasCustomDates && dateFilter === pill.value;
              return (
                <button
                  key={pill.value}
                  type="button"
                  onClick={() => {
                    setDateFrom("");
                    setDateTo("");
                    setDateFilter(pill.value);
                    if (pill.value === "30d" || pill.value === "this_month") setChartWindow("30d");
                    else if (pill.value === "all") setChartWindow("all");
                    else setChartWindow("7d");
                  }}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? "bg-white text-[#171717] shadow-2xs"
                      : "text-[#717680] hover:text-[#171717]"
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          <DateRangeControl
            dateFrom={dateFrom}
            dateTo={dateTo}
            onApply={(f, t) => {
              setDateFrom(f);
              setDateTo(t);
            }}
            onClear={() => {
              setDateFrom("");
              setDateTo("");
            }}
          />

          <div className="flex items-center gap-1.5 ml-auto shrink-0">
            <div className="flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5">
              <MapPin className="size-3.5 text-[#717680] shrink-0" />
              <select
                value={cityFilter}
                onChange={(e) => setCityFilter(e.target.value)}
                aria-label="City"
                className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
              >
                <option value="all">All Cities</option>
                {availableCities.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5">
              <SlidersHorizontal className="size-3.5 text-[#717680] shrink-0" />
              <select
                value={serviceFilter}
                onChange={(e) => setServiceFilter(e.target.value)}
                aria-label="Service"
                className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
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

            <div className="flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5">
              <CreditCard className="size-3.5 text-[#717680] shrink-0" />
              <select
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value as PaymentModeOption)}
                aria-label="Payment"
                className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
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
            CONDITIONAL TRIAGE ALERTS (ONLY WHEN INCIDENTS EXIST)
        ========================================================================= */}
        {activeAlerts.length > 0 && (
          <div className="rounded-lg border border-[#eb4137]/30 bg-[#eb4137]/[0.04] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#eb4137]/20">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#eb4137]">
                <AlertTriangle className="size-4 shrink-0" />
                <span>Action Required ({activeAlerts.length})</span>
              </div>
              <button
                type="button"
                onClick={markAllAlertsRead}
                className="text-xs font-medium text-[#171717] hover:underline cursor-pointer"
              >
                Acknowledge all
              </button>
            </div>
            <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {activeAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#e5e5e5] bg-white px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#171717] truncate">{alert.title}</p>
                    <p className="text-[11px] text-[#717680] truncate">{alert.description}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => navigate({ to: alert.actionRoute })}
                      className="rounded-md bg-[#286cf0] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#1f56c0] cursor-pointer"
                    >
                      {alert.actionText}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => toggleAlertRead(alert.id, e)}
                      className="rounded-md p-1 text-[#717680] hover:bg-[#f5f5f5] cursor-pointer"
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
            ROW 1: 4 PRIMARY EYRIS DOUBLE-LAYERED KPI CARDS + 5 SECONDARY CARDS
        ========================================================================= */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {(() => {
            const Icon = kpiMetaByKey["revenue"]!.icon;
            return (
              <TappableKpiTile
                label="Realized Revenue (GMV)"
                value={<AnimatedCounter value={realizedRevenue} format="inr" />}
                icon={<Icon className="size-5" />}
                deltaPct={data?.revenueTrend ? revDelta : undefined}
                comparisonLabel={`AOV ${currency(averageOrderValue)}`}
                showComparison={comparisonOn}
                subtext={data?.revenueTrend ? undefined : <span>AOV {currency(averageOrderValue)}</span>}
                onClick={() => openKpiPage("revenue")}
              />
            );
          })()}

          {(() => {
            const Icon = kpiMetaByKey["profit"]!.icon;
            return (
              <TappableKpiTile
                label="Net Business Profit"
                value={<AnimatedCounter value={netProfit} format="inr" />}
                tone={netProfit < 0 ? "danger" : "default"}
                icon={<Icon className="size-5" />}
                deltaPct={profitMarginPct}
                comparisonLabel={`Comm ${currency(data?.platformCommission)}`}
                showComparison={comparisonOn}
                onClick={() => openKpiPage("profit")}
              />
            );
          })()}

          {(() => {
            const Icon = kpiMetaByKey["orders"]!.icon;
            return (
              <TappableKpiTile
                label="Orders & Fulfillment"
                value={<AnimatedCounter value={totalOrdersScoped} format="number" />}
                icon={<Icon className="size-5" />}
                deltaPct={data?.ordersTrend ? ordDelta : fulfillmentRate}
                comparisonLabel={`${count(deliveredScoped)} delivered (${fulfillmentRate}%)`}
                showComparison={comparisonOn}
                onClick={() => openKpiPage("orders")}
              />
            );
          })()}

          {(() => {
            const Icon = kpiMetaByKey["payouts"]!.icon;
            return (
              <TappableKpiTile
                label="Pending Payouts & Settlements"
                value={<AnimatedCounter value={totalPendingPayouts} format="inr" />}
                icon={<Icon className="size-5" />}
                showComparison={comparisonOn}
                subtext={
                  <>
                    <span>Total {currency(combinedPayoutsTotal)}</span>
                    <span className="text-[#00a85b] font-semibold">Paid {currency(settledPayouts)}</span>
                  </>
                }
                onClick={() => openKpiPage("payouts")}
              />
            );
          })()}
        </div>

        {/* Remaining 5 Tappable Reconciled Eyris KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <TappableKpiTile
            label="Total Money Received"
            value={<AnimatedCounter value={receivedTotal} format="inr" />}
            icon={(() => {
              const Icon = kpiMetaByKey["received"]!.icon;
              return <Icon className="size-5" />;
            })()}
            showComparison={comparisonOn}
            subtext={
              <>
                <span>UPI {currency(bankUpiIn + walletIn)}</span>
                <span>Due {currency(pendingReceivables)}</span>
              </>
            }
            onClick={() => openKpiPage("received")}
          />

          <TappableKpiTile
            label="Cash & Bank Liquidity"
            value={<AnimatedCounter value={cashAndBankTotal} format="inr" />}
            icon={(() => {
              const Icon = kpiMetaByKey["cash_bank"]!.icon;
              return <Icon className="size-5" />;
            })()}
            showComparison={comparisonOn}
            subtext={
              <>
                <span>Bank {currency(bankEscrowTotal)}</span>
                <span>Cash {currency(cashInHand)}</span>
              </>
            }
            onClick={() => openKpiPage("cash_bank")}
          />

          <TappableKpiTile
            label="Captains & Stores Ready"
            value={`${onlineRiders} / ${count(totalRiders)}`}
            icon={(() => {
              const Icon = kpiMetaByKey["fleet_stores"]!.icon;
              return <Icon className="size-5" />;
            })()}
            showComparison={comparisonOn}
            subtext={
              <>
                <span>{availableRiders} Free · {busyRiders} Busy</span>
                <span>{activePartners} Open</span>
              </>
            }
            onClick={() => openKpiPage("fleet_stores")}
          />

          <TappableKpiTile
            label="GST, TCS & TDS Statutory"
            value={<AnimatedCounter value={taxTotal} format="inr" />}
            icon={(() => {
              const Icon = kpiMetaByKey["tax"]!.icon;
              return <Icon className="size-5" />;
            })()}
            showComparison={comparisonOn}
            subtext={
              <>
                <span>Payable {currency(netTaxPayable)}</span>
                <span>Challan {currency(challansPaid)}</span>
              </>
            }
            onClick={() => openKpiPage("tax")}
          />

          <TappableKpiTile
            label="Paid Refunds & Discounts"
            value={<AnimatedCounter value={paidRefunds} format="inr" />}
            tone={paidRefunds > 0 ? "danger" : "default"}
            icon={(() => {
              const Icon = kpiMetaByKey["refund"]!.icon;
              return <Icon className="size-5" />;
            })()}
            showComparison={comparisonOn}
            subtext={
              <>
                <span>{count(refundsCount)} refunded</span>
                <span className="text-[#286cf0] font-medium">Audit →</span>
              </>
            }
            onClick={() => openKpiPage("refund")}
          />
        </div>

        {/* =========================================================================
            ROW 2: REVENUE & ORDERS (2/3) + TOP SELLING CATEGORIES (1/3)
        ========================================================================= */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <PanelCard
            className="xl:col-span-2"
            title="Revenue & Orders"
            actions={
              <div className="flex rounded-lg border border-[#d5d7da] bg-white p-0.5 text-xs font-medium">
                {(["7d", "30d", "all"] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setChartWindow(w)}
                    className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
                      chartWindow === w
                        ? "bg-[#286cf0] text-white"
                        : "text-[#717680] hover:text-[#171717]"
                    }`}
                  >
                    {w === "7d" ? "7D" : w === "30d" ? "30D" : "All"}
                  </button>
                ))}
              </div>
            }
          >
            {/* Metric Row separated by Eyris vertical divider */}
            <div className="mb-4 flex flex-wrap items-center gap-8">
              <div>
                <p className="text-[14px] font-normal text-[#717680]">Total Revenue</p>
                <div className="mt-1 flex items-center gap-2">
                  <span className="text-[20px] font-semibold leading-7 text-[#171717] tabular-nums">
                    {currency(realizedRevenue)}
                  </span>
                  {comparisonOn ? (
                    <span
                      className={`inline-flex items-center gap-0.5 rounded-[6px] px-2 py-0.5 text-[12px] font-semibold ${
                        revDelta >= 0
                          ? "bg-[#05eb7624] text-[#00a85b]"
                          : "bg-[#eb41371a] text-[#eb4137]"
                      }`}
                    >
                      {revDelta >= 0 ? (
                        <ArrowUpRight className="size-3" />
                      ) : (
                        <ArrowDownRight className="size-3" />
                      )}
                      {revDelta > 0 ? `+${revDelta}%` : `${revDelta}%`}
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="hidden sm:block h-12 w-px bg-[#e5e5e5]" />

              <div>
                <p className="text-[14px] font-normal text-[#717680]">Total Orders</p>
                <div className="mt-1 flex items-center gap-2">
                  <span className="text-[20px] font-semibold leading-7 text-[#171717] tabular-nums">
                    {count(totalOrdersScoped)}
                  </span>
                  {comparisonOn ? (
                    <span
                      className={`inline-flex items-center gap-0.5 rounded-[6px] px-2 py-0.5 text-[12px] font-semibold ${
                        ordDelta >= 0
                          ? "bg-[#05eb7624] text-[#00a85b]"
                          : "bg-[#eb41371a] text-[#eb4137]"
                      }`}
                    >
                      {ordDelta >= 0 ? (
                        <ArrowUpRight className="size-3" />
                      ) : (
                        <ArrowDownRight className="size-3" />
                      )}
                      {ordDelta > 0 ? `+${ordDelta}%` : `${ordDelta}%`}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            <EyrisRevenueOrdersChart
              data={chronologicalDayWise}
              loading={finTrendQuery.isLoading}
            />
          </PanelCard>

          <PanelCard
            className="xl:col-span-1"
            title="Top Selling Services"
            actions={
              <div className="flex rounded-lg border border-[#d5d7da] bg-white p-0.5 text-[11px] font-medium">
                {(["category", "city"] as const).map((dim) => (
                  <button
                    key={dim}
                    type="button"
                    onClick={() => setDonutDim(dim)}
                    className={`rounded-md px-2 py-1 capitalize cursor-pointer ${
                      donutDim === dim ? "bg-[#286cf0] text-white" : "text-[#717680]"
                    }`}
                  >
                    {dim}
                  </button>
                ))}
              </div>
            }
          >
            <EyrisCategoryDonutChart
              data={donutRows}
              loading={summaryQuery.isLoading || finSummaryQuery.isLoading}
            />

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#e5e5e5] text-[12px] font-semibold uppercase tracking-wide text-[#717680]">
                    <th className="py-2 pr-2">{donutDim === "city" ? "CITY" : "SERVICE"}</th>
                    <th className="py-2 px-2 text-right">ORDERS</th>
                    <th className="py-2 pl-2 text-right">REVENUE</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5] text-[14px]">
                  {donutRows.map((row, idx) => (
                    <tr key={row.label} className="h-[38px]">
                      <td className="py-2 pr-2 font-medium text-[#717680]">
                        <span className="inline-flex items-center gap-2">
                          <span
                            className="size-3 rounded-full shrink-0"
                            style={{
                              backgroundColor:
                                EYRIS_CHART_PALETTE[idx % EYRIS_CHART_PALETTE.length],
                            }}
                          />
                          <span className="truncate max-w-[140px]">{row.label}</span>
                        </span>
                      </td>
                      <td className="py-2 px-2 text-right font-medium text-[#171717] tabular-nums">
                        {count(row.count)}
                      </td>
                      <td className="py-2 pl-2 text-right font-medium text-[#171717] tabular-nums">
                        {currency(row.value)}
                      </td>
                    </tr>
                  ))}
                  {donutRows.length === 0 && (
                    <tr>
                      <td colSpan={3} className="py-6 text-center text-xs text-[#717680]">
                        No sales breakdown records in scope.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </PanelCard>
        </div>

        {/* =========================================================================
            ROW 3: 3 EQUAL EYRIS CHART CARDS
            1. Average Order Value (Stacked Bar)
            2. Collections Trajectory (Dual Line)
            3. Fulfillment & Payment Mix (Green Capsule Sparkline + Channel List)
        ========================================================================= */}
        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
          {/* Card 1: Average Order Value (Stacked Bar) */}
          <PanelCard title="Average Order Value">
            <div className="mb-3 space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-[20px] font-semibold leading-7 text-[#171717] tabular-nums">
                  {currency(averageOrderValue)}
                </span>
                {comparisonOn ? (
                  <span className="inline-flex items-center gap-0.5 rounded-[6px] bg-[#05eb7624] px-2 py-0.5 text-[12px] font-semibold text-[#00a85b]">
                    <ArrowUpRight className="size-3" />
                    {fulfillmentRate}% Fulfilled
                  </span>
                ) : null}
              </div>
            </div>
            <EyrisStackedBarChart
              data={chronologicalDayWise}
              loading={finTrendQuery.isLoading}
            />
          </PanelCard>

          {/* Card 2: Revenue vs Collection Trajectory */}
          <PanelCard title="Collections & Cashflow">
            <div className="mb-3 flex flex-wrap items-center gap-6">
              <div>
                <p className="text-[14px] font-normal text-[#717680]">Online / UPI</p>
                <div className="mt-1 flex items-center gap-2">
                  <span className="text-[20px] font-semibold text-[#171717] tabular-nums">
                    {currency(bankUpiIn + walletIn)}
                  </span>
                  {comparisonOn ? (
                    <span className="rounded-[6px] bg-[#05eb7624] px-2 py-0.5 text-[12px] font-semibold text-[#00a85b]">
                      {onlinePct + walletPct}%
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="h-12 w-px bg-[#e5e5e5]" />
              <div>
                <p className="text-[14px] font-normal text-[#717680]">COD Cash</p>
                <div className="mt-1 flex items-center gap-2">
                  <span className="text-[20px] font-semibold text-[#171717] tabular-nums">
                    {currency(codIn)}
                  </span>
                  {comparisonOn ? (
                    <span className="rounded-[6px] bg-[#eb41371a] px-2 py-0.5 text-[12px] font-semibold text-[#eb4137]">
                      {codPct}%
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            <EyrisSegmentationLineChart
              data={chronologicalDayWise}
              loading={finTrendQuery.isLoading}
            />
          </PanelCard>

          {/* Card 3: Order Velocity & Payment Channels (Capsule Sparkline) */}
          <PanelCard title="Order Velocity & Channels">
            <div className="mb-3 flex flex-wrap items-center gap-6">
              <div>
                <p className="text-[14px] font-normal text-[#717680]">Delivered</p>
                <div className="mt-1 flex items-center gap-2">
                  <span className="text-[20px] font-semibold text-[#171717] tabular-nums">
                    {count(deliveredScoped)}
                  </span>
                  {comparisonOn ? (
                    <span className="rounded-[6px] bg-[#05eb7624] px-2 py-0.5 text-[12px] font-semibold text-[#00a85b]">
                      ↑ {fulfillmentRate}%
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="h-12 w-px bg-[#e5e5e5]" />
              <div>
                <p className="text-[14px] font-normal text-[#717680]">Collected Ratio</p>
                <div className="mt-1 flex items-center gap-2">
                  <span className="text-[20px] font-semibold text-[#171717] tabular-nums">
                    {collectionRatePct}%
                  </span>
                  {comparisonOn ? (
                    <span className="rounded-[6px] bg-[#05eb7624] px-2 py-0.5 text-[12px] font-semibold text-[#00a85b]">
                      {count(data?.liveOrders)} Live
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            <EyrisCapsuleSparkline
              data={chronologicalDayWise}
              loading={finTrendQuery.isLoading}
            />

            <div className="mt-4 space-y-2 text-[14px]">
              {[
                { label: "UPI & Razorpay", value: currency(bankUpiIn), note: `${onlinePct}%`, good: true },
                { label: "COD Cash Float", value: currency(codIn), note: `${codPct}%`, good: true },
                { label: "QuickPress Wallet", value: currency(walletIn), note: `${walletPct}%`, good: true },
                { label: "Pending Receivables", value: currency(pendingReceivables), note: pendingReceivables > 0 ? "Due" : "Clear", good: pendingReceivables <= 0 },
              ].map((ch) => (
                <div key={ch.label} className="flex items-center justify-between gap-2">
                  <span className="text-[#717680]">{ch.label}</span>
                  <div className="flex items-center gap-3 tabular-nums">
                    <span className="font-medium text-[#171717]">{ch.value}</span>
                    <span
                      className={`text-[12px] font-semibold ${
                        ch.good ? "text-[#00a85b]" : "text-[#eb4137]"
                      }`}
                    >
                      {ch.note}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </PanelCard>
        </div>

        {/* =========================================================================
            ROW 4: ORDER LIFECYCLE PIPELINE + TWO-LEG TELEMETRY
        ========================================================================= */}
        <PanelCard
          title="Order Lifecycle Pipeline"
          description="Mutually-exclusive stage distribution (Click any stage to filter Orders)"
          icon={<Layers className="size-4" />}
          actions={
            <button
              type="button"
              onClick={() => void navigate({ to: adminRoutes.orders })}
              className="inline-flex items-center gap-1 text-[13px] font-medium text-[#286cf0] hover:underline cursor-pointer"
            >
              <span>Open Orders Board</span>
              <ArrowRight className="size-3.5" />
            </button>
          }
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-11">
              {(data?.pipeline || []).map((stage, idx) => {
                const stageId = resolveStageId(stage, idx);
                const countVal = Number(stage.count || 0);
                const hasItems = countVal > 0;

                return (
                  <button
                    key={stage.id || stageId}
                    type="button"
                    onClick={() =>
                      void navigate({
                        to: adminRoutes.orders,
                        search: {
                          stage: stageId,
                          date: hasCustomDates ? "all" : dateFilter,
                          city: cityFilter !== "all" ? cityFilter : undefined,
                        } as any,
                      })
                    }
                    className={`group flex flex-col items-center justify-between rounded-lg border p-2.5 text-center transition-colors cursor-pointer ${
                      hasItems
                        ? "border-[#d5d7da] bg-white hover:border-[#286cf0]"
                        : "border-[#e5e5e5] bg-[#fafafa] hover:bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between w-full mb-1">
                      <span className="text-[10px] font-mono text-[#717680]">#{stageId}</span>
                      <span className={`size-2 rounded-full ${getPipelineDotColor(stageId, hasItems)}`} />
                    </div>
                    <AnimatedCounter
                      value={countVal}
                      className={`text-lg font-semibold tabular-nums ${
                        hasItems ? "text-[#171717]" : "text-[#717680]"
                      }`}
                    />
                    <span className="mt-1 text-[11px] font-medium text-[#717680] leading-tight line-clamp-2 min-h-[28px] flex items-center justify-center">
                      {stage.label}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {[
                { code: "Leg 1", title: "Customer → Store Pickup", metrics: twoRide.ride1 },
                { code: "Leg 2", title: "Store → Customer Delivery", metrics: twoRide.ride2 },
              ].map((leg) => {
                const issues = leg.metrics.timeout + leg.metrics.rejected + leg.metrics.noRider;
                return (
                  <div
                    key={leg.code}
                    className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="flex size-8 items-center justify-center rounded-lg border border-[#d5d7da] bg-white text-[#171717]">
                        <Navigation className="size-4" />
                      </span>
                      <div>
                        <p className="text-[13px] font-semibold text-[#171717]">
                          {leg.code}: {leg.title}
                        </p>
                        <p className="text-[12px] text-[#717680]">
                          Searching {leg.metrics.searching} · Offers Sent {leg.metrics.offerSent}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-5 text-xs tabular-nums">
                      <div className="text-right">
                        <p className="text-[11px] font-medium text-[#717680]">Assigned</p>
                        <p className="font-semibold text-[#00a85b]">{leg.metrics.assigned}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-[11px] font-medium text-[#717680]">Issues</p>
                        <p className={`font-semibold ${issues > 0 ? "text-[#eb4137]" : "text-[#717680]"}`}>
                          {issues}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </PanelCard>

        {/* =========================================================================
            ROW 5: EYRIS TABLE SECTION — RECENT ORDERS & TOP STORES / CITIES / CAPTAINS
        ========================================================================= */}
        <div className="rounded-lg border border-[#e5e5e5] bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 border-b border-[#e5e5e5]">
            <h5 className="text-[18px] font-semibold leading-7 text-[#171717]">
              {bottomTab === "orders"
                ? "Recent Platform Orders"
                : bottomTab === "stores"
                ? "Top Performing Partner Stores"
                : bottomTab === "cities"
                ? "City Territory Breakdown"
                : "Top Performing Captains"}
            </h5>

            <div className="flex rounded-lg border border-[#d5d7da] bg-white p-0.5 text-xs font-medium">
              {(
                [
                  { id: "orders", label: "Recent Orders" },
                  { id: "stores", label: "Top Stores" },
                  { id: "cities", label: "Cities" },
                  { id: "captains", label: "Captains" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setBottomTab(t.id)}
                  className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
                    bottomTab === t.id
                      ? "bg-[#286cf0] text-white"
                      : "text-[#717680] hover:text-[#171717]"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {bottomTab === "orders" && (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="h-[40.5px] bg-[#fafafa] border-b border-[#e5e5e5] text-[12px] font-semibold uppercase tracking-[0.05em] text-[#717680]">
                    <th className="py-3 px-6">ORDER</th>
                    <th className="py-3 px-6">CUSTOMER</th>
                    <th className="py-3 px-6">STORE PARTNER</th>
                    <th className="py-3 px-6 text-right">AMOUNT</th>
                    <th className="py-3 px-6 text-right">STATUS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5] text-[14px]">
                  {(latestOrdersQuery.data || []).slice(0, 8).map((o) => {
                    const stLabel = o.statusLabel || o.status || "Placed";
                    return (
                      <tr
                        key={o.id}
                        onClick={() =>
                          void navigate({
                            to: "/orders/$orderId" as any,
                            params: { orderId: o.code || o.id } as any,
                          })
                        }
                        className="h-[64px] hover:bg-black/[0.016] transition-colors cursor-pointer"
                      >
                        <td className="py-3 px-6">
                          <div className="flex items-center gap-3">
                            <span className="flex size-8 items-center justify-center rounded-lg border border-[#d5d7da] bg-white text-[11px] font-mono font-semibold text-[#171717] shrink-0">
                              #
                            </span>
                            <div>
                              <p className="font-semibold text-[#171717]">#{o.code || o.id}</p>
                              <p className="text-[12px] text-[#717680]">
                                {String(o.paymentMode || "cod").toUpperCase()}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-6">
                          <p className="font-medium text-[#171717] truncate max-w-[200px]">
                            {o.customer}
                          </p>
                          <p className="text-[12px] text-[#717680] truncate">{o.city || "—"}</p>
                        </td>
                        <td className="py-3 px-6">
                          <p className="font-medium text-[#171717] truncate max-w-[220px]">
                            {o.partner || "QuickPress Hub"}
                          </p>
                          <p className="text-[12px] text-[#717680] truncate">
                            {o.rider || "Unassigned"}
                          </p>
                        </td>
                        <td className="py-3 px-6 text-right font-semibold text-[#171717] tabular-nums">
                          {currency(o.amount)}
                        </td>
                        <td className="py-3 px-6 text-right">
                          <span className="inline-flex h-[22px] items-center gap-1.5 rounded-[6px] border border-[#d5d7da] bg-transparent px-2 text-[12px] font-semibold text-[#171717]">
                            <span className={`size-2 rounded-full ${getStatusDotColor(stLabel)}`} />
                            <span>{stLabel}</span>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                  {(latestOrdersQuery.data || []).length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-xs text-[#717680]">
                        No recent orders available.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {bottomTab === "stores" && (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="h-[40.5px] bg-[#fafafa] border-b border-[#e5e5e5] text-[12px] font-semibold uppercase tracking-[0.05em] text-[#717680]">
                    <th className="py-3 px-6">PARTNER STORE</th>
                    <th className="py-3 px-6">CITY</th>
                    <th className="py-3 px-6 text-right">ORDERS</th>
                    <th className="py-3 px-6 text-right">REVENUE</th>
                    <th className="py-3 px-6 text-right">RATING</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5] text-[14px]">
                  {(data?.topPartners || []).slice(0, 6).map((partner, idx) => (
                    <tr
                      key={partner.id}
                      onClick={() =>
                        void navigate({
                          to: "/partners/$partnerId" as any,
                          params: { partnerId: partner.id } as any,
                        })
                      }
                      className="h-[64px] hover:bg-black/[0.016] transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-6">
                        <div className="flex items-center gap-3">
                          <span className="flex size-8 items-center justify-center rounded-lg border border-[#d5d7da] bg-white text-xs font-semibold text-[#171717]">
                            {idx + 1}
                          </span>
                          <span className="font-semibold text-[#171717]">{partner.name}</span>
                        </div>
                      </td>
                      <td className="py-3 px-6 text-[#717680]">{partner.city}</td>
                      <td className="py-3 px-6 text-right font-medium text-[#171717] tabular-nums">
                        {partner.orders}
                      </td>
                      <td className="py-3 px-6 text-right font-semibold text-[#00a85b] tabular-nums">
                        {currency(partner.revenue)}
                      </td>
                      <td className="py-3 px-6 text-right">
                        <span className="inline-flex h-[22px] items-center gap-1 rounded-[6px] border border-[#d5d7da] px-2 text-[12px] font-semibold text-[#171717]">
                          <Star className="size-3 text-[#f59e0b] fill-[#f59e0b]" />
                          <span>{partner.rating}</span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {bottomTab === "cities" && (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="h-[40.5px] bg-[#fafafa] border-b border-[#e5e5e5] text-[12px] font-semibold uppercase tracking-[0.05em] text-[#717680]">
                    <th className="py-3 px-6">CITY</th>
                    <th className="py-3 px-6 text-right">ORDERS</th>
                    <th className="py-3 px-6 text-right">REVENUE</th>
                    <th className="py-3 px-6 text-right">FLEET / STORES</th>
                    <th className="py-3 px-6 text-right">SLA STATUS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5] text-[14px]">
                  {(data?.cityBreakdown || []).map((c) => {
                    const finCity = (finData?.cityWise || []).find(
                      (fc) => fc.city.toLowerCase() === (c.city || "").toLowerCase()
                    );
                    return (
                      <tr
                        key={c.city}
                        onClick={() => void navigate({ to: adminRoutes.cities })}
                        className="h-[64px] hover:bg-black/[0.016] transition-colors cursor-pointer"
                      >
                        <td className="py-3 px-6">
                          <p className="font-semibold text-[#171717]">{c.city}</p>
                          <p className="text-[12px] text-[#717680]">Top: {c.topService || "Steam Iron"}</p>
                        </td>
                        <td className="py-3 px-6 text-right font-medium text-[#171717] tabular-nums">
                          {finCity?.orders ?? c.orders}
                        </td>
                        <td className="py-3 px-6 text-right font-semibold text-[#171717] tabular-nums">
                          {currency(finCity?.revenue ?? c.revenue)}
                        </td>
                        <td className="py-3 px-6 text-right text-[#717680] tabular-nums">
                          {c.activeRiders}R / {c.activePartners}S
                        </td>
                        <td className="py-3 px-6 text-right">
                          <span className="inline-flex h-[22px] items-center gap-1.5 rounded-[6px] border border-[#d5d7da] px-2 text-[12px] font-semibold text-[#171717]">
                            <span
                              className={`size-2 rounded-full ${
                                c.delayedOrders > 0 ? "bg-[#eb4137]" : "bg-[#00a85b]"
                              }`}
                            />
                            <span>{c.delayedOrders > 0 ? `${c.delayedOrders} Late` : "On Time"}</span>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {bottomTab === "captains" && (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="h-[40.5px] bg-[#fafafa] border-b border-[#e5e5e5] text-[12px] font-semibold uppercase tracking-[0.05em] text-[#717680]">
                    <th className="py-3 px-6">CAPTAIN</th>
                    <th className="py-3 px-6 text-right">ON-TIME RATE</th>
                    <th className="py-3 px-6 text-right">DELIVERIES</th>
                    <th className="py-3 px-6 text-right">RATING</th>
                    <th className="py-3 px-6 text-right">STATUS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5] text-[14px]">
                  {(data?.topRiders || []).slice(0, 6).map((rider, idx) => (
                    <tr
                      key={rider.id}
                      onClick={() =>
                        void navigate({
                          to: adminRoutes.riders,
                          search: { id: rider.id } as any,
                        })
                      }
                      className="h-[64px] hover:bg-black/[0.016] transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-6">
                        <div className="flex items-center gap-3">
                          <span className="flex size-8 items-center justify-center rounded-lg border border-[#d5d7da] bg-white text-xs font-semibold text-[#171717]">
                            {idx + 1}
                          </span>
                          <span className="font-semibold text-[#171717]">{rider.name}</span>
                        </div>
                      </td>
                      <td className="py-3 px-6 text-right font-medium text-[#171717] tabular-nums">
                        {rider.onTimeRate}
                      </td>
                      <td className="py-3 px-6 text-right font-semibold text-[#171717] tabular-nums">
                        {rider.deliveries} trips
                      </td>
                      <td className="py-3 px-6 text-right">
                        <span className="inline-flex h-[22px] items-center gap-1 rounded-[6px] border border-[#d5d7da] px-2 text-[12px] font-semibold text-[#171717]">
                          <Star className="size-3 text-[#f59e0b] fill-[#f59e0b]" />
                          <span>{rider.rating}</span>
                        </span>
                      </td>
                      <td className="py-3 px-6 text-right">
                        <span className="inline-flex h-[22px] items-center gap-1.5 rounded-[6px] border border-[#d5d7da] px-2 text-[12px] font-semibold text-[#171717]">
                          <span className="size-2 rounded-full bg-[#00a85b]" />
                          <span>Active</span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AdminShell>
  );
}

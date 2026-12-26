import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Calendar,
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
  AdaptiveDistributionChart,
  FinancialPerformanceChart,
  OrdersBarChart,
  RevenueAreaChart,
} from "../components/AdminCharts";
import { StatusPill } from "../components/AdminUI";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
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
type BottomRightTab = "distribution" | "cities" | "stores" | "captains";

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

function getPipelineStageStyle(stageId: number, hasItems: boolean) {
  if (!hasItems) {
    return {
      card: "bg-card/60 border-border hover:bg-card hover:border-foreground/20",
      countText: "text-muted-foreground",
      dot: "bg-muted-foreground",
    };
  }
  if (stageId === 10) {
    return {
      card: "bg-linear-to-b from-rose-50/80 to-white border-rose-300 hover:border-rose-500 shadow-2xs",
      countText: "text-rose-700",
      dot: "bg-rose-500",
    };
  }
  if (stageId === 11) {
    return {
      card: "bg-linear-to-b from-amber-50/80 to-white border-amber-300 hover:border-amber-500 shadow-2xs",
      countText: "text-amber-700",
      dot: "bg-amber-500",
    };
  }
  if (stageId === 9) {
    return {
      card: "bg-linear-to-b from-emerald-50/80 to-white border-emerald-300 hover:border-emerald-500 shadow-2xs",
      countText: "text-emerald-700",
      dot: "bg-emerald-500",
    };
  }
  if (stageId === 7 || stageId === 8) {
    return {
      card: "bg-linear-to-b from-blue-50/80 to-white border-blue-300 hover:border-blue-500 shadow-2xs",
      countText: "text-blue-700",
      dot: "bg-emerald-500",
    };
  }
  if (stageId >= 4 && stageId <= 6) {
    return {
      card: "bg-linear-to-b from-purple-50/80 to-white border-purple-300 hover:border-purple-500 shadow-2xs",
      countText: "text-purple-700",
      dot: "bg-emerald-500",
    };
  }
  return {
    card: "bg-linear-to-b from-sky-50/80 to-white border-sky-300 hover:border-sky-500 shadow-2xs",
    countText: "text-sky-700",
    dot: "bg-emerald-500",
  };
}

export function DashboardPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [dateFilter, setDateFilter] = useState<TimeframeOption>("today");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [datesPopoverOpen, setDatesPopoverOpen] = useState(false);
  const datesPopoverRef = useRef<HTMLDivElement | null>(null);

  const [cityFilter, setCityFilter] = useState<string>("all");
  const [serviceFilter, setServiceFilter] = useState<string>("all");
  const [paymentMode, setPaymentMode] = useState<PaymentModeOption>("all");

  const [chartWindow, setChartWindow] = useState<"7d" | "30d" | "all">("7d");
  const [financeChartMode, setFinanceChartMode] = useState<
    "rev_profit" | "collections" | "payout_split"
  >("rev_profit");

  const [bottomTab, setBottomTab] = useState<BottomRightTab>("distribution");
  const [distChartMode, setDistChartMode] = useState<"bar" | "ring">("ring");
  const [distDimension, setDistDimension] = useState<"category" | "city">("category");

  const [acknowledgedAlerts, setAcknowledgedAlerts] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem("qp_dashboard_read_alerts");
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    if (!datesPopoverOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (datesPopoverRef.current && !datesPopoverRef.current.contains(e.target as Node)) {
        setDatesPopoverOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [datesPopoverOpen]);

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
    queryKey: [
      "admin",
      "dashboard",
      "summary",
      dateFilter,
      dateFrom,
      dateTo,
      cityFilter,
      serviceFilter,
    ],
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

  // Financial & Operational KPIs (9 Executive Cards)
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
  const discountBurn = Number(finKpis?.discount?.amount ?? 0);

  // Payment Mix Ratio
  const mixTotal = Math.max(1, bankUpiIn + codIn + walletIn);
  const onlinePct = Math.round((bankUpiIn / mixTotal) * 100);
  const codPct = Math.round((codIn / mixTotal) * 100);
  const walletPct = Math.max(0, 100 - onlinePct - codPct);

  const chronologicalDayWise = useMemo(() => {
    const raw = finTrendQuery.data?.dayWise || [];
    return [...raw].sort((a, b) => a.date.localeCompare(b.date));
  }, [finTrendQuery.data?.dayWise]);

  const distributionData = useMemo(() => {
    if (distDimension === "city") {
      const finCities = finData?.cityWise || [];
      if (finCities.length > 0) {
        return finCities.map((c) => ({
          label: c.city,
          value: Math.round(Number(c.revenue || 0)),
          count: Number(c.orders || 0),
        }));
      }
      return (data?.cityBreakdown || []).map((c) => ({
        label: c.city,
        value: Math.round(Number(c.revenue || 0)),
        count: Number(c.orders || 0),
      }));
    }
    return (data?.categoryBreakdown || []).map((cat) => ({
      label: cat.category,
      value: Math.round(Number(cat.revenue || 0)),
      count: Number(cat.orders || 0),
    }));
  }, [distDimension, finData?.cityWise, data?.cityBreakdown, data?.categoryBreakdown]);

  const twoRide = data?.twoRideStatus || {
    ride1: {
      label: "Customer → Store Pickup",
      searching: 0,
      offerSent: 0,
      assigned: 0,
      timeout: 0,
      rejected: 0,
      noRider: 0,
    },
    ride2: {
      label: "Store → Customer Delivery",
      searching: 0,
      offerSent: 0,
      assigned: 0,
      timeout: 0,
      rejected: 0,
      noRider: 0,
    },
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
    setDatesPopoverOpen(false);
    toast.info("Dashboard filters reset to Today");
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
      ["KPI", "Partner & Captain Payouts", "", String(combinedPayoutsTotal), `Pending ₹${totalPendingPayouts}`].join(","),
      ["KPI", "GST, TCS & TDS Tax", "", String(taxTotal), `Net Payable ₹${netTaxPayable}`].join(","),
      ["KPI", "Paid Refunds", String(refundsCount), String(paidRefunds), `Discounts ₹${discountBurn}`].join(","),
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

  const currentDateStr = new Date().toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  const kpiMetaByKey = useMemo(() => {
    const map: Record<string, (typeof DASHBOARD_KPI_LIST)[number]> = {};
    for (const item of DASHBOARD_KPI_LIST) map[item.key] = item;
    return map;
  }, []);

  return (
    <AdminShell
      title="Executive Dashboard"
      subtitle={`One-view business health, financials & order lifecycle · ${currentDateStr}`}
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
            1. SINGLE-LINE UNIFIED BUSINESS FILTER TOOLBAR
        ========================================================================= */}
        <ScopedFilterBar
          singleLine
          showReset={isFiltered}
          onReset={resetFilters}
          resetLabel="Reset"
        >
          {/* Segmented Timeframe Control */}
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
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? "bg-primary text-primary-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground hover:bg-accent"
                  }`}
                >
                  {d.label}
                </button>
              );
            })}
          </div>

          {/* Compact Custom Date Range Popover Button */}
          <div ref={datesPopoverRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setDatesPopoverOpen((o) => !o)}
              className={`inline-flex items-center gap-1.5 h-8 rounded-xl border px-2.5 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                hasCustomDates
                  ? "border-primary bg-accent text-foreground"
                  : "border-input bg-background text-foreground hover:bg-accent"
              }`}
            >
              <Calendar className="size-3.5 text-muted-foreground shrink-0" />
              <span>
                {hasCustomDates
                  ? `${dateFrom ? dateFrom.slice(5) : "Start"} → ${dateTo ? dateTo.slice(5) : "End"}`
                  : "Dates"}
              </span>
            </button>

            {datesPopoverOpen && (
              <div className="absolute left-0 top-10 z-40 w-72 rounded-2xl border border-border bg-popover p-3.5 shadow-lg space-y-3">
                <p className="text-xs font-black text-foreground">Custom Date Range (IST)</p>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase text-muted-foreground">
                      From
                    </label>
                    <input
                      type="date"
                      value={dateFrom}
                      onChange={(e) => setDateFrom(e.target.value)}
                      className="h-8 w-full rounded-lg border border-input bg-background px-2 text-xs font-semibold text-foreground"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase text-muted-foreground">
                      To
                    </label>
                    <input
                      type="date"
                      value={dateTo}
                      onChange={(e) => setDateTo(e.target.value)}
                      className="h-8 w-full rounded-lg border border-input bg-background px-2 text-xs font-semibold text-foreground"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setDateFrom("");
                      setDateTo("");
                      setDatesPopoverOpen(false);
                    }}
                    className="text-xs font-bold text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    Clear Dates
                  </button>
                  <button
                    type="button"
                    onClick={() => setDatesPopoverOpen(false)}
                    className="h-7 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right Selectors pushed right on single horizontal row */}
          <div className="flex items-center gap-1.5 ml-auto shrink-0">
            <div className="flex items-center gap-1 h-8 rounded-xl border border-input bg-background px-2">
              <MapPin className="size-3.5 text-muted-foreground shrink-0" />
              <select
                value={cityFilter}
                onChange={(e) => setCityFilter(e.target.value)}
                aria-label="Filter by city"
                className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer max-w-[115px]"
              >
                <option value="all">All Cities</option>
                {availableCities.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1 h-8 rounded-xl border border-input bg-background px-2">
              <SlidersHorizontal className="size-3.5 text-muted-foreground shrink-0" />
              <select
                value={serviceFilter}
                onChange={(e) => setServiceFilter(e.target.value)}
                aria-label="Filter by service"
                className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer max-w-[115px]"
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

            <div className="flex items-center gap-1 h-8 rounded-xl border border-input bg-background px-2">
              <CreditCard className="size-3.5 text-muted-foreground shrink-0" />
              <select
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value as PaymentModeOption)}
                aria-label="Filter by payment mode"
                className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer max-w-[110px]"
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
            2. CONDITIONAL TRIAGE BAR (ONLY WHEN INCIDENTS EXIST)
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
            3. 9 EXECUTIVE KPI CARDS (3 x 3 GRID, ANIMATED COUNTERS, FULL KPI DRILLDOWN)
        ========================================================================= */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {/* 1. Realized Revenue */}
          {(() => {
            const Icon = kpiMetaByKey["revenue"]!.icon;
            return (
              <TappableKpiTile
                label="Realized Revenue (GMV)"
                value={<AnimatedCounter value={realizedRevenue} format="inr" />}
                tone="primary"
                icon={<Icon className="size-4" />}
                onClick={() => openKpiPage("revenue")}
                badge={
                  data?.revenueTrend ? (
                    <span
                      className={`inline-flex items-center gap-0.5 text-[11px] font-bold ${
                        data.revenueTrend.changePct >= 0 ? "text-emerald-700" : "text-destructive"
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
                      Avg Order <strong className="text-foreground">{currency(averageOrderValue)}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1 font-bold text-foreground">
                      <span>Open Details</span>
                      <ArrowRight className="size-3" />
                    </span>
                  </>
                }
              />
            );
          })()}

          {/* 2. Net Business Profit */}
          {(() => {
            const Icon = kpiMetaByKey["profit"]!.icon;
            return (
              <TappableKpiTile
                label="Net Business Profit"
                value={<AnimatedCounter value={netProfit} format="inr" />}
                tone={netProfit >= 0 ? "primary" : "danger"}
                icon={<Icon className="size-4" />}
                onClick={() => openKpiPage("profit")}
                subtext={
                  <>
                    <span>
                      Margin{" "}
                      <strong className={netProfit >= 0 ? "text-emerald-700" : "text-destructive"}>
                        {profitMarginPct}%
                      </strong>{" "}
                      · Comm {currency(data?.platformCommission)}
                    </span>
                    <span className="inline-flex items-center gap-1 font-bold text-foreground">
                      <span>Open Details</span>
                      <ArrowRight className="size-3" />
                    </span>
                  </>
                }
              />
            );
          })()}

          {/* 3. Total Money Received (NEW KPI #7) */}
          {(() => {
            const Icon = kpiMetaByKey["received"]!.icon;
            return (
              <TappableKpiTile
                label="Total Money Received"
                value={<AnimatedCounter value={receivedTotal} format="inr" />}
                icon={<Icon className="size-4" />}
                onClick={() => openKpiPage("received")}
                subtext={
                  <>
                    <span>
                      UPI <strong className="text-foreground">{currency(bankUpiIn + walletIn)}</strong> · Cash{" "}
                      <strong className="text-foreground">{currency(codIn)}</strong>
                    </span>
                    <span className="text-muted-foreground">
                      Due {currency(pendingReceivables)}
                    </span>
                  </>
                }
              />
            );
          })()}

          {/* 4. Cash & Bank Position */}
          {(() => {
            const Icon = kpiMetaByKey["cash_bank"]!.icon;
            return (
              <TappableKpiTile
                label="Cash & Bank Liquidity"
                value={<AnimatedCounter value={cashAndBankTotal} format="inr" />}
                icon={<Icon className="size-4" />}
                onClick={() => openKpiPage("cash_bank")}
                subtext={
                  <>
                    <span>
                      Bank/Escrow <strong className="text-foreground">{currency(bankEscrowTotal)}</strong>
                    </span>
                    <span>
                      Cash Float <strong className="text-foreground">{currency(cashInHand)}</strong>
                    </span>
                  </>
                }
              />
            );
          })()}

          {/* 5. Orders & Fulfillment */}
          {(() => {
            const Icon = kpiMetaByKey["orders"]!.icon;
            return (
              <TappableKpiTile
                label="Orders & Fulfillment"
                value={<AnimatedCounter value={totalOrdersScoped} format="number" />}
                icon={<Icon className="size-4" />}
                onClick={() => openKpiPage("orders")}
                badge={
                  data?.ordersTrend ? (
                    <span
                      className={`inline-flex items-center gap-0.5 text-[11px] font-bold ${
                        data.ordersTrend.changePct >= 0 ? "text-emerald-700" : "text-destructive"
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
                      Live <strong className="text-foreground">{count(data?.liveOrders)}</strong>
                    </span>
                  </>
                }
              />
            );
          })()}

          {/* 6. Captains & Stores Ready */}
          {(() => {
            const Icon = kpiMetaByKey["fleet_stores"]!.icon;
            return (
              <TappableKpiTile
                label="Captains & Stores Ready"
                value={
                  <span className="inline-flex items-baseline gap-1">
                    <AnimatedCounter value={onlineRiders} />
                    <span className="text-base font-bold text-muted-foreground">/ {count(totalRiders)}</span>
                  </span>
                }
                icon={<Icon className="size-4" />}
                onClick={() => openKpiPage("fleet_stores")}
                subtext={
                  <>
                    <span>
                      Free <strong className="text-emerald-700">{count(availableRiders)}</strong> · Busy{" "}
                      <strong className="text-foreground">{count(busyRiders)}</strong>
                    </span>
                    <span>
                      Stores Open <strong className="text-foreground">{count(activePartners)}</strong>
                    </span>
                  </>
                }
              />
            );
          })()}

          {/* 7. Partner & Captain Payouts */}
          {(() => {
            const Icon = kpiMetaByKey["payouts"]!.icon;
            return (
              <TappableKpiTile
                label="Partner & Captain Payouts"
                value={<AnimatedCounter value={combinedPayoutsTotal} format="inr" />}
                icon={<Icon className="size-4" />}
                onClick={() => openKpiPage("payouts")}
                subtext={
                  <>
                    <span>
                      Paid <strong className="text-emerald-700">{currency(settledPayouts)}</strong>
                    </span>
                    <span>
                      Pending <strong className="text-amber-700">{currency(totalPendingPayouts)}</strong>
                    </span>
                  </>
                }
              />
            );
          })()}

          {/* 8. GST, TCS & TDS Statutory (NEW KPI #8) */}
          {(() => {
            const Icon = kpiMetaByKey["tax"]!.icon;
            return (
              <TappableKpiTile
                label="GST, TCS & TDS Statutory"
                value={<AnimatedCounter value={taxTotal} format="inr" />}
                icon={<Icon className="size-4" />}
                onClick={() => openKpiPage("tax")}
                subtext={
                  <>
                    <span>
                      Net Payable <strong className="text-foreground">{currency(netTaxPayable)}</strong>
                    </span>
                    <span>
                      Challans <strong className="text-foreground">{currency(challansPaid)}</strong>
                    </span>
                  </>
                }
              />
            );
          })()}

          {/* 9. Paid Refunds & Discounts (NEW KPI #9) */}
          {(() => {
            const Icon = kpiMetaByKey["refund"]!.icon;
            return (
              <TappableKpiTile
                label="Paid Refunds & Discounts"
                value={<AnimatedCounter value={paidRefunds} format="inr" />}
                tone={paidRefunds > 0 ? "danger" : "default"}
                icon={<Icon className="size-4" />}
                onClick={() => openKpiPage("refund")}
                subtext={
                  <>
                    <span>
                      Refunded <strong className="text-foreground">{count(refundsCount)} orders</strong>
                    </span>
                    <span>
                      Discounts <strong className="text-foreground">{currency(discountBurn)}</strong>
                    </span>
                  </>
                }
              />
            );
          })()}
        </div>

        {/* =========================================================================
            4. 11-STAGE COLOR-CODED ORDER LIFECYCLE PIPELINE + TWO-RIDE TELEMETRY
        ========================================================================= */}
        <PanelCard
          title="Order Lifecycle Pipeline"
          description="Real-time mutually-exclusive order stage distribution across pickup, wash, delivery, and terminal states (Click any stage to filter Orders)"
          icon={<Layers className="size-4" />}
          actions={
            <button
              type="button"
              onClick={() => void navigate({ to: adminRoutes.orders })}
              className="inline-flex items-center gap-1 text-xs font-bold text-foreground hover:underline cursor-pointer"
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
                const style = getPipelineStageStyle(stageId, hasItems);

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
                    className={`group relative flex flex-col items-center justify-between rounded-xl border p-2.5 text-center transition-all duration-150 cursor-pointer active:scale-95 ${style.card}`}
                  >
                    <div className="flex items-center justify-between w-full mb-1">
                      <span className="text-[9px] font-black text-muted-foreground font-mono">
                        #{stageId}
                      </span>
                      {hasItems && (
                        <span className={`size-1.5 rounded-full ${style.dot}`} />
                      )}
                    </div>

                    <AnimatedCounter
                      value={countVal}
                      className={`text-xl font-black transition-transform group-hover:scale-105 tabular-nums ${style.countText}`}
                    />

                    <span className="mt-1.5 text-[11px] font-bold text-muted-foreground leading-tight line-clamp-2 min-h-[28px] flex items-center justify-center">
                      {stage.label}
                    </span>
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
                    <span className="flex size-7 items-center justify-center rounded-lg bg-background border border-border text-foreground font-black text-[11px]">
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
                      <p className="font-black text-emerald-700">{leg.metrics.assigned}</p>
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
            5. DUAL INTERACTIVE ANALYTICS GRAPHS (7 + 5)
        ========================================================================= */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <PanelCard
            className="lg:col-span-7"
            title="Revenue, Collections & Profit Trajectory"
            description={
              serviceFilter !== "all"
                ? `Service revenue trajectory (${serviceFilter})`
                : "Interactive financial trend — switch view or window"
            }
            actions={
              <div className="flex flex-wrap items-center gap-1.5">
                {serviceFilter === "all" && (
                  <div className="flex rounded-xl border border-input bg-background p-0.5 text-[11px] font-bold">
                    {(
                      [
                        { id: "rev_profit", label: "Rev & Profit" },
                        { id: "collections", label: "Collections" },
                        { id: "payout_split", label: "Payouts" },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setFinanceChartMode(m.id)}
                        className={`rounded-lg px-2 py-1 transition-colors cursor-pointer ${
                          financeChartMode === m.id
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex rounded-xl border border-input bg-background p-0.5 text-[11px] font-bold">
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

          <PanelCard
            className="lg:col-span-5"
            title="Order Volume & Collection Mix"
            description="Orders vs cancellations plus UPI / Cash / Wallet ratio"
          >
            <div className="space-y-4">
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
                    className="bg-blue-600 transition-all duration-300"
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
                      className="bg-emerald-500 transition-all duration-300"
                      style={{ width: `${walletPct}%` }}
                      title={`Wallet: ${currency(walletIn)}`}
                    />
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-blue-600" />
                    Online/UPI: <strong className="text-foreground">{currency(bankUpiIn)}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-amber-500" />
                    COD Cash: <strong className="text-foreground">{currency(codIn)}</strong>
                  </span>
                  {walletIn > 0 && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2 rounded-full bg-emerald-500" />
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
            6. BOTTOM ONE-VIEW GRID: RECENT ORDERS + ADAPTIVE DISTRIBUTION & LEADERS
        ========================================================================= */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <PanelCard
            className="lg:col-span-6"
            title="Recent Orders"
            description="Tap any order row to open full 360° timeline & custody"
            actions={
              <button
                type="button"
                onClick={() => void navigate({ to: adminRoutes.orders })}
                className="text-xs font-bold text-foreground hover:underline cursor-pointer"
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
                        className="hover:bg-card transition-colors cursor-pointer"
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

          <PanelCard
            className="lg:col-span-6"
            title="Revenue Share & Performance Leaders"
            description="Interactive distribution charts & top operating hubs/stores/captains"
            actions={
              <div className="flex rounded-xl border border-input bg-background p-0.5 text-[11px] font-bold">
                {(
                  [
                    { id: "distribution", label: "Chart" },
                    { id: "cities", label: "Cities" },
                    { id: "stores", label: "Stores" },
                    { id: "captains", label: "Captains" },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setBottomTab(t.id)}
                    className={`rounded-lg px-2 py-1 transition-colors cursor-pointer ${
                      bottomTab === t.id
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
            {bottomTab === "distribution" && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex rounded-lg border border-input bg-background p-0.5 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setDistDimension("category")}
                      className={`rounded-md px-2.5 py-0.5 cursor-pointer ${
                        distDimension === "category"
                          ? "bg-accent text-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      By Category
                    </button>
                    <button
                      type="button"
                      onClick={() => setDistDimension("city")}
                      className={`rounded-md px-2.5 py-0.5 cursor-pointer ${
                        distDimension === "city"
                          ? "bg-accent text-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      By City
                    </button>
                  </div>

                  <div className="flex rounded-lg border border-input bg-background p-0.5 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setDistChartMode("ring")}
                      className={`rounded-md px-2 py-0.5 cursor-pointer ${
                        distChartMode === "ring"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Ring
                    </button>
                    <button
                      type="button"
                      onClick={() => setDistChartMode("bar")}
                      className={`rounded-md px-2 py-0.5 cursor-pointer ${
                        distChartMode === "bar"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Bar
                    </button>
                  </div>
                </div>

                <AdaptiveDistributionChart
                  data={distributionData}
                  loading={summaryQuery.isLoading || finSummaryQuery.isLoading}
                  mode={distChartMode}
                  centerLabel={distDimension === "city" ? "City GMV" : "Services"}
                  valueFormat="inr"
                />
              </div>
            )}

            {bottomTab === "cities" && (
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
                          className="hover:bg-card transition-colors cursor-pointer"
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
                          <td className="py-2.5 px-3 text-right font-black text-foreground tabular-nums">
                            {currency(finCity?.revenue ?? c.revenue)}
                          </td>
                          <td className="py-2.5 px-3 text-right text-muted-foreground tabular-nums">
                            {c.activeRiders}R / {c.activePartners}S
                          </td>
                          <td className="py-2.5 px-4 text-right tabular-nums">
                            {c.delayedOrders > 0 ? (
                              <span className="font-bold text-destructive">{c.delayedOrders} Late</span>
                            ) : (
                              <span className="font-semibold text-emerald-700">On Time</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {bottomTab === "stores" && (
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
                      className="flex items-center justify-between rounded-xl border border-border bg-card px-3.5 py-2.5 hover:border-foreground/30 transition-colors cursor-pointer"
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
                        <p className="text-[11px] font-bold text-emerald-700">
                          {currency(partner.revenue)}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {bottomTab === "captains" && (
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
                      className="flex items-center justify-between rounded-xl border border-border bg-card px-3.5 py-2.5 hover:border-foreground/30 transition-colors cursor-pointer"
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
                        <p className="text-[11px] font-semibold text-emerald-700">Active</p>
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


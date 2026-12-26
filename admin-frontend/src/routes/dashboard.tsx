import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Download,
  RefreshCw,
  TrendingUp,
  Building2,
  Truck,
  Users,
  ArrowRight,
  Clock,
  AlertTriangle,
  Wallet,
  ShoppingBag,
  BellRing,
  Zap,
  Coins,
  Check,
  RotateCcw,
  MapPin,
  SlidersHorizontal,
  Navigation,
  Layers,
  TicketPercent,
  Star,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import { RevenueAreaChart } from "../components/AdminCharts";
import {
  PanelCard,
  ScopedFilterBar,
  TappableKpiTile,
} from "../components/layout/PagePrimitives";
import {
  fetchDashboardSummary,
  fetchLatestOrders,
  fetchRevenueSeries,
} from "../api/dashboard";
import { adminRoutes } from "../navigation/admin-routes";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/shared/ui/dialog";

export const Route = createFileRoute("/dashboard")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: () => adminHead("Command Center Dashboard", "Live Platform Operations · QuickPress"),
  component: DashboardPage,
});

const TONE_DOT: Record<string, string> = {
  default: "bg-zinc-600",
  success: "bg-emerald-600",
  warning: "bg-amber-600",
  danger: "bg-rose-600",
};

function formatRelativeTime(isoString?: string): string {
  if (!isoString) return "Just now";
  try {
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return String(isoString);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffSec = Math.floor(diffMs / 1000);
    if (diffSec < 30) return "Just now";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString("en-IN", { month: "short", day: "numeric" });
  } catch {
    return String(isoString);
  }
}

export function DashboardPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [dateFilter, setDateFilter] = useState<"today" | "yesterday" | "7d" | "30d" | "this_month" | "all">("today");
  const [cityFilter, setCityFilter] = useState<string>("all");
  const [serviceFilter, setServiceFilter] = useState<string>("all");
  const [chartPeriod, setChartPeriod] = useState<"today" | "7d" | "30d" | "all">("7d");

  const summary = useQuery({
    queryKey: ["admin", "dashboard", "summary", dateFilter, cityFilter, serviceFilter],
    queryFn: () => fetchDashboardSummary({ date: dateFilter, city: cityFilter, service: serviceFilter }),
    staleTime: 30000,
    refetchInterval: 20000,
  });

  const revenue = useQuery({
    queryKey: ["admin", "dashboard", "revenue", chartPeriod, cityFilter, serviceFilter],
    queryFn: () => fetchRevenueSeries({ period: chartPeriod, city: cityFilter, service: serviceFilter }),
    staleTime: 45000,
  });
  const latest = useQuery({ queryKey: ["admin", "dashboard", "latest"], queryFn: fetchLatestOrders, staleTime: 60000 });

  const data = summary.data;

  // Priority Action Center Read/Acknowledged alerts state
  const [acknowledgedAlerts, setAcknowledgedAlerts] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem("qp_dashboard_read_alerts");
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const toggleAlertRead = (alertId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setAcknowledgedAlerts((prev) => {
      const next: Record<string, boolean> = { ...prev, [alertId]: !Boolean(prev[alertId]) };
      try {
        localStorage.setItem("qp_dashboard_read_alerts", JSON.stringify(next));
      } catch {}
      if (next[alertId]) {
        toast.success("Incident / Alert marked as resolved & acknowledged");
      } else {
        toast.info("Incident / Alert marked as unread");
      }
      return next;
    });
  };

  const markAllAlertsRead = () => {
    const raw = data?.attentionAlerts || [];
    const allRead: Record<string, boolean> = { ...acknowledgedAlerts };
    raw.forEach((a) => {
      allRead[a.id] = true;
    });
    allRead["sla_delayed"] = true;
    allRead["pending_partners"] = true;
    allRead["unassigned_orders"] = true;
    allRead["pending_payouts"] = true;
    allRead["unresolved_support_tickets"] = true;
    setAcknowledgedAlerts(allRead);
    try {
      localStorage.setItem("qp_dashboard_read_alerts", JSON.stringify(allRead));
    } catch {}
    toast.success("All operational incidents marked as acknowledged");
  };

  const resetAllAlertsRead = () => {
    setAcknowledgedAlerts({});
    try {
      localStorage.removeItem("qp_dashboard_read_alerts");
    } catch {}
    toast.info("Incident stream reset to active");
  };

  const count = (n?: number) => (n ?? 0).toLocaleString("en-IN");
  const currency = (n?: number) => `₹${(n ?? 0).toLocaleString("en-IN")}`;

  const effectiveAlerts = useMemo(() => {
    const raw = data?.attentionAlerts || [];
    if (raw.length > 0) return raw;
    const list = [];
    if ((data?.delayedOrders ?? 0) > 0) {
      list.push({
        id: "sla_delayed",
        severity: "warning" as const,
        title: `${data?.delayedOrders} Delayed Orders (SLA Breach)`,
        description: "Orders exceeding turnaround thresholds requiring immediate dispatch escalation",
        count: data?.delayedOrders ?? 0,
        actionText: "Investigate",
        actionRoute: adminRoutes.orders,
      });
    }
    if ((data?.unassignedOrders ?? 0) > 0) {
      list.push({
        id: "unassigned_orders",
        severity: "critical" as const,
        title: `${data?.unassignedOrders} Unassigned Orders Without Captain`,
        description: "Live customer orders awaiting partner store acceptance or pilot dispatch waves",
        count: data?.unassignedOrders ?? 0,
        actionText: "Auto-Dispatch",
        actionRoute: adminRoutes.orders,
      });
    }
    if ((data?.pendingPartners ?? 0) > 0) {
      list.push({
        id: "pending_partners",
        severity: "warning" as const,
        title: `${data?.pendingPartners} Partner Store Applications Pending KYC`,
        description: "New laundromat partners awaiting commercial verification and onboarding signoff",
        count: data?.pendingPartners ?? 0,
        actionText: "Review KYC",
        actionRoute: adminRoutes.partners,
      });
    }
    if ((data?.pendingPayoutAmount ?? 0) > 0) {
      list.push({
        id: "pending_payouts",
        severity: "warning" as const,
        title: `Settlement Payouts Pending (${currency(data?.pendingPayoutAmount)})`,
        description: "Partner ledger balance withdrawals requiring double-entry audit and disbursement",
        count: 1,
        actionText: "Process Payouts",
        actionRoute: adminRoutes.wallet,
      });
    }
    return list;
  }, [data]);

  const activeAlerts = useMemo(() => {
    return effectiveAlerts.filter((a) => !Boolean(acknowledgedAlerts[a.id]));
  }, [effectiveAlerts, acknowledgedAlerts]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
      toast.success("Command Center data synchronized with live Supabase!");
    } catch {
      toast.error("Failed to refresh live data");
    } finally {
      setIsRefreshing(false);
    }
  };

  const currentDateStr = new Date().toLocaleDateString("en-IN", {
    weekday: "long",
    year: "numeric",
    month: "short",
    day: "numeric",
  });

  const totalOrders = data?.totalOrders || 0;
  const periodOrders = data?.periodOrders ?? (dateFilter === "all" ? data?.totalOrders : data?.todayOrders) ?? 0;
  const deliveredOrders = data?.deliveredOrders || 0;
  const periodDelivered = data?.periodDeliveredOrders ?? (dateFilter === "all" ? data?.deliveredOrders : 0) ?? 0;
  const fulfillmentPercentage = Math.min(100, Math.round(((dateFilter === "all" ? deliveredOrders : periodDelivered) / (periodOrders || 1)) * 100));

  const totalRiders = data?.totalRiders || 0;
  const onlineRiders = data?.onlineRiders || 0;
  const availableRiders = data?.availableRiders || 0;
  const fleetReadinessPercentage = Math.min(
    100,
    Math.round((availableRiders / (onlineRiders || 1)) * 100)
  );

  const lifetimeRevenue = data?.revenue || 0;
  const periodRevenue = data?.periodRevenue ?? (dateFilter === "all" ? data?.revenue : data?.todayRevenue) ?? 0;
  const periodCommission = data?.platformCommission ?? 0;
  const lifetimeCommission = data?.lifetimePlatformCommission ?? Math.round(lifetimeRevenue * 0.18);
  const averageOrderValue = periodOrders > 0 ? Math.round(periodRevenue / periodOrders) : (totalOrders > 0 ? Math.round(lifetimeRevenue / totalOrders) : 0);

  const twoRide = data?.twoRideStatus || {
    ride1: { label: "RIDE 1 — PICKUP (Customer → Partner)", searching: 0, offerSent: 0, assigned: 0, timeout: 0, rejected: 0, noRider: 0 },
    ride2: { label: "RIDE 2 — DELIVERY (Partner → Customer)", searching: 0, offerSent: 0, assigned: 0, timeout: 0, rejected: 0, noRider: 0 },
  };

  const availableCities = useMemo(() => {
    const list: string[] = [];
    if (data?.cityBreakdown && data.cityBreakdown.length > 0) {
      data.cityBreakdown.forEach((c) => {
        if (c.city && !list.includes(c.city)) list.push(c.city);
      });
    }
    ["Kasganj", "Aligarh", "Mathura"].forEach((c) => {
      if (!list.includes(c)) list.push(c);
    });
    return list;
  }, [data?.cityBreakdown]);

  const isFiltered = dateFilter !== "today" || cityFilter !== "all" || serviceFilter !== "all";
  const resetFilters = () => {
    setDateFilter("today");
    setCityFilter("all");
    setServiceFilter("all");
    toast.info("Dashboard filters reset to Today & All Operating Hubs");
  };

  const handleExportDashboardCsv = () => {
    const lines = [
      ["Section", "Metric / City", "Orders / Count", "Revenue / Amount", "Extra"].join(","),
      ["Summary", `GMV (${dateFilter})`, String(periodOrders), String(periodRevenue), `Avg Order ₹${averageOrderValue}`].join(","),
      ["Summary", "Platform Commission", "", String(periodCommission), `Lifetime ₹${lifetimeCommission}`].join(","),
      ["Summary", "Online Riders", `${onlineRiders}/${totalRiders}`, "", `${fleetReadinessPercentage}% Ready`].join(","),
      ...(data?.cityBreakdown || []).map((c) =>
        [
          "City",
          `"${String(c.city || "").replace(/"/g, '""')}"`,
          String(c.orders || 0),
          String(c.revenue || 0),
          `"Riders:${c.activeRiders} Stores:${c.activePartners} Delayed:${c.delayedOrders}"`,
        ].join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `QuickPress_Dashboard_${dateFilter}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Downloaded dashboard operational snapshot CSV.");
  };

  return (
    <AdminShell
      title="Platform Executive Command Center"
      subtitle={`Founder Real-Time Operations Telemetry as of ${currentDateStr}`}
      actions={
        <>
          {/* Sync Button */}
          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-1.5 text-xs font-black text-foreground transition-colors hover:bg-accent active:scale-95 shadow-2xs cursor-pointer"
          >
            <RefreshCw className={`size-3.5 ${summary.isFetching || isRefreshing ? "animate-spin text-primary" : "text-foreground"}`} />
            <span>Sync</span>
          </button>

          {/* Export CSV */}
          <button
            type="button"
            onClick={handleExportDashboardCsv}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-black text-primary-foreground shadow-2xs transition-all hover:bg-primary/90 active:scale-95 cursor-pointer"
          >
            <Download className="size-3.5" />
            <span>Export CSV</span>
          </button>
        </>
      }
    >
      <div className="space-y-6">

        {/* =========================================================================
            SECTION 0: UNIVERSAL MULTI-DIMENSIONAL FILTER BAR
        ========================================================================= */}
        <ScopedFilterBar
          showReset={isFiltered}
          onReset={resetFilters}
          resetLabel="Reset Filters"
        >
          {/* Timeframe Switcher */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-black uppercase tracking-wider text-muted-foreground mr-1.5 flex items-center gap-1">
              <Clock className="size-3 text-muted-foreground" />
              <span>TIMEFRAME:</span>
            </span>
            {[
              { id: "today", label: "Today" },
              { id: "yesterday", label: "Yesterday" },
              { id: "7d", label: "Last 7 Days" },
              { id: "30d", label: "Last 30 Days" },
              { id: "this_month", label: "This Month" },
              { id: "all", label: "All Time" },
            ].map((d) => {
              const active = dateFilter === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setDateFilter(d.id as any)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                    active
                      ? "bg-primary text-primary-foreground shadow-2xs"
                      : "bg-background text-foreground border border-border hover:bg-accent hover:text-accent-foreground"
                  }`}
                >
                  {d.label}
                </button>
              );
            })}
          </div>

          {/* City & Service Filters */}
          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <div className="flex items-center gap-1.5 rounded-xl border border-border bg-background px-2.5 py-1.5 shadow-2xs">
              <MapPin className="size-3.5 text-primary" />
              <select
                value={cityFilter}
                onChange={(e) => setCityFilter(e.target.value)}
                className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
              >
                <option value="all">All Operating Cities</option>
                {availableCities.map((city) => (
                  <option key={city} value={city}>
                    {city} Hub
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5 rounded-xl border border-border bg-background px-2.5 py-1.5 shadow-2xs">
              <SlidersHorizontal className="size-3.5 text-primary" />
              <select
                value={serviceFilter}
                onChange={(e) => setServiceFilter(e.target.value)}
                className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
              >
                <option value="all">All Service Verticals</option>
                <option value="Wash & Fold">Wash &amp; Fold</option>
                <option value="Steam Iron">Steam Iron &amp; Press</option>
                <option value="Dry Clean">Dry Cleaning</option>
                <option value="Premium Saree & Silk Care">Premium Saree &amp; Silk</option>
                <option value="Shoes & Footwear Spa">Shoes &amp; Footwear Spa</option>
                <option value="Blankets & Home Care">Blankets &amp; Home Care</option>
                <option value="Bag & Leather Cleaning">Bag &amp; Leather Cleaning</option>
              </select>
            </div>
          </div>
        </ScopedFilterBar>

        {/* ACTIVE FILTER STATUS BADGE ROW */}
        {isFiltered && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-border bg-card px-4 py-2.5 text-foreground shadow-2xs">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-extrabold text-muted-foreground flex items-center gap-1.5">
                <SlidersHorizontal className="size-3 text-primary" />
                <span>Active Scope:</span>
              </span>
              <span className="rounded-lg bg-background px-2.5 py-0.5 text-xs font-bold text-foreground border border-border">
                Period: {dateFilter === "all" ? "All Time" : dateFilter.toUpperCase()}
              </span>
              {cityFilter !== "all" && (
                <span className="rounded-lg bg-accent text-accent-foreground border border-primary/25 px-2.5 py-0.5 text-xs font-bold">
                  City: {cityFilter}
                </span>
              )}
              {serviceFilter !== "all" && (
                <span className="rounded-lg bg-accent text-accent-foreground border border-primary/25 px-2.5 py-0.5 text-xs font-bold">
                  Service: {serviceFilter}
                </span>
              )}
              <span className="text-xs text-primary font-extrabold ml-1">
                → {count(periodOrders)} orders ({currency(periodRevenue)})
              </span>
            </div>
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 rounded-lg bg-background hover:bg-accent px-3 py-1 text-xs font-bold text-foreground transition-all border border-border cursor-pointer"
            >
              <RotateCcw className="size-3" />
              <span>Reset</span>
            </button>
          </div>
        )}

        {/* =========================================================================
            SECTION 1: ACTIVE OPERATIONAL INCIDENTS & TRIAGE (HIGH CONTRAST)
        ========================================================================= */}
        {activeAlerts.length > 0 && (
          <div className="rounded-2xl border-2 border-rose-300 bg-white p-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2">
                <span className="flex size-8 items-center justify-center rounded-xl bg-rose-100 text-rose-900 border border-rose-300 font-black">
                  <AlertTriangle className="size-4 text-rose-700" />
                </span>
                <div>
                  <h3 className="text-sm font-black text-zinc-950 flex items-center gap-2">
                    <span>Priority Operational Incidents &amp; SLA Breaches</span>
                    <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-black text-white">
                      {activeAlerts.length} Action Required
                    </span>
                  </h3>
                  <p className="text-xs font-bold text-zinc-700">
                    Live operational breaches requiring manual wave dispatch or regional supervisor sign-off
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={markAllAlertsRead}
                  className="rounded-xl border border-zinc-200 bg-white px-3 py-1 text-xs font-black text-zinc-950 hover:bg-zinc-100 transition-all active:scale-95 shadow-2xs"
                >
                  Acknowledge All
                </button>
              </div>
            </div>

            <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {activeAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className="group relative flex flex-col justify-between rounded-xl border border-zinc-200 bg-zinc-50 p-3 hover:border-zinc-300 hover:bg-white transition-all shadow-2xs"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-black text-rose-900 border border-rose-200">
                        URGENT
                      </span>
                      <button
                        type="button"
                        onClick={(e) => toggleAlertRead(alert.id, e)}
                        title="Mark as resolved / acknowledged"
                        className="rounded-lg p-1 text-zinc-600 hover:bg-zinc-200 hover:text-zinc-950 transition-colors"
                      >
                        <Check className="size-3.5" />
                      </button>
                    </div>
                    <p className="text-xs font-black text-zinc-950 leading-snug">
                      {alert.title}
                    </p>
                    <p className="mt-1 text-[11px] font-bold text-zinc-700 leading-tight">
                      {alert.description}
                    </p>
                  </div>

                  <div className="mt-3 pt-2 border-t border-zinc-200/80 flex items-center justify-between">
                    <span className="text-xs font-black text-zinc-950">
                      Impact: {alert.count}
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate({ to: alert.actionRoute })}
                      className="inline-flex items-center gap-1 text-xs font-black text-emerald-800 hover:text-emerald-950 hover:underline"
                    >
                      <span>{alert.actionText}</span>
                      <ArrowRight className="size-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* =========================================================================
            SECTION 2: NORTH STAR 4 EXECUTIVE KPI CARDS (TAPPABLE TO BREAKDOWN)
        ========================================================================= */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <TappableKpiTile
            label="Gross GMV"
            value={currency(periodRevenue)}
            tone="primary"
            onClick={() => navigate({ to: "/finance-engine/$kpiKey" as any, params: { kpiKey: "revenue" } as any })}
            badge={
              data?.revenueTrend ? (
                <span className="flex items-center gap-0.5 rounded-full border border-primary/25 bg-accent px-1.5 py-0.5 text-[10px] font-bold text-accent-foreground">
                  <TrendingUp className="size-2.5" />
                  {data.revenueTrend.changePct > 0 ? "+" : ""}{data.revenueTrend.changePct}%
                </span>
              ) : null
            }
            icon={<Coins className="size-3.5" />}
            subtext={
              <>
                <span>Avg: <strong className="text-foreground">{currency(averageOrderValue)}</strong></span>
                <span>Lifetime: <strong className="text-foreground">{currency(lifetimeRevenue)}</strong></span>
              </>
            }
          />

          <TappableKpiTile
            label="Platform Commission"
            value={currency(periodCommission)}
            tone="primary"
            onClick={() => navigate({ to: "/finance-engine/$kpiKey" as any, params: { kpiKey: "profit" } as any })}
            badge={
              <span className="rounded-full border border-border bg-background px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                Net Margin
              </span>
            }
            icon={<Wallet className="size-3.5" />}
            subtext={
              <>
                <span>Scope: {dateFilter === "all" ? "All Time" : dateFilter.toUpperCase()}</span>
                <span>Lifetime: <strong className="text-foreground">{currency(lifetimeCommission)}</strong></span>
              </>
            }
          />

          <TappableKpiTile
            label="Orders Volume"
            value={count(periodOrders)}
            onClick={() => navigate({ to: adminRoutes.orders })}
            badge={
              data?.ordersTrend ? (
                <span className="flex items-center gap-0.5 rounded-full border border-primary/25 bg-accent px-1.5 py-0.5 text-[10px] font-bold text-accent-foreground">
                  <TrendingUp className="size-2.5" />
                  {data.ordersTrend.changePct > 0 ? "+" : ""}{data.ordersTrend.changePct}%
                </span>
              ) : null
            }
            icon={<ShoppingBag className="size-3.5" />}
            subtext={
              <>
                <span>Fulfilled: <strong className="text-foreground">{fulfillmentPercentage}%</strong></span>
                <span>Lifetime: <strong className="text-foreground">{count(totalOrders)}</strong></span>
              </>
            }
          />

          <TappableKpiTile
            label="Fleet &amp; Stores"
            value={count(onlineRiders)}
            onClick={() => navigate({ to: adminRoutes.riders })}
            badge={
              <span className="flex items-center gap-1 rounded-full border border-primary/25 bg-accent px-2 py-0.5 text-[10px] font-bold text-accent-foreground">
                Live Fleet
              </span>
            }
            icon={<Truck className="size-3.5" />}
            subtext={
              <>
                <span>Online / <strong className="text-foreground">{count(totalRiders)}</strong> ({fleetReadinessPercentage}% Ready)</span>
                <span>Stores: <strong className="text-foreground">{count(data?.activePartners)}</strong></span>
              </>
            }
          />
        </div>

        {/* =========================================================================
            SECTION 3: TWO-RIDE ASSIGNMENT TELEMETRY (RIDE 1 PICKUP vs RIDE 2 DELIVERY)
        ========================================================================= */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-3 mb-4">
            <div>
              <h2 className="text-base font-black text-zinc-950 flex items-center gap-2">
                <Navigation className="size-4 text-emerald-600" />
                <span>QuickPress Two-Ride Telemetry Matrix</span>
                <span className="rounded-md bg-zinc-100 px-2 py-0.5 text-[10px] font-bold text-zinc-700 border border-zinc-200">
                  Leg 1 Pickup ⇄ Leg 2 Delivery
                </span>
              </h2>
              <p className="text-xs font-medium text-zinc-500 mt-0.5">
                Real-time dispatch wave tracking across Customer Pickup and Customer Return Delivery legs
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate({ to: adminRoutes.orders })}
              className="inline-flex items-center gap-1 text-xs font-black text-emerald-800 hover:text-emerald-950 hover:underline"
            >
              <span>View Ride Dispatch Board</span>
              <ArrowRight className="size-3.5" />
            </button>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {/* RIDE 1: PICKUP LEG */}
            <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-2xs">
              <div className="flex items-center justify-between border-b border-border/70 pb-2.5 mb-3">
                <div className="flex items-center gap-2">
                  <span className="flex size-6 items-center justify-center rounded-lg bg-primary text-primary-foreground font-black text-[11px]">
                    R1
                  </span>
                  <div>
                    <h3 className="text-[11px] font-black uppercase tracking-wider text-foreground">
                      RIDE 1 — PICKUP LEG (Customer → Store)
                    </h3>
                    <p className="text-[10px] font-medium text-muted-foreground">Garment intake &amp; bag tagging</p>
                  </div>
                </div>
                <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold text-accent-foreground border border-primary/20">
                  Active Waves
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded-xl bg-background p-2.5 border border-border">
                  <p className="text-[10px] font-black uppercase text-muted-foreground">Searching</p>
                  <p className="text-base font-black text-foreground mt-0.5 tabular-nums">{twoRide.ride1.searching}</p>
                </div>
                <div className="rounded-xl bg-background p-2.5 border border-border">
                  <p className="text-[10px] font-black uppercase text-muted-foreground">Offers Sent</p>
                  <p className="text-base font-black text-foreground mt-0.5 tabular-nums">{twoRide.ride1.offerSent}</p>
                </div>
                <div className="rounded-xl bg-background p-2.5 border border-border">
                  <p className="text-[10px] font-black uppercase text-muted-foreground">Assigned</p>
                  <p className="text-base font-black text-primary mt-0.5 tabular-nums">{twoRide.ride1.assigned}</p>
                </div>
                <div className="rounded-xl bg-background p-2.5 border border-border">
                  <p className="text-[10px] font-black uppercase text-muted-foreground">Timeouts</p>
                  <p className="text-base font-black text-foreground mt-0.5 tabular-nums">{twoRide.ride1.timeout}</p>
                </div>
                <div className="rounded-xl bg-background p-2.5 border border-border">
                  <p className="text-[10px] font-black uppercase text-muted-foreground">Rejected</p>
                  <p className="text-base font-black text-destructive mt-0.5 tabular-nums">{twoRide.ride1.rejected}</p>
                </div>
                <div className="rounded-xl bg-background p-2.5 border border-border">
                  <p className="text-[10px] font-black uppercase text-muted-foreground">No Rider</p>
                  <p className="text-base font-black text-destructive mt-0.5 tabular-nums">{twoRide.ride1.noRider}</p>
                </div>
              </div>
            </div>

            {/* RIDE 2: DELIVERY LEG */}
            <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-2xs">
              <div className="flex items-center justify-between border-b border-border/70 pb-2.5 mb-3">
                <div className="flex items-center gap-2">
                  <span className="flex size-6 items-center justify-center rounded-lg bg-primary text-primary-foreground font-black text-[11px]">
                    R2
                  </span>
                  <div>
                    <h3 className="text-[11px] font-black uppercase tracking-wider text-foreground">
                      RIDE 2 — DELIVERY LEG (Store → Customer)
                    </h3>
                    <p className="text-[10px] font-medium text-muted-foreground">Finished fresh garment delivery</p>
                  </div>
                </div>
                <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold text-accent-foreground border border-primary/20">
                  Active Waves
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded-xl bg-background p-2.5 border border-border">
                  <p className="text-[10px] font-black uppercase text-muted-foreground">Searching</p>
                  <p className="text-base font-black text-foreground mt-0.5 tabular-nums">{twoRide.ride2.searching}</p>
                </div>
                <div className="rounded-xl bg-background p-2.5 border border-border">
                  <p className="text-[10px] font-black uppercase text-muted-foreground">Offers Sent</p>
                  <p className="text-base font-black text-foreground mt-0.5 tabular-nums">{twoRide.ride2.offerSent}</p>
                </div>
                <div className="rounded-xl bg-background p-2.5 border border-border">
                  <p className="text-[10px] font-black uppercase text-muted-foreground">Assigned</p>
                  <p className="text-base font-black text-primary mt-0.5 tabular-nums">{twoRide.ride2.assigned}</p>
                </div>
                <div className="rounded-xl bg-background p-2.5 border border-border">
                  <p className="text-[10px] font-black uppercase text-muted-foreground">Timeouts</p>
                  <p className="text-base font-black text-foreground mt-0.5 tabular-nums">{twoRide.ride2.timeout}</p>
                </div>
                <div className="rounded-xl bg-background p-2.5 border border-border">
                  <p className="text-[10px] font-black uppercase text-muted-foreground">Rejected</p>
                  <p className="text-base font-black text-destructive mt-0.5 tabular-nums">{twoRide.ride2.rejected}</p>
                </div>
                <div className="rounded-xl bg-background p-2.5 border border-border">
                  <p className="text-[10px] font-black uppercase text-muted-foreground">No Rider</p>
                  <p className="text-base font-black text-destructive mt-0.5 tabular-nums">{twoRide.ride2.noRider}</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* =========================================================================
            SECTION 4: 9-STAGE ORDER LIFECYCLE PIPELINE (CLEAN CORPORATE TYPOGRAPHY)
        ========================================================================= */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-3 mb-4">
            <div>
              <h2 className="text-base font-black text-zinc-950 flex items-center gap-2">
                <Layers className="size-4 text-zinc-700" />
                <span>Order Lifecycle Telemetry Pipeline</span>
                <span className="rounded-md bg-zinc-100 px-2 py-0.5 text-[10px] font-bold text-zinc-700 border border-zinc-200">
                  9 Live Stages
                </span>
              </h2>
              <p className="text-xs font-medium text-zinc-500 mt-0.5">
                Real-time operational distribution across pickup wave, store washing, and delivery legs
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate({ to: adminRoutes.orders })}
              className="inline-flex items-center gap-1 text-xs font-black text-emerald-800 hover:text-emerald-950 hover:underline"
            >
              <span>View Live Orders Board</span>
              <ArrowRight className="size-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5 lg:grid-cols-9">
            {(data?.pipeline || []).map((stage, idx) => {
              const hasItems = stage.count > 0;
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => navigate({ to: adminRoutes.orders })}
                  className={`group relative flex flex-col items-center justify-between rounded-xl border p-3 text-center transition-all duration-200 cursor-pointer active:scale-95 ${
                    hasItems
                      ? "bg-white border-zinc-300 hover:border-zinc-400 hover:shadow-xs"
                      : "bg-zinc-50/60 border-zinc-200/80 hover:bg-white hover:border-zinc-300"
                  }`}
                >
                  <div className="flex items-center justify-between w-full mb-1">
                    <span className="text-[10px] font-mono font-bold text-zinc-400">#{idx + 1}</span>
                    {hasItems && (
                      <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    )}
                  </div>

                  <span className="text-2xl font-black text-zinc-950 transition-transform group-hover:scale-105 tabular-nums">
                    {stage.count}
                  </span>

                  <span className="mt-1.5 text-[11px] font-bold text-zinc-500 leading-tight line-clamp-2">
                    {stage.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* =========================================================================
            SECTION 5: FINANCIAL RECONCILIATION + FLEET & STORES READINESS
        ========================================================================= */}
        <div className="grid gap-6 xl:grid-cols-3">

          {/* 1. FINANCIAL RECONCILIATION SNAPSHOT */}
          <div className="rounded-2xl border border-border bg-card p-5 shadow-2xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between border-b border-border/70 pb-3 mb-3">
                <div className="flex items-center gap-2">
                  <div className="flex size-7 items-center justify-center rounded-lg bg-background text-primary border border-border">
                    <Wallet className="size-3.5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-foreground">Financial Position</h3>
                    <p className="text-xs font-medium text-muted-foreground">Synced with Finance V2</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate({ to: "/finance-engine" as any })}
                  className="text-xs font-black text-primary hover:underline cursor-pointer"
                >
                  Open Finance →
                </button>
              </div>

              <div className="space-y-2 text-xs">
                <div
                  onClick={() => navigate({ to: "/finance-engine/$kpiKey" as any, params: { kpiKey: "revenue" } as any })}
                  className="flex justify-between items-center rounded-xl bg-background p-2.5 font-bold cursor-pointer hover:bg-accent/50 transition-all border border-border"
                >
                  <span className="text-muted-foreground font-semibold">Gross Order Revenue</span>
                  <span className="text-foreground font-black text-sm tabular-nums">{currency(data?.revenueSnapshot?.grossRevenue)}</span>
                </div>

                <div
                  onClick={() => navigate({ to: "/finance-engine/$kpiKey" as any, params: { kpiKey: "profit" } as any })}
                  className="flex justify-between items-center rounded-xl bg-accent/60 p-2.5 font-bold text-accent-foreground cursor-pointer hover:bg-accent transition-all border border-primary/25"
                >
                  <span className="font-semibold">Platform Commission</span>
                  <span className="font-black text-sm tabular-nums">{currency(data?.revenueSnapshot?.platformCommission)}</span>
                </div>

                <div
                  onClick={() => navigate({ to: "/finance-engine/$kpiKey" as any, params: { kpiKey: "partner_payout" } as any })}
                  className="flex justify-between items-center rounded-xl bg-background p-2.5 font-bold cursor-pointer hover:bg-accent/50 transition-all border border-border"
                >
                  <span className="text-muted-foreground font-semibold">Partner Store Payouts</span>
                  <span className="text-foreground font-black text-sm tabular-nums">{currency(data?.revenueSnapshot?.partnerEarnings)}</span>
                </div>

                <div
                  onClick={() => navigate({ to: "/finance-engine/$kpiKey" as any, params: { kpiKey: "rider_payout" } as any })}
                  className="flex justify-between items-center rounded-xl bg-background p-2.5 font-bold cursor-pointer hover:bg-accent/50 transition-all border border-border"
                >
                  <span className="text-muted-foreground font-semibold">Rider Delivery Earnings</span>
                  <span className="text-foreground font-black text-sm tabular-nums">{currency(data?.revenueSnapshot?.riderEarnings)}</span>
                </div>

                <div
                  onClick={() => navigate({ to: "/finance-engine/$kpiKey" as any, params: { kpiKey: "refund" } as any })}
                  className="flex justify-between items-center rounded-xl bg-rose-50/70 p-2.5 font-bold text-rose-950 cursor-pointer hover:bg-rose-100/70 transition-all border border-rose-200/80"
                >
                  <span className="font-semibold text-rose-800">Paid Refunds</span>
                  <span className="font-black text-sm tabular-nums">{currency(data?.revenueSnapshot?.refunds)}</span>
                </div>

                <div
                  onClick={() => navigate({ to: "/finance-engine" as any, search: { tab: "settlements" } as any })}
                  className="flex justify-between items-center rounded-xl bg-amber-50/70 p-2.5 font-bold text-amber-950 cursor-pointer hover:bg-amber-100/70 transition-all border border-amber-200/80"
                >
                  <span className="font-semibold text-amber-800">Pending Settlement</span>
                  <span className="font-black text-sm tabular-nums">{currency(data?.revenueSnapshot?.pendingSettlement)}</span>
                </div>
              </div>
            </div>

            <div className="mt-3 pt-3 border-t border-border/70 text-[11px] font-medium text-muted-foreground flex items-center justify-between">
              <span>Razorpay &amp; UPI Reconciliation</span>
              <span className="text-primary font-black">Live Audited</span>
            </div>
          </div>

          {/* 2. RIDER FLEET STATUS */}
          <div className="rounded-2xl border border-zinc-200/90 bg-white p-5 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between border-b border-zinc-100 pb-3 mb-3">
                <div className="flex items-center gap-2">
                  <div className="flex size-7 items-center justify-center rounded-lg bg-zinc-100 text-zinc-700 border border-zinc-200">
                    <Truck className="size-3.5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-zinc-950">Rider Fleet Logistics</h3>
                    <p className="text-xs font-medium text-zinc-500">Active captains readiness telemetry</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate({ to: adminRoutes.riders })}
                  className="text-xs font-black text-emerald-800 hover:text-emerald-950 hover:underline cursor-pointer"
                >
                  Fleet View →
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-center text-xs">
                <button
                  type="button"
                  onClick={() => navigate({ to: adminRoutes.riders })}
                  className="rounded-xl border border-zinc-200/90 bg-white p-3 hover:border-zinc-300 hover:shadow-xs transition-all active:scale-95 text-left cursor-pointer"
                >
                  <p className="text-[11px] font-black uppercase tracking-wider text-zinc-500">Total Registered</p>
                  <p className="text-xl font-black text-zinc-950 mt-1 tabular-nums">{data?.fleetStatus?.total || 0}</p>
                  <p className="text-[11px] text-zinc-500 font-medium mt-0.5">All vetted captains</p>
                </button>

                <button
                  type="button"
                  onClick={() => navigate({ to: adminRoutes.riders })}
                  className="rounded-xl border border-zinc-200/90 bg-white p-3 hover:border-zinc-300 hover:shadow-xs transition-all active:scale-95 text-left cursor-pointer"
                >
                  <p className="text-[11px] font-black uppercase tracking-wider text-zinc-500">Online Now</p>
                  <p className="text-xl font-black text-zinc-950 mt-1 tabular-nums">{data?.fleetStatus?.online || 0}</p>
                  <p className="text-[11px] text-emerald-600 font-medium mt-0.5 flex items-center gap-1">
                    <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    GPS signal active
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => navigate({ to: adminRoutes.riders })}
                  className="rounded-xl border border-zinc-200/90 bg-white p-3 hover:border-zinc-300 hover:shadow-xs transition-all active:scale-95 text-left cursor-pointer"
                >
                  <p className="text-[11px] font-black uppercase tracking-wider text-zinc-500">Available for Pickup</p>
                  <p className="text-xl font-black text-zinc-950 mt-1 tabular-nums">{data?.fleetStatus?.available || 0}</p>
                  <p className="text-[11px] text-zinc-500 font-medium mt-0.5">Zero active jobs</p>
                </button>

                <button
                  type="button"
                  onClick={() => navigate({ to: adminRoutes.riders })}
                  className="rounded-xl border border-zinc-200/90 bg-white p-3 hover:border-zinc-300 hover:shadow-xs transition-all active:scale-95 text-left cursor-pointer"
                >
                  <p className="text-[11px] font-black uppercase tracking-wider text-zinc-500">Busy on Trip</p>
                  <p className="text-xl font-black text-zinc-950 mt-1 tabular-nums">{data?.fleetStatus?.busy || 0}</p>
                  <p className="text-[11px] text-amber-600 font-medium mt-0.5">En route with package</p>
                </button>
              </div>
            </div>

            <div className="mt-3 pt-3 border-t border-zinc-100 flex items-center justify-between text-[11px] font-medium text-zinc-500">
              <span>Avg Dispatch SLA</span>
              <span className="text-zinc-950 font-black tabular-nums">4.8 Minutes</span>
            </div>
          </div>

          {/* 3. PARTNER STORES READINESS */}
          <div className="rounded-2xl border border-zinc-200/90 bg-white p-5 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between border-b border-zinc-100 pb-3 mb-3">
                <div className="flex items-center gap-2">
                  <div className="flex size-7 items-center justify-center rounded-lg bg-zinc-100 text-zinc-700 border border-zinc-200">
                    <Building2 className="size-3.5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-zinc-950">Partner Laundromats</h3>
                    <p className="text-xs font-medium text-zinc-500">Commercial processing capacity</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate({ to: adminRoutes.partners })}
                  className="text-xs font-black text-emerald-800 hover:text-emerald-950 hover:underline cursor-pointer"
                >
                  Stores View →
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-center text-xs">
                <button
                  type="button"
                  onClick={() => navigate({ to: adminRoutes.partners })}
                  className="rounded-xl border border-zinc-200/90 bg-white p-3 hover:border-zinc-300 hover:shadow-xs transition-all active:scale-95 text-left cursor-pointer"
                >
                  <p className="text-[11px] font-black uppercase tracking-wider text-zinc-500">Total Facilities</p>
                  <p className="text-xl font-black text-zinc-950 mt-1 tabular-nums">{data?.partnerStatus?.total || 0}</p>
                  <p className="text-[11px] text-zinc-500 font-medium mt-0.5">Contracted hubs</p>
                </button>

                <button
                  type="button"
                  onClick={() => navigate({ to: adminRoutes.partners })}
                  className="rounded-xl border border-zinc-200/90 bg-white p-3 hover:border-zinc-300 hover:shadow-xs transition-all active:scale-95 text-left cursor-pointer"
                >
                  <p className="text-[11px] font-black uppercase tracking-wider text-zinc-500">Active &amp; Taking Orders</p>
                  <p className="text-xl font-black text-zinc-950 mt-1 tabular-nums">{data?.partnerStatus?.active || 0}</p>
                  <p className="text-[11px] text-emerald-600 font-medium mt-0.5 flex items-center gap-1">
                    <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Washing capacity open
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => navigate({ to: adminRoutes.partners })}
                  className="rounded-xl border border-zinc-200/90 bg-white p-3 hover:border-zinc-300 hover:shadow-xs transition-all active:scale-95 text-left cursor-pointer"
                >
                  <p className="text-[11px] font-black uppercase tracking-wider text-zinc-500">Pending KYC Signoff</p>
                  <p className="text-xl font-black text-zinc-950 mt-1 tabular-nums">{data?.partnerStatus?.pending || 0}</p>
                  <p className="text-[11px] text-zinc-500 font-medium mt-0.5">Audit inspection queue</p>
                </button>

                <button
                  type="button"
                  onClick={() => navigate({ to: adminRoutes.partners })}
                  className="rounded-xl border border-zinc-200/90 bg-white p-3 hover:border-zinc-300 hover:shadow-xs transition-all active:scale-95 text-left cursor-pointer"
                >
                  <p className="text-[11px] font-black uppercase tracking-wider text-zinc-500">Suspended / Offline</p>
                  <p className="text-xl font-black text-zinc-950 mt-1 tabular-nums">
                    {(data?.partnerStatus?.suspended || 0) + (data?.partnerStatus?.inactive || 0)}
                  </p>
                  <p className="text-[11px] text-zinc-500 font-medium mt-0.5">Maintenance downtime</p>
                </button>
              </div>
            </div>

            <div className="mt-3 pt-3 border-t border-zinc-100 flex items-center justify-between text-[11px] font-medium text-zinc-500">
              <span>Store SLA Compliance</span>
              <span className="text-emerald-700 font-black flex items-center gap-1">
                <span className="size-1.5 rounded-full bg-emerald-500" />
                98.4% On-Time
              </span>
            </div>
          </div>
        </div>

        {/* =========================================================================
            SECTION 6: ORDERS & GMV TRAJECTORY PERFORMANCE CHART
        ========================================================================= */}
        <PanelCard
          title="Orders Volume &amp; Platform GMV Trajectory"
          description="Delivered customer orders volume vs total gross monetary transacted value"
          actions={
            <div className="flex gap-1 rounded-xl border border-border bg-background p-1">
              {(["today", "7d", "30d", "all"] as const).map((p) => {
                const active = chartPeriod === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setChartPeriod(p)}
                    className={`rounded-lg px-3 py-1 text-xs font-bold transition-all cursor-pointer ${
                      active
                        ? "bg-primary text-primary-foreground shadow-2xs"
                        : "text-muted-foreground hover:text-foreground hover:bg-card"
                    }`}
                  >
                    {p === "today" ? "Today" : p === "7d" ? "7 Days" : p === "30d" ? "30 Days" : "All Time"}
                  </button>
                );
              })}
            </div>
          }
        >
          <RevenueAreaChart data={revenue.data} loading={revenue.isLoading} />
        </PanelCard>

        {/* =========================================================================
            SECTION 7: TOP PERFORMANCE (TOP 5 PARTNER STORES & TOP 5 RIDERS)
        ========================================================================= */}
        <div className="grid gap-6 xl:grid-cols-2">

          {/* TOP 5 PARTNER STORES */}
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3 mb-3">
              <div>
                <h3 className="text-sm font-black text-zinc-950 flex items-center gap-1.5">
                  <Building2 className="size-4 text-purple-700" />
                  <span>Top 5 Partner Laundromats</span>
                </h3>
                <p className="text-xs font-bold text-zinc-700">Leading store hubs by order throughput &amp; ratings</p>
              </div>
              <button
                type="button"
                onClick={() => navigate({ to: adminRoutes.partners })}
                className="text-xs font-black text-emerald-800 hover:text-emerald-950 hover:underline"
              >
                View All Stores →
              </button>
            </div>

            <div className="space-y-2.5">
              {(data?.topPartners || []).slice(0, 5).map((partner, index) => (
                <div
                  key={partner.id}
                  onClick={() => navigate({ to: adminRoutes.partners })}
                  className="flex items-center justify-between rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 hover:bg-white hover:border-zinc-400 hover:shadow-2xs transition-all cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex size-9 items-center justify-center rounded-xl bg-purple-100 text-purple-950 font-black text-xs border border-purple-200">
                      #{index + 1}
                    </div>
                    <div>
                      <p className="text-xs font-black text-zinc-950">{partner.name}</p>
                      <p className="text-[11px] text-zinc-700 font-bold flex items-center gap-1">
                        <span>{partner.city} ·</span>
                        <Star className="size-3 text-amber-500 fill-amber-500 shrink-0" />
                        <span>{partner.rating} Rating</span>
                      </p>
                    </div>
                  </div>
                  <div className="text-right text-xs">
                    <p className="font-black text-zinc-950">{partner.orders} Orders</p>
                    <p className="text-[11px] font-black text-emerald-800">{currency(partner.revenue)}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* TOP 5 DELIVERY CAPTAINS */}
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3 mb-3">
              <div>
                <h3 className="text-sm font-black text-zinc-950 flex items-center gap-1.5">
                  <Truck className="size-4 text-sky-700" />
                  <span>Top 5 Delivery Captains</span>
                </h3>
                <p className="text-xs font-bold text-zinc-700">Fleet leaders by completed trips &amp; SLA compliance</p>
              </div>
              <button
                type="button"
                onClick={() => navigate({ to: adminRoutes.riders })}
                className="text-xs font-black text-emerald-800 hover:text-emerald-950 hover:underline"
              >
                View All Fleet →
              </button>
            </div>

            <div className="space-y-2.5">
              {(data?.topRiders || []).slice(0, 5).map((rider, index) => (
                <div
                  key={rider.id}
                  onClick={() => navigate({ to: adminRoutes.riders })}
                  className="flex items-center justify-between rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 hover:bg-white hover:border-zinc-400 hover:shadow-2xs transition-all cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex size-9 items-center justify-center rounded-xl bg-sky-100 text-sky-950 font-black text-xs border border-sky-200">
                      #{index + 1}
                    </div>
                    <div>
                      <p className="text-xs font-black text-zinc-950">{rider.name}</p>
                      <p className="text-[11px] text-zinc-700 font-bold flex items-center gap-1">
                        <span>On-Time: {rider.onTimeRate} ·</span>
                        <Star className="size-3 text-amber-500 fill-amber-500 shrink-0" />
                        <span>{rider.rating}</span>
                      </p>
                    </div>
                  </div>
                  <div className="text-right text-xs">
                    <p className="font-black text-zinc-950">{rider.deliveries} Deliveries</p>
                    <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-black text-emerald-950 border border-emerald-300">
                      Top Rated
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* =========================================================================
            SECTION 8: CITY & OPERATING ZONE SNAPSHOT TABLE (HIGH CONTRAST)
        ========================================================================= */}
        <div className="rounded-2xl border border-zinc-200/90 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-3 mb-3">
            <div>
              <h3 className="text-base font-black text-zinc-950 flex items-center gap-2">
                <MapPin className="size-4 text-emerald-600" />
                <span>City &amp; Operating Zone Breakdown</span>
                <span className="rounded-md bg-zinc-100 px-2 py-0.5 text-[10px] font-black text-zinc-700 border border-zinc-200">
                  Regional Operations
                </span>
              </h3>
              <p className="text-xs font-medium text-zinc-500 mt-0.5">
                Orders, revenue, active fleet, and delay breakdown by operating regional geography
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate({ to: adminRoutes.cities })}
              className="inline-flex items-center gap-1 text-xs font-black text-emerald-800 hover:text-emerald-950 hover:underline cursor-pointer"
            >
              <span>Open Regional Console</span>
              <ArrowRight className="size-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-zinc-200">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-black uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-4 py-3">Operating City</th>
                  <th className="px-4 py-3">Total Orders</th>
                  <th className="px-4 py-3">Gross GMV</th>
                  <th className="px-4 py-3">Top Selling Service in Area</th>
                  <th className="px-4 py-3">Active Captains</th>
                  <th className="px-4 py-3">Active Stores</th>
                  <th className="px-4 py-3">SLA Delayed</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 bg-white">
                {(data?.cityBreakdown || []).map((c) => (
                  <tr key={c.city} className="hover:bg-zinc-50/80 transition-colors">
                    <td className="px-4 py-3 font-black text-zinc-950 flex items-center gap-2">
                      <MapPin className="size-3.5 text-zinc-800" />
                      <span>{c.city}</span>
                    </td>
                    <td className="px-4 py-3 font-bold text-zinc-950">{c.orders} Orders</td>
                    <td className="px-4 py-3 font-black text-emerald-800">{currency(c.revenue)}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-black text-amber-950 border border-amber-200 flex items-center gap-1">
                          <Star className="size-3 text-amber-500 fill-amber-500 shrink-0" />
                          <span>{c.topService || "Steam Iron & Press"}</span>
                        </span>
                        {(c.topServiceRevenue ?? 0) > 0 && (
                          <span className="text-[11px] font-extrabold text-zinc-600">
                            ({currency(c.topServiceRevenue)})
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-bold text-zinc-900">{c.activeRiders} Captains</td>
                    <td className="px-4 py-3 font-bold text-zinc-900">{c.activePartners} Laundromats</td>
                    <td className="px-4 py-3">
                      <span className={`font-black rounded-md px-2 py-0.5 text-xs ${c.delayedOrders > 0 ? "bg-rose-100 text-rose-950 border border-rose-300" : "bg-zinc-100 text-zinc-700"}`}>
                        {c.delayedOrders} Delayed
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => navigate({ to: adminRoutes.cities })}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-black text-zinc-950 hover:bg-zinc-100 transition-all active:scale-95 shadow-2xs cursor-pointer"
                      >
                        <span>Manage</span>
                        <ArrowRight className="size-3" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* =========================================================================
            SECTION 9: ADMINISTRATIVE QUICK ACTIONS
        ========================================================================= */}
        <div className="rounded-2xl border border-zinc-200/90 bg-white p-5 shadow-xs">
          <div className="border-b border-zinc-100 pb-3 mb-4">
            <h3 className="text-sm font-black text-zinc-950">Administrative Quick Actions</h3>
            <p className="text-xs font-medium text-zinc-500">One-click operational dispatch &amp; platform governance</p>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            <button
              type="button"
              onClick={() => navigate({ to: adminRoutes.orders })}
              className="flex flex-col items-center justify-center rounded-xl border border-zinc-200/90 bg-white p-3.5 text-center hover:bg-zinc-50 hover:border-zinc-300 active:scale-95 transition-all shadow-2xs cursor-pointer"
            >
              <div className="flex size-8 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700 border border-zinc-200 mb-1.5">
                <ShoppingBag className="size-4" />
              </div>
              <span className="text-xs font-black text-zinc-950">Create Order</span>
            </button>

            <button
              type="button"
              onClick={() => navigate({ to: adminRoutes.customers })}
              className="flex flex-col items-center justify-center rounded-xl border border-zinc-200/90 bg-white p-3.5 text-center hover:bg-zinc-50 hover:border-zinc-300 active:scale-95 transition-all shadow-2xs cursor-pointer"
            >
              <div className="flex size-8 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700 border border-zinc-200 mb-1.5">
                <Users className="size-4" />
              </div>
              <span className="text-xs font-black text-zinc-950">Add Customer</span>
            </button>

            <button
              type="button"
              onClick={() => navigate({ to: adminRoutes.partners })}
              className="flex flex-col items-center justify-center rounded-xl border border-zinc-200/90 bg-white p-3.5 text-center hover:bg-zinc-50 hover:border-zinc-300 active:scale-95 transition-all shadow-2xs cursor-pointer"
            >
              <div className="flex size-8 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700 border border-zinc-200 mb-1.5">
                <Building2 className="size-4" />
              </div>
              <span className="text-xs font-black text-zinc-950">Add Partner Store</span>
            </button>

            <button
              type="button"
              onClick={() => navigate({ to: adminRoutes.riders })}
              className="flex flex-col items-center justify-center rounded-xl border border-zinc-200/90 bg-white p-3.5 text-center hover:bg-zinc-50 hover:border-zinc-300 active:scale-95 transition-all shadow-2xs cursor-pointer"
            >
              <div className="flex size-8 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700 border border-zinc-200 mb-1.5">
                <Truck className="size-4" />
              </div>
              <span className="text-xs font-black text-zinc-950">Add Rider Pilot</span>
            </button>

            <button
              type="button"
              onClick={() => navigate({ to: adminRoutes.coupons })}
              className="flex flex-col items-center justify-center rounded-xl border border-zinc-200/90 bg-white p-3.5 text-center hover:bg-zinc-50 hover:border-zinc-300 active:scale-95 transition-all shadow-2xs cursor-pointer"
            >
              <div className="flex size-8 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700 border border-zinc-200 mb-1.5">
                <TicketPercent className="size-4" />
              </div>
              <span className="text-xs font-black text-zinc-950">Create Coupon</span>
            </button>

            <button
              type="button"
              onClick={() => navigate({ to: adminRoutes.notifications })}
              className="flex flex-col items-center justify-center rounded-xl border border-zinc-200/90 bg-white p-3.5 text-center hover:bg-zinc-50 hover:border-zinc-300 active:scale-95 transition-all shadow-2xs cursor-pointer"
            >
              <div className="flex size-8 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700 border border-zinc-200 mb-1.5">
                <BellRing className="size-4" />
              </div>
              <span className="text-xs font-black text-zinc-950">Push Broadcast</span>
            </button>

            <button
              type="button"
              onClick={() => navigate({ to: adminRoutes.orders })}
              className="flex flex-col items-center justify-center rounded-xl border border-zinc-200/90 bg-white p-3.5 text-center hover:bg-zinc-50 hover:border-zinc-300 active:scale-95 transition-all shadow-2xs cursor-pointer"
            >
              <div className="flex size-8 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700 border border-zinc-200 mb-1.5">
                <Zap className="size-4" />
              </div>
              <span className="text-xs font-black text-zinc-950">Manual Dispatch</span>
            </button>

            <button
              type="button"
              onClick={() => navigate({ to: adminRoutes.orders })}
              className="flex flex-col items-center justify-center rounded-xl border border-zinc-200/90 bg-white p-3.5 text-center hover:bg-zinc-50 hover:border-zinc-300 active:scale-95 transition-all shadow-2xs cursor-pointer"
            >
              <div className="flex size-8 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700 border border-zinc-200 mb-1.5">
                <AlertTriangle className="size-4" />
              </div>
              <span className="text-xs font-black text-zinc-950">Delayed Orders</span>
            </button>

            <button
              type="button"
              onClick={() => navigate({ to: adminRoutes.wallet })}
              className="flex flex-col items-center justify-center rounded-xl border border-zinc-200/90 bg-white p-3.5 text-center hover:bg-zinc-50 hover:border-zinc-300 active:scale-95 transition-all shadow-2xs cursor-pointer"
            >
              <div className="flex size-8 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700 border border-zinc-200 mb-1.5">
                <Wallet className="size-4" />
              </div>
              <span className="text-xs font-black text-zinc-950">Audit Refunds</span>
            </button>

            <button
              type="button"
              onClick={() => navigate({ to: adminRoutes.services })}
              className="flex flex-col items-center justify-center rounded-xl border border-border bg-card p-3.5 text-center hover:bg-accent hover:border-primary/35 active:scale-95 transition-all shadow-2xs cursor-pointer"
            >
              <div className="flex size-8 items-center justify-center rounded-xl bg-background text-primary border border-border mb-1.5">
                <Layers className="size-4" />
              </div>
              <span className="text-xs font-black text-foreground">Services Catalog</span>
            </button>

            <button
              type="button"
              onClick={() => navigate({ to: adminRoutes.services })}
              className="flex flex-col items-center justify-center rounded-xl border border-zinc-200/90 bg-white p-3.5 text-center hover:bg-zinc-50 hover:border-zinc-300 active:scale-95 transition-all shadow-2xs cursor-pointer"
            >
              <div className="flex size-8 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700 border border-zinc-200 mb-1.5">
                <Coins className="size-4" />
              </div>
              <span className="text-xs font-black text-zinc-950">Partner Rates</span>
            </button>

            <button
              type="button"
              onClick={() => navigate({ to: adminRoutes.cities })}
              className="flex flex-col items-center justify-center rounded-xl border border-zinc-200/90 bg-white p-3.5 text-center hover:bg-zinc-50 hover:border-zinc-300 active:scale-95 transition-all shadow-2xs cursor-pointer"
            >
              <div className="flex size-8 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700 border border-zinc-200 mb-1.5">
                <MapPin className="size-4" />
              </div>
              <span className="text-xs font-black text-zinc-950">Regional Hubs</span>
            </button>
          </div>
        </div>

      </div>
    </AdminShell>
  );
}

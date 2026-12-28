import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Award,
  Bike,
  CheckCircle2,
  Clock,
  CreditCard,
  FileDown,
  FileSpreadsheet,
  FileText,
  Globe2,
  IndianRupee,
  Layers,
  PieChart as PieChartIcon,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Shirt,
  Store,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import { DataTable, StatusPill } from "../components/AdminUI";
import {
  AdaptiveDistributionChart,
  OrdersBarChart,
  RevenueAreaChart,
} from "../components/AdminCharts";
import {
  PageHeaderBar,
  PanelCard,
  ScopedFilterBar,
  TappableKpiTile,
} from "../components/layout/PagePrimitives";
import { AnimatedCounter } from "@/components/ui/AnimatedCounter";
import {
  exportReportCsv,
  fetchAnalyticsData,
  type CityPerformance,
  type ReportFile,
  type ServiceEconomics,
} from "../api/analytics";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { useStaffPermissions } from "../lib/rbac";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/analytics")({
  beforeLoad: requireAdminSession,
  head: () =>
    adminHead(
      "Executive Analytics",
      "City-wise revenue, service mix, customer growth, and operational performance"
    ),
  component: AnalyticsPage,
});

const RANGE_OPTIONS = [
  { id: "today", label: "Today" },
  { id: "7d", label: "7D" },
  { id: "30d", label: "30D" },
  { id: "90d", label: "90D" },
  { id: "all", label: "All Time" },
] as const;

export function AnalyticsPage() {
  const { allCities, allowedCities, canRead } = useStaffPermissions();
  const [timeRange, setTimeRange] = useState<string>("all");
  const [selectedCity, setSelectedCity] = useState<string>("all");
  const [activeTab, setActiveTab] = useState<"growth" | "cities" | "services" | "reports">("growth");
  const [mixMode, setMixMode] = useState<"ring" | "bar">("ring");

  useEffect(() => {
    const firstAllowed = allowedCities[0];
    if (!allCities && allowedCities.length === 1 && firstAllowed && selectedCity === "all") {
      setSelectedCity(firstAllowed);
    }
  }, [allCities, allowedCities, selectedCity]);

  const analyticsQuery = useQuery({
    queryKey: ["admin", "analytics", "data", timeRange, selectedCity],
    queryFn: () => fetchAnalyticsData({ range: timeRange, city: selectedCity }),
    enabled: canRead("analytics"),
  });

  const data = analyticsQuery.data;
  const rawCities = data?.cities ?? [];
  const cities = useMemo(() => {
    if (allCities || allowedCities.length === 0) return rawCities;
    const allowedSet = new Set(allowedCities.map((c) => c.trim().toLowerCase()));
    return rawCities.filter((c) => allowedSet.has(c.city.trim().toLowerCase()));
  }, [rawCities, allCities, allowedCities]);

  const reports = data?.reports ?? [];
  const services = data?.servicesBreakdown ?? [];
  const paymentModes = data?.paymentModes ?? {};
  const growthSeries = data?.growthSeries ?? [];

  const paymentMixData = useMemo(
    () =>
      Object.entries(paymentModes).map(([, p]) => ({
        label: p.label,
        value: Number(p.amount || 0),
        count: Number(p.count || 0),
      })),
    [paymentModes]
  );

  const serviceShareData = useMemo(
    () =>
      services.map((s) => ({
        label: s.name,
        value: Number(s.orders || 0),
      })),
    [services]
  );

  const handleDownloadReport = async (reportType: string, reportName: string) => {
    try {
      toast.info(`Generating ${reportName}...`);
      const exportUrl = await exportReportCsv(reportType, selectedCity);
      const link = document.createElement("a");
      link.href = exportUrl;
      link.setAttribute(
        "download",
        `QuickPress_${reportType}_${new Date().toISOString().slice(0, 10)}.csv`
      );
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success(`${reportName} exported.`);
    } catch {
      toast.error(`Failed to export ${reportName}.`);
    }
  };

  const handleExportQuickSummary = () => {
    exportCsvData(`QuickPress_Analytics_Summary_${new Date().toISOString().slice(0, 10)}.csv`, [
      { metric: "Gross Platform Revenue", value: data?.revenue || 0, unit: "INR" },
      { metric: "Delivered Orders GMV", value: data?.ordersGmv || 0, unit: "INR" },
      { metric: "VIP Membership Revenue", value: data?.membershipRevenue || 0, unit: "INR" },
      { metric: "Total Booked Orders", value: data?.totalOrders || 0, unit: "Orders" },
      { metric: "Delivered Orders", value: data?.deliveredOrders || 0, unit: "Orders" },
      { metric: "Average Order Value", value: data?.aov || 0, unit: "INR" },
      { metric: "Fulfillment Rate", value: data?.fulfillmentRate || 100, unit: "%" },
      { metric: "Active Partner Stores", value: data?.partners || 0, unit: "Stores" },
      { metric: "Fleet Captains", value: data?.riders || 0, unit: "Riders" },
      { metric: "Registered Customers", value: data?.customers || 0, unit: "Users" },
    ]);
    toast.success("Executive summary CSV downloaded.");
  };

  const hasFilters = timeRange !== "all" || selectedCity !== "all";

  return (
    <AdminShell title="Executive Analytics">
      <div className="space-y-4 pb-16">
        <PageHeaderBar
          eyebrow="BUSINESS INTELLIGENCE"
          title="Platform Analytics & Unit Economics"
          dateLabel={`Scope: ${selectedCity === "all" ? "All Cities" : selectedCity} · Window: ${RANGE_OPTIONS.find((r) => r.id === timeRange)?.label ?? timeRange}`}
          actions={
            <>
              <button
                type="button"
                onClick={() => analyticsQuery.refetch()}
                disabled={analyticsQuery.isRefetching}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`size-3.5 ${analyticsQuery.isRefetching ? "animate-spin text-[#286cf0]" : "text-[#717680]"}`} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={handleExportQuickSummary}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <FileSpreadsheet className="size-3.5 text-[#05ac5f]" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadReport("financial_pl", "Executive Board Statement")}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5cd4] cursor-pointer"
              >
                <FileText className="size-3.5" />
                <span>Executive P&L</span>
              </button>
            </>
          }
        />

        {/* Single-line Scoped Filter & Section Bar */}
        <ScopedFilterBar
          singleLine
          showReset={hasFilters}
          onReset={() => {
            setTimeRange("all");
            const firstAllowed = allowedCities[0];
            setSelectedCity(!allCities && allowedCities.length === 1 && firstAllowed ? firstAllowed : "all");
          }}
        >
          <div className="flex items-center rounded-md border border-[#e5e5e5] bg-[#fafafa] p-0.5 shrink-0">
            {RANGE_OPTIONS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTimeRange(t.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                  timeRange === t.id
                    ? "bg-white text-[#171717] shadow-2xs border border-[#e5e5e5]"
                    : "text-[#717680] hover:text-[#171717]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d5d7da] bg-white px-2.5 shrink-0">
            <Globe2 className="size-3.5 text-[#717680]" />
            <select
              value={selectedCity}
              onChange={(e) => setSelectedCity(e.target.value)}
              aria-label="Filter analytics by city"
              className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
            >
              {(allCities || allowedCities.length !== 1) && <option value="all">All Cities</option>}
              {cities.map((c) => (
                <option key={c.id} value={c.city}>
                  {c.city} ({c.orders})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 rounded-md border border-[#e5e5e5] bg-[#fafafa] p-0.5 shrink-0 ml-auto">
            {(
              [
                { id: "growth", label: "Growth & Funnel" },
                { id: "cities", label: `Cities (${cities.length})` },
                { id: "services", label: `Services (${services.length})` },
                { id: "reports", label: `Reports (${reports.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                  activeTab === tab.id
                    ? "bg-white text-[#286cf0] shadow-2xs border border-[#e5e5e5]"
                    : "text-[#717680] hover:text-[#171717]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </ScopedFilterBar>

        {/* Top 6 Tappable Eyris KPI Tiles */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <TappableKpiTile
            label="Gross Platform Revenue"
            value={<AnimatedCounter value={Number(data?.revenue || 0)} format="inr" decimals={2} />}
            subtext={`Orders ₹${(data?.ordersGmv || 0).toLocaleString("en-IN")} · VIP ₹${(data?.membershipRevenue || 0).toLocaleString("en-IN")}`}
            icon={<TrendingUp className="size-4 text-[#286cf0]" />}
            tone="primary"
            active={activeTab === "growth"}
            onClick={() => setActiveTab("growth")}
          />
          <TappableKpiTile
            label="Average Order Value"
            value={<AnimatedCounter value={Number(data?.aov || 0)} format="inr" decimals={2} />}
            subtext="Delivered order average"
            icon={<IndianRupee className="size-4 text-[#05ac5f]" />}
            onClick={() => setActiveTab("services")}
          />
          <TappableKpiTile
            label="Booked Pipeline"
            value={<AnimatedCounter value={Number(data?.totalOrders || 0)} format="number" suffix=" Orders" />}
            subtext={`${data?.deliveredOrders || 0} Delivered · ${data?.inProgressOrders || 0} Active`}
            icon={<Layers className="size-4 text-[#286cf0]" />}
            onClick={() => setActiveTab("growth")}
          />
          <TappableKpiTile
            label="Fulfillment Rate"
            value={<AnimatedCounter value={Number(data?.fulfillmentRate ?? 100)} format="percent" decimals={1} />}
            subtext={`${data?.cancellationRate || 0}% cancellation rate`}
            icon={<CheckCircle2 className="size-4 text-[#05ac5f]" />}
            tone={(data?.cancellationRate || 0) > 15 ? "warning" : "default"}
            onClick={() => setActiveTab("growth")}
          />
          <TappableKpiTile
            label="Partner Store Hubs"
            value={<AnimatedCounter value={Number(data?.partners || 0)} format="number" suffix=" Hubs" />}
            subtext="Operational hubs"
            icon={<Store className="size-4 text-[#286cf0]" />}
            active={activeTab === "cities"}
            onClick={() => setActiveTab("cities")}
          />
          <TappableKpiTile
            label="Fleet & Customers"
            value={<AnimatedCounter value={Number(data?.riders || 0)} format="number" suffix=" Riders" />}
            subtext={`${(data?.customers || 0).toLocaleString("en-IN")} Customers`}
            icon={<Bike className="size-4 text-[#05ac5f]" />}
            onClick={() => setActiveTab("cities")}
          />
        </div>

        {/* TAB 1: GROWTH VELOCITY & FUNNEL */}
        {activeTab === "growth" && (
          <div className="space-y-4">
            <div className="grid gap-4 lg:grid-cols-3">
              <div className="lg:col-span-2 grid gap-4 md:grid-cols-2">
                <PanelCard title="Gross Platform Revenue Trajectory" icon={<TrendingUp className="size-4 text-[#286cf0]" />}>
                  <RevenueAreaChart data={growthSeries} loading={analyticsQuery.isLoading} />
                </PanelCard>
                <PanelCard title="Daily Booking Volume" icon={<Layers className="size-4 text-[#286cf0]" />}>
                  <OrdersBarChart data={growthSeries} loading={analyticsQuery.isLoading} />
                </PanelCard>
              </div>

              <PanelCard
                title="Payment Mode Split"
                icon={<PieChartIcon className="size-4 text-[#286cf0]" />}
                actions={
                  <div className="flex items-center rounded border border-[#e5e5e5] bg-[#fafafa] p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setMixMode("ring")}
                      className={`px-2 py-0.5 rounded font-medium cursor-pointer ${mixMode === "ring" ? "bg-white text-[#171717] shadow-2xs" : "text-[#717680]"}`}
                    >
                      Ring
                    </button>
                    <button
                      type="button"
                      onClick={() => setMixMode("bar")}
                      className={`px-2 py-0.5 rounded font-medium cursor-pointer ${mixMode === "bar" ? "bg-white text-[#171717] shadow-2xs" : "text-[#717680]"}`}
                    >
                      Bar
                    </button>
                  </div>
                }
              >
                <AdaptiveDistributionChart
                  data={paymentMixData}
                  loading={analyticsQuery.isLoading}
                  mode={mixMode}
                  centerLabel="Settled GMV"
                  valueFormat="inr"
                  heightClass="h-56"
                />
              </PanelCard>
            </div>

            <PanelCard title="Order Fulfillment Pipeline" icon={<CheckCircle2 className="size-4 text-[#05ac5f]" />}>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-4 space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#717680]">
                    <span>TOTAL BOOKED</span>
                    <Clock className="size-3.5" />
                  </div>
                  <p className="text-xl font-semibold text-[#171717] tabular-nums">{data?.totalOrders || 0} Orders</p>
                  <p className="text-[11px] text-[#717680]">₹{(data?.grossBookedValue || 0).toLocaleString("en-IN")} pipeline</p>
                </div>

                <div className="rounded-lg border border-[#e5e5e5] bg-white p-4 space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#b45309]">
                    <span>IN PROCESSING & TRANSIT</span>
                    <Layers className="size-3.5" />
                  </div>
                  <p className="text-xl font-semibold text-[#171717] tabular-nums">{data?.inProgressOrders || 0} Active</p>
                  <p className="text-[11px] text-[#717680]">Store & rider queue</p>
                </div>

                <div className="rounded-lg border border-[#e5e5e5] bg-white p-4 space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#05ac5f]">
                    <span>DELIVERED</span>
                    <CheckCircle2 className="size-3.5" />
                  </div>
                  <p className="text-xl font-semibold text-[#171717] tabular-nums">{data?.deliveredOrders || 0} Completed</p>
                  <p className="text-[11px] font-medium text-[#05ac5f]">
                    ₹{(data?.ordersGmv || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })} GMV
                  </p>
                </div>

                <div className="rounded-lg border border-[#e5e5e5] bg-white p-4 space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#eb4137]">
                    <span>CANCELLED</span>
                    <ShieldCheck className="size-3.5" />
                  </div>
                  <p className="text-xl font-semibold text-[#171717] tabular-nums">{data?.cancelledOrders || 0} Cancelled</p>
                  <p className="text-[11px] font-medium text-[#eb4137]">{data?.cancellationRate || 0}% rate</p>
                </div>
              </div>
            </PanelCard>

            <PanelCard title="Payment Channel Breakdown" icon={<Wallet className="size-4 text-[#286cf0]" />}>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {Object.entries(paymentModes).map(([k, p]) => (
                  <div key={k} className="rounded-lg border border-[#e5e5e5] bg-white p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex size-8 items-center justify-center rounded-md bg-[#fafafa] border border-[#e5e5e5] text-[#171717]">
                        {k === "cod" ? (
                          <IndianRupee className="size-4" />
                        ) : k === "upi" ? (
                          <QrCode className="size-4" />
                        ) : k === "card" ? (
                          <CreditCard className="size-4" />
                        ) : (
                          <Wallet className="size-4" />
                        )}
                      </div>
                      <span className="text-[11px] font-medium text-[#717680] bg-[#fafafa] border border-[#e5e5e5] px-2 py-0.5 rounded-full">
                        {p.count} orders
                      </span>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-[#717680]">{p.label}</p>
                      <p className="text-lg font-semibold text-[#171717] tabular-nums">
                        ₹{(p.amount || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </PanelCard>
          </div>
        )}

        {/* TAB 2: MARKET HUBS & CITY BENCHMARKS */}
        {activeTab === "cities" && (
          <PanelCard
            title={`City Performance Leaderboard (${cities.length})`}
            icon={<Globe2 className="size-4 text-[#286cf0]" />}
            actions={
              <button
                type="button"
                onClick={() =>
                  exportCsvData(
                    `QuickPress_City_Benchmarks_${new Date().toISOString().slice(0, 10)}.csv`,
                    cities.map((c) => ({
                      City: c.city,
                      State: c.state,
                      Status: c.status,
                      TotalOrders: c.orders,
                      DeliveredOrders: c.delivered || 0,
                      GMV: c.gmv,
                      AOV: c.aov,
                      Partners: c.partners,
                      Riders: c.riders,
                      Customers: c.customers,
                      Growth: c.growth,
                    }))
                  )
                }
                className="inline-flex h-7 items-center gap-1 rounded border border-[#d5d7da] bg-white px-2.5 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <FileDown className="size-3.5 text-[#05ac5f]" />
                <span>CSV</span>
              </button>
            }
          >
            <DataTable
              loading={analyticsQuery.isLoading}
              rows={cities}
              columns={[
                {
                  key: "city",
                  label: "Market Hub",
                  render: (r: CityPerformance) => (
                    <div className="flex items-center gap-2.5">
                      <div className="flex size-8 items-center justify-center rounded-md bg-[#eff4ff] text-[#286cf0]">
                        <Globe2 className="size-4" />
                      </div>
                      <div>
                        <p className="font-semibold text-[#171717] text-xs">{r.city}</p>
                        <p className="text-[11px] text-[#717680]">{r.state}, India</p>
                      </div>
                    </div>
                  ),
                },
                {
                  key: "status",
                  label: "Status",
                  render: (r: CityPerformance) => <StatusPill value={r.status} />,
                },
                {
                  key: "orders",
                  label: "Orders",
                  render: (r: CityPerformance) => (
                    <div className="text-xs tabular-nums">
                      <span className="font-semibold text-[#171717]">{r.orders} Total</span>
                      <span className="text-[#717680] text-[11px] block">{r.delivered || 0} Delivered</span>
                    </div>
                  ),
                },
                {
                  key: "gmv",
                  label: "Gross GMV",
                  render: (r: CityPerformance) => (
                    <span className="inline-flex items-center rounded bg-[#ecfdf3] px-2 py-0.5 text-xs font-semibold text-[#027a48] border border-[#abefc6] tabular-nums">
                      {r.gmv}
                    </span>
                  ),
                },
                {
                  key: "aov",
                  label: "AOV",
                  render: (r: CityPerformance) => <span className="font-medium text-xs text-[#171717] tabular-nums">{r.aov}</span>,
                },
                {
                  key: "partners",
                  label: "Stores",
                  render: (r: CityPerformance) => (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#171717]">
                      <Store className="size-3.5 text-[#05ac5f]" /> {r.partners}
                    </span>
                  ),
                },
                {
                  key: "riders",
                  label: "Fleet",
                  render: (r: CityPerformance) => (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#171717]">
                      <Bike className="size-3.5 text-[#286cf0]" /> {r.riders}
                    </span>
                  ),
                },
                {
                  key: "customers",
                  label: "Users",
                  render: (r: CityPerformance) => (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#171717]">
                      <Users className="size-3.5 text-[#717680]" /> {r.customers}
                    </span>
                  ),
                },
                {
                  key: "growth",
                  label: "Velocity",
                  render: (r: CityPerformance) => (
                    <span className="text-xs font-semibold text-[#05ac5f] inline-flex items-center gap-0.5">
                      <ArrowUpRight className="size-3" /> {r.growth}
                    </span>
                  ),
                },
              ]}
            />
          </PanelCard>
        )}

        {/* TAB 3: SERVICE LINE ECONOMICS */}
        {activeTab === "services" && (
          <div className="space-y-4">
            <PanelCard title="Booking Volume by Service Line" icon={<Shirt className="size-4 text-[#286cf0]" />}>
              <AdaptiveDistributionChart
                data={serviceShareData}
                loading={analyticsQuery.isLoading}
                mode="bar"
                centerLabel="Bookings"
                valueFormat="number"
                heightClass="h-56"
              />
            </PanelCard>

            <PanelCard title={`Service Category Share (${services.length})`} icon={<Award className="size-4 text-[#286cf0]" />}>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {services.map((s: ServiceEconomics) => (
                  <div key={s.name} className="rounded-lg border border-[#e5e5e5] bg-white p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex size-9 items-center justify-center rounded-md bg-[#eff4ff] text-[#286cf0]">
                        {s.icon === "shirt" ? (
                          <Shirt className="size-4" />
                        ) : s.icon === "layers" ? (
                          <Layers className="size-4" />
                        ) : s.icon === "shield" ? (
                          <ShieldCheck className="size-4" />
                        ) : (
                          <Award className="size-4" />
                        )}
                      </div>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full border border-[#e5e5e5] bg-[#fafafa] text-[#171717] tabular-nums">
                        {s.sharePercent}% Share
                      </span>
                    </div>

                    <div>
                      <h4 className="font-semibold text-[#171717] text-sm">{s.name}</h4>
                      {s.description && <p className="text-[11px] text-[#717680] line-clamp-1">{s.description}</p>}
                    </div>

                    <div className="pt-2.5 border-t border-[#f0f0f0] flex items-center justify-between text-xs">
                      <div>
                        <span className="text-[11px] text-[#717680] block">Delivered Gross</span>
                        <span className="font-semibold text-[#171717] text-sm tabular-nums">{s.formattedRevenue}</span>
                      </div>
                      <div className="text-right">
                        <span className="text-[11px] text-[#717680] block">Bookings</span>
                        <span className="font-semibold text-[#171717] tabular-nums">{s.orders}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </PanelCard>
          </div>
        )}

        {/* TAB 4: DOWNLOADABLE EXECUTIVE REPORTS */}
        {activeTab === "reports" && (
          <PanelCard title={`Executive Audit Reports (${reports.length})`} icon={<FileText className="size-4 text-[#286cf0]" />}>
            <div className="rounded-lg border border-[#e5e5e5] overflow-hidden divide-y divide-[#e5e5e5]">
              {reports.map((rep: ReportFile) => (
                <div
                  key={rep.id}
                  className="p-3.5 flex flex-wrap items-center justify-between gap-3 bg-white hover:bg-[#fafafa] transition-colors text-xs"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`flex size-9 items-center justify-center rounded-md border ${
                        rep.format === "PDF"
                          ? "bg-[#fef3f2] border-[#fecdca] text-[#b42318]"
                          : "bg-[#ecfdf3] border-[#abefc6] text-[#027a48]"
                      }`}
                    >
                      {rep.format === "PDF" ? <FileText className="size-4" /> : <FileSpreadsheet className="size-4" />}
                    </div>
                    <div>
                      <p className="font-semibold text-[#171717]">{rep.name}</p>
                      <p className="text-[11px] text-[#717680]">
                        {rep.period} · {rep.fileSize} · {rep.generated}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <span className="rounded-full bg-[#ecfdf3] text-[#027a48] text-[11px] font-medium px-2 py-0.5 border border-[#abefc6]">
                      Ready
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDownloadReport(rep.type || "financial_pl", rep.name)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                    >
                      <FileDown className="size-3.5 text-[#05ac5f]" />
                      <span>Download {rep.format}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </PanelCard>
        )}
      </div>
    </AdminShell>
  );
}

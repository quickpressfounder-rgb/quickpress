import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  MapPin,
  Navigation,
  PieChart as PieChartIcon,
  RefreshCw,
  TrendingUp,
} from "lucide-react";

import {
  fetchFinanceV2Overview,
  type FinanceAreaRow,
  type FinanceKpiKey,
  type FinanceV2Filters,
} from "@/api/finance-v2";
import {
  AdaptiveDistributionChart,
  EyrisStackedBarChart,
  RevenueAreaChart,
  type FinancialDayPoint,
} from "@/components/AdminCharts";
import { PageHeaderBar, PanelCard, TappableKpiTile } from "@/components/layout/PagePrimitives";
import { AnimatedCounter } from "@/components/ui/AnimatedCounter";
import { DEFAULT_FINANCE_FILTERS, FinanceGlobalFilterBar } from "./FinanceGlobalFilterBar";
import { downloadFinanceCsv, formatExactInr, formatInr, KPI_LIST } from "./kpiMeta";

const PRIMARY_KPI_KEYS = new Set<FinanceKpiKey>(["revenue", "profit", "received", "orders"]);

export function OneViewCommandCenter() {
  const navigate = useNavigate();
  const [filters, setFilters] = useState<FinanceV2Filters>(DEFAULT_FINANCE_FILTERS);
  const [ledgerMode, setLedgerMode] = useState<"area" | "city" | "day">("area");
  const [trendMode, setTrendMode] = useState<"revenue" | "split">("revenue");
  const [distMode, setDistMode] = useState<"ring" | "bar">("ring");

  const overviewQuery = useQuery({
    queryKey: ["finance-v2", "overview", filters],
    queryFn: () => fetchFinanceV2Overview(filters),
    placeholderData: keepPreviousData,
  });

  const data = overviewQuery.data;
  const kpis = data?.kpis;
  const dayWise = data?.dayWise || [];
  const cityWise = data?.cityWise || [];
  const areaWise: FinanceAreaRow[] = data?.areaWise || [];
  const auditSummary = data?.orderAuditSummary;

  const chronoDays = useMemo(() => [...dayWise].reverse(), [dayWise]);

  const revSeries = useMemo(
    () =>
      chronoDays.map((d) => ({
        label: d.date,
        value: Number(d.revenue || 0),
        secondary: Number(d.orders || 0),
      })),
    [chronoDays]
  );

  const financialDayPoints = useMemo<FinancialDayPoint[]>(
    () =>
      chronoDays.map((d) => ({
        date: d.date,
        orders: Number(d.orders || 0),
        realizedOrders: Number(d.realizedOrders || 0),
        revenue: Number(d.revenue || 0),
        received: Number(d.received || 0),
        partnerPayout: Number(d.partnerPayout || 0),
        riderPayout: Number(d.riderPayout || 0),
        profit: Number(d.profit || 0),
      })),
    [chronoDays]
  );

  const rupeeSplitData = useMemo(() => {
    if (!auditSummary) return [];
    return [
      { label: "Partner Net", value: Math.max(0, Number(auditSummary.totalPartnerPayout || 0)) },
      { label: "Captain Net", value: Math.max(0, Number(auditSummary.totalRiderPayout || 0)) },
      { label: "QP Tax Held", value: Math.max(0, Number(auditSummary.totalQuickpressTaxHeld || 0)) },
      { label: "Gateway Fee", value: Math.max(0, Number(auditSummary.totalGatewayFee || 0)) },
      { label: "Net Margin", value: Math.max(0, Number(auditSummary.totalPlatformNetMargin || 0)) },
    ];
  }, [auditSummary]);

  const openKpiDetailPage = (kpiKey: FinanceKpiKey) => {
    void navigate({
      to: "/finance-engine/$kpiKey",
      params: { kpiKey },
      search: {
        timeframe: filters.timeframe,
        ...(filters.dateFrom ? { dateFrom: filters.dateFrom } : {}),
        ...(filters.dateTo ? { dateTo: filters.dateTo } : {}),
        ...(filters.city !== "all" ? { city: filters.city } : {}),
        ...(filters.area && filters.area !== "all" ? { area: filters.area } : {}),
        ...(filters.pincode && filters.pincode !== "all" ? { pincode: filters.pincode } : {}),
        ...(filters.partnerTrack !== "all" ? { partnerTrack: filters.partnerTrack } : {}),
        ...(filters.paymentMode !== "all" ? { paymentMode: filters.paymentMode } : {}),
        ...(filters.partnerId && filters.partnerId !== "all" ? { partnerId: filters.partnerId } : {}),
        ...(filters.riderId && filters.riderId !== "all" ? { riderId: filters.riderId } : {}),
      } as any,
    });
  };

  const handleExportActiveTable = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    if (ledgerMode === "area") {
      downloadFinanceCsv(
        `QuickPress_Area_Pincode_Finance_${stamp}.csv`,
        [
          "City",
          "Area",
          "Pincode",
          "Orders",
          "Delivered",
          "Customer Earned",
          "Partner Payout",
          "Rider Payout",
          "QuickPress Tax",
          "Partner GSTR-1",
          "TCS+TDS",
          "Discount",
          "Refund",
          "Net Profit",
        ],
        areaWise.map((a) => [
          a.city,
          a.area,
          a.pincode,
          a.orders,
          a.delivered,
          a.customerEarned,
          a.partnerPayout,
          a.riderPayout,
          a.quickpressTax,
          a.partnerTaxPassThrough,
          a.tcsTds,
          a.discount,
          a.refund,
          a.profit,
        ])
      );
      return;
    }
    if (ledgerMode === "city") {
      downloadFinanceCsv(
        `QuickPress_City_Finance_${stamp}.csv`,
        ["City", "Orders", "Delivered", "Revenue", "Partner Payout", "Rider Payout", "Discount", "Refund", "Net Profit"],
        cityWise.map((c) => [
          c.city,
          c.orders,
          c.delivered,
          c.revenue,
          c.partnerPayout,
          c.riderPayout,
          c.discount,
          c.refund,
          c.profit,
        ])
      );
      return;
    }
    downloadFinanceCsv(
      `QuickPress_Daily_Finance_${stamp}.csv`,
      ["Date (IST)", "Orders", "Realized", "Revenue", "Received", "Partner", "Rider", "Tax", "Discount", "Refund", "Opex", "Profit"],
      dayWise.map((d) => [
        d.date,
        d.orders,
        d.realizedOrders,
        d.revenue,
        d.received,
        d.partnerPayout,
        d.riderPayout,
        d.tax,
        d.discount,
        d.refund,
        d.expenses,
        d.profit,
      ])
    );
  };

  const primaryKpis = KPI_LIST.filter((k) => PRIMARY_KPI_KEYS.has(k.key));
  const secondaryKpis = KPI_LIST.filter((k) => !PRIMARY_KPI_KEYS.has(k.key));
  const varianceAbs = Math.abs(Number(auditSummary?.totalVariance || 0));
  const isReconciled = varianceAbs < 0.01 && (auditSummary?.unbalancedOrdersCount || 0) === 0;

  return (
    <div className="space-y-4">
      <PageHeaderBar
        eyebrow="Ek-Ek Paise Ka Hisab"
        title="One-View Business Position"
        actions={
          <>
            <button
              type="button"
              onClick={() => void overviewQuery.refetch()}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] transition-colors cursor-pointer"
            >
              <RefreshCw
                className={`size-3.5 ${overviewQuery.isFetching ? "animate-spin text-[#286cf0]" : ""}`}
              />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => void navigate({ to: "/finance-engine", search: { tab: "order-audit" } as any })}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] px-3 text-xs font-semibold text-white hover:bg-[#1f5ad1] transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="size-3.5" />
              <span>Order Audit Ledger</span>
            </button>
          </>
        }
      />

      <FinanceGlobalFilterBar
        filters={filters}
        onChange={setFilters}
        availableCities={data?.availableCities || []}
        availableAreas={data?.availableAreas || []}
        availablePincodes={data?.availablePincodes || []}
        availablePartners={data?.availablePartners || []}
        availableRiders={data?.availableRiders || []}
      />

      {/* Zero-Sum Paisa Equation Proof Strip */}
      {auditSummary ? (
        <div className="rounded-lg border border-[#e5e5e5] bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#171717]">
            <span className="font-semibold text-[#286cf0] uppercase tracking-wider text-[11px]">
              Zero-Sum Equation
            </span>
            <span className="font-bold tabular-nums">
              Customer Paid {formatExactInr(auditSummary.totalCustomerPaid)}
            </span>
            <span className="text-[#717680]">=</span>
            <span className="tabular-nums">
              Partner <strong>{formatExactInr(auditSummary.totalPartnerPayout)}</strong>
            </span>
            <span className="text-[#717680]">+</span>
            <span className="tabular-nums">
              Rider <strong>{formatExactInr(auditSummary.totalRiderPayout)}</strong>
            </span>
            <span className="text-[#717680]">+</span>
            <span className="tabular-nums">
              QP Tax <strong>{formatExactInr(auditSummary.totalQuickpressTaxHeld)}</strong>
            </span>
            <span className="text-[#717680]">+</span>
            <span className="tabular-nums">
              Gateway <strong>{formatExactInr(auditSummary.totalGatewayFee)}</strong>
            </span>
            <span className="text-[#717680]">+</span>
            <span className="tabular-nums">
              Net Margin{" "}
              <strong
                className={
                  Number(auditSummary.totalPlatformNetMargin || 0) >= 0
                    ? "text-[#05ac5f]"
                    : "text-[#eb4137]"
                }
              >
                {formatExactInr(auditSummary.totalPlatformNetMargin)}
              </strong>
            </span>
          </div>

          <button
            type="button"
            onClick={() =>
              void navigate({ to: "/finance-engine", search: { tab: "order-audit" } as any })
            }
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
              isReconciled
                ? "border-[#05ac5f]/30 bg-[#05ac5f]/8 text-[#048a4c]"
                : "border-[#eb4137]/30 bg-[#eb4137]/8 text-[#eb4137]"
            }`}
          >
            {isReconciled ? (
              <CheckCircle2 className="size-3.5" />
            ) : (
              <AlertTriangle className="size-3.5" />
            )}
            <span>
              {isReconciled
                ? `Reconciled ₹0.00 Variance (${auditSummary.balancedOrdersCount} orders)`
                : `Variance ${formatExactInr(auditSummary.totalVariance)} (${auditSummary.unbalancedOrdersCount} alerts)`}
            </span>
          </button>
        </div>
      ) : null}

      {/* Top Primary 4 KPI Tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {primaryKpis.map((item) => {
          const Icon = item.icon;
          const card = kpis?.[item.key];
          const rawValue = item.isCount ? Number(card?.count ?? 0) : Number(card?.amount ?? 0);
          const tone =
            item.key === "profit"
              ? rawValue >= 0
                ? "primary"
                : "danger"
              : item.key === "revenue"
              ? "primary"
              : "default";

          return (
            <TappableKpiTile
              key={item.key}
              label={card?.label || item.label}
              icon={<Icon className="size-4" />}
              tone={tone}
              badge={
                <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#286cf0] opacity-75 group-hover:opacity-100">
                  <span>Open</span>
                  <ArrowUpRight className="size-3" />
                </span>
              }
              value={
                overviewQuery.isLoading && !data ? (
                  "—"
                ) : (
                  <AnimatedCounter
                    value={rawValue}
                    format={item.isCount ? "number" : "inr"}
                    decimals={item.isCount ? 0 : 2}
                  />
                )
              }
              subtext={
                <span className="truncate">{card?.subtext || "Tap to open ledger"}</span>
              }
              onClick={() => openKpiDetailPage(item.key)}
            />
          );
        })}
      </div>

      {/* Secondary 9 Detailed Financial, Payout & Statutory Tax KPI Tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5">
        {secondaryKpis.map((item) => {
          const Icon = item.icon;
          const card = kpis?.[item.key];
          const rawValue = Number(card?.amount ?? 0);
          const tone =
            item.key === "refund" && rawValue > 0
              ? "danger"
              : item.key === "tax" && Number(card?.["netTaxPayable"] ?? 0) > 0
              ? "warning"
              : "default";

          return (
            <TappableKpiTile
              key={item.key}
              label={card?.label || item.label}
              icon={<Icon className="size-4" />}
              tone={tone}
              badge={
                <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#717680] group-hover:text-[#286cf0]">
                  <ArrowUpRight className="size-3.5" />
                </span>
              }
              value={
                overviewQuery.isLoading && !data ? (
                  "—"
                ) : (
                  <AnimatedCounter value={rawValue} format="inr" decimals={2} />
                )
              }
              subtext={<span className="truncate">{card?.subtext || "Tap for details"}</span>}
              onClick={() => openKpiDetailPage(item.key)}
            />
          );
        })}
      </div>

      {/* Eyris Analytics Pair: Trend Area/Stacked + Zero-Sum Split Ring */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7">
          <PanelCard
            title="Daily Revenue & Split Flow"
            icon={<TrendingUp className="size-4" />}
            actions={
              <div className="inline-flex items-center rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-0.5">
                <button
                  type="button"
                  onClick={() => setTrendMode("revenue")}
                  className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                    trendMode === "revenue"
                      ? "bg-white text-[#286cf0] shadow-xs border border-[#e5e5e5]"
                      : "text-[#717680] hover:text-[#171717]"
                  }`}
                >
                  Revenue
                </button>
                <button
                  type="button"
                  onClick={() => setTrendMode("split")}
                  className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                    trendMode === "split"
                      ? "bg-white text-[#286cf0] shadow-xs border border-[#e5e5e5]"
                      : "text-[#717680] hover:text-[#171717]"
                  }`}
                >
                  Payout vs Margin
                </button>
              </div>
            }
          >
            {trendMode === "revenue" ? (
              <RevenueAreaChart data={revSeries} loading={overviewQuery.isLoading && !data} />
            ) : (
              <EyrisStackedBarChart
                data={financialDayPoints}
                loading={overviewQuery.isLoading && !data}
              />
            )}
          </PanelCard>
        </div>

        <div className="lg:col-span-5">
          <PanelCard
            title="Every Rupee Allocation"
            icon={<PieChartIcon className="size-4" />}
            actions={
              <div className="inline-flex items-center rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-0.5">
                <button
                  type="button"
                  onClick={() => setDistMode("ring")}
                  className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                    distMode === "ring"
                      ? "bg-white text-[#286cf0] shadow-xs border border-[#e5e5e5]"
                      : "text-[#717680] hover:text-[#171717]"
                  }`}
                >
                  Ring
                </button>
                <button
                  type="button"
                  onClick={() => setDistMode("bar")}
                  className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                    distMode === "bar"
                      ? "bg-white text-[#286cf0] shadow-xs border border-[#e5e5e5]"
                      : "text-[#717680] hover:text-[#171717]"
                  }`}
                >
                  Bar
                </button>
              </div>
            }
          >
            <AdaptiveDistributionChart
              data={rupeeSplitData}
              loading={overviewQuery.isLoading && !data}
              mode={distMode}
              centerLabel="Collected"
              valueFormat="inr"
              heightClass="h-[220px]"
            />
            {auditSummary ? (
              <div className="mt-3 pt-2.5 border-t border-[#e5e5e5]/70 grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                <div className="flex items-center justify-between gap-1 rounded-md bg-[#fafafa] px-2 py-1">
                  <span className="text-[#717680]">Partner GSTR-1</span>
                  <span className="font-semibold text-[#171717] tabular-nums">
                    {formatInr(auditSummary.totalPartnerPassThroughGst)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1 rounded-md bg-[#fafafa] px-2 py-1">
                  <span className="text-[#717680]">QP Tax Held</span>
                  <span className="font-semibold text-[#171717] tabular-nums">
                    {formatInr(auditSummary.totalQuickpressTaxHeld)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-1 rounded-md bg-[#fafafa] px-2 py-1">
                  <span className="text-[#717680]">Net Margin</span>
                  <span
                    className={`font-semibold tabular-nums ${
                      Number(auditSummary.totalPlatformNetMargin || 0) >= 0
                        ? "text-[#05ac5f]"
                        : "text-[#eb4137]"
                    }`}
                  >
                    {formatInr(auditSummary.totalPlatformNetMargin)}
                  </span>
                </div>
              </div>
            ) : null}
          </PanelCard>
        </div>
      </div>

      {/* Bottom Switchable Financial Ledgers: Area/PIN-Wise | City-Wise | Day-Wise */}
      <PanelCard
        title="Financial Breakdown Ledger"
        icon={
          ledgerMode === "area" ? (
            <Navigation className="size-4" />
          ) : ledgerMode === "city" ? (
            <MapPin className="size-4" />
          ) : (
            <Calendar className="size-4" />
          )
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-0.5">
              {[
                { id: "area", label: `Area / PIN (${areaWise.length})` },
                { id: "city", label: `City-Wise (${cityWise.length})` },
                { id: "day", label: `Day-Wise (${dayWise.length})` },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setLedgerMode(t.id as "area" | "city" | "day")}
                  className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                    ledgerMode === t.id
                      ? "bg-white text-[#286cf0] shadow-xs border border-[#e5e5e5]"
                      : "text-[#717680] hover:text-[#171717]"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleExportActiveTable}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <Download className="size-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        }
      >
        {ledgerMode === "area" && (
          <div className="overflow-x-auto">
            {areaWise.length === 0 ? (
              <div className="p-8 text-center text-xs font-medium text-[#717680]">
                No area or pincode financial records in selected filter range.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                  <tr>
                    <th className="py-2.5 px-3">City / Area</th>
                    <th className="py-2.5 px-3">PIN</th>
                    <th className="py-2.5 px-3 text-right">Orders</th>
                    <th className="py-2.5 px-3 text-right">Cust. Earned</th>
                    <th className="py-2.5 px-3 text-right">Partner</th>
                    <th className="py-2.5 px-3 text-right">Rider</th>
                    <th className="py-2.5 px-3 text-right">QP Tax</th>
                    <th className="py-2.5 px-3 text-right">Partner GST</th>
                    <th className="py-2.5 px-3 text-right">TCS+TDS</th>
                    <th className="py-2.5 px-3 text-right">Discount</th>
                    <th className="py-2.5 px-3 text-right">Refund</th>
                    <th className="py-2.5 px-3 text-right">Net Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5]/70">
                  {areaWise.map((row) => {
                    const selected =
                      filters.city === row.city &&
                      (filters.area || "all") === row.area &&
                      (filters.pincode || "all") === row.pincode;
                    return (
                      <tr
                        key={`${row.city}-${row.area}-${row.pincode}`}
                        onClick={() =>
                          setFilters({
                            ...filters,
                            city: selected ? "all" : row.city,
                            area: selected ? "all" : row.area,
                            pincode: selected ? "all" : row.pincode,
                          })
                        }
                        className={`hover:bg-[#fafafa] cursor-pointer ${
                          selected ? "bg-[#286cf0]/5" : ""
                        }`}
                      >
                        <td className="py-2.5 px-3">
                          <span className="font-semibold text-[#171717]">{row.area}</span>
                          <span className="ml-1.5 text-[11px] text-[#717680]">{row.city}</span>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[#717680]">{row.pincode}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                          {row.orders}{" "}
                          <span className="text-[10px]">({row.delivered})</span>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-medium text-[#171717]">
                          {formatExactInr(row.customerEarned)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#171717]">
                          {formatExactInr(row.partnerPayout)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#171717]">
                          {formatExactInr(row.riderPayout)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#171717]">
                          {formatExactInr(row.quickpressTax)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                          {formatExactInr(row.partnerTaxPassThrough)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                          {formatExactInr(row.tcsTds)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                          {formatExactInr(row.discount)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#eb4137]">
                          {formatExactInr(row.refund)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right tabular-nums font-semibold ${
                            row.profit >= 0 ? "text-[#05ac5f]" : "text-[#eb4137]"
                          }`}
                        >
                          {formatExactInr(row.profit)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {ledgerMode === "city" && (
          <div className="overflow-x-auto">
            {cityWise.length === 0 ? (
              <div className="p-8 text-center text-xs font-medium text-[#717680]">
                No city activity in selected filter range.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                  <tr>
                    <th className="py-2.5 px-3">City</th>
                    <th className="py-2.5 px-3 text-right">Orders</th>
                    <th className="py-2.5 px-3 text-right">Revenue</th>
                    <th className="py-2.5 px-3 text-right">Partner</th>
                    <th className="py-2.5 px-3 text-right">Rider</th>
                    <th className="py-2.5 px-3 text-right">Discount</th>
                    <th className="py-2.5 px-3 text-right">Refund</th>
                    <th className="py-2.5 px-3 text-right">Net Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5]/70">
                  {cityWise.map((c) => {
                    const isSelected = filters.city === c.city;
                    return (
                      <tr
                        key={c.city}
                        onClick={() =>
                          setFilters({
                            ...filters,
                            city: isSelected ? "all" : c.city,
                            area: "all",
                            pincode: "all",
                          })
                        }
                        className={`hover:bg-[#fafafa] cursor-pointer ${
                          isSelected ? "bg-[#286cf0]/5" : ""
                        }`}
                      >
                        <td className="py-2.5 px-3 font-semibold text-[#171717]">{c.city}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                          {c.orders} <span className="text-[10px]">({c.delivered})</span>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-medium text-[#171717]">
                          {formatExactInr(c.revenue)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#171717]">
                          {formatExactInr(c.partnerPayout)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#171717]">
                          {formatExactInr(c.riderPayout)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                          {formatExactInr(c.discount)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[#eb4137]">
                          {formatExactInr(c.refund)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right tabular-nums font-semibold ${
                            c.profit >= 0 ? "text-[#05ac5f]" : "text-[#eb4137]"
                          }`}
                        >
                          {formatExactInr(c.profit)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {ledgerMode === "day" && (
          <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
            {dayWise.length === 0 ? (
              <div className="p-8 text-center text-xs font-medium text-[#717680]">
                No daily orders or transactions match these filters.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold sticky top-0">
                  <tr>
                    <th className="py-2.5 px-3">Date (IST)</th>
                    <th className="py-2.5 px-3 text-right">Orders</th>
                    <th className="py-2.5 px-3 text-right">Revenue</th>
                    <th className="py-2.5 px-3 text-right">Received</th>
                    <th className="py-2.5 px-3 text-right">Partner</th>
                    <th className="py-2.5 px-3 text-right">Rider</th>
                    <th className="py-2.5 px-3 text-right">Tax</th>
                    <th className="py-2.5 px-3 text-right">Discount</th>
                    <th className="py-2.5 px-3 text-right">Refund</th>
                    <th className="py-2.5 px-3 text-right">Opex</th>
                    <th className="py-2.5 px-3 text-right">Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5]/70">
                  {dayWise.map((row) => (
                    <tr
                      key={row.date}
                      onClick={() => {
                        if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date)) return;
                        setFilters({
                          ...filters,
                          dateFrom: row.date,
                          dateTo: row.date,
                        });
                      }}
                      className="hover:bg-[#fafafa] cursor-pointer"
                    >
                      <td className="py-2.5 px-3 font-mono font-semibold text-[#171717]">
                        {row.date}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                        {row.orders}
                        <span className="ml-1 text-[10px]">({row.realizedOrders})</span>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-medium text-[#171717]">
                        {formatExactInr(row.revenue)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-medium text-[#05ac5f]">
                        {formatExactInr(row.received)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#171717]">
                        {formatExactInr(row.partnerPayout)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#171717]">
                        {formatExactInr(row.riderPayout)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#171717]">
                        {formatExactInr(row.tax)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                        {formatExactInr(row.discount)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#eb4137]">
                        {formatExactInr(row.refund)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                        {formatExactInr(row.expenses)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right tabular-nums font-semibold ${
                          row.profit >= 0 ? "text-[#05ac5f]" : "text-[#eb4137]"
                        }`}
                      >
                        {formatExactInr(row.profit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </PanelCard>
    </div>
  );
}

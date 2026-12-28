import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  MapPin,
  Navigation,
  PieChart as PieChartIcon,
  RefreshCw,
  Search,
  TrendingUp,
  X,
} from "lucide-react";

import {
  fetchFinanceV2Overview,
  fetchFinanceV2Transactions,
  type FinanceAreaRow,
  type FinanceGlobalTransaction,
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

const SOURCE_APP_FILTERS = [
  "all",
  "Customer",
  "Captain",
  "Partner",
  "Admin CRM",
  "Treasury",
  "Tax",
] as const;

export function OneViewCommandCenter() {
  const navigate = useNavigate();
  const [filters, setFilters] = useState<FinanceV2Filters>(DEFAULT_FINANCE_FILTERS);
  const [ledgerMode, setLedgerMode] = useState<"tx" | "area" | "city" | "day">("tx");
  const [trendMode, setTrendMode] = useState<"revenue" | "split">("revenue");
  const [distMode, setDistMode] = useState<"ring" | "bar">("ring");

  const [txSourceApp, setTxSourceApp] = useState<string>("all");
  const [txSearch, setTxSearch] = useState<string>("");
  const [debouncedTxSearch, setDebouncedTxSearch] = useState<string>("");
  const [selectedTx, setSelectedTx] = useState<FinanceGlobalTransaction | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedTxSearch(txSearch), 220);
    return () => clearTimeout(t);
  }, [txSearch]);

  const overviewQuery = useQuery({
    queryKey: ["finance-v2", "overview", filters],
    queryFn: () => fetchFinanceV2Overview(filters),
    placeholderData: keepPreviousData,
  });

  const txQuery = useQuery({
    queryKey: ["finance-v2", "global-transactions", filters, txSourceApp, debouncedTxSearch],
    queryFn: () => fetchFinanceV2Transactions(filters, txSourceApp, debouncedTxSearch, 250),
    placeholderData: keepPreviousData,
    enabled: ledgerMode === "tx",
  });

  const data = overviewQuery.data;
  const kpis = data?.kpis;
  const pnlWaterfall = data?.pnlWaterfall || [];
  const dayWise = data?.dayWise || [];
  const cityWise = data?.cityWise || [];
  const areaWise: FinanceAreaRow[] = data?.areaWise || [];
  const auditSummary = data?.orderAuditSummary;
  const txRows: FinanceGlobalTransaction[] =
    txQuery.data?.rows ?? data?.globalTransactions ?? [];
  const txSourceCounts = txQuery.data?.sourceCounts;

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

  const buildFilterSearch = (f: Partial<FinanceV2Filters>) =>
    ({
      timeframe: f.timeframe || "all",
      ...(f.dateFrom ? { dateFrom: f.dateFrom } : {}),
      ...(f.dateTo ? { dateTo: f.dateTo } : {}),
      ...(f.city && f.city !== "all" ? { city: f.city } : {}),
      ...(f.area && f.area !== "all" ? { area: f.area } : {}),
      ...(f.pincode && f.pincode !== "all" ? { pincode: f.pincode } : {}),
      ...(f.partnerTrack && f.partnerTrack !== "all" ? { partnerTrack: f.partnerTrack } : {}),
      ...(f.paymentMode && f.paymentMode !== "all" ? { paymentMode: f.paymentMode } : {}),
      ...(f.partnerId && f.partnerId !== "all" ? { partnerId: f.partnerId } : {}),
      ...(f.riderId && f.riderId !== "all" ? { riderId: f.riderId } : {}),
    }) as any;

  const openKpiDetailPage = (kpiKey: FinanceKpiKey) => {
    if (kpiKey === "today_payouts") {
      void navigate({
        to: "/finance-engine/today-payouts" as any,
        search: buildFilterSearch(filters),
      });
      return;
    }
    void navigate({
      to: "/finance-engine/$kpiKey",
      params: { kpiKey },
      search: buildFilterSearch(filters),
    });
  };

  const openScopePage = (overrides: Partial<FinanceV2Filters>) => {
    void navigate({
      to: "/finance-engine/scope" as any,
      search: buildFilterSearch({ ...filters, ...overrides }),
    });
  };

  const handleExportActiveTable = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    if (ledgerMode === "tx") {
      downloadFinanceCsv(
        `QuickPress_Global_Finance_Transactions_${stamp}.csv`,
        [
          "Time (IST)",
          "Source App",
          "Event Type",
          "Title",
          "Direction",
          "Amount",
          "Mode",
          "Status",
          "Actor",
          "Counterparty",
          "City",
          "Area",
          "Reference",
        ],
        txRows.map((t) => [
          t.timestamp,
          t.sourceApp,
          t.eventType,
          t.title,
          t.direction,
          t.amount,
          t.paymentMode,
          t.status,
          t.actorName,
          t.counterpartyName,
          t.city,
          t.area,
          t.reference,
        ])
      );
      return;
    }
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
          "Coupon Discount",
          "Extra Discount",
          "Other Disc/Subsidy",
          "Direct Discounts",
          "Refund",
          "Gross Profit",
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
          a.couponDiscount ?? 0,
          a.extraDiscount ?? 0,
          a.otherDiscount ?? 0,
          a.discount,
          a.refund,
          a.grossProfit ?? a.profit,
          a.netProfit ?? a.profit,
        ])
      );
      return;
    }
    if (ledgerMode === "city") {
      downloadFinanceCsv(
        `QuickPress_City_Finance_${stamp}.csv`,
        [
          "City",
          "Orders",
          "Delivered",
          "Revenue",
          "Partner Payout",
          "Rider Payout",
          "Coupon",
          "Extra Disc",
          "Other/Sub",
          "Direct Disc",
          "Refund",
          "Gross Profit",
          "Net Profit",
        ],
        cityWise.map((c) => [
          c.city,
          c.orders,
          c.delivered,
          c.revenue,
          c.partnerPayout,
          c.riderPayout,
          c.couponDiscount ?? 0,
          c.extraDiscount ?? 0,
          c.otherDiscount ?? 0,
          c.discount,
          c.refund,
          c.grossProfit ?? c.profit,
          c.netProfit ?? c.profit,
        ])
      );
      return;
    }
    downloadFinanceCsv(
      `QuickPress_Daily_Finance_${stamp}.csv`,
      [
        "Date (IST)",
        "Orders",
        "Realized",
        "Revenue",
        "Received",
        "Partner",
        "Rider",
        "Tax",
        "Coupon",
        "Extra Disc",
        "Other/Sub",
        "Direct Disc",
        "Refund",
        "Opex",
        "Gross Profit",
        "Net Profit",
      ],
      dayWise.map((d) => [
        d.date,
        d.orders,
        d.realizedOrders,
        d.revenue,
        d.received,
        d.partnerPayout,
        d.riderPayout,
        d.tax,
        d.couponDiscount ?? 0,
        d.extraDiscount ?? 0,
        d.otherDiscount ?? 0,
        d.discount,
        d.refund,
        d.expenses,
        d.grossProfit ?? d.profit,
        d.netProfit ?? d.profit,
      ])
    );
  };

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
              onClick={() =>
                void navigate({
                  to: "/finance-engine/today-payouts" as any,
                  search: buildFilterSearch(filters),
                })
              }
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-semibold text-[#171717] hover:bg-[#fafafa] transition-colors cursor-pointer"
            >
              <span>Today Payouts</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void navigate({ to: "/finance-engine", search: { tab: "order-audit" } as any })
              }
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

      {/* Uniform 6-6-6 Equal-Size 18 KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
        {KPI_LIST.map((item) => {
          const Icon = item.icon;
          const card = kpis?.[item.key];
          const rawValue = item.isCount ? Number(card?.count ?? 0) : Number(card?.amount ?? 0);
          const tone =
            item.key === "refund" && rawValue > 0
              ? "danger"
              : item.key === "profit" || item.key === "net_profit"
              ? rawValue >= 0
                ? "primary"
                : "danger"
              : item.key === "revenue" || (item.key === "today_payouts" && rawValue > 0)
              ? "primary"
              : (item.key === "tax" && Number(card?.["netTaxPayable"] ?? 0) > 0) ||
                (item.key === "cod_vault" && rawValue > 0) ||
                ((item.key === "extra_discount" || item.key === "other_discount") && rawValue > 0)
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
                  <AnimatedCounter
                    value={rawValue}
                    format={item.isCount ? "number" : "inr"}
                    decimals={item.isCount ? 0 : 2}
                  />
                )
              }
              subtext={
                <span className="truncate">{card?.subtext || "Tap to open details"}</span>
              }
              onClick={() => openKpiDetailPage(item.key)}
            />
          );
        })}
      </div>

      {/* True Bottom-Line P&L Waterfall Bridge */}
      {pnlWaterfall.length > 0 ? (
        <div className="rounded-lg border border-[#e5e5e5] bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#e5e5e5]">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#286cf0]">
                Profit &amp; Discount P&amp;L Bridge
              </p>
              <h3 className="text-sm font-semibold text-[#171717]">
                Gross Operating Profit to True Net Profit Reconciliation
              </h3>
            </div>
            <button
              type="button"
              onClick={() => openKpiDetailPage("net_profit")}
              className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2.5 py-1 text-xs font-medium text-[#286cf0] hover:bg-[#fafafa] cursor-pointer"
            >
              <span>Inspect Net Profit P&amp;L</span>
              <ArrowUpRight className="size-3.5" />
            </button>
          </div>
          <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9 gap-2.5">
            {pnlWaterfall.map((step) => {
              const stepRouteMap: Record<string, FinanceKpiKey> = {
                gross_profit: "profit",
                coupon: "coupon",
                extra_discount: "extra_discount",
                delivery_subsidy: "other_discount",
                loyalty_cashback: "other_discount",
                refer: "refer",
                gateway: "net_profit",
                opex: "net_profit",
                net_profit: "net_profit",
              };
              const targetKey = stepRouteMap[step.key] || "net_profit";
              const isNet = step.key === "net_profit";
              const isGross = step.key === "gross_profit";
              return (
                <button
                  key={step.key}
                  type="button"
                  onClick={() => openKpiDetailPage(targetKey)}
                  className={`rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                    isNet
                      ? step.amount >= 0
                        ? "border-[#05ac5f]/40 bg-[#05ac5f]/6 hover:border-[#05ac5f]"
                        : "border-[#eb4137]/40 bg-[#eb4137]/6 hover:border-[#eb4137]"
                      : isGross
                      ? "border-[#286cf0]/30 bg-[#286cf0]/5 hover:border-[#286cf0]"
                      : "border-[#e5e5e5] bg-[#fafafa] hover:border-[#286cf0]/50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#717680] truncate">
                      {step.category}
                    </span>
                    {typeof step.pctOfRevenue === "number" ? (
                      <span className="text-[10px] font-semibold text-[#048a4c]">
                        {step.pctOfRevenue.toFixed(1)}%
                      </span>
                    ) : null}
                  </div>
                  <p
                    className={`mt-1 text-sm font-semibold tabular-nums ${
                      step.tone === "positive"
                        ? isGross
                          ? "text-[#286cf0]"
                          : "text-[#048a4c]"
                        : "text-[#eb4137]"
                    }`}
                  >
                    {formatExactInr(step.amount)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#717680] line-clamp-2 leading-snug">
                    {step.label}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Eyris Analytics Pair */}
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

      {/* Bottom Financial Breakdown Ledger: Latest Transactions (All Apps) | Area/PIN | City-Wise | Day-Wise */}
      <PanelCard
        title="Financial Breakdown Ledger"
        icon={
          ledgerMode === "tx" ? (
            <Activity className="size-4" />
          ) : ledgerMode === "area" ? (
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
                { id: "tx", label: `Latest Transactions (${txRows.length})` },
                { id: "area", label: `Area / PIN (${areaWise.length})` },
                { id: "city", label: `City-Wise (${cityWise.length})` },
                { id: "day", label: `Day-Wise (${dayWise.length})` },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setLedgerMode(t.id as "tx" | "area" | "city" | "day")}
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
        {ledgerMode === "tx" && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {SOURCE_APP_FILTERS.map((src) => {
                  const cnt = txSourceCounts?.[src];
                  const active = txSourceApp === src;
                  return (
                    <button
                      key={src}
                      type="button"
                      onClick={() => setTxSourceApp(src)}
                      className={`h-7 rounded-md px-2.5 text-[11px] font-semibold transition-colors cursor-pointer border ${
                        active
                          ? "bg-[#286cf0] border-[#286cf0] text-white"
                          : "bg-white border-[#e5e5e5] text-[#717680] hover:text-[#171717]"
                      }`}
                    >
                      {src === "all" ? "All Apps" : src}
                      {cnt !== undefined ? ` (${cnt})` : ""}
                    </button>
                  );
                })}
              </div>

              <div className="relative w-60">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
                <input
                  value={txSearch}
                  onChange={(e) => setTxSearch(e.target.value)}
                  placeholder="Search order, UTR, wallet, rider..."
                  className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white pl-8 pr-3 text-xs text-[#171717] placeholder:text-[#717680] focus:border-[#286cf0] focus:outline-none"
                />
              </div>
            </div>

            {txQuery.isLoading && !txRows.length ? (
              <div className="p-8 text-center text-xs font-medium text-[#717680]">
                Loading live cross-app financial transactions...
              </div>
            ) : txRows.length === 0 ? (
              <div className="p-8 text-center text-xs font-medium text-[#717680]">
                No financial transactions recorded in selected filter window.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[440px] overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3">Date / Time</th>
                      <th className="py-2.5 px-3">Source App</th>
                      <th className="py-2.5 px-3">Transaction / Event</th>
                      <th className="py-2.5 px-3">Actor / Counterparty</th>
                      <th className="py-2.5 px-3">City / Area</th>
                      <th className="py-2.5 px-3">Mode / Ref</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                      <th className="py-2.5 px-3 text-right">Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e5e5e5]/70">
                    {txRows.map((tx) => {
                      const isInflow = tx.direction === "credit";
                      const isNeg = tx.direction === "refund" || tx.direction === "debit";
                      return (
                        <tr
                          key={tx.txId}
                          onClick={() => setSelectedTx(tx)}
                          className="hover:bg-[#fafafa] cursor-pointer"
                        >
                          <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px] text-[#717680]">
                            <div>{tx.ymd}</div>
                            {tx.timestamp && tx.timestamp.length >= 16 ? (
                              <div className="text-[10px]">{tx.timestamp.slice(11, 16)} IST</div>
                            ) : null}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="inline-flex items-center rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2 py-0.5 text-[11px] font-semibold text-[#171717]">
                              {tx.sourceApp}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-[#171717] truncate max-w-[230px]">
                              {tx.title}
                            </div>
                            <div className="text-[11px] text-[#717680]">{tx.eventType}</div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-[#171717] truncate max-w-[170px]">
                              {tx.actorName}
                            </div>
                            <div className="text-[11px] text-[#717680] truncate max-w-[170px]">
                              {tx.counterpartyName}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-[#717680]">
                            <div>{tx.city}</div>
                            {tx.area ? <div className="text-[10px]">{tx.area}</div> : null}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="font-medium text-[#171717]">{tx.paymentMode}</div>
                            <div className="text-[10px] font-mono text-[#717680] truncate max-w-[110px]">
                              {tx.reference || tx.status}
                            </div>
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right tabular-nums font-semibold whitespace-nowrap ${
                              isInflow
                                ? "text-[#05ac5f]"
                                : isNeg
                                ? "text-[#eb4137]"
                                : "text-[#286cf0]"
                            }`}
                          >
                            {isInflow ? "+" : isNeg ? "-" : ""}
                            {formatExactInr(tx.amount)}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <span className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#286cf0]">
                              Open
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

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
                    <th className="py-2.5 px-3 text-right">Coupon</th>
                    <th className="py-2.5 px-3 text-right">Extra</th>
                    <th className="py-2.5 px-3 text-right">Other/Sub</th>
                    <th className="py-2.5 px-3 text-right">Refund</th>
                    <th className="py-2.5 px-3 text-right">Net Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5]/70">
                  {areaWise.map((row) => (
                    <tr
                      key={`${row.city}-${row.area}-${row.pincode}`}
                      onClick={() =>
                        openScopePage({
                          city: row.city,
                          area: row.area,
                          pincode: row.pincode !== "—" ? row.pincode : "all",
                        })
                      }
                      className="hover:bg-[#fafafa] cursor-pointer"
                    >
                      <td className="py-2.5 px-3">
                        <span className="font-semibold text-[#286cf0] hover:underline">
                          {row.area}
                        </span>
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
                        {formatExactInr(row.couponDiscount ?? 0)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                        {formatExactInr(row.extraDiscount ?? 0)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                        {formatExactInr(row.otherDiscount ?? 0)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#eb4137]">
                        {formatExactInr(row.refund)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right tabular-nums font-semibold ${
                          (row.netProfit ?? row.profit) >= 0 ? "text-[#05ac5f]" : "text-[#eb4137]"
                        }`}
                      >
                        {formatExactInr(row.netProfit ?? row.profit)}
                      </td>
                    </tr>
                  ))}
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
                    <th className="py-2.5 px-3 text-right">Coupon</th>
                    <th className="py-2.5 px-3 text-right">Extra</th>
                    <th className="py-2.5 px-3 text-right">Other/Sub</th>
                    <th className="py-2.5 px-3 text-right">Refund</th>
                    <th className="py-2.5 px-3 text-right">Net Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5]/70">
                  {cityWise.map((c) => (
                    <tr
                      key={c.city}
                      onClick={() => openScopePage({ city: c.city, area: "all", pincode: "all" })}
                      className="hover:bg-[#fafafa] cursor-pointer"
                    >
                      <td className="py-2.5 px-3 font-semibold text-[#286cf0] hover:underline">
                        {c.city}
                      </td>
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
                        {formatExactInr(c.couponDiscount ?? 0)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                        {formatExactInr(c.extraDiscount ?? 0)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                        {formatExactInr(c.otherDiscount ?? 0)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#eb4137]">
                        {formatExactInr(c.refund)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right tabular-nums font-semibold ${
                          (c.netProfit ?? c.profit) >= 0 ? "text-[#05ac5f]" : "text-[#eb4137]"
                        }`}
                      >
                        {formatExactInr(c.netProfit ?? c.profit)}
                      </td>
                    </tr>
                  ))}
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
                    <th className="py-2.5 px-3 text-right">Coupon</th>
                    <th className="py-2.5 px-3 text-right">Extra</th>
                    <th className="py-2.5 px-3 text-right">Other/Sub</th>
                    <th className="py-2.5 px-3 text-right">Refund</th>
                    <th className="py-2.5 px-3 text-right">Opex</th>
                    <th className="py-2.5 px-3 text-right">Net Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5]/70">
                  {dayWise.map((row) => (
                    <tr
                      key={row.date}
                      onClick={() => {
                        if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date)) return;
                        openScopePage({ dateFrom: row.date, dateTo: row.date });
                      }}
                      className="hover:bg-[#fafafa] cursor-pointer"
                    >
                      <td className="py-2.5 px-3 font-mono font-semibold text-[#286cf0] hover:underline">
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
                        {formatExactInr(row.couponDiscount ?? 0)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                        {formatExactInr(row.extraDiscount ?? 0)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                        {formatExactInr(row.otherDiscount ?? 0)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#eb4137]">
                        {formatExactInr(row.refund)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                        {formatExactInr(row.expenses)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right tabular-nums font-semibold ${
                          (row.netProfit ?? row.profit) >= 0 ? "text-[#05ac5f]" : "text-[#eb4137]"
                        }`}
                      >
                        {formatExactInr(row.netProfit ?? row.profit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </PanelCard>

      {/* Global Transaction Detail Drawer */}
      {selectedTx ? (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/35"
          onClick={() => setSelectedTx(null)}
        >
          <div
            className="h-full w-full max-w-lg bg-white border-l border-[#e5e5e5] flex flex-col shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#e5e5e5] px-5 py-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#286cf0]">
                  {selectedTx.sourceApp} · {selectedTx.eventType}
                </p>
                <h3 className="text-base font-semibold text-[#171717]">{selectedTx.title}</h3>
                <p className="text-xs text-[#717680]">
                  {selectedTx.timestamp || selectedTx.ymd}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTx(null)}
                className="flex size-8 items-center justify-center rounded-lg border border-[#d5d7da] text-[#717680] hover:text-[#171717] cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-4 flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-medium text-[#717680]">Transaction Value</p>
                  <p
                    className={`mt-1 text-2xl font-semibold tabular-nums ${
                      selectedTx.direction === "credit"
                        ? "text-[#05ac5f]"
                        : selectedTx.direction === "refund" || selectedTx.direction === "debit"
                        ? "text-[#eb4137]"
                        : "text-[#286cf0]"
                    }`}
                  >
                    {selectedTx.direction === "credit"
                      ? "+"
                      : selectedTx.direction === "refund" || selectedTx.direction === "debit"
                      ? "-"
                      : ""}
                    {formatExactInr(selectedTx.amount)}
                  </p>
                </div>
                <span className="rounded-md border border-[#e5e5e5] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#171717]">
                  {selectedTx.status}
                </span>
              </div>

              <div className="rounded-lg border border-[#e5e5e5] bg-white p-4 space-y-2.5">
                {[
                  ["Transaction ID", selectedTx.txId],
                  ["Reference / UTR", selectedTx.reference || "—"],
                  ["Payment Mode", selectedTx.paymentMode],
                  ["Actor / User", selectedTx.actorName],
                  ["Counterparty", selectedTx.counterpartyName],
                  ["City / Area", `${selectedTx.city}${selectedTx.area ? ` · ${selectedTx.area}` : ""}`],
                  ...(selectedTx.pincode ? [["Pincode", selectedTx.pincode]] : []),
                ].map(([k, v]) => (
                  <div
                    key={k}
                    className="flex justify-between gap-3 border-b border-[#e5e5e5]/60 pb-1.5 last:border-b-0 last:pb-0"
                  >
                    <span className="text-[#717680]">{k}</span>
                    <span className="font-medium text-[#171717] text-right font-mono">{v}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="border-t border-[#e5e5e5] px-5 py-3 flex flex-wrap items-center justify-end gap-2 bg-[#fafafa]">
              {selectedTx.orderId || selectedTx.orderCode ? (
                <button
                  type="button"
                  onClick={() => {
                    const code = selectedTx.orderCode || selectedTx.orderId;
                    void navigate({ to: `/orders?inspect=${encodeURIComponent(code)}` as any });
                  }}
                  className="inline-flex items-center gap-1 h-8 rounded-lg bg-[#286cf0] px-3 text-xs font-semibold text-white cursor-pointer"
                >
                  <span>Inspect Order 360°</span>
                  <ExternalLink className="size-3.5" />
                </button>
              ) : null}
              {selectedTx.partnerId ? (
                <button
                  type="button"
                  onClick={() =>
                    void navigate({
                      to: "/finance-engine/partner/$partnerId" as any,
                      params: { partnerId: selectedTx.partnerId } as any,
                    })
                  }
                  className="inline-flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-semibold text-[#171717] cursor-pointer"
                >
                  <span>Partner Payout 360°</span>
                  <ExternalLink className="size-3.5" />
                </button>
              ) : null}
              {selectedTx.riderId ? (
                <button
                  type="button"
                  onClick={() =>
                    void navigate({
                      to: "/finance-engine/rider/$riderId" as any,
                      params: { riderId: selectedTx.riderId } as any,
                    })
                  }
                  className="inline-flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-semibold text-[#171717] cursor-pointer"
                >
                  <span>Captain COD &amp; Payout</span>
                  <ExternalLink className="size-3.5" />
                </button>
              ) : null}
              {selectedTx.customerId ? (
                <button
                  type="button"
                  onClick={() =>
                    void navigate({
                      to: "/customers/$customerId" as any,
                      params: { customerId: selectedTx.customerId } as any,
                    })
                  }
                  className="inline-flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-semibold text-[#171717] cursor-pointer"
                >
                  <span>Customer 360°</span>
                  <ExternalLink className="size-3.5" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setSelectedTx(null)}
                className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

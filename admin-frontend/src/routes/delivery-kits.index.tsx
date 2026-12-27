import { createFileRoute, Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  Check,
  Copy,
  Download,
  IndianRupee,
  MessageSquare,
  Package,
  PackageCheck,
  Plus,
  RefreshCw,
  Settings2,
  Truck,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import {
  AdaptiveDistributionChart,
  EyrisRevenueOrdersChart,
} from "../components/AdminCharts";
import { StatusPill } from "../components/AdminUI";
import { PageHeaderBar, PanelCard, TappableKpiTile } from "../components/layout/PagePrimitives";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import { DeliveryKitsFilterToolbar } from "../components/delivery-kits/DeliveryKitsFilterToolbar";
import {
  CreateManualKitOrderDialog,
  KitDetailsDialog,
  KitPaymentEmiDialog,
  KitRatesConfigDialog,
  KitStatusUpdateDialog,
  KitWhatsappDialog,
} from "../components/delivery-kits/DeliveryKitsDialogs";
import {
  DEFAULT_DELIVERY_KITS_FILTERS,
  fetchDeliveryKitsCommand,
  updateDeliveryKitStatus,
  type AdminDeliveryKitOrder,
  type DeliveryKitsFilters,
} from "../api/delivery-kits";
import { onRealtimeEvent } from "../api/core/socket-client";
import { exportCsvData } from "../lib/crm-pdf-export";
import {
  copyTextSafely,
  DELIVERY_KITS_KPI_LIST,
  formatKitInr,
  formatKitStatusLabel,
  KIT_FULFILLMENT_STATUSES,
  type DeliveryKitsKpiKey,
} from "../lib/delivery-kits-kpis";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/delivery-kits/")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: () =>
    adminHead(
      "Delivery Kits, EMI & Rate Command Center",
      "Track Captain Kit orders, Full vs EMI buyers, weekly EMI dues, collections, status updates, WhatsApp alerts & live pricing."
    ),
  component: DeliveryKitsCommandPage,
});

function DeliveryKitsCommandPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const rawSearch = useRouterState({
    select: (s) => (s.location.search || {}) as Record<string, any>,
  });

  const [filters, setFilters] = useState<DeliveryKitsFilters>(() => ({
    ...DEFAULT_DELIVERY_KITS_FILTERS,
    timeframe: (rawSearch["timeframe"] as DeliveryKitsFilters["timeframe"]) || "all",
    dateFrom: (rawSearch["dateFrom"] as string) || "",
    dateTo: (rawSearch["dateTo"] as string) || "",
    city: (rawSearch["city"] as string) || "all",
    paymentType: (rawSearch["paymentType"] as string) || "all",
    fulfillmentStatus: (rawSearch["fulfillmentStatus"] as string) || "all",
    kitId: (rawSearch["kitId"] as string) || "all",
    q: (rawSearch["q"] as string) || "",
  }));

  const [debouncedQ, setDebouncedQ] = useState(filters.q);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(filters.q), 200);
    return () => clearTimeout(t);
  }, [filters.q]);

  const effectiveFilters = useMemo(() => ({ ...filters, q: debouncedQ }), [filters, debouncedQ]);

  const [showComparison, setShowComparison] = useState(true);
  const [activeTab, setActiveTab] = useState<"all" | "emi_weekly" | "rates">("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [statusTarget, setStatusTarget] = useState<AdminDeliveryKitOrder | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<AdminDeliveryKitOrder | null>(null);
  const [whatsappTarget, setWhatsappTarget] = useState<AdminDeliveryKitOrder | null>(null);
  const [detailsTarget, setDetailsTarget] = useState<AdminDeliveryKitOrder | null>(null);
  const [ratesOpen, setRatesOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);

  const commandQuery = useQuery({
    queryKey: ["admin", "delivery-kits", "command", effectiveFilters],
    queryFn: () => fetchDeliveryKitsCommand(effectiveFilters),
    placeholderData: keepPreviousData,
    staleTime: 15000,
    refetchInterval: 20000,
  });

  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ["admin", "delivery-kits"] });
      }, 400);
    };
    const u1 = onRealtimeEvent("delivery_kit:updated", refresh);
    const u2 = onRealtimeEvent("financial_rules:updated", refresh);
    return () => {
      if (t) clearTimeout(t);
      u1();
      u2();
    };
  }, [queryClient]);

  const quickStatusMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      updateDeliveryKitStatus(id, { status }),
    onSuccess: (_, vars) => {
      toast.success(`Kit status updated to ${formatKitStatusLabel(vars.status)}`);
      void queryClient.invalidateQueries({ queryKey: ["admin", "delivery-kits"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to update status"),
  });

  const data = commandQuery.data;
  const sm = data?.summary;
  const items = data?.items || [];
  const emiWeeklyItems = useMemo(
    () =>
      items.filter(
        (it) =>
          it.pricing?.paymentType === "PART_PAYMENT" ||
          Number(it.pricing?.remainingBalance || 0) > 0 ||
          Number(it.dueThisWeekAmount || 0) > 0
      ),
    [items]
  );

  const displayRows = activeTab === "emi_weekly" ? emiWeeklyItems : items;
  const facets = data?.facets || { cities: [], kitPackages: [] };
  const pricingCfg = data?.pricingConfig;

  const dailySeries = useMemo(
    () =>
      (data?.charts.dailyTrend || []).map((d) => ({
        date: d.date,
        orders: d.orders,
        revenue: d.revenue,
        partnerPayout: 0,
        riderPayout: d.receivable,
        profit: 0,
      })),
    [data?.charts.dailyTrend]
  );

  const splitChartPoints = useMemo(
    () =>
      (data?.charts.paymentSplit || []).map((p) => ({
        label: p.label,
        value: Number(p.value || 0),
        count: Number(p.value || 0),
      })),
    [data?.charts.paymentSplit]
  );

  const openKpiPage = (kpiKey: DeliveryKitsKpiKey) => {
    void navigate({
      to: "/delivery-kits/kpi/$kpiKey" as any,
      params: { kpiKey } as any,
      search: {
        timeframe: filters.timeframe,
        dateFrom: filters.dateFrom || undefined,
        dateTo: filters.dateTo || undefined,
        city: filters.city !== "all" ? filters.city : undefined,
        paymentType: filters.paymentType !== "all" ? filters.paymentType : undefined,
        fulfillmentStatus:
          filters.fulfillmentStatus !== "all" ? filters.fulfillmentStatus : undefined,
        kitId: filters.kitId !== "all" ? filters.kitId : undefined,
        q: filters.q.trim() || undefined,
      } as any,
    });
  };

  const handleCopyAddress = async (kit: AdminDeliveryKitOrder) => {
    const text = kit.formattedAddress || kit.city;
    const ok = await copyTextSafely(text);
    if (ok) {
      setCopiedId(kit._id || kit.id);
      toast.success(`Address copied for ${kit.riderName}`);
      setTimeout(() => setCopiedId((prev) => (prev === (kit._id || kit.id) ? null : prev)), 2000);
    } else {
      toast.error("Unable to access clipboard");
    }
  };

  const kpiCards: Array<{
    key: DeliveryKitsKpiKey;
    displayValue: string | number;
    isCount?: boolean;
    subtext: string;
    tone?: "default" | "primary" | "danger" | "warning";
  }> = [
    {
      key: "total_kits",
      displayValue: sm?.totalOrders ?? 0,
      isCount: true,
      subtext: `${sm?.uniqueRidersCount ?? 0} riders · ${sm?.deliveredCount ?? 0} delivered`,
    },
    {
      key: "emi_vs_full",
      displayValue: `${sm?.emiOrdersCount ?? 0} EMI / ${sm?.fullPaymentOrdersCount ?? 0} Full`,
      subtext: `${sm?.pendingBalanceCount ?? 0} active EMI balances`,
    },
    {
      key: "weekly_emi_due",
      displayValue: sm?.weeklyEmiDueThisWeek ?? 0,
      isCount: false,
      subtext: `Rate ${formatKitInr(sm?.weeklyEmiRunRate ?? 0)}/wk · Overdue ${formatKitInr(sm?.overdueEmiAmount ?? 0)}`,
      tone: (sm?.weeklyEmiDueThisWeek ?? 0) > 0 ? "warning" : "default",
    },
    {
      key: "total_kit_amount",
      displayValue: sm?.totalKitAmount ?? 0,
      isCount: false,
      subtext: `Std ₹${pricingCfg?.standardKit?.totalPrice ?? 999} · EMI ₹${pricingCfg?.standardKit?.partPaymentTotalPrice ?? 1200}`,
    },
    {
      key: "total_received",
      displayValue: sm?.totalReceived ?? 0,
      isCount: false,
      subtext: `${sm?.collectionPct ?? 0}% recovered across orders`,
    },
    {
      key: "total_receivable",
      displayValue: sm?.totalReceivable ?? 0,
      isCount: false,
      subtext: `${sm?.pendingBalanceCount ?? 0} riders balance remaining`,
      tone: (sm?.totalReceivable ?? 0) > 0 ? "danger" : "default",
    },
  ];

  return (
    <AdminShell
      title="Delivery Kits & EMI Command"
      subtitle="Full vs EMI riders, Weekly EMI due, Status control, WhatsApp reminders & Live Kit Rates"
    >
      <div className="space-y-5">
        {/* Header Bar with Edit Rates + Manual Entry + Export */}
        <PageHeaderBar
          eyebrow="Fleet & Logistics"
          title="Captain Delivery Kits, Weekly EMI & Rate Governance"
          description="Monitor kit orders, EMI vs Full split, weekly installment dues, fulfillment status updates & live Rider app pricing."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-2 h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717]">
                <span className="text-[#717680]">Comparison:</span>
                <button
                  type="button"
                  onClick={() => setShowComparison((v) => !v)}
                  className="font-semibold text-[#286cf0] cursor-pointer"
                >
                  {showComparison ? "On" : "Off"}
                </button>
              </div>
              <button
                type="button"
                onClick={() => setRatesOpen(true)}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#286cf0] bg-[#286cf0]/10 px-3 text-xs font-semibold text-[#286cf0] hover:bg-[#286cf0]/15 cursor-pointer"
              >
                <Settings2 className="size-3.5" />
                Change Kit Rates
              </button>
              <button
                type="button"
                onClick={() => setManualOpen(true)}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#171717] px-3 text-xs font-medium text-white hover:bg-[#2d2d2d] cursor-pointer"
              >
                <Plus className="size-3.5" />
                Assign Kit
              </button>
              <button
                type="button"
                onClick={() => {
                  void commandQuery.refetch();
                  toast.success("Delivery Kits telemetry refreshed!");
                }}
                disabled={commandQuery.isRefetching}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <RefreshCw className={`size-3.5 ${commandQuery.isRefetching ? "animate-spin" : ""}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={() => {
                  if (items.length === 0) {
                    toast.info("No delivery kit orders in current filter.");
                    return;
                  }
                  exportCsvData(
                    "quickpress_delivery_kits",
                    items.map((k) => ({
                      OrderID: k.id,
                      RiderName: k.riderName,
                      Phone: k.riderPhone,
                      City: k.city,
                      Address: k.formattedAddress,
                      KitPackage: k.kitName,
                      Size: k.tshirtSize,
                      PaymentType: k.pricing.paymentType,
                      TotalAmount: k.pricing.totalKitPrice,
                      ReceivedAmount: k.pricing.amountPaid,
                      ReceivableBalance: k.pricing.remainingBalance,
                      WeeklyEmiRate: k.pricing.installmentWeeklyDeduction,
                      DueThisWeek: k.dueThisWeekAmount || 0,
                      FulfillmentStatus: k.normalizedStatus,
                      Courier: k.fulfillment.courierName || "",
                      Tracking: k.fulfillment.trackingNumber || "",
                    }))
                  );
                }}
                disabled={items.length === 0}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-50 cursor-pointer"
              >
                <Download className="size-3.5" />
                Export CSV
              </button>
            </div>
          }
        />

        {/* Single-Line Filter Bar in Header */}
        <DeliveryKitsFilterToolbar
          filters={filters}
          cities={facets.cities}
          kitPackages={facets.kitPackages}
          onChange={setFilters}
          onReset={() => setFilters(DEFAULT_DELIVERY_KITS_FILTERS)}
        />

        {/* 6 Tappable Eyris KPI Tiles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {kpiCards.map((card) => {
            const meta = DELIVERY_KITS_KPI_LIST.find((m) => m.key === card.key)!;
            const Icon = meta.icon;
            return (
              <TappableKpiTile
                key={card.key}
                label={meta.shortLabel}
                icon={<Icon className="size-3.5" />}
                tone={card.tone || "default"}
                value={
                  typeof card.displayValue === "number" ? (
                    <AnimatedCounter
                      value={card.displayValue}
                      format={card.isCount ? "number" : "inr"}
                    />
                  ) : (
                    card.displayValue
                  )
                }
                subtext={
                  showComparison ? (
                    <>
                      <span className="truncate">{card.subtext}</span>
                      <span className="text-[#286cf0] font-semibold shrink-0">Drilldown →</span>
                    </>
                  ) : (
                    <span className="text-[#286cf0] font-semibold">Open analytics →</span>
                  )
                }
                onClick={() => openKpiPage(card.key)}
              />
            );
          })}
        </div>

        {/* Mode Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-[#e5e5e5] bg-white p-1">
            <button
              type="button"
              onClick={() => setActiveTab("all")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                activeTab === "all" ? "bg-[#171717] text-white" : "text-[#717680] hover:text-[#171717]"
              }`}
            >
              <PackageCheck className="size-3.5" />
              All Kit Orders ({items.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("emi_weekly")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                activeTab === "emi_weekly"
                  ? "bg-[#171717] text-white"
                  : "text-[#717680] hover:text-[#171717]"
              }`}
            >
              <CalendarClock className="size-3.5" />
              This Week EMI &amp; Recovery ({emiWeeklyItems.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("rates")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                activeTab === "rates"
                  ? "bg-[#171717] text-white"
                  : "text-[#717680] hover:text-[#171717]"
              }`}
            >
              <Settings2 className="size-3.5" />
              Live Kit Rates &amp; EMI Policy
            </button>
          </div>
          {data?.thisWeekRange ? (
            <div className="text-xs font-medium text-[#717680]">
              Active IST Week: <span className="font-semibold text-[#171717]">{data.thisWeekRange.label}</span>
            </div>
          ) : null}
        </div>

        {activeTab === "rates" ? (
          <PanelCard
            title="Live Delivery Kit Pricing & EMI Policy"
            description="Synchronized with Rider Onboarding Step 6 & Razorpay Checkout"
            actions={
              <button
                type="button"
                onClick={() => setRatesOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#286cf0] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1f56c0] cursor-pointer"
              >
                <Settings2 className="size-3.5" /> Edit Rates Now
              </button>
            }
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[pricingCfg?.standardKit, pricingCfg?.proKit].filter(Boolean).map((pkg) => (
                <div
                  key={pkg!.id}
                  className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold text-[#171717]">{pkg!.name}</p>
                      <p className="text-[11px] font-mono text-[#717680]">{pkg!.id}</p>
                    </div>
                    <StatusPill status={pkg!.active ? "Active" : "Inactive"} />
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-[#e5e5e5] tabular-nums">
                    <div>
                      <p className="text-[10px] text-[#717680]">Full Payment</p>
                      <p className="text-sm font-bold text-[#00a85b]">{formatKitInr(pkg!.totalPrice)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-[#717680]">EMI Total</p>
                      <p className="text-sm font-bold text-[#171717]">{formatKitInr(pkg!.partPaymentTotalPrice)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-[#717680]">Upfront Due</p>
                      <p className="text-sm font-bold text-[#286cf0]">{formatKitInr(pkg!.partPaymentUpfront)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-[#717680]">Weekly EMI</p>
                      <p className="text-sm font-bold text-[#171717]">
                        {formatKitInr(pkg!.deductionWeekly)} × {pkg!.deductionWeeks}w
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {(pricingCfg?.items || []).length > 0 ? (
              <div className="mt-4 pt-4 border-t border-[#e5e5e5]">
                <p className="text-xs font-semibold text-[#171717] mb-2">
                  Included Gear Items ({pricingCfg!.items.length})
                </p>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {pricingCfg!.items.map((itemText, idx) => (
                    <div
                      key={idx}
                      className="rounded-md border border-[#e5e5e5] bg-white px-3 py-2 text-xs text-[#171717]"
                    >
                      {idx + 1}. {itemText}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </PanelCard>
        ) : (
          <>
            {/* Charts Row */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7">
                <PanelCard
                  title="Kit Collections vs Receivable Trajectory"
                  description="Received cash (#286cf0) vs kit order volume (#8C62FF)"
                >
                  <EyrisRevenueOrdersChart data={dailySeries} loading={commandQuery.isLoading} />
                </PanelCard>
              </div>
              <div className="lg:col-span-5">
                <PanelCard
                  title="EMI vs Full Payment Split"
                  description="Buyer distribution across active kit orders"
                >
                  <AdaptiveDistributionChart
                    data={splitChartPoints}
                    loading={commandQuery.isLoading}
                    mode="ring"
                    centerLabel="Kit Buyers"
                    valueFormat="number"
                    heightClass="h-80"
                  />
                </PanelCard>
              </div>
            </div>

            {/* Delivery Kit Orders Directory Table */}
            <PanelCard
              title={
                activeTab === "emi_weekly"
                  ? `Weekly EMI Collection & Recovery (${displayRows.length})`
                  : `Captain Delivery Kit Orders (${displayRows.length})`
              }
            >
              <div className="overflow-x-auto rounded-xl border border-[#e5e5e5] bg-white">
                <table className="table-default">
                  <thead>
                    <tr>
                      <th>Rider Captain</th>
                      <th>Shipping Address &amp; Copy</th>
                      <th>Kit Package &amp; Size</th>
                      <th>Plan &amp; Financials</th>
                      <th className="text-right">This Week EMI</th>
                      <th>Fulfillment Status</th>
                      <th className="text-right">WhatsApp &amp; Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayRows.map((k) => {
                      const ridKey = k._id || k.id;
                      const st = k.normalizedStatus || "PENDING_DISPATCH";
                      const isEmi = k.pricing?.paymentType === "PART_PAYMENT";
                      const rem = Number(k.pricing?.remainingBalance || 0);
                      const isCopied = copiedId === ridKey;

                      return (
                        <tr key={ridKey}>
                          <td>
                            <div className="space-y-0.5">
                              <Link
                                to={"/riders/$riderId" as any}
                                params={{ riderId: k.riderId || k.riderPhone } as any}
                                className="font-semibold text-[#171717] hover:text-[#286cf0]"
                              >
                                {k.riderName}
                              </Link>
                              <p className="text-[11px] font-mono text-[#717680]">
                                {k.riderPhone} · {k.city}
                              </p>
                              <p className="text-[10px] font-mono text-[#717680]">{k.id}</p>
                            </div>
                          </td>
                          <td>
                            <div className="max-w-[260px] space-y-1">
                              <p
                                className="text-xs text-[#171717] line-clamp-2"
                                title={k.formattedAddress}
                              >
                                {k.formattedAddress}
                              </p>
                              <button
                                type="button"
                                onClick={() => void handleCopyAddress(k)}
                                className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2 py-0.5 text-[10px] font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                              >
                                {isCopied ? (
                                  <>
                                    <Check className="size-3 text-[#00a85b]" />
                                    <span className="text-[#00a85b]">Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="size-3" />
                                    <span>Copy Address</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </td>
                          <td>
                            <p className="font-medium text-[#171717]">{k.kitName}</p>
                            <p className="text-[11px] text-[#717680]">
                              Size: <strong className="text-[#171717]">{k.tshirtSize || "L"}</strong> ·{" "}
                              {k.deliveryPreference === "hub_pickup" ? "Hub Pickup" : "Home Delivery"}
                            </p>
                            {k.fulfillment?.trackingNumber ? (
                              <p className="text-[10px] font-mono text-[#286cf0] mt-0.5">
                                {k.fulfillment.courierName}: {k.fulfillment.trackingNumber}
                              </p>
                            ) : null}
                          </td>
                          <td className="tabular-nums">
                            <span
                              className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                isEmi
                                  ? "bg-[#8C62FF]/15 text-[#8C62FF]"
                                  : "bg-[#00a85b]/15 text-[#00a85b]"
                              }`}
                            >
                              {isEmi ? "EMI Plan" : "Full Payment"}
                            </span>
                            <p className="text-xs font-semibold text-[#171717] mt-1">
                              Total {formatKitInr(k.pricing?.totalKitPrice || 0)}
                            </p>
                            <p className="text-[11px] text-[#717680]">
                              Recd <span className="text-[#00a85b] font-semibold">{formatKitInr(k.pricing?.amountPaid || 0)}</span> · Due{" "}
                              <span className={rem > 0 ? "text-[#eb4137] font-semibold" : "text-[#717680]"}>
                                {formatKitInr(rem)}
                              </span>
                            </p>
                          </td>
                          <td className="text-right tabular-nums">
                            {isEmi && rem > 0 ? (
                              <div>
                                <p className="font-semibold text-[#171717]">
                                  {formatKitInr(k.dueThisWeekAmount || 0)}
                                </p>
                                <p className="text-[11px] text-[#717680]">
                                  {formatKitInr(k.weeklyRunRate || 0)}/wk ·{" "}
                                  {k.paidInstallmentsCount || 0}/{k.totalInstallmentsCount || 0} paid
                                </p>
                                {k.nextDueDate ? (
                                  <p className="text-[10px] text-[#286cf0]">Next: {k.nextDueDate}</p>
                                ) : null}
                              </div>
                            ) : (
                              <span className="text-xs text-[#717680]">₹0 (Settled)</span>
                            )}
                          </td>
                          <td>
                            <div className="space-y-1.5">
                              <select
                                value={st}
                                onChange={(e) =>
                                  quickStatusMut.mutate({ id: ridKey, status: e.target.value })
                                }
                                aria-label="Change Kit Status"
                                className="h-7 rounded-md border border-[#d5d7da] bg-white px-2 text-[11px] font-medium text-[#171717] focus:border-[#286cf0] focus:outline-none cursor-pointer"
                              >
                                {KIT_FULFILLMENT_STATUSES.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                              {k.isTestMode ? (
                                <p className="text-[10px] font-medium text-amber-700">Test Approval Mode</p>
                              ) : null}
                            </div>
                          </td>
                          <td className="text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => setWhatsappTarget(k)}
                                className="inline-flex items-center gap-1 rounded-md border border-[#00a85b]/40 bg-[#00a85b]/10 px-2 py-1 text-[11px] font-semibold text-[#00a85b] hover:bg-[#00a85b]/20 cursor-pointer"
                                title="Send WhatsApp Status / EMI Reminder"
                              >
                                <MessageSquare className="size-3" />
                                WA
                              </button>
                              {rem > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => setPaymentTarget(k)}
                                  className="inline-flex items-center gap-1 rounded-md bg-[#00a85b] px-2 py-1 text-[11px] font-medium text-white hover:bg-[#008f4d] cursor-pointer"
                                  title="Collect Weekly EMI / Balance"
                                >
                                  <IndianRupee className="size-3" />
                                  Collect
                                </button>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => setStatusTarget(k)}
                                className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2 py-1 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                                title="Update Status & Tracking"
                              >
                                <Truck className="size-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDetailsTarget(k)}
                                className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2 py-1 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                              >
                                View
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {displayRows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-xs text-[#717680]">
                          <Package className="size-5 mx-auto mb-1 text-[#717680]/60" />
                          No delivery kit orders match your current header filters.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </PanelCard>
          </>
        )}
      </div>

      {/* Action Modals */}
      {statusTarget ? (
        <KitStatusUpdateDialog
          kit={statusTarget}
          open={Boolean(statusTarget)}
          onClose={() => setStatusTarget(null)}
        />
      ) : null}
      {paymentTarget ? (
        <KitPaymentEmiDialog
          kit={paymentTarget}
          open={Boolean(paymentTarget)}
          onClose={() => setPaymentTarget(null)}
        />
      ) : null}
      {whatsappTarget ? (
        <KitWhatsappDialog
          kit={whatsappTarget}
          open={Boolean(whatsappTarget)}
          onClose={() => setWhatsappTarget(null)}
        />
      ) : null}
      {detailsTarget ? (
        <KitDetailsDialog
          kit={detailsTarget}
          open={Boolean(detailsTarget)}
          onClose={() => setDetailsTarget(null)}
          onOpenStatus={() => {
            const k = detailsTarget;
            setDetailsTarget(null);
            setStatusTarget(k);
          }}
          onOpenPayment={() => {
            const k = detailsTarget;
            setDetailsTarget(null);
            setPaymentTarget(k);
          }}
          onOpenWhatsapp={() => {
            const k = detailsTarget;
            setDetailsTarget(null);
            setWhatsappTarget(k);
          }}
        />
      ) : null}
      <KitRatesConfigDialog
        pricing={pricingCfg}
        open={ratesOpen}
        onClose={() => setRatesOpen(false)}
      />
      <CreateManualKitOrderDialog
        open={manualOpen}
        onClose={() => setManualOpen(false)}
      />
    </AdminShell>
  );
}


import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  Download,
  IndianRupee,
  MessageSquare,
  RefreshCw,
  Search,
  Truck,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import {
  AdaptiveDistributionChart,
  EyrisRevenueOrdersChart,
} from "../components/AdminCharts";
import { PanelCard } from "../components/layout/PagePrimitives";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import { DeliveryKitsFilterToolbar } from "../components/delivery-kits/DeliveryKitsFilterToolbar";
import {
  KitPaymentEmiDialog,
  KitStatusUpdateDialog,
  KitWhatsappDialog,
} from "../components/delivery-kits/DeliveryKitsDialogs";
import {
  DEFAULT_DELIVERY_KITS_FILTERS,
  fetchDeliveryKitsKpiDetail,
  type AdminDeliveryKitOrder,
  type DeliveryKitsFilters,
} from "../api/delivery-kits";
import { exportCsvData } from "../lib/crm-pdf-export";
import {
  copyTextSafely,
  DELIVERY_KITS_KPI_LIST,
  formatKitInr,
  formatKitStatusLabel,
  VALID_DELIVERY_KITS_KPI_KEYS,
  type DeliveryKitsKpiKey,
} from "../lib/delivery-kits-kpis";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import { adminRoutes } from "../navigation/admin-routes";

export const Route = createFileRoute("/delivery-kits/kpi/$kpiKey")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: () =>
    adminHead(
      "Delivery Kits KPI Deep Analytics",
      "Full EMI vs Full split, weekly installment dues, received vs receivable & city breakdown."
    ),
  component: DeliveryKitsKpiDetailPage,
});

function DeliveryKitsKpiDetailPage() {
  const { kpiKey } = Route.useParams();
  const navigate = useNavigate();
  const rawSearch = useRouterState({
    select: (s) => (s.location.search || {}) as Record<string, any>,
  });

  const safeKey: DeliveryKitsKpiKey = VALID_DELIVERY_KITS_KPI_KEYS.has(kpiKey)
    ? (kpiKey as DeliveryKitsKpiKey)
    : "total_kits";
  const activeMeta =
    DELIVERY_KITS_KPI_LIST.find((m) => m.key === safeKey) ?? DELIVERY_KITS_KPI_LIST[0]!;
  const ActiveIcon = activeMeta.icon;

  const filters: DeliveryKitsFilters = useMemo(
    () => ({
      ...DEFAULT_DELIVERY_KITS_FILTERS,
      timeframe: (rawSearch["timeframe"] as DeliveryKitsFilters["timeframe"]) || "all",
      dateFrom: (rawSearch["dateFrom"] as string) || "",
      dateTo: (rawSearch["dateTo"] as string) || "",
      city: (rawSearch["city"] as string) || "all",
      paymentType: (rawSearch["paymentType"] as string) || "all",
      fulfillmentStatus: (rawSearch["fulfillmentStatus"] as string) || "all",
      kitId: (rawSearch["kitId"] as string) || "all",
      q: (rawSearch["q"] as string) || "",
    }),
    [rawSearch]
  );

  const [tableSearch, setTableSearch] = useState(filters.q);
  const [debouncedTableSearch, setDebouncedTableSearch] = useState(filters.q);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedTableSearch(tableSearch), 200);
    return () => clearTimeout(t);
  }, [tableSearch]);

  const [distMode, setDistMode] = useState<"ring" | "bar">("ring");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [statusTarget, setStatusTarget] = useState<AdminDeliveryKitOrder | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<AdminDeliveryKitOrder | null>(null);
  const [whatsappTarget, setWhatsappTarget] = useState<AdminDeliveryKitOrder | null>(null);

  const syncRouteFilters = (next: DeliveryKitsFilters) => {
    void navigate({
      to: "/delivery-kits/kpi/$kpiKey" as any,
      params: { kpiKey: safeKey } as any,
      search: {
        timeframe: next.timeframe,
        dateFrom: next.dateFrom || undefined,
        dateTo: next.dateTo || undefined,
        city: next.city !== "all" ? next.city : undefined,
        paymentType: next.paymentType !== "all" ? next.paymentType : undefined,
        fulfillmentStatus:
          next.fulfillmentStatus !== "all" ? next.fulfillmentStatus : undefined,
        kitId: next.kitId !== "all" ? next.kitId : undefined,
        q: next.q.trim() || undefined,
      } as any,
    });
  };

  const switchKpi = (nextKey: DeliveryKitsKpiKey) => {
    void navigate({
      to: "/delivery-kits/kpi/$kpiKey" as any,
      params: { kpiKey: nextKey } as any,
      search: rawSearch as any,
    });
  };

  const kpiQuery = useQuery({
    queryKey: ["admin", "delivery-kits", "kpi", safeKey, filters, debouncedTableSearch],
    queryFn: () => fetchDeliveryKitsKpiDetail(safeKey, filters, debouncedTableSearch, 300),
    placeholderData: keepPreviousData,
    staleTime: 15000,
  });

  const data = kpiQuery.data;
  const isCount = Boolean(data?.isCountHeadline ?? activeMeta.isCount);
  const rows: Array<any> = data?.rows || [];
  const facets = data?.facets || { cities: [], kitPackages: [] };

  const dailySeries = useMemo(
    () =>
      (data?.dayBreakdown || []).map((d) => ({
        date: d.date,
        orders: Number(d.count || 0),
        revenue: Number(d.amount || 0),
        partnerPayout: 0,
        riderPayout: 0,
        profit: 0,
      })),
    [data?.dayBreakdown]
  );

  const cityChartData = useMemo(
    () =>
      (data?.cityBreakdown || []).map((c) => ({
        label: c.group,
        value: isCount ? Number(c.count || 0) : Number(c.amount || 0),
      })),
    [data?.cityBreakdown, isCount]
  );

  return (
    <AdminShell
      title={`${activeMeta.label} — Delivery Kits Analytics`}
      subtitle="Full EMI & Payment recovery breakdown across active riders and cities"
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-medium text-[#717680]">
            <button
              type="button"
              onClick={() => void navigate({ to: adminRoutes.deliveryKits })}
              className="inline-flex items-center gap-1 rounded-lg border border-[#d5d7da] bg-white px-2.5 py-1.5 text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <ArrowLeft className="size-3.5" />
              <span>Delivery Kits Hub</span>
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
              onClick={() => rows.length > 0 && exportCsvData(`delivery_kits_kpi_${safeKey}`, rows)}
              disabled={rows.length === 0}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5bd8] disabled:opacity-50 cursor-pointer"
            >
              <Download className="size-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* 6-KPI Switcher Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {DELIVERY_KITS_KPI_LIST.map((item) => {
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

        <DeliveryKitsFilterToolbar
          filters={filters}
          cities={facets.cities}
          kitPackages={facets.kitPackages}
          onChange={syncRouteFilters}
          onReset={() => syncRouteFilters(DEFAULT_DELIVERY_KITS_FILTERS)}
        />

        {kpiQuery.isError ? (
          <div className="flex items-center gap-2 rounded-lg border border-[#eb4137]/30 bg-[#eb4137]/5 px-4 py-3 text-xs font-medium text-[#eb4137]">
            <AlertCircle className="size-4 shrink-0" />
            <span>Failed to load Delivery Kits KPI breakdown. Click Refresh to retry.</span>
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
                    format={isCount ? "number" : "inr"}
                  />
                </p>
                <p className="mt-1 text-xs text-[#717680]">
                  {data?.headlineLabel || activeMeta.description}
                </p>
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
                <div key={idx} className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] px-3 py-2.5">
                  <p className="text-[11px] font-medium text-[#717680]">{st.label}</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#171717]">
                    {typeof st.value === "number" ? st.value.toLocaleString("en-IN") : st.value}
                  </p>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        {/* Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7">
            <PanelCard
              title="Daily Kit Orders & Recovery"
              description="Timeline across selected date window"
            >
              <EyrisRevenueOrdersChart data={dailySeries} loading={kpiQuery.isLoading} />
            </PanelCard>
          </div>
          <div className="lg:col-span-5">
            <PanelCard
              title="City Distribution"
              description="Share across operating cities"
              actions={
                <div className="flex items-center rounded-lg border border-[#e5e5e5] bg-[#f5f5f5] p-0.5">
                  <button
                    type="button"
                    onClick={() => setDistMode("ring")}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                      distMode === "ring" ? "bg-white text-[#171717]" : "text-[#717680]"
                    }`}
                  >
                    Ring
                  </button>
                  <button
                    type="button"
                    onClick={() => setDistMode("bar")}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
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
                loading={kpiQuery.isLoading}
                mode={distMode}
                centerLabel={activeMeta.shortLabel}
                valueFormat={isCount ? "number" : "inr"}
                heightClass="h-80"
              />
            </PanelCard>
          </div>
        </div>

        {/* Segment Summary */}
        {(data?.summaryGroups || []).length > 0 ? (
          <PanelCard title="Breakdown Groups" description="Grouped contribution across statuses or cities">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {data!.summaryGroups.map((g, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] px-4 py-3 flex items-center justify-between"
                >
                  <div>
                    <p className="text-xs font-semibold text-[#171717]">{g.group}</p>
                    <p className="text-[11px] text-[#717680] mt-0.5">
                      {Number(g.count || 0).toLocaleString("en-IN")} orders
                    </p>
                  </div>
                  {g.amount > 0 ? (
                    <p className="text-sm font-semibold tabular-nums text-[#286cf0]">
                      {formatKitInr(g.amount)}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          </PanelCard>
        ) : null}

        {/* Underlying Kit Orders Table */}
        <PanelCard
          title={`Kit Orders & EMI Rows (${rows.length})`}
          description="Copy delivery address, send WhatsApp reminder, collect EMI or change fulfillment status directly"
          actions={
            <div className="relative w-64">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
              <input
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                placeholder="Filter rows..."
                className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white pl-8 pr-3 text-xs text-[#171717] placeholder:text-[#717680] focus:border-[#286cf0] focus:outline-none"
              />
            </div>
          }
        >
          <div className="overflow-x-auto rounded-xl border border-[#e5e5e5] bg-white">
            <table className="table-default">
              <thead>
                <tr>
                  <th>Rider &amp; City</th>
                  <th>Address (Copy)</th>
                  <th>Plan</th>
                  <th className="text-right">Kit Amount</th>
                  <th className="text-right">Received</th>
                  <th className="text-right">Receivable</th>
                  <th className="text-right">This Week EMI</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((k: any, idx: number) => {
                  const ridKey = k._id || k.id || idx;
                  const rem = Number(k.pricing?.remainingBalance || 0);
                  const isCopied = copiedId === ridKey;
                  return (
                    <tr key={ridKey}>
                      <td>
                        <p className="font-semibold text-[#171717]">{k.riderName}</p>
                        <p className="text-[11px] font-mono text-[#717680]">
                          {k.riderPhone} · {k.city}
                        </p>
                      </td>
                      <td>
                        <p className="text-xs text-[#171717] max-w-[220px] truncate" title={k.formattedAddress}>
                          {k.formattedAddress}
                        </p>
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await copyTextSafely(k.formattedAddress || k.city);
                            if (ok) {
                              setCopiedId(String(ridKey));
                              toast.success("Address copied!");
                              setTimeout(() => setCopiedId(null), 2000);
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded border border-[#d5d7da] bg-white px-1.5 py-0.5 text-[10px] font-medium mt-0.5 cursor-pointer"
                        >
                          {isCopied ? <Check className="size-3 text-[#00a85b]" /> : <Copy className="size-3" />}
                          {isCopied ? "Copied" : "Copy"}
                        </button>
                      </td>
                      <td>{k.pricing?.paymentType === "PART_PAYMENT" ? "EMI Plan" : "Full Pay"}</td>
                      <td className="text-right tabular-nums">{formatKitInr(k.pricing?.totalKitPrice || 0)}</td>
                      <td className="text-right tabular-nums font-semibold text-[#00a85b]">
                        {formatKitInr(k.pricing?.amountPaid || 0)}
                      </td>
                      <td className="text-right tabular-nums font-semibold text-[#eb4137]">
                        {formatKitInr(rem)}
                      </td>
                      <td className="text-right tabular-nums">
                        {formatKitInr(k.dueThisWeekAmount || 0)}
                      </td>
                      <td>{formatKitStatusLabel(k.normalizedStatus)}</td>
                      <td className="text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setWhatsappTarget(k)}
                            className="inline-flex items-center gap-1 rounded border border-[#00a85b]/40 bg-[#00a85b]/10 px-2 py-1 text-[11px] font-semibold text-[#00a85b] cursor-pointer"
                          >
                            <MessageSquare className="size-3" /> WA
                          </button>
                          {rem > 0 ? (
                            <button
                              type="button"
                              onClick={() => setPaymentTarget(k)}
                              className="inline-flex items-center gap-1 rounded bg-[#00a85b] px-2 py-1 text-[11px] font-medium text-white cursor-pointer"
                            >
                              <IndianRupee className="size-3" /> Collect
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => setStatusTarget(k)}
                            className="inline-flex items-center gap-1 rounded border border-[#d5d7da] bg-white px-2 py-1 text-[11px] font-medium cursor-pointer"
                          >
                            <Truck className="size-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-xs text-[#717680]">
                      No delivery kit orders in this KPI filter scope.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </PanelCard>
      </div>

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
    </AdminShell>
  );
}


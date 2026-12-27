import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileSpreadsheet, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import { PageHeaderBar, TappableKpiTile } from "../components/layout/PagePrimitives";
import { OrderFilterToolbar } from "../components/orders/OrderFilterToolbar";
import {
  OrderTriageAndPipelineBar,
  type OrderTriageQueue,
} from "../components/orders/OrderTriageAndPipelineBar";
import { OrderDirectoryList } from "../components/orders/OrderDirectoryList";
import {
  AssignRiderDialog,
  ChangeOrderStatusDialog,
  MarkOrderPaymentDialog,
} from "../components/orders/OrderActionDialogs";
import {
  bulkAutoDispatchOrders,
  DEFAULT_ORDERS_FILTERS,
  fetchOrders,
  type AdminOrder,
  type OrdersFilters,
} from "../api/orders";
import { fetchPartners } from "../api/partners";
import { fetchRiders } from "../api/riders";
import {
  computeClientSlaFlags,
  getOrderStageId,
  matchesOrderDateRange,
  matchesOrderService,
  ORDERS_KPI_LIST,
  parseOrderAmount,
  toLocalYmd,
  type OrdersKpiKey,
} from "../lib/orders-kpis";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import { onRealtimeEvent } from "../api/core/socket-client";

export const Route = createFileRoute("/orders/")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "Orders Command Center",
      "Search, triage, dispatch, audit & inspect every QuickPress order."
    ),
  component: OrdersCommandPage,
});

function OrdersCommandPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const rawSearch = useRouterState({
    select: (s) => (s.location.search || {}) as Record<string, any>,
  });

  const [filters, setFilters] = useState<OrdersFilters>(() => ({
    ...DEFAULT_ORDERS_FILTERS,
    timeframe: (rawSearch["date"] as OrdersFilters["timeframe"]) || (rawSearch["timeframe"] as OrdersFilters["timeframe"]) || "all",
    dateFrom: (rawSearch["dateFrom"] as string) || "",
    dateTo: (rawSearch["dateTo"] as string) || "",
    city: (rawSearch["city"] as string) || "all",
    service: (rawSearch["service"] as string) || "all",
    fleetTrack: (rawSearch["fleetTrack"] as string) || "all",
    paymentMode: (rawSearch["paymentMode"] as string) || "all",
    q: (rawSearch["q"] as string) || "",
  }));

  const [selectedPipelineStage, setSelectedPipelineStage] = useState<number | null>(() => {
    const s = Number(rawSearch["stage"]);
    return Number.isInteger(s) && s >= 1 && s <= 11 ? s : null;
  });
  const [triageQueue, setTriageQueue] = useState<OrderTriageQueue>("all");
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDispatching, setBulkDispatching] = useState(false);

  const [quickStatusOrder, setQuickStatusOrder] = useState<AdminOrder | null>(null);
  const [quickPayOrder, setQuickPayOrder] = useState<AdminOrder | null>(null);
  const [quickRiderOrder, setQuickRiderOrder] = useState<AdminOrder | null>(null);

  const [debouncedQ, setDebouncedQ] = useState(filters.q);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(filters.q), 200);
    return () => clearTimeout(t);
  }, [filters.q]);

  const ordersQuery = useQuery({
    queryKey: ["admin", "orders"],
    queryFn: fetchOrders,
    placeholderData: keepPreviousData,
  });

  const ridersQuery = useQuery({
    queryKey: ["admin", "riders"],
    queryFn: fetchRiders,
    placeholderData: keepPreviousData,
    staleTime: 30000,
  });

  const partnersQuery = useQuery({
    queryKey: ["admin", "partners"],
    queryFn: () => fetchPartners(1, 200),
    placeholderData: keepPreviousData,
    staleTime: 60000,
  });

  // Preserve backward compatibility for ?inspect=<orderIdOrCode> and kp events
  useEffect(() => {
    const inspectId = String(rawSearch["inspect"] || "").trim();
    if (inspectId) {
      void navigate({
        to: "/orders/$orderId" as any,
        params: { orderId: inspectId } as any,
        replace: true,
      });
    }
  }, [rawSearch, navigate]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onInspectEvent = (e: Event) => {
      const oid = String((e as CustomEvent)?.detail?.orderId || "").trim();
      if (oid) {
        void navigate({
          to: "/orders/$orderId" as any,
          params: { orderId: oid } as any,
        });
      }
    };
    window.addEventListener("qp:admin:inspect_order", onInspectEvent);
    return () => window.removeEventListener("qp:admin:inspect_order", onInspectEvent);
  }, [navigate]);

  // Debounced socket invalidation
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const trigger = () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
      }, 450);
    };
    const u1 = onRealtimeEvent("order.created", trigger);
    const u2 = onRealtimeEvent("order.status_changed", trigger);
    return () => {
      if (t) clearTimeout(t);
      u1();
      u2();
    };
  }, [queryClient]);

  const allOrders = useMemo(
    () =>
      (ordersQuery.data || []).filter(
        (o) =>
          String(o.customer || "").trim() !== "Test Customer" &&
          String(o.id || "").trim() !== "QP-8BD3"
      ),
    [ordersQuery.data]
  );

  const cities = useMemo(
    () => Array.from(new Set(allOrders.map((o) => o.city).filter(Boolean))).sort(),
    [allOrders]
  );

  // Scope filter: timeframe + custom dateFrom/dateTo + city + service + fleetTrack + paymentMode
  const scopedOrders = useMemo(() => {
    const hasCustomDates = Boolean(filters.dateFrom || filters.dateTo);
    return allOrders.filter((o) => {
      if (filters.city !== "all" && (o.city || "").toLowerCase() !== filters.city.toLowerCase()) {
        return false;
      }
      if (!hasCustomDates && !matchesOrderDateRange(o.placedAt, filters.timeframe)) {
        return false;
      }
      if (hasCustomDates) {
        const ymd = toLocalYmd(o.placedAt);
        if (filters.dateFrom && ymd < filters.dateFrom) return false;
        if (filters.dateTo && ymd > filters.dateTo) return false;
      }
      if (!matchesOrderService(o.service, filters.service)) {
        return false;
      }
      if (filters.fleetTrack !== "all") {
        const isOwn = Boolean(o.financials?.usesOwnRiders);
        if (filters.fleetTrack === "own_fleet" && !isOwn) return false;
        if (filters.fleetTrack === "quickpress_fleet" && isOwn) return false;
        if (filters.fleetTrack === "two_way" && !o.isReassigned) return false;
        if (
          ["independent", "regional_chain", "franchise_collab"].includes(filters.fleetTrack) &&
          (o.partnerTrack || "independent") !== filters.fleetTrack
        ) {
          return false;
        }
      }
      if (filters.paymentMode !== "all") {
        const isPaid = Boolean(o.paymentReceived || o.financials?.paymentReceived);
        const stId = getOrderStageId(o);
        if (filters.paymentMode === "online" && (o.payment !== "Paid" || !isPaid)) return false;
        if (filters.paymentMode === "cod" && o.payment !== "COD") return false;
        if (
          filters.paymentMode === "cod_pending" &&
          !(o.payment === "COD" && !isPaid && stId !== 10 && stId !== 11)
        ) {
          return false;
        }
        if (filters.paymentMode === "refunded" && stId !== 11) return false;
      }
      return true;
    });
  }, [allOrders, filters]);

  // 8 KPI stats computed cleanly from scopedOrders
  const kpiStats = useMemo(() => {
    let delivered = 0;
    let inFlight = 0;
    let cancelled = 0;
    let refunded = 0;
    let refundsAmt = 0;
    let slaWatch = 0;
    let codPendingAmt = 0;
    let codPendingCount = 0;
    let gmv = 0;
    let realizedCount = 0;

    for (const o of scopedOrders) {
      const st = getOrderStageId(o);
      const fin = o.financials;
      const sla = computeClientSlaFlags(o);
      if (sla.isSlaAtRisk) slaWatch++;

      if (st === 9) delivered++;
      else if (st === 10) cancelled++;
      else if (st === 11) {
        refunded++;
        refundsAmt += Number(o.refundAmount || fin?.grandTotal || parseOrderAmount(o.total));
      } else {
        inFlight++;
      }

      const realized =
        st !== 10 &&
        st !== 11 &&
        (fin ? Boolean(fin.isRealizedRevenue) : Boolean(o.paymentReceived));
      if (realized) {
        realizedCount++;
        gmv += fin ? Number(fin.grandTotal || 0) : parseOrderAmount(o.total);
      }

      if (sla.codPending) {
        codPendingCount++;
        codPendingAmt += fin ? Number(fin.grandTotal || 0) : parseOrderAmount(o.total);
      }
    }

    const total = scopedOrders.length;
    const fulfillmentPct = total > 0 ? Math.round((delivered / total) * 100) : 0;
    const aov = realizedCount > 0 ? Math.round(gmv / realizedCount) : 0;

    return {
      total,
      gmv: Math.round(gmv),
      realizedCount,
      aov,
      delivered,
      fulfillmentPct,
      inFlight,
      slaWatch,
      codPendingAmt: Math.round(codPendingAmt),
      codPendingCount,
      cancelled,
      refunded,
      refundsAmt: Math.round(refundsAmt),
    };
  }, [scopedOrders]);

  // Apply pipeline stage, triage queue, and search box
  const displayRows = useMemo(() => {
    const q = debouncedQ.trim().toLowerCase();
    return scopedOrders.filter((o) => {
      if (selectedPipelineStage !== null && getOrderStageId(o) !== selectedPipelineStage) {
        return false;
      }
      if (selectedPipelineStage === null && triageQueue !== "all") {
        const st = getOrderStageId(o);
        const sla = computeClientSlaFlags(o);
        if (triageQueue === "needs_store" && st !== 1) return false;
        if (triageQueue === "needs_rider" && !sla.needsRider) return false;
        if (triageQueue === "in_wash" && !(st === 4 || st === 5 || st === 6)) return false;
        if (triageQueue === "out_delivery" && !(st === 7 || st === 8)) return false;
        if (triageQueue === "cod_pending" && !sla.codPending) return false;
        if (triageQueue === "sla_issues" && !(sla.isSlaAtRisk || st === 10 || st === 11)) return false;
      }
      if (q) {
        const hay = `${o.id} ${o.code || ""} ${o.customer} ${o.phone} ${o.partner} ${o.rider} ${o.city} ${o.bagTag || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedOrders, selectedPipelineStage, triageQueue, debouncedQ]);

  const exportRowsCsv = (list: AdminOrder[]) => {
    if (list.length === 0) {
      toast.error("No orders to export");
      return;
    }
    exportCsvData(
      `QuickPress_Orders_${filters.city !== "all" ? filters.city : "All"}`,
      list.map((r) => ({
        OrderID: r.id,
        PlacedAt: r.placedAt,
        Customer: r.customer,
        City: r.city,
        Partner: r.partner,
        Track: r.financials?.usesOwnRiders ? "Own Fleet" : r.isReassigned ? "2-Way Split" : "QuickPress Fleet",
        Captain: r.rider,
        Service: r.service,
        Stage: r.status,
        PaymentMode: r.payment,
        PaymentConfirmed: r.paymentReceived ? "Yes" : "No",
        BagTag: r.bagTag || "",
        TotalINR: r.financials?.grandTotal ?? parseOrderAmount(r.total),
        PartnerPayout: r.financials?.partnerPayout ?? 0,
        RiderPayout: r.financials?.riderPayout ?? 0,
        PlatformCommission: r.financials?.platformCommission ?? 0,
      }))
    );
    toast.success(`Exported ${list.length} orders to CSV`);
  };

  const handleBulkAutoDispatch = async (ids: string[]) => {
    setBulkDispatching(true);
    try {
      const res = await bulkAutoDispatchOrders(ids);
      toast.success(
        `Bulk dispatch complete: ${res.dispatchedCount} dispatched, ${res.skipped.length} skipped`
      );
      setSelectedIds([]);
      void queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
    } catch (err: any) {
      toast.error(err?.message || "Bulk auto-dispatch failed");
    } finally {
      setBulkDispatching(false);
    }
  };

  const openKpiPage = (key: OrdersKpiKey) => {
    void navigate({
      to: "/orders/kpi/$kpiKey" as any,
      params: { kpiKey: key } as any,
      search: {
        timeframe: filters.timeframe,
        dateFrom: filters.dateFrom || undefined,
        dateTo: filters.dateTo || undefined,
        city: filters.city !== "all" ? filters.city : undefined,
        service: filters.service !== "all" ? filters.service : undefined,
        fleetTrack: filters.fleetTrack !== "all" ? filters.fleetTrack : undefined,
        paymentMode: filters.paymentMode !== "all" ? filters.paymentMode : undefined,
      } as any,
    });
  };

  const renderTileSummary = (
    key: OrdersKpiKey
  ): { value: number; subtext: string; tone: "default" | "primary" | "danger" | "warning" } => {
    switch (key) {
      case "total_orders":
        return { value: kpiStats.total, tone: "default", subtext: `${scopedOrders.length} in current scope` };
      case "gross_gmv":
        return { value: kpiStats.gmv, tone: "primary", subtext: `${kpiStats.realizedCount} paid · AOV ₹${kpiStats.aov}` };
      case "delivered":
        return { value: kpiStats.delivered, tone: "primary", subtext: `${kpiStats.fulfillmentPct}% fulfillment rate` };
      case "in_flight":
        return { value: kpiStats.inFlight, tone: "default", subtext: "Pickup, wash & active dispatch" };
      case "sla_watch":
        return { value: kpiStats.slaWatch, tone: kpiStats.slaWatch > 0 ? "warning" : "default", subtext: "Stuck accept, unassigned rider, defects" };
      case "cod_pending":
        return { value: kpiStats.codPendingAmt, tone: kpiStats.codPendingCount > 0 ? "warning" : "default", subtext: `${kpiStats.codPendingCount} unpaid COD orders` };
      case "cancelled":
        return { value: kpiStats.cancelled, tone: kpiStats.cancelled > 0 ? "danger" : "default", subtext: `${kpiStats.total > 0 ? ((kpiStats.cancelled / kpiStats.total) * 100).toFixed(1) : "0.0"}% cancel ratio` };
      case "refunds":
        return { value: kpiStats.refundsAmt, tone: kpiStats.refunded > 0 ? "danger" : "default", subtext: `${kpiStats.refunded} refunded orders` };
    }
  };

  return (
    <AdminShell
      title="Orders Command Center"
      subtitle="Central dispatch, SLA radar, 11-stage pipeline & Order 360° operations"
    >
      <div className="space-y-5">
        <PageHeaderBar
          eyebrow="OPERATIONS & DISPATCH"
          title="Orders Management & Dispatch Control"
          description="Unified filter scope, 8 tappable KPI drilldowns, 11-stage lifecycle telemetry & direct Order 360° control."
          actions={
            <>
              <button
                type="button"
                onClick={() => void ordersQuery.refetch()}
                className="inline-flex items-center gap-1.5 h-8 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
              >
                <RefreshCw className={`size-3.5 ${ordersQuery.isFetching ? "animate-spin" : ""}`} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={() => exportRowsCsv(displayRows)}
                className="inline-flex items-center gap-1.5 h-8 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground hover:opacity-95 cursor-pointer"
              >
                <FileSpreadsheet className="size-3.5" />
                <span>Export CSV</span>
              </button>
            </>
          }
        />

        {/* Single-Line Scoped Filter Toolbar */}
        <OrderFilterToolbar
          filters={filters}
          cities={cities}
          onChange={setFilters}
          onReset={() => {
            setFilters(DEFAULT_ORDERS_FILTERS);
            setSelectedPipelineStage(null);
            setTriageQueue("all");
          }}
        />

        {/* 8 Tappable Orders KPIs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {ORDERS_KPI_LIST.map((meta) => {
            const Icon = meta.icon;
            const tile = renderTileSummary(meta.key);
            return (
              <TappableKpiTile
                key={meta.key}
                label={meta.label}
                tone={tile.tone}
                icon={<Icon className="size-4" />}
                value={<AnimatedCounter value={tile.value} format={meta.isCount ? "number" : "inr"} />}
                subtext={tile.subtext}
                onClick={() => openKpiPage(meta.key)}
              />
            );
          })}
        </div>

        {/* 11-Stage Pipeline + Fast Triage Queue + Territory Charts */}
        <OrderTriageAndPipelineBar
          scopedOrders={scopedOrders}
          selectedPipelineStage={selectedPipelineStage}
          onSelectPipelineStage={setSelectedPipelineStage}
          triageQueue={triageQueue}
          onSelectTriageQueue={setTriageQueue}
        />

        {/* Directory Table / Cards with Multi-Select Bulk Actions */}
        <OrderDirectoryList
          rows={displayRows}
          scopedTotal={scopedOrders.length}
          allTotal={allOrders.length}
          isLoading={ordersQuery.isLoading}
          isError={ordersQuery.isError}
          errorText={
            (ordersQuery.error as any)?.userMessage ||
            (ordersQuery.error as Error)?.message ||
            "Failed to sync live orders."
          }
          onRetry={() => void ordersQuery.refetch()}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          selectedIds={selectedIds}
          onToggleSelect={(id) =>
            setSelectedIds((prev) =>
              prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
            )
          }
          onToggleSelectAll={() => {
            if (displayRows.length > 0 && displayRows.every((r) => selectedIds.includes(r.id))) {
              setSelectedIds([]);
            } else {
              setSelectedIds(displayRows.map((r) => r.id));
            }
          }}
          onClearSelection={() => setSelectedIds([])}
          onBulkExportCsv={exportRowsCsv}
          onBulkAutoDispatch={(ids) => void handleBulkAutoDispatch(ids)}
          bulkDispatching={bulkDispatching}
          onOpenOrder={(ord) =>
            void navigate({
              to: "/orders/$orderId" as any,
              params: { orderId: ord.code || ord.id } as any,
            })
          }
          onQuickStatus={setQuickStatusOrder}
          onQuickMarkPaid={setQuickPayOrder}
          onQuickAssignRider={setQuickRiderOrder}
        />
      </div>

      {/* Quick Action Modals */}
      <ChangeOrderStatusDialog
        order={quickStatusOrder}
        onClose={() => setQuickStatusOrder(null)}
        onSuccess={() => {
          void queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
          void queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
          void queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
        }}
      />

      <MarkOrderPaymentDialog
        order={quickPayOrder}
        onClose={() => setQuickPayOrder(null)}
        onSuccess={() => {
          void queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
          void queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
          void queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
        }}
      />

      {quickRiderOrder && (
        <AssignRiderDialog
          orderId={quickRiderOrder.id}
          city={quickRiderOrder.city}
          riders={ridersQuery.data || []}
          open={Boolean(quickRiderOrder)}
          onClose={() => setQuickRiderOrder(null)}
          onSuccess={() => {
            void queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
          }}
        />
      )}
    </AdminShell>
  );
}


import { useMemo, useState } from "react";
import { Calendar, Layers, MapPin, Navigation, RotateCcw } from "lucide-react";

import { PanelCard } from "../layout/PagePrimitives";
import { AdaptiveDistributionChart, OrdersBarChart } from "../AdminCharts";
import type { AdminOrder } from "../../api/orders";
import {
  computeClientSlaFlags,
  getOrderStageId,
  parseOrderAmount,
  PIPELINE_STAGES,
  toLocalYmd,
} from "../../lib/orders-kpis";

export type OrderTriageQueue =
  | "all"
  | "needs_store"
  | "needs_rider"
  | "in_wash"
  | "out_delivery"
  | "cod_pending"
  | "sla_issues";

export function OrderTriageAndPipelineBar({
  scopedOrders,
  selectedPipelineStage,
  onSelectPipelineStage,
  triageQueue,
  onSelectTriageQueue,
}: {
  scopedOrders: AdminOrder[];
  selectedPipelineStage: number | null;
  onSelectPipelineStage: (stageId: number | null) => void;
  triageQueue: OrderTriageQueue;
  onSelectTriageQueue: (q: OrderTriageQueue) => void;
}) {
  const [showTerritoryAudit, setShowTerritoryAudit] = useState(false);
  const [distShape, setDistShape] = useState<"ring" | "bar">("ring");

  const pipelineCounts = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const s of PIPELINE_STAGES) counts[s.id] = 0;
    for (const o of scopedOrders) {
      const id = getOrderStageId(o);
      counts[id] = (counts[id] || 0) + 1;
    }
    return counts;
  }, [scopedOrders]);

  const triageCounts = useMemo(() => {
    let needsStore = 0;
    let needsRider = 0;
    let inWash = 0;
    let outDel = 0;
    let codPending = 0;
    let slaIssues = 0;

    for (const o of scopedOrders) {
      const st = getOrderStageId(o);
      const sla = computeClientSlaFlags(o);
      if (st === 1) needsStore++;
      if (sla.needsRider) needsRider++;
      if (st === 4 || st === 5 || st === 6) inWash++;
      if (st === 7 || st === 8) outDel++;
      if (sla.codPending) codPending++;
      if (sla.isSlaAtRisk || st === 10 || st === 11) slaIssues++;
    }
    return { needsStore, needsRider, inWash, outDel, codPending, slaIssues };
  }, [scopedOrders]);

  const territoryMetrics = useMemo(() => {
    const dayMap: Record<
      string,
      { date: string; orders: number; delivered: number; cancelled: number; gmv: number; distSum: number; distCount: number }
    > = {};
    const cityGmvMap: Record<string, number> = {};
    let totalDist = 0;
    let distOrders = 0;
    let totalGmv = 0;

    for (const o of scopedOrders) {
      const st = getOrderStageId(o);
      const fin = o.financials;
      const realized = st !== 10 && st !== 11 && (fin ? Boolean(fin.isRealizedRevenue) : Boolean(o.paymentReceived));
      const amt = realized ? (fin ? Number(fin.grandTotal || 0) : parseOrderAmount(o.total)) : 0;
      if (realized) {
        totalGmv += amt;
        const c = o.city || "Kasganj";
        cityGmvMap[c] = (cityGmvMap[c] || 0) + amt;
      }
      const dKm = Number(o.distanceKm || 0);
      if (dKm > 0) {
        totalDist += dKm;
        distOrders++;
      }
      const ymd = toLocalYmd(o.placedAt) || "Unknown";
      const d = (dayMap[ymd] ||= { date: ymd, orders: 0, delivered: 0, cancelled: 0, gmv: 0, distSum: 0, distCount: 0 });
      d.orders += 1;
      if (st === 9) d.delivered += 1;
      if (st === 10 || st === 11) d.cancelled += 1;
      d.gmv = Math.round((d.gmv + amt) * 100) / 100;
      if (dKm > 0) {
        d.distSum += dKm;
        d.distCount += 1;
      }
    }

    const dayRows = Object.values(dayMap).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 14);
    const chartSeries = [...dayRows].reverse().map((r) => ({
      label: r.date,
      value: r.orders,
      secondary: r.cancelled,
    }));
    const cityDist = Object.entries(cityGmvMap)
      .map(([label, value]) => ({ label, value: Math.round(value) }))
      .sort((a, b) => b.value - a.value);

    return {
      totalGmv: Math.round(totalGmv),
      avgDistKm: distOrders > 0 ? Math.round((totalDist / distOrders) * 10) / 10 : 0,
      totalDistKm: Math.round(totalDist * 10) / 10,
      dayRows,
      chartSeries,
      cityDist,
    };
  }, [scopedOrders]);

  return (
    <div className="space-y-3.5">
      {/* 11-Stage Order Lifecycle Pipeline */}
      <PanelCard
        title="Order Lifecycle Pipeline"
        description="Real-time mutually-exclusive stage telemetry across pickup, cleaning, delivery & terminal states (click to filter)"
        icon={<Layers className="size-4" />}
        actions={
          selectedPipelineStage !== null ? (
            <button
              type="button"
              onClick={() => onSelectPipelineStage(null)}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-bold text-primary hover:bg-accent cursor-pointer"
            >
              <RotateCcw className="size-3" />
              <span>Clear Stage ({PIPELINE_STAGES.find((s) => s.id === selectedPipelineStage)?.label})</span>
            </button>
          ) : undefined
        }
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-11">
          {PIPELINE_STAGES.map((stage) => {
            const countVal = pipelineCounts[stage.id] || 0;
            const isSelected = selectedPipelineStage === stage.id;
            const isCancelled = stage.id === 10;
            const isRefunded = stage.id === 11;
            const isDelivered = stage.id === 9;

            const toneBorder = isSelected
              ? isCancelled || isRefunded
                ? "border-destructive bg-destructive/10 ring-1 ring-destructive/25"
                : "border-primary bg-accent ring-1 ring-primary/25"
              : countVal > 0
              ? isCancelled || isRefunded
                ? "border-destructive/30 bg-card hover:border-destructive/50"
                : "border-primary/25 bg-card hover:border-primary/50"
              : "border-border bg-background hover:bg-card";

            const toneCount = isCancelled || isRefunded
              ? countVal > 0
                ? "text-destructive"
                : "text-muted-foreground"
              : isDelivered
              ? countVal > 0
                ? "text-primary"
                : "text-muted-foreground"
              : countVal > 0
              ? "text-foreground"
              : "text-muted-foreground";

            return (
              <button
                key={stage.id}
                type="button"
                onClick={() => {
                  onSelectPipelineStage(isSelected ? null : stage.id);
                  if (!isSelected) onSelectTriageQueue("all");
                }}
                className={`group rounded-xl border px-2.5 py-2.5 text-left transition-all cursor-pointer flex flex-col justify-between ${toneBorder}`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-bold text-muted-foreground">#{stage.id}</span>
                  {countVal > 0 && (
                    <span
                      className={`size-1.5 rounded-full ${
                        isCancelled || isRefunded ? "bg-destructive" : "bg-primary"
                      }`}
                    />
                  )}
                </div>
                <p className={`mt-1 text-lg font-black tabular-nums ${toneCount}`}>
                  {countVal}
                </p>
                <p className="mt-0.5 text-[10px] font-bold text-foreground/85 leading-tight line-clamp-2">
                  {stage.label}
                </p>
              </button>
            );
          })}
        </div>
      </PanelCard>

      {/* Fast Triage Queue + Territory Audit Drawer Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-border bg-card p-3 shadow-2xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "all", label: "All Scoped", count: scopedOrders.length },
              { id: "needs_store", label: "Needs Store", count: triageCounts.needsStore },
              { id: "needs_rider", label: "Needs Pilot", count: triageCounts.needsRider },
              { id: "in_wash", label: "In Wash & Ready", count: triageCounts.inWash },
              { id: "out_delivery", label: "Out for Delivery", count: triageCounts.outDel },
              { id: "cod_pending", label: "COD Unpaid", count: triageCounts.codPending },
              { id: "sla_issues", label: "SLA / Defects / Void", count: triageCounts.slaIssues },
            ] as const
          ).map((q) => {
            const active = triageQueue === q.id && selectedPipelineStage === null;
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => {
                  onSelectTriageQueue(q.id);
                  onSelectPipelineStage(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  active
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : "border border-border bg-background text-foreground hover:bg-accent"
                }`}
              >
                <span>{q.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] font-black tabular-nums ${
                    active ? "bg-background/20 text-primary-foreground" : "bg-muted text-foreground"
                  }`}
                >
                  {q.count}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setShowTerritoryAudit((p) => !p)}
          className={`inline-flex items-center gap-1.5 h-8 rounded-xl border px-3 text-xs font-bold transition-colors cursor-pointer ${
            showTerritoryAudit
              ? "border-primary bg-accent text-accent-foreground"
              : "border-border bg-background text-foreground hover:bg-accent"
          }`}
        >
          <MapPin className="size-3.5 text-primary" />
          <span>{showTerritoryAudit ? "Hide Territory Analytics" : "Territory & Day-Wise Report"}</span>
        </button>
      </div>

      {/* Expandable Territory & Day-Wise Report (Charts + Table) */}
      {showTerritoryAudit && (
        <PanelCard
          title="Territory Order Velocity, Distance & Day-Wise Audit"
          description={`Realized GMV ₹${territoryMetrics.totalGmv.toLocaleString("en-IN")} · Total route logged ${territoryMetrics.totalDistKm} km (avg ${territoryMetrics.avgDistKm} km)`}
          icon={<Navigation className="size-4" />}
        >
          <div className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-7 rounded-xl border border-border bg-card p-4">
                <p className="text-xs font-black text-foreground mb-2">Daily Orders vs Cancellations (Scoped)</p>
                <OrdersBarChart data={territoryMetrics.chartSeries} loading={false} />
              </div>
              <div className="lg:col-span-5 rounded-xl border border-border bg-card p-4">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-xs font-black text-foreground">City GMV Split</p>
                  <div className="flex rounded-lg border border-input bg-background p-0.5 text-[10px] font-bold">
                    {(["ring", "bar"] as const).map((shape) => (
                      <button
                        key={shape}
                        type="button"
                        onClick={() => setDistShape(shape)}
                        className={`rounded px-2 py-0.5 capitalize cursor-pointer ${
                          distShape === shape ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                        }`}
                      >
                        {shape}
                      </button>
                    ))}
                  </div>
                </div>
                <AdaptiveDistributionChart
                  data={territoryMetrics.cityDist}
                  loading={false}
                  mode={distShape}
                  centerLabel="GMV"
                  valueFormat="inr"
                />
              </div>
            </div>

            {territoryMetrics.dayRows.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-card text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3 text-right">Orders</th>
                      <th className="py-2 px-3 text-right">Delivered</th>
                      <th className="py-2 px-3 text-right">Cancelled</th>
                      <th className="py-2 px-3 text-right">Avg Route</th>
                      <th className="py-2 px-3 text-right">Realized GMV</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {territoryMetrics.dayRows.map((d) => (
                      <tr key={d.date} className="hover:bg-accent/35">
                        <td className="py-2 px-3 font-mono font-bold text-foreground flex items-center gap-1.5">
                          <Calendar className="size-3 text-muted-foreground" />
                          <span>{d.date}</span>
                        </td>
                        <td className="py-2 px-3 text-right font-semibold tabular-nums">{d.orders}</td>
                        <td className="py-2 px-3 text-right font-bold tabular-nums text-primary">{d.delivered}</td>
                        <td className="py-2 px-3 text-right font-semibold tabular-nums text-destructive">{d.cancelled}</td>
                        <td className="py-2 px-3 text-right font-mono text-muted-foreground">
                          {d.distCount > 0 ? `${(d.distSum / d.distCount).toFixed(1)} km` : "—"}
                        </td>
                        <td className="py-2 px-3 text-right font-black tabular-nums">₹{Math.round(d.gmv).toLocaleString("en-IN")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </PanelCard>
      )}
    </div>
  );
}


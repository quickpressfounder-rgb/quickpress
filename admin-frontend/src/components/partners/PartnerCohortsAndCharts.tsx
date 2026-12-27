import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Building2, CreditCard, Truck } from "lucide-react";

import { PanelCard } from "../layout/PagePrimitives";
import { AdaptiveDistributionChart } from "../AdminCharts";
import type { PartnerCohortBucket, PartnersCommandDataset, PartnersFilters } from "../../api/partners";
import { formatInr } from "../../lib/partners-kpis";

const tooltipStyle = {
  borderRadius: "var(--radius)",
  border: "1px solid var(--border)",
  background: "var(--popover)",
  color: "var(--popover-foreground)",
  fontSize: "12px",
  fontWeight: 700,
  padding: "8px 12px",
};

function formatCompactInr(v: number): string {
  const abs = Math.abs(Number(v || 0));
  const sign = v < 0 ? "-" : "";
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(1)}L`;
  if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(abs % 1000 === 0 ? 0 : 1)}k`;
  return `${sign}₹${Math.round(abs)}`;
}

function formatAxisDate(label: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(label)) {
    const dt = new Date(`${label}T00:00:00`);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
    }
  }
  return label;
}

function CohortCard({
  bucket,
  active,
  onClick,
}: {
  bucket: PartnerCohortBucket;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer w-full ${
        active
          ? "border-primary bg-accent/40 shadow-2xs"
          : "border-border bg-card hover:border-primary/40"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-black text-foreground truncate">{bucket.label}</span>
        <span className="rounded-md border border-border bg-background px-2 py-0.5 text-[10px] font-black tabular-nums text-primary shrink-0">
          {bucket.count} Stores · Open →
        </span>
      </div>

      <div className="mt-2.5 grid grid-cols-3 gap-2 text-[11px]">
        <div>
          <p className="text-[10px] font-bold uppercase text-muted-foreground">GMV</p>
          <p className="font-black tabular-nums text-foreground">{formatInr(bucket.gmv)}</p>
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase text-muted-foreground">Lifetime Net</p>
          <p className="font-black tabular-nums text-primary">{formatInr(bucket.lifetimeEarnings)}</p>
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase text-muted-foreground">Today Net</p>
          <p className="font-black tabular-nums text-foreground">{formatInr(bucket.todayEarnings)}</p>
        </div>
      </div>

      <div className="mt-2.5 pt-2 border-t border-border/60 flex items-center justify-between text-[10px] font-bold text-muted-foreground">
        <span>
          {bucket.onlineCount} Online · {bucket.orders} Orders
        </span>
        <span className="tabular-nums">
          Avg {bucket.avgCommissionPct}% Comm
        </span>
      </div>
    </button>
  );
}

export function PartnerCohortsAndCharts({
  cohorts,
  charts,
  filters,
  loading,
  onChangeFilter,
  onOpenSegmentPage,
}: {
  cohorts: PartnersCommandDataset["cohorts"] | undefined;
  charts: PartnersCommandDataset["charts"] | undefined;
  filters: PartnersFilters;
  loading: boolean;
  onChangeFilter: (patch: Partial<PartnersFilters>) => void;
  onOpenSegmentPage?: ((patch: Partial<PartnersFilters>) => void) | undefined;
}) {
  const [cityShape, setCityShape] = useState<"ring" | "bar">("ring");

  const trendData = useMemo(
    () =>
      (charts?.dailyTrend || []).map((d) => ({
        ...d,
        shortDate: formatAxisDate(d.date),
      })),
    [charts?.dailyTrend]
  );

  const segmentData = useMemo(() => charts?.segmentComparison || [], [charts?.segmentComparison]);

  return (
    <div className="space-y-4">
      {/* Separated Registered vs Unregistered, Collab/Chain vs Independent, Own vs QP Fleet */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <PanelCard
          title="GST Compliance Split (Reg vs Unreg)"
          description="Tap either GST cohort to isolate its stores & payout ledger"
          icon={<CreditCard className="size-4" />}
        >
          <div className="space-y-2.5">
            {(cohorts?.gstComparison || []).map((b) => (
              <CohortCard
                key={b.key}
                bucket={b}
                active={filters.gstType === b.key}
                onClick={() =>
                  onOpenSegmentPage
                    ? onOpenSegmentPage({ gstType: b.key })
                    : onChangeFilter({ gstType: filters.gstType === b.key ? "all" : b.key })
                }
              />
            ))}
          </div>
        </PanelCard>

        <PanelCard
          title="Partner Track Split (Collab vs Indep.)"
          description="Tap any track card to open its full stores & payout page"
          icon={<Building2 className="size-4" />}
        >
          <div className="space-y-2.5">
            {(cohorts?.trackComparison || []).map((b) => (
              <CohortCard
                key={b.key}
                bucket={b}
                active={filters.track === b.key}
                onClick={() =>
                  onOpenSegmentPage
                    ? onOpenSegmentPage({ track: b.key })
                    : onChangeFilter({ track: filters.track === b.key ? "all" : b.key })
                }
              />
            ))}
          </div>
        </PanelCard>

        <PanelCard
          title="Delivery Fleet Split (Own vs Captain)"
          description="Tap Own Store Rider or Captain Fleet to open its page"
          icon={<Truck className="size-4" />}
        >
          <div className="space-y-2.5">
            {(cohorts?.fleetComparison || []).map((b) => (
              <CohortCard
                key={b.key}
                bucket={b}
                active={filters.fleet === b.key}
                onClick={() =>
                  onOpenSegmentPage
                    ? onOpenSegmentPage({ fleet: b.key })
                    : onChangeFilter({ fleet: filters.fleet === b.key ? "all" : b.key })
                }
              />
            ))}
          </div>
        </PanelCard>
      </div>

      {/* Large Full-Width Recharts Visualizations */}
      <div className="grid grid-cols-1 gap-5">
        <PanelCard
          title="Daily GMV vs Store Earnings Trend"
          description="Realized GMV, partner payout & platform commission over time"
        >
          {loading ? (
            <div className="h-80 w-full rounded-xl bg-muted animate-pulse" />
          ) : trendData.length === 0 ? (
            <div className="h-80 w-full rounded-xl border border-dashed border-border bg-muted/20 flex items-center justify-center text-xs font-medium text-muted-foreground">
              No realized partner orders in selected date range.
            </div>
          ) : (
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="prtGmvGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.22} />
                      <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="prtEarnGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--chart-4)" stopOpacity={0.24} />
                      <stop offset="100%" stopColor="var(--chart-4)" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis
                    dataKey="shortDate"
                    stroke="var(--muted-foreground)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    stroke="var(--muted-foreground)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    width={50}
                    tickFormatter={formatCompactInr}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(v: number, name: string) => [
                      `₹${Number(v || 0).toLocaleString("en-IN")}`,
                      name,
                    ]}
                  />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  <Area
                    type="monotone"
                    dataKey="gmv"
                    name="Partner GMV"
                    stroke="var(--chart-1)"
                    strokeWidth={2}
                    fill="url(#prtGmvGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="earnings"
                    name="Net Payout"
                    stroke="var(--chart-4)"
                    strokeWidth={2}
                    fill="url(#prtEarnGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </PanelCard>

        <PanelCard
          title="GST & Track Segment Comparison"
          description="GMV vs Store Payout across Registered, Unregistered & Collab segments"
        >
          {loading ? (
            <div className="h-80 w-full rounded-xl bg-muted animate-pulse" />
          ) : segmentData.length === 0 ? (
            <div className="h-80 w-full rounded-xl border border-dashed border-border bg-muted/20 flex items-center justify-center text-xs font-medium text-muted-foreground">
              No segment data available.
            </div>
          ) : (
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={segmentData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis
                    dataKey="segment"
                    stroke="var(--muted-foreground)"
                    fontSize={10}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v: string) =>
                      v
                        .replace("Regular GSTIN (18% GST + 0.5% TCS)", "Reg GST")
                        .replace("Unregistered (<₹20L · 0% GST/TCS)", "Unreg GST")
                        .replace("Independent Laundromat", "Independent")
                        .replace("Regional Multi-Hub Chain", "Chain")
                        .replace("Franchise Collab Store", "Collab")
                    }
                  />
                  <YAxis
                    stroke="var(--muted-foreground)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    width={46}
                    tickFormatter={formatCompactInr}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(v: number, name: string) => [
                      `₹${Number(v || 0).toLocaleString("en-IN")}`,
                      name,
                    ]}
                  />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  <Bar dataKey="gmv" name="GMV" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="earnings" name="Payout" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </PanelCard>

        <PanelCard
          title="City GMV Distribution"
          description="Share across operating cities"
          actions={
            <div className="flex rounded-lg border border-input bg-background p-0.5 text-[11px] font-bold">
              {(["ring", "bar"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setCityShape(m)}
                  className={`rounded-md px-2 py-1 capitalize cursor-pointer ${
                    cityShape === m ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          }
        >
          <AdaptiveDistributionChart
            data={charts?.cityShare || []}
            loading={loading}
            mode={cityShape}
            centerLabel="Partner GMV"
            valueFormat="inr"
            heightClass="h-80"
            innerRadius={74}
            outerRadius={116}
          />
        </PanelCard>
      </div>
    </div>
  );
}


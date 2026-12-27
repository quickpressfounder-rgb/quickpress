import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { PanelCard } from "../layout/PagePrimitives";
import { AdaptiveDistributionChart } from "../AdminCharts";
import type { CitiesCommandDataset } from "../../api/cities";

const CHART_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-4)",
  "var(--chart-3)",
  "var(--chart-5)",
];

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

export function CityChartsSection({
  cityComparison,
  dailyTrend,
  stateShare,
  loading,
  onSelectCity,
}: {
  cityComparison: CitiesCommandDataset["charts"]["cityComparison"];
  dailyTrend: CitiesCommandDataset["charts"]["dailyTrend"];
  stateShare: CitiesCommandDataset["charts"]["stateShare"];
  loading: boolean;
  onSelectCity?: ((cityId: string) => void) | undefined;
}) {
  const [cityMetric, setCityMetric] = useState<"gmv" | "orders">("gmv");
  const [trendMetric, setTrendMetric] = useState<"sales" | "orders">("sales");
  const [shareMode, setShareMode] = useState<"ring" | "bar">("ring");

  const barData = useMemo(() => (cityComparison || []).slice(0, 8), [cityComparison]);
  const trendData = useMemo(
    () =>
      (dailyTrend || []).map((d) => ({
        ...d,
        shortDate: formatAxisDate(d.date),
      })),
    [dailyTrend]
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* 1. City Comparison Bar Chart */}
      <PanelCard
        className="lg:col-span-5"
        title="City-vs-City Territory Performance"
        description="Tap any city bar to open its deep City 360° console"
        actions={
          <div className="flex rounded-lg border border-input bg-background p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setCityMetric("gmv")}
              className={`rounded-md px-2.5 py-1 cursor-pointer ${
                cityMetric === "gmv" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
              }`}
            >
              GMV
            </button>
            <button
              type="button"
              onClick={() => setCityMetric("orders")}
              className={`rounded-md px-2.5 py-1 cursor-pointer ${
                cityMetric === "orders" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
              }`}
            >
              Orders
            </button>
          </div>
        }
      >
        {loading ? (
          <div className="h-60 w-full rounded-xl bg-muted animate-pulse" />
        ) : barData.length === 0 ? (
          <div className="h-60 w-full rounded-xl border border-dashed border-border bg-muted/20 flex items-center justify-center text-xs font-medium text-muted-foreground">
            No operating cities match active filters.
          </div>
        ) : (
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={barData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis
                  dataKey="city"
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
                  allowDecimals={false}
                  tickFormatter={cityMetric === "gmv" ? formatCompactInr : (v: number) => String(v)}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(value: number) => [
                    cityMetric === "gmv"
                      ? `₹${Number(value || 0).toLocaleString("en-IN")}`
                      : Number(value || 0).toLocaleString("en-IN"),
                    cityMetric === "gmv" ? "Reconciled GMV" : "Orders",
                  ]}
                />
                <Bar
                  dataKey={cityMetric}
                  radius={[6, 6, 0, 0]}
                  className={onSelectCity ? "cursor-pointer" : ""}
                  onClick={(entry) => {
                    const id = (entry as any)?.id || (entry as any)?.payload?.id;
                    if (id && onSelectCity) onSelectCity(String(id));
                  }}
                >
                  {barData.map((_, idx) => (
                    <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </PanelCard>

      {/* 2. Daily Territory Trajectory */}
      <PanelCard
        className="lg:col-span-4"
        title="Territory Daily Velocity"
        description="Realized order trajectory across filtered states & cities"
        actions={
          <div className="flex rounded-lg border border-input bg-background p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setTrendMetric("sales")}
              className={`rounded-md px-2.5 py-1 cursor-pointer ${
                trendMetric === "sales" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
              }`}
            >
              GMV
            </button>
            <button
              type="button"
              onClick={() => setTrendMetric("orders")}
              className={`rounded-md px-2.5 py-1 cursor-pointer ${
                trendMetric === "orders" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
              }`}
            >
              Orders
            </button>
          </div>
        }
      >
        {loading ? (
          <div className="h-60 w-full rounded-xl bg-muted animate-pulse" />
        ) : trendData.length === 0 ? (
          <div className="h-60 w-full rounded-xl border border-dashed border-border bg-muted/20 flex items-center justify-center text-xs font-medium text-muted-foreground">
            No order activity in selected date window.
          </div>
        ) : (
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="cityTrendGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.24} />
                    <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.02} />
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
                  width={48}
                  allowDecimals={false}
                  tickFormatter={trendMetric === "sales" ? formatCompactInr : (v: number) => String(v)}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(v: number) => [
                    trendMetric === "sales"
                      ? `₹${Number(v || 0).toLocaleString("en-IN")}`
                      : Number(v || 0).toLocaleString("en-IN"),
                    trendMetric === "sales" ? "GMV" : "Orders",
                  ]}
                />
                <Area
                  type="monotone"
                  dataKey={trendMetric}
                  stroke="var(--chart-1)"
                  strokeWidth={2.5}
                  fill="url(#cityTrendGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </PanelCard>

      {/* 3. State Share Distribution */}
      <PanelCard
        className="lg:col-span-3"
        title="State Territory Share"
        description="State-level contribution share"
        actions={
          <div className="flex rounded-lg border border-input bg-background p-0.5 text-[11px] font-bold">
            {(["ring", "bar"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setShareMode(m)}
                className={`rounded-md px-2 py-1 capitalize cursor-pointer ${
                  shareMode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        }
      >
        <AdaptiveDistributionChart
          data={stateShare}
          loading={loading}
          mode={shareMode}
          centerLabel="Territory"
          valueFormat="inr"
        />
      </PanelCard>
    </div>
  );
}


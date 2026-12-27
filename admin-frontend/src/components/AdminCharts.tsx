import type React from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import type { SeriesPoint } from "../api/client";

const axis = {
  stroke: "var(--muted-foreground)",
  fontSize: 11,
  tickLine: false,
  axisLine: false,
};

const customTooltipStyle: React.CSSProperties = {
  borderRadius: "var(--radius)",
  border: "1px solid var(--border)",
  background: "var(--popover)",
  color: "var(--popover-foreground)",
  fontSize: "12px",
  fontWeight: 700,
  boxShadow: "0 8px 24px -4px rgba(15, 23, 42, 0.12)",
  padding: "10px 12px",
};

const BLUE_PALETTE = [
  "var(--chart-3)",
  "var(--chart-2)",
  "var(--chart-4)",
  "var(--chart-1)",
  "var(--chart-5)",
];

function formatCompactInr(v: number): string {
  const abs = Math.abs(v);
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

function Frame({
  children,
  loading,
  heightClass = "h-64",
}: {
  children: React.ReactElement;
  loading: boolean;
  heightClass?: string;
}) {
  if (loading) return <div className={`${heightClass} w-full rounded-2xl bg-muted animate-pulse`} />;
  return (
    <div className={`${heightClass} w-full`}>
      <ResponsiveContainer width="100%" height="100%">
        {children}
      </ResponsiveContainer>
    </div>
  );
}

export type FinancialDayPoint = {
  date: string;
  orders: number;
  realizedOrders?: number;
  revenue: number;
  received?: number;
  partnerPayout: number;
  riderPayout: number;
  profit: number;
};

export function FinancialPerformanceChart({
  data,
  loading,
  mode = "rev_profit",
}: {
  data: FinancialDayPoint[] | undefined;
  loading: boolean;
  mode?: "rev_profit" | "collections" | "payout_split";
}) {
  const chartData = (data ?? []).map((d) => ({
    ...d,
    received: Number(d.received ?? d.revenue ?? 0),
    shortDate: formatAxisDate(d.date),
  }));

  if (!loading && chartData.length === 0) {
    return (
      <div className="h-68 w-full rounded-2xl border border-dashed border-border bg-muted/20 flex items-center justify-center text-xs font-medium text-muted-foreground">
        No financial records in selected date window.
      </div>
    );
  }

  return (
    <Frame loading={loading} heightClass="h-68">
      {mode === "payout_split" ? (
        <BarChart data={chartData} margin={{ left: 2, right: 8, top: 8, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
          <XAxis dataKey="shortDate" {...axis} />
          <YAxis {...axis} width={56} tickFormatter={formatCompactInr} />
          <Tooltip
            contentStyle={customTooltipStyle}
            formatter={(v: number, name: string) => [`₹${Number(v || 0).toLocaleString("en-IN")}`, name]}
          />
          <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "8px" }} />
          <Bar dataKey="partnerPayout" name="Partner Payout" fill="var(--chart-3)" radius={[5, 5, 0, 0]} />
          <Bar dataKey="riderPayout" name="Captain Payout" fill="var(--chart-1)" radius={[5, 5, 0, 0]} />
          <Bar dataKey="profit" name="Net Profit" fill="var(--chart-5)" radius={[5, 5, 0, 0]} />
        </BarChart>
      ) : mode === "collections" ? (
        <AreaChart data={chartData} margin={{ left: 2, right: 8, top: 8, bottom: 0 }}>
          <defs>
            <linearGradient id="revCollFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-3)" stopOpacity={0.22} />
              <stop offset="100%" stopColor="var(--chart-3)" stopOpacity={0.01} />
            </linearGradient>
            <linearGradient id="recCollFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.26} />
              <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
          <XAxis dataKey="shortDate" {...axis} />
          <YAxis {...axis} width={56} tickFormatter={formatCompactInr} />
          <Tooltip
            contentStyle={customTooltipStyle}
            formatter={(v: number, name: string) => [`₹${Number(v || 0).toLocaleString("en-IN")}`, name]}
          />
          <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "8px" }} />
          <Area
            type="monotone"
            dataKey="revenue"
            name="Billed Revenue"
            stroke="var(--chart-3)"
            strokeWidth={2.5}
            fill="url(#revCollFill)"
          />
          <Area
            type="monotone"
            dataKey="received"
            name="Cash & UPI Collected"
            stroke="var(--chart-5)"
            strokeWidth={2}
            fill="url(#recCollFill)"
          />
        </AreaChart>
      ) : (
        <ComposedChart data={chartData} margin={{ left: 2, right: 8, top: 8, bottom: 0 }}>
          <defs>
            <linearGradient id="finRevFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-2)" stopOpacity={0.24} />
              <stop offset="100%" stopColor="var(--chart-2)" stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
          <XAxis dataKey="shortDate" {...axis} />
          <YAxis {...axis} width={56} tickFormatter={formatCompactInr} />
          <Tooltip
            contentStyle={customTooltipStyle}
            formatter={(v: number, name: string) => [`₹${Number(v || 0).toLocaleString("en-IN")}`, name]}
          />
          <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "8px" }} />
          <Area
            type="monotone"
            dataKey="revenue"
            name="Realized Revenue"
            stroke="var(--chart-2)"
            strokeWidth={2.5}
            fill="url(#finRevFill)"
          />
          <Line
            type="monotone"
            dataKey="profit"
            name="Net Profit"
            stroke="var(--chart-4)"
            strokeWidth={2.5}
            dot={{ r: 3, strokeWidth: 1.5 }}
            activeDot={{ r: 5 }}
          />
        </ComposedChart>
      )}
    </Frame>
  );
}

export type DistributionDatum = {
  label: string;
  value: number;
  count?: number;
};

export function AdaptiveDistributionChart({
  data,
  loading,
  mode = "bar",
  centerLabel = "Total",
  valueFormat = "inr",
  heightClass = "h-60",
  innerRadius = 56,
  outerRadius = 82,
}: {
  data: DistributionDatum[] | undefined;
  loading: boolean;
  mode?: "ring" | "bar";
  centerLabel?: string;
  valueFormat?: "inr" | "number";
  heightClass?: string;
  innerRadius?: number;
  outerRadius?: number;
}) {
  const clean = (data ?? []).filter((d) => Number(d.value || 0) > 0).slice(0, 6);
  const totalSum = clean.reduce((acc, item) => acc + Number(item.value || 0), 0);

  if (!loading && clean.length === 0) {
    return (
      <div className={`${heightClass} w-full rounded-2xl border border-dashed border-border bg-muted/20 flex items-center justify-center text-xs font-medium text-muted-foreground`}>
        No distribution records in current scope.
      </div>
    );
  }

  if (mode === "ring") {
    return (
      <div className="relative">
        <Frame loading={loading} heightClass={heightClass}>
          <PieChart>
            <Pie
              data={clean}
              dataKey="value"
              nameKey="label"
              cx="50%"
              cy="46%"
              innerRadius={innerRadius}
              outerRadius={outerRadius}
              paddingAngle={3}
              strokeWidth={1.5}
              stroke="var(--background)"
            >
              {clean.map((_, idx) => (
                <Cell key={idx} fill={BLUE_PALETTE[idx % BLUE_PALETTE.length]} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={customTooltipStyle}
              formatter={(v: number, name: string) => [
                valueFormat === "inr"
                  ? `₹${Number(v || 0).toLocaleString("en-IN")}`
                  : Number(v || 0).toLocaleString("en-IN"),
                name,
              ]}
            />
            <Legend wrapperStyle={{ fontSize: "11px" }} />
          </PieChart>
        </Frame>
        {!loading && (
          <div className="pointer-events-none absolute inset-x-0 top-[41%] -translate-y-1/2 flex flex-col items-center justify-center text-center">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              {centerLabel}
            </span>
            <span className="text-sm font-black text-foreground tabular-nums">
              {valueFormat === "inr"
                ? formatCompactInr(totalSum)
                : totalSum.toLocaleString("en-IN")}
            </span>
          </div>
        )}
      </div>
    );
  }

  return (
    <Frame loading={loading} heightClass={heightClass}>
      <BarChart data={clean} layout="vertical" margin={{ left: 6, right: 16, top: 4, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" horizontal={false} />
        <XAxis
          type="number"
          {...axis}
          tickFormatter={valueFormat === "inr" ? formatCompactInr : (v: number) => String(v)}
        />
        <YAxis type="category" dataKey="label" {...axis} width={96} />
        <Tooltip
          contentStyle={customTooltipStyle}
          formatter={(v: number) => [
            valueFormat === "inr"
              ? `₹${Number(v || 0).toLocaleString("en-IN")}`
              : Number(v || 0).toLocaleString("en-IN"),
            centerLabel,
          ]}
        />
        <Bar dataKey="value" radius={[0, 6, 6, 0]}>
          {clean.map((_, idx) => (
            <Cell key={idx} fill={BLUE_PALETTE[idx % BLUE_PALETTE.length]} />
          ))}
        </Bar>
      </BarChart>
    </Frame>
  );
}

export function RevenueAreaChart({ data, loading }: { data: SeriesPoint[] | undefined; loading: boolean }) {
  const chartData = (data ?? []).map((d) => ({
    ...d,
    shortLabel: formatAxisDate(d.label),
  }));

  return (
    <Frame loading={loading || !data} heightClass="h-68">
      <AreaChart data={chartData} margin={{ left: 2, right: 8, top: 8 }}>
        <defs>
          <linearGradient id="revFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-3)" stopOpacity={0.22} />
            <stop offset="100%" stopColor="var(--chart-3)" stopOpacity={0.01} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
        <XAxis dataKey="shortLabel" {...axis} />
        <YAxis {...axis} width={56} tickFormatter={formatCompactInr} />
        <Tooltip
          contentStyle={customTooltipStyle}
          formatter={(v: number) => `₹${Number(v || 0).toLocaleString("en-IN")}`}
        />
        <Area
          type="monotone"
          dataKey="value"
          stroke="var(--chart-3)"
          strokeWidth={2.5}
          fill="url(#revFill)"
          name="Revenue"
        />
      </AreaChart>
    </Frame>
  );
}

export function OrdersBarChart({ data, loading }: { data: SeriesPoint[] | undefined; loading: boolean }) {
  const chartData = (data ?? []).map((d) => ({
    ...d,
    shortLabel: formatAxisDate(d.label),
  }));

  if (!loading && chartData.length === 0) {
    return (
      <div className="h-52 w-full rounded-2xl border border-dashed border-border bg-muted/20 flex items-center justify-center text-xs font-medium text-muted-foreground">
        No order volume data for selected period.
      </div>
    );
  }

  return (
    <Frame loading={loading || !data} heightClass="h-52">
      <BarChart data={chartData} margin={{ left: 0, right: 8, top: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
        <XAxis dataKey="shortLabel" {...axis} />
        <YAxis {...axis} width={36} allowDecimals={false} />
        <Tooltip contentStyle={customTooltipStyle} cursor={{ fill: "rgba(0,0,0,0.03)" }} />
        <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "6px" }} />
        <Bar dataKey="value" name="Orders" fill="var(--chart-3)" radius={[5, 5, 0, 0]} />
        <Bar dataKey="secondary" name="Cancelled" fill="var(--destructive)" radius={[5, 5, 0, 0]} />
      </BarChart>
    </Frame>
  );
}

export function GrowthLineChart({ data, loading }: { data: SeriesPoint[] | undefined; loading: boolean }) {
  return (
    <Frame loading={loading || !data}>
      <LineChart data={data ?? []} margin={{ left: 4, right: 8, top: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
        <XAxis dataKey="label" {...axis} />
        <YAxis {...axis} width={56} />
        <Tooltip contentStyle={customTooltipStyle} />
        <Line type="monotone" dataKey="value" name="Orders" stroke="var(--chart-3)" strokeWidth={2.5} dot={false} />
        <Line type="monotone" dataKey="secondary" name="New customers" stroke="var(--chart-2)" strokeWidth={2.5} dot={false} />
      </LineChart>
    </Frame>
  );
}

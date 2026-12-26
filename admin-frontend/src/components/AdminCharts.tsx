import type React from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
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
  mode = "revenue_profit",
}: {
  data: FinancialDayPoint[] | undefined;
  loading: boolean;
  mode?: "revenue_profit" | "payout_split";
}) {
  const chartData = (data ?? []).map((d) => ({
    ...d,
    shortDate: formatAxisDate(d.date),
  }));

  if (!loading && chartData.length === 0) {
    return (
      <div className="h-64 w-full rounded-2xl border border-dashed border-border bg-muted/20 flex items-center justify-center text-xs font-medium text-muted-foreground">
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
          <Bar dataKey="partnerPayout" name="Partner Payout" fill="var(--chart-3)" radius={[4, 4, 0, 0]} />
          <Bar dataKey="riderPayout" name="Captain Payout" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
          <Bar dataKey="profit" name="Net Profit" fill="var(--chart-5)" radius={[4, 4, 0, 0]} />
        </BarChart>
      ) : (
        <ComposedChart data={chartData} margin={{ left: 2, right: 8, top: 8, bottom: 0 }}>
          <defs>
            <linearGradient id="finRevFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-2)" stopOpacity={0.22} />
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
        <Line type="monotone" dataKey="value" name="Orders" stroke="var(--chart-1)" strokeWidth={2.5} dot={false} />
        <Line type="monotone" dataKey="secondary" name="New customers" stroke="var(--chart-2)" strokeWidth={2.5} dot={false} />
      </LineChart>
    </Frame>
  );
}
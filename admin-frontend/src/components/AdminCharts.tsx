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
  stroke: "#717680",
  fontSize: 12,
  fontWeight: 500,
  tickLine: false,
  axisLine: false,
};

const customTooltipStyle: React.CSSProperties = {
  borderRadius: "8px",
  border: "1px solid #e5e5e5",
  background: "#ffffff",
  color: "#171717",
  fontSize: "12px",
  fontWeight: 600,
  boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 4px 6px -4px rgba(0, 0, 0, 0.05)",
  padding: "10px 12px",
};

export const EYRIS_CHART_PALETTE = [
  "#286cf0", // Primary Blue
  "#05aed3", // Cyan / Teal
  "#00c27f", // Emerald Green
  "#8C62FF", // Violet Purple
  "#f59e0b", // Amber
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
      return dt.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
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
  if (loading) return <div className={`${heightClass} w-full rounded-lg bg-[#f5f5f5] animate-pulse`} />;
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

/* ============================================================================
   1. EYRIS DUAL LINE CHART — Revenue (#286cf0) & Orders (#8C62FF)
   ============================================================================ */
export function EyrisRevenueOrdersChart({
  data,
  loading,
}: {
  data: FinancialDayPoint[] | undefined;
  loading: boolean;
}) {
  const chartData = (data ?? []).map((d) => ({
    ...d,
    shortDate: formatAxisDate(d.date),
  }));

  if (!loading && chartData.length === 0) {
    return (
      <div className="h-[310px] w-full rounded-lg border border-dashed border-[#e5e5e5] bg-[#fafafa] flex items-center justify-center text-xs font-medium text-[#717680]">
        No realized revenue &amp; order trajectory in selected window.
      </div>
    );
  }

  return (
    <Frame loading={loading} heightClass="h-[310px]">
      <LineChart data={chartData} margin={{ left: 4, right: 8, top: 10, bottom: 0 }}>
        <CartesianGrid stroke="#e5e5e5" vertical={false} />
        <XAxis dataKey="shortDate" {...axis} />
        <YAxis
          yAxisId="left"
          {...axis}
          width={56}
          tickFormatter={formatCompactInr}
        />
        <YAxis
          yAxisId="right"
          orientation="right"
          hide
          allowDecimals={false}
        />
        <Tooltip
          contentStyle={customTooltipStyle}
          formatter={(v: number, name: string) =>
            name === "Revenue"
              ? [`₹${Number(v || 0).toLocaleString("en-IN")}`, name]
              : [Number(v || 0).toLocaleString("en-IN"), name]
          }
        />
        <Line
          yAxisId="left"
          type="linear"
          dataKey="revenue"
          name="Revenue"
          stroke="#286cf0"
          strokeWidth={2}
          dot={false}
          activeDot={{ r: 4, fill: "#286cf0" }}
        />
        <Line
          yAxisId="right"
          type="linear"
          dataKey="orders"
          name="Orders"
          stroke="#8C62FF"
          strokeWidth={2}
          dot={false}
          activeDot={{ r: 4, fill: "#8C62FF" }}
        />
      </LineChart>
    </Frame>
  );
}

/* ============================================================================
   2. EYRIS DONUT CHART — Categories / Cities (#286cf0, #05aed3, #00c27f, #8C62FF)
   ============================================================================ */
export type DistributionDatum = {
  label: string;
  value: number;
  count?: number;
};

export function EyrisCategoryDonutChart({
  data,
  loading,
}: {
  data: DistributionDatum[] | undefined;
  loading: boolean;
}) {
  const clean = (data ?? []).filter((d) => Number(d.value || 0) > 0).slice(0, 4);

  if (!loading && clean.length === 0) {
    return (
      <div className="h-[200px] w-full rounded-lg border border-dashed border-[#e5e5e5] bg-[#fafafa] flex items-center justify-center text-xs font-medium text-[#717680]">
        No category revenue breakdown yet.
      </div>
    );
  }

  return (
    <Frame loading={loading} heightClass="h-[200px]">
      <PieChart>
        <Pie
          data={clean}
          dataKey="value"
          nameKey="label"
          cx="50%"
          cy="50%"
          innerRadius={65}
          outerRadius={85}
          paddingAngle={3}
          cornerRadius={4}
          stroke="#ffffff"
          strokeWidth={2}
        >
          {clean.map((_, idx) => (
            <Cell key={idx} fill={EYRIS_CHART_PALETTE[idx % EYRIS_CHART_PALETTE.length]} />
          ))}
        </Pie>
        <Tooltip
          contentStyle={customTooltipStyle}
          formatter={(v: number, name: string) => [
            `₹${Number(v || 0).toLocaleString("en-IN")}`,
            name,
          ]}
        />
      </PieChart>
    </Frame>
  );
}

/* ============================================================================
   3. EYRIS STACKED BAR CHART — 10px Rounded Bars (#286cf0 + #05aed3)
   ============================================================================ */
export function EyrisStackedBarChart({
  data,
  loading,
}: {
  data: FinancialDayPoint[] | undefined;
  loading: boolean;
}) {
  const chartData = (data ?? []).map((d) => ({
    shortDate: formatAxisDate(d.date),
    payoutShare: Math.max(0, Math.round(Number(d.partnerPayout || 0) + Number(d.riderPayout || 0))),
    platformMargin: Math.max(0, Math.round(Number(d.profit || 0))),
  }));

  if (!loading && chartData.length === 0) {
    return (
      <div className="h-[260px] w-full rounded-lg border border-dashed border-[#e5e5e5] bg-[#fafafa] flex items-center justify-center text-xs font-medium text-[#717680]">
        No basket split trend in selected window.
      </div>
    );
  }

  return (
    <Frame loading={loading} heightClass="h-[260px]">
      <BarChart data={chartData} margin={{ left: 2, right: 6, top: 8, bottom: 0 }} barSize={10}>
        <CartesianGrid stroke="#e5e5e5" vertical={false} />
        <XAxis dataKey="shortDate" {...axis} />
        <YAxis stroke="#e5e5e5" tick={{ fill: "#717680", fontSize: 12 }} width={52} tickFormatter={formatCompactInr} />
        <Tooltip
          contentStyle={customTooltipStyle}
          cursor={{ fill: "#f5f5f5" }}
          formatter={(v: number, name: string) => [`₹${Number(v || 0).toLocaleString("en-IN")}`, name]}
        />
        <Bar dataKey="payoutShare" name="Store & Fleet Share" stackId="a" fill="#286cf0" />
        <Bar dataKey="platformMargin" name="Platform Margin" stackId="a" fill="#05aed3" radius={[4, 4, 0, 0]} />
      </BarChart>
    </Frame>
  );
}

/* ============================================================================
   4. EYRIS SEGMENTATION DUAL LINE CHART — #05aed3 + #00add147
   ============================================================================ */
export function EyrisSegmentationLineChart({
  data,
  loading,
}: {
  data: FinancialDayPoint[] | undefined;
  loading: boolean;
}) {
  const chartData = (data ?? []).map((d) => ({
    shortDate: formatAxisDate(d.date),
    realized: Math.round(Number(d.revenue || 0)),
    collected: Math.round(Number(d.received ?? d.revenue ?? 0)),
  }));

  if (!loading && chartData.length === 0) {
    return (
      <div className="h-[235px] w-full rounded-lg border border-dashed border-[#e5e5e5] bg-[#fafafa] flex items-center justify-center text-xs font-medium text-[#717680]">
        No daily collections split yet.
      </div>
    );
  }

  return (
    <div>
      <Frame loading={loading} heightClass="h-[215px]">
        <LineChart data={chartData} margin={{ left: 6, right: 8, top: 8, bottom: 0 }}>
          <CartesianGrid stroke="#e5e5e5" vertical={false} />
          <XAxis dataKey="shortDate" {...axis} />
          <Tooltip
            contentStyle={customTooltipStyle}
            formatter={(v: number, name: string) => [`₹${Number(v || 0).toLocaleString("en-IN")}`, name]}
          />
          <Line
            type="linear"
            dataKey="realized"
            name="Billed GMV"
            stroke="#05aed3"
            strokeWidth={2}
            dot={false}
          />
          <Line
            type="linear"
            dataKey="collected"
            name="Collected Inflow"
            stroke="rgba(0, 173, 209, 0.35)"
            strokeWidth={2}
            dot={false}
          />
        </LineChart>
      </Frame>
      <div className="mt-2 flex items-center justify-center gap-4 text-[13px] text-[#717680]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-[2px] w-3 bg-[#05aed3]" />
          <span>Billed GMV</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-[2px] w-3 bg-[#05aed3]/35" />
          <span>Collected Inflow</span>
        </span>
      </div>
    </div>
  );
}

/* ============================================================================
   5. EYRIS CAPSULE SPARKLINE BAR CHART — 7px #00a85b Pill Bars (Gridless)
   ============================================================================ */
export function EyrisCapsuleSparkline({
  data,
  loading,
}: {
  data: FinancialDayPoint[] | undefined;
  loading: boolean;
}) {
  const chartData = (data ?? []).map((d) => ({
    shortDate: formatAxisDate(d.date),
    orders: Math.max(0, Number(d.orders || 0)),
  }));

  if (!loading && chartData.length === 0) {
    return (
      <div className="h-[135px] w-full rounded-lg border border-dashed border-[#e5e5e5] bg-[#fafafa] flex items-center justify-center text-xs font-medium text-[#717680]">
        No daily fulfillment bars yet.
      </div>
    );
  }

  return (
    <Frame loading={loading} heightClass="h-[135px]">
      <BarChart data={chartData} margin={{ left: 4, right: 4, top: 8, bottom: 0 }} barSize={7}>
        <Tooltip
          contentStyle={customTooltipStyle}
          cursor={{ fill: "#f5f5f5" }}
          labelFormatter={(_, payload) => payload?.[0]?.payload?.shortDate || ""}
          formatter={(v: number) => [Number(v || 0).toLocaleString("en-IN"), "Orders"]}
        />
        <Bar dataKey="orders" name="Orders" fill="#00a85b" radius={[4, 4, 4, 4]} />
      </BarChart>
    </Frame>
  );
}

/* ============================================================================
   EXISTING SHARED CHART EXPORTS (Aligned to Eyris Colors for Other Modules)
   ============================================================================ */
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
      <div className="h-68 w-full rounded-lg border border-dashed border-[#e5e5e5] bg-[#fafafa] flex items-center justify-center text-xs font-medium text-[#717680]">
        No financial records in selected date window.
      </div>
    );
  }

  return (
    <Frame loading={loading} heightClass="h-68">
      {mode === "payout_split" ? (
        <BarChart data={chartData} margin={{ left: 2, right: 8, top: 8, bottom: 0 }}>
          <CartesianGrid stroke="#e5e5e5" vertical={false} />
          <XAxis dataKey="shortDate" {...axis} />
          <YAxis {...axis} width={56} tickFormatter={formatCompactInr} />
          <Tooltip
            contentStyle={customTooltipStyle}
            formatter={(v: number, name: string) => [`₹${Number(v || 0).toLocaleString("en-IN")}`, name]}
          />
          <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }} />
          <Bar dataKey="partnerPayout" name="Partner Payout" fill="#286cf0" radius={[4, 4, 0, 0]} />
          <Bar dataKey="riderPayout" name="Captain Payout" fill="#05aed3" radius={[4, 4, 0, 0]} />
          <Bar dataKey="profit" name="Net Profit" fill="#00a85b" radius={[4, 4, 0, 0]} />
        </BarChart>
      ) : mode === "collections" ? (
        <AreaChart data={chartData} margin={{ left: 2, right: 8, top: 8, bottom: 0 }}>
          <defs>
            <linearGradient id="revCollFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#286cf0" stopOpacity={0.18} />
              <stop offset="100%" stopColor="#286cf0" stopOpacity={0.01} />
            </linearGradient>
            <linearGradient id="recCollFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#05aed3" stopOpacity={0.22} />
              <stop offset="100%" stopColor="#05aed3" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#e5e5e5" vertical={false} />
          <XAxis dataKey="shortDate" {...axis} />
          <YAxis {...axis} width={56} tickFormatter={formatCompactInr} />
          <Tooltip
            contentStyle={customTooltipStyle}
            formatter={(v: number, name: string) => [`₹${Number(v || 0).toLocaleString("en-IN")}`, name]}
          />
          <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }} />
          <Area type="monotone" dataKey="revenue" name="Billed Revenue" stroke="#286cf0" strokeWidth={2} fill="url(#revCollFill)" />
          <Area type="monotone" dataKey="received" name="Cash & UPI Collected" stroke="#05aed3" strokeWidth={2} fill="url(#recCollFill)" />
        </AreaChart>
      ) : (
        <ComposedChart data={chartData} margin={{ left: 2, right: 8, top: 8, bottom: 0 }}>
          <defs>
            <linearGradient id="finRevFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#286cf0" stopOpacity={0.16} />
              <stop offset="100%" stopColor="#286cf0" stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#e5e5e5" vertical={false} />
          <XAxis dataKey="shortDate" {...axis} />
          <YAxis {...axis} width={56} tickFormatter={formatCompactInr} />
          <Tooltip
            contentStyle={customTooltipStyle}
            formatter={(v: number, name: string) => [`₹${Number(v || 0).toLocaleString("en-IN")}`, name]}
          />
          <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }} />
          <Area type="monotone" dataKey="revenue" name="Realized Revenue" stroke="#286cf0" strokeWidth={2} fill="url(#finRevFill)" />
          <Line type="monotone" dataKey="profit" name="Net Profit" stroke="#8C62FF" strokeWidth={2} dot={{ r: 3 }} />
        </ComposedChart>
      )}
    </Frame>
  );
}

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
      <div className={`${heightClass} w-full rounded-lg border border-dashed border-[#e5e5e5] bg-[#fafafa] flex items-center justify-center text-xs font-medium text-[#717680]`}>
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
              cornerRadius={4}
              stroke="#ffffff"
              strokeWidth={2}
            >
              {clean.map((_, idx) => (
                <Cell key={idx} fill={EYRIS_CHART_PALETTE[idx % EYRIS_CHART_PALETTE.length]} />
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
            <Legend wrapperStyle={{ fontSize: "12px" }} />
          </PieChart>
        </Frame>
        {!loading && (
          <div className="pointer-events-none absolute inset-x-0 top-[41%] -translate-y-1/2 flex flex-col items-center justify-center text-center">
            <span className="text-[10px] font-medium uppercase tracking-wider text-[#717680]">
              {centerLabel}
            </span>
            <span className="text-sm font-semibold text-[#171717] tabular-nums">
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
        <CartesianGrid stroke="#e5e5e5" horizontal={false} />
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
        <Bar dataKey="value" radius={[0, 4, 4, 0]}>
          {clean.map((_, idx) => (
            <Cell key={idx} fill={EYRIS_CHART_PALETTE[idx % EYRIS_CHART_PALETTE.length]} />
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
            <stop offset="0%" stopColor="#286cf0" stopOpacity={0.18} />
            <stop offset="100%" stopColor="#286cf0" stopOpacity={0.01} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="#e5e5e5" vertical={false} />
        <XAxis dataKey="shortLabel" {...axis} />
        <YAxis {...axis} width={56} tickFormatter={formatCompactInr} />
        <Tooltip
          contentStyle={customTooltipStyle}
          formatter={(v: number) => `₹${Number(v || 0).toLocaleString("en-IN")}`}
        />
        <Area type="monotone" dataKey="value" stroke="#286cf0" strokeWidth={2} fill="url(#revFill)" name="Revenue" />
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
      <div className="h-52 w-full rounded-lg border border-dashed border-[#e5e5e5] bg-[#fafafa] flex items-center justify-center text-xs font-medium text-[#717680]">
        No order volume data for selected period.
      </div>
    );
  }

  return (
    <Frame loading={loading || !data} heightClass="h-52">
      <BarChart data={chartData} margin={{ left: 0, right: 8, top: 8 }}>
        <CartesianGrid stroke="#e5e5e5" vertical={false} />
        <XAxis dataKey="shortLabel" {...axis} />
        <YAxis {...axis} width={36} allowDecimals={false} />
        <Tooltip contentStyle={customTooltipStyle} cursor={{ fill: "#f5f5f5" }} />
        <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "6px" }} />
        <Bar dataKey="value" name="Orders" fill="#286cf0" radius={[4, 4, 0, 0]} />
        <Bar dataKey="secondary" name="Cancelled" fill="#eb4137" radius={[4, 4, 0, 0]} />
      </BarChart>
    </Frame>
  );
}

export function GrowthLineChart({ data, loading }: { data: SeriesPoint[] | undefined; loading: boolean }) {
  return (
    <Frame loading={loading || !data}>
      <LineChart data={data ?? []} margin={{ left: 4, right: 8, top: 8 }}>
        <CartesianGrid stroke="#e5e5e5" vertical={false} />
        <XAxis dataKey="label" {...axis} />
        <YAxis {...axis} width={56} />
        <Tooltip contentStyle={customTooltipStyle} />
        <Line type="linear" dataKey="value" name="Orders" stroke="#286cf0" strokeWidth={2} dot={false} />
        <Line type="linear" dataKey="secondary" name="New customers" stroke="#8C62FF" strokeWidth={2} dot={false} />
      </LineChart>
    </Frame>
  );
}

export type LeadTrendPoint = {
  date: string;
  total: number;
  pending?: number;
  inProgress?: number;
  success?: number;
};

export function EyrisLeadsDailyChart({
  data,
  loading,
}: {
  data: LeadTrendPoint[] | undefined;
  loading: boolean;
}) {
  const chartData = (data ?? []).map((d) => ({
    ...d,
    shortDate: formatAxisDate(d.date),
  }));

  if (!loading && chartData.length === 0) {
    return (
      <div className="h-72 w-full rounded-lg border border-dashed border-[#e5e5e5] bg-[#fafafa] flex items-center justify-center text-xs font-medium text-[#717680]">
        No inbound leads trend in selected period.
      </div>
    );
  }

  return (
    <Frame loading={loading} heightClass="h-72">
      <BarChart data={chartData} margin={{ left: 0, right: 8, top: 10, bottom: 0 }} barSize={16}>
        <CartesianGrid stroke="#e5e5e5" vertical={false} />
        <XAxis dataKey="shortDate" {...axis} />
        <YAxis {...axis} width={34} allowDecimals={false} />
        <Tooltip contentStyle={customTooltipStyle} cursor={{ fill: "#f5f5f5" }} />
        <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "6px" }} />
        <Bar dataKey="total" name="Total Leads" fill="#286cf0" radius={[4, 4, 0, 0]} />
        <Bar dataKey="pending" name="Pending" fill="#f59e0b" radius={[4, 4, 0, 0]} />
        <Bar dataKey="success" name="Success" fill="#00a85b" radius={[4, 4, 0, 0]} />
      </BarChart>
    </Frame>
  );
}

export type SupportDailyPoint = {
  date: string;
  incoming: number;
  solved: number;
};

export function EyrisSupportDailyChart({
  data,
  loading,
}: {
  data: SupportDailyPoint[] | undefined;
  loading: boolean;
}) {
  const chartData = (data ?? []).map((d) => ({
    ...d,
    shortDate: formatAxisDate(d.date),
  }));

  if (!loading && chartData.length === 0) {
    return (
      <div className="h-60 w-full rounded-lg border border-dashed border-[#e5e5e5] bg-[#fafafa] flex items-center justify-center text-xs font-medium text-[#717680]">
        No daily support volume in selected period.
      </div>
    );
  }

  return (
    <Frame loading={loading} heightClass="h-60">
      <BarChart data={chartData} margin={{ left: 0, right: 8, top: 8, bottom: 0 }} barSize={14}>
        <CartesianGrid stroke="#e5e5e5" vertical={false} />
        <XAxis dataKey="shortDate" {...axis} />
        <YAxis {...axis} width={34} allowDecimals={false} />
        <Tooltip contentStyle={customTooltipStyle} cursor={{ fill: "#f5f5f5" }} />
        <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "6px" }} />
        <Bar dataKey="incoming" name="Incoming Queries" fill="#286cf0" radius={[4, 4, 0, 0]} />
        <Bar dataKey="solved" name="Solved Queries" fill="#00c27f" radius={[4, 4, 0, 0]} />
      </BarChart>
    </Frame>
  );
}

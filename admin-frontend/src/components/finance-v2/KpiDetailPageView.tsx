import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import {
  ArrowLeft,
  Calendar,
  Download,
  ExternalLink,
  Layers,
  MapPin,
  RefreshCw,
  Search,
} from "lucide-react";
import {
  fetchFinanceV2KpiDetail,
  fetchFinanceV2Overview,
  type FinanceKpiKey,
  type FinanceV2Filters,
} from "@/api/finance-v2";
import {
  DEFAULT_FINANCE_FILTERS,
  FinanceGlobalFilterBar,
} from "./FinanceGlobalFilterBar";
import { KPI_LIST, formatInr } from "./kpiMeta";

const VALID_KPI_KEYS = new Set<string>(KPI_LIST.map((k) => k.key));

const MONEY_COLUMNS = new Set([
  "amount",
  "gross",
  "deductions",
  "settled",
  "pending",
  "gst",
  "statutory",
  "commission",
  "inflow",
  "cost",
  "orderValue",
]);

export function KpiDetailPageView({
  kpiKey,
  initialFilters,
}: {
  kpiKey: string;
  initialFilters?: Partial<FinanceV2Filters>;
}) {
  const navigate = useNavigate();
  const safeKey: FinanceKpiKey = VALID_KPI_KEYS.has(kpiKey)
    ? (kpiKey as FinanceKpiKey)
    : "revenue";

  const [filters, setFilters] = useState<FinanceV2Filters>({
    ...DEFAULT_FINANCE_FILTERS,
    ...initialFilters,
    timeframe: initialFilters?.timeframe || "all",
    city: initialFilters?.city || "all",
    partnerTrack: initialFilters?.partnerTrack || "all",
    paymentMode: initialFilters?.paymentMode || "all",
    dateFrom: initialFilters?.dateFrom || "",
    dateTo: initialFilters?.dateTo || "",
  });

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 220);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setSearch("");
    setDebouncedSearch("");
  }, [safeKey]);

  const detailQuery = useQuery({
    queryKey: ["finance-v2", "kpi-detail", safeKey, filters, debouncedSearch],
    queryFn: () => fetchFinanceV2KpiDetail(safeKey, filters, debouncedSearch, 400),
    placeholderData: keepPreviousData,
  });

  // Cached city list from overview for filter dropdown
  const overviewMetaQuery = useQuery({
    queryKey: ["finance-v2", "overview", filters],
    queryFn: () => fetchFinanceV2Overview(filters),
    placeholderData: keepPreviousData,
  });

  const data = detailQuery.data;
  const availableCities = overviewMetaQuery.data?.availableCities || [];
  const activeMeta = KPI_LIST.find((item) => item.key === safeKey) || KPI_LIST[0]!;
  const ActiveIcon = activeMeta.icon;

  const updateFiltersAndUrl = (next: FinanceV2Filters) => {
    setFilters(next);
    void navigate({
      to: "/finance-engine/$kpiKey",
      params: { kpiKey: safeKey },
      search: {
        timeframe: next.timeframe,
        dateFrom: next.dateFrom || undefined,
        dateTo: next.dateTo || undefined,
        city: next.city !== "all" ? next.city : undefined,
        partnerTrack: next.partnerTrack !== "all" ? next.partnerTrack : undefined,
        paymentMode: next.paymentMode !== "all" ? next.paymentMode : undefined,
      } as any,
      replace: true,
    });
  };

  const switchKpi = (targetKey: FinanceKpiKey) => {
    void navigate({
      to: "/finance-engine/$kpiKey",
      params: { kpiKey: targetKey },
      search: {
        timeframe: filters.timeframe,
        dateFrom: filters.dateFrom || undefined,
        dateTo: filters.dateTo || undefined,
        city: filters.city !== "all" ? filters.city : undefined,
        partnerTrack: filters.partnerTrack !== "all" ? filters.partnerTrack : undefined,
        paymentMode: filters.paymentMode !== "all" ? filters.paymentMode : undefined,
      } as any,
    });
  };

  const handleExportCsv = () => {
    if (!data || data.rows.length === 0) return;
    const headers = data.columns.map((c) => c.label);
    const lines = [headers.join(",")];
    for (const r of data.rows) {
      lines.push(
        data.columns
          .map((c) => `"${String(r[c.key] ?? "").replace(/"/g, '""')}"`)
          .join(",")
      );
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `QuickPress_${safeKey}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const groupTotalAbs = useMemo(() => {
    if (!data?.summaryGroups?.length) return 1;
    const maxVal = Math.max(...data.summaryGroups.map((g) => Math.abs(Number(g.total || 0))));
    return maxVal > 0 ? maxVal : 1;
  }, [data?.summaryGroups]);

  const cityTotalAbs = useMemo(() => {
    if (!data?.cityBreakdown?.length) return 1;
    const maxVal = Math.max(...data.cityBreakdown.map((c) => Math.abs(Number(c.amount || 0))));
    return maxVal > 0 ? maxVal : 1;
  }, [data?.cityBreakdown]);

  return (
    <div className="space-y-5">
      {/* Top Breadcrumb + Page Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground">
            <button
              type="button"
              onClick={() =>
                void navigate({ to: "/finance-engine", search: { tab: "overview" } as any })
              }
              className="hover:text-foreground cursor-pointer"
            >
              Finance Engine
            </button>
            <span>/</span>
            <button
              type="button"
              onClick={() =>
                void navigate({ to: "/finance-engine", search: { tab: "overview" } as any })
              }
              className="hover:text-foreground cursor-pointer"
            >
              One-View Business Position
            </button>
            <span>/</span>
            <span className="text-foreground">{data?.title || activeMeta.label}</span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() =>
                void navigate({ to: "/finance-engine", search: { tab: "overview" } as any })
              }
              className="inline-flex items-center gap-1.5 h-8 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
            >
              <ArrowLeft className="size-3.5" />
              <span>Back to One-View</span>
            </button>
            <h1 className="text-xl font-black tracking-tight text-foreground flex items-center gap-2">
              <span className="flex size-8 items-center justify-center rounded-xl bg-accent border border-primary/25 text-accent-foreground">
                <ActiveIcon className="size-4" />
              </span>
              <span>{data?.title || activeMeta.label} — Full Breakdown</span>
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void detailQuery.refetch()}
            className="inline-flex items-center gap-1.5 h-9 rounded-xl border border-border bg-card px-3.5 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
          >
            <RefreshCw className={`size-3.5 ${detailQuery.isFetching ? "animate-spin text-primary" : ""}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!data || data.rows.length === 0}
            className="inline-flex items-center gap-1.5 h-9 rounded-xl border border-border bg-card px-3.5 text-xs font-bold text-foreground hover:bg-accent disabled:opacity-40 cursor-pointer"
          >
            <Download className="size-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Quick 13-KPI Switcher Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {KPI_LIST.map((item) => {
          const Icon = item.icon;
          const active = item.key === safeKey;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => switchKpi(item.key)}
              className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                active
                  ? "bg-primary text-primary-foreground shadow-2xs"
                  : "bg-card border border-border text-foreground hover:bg-accent hover:text-accent-foreground"
              }`}
            >
              <Icon className="size-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Global Scope Filters */}
      <FinanceGlobalFilterBar
        filters={filters}
        onChange={updateFiltersAndUrl}
        availableCities={availableCities}
      />

      {/* Hero Headline & Formula Banner */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-2xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              {kpiKey === "partner_payout" || kpiKey === "rider_payout"
                ? "Pending Settlement"
                : "Reconciled KPI Total"}
            </p>
            <p className="mt-1 text-3xl sm:text-4xl font-black tracking-tight tabular-nums text-foreground">
              {detailQuery.isLoading && !data
                ? "—"
                : data?.isCountHeadline
                ? Number(data.headlineValue || 0).toLocaleString("en-IN")
                : formatInr(data?.headlineValue ?? 0)}
            </p>
            <p className="mt-1 text-xs font-semibold text-muted-foreground">
              {data?.subtext || "Loading live records..."}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-background px-4 py-3 max-w-xl">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Calculation &amp; Reconciliation Rule
            </p>
            <p className="mt-1 text-xs font-bold text-foreground">
              {data?.formulaText || "Loading formula..."}
            </p>
          </div>
        </div>

        {/* Section 1: Formula Components Grid */}
        {data && data.components.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 pt-3 border-t border-border/70">
            {data.components.map((comp) => (
              <div
                key={comp.label}
                className="rounded-xl border border-border bg-background p-3.5"
              >
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground truncate">
                  {comp.label}
                </p>
                <p
                  className={`mt-1 text-lg font-black tabular-nums ${
                    comp.tone === "positive"
                      ? "text-primary"
                      : comp.tone === "negative"
                      ? "text-destructive"
                      : "text-foreground"
                  }`}
                >
                  {comp.isCount
                    ? Number(comp.amount || 0).toLocaleString("en-IN")
                    : formatInr(comp.amount)}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Section 2: Layout-Wise Structured Analytics Grid (Category/Entity + City-Wise + Day-Wise) */}
      {data && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Left Panel (6 cols): Grouped Category / Entity Breakdown */}
          <div className="xl:col-span-6 rounded-2xl border border-border bg-background overflow-hidden flex flex-col shadow-2xs">
            <div className="flex items-center justify-between border-b border-border bg-card px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Layers className="size-4 text-primary" />
                <div>
                  <h2 className="text-sm font-black text-foreground">
                    Category / Entity Breakdown
                  </h2>
                  <p className="text-[11px] text-muted-foreground">
                    Store, Captain, Rail, Tax Head, or Plan-wise contribution
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-bold text-muted-foreground">
                {data.summaryGroups?.length || 0} groups
              </span>
            </div>

            {!data.summaryGroups || data.summaryGroups.length === 0 ? (
              <div className="p-8 text-center text-xs font-semibold text-muted-foreground">
                No grouped summary records for the selected filters.
              </div>
            ) : (() => {
              const firstGroup = data.summaryGroups[0]!;
              return (
                <div className="overflow-x-auto max-h-96 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-card text-muted-foreground font-bold border-b border-border sticky top-0">
                      <tr>
                        <th className="py-2.5 px-4">Group / Entity</th>
                        <th className="py-2.5 px-3 text-right">Count</th>
                        {"settled" in firstGroup && (
                          <>
                            <th className="py-2.5 px-3 text-right">Settled</th>
                            <th className="py-2.5 px-3 text-right">Pending</th>
                          </>
                        )}
                        {"gmv" in firstGroup && (
                          <th className="py-2.5 px-3 text-right">Volume</th>
                        )}
                        <th className="py-2.5 px-4 text-right">Total Impact</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {data.summaryGroups.map((g, idx) => {
                        const pct = Math.min(100, Math.round((Math.abs(Number(g.total || 0)) / groupTotalAbs) * 100));
                        return (
                          <tr key={idx} className="hover:bg-card">
                            <td className="py-2.5 px-4">
                              <div className="font-bold text-foreground">
                                {g.name}
                                {g.city ? (
                                  <span className="ml-1.5 text-[10px] font-medium text-muted-foreground">
                                    ({g.city})
                                  </span>
                                ) : null}
                              </div>
                              <div className="mt-1.5 h-1.5 w-32 rounded-full bg-muted overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    Number(g.total || 0) < 0 ? "bg-destructive" : "bg-primary"
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-muted-foreground">
                              {g.orders}
                            </td>
                            {g.settled !== undefined && (
                              <>
                                <td className="py-2.5 px-3 text-right tabular-nums text-primary font-semibold">
                                  {formatInr(g.settled)}
                                </td>
                                <td className="py-2.5 px-3 text-right tabular-nums text-amber-700 font-semibold">
                                  {formatInr(g.pending ?? 0)}
                                </td>
                              </>
                            )}
                            {g.gmv !== undefined && (
                              <td className="py-2.5 px-3 text-right tabular-nums text-muted-foreground">
                                {formatInr(g.gmv)}
                              </td>
                            )}
                            <td
                              className={`py-2.5 px-4 text-right tabular-nums font-black ${
                                Number(g.total || 0) < 0 ? "text-destructive" : "text-foreground"
                              }`}
                            >
                              {formatInr(g.total)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })()}
          </div>

          {/* Right Panel (6 cols): City-Wise & Day-Wise Breakdown for This KPI */}
          <div className="xl:col-span-6 space-y-5">
            {/* City-Wise Breakdown */}
            <div className="rounded-2xl border border-border bg-background overflow-hidden shadow-2xs">
              <div className="flex items-center justify-between border-b border-border bg-card px-5 py-3">
                <div className="flex items-center gap-2">
                  <MapPin className="size-4 text-primary" />
                  <div>
                    <h2 className="text-sm font-black text-foreground">
                      City-Wise Breakdown
                    </h2>
                    <p className="text-[11px] text-muted-foreground">
                      Click any city row to scope this page
                    </p>
                  </div>
                </div>
                <span className="text-[11px] font-bold text-muted-foreground">
                  {data.cityBreakdown?.length || 0} cities
                </span>
              </div>

              {!data.cityBreakdown || data.cityBreakdown.length === 0 ? (
                <div className="p-6 text-center text-xs font-semibold text-muted-foreground">
                  No city-level activity for selected filters.
                </div>
              ) : (
                <div className="divide-y divide-border/60 max-h-48 overflow-y-auto">
                  {data.cityBreakdown.map((c) => {
                    const pct = Math.min(100, Math.round((Math.abs(Number(c.amount || 0)) / cityTotalAbs) * 100));
                    const isSelectedCity = filters.city === c.city;
                    return (
                      <button
                        key={c.city}
                        type="button"
                        onClick={() =>
                          updateFiltersAndUrl({
                            ...filters,
                            city: isSelectedCity ? "all" : c.city,
                          })
                        }
                        className={`w-full text-left px-5 py-3 flex items-center justify-between gap-4 hover:bg-card cursor-pointer ${
                          isSelectedCity ? "bg-accent/60" : ""
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-black text-foreground">
                              {c.city}
                            </span>
                            <span className="text-[11px] text-muted-foreground">
                              {c.count} records
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full max-w-xs rounded-full bg-muted overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                Number(c.amount || 0) < 0 ? "bg-destructive" : "bg-primary"
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                        <span
                          className={`text-xs font-black tabular-nums shrink-0 ${
                            Number(c.amount || 0) < 0 ? "text-destructive" : "text-foreground"
                          }`}
                        >
                          {formatInr(c.amount)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Day-Wise Breakdown */}
            <div className="rounded-2xl border border-border bg-background overflow-hidden shadow-2xs">
              <div className="flex items-center justify-between border-b border-border bg-card px-5 py-3">
                <div className="flex items-center gap-2">
                  <Calendar className="size-4 text-primary" />
                  <div>
                    <h2 className="text-sm font-black text-foreground">
                      Day-Wise Breakdown
                    </h2>
                    <p className="text-[11px] text-muted-foreground">
                      Click any date row to lock exact day filter
                    </p>
                  </div>
                </div>
                <span className="text-[11px] font-bold text-muted-foreground">
                  {data.dayBreakdown?.length || 0} days
                </span>
              </div>

              {!data.dayBreakdown || data.dayBreakdown.length === 0 ? (
                <div className="p-6 text-center text-xs font-semibold text-muted-foreground">
                  No date-level records for selected filters.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-56 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-card text-muted-foreground font-bold border-b border-border sticky top-0">
                      <tr>
                        <th className="py-2 px-4">Date (IST)</th>
                        <th className="py-2 px-3 text-right">Records</th>
                        <th className="py-2 px-4 text-right">Total Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {data.dayBreakdown.map((d) => {
                        const isIsoDate = /^\d{4}-\d{2}-\d{2}$/.test(d.date);
                        return (
                          <tr
                            key={d.date}
                            onClick={() => {
                              if (!isIsoDate) return;
                              updateFiltersAndUrl({
                                ...filters,
                                dateFrom: d.date,
                                dateTo: d.date,
                              });
                            }}
                            className={`hover:bg-card ${isIsoDate ? "cursor-pointer" : ""}`}
                          >
                            <td className="py-2 px-4 font-mono font-bold text-foreground">
                              {d.date}
                            </td>
                            <td className="py-2 px-3 text-right tabular-nums text-muted-foreground">
                              {d.count}
                            </td>
                            <td
                              className={`py-2 px-4 text-right tabular-nums font-black ${
                                Number(d.amount || 0) < 0 ? "text-destructive" : "text-foreground"
                              }`}
                            >
                              {formatInr(d.amount)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Section 3: Complete End-to-End Transaction Audit Trail */}
      <div className="rounded-2xl border border-border bg-background overflow-hidden shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-5 py-3.5">
          <div>
            <h2 className="text-sm font-black text-foreground">
              {kpiKey === "partner_payout"
                ? "Partner Weekly Settlement Summary"
                : kpiKey === "rider_payout"
                ? "Captain Weekly Payout Summary"
                : "Complete End-to-End Transaction Trail"}
            </h2>
            <p className="text-[11px] text-muted-foreground">
              Showing {data?.rows.length ?? 0} of {data?.totalRows ?? 0} verified records
            </p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search order, customer, store, UTR..."
              className="h-9 w-full rounded-xl border border-border bg-background pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
            />
          </div>
        </div>

        {detailQuery.isLoading && !data ? (
          <div className="p-10 text-center text-xs font-semibold text-muted-foreground">
            Loading transaction records...
          </div>
        ) : !data || data.rows.length === 0 ? (
          <div className="p-10 text-center text-xs font-semibold text-muted-foreground">
            No matching transactions found for the current filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-card text-muted-foreground font-bold border-b border-border">
                <tr>
                  {data.columns.map((col) => (
                    <th
                      key={col.key}
                      className={`py-2.5 px-4 whitespace-nowrap ${
                        MONEY_COLUMNS.has(col.key) ? "text-right" : ""
                      }`}
                    >
                      {col.label}
                    </th>
                  ))}
                  <th className="py-2.5 px-4 text-right">
                    {kpiKey === "partner_payout" || kpiKey === "rider_payout" ? "Action" : "Order 360°"}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {data.rows.map((row, idx) => (
                  <tr key={row.id || idx} className="hover:bg-card">
                    {data.columns.map((col) => {
                      const val = row[col.key];
                      const isMoneyCol = MONEY_COLUMNS.has(col.key);
                      return (
                        <td
                          key={col.key}
                          className={`py-2.5 px-4 whitespace-nowrap ${
                            isMoneyCol
                              ? `text-right tabular-nums font-bold ${
                                  Number(val || 0) < 0 ? "text-destructive" : "text-foreground"
                                }`
                              : "text-foreground/85"
                          } ${col.key === "ref" ? "font-mono font-bold text-foreground" : ""}`}
                        >
                          {isMoneyCol
                            ? formatInr(Number(val || 0))
                            : String(val ?? "—")}
                        </td>
                      );
                    })}
                    <td className="py-2.5 px-4 text-right">
                      {row.orderId || row.orderCode ? (
                        <button
                          type="button"
                          onClick={() => {
                            const code = String(row.orderCode || row.orderId);
                            void navigate({
                              to: `/orders?inspect=${encodeURIComponent(code)}` as any,
                            });
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-bold text-primary hover:bg-accent cursor-pointer"
                        >
                          <span>Inspect</span>
                          <ExternalLink className="size-3" />
                        </button>
                      ) : row.partnerId || row.riderId ? (
                        <button
                          type="button"
                          onClick={() =>
                            void navigate({
                              to: "/finance-engine" as any,
                              search: { tab: "settlements" } as any,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-bold text-primary hover:bg-accent cursor-pointer"
                        >
                          <span>Settle in Finance</span>
                          <ExternalLink className="size-3" />
                        </button>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}


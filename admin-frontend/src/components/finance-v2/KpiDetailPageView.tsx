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
  Navigation,
  RefreshCw,
  Search,
} from "lucide-react";
import {
  fetchFinanceV2KpiDetail,
  fetchFinanceV2Overview,
  type FinanceAreaRow,
  type FinanceKpiKey,
  type FinanceV2Filters,
} from "@/api/finance-v2";
import { PanelCard } from "@/components/layout/PagePrimitives";
import { DEFAULT_FINANCE_FILTERS, FinanceGlobalFilterBar } from "./FinanceGlobalFilterBar";
import { downloadFinanceCsv, formatExactInr, formatInr, KPI_LIST } from "./kpiMeta";

const VALID_KPI_KEYS = new Set<string>(KPI_LIST.map((k) => k.key));

const MONEY_COLUMNS = new Set([
  "amount",
  "gross",
  "deductions",
  "settled",
  "pending",
  "gst",
  "quickpressGst",
  "partnerGst",
  "taxLiability",
  "itc",
  "statutory",
  "commission",
  "inflow",
  "cost",
  "orderValue",
  "netMargin",
  "gateway",
  "subsidy",
  "discount",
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
    area: initialFilters?.area || "all",
    pincode: initialFilters?.pincode || "all",
    partnerTrack: initialFilters?.partnerTrack || "all",
    paymentMode: initialFilters?.paymentMode || "all",
    partnerId: initialFilters?.partnerId || "all",
    riderId: initialFilters?.riderId || "all",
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

  const overviewMetaQuery = useQuery({
    queryKey: ["finance-v2", "overview", filters],
    queryFn: () => fetchFinanceV2Overview(filters),
    placeholderData: keepPreviousData,
  });

  const data = detailQuery.data as
    | (Awaited<ReturnType<typeof fetchFinanceV2KpiDetail>> & { areaBreakdown?: FinanceAreaRow[] })
    | undefined;
  const meta = overviewMetaQuery.data;
  const activeMeta = KPI_LIST.find((item) => item.key === safeKey) || KPI_LIST[0]!;
  const ActiveIcon = activeMeta.icon;

  const buildSearchParams = (f: FinanceV2Filters) =>
    ({
      timeframe: f.timeframe,
      ...(f.dateFrom ? { dateFrom: f.dateFrom } : {}),
      ...(f.dateTo ? { dateTo: f.dateTo } : {}),
      ...(f.city !== "all" ? { city: f.city } : {}),
      ...(f.area && f.area !== "all" ? { area: f.area } : {}),
      ...(f.pincode && f.pincode !== "all" ? { pincode: f.pincode } : {}),
      ...(f.partnerTrack !== "all" ? { partnerTrack: f.partnerTrack } : {}),
      ...(f.paymentMode !== "all" ? { paymentMode: f.paymentMode } : {}),
      ...(f.partnerId && f.partnerId !== "all" ? { partnerId: f.partnerId } : {}),
      ...(f.riderId && f.riderId !== "all" ? { riderId: f.riderId } : {}),
    }) as any;

  const updateFiltersAndUrl = (next: FinanceV2Filters) => {
    setFilters(next);
    void navigate({
      to: "/finance-engine/$kpiKey",
      params: { kpiKey: safeKey },
      search: buildSearchParams(next),
      replace: true,
    });
  };

  const switchKpi = (targetKey: FinanceKpiKey) => {
    if (targetKey === "today_payouts") {
      void navigate({
        to: "/finance-engine/today-payouts" as any,
        search: buildSearchParams(filters),
      });
      return;
    }
    void navigate({
      to: "/finance-engine/$kpiKey",
      params: { kpiKey: targetKey },
      search: buildSearchParams(filters),
    });
  };

  const handleExportCsv = () => {
    if (!data || data.rows.length === 0) return;
    downloadFinanceCsv(
      `QuickPress_${safeKey}_${new Date().toISOString().slice(0, 10)}.csv`,
      data.columns.map((c) => c.label),
      data.rows.map((r) => data.columns.map((c) => r[c.key] ?? ""))
    );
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

  const areaRows = data?.areaBreakdown || meta?.areaWise || [];

  return (
    <div className="space-y-4">
      {/* Top Breadcrumb + Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#717680]">
            <button
              type="button"
              onClick={() =>
                void navigate({ to: "/finance-engine", search: { tab: "overview" } as any })
              }
              className="hover:text-[#171717] cursor-pointer"
            >
              Finance Engine
            </button>
            <span>/</span>
            <button
              type="button"
              onClick={() =>
                void navigate({ to: "/finance-engine", search: { tab: "overview" } as any })
              }
              className="hover:text-[#171717] cursor-pointer"
            >
              One-View Position
            </button>
            <span>/</span>
            <span className="text-[#171717] font-semibold">{data?.title || activeMeta.label}</span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() =>
                void navigate({ to: "/finance-engine", search: { tab: "overview" } as any })
              }
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <ArrowLeft className="size-3.5" />
              <span>Back</span>
            </button>
            <h1 className="text-[20px] font-semibold tracking-tight text-[#171717] flex items-center gap-2">
              <span className="flex size-8 items-center justify-center rounded-lg border border-[#d5d7da] bg-white text-[#286cf0]">
                <ActiveIcon className="size-4" />
              </span>
              <span>{data?.title || activeMeta.label}</span>
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void detailQuery.refetch()}
            className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
          >
            <RefreshCw
              className={`size-3.5 ${detailQuery.isFetching ? "animate-spin text-[#286cf0]" : ""}`}
            />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!data || data.rows.length === 0}
            className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-40 cursor-pointer"
          >
            <Download className="size-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Quick 13-KPI Switcher Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {KPI_LIST.map((item) => {
          const Icon = item.icon;
          const active = item.key === safeKey;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => switchKpi(item.key)}
              className={`shrink-0 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? "bg-[#286cf0] text-white"
                  : "bg-white border border-[#e5e5e5] text-[#171717] hover:border-[#d5d7da]"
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
        availableCities={meta?.availableCities || []}
        availableAreas={meta?.availableAreas || []}
        availablePincodes={meta?.availablePincodes || []}
        availablePartners={meta?.availablePartners || []}
        availableRiders={meta?.availableRiders || []}
      />

      {/* Hero Headline & Formula Card */}
      <div className="rounded-lg border border-[#e5e5e5] bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#717680]">
              {safeKey === "partner_payout" || safeKey === "rider_payout"
                ? "Pending Settlement"
                : "Reconciled KPI Total"}
            </p>
            <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums text-[#171717]">
              {detailQuery.isLoading && !data
                ? "—"
                : data?.isCountHeadline
                ? Number(data.headlineValue || 0).toLocaleString("en-IN")
                : formatExactInr(data?.headlineValue ?? 0)}
            </p>
            <p className="mt-1 text-xs font-medium text-[#717680]">
              {data?.subtext || "Loading live records..."}
            </p>
          </div>

          <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] px-4 py-3 max-w-xl">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#286cf0]">
              Calculation Formula
            </p>
            <p className="mt-1 text-xs font-medium text-[#171717]">
              {data?.formulaText || "Loading formula..."}
            </p>
          </div>
        </div>

        {/* Formula Components */}
        {data && data.components.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 pt-3 border-t border-[#e5e5e5]">
            {data.components.map((comp) => (
              <div
                key={comp.label}
                className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3"
              >
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#717680] truncate">
                  {comp.label}
                </p>
                <p
                  className={`mt-1 text-base font-semibold tabular-nums ${
                    comp.tone === "positive"
                      ? "text-[#05ac5f]"
                      : comp.tone === "negative"
                      ? "text-[#eb4137]"
                      : "text-[#171717]"
                  }`}
                >
                  {comp.isCount
                    ? Number(comp.amount || 0).toLocaleString("en-IN")
                    : formatExactInr(comp.amount)}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Analytics Grid */}
      {data && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {/* Left Panel: Category / Entity Breakdown */}
          <div className="xl:col-span-6">
            <PanelCard
              title="Category / Entity Breakdown"
              icon={<Layers className="size-4" />}
              actions={
                <span className="text-xs font-medium text-[#717680]">
                  {data.summaryGroups?.length || 0} groups
                </span>
              }
            >
              {!data.summaryGroups || data.summaryGroups.length === 0 ? (
                <div className="p-6 text-center text-xs font-medium text-[#717680]">
                  No grouped summary records for selected filters.
                </div>
              ) : (() => {
                const firstGroup = data.summaryGroups[0]!;
                return (
                  <div className="overflow-x-auto max-h-96 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#fafafa] text-[#717680] font-semibold border-b border-[#e5e5e5] sticky top-0">
                        <tr>
                          <th className="py-2 px-3">Group / Entity</th>
                          <th className="py-2 px-3 text-right">Count</th>
                          {"settled" in firstGroup && (
                            <>
                              <th className="py-2 px-3 text-right">Settled</th>
                              <th className="py-2 px-3 text-right">Pending</th>
                            </>
                          )}
                          {"gmv" in firstGroup && (
                            <th className="py-2 px-3 text-right">Volume</th>
                          )}
                          <th className="py-2 px-3 text-right">Impact</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#e5e5e5]/70">
                        {data.summaryGroups.map((g, idx) => {
                          const pct = Math.min(
                            100,
                            Math.round((Math.abs(Number(g.total || 0)) / groupTotalAbs) * 100)
                          );
                          return (
                            <tr key={idx} className="hover:bg-[#fafafa]">
                              <td className="py-2.5 px-3">
                                <div className="font-semibold text-[#171717]">
                                  {g.name}
                                  {g.city ? (
                                    <span className="ml-1.5 text-[11px] font-normal text-[#717680]">
                                      ({g.city})
                                    </span>
                                  ) : null}
                                </div>
                                <div className="mt-1 h-1.5 w-28 rounded-full bg-[#f5f5f5] overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${
                                      Number(g.total || 0) < 0 ? "bg-[#eb4137]" : "bg-[#286cf0]"
                                    }`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                                {g.orders}
                              </td>
                              {g.settled !== undefined && (
                                <>
                                  <td className="py-2.5 px-3 text-right tabular-nums text-[#05ac5f] font-semibold">
                                    {formatExactInr(g.settled)}
                                  </td>
                                  <td className="py-2.5 px-3 text-right tabular-nums text-amber-700 font-semibold">
                                    {formatExactInr(g.pending ?? 0)}
                                  </td>
                                </>
                              )}
                              {g.gmv !== undefined && (
                                <td className="py-2.5 px-3 text-right tabular-nums text-[#717680]">
                                  {formatExactInr(g.gmv)}
                                </td>
                              )}
                              <td
                                className={`py-2.5 px-3 text-right tabular-nums font-semibold ${
                                  Number(g.total || 0) < 0 ? "text-[#eb4137]" : "text-[#171717]"
                                }`}
                              >
                                {formatExactInr(g.total)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                );
              })()}
            </PanelCard>
          </div>

          {/* Right Panel: City-Wise, Area/PIN-Wise & Day-Wise */}
          <div className="xl:col-span-6 space-y-4">
            <PanelCard
              title="City-Wise Breakdown"
              icon={<MapPin className="size-4" />}
              actions={
                <span className="text-xs font-medium text-[#717680]">
                  {data.cityBreakdown?.length || 0} cities
                </span>
              }
            >
              {!data.cityBreakdown || data.cityBreakdown.length === 0 ? (
                <div className="p-4 text-center text-xs font-medium text-[#717680]">
                  No city-level activity for selected filters.
                </div>
              ) : (
                <div className="divide-y divide-[#e5e5e5]/70 max-h-44 overflow-y-auto">
                  {data.cityBreakdown.map((c) => {
                    const pct = Math.min(
                      100,
                      Math.round((Math.abs(Number(c.amount || 0)) / cityTotalAbs) * 100)
                    );
                    const isSelectedCity = filters.city === c.city;
                    return (
                      <button
                        key={c.city}
                        type="button"
                        onClick={() =>
                          updateFiltersAndUrl({
                            ...filters,
                            city: isSelectedCity ? "all" : c.city,
                            area: "all",
                            pincode: "all",
                          })
                        }
                        className={`w-full text-left py-2.5 px-2 flex items-center justify-between gap-4 hover:bg-[#fafafa] rounded-md cursor-pointer ${
                          isSelectedCity ? "bg-[#286cf0]/5" : ""
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-[#171717]">{c.city}</span>
                            <span className="text-[11px] text-[#717680]">{c.count} records</span>
                          </div>
                          <div className="mt-1 h-1.5 w-full max-w-xs rounded-full bg-[#f5f5f5] overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                Number(c.amount || 0) < 0 ? "bg-[#eb4137]" : "bg-[#286cf0]"
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                        <span
                          className={`text-xs font-semibold tabular-nums shrink-0 ${
                            Number(c.amount || 0) < 0 ? "text-[#eb4137]" : "text-[#171717]"
                          }`}
                        >
                          {formatExactInr(c.amount)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </PanelCard>

            {areaRows.length > 0 && (
              <PanelCard
                title="Area / Pincode Scope"
                icon={<Navigation className="size-4" />}
                actions={
                  <span className="text-xs font-medium text-[#717680]">
                    {areaRows.length} localities
                  </span>
                }
              >
                <div className="overflow-x-auto max-h-44 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#fafafa] text-[#717680] font-semibold border-b border-[#e5e5e5] sticky top-0">
                      <tr>
                        <th className="py-2 px-2">Locality</th>
                        <th className="py-2 px-2">PIN</th>
                        <th className="py-2 px-2 text-right">Earned</th>
                        <th className="py-2 px-2 text-right">Profit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#e5e5e5]/70">
                      {areaRows.map((a) => {
                        const active =
                          filters.city === a.city &&
                          (filters.area || "all") === a.area &&
                          (filters.pincode || "all") === a.pincode;
                        return (
                          <tr
                            key={`${a.city}-${a.area}-${a.pincode}`}
                            onClick={() =>
                              updateFiltersAndUrl({
                                ...filters,
                                city: active ? "all" : a.city,
                                area: active ? "all" : a.area,
                                pincode: active ? "all" : a.pincode,
                              })
                            }
                            className={`hover:bg-[#fafafa] cursor-pointer ${
                              active ? "bg-[#286cf0]/5" : ""
                            }`}
                          >
                            <td className="py-2 px-2 font-medium text-[#171717]">
                              {a.area}{" "}
                              <span className="text-[10px] text-[#717680]">({a.city})</span>
                            </td>
                            <td className="py-2 px-2 font-mono text-[#717680]">{a.pincode}</td>
                            <td className="py-2 px-2 text-right tabular-nums text-[#171717]">
                              {formatInr(a.customerEarned)}
                            </td>
                            <td
                              className={`py-2 px-2 text-right tabular-nums font-semibold ${
                                a.profit >= 0 ? "text-[#05ac5f]" : "text-[#eb4137]"
                              }`}
                            >
                              {formatInr(a.profit)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </PanelCard>
            )}

            <PanelCard
              title="Day-Wise Breakdown"
              icon={<Calendar className="size-4" />}
              actions={
                <span className="text-xs font-medium text-[#717680]">
                  {data.dayBreakdown?.length || 0} days
                </span>
              }
            >
              {!data.dayBreakdown || data.dayBreakdown.length === 0 ? (
                <div className="p-4 text-center text-xs font-medium text-[#717680]">
                  No date-level records for selected filters.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-48 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#fafafa] text-[#717680] font-semibold border-b border-[#e5e5e5] sticky top-0">
                      <tr>
                        <th className="py-2 px-3">Date (IST)</th>
                        <th className="py-2 px-3 text-right">Records</th>
                        <th className="py-2 px-3 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#e5e5e5]/70">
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
                            className={`hover:bg-[#fafafa] ${isIsoDate ? "cursor-pointer" : ""}`}
                          >
                            <td className="py-2 px-3 font-mono font-semibold text-[#171717]">
                              {d.date}
                            </td>
                            <td className="py-2 px-3 text-right tabular-nums text-[#717680]">
                              {d.count}
                            </td>
                            <td
                              className={`py-2 px-3 text-right tabular-nums font-semibold ${
                                Number(d.amount || 0) < 0 ? "text-[#eb4137]" : "text-[#171717]"
                              }`}
                            >
                              {formatExactInr(d.amount)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </PanelCard>
          </div>
        </div>
      )}

      {/* Transaction Audit Trail */}
      <PanelCard
        title={
          safeKey === "partner_payout"
            ? "Partner Weekly Settlement Summary"
            : safeKey === "rider_payout"
            ? "Captain Weekly Payout Summary"
            : "End-to-End Transaction Trail"
        }
        actions={
          <div className="flex items-center gap-3">
            <span className="text-xs font-medium text-[#717680]">
              {data?.rows.length ?? 0} of {data?.totalRows ?? 0}
            </span>
            <div className="relative w-56 sm:w-64">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search order, store, area, UTR..."
                className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white pl-8 pr-3 text-xs text-[#171717] placeholder:text-[#717680] focus:border-[#286cf0] focus:outline-none"
              />
            </div>
          </div>
        }
      >
        {detailQuery.isLoading && !data ? (
          <div className="p-8 text-center text-xs font-medium text-[#717680]">
            Loading transaction records...
          </div>
        ) : !data || data.rows.length === 0 ? (
          <div className="p-8 text-center text-xs font-medium text-[#717680]">
            No matching transactions found for the current filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#fafafa] text-[#717680] font-semibold border-b border-[#e5e5e5]">
                <tr>
                  {data.columns.map((col) => (
                    <th
                      key={col.key}
                      className={`py-2.5 px-3 whitespace-nowrap ${
                        MONEY_COLUMNS.has(col.key) ? "text-right" : ""
                      }`}
                    >
                      {col.label}
                    </th>
                  ))}
                  <th className="py-2.5 px-3 text-right">
                    {safeKey === "partner_payout" || safeKey === "rider_payout"
                      ? "Action"
                      : "Order 360°"}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e5e5e5]/70">
                {data.rows.map((row, idx) => (
                  <tr key={row.id || idx} className="hover:bg-[#fafafa]">
                    {data.columns.map((col) => {
                      const val = row[col.key];
                      const isMoneyCol = MONEY_COLUMNS.has(col.key);
                      return (
                        <td
                          key={col.key}
                          className={`py-2.5 px-3 whitespace-nowrap ${
                            isMoneyCol
                              ? `text-right tabular-nums font-semibold ${
                                  Number(val || 0) < 0 ? "text-[#eb4137]" : "text-[#171717]"
                                }`
                              : "text-[#171717]"
                          } ${col.key === "ref" ? "font-mono font-semibold" : ""}`}
                        >
                          {isMoneyCol ? formatExactInr(Number(val || 0)) : String(val ?? "—")}
                        </td>
                      );
                    })}
                    <td className="py-2.5 px-3 text-right">
                      {row.orderId || row.orderCode ? (
                        <button
                          type="button"
                          onClick={() => {
                            const code = String(row.orderCode || row.orderId);
                            void navigate({
                              to: `/orders?inspect=${encodeURIComponent(code)}` as any,
                            });
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#286cf0] hover:bg-[#fafafa] cursor-pointer"
                        >
                          <span>Inspect</span>
                          <ExternalLink className="size-3" />
                        </button>
                      ) : row.partnerId ? (
                        <button
                          type="button"
                          onClick={() =>
                            void navigate({
                              to: "/finance-engine/partner/$partnerId" as any,
                              params: { partnerId: String(row.partnerId) } as any,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#286cf0] hover:bg-[#fafafa] cursor-pointer"
                        >
                          <span>Partner 360°</span>
                          <ExternalLink className="size-3" />
                        </button>
                      ) : row.riderId ? (
                        <button
                          type="button"
                          onClick={() =>
                            void navigate({
                              to: "/finance-engine/rider/$riderId" as any,
                              params: { riderId: String(row.riderId) } as any,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#286cf0] hover:bg-[#fafafa] cursor-pointer"
                        >
                          <span>Captain 360°</span>
                          <ExternalLink className="size-3" />
                        </button>
                      ) : (
                        <span className="text-[11px] text-[#717680]">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PanelCard>
    </div>
  );
}

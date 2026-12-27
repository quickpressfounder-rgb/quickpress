import { createFileRoute, Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Download,
  Edit3,
  ExternalLink,
  IndianRupee,
  MapPin,
  Plus,
  RefreshCw,
  Settings2,
  Store,
  Trash2,
  TrendingUp,
  Truck,
} from "lucide-react";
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
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import { DateRangeControl } from "../components/ui/DateRangeControl";
import { PanelCard, ScopedFilterBar, TappableKpiTile } from "../components/layout/PagePrimitives";
import { CityLeaderboardsPanel } from "../components/cities/CityLeaderboardsPanel";
import {
  AddPincodeDialog,
  AddSectorDialog,
  AssignTerritoryPincodesDialog,
  EditCitySettingsDialog,
  EditPincodeDialog,
} from "../components/cities/CityManagementDialogs";
import {
  DEFAULT_CITIES_FILTERS,
  deleteCityPincode,
  fetchCitiesCommand,
  fetchCityDeepDashboard,
  toggleCityStatus,
  type CitiesTimeframe,
  type CityCommandEntry,
  type CityLeaderboardCaptain,
  type CityLeaderboardPartner,
  type PincodeHierarchyRow,
} from "../api/cities";
import { formatInr } from "../lib/cities-kpis";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminRoutes } from "../navigation/admin-routes";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/cities/$cityId")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "City 360° Operations",
      "City-wise KPIs, daily charts, pincode hierarchy, top partner/captain/customer leaderboards & local orders."
    ),
  component: CityDeepDashboardPage,
});

const TIMEFRAMES: Array<{ value: CitiesTimeframe; label: string }> = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "7D" },
  { value: "30d", label: "30D" },
  { value: "this_month", label: "Month" },
  { value: "all", label: "All" },
];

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

function CityDeepDashboardPage() {
  const { cityId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const rawSearch = useRouterState({
    select: (s) => (s.location.search || {}) as Record<string, any>,
  });

  const [timeframe, setTimeframe] = useState<CitiesTimeframe>(
    (rawSearch["timeframe"] as CitiesTimeframe) || "all"
  );
  const [dateFrom, setDateFrom] = useState<string>((rawSearch["dateFrom"] as string) || "");
  const [dateTo, setDateTo] = useState<string>((rawSearch["dateTo"] as string) || "");

  const [editingCity, setEditingCity] = useState<CityCommandEntry | null>(null);
  const [addingPinCity, setAddingPinCity] = useState<CityCommandEntry | null>(null);
  const [editingPinRow, setEditingPinRow] = useState<PincodeHierarchyRow | null>(null);
  const [addingSectorRow, setAddingSectorRow] = useState<PincodeHierarchyRow | null>(null);
  const [assignTarget, setAssignTarget] = useState<
    | { kind: "partner"; entity: CityLeaderboardPartner }
    | { kind: "rider"; entity: CityLeaderboardCaptain }
    | null
  >(null);

  const deepQuery = useQuery({
    queryKey: ["admin", "cities", "deep", cityId, timeframe, dateFrom, dateTo],
    queryFn: () =>
      fetchCityDeepDashboard(cityId, {
        timeframe,
        ...(dateFrom ? { dateFrom } : {}),
        ...(dateTo ? { dateTo } : {}),
      }),
    placeholderData: keepPreviousData,
    staleTime: 20000,
  });

  const directoryQuery = useQuery({
    queryKey: ["admin", "cities", "command", "all_directory"],
    queryFn: () => fetchCitiesCommand(DEFAULT_CITIES_FILTERS),
    staleTime: 60000,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin", "cities"] });
  };

  const data = deepQuery.data;
  const city = data?.city;
  const pincodes = data?.pincodes || [];
  const dirStates = useMemo(
    () =>
      Array.from(
        new Set((directoryQuery.data?.states || []).map((s) => s.state).filter(Boolean))
      ).sort(),
    [directoryQuery.data?.states]
  );

  const trendData = useMemo(
    () =>
      (data?.charts.dailyTrend || []).map((d) => ({
        ...d,
        shortDate: /^\d{4}-\d{2}-\d{2}$/.test(d.date)
          ? new Date(`${d.date}T00:00:00`).toLocaleDateString("en-IN", {
              day: "numeric",
              month: "short",
            })
          : d.date,
      })),
    [data?.charts.dailyTrend]
  );

  const handleToggleStatus = async () => {
    if (!city) return;
    const next: "Live" | "Pilot" | "Paused" = city.status === "Live" ? "Paused" : "Live";
    try {
      await toggleCityStatus(city.id, next);
      toast.success(`${city.city} marked ${next}.`);
      invalidate();
    } catch (err: any) {
      toast.error(err?.message || "Failed to toggle city status.");
    }
  };

  const handleDeletePin = async (row: PincodeHierarchyRow) => {
    if (!window.confirm(`Remove pincode ${row.pincode} from ${row.city}?`)) return;
    try {
      await deleteCityPincode(row.cityId, row.pincode);
      toast.success(`Removed PIN ${row.pincode}.`);
      invalidate();
    } catch (err: any) {
      toast.error(err?.message || "Failed to remove pincode.");
    }
  };

  return (
    <AdminShell
      title={city ? `${city.city} — City 360° Operations` : "City 360° Operations"}
      subtitle={
        city
          ? `${city.state} • ${pincodes.length} Serviceable Pincodes • ${city.tier || "Tier-2"}`
          : "Loading city territory telemetry..."
      }
    >
      <div className="space-y-5">
        {/* Top Breadcrumb + Quick Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-muted-foreground">
            <button
              type="button"
              onClick={() => void navigate({ to: adminRoutes.cities })}
              className="inline-flex items-center gap-1 rounded-xl border border-border bg-card px-2.5 py-1.5 text-foreground hover:bg-accent cursor-pointer"
            >
              <ArrowLeft className="size-3.5" />
              <span>Cities Command</span>
            </button>
            <span>/</span>
            {city ? (
              <>
                <span className="rounded-lg border border-border bg-card px-2 py-1 text-foreground">
                  {city.state}
                </span>
                <span>→</span>
                <span className="text-foreground font-black">{city.city}</span>
              </>
            ) : (
              <span>{cityId}</span>
            )}
          </div>

          {city ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleToggleStatus}
                className={`h-8 rounded-xl border px-3 text-xs font-bold cursor-pointer ${
                  city.status === "Live"
                    ? "border-primary/35 bg-card text-primary"
                    : "border-destructive/35 bg-card text-destructive"
                }`}
              >
                Status: {city.status}
              </button>
              <button
                type="button"
                onClick={() => setAddingPinCity(city)}
                className="inline-flex items-center gap-1.5 h-8 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground hover:opacity-95 cursor-pointer"
              >
                <Plus className="size-3.5" />
                <span>Add PIN(s)</span>
              </button>
              <button
                type="button"
                onClick={() => setEditingCity(city)}
                className="inline-flex items-center gap-1.5 h-8 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
              >
                <Settings2 className="size-3.5" />
                <span>Settings</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (pincodes.length === 0) return;
                  exportCsvData(`city_360_${city.city}`, pincodes);
                }}
                className="inline-flex items-center gap-1.5 h-8 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
              >
                <Download className="size-3.5" />
                <span>Export PINs</span>
              </button>
              <button
                type="button"
                onClick={() => void deepQuery.refetch()}
                className="inline-flex items-center justify-center h-8 rounded-xl border border-border bg-card px-2.5 text-foreground hover:bg-accent cursor-pointer"
              >
                <RefreshCw className={`size-3.5 ${deepQuery.isFetching ? "animate-spin" : ""}`} />
              </button>
            </div>
          ) : null}
        </div>

        {/* Scoped Timeframe Bar */}
        <ScopedFilterBar
          singleLine
          showReset={timeframe !== "all" || Boolean(dateFrom || dateTo)}
          onReset={() => {
            setTimeframe("all");
            setDateFrom("");
            setDateTo("");
          }}
        >
          <div className="flex items-center rounded-xl border border-input bg-background p-0.5 shrink-0">
            {TIMEFRAMES.map((p) => {
              const active = !dateFrom && !dateTo && timeframe === p.value;
              return (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => {
                    setTimeframe(p.value);
                    setDateFrom("");
                    setDateTo("");
                  }}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? "bg-primary text-primary-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground hover:bg-accent"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          <DateRangeControl
            dateFrom={dateFrom}
            dateTo={dateTo}
            onApply={(from, to) => {
              setDateFrom(from);
              setDateTo(to);
            }}
            onClear={() => {
              setDateFrom("");
              setDateTo("");
            }}
          />
          {city ? (
            <div className="ml-auto flex items-center gap-2 text-xs font-bold text-muted-foreground shrink-0">
              <span>Radius {city.deliveryRadiusKm}km</span>
              <span>•</span>
              <span>Base Fee ₹{city.baseDeliveryFee}</span>
              <span>•</span>
              <span>MOV ₹{city.minOrderValue}</span>
            </div>
          ) : null}
        </ScopedFilterBar>

        {deepQuery.isError ? (
          <div className="flex items-center gap-2 rounded-2xl border border-destructive/35 bg-destructive/10 px-4 py-3 text-xs font-bold text-destructive">
            <AlertCircle className="size-4 shrink-0" />
            <span>City hub could not be loaded or does not exist.</span>
          </div>
        ) : null}

        {/* 6 City-Wise KPIs */}
        {city ? (
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <TappableKpiTile
              label="City Reconciled GMV"
              icon={<IndianRupee className="size-3.5" />}
              value={<AnimatedCounter value={city.financials.grossRevenue} format="inr" />}
              subtext={`AOV ${formatInr(city.financials.aov)}`}
            />
            <TappableKpiTile
              label="Platform Commission"
              icon={<TrendingUp className="size-3.5" />}
              tone="primary"
              value={<AnimatedCounter value={city.financials.platformCommission} format="inr" />}
              subtext={`Net Profit ${formatInr(city.financials.netProfit)}`}
            />
            <TappableKpiTile
              label="Orders & Delivery"
              icon={<CheckCircle2 className="size-3.5" />}
              value={<AnimatedCounter value={city.financials.totalOrders} format="number" />}
              subtext={`${city.financials.deliveredOrders} Delivered • ${city.financials.liveOrders} Live`}
            />
            <TappableKpiTile
              label="Partner Stores"
              icon={<Store className="size-3.5" />}
              value={<AnimatedCounter value={city.totalPartners} format="number" />}
              subtext={`${city.activePartners} Active Laundromats`}
            />
            <TappableKpiTile
              label="Stationed Fleet"
              icon={<Truck className="size-3.5" />}
              value={<AnimatedCounter value={city.totalRiders} format="number" />}
              subtext={`${city.onlineRiders} Online Captains`}
            />
            <TappableKpiTile
              label="Pincodes & Customers"
              icon={<MapPin className="size-3.5" />}
              value={<AnimatedCounter value={(city.pincodes || []).length} format="number" />}
              subtext={`${city.totalCustomers} Verified Customers`}
            />
          </div>
        ) : null}

        {/* Charts Row: Daily City Velocity + Pincode-vs-Pincode Comparison */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <PanelCard
            className="lg:col-span-6"
            title={`${city?.city || "City"} Daily Revenue Trajectory`}
            description="Reconciled sales trend across this city"
          >
            {deepQuery.isLoading ? (
              <div className="h-60 w-full rounded-xl bg-muted animate-pulse" />
            ) : trendData.length === 0 ? (
              <div className="h-60 w-full rounded-xl border border-dashed border-border bg-muted/20 flex items-center justify-center text-xs font-medium text-muted-foreground">
                No order activity recorded for this city in selected dates.
              </div>
            ) : (
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trendData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="cityDeepGrad" x1="0" y1="0" x2="0" y2="1">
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
                      width={52}
                      tickFormatter={(v: number) => `₹${Math.round(v)}`}
                    />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      formatter={(v: number) => [`₹${Number(v || 0).toLocaleString("en-IN")}`, "GMV"]}
                    />
                    <Area
                      type="monotone"
                      dataKey="sales"
                      stroke="var(--chart-1)"
                      strokeWidth={2.5}
                      fill="url(#cityDeepGrad)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </PanelCard>

          <PanelCard
            className="lg:col-span-6"
            title="Pincode-vs-Pincode Contribution"
            description="Orders & GMV concentration across postal zones inside this city"
          >
            {deepQuery.isLoading ? (
              <div className="h-60 w-full rounded-xl bg-muted animate-pulse" />
            ) : (data?.charts.pincodeComparison || []).length === 0 ? (
              <div className="h-60 w-full rounded-xl border border-dashed border-border bg-muted/20 flex items-center justify-center text-xs font-medium text-muted-foreground">
                Map pincodes to compare postal zone performance.
              </div>
            ) : (
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data?.charts.pincodeComparison || []}
                    margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis
                      dataKey="pincode"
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
                      width={52}
                      tickFormatter={(v: number) => `₹${Math.round(v)}`}
                    />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      formatter={(v: number) => [`₹${Number(v || 0).toLocaleString("en-IN")}`, "GMV"]}
                    />
                    <Bar dataKey="gmv" radius={[6, 6, 0, 0]}>
                      {(data?.charts.pincodeComparison || []).map((_, idx) => (
                        <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </PanelCard>
        </div>

        {/* City-Scoped Top Performers Leaderboard */}
        <CityLeaderboardsPanel
          partners={data?.leaderboards.partners || []}
          riders={data?.leaderboards.riders || []}
          customers={data?.leaderboards.customers || []}
          scopeTitle={`${city?.city || "City"} — Top Stores, Delivery Captains & Customers`}
          onAssignPartnerPincodes={(p) => setAssignTarget({ kind: "partner", entity: p })}
          onAssignRiderPincodes={(r) => setAssignTarget({ kind: "rider", entity: r })}
        />

        {/* Pincodes & Sectors Table inside City */}
        <PanelCard
          title={`Mapped Pincodes & Sectors in ${city?.city || "City"}`}
          description="Postal code boundaries, locality labels, assigned supply & GMV"
          icon={<MapPin className="size-4" />}
          actions={
            city ? (
              <button
                type="button"
                onClick={() => setAddingPinCity(city)}
                className="inline-flex items-center gap-1 h-8 rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
              >
                <Plus className="size-3.5" />
                <span>Add Pincode(s)</span>
              </button>
            ) : null
          }
        >
          {pincodes.length === 0 ? (
            <div className="py-8 text-center text-xs font-medium text-muted-foreground">
              No pincodes mapped to {city?.city || "this city"} yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border bg-card text-[11px] font-black uppercase tracking-wider text-muted-foreground">
                    <th className="py-2.5 px-3">Pincode</th>
                    <th className="py-2.5 px-3">Sectors / Localities</th>
                    <th className="py-2.5 px-3 text-right">Stores</th>
                    <th className="py-2.5 px-3 text-right">Fleet</th>
                    <th className="py-2.5 px-3 text-right">Orders</th>
                    <th className="py-2.5 px-3 text-right">GMV</th>
                    <th className="py-2.5 px-3">Fee / Status</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70 text-xs">
                  {pincodes.map((row) => (
                    <tr key={row.pincode} className="hover:bg-accent/25">
                      <td className="py-2.5 px-3 font-black tabular-nums text-primary">
                        {row.pincode}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-foreground">
                        {row.areaName || `${row.city} Sector`}
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold tabular-nums">
                        {row.partnersCount}
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold tabular-nums">
                        <span className="text-primary">{row.onlineRidersCount}</span>/{row.ridersCount}
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold tabular-nums">{row.orders}</td>
                      <td className="py-2.5 px-3 text-right font-black tabular-nums">
                        {formatInr(row.gmv)}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="rounded-md border border-border bg-card px-1.5 py-0.5 text-[10px] font-bold">
                          ₹{row.baseFee} • {row.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setAddingSectorRow(row)}
                            className="rounded-lg border border-border bg-background px-2 py-1 text-[10px] font-bold hover:bg-accent cursor-pointer"
                          >
                            + Sector
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingPinRow(row)}
                            className="rounded-lg border border-border bg-background p-1 text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            <Edit3 className="size-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeletePin(row)}
                            className="rounded-lg border border-border bg-background p-1 text-destructive hover:bg-destructive/10 cursor-pointer"
                          >
                            <Trash2 className="size-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </PanelCard>

        {/* Recent City Orders */}
        {city && city.recentOrders.length > 0 ? (
          <PanelCard
            title={`Recent Orders in ${city.city}`}
            description="Tap any order row to open full Order 360° custody & ledger"
            icon={<Building2 className="size-4" />}
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border bg-card text-[11px] font-black uppercase tracking-wider text-muted-foreground">
                    <th className="py-2.5 px-3">Order</th>
                    <th className="py-2.5 px-3">Customer</th>
                    <th className="py-2.5 px-3">Store Partner</th>
                    <th className="py-2.5 px-3">Captain</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Amount</th>
                    <th className="py-2.5 px-3 text-right">Inspect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70 text-xs">
                  {city.recentOrders.map((ord) => (
                    <tr key={ord.id} className="hover:bg-accent/25">
                      <td className="py-2.5 px-3 font-black text-foreground">#{ord.code}</td>
                      <td className="py-2.5 px-3 font-bold">{ord.customer}</td>
                      <td className="py-2.5 px-3 font-semibold text-muted-foreground">
                        {ord.partner}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-muted-foreground">{ord.rider}</td>
                      <td className="py-2.5 px-3">
                        <span className="rounded-md border border-border bg-card px-2 py-0.5 text-[10px] font-bold capitalize">
                          {ord.status.replace(/_/g, " ")}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-black tabular-nums">
                        {formatInr(ord.amount)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <Link
                          to="/orders/$orderId"
                          params={{ orderId: ord.code || ord.id }}
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-1 text-[10px] font-bold text-primary hover:bg-accent"
                        >
                          <span>360°</span>
                          <ExternalLink className="size-2.5" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </PanelCard>
        ) : null}
      </div>

      {/* Dialogs */}
      <EditCitySettingsDialog
        city={editingCity}
        states={dirStates}
        onClose={() => setEditingCity(null)}
        onSaved={invalidate}
      />

      <AddPincodeDialog
        city={addingPinCity}
        allPincodes={directoryQuery.data?.pincodeHierarchy || pincodes}
        onClose={() => setAddingPinCity(null)}
        onSaved={invalidate}
      />

      <EditPincodeDialog
        row={editingPinRow}
        onClose={() => setEditingPinRow(null)}
        onSaved={invalidate}
      />

      <AddSectorDialog
        row={addingSectorRow}
        onClose={() => setAddingSectorRow(null)}
        onSaved={invalidate}
      />

      <AssignTerritoryPincodesDialog
        target={assignTarget}
        availablePincodes={directoryQuery.data?.pincodeHierarchy || pincodes}
        onClose={() => setAssignTarget(null)}
        onSaved={invalidate}
      />
    </AdminShell>
  );
}


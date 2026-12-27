import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  FileSpreadsheet,
  Globe,
  Plus,
  Radio,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import { PageHeaderBar, TappableKpiTile } from "../components/layout/PagePrimitives";
import { CityFilterToolbar } from "../components/cities/CityFilterToolbar";
import { CityChartsSection } from "../components/cities/CityChartsSection";
import { CityLeaderboardsPanel } from "../components/cities/CityLeaderboardsPanel";
import { GeoHierarchyExplorer } from "../components/cities/GeoHierarchyExplorer";
import { CityDispatchWavesPanel } from "../components/cities/CityDispatchWavesPanel";
import {
  AddCityDialog,
  AddPincodeDialog,
  AddSectorDialog,
  AddStateDialog,
  AssignTerritoryPincodesDialog,
  EditCitySettingsDialog,
  EditPincodeDialog,
} from "../components/cities/CityManagementDialogs";
import {
  DEFAULT_CITIES_FILTERS,
  deleteCity,
  deleteCityPincode,
  deleteState,
  fetchCitiesCommand,
  toggleCityStatus,
  type CitiesFilters,
  type CityCommandEntry,
  type CityLeaderboardCaptain,
  type CityLeaderboardPartner,
  type PincodeHierarchyRow,
} from "../api/cities";
import { CITIES_KPI_LIST, formatInr, type CitiesKpiKey } from "../lib/cities-kpis";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import { onRealtimeEvent } from "../api/core/socket-client";

export const Route = createFileRoute("/cities/")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "Cities & Regional Territory Command",
      "State → City → Pincode → Sectors hierarchy, interactive telemetry charts & top partner/captain/customer leaderboards."
    ),
  component: CitiesCommandPage,
});

function CitiesCommandPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const rawSearch = useRouterState({
    select: (s) => (s.location.search || {}) as Record<string, any>,
  });

  const [filters, setFilters] = useState<CitiesFilters>(() => ({
    ...DEFAULT_CITIES_FILTERS,
    timeframe: (rawSearch["timeframe"] as CitiesFilters["timeframe"]) || "all",
    dateFrom: (rawSearch["dateFrom"] as string) || "",
    dateTo: (rawSearch["dateTo"] as string) || "",
    state: (rawSearch["state"] as string) || "all",
    tier: (rawSearch["tier"] as string) || "all",
    status: (rawSearch["status"] as string) || "all",
    q: (rawSearch["q"] as string) || "",
  }));

  const [debouncedQ, setDebouncedQ] = useState(filters.q);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(filters.q), 200);
    return () => clearTimeout(t);
  }, [filters.q]);

  const [activeTab, setActiveTab] = useState<"command" | "dispatch">("command");

  // Modal state
  const [addStateOpen, setAddStateOpen] = useState(false);
  const [addCityOpen, setAddCityOpen] = useState<{ open: boolean; defaultState?: string | undefined }>({
    open: false,
  });
  const [editingCity, setEditingCity] = useState<CityCommandEntry | null>(null);
  const [addingPinCity, setAddingPinCity] = useState<CityCommandEntry | null>(null);
  const [editingPinRow, setEditingPinRow] = useState<PincodeHierarchyRow | null>(null);
  const [addingSectorRow, setAddingSectorRow] = useState<PincodeHierarchyRow | null>(null);
  const [assignTarget, setAssignTarget] = useState<
    | { kind: "partner"; entity: CityLeaderboardPartner }
    | { kind: "rider"; entity: CityLeaderboardCaptain }
    | null
  >(null);

  const effectiveFilters = useMemo(
    () => ({ ...filters, q: debouncedQ }),
    [filters, debouncedQ]
  );

  const commandQuery = useQuery({
    queryKey: ["admin", "cities", "command", effectiveFilters],
    queryFn: () => fetchCitiesCommand(effectiveFilters),
    placeholderData: keepPreviousData,
    staleTime: 20000,
  });

  // Unfiltered directory used only for dropdown choices & conflict detection across all cities
  const directoryQuery = useQuery({
    queryKey: ["admin", "cities", "command", "all_directory"],
    queryFn: () => fetchCitiesCommand(DEFAULT_CITIES_FILTERS),
    staleTime: 60000,
  });

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ["admin", "cities"] });
      }, 600);
    };
    const u1 = onRealtimeEvent("order.created", refresh);
    const u2 = onRealtimeEvent("order.status_changed", refresh);
    return () => {
      if (timer) clearTimeout(timer);
      u1();
      u2();
    };
  }, [queryClient]);

  const invalidateCities = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin", "cities"] });
  };

  const data = commandQuery.data;
  const allDirectory = directoryQuery.data || data;

  const stateNames = useMemo(
    () =>
      Array.from(
        new Set((allDirectory?.states || []).map((s) => s.state).filter(Boolean))
      ).sort(),
    [allDirectory?.states]
  );

  const openKpiPage = (kpiKey: CitiesKpiKey) => {
    void navigate({
      to: "/cities/kpi/$kpiKey" as any,
      params: { kpiKey } as any,
      search: {
        timeframe: filters.timeframe,
        dateFrom: filters.dateFrom || undefined,
        dateTo: filters.dateTo || undefined,
        state: filters.state !== "all" ? filters.state : undefined,
        tier: filters.tier !== "all" ? filters.tier : undefined,
        status: filters.status !== "all" ? filters.status : undefined,
        q: filters.q.trim() || undefined,
      } as any,
    });
  };

  const openCity360 = (cityId: string) => {
    void navigate({
      to: "/cities/$cityId" as any,
      params: { cityId } as any,
      search: {
        timeframe: filters.timeframe,
        dateFrom: filters.dateFrom || undefined,
        dateTo: filters.dateTo || undefined,
      } as any,
    });
  };

  const handleToggleCityStatus = async (
    city: CityCommandEntry,
    nextStatus: "Live" | "Pilot" | "Paused"
  ) => {
    try {
      await toggleCityStatus(city.id, nextStatus);
      toast.success(`${city.city} marked ${nextStatus}.`);
      invalidateCities();
    } catch (err: any) {
      toast.error(err?.message || "Failed to toggle city status.");
    }
  };

  const handleDeleteCity = async (city: CityCommandEntry) => {
    if (!window.confirm(`Delete City Hub "${city.city}" (${city.state}) and detach its unmapped PINs?`)) {
      return;
    }
    try {
      await deleteCity(city.id);
      toast.success(`Deleted city ${city.city}.`);
      invalidateCities();
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete city.");
    }
  };

  const handleDeleteState = async (stateName: string) => {
    if (!window.confirm(`Delete empty registered state "${stateName}"?`)) return;
    try {
      await deleteState(stateName);
      toast.success(`Removed state ${stateName}.`);
      invalidateCities();
    } catch (err: any) {
      toast.error(err?.message || "State must have 0 cities before deleting.");
    }
  };

  const handleDeletePincode = async (row: PincodeHierarchyRow) => {
    if (!window.confirm(`Remove pincode ${row.pincode} (${row.areaName}) from ${row.city}?`)) {
      return;
    }
    try {
      await deleteCityPincode(row.cityId, row.pincode);
      toast.success(`Removed PIN ${row.pincode} from ${row.city}.`);
      invalidateCities();
    } catch (err: any) {
      toast.error(err?.message || "Failed to remove pincode.");
    }
  };

  const kpis = data?.kpis;

  const kpiCards: Array<{
    key: CitiesKpiKey;
    value: number;
    subtext: string;
    isCount?: boolean;
  }> = [
    {
      key: "operating_states_cities",
      value: kpis?.operating_states_cities.value ?? 0,
      subtext: `${kpis?.operating_states_cities.statesCount ?? 0} States • ${kpis?.operating_states_cities.liveCities ?? 0} Live`,
      isCount: true,
    },
    {
      key: "serviceable_pincodes",
      value: kpis?.serviceable_pincodes.value ?? 0,
      subtext: `${kpis?.serviceable_pincodes.activePincodes ?? 0} Active Zones`,
      isCount: true,
    },
    {
      key: "city_gmv",
      value: kpis?.city_gmv.value ?? 0,
      subtext: `${kpis?.city_gmv.orders ?? 0} Orders • ${kpis?.city_gmv.delivered ?? 0} Delivered`,
    },
    {
      key: "city_margin",
      value: kpis?.city_margin.value ?? 0,
      subtext: `Net Profit ${formatInr(kpis?.city_margin.netProfit ?? 0)}`,
    },
    {
      key: "city_partners",
      value: kpis?.city_partners.value ?? 0,
      subtext: `${kpis?.city_partners.activePartners ?? 0} Active Stores`,
      isCount: true,
    },
    {
      key: "city_fleet",
      value: kpis?.city_fleet.value ?? 0,
      subtext: `${kpis?.city_fleet.onlineRiders ?? 0} Online Now`,
      isCount: true,
    },
  ];

  return (
    <AdminShell
      title="Cities & Territory Command"
      subtitle="State → City → Pincode → Sectors hierarchy, interactive charts & top performer leaderboards"
    >
      <div className="space-y-5">
        <PageHeaderBar
          eyebrow="Geo Operations"
          title="Pan-India State, City & Pincode Control"
          description="Reconciled territory financials, duplicate-PIN conflict guard, and top partner/captain/customer rankings"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setAddStateOpen(true)}
                className="inline-flex items-center gap-1.5 h-8 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
              >
                <Globe className="size-3.5" />
                <span>Add State</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setAddCityOpen({
                    open: true,
                    defaultState: filters.state !== "all" ? filters.state : undefined,
                  })
                }
                className="inline-flex items-center gap-1.5 h-8 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground hover:opacity-95 cursor-pointer"
              >
                <Plus className="size-3.5" />
                <span>Launch City</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const rows = data?.pincodeHierarchy || [];
                  if (rows.length === 0) {
                    toast.info("No pincode rows to export.");
                    return;
                  }
                  exportCsvData("quickpress_cities_pincode_hierarchy", rows);
                }}
                className="inline-flex items-center gap-1.5 h-8 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
              >
                <FileSpreadsheet className="size-3.5" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={() => void commandQuery.refetch()}
                className="inline-flex items-center gap-1.5 h-8 rounded-xl border border-border bg-card px-2.5 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
              >
                <RefreshCw className={`size-3.5 ${commandQuery.isFetching ? "animate-spin" : ""}`} />
              </button>
            </div>
          }
        />

        {/* 6 Tappable Network KPI Cards */}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          {kpiCards.map((card) => {
            const meta = CITIES_KPI_LIST.find((m) => m.key === card.key)!;
            const Icon = meta.icon;
            return (
              <TappableKpiTile
                key={card.key}
                label={meta.shortLabel}
                icon={<Icon className="size-3.5" />}
                tone={card.key === "city_margin" ? "primary" : "default"}
                value={
                  <AnimatedCounter
                    value={card.value}
                    format={card.isCount ? "number" : "inr"}
                  />
                }
                subtext={
                  <>
                    <span className="truncate">{card.subtext}</span>
                    <span className="text-primary font-bold shrink-0">Drilldown →</span>
                  </>
                }
                onClick={() => openKpiPage(card.key)}
              />
            );
          })}
        </div>

        {/* Single-Line Filter Bar + Instant PIN Hierarchy Locator */}
        <CityFilterToolbar
          filters={filters}
          states={stateNames}
          onChange={setFilters}
          onReset={() => setFilters(DEFAULT_CITIES_FILTERS)}
          onOpenCity360={openCity360}
        />

        {commandQuery.isError ? (
          <div className="flex items-center gap-2 rounded-2xl border border-destructive/35 bg-destructive/10 px-4 py-3 text-xs font-bold text-destructive">
            <AlertCircle className="size-4 shrink-0" />
            <span>Failed to load territory command metrics. Click Refresh to retry.</span>
          </div>
        ) : null}

        {/* Mode Switcher: Hierarchy + Analytics vs Concentric Wave Dispatch */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("command")}
            className={`inline-flex items-center gap-1.5 h-8 rounded-xl px-3.5 text-xs font-bold transition-colors cursor-pointer ${
              activeTab === "command"
                ? "bg-primary text-primary-foreground shadow-2xs"
                : "border border-border bg-card text-foreground hover:bg-accent"
            }`}
          >
            <Globe className="size-3.5" />
            <span>Territory Hierarchy, Charts &amp; Leaderboards</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("dispatch")}
            className={`inline-flex items-center gap-1.5 h-8 rounded-xl px-3.5 text-xs font-bold transition-colors cursor-pointer ${
              activeTab === "dispatch"
                ? "bg-primary text-primary-foreground shadow-2xs"
                : "border border-border bg-card text-foreground hover:bg-accent"
            }`}
          >
            <Radio className="size-3.5" />
            <span>Pod &amp; Concentric Wave Dispatch</span>
          </button>
        </div>

        {activeTab === "dispatch" ? (
          <CityDispatchWavesPanel />
        ) : (
          <div className="space-y-6">
            <CityChartsSection
              cityComparison={data?.charts.cityComparison || []}
              dailyTrend={data?.charts.dailyTrend || []}
              stateShare={data?.charts.stateShare || []}
              loading={commandQuery.isLoading}
              onSelectCity={openCity360}
            />

            <GeoHierarchyExplorer
              states={data?.states || []}
              cities={data?.cities || []}
              pincodeHierarchy={data?.pincodeHierarchy || []}
              selectedState={filters.state}
              onSelectState={(st) => setFilters((prev) => ({ ...prev, state: st }))}
              onOpenAddState={() => setAddStateOpen(true)}
              onDeleteState={handleDeleteState}
              onOpenAddCity={(defaultState) => setAddCityOpen({ open: true, defaultState })}
              onEditCity={(city) => setEditingCity(city)}
              onToggleCityStatus={handleToggleCityStatus}
              onDeleteCity={handleDeleteCity}
              onOpenAddPincode={(city) => setAddingPinCity(city)}
              onEditPincode={(row) => setEditingPinRow(row)}
              onDeletePincode={handleDeletePincode}
              onAddSector={(row) => setAddingSectorRow(row)}
            />

            <CityLeaderboardsPanel
              partners={data?.leaderboards.partners || []}
              riders={data?.leaderboards.riders || []}
              customers={data?.leaderboards.customers || []}
              scopeTitle={
                filters.state !== "all"
                  ? `${filters.state} — Top Partner, Captain & Customer Leaderboard`
                  : "Network-Wide Top Partner, Captain & Customer Leaderboard"
              }
              onAssignPartnerPincodes={(p) =>
                setAssignTarget({ kind: "partner", entity: p })
              }
              onAssignRiderPincodes={(r) =>
                setAssignTarget({ kind: "rider", entity: r })
              }
            />
          </div>
        )}
      </div>

      {/* Modals */}
      <AddStateDialog
        open={addStateOpen}
        onClose={() => setAddStateOpen(false)}
        onSaved={invalidateCities}
      />

      <AddCityDialog
        open={addCityOpen.open}
        states={stateNames}
        defaultState={addCityOpen.defaultState}
        onClose={() => setAddCityOpen({ open: false })}
        onSaved={invalidateCities}
        onQuickAddState={() => setAddStateOpen(true)}
      />

      <EditCitySettingsDialog
        city={editingCity}
        states={stateNames}
        onClose={() => setEditingCity(null)}
        onSaved={invalidateCities}
      />

      <AddPincodeDialog
        city={addingPinCity}
        allPincodes={allDirectory?.pincodeHierarchy || []}
        onClose={() => setAddingPinCity(null)}
        onSaved={invalidateCities}
      />

      <EditPincodeDialog
        row={editingPinRow}
        onClose={() => setEditingPinRow(null)}
        onSaved={invalidateCities}
      />

      <AddSectorDialog
        row={addingSectorRow}
        onClose={() => setAddingSectorRow(null)}
        onSaved={invalidateCities}
      />

      <AssignTerritoryPincodesDialog
        target={assignTarget}
        availablePincodes={allDirectory?.pincodeHierarchy || []}
        onClose={() => setAssignTarget(null)}
        onSaved={invalidateCities}
      />
    </AdminShell>
  );
}


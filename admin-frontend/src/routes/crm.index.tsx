import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Award,
  FileSpreadsheet,
  MapPin,
  RefreshCw,
  ShieldAlert,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/ui/tabs";
import {
  PageHeaderBar,
  TappableKpiTile,
} from "../components/layout/PagePrimitives";
import { CrmFilterToolbar } from "../components/crm/CrmFilterToolbar";
import { CrmDirectoryTab } from "../components/crm/CrmDirectoryTab";
import { CrmGeoRadarTab } from "../components/crm/CrmGeoRadarTab";
import { CrmRetentionLeadsTab } from "../components/crm/CrmRetentionLeadsTab";
import { CrmLeaderboardTab } from "../components/crm/CrmLeaderboardTab";
import {
  DEFAULT_CRM_FILTERS,
  fetchCrmGeoPulse,
  fetchCrmLeaderboard,
  fetchCrmLocations,
  searchCrmEntities,
  type CrmCommandDataset,
  type CrmEntityType,
  type CrmFilters,
} from "../api/crm";
import { CRM_KPI_LIST, type CrmKpiKey } from "../lib/crm-kpis";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/crm/")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "Enterprise CRM & Geo Command",
      "8 Tappable Territory KPIs, Live Geo Telemetry & Global 360° Account Control"
    ),
  component: CrmCommandCenterPage,
});

function buildKpiTileDisplay(
  key: CrmKpiKey,
  pulse: CrmCommandDataset | undefined
): {
  value: number;
  subtext: string;
  tone: "default" | "primary" | "danger" | "warning";
} {
  const kpis = pulse?.kpis || {};
  const raw = (kpis[key] || {}) as Record<string, any>;
  const val = Number(raw["value"] ?? 0);

  switch (key) {
    case "accounts":
      return {
        value: val,
        tone: "default",
        subtext: `${Number(raw["customers"] ?? 0)} Cust · ${Number(raw["partners"] ?? 0)} Stores · ${Number(raw["riders"] ?? 0)} Capt`,
      };
    case "territory_gmv":
      return {
        value: val,
        tone: "primary",
        subtext: `${Number(raw["orders"] ?? 0)} realized orders · View breakdown`,
      };
    case "net_margin":
      return {
        value: val,
        tone: val >= 0 ? "primary" : "danger",
        subtext: `Comm ₹${Math.round(Number(raw["commission"] ?? 0)).toLocaleString("en-IN")} · View breakdown`,
      };
    case "active_fleet":
      return {
        value: val,
        tone: "default",
        subtext: `${Number(raw["onDelivery"] ?? 0)} busy · ${Number(raw["activeStores"] ?? 0)}/${Number(raw["totalStores"] ?? 0)} open stores`,
      };
    case "churn_risk":
      return {
        value: val,
        tone: val > 0 ? "warning" : "default",
        subtext: "Dormant >= 14d or zero-order signups",
      };
    case "refund_disputes":
      return {
        value: val,
        tone: val > 0 ? "danger" : "default",
        subtext: `${Number(raw["refundCount"] ?? 0)} refunds · ${Number(raw["openTickets"] ?? 0)} tickets · ${Number(raw["lowReviews"] ?? 0)} low ★`,
      };
    case "pending_kyc":
      return {
        value: val,
        tone: val > 0 ? "warning" : "default",
        subtext: "Stores & Captains pending KYC / review",
      };
    case "cod_exposure":
      return {
        value: val,
        tone: Number(raw["codFloat"] ?? 0) > 0 ? "warning" : "default",
        subtext: `COD ₹${Math.round(Number(raw["codFloat"] ?? 0)).toLocaleString("en-IN")} · Pending ₹${Math.round(Number(raw["pendingPayouts"] ?? 0)).toLocaleString("en-IN")}`,
      };
  }
}

function CrmCommandCenterPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const rawSearch = useRouterState({
    select: (s) => (s.location.search || {}) as Record<string, any>,
  });

  const [activeTab, setActiveTab] = useState<string>(() => {
    const t = String(rawSearch["tab"] || "directory");
    return ["directory", "geo", "retention", "leaderboard"].includes(t) ? t : "directory";
  });

  const [filters, setFilters] = useState<CrmFilters>(() => ({
    ...DEFAULT_CRM_FILTERS,
    timeframe: (rawSearch["timeframe"] as CrmFilters["timeframe"]) || "all",
    dateFrom: (rawSearch["dateFrom"] as string) || "",
    dateTo: (rawSearch["dateTo"] as string) || "",
    state: (rawSearch["state"] as string) || "all",
    city: (rawSearch["city"] as string) || "all",
    pincode: (rawSearch["pincode"] as string) || "all",
    entityType: (rawSearch["entityType"] as CrmFilters["entityType"]) || "all",
    status: (rawSearch["status"] as string) || "all",
    partnerTrack: (rawSearch["partnerTrack"] as string) || "all",
    paymentMode: (rawSearch["paymentMode"] as string) || "all",
    cohort: (rawSearch["cohort"] as string) || "all",
    q: (rawSearch["q"] as string) || "",
  }));

  const [debouncedQ, setDebouncedQ] = useState(filters.q);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(filters.q), 220);
    return () => clearTimeout(timer);
  }, [filters.q]);

  const effectiveFilters = useMemo(
    () => ({ ...filters, q: debouncedQ }),
    [filters, debouncedQ]
  );

  const locationsQuery = useQuery({
    queryKey: ["admin", "crm", "locations"],
    queryFn: () => fetchCrmLocations(false),
    staleTime: 60000,
  });

  const geoPulseQuery = useQuery({
    queryKey: ["admin", "crm", "geo-pulse", effectiveFilters],
    queryFn: () => fetchCrmGeoPulse(effectiveFilters),
    placeholderData: keepPreviousData,
    staleTime: 25000,
  });

  const searchQuery = useQuery({
    queryKey: ["admin", "crm", "search", effectiveFilters],
    queryFn: () => searchCrmEntities({ ...effectiveFilters, limit: 200 }),
    placeholderData: keepPreviousData,
    staleTime: 20000,
  });

  const leaderboardQuery = useQuery({
    queryKey: ["admin", "crm", "leaderboard", effectiveFilters],
    queryFn: () => fetchCrmLeaderboard(effectiveFilters),
    enabled: activeTab === "leaderboard",
    placeholderData: keepPreviousData,
    staleTime: 30000,
  });

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin", "crm"] }),
      fetchCrmLocations(true),
    ]);
    toast.success("CRM & geo telemetry synced");
  };

  const openKpiPage = (kpiKey: CrmKpiKey) => {
    void navigate({
      to: "/crm/kpi/$kpiKey" as any,
      params: { kpiKey } as any,
      search: {
        timeframe: filters.timeframe,
        dateFrom: filters.dateFrom || undefined,
        dateTo: filters.dateTo || undefined,
        state: filters.state !== "all" ? filters.state : undefined,
        city: filters.city !== "all" ? filters.city : undefined,
        pincode: filters.pincode !== "all" ? filters.pincode : undefined,
        status: filters.status !== "all" ? filters.status : undefined,
        partnerTrack: filters.partnerTrack !== "all" ? filters.partnerTrack : undefined,
        paymentMode: filters.paymentMode !== "all" ? filters.paymentMode : undefined,
      } as any,
    });
  };

  const openDossier = (entityType: CrmEntityType, entityId: string) => {
    void navigate({
      to: "/crm/$entityType/$entityId" as any,
      params: { entityType, entityId } as any,
    });
  };

  const pulse = geoPulseQuery.data;
  const searchItems = searchQuery.data?.items || [];
  const geoLabel =
    filters.city !== "all"
      ? `${filters.city}${filters.pincode !== "all" ? ` · ${filters.pincode}` : ""}`
      : filters.state !== "all"
      ? filters.state
      : "All India";

  const retentionBadgeCount =
    (pulse?.churnCustomers.length || 0) + (pulse?.openTickets.length || 0);

  return (
    <AdminShell
      title="Enterprise CRM & Geo Command"
      subtitle="Unified Customer, Store Partner & Fleet 360° Operations"
    >
      <div className="space-y-5">
        <PageHeaderBar
          eyebrow="CUSTOMER, CX & TERRITORY COMMAND"
          title="Enterprise CRM & Geo Intelligence"
          description="Global scoped filters, 8 tappable KPI drilldowns, live Google Maps territory radar, and synchronized 360° profiles."
          actions={
            <>
              <button
                type="button"
                onClick={() => void refreshAll()}
                className="inline-flex items-center gap-1.5 h-8 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
              >
                <RefreshCw
                  className={`size-3.5 ${
                    geoPulseQuery.isFetching || searchQuery.isFetching ? "animate-spin" : ""
                  }`}
                />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (searchItems.length === 0) {
                    toast.error("No directory rows in current scope to export");
                    return;
                  }
                  exportCsvData(
                    `crm_directory_${filters.city || "all"}`,
                    searchItems.map((it) => ({
                      ID: it.id,
                      Role: it.entityType,
                      Name: it.name,
                      Phone: it.phone,
                      Email: it.email,
                      City: it.city,
                      State: it.state,
                      Pincode: it.pincode,
                      Status: it.status,
                      Metric: `${it.primaryMetric.label}: ${it.primaryMetric.value}`,
                    }))
                  );
                  toast.success(`Exported ${searchItems.length} CRM rows to CSV`);
                }}
                className="inline-flex items-center gap-1.5 h-8 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground hover:opacity-95 cursor-pointer"
              >
                <FileSpreadsheet className="size-3.5" />
                <span>Export CSV</span>
              </button>
            </>
          }
        />

        {/* Shared Multi-Axis CRM & Geo Filter Bar */}
        <CrmFilterToolbar
          filters={filters}
          locations={locationsQuery.data}
          onChange={setFilters}
          onReset={() => setFilters(DEFAULT_CRM_FILTERS)}
        />

        {(geoPulseQuery.isError || searchQuery.isError) && (
          <div className="flex items-center gap-2 rounded-2xl border border-destructive/35 bg-destructive/10 px-4 py-3 text-xs font-bold text-destructive">
            <AlertCircle className="size-4 shrink-0" />
            <span>
              Failed to synchronize live CRM telemetry from server. Click Refresh to retry.
            </span>
          </div>
        )}

        {/* 8 Tappable CRM KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {CRM_KPI_LIST.map((meta) => {
            const Icon = meta.icon;
            const tile = buildKpiTileDisplay(meta.key, pulse);
            return (
              <TappableKpiTile
                key={meta.key}
                label={meta.label}
                tone={tile.tone}
                icon={<Icon className="size-4" />}
                value={
                  <AnimatedCounter
                    value={tile.value}
                    format={meta.isCount ? "number" : "inr"}
                  />
                }
                subtext={tile.subtext}
                onClick={() => openKpiPage(meta.key)}
              />
            );
          })}
        </div>

        {/* 4 CRM Command Modules */}
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          <TabsList className="rounded-xl border border-border bg-card p-1 flex flex-wrap h-auto gap-1">
            <TabsTrigger value="directory" className="rounded-lg text-xs font-bold gap-1.5">
              <Users className="size-3.5" />
              <span>Unified Directory ({searchQuery.data?.total ?? 0})</span>
            </TabsTrigger>
            <TabsTrigger value="geo" className="rounded-lg text-xs font-bold gap-1.5">
              <MapPin className="size-3.5" />
              <span>Live Geo Map ({pulse?.geoPins.length ?? 0})</span>
            </TabsTrigger>
            <TabsTrigger value="retention" className="rounded-lg text-xs font-bold gap-1.5">
              <ShieldAlert className="size-3.5" />
              <span>Retention &amp; Leads ({retentionBadgeCount})</span>
            </TabsTrigger>
            <TabsTrigger value="leaderboard" className="rounded-lg text-xs font-bold gap-1.5">
              <Award className="size-3.5" />
              <span>Leaderboards</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="directory">
            <CrmDirectoryTab
              filters={filters}
              items={searchItems}
              total={searchQuery.data?.total ?? 0}
              isLoading={searchQuery.isLoading}
              onChangeFilters={setFilters}
              onRefresh={() => void refreshAll()}
              onOpenDossier={openDossier}
            />
          </TabsContent>

          <TabsContent value="geo">
            <CrmGeoRadarTab pulse={pulse} onOpenDossier={openDossier} />
          </TabsContent>

          <TabsContent value="retention">
            <CrmRetentionLeadsTab pulse={pulse} onOpenDossier={openDossier} />
          </TabsContent>

          <TabsContent value="leaderboard">
            <CrmLeaderboardTab
              data={leaderboardQuery.data}
              timeframe={filters.timeframe}
              geoLabel={geoLabel}
              onOpenDossier={openDossier}
            />
          </TabsContent>
        </Tabs>
      </div>
    </AdminShell>
  );
}


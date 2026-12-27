import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bike,
  Building2,
  ClipboardCheck,
  Download,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import { PageHeaderBar, TappableKpiTile } from "../components/layout/PagePrimitives";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import { RiderCohortsAndCharts } from "../components/riders/RiderCohortsAndCharts";
import { RiderDirectoryTable } from "../components/riders/RiderDirectoryTable";
import { RiderFilterToolbar } from "../components/riders/RiderFilterToolbar";
import {
  ApproveRiderDialog,
  WalletAndCodDialog,
} from "../components/riders/RiderManagementDialogs";
import { RiderRequestsHistoryBox } from "../components/riders/RiderRequestsHistoryBox";
import {
  DEFAULT_RIDERS_FILTERS,
  fetchRidersCommand,
  type RiderCommandRow,
  type RidersFilters,
} from "../api/riders";
import { onRealtimeEvent } from "../api/core/socket-client";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import {
  formatRiderInr,
  RIDERS_KPI_LIST,
  type RidersKpiKey,
} from "../lib/riders-kpis";

export const Route = createFileRoute("/riders/")({
  beforeLoad: requireAdminSession,
  head: () =>
    adminHead(
      "Riders & Own-Fleet Command Center",
      "QuickPress Captains, Partner Own-Fleet Store Staff, KYC Request History, COD Float & Rider 360°."
    ),
  component: RidersCommandPage,
});

function RidersCommandPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const rawSearch = useRouterState({
    select: (s) => (s.location.search || {}) as Record<string, any>,
  });

  // Backward-compatible redirect for ?id=<riderId> and initial tab selection
  const initialTab = (() => {
    const t = String(rawSearch["tab"] || "").trim().toLowerCase();
    if (t === "requests" || t === "history") return "requests";
    if (t === "own-fleet" || t === "own_fleet") return "own_fleet";
    return "overview";
  })();

  useEffect(() => {
    const legacyId = String(rawSearch["id"] || "").trim();
    if (legacyId) {
      void navigate({
        to: "/riders/$riderId" as any,
        params: { riderId: legacyId } as any,
        replace: true,
      });
    }
  }, [rawSearch, navigate]);

  const [filters, setFilters] = useState<RidersFilters>(() => ({
    ...DEFAULT_RIDERS_FILTERS,
    timeframe: (rawSearch["timeframe"] as RidersFilters["timeframe"]) || "all",
    dateFrom: (rawSearch["dateFrom"] as string) || "",
    dateTo: (rawSearch["dateTo"] as string) || "",
    city: (rawSearch["city"] as string) || "all",
    pincode: (rawSearch["pincode"] as string) || "all",
    fleet: (rawSearch["fleet"] as string) || "all",
    employerPartnerId: (rawSearch["employerPartnerId"] as string) || "all",
    vehicle: (rawSearch["vehicle"] as string) || "all",
    liveState: (rawSearch["liveState"] as string) || "all",
    status: (rawSearch["status"] as string) || "all",
    kycStatus: (rawSearch["kycStatus"] as string) || "all",
    q: (rawSearch["q"] as string) || "",
  }));

  const [debouncedQ, setDebouncedQ] = useState(filters.q);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(filters.q), 200);
    return () => clearTimeout(t);
  }, [filters.q]);

  const effectiveFilters = useMemo(
    () => ({ ...filters, q: debouncedQ }),
    [filters, debouncedQ]
  );

  const [activeTab, setActiveTab] = useState<"overview" | "requests" | "own_fleet">(initialTab);
  const [showComparison, setShowComparison] = useState(true);
  const [quickApproveTarget, setQuickApproveTarget] = useState<RiderCommandRow | null>(null);
  const [quickWalletTarget, setQuickWalletTarget] = useState<RiderCommandRow | null>(null);

  const commandQuery = useQuery({
    queryKey: ["admin", "riders", "command", effectiveFilters],
    queryFn: () => fetchRidersCommand(effectiveFilters),
    placeholderData: keepPreviousData,
    staleTime: 20000,
  });

  // Realtime fleet telemetry sync
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ["admin", "riders"] });
      }, 450);
    };
    const u1 = onRealtimeEvent("rider.registered", refresh);
    const u2 = onRealtimeEvent("rider.status_changed", refresh);
    const u3 = onRealtimeEvent("rider.online", refresh);
    const u4 = onRealtimeEvent("rider.offline", refresh);
    const u5 = onRealtimeEvent("admin:request_updated", refresh);
    const u6 = onRealtimeEvent("order:updated", refresh);
    return () => {
      if (t) clearTimeout(t);
      u1();
      u2();
      u3();
      u4();
      u5();
      u6();
    };
  }, [queryClient]);

  const data = commandQuery.data;
  const sm = data?.summary;
  const riders = data?.riders || [];
  const ownFleetRiders = useMemo(
    () => riders.filter((r) => String(r.riderType).toLowerCase() === "partner_own_fleet"),
    [riders]
  );

  const openKpiPage = (kpiKey: RidersKpiKey) => {
    void navigate({
      to: "/riders/kpi/$kpiKey" as any,
      params: { kpiKey } as any,
      search: {
        timeframe: filters.timeframe,
        dateFrom: filters.dateFrom || undefined,
        dateTo: filters.dateTo || undefined,
        city: filters.city !== "all" ? filters.city : undefined,
        pincode: filters.pincode !== "all" ? filters.pincode : undefined,
        fleet: filters.fleet !== "all" ? filters.fleet : undefined,
        employerPartnerId:
          filters.employerPartnerId !== "all" ? filters.employerPartnerId : undefined,
        vehicle: filters.vehicle !== "all" ? filters.vehicle : undefined,
        liveState: filters.liveState !== "all" ? filters.liveState : undefined,
        status: filters.status !== "all" ? filters.status : undefined,
        kycStatus: filters.kycStatus !== "all" ? filters.kycStatus : undefined,
        q: filters.q.trim() || undefined,
      } as any,
    });
  };

  const openRider360 = (riderId: string) => {
    void navigate({
      to: "/riders/$riderId" as any,
      params: { riderId } as any,
    });
  };

  const kpiCards: Array<{
    key: RidersKpiKey;
    value: number;
    subtext: string;
    isCount?: boolean;
    tone?: "default" | "primary" | "danger";
  }> = [
    {
      key: "total_riders",
      value: sm?.totalRiders ?? 0,
      subtext: `${sm?.captainsCount ?? 0} Captains · ${sm?.ownFleetCount ?? 0} Own-Fleet · ${sm?.onlineCount ?? 0} Online`,
      isCount: true,
    },
    {
      key: "rider_trips_completed",
      value: sm?.totalTrips ?? 0,
      subtext: `${sm?.completedTrips ?? 0} Delivered · ${sm?.totalDistanceKm ?? 0} km covered`,
      isCount: true,
    },
    {
      key: "rider_lifetime_payout",
      value: sm?.lifetimePayout ?? 0,
      subtext: `Paid ${formatRiderInr(sm?.settledPayout ?? 0)} · Due ${formatRiderInr(sm?.pendingPayout ?? 0)}`,
      tone: "primary",
    },
    {
      key: "rider_today_earnings",
      value: sm?.todayEarnings ?? 0,
      subtext: `Today ${sm?.todayTrips ?? 0} trips · COD ${formatRiderInr(sm?.codCashInHand ?? 0)}`,
      tone: "primary",
    },
    {
      key: "rider_requests_queue",
      value: sm?.requestsPending ?? 0,
      subtext: `${sm?.requestsApproved ?? 0} Approved · ${sm?.requestsRejected ?? 0} Rejected`,
      isCount: true,
    },
    {
      key: "rider_cod_sla_compliance",
      value: sm?.slaWatchCount ?? 0,
      subtext: `${sm?.codOverLimitCount ?? 0} Over COD · ${sm?.openTicketsCount ?? 0} Tkt · ${sm?.restrictedCount ?? 0} Restr.`,
      isCount: true,
      tone: (sm?.slaWatchCount ?? 0) > 0 ? "danger" : "default",
    },
  ];

  const facets = data?.facets || { cities: [], pincodes: [], employerPartners: [] };
  const pendingReqCount = (sm?.requestsPending ?? 0) + (sm?.pendingReviewCount ?? 0);

  return (
    <AdminShell
      title="Riders & Own-Fleet Command Center"
      subtitle="QuickPress Captains vs Partner Own-Fleet Store Staff, KYC approval history, COD float & Rider 360°."
    >
      <div className="space-y-5">
        <PageHeaderBar
          eyebrow="Fleet & Logistics"
          title="Riders, Captains & Partner Own-Fleet Governance"
          description="Live dispatch readiness, separated Captain vs Own-Fleet payouts, immutable KYC request history & Rider 360° controls."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-2 h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717]">
                <span className="text-[#717680]">Comparison:</span>
                <button
                  type="button"
                  onClick={() => setShowComparison((v) => !v)}
                  className="font-semibold text-[#286cf0] cursor-pointer"
                >
                  {showComparison ? "On" : "Off"}
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  void commandQuery.refetch();
                  toast.success("Fleet telemetry refreshed!");
                }}
                disabled={commandQuery.isRefetching}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <RefreshCw className={`size-3.5 ${commandQuery.isRefetching ? "animate-spin" : ""}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={() => {
                  if (riders.length === 0) {
                    toast.info("No riders in current scope to export.");
                    return;
                  }
                  exportCsvData(
                    "quickpress_riders_fleet",
                    riders.map((r) => ({
                      RiderID: r.riderId,
                      Name: r.name,
                      Phone: r.phone,
                      FleetType: r.fleetLabel,
                      EmployerStore: r.employerPartnerName || "QuickPress Network",
                      City: r.city,
                      PIN: r.pincode || "—",
                      Vehicle: r.vehicle,
                      Plate: r.plate,
                      LiveState: r.liveState,
                      Status: r.status,
                      KYC: r.kycStatus,
                      Trips: r.trips,
                      TodayEarnings: r.todayEarnings,
                      LifetimeEarnings: r.lifetimeEarnings,
                      PendingPayout: r.pendingPayout,
                      CODCashInHand: r.codCashInHand,
                      Rating: r.rating,
                    }))
                  );
                }}
                disabled={riders.length === 0}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-50 cursor-pointer"
              >
                <Download className="size-3.5" />
                Export CSV
              </button>
            </div>
          }
        />

        {/* Eyris Filter Strip */}
        <RiderFilterToolbar
          filters={filters}
          cities={facets.cities}
          pincodes={facets.pincodes}
          employerPartners={facets.employerPartners}
          onChange={setFilters}
          onReset={() => setFilters(DEFAULT_RIDERS_FILTERS)}
        />

        {/* 6 Tappable Eyris KPI Cards -> Dedicated /riders/kpi/$kpiKey Pages */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {kpiCards.map((card) => {
            const meta = RIDERS_KPI_LIST.find((m) => m.key === card.key)!;
            const Icon = meta.icon;
            return (
              <TappableKpiTile
                key={card.key}
                label={meta.shortLabel}
                icon={<Icon className="size-3.5" />}
                tone={card.tone || "default"}
                value={
                  <AnimatedCounter
                    value={card.value}
                    format={card.isCount ? "number" : "inr"}
                  />
                }
                subtext={
                  showComparison ? (
                    <>
                      <span className="truncate">{card.subtext}</span>
                      <span className="text-[#286cf0] font-semibold shrink-0">Drilldown →</span>
                    </>
                  ) : (
                    <span className="text-[#286cf0] font-semibold">Open analytics →</span>
                  )
                }
                onClick={() => openKpiPage(card.key)}
              />
            );
          })}
        </div>

        {/* Mode Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-[#e5e5e5] bg-white p-1">
            <button
              type="button"
              onClick={() => setActiveTab("overview")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                activeTab === "overview"
                  ? "bg-[#171717] text-white"
                  : "text-[#717680] hover:text-[#171717]"
              }`}
            >
              <Bike className="size-3.5" />
              Directory, Cohorts &amp; Charts ({riders.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("requests")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                activeTab === "requests"
                  ? "bg-[#171717] text-white"
                  : "text-[#717680] hover:text-[#171717]"
              }`}
            >
              <ClipboardCheck className="size-3.5" />
              Request Box &amp; Approval History
              {pendingReqCount > 0 ? (
                <span className="rounded-full bg-[#f59e0b] px-1.5 py-0.2 text-[10px] font-bold text-white">
                  {pendingReqCount}
                </span>
              ) : null}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("own_fleet")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                activeTab === "own_fleet"
                  ? "bg-[#171717] text-white"
                  : "text-[#717680] hover:text-[#171717]"
              }`}
            >
              <Building2 className="size-3.5" />
              Partner Own-Fleet Store Staff ({ownFleetRiders.length})
            </button>
          </div>
        </div>

        {activeTab === "overview" ? (
          <div className="space-y-5">
            <RiderCohortsAndCharts
              data={data}
              loading={commandQuery.isLoading}
              selectedFleet={filters.fleet}
              onSelectFleet={(fleet) => setFilters((f) => ({ ...f, fleet }))}
              onSelectVehicle={(vehicle) =>
                setFilters((f) => ({ ...f, vehicle: f.vehicle === vehicle ? "all" : vehicle }))
              }
            />
            <RiderDirectoryTable
              riders={riders}
              loading={commandQuery.isLoading}
              onOpen360={openRider360}
              onQuickApprove={(r) => setQuickApproveTarget(r)}
              onQuickWallet={(r) => setQuickWalletTarget(r)}
            />
          </div>
        ) : null}

        {activeTab === "requests" ? (
          <RiderRequestsHistoryBox onOpenRider={openRider360} />
        ) : null}

        {activeTab === "own_fleet" ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-[#e5e5e5] bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#717680]">
              <div>
                <span className="font-semibold text-[#171717]">Own-Fleet Payroll Rule:</span> Partner Store Staff are salaried by their parent laundromat store (₹0 QuickPress platform payout). Delivery &amp; pickup completions accrue 100% under the store account while OTP handovers &amp; COD cash accountability remain audited per rider.
              </div>
            </div>
            <RiderDirectoryTable
              riders={ownFleetRiders}
              loading={commandQuery.isLoading}
              onOpen360={openRider360}
              onQuickApprove={(r) => setQuickApproveTarget(r)}
              onQuickWallet={(r) => setQuickWalletTarget(r)}
            />
          </div>
        ) : null}
      </div>

      {/* Quick Action Dialogs from Directory Rows */}
      {quickApproveTarget ? (
        <ApproveRiderDialog
          riderId={quickApproveTarget.rawId || quickApproveTarget.id}
          riderName={quickApproveTarget.name}
          open={Boolean(quickApproveTarget)}
          onClose={() => setQuickApproveTarget(null)}
        />
      ) : null}

      {quickWalletTarget ? (
        <WalletAndCodDialog
          riderId={quickWalletTarget.rawId || quickWalletTarget.id}
          riderName={quickWalletTarget.name}
          currentBalance={quickWalletTarget.walletBalance}
          currentCodCash={quickWalletTarget.codCashInHand}
          open={Boolean(quickWalletTarget)}
          onClose={() => setQuickWalletTarget(null)}
        />
      ) : null}
    </AdminShell>
  );
}


import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Building2,
  FileCheck2,
  FileSpreadsheet,
  Plus,
  RefreshCw,
  Store,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import { PageHeaderBar, TappableKpiTile } from "../components/layout/PagePrimitives";
import { PartnerFilterToolbar } from "../components/partners/PartnerFilterToolbar";
import { PartnerCohortsAndCharts } from "../components/partners/PartnerCohortsAndCharts";
import { PartnerDirectoryTable } from "../components/partners/PartnerDirectoryTable";
import { PartnerRequestsHistoryBox } from "../components/partners/PartnerRequestsHistoryBox";
import {
  AddPartnerDialog,
  ApprovePartnerDialog,
  WalletAdjustDialog,
} from "../components/partners/PartnerManagementDialogs";
import { B2BPartnersBox } from "./-b2b-partners-box";
import {
  DEFAULT_PARTNERS_FILTERS,
  fetchPartnersCommand,
  type PartnerCommandRow,
  type PartnersFilters,
} from "../api/partners";
import { formatInr, PARTNERS_KPI_LIST, type PartnersKpiKey } from "../lib/partners-kpis";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import { onRealtimeEvent } from "../api/core/socket-client";

export const Route = createFileRoute("/partners/")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "Partners Command & Store 360°",
      "Filter partners by Track, GST, Fleet & Territory, audit Request Approvals & inspect Store 360° ledgers."
    ),
  component: PartnersCommandPage,
});

function PartnersCommandPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const rawSearch = useRouterState({
    select: (s) => (s.location.search || {}) as Record<string, any>,
  });

  // Backward compatibility for legacy ?id=<partnerId> URLs
  useEffect(() => {
    const legacyId = String(rawSearch["id"] || "").trim();
    if (legacyId) {
      void navigate({
        to: "/partners/$partnerId" as any,
        params: { partnerId: legacyId } as any,
        replace: true,
      });
    }
  }, [rawSearch, navigate]);

  const [filters, setFilters] = useState<PartnersFilters>(() => ({
    ...DEFAULT_PARTNERS_FILTERS,
    timeframe: (rawSearch["timeframe"] as PartnersFilters["timeframe"]) || "all",
    dateFrom: (rawSearch["dateFrom"] as string) || "",
    dateTo: (rawSearch["dateTo"] as string) || "",
    city: (rawSearch["city"] as string) || "all",
    pincode: (rawSearch["pincode"] as string) || "all",
    track: (rawSearch["track"] as string) || "all",
    gstType: (rawSearch["gstType"] as string) || "all",
    fleet: (rawSearch["fleet"] as string) || "all",
    status: (rawSearch["status"] as string) || "all",
    kycStatus: (rawSearch["kycStatus"] as string) || "all",
    q: (rawSearch["q"] as string) || "",
  }));

  const [debouncedQ, setDebouncedQ] = useState(filters.q);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(filters.q), 200);
    return () => clearTimeout(t);
  }, [filters.q]);

  const [activeView, setActiveView] = useState<"directory" | "requests" | "b2b">(() =>
    rawSearch["tab"] === "requests"
      ? "requests"
      : rawSearch["tab"] === "b2b"
      ? "b2b"
      : "directory"
  );

  const [addOpen, setAddOpen] = useState(false);
  const [quickApproveTarget, setQuickApproveTarget] = useState<PartnerCommandRow | null>(null);
  const [quickWalletTarget, setQuickWalletTarget] = useState<PartnerCommandRow | null>(null);

  const effectiveFilters = useMemo(
    () => ({ ...filters, q: debouncedQ }),
    [filters, debouncedQ]
  );

  const commandQuery = useQuery({
    queryKey: ["admin", "partners", "command", effectiveFilters],
    queryFn: () => fetchPartnersCommand(effectiveFilters),
    placeholderData: keepPreviousData,
    staleTime: 20000,
  });

  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ["admin", "partners"] });
      }, 450);
    };
    const u1 = onRealtimeEvent("partner.status_changed", refresh);
    const u2 = onRealtimeEvent("partner.online_status", refresh);
    const u3 = onRealtimeEvent("partner:approved", refresh);
    const u4 = onRealtimeEvent("admin:request_updated", refresh);
    const u5 = onRealtimeEvent("partner.registered", refresh);
    const u6 = onRealtimeEvent("partner.resubmitted", refresh);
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

  const invalidatePartners = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin", "partners"] });
  };

  const data = commandQuery.data;
  const partners = data?.partners || [];
  const kpis = data?.kpis;
  const pendingCount =
    (kpis?.partner_requests_queue.pendingRequests ?? 0) +
    (kpis?.partner_requests_queue.pendingOnboarding ?? 0);

  const openKpiPage = (kpiKey: PartnersKpiKey) => {
    void navigate({
      to: "/partners/kpi/$kpiKey" as any,
      params: { kpiKey } as any,
      search: {
        timeframe: filters.timeframe,
        dateFrom: filters.dateFrom || undefined,
        dateTo: filters.dateTo || undefined,
        city: filters.city !== "all" ? filters.city : undefined,
        pincode: filters.pincode !== "all" ? filters.pincode : undefined,
        track: filters.track !== "all" ? filters.track : undefined,
        gstType: filters.gstType !== "all" ? filters.gstType : undefined,
        fleet: filters.fleet !== "all" ? filters.fleet : undefined,
        status: filters.status !== "all" ? filters.status : undefined,
        kycStatus: filters.kycStatus !== "all" ? filters.kycStatus : undefined,
        q: filters.q.trim() || undefined,
      } as any,
    });
  };

  const openStore360 = (pid: string) => {
    void navigate({
      to: "/partners/$partnerId" as any,
      params: { partnerId: pid } as any,
    });
  };

  const kpiCards: Array<{
    key: PartnersKpiKey;
    value: number;
    subtext: string;
    isCount?: boolean;
    tone?: "default" | "primary" | "danger";
  }> = [
    {
      key: "total_partners",
      value: kpis?.total_partners.value ?? 0,
      subtext: `${kpis?.total_partners.active ?? 0} Active · ${kpis?.total_partners.online ?? 0} Live`,
      isCount: true,
    },
    {
      key: "partner_gmv",
      value: kpis?.partner_gmv.value ?? 0,
      subtext: `Comm ${formatInr(kpis?.partner_gmv.commission ?? 0)} · ${kpis?.partner_gmv.orders ?? 0} Orders`,
    },
    {
      key: "partner_lifetime_payout",
      value: kpis?.partner_lifetime_payout.value ?? 0,
      subtext: `Paid ${formatInr(kpis?.partner_lifetime_payout.settled ?? 0)} · Due ${formatInr(kpis?.partner_lifetime_payout.pendingSettlement ?? 0)}`,
      tone: "primary",
    },
    {
      key: "partner_today_earnings",
      value: kpis?.partner_today_earnings.value ?? 0,
      subtext: `Today ${kpis?.partner_today_earnings.todayOrders ?? 0} orders · GMV ${formatInr(kpis?.partner_today_earnings.todayGmv ?? 0)}`,
      tone: "primary",
    },
    {
      key: "partner_requests_queue",
      value: kpis?.partner_requests_queue.value ?? 0,
      subtext: `${kpis?.partner_requests_queue.approvedHistory ?? 0} Approved · ${kpis?.partner_requests_queue.rejectedHistory ?? 0} Rejected`,
      isCount: true,
    },
    {
      key: "partner_sla_compliance",
      value: kpis?.partner_sla_compliance.value ?? 0,
      subtext: `${kpis?.partner_sla_compliance.gstAlerts ?? 0} GST Alerts · ${kpis?.partner_sla_compliance.openComplaints ?? 0} Complaints`,
      isCount: true,
      tone: (kpis?.partner_sla_compliance.value ?? 0) > 0 ? "danger" : "default",
    },
  ];

  return (
    <AdminShell
      title="Partners Command Center & Store 360°"
      subtitle="Separated GST (Registered vs Unregistered), Track (Collab vs Independent), Fleet & Complete Approval History"
    >
      <div className="space-y-5">
        <PageHeaderBar
          eyebrow="Partner Operations"
          title="Laundromat Network, Track · GST · Fleet & Approvals"
          description="Live realized GMV, Today vs Lifetime store earnings, separated compliance cohorts & instant Store 360° control"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setAddOpen(true)}
                className="inline-flex items-center gap-1.5 h-8 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground hover:opacity-95 cursor-pointer"
              >
                <Plus className="size-3.5" />
                <span>Launch Store</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (partners.length === 0) {
                    toast.info("No partner rows to export.");
                    return;
                  }
                  exportCsvData("quickpress_partners_directory", partners);
                }}
                className="inline-flex items-center gap-1.5 h-8 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
              >
                <FileSpreadsheet className="size-3.5" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={() => void commandQuery.refetch()}
                className="inline-flex items-center justify-center h-8 rounded-xl border border-border bg-card px-2.5 text-foreground hover:bg-accent cursor-pointer"
              >
                <RefreshCw className={`size-3.5 ${commandQuery.isFetching ? "animate-spin" : ""}`} />
              </button>
            </div>
          }
        />

        {/* 6 Tappable KPI Cards */}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          {kpiCards.map((card) => {
            const meta = PARTNERS_KPI_LIST.find((m) => m.key === card.key)!;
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

        {/* Single-Line Filter Toolbar */}
        <PartnerFilterToolbar
          filters={filters}
          cities={data?.facets.cities || []}
          pincodes={data?.facets.pincodes || []}
          onChange={setFilters}
          onReset={() => setFilters(DEFAULT_PARTNERS_FILTERS)}
        />

        {commandQuery.isError ? (
          <div className="flex items-center gap-2 rounded-2xl border border-destructive/35 bg-destructive/10 px-4 py-3 text-xs font-bold text-destructive">
            <AlertCircle className="size-4 shrink-0" />
            <span>Failed to load partners dataset. Click Refresh to retry.</span>
          </div>
        ) : null}

        {/* Mode Switcher Tabs: Directory + Cohorts vs Request Box & History vs B2B */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveView("directory")}
              className={`inline-flex items-center gap-1.5 h-8.5 rounded-xl px-3.5 text-xs font-bold transition-colors cursor-pointer ${
                activeView === "directory"
                  ? "bg-primary text-primary-foreground shadow-2xs"
                  : "border border-border bg-card text-foreground hover:bg-accent"
              }`}
            >
              <Store className="size-3.5" />
              <span>Directory, Track · GST · Fleet &amp; Charts ({partners.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveView("requests")}
              className={`inline-flex items-center gap-1.5 h-8.5 rounded-xl px-3.5 text-xs font-bold transition-colors cursor-pointer ${
                activeView === "requests"
                  ? "bg-primary text-primary-foreground shadow-2xs"
                  : "border border-border bg-card text-foreground hover:bg-accent"
              }`}
            >
              <FileCheck2 className="size-3.5" />
              <span>Partner Request Box &amp; Approval History</span>
              {pendingCount > 0 ? (
                <span className="rounded-md bg-amber-500 px-1.5 py-0.5 text-[10px] font-black text-white">
                  {pendingCount}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => setActiveView("b2b")}
              className={`inline-flex items-center gap-1.5 h-8.5 rounded-xl px-3.5 text-xs font-bold transition-colors cursor-pointer ${
                activeView === "b2b"
                  ? "bg-primary text-primary-foreground shadow-2xs"
                  : "border border-border bg-card text-foreground hover:bg-accent"
              }`}
            >
              <Building2 className="size-3.5" />
              <span>B2B Bulk Partners</span>
            </button>
          </div>
        </div>

        {activeView === "requests" ? (
          <PartnerRequestsHistoryBox onSelectPartner={openStore360} />
        ) : activeView === "b2b" ? (
          <B2BPartnersBox />
        ) : (
          <div className="space-y-5">
            <PartnerCohortsAndCharts
              cohorts={data?.cohorts}
              charts={data?.charts}
              filters={filters}
              loading={commandQuery.isLoading}
              onChangeFilter={(patch) => setFilters((prev) => ({ ...prev, ...patch }))}
            />

            <PartnerDirectoryTable
              partners={partners}
              loading={commandQuery.isLoading}
              onOpenStore={openStore360}
              onQuickApprove={(p) => setQuickApproveTarget(p)}
              onQuickWallet={(p) => setQuickWalletTarget(p)}
            />
          </div>
        )}
      </div>

      {/* Quick Action Modals */}
      <AddPartnerDialog
        open={addOpen}
        cities={data?.facets.cities || []}
        onClose={() => setAddOpen(false)}
        onCreated={invalidatePartners}
      />

      <ApprovePartnerDialog
        target={
          quickApproveTarget
            ? {
                id: quickApproveTarget.id,
                name: quickApproveTarget.businessName,
                pan: quickApproveTarget.pan || "",
              }
            : null
        }
        onClose={() => setQuickApproveTarget(null)}
        onApproved={invalidatePartners}
      />

      <WalletAdjustDialog
        target={
          quickWalletTarget
            ? {
                id: quickWalletTarget.id,
                name: quickWalletTarget.businessName,
                currentBalance: quickWalletTarget.walletBalance,
              }
            : null
        }
        onClose={() => setQuickWalletTarget(null)}
        onDone={invalidatePartners}
      />
    </AdminShell>
  );
}


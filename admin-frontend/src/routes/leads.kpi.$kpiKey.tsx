import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  Download,
  ExternalLink,
  MessageSquare,
  Phone,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import {
  AdaptiveDistributionChart,
  EyrisLeadsDailyChart,
} from "../components/AdminCharts";
import { StatusPill } from "../components/AdminUI";
import { PanelCard } from "../components/layout/PagePrimitives";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import { LeadsFilterToolbar } from "../components/leads/LeadsFilterToolbar";
import {
  LeadStatusUpdateDialog,
  LeadWhatsappDialog,
} from "../components/leads/LeadsDialogs";
import {
  DEFAULT_LEADS_FILTERS,
  fetchLeadsKpiDetail,
  updateAdminLead,
  type LeadsFilters,
  type UnifiedLeadRecord,
} from "../api/leads";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import {
  formatLeadDateTime,
  formatLeadStatusLabel,
  LEAD_STATUS_OPTIONS,
  LEADS_KPI_LIST,
  mapLeadBucketToPillStatus,
  toTelUri,
  VALID_LEADS_KPI_KEYS,
  type LeadsKpiKey,
} from "../lib/leads-kpis";
import { adminRoutes } from "../navigation/admin-routes";

export const Route = createFileRoute("/leads/kpi/$kpiKey")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: () =>
    adminHead(
      "Leads KPI Analytics",
      "Deep lead conversion, Today queue, Pending SLA, Follow-up & City breakdown."
    ),
  component: LeadsKpiDetailPage,
});

function LeadsKpiDetailPage() {
  const { kpiKey } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const rawSearch = useRouterState({
    select: (s) => (s.location.search || {}) as Record<string, any>,
  });

  const safeKey: LeadsKpiKey = VALID_LEADS_KPI_KEYS.has(kpiKey)
    ? (kpiKey as LeadsKpiKey)
    : "today_leads";
  const activeMeta =
    LEADS_KPI_LIST.find((m) => m.key === safeKey) ?? LEADS_KPI_LIST[0]!;
  const ActiveIcon = activeMeta.icon;

  const filters: LeadsFilters = useMemo(
    () => ({
      ...DEFAULT_LEADS_FILTERS,
      timeframe: (rawSearch["timeframe"] as LeadsFilters["timeframe"]) || "all",
      dateFrom: (rawSearch["dateFrom"] as string) || "",
      dateTo: (rawSearch["dateTo"] as string) || "",
      category: (rawSearch["category"] as string) || "all",
      statusBucket: (rawSearch["statusBucket"] as string) || "all",
      status: (rawSearch["status"] as string) || "all",
      city: (rawSearch["city"] as string) || "all",
      assignedTo: (rawSearch["assignedTo"] as string) || "all",
      callbackOnly: rawSearch["callbackOnly"] === "true" || rawSearch["callbackOnly"] === true,
      q: (rawSearch["q"] as string) || "",
    }),
    [rawSearch]
  );

  const [tableSearch, setTableSearch] = useState(filters.q);
  const [debouncedTableSearch, setDebouncedTableSearch] = useState(filters.q);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedTableSearch(tableSearch), 200);
    return () => clearTimeout(t);
  }, [tableSearch]);

  const [distMode, setDistMode] = useState<"ring" | "bar">("ring");
  const [statusModalTarget, setStatusModalTarget] = useState<UnifiedLeadRecord | null>(null);
  const [whatsappTarget, setWhatsappTarget] = useState<UnifiedLeadRecord | null>(null);

  const syncRouteFilters = (next: LeadsFilters) => {
    void navigate({
      to: "/leads/kpi/$kpiKey" as any,
      params: { kpiKey: safeKey } as any,
      search: {
        timeframe: next.timeframe,
        dateFrom: next.dateFrom || undefined,
        dateTo: next.dateTo || undefined,
        category: next.category !== "all" ? next.category : undefined,
        statusBucket: next.statusBucket !== "all" ? next.statusBucket : undefined,
        city: next.city !== "all" ? next.city : undefined,
        callbackOnly: next.callbackOnly ? "true" : undefined,
        q: next.q.trim() || undefined,
      } as any,
    });
  };

  const switchKpi = (nextKey: LeadsKpiKey) => {
    void navigate({
      to: "/leads/kpi/$kpiKey" as any,
      params: { kpiKey: nextKey } as any,
      search: rawSearch as any,
    });
  };

  const kpiQuery = useQuery({
    queryKey: ["admin", "leads", "kpi", safeKey, filters, debouncedTableSearch],
    queryFn: () => fetchLeadsKpiDetail(safeKey, filters, debouncedTableSearch, 300),
    placeholderData: keepPreviousData,
    staleTime: 15000,
  });

  const quickStatusMut = useMutation({
    mutationFn: ({
      sourceCollection,
      id,
      status,
    }: {
      sourceCollection: string;
      id: string;
      status: string;
    }) => updateAdminLead(sourceCollection, id, { status }),
    onSuccess: (_, vars) => {
      toast.success(`Status updated to ${formatLeadStatusLabel(vars.status)}`);
      void queryClient.invalidateQueries({ queryKey: ["admin", "leads"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to update lead"),
  });

  const data = kpiQuery.data;
  const rows: UnifiedLeadRecord[] = data?.rows || [];
  const facets = data?.facets || { cities: [], staff: [], statuses: [] };

  const dailySeries = useMemo(
    () =>
      (data?.dayBreakdown || []).map((d) => ({
        date: d.date,
        total: Number(d.count || 0),
      })),
    [data?.dayBreakdown]
  );

  const cityChartData = useMemo(
    () =>
      (data?.cityBreakdown || []).map((c) => ({
        label: c.group,
        value: Number(c.count || 0),
      })),
    [data?.cityBreakdown]
  );

  return (
    <AdminShell title={`${activeMeta.label} — Leads Analytics`}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-medium text-[#717680]">
            <button
              type="button"
              onClick={() => void navigate({ to: adminRoutes.leads })}
              className="inline-flex items-center gap-1 rounded-lg border border-[#d5d7da] bg-white px-2.5 py-1.5 text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <ArrowLeft className="size-3.5" />
              <span>Inbound Leads</span>
            </button>
            <span>/</span>
            <span className="text-[#171717] font-semibold">{activeMeta.label}</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void kpiQuery.refetch()}
              disabled={kpiQuery.isFetching}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <RefreshCw className={`size-3.5 ${kpiQuery.isFetching ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => rows.length > 0 && exportCsvData(`leads_kpi_${safeKey}`, rows)}
              disabled={rows.length === 0}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5bd8] disabled:opacity-50 cursor-pointer"
            >
              <Download className="size-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* 6-KPI Switcher Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {LEADS_KPI_LIST.map((item) => {
            const Icon = item.icon;
            const active = item.key === safeKey;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => switchKpi(item.key)}
                className={`shrink-0 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-[#171717] text-white"
                    : "bg-white border border-[#e5e5e5] text-[#171717] hover:bg-[#fafafa]"
                }`}
              >
                <Icon className="size-3.5" />
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
        </div>

        <LeadsFilterToolbar
          filters={filters}
          cities={facets.cities}
          onChange={syncRouteFilters}
          onReset={() => syncRouteFilters(DEFAULT_LEADS_FILTERS)}
        />

        {kpiQuery.isError ? (
          <div className="flex items-center gap-2 rounded-lg border border-[#eb4137]/30 bg-[#eb4137]/5 px-4 py-3 text-xs font-medium text-[#eb4137]">
            <AlertCircle className="size-4 shrink-0" />
            <span>Failed to load KPI analytics. Click Refresh to retry.</span>
          </div>
        ) : null}

        {/* Hero KPI Card */}
        <div className="rounded-lg border border-[#e5e5e5] bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="flex size-10 items-center justify-center rounded-lg border border-[#e5e5e5] bg-[#fafafa] text-[#286cf0] shrink-0">
                <ActiveIcon className="size-5" />
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#717680]">
                  {data?.meta.title || activeMeta.label}
                </p>
                <p className="mt-1 text-3xl font-bold tracking-tight tabular-nums text-[#171717]">
                  <AnimatedCounter value={Number(data?.headlineValue ?? 0)} format="number" />
                </p>
                <p className="mt-1 text-xs text-[#717680]">{data?.headlineLabel || ""}</p>
              </div>
            </div>
            {data?.meta.formula ? (
              <div className="rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2.5 py-1 text-[11px] font-medium text-[#717680]">
                {data.meta.formula}
              </div>
            ) : null}
          </div>

          {(data?.subStats || []).length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-[#e5e5e5]">
              {data!.subStats.map((st, idx) => (
                <div key={idx} className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] px-3 py-2.5">
                  <p className="text-[11px] font-medium text-[#717680]">{st.label}</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#171717]">
                    {typeof st.value === "number" ? st.value.toLocaleString("en-IN") : st.value}
                  </p>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        {/* Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7">
            <PanelCard title="Daily Submission Volume">
              <EyrisLeadsDailyChart data={dailySeries} loading={kpiQuery.isLoading} />
            </PanelCard>
          </div>
          <div className="lg:col-span-5">
            <PanelCard
              title="City Distribution"
              actions={
                <div className="flex items-center rounded-lg border border-[#e5e5e5] bg-[#f5f5f5] p-0.5">
                  <button
                    type="button"
                    onClick={() => setDistMode("ring")}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                      distMode === "ring" ? "bg-white text-[#171717]" : "text-[#717680]"
                    }`}
                  >
                    Ring
                  </button>
                  <button
                    type="button"
                    onClick={() => setDistMode("bar")}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                      distMode === "bar" ? "bg-white text-[#171717]" : "text-[#717680]"
                    }`}
                  >
                    Bar
                  </button>
                </div>
              }
            >
              <AdaptiveDistributionChart
                data={cityChartData}
                loading={kpiQuery.isLoading}
                mode={distMode}
                centerLabel={activeMeta.shortLabel}
                valueFormat="number"
                heightClass="h-72"
              />
            </PanelCard>
          </div>
        </div>

        {/* Category Breakdown */}
        {(data?.summaryGroups || []).length > 0 ? (
          <PanelCard title="Category Breakdown">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {data!.summaryGroups.map((g, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3 flex items-center justify-between gap-2"
                >
                  <span className="text-xs font-medium text-[#171717] truncate">{g.group}</span>
                  <span className="text-sm font-bold tabular-nums text-[#286cf0]">{g.count}</span>
                </div>
              ))}
            </div>
          </PanelCard>
        ) : null}

        {/* Full Leads Table */}
        <PanelCard
          title={`Matching Leads (${rows.length})`}
          actions={
            <div className="relative w-64">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
              <input
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                placeholder="Filter rows..."
                className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white pl-8 pr-3 text-xs text-[#171717]"
              />
            </div>
          }
        >
          {rows.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#717680]">
              No matching leads for this KPI metric.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#e5e5e5] bg-white">
              <table className="table-default">
                <thead>
                  <tr>
                    <th>Lead ID &amp; Date</th>
                    <th>Submitter</th>
                    <th>Category</th>
                    <th>Summary</th>
                    <th>Status</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((lead) => {
                    const tel = toTelUri(lead.phone);
                    return (
                      <tr
                        key={`${lead.sourceCollection}-${lead.id}`}
                        onClick={() =>
                          void navigate({
                            to: "/leads/$sourceCollection/$leadId" as any,
                            params: {
                              sourceCollection: lead.sourceCollection,
                              leadId: lead.id,
                            } as any,
                          })
                        }
                        className="cursor-pointer"
                      >
                        <td className="whitespace-nowrap">
                          <span className="font-mono font-semibold text-[#171717] block">
                            {lead.id}
                          </span>
                          <span className="text-[11px] text-[#717680]">
                            {formatLeadDateTime(lead.createdAt)}
                          </span>
                        </td>
                        <td>
                          <p className="font-semibold text-[#171717]">{lead.fullName}</p>
                          <p className="text-[11px] text-[#717680]">
                            {lead.phone || lead.email || "—"} {lead.city ? `· ${lead.city}` : ""}
                          </p>
                        </td>
                        <td>{lead.categoryLabel}</td>
                        <td className="max-w-xs truncate text-[#717680]">
                          {lead.previewSummary || lead.subject || "—"}
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center gap-2">
                            <StatusPill
                              status={mapLeadBucketToPillStatus(lead.statusBucket)}
                              value={formatLeadStatusLabel(lead.status)}
                            />
                            <select
                              value={lead.status}
                              onChange={(e) =>
                                quickStatusMut.mutate({
                                  sourceCollection: lead.sourceCollection,
                                  id: lead.id,
                                  status: e.target.value,
                                })
                              }
                              className="h-7 rounded-md border border-[#d5d7da] bg-white px-2 text-[11px] font-medium text-[#171717] cursor-pointer"
                            >
                              {LEAD_STATUS_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        </td>
                        <td className="text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-1.5">
                            {tel ? (
                              <a
                                href={tel}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#d5d7da] bg-white text-[#00a85b] hover:bg-[#fafafa]"
                              >
                                <Phone className="size-3.5" />
                              </a>
                            ) : null}
                            {lead.phone ? (
                              <button
                                type="button"
                                onClick={() => setWhatsappTarget(lead)}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#d5d7da] bg-white text-[#00a85b] hover:bg-[#fafafa] cursor-pointer"
                              >
                                <MessageSquare className="size-3.5" />
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => setStatusModalTarget(lead)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#d5d7da] bg-white text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                            >
                              <SlidersHorizontal className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void navigate({
                                  to: "/leads/$sourceCollection/$leadId" as any,
                                  params: {
                                    sourceCollection: lead.sourceCollection,
                                    leadId: lead.id,
                                  } as any,
                                })
                              }
                              className="inline-flex items-center gap-1 h-8 rounded-lg bg-[#286cf0] px-2.5 text-xs font-medium text-white hover:bg-[#1e5bd8] cursor-pointer"
                            >
                              <span>360°</span>
                              <ExternalLink className="size-3" />
                            </button>
                          </div>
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

      <LeadStatusUpdateDialog
        lead={statusModalTarget}
        staffOptions={facets.staff}
        onClose={() => setStatusModalTarget(null)}
      />
      <LeadWhatsappDialog
        lead={whatsappTarget}
        onClose={() => setWhatsappTarget(null)}
      />
    </AdminShell>
  );
}


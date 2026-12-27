import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Copy,
  Cookie,
  Download,
  ExternalLink,
  Inbox,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import {
  AdaptiveDistributionChart,
  EyrisLeadsDailyChart,
} from "../components/AdminCharts";
import { StatusPill } from "../components/AdminUI";
import {
  PageHeaderBar,
  PanelCard,
  TappableKpiTile,
} from "../components/layout/PagePrimitives";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import { LeadsFilterToolbar } from "../components/leads/LeadsFilterToolbar";
import {
  CreateManualLeadDialog,
  LeadStatusUpdateDialog,
  LeadWhatsappDialog,
} from "../components/leads/LeadsDialogs";
import {
  DEFAULT_LEADS_FILTERS,
  deleteAdminLead,
  fetchAdminCookieConsents,
  fetchLeadsCommand,
  updateAdminLead,
  type LeadsFilters,
  type UnifiedLeadRecord,
} from "../api/leads";
import { onRealtimeEvent } from "../api/core/socket-client";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import {
  formatLeadDateTime,
  formatLeadStatusLabel,
  LEAD_CATEGORY_META,
  LEAD_STATUS_OPTIONS,
  LEADS_KPI_LIST,
  mapLeadBucketToPillStatus,
  toTelUri,
  type LeadsKpiKey,
} from "../lib/leads-kpis";

export const Route = createFileRoute("/leads/")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: () =>
    adminHead(
      "Inbound Leads & Consent Desk",
      "Real-time website forms, Today/Pending/Success lead pipeline, status tracking, Lead 360° & DPDP cookie consents."
    ),
  component: LeadsCommandPage,
});

function LeadsCommandPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const rawSearch = useRouterState({
    select: (s) => (s.location.search || {}) as Record<string, any>,
  });

  const [filters, setFilters] = useState<LeadsFilters>(() => ({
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

  const [activeTab, setActiveTab] = useState<
    "all" | "today" | "pending" | "in_progress" | "success" | "cookies"
  >(() => {
    const tb = String(rawSearch["tab"] || "").toLowerCase();
    if (
      tb === "today" ||
      tb === "pending" ||
      tb === "in_progress" ||
      tb === "success" ||
      tb === "cookies"
    ) {
      return tb;
    }
    return "all";
  });

  const [distMode, setDistMode] = useState<"ring" | "bar">("ring");
  const [distMetric, setDistMetric] = useState<"category" | "status" | "city">("category");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [statusModalTarget, setStatusModalTarget] = useState<UnifiedLeadRecord | null>(null);
  const [whatsappTarget, setWhatsappTarget] = useState<UnifiedLeadRecord | null>(null);

  const effectiveCommandFilters = useMemo<LeadsFilters>(() => {
    if (activeTab === "cookies" || activeTab === "all") return effectiveFilters;
    return {
      ...effectiveFilters,
      statusBucket: activeTab,
    };
  }, [effectiveFilters, activeTab]);

  const commandQuery = useQuery({
    queryKey: ["admin", "leads", "command", effectiveCommandFilters],
    queryFn: () => fetchLeadsCommand(effectiveCommandFilters),
    placeholderData: keepPreviousData,
    staleTime: 15000,
    refetchInterval: 20000,
  });

  const cookieQuery = useQuery({
    queryKey: ["admin", "cookie-consents"],
    queryFn: fetchAdminCookieConsents,
    enabled: activeTab === "cookies",
    staleTime: 30000,
  });

  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ["admin", "leads"] });
      }, 350);
    };
    const u1 = onRealtimeEvent("lead:updated", refresh);
    return () => {
      if (t) clearTimeout(t);
      u1();
    };
  }, [queryClient]);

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
      void queryClient.invalidateQueries({ queryKey: ["admin", "unified-leads"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to update lead status"),
  });

  const deleteMut = useMutation({
    mutationFn: ({ sourceCollection, id }: { sourceCollection: string; id: string }) =>
      deleteAdminLead(sourceCollection, id),
    onSuccess: (_, vars) => {
      toast.success(`Removed lead ${vars.id}`);
      void queryClient.invalidateQueries({ queryKey: ["admin", "leads"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "unified-leads"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to delete lead"),
  });

  const data = commandQuery.data;
  const sm = data?.summary;
  const items = data?.items || [];
  const categoryCounts = data?.categoryCounts || {};
  const facets = data?.facets || { cities: [], staff: [], statuses: [] };

  const distributionData = useMemo(() => {
    if (!data?.charts) return [];
    if (distMetric === "status") return data.charts.statusBreakdown || [];
    if (distMetric === "city") return data.charts.cityDistribution || [];
    return data.charts.categoryDistribution || [];
  }, [data?.charts, distMetric]);

  const kpiValueMap: Record<LeadsKpiKey, { value: number; sub: string; badge?: string; tone?: "default" | "primary" | "warning" | "danger" }> = {
    today_leads: {
      value: sm?.todayLeadsCount ?? 0,
      sub: `${sm?.todayCallbacksCount ?? 0} Callbacks · ${sm?.todaySuccessCount ?? 0} Success`,
      badge: data?.todayIst || "Today",
      tone: "primary",
    },
    total_leads: {
      value: sm?.totalLeads ?? 0,
      sub: `Supply & B2B ${sm?.supplyB2bCount ?? 0}`,
      badge: `${sm?.allTimeTotal ?? 0} All-Time`,
    },
    pending_leads: {
      value: sm?.pendingCount ?? 0,
      sub: `${sm?.callbackCount ?? 0} Callbacks waiting`,
      tone: (sm?.pendingCount ?? 0) > 0 ? "warning" : "default",
    },
    in_progress_leads: {
      value: sm?.inProgressCount ?? 0,
      sub: "Contacted / Review / Trial",
    },
    success_leads: {
      value: sm?.successCount ?? 0,
      sub: `Conversion ${sm?.conversionRate ?? 0}%`,
      tone: "primary",
    },
    rejected_closed: {
      value: sm?.closedCount ?? 0,
      sub: "Closed / Dismissed / Rejected",
      tone: (sm?.closedCount ?? 0) > 0 ? "danger" : "default",
    },
  };

  const openKpiPage = (kpiKey: LeadsKpiKey) => {
    void navigate({
      to: "/leads/kpi/$kpiKey" as any,
      params: { kpiKey } as any,
      search: {
        timeframe: filters.timeframe,
        dateFrom: filters.dateFrom || undefined,
        dateTo: filters.dateTo || undefined,
        category: filters.category !== "all" ? filters.category : undefined,
        statusBucket: filters.statusBucket !== "all" ? filters.statusBucket : undefined,
        city: filters.city !== "all" ? filters.city : undefined,
        q: filters.q.trim() || undefined,
      } as any,
    });
  };

  const openLead360 = (lead: UnifiedLeadRecord) => {
    void navigate({
      to: "/leads/$sourceCollection/$leadId" as any,
      params: {
        sourceCollection: lead.sourceCollection,
        leadId: lead.id,
      } as any,
    });
  };

  const handleCopyContact = (id: string, text: string, label: string) => {
    if (!text) return;
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(id);
      toast.success(`${label} copied`);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    });
  };

  const cookieConsents = cookieQuery.data?.consents || [];
  const cookieSummary = cookieQuery.data?.summary || {
    total: sm?.cookieConsentsTotal ?? 0,
    acceptedAll: 0,
    rejectedNonEssential: 0,
    customPreferences: 0,
    analyticsOptInRate: sm?.cookieOptInRate ?? 0,
  };

  return (
    <AdminShell title="Inbound Leads & Consent Desk">
      <div className="space-y-5">
        <PageHeaderBar
          title="Inbound Leads & Pipeline"
          {...(data?.todayIst ? { dateLabel: `Today (IST): ${data.todayIst}` } : {})}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5bd8] cursor-pointer"
              >
                <Plus className="size-3.5" />
                <span>Add Lead</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  items.length > 0 &&
                  exportCsvData(
                    `quickpress_leads_${activeTab}`,
                    items.map((l) => ({
                      id: l.id,
                      sourceCollection: l.sourceCollection,
                      category: l.categoryLabel,
                      fullName: l.fullName,
                      phone: l.phone,
                      email: l.email,
                      city: l.city,
                      status: l.status,
                      stage: l.statusBucket,
                      priority: l.priority,
                      assignedTo: l.assignedToName,
                      subject: l.subject,
                      createdAt: l.createdAt,
                    }))
                  )
                }
                disabled={items.length === 0}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-50 cursor-pointer"
              >
                <Download className="size-3.5" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void commandQuery.refetch();
                  if (activeTab === "cookies") void cookieQuery.refetch();
                }}
                disabled={commandQuery.isFetching || cookieQuery.isFetching}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <RefreshCw
                  className={`size-3.5 ${
                    commandQuery.isFetching || cookieQuery.isFetching ? "animate-spin" : ""
                  }`}
                />
                <span>Refresh</span>
              </button>
            </div>
          }
        />

        <LeadsFilterToolbar
          filters={filters}
          cities={facets.cities}
          onChange={setFilters}
          onReset={() => {
            setFilters(DEFAULT_LEADS_FILTERS);
            setActiveTab("all");
          }}
        />

        {/* 6 Tappable Eyris KPI Tiles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {LEADS_KPI_LIST.map((kpi) => {
            const Icon = kpi.icon;
            const m = kpiValueMap[kpi.key];
            return (
              <TappableKpiTile
                key={kpi.key}
                label={kpi.shortLabel}
                value={<AnimatedCounter value={m.value} format="number" />}
                subtext={m.sub}
                {...(m.badge
                  ? {
                      badge: (
                        <span className="rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2 py-0.5 text-[11px] font-medium text-[#717680]">
                          {m.badge}
                        </span>
                      ),
                    }
                  : {})}
                icon={<Icon className="size-4" />}
                tone={m.tone ?? "default"}
                onClick={() => openKpiPage(kpi.key)}
              />
            );
          })}
        </div>

        {/* Analytics Charts Row */}
        {activeTab !== "cookies" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7">
              <PanelCard title="Daily Leads, Pending & Success Trend">
                <EyrisLeadsDailyChart
                  data={data?.charts?.dailyTrend}
                  loading={commandQuery.isLoading}
                />
              </PanelCard>
            </div>
            <div className="lg:col-span-5">
              <PanelCard
                title="Lead Mix Breakdown"
                actions={
                  <div className="flex items-center gap-1.5">
                    <div className="flex items-center rounded-lg border border-[#e5e5e5] bg-[#f5f5f5] p-0.5">
                      {(["category", "status", "city"] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setDistMetric(m)}
                          className={`rounded-md px-2 py-0.5 text-[11px] font-medium capitalize cursor-pointer ${
                            distMetric === m ? "bg-white text-[#171717]" : "text-[#717680]"
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center rounded-lg border border-[#e5e5e5] bg-[#f5f5f5] p-0.5">
                      {(["ring", "bar"] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setDistMode(mode)}
                          className={`rounded-md px-2 py-0.5 text-[11px] font-medium capitalize cursor-pointer ${
                            distMode === mode ? "bg-white text-[#171717]" : "text-[#717680]"
                          }`}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>
                  </div>
                }
              >
                <AdaptiveDistributionChart
                  data={distributionData}
                  loading={commandQuery.isLoading}
                  mode={distMode}
                  centerLabel="Leads"
                  valueFormat="number"
                  heightClass="h-72"
                />
              </PanelCard>
            </div>
          </div>
        )}

        {/* Pipeline Tabs + Cookies Tab */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {[
              { id: "all" as const, label: "All Leads", count: sm?.allTimeTotal ?? items.length },
              { id: "today" as const, label: "Today", count: sm?.todayLeadsCount ?? 0 },
              { id: "pending" as const, label: "Pending", count: sm?.pendingCount ?? 0 },
              { id: "in_progress" as const, label: "In Follow-Up", count: sm?.inProgressCount ?? 0 },
              { id: "success" as const, label: "Success", count: sm?.successCount ?? 0 },
              { id: "cookies" as const, label: "Cookie Consents", count: sm?.cookieConsentsTotal ?? 0 },
            ].map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`shrink-0 inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? "bg-[#171717] text-white"
                      : "bg-white border border-[#e5e5e5] text-[#171717] hover:bg-[#fafafa]"
                  }`}
                >
                  <span>{t.label}</span>
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[11px] tabular-nums ${
                      active ? "bg-white/20 text-white" : "bg-[#f5f5f5] text-[#717680]"
                    }`}
                  >
                    {t.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Category Pills & Leads Directory */}
        {activeTab !== "cookies" ? (
          <PanelCard
            title={`Inbound Leads Directory (${items.length})`}
            actions={
              <div className="flex flex-wrap items-center gap-1.5">
                {LEAD_CATEGORY_META.filter(
                  (c) => c.id === "all" || (categoryCounts[c.id] || 0) > 0 || filters.category === c.id
                ).map((cat) => {
                  const count =
                    cat.id === "all" ? sm?.allTimeTotal ?? 0 : categoryCounts[cat.id] || 0;
                  const active = filters.category === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setFilters({ ...filters, category: cat.id })}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? "border-[#286cf0] bg-[#eff4ff] text-[#286cf0]"
                          : "border-[#e5e5e5] bg-white text-[#717680] hover:text-[#171717]"
                      }`}
                    >
                      <span>{cat.label}</span>
                      <span className="tabular-nums font-semibold">{count}</span>
                    </button>
                  );
                })}
              </div>
            }
          >
            {commandQuery.isLoading ? (
              <div className="space-y-2.5 py-6">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="h-14 rounded-lg bg-[#f5f5f5] animate-pulse" />
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="py-14 text-center space-y-2">
                <Inbox className="size-8 text-[#717680] mx-auto" />
                <p className="text-sm font-semibold text-[#171717]">
                  No inbound leads match current filters
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[#e5e5e5] bg-white">
                <table className="table-default">
                  <thead>
                    <tr>
                      <th>Lead ID &amp; Date</th>
                      <th>Contact / Submitter</th>
                      <th>Category &amp; Source</th>
                      <th>Inquiry Summary</th>
                      <th>Status Update</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((lead) => {
                      const rowTel = toTelUri(lead.phone);
                      return (
                        <tr
                          key={`${lead.sourceCollection}-${lead.id}`}
                          onClick={() => openLead360(lead)}
                          className="cursor-pointer"
                        >
                          <td className="whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-semibold text-[#171717]">
                                {lead.id}
                              </span>
                              {lead.isToday ? (
                                <span className="rounded bg-[#eff4ff] px-1.5 py-0.5 text-[10px] font-semibold text-[#286cf0]">
                                  Today
                                </span>
                              ) : null}
                            </div>
                            <p className="text-[11px] text-[#717680] mt-0.5">
                              {formatLeadDateTime(lead.createdAt)}
                            </p>
                          </td>

                          <td className="min-w-[200px]">
                            <p className="font-semibold text-[#171717]">{lead.fullName}</p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#717680]">
                              {lead.phone ? (
                                <span className="inline-flex items-center gap-1 font-mono">
                                  <Phone className="size-3 text-[#00a85b]" />
                                  {lead.phone}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleCopyContact(`${lead.id}-ph`, lead.phone, "Phone");
                                    }}
                                    className="hover:text-[#171717] cursor-pointer"
                                    title="Copy phone"
                                  >
                                    {copiedId === `${lead.id}-ph` ? (
                                      <Check className="size-3 text-[#00a85b]" />
                                    ) : (
                                      <Copy className="size-3" />
                                    )}
                                  </button>
                                </span>
                              ) : null}
                              {lead.email ? (
                                <span className="inline-flex items-center gap-1 truncate max-w-[180px]">
                                  <Mail className="size-3" />
                                  {lead.email}
                                </span>
                              ) : null}
                              {lead.city ? (
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="size-3" />
                                  {lead.city}
                                </span>
                              ) : null}
                            </div>
                          </td>

                          <td className="whitespace-nowrap">
                            <span className="inline-flex items-center rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2.5 py-0.5 text-[11px] font-semibold text-[#171717]">
                              {lead.categoryLabel}
                            </span>
                            <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[#717680]">
                              <span>{lead.subCategory || lead.sourceCollection}</span>
                              {lead.isConsultation ? (
                                <span className="rounded bg-amber-50 border border-amber-200 px-1.5 py-0.2 text-[10px] font-semibold text-amber-800">
                                  Callback
                                </span>
                              ) : null}
                            </div>
                          </td>

                          <td className="max-w-xs">
                            <p className="text-xs font-medium text-[#171717] line-clamp-2">
                              {lead.previewSummary || lead.subject || lead.message || "—"}
                            </p>
                            {lead.assignedToName ? (
                              <p className="text-[11px] text-[#717680] mt-0.5">
                                Owner: {lead.assignedToName}
                              </p>
                            ) : null}
                          </td>

                          <td
                            className="whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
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
                                aria-label="Change lead status"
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

                          <td
                            className="text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1.5">
                              {rowTel ? (
                                <a
                                  href={rowTel}
                                  title={`Call ${lead.phone}`}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#d5d7da] bg-white text-[#171717] hover:bg-[#fafafa]"
                                >
                                  <Phone className="size-3.5 text-[#00a85b]" />
                                </a>
                              ) : null}
                              {lead.phone ? (
                                <button
                                  type="button"
                                  onClick={() => setWhatsappTarget(lead)}
                                  title="Send WhatsApp"
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#d5d7da] bg-white text-[#00a85b] hover:bg-[#fafafa] cursor-pointer"
                                >
                                  <MessageSquare className="size-3.5" />
                                </button>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => setStatusModalTarget(lead)}
                                title="Edit status, owner & notes"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#d5d7da] bg-white text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                              >
                                <SlidersHorizontal className="size-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openLead360(lead)}
                                className="inline-flex items-center gap-1 h-8 rounded-lg bg-[#286cf0] px-2.5 text-xs font-medium text-white hover:bg-[#1e5bd8] cursor-pointer"
                              >
                                <span>360°</span>
                                <ExternalLink className="size-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (window.confirm(`Delete lead ${lead.id} (${lead.fullName})?`)) {
                                    deleteMut.mutate({
                                      sourceCollection: lead.sourceCollection,
                                      id: lead.id,
                                    });
                                  }
                                }}
                                title="Delete lead"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#d5d7da] bg-white text-[#eb4137] hover:bg-[#eb4137]/5 cursor-pointer"
                              >
                                <Trash2 className="size-3.5" />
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
        ) : (
          <PanelCard title={`DPDP Cookie Consent Preferences (${cookieSummary.total})`}>
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3.5">
                  <p className="text-[11px] font-medium text-[#717680]">Accepted All</p>
                  <p className="mt-1 text-xl font-bold text-[#00a85b] tabular-nums">
                    {cookieSummary.acceptedAll}
                  </p>
                </div>
                <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3.5">
                  <p className="text-[11px] font-medium text-[#717680]">Custom Saved</p>
                  <p className="mt-1 text-xl font-bold text-[#171717] tabular-nums">
                    {cookieSummary.customPreferences}
                  </p>
                </div>
                <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3.5">
                  <p className="text-[11px] font-medium text-[#717680]">Rejected Optional</p>
                  <p className="mt-1 text-xl font-bold text-[#171717] tabular-nums">
                    {cookieSummary.rejectedNonEssential}
                  </p>
                </div>
                <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3.5">
                  <p className="text-[11px] font-medium text-[#717680]">Analytics Opt-In</p>
                  <p className="mt-1 text-xl font-bold text-[#286cf0] tabular-nums">
                    {cookieSummary.analyticsOptInRate}%
                  </p>
                </div>
              </div>

              {cookieConsents.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <Cookie className="size-8 text-[#717680] mx-auto" />
                  <p className="text-sm font-semibold text-[#171717]">
                    No cookie consent records logged
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[#e5e5e5] bg-white">
                  <table className="table-default">
                    <thead>
                      <tr>
                        <th>Consent ID</th>
                        <th>Choice</th>
                        <th>Essential</th>
                        <th>Functional</th>
                        <th>Analytics</th>
                        <th>Source Path</th>
                        <th>Timestamp</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cookieConsents.map((item) => (
                        <tr key={item.id}>
                          <td className="font-mono font-semibold text-[#171717]">{item.id}</td>
                          <td>
                            <StatusPill status={item.consentStatus} />
                          </td>
                          <td className="font-semibold text-[#00a85b]">Active</td>
                          <td className="font-semibold">
                            {item.functional ? (
                              <span className="text-[#00a85b]">Granted</span>
                            ) : (
                              <span className="text-[#717680]">Denied</span>
                            )}
                          </td>
                          <td className="font-semibold">
                            {item.analytics ? (
                              <span className="text-[#00a85b]">Granted</span>
                            ) : (
                              <span className="text-[#717680]">Denied</span>
                            )}
                          </td>
                          <td className="font-mono text-[#717680]">{item.sourceUrl || "/"}</td>
                          <td className="text-[#717680] whitespace-nowrap">
                            {formatLeadDateTime(item.createdAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </PanelCard>
        )}
      </div>

      <CreateManualLeadDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        staffOptions={facets.staff}
      />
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


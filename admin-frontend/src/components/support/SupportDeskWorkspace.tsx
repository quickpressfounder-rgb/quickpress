import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Inbox,
  IndianRupee,
  LifeBuoy,
  MessageSquare,
  Phone,
  Plus,
  RefreshCw,
  Scale,
  ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";

import { joinRoom, onRealtimeEvent } from "@/api/core/socket-client";
import { Button } from "@/shared/ui/button";
import { AdminShell } from "../AdminShell";
import { StatusPill } from "../AdminUI";
import {
  AdaptiveDistributionChart,
  EyrisSupportDailyChart,
} from "../AdminCharts";
import {
  PageHeaderBar,
  PanelCard,
  TappableKpiTile,
} from "../layout/PagePrimitives";
import { AnimatedCounter } from "../ui/AnimatedCounter";
import {
  DEFAULT_SUPPORT_FILTERS,
  fetchAdminFraudReports,
  fetchSupportDeskCommand,
  promoteFraudToLegalTicket,
  toTicket,
  type AdminFraudReport,
  type SupportFilters,
  type Ticket,
} from "@/api/support";
import {
  formatSupportDateTime,
  getSupportDeskMeta,
  SUPPORT_DESKS,
  type SupportDeskKey,
  type SupportKpiKey,
} from "@/lib/support-desks";
import { exportCsvData } from "@/lib/crm-pdf-export";
import { SupportFilterToolbar } from "./SupportFilterToolbar";
import { CreateSupportCaseDialog } from "./SupportDialogs";

type DeskTabDef = {
  id: string;
  label: string;
};

const STANDARD_DESK_TABS: DeskTabDef[] = [
  { id: "all", label: "All Queries" },
  { id: "today", label: "Today (IST)" },
  { id: "pending", label: "Pending Queue" },
  { id: "solved", label: "Solved" },
  { id: "escalated", label: "Escalated" },
];

const LEGAL_DESK_TABS: DeskTabDef[] = [
  { id: "all", label: "All Legal Dockets" },
  { id: "fraud", label: "Fraud & Vigilance" },
  { id: "dpdp", label: "DPDP & Privacy" },
  { id: "grievance", label: "Grievance & Compliance" },
  { id: "solved", label: "Solved" },
];

const PRIORITY_BADGE: Record<string, string> = {
  Urgent: "border-[#eb4137]/35 bg-[#eb4137]/10 text-[#b42318]",
  High: "border-amber-300 bg-amber-50 text-amber-800",
  Medium: "border-[#286cf0]/25 bg-[#286cf0]/10 text-[#286cf0]",
  Low: "border-[#e5e5e5] bg-[#fafafa] text-[#717680]",
};

export function SupportDeskWorkspace({ desk }: { desk: SupportDeskKey }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const deskMeta = getSupportDeskMeta(desk);

  const [filters, setFilters] = useState<SupportFilters>(DEFAULT_SUPPORT_FILTERS);
  const [distMode, setDistMode] = useState<"ring" | "bar">("ring");
  const [newCaseOpen, setNewCaseOpen] = useState(false);
  const [promotingFraudId, setPromotingFraudId] = useState<string | null>(null);

  // Reset per-desk filters (tab/category) whenever user switches desk routes
  useEffect(() => {
    setFilters(DEFAULT_SUPPORT_FILTERS);
  }, [desk]);

  const queryKey = ["admin-support-desk", desk, filters] as const;

  const {
    data,
    isLoading,
    isFetching,
    refetch,
  } = useQuery({
    queryKey,
    queryFn: () => fetchSupportDeskCommand(desk, filters),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });

  // Load unpromoted fraud reports only on Legal Desk -> Fraud tab for instant intake
  const showFraudIntake = desk === "legal" && (filters.tab === "fraud" || filters.tab === "all");
  const { data: rawFraudReports = [] } = useQuery<AdminFraudReport[]>({
    queryKey: ["admin-fraud-reports-intake", desk],
    queryFn: () => fetchAdminFraudReports(),
    enabled: showFraudIntake,
    staleTime: 30_000,
  });

  // Real-time Socket.IO sync on admin room
  useEffect(() => {
    const leave = joinRoom("admins");
    const invalidateDesk = () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-support-desk"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-support-kpi"] });
    };
    const u1 = onRealtimeEvent("admin:support_message", invalidateDesk);
    const u2 = onRealtimeEvent("admin:support_ticket_created", invalidateDesk);
    const u3 = onRealtimeEvent("admin:support_ticket_updated", invalidateDesk);
    return () => {
      u1();
      u2();
      u3();
      leave();
    };
  }, [queryClient]);

  const rows: Ticket[] = useMemo(
    () => (data?.items ?? []).map(toTicket),
    [data?.items]
  );

  const tabs = desk === "legal" ? LEGAL_DESK_TABS : STANDARD_DESK_TABS;
  const summary = data?.summary;
  const deskCounts = data?.deskCounts ?? {};

  const existingFraudIds = useMemo(() => {
    const ids = new Set<string>();
    for (const row of rows) {
      if (row.fraudReportId) ids.add(row.fraudReportId);
      if (row.id.startsWith("fraud_")) ids.add(row.id.replace(/^fraud_/, ""));
    }
    return ids;
  }, [rows]);

  const unpromotedFraud = useMemo(
    () => rawFraudReports.filter((fr) => !existingFraudIds.has(fr.id)),
    [rawFraudReports, existingFraudIds]
  );

  const openKpiPage = (kpiKey: SupportKpiKey) => {
    void navigate({
      to: "/support/$desk/kpi/$kpiKey",
      params: { desk, kpiKey },
    });
  };

  const openTicketChat = (ticketId: string) => {
    void navigate({
      to: "/support/ticket/$ticketId",
      params: { ticketId },
    });
  };

  const handleExportCsv = () => {
    if (!rows.length) {
      toast.info("No queries match the active filters.");
      return;
    }
    exportCsvData(
      `support_${desk}_${data?.todayIst || "snapshot"}`,
      rows.map((r) => ({
        TicketNumber: r.ticketNumber,
        Desk: r.role,
        Subject: r.subject,
        Category: r.category,
        Status: r.status,
        Priority: r.priority,
        RaisedBy: r.raisedBy,
        Phone: r.phone,
        City: r.city || "",
        RefOrder: r.refOrder || "",
        Assignee: r.assignee,
        CompensationINR: r.compensationAmount ?? 0,
        CreatedAt: r.createdAt,
        Updated: r.updated,
      }))
    );
    toast.success(`Exported ${rows.length} ${deskMeta.shortLabel} dockets.`);
  };

  const handlePromoteFraud = async (reportId: string) => {
    setPromotingFraudId(reportId);
    try {
      const ticket = await promoteFraudToLegalTicket(reportId);
      toast.success(`Opened Legal Docket ${ticket.ticketNumber || ""}`);
      await queryClient.invalidateQueries({ queryKey: ["admin-support-desk"] });
      if (ticket._id || ticket.id) {
        openTicketChat(ticket._id || ticket.id || "");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to open legal docket");
    } finally {
      setPromotingFraudId(null);
    }
  };

  return (
    <AdminShell
      title={deskMeta.label}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
            disabled={isFetching}
            className="h-8 border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
          >
            <RefreshCw className={`size-3.5 mr-1.5 ${isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            className="h-8 border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
          >
            <Download className="size-3.5 mr-1.5" />
            Export CSV
          </Button>
          <Button
            size="sm"
            onClick={() => setNewCaseOpen(true)}
            className="h-8 bg-[#286cf0] hover:bg-[#1e58cc] text-white text-xs font-medium"
          >
            <Plus className="size-3.5 mr-1.5" />
            New Docket
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <PageHeaderBar
          eyebrow="Support Operations Desk"
          title={deskMeta.label}
          dateLabel={`IST Operations Window · ${data?.todayIst || "Today"} · ${summary?.allTimeDeskTotal ?? 0} All-Time Dockets`}
        />

        {/* 4-Desk Fast Switcher Strip */}
        <div className="flex flex-wrap items-center gap-2">
          {SUPPORT_DESKS.map((item) => {
            const Icon = item.icon;
            const active = item.key === desk;
            const counts = deskCounts[item.key] || { total: 0, pending: 0, today: 0 };
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => void navigate({ to: "/support/$desk", params: { desk: item.key } })}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? "border-[#286cf0] bg-[#286cf0] text-white shadow-xs"
                    : "border-[#e5e5e5] bg-white text-[#171717] hover:bg-[#fafafa]"
                }`}
              >
                <Icon className="size-3.5 shrink-0" />
                <span>{item.shortLabel}</span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                    active
                      ? "bg-white/20 text-white"
                      : counts.pending > 0
                      ? "bg-amber-50 text-amber-800 border border-amber-200"
                      : "bg-[#f5f5f5] text-[#717680]"
                  }`}
                >
                  {counts.pending} open / {counts.total}
                </span>
              </button>
            );
          })}
        </div>

        {/* Single-line Eyris Filter Toolbar */}
        <SupportFilterToolbar
          filters={filters}
          categories={
            data?.facets?.categories && data.facets.categories.length > 0
              ? data.facets.categories
              : deskMeta.categories
          }
          cities={data?.facets?.cities ?? []}
          onChange={setFilters}
          onReset={() => setFilters(DEFAULT_SUPPORT_FILTERS)}
        />

        {/* 6 Tappable Eyris KPI Cards -> Dedicated KPI Drilldown Page */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
          <TappableKpiTile
            label="Today Queries (IST)"
            value={<AnimatedCounter value={summary?.todayQueries ?? 0} format="number" />}
            icon={<LifeBuoy className="size-4" />}
            subtext={
              <>
                <span>Arrived today</span>
                <ArrowUpRight className="size-3.5 text-[#717680]" />
              </>
            }
            onClick={() => openKpiPage("today_queries")}
          />
          <TappableKpiTile
            label="Pending Queue"
            value={<AnimatedCounter value={summary?.pendingQueries ?? 0} format="number" />}
            icon={<Clock className="size-4" />}
            tone={(summary?.pendingQueries ?? 0) > 0 ? "warning" : "default"}
            subtext={
              <>
                <span>Open & in progress</span>
                <ArrowUpRight className="size-3.5 text-[#717680]" />
              </>
            }
            onClick={() => openKpiPage("pending_queries")}
          />
          <TappableKpiTile
            label="Solved Queries"
            value={<AnimatedCounter value={summary?.solvedQueries ?? 0} format="number" />}
            icon={<CheckCircle2 className="size-4" />}
            subtext={
              <>
                <span>Rate {summary?.resolutionRate ?? 100}%</span>
                <ArrowUpRight className="size-3.5 text-[#717680]" />
              </>
            }
            onClick={() => openKpiPage("solved_queries")}
          />
          <TappableKpiTile
            label="Escalated / Urgent"
            value={<AnimatedCounter value={summary?.escalatedQueries ?? 0} format="number" />}
            icon={<AlertTriangle className="size-4" />}
            tone={(summary?.escalatedQueries ?? 0) > 0 ? "danger" : "default"}
            subtext={
              <>
                <span>Priority response</span>
                <ArrowUpRight className="size-3.5 text-[#717680]" />
              </>
            }
            onClick={() => openKpiPage("escalated_queries")}
          />
          <TappableKpiTile
            label="Filtered Queries"
            value={<AnimatedCounter value={summary?.totalQueries ?? 0} format="number" />}
            icon={<Inbox className="size-4" />}
            subtext={
              <>
                <span>All-time: {summary?.allTimeDeskTotal ?? 0}</span>
                <ArrowUpRight className="size-3.5 text-[#717680]" />
              </>
            }
            onClick={() => openKpiPage("total_queries")}
          />
          {desk === "legal" ? (
            <TappableKpiTile
              label="Legal Resolution SLA"
              value={<AnimatedCounter value={summary?.resolutionRate ?? 100} format="percent" />}
              icon={<Scale className="size-4" />}
              subtext={
                <>
                  <span>
                    Fraud {summary?.fraudCount ?? 0} · DPDP {summary?.dpdpCount ?? 0}
                  </span>
                  <ArrowUpRight className="size-3.5 text-[#717680]" />
                </>
              }
              onClick={() => openKpiPage("compensation_or_sla")}
            />
          ) : (
            <TappableKpiTile
              label="Wallet Credits"
              value={<AnimatedCounter value={summary?.totalCompensation ?? 0} format="inr" />}
              icon={<IndianRupee className="size-4" />}
              subtext={
                <>
                  <span>Goodwill issued</span>
                  <ArrowUpRight className="size-3.5 text-[#717680]" />
                </>
              }
              onClick={() => openKpiPage("compensation_or_sla")}
            />
          )}
        </div>

        {/* Analytics Charts Row */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div className="xl:col-span-7">
            <PanelCard
              title="Daily Incoming vs Solved Trend"
              icon={<MessageSquare className="size-4" />}
            >
              <EyrisSupportDailyChart
                data={data?.charts?.dailySeries}
                loading={isLoading}
              />
            </PanelCard>
          </div>
          <div className="xl:col-span-5">
            <PanelCard
              title="Query Category Distribution"
              actions={
                <div className="inline-flex rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-0.5 text-[11px] font-medium">
                  <button
                    type="button"
                    onClick={() => setDistMode("ring")}
                    className={`px-2 py-1 rounded-md cursor-pointer transition-colors ${
                      distMode === "ring"
                        ? "bg-white text-[#171717] shadow-2xs"
                        : "text-[#717680]"
                    }`}
                  >
                    Ring
                  </button>
                  <button
                    type="button"
                    onClick={() => setDistMode("bar")}
                    className={`px-2 py-1 rounded-md cursor-pointer transition-colors ${
                      distMode === "bar"
                        ? "bg-white text-[#171717] shadow-2xs"
                        : "text-[#717680]"
                    }`}
                  >
                    Bar
                  </button>
                </div>
              }
            >
              <AdaptiveDistributionChart
                data={data?.charts?.categoryDistribution}
                loading={isLoading}
                mode={distMode}
                centerLabel="Queries"
                valueFormat="number"
                heightClass="h-60"
              />
            </PanelCard>
          </div>
        </div>

        {/* Query Directory + Inside-Desk Workspace Tabs */}
        <PanelCard
          title={`${deskMeta.label} Queue (${rows.length})`}
          icon={<deskMeta.icon className="size-4" />}
          actions={
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-1">
              {tabs.map((tab) => {
                const active = filters.tab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilters((prev) => ({ ...prev, tab: tab.id }))}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? "bg-white text-[#286cf0] border border-[#e5e5e5] shadow-2xs"
                        : "text-[#717680] hover:text-[#171717]"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          }
        >
          {isLoading ? (
            <div className="space-y-2.5">
              {Array.from({ length: 5 }).map((_, idx) => (
                <div key={idx} className="h-12 w-full rounded-lg bg-[#f5f5f5] animate-pulse" />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#e5e5e5] bg-[#fafafa] py-12 text-center">
              <Inbox className="mx-auto size-7 text-[#a4a7ae]" />
              <p className="mt-2 text-sm font-medium text-[#171717]">
                No queries match this view
              </p>
              <button
                type="button"
                onClick={() => setFilters(DEFAULT_SUPPORT_FILTERS)}
                className="mt-2 text-xs font-medium text-[#286cf0] hover:underline cursor-pointer"
              >
                Reset desk filters
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="table-default">
                <thead>
                  <tr>
                    <th>Docket</th>
                    <th>Query & Latest Reply</th>
                    <th>Requester & Contact</th>
                    <th>Category</th>
                    <th>Order / Ref</th>
                    <th>Priority</th>
                    <th>Status</th>
                    <th>Updated</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((ticket) => (
                    <tr
                      key={ticket.id}
                      onClick={() => openTicketChat(ticket.id)}
                      className="cursor-pointer transition-colors hover:bg-[#fafafa]"
                    >
                      <td>
                        <div className="font-semibold text-[#286cf0] tabular-nums">
                          {ticket.ticketNumber}
                        </div>
                        <div className="text-[11px] text-[#717680] tabular-nums">
                          {ticket.messagesCount ?? 0} msgs
                        </div>
                      </td>
                      <td className="max-w-[280px]">
                        <div className="font-medium text-[#171717] truncate">
                          {ticket.subject}
                        </div>
                        <div className="text-xs text-[#717680] truncate">
                          {ticket.lastMessage || ticket.description || "Open chat thread"}
                        </div>
                      </td>
                      <td>
                        <div className="font-medium text-[#171717]">{ticket.raisedBy}</div>
                        <div className="flex items-center gap-1.5 text-xs text-[#717680]">
                          <Phone className="size-3" />
                          <span className="tabular-nums">{ticket.phone}</span>
                          {ticket.city ? <span>· {ticket.city}</span> : null}
                        </div>
                      </td>
                      <td>
                        <span className="inline-flex rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2 py-0.5 text-xs font-medium text-[#171717]">
                          {ticket.category}
                        </span>
                      </td>
                      <td className="tabular-nums">
                        {ticket.refOrder && ticket.refOrder !== "—" ? (
                          <div>
                            <div className="font-medium text-[#171717]">{ticket.refOrder}</div>
                            {ticket.orderStatus ? (
                              <div className="text-[11px] text-[#717680]">
                                {ticket.orderStatus}
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-[#717680]">—</span>
                        )}
                      </td>
                      <td>
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            PRIORITY_BADGE[ticket.priority] ?? PRIORITY_BADGE["Medium"]
                          }`}
                        >
                          {ticket.priority}
                        </span>
                      </td>
                      <td>
                        <StatusPill status={ticket.status} />
                      </td>
                      <td className="text-xs text-[#717680] tabular-nums whitespace-nowrap">
                        {formatSupportDateTime(ticket.updated)}
                      </td>
                      <td className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={(e) => {
                            e.stopPropagation();
                            openTicketChat(ticket.id);
                          }}
                          className="h-7 border-[#d5d7da] bg-white text-xs font-medium text-[#171717] hover:border-[#286cf0] hover:text-[#286cf0]"
                        >
                          Open Chat
                          <ExternalLink className="size-3 ml-1" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </PanelCard>

        {/* Unpromoted Public Fraud Reports Intake (Legal Support Desk only) */}
        {desk === "legal" && unpromotedFraud.length > 0 ? (
          <PanelCard
            title={`Public Scam / Fraud Submissions (${unpromotedFraud.length})`}
            icon={<ShieldAlert className="size-4 text-[#eb4137]" />}
          >
            <div className="overflow-x-auto">
              <table className="table-default">
                <thead>
                  <tr>
                    <th>Reporter</th>
                    <th>Scam Category</th>
                    <th>Suspect Handle</th>
                    <th>Incident Date</th>
                    <th>Summary</th>
                    <th className="text-right">Promote</th>
                  </tr>
                </thead>
                <tbody>
                  {unpromotedFraud.map((report) => (
                    <tr key={report.id}>
                      <td>
                        <div className="font-medium text-[#171717]">
                          {report.reporterName}
                        </div>
                        <div className="text-xs text-[#717680] tabular-nums">
                          {report.reporterPhone}
                        </div>
                      </td>
                      <td>
                        <span className="inline-flex rounded-md border border-[#eb4137]/25 bg-[#eb4137]/10 px-2 py-0.5 text-xs font-medium text-[#b42318]">
                          {report.scamCategory}
                        </span>
                      </td>
                      <td className="text-xs text-[#171717]">{report.suspectInfo || "—"}</td>
                      <td className="text-xs text-[#717680] tabular-nums">
                        {report.incidentDate || report.createdAt?.slice(0, 10) || "—"}
                      </td>
                      <td className="max-w-[260px] text-xs text-[#717680] truncate">
                        {report.description}
                      </td>
                      <td className="text-right">
                        <Button
                          size="sm"
                          disabled={promotingFraudId === report.id}
                          onClick={() => void handlePromoteFraud(report.id)}
                          className="h-7 bg-[#286cf0] hover:bg-[#1e58cc] text-white text-xs font-medium"
                        >
                          {promotingFraudId === report.id ? "Opening..." : "Open Legal Chat"}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </PanelCard>
        ) : null}
      </div>

      <CreateSupportCaseDialog
        open={newCaseOpen}
        desk={desk}
        onClose={() => setNewCaseOpen(false)}
        onCreated={(createdTicketId) => openTicketChat(createdTicketId)}
      />
    </AdminShell>
  );
}


import { useState } from "react";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Download,
  ExternalLink,
  Inbox,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import { AdminShell } from "../components/AdminShell";
import { StatusPill } from "../components/AdminUI";
import { PageHeaderBar, PanelCard } from "../components/layout/PagePrimitives";
import { SupportFilterToolbar } from "../components/support/SupportFilterToolbar";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import {
  DEFAULT_SUPPORT_FILTERS,
  fetchSupportDeskKpiDetail,
  toTicket,
  type SupportFilters,
} from "../api/support";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import {
  formatSupportDateTime,
  getSupportDeskMeta,
  SUPPORT_KPI_LIST,
  VALID_SUPPORT_DESKS,
  VALID_SUPPORT_KPI_KEYS,
  type SupportDeskKey,
  type SupportKpiKey,
} from "../lib/support-desks";

export const Route = createFileRoute("/support/$desk/kpi/$kpiKey")({
  beforeLoad: ({ params }) => {
    requireAdminSession();
    if (!VALID_SUPPORT_DESKS.has(String(params.desk || "").toLowerCase())) {
      throw redirect({ to: "/support/$desk", params: { desk: "customer" } });
    }
    if (!VALID_SUPPORT_KPI_KEYS.has(String(params.kpiKey || "").toLowerCase())) {
      throw redirect({
        to: "/support/$desk",
        params: { desk: String(params.desk) as SupportDeskKey },
      });
    }
  },
  ssr: false,
  head: ({ params }) => {
    const deskMeta = getSupportDeskMeta(params.desk);
    const kpiMeta =
      SUPPORT_KPI_LIST.find((k) => k.key === params.kpiKey) ?? SUPPORT_KPI_LIST[0]!;
    return adminHead(
      `${deskMeta.label} · ${kpiMeta.label}`,
      `${deskMeta.label} KPI deep drilldown`
    );
  },
  component: SupportDeskKpiPage,
});

function SupportDeskKpiPage() {
  const { desk, kpiKey } = Route.useParams();
  const navigate = useNavigate();
  const safeDesk = (VALID_SUPPORT_DESKS.has(desk) ? desk : "customer") as SupportDeskKey;
  const safeKpi = (VALID_SUPPORT_KPI_KEYS.has(kpiKey)
    ? kpiKey
    : "today_queries") as SupportKpiKey;
  const deskMeta = getSupportDeskMeta(safeDesk);

  const [filters, setFilters] = useState<SupportFilters>(DEFAULT_SUPPORT_FILTERS);

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["admin-support-kpi", safeDesk, safeKpi, filters],
    queryFn: () => fetchSupportDeskKpiDetail(safeDesk, safeKpi, filters),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });

  const rows = (data?.rows ?? []).map(toTicket);

  const handleExport = () => {
    if (!rows.length) {
      toast.info("No rows in this KPI slice.");
      return;
    }
    exportCsvData(
      `support_${safeDesk}_${safeKpi}_${data?.todayIst || "kpi"}`,
      rows.map((r) => ({
        TicketNumber: r.ticketNumber,
        Subject: r.subject,
        Category: r.category,
        Status: r.status,
        Priority: r.priority,
        RaisedBy: r.raisedBy,
        Phone: r.phone,
        City: r.city || "",
        CompensationINR: r.compensationAmount ?? 0,
        CreatedAt: r.createdAt,
        Updated: r.updated,
      }))
    );
    toast.success(`Exported ${rows.length} KPI rows.`);
  };

  return (
    <AdminShell
      title={`${deskMeta.label} · ${data?.meta?.title || safeKpi}`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              void navigate({ to: "/support/$desk", params: { desk: safeDesk } })
            }
            className="h-8 border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
          >
            <ArrowLeft className="size-3.5 mr-1.5" />
            Back to {deskMeta.shortLabel}
          </Button>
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
            onClick={handleExport}
            className="h-8 border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
          >
            <Download className="size-3.5 mr-1.5" />
            Export CSV
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <PageHeaderBar
          eyebrow={`${deskMeta.label} · KPI Drilldown`}
          title={data?.meta?.title || "KPI Drilldown"}
          dateLabel={data?.meta?.formula || `IST Date: ${data?.todayIst || "—"}`}
        />

        {/* Quick KPI Tab Switcher */}
        <div className="flex flex-wrap items-center gap-1.5">
          {SUPPORT_KPI_LIST.map((item) => {
            const active = item.key === safeKpi;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() =>
                  void navigate({
                    to: "/support/$desk/kpi/$kpiKey",
                    params: { desk: safeDesk, kpiKey: item.key },
                  })
                }
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? "border-[#286cf0] bg-[#286cf0] text-white"
                    : "border-[#e5e5e5] bg-white text-[#171717] hover:bg-[#fafafa]"
                }`}
              >
                {item.shortLabel}
              </button>
            );
          })}
        </div>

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

        {/* Headline + Sub-Stats */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="rounded-lg border border-[#e5e5e5] bg-white p-4">
            <div className="text-xs font-medium text-[#717680]">
              {data?.headlineLabel || "Metric Headline"}
            </div>
            <div className="mt-1.5 text-2xl font-semibold text-[#171717] tabular-nums">
              <AnimatedCounter
                value={data?.headlineValue ?? 0}
                format={
                  data?.isPercentHeadline
                    ? "percent"
                    : data?.isCountHeadline
                    ? "number"
                    : "inr"
                }
              />
            </div>
          </div>
          {(data?.subStats ?? []).slice(0, 3).map((stat) => (
            <div
              key={stat.label}
              className="rounded-lg border border-[#e5e5e5] bg-white p-4"
            >
              <div className="text-xs font-medium text-[#717680]">{stat.label}</div>
              <div className="mt-1.5 text-xl font-semibold text-[#171717] tabular-nums">
                {stat.value}
              </div>
            </div>
          ))}
        </div>

        {/* Breakdown Grid: Status Groups + Category Breakdown */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <PanelCard title="Status Breakdown">
            <div className="overflow-x-auto">
              <table className="table-default">
                <thead>
                  <tr>
                    <th>Status Group</th>
                    <th className="text-right">Dockets</th>
                    <th className="text-right">Credits (₹)</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.summaryGroups ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={3} className="text-center text-xs text-[#717680] py-6">
                        No status breakdown available.
                      </td>
                    </tr>
                  ) : (
                    (data?.summaryGroups ?? []).map((grp) => (
                      <tr key={grp.group}>
                        <td className="font-medium text-[#171717]">{grp.group}</td>
                        <td className="text-right tabular-nums">{grp.count}</td>
                        <td className="text-right tabular-nums">
                          ₹{Number(grp.amount || 0).toLocaleString("en-IN")}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </PanelCard>

          <PanelCard title="Category Breakdown">
            <div className="overflow-x-auto">
              <table className="table-default">
                <thead>
                  <tr>
                    <th>Category</th>
                    <th className="text-right">Dockets</th>
                    <th className="text-right">Credits (₹)</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.categoryBreakdown ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={3} className="text-center text-xs text-[#717680] py-6">
                        No category breakdown available.
                      </td>
                    </tr>
                  ) : (
                    (data?.categoryBreakdown ?? []).map((grp) => (
                      <tr key={grp.group}>
                        <td className="font-medium text-[#171717]">{grp.group}</td>
                        <td className="text-right tabular-nums">{grp.count}</td>
                        <td className="text-right tabular-nums">
                          ₹{Number(grp.amount || 0).toLocaleString("en-IN")}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </PanelCard>
        </div>

        {/* Underlying Matching Dockets */}
        <PanelCard title={`Underlying Queries (${rows.length})`} icon={<Inbox className="size-4" />}>
          {isLoading ? (
            <div className="h-40 rounded-lg bg-[#f5f5f5] animate-pulse" />
          ) : rows.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#717680]">
              No matching support dockets in this KPI drilldown.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="table-default">
                <thead>
                  <tr>
                    <th>Docket</th>
                    <th>Subject</th>
                    <th>Requester</th>
                    <th>Category</th>
                    <th>Priority</th>
                    <th>Status</th>
                    <th>Credits</th>
                    <th>Updated</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((ticket) => (
                    <tr
                      key={ticket.id}
                      onClick={() =>
                        void navigate({
                          to: "/support/ticket/$ticketId",
                          params: { ticketId: ticket.id },
                        })
                      }
                      className="cursor-pointer hover:bg-[#fafafa]"
                    >
                      <td className="font-semibold text-[#286cf0] tabular-nums">
                        {ticket.ticketNumber}
                      </td>
                      <td className="max-w-[260px] truncate font-medium text-[#171717]">
                        {ticket.subject}
                      </td>
                      <td>
                        <div className="font-medium text-[#171717]">{ticket.raisedBy}</div>
                        <div className="text-xs text-[#717680] tabular-nums">{ticket.phone}</div>
                      </td>
                      <td className="text-xs text-[#171717]">{ticket.category}</td>
                      <td className="text-xs font-medium text-[#171717]">{ticket.priority}</td>
                      <td>
                        <StatusPill status={ticket.status} />
                      </td>
                      <td className="tabular-nums text-xs">
                        ₹{Number(ticket.compensationAmount || 0).toLocaleString("en-IN")}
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
                            void navigate({
                              to: "/support/ticket/$ticketId",
                              params: { ticketId: ticket.id },
                            });
                          }}
                          className="h-7 border-[#d5d7da] bg-white text-xs"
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
      </div>
    </AdminShell>
  );
}


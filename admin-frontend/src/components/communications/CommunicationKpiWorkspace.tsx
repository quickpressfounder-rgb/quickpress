import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowLeft, Download, RefreshCw } from "lucide-react";

import { AdminShell } from "../AdminShell";
import { StatusPill } from "../AdminUI";
import {
  PageHeaderBar,
  PanelCard,
  ScopedFilterBar,
} from "../layout/PagePrimitives";
import { AnimatedCounter } from "../ui/AnimatedCounter";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { fetchCommunicationKpiDetail } from "@/api/communications";
import { exportCsvData } from "@/lib/crm-pdf-export";
import {
  COMMUNICATION_KPI_LIST,
  getCommunicationRoleMeta,
  type CommunicationRoleKey,
} from "@/lib/communication-desks";

export function CommunicationKpiWorkspace({
  role,
  kpiKey,
}: {
  role: CommunicationRoleKey;
  kpiKey: string;
}) {
  const navigate = useNavigate();
  const meta = getCommunicationRoleMeta(role);

  const [timeframe, setTimeframe] = useState("all");
  const [city, setCity] = useState("all");
  const [segment, setSegment] = useState("all");
  const [q, setQ] = useState("");

  const kpiQuery = useQuery({
    queryKey: ["admin", "comms-kpi", role, kpiKey, timeframe, city, segment, q],
    queryFn: () =>
      fetchCommunicationKpiDetail(role, kpiKey, {
        timeframe,
        city,
        segment,
        q,
      }),
    placeholderData: keepPreviousData,
  });

  const data = kpiQuery.data;
  const rows = data?.rows ?? [];
  const cities = data?.facets?.cities ?? [];
  const isProfileList = kpiKey === "reachable_profiles";

  return (
    <AdminShell
      title={`${meta.shortLabel} · ${data?.meta?.title || "Metric"}`}
      subtitle={data?.meta?.formula || "Role-scoped delivery tracker & analytics"}
    >
      <div className="space-y-5 pb-10">
        <PageHeaderBar
          eyebrow={`${meta.shortLabel.toUpperCase()} METRIC`}
          title={data?.meta?.title || "Communication Metric"}
          dateLabel={data?.todayIst ? `IST ${data.todayIst}` : ""}
          actions={
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  navigate({
                    to: "/notifications/$role",
                    params: { role },
                  })
                }
                className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]"
              >
                <ArrowLeft className="size-3.5 mr-1.5" />
                Back to {meta.shortLabel}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={rows.length === 0}
                onClick={() => exportCsvData(`${role}_${kpiKey}`, rows)}
                className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]"
              >
                <Download className="size-3.5 mr-1.5" />
                Export CSV
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => kpiQuery.refetch()}
                className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]"
              >
                <RefreshCw className={`size-3.5 ${kpiQuery.isFetching ? "animate-spin" : ""}`} />
              </Button>
            </div>
          }
        />

        {/* KPI Switcher */}
        <div className="flex flex-wrap gap-1.5">
          {COMMUNICATION_KPI_LIST.map((pill) => {
            const active = kpiKey === pill.key;
            return (
              <button
                key={pill.key}
                type="button"
                onClick={() =>
                  navigate({
                    to: "/notifications/$role/kpi/$kpiKey",
                    params: { role, kpiKey: pill.key },
                  })
                }
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                  active
                    ? "border-[#286cf0] bg-[#286cf0] text-white"
                    : "border-[#e5e5e5] bg-white text-[#717680] hover:text-[#171717]"
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        {/* Single-line Filters */}
        <ScopedFilterBar
          singleLine
          showReset={timeframe !== "all" || city !== "all" || segment !== "all" || q.trim() !== ""}
          onReset={() => {
            setTimeframe("all");
            setCity("all");
            setSegment("all");
            setQ("");
          }}
        >
          <Select value={timeframe} onValueChange={setTimeframe}>
            <SelectTrigger className="h-8 w-[124px] border-[#d5d7da] bg-white text-xs text-[#171717]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Time</SelectItem>
              <SelectItem value="today">Today (IST)</SelectItem>
              <SelectItem value="7d">Last 7 Days</SelectItem>
              <SelectItem value="30d">Last 30 Days</SelectItem>
            </SelectContent>
          </Select>

          <Select value={segment} onValueChange={setSegment}>
            <SelectTrigger className="h-8 w-[160px] border-[#d5d7da] bg-white text-xs text-[#171717]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {meta.segmentOptions.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={city} onValueChange={setCity}>
            <SelectTrigger className="h-8 w-[128px] border-[#d5d7da] bg-white text-xs text-[#171717]">
              <SelectValue placeholder="All Cities" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Cities</SelectItem>
              {cities.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter records..."
            className="h-8 min-w-[180px] flex-1 border-[#d5d7da] bg-white text-xs"
          />
        </ScopedFilterBar>

        {/* Headline KPI Card */}
        <div className="rounded-xl border border-[#e5e5e5] bg-white p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#717680]">
              {data?.meta?.title || "Metric"}
            </p>
            <div className="mt-1 text-3xl font-bold text-[#171717] tabular-nums">
              <AnimatedCounter
                value={Number(data?.headlineValue ?? 0)}
                format={data?.isCountHeadline === false ? "percent" : "number"}
              />
            </div>
            <p className="mt-1 text-xs text-[#717680]">{data?.meta?.formula}</p>
          </div>
          <div className="text-right text-xs text-[#717680]">
            <p>
              Scope: <strong className="text-[#171717]">{meta.shortLabel} Only</strong>
            </p>
            <p>
              Matching Rows: <strong className="text-[#171717]">{rows.length}</strong>
            </p>
          </div>
        </div>

        {/* Breakdown Table */}
        <PanelCard title={`Breakdown (${rows.length})`}>
          <div className="overflow-x-auto">
            {isProfileList ? (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#e5e5e5] text-[11px] font-medium text-[#717680]">
                  <tr>
                    <th className="py-2.5 pr-4">Name</th>
                    <th className="py-2.5 pr-4">Phone</th>
                    <th className="py-2.5 pr-4">Email</th>
                    <th className="py-2.5 pr-4">City / PIN</th>
                    <th className="py-2.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5]">
                  {rows.map((r: Record<string, any>) => (
                    <tr key={r["id"]} className="hover:bg-[#fafafa]">
                      <td className="py-2.5 pr-4 font-semibold text-[#171717]">{r["name"]}</td>
                      <td className="py-2.5 pr-4 font-mono text-[11px]">{r["phone"] || "—"}</td>
                      <td className="py-2.5 pr-4 text-[11px] text-[#717680]">{r["email"] || "—"}</td>
                      <td className="py-2.5 pr-4 text-[11px]">
                        {r["city"] || "—"} {r["pincode"] ? `(${r["pincode"]})` : ""}
                      </td>
                      <td className="py-2.5 text-right">
                        <StatusPill value={r["status"] || "Active"} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#e5e5e5] text-[11px] font-medium text-[#717680]">
                  <tr>
                    <th className="py-2.5 pr-4">Channel</th>
                    <th className="py-2.5 pr-4">Recipient / Area</th>
                    <th className="py-2.5 pr-4">Title / Message</th>
                    <th className="py-2.5 pr-4">Delivered / Failed</th>
                    <th className="py-2.5 pr-4">Sent By</th>
                    <th className="py-2.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5]">
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-[#717680]">
                        No records match this metric filter.
                      </td>
                    </tr>
                  ) : (
                    rows.map((r: Record<string, any>) => (
                      <tr key={`${r["channel"]}-${r["id"]}`} className="hover:bg-[#fafafa]">
                        <td className="py-2.5 pr-4 uppercase font-semibold text-[11px]">
                          {r["channel"]}
                        </td>
                        <td className="py-2.5 pr-4 text-[11px] font-medium text-[#171717]">
                          {r["targetSummary"]}
                        </td>
                        <td className="py-2.5 pr-4 max-w-xs">
                          <p className="font-semibold text-[#171717] truncate">{r["title"]}</p>
                          <p className="text-[11px] text-[#717680] truncate">{r["messagePreview"]}</p>
                        </td>
                        <td className="py-2.5 pr-4 tabular-nums">
                          <span className="font-semibold text-[#048a4c]">{r["deliveredCount"] ?? 0}</span>
                          {(r["failedCount"] ?? 0) > 0 ? (
                            <span className="ml-1 text-[#eb4137]">/ {r["failedCount"]} fail</span>
                          ) : null}
                        </td>
                        <td className="py-2.5 pr-4 text-[11px]">
                          {r["sentByName"] || "Admin"}
                        </td>
                        <td className="py-2.5 text-right">
                          <StatusPill value={r["status"] || "Sent"} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        </PanelCard>
      </div>
    </AdminShell>
  );
}


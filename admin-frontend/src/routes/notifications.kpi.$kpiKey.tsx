import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Download,
  History,
  MapPin,
  RefreshCw,
} from "lucide-react";

import { AdminShell } from "../components/AdminShell";
import { StatusPill } from "../components/AdminUI";
import {
  PanelCard,
  PageHeaderBar,
  ScopedFilterBar,
} from "../components/layout/PagePrimitives";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { fetchNotificationsKpiDetail } from "../api/notifications";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/notifications/kpi/$kpiKey")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: () =>
    adminHead(
      "Notification KPI Drilldown",
      "Campaign attribution, target segments and sender activity breakdown."
    ),
  component: NotificationsKpiDrilldownPage,
});

const KPI_PILLS = [
  { key: "today_sent", label: "Today Dispatched" },
  { key: "customer_messages", label: "Customer Messages" },
  { key: "partner_messages", label: "Partner Messages" },
  { key: "rider_messages", label: "Rider / Captain Alerts" },
  { key: "offers_announcements", label: "Offers & Announcements" },
  { key: "delivery_health", label: "Delivery Health" },
];

function NotificationsKpiDrilldownPage() {
  const navigate = useNavigate();
  const { kpiKey } = Route.useParams();

  const [timeframe, setTimeframe] = useState("all");
  const [audience, setAudience] = useState("all");
  const [city, setCity] = useState("all");
  const [q, setQ] = useState("");

  const kpiQuery = useQuery({
    queryKey: ["admin", "notifications-kpi", kpiKey, timeframe, audience, city, q],
    queryFn: () =>
      fetchNotificationsKpiDetail(kpiKey, {
        timeframe,
        audience,
        city,
        q,
      }),
    placeholderData: keepPreviousData,
  });

  const data = kpiQuery.data;
  const rows = data?.rows ?? [];
  const activityLogs = data?.activityLogs ?? [];
  const areaStats = data?.areaStats ?? [];
  const cities = data?.facets?.cities ?? [];

  return (
    <AdminShell
      title={data?.meta?.title || "Notification KPI Breakdown"}
      subtitle={data?.meta?.formula || "End-to-end notification attribution"}
    >
      <div className="space-y-6 pb-10">
        <PageHeaderBar
          eyebrow="NOTIFICATION ANALYTICS"
          title={data?.meta?.title || "Notification KPI Drilldown"}
          dateLabel={data?.todayIst ? `IST ${data.todayIst}` : ""}
          actions={
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => navigate({ to: "/notifications" })}
                className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]"
              >
                <ArrowLeft className="size-3.5 mr-1.5" />
                Back to Notifications
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => exportCsvData(`notifications_${kpiKey}`, rows)}
                disabled={rows.length === 0}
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

        {/* Quick KPI Switcher */}
        <div className="flex flex-wrap gap-1.5">
          {KPI_PILLS.map((pill) => {
            const active = kpiKey === pill.key;
            return (
              <button
                key={pill.key}
                type="button"
                onClick={() =>
                  navigate({
                    to: "/notifications/kpi/$kpiKey",
                    params: { kpiKey: pill.key },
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

        {/* Single-line Scoped Filters */}
        <ScopedFilterBar
          singleLine
          showReset={timeframe !== "all" || audience !== "all" || city !== "all" || q.trim() !== ""}
          onReset={() => {
            setTimeframe("all");
            setAudience("all");
            setCity("all");
            setQ("");
          }}
        >
          <Select value={timeframe} onValueChange={setTimeframe}>
            <SelectTrigger className="h-8 w-[128px] border-[#d5d7da] bg-white text-xs text-[#171717]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Time</SelectItem>
              <SelectItem value="today">Today (IST)</SelectItem>
              <SelectItem value="7d">Last 7 Days</SelectItem>
              <SelectItem value="30d">Last 30 Days</SelectItem>
            </SelectContent>
          </Select>

          <Select value={audience} onValueChange={setAudience}>
            <SelectTrigger className="h-8 w-[140px] border-[#d5d7da] bg-white text-xs text-[#171717]">
              <SelectValue placeholder="Audience" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Audiences</SelectItem>
              <SelectItem value="customer">Customers</SelectItem>
              <SelectItem value="partner">Partners</SelectItem>
              <SelectItem value="rider">Riders / Captains</SelectItem>
            </SelectContent>
          </Select>

          <Select value={city} onValueChange={setCity}>
            <SelectTrigger className="h-8 w-[140px] border-[#d5d7da] bg-white text-xs text-[#171717]">
              <SelectValue placeholder="City" />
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
            placeholder="Filter matching campaigns..."
            className="h-8 min-w-[200px] flex-1 border-[#d5d7da] bg-white text-xs"
          />
        </ScopedFilterBar>

        {/* Hero KPI Summary Card */}
        <div className="rounded-xl border border-[#e5e5e5] bg-white p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#717680]">
              {data?.meta?.title || "Metric Value"}
            </p>
            <div className="mt-1 text-3xl font-bold text-[#171717] tabular-nums">
              <AnimatedCounter
                value={Number(data?.headlineValue ?? 0)}
                format={data?.isCountHeadline === false ? "percent" : "number"}
              />
            </div>
            <p className="mt-1 text-xs text-[#717680]">
              {data?.meta?.formula || "Filtered directly across live campaigns and omni-channel logs"}
            </p>
          </div>
          <div className="text-right text-xs text-[#717680]">
            <p>
              Matched Campaigns: <strong className="text-[#171717]">{rows.length}</strong>
            </p>
            <p>
              Active Cities: <strong className="text-[#171717]">{areaStats.length}</strong>
            </p>
          </div>
        </div>

        {/* Campaigns Table */}
        <PanelCard title={`Matching Campaigns (${rows.length})`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#e5e5e5] text-[11px] font-medium text-[#717680]">
                <tr>
                  <th className="py-2.5 pr-4">Campaign &amp; Message</th>
                  <th className="py-2.5 pr-4">Audience &amp; Area</th>
                  <th className="py-2.5 pr-4">Category &amp; Channel</th>
                  <th className="py-2.5 pr-4">Sent By Admin</th>
                  <th className="py-2.5 pr-4">Sent Count</th>
                  <th className="py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e5e5e5]">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#717680]">
                      No campaigns recorded for this KPI filter.
                    </td>
                  </tr>
                ) : (
                  rows.map((r: Record<string, any>) => (
                    <tr key={r["id"] || r["_id"]} className="hover:bg-[#fafafa]">
                      <td className="py-2.5 pr-4 max-w-xs">
                        <p className="font-semibold text-[#171717] truncate">
                          {r["title"] || "Announcement"}
                        </p>
                        <p className="text-[11px] text-[#717680] truncate">{r["message"] || ""}</p>
                      </td>
                      <td className="py-2.5 pr-4 text-[11px]">
                        <p className="font-medium text-[#171717]">{r["audience"] || "All"}</p>
                        <p className="text-[#717680]">
                          {r["city"] && r["city"] !== "all" ? r["city"] : "All Cities"}
                          {r["pincode"] && r["pincode"] !== "all" ? ` · PIN ${r["pincode"]}` : ""}
                        </p>
                      </td>
                      <td className="py-2.5 pr-4 text-[11px]">
                        <p className="font-medium text-[#171717]">{r["category"] || "Promotional"}</p>
                        <p className="text-[#717680]">{r["channel"] || "All Channels"}</p>
                      </td>
                      <td className="py-2.5 pr-4 text-[11px]">
                        <p className="font-medium text-[#171717]">{r["sentByName"] || "System"}</p>
                        <p className="text-[#717680]">{r["sentByEmail"] || "automated"}</p>
                      </td>
                      <td className="py-2.5 pr-4 tabular-nums font-medium text-[#171717]">
                        {r["sentCount"] ?? r["targetCount"] ?? 0}
                      </td>
                      <td className="py-2.5 text-right">
                        <StatusPill value={r["status"] || "Delivered"} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </PanelCard>

        {/* Area Reach & Activity Audit */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <PanelCard
            title="Territory & Pincode Reach"
            icon={<MapPin className="size-4 text-[#286cf0]" />}
            className="xl:col-span-5"
          >
            <div className="divide-y divide-[#e5e5e5]">
              {areaStats.map((a) => (
                <div key={a.city} className="py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-semibold text-[#171717]">{a.city}</p>
                    <p className="text-[11px] text-[#717680]">
                      Pincodes: {(a.pincodes || []).slice(0, 5).join(", ") || "—"}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="font-semibold text-[#171717]">{a.userBase} profiles</p>
                    <p className="text-[11px] text-[#717680]">{a.campaignsCount} campaigns</p>
                  </div>
                </div>
              ))}
            </div>
          </PanelCard>

          <PanelCard
            title="Recent Sender Activity Audit"
            icon={<History className="size-4 text-[#717680]" />}
            className="xl:col-span-7"
          >
            <div className="divide-y divide-[#e5e5e5]">
              {activityLogs.slice(0, 12).map((log) => (
                <div key={log.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#171717] truncate">
                      {log.title} ·{" "}
                      <span className="font-normal text-[#717680]">{log.targetSummary}</span>
                    </p>
                    <p className="text-[11px] text-[#717680]">
                      By <strong className="text-[#171717]">{log.sentByName}</strong> (
                      {log.sentByEmail || log.sentByRole})
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-[#717680] tabular-nums">
                    {log.deliveredCount} ok
                  </span>
                </div>
              ))}
            </div>
          </PanelCard>
        </div>
      </div>
    </AdminShell>
  );
}


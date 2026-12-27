import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Clock,
  Download,
  Eye,
  Lock,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import { StatusPill } from "../components/AdminUI";
import {
  PageHeaderBar,
  PanelCard,
  ScopedFilterBar,
} from "../components/layout/PagePrimitives";
import { AuditLogDetailDialog } from "../components/staff/StaffDialogs";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import {
  fetchStaffKpiDetail,
  type ActivityLog,
  type StaffMember,
} from "../api/staff";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import { summarizeStaffCapabilities } from "../lib/staff-rbac";

export const Route = createFileRoute("/staff/kpi/$kpiKey")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: () =>
    adminHead(
      "Staff RBAC & Audit KPI Drilldown",
      "Operator rosters, city area scopes, payment privileges & immutable audit ledger."
    ),
  component: StaffKpiDetailPage,
});

const STAFF_KPIS = [
  { key: "total_staff", label: "Total Staff", icon: Users },
  { key: "active_staff", label: "Active Operators", icon: ShieldCheck },
  { key: "city_restricted", label: "Area-Locked", icon: MapPin },
  { key: "payment_authorized", label: "Payment Auth", icon: Wallet },
  { key: "pending_staff", label: "Pending Approval", icon: Clock },
  { key: "audit_logs", label: "Immutable Audit", icon: Lock },
] as const;

function StaffKpiDetailPage() {
  const { kpiKey } = Route.useParams();
  const navigate = useNavigate();

  const [searchQuery, setSearchQuery] = useState("");
  const [cityFilter, setCityFilter] = useState("all");
  const [inspectedLog, setInspectedLog] = useState<ActivityLog | null>(null);

  const detailQuery = useQuery({
    queryKey: ["staff-kpi-detail", kpiKey, searchQuery, cityFilter],
    queryFn: () =>
      fetchStaffKpiDetail(kpiKey, {
        q: searchQuery,
        city: cityFilter,
      }),
    placeholderData: keepPreviousData,
  });

  const data = detailQuery.data;
  const rows = data?.rows || [];
  const isMembers = data ? data.isMembersList : kpiKey !== "audit_logs";
  const cities = data?.facets?.cities || [];
  const kpiMeta = data?.meta || {
    title:
      STAFF_KPIS.find((item) => item.key === kpiKey)?.label || "Staff RBAC Cohort",
    formula: "Live aggregation from enrolled staff & immutable audit logs",
    isMembers,
  };

  const hasFilters = Boolean(searchQuery.trim()) || cityFilter !== "all";

  const handleExport = () => {
    if (!rows.length) {
      toast.error("No rows to export");
      return;
    }
    exportCsvData(`quickpress-staff-${kpiKey}.csv`, rows);
    toast.success("Drilldown CSV exported");
  };

  return (
    <AdminShell title={kpiMeta.title}>
      <div className="space-y-4">
        <PageHeaderBar
          eyebrow="STAFF GOVERNANCE DRILLDOWN"
          title={kpiMeta.title}
          dateLabel={kpiMeta.formula}
          actions={
            <>
              <button
                type="button"
                onClick={() => void navigate({ to: "/staff" })}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <ArrowLeft className="size-3.5" />
                <span>Back to Staff Hub</span>
              </button>
              <button
                type="button"
                onClick={() => void detailQuery.refetch()}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <RefreshCw
                  className={`size-3.5 ${detailQuery.isFetching ? "animate-spin" : ""}`}
                />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={handleExport}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] hover:bg-[#1e58cc] px-3 text-xs font-semibold text-white cursor-pointer"
              >
                <Download className="size-3.5" />
                <span>Export CSV</span>
              </button>
            </>
          }
        />

        {/* KPI Cohort Switcher Pills */}
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#e5e5e5] bg-white p-2">
          {STAFF_KPIS.map((item) => {
            const Icon = item.icon;
            const active = item.key === kpiKey;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() =>
                  void navigate({
                    to: "/staff/kpi/$kpiKey",
                    params: { kpiKey: item.key },
                  })
                }
                className={`inline-flex items-center gap-1.5 h-8 rounded-md px-3 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? "bg-[#171717] text-white"
                    : "text-[#535862] hover:bg-[#f5f5f5] hover:text-[#171717]"
                }`}
              >
                <Icon className="size-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Hero KPI Counter + Single-line Filters */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
          <div className="lg:col-span-4 rounded-lg border border-[#e5e5e5] bg-white p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#717680]">
                Active Cohort Count
              </p>
              <p className="text-3xl font-bold text-[#171717] mt-1 tabular-nums">
                <AnimatedCounter value={data?.headlineValue ?? rows.length} />
              </p>
            </div>
            <span className="rounded-lg border border-[#286cf0]/25 bg-[#286cf0]/10 px-2.5 py-1 text-[11px] font-semibold text-[#286cf0]">
              LIVE RBAC
            </span>
          </div>

          <div className="lg:col-span-8 flex items-center">
            <div className="w-full">
              <ScopedFilterBar
                singleLine
                showReset={hasFilters}
                onReset={() => {
                  setSearchQuery("");
                  setCityFilter("all");
                }}
              >
                <div className="relative min-w-[200px] flex-1">
                  <Search className="size-3.5 text-[#717680] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      isMembers
                        ? "Search operator name, email, role, city..."
                        : "Search audit action, target, actor, city..."
                    }
                    className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white pl-8 pr-3 text-xs text-[#171717] placeholder:text-[#717680]"
                  />
                </div>
                <select
                  value={cityFilter}
                  onChange={(e) => setCityFilter(e.target.value)}
                  className="h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717]"
                >
                  <option value="all">All Cities</option>
                  {cities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </ScopedFilterBar>
            </div>
          </div>
        </div>

        {/* Drilldown Table */}
        <PanelCard
          title={`${kpiMeta.title} (${rows.length})`}
          icon={
            isMembers ? (
              <Users className="size-4 text-[#286cf0]" />
            ) : (
              <Lock className="size-4 text-[#05ac5f]" />
            )
          }
        >
          {isMembers ? (
            <div className="overflow-x-auto -mx-4 px-4">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#e5e5e5] text-[11px] font-semibold uppercase tracking-wider text-[#717680]">
                    <th className="py-2.5 pr-3">Operator</th>
                    <th className="py-2.5 px-3">Role</th>
                    <th className="py-2.5 px-3">Area Scope</th>
                    <th className="py-2.5 px-3">Permissions</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 pl-3 text-right">Manage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5]/70 text-xs">
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-[#717680]">
                        No operators match this KPI cohort.
                      </td>
                    </tr>
                  ) : (
                    rows.map((raw) => {
                      const m = raw as unknown as StaffMember & { _id?: string };
                      const id = String(m.id || m._id || "");
                      const isSuper =
                        Boolean(m.isSuperAdmin) ||
                        String(m.role || "").toLowerCase().includes("super") ||
                        (Array.isArray(m.permissions) && m.permissions.includes("all"));
                      const caps = summarizeStaffCapabilities({
                        permissions: Array.isArray(m.permissions) ? m.permissions : [],
                        isSuperAdmin: isSuper,
                      });
                      const allCities = m.allCities !== false;
                      return (
                        <tr key={id || m.email} className="hover:bg-[#fafafa]">
                          <td className="py-3 pr-3">
                            <p className="font-semibold text-[#171717]">{m.name}</p>
                            <p className="text-[11px] text-[#717680]">
                              {m.email}
                              {m.phone ? ` · ${m.phone}` : ""}
                            </p>
                          </td>
                          <td className="py-3 px-3 font-medium text-[#171717]">
                            {m.role}
                          </td>
                          <td className="py-3 px-3">
                            {allCities ? (
                              <span className="rounded border border-[#d5d7da] bg-[#fafafa] px-2 py-0.5 text-[11px] font-medium text-[#171717]">
                                All India Cities
                              </span>
                            ) : (
                              <span className="rounded border border-[#286cf0]/25 bg-[#286cf0]/10 px-2 py-0.5 text-[11px] font-semibold text-[#286cf0]">
                                {(m.allowedCities || []).join(", ") || m.scope}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 tabular-nums">
                            {isSuper ? (
                              <span className="rounded border border-[#05ac5f]/25 bg-[#05ac5f]/10 px-2 py-0.5 text-[11px] font-semibold text-[#048a4c]">
                                Full Root
                              </span>
                            ) : (
                              <span className="text-[11px] text-[#535862]">
                                Read {caps.readCount} · Edit {caps.editCount} · Pay{" "}
                                {caps.paymentCount} · Del {caps.deleteCount}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3">
                            <StatusPill value={String(m.status || "Active")} />
                          </td>
                          <td className="py-3 pl-3 text-right">
                            <button
                              type="button"
                              onClick={() => void navigate({ to: "/staff" })}
                              className="h-7 rounded-md border border-[#d5d7da] bg-white px-2.5 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                            >
                              Open Hub
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto -mx-4 px-4">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#e5e5e5] text-[11px] font-semibold uppercase tracking-wider text-[#717680]">
                    <th className="py-2.5 pr-3">Timestamp</th>
                    <th className="py-2.5 px-3">Actor</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3">Action & Target</th>
                    <th className="py-2.5 px-3">City</th>
                    <th className="py-2.5 pl-3 text-right">Inspect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5]/70 text-xs">
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-[#717680]">
                        No immutable audit logs recorded.
                      </td>
                    </tr>
                  ) : (
                    rows.map((raw) => {
                      const log = raw as unknown as ActivityLog;
                      return (
                        <tr key={log.id} className="hover:bg-[#fafafa]">
                          <td className="py-3 pr-3 whitespace-nowrap text-[#535862] tabular-nums">
                            {String(log.at || "").slice(0, 19).replace("T", " ")}
                          </td>
                          <td className="py-3 px-3">
                            <p className="font-semibold text-[#171717]">{log.actor}</p>
                            <p className="text-[11px] text-[#717680]">
                              {log.actorRole || "Admin"}
                            </p>
                          </td>
                          <td className="py-3 px-3 uppercase font-bold text-[10px] text-[#286cf0]">
                            {log.permissionType || "edit"}
                          </td>
                          <td className="py-3 px-3">
                            <p className="font-semibold text-[#171717]">{log.action}</p>
                            <p className="text-[11px] text-[#717680] font-mono break-all">
                              {log.target}
                            </p>
                          </td>
                          <td className="py-3 px-3">{log.city || "All Cities"}</td>
                          <td className="py-3 pl-3 text-right">
                            <button
                              type="button"
                              onClick={() => setInspectedLog(log)}
                              className="inline-flex items-center gap-1 h-7 rounded-md border border-[#d5d7da] bg-white px-2 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                            >
                              <Eye className="size-3" />
                              <span>Inspect</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </PanelCard>
      </div>

      <AuditLogDetailDialog
        log={inspectedLog}
        onClose={() => setInspectedLog(null)}
      />
    </AdminShell>
  );
}


import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Ban,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  Lock,
  Mail,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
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
  TappableKpiTile,
} from "../components/layout/PagePrimitives";
import { AddEditStaffDialog, AuditLogDetailDialog } from "../components/staff/StaffDialogs";
import { StaffPermissionMatrix } from "../components/staff/StaffPermissionMatrix";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import {
  deleteStaff,
  fetchActivityLogs,
  fetchStaffCommand,
  sendStaffInvite,
  updateStaffStatus,
  type ActivityLog,
  type StaffMember,
} from "../api/staff";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { useStaffPermissions } from "../lib/rbac";
import { requireAdminSession } from "../lib/require-admin-session";
import { ROLE_PRESETS, summarizeStaffCapabilities } from "../lib/staff-rbac";

export const Route = createFileRoute("/staff/")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: () =>
    adminHead(
      "Staff RBAC & Immutable Audit",
      "Granular Read/Edit/Payment/Delete permissions, city area locks & append-only audit logs."
    ),
  component: StaffCommandPage,
});

type StaffTabKey = "directory" | "matrix" | "audit";

const PERMISSION_TYPE_BADGES: Record<string, string> = {
  read: "border-[#d5d7da] bg-[#fafafa] text-[#535862]",
  edit: "border-[#286cf0]/25 bg-[#286cf0]/10 text-[#286cf0]",
  payment: "border-amber-200 bg-amber-50 text-amber-800",
  delete: "border-red-200 bg-red-50 text-[#eb4137]",
  rbac: "border-[#05ac5f]/25 bg-[#05ac5f]/10 text-[#048a4c]",
};

function formatAuditTime(raw: string): string {
  if (!raw) return "—";
  const parsed = Date.parse(raw);
  if (Number.isNaN(parsed)) return raw.slice(0, 19).replace("T", " ");
  return new Date(parsed).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getInitials(name: string): string {
  return String(name || "ST")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("") || "ST";
}

function StaffCommandPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const {
    account,
    isSuperAdmin,
    canEdit,
    canDelete,
    allCities: actorAllCities,
    allowedCities: actorAllowedCities,
  } = useStaffPermissions();

  const allowEditStaff = isSuperAdmin || canEdit("staff");
  const allowDeleteStaff = isSuperAdmin || canDelete("staff");

  const [activeTab, setActiveTab] = useState<StaffTabKey>("directory");

  // Directory filters
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [cityFilter, setCityFilter] = useState("all");

  // Matrix selection
  const [selectedStaffId, setSelectedStaffId] = useState<string>("");

  // Dialog & inline confirmation state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<StaffMember | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Audit Log filters
  const [auditSearch, setAuditSearch] = useState("");
  const [auditActor, setAuditActor] = useState("all");
  const [auditCity, setAuditCity] = useState("all");
  const [auditPermType, setAuditPermType] = useState("all");
  const [auditTimeframe, setAuditTimeframe] = useState("all");
  const [inspectedLog, setInspectedLog] = useState<ActivityLog | null>(null);

  const commandQuery = useQuery({
    queryKey: ["staff-command", searchQuery, roleFilter, statusFilter, cityFilter],
    queryFn: () =>
      fetchStaffCommand({
        q: searchQuery,
        role: roleFilter,
        status: statusFilter,
        city: cityFilter,
      }),
    placeholderData: keepPreviousData,
  });

  const logsQuery = useQuery({
    queryKey: [
      "staff-audit-logs",
      auditActor,
      auditCity,
      auditPermType,
      auditTimeframe,
      auditSearch,
    ],
    queryFn: () =>
      fetchActivityLogs({
        actor: auditActor,
        city: auditCity,
        permissionType: auditPermType,
        timeframe: auditTimeframe,
        q: auditSearch,
      }),
    placeholderData: keepPreviousData,
  });

  const command = commandQuery.data;
  const members: StaffMember[] = command?.members || [];
  const summary = command?.summary || {
    totalStaff: 0,
    activeStaff: 0,
    cityRestrictedStaff: 0,
    paymentAuthorizedStaff: 0,
    pendingStaff: 0,
    totalAuditLogs: 0,
    todayAuditLogs: 0,
  };
  const availableCities: string[] = command?.facets?.cities || [];
  const roleOptions = useMemo(() => {
    const set = new Set<string>([
      ...Object.keys(ROLE_PRESETS),
      ...(command?.roles || []),
    ]);
    return Array.from(set).filter(Boolean);
  }, [command?.roles]);

  const auditLogs: ActivityLog[] = logsQuery.data || [];

  const auditActors = useMemo(() => {
    const set = new Set<string>();
    for (const m of members) {
      if (m.name) set.add(m.name);
    }
    for (const l of auditLogs) {
      if (l.actor) set.add(l.actor);
    }
    return Array.from(set).sort();
  }, [members, auditLogs]);

  // Keep selected matrix operator aligned with available members
  useEffect(() => {
    if (!members.length) {
      setSelectedStaffId("");
      return;
    }
    if (!selectedStaffId || !members.some((m) => m.id === selectedStaffId)) {
      const firstEditable = members.find((m) => !m.isSuperAdmin) || members[0];
      if (firstEditable) {
        setSelectedStaffId(firstEditable.id);
      }
    }
  }, [members, selectedStaffId]);

  const selectedMatrixStaff = useMemo(
    () => members.find((m) => m.id === selectedStaffId) || null,
    [members, selectedStaffId]
  );

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      updateStaffStatus(id, status),
    onSuccess: (res) => {
      toast.success(`Operator status updated to ${res.status}`);
      void queryClient.invalidateQueries({ queryKey: ["staff-command"] });
      void queryClient.invalidateQueries({ queryKey: ["staff-audit-logs"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to update staff status"),
  });

  const removeMutation = useMutation({
    mutationFn: (id: string) => deleteStaff(id),
    onSuccess: () => {
      toast.success("Staff operator removed");
      setConfirmDeleteId(null);
      void queryClient.invalidateQueries({ queryKey: ["staff-command"] });
      void queryClient.invalidateQueries({ queryKey: ["staff-audit-logs"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to remove operator"),
  });

  const inviteMutation = useMutation({
    mutationFn: (id: string) => sendStaffInvite(id),
    onSuccess: (res) => {
      if (res?.ok) {
        toast.success("Staff email sign-in invite sent.");
      } else {
        toast.error(res?.error || "Could not dispatch invite email");
      }
      void queryClient.invalidateQueries({ queryKey: ["staff-audit-logs"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to send invite email"),
  });

  const hasDirectoryFilters =
    Boolean(searchQuery.trim()) ||
    roleFilter !== "all" ||
    statusFilter !== "all" ||
    cityFilter !== "all";

  const resetDirectoryFilters = () => {
    setSearchQuery("");
    setRoleFilter("all");
    setStatusFilter("all");
    setCityFilter("all");
  };

  const hasAuditFilters =
    Boolean(auditSearch.trim()) ||
    auditActor !== "all" ||
    auditCity !== "all" ||
    auditPermType !== "all" ||
    auditTimeframe !== "all";

  const resetAuditFilters = () => {
    setAuditSearch("");
    setAuditActor("all");
    setAuditCity("all");
    setAuditPermType("all");
    setAuditTimeframe("all");
  };

  const handleExportCsv = () => {
    if (activeTab === "audit") {
      if (!auditLogs.length) {
        toast.error("No audit records to export");
        return;
      }
      exportCsvData(
        `quickpress-immutable-audit-${command?.todayIst || "logs"}.csv`,
        auditLogs.map((l) => ({
          Timestamp: formatAuditTime(l.at),
          Actor: l.actor,
          ActorEmail: l.actorEmail || "",
          Role: l.actorRole || "",
          ActorScope: l.actorScope || "",
          PermissionType: l.permissionType || "edit",
          Module: l.module || "",
          Action: l.action,
          Target: l.target,
          City: l.city || "All Cities",
          Immutable: "YES",
          EntryHash: l.entryHash || "",
        }))
      );
      toast.success("Immutable audit CSV exported");
      return;
    }

    if (!members.length) {
      toast.error("No staff records to export");
      return;
    }
    exportCsvData(
      `quickpress-staff-rbac-${command?.todayIst || "roster"}.csv`,
      members.map((m) => {
        const cap = summarizeStaffCapabilities(m);
        return {
          ID: m.id,
          Name: m.name,
          Email: m.email,
          Phone: m.phone,
          Role: m.role,
          AreaScope: m.scope,
          AllCities: m.allCities ? "Yes" : "No",
          AllowedCities: (m.allowedCities || []).join(" | "),
          AllowedPincodes: (m.allowedPincodes || []).join(" | "),
          ReadModules: cap.readCount,
          EditModules: cap.editCount,
          PaymentModules: cap.paymentCount,
          DeleteModules: cap.deleteCount,
          Status: m.status,
          Created: m.createdAt || "",
        };
      })
    );
    toast.success("Staff RBAC directory exported");
  };

  const openMatrixForMember = (member: StaffMember) => {
    setSelectedStaffId(member.id);
    setActiveTab("matrix");
  };

  return (
    <AdminShell title="Staff RBAC & Immutable Audit">
      <div className="space-y-4">
        <PageHeaderBar
          eyebrow="GOVERNANCE & ACCESS CONTROL"
          title="Staff Roles, Area Scoping & Immutable Audit"
          dateLabel={
            isSuperAdmin
              ? `Unrestricted Super Admin · All India Cities`
              : `${account?.role || "Staff"} · ${
                  actorAllCities
                    ? "All India Cities"
                    : actorAllowedCities.join(", ") || "Scoped Territory"
                }`
          }
          actions={
            <>
              <button
                type="button"
                onClick={() => {
                  void commandQuery.refetch();
                  void logsQuery.refetch();
                }}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <RefreshCw
                  className={`size-3.5 ${
                    commandQuery.isFetching || logsQuery.isFetching ? "animate-spin" : ""
                  }`}
                />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <Download className="size-3.5" />
                <span>Export CSV</span>
              </button>
              {allowEditStaff ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditingMember(null);
                    setDialogOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] hover:bg-[#1e58cc] px-3 text-xs font-semibold text-white cursor-pointer"
                >
                  <Plus className="size-3.5" />
                  <span>Add Staff</span>
                </button>
              ) : null}
            </>
          }
        />

        {/* Single-line Scoped Filters */}
        <ScopedFilterBar
          singleLine
          showReset={hasDirectoryFilters}
          onReset={resetDirectoryFilters}
        >
          <div className="relative min-w-[220px] flex-1">
            <Search className="size-3.5 text-[#717680] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, email, phone, city, pincode..."
              className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white pl-8 pr-3 text-xs text-[#171717] placeholder:text-[#717680] focus:outline-none focus:ring-2 focus:ring-[#286cf0]/20"
            />
          </div>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717]"
          >
            <option value="all">All Roles</option>
            {roleOptions.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717]"
          >
            <option value="all">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Pending Approval">Pending Approval</option>
            <option value="Pending Verification">Pending Verification</option>
            <option value="Suspended">Suspended</option>
          </select>
          <select
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
            className="h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717]"
          >
            <option value="all">All City Scopes</option>
            {availableCities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </ScopedFilterBar>

        {/* 6 Tappable Eyris KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
          <TappableKpiTile
            label="Total Staff"
            value={<AnimatedCounter value={summary.totalStaff} />}
            subtext="Tap for full roster"
            icon={<Users className="size-4" />}
            onClick={() =>
              void navigate({ to: "/staff/kpi/$kpiKey", params: { kpiKey: "total_staff" } })
            }
          />
          <TappableKpiTile
            label="Active Operators"
            value={<AnimatedCounter value={summary.activeStaff} />}
            subtext="Live console access"
            icon={<ShieldCheck className="size-4 text-[#05ac5f]" />}
            onClick={() =>
              void navigate({ to: "/staff/kpi/$kpiKey", params: { kpiKey: "active_staff" } })
            }
          />
          <TappableKpiTile
            label="Area-Locked"
            value={<AnimatedCounter value={summary.cityRestrictedStaff} />}
            subtext="City / PIN scoped"
            icon={<MapPin className="size-4 text-[#286cf0]" />}
            tone="primary"
            onClick={() =>
              void navigate({ to: "/staff/kpi/$kpiKey", params: { kpiKey: "city_restricted" } })
            }
          />
          <TappableKpiTile
            label="Payment Auth"
            value={<AnimatedCounter value={summary.paymentAuthorizedStaff} />}
            subtext="Payout / wallet / refund"
            icon={<Wallet className="size-4 text-amber-600" />}
            tone="warning"
            onClick={() =>
              void navigate({
                to: "/staff/kpi/$kpiKey",
                params: { kpiKey: "payment_authorized" },
              })
            }
          />
          <TappableKpiTile
            label="Pending Approval"
            value={<AnimatedCounter value={summary.pendingStaff} />}
            subtext="Awaiting activation"
            icon={<Clock className="size-4 text-amber-600" />}
            tone={summary.pendingStaff > 0 ? "warning" : "default"}
            onClick={() =>
              void navigate({ to: "/staff/kpi/$kpiKey", params: { kpiKey: "pending_staff" } })
            }
          />
          <TappableKpiTile
            label="Immutable Audit"
            value={<AnimatedCounter value={summary.totalAuditLogs} />}
            subtext={`${summary.todayAuditLogs} logged today`}
            icon={<Lock className="size-4 text-[#05ac5f]" />}
            onClick={() =>
              void navigate({ to: "/staff/kpi/$kpiKey", params: { kpiKey: "audit_logs" } })
            }
          />
        </div>

        {/* Clean 3-Tab Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e5e5e5] bg-white p-1.5">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                {
                  key: "directory",
                  label: `Staff Directory (${members.length})`,
                  icon: <Users className="size-3.5" />,
                },
                {
                  key: "matrix",
                  label: "Permissions & Area Matrix",
                  icon: <Shield className="size-3.5" />,
                },
                {
                  key: "audit",
                  label: `Immutable Audit Logs (${auditLogs.length})`,
                  icon: <Lock className="size-3.5" />,
                },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`inline-flex items-center gap-1.5 h-8 rounded-md px-3 text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? "bg-[#171717] text-white"
                      : "text-[#535862] hover:bg-[#f5f5f5] hover:text-[#171717]"
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
          <span className="text-[11px] font-medium text-[#717680] px-2">
            Enforced server-side on every API request
          </span>
        </div>

        {/* TAB 1: STAFF DIRECTORY */}
        {activeTab === "directory" ? (
          <PanelCard
            title={`Staff Operators Roster (${members.length})`}
            icon={<Users className="size-4 text-[#286cf0]" />}
          >
            <div className="overflow-x-auto -mx-4 px-4">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#e5e5e5] text-[11px] font-semibold uppercase tracking-wider text-[#717680]">
                    <th className="py-2.5 pr-3">Operator</th>
                    <th className="py-2.5 px-3">Role</th>
                    <th className="py-2.5 px-3">Area Scope</th>
                    <th className="py-2.5 px-3">Capabilities (R / E / Pay / Del)</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 pl-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e5e5]/70 text-xs">
                  {members.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-[#717680]">
                        No staff members match the active filters.
                      </td>
                    </tr>
                  ) : (
                    members.map((member) => {
                      const caps = summarizeStaffCapabilities(member);
                      const isSelf =
                        Boolean(account?.email) &&
                        account?.email.toLowerCase() === member.email.toLowerCase();
                      const lockPrivileged = Boolean(member.isSuperAdmin) && !isSuperAdmin;
                      const isSuspended =
                        String(member.status || "").toLowerCase() === "suspended";

                      return (
                        <tr key={member.id} className="hover:bg-[#fafafa] transition-colors">
                          <td className="py-3 pr-3">
                            <div className="flex items-center gap-2.5">
                              <span className="flex size-8 items-center justify-center rounded-lg border border-[#d5d7da] bg-[#fafafa] text-[11px] font-bold text-[#171717] shrink-0">
                                {getInitials(member.name)}
                              </span>
                              <div className="min-w-0">
                                <p className="font-semibold text-[#171717] truncate">
                                  {member.name}
                                  {isSelf ? (
                                    <span className="ml-1.5 rounded border border-[#286cf0]/25 bg-[#286cf0]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#286cf0]">
                                      You
                                    </span>
                                  ) : null}
                                </p>
                                <p className="text-[11px] text-[#717680] truncate">
                                  {member.email}
                                  {member.phone ? ` · ${member.phone}` : ""}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3 font-medium text-[#171717] whitespace-nowrap">
                            {member.role}
                          </td>
                          <td className="py-3 px-3">
                            {member.allCities ? (
                              <span className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-[#fafafa] px-2 py-0.5 text-[11px] font-medium text-[#171717]">
                                All India Cities
                              </span>
                            ) : (
                              <div className="space-y-0.5">
                                <span className="inline-flex items-center gap-1 rounded-md border border-[#286cf0]/25 bg-[#286cf0]/10 px-2 py-0.5 text-[11px] font-semibold text-[#286cf0]">
                                  <MapPin className="size-3" />
                                  {(member.allowedCities || []).join(", ") || "Custom Scope"}
                                </span>
                                {member.allowedPincodes?.length ? (
                                  <p className="text-[10px] text-[#717680] font-mono">
                                    PINs: {member.allowedPincodes.slice(0, 4).join(", ")}
                                    {member.allowedPincodes.length > 4
                                      ? ` +${member.allowedPincodes.length - 4}`
                                      : ""}
                                  </p>
                                ) : null}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3">
                            {member.isSuperAdmin ? (
                              <span className="inline-flex items-center rounded-md border border-[#05ac5f]/25 bg-[#05ac5f]/10 px-2 py-0.5 text-[11px] font-semibold text-[#048a4c]">
                                Full Root Access
                              </span>
                            ) : (
                              <div className="flex flex-wrap items-center gap-1 tabular-nums">
                                <span className="rounded border border-[#d5d7da] bg-[#fafafa] px-1.5 py-0.5 text-[10px] font-medium text-[#535862]">
                                  R:{caps.readCount}
                                </span>
                                <span className="rounded border border-[#286cf0]/25 bg-[#286cf0]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#286cf0]">
                                  E:{caps.editCount}
                                </span>
                                <span
                                  className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                    caps.paymentCount > 0
                                      ? "border-amber-200 bg-amber-50 text-amber-800"
                                      : "border-[#e5e5e5] bg-white text-[#a4a7ae]"
                                  }`}
                                >
                                  Pay:{caps.paymentCount}
                                </span>
                                <span
                                  className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                    caps.deleteCount > 0
                                      ? "border-red-200 bg-red-50 text-[#eb4137]"
                                      : "border-[#e5e5e5] bg-white text-[#a4a7ae]"
                                  }`}
                                >
                                  Del:{caps.deleteCount}
                                </span>
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3">
                            <StatusPill value={member.status} />
                          </td>
                          <td className="py-3 pl-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openMatrixForMember(member)}
                                className="inline-flex items-center gap-1 h-7 rounded-md border border-[#d5d7da] bg-white px-2 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                              >
                                <Shield className="size-3 text-[#286cf0]" />
                                <span>Matrix</span>
                              </button>
                              {allowEditStaff && !lockPrivileged ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={inviteMutation.isPending}
                                    onClick={() => inviteMutation.mutate(member.id)}
                                    title="Send Email Sign-In Invite"
                                    className="inline-flex items-center justify-center size-7 rounded-md border border-[#d5d7da] bg-white text-[#286cf0] hover:bg-[#fafafa] cursor-pointer disabled:opacity-50"
                                  >
                                    <Mail className="size-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMember(member);
                                      setDialogOpen(true);
                                    }}
                                    title="Edit operator details"
                                    className="inline-flex items-center justify-center size-7 rounded-md border border-[#d5d7da] bg-white text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                                  >
                                    <Pencil className="size-3" />
                                  </button>
                                  {!isSelf ? (
                                    <button
                                      type="button"
                                      disabled={statusMutation.isPending}
                                      onClick={() =>
                                        statusMutation.mutate({
                                          id: member.id,
                                          status: isSuspended ? "Active" : "Suspended",
                                        })
                                      }
                                      title={isSuspended ? "Activate operator" : "Suspend operator"}
                                      className={`inline-flex items-center justify-center size-7 rounded-md border bg-white cursor-pointer ${
                                        isSuspended
                                          ? "border-[#05ac5f]/40 text-[#048a4c] hover:bg-[#05ac5f]/10"
                                          : "border-[#d5d7da] text-amber-700 hover:bg-amber-50"
                                      }`}
                                    >
                                      {isSuspended ? (
                                        <CheckCircle2 className="size-3.5" />
                                      ) : (
                                        <Ban className="size-3.5" />
                                      )}
                                    </button>
                                  ) : null}
                                </>
                              ) : null}
                              {allowDeleteStaff && !lockPrivileged && !isSelf && !member.isSuperAdmin ? (
                                confirmDeleteId === member.id ? (
                                  <div className="inline-flex items-center gap-1 ml-1">
                                    <button
                                      type="button"
                                      disabled={removeMutation.isPending}
                                      onClick={() => removeMutation.mutate(member.id)}
                                      className="h-7 rounded-md bg-[#eb4137] px-2 text-[11px] font-semibold text-white hover:bg-red-700 cursor-pointer"
                                    >
                                      Confirm
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="h-7 rounded-md border border-[#d5d7da] bg-white px-2 text-[11px] font-medium text-[#535862] cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(member.id)}
                                    title="Remove operator"
                                    className="inline-flex items-center justify-center size-7 rounded-md border border-[#d5d7da] bg-white text-[#eb4137] hover:bg-red-50 cursor-pointer"
                                  >
                                    <Trash2 className="size-3" />
                                  </button>
                                )
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </PanelCard>
        ) : null}

        {/* TAB 2: PERMISSIONS & AREA MATRIX */}
        {activeTab === "matrix" ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-4 space-y-3">
              <PanelCard
                title={`Select Operator (${members.length})`}
                icon={<Users className="size-4 text-[#286cf0]" />}
              >
                <div className="space-y-1.5 max-h-[620px] overflow-y-auto pr-1">
                  {members.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#717680]">
                      No operators found.
                    </p>
                  ) : (
                    members.map((m) => {
                      const selected = m.id === selectedStaffId;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setSelectedStaffId(m.id)}
                          className={`w-full text-left rounded-lg border px-3 py-2.5 transition-colors cursor-pointer ${
                            selected
                              ? "border-[#286cf0] bg-[#286cf0]/5"
                              : "border-[#e5e5e5] bg-white hover:bg-[#fafafa]"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-[#171717] truncate">
                              {m.name}
                            </p>
                            <StatusPill value={m.status} />
                          </div>
                          <p className="text-[11px] text-[#717680] mt-0.5 truncate">
                            {m.role} ·{" "}
                            {m.allCities
                              ? "All Cities"
                              : (m.allowedCities || []).join(", ") || "Scoped"}
                          </p>
                        </button>
                      );
                    })
                  )}
                </div>
              </PanelCard>
            </div>

            <div className="lg:col-span-8">
              {selectedMatrixStaff ? (
                <PanelCard
                  title={`Access Matrix: ${selectedMatrixStaff.name}`}
                  icon={<Shield className="size-4 text-[#05ac5f]" />}
                >
                  <StaffPermissionMatrix
                    staff={selectedMatrixStaff}
                    availableCities={availableCities}
                    disabled={
                      !allowEditStaff ||
                      (Boolean(selectedMatrixStaff.isSuperAdmin) && !isSuperAdmin)
                    }
                    onSaved={() => {
                      void queryClient.invalidateQueries({ queryKey: ["staff-command"] });
                      void queryClient.invalidateQueries({ queryKey: ["staff-audit-logs"] });
                    }}
                  />
                </PanelCard>
              ) : (
                <PanelCard title="Permissions Matrix" icon={<Shield className="size-4" />}>
                  <p className="py-10 text-center text-xs text-[#717680]">
                    Select a staff operator on the left to configure Read, Edit, Payment, Delete, and City/Pincode scope.
                  </p>
                </PanelCard>
              )}
            </div>
          </div>
        ) : null}

        {/* TAB 3: IMMUTABLE AUDIT LOGS */}
        {activeTab === "audit" ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-[#05ac5f]/30 bg-[#05ac5f]/5 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 text-xs text-[#171717]">
                <Lock className="size-4 text-[#048a4c] shrink-0" />
                <div>
                  <span className="font-semibold">
                    Append-Only Immutable Audit Trail:
                  </span>{" "}
                  <span className="text-[#535862]">
                    Every read block, edit, payout, and RBAC change is SHA-256 hash-chained. Deletion and modification are permanently blocked at API and database layers.
                  </span>
                </div>
              </div>
              <span className="rounded border border-[#05ac5f]/30 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#048a4c]">
                NON-DELETABLE LEDGER
              </span>
            </div>

            <ScopedFilterBar
              singleLine
              showReset={hasAuditFilters}
              onReset={resetAuditFilters}
            >
              <div className="relative min-w-[200px] flex-1">
                <Search className="size-3.5 text-[#717680] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Search action, target, actor, city..."
                  className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white pl-8 pr-3 text-xs text-[#171717] placeholder:text-[#717680]"
                />
              </div>
              <select
                value={auditActor}
                onChange={(e) => setAuditActor(e.target.value)}
                className="h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717]"
              >
                <option value="all">All Staff Actors</option>
                {auditActors.map((actor) => (
                  <option key={actor} value={actor}>
                    {actor}
                  </option>
                ))}
              </select>
              <select
                value={auditCity}
                onChange={(e) => setAuditCity(e.target.value)}
                className="h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717]"
              >
                <option value="all">All Cities</option>
                {availableCities.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={auditPermType}
                onChange={(e) => setAuditPermType(e.target.value)}
                className="h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717]"
              >
                <option value="all">All Permission Types</option>
                <option value="edit">Edit</option>
                <option value="payment">Payment</option>
                <option value="delete">Delete</option>
                <option value="rbac">RBAC Change</option>
                <option value="read">Read</option>
              </select>
              <select
                value={auditTimeframe}
                onChange={(e) => setAuditTimeframe(e.target.value)}
                className="h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717]"
              >
                <option value="all">All Time</option>
                <option value="today">Today</option>
                <option value="7d">Last 7 Days</option>
                <option value="30d">Last 30 Days</option>
              </select>
            </ScopedFilterBar>

            <PanelCard
              title={`Recorded Audit Events (${auditLogs.length})`}
              icon={<Lock className="size-4 text-[#05ac5f]" />}
              actions={
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1 h-7 rounded-md border border-[#d5d7da] bg-white px-2.5 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                >
                  <Download className="size-3" />
                  <span>Export Audit CSV</span>
                </button>
              }
            >
              <div className="overflow-x-auto -mx-4 px-4">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#e5e5e5] text-[11px] font-semibold uppercase tracking-wider text-[#717680]">
                      <th className="py-2.5 pr-3">Timestamp</th>
                      <th className="py-2.5 px-3">Actor & Scope</th>
                      <th className="py-2.5 px-3">Type</th>
                      <th className="py-2.5 px-3">Action & Target</th>
                      <th className="py-2.5 px-3">City</th>
                      <th className="py-2.5 pl-3 text-right">Hash / Inspect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e5e5e5]/70 text-xs">
                    {auditLogs.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-[#717680]">
                          No audit log events match the active filters.
                        </td>
                      </tr>
                    ) : (
                      auditLogs.map((log) => {
                        const permType = String(log.permissionType || "edit").toLowerCase();
                        const badgeClass =
                          PERMISSION_TYPE_BADGES[permType] || PERMISSION_TYPE_BADGES["edit"];
                        return (
                          <tr key={log.id} className="hover:bg-[#fafafa] transition-colors">
                            <td className="py-3 pr-3 whitespace-nowrap text-[#535862] tabular-nums">
                              {formatAuditTime(log.at)}
                            </td>
                            <td className="py-3 px-3">
                              <p className="font-semibold text-[#171717]">{log.actor}</p>
                              <p className="text-[11px] text-[#717680]">
                                {log.actorRole || "Admin"}
                                {log.actorScope ? ` · ${log.actorScope}` : ""}
                              </p>
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${badgeClass}`}
                              >
                                {permType}
                              </span>
                            </td>
                            <td className="py-3 px-3">
                              <p className="font-semibold text-[#171717]">{log.action}</p>
                              <p className="text-[11px] text-[#717680] font-mono break-all">
                                {log.target || "—"}
                              </p>
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap text-[#171717]">
                              {log.city || "All Cities"}
                            </td>
                            <td className="py-3 pl-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                {log.entryHash ? (
                                  <span className="font-mono text-[10px] text-[#717680] bg-[#fafafa] border border-[#e5e5e5] rounded px-1.5 py-0.5">
                                    {log.entryHash.slice(0, 10)}
                                  </span>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => setInspectedLog(log)}
                                  className="inline-flex items-center gap-1 h-7 rounded-md border border-[#d5d7da] bg-white px-2 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                                >
                                  <Eye className="size-3" />
                                  <span>Inspect</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </PanelCard>
          </div>
        ) : null}
      </div>

      <AddEditStaffDialog
        open={dialogOpen}
        editing={editingMember}
        availableCities={availableCities}
        isActorSuperAdmin={isSuperAdmin}
        onClose={() => {
          setDialogOpen(false);
          setEditingMember(null);
        }}
      />

      <AuditLogDetailDialog
        log={inspectedLog}
        onClose={() => setInspectedLog(null)}
      />
    </AdminShell>
  );
}


import { apiDeleteJson, apiGetJson, apiPostJson, apiPutJson } from "@/api/core/transport";

export type StaffMember = {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  scope: string;
  isSuperAdmin?: boolean;
  allCities: boolean;
  allowedCities: string[];
  allowedPincodes: string[];
  permissions: string[];
  lastActive: string;
  status: "Active" | "Pending Verification" | "Pending Approval" | "Suspended" | string;
  createdAt?: string;
};

export type StaffRole = {
  id: string;
  name: string;
  members: number;
  permissions: string[];
};

export type ActivityLog = {
  id: string;
  actor: string;
  actorId?: string;
  actorEmail?: string;
  actorRole?: string;
  actorScope?: string;
  action: string;
  permissionType?: "read" | "edit" | "payment" | "delete" | "rbac" | string;
  module?: string;
  target: string;
  city?: string;
  at: string;
  immutable?: boolean;
  entryHash?: string;
  meta?: Record<string, any>;
};

export type StaffCommandResponse = {
  ok: boolean;
  todayIst: string;
  summary: {
    totalStaff: number;
    activeStaff: number;
    cityRestrictedStaff: number;
    paymentAuthorizedStaff: number;
    pendingStaff: number;
    totalAuditLogs: number;
    todayAuditLogs: number;
  };
  members: StaffMember[];
  allMembersCount: number;
  roles: string[];
  facets: { cities: string[] };
};

export type StaffKpiDetailResponse = {
  ok: boolean;
  kpiKey: string;
  meta: { title: string; formula: string; isMembers: boolean };
  headlineValue: number;
  isMembersList: boolean;
  rows: Array<Record<string, any>>;
  facets: { cities: string[] };
};

function toStaff(row: Record<string, any>): StaffMember {
  const perms: string[] = Array.isArray(row["permissions"]) ? row["permissions"] : [];
  const role = String(row["role"] || "Operations Admin");
  const isSuper = Boolean(row["isSuperAdmin"]) || role.toLowerCase().includes("super") || perms.includes("all");
  return {
    id: String(row["_id"] || row["id"] || ""),
    name: String(row["name"] || "Admin Operator"),
    email: String(row["email"] || ""),
    phone: String(row["phone"] || ""),
    role,
    scope: String(row["scope"] || "All India Cities"),
    isSuperAdmin: isSuper,
    allCities: row["allCities"] === undefined ? true : Boolean(row["allCities"]),
    allowedCities: Array.isArray(row["allowedCities"]) ? row["allowedCities"] : [],
    allowedPincodes: Array.isArray(row["allowedPincodes"]) ? row["allowedPincodes"] : [],
    permissions: perms,
    lastActive: String(row["lastActive"] || "Active"),
    status: String(row["status"] || "Active"),
    createdAt: String(row["createdAt"] || "").slice(0, 10),
  };
}

export async function fetchStaffCommand(params?: {
  q?: string;
  role?: string;
  status?: string;
  city?: string;
}): Promise<StaffCommandResponse> {
  const sp = new URLSearchParams();
  if (params?.q?.trim()) sp.set("q", params.q.trim());
  if (params?.role && params.role !== "all") sp.set("role", params.role);
  if (params?.status && params.status !== "all") sp.set("status", params.status);
  if (params?.city && params.city !== "all") sp.set("city", params.city);
  const qs = sp.toString();
  const res = await apiGetJson<Record<string, any>>(`/api/admin/staff/command${qs ? `?${qs}` : ""}`);
  return {
    ok: Boolean(res["ok"]),
    todayIst: String(res["todayIst"] || ""),
    summary: res["summary"] || {
      totalStaff: 0,
      activeStaff: 0,
      cityRestrictedStaff: 0,
      paymentAuthorizedStaff: 0,
      pendingStaff: 0,
      totalAuditLogs: 0,
      todayAuditLogs: 0,
    },
    members: Array.isArray(res["members"]) ? res["members"].map(toStaff) : [],
    allMembersCount: Number(res["allMembersCount"] || 0),
    roles: Array.isArray(res["roles"]) ? res["roles"] : [],
    facets: res["facets"] || { cities: [] },
  };
}

export async function fetchStaffKpiDetail(
  kpiKey: string,
  params?: { q?: string; city?: string }
): Promise<StaffKpiDetailResponse> {
  const sp = new URLSearchParams();
  if (params?.q?.trim()) sp.set("q", params.q.trim());
  if (params?.city && params.city !== "all") sp.set("city", params.city);
  const qs = sp.toString();
  return await apiGetJson<StaffKpiDetailResponse>(
    `/api/admin/staff/kpi/${encodeURIComponent(kpiKey)}${qs ? `?${qs}` : ""}`
  );
}

export async function fetchStaff(): Promise<StaffMember[]> {
  try {
    const rows = await apiGetJson<Record<string, any>[]>("/api/admin/staff");
    return (rows || []).map(toStaff);
  } catch {
    return [];
  }
}

export async function fetchRoles(): Promise<StaffRole[]> {
  try {
    return await apiGetJson<StaffRole[]>("/api/admin/staff/roles");
  } catch {
    return [];
  }
}

export async function fetchActivityLogs(params?: {
  actor?: string;
  action?: string;
  city?: string;
  permissionType?: string;
  timeframe?: string;
  q?: string;
}): Promise<ActivityLog[]> {
  try {
    const sp = new URLSearchParams();
    if (params?.actor && params.actor !== "all") sp.set("actor", params.actor);
    if (params?.action && params.action !== "all") sp.set("action", params.action);
    if (params?.city && params.city !== "all") sp.set("city", params.city);
    if (params?.permissionType && params.permissionType !== "all") sp.set("permission_type", params.permissionType);
    if (params?.timeframe && params.timeframe !== "all") sp.set("timeframe", params.timeframe);
    if (params?.q?.trim()) sp.set("q", params.q.trim());
    const qs = sp.toString();
    return await apiGetJson<ActivityLog[]>(`/api/admin/staff/logs${qs ? `?${qs}` : ""}`);
  } catch {
    return [];
  }
}

export function inviteStaff(
  payload: Partial<StaffMember> & { password?: string }
) {
  return apiPostJson<Record<string, any>>("/api/admin/staff", payload);
}

export function updateStaff(
  id: string,
  payload: Partial<StaffMember> & { password?: string }
) {
  return apiPutJson<Record<string, any>>(`/api/admin/staff/${encodeURIComponent(id)}`, payload);
}

export function updateStaffPermissions(
  id: string,
  payload: {
    permissions: string[];
    allCities?: boolean;
    allowedCities?: string[];
    allowedPincodes?: string[];
    scope?: string;
  }
) {
  return apiPutJson<{
    ok: boolean;
    permissions: string[];
    allCities: boolean;
    allowedCities: string[];
    allowedPincodes: string[];
    scope: string;
  }>(`/api/admin/staff/${encodeURIComponent(id)}/permissions`, payload);
}

export function updateStaffStatus(id: string, status: string, reason?: string) {
  return apiPutJson<{ ok: boolean; status: string }>(
    `/api/admin/staff/${encodeURIComponent(id)}/status`,
    { status, ...(reason ? { reason } : {}) }
  );
}

export function deleteStaff(id: string) {
  return apiDeleteJson<{ ok: boolean }>(`/api/admin/staff/${encodeURIComponent(id)}`);
}

export function sendStaffInvite(id: string) {
  return apiPostJson<{ ok: boolean; error?: string }>(`/api/admin/staff/${encodeURIComponent(id)}/send-invite`, {});
}

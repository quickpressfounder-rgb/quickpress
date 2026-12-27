import { apiDeleteJson, apiGetJson, apiPatchJson, apiPostJson } from "@/api/core/transport";

export type LeadsTimeframe =
  | "today"
  | "yesterday"
  | "7d"
  | "30d"
  | "this_month"
  | "all"
  | "custom";

export type LeadCategoryId =
  | "all"
  | "contact_support"
  | "partner_onboarding"
  | "rider_onboarding"
  | "b2b"
  | "careers"
  | "investor"
  | "consultation"
  | "fraud_report"
  | "waitlist"
  | "app_download"
  | "direct_lead";

export type LeadStatusBucket =
  | "all"
  | "today"
  | "pending"
  | "in_progress"
  | "success"
  | "closed"
  | "callbacks";

export interface LeadFollowUpEvent {
  id: string;
  type: "submitted" | "created" | "status_change" | "note" | "whatsapp" | string;
  fromStatus?: string;
  toStatus?: string;
  note?: string;
  messageId?: string;
  assignedTo?: string;
  actor?: string;
  at?: string;
}

export interface LeadStructuredField {
  label: string;
  value: string;
  isLink?: boolean;
}

export interface UnifiedLeadRecord {
  id: string;
  sourceCollection: string;
  category: Exclude<LeadCategoryId, "all">;
  categoryLabel: string;
  subCategory: string;
  fullName: string;
  phone: string;
  email: string;
  city: string;
  subject: string;
  message: string;
  isConsultation: boolean;
  consentAccepted: boolean;
  status: string;
  statusBucket?: "pending" | "in_progress" | "success" | "closed";
  priority?: string;
  assignedTo?: string;
  assignedToName?: string;
  nextFollowUpAt?: string;
  lastContactedAt?: string;
  whatsappCount?: number;
  istDate?: string;
  isToday?: boolean;
  previewSummary?: string;
  structuredFields?: LeadStructuredField[];
  freeTextMessage?: string;
  followUpHistory?: LeadFollowUpEvent[];
  defaultWhatsappText?: string;
  whatsappUrl?: string;
  adminNotes: string;
  rawData: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface LeadsFilters {
  timeframe: LeadsTimeframe;
  dateFrom?: string;
  dateTo?: string;
  category: string;
  statusBucket: string;
  status: string;
  city: string;
  assignedTo: string;
  callbackOnly: boolean;
  q: string;
}

export const DEFAULT_LEADS_FILTERS: LeadsFilters = {
  timeframe: "all",
  dateFrom: "",
  dateTo: "",
  category: "all",
  statusBucket: "all",
  status: "all",
  city: "all",
  assignedTo: "all",
  callbackOnly: false,
  q: "",
};

export interface LeadsSummaryMetrics {
  totalLeads: number;
  allTimeTotal: number;
  todayLeadsCount: number;
  todayCallbacksCount: number;
  todaySuccessCount: number;
  pendingCount: number;
  inProgressCount: number;
  successCount: number;
  closedCount: number;
  callbackCount: number;
  supplyB2bCount: number;
  conversionRate: number;
  cookieConsentsTotal: number;
  cookieOptInRate: number;
}

export interface LeadsCommandDataset {
  ok: boolean;
  todayIst: string;
  filtersApplied: LeadsFilters;
  summary: LeadsSummaryMetrics;
  categoryCounts: Record<string, number>;
  categories: Array<{ id: string; label: string; count: number }>;
  charts: {
    dailyTrend: Array<{
      date: string;
      total: number;
      pending: number;
      inProgress: number;
      success: number;
      closed: number;
    }>;
    categoryDistribution: Array<{ label: string; category: string; value: number }>;
    statusBreakdown: Array<{ label: string; value: number }>;
    cityDistribution: Array<{ label: string; value: number }>;
  };
  items: UnifiedLeadRecord[];
  facets: {
    cities: string[];
    staff: string[];
    statuses: string[];
  };
}

export interface LeadsKpiDrilldownResponse {
  ok: boolean;
  kpiKey: string;
  meta: {
    title: string;
    formula: string;
    isCount: boolean;
  };
  todayIst: string;
  filtersApplied: LeadsFilters;
  headlineValue: number;
  headlineLabel: string;
  isCountHeadline: boolean;
  subStats: Array<{ label: string; value: string | number }>;
  summaryGroups: Array<{ group: string; count: number; amount: number }>;
  dayBreakdown: Array<{ date: string; count: number; amount: number }>;
  cityBreakdown: Array<{ group: string; count: number; amount: number }>;
  rows: UnifiedLeadRecord[];
  facets: {
    cities: string[];
    staff: string[];
    statuses: string[];
  };
}

export interface Lead360MatchedAccount {
  entityType: "customer" | "partner" | "rider";
  id: string;
  name: string;
  status: string;
  route: string;
}

export interface Lead360DetailResponse {
  ok: boolean;
  lead: UnifiedLeadRecord;
  matchedAccounts: Lead360MatchedAccount[];
}

export interface UnifiedLeadsResponse {
  leads: UnifiedLeadRecord[];
  total: number;
  filteredTotal: number;
  categoryCounts: Record<string, number>;
  categories: Array<{ id: string; label: string; count: number }>;
  summary?: LeadsSummaryMetrics;
  todayIst?: string;
}

export interface CookieConsentRecord {
  id: string;
  _id?: string;
  essential: boolean;
  functional: boolean;
  analytics: boolean;
  consentStatus: string;
  policyVersion: string;
  sourceUrl: string;
  createdAt: string;
}

export interface CookieConsentListResponse {
  consents: CookieConsentRecord[];
  summary: {
    total: number;
    acceptedAll: number;
    rejectedNonEssential: number;
    customPreferences: number;
    analyticsOptInRate: number;
  };
}

function buildLeadsFilterSearchParams(filters: Partial<LeadsFilters>, extra?: Record<string, string | number | undefined>) {
  const sp = new URLSearchParams();
  if (filters.timeframe) sp.set("timeframe", filters.timeframe);
  if (filters.dateFrom) sp.set("date_from", filters.dateFrom);
  if (filters.dateTo) sp.set("date_to", filters.dateTo);
  if (filters.category && filters.category !== "all") sp.set("category", filters.category);
  if (filters.statusBucket && filters.statusBucket !== "all") sp.set("status_bucket", filters.statusBucket);
  if (filters.status && filters.status !== "all") sp.set("status", filters.status);
  if (filters.city && filters.city !== "all") sp.set("city", filters.city);
  if (filters.assignedTo && filters.assignedTo !== "all") sp.set("assigned_to", filters.assignedTo);
  if (filters.callbackOnly) sp.set("callback_only", "true");
  if (filters.q && filters.q.trim()) sp.set("q", filters.q.trim());
  if (extra) {
    Object.entries(extra).forEach(([k, v]) => {
      if (v !== undefined && v !== "") sp.set(k, String(v));
    });
  }
  const q = sp.toString();
  return q ? `?${q}` : "";
}

export async function fetchUnifiedAdminLeads(params: {
  category?: string;
  status?: string;
  search?: string;
}): Promise<UnifiedLeadsResponse> {
  const sp = new URLSearchParams();
  if (params.category && params.category !== "all") sp.set("category", params.category);
  if (params.status && params.status !== "all") sp.set("status", params.status);
  if (params.search && params.search.trim()) sp.set("search", params.search.trim());
  const q = sp.toString() ? `?${sp.toString()}` : "";
  return await apiGetJson<UnifiedLeadsResponse>(`/api/admin/leads${q}`);
}

export async function fetchLeadsCommand(filters: LeadsFilters): Promise<LeadsCommandDataset> {
  const qs = buildLeadsFilterSearchParams(filters);
  return await apiGetJson<LeadsCommandDataset>(`/api/admin/leads/command${qs}`);
}

export async function fetchLeadsKpiDetail(
  kpiKey: string,
  filters: LeadsFilters,
  qOverride?: string,
  limit = 300
): Promise<LeadsKpiDrilldownResponse> {
  const merged = qOverride !== undefined ? { ...filters, q: qOverride } : filters;
  const qs = buildLeadsFilterSearchParams(merged, { limit });
  return await apiGetJson<LeadsKpiDrilldownResponse>(
    `/api/admin/leads/kpi/${encodeURIComponent(kpiKey)}${qs}`
  );
}

export async function fetchLead360Detail(
  sourceCollection: string,
  leadId: string
): Promise<Lead360DetailResponse> {
  return await apiGetJson<Lead360DetailResponse>(
    `/api/admin/leads/detail/${encodeURIComponent(sourceCollection)}/${encodeURIComponent(leadId)}`
  );
}

export async function createManualLead(payload: {
  fullName: string;
  phone?: string;
  email?: string;
  city?: string;
  category?: string;
  subCategory?: string;
  subject?: string;
  message?: string;
  priority?: string;
  status?: string;
  assignedToName?: string;
  nextFollowUpAt?: string;
  isConsultation?: boolean;
}): Promise<{ ok: boolean; lead: UnifiedLeadRecord }> {
  return await apiPostJson<{ ok: boolean; lead: UnifiedLeadRecord }>(
    "/api/admin/leads/manual",
    payload
  );
}

export async function updateAdminLead(
  sourceCollection: string,
  leadId: string,
  payload: {
    status?: string;
    adminNotes?: string;
    followUpNote?: string;
    assignedTo?: string;
    assignedToName?: string;
    priority?: string;
    nextFollowUpAt?: string;
    fullName?: string;
    phone?: string;
    email?: string;
    city?: string;
    isConsultation?: boolean;
  }
) {
  return await apiPatchJson<{ ok: boolean; id: string; sourceCollection: string; lead: UnifiedLeadRecord }>(
    `/api/admin/leads/${encodeURIComponent(sourceCollection)}/${encodeURIComponent(leadId)}`,
    payload
  );
}

export async function sendLeadWhatsapp(
  sourceCollection: string,
  leadId: string,
  payload: { message: string; title?: string; phone?: string; markContacted?: boolean }
) {
  return await apiPostJson<{ ok: boolean; messageId?: string; phone: string; lead: UnifiedLeadRecord }>(
    `/api/admin/leads/${encodeURIComponent(sourceCollection)}/${encodeURIComponent(leadId)}/send-whatsapp`,
    payload
  );
}

export async function deleteAdminLead(sourceCollection: string, leadId: string) {
  return await apiDeleteJson(
    `/api/admin/leads/${encodeURIComponent(sourceCollection)}/${encodeURIComponent(leadId)}`
  );
}

export async function fetchAdminCookieConsents(): Promise<CookieConsentListResponse> {
  return await apiGetJson<CookieConsentListResponse>("/api/admin/cookie-consents");
}

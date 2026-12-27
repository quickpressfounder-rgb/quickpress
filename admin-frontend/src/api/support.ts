/**
 * Unified Omnichannel Helpdesk & Support Engine API Client
 * (Customer Support, Partner Support & Captain Rider Support)
 *
 * GET /api/admin/support                 — Multi-role support inbox with filters
 * GET /api/admin/support/stats           — Real-time Helpdesk KPIs & SLA metrics
 * POST /api/admin/support                — Manually create new support ticket
 * GET /api/admin/support/{id}            — Live conversation thread & linked order
 * POST /api/admin/support/{id}/reply     — Send official resolution reply or internal note
 * POST /api/admin/support/{id}/status    — Update ticket lifecycle status
 * POST /api/admin/support/{id}/assign    — Re-assign agent/staff
 * POST /api/admin/support/{id}/compensate— Instant wallet compensation credit
 * POST /api/admin/support/{id}/close     — Mark ticket resolved
 */
import { apiGetJson, apiPostJson, apiPatchJson, apiDeleteJson } from "@/api/core/transport";

export type TicketRole = "Customer" | "Partner" | "Rider" | "Legal";
export type TicketPriority = "Urgent" | "High" | "Medium" | "Low";
export type TicketStatus = "Open" | "In progress" | "Awaiting customer" | "Escalated" | "Resolved" | "Closed";

export type SupportTimeframe =
  | "today"
  | "yesterday"
  | "7d"
  | "30d"
  | "this_month"
  | "all"
  | "custom";

export interface SupportFilters {
  timeframe: SupportTimeframe;
  dateFrom?: string;
  dateTo?: string;
  status: string;
  priority: string;
  category: string;
  city: string;
  tab: string;
  q: string;
}

export const DEFAULT_SUPPORT_FILTERS: SupportFilters = {
  timeframe: "all",
  dateFrom: "",
  dateTo: "",
  status: "all",
  priority: "all",
  category: "all",
  city: "all",
  tab: "all",
  q: "",
};

export interface LegalMeta {
  legalType: string;
  statutoryDeadline?: string;
  evidenceUrl?: string;
  suspectInfo?: string;
  fraudReportId?: string;
}

export type Customer360 = {
  name: string;
  phone: string;
  email?: string | undefined;
  walletBalance: number;
  totalOrders: number;
  city?: string | undefined;
  vipTier?: string | null | undefined;
  address?: string | undefined;
  recentOrders: Array<{
    id: string;
    code: string;
    status: string;
    total: number;
    itemsCount: number;
    date: string;
  }>;
};

export type ActiveOrderInfo = {
  orderId: string;
  orderCode: string;
  status: string;
  grandTotal: number;
  itemsCount: number;
  itemsSummary: string;
  partnerName?: string | undefined;
  partnerPhone?: string | undefined;
  riderName?: string | undefined;
  riderPhone?: string | undefined;
  deliverySlot?: string | undefined;
  pickupSlot?: string | undefined;
  deliveryAddress?: string | undefined;
};

export type DynamicMacro = {
  label: string;
  category: string;
  text: string;
};

export type TicketDetail = {
  ticket: Ticket;
  chat: ChatMessage[];
  customer360?: Customer360 | undefined;
  activeOrderInfo?: ActiveOrderInfo | undefined;
  dynamicMacros?: DynamicMacro[] | undefined;
};

export type Ticket = {
  id: string;
  ticketNumber: string;
  subject: string;
  description?: string | undefined;
  raisedBy: string;
  phone: string;
  email?: string | undefined;
  role: TicketRole;
  source: TicketRole;
  priority: TicketPriority;
  status: TicketStatus;
  category: string;
  refOrder?: string | undefined;
  orderStatus?: string | undefined;
  orderTotal?: number | undefined;
  partnerName?: string | undefined;
  riderName?: string | undefined;
  assignee: string;
  city?: string | undefined;
  vipBadge?: string | undefined;
  compensationAmount?: number | undefined;
  messagesCount?: number | undefined;
  lastMessage?: string | undefined;
  updated: string;
  createdAt: string;
  resolvedBy?: string | undefined;
  resolvedByEmail?: string | undefined;
  resolvedByRole?: string | undefined;
  resolvedAt?: string | undefined;
  resolutionReason?: string | undefined;
  resolutionNotes?: string | undefined;
  userId?: string | undefined;
  partnerId?: string | undefined;
  riderId?: string | undefined;
  entityType?: "customer" | "partner" | "rider" | "legal" | undefined;
  entityId?: string | undefined;
  legalMeta?: LegalMeta | undefined;
  legalType?: string | undefined;
  statutoryDeadline?: string | undefined;
  evidenceUrl?: string | undefined;
  photos?: string[] | undefined;
  fraudReportId?: string | undefined;
  customer360?: Customer360 | undefined;
  activeOrderInfo?: ActiveOrderInfo | undefined;
  dynamicMacros?: DynamicMacro[] | undefined;
};

export type TicketLocation = {
  lat: number;
  lng: number;
  address?: string | undefined;
};

export type ChatMessage = {
  id: string;
  author: string;
  role?: string | undefined;
  body: string;
  attachmentName?: string | undefined;
  attachmentUrl?: string | undefined;
  photos?: string[] | undefined;
  location?: TicketLocation | undefined;
  at: string;
  me: boolean;
  isInternal?: boolean | undefined;
};

export type HelpdeskStats = {
  totalTickets: number;
  openTickets: number;
  escalatedTickets: number;
  resolvedTickets: number;
  resolutionRate: string;
  avgResolutionSla: string;
  totalCompensation: number;
  formattedCompensation: string;
  roles: {
    customer: number;
    partner: number;
    rider: number;
  };
};

export type CreateTicketPayload = {
  subject: string;
  description?: string | undefined;
  role?: TicketRole | undefined;
  raisedBy?: string | undefined;
  phone?: string | undefined;
  email?: string | undefined;
  priority?: TicketPriority | undefined;
  category?: string | undefined;
  legalType?: string | undefined;
  statutoryDeadline?: string | undefined;
  fraudReportId?: string | undefined;
  evidenceUrl?: string | undefined;
  photos?: string[] | undefined;
  refOrder?: string | undefined;
  city?: string | undefined;
  assignee?: string | undefined;
};

export interface SupportDeskDataset {
  ok: boolean;
  desk: string;
  deskTitle: string;
  todayIst: string;
  filtersApplied: SupportFilters;
  summary: {
    totalQueries: number;
    allTimeDeskTotal: number;
    todayQueries: number;
    pendingQueries: number;
    solvedQueries: number;
    escalatedQueries: number;
    resolutionRate: number;
    totalCompensation: number;
    fraudCount: number;
    dpdpCount: number;
  };
  deskCounts: Record<string, { total: number; pending: number; today: number }>;
  charts: {
    dailySeries: Array<{ date: string; incoming: number; solved: number }>;
    categoryDistribution: Array<{ label: string; value: number }>;
    statusDistribution: Array<{ label: string; value: number }>;
  };
  items: BackendTicket[];
  facets: {
    cities: string[];
    categories: string[];
  };
}

export interface SupportKpiDrilldownResponse {
  ok: boolean;
  desk: string;
  deskTitle: string;
  kpiKey: string;
  meta: { title: string; formula: string; isCount: boolean };
  todayIst: string;
  filtersApplied: SupportFilters;
  headlineValue: number;
  headlineLabel: string;
  isCountHeadline: boolean;
  isPercentHeadline?: boolean;
  subStats: Array<{ label: string; value: string | number }>;
  summaryGroups: Array<{ group: string; count: number; amount: number }>;
  dayBreakdown: Array<{ date: string; count: number; amount: number }>;
  categoryBreakdown: Array<{ group: string; count: number; amount: number }>;
  rows: BackendTicket[];
  facets: { cities: string[]; categories: string[] };
}

type BackendTicket = {
  _id: string;
  id?: string | undefined;
  ticketNumber?: string | undefined;
  subject?: string | undefined;
  description?: string | undefined;
  raisedBy?: string | undefined;
  customer?: string | undefined;
  phone?: string | undefined;
  email?: string | undefined;
  role?: string | undefined;
  source?: string | undefined;
  priority?: string | undefined;
  status?: string | undefined;
  category?: string | undefined;
  refOrder?: string | undefined;
  orderStatus?: string | undefined;
  orderTotal?: number | undefined;
  partnerName?: string | undefined;
  riderName?: string | undefined;
  assignee?: string | undefined;
  city?: string | undefined;
  vipBadge?: string | undefined;
  compensationAmount?: number | undefined;
  messagesCount?: number | undefined;
  lastMessage?: string | undefined;
  createdAt?: string | undefined;
  updatedAt?: string | undefined;
  resolvedBy?: string | undefined;
  resolvedByEmail?: string | undefined;
  resolvedByRole?: string | undefined;
  resolvedAt?: string | undefined;
  resolutionReason?: string | undefined;
  resolutionNotes?: string | undefined;
  userId?: string | undefined;
  partnerId?: string | undefined;
  riderId?: string | undefined;
  entityType?: "customer" | "partner" | "rider" | "legal" | undefined;
  entityId?: string | undefined;
  legalMeta?: LegalMeta | undefined;
  legalType?: string | undefined;
  statutoryDeadline?: string | undefined;
  evidenceUrl?: string | undefined;
  photos?: string[] | undefined;
  fraudReportId?: string | undefined;
  customer360?: Customer360 | undefined;
  activeOrderInfo?: ActiveOrderInfo | undefined;
  dynamicMacros?: DynamicMacro[] | undefined;
  replies?: Array<{
    _id?: string | undefined;
    id?: string | undefined;
    author: string;
    role?: string | undefined;
    body: string;
    attachmentName?: string | undefined;
    attachmentUrl?: string | undefined;
    photos?: string[] | undefined;
    location?: TicketLocation | undefined;
    at?: string | undefined;
    isInternal?: boolean | undefined;
    me?: boolean | undefined;
  }> | undefined;
};

export function toTicket(row: BackendTicket): Ticket {
  const rawRole = (row.role || row.source || "Customer").toLowerCase();
  const role: TicketRole =
    rawRole.includes("legal") || rawRole.includes("fraud") || rawRole.includes("dpdp") || rawRole.includes("grievance")
      ? "Legal"
      : rawRole.includes("partner")
      ? "Partner"
      : rawRole.includes("rider")
      ? "Rider"
      : "Customer";

  const rawPriority = (row.priority || "Medium").toLowerCase();
  const priority: TicketPriority = rawPriority.includes("urgent") || rawPriority.includes("p0")
    ? "Urgent"
    : rawPriority.includes("high")
    ? "High"
    : rawPriority.includes("low")
    ? "Low"
    : "Medium";

  const rawStatus = (row.status || "Open").toLowerCase();
  const status: TicketStatus = rawStatus.includes("resolve")
    ? "Resolved"
    : rawStatus.includes("close")
    ? "Closed"
    : rawStatus.includes("progress")
    ? "In progress"
    : rawStatus.includes("escalat")
    ? "Escalated"
    : rawStatus.includes("await")
    ? "Awaiting customer"
    : "Open";

  return {
    id: row._id || row.id || "",
    ticketNumber: row.ticketNumber || `TCK-${(row._id || "0000").slice(0, 4).toUpperCase()}`,
    subject: row.subject || "Support Inquiry",
    description: row.description || undefined,
    raisedBy: row.raisedBy || row.customer || "User",
    phone: row.phone || "+91 98719 62596",
    email: row.email || undefined,
    role: role,
    source: role,
    priority: priority,
    status: status,
    category: row.category || "General Issue",
    refOrder: row.refOrder || "—",
    orderStatus: row.orderStatus || undefined,
    orderTotal: row.orderTotal !== undefined ? row.orderTotal : undefined,
    partnerName: row.partnerName || undefined,
    riderName: row.riderName || undefined,
    assignee: row.assignee || "Lead Admin",
    city: row.city || "",
    vipBadge: row.vipBadge || undefined,
    compensationAmount: row.compensationAmount || 0,
    messagesCount: row.messagesCount || (row.replies || []).length,
    lastMessage: row.lastMessage || undefined,
    updated: (row.updatedAt || row.createdAt || "").slice(0, 16).replace("T", " "),
    createdAt: (row.createdAt || "").slice(0, 10),
    resolvedBy: row.resolvedBy || undefined,
    resolvedByEmail: row.resolvedByEmail || undefined,
    resolvedByRole: row.resolvedByRole || undefined,
    resolvedAt: row.resolvedAt ? row.resolvedAt.slice(0, 16).replace("T", " ") : undefined,
    resolutionReason: row.resolutionReason || undefined,
    resolutionNotes: row.resolutionNotes || undefined,
    userId: row.userId || undefined,
    partnerId: row.partnerId || undefined,
    riderId: row.riderId || undefined,
    entityType: row.entityType || undefined,
    entityId: row.entityId || undefined,
    legalMeta: row.legalMeta || undefined,
    legalType: row.legalType || undefined,
    statutoryDeadline: row.statutoryDeadline || undefined,
    evidenceUrl: row.evidenceUrl || undefined,
    photos: row.photos || undefined,
    fraudReportId: row.fraudReportId || undefined,
    customer360: row.customer360,
    activeOrderInfo: row.activeOrderInfo,
    dynamicMacros: row.dynamicMacros,
  };
}

function buildSupportQuery(filters: Partial<SupportFilters>, extra?: Record<string, string | number | undefined>) {
  const sp = new URLSearchParams();
  if (filters.timeframe) sp.set("timeframe", filters.timeframe);
  if (filters.dateFrom) sp.set("date_from", filters.dateFrom);
  if (filters.dateTo) sp.set("date_to", filters.dateTo);
  if (filters.status && filters.status !== "all") sp.set("status", filters.status);
  if (filters.priority && filters.priority !== "all") sp.set("priority", filters.priority);
  if (filters.category && filters.category !== "all") sp.set("category", filters.category);
  if (filters.city && filters.city !== "all") sp.set("city", filters.city);
  if (filters.tab && filters.tab !== "all") sp.set("tab", filters.tab);
  if (filters.q && filters.q.trim()) sp.set("q", filters.q.trim());
  if (extra) {
    Object.entries(extra).forEach(([k, v]) => {
      if (v !== undefined && v !== "") sp.set(k, String(v));
    });
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export async function fetchSupportDeskCommand(
  desk: string,
  filters: SupportFilters
): Promise<SupportDeskDataset> {
  return await apiGetJson<SupportDeskDataset>(
    `/api/admin/support/desk/${encodeURIComponent(desk)}${buildSupportQuery(filters)}`
  );
}

export async function fetchSupportDeskKpiDetail(
  desk: string,
  kpiKey: string,
  filters: SupportFilters,
  qOverride?: string,
  limit = 300
): Promise<SupportKpiDrilldownResponse> {
  const merged = qOverride !== undefined ? { ...filters, q: qOverride } : filters;
  return await apiGetJson<SupportKpiDrilldownResponse>(
    `/api/admin/support/desk/${encodeURIComponent(desk)}/kpi/${encodeURIComponent(kpiKey)}${buildSupportQuery(merged, { limit })}`
  );
}

export async function uploadAdminSupportPhoto(base64Image: string): Promise<string> {
  const res = await apiPostJson<{ url: string }>("/api/admin/support/upload", {
    image: base64Image,
  });
  return res.url;
}

export async function promoteFraudToLegalTicket(reportId: string): Promise<BackendTicket> {
  return await apiPostJson<BackendTicket>(
    `/api/admin/support/legal/from-fraud/${encodeURIComponent(reportId)}`,
    {}
  );
}

export async function fetchTickets(params?: {
  role?: string | undefined;
  status?: string | undefined;
  priority?: string | undefined;
  category?: string | undefined;
  q?: string | undefined;
}): Promise<Ticket[]> {
  const query = new URLSearchParams();
  if (params?.role && params.role !== "all") query.set("role", params.role);
  if (params?.status && params.status !== "all") query.set("status", params.status);
  if (params?.priority && params.priority !== "all") query.set("priority", params.priority);
  if (params?.category && params.category !== "all") query.set("category", params.category);
  if (params?.q) query.set("q", params.q);

  const qs = query.toString();
  const url = `/api/admin/support${qs ? `?${qs}` : ""}`;

  try {
    const rows = await apiGetJson<BackendTicket[]>(url);
    return (rows || []).map(toTicket);
  } catch {
    return [];
  }
}

export async function fetchSupportStats(): Promise<HelpdeskStats> {
  try {
    return await apiGetJson<HelpdeskStats>("/api/admin/support/stats");
  } catch {
    return {
      totalTickets: 0,
      openTickets: 0,
      escalatedTickets: 0,
      resolvedTickets: 0,
      resolutionRate: "100.0%",
      avgResolutionSla: "18 mins",
      totalCompensation: 0,
      formattedCompensation: "₹0.00",
      roles: { customer: 0, partner: 0, rider: 0 },
    };
  }
}

export async function fetchChat(ticketId: string): Promise<ChatMessage[]> {
  try {
    const ticket = await apiGetJson<BackendTicket>(`/api/admin/support/${ticketId}`);
    return (ticket.replies || []).map((reply, index): ChatMessage => ({
      id: reply._id || reply.id || `${ticketId}-${index}`,
      author: reply.author || "User",
      role: reply.role || undefined,
      body: reply.body || "",
      attachmentName: reply.attachmentName || undefined,
      attachmentUrl: reply.attachmentUrl || reply.photos?.[0] || undefined,
      photos: reply.photos || undefined,
      location: reply.location || undefined,
      at: (reply.at || "").slice(0, 16).replace("T", " "),
      me: Boolean(
        reply.me ||
        reply.role?.toLowerCase() === "admin" ||
        reply.author?.toLowerCase().includes("support") ||
        reply.author?.toLowerCase().includes("admin")
      ),
      isInternal: Boolean(reply.isInternal),
    }));
  } catch {
    return [];
  }
}

export async function fetchTicketDetail(ticketId: string): Promise<TicketDetail | null> {
  try {
    const data = await apiGetJson<BackendTicket>(`/api/admin/support/${ticketId}`);
    const chat: ChatMessage[] = (data.replies || []).map((reply, index): ChatMessage => ({
      id: reply._id || reply.id || `${ticketId}-${index}`,
      author: reply.author || "User",
      role: reply.role || undefined,
      body: reply.body || "",
      attachmentName: reply.attachmentName || undefined,
      attachmentUrl: reply.attachmentUrl || reply.photos?.[0] || undefined,
      photos: reply.photos || undefined,
      location: reply.location || undefined,
      at: (reply.at || "").slice(0, 16).replace("T", " "),
      me: Boolean(
        reply.me ||
        reply.role?.toLowerCase() === "admin" ||
        reply.author?.toLowerCase().includes("support") ||
        reply.author?.toLowerCase().includes("admin")
      ),
      isInternal: Boolean(reply.isInternal),
    }));

    return {
      ticket: toTicket(data),
      chat,
      customer360: data.customer360,
      activeOrderInfo: data.activeOrderInfo,
      dynamicMacros: data.dynamicMacros,
    };
  } catch {
    return null;
  }
}

export async function createSupportTicket(payload: CreateTicketPayload): Promise<Ticket> {
  const result = await apiPostJson<BackendTicket>("/api/admin/support", payload);
  return toTicket(result);
}

export function replyToTicket(
  ticketId: string,
  body: string,
  isInternal: boolean = false,
  media?: {
    attachmentUrl?: string;
    photos?: string[];
    attachmentName?: string;
  }
) {
  return apiPostJson<{
    ok: boolean;
    ticketId: string;
    body: string;
    attachmentUrl?: string;
    photos?: string[];
  }>(`/api/admin/support/${encodeURIComponent(ticketId)}/reply`, {
    body,
    isInternal,
    ...(media?.attachmentUrl ? { attachmentUrl: media.attachmentUrl } : {}),
    ...(media?.photos && media.photos.length > 0 ? { photos: media.photos } : {}),
    ...(media?.attachmentName ? { attachmentName: media.attachmentName } : {}),
  });
}

export function updateTicketStatus(
  ticketId: string,
  status: string,
  resolutionReason?: string,
  resolutionNotes?: string
) {
  return apiPostJson<{ ok: boolean; status: string }>(`/api/admin/support/${ticketId}/status`, {
    status,
    resolutionReason,
    resolutionNotes,
  });
}

export function assignTicket(ticketId: string, assignee: string) {
  return apiPostJson<{ ok: boolean; assignee: string }>(`/api/admin/support/${ticketId}/assign`, { assignee });
}

export function compensateTicket(ticketId: string, amount: number, reason?: string) {
  return apiPostJson<{ ok: boolean; amount: number; totalCompensated: number; reason: string }>(
    `/api/admin/support/${ticketId}/compensate`,
    { amount, reason }
  );
}

export function closeTicket(
  ticketId: string,
  resolutionReason?: string,
  resolutionNotes?: string
) {
  return apiPostJson<{ ok: boolean }>(`/api/admin/support/${ticketId}/close`, {
    status: "Closed",
    resolutionReason,
    resolutionNotes,
  });
}

// --------------------------------------------------------------------------
// Fraud & Security Reports API
// --------------------------------------------------------------------------

export interface AdminFraudReport {
  _id: string;
  id: string;
  reporterName: string;
  reporterPhone: string;
  reporterEmail?: string;
  scamCategory: string;
  suspectInfo: string;
  incidentDate: string;
  description: string;
  evidenceUrl?: string;
  status: "pending" | "investigating" | "verified_fraud" | "resolved" | "dismissed";
  adminNotes?: string;
  createdAt: string;
  updatedAt?: string;
}

export async function fetchAdminFraudReports(status?: string): Promise<AdminFraudReport[]> {
  const q = status && status !== "all" ? `?status=${encodeURIComponent(status)}` : "";
  const remote = await apiGetJson<AdminFraudReport[]>(`/api/admin/fraud-reports${q}`);
  return Array.isArray(remote) ? remote : [];
}

export async function updateAdminFraudReport(
  id: string,
  payload: { status: string; adminNotes?: string }
): Promise<any> {
  return await apiPatchJson(`/api/admin/fraud-reports/${encodeURIComponent(id)}`, payload);
}

export async function deleteAdminFraudReport(id: string): Promise<any> {
  return await apiDeleteJson(`/api/admin/fraud-reports/${encodeURIComponent(id)}`);
}

// --------------------------------------------------------------------------
// Public Contact Inquiries & Consultations
// --------------------------------------------------------------------------

export interface AdminContactInquiry {
  _id?: string;
  id: string;
  fullName: string;
  phone: string;
  email?: string;
  inquiryType: string;
  city?: string;
  orderId?: string;
  details?: string;
  message: string;
  isConsultation?: boolean;
  status: "new" | "in_progress" | "consultation_scheduled" | "resolved" | "dismissed";
  adminNotes?: string;
  createdAt: string;
  updatedAt?: string;
}

export async function fetchAdminContactInquiries(status?: string): Promise<AdminContactInquiry[]> {
  const q = status && status !== "all" ? `?status=${encodeURIComponent(status)}` : "";
  const remote = await apiGetJson<AdminContactInquiry[]>(`/api/admin/contact-inquiries${q}`);
  return Array.isArray(remote) ? remote : [];
}

export async function updateAdminContactInquiry(
  id: string,
  payload: { status: string; adminNotes?: string }
): Promise<any> {
  return await apiPatchJson(`/api/admin/contact-inquiries/${encodeURIComponent(id)}`, payload);
}

export async function deleteAdminContactInquiry(id: string): Promise<any> {
  return await apiDeleteJson(`/api/admin/contact-inquiries/${encodeURIComponent(id)}`);
}

// --------------------------------------------------------------------------
// Careers & Candidate Job Applications
// --------------------------------------------------------------------------

export interface AdminJobApplication {
  _id?: string;
  id: string;
  applicantName: string;
  applicantPhone: string;
  applicantEmail?: string;
  roleId?: string;
  roleTitle: string;
  experience?: string;
  portfolioLink?: string;
  resumeUrl?: string;
  applicantNote?: string;
  status: "received" | "under_review" | "shortlisted" | "interview_scheduled" | "offered" | "rejected";
  adminNotes?: string;
  createdAt: string;
  updatedAt?: string;
}

export async function fetchAdminJobApplications(status?: string): Promise<AdminJobApplication[]> {
  const q = status && status !== "all" ? `?status=${encodeURIComponent(status)}` : "";
  const remote = await apiGetJson<AdminJobApplication[]>(`/api/admin/careers/applications${q}`);
  return Array.isArray(remote) ? remote : [];
}

export async function updateAdminJobApplication(
  id: string,
  payload: { status: string; adminNotes?: string }
): Promise<any> {
  return await apiPatchJson(`/api/admin/careers/applications/${encodeURIComponent(id)}`, payload);
}

export async function deleteAdminJobApplication(id: string): Promise<any> {
  return await apiDeleteJson(`/api/admin/careers/applications/${encodeURIComponent(id)}`);
}




/**
 * QuickPress Enterprise CRM & Geo-Intelligence API Client.
 * Real Supabase/PostgreSQL-backed endpoints only (zero fake/synthetic fallbacks).
 */

import { apiDeleteJson, apiGetJson, apiPostJson, apiPutJson } from "./core/transport";

export type CrmEntityType = "customer" | "rider" | "partner";

export type CrmTimeframe = "today" | "yesterday" | "7d" | "30d" | "this_month" | "all";

export interface CrmFilters {
  timeframe: CrmTimeframe;
  dateFrom?: string;
  dateTo?: string;
  state: string;
  city: string;
  pincode: string;
  entityType: "all" | CrmEntityType;
  status: string;
  partnerTrack: string;
  paymentMode: string;
  cohort: string;
  q: string;
}

export const DEFAULT_CRM_FILTERS: CrmFilters = {
  timeframe: "all",
  dateFrom: "",
  dateTo: "",
  state: "all",
  city: "all",
  pincode: "all",
  entityType: "all",
  status: "all",
  partnerTrack: "all",
  paymentMode: "all",
  cohort: "all",
  q: "",
};

export interface CrmLocationData {
  states: string[];
  cities: {
    city: string;
    state: string;
    pincodes: string[];
  }[];
}

export interface CrmSearchResult {
  id: string;
  rawId?: string;
  entityType: CrmEntityType;
  name: string;
  phone: string;
  email: string;
  city: string;
  state: string;
  pincode: string;
  status: string;
  accountStatus?: string;
  kycStatus?: string;
  partnerTrack?: string;
  usesOwnRiders?: boolean;
  statusColor: string;
  primaryMetric: { label: string; value: string };
  secondaryMetric: { label: string; value: string };
  ordersCount?: number;
  spend?: number;
  avatar: string;
  joinedAt: string;
  lastActive: string;
  tags: string[];
}

export interface CrmSearchResponse {
  items: CrmSearchResult[];
  total: number;
  query: string;
}

export interface CrmCommandDataset {
  filtersApplied: Record<string, any>;
  summary: {
    totalSales: number;
    totalOrders: number;
    deliveredOrders: number;
    activeOrders: number;
    cancelledOrders: number;
    platformRevenue: number;
    platformCommission: number;
    refundsAmount: number;
    refundsCount: number;
    riderIncentives: number;
    partnerPayoutPending: number;
    riderPayoutPending: number;
  };
  kpis: Record<string, Record<string, any>>;
  fleet: {
    totalRiders: number;
    onlineRiders: number;
    onDeliveryRiders: number;
    idleRiders: number;
    offlineRiders: number;
    activePartners: number;
    totalPartners: number;
  };
  recentOrders: Array<{
    id: string;
    code: string;
    customer: string;
    customerPhone?: string;
    partner: string;
    rider: string;
    amount: number;
    status: string;
    paymentMode: string;
    city: string;
    pincode: string;
    placedAt: string;
  }>;
  pincodeWise: Array<{
    city: string;
    pincode: string;
    orders: number;
    delivered: number;
    gmv: number;
    refunds: number;
  }>;
  geoPins: Array<{
    id: string;
    type: "partner" | "rider" | "order";
    name: string;
    phone: string;
    city: string;
    pincode: string;
    lat: number;
    lng: number;
    status: string;
    metric: string;
  }>;
  analytics: {
    statusDistribution: {
      delivered: number;
      inTransit: number;
      cancelled: number;
      refunded: number;
    };
    timeline: Array<{
      date: string;
      sales: number;
      profit: number;
      orders: number;
      delivered: number;
    }>;
  };
  churnCustomers: Array<Record<string, any>>;
  pendingKycEntities: Array<Record<string, any>>;
  openTickets: Array<Record<string, any>>;
  lowReviews: Array<Record<string, any>>;
  finDataset?: {
    cityWise?: Array<{ city: string; orders: number; revenue: number; profit: number }>;
  };
  location: { state: string; city: string; pincode: string };
}

export interface CrmKpiDrilldownResponse {
  ok: boolean;
  kpiKey: string;
  title: string;
  headlineValue: number;
  isCountHeadline: boolean;
  formulaText: string;
  components: Array<{
    label: string;
    amount: number;
    isCount?: boolean;
    tone: "positive" | "negative" | "neutral";
  }>;
  summaryGroups: Array<{ name: string; count?: number; total: number }>;
  dayBreakdown: Array<{ date: string; count: number; amount: number }>;
  cityBreakdown: Array<{ city: string; count: number; amount: number }>;
  columns: Array<{ key: string; label: string }>;
  rows: Array<Record<string, any>>;
  totalRows: number;
  filtersApplied: Record<string, any>;
}

export interface LeaderboardPartner {
  rank: number;
  id: string;
  name: string;
  city: string;
  pincode: string;
  rating: number;
  gmv: number;
  orders: number;
  cancellationRate: number;
}

export interface LeaderboardRider {
  rank: number;
  id: string;
  name: string;
  city: string;
  pincode: string;
  rating: number;
  deliveries: number;
  earnings: number;
  onTimeRate: number;
}

export interface LeaderboardCustomer {
  rank: number;
  id: string;
  name: string;
  city: string;
  pincode: string;
  spend: number;
  orders: number;
  membership: string;
  loyaltyPoints: number;
}

export interface CrmLeaderboardResponse {
  partners: LeaderboardPartner[];
  riders: LeaderboardRider[];
  customers: LeaderboardCustomer[];
  timeframe: string;
  filters: { state: string; city: string; pincode: string };
}

export interface CrmProfileResponse {
  entityType: CrmEntityType;
  profile: Record<string, any>;
}

export interface CrmNote {
  id: string;
  entityType: string;
  entityId: string;
  note: string;
  priority: "normal" | "urgent" | "high";
  followUpDate?: string;
  category?: string;
  author: string;
  authorId?: string;
  createdAt: string;
}

export interface CrmTimelineItem {
  id: string;
  type: "order" | "wallet" | "note" | "communication" | "support" | "audit";
  title: string;
  description: string;
  status?: string;
  timestamp: string;
  badgeColor: string;
  icon: string;
  author?: string;
}

export interface CrmWalletAdjustPayload {
  entityType: string;
  entityId: string;
  amount: number;
  type: "credit" | "debit";
  reason: string;
}

export interface CrmCommunicationPayload {
  entityType: string;
  entityId: string;
  channel: "whatsapp" | "push" | "sms" | "email";
  title: string;
  message: string;
  couponCode?: string;
}

export interface CrmBulkActionPayload {
  action: "notify" | "tag" | "status";
  entityType: string;
  ids: string[];
  payload: Record<string, any>;
}

function buildFilterParams(params: Partial<CrmFilters> & { refresh?: boolean; limit?: number; search?: string }): string {
  const sp = new URLSearchParams();
  if (params.timeframe && params.timeframe !== "all") sp.set("timeframe", params.timeframe);
  if (params.dateFrom) sp.set("date_from", params.dateFrom);
  if (params.dateTo) sp.set("date_to", params.dateTo);
  if (params.state && params.state !== "all") sp.set("state", params.state);
  if (params.city && params.city !== "all") sp.set("city", params.city);
  if (params.pincode && params.pincode !== "all") sp.set("pincode", params.pincode);
  if (params.entityType && params.entityType !== "all") sp.set("entity_type", params.entityType);
  if (params.status && params.status !== "all") sp.set("status", params.status);
  if (params.partnerTrack && params.partnerTrack !== "all") sp.set("partner_track", params.partnerTrack);
  if (params.paymentMode && params.paymentMode !== "all") sp.set("payment_mode", params.paymentMode);
  if (params.cohort && params.cohort !== "all") sp.set("cohort", params.cohort);
  if (params.q) sp.set("q", params.q);
  if (params.search) sp.set("search", params.search);
  if (params.limit) sp.set("limit", String(params.limit));
  if (params.refresh) sp.set("refresh", "true");
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

export async function fetchCrmLocations(refresh = false): Promise<CrmLocationData> {
  return apiGetJson<CrmLocationData>(`/api/admin/crm/locations${refresh ? "?refresh=true" : ""}`);
}

export async function searchCrmEntities(
  filters: Partial<CrmFilters> & { limit?: number; refresh?: boolean }
): Promise<CrmSearchResponse> {
  return apiGetJson<CrmSearchResponse>(`/api/admin/crm/search${buildFilterParams(filters)}`);
}

export async function fetchCrmGeoPulse(filters: Partial<CrmFilters>): Promise<CrmCommandDataset> {
  return apiGetJson<CrmCommandDataset>(`/api/admin/crm/geo-pulse${buildFilterParams(filters)}`);
}

export async function fetchCrmKpiDetail(
  kpiKey: string,
  filters: Partial<CrmFilters>,
  search = "",
  limit = 300
): Promise<CrmKpiDrilldownResponse> {
  return apiGetJson<CrmKpiDrilldownResponse>(
    `/api/admin/crm/kpi/${encodeURIComponent(kpiKey)}${buildFilterParams({ ...filters, search, limit })}`
  );
}

export async function fetchCrmLeaderboard(filters: Partial<CrmFilters>): Promise<CrmLeaderboardResponse> {
  return apiGetJson<CrmLeaderboardResponse>(`/api/admin/crm/leaderboard${buildFilterParams(filters)}`);
}

export async function fetchCrmDeepProfile(
  entityType: CrmEntityType,
  id: string
): Promise<CrmProfileResponse> {
  return apiGetJson<CrmProfileResponse>(
    `/api/admin/crm/profile/${encodeURIComponent(entityType)}/${encodeURIComponent(id)}`
  );
}

export async function updateCrmProfile(
  entityType: CrmEntityType,
  id: string,
  patch: Record<string, any>
): Promise<{ ok: boolean; profile: Record<string, any> }> {
  return apiPutJson(
    `/api/admin/crm/profile/${encodeURIComponent(entityType)}/${encodeURIComponent(id)}`,
    patch
  );
}

export async function fetchCrmNotes(entityType: string, entityId: string): Promise<CrmNote[]> {
  const res = await apiGetJson<{ notes: CrmNote[] }>(
    `/api/admin/crm/notes/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}`
  );
  return res.notes || [];
}

export async function addCrmNote(
  entityType: string,
  entityId: string,
  data: { note: string; priority?: "normal" | "urgent" | "high"; followUpDate?: string; category?: string }
): Promise<CrmNote> {
  const res = await apiPostJson<{ status: string; note: CrmNote }>(
    `/api/admin/crm/notes/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}`,
    data
  );
  return res.note;
}

export async function deleteCrmNote(noteId: string): Promise<void> {
  await apiDeleteJson(`/api/admin/crm/notes/${encodeURIComponent(noteId)}`);
}

export async function updateCrmTags(
  entityType: string,
  entityId: string,
  tags: string[]
): Promise<string[]> {
  const res = await apiPostJson<{ status: string; tags: string[] }>(
    `/api/admin/crm/tags/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}`,
    { tags }
  );
  return res.tags || tags;
}

export async function adjustCrmWallet(
  payload: CrmWalletAdjustPayload
): Promise<{ previousBalance: number; newBalance: number; transactionId: string }> {
  return apiPostJson("/api/admin/crm/wallet-adjust", payload);
}

export async function adjustCrmLoyalty(payload: {
  entityId: string;
  points: number;
  reason: string;
}): Promise<{ ok: boolean; previousPoints: number; newPoints: number; level: string }> {
  return apiPostJson("/api/admin/crm/loyalty-adjust", payload);
}

export async function updateCrmStatus(payload: {
  entityType: string;
  entityId: string;
  status: string;
  reason?: string;
}): Promise<void> {
  await apiPostJson("/api/admin/crm/update-status", payload);
}

export async function reviewCrmKyc(
  entityType: CrmEntityType,
  entityId: string,
  payload: { decision: "verified" | "rejected"; reason?: string; rejectedDocuments?: string[] }
): Promise<any> {
  return apiPostJson(
    `/api/admin/crm/kyc/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}/review`,
    payload
  );
}

export async function revokeCrmSessions(
  entityType: CrmEntityType,
  entityId: string
): Promise<{ ok: boolean; revokedAt: string }> {
  return apiPostJson(
    `/api/admin/crm/profile/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}/revoke-sessions`,
    {}
  );
}

export async function executeDpdpErasure(
  entityType: CrmEntityType,
  entityId: string,
  reason: string
): Promise<{ ok: boolean; dpdpErased: boolean; erasedAt: string }> {
  return apiPostJson(
    `/api/admin/crm/dpdp/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}/erase`,
    { reason }
  );
}

export async function sendCrmCommunication(
  payload: CrmCommunicationPayload
): Promise<{ status: string; communicationId: string; deliveryStatus?: string; error?: string }> {
  return apiPostJson("/api/admin/crm/send-communication", payload);
}

export async function fetchCrmTimeline(
  entityType: string,
  entityId: string
): Promise<CrmTimelineItem[]> {
  const res = await apiGetJson<{ timeline: CrmTimelineItem[] }>(
    `/api/admin/crm/timeline/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}`
  );
  return res.timeline || [];
}

export async function performCrmBulkAction(
  payload: CrmBulkActionPayload
): Promise<{ affectedCount: number }> {
  const res = await apiPostJson<{ status: string; affectedCount: number }>(
    "/api/admin/crm/bulk-action",
    payload
  );
  return { affectedCount: res.affectedCount || payload.ids.length };
}

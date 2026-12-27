/** GET/POST /api/admin/partners/* — live partners & Partner 360 from the shared backend. */
import { apiGetJson, apiPostJson, apiPutJson } from "@/api/core/transport";
import { formatPartnerId } from "../lib/format-ids";

export type PartnerDashboardStats = {
  totalPartners: number;
  activePartners: number;
  pendingApproval: number;
  suspendedPartners: number;
  permanentlyBlocked: number;
  temporarilyDisabled: number;
  onlinePartners: number;
  offlinePartners: number;
  processingOrders: number;
  delayedOrders: number;
  newPartnersToday: number;
  newPartnersThisMonth: number;
  totalPartnerRevenue: number;
  totalPartnerEarnings: number;
  totalCommission: number;
  pendingPartnerPayout: number;
  completedSettlement: number;
  pendingSettlement: number;
  totalOrdersProcessed: number;
  totalOrdersCompleted: number;
  cancellationRate: number;
  averageProcessingTime: string;
  customerRating: number;
  complaintRate: number;
};

export type BackendPartnerItem = {
  id: string;
  rawId?: string;
  code?: string;
  partnerId?: string;
  businessName: string;
  ownerName: string;
  phone: string;
  email: string;
  city: string;
  zone: string;
  serviceCategories: string[];
  totalOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  revenue: number;
  partnerEarnings: number;
  commission: number;
  rating: number;
  status: "ACTIVE" | "PENDING_APPROVAL" | "UNDER_REVIEW" | "TEMPORARILY_SUSPENDED" | "PERMANENTLY_BLOCKED" | "REJECTED" | "INACTIVE";
  kycStatus: "Verified" | "Pending" | "Rejected";
  joinedDate: string;
  lastActive: string;
  tags: string[];
  isOnline: boolean;
  deliveryFleetMode?: string;
  usesOwnRiders?: boolean;
  resubmitted?: boolean;
  resubmittedAt?: string;
  resubmissionCount?: number;
  rejectionReason?: string;
  logo?: string;
  ownerPhoto?: string;
  banner?: string;
  address?: string;
  pincode?: string;
  area?: string;
  latitude?: number | null;
  longitude?: number | null;
  aadhaar?: string;
  pan?: string;
  gstin?: string;
  gstRegistrationType?: "unregistered" | "regular" | string;
  entityType?: "individual_huf" | "company_llp_firm" | string;
  isGstRegistered?: boolean;
  partnerType?: "independent" | "regional_chain" | "franchise_collab" | string;
  parentBrandName?: string;
  franchiseNocUrl?: string;
  franchiseNocVerified?: boolean;
  tumbleDryerVerified?: boolean;
  minimumOrderValue?: number;
  deliverySubsidyOwner?: "partner" | "platform" | string;
  commissionRate?: number;
  fyGmv?: number;
  gstThresholdAlertLevel?: "none" | "warning" | "critical" | "breached" | string;
  gstThresholdAlertMessage?: string;
  bankName?: string;
  accountNumber?: string;
  ifsc?: string;
  accountHolder?: string;
  aadhaarFront?: string;
  aadhaarBack?: string;
  panCard?: string;
  chequePhoto?: string;
  signatureUrl?: string;
  agreementStatus?: "APPROVED" | "PENDING_SIGNATURE" | string;
  agreementApproved?: boolean;
  agreementSignedAt?: string;
  agreementToken?: string;
};

export type BackendPartnerListPage = {
  items: BackendPartnerItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type AdminPartner = BackendPartnerItem;

export type PartnerActivityItem = {
  id: string;
  category: "orders" | "store_status" | "finance" | "catalog" | "kyc" | "security" | string;
  event: string;
  title: string;
  description: string;
  actor: string;
  time: string;
  timestamp: string;
  tone?: "success" | "warning" | "danger" | "info" | "default";
  orderId?: string;
  orderCode?: string;
  metadata?: Record<string, any>;
};

export type Partner360Data = {
  header: {
    id: string;
    businessName: string;
    ownerName: string;
    phone: string;
    email: string;
    city: string;
    zone: string;
    status: string;
    kycStatus: string;
    rating: number;
    joinedDate: string;
    registrationTimestamp?: string;
    approvedAt?: string;
    approvedBy?: string;
    lastActive: string;
    lastLoginTimestamp?: string;
    tags: string[];
    activeOrdersCount: number;
    isOpen?: boolean;
    isOnline?: boolean;
    isLive?: boolean;
    operationalHours?: string;
    turnaroundHours?: number;
    deliveryRadiusKm?: number;
    deliveryFleetMode?: string;
    usesOwnRiders?: boolean;
    partnerType?: string;
    parentBrandName?: string | null;
    franchiseNocUrl?: string | null;
    franchiseNocVerified?: boolean;
    tumbleDryerVerified?: boolean;
    minimumOrderValue?: number;
    deliverySubsidyOwner?: string;
    commissionRate?: number;
    resubmitted?: boolean;
    resubmittedAt?: string;
    resubmissionCount?: number;
    rejectionReason?: string;
    logo?: string;
    ownerPhoto?: string;
    banner?: string;
    address?: string;
    pincode?: string;
    area?: string;
    latitude?: number | null;
    longitude?: number | null;
    aadhaar?: string;
    pan?: string;
    bankName?: string;
    accountNumber?: string;
    ifsc?: string;
    accountHolder?: string;
    aadhaarFront?: string;
    aadhaarBack?: string;
    panCard?: string;
    chequePhoto?: string;
    signatureUrl?: string;
    dob?: string;
    gender?: string;
    openingTime?: string;
    closingTime?: string;
    gallery?: string[];
    servicePincodes?: string[];
    category?: string;
    signedAt?: string;
    agreementStatus?: string;
    agreementApproved?: boolean;
    agreementSignedAt?: string;
    agreementToken?: string;
    commissionRatePct?: number;
    partnerSharePct?: number;
  };
  overview: {
    totalOrders: number;
    completedOrders: number;
    cancelledOrders: number;
    activeOrders: number;
    processingOrders: number;
    delayedOrders: number;
    revenue: number;
    grossRevenue: number;
    earnings: number;
    partnerEarnings: number;
    commission: number;
    commissionEarned: number;
    pendingPayout: number;
    settledPayout?: number;
    todayOrders?: number;
    todayGmv?: number;
    todayEarnings?: number;
    todayCommission?: number;
    lifetimeOrders?: number;
    lifetimeGmv?: number;
    lifetimeEarnings?: number;
    lifetimeCommission?: number;
    aov: number;
    averageOrderValue: number;
    avgProcessingTime: string;
    rating: number;
    complaintRate: string;
    customerSatisfaction: string;
    lastOrder: string;
    lastActive: string;
  };
  orders: Array<{
    id: string;
    orderId?: string;
    customer: string;
    customerName?: string;
    services: string;
    itemsCount?: number;
    amount: number;
    totalAmount?: number;
    partnerEarnings: number;
    commission: number;
    rider: string;
    status: string;
    paymentStatus: string;
    createdAt: string;
  }>;
  deliveries: {
    totalOrdersReceived: number;
    processedByPartner: number;
    processedCount?: number;
    pickedUpByRider: number;
    riderPickedUpCount?: number;
    deliveredByRider: number;
    deliveredCount?: number;
    readyOrders: number;
    outForDelivery: number;
    cancelled: number;
    delayed: number;
  };
  earnings: {
    grossAmount: number;
    commissionDeducted: number;
    netEarning: number;
    history?: Array<{
      id: string;
      orderCode: string;
      service: string;
      grossAmount: number;
      commission: number;
      partnerEarning: number;
      status: string;
      date: string;
    }>;
  };
  commission: {
    currentRate: number;
    activeRate?: number;
    tier?: string;
    hierarchy: string;
    history: Array<{ rate: string; reason: string; admin: string; date: string }>;
  };
  wallet: {
    balance?: number;
    currentBalance: number;
    pendingEarnings: number;
    availableBalance: number;
    paidAmount: number;
    totalPaidOut?: number;
    totalDisbursed?: number;
    transactions: Array<{ id: string; type: string; amount: number; ref: string; date: string }>;
  };
  settlements: Array<{
    id: string;
    utr?: string;
    amount: number;
    ordersCount?: number;
    ordersIncluded: number;
    paymentReference: string;
    date: string;
    createdAt?: string;
    status: string;
  }>;
  incentives: {
    targetOrders?: number;
    currentOrders?: number;
    eligibleBonus?: string;
    status?: string;
    name?: string;
    target?: string;
    progress?: string;
    eligibleAmount?: string;
  };
  penalties: {
    totalPenalty?: number;
    lateRejectionCount?: number;
    slaBreachCount?: number;
    list?: Array<{
      id: string;
      reason: string;
      amount: string;
      status: string;
      date: string;
    }>;
  };
  services: Array<{
    name: string;
    enabled: boolean;
    orders: number;
    price: string;
  }>;
  pricing: Array<{
    service: string;
    defaultPrice: string;
    partnerPrice: string;
    override: string;
  }>;
  kyc: {
    status: string;
    gstRegistrationType?: string;
    gstin: string;
    pan: string;
    bankName: string;
    accountNumber: string;
    ifsc: string;
    ownerVerified: boolean;
    gstinVerified?: boolean;
    panVerified?: boolean;
    aadhaarVerified?: boolean;
    utilityBillVerified?: boolean;
    chequeVerified?: boolean;
    bankVerified?: boolean;
    agreementSigned?: boolean;
    signedByName?: string;
    signedAt?: string;
    agreementVersion?: string;
    resubmitted?: boolean;
    resubmittedAt?: string;
    resubmissionCount?: number;
    rejectionReason?: string;
    aadhaar?: string;
    aadhaarMasked?: string;
    accountHolder?: string;
    address?: string;
    pincode?: string;
    area?: string;
    logo?: string;
    ownerPhoto?: string;
    banner?: string;
    aadhaarFront?: string;
    aadhaarBack?: string;
    panCard?: string;
    chequePhoto?: string;
    signatureUrl?: string;
    dob?: string;
    gender?: string;
    openingTime?: string;
    closingTime?: string;
    servicePincodes?: string[];
    category?: string;
    agreementStatus?: string;
    agreementApproved?: boolean;
    agreementSignedAt?: string;
    agreementToken?: string;
  };
  agreement?: {
    signed: boolean;
    status?: string;
    signerName?: string;
    signedAt?: string;
    ipAddress?: string;
    agreementToken?: string;
  };
  documents: Array<{
    name?: string;
    type: string;
    number: string;
    status: string;
    date: string;
    url?: string;
  }>;
  ratings: {
    score?: number;
    overall: number;
    totalReviews?: number;
    distribution: Record<string, number>;
    reviews: Array<{ customer: string; rating: number; comment: string; date: string }>;
  };
  complaints: {
    totalCount?: number;
    resolvedCount?: number;
    openCount?: number;
    list?: Array<{
      id: string;
      subject: string;
      priority: string;
      status: string;
      date: string;
    }>;
  };
  customers: {
    uniqueCount?: number;
    uniqueCustomers: number;
    repeatRate: string;
    retentionRate: string;
  };
  notifications: Array<{
    title: string;
    body: string;
    date: string;
    sentAt?: string;
    status: string;
  }>;
  activity: PartnerActivityItem[];
  activityLog?: Array<{
    action: string;
    timestamp: string;
    category?: string;
  }>;
  security: {
    lastLogin: string;
    lastActive?: string;
    deviceInfo?: string;
    ip?: string;
    activeSessions: number;
    device: string;
  };
  specs?: {
    floorAreaSqFt: number;
    washersCount: number;
    washersCapacityKg: number;
    dryersCount: number;
    dryersCapacityKg: number;
    ironingTablesCount: number;
    steamBoilerType: string;
    staffCount: number;
    dailyProcessingCapacityKg: number;
  };
  auditLogs: Array<{
    actor?: string;
    admin: string;
    action: string;
    details?: string;
    reason: string;
    timestamp?: string;
    at: string;
  }>;
  internalNotes: Array<{
    id: string;
    note: string;
    author: string;
    at: string;
  }>;
  ownFleetStaff?: Array<{
    id: string;
    name: string;
    phone: string;
    vehicle: string;
    plate: string;
    status: string;
    isOnline: boolean;
    trips: number;
    cashOnHand: number;
  }>;
  approvalRequests?: Array<{
    id: string;
    requestType: string;
    status: string;
    reason?: string;
    rejectionReason?: string;
    reviewedBy?: string;
    requestedChanges?: Record<string, any>;
    previousValues?: Record<string, any>;
    submittedAt?: string;
    reviewedAt?: string;
  }>;
};

/** GET /api/admin/partners/stats */
export async function fetchPartnerStats(): Promise<PartnerDashboardStats> {
  return apiGetJson<PartnerDashboardStats>("/api/admin/partners/stats");
}

/** GET /api/admin/partners */
export async function fetchPartners(page = 1, pageSize = 100, q?: string, status?: string, city?: string): Promise<AdminPartner[]> {
  let url = `/api/admin/partners?page=${page}&pageSize=${pageSize}`;
  if (q) url += `&q=${encodeURIComponent(q)}`;
  if (status && status !== "all") url += `&status=${encodeURIComponent(status)}`;
  if (city && city !== "all") url += `&city=${encodeURIComponent(city)}`;

  const res = await apiGetJson<BackendPartnerListPage>(url);
  const items = res.items || [];

  return items.map((p) => {
    const cleanCity = String(p.city || "").trim();
    const rawPhone = String(p.phone || "").trim();
    const cleanPartnerId = formatPartnerId(p.code || p.partnerId || p.id);
    let name = p.businessName || `Partner Store #${cleanPartnerId}`;
    if (name === "QuickPress Partner Store") {
      name = `QuickPress Partner Store (${cleanPartnerId.replace("PRT-", "")})`;
    }

    return {
      ...p,
      rawId: p.rawId || p.id || cleanPartnerId,
      id: cleanPartnerId,
      partnerId: cleanPartnerId,
      businessName: p.businessName || name,
      city: cleanCity,
      phone: rawPhone,
      logo: p.logo || p.ownerPhoto || "",
      ownerPhoto: p.ownerPhoto || p.logo || "",
      banner: p.banner || "",
      revenue: Number(p.revenue || 0),
      partnerEarnings: Number(p.partnerEarnings || 0),
      commission: Number(p.commission || 0),
      rating: Number(p.rating || 5.0),
    };
  });
}

/** GET /api/admin/partners/{id}/360 */
export async function fetchPartner360(id: string): Promise<Partner360Data> {
  const data = await apiGetJson<Partner360Data>(`/api/admin/partners/${encodeURIComponent(id)}/360`);
  if (!data || !data.header) return data;

  if (data.overview) {
    data.overview.grossRevenue = Number(data.overview.grossRevenue || data.overview.revenue || 0);
    data.overview.partnerEarnings = Number(data.overview.partnerEarnings || data.overview.earnings || 0);
    data.overview.commission = Number(data.overview.commission || data.overview.commissionEarned || 0);
  }

  // Filter out fake hardcoded reviews
  if (data.ratings && Array.isArray(data.ratings.reviews)) {
    data.ratings.reviews = data.ratings.reviews.filter((r) => r.customer !== "Ankit V.");
  }

  // Filter out fake hardcoded penalties
  if (data.penalties && Array.isArray(data.penalties.list)) {
    data.penalties.list = data.penalties.list.filter((p) => p.id !== "PEN-101");
  }

  // Filter out fake hardcoded settlements
  if (Array.isArray(data.settlements)) {
    data.settlements = data.settlements.filter((s) => s.id !== "SET-991823" && s.utr !== "BANK-UTR-99812401");
  }

  // Sanitize document numbers
  if (Array.isArray(data.documents)) {
    data.documents = data.documents.map((d) => {
      let num = d.number;
      if (num === "AAACQ1234F" || num === "09AAACQ1234F1Z9" || num === "UIDAI-EKYC-VERIFIED") {
        num = "Pending Verification";
      }
      return { ...d, number: num };
    });
  }

  return data;
}

/** POST /api/admin/partners/{id}/approve */
export async function approvePartner(id: string, pan?: string) {
  return apiPostJson<{ ok: boolean; status: string }>(
    `/api/admin/partners/${encodeURIComponent(id)}/approve`,
    pan ? { pan: pan.trim().toUpperCase() } : {},
  );
}

/** POST /api/admin/partners/{id}/resend-agreement */
export async function resendPartnerAgreement(id: string) {
  return apiPostJson<{ ok: boolean; message: string; agreementToken?: string }>(
    `/api/admin/partners/${encodeURIComponent(id)}/resend-agreement`
  );
}

/** POST /api/admin/partners/{id}/suspend */
export async function suspendPartner(id: string, payload: { reason: string; startDate?: string; endDate?: string; internalNote?: string }) {
  return apiPostJson<{ ok: boolean; status: string; activeOrdersCount: number }>(`/api/admin/partners/${encodeURIComponent(id)}/suspend`, payload);
}

/** POST /api/admin/partners/{id}/block */
export async function blockPartner(id: string, payload: { reason: string; internalNote?: string }) {
  return apiPostJson<{ ok: boolean; status: string; activeOrdersCount: number }>(`/api/admin/partners/${encodeURIComponent(id)}/block`, payload);
}

/** POST /api/admin/partners/{id}/unblock */
export async function unblockPartner(id: string, reason = "Admin unblocked partner") {
  return apiPostJson<{ ok: boolean; status: string }>(`/api/admin/partners/${encodeURIComponent(id)}/unblock`, { reason });
}

/** POST /api/admin/partners/{id}/kyc */
export async function updatePartnerKyc(id: string, payload: { status: string; reason?: string }) {
  return apiPostJson<{ ok: boolean; kycStatus: string }>(`/api/admin/partners/${encodeURIComponent(id)}/kyc`, payload);
}

/** POST /api/admin/partners/{id}/reject */
export async function rejectPartner(id: string, payload?: { reason: string }) {
  return apiPostJson<{ ok: boolean; status: string }>(`/api/admin/partners/${encodeURIComponent(id)}/reject`, payload || {});
}

/** POST /api/admin/partners/{id}/commission */
export async function updatePartnerCommission(id: string, payload: { commissionRate: number; serviceRates?: Record<string, number> }) {
  return apiPostJson<{ ok: boolean; commissionRate: number }>(`/api/admin/partners/${encodeURIComponent(id)}/commission`, payload);
}

/** POST /api/admin/partners/{id}/wallet/adjust */
export async function adjustPartnerWallet(id: string, payload: { amount: number; type?: "credit" | "debit"; reason: string }) {
  return apiPostJson<{ ok: boolean; newBalance: number }>(`/api/admin/partners/${encodeURIComponent(id)}/wallet/adjust`, payload);
}

/** POST /api/admin/partners/{id}/notes */
export async function addPartnerNote(id: string, note: string) {
  return apiPostJson<{ id: string; note: string; author: string; at: string }>(`/api/admin/partners/${encodeURIComponent(id)}/notes`, { note });
}

/** POST /api/admin/partners/{id}/tags */
export async function updatePartnerTags(id: string, tags: string[]) {
  return apiPostJson<{ ok: boolean; tags: string[] }>(`/api/admin/partners/${encodeURIComponent(id)}/tags`, { tags });
}

/** POST /api/admin/partners/{id}/notify */
export async function sendPartnerNotification(id: string, payload: { title: string; body: string }) {
  return apiPostJson<{ ok: boolean; sent: boolean }>(`/api/admin/partners/${encodeURIComponent(id)}/notify`, payload);
}

export async function setPartnerStatus(id: string, action: "approve" | "reject" | "suspend" | "activate") {
  if (action === "suspend") {
    return suspendPartner(id, { reason: "Admin quick suspension action" });
  }
  if (action === "approve" || action === "activate") {
    return approvePartner(id);
  }
  return blockPartner(id, { reason: "Admin quick rejection action" });
}

/** POST /api/admin/partners */
export async function createPartner(payload: {
  businessName: string;
  ownerName: string;
  phone: string;
  email?: string;
  city: string;
  zone?: string;
  address?: string;
  gstin?: string;
  pan?: string;
  gstRegistrationType?: string;
  partnerType?: string;
  parentBrandName?: string;
  franchiseNocUrl?: string;
  franchiseNocVerified?: boolean;
  tumbleDryerVerified?: boolean;
  minimumOrderValue?: number;
  deliveryFleetMode?: string;
  usesOwnRiders?: boolean;
  deliverySubsidyOwner?: string;
  commissionRate?: number;
  latitude?: number;
  longitude?: number;
}) {
  return apiPostJson<AdminPartner>("/api/admin/partners", payload);
}

export async function updatePartner(id: string, payload: Record<string, unknown>) {
  return apiPutJson<Record<string, unknown>>(`/api/admin/partners/${encodeURIComponent(id)}`, payload);
}

/** GET /api/maps/geocode — resolve real coordinates for a store address */
export async function geocodeStoreAddress(address: string): Promise<{
  latitude: number;
  longitude: number;
  formattedAddress?: string;
  area?: string;
  city?: string;
  pincode?: string;
}> {
  return apiGetJson(`/api/maps/geocode?address=${encodeURIComponent(address)}`);
}

export async function fetchPartner(id: string) {
  return fetchPartner360(id);
}

/** GET /api/admin/partners/{id}/activities */
export async function fetchPartnerActivities(id: string, category?: string, limit = 50): Promise<PartnerActivityItem[]> {
  let url = `/api/admin/partners/${encodeURIComponent(id)}/activities?limit=${limit}`;
  if (category && category !== "all") url += `&category=${encodeURIComponent(category)}`;
  return apiGetJson<PartnerActivityItem[]>(url);
}

// =========================================================================
// Partners Command Center, Separated Cohorts, KPI Drilldowns & Request History
// =========================================================================

export type PartnersTimeframe = "today" | "yesterday" | "7d" | "30d" | "this_month" | "all";

export interface PartnersFilters {
  timeframe: PartnersTimeframe;
  dateFrom?: string;
  dateTo?: string;
  city: string;
  pincode: string;
  track: string;
  gstType: string;
  fleet: string;
  status: string;
  kycStatus: string;
  q: string;
}

export const DEFAULT_PARTNERS_FILTERS: PartnersFilters = {
  timeframe: "all",
  dateFrom: "",
  dateTo: "",
  city: "all",
  pincode: "all",
  track: "all",
  gstType: "all",
  fleet: "all",
  status: "all",
  kycStatus: "all",
  q: "",
};

export interface PartnerCohortBucket {
  key: string;
  label: string;
  count: number;
  activeCount: number;
  onlineCount: number;
  orders: number;
  gmv: number;
  lifetimeEarnings: number;
  todayEarnings: number;
  commission: number;
  walletBalance: number;
  pendingSettlement: number;
  avgCommissionPct: number;
}

export interface PartnerCommandRow extends BackendPartnerItem {
  area: string;
  pincode: string;
  servicePincodes: string[];
  partnerType: "independent" | "regional_chain" | "franchise_collab" | string;
  parentBrandName: string;
  franchiseNocVerified: boolean;
  tumbleDryerVerified: boolean;
  deliveryFleetMode: "partner_own_fleet" | "quickpress_fleet" | string;
  usesOwnRiders: boolean;
  deliverySubsidyOwner: string;
  gstRegistrationType: "unregistered" | "regular" | string;
  isGstRegistered: boolean;
  gstin: string;
  pan: string;
  entityType: string;
  commissionRate: number;
  commissionRatePct: number;
  minimumOrderValue: number;
  lifetimeOrders: number;
  lifetimeGmv: number;
  lifetimeEarnings: number;
  lifetimeCommission: number;
  todayOrders: number;
  todayGmv: number;
  todayEarnings: number;
  walletBalance: number;
  settledPayout: number;
  pendingSettlement: number;
  reviewsCount: number;
  complaintsCount: number;
  openComplaintsCount: number;
  ownFleetStaffCount: number;
  pendingRequestsCount: number;
  fyGmv: number;
  fyGmvUtilizationPct: number;
  gstThresholdAlertLevel: string;
  gstThresholdAlertMessage: string;
  isSlaWatch: boolean;
}

export interface PartnersCommandDataset {
  filtersApplied: Record<string, any>;
  facets: {
    cities: string[];
    pincodes: string[];
  };
  kpis: {
    total_partners: { value: number; isCount: boolean; active: number; online: number; pending: number };
    partner_gmv: { value: number; isCount: boolean; commission: number; orders: number };
    partner_lifetime_payout: { value: number; isCount: boolean; settled: number; pendingSettlement: number; walletTotal: number };
    partner_today_earnings: { value: number; isCount: boolean; todayOrders: number; todayGmv: number };
    partner_requests_queue: { value: number; isCount: boolean; pendingRequests: number; pendingOnboarding: number; approvedHistory: number; rejectedHistory: number };
    partner_sla_compliance: { value: number; isCount: boolean; openComplaints: number; gstAlerts: number; suspendedOrBlocked: number };
  };
  cohorts: {
    gstComparison: PartnerCohortBucket[];
    trackComparison: PartnerCohortBucket[];
    fleetComparison: PartnerCohortBucket[];
  };
  charts: {
    dailyTrend: Array<{ date: string; gmv: number; earnings: number; commission: number; orders: number }>;
    segmentComparison: Array<{ segment: string; gmv: number; earnings: number; stores: number }>;
    cityShare: Array<{ label: string; value: number; count: number }>;
  };
  requestsSummary: {
    pendingChangeRequests: number;
    approvedChangeRequests: number;
    rejectedChangeRequests: number;
    totalChangeRequests: number;
    recentAuditApprovals: number;
  };
  partners: PartnerCommandRow[];
}

export interface PartnersKpiDrilldownResponse {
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
  dayBreakdown: Array<{ date: string; count: number; amount: number }>;
  cityBreakdown: Array<{ city: string; count: number; amount: number }>;
  columns: Array<{ key: string; label: string }>;
  rows: Array<Record<string, any>>;
  totalRows: number;
}

export interface PartnerApprovalHistoryItem {
  id: string;
  source: "change_request" | "admin_audit" | string;
  partnerId: string;
  rawPartnerId: string;
  businessName: string;
  requestType: string;
  label: string;
  status: "pending" | "approved" | "rejected" | string;
  summary: string;
  requestedChanges: Record<string, any>;
  previousValues: Record<string, any>;
  reason: string;
  rejectionReason: string;
  reviewedBy: string;
  submittedAt: string;
  reviewedAt: string;
  timestamp: string;
}

export interface PartnerRequestsHistoryResponse {
  ok: boolean;
  counts: {
    total: number;
    pending: number;
    approved: number;
    rejected: number;
  };
  items: PartnerApprovalHistoryItem[];
}

function buildPartnersParams(filters: Partial<PartnersFilters>): Record<string, string> {
  const params: Record<string, string> = {};
  if (filters.timeframe) params["timeframe"] = filters.timeframe;
  if (filters.dateFrom) params["date_from"] = filters.dateFrom;
  if (filters.dateTo) params["date_to"] = filters.dateTo;
  if (filters.city && filters.city !== "all") params["city"] = filters.city;
  if (filters.pincode && filters.pincode !== "all") params["pincode"] = filters.pincode;
  if (filters.track && filters.track !== "all") params["track"] = filters.track;
  if (filters.gstType && filters.gstType !== "all") params["gst_type"] = filters.gstType;
  if (filters.fleet && filters.fleet !== "all") params["fleet"] = filters.fleet;
  if (filters.status && filters.status !== "all") params["status"] = filters.status;
  if (filters.kycStatus && filters.kycStatus !== "all") params["kycStatus"] = filters.kycStatus;
  if (filters.q && filters.q.trim()) params["q"] = filters.q.trim();
  return params;
}

export async function fetchPartnersCommand(filters: Partial<PartnersFilters> = {}): Promise<PartnersCommandDataset> {
  return apiGetJson<PartnersCommandDataset>("/api/admin/partners/command", {
    params: buildPartnersParams(filters),
  });
}

export async function fetchPartnersKpiDetail(
  kpiKey: string,
  filters: Partial<PartnersFilters> = {},
  search = "",
  limit = 300,
): Promise<PartnersKpiDrilldownResponse> {
  return apiGetJson<PartnersKpiDrilldownResponse>(`/api/admin/partners/kpi/${encodeURIComponent(kpiKey)}`, {
    params: {
      ...buildPartnersParams(filters),
      ...(search.trim() ? { search: search.trim() } : {}),
      limit,
    },
  });
}

export async function fetchPartnerRequestsHistory(opts: {
  status?: string;
  partnerId?: string;
  q?: string;
} = {}): Promise<PartnerRequestsHistoryResponse> {
  return apiGetJson<PartnerRequestsHistoryResponse>("/api/admin/partners/requests-history", {
    params: {
      ...(opts.status && opts.status !== "all" ? { status: opts.status } : {}),
      ...(opts.partnerId ? { partner_id: opts.partnerId } : {}),
      ...(opts.q && opts.q.trim() ? { q: opts.q.trim() } : {}),
    },
  });
}


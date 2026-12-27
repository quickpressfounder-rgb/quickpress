/** GET/POST/PUT /api/admin/riders/* — live riders from the shared backend. */
import { apiDeleteJson, apiGetJson, apiPostJson, apiPutJson } from "@/api/core/transport";
import { formatCaptainId } from "../lib/format-ids";

export type AdminRider = {
  id: string;
  name: string;
  phone: string;
  email: string;
  city: string;
  zone: string;
  vehicle: string;
  plate: string;
  trips: number;
  rating: string;
  wallet: string;
  walletRaw: number;
  codCash: string;
  codCashRaw: number;
  bankName: string;
  accountLast4: string;
  ifsc: string;
  upiId: string;
  joinedOn: string;
  registrationTimestamp: string;
  lastActive: string;
  lastLoginTimestamp: string;
  kyc: "Verified" | "Pending" | "Rejected";
  live: "Online" | "Offline" | "On delivery";
  status: "Active" | "Pending" | "Suspended";
  profilePhoto?: string | undefined;
  approvedAt?: string | undefined;
  approvedBy?: string | undefined;
  resubmitted?: boolean | undefined;
  resubmittedAt?: string | undefined;
  resubmissionCount?: number | undefined;
  rejectionReason?: string | undefined;
  agreementStatus?: "APPROVED" | "PENDING_SIGNATURE" | "REJECTED" | string | undefined;
  agreementApproved?: boolean | undefined;
  agreementSignedAt?: string | undefined;
  agreementToken?: string | undefined;
  riderType?: "quickpress_fleet" | "partner_own_fleet" | string | undefined;
  employerPartnerId?: string | undefined;
  employerPartnerName?: string | undefined;
  raw?: any;
};

export type RiderStats = {
  totalFleet: number;
  onlineFleet: number;
  onDelivery: number;
  availableDispatch: number;
  kycVerified: number;
  kycPending: number;
  suspendedFleet: number;
  totalTripsDelivered: number;
  totalEarningsPaid: number;
  fleetUtilization: number;
};

export type RidersTimeframe = "today" | "yesterday" | "7d" | "30d" | "this_month" | "all";

export type RidersFilters = {
  timeframe: RidersTimeframe;
  dateFrom?: string;
  dateTo?: string;
  city: string;
  pincode: string;
  fleet: string;
  employerPartnerId: string;
  vehicle: string;
  liveState: string;
  status: string;
  kycStatus: string;
  q: string;
};

export const DEFAULT_RIDERS_FILTERS: RidersFilters = {
  timeframe: "all",
  dateFrom: "",
  dateTo: "",
  city: "all",
  pincode: "all",
  fleet: "all",
  employerPartnerId: "all",
  vehicle: "all",
  liveState: "all",
  status: "all",
  kycStatus: "all",
  q: "",
};

export type RiderCommandRow = {
  id: string;
  rawId: string;
  riderId: string;
  riderType: "quickpress_fleet" | "partner_own_fleet" | string;
  fleetLabel: string;
  employerPartnerId: string;
  employerPartnerName: string;
  name: string;
  phone: string;
  email: string;
  city: string;
  pincode: string;
  zone: string;
  vehicle: string;
  plate: string;
  profilePhoto: string;
  status: string;
  kycStatus: string;
  liveState: "Online" | "On delivery" | "Offline" | string;
  isOnline: boolean;
  trips: number;
  completedTrips: number;
  todayTrips: number;
  lifetimeTrips: number;
  todayEarnings: number;
  lifetimeEarnings: number;
  settledPayout: number;
  pendingPayout: number;
  walletBalance: number;
  codCashInHand: number;
  codLimit: number;
  codOverLimit: boolean;
  rating: number;
  reviewsCount: number;
  openTicketsCount: number;
  totalTicketsCount: number;
  slaDeductionsCount: number;
  slaDeductionAmount: number;
  deliveryKitsCount: number;
  pendingRequestsCount: number;
  hasPendingChangeRequest: boolean;
  riskFlags: string[];
  distanceKm: number;
  joinedAt: string;
  lastActive: string;
  resubmittedAt?: string;
};

export type RidersCohortBucket = {
  key: string;
  label: string;
  count: number;
  activeCount: number;
  onlineCount: number;
  onDeliveryCount: number;
  trips: number;
  lifetimeEarnings: number;
  todayEarnings: number;
  codCashInHand: number;
  settledPayout: number;
  pendingPayout: number;
  avgRating: number;
};

export type RidersCommandDataset = {
  ok: boolean;
  filtersApplied: Record<string, string>;
  summary: {
    totalRiders: number;
    captainsCount: number;
    ownFleetCount: number;
    onlineCount: number;
    onDeliveryCount: number;
    pendingReviewCount: number;
    totalTrips: number;
    completedTrips: number;
    totalDistanceKm: number;
    lifetimePayout: number;
    settledPayout: number;
    pendingPayout: number;
    walletTotal: number;
    todayEarnings: number;
    todayTrips: number;
    codCashInHand: number;
    requestsTotal: number;
    requestsPending: number;
    requestsApproved: number;
    requestsRejected: number;
    slaWatchCount: number;
    codOverLimitCount: number;
    openTicketsCount: number;
    restrictedCount: number;
  };
  cohorts: {
    fleetComparison: RidersCohortBucket[];
    vehicleComparison: RidersCohortBucket[];
    liveComparison: RidersCohortBucket[];
  };
  charts: {
    dailyTrend: Array<{ date: string; orders: number; revenue: number; todayTrips?: number }>;
    cityBreakdown: Array<{ city: string; riders: number; online: number; trips: number; earnings: number; codCash: number }>;
    vehicleBreakdown: Array<{ label: string; value: number; trips: number }>;
  };
  riders: RiderCommandRow[];
  requestsSummary: {
    total: number;
    pending: number;
    approved: number;
    rejected: number;
    ownFleetCount: number;
    captainCount: number;
  };
  facets: {
    cities: string[];
    pincodes: string[];
    employerPartners: Array<{ id: string; name: string }>;
  };
};

export type RiderApprovalHistoryItem = {
  id: string;
  source: string;
  riderId: string;
  rawRiderId: string;
  name: string;
  phone: string;
  city: string;
  riderType: string;
  employerPartnerId: string;
  employerPartnerName: string;
  requestType: string;
  label: string;
  status: "pending" | "approved" | "rejected";
  summary: string;
  requestedChanges: Record<string, any>;
  previousValues: Record<string, any>;
  reason: string;
  rejectionReason: string;
  rejectedDocuments: string[];
  reviewedBy: string;
  submittedAt: string;
  reviewedAt: string;
  timestamp: string;
  isPendingChangeRequest: boolean;
};

export type RiderRequestsHistoryResponse = {
  ok: boolean;
  counts: {
    total: number;
    pending: number;
    approved: number;
    rejected: number;
    ownFleetCount: number;
    captainCount: number;
  };
  items: RiderApprovalHistoryItem[];
};

export type RidersKpiDrilldownResponse = {
  ok: boolean;
  kpiKey: string;
  meta: { title: string; formula: string; isCount: boolean };
  filtersApplied: Record<string, string>;
  headlineValue: number;
  headlineLabel: string;
  isCountHeadline: boolean;
  subStats: Array<{ label: string; value: string | number }>;
  components: Array<{ label: string; value: number }>;
  summaryGroups: Array<{ group: string; count: number; amount: number }>;
  dayBreakdown: Array<{ date: string; count: number; amount: number }>;
  cityBreakdown: Array<{ group: string; count: number; amount: number }>;
  rows: Array<any>;
  facets: RidersCommandDataset["facets"];
};

export type Rider360Profile = AdminRider & {
  fullName?: string;
  fatherName?: string;
  dob?: string;
  gender?: string;
  address?: string;
  state?: string;
  emergencyContact?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  pincode?: string;
  aadhaarNumber?: string;
  panNumber?: string;
  vehicleNumber?: string;
  vehicleBrand?: string;
  vehicleModel?: string;
  vehicleColor?: string;
  rcNumber?: string;
  drivingLicenseNumber?: string;
  accountNumber?: string;
  accountHolder?: string;
  codLimit?: number;
  assignedPincodes?: string[];
  activeSessionId?: string;
  internalNotes?: Array<{ id: string; note: string; author: string; at: string }>;
};

export type Rider360Data = {
  profile: Rider360Profile;
  personal?: {
    fullName: string;
    phone: string;
    email: string;
    city: string;
    fatherName: string;
    dob: string;
    gender: string;
    address: string;
    pincode: string;
    registeredAt: string;
    emergencyContactName: string;
    emergencyContactPhone: string;
    aadhaarNumber?: string;
    panNumber?: string;
  };
  agreement?: {
    isSigned: boolean;
    signedAt: string;
    signerName: string;
    ipAddress: string;
    deviceInfo: string;
    signatureUrl?: string;
  };
  overview: {
    firstLoginAt: string;
    lastLoginAt: string;
    registrationTimestamp: string;
    todayTrips?: number;
    todayEarnings?: number;
    todayDistanceKm?: number;
    lifetimeTrips?: number;
    lifetimeEarnings?: number;
    settledPayout?: number;
    pendingPayout?: number;
    slaDeductionTotal?: number;
    totalTrips: number;
    completedDeliveries: number;
    cancelledDeliveries: number;
    onTimeDeliveryRate: number;
    acceptanceRate: number;
    averageRating: number;
    totalKmCovered: number;
    avgDeliveryTimeMins: number;
    assignedHub: string;
    serviceZone: string;
    batteryLevel: number;
  };
  vehicle: {
    vehicleType: string;
    vehicleBrand?: string;
    vehicleModel: string;
    vehicleNumber: string;
    vehiclePlate?: string;
    drivingLicenseNumber: string;
    dlExpiry?: string;
    rcNumber: string;
    fuelType?: string;
    vehicleColor?: string;
    vehicleYear?: string;
    insuranceExpiry: string;
    pollutionExpiry: string;
  };
  kyc: {
    status: "Verified" | "Pending" | "Rejected";
    verifiedAt: string;
    rejectionReason?: string;
    rejectedDocuments?: string[];
    documents: Array<{
      id: string;
      type: string;
      name: string;
      documentUrl?: string;
      status: "Verified" | "Pending" | "Rejected";
      uploadedAt: string;
      rejectionReason?: string;
    }>;
  };
  trips: Array<{
    id: string;
    orderCode: string;
    service: string;
    partner: string;
    customer: string;
    pickupAddress: string;
    dropAddress: string;
    distanceKm: number;
    earning: number;
    tip: number;
    rating: number;
    status: string;
    placedAt: string;
    deliveredAt: string;
  }>;
  wallet: {
    balance: number;
    codCashInHand: number;
    totalEarnings: number;
    codLimit?: number;
    incentiveBonus: number;
    tipsEarned: number;
    ledger: Array<{
      id: string;
      type: string;
      amount: number;
      balanceBefore: number;
      balanceAfter: number;
      reason: string;
      createdAt: string;
    }>;
  };
  payouts: {
    bankName: string;
    accountNumber: string;
    ifsc: string;
    upiId: string;
    beneficiaryName: string;
    payoutHistory: Array<{
      id: string;
      amount: number;
      utrNumber: string;
      bankRef: string;
      status: string;
      processedAt: string;
    }>;
  };
  shifts: Array<{
    date: string;
    loginAt: string;
    logoutAt: string;
    onlineHours: number;
    ordersCompleted: number;
    status: string;
  }>;
  reviews?: Array<{
    id: string;
    orderCode: string;
    rating: number;
    comment: string;
    tags: string[];
    tipAmount: number;
    author: string;
    createdAt: string;
  }>;
  ratingDistribution?: Record<number, number>;
  complaints?: Array<{
    id: string;
    subject: string;
    category: string;
    priority: string;
    status: string;
    orderCode: string;
    description: string;
    resolutionNotes: string;
    createdAt: string;
  }>;
  deliveryKits?: Array<{
    id: string;
    kitId: string;
    kitName: string;
    city: string;
    status: string;
    paidAt: string;
  }>;
  approvalRequests?: RiderApprovalHistoryItem[];
  security: {
    status: string;
    registrationTimestamp: string;
    lastLoginTimestamp: string;
    deviceInfo: string;
    appVersion: string;
    ipAddress: string;
    activeSessions: number;
    singleDeviceLocked?: boolean;
    loginHistory: Array<{
      device: string;
      ip: string;
      at: string;
      location: string;
      action: string;
    }>;
  };
};

function toAdminRider(row: any): AdminRider {
  const riderId = formatCaptainId(row.code || row.riderId || row.id || row._id);
  const name = row.name || row.fullName || row.displayName || "QuickPress Delivery Rider";
  const phone = row.phone || row.mobile || "—";
  const email = row.email || "—";
  const city = row.city || "";
  const zone = row.zone || "Operational Zone";
  const vehicle = row.vehicle || row.vehicleType || "Motorbike";
  const plate = row.plate || row.vehicleNumber || "—";
  const trips = typeof row.trips === "number" ? row.trips : Number(row.trips ?? 0);
  const rating = (Number(row.rating ?? 5.0)).toFixed(1);
  const isOnline = Boolean(row.isOnline || row.is_available || row.live === "Online" || row.live === "On delivery");

  const isResubmitted = Boolean(row.resubmitted);

  let status: AdminRider["status"] = "Active";
  const rawStatus = String(row.status || "").toLowerCase();
  if (rawStatus === "pending" || isResubmitted) {
    status = "Pending";
  } else if (rawStatus === "suspended" || rawStatus === "rejected") {
    status = "Suspended";
  } else {
    status = "Active";
  }

  let kyc: AdminRider["kyc"] = "Verified";
  const rawKyc = String(row.kyc || row.kycStatus || "").toLowerCase();
  if (rawKyc === "pending" || isResubmitted) {
    kyc = "Pending";
  } else if (rawKyc === "rejected" || status === "Suspended") {
    kyc = "Rejected";
  }

  const walletNum = typeof row.walletRaw === "number" ? row.walletRaw : (typeof row.wallet === "number" ? row.wallet : 0.0);
  const codNum = typeof row.codCashRaw === "number" ? row.codCashRaw : (typeof row.codCash === "number" ? row.codCash : 0.0);

  const regTs = row.registrationTimestamp || row.created_at || row.createdAt || new Date().toISOString();
  const lastLoginTs = row.lastLoginTimestamp || row.updated_at || row.last_login_at || regTs;

  let liveState: AdminRider["live"] = "Offline";
  if (row.live === "On delivery") {
    liveState = "On delivery";
  } else if (isOnline) {
    liveState = "Online";
  }

  return {
    id: riderId,
    name,
    phone,
    email,
    city,
    zone,
    vehicle,
    plate,
    trips,
    rating,
    wallet: `₹${walletNum.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`,
    walletRaw: walletNum,
    codCash: `₹${codNum.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`,
    codCashRaw: codNum,
    bankName: row.bankName || "—",
    accountLast4: row.accountLast4 || "—",
    ifsc: row.ifsc || "—",
    upiId: row.upiId || "—",
    joinedOn: strSafeDate(regTs),
    registrationTimestamp: String(regTs),
    lastActive: strSafeDate(lastLoginTs),
    lastLoginTimestamp: String(lastLoginTs),
    kyc,
    live: liveState,
    status,
    profilePhoto: row.profilePhoto || row.avatar || row.selfieUrl || row.photoUrl || undefined,
    approvedAt: row.approvedAt ? String(row.approvedAt) : undefined,
    approvedBy: row.approvedBy ? String(row.approvedBy) : undefined,
    resubmitted: isResubmitted,
    resubmittedAt: row.resubmittedAt ? String(row.resubmittedAt) : undefined,
    resubmissionCount: typeof row.resubmissionCount === "number" ? row.resubmissionCount : undefined,
    rejectionReason: row.rejectionReason || row.kycReason || undefined,
    riderType: String(row.riderType || "quickpress_fleet"),
    employerPartnerId: row.employerPartnerId ? String(row.employerPartnerId) : undefined,
    employerPartnerName: row.employerPartnerName ? String(row.employerPartnerName) : undefined,
    raw: row,
  };
}

function strSafeDate(val: any): string {
  if (!val) return new Date().toISOString().slice(0, 10);
  return String(val).slice(0, 10);
}

/** GET /api/admin/riders — resilient multi-format pagination fetch */
export async function fetchRiders(): Promise<AdminRider[]> {
  try {
    const first = await apiGetJson<any>("/api/admin/riders?page=1&pageSize=100");
    let items: any[] = [];
    if (Array.isArray(first)) {
      items = first;
    } else if (first && Array.isArray(first.items)) {
      items = [...first.items];
      const total = typeof first.total === "number" ? first.total : items.length;
      const pageSize = typeof first.pageSize === "number" ? first.pageSize : 100;
      const pages = Math.ceil(total / pageSize);
      if (pages > 1) {
        const pagePromises: Promise<any>[] = [];
        for (let page = 2; page <= pages; page += 1) {
          pagePromises.push(
            apiGetJson<any>(`/api/admin/riders?page=${page}&pageSize=${pageSize}`).catch(() => null)
          );
        }
        const results = await Promise.all(pagePromises);
        for (const next of results) {
          if (next && Array.isArray(next.items)) {
            items = items.concat(next.items);
          } else if (Array.isArray(next)) {
            items = items.concat(next);
          }
        }
      }
    }
    return items.map(toAdminRider);
  } catch (err: any) {
    if (err?.kind !== "unauthorized" && err?.status !== 401) {
      console.error("fetchRiders error:", err);
    }
    return [];
  }
}

/** GET /api/admin/riders/stats */
export async function fetchRiderStats(): Promise<RiderStats> {
  try {
    return await apiGetJson<RiderStats>("/api/admin/riders/stats");
  } catch {
    return {
      totalFleet: 0,
      onlineFleet: 0,
      onDelivery: 0,
      availableDispatch: 0,
      kycVerified: 0,
      kycPending: 0,
      suspendedFleet: 0,
      totalTripsDelivered: 0,
      totalEarningsPaid: 0,
      fleetUtilization: 0,
    };
  }
}

/** GET /api/admin/riders/{id} */
export async function fetchRider(id: string): Promise<AdminRider> {
  const row = await apiGetJson<any>(`/api/admin/riders/${encodeURIComponent(id)}`);
  return toAdminRider(row);
}

/** GET /api/admin/riders/{id}/360 */
export async function fetchRider360(id: string): Promise<Rider360Data> {
  return await apiGetJson<Rider360Data>(`/api/admin/riders/${encodeURIComponent(id)}/360`);
}

function buildRidersQueryParams(filters?: Partial<RidersFilters>, extra?: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams();
  if (filters?.timeframe) q.set("timeframe", filters.timeframe);
  if (filters?.dateFrom) q.set("dateFrom", filters.dateFrom);
  if (filters?.dateTo) q.set("dateTo", filters.dateTo);
  if (filters?.city && filters.city !== "all") q.set("city", filters.city);
  if (filters?.pincode && filters.pincode !== "all") q.set("pincode", filters.pincode);
  if (filters?.fleet && filters.fleet !== "all") q.set("fleet", filters.fleet);
  if (filters?.employerPartnerId && filters.employerPartnerId !== "all") q.set("employerPartnerId", filters.employerPartnerId);
  if (filters?.vehicle && filters.vehicle !== "all") q.set("vehicle", filters.vehicle);
  if (filters?.liveState && filters.liveState !== "all") q.set("liveState", filters.liveState);
  if (filters?.status && filters.status !== "all") q.set("status", filters.status);
  if (filters?.kycStatus && filters.kycStatus !== "all") q.set("kycStatus", filters.kycStatus);
  if (filters?.q && filters.q.trim()) q.set("q", filters.q.trim());
  for (const [k, v] of Object.entries(extra || {})) {
    if (v !== undefined && v !== "") q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** GET /api/admin/riders/command */
export async function fetchRidersCommand(filters?: Partial<RidersFilters>): Promise<RidersCommandDataset> {
  return await apiGetJson<RidersCommandDataset>(`/api/admin/riders/command${buildRidersQueryParams(filters)}`);
}

/** GET /api/admin/riders/kpi/{kpiKey} */
export async function fetchRidersKpiDetail(
  kpiKey: string,
  filters?: Partial<RidersFilters>,
  search?: string,
  limit: number = 300,
): Promise<RidersKpiDrilldownResponse> {
  return await apiGetJson<RidersKpiDrilldownResponse>(
    `/api/admin/riders/kpi/${encodeURIComponent(kpiKey)}${buildRidersQueryParams(filters, { search, limit })}`
  );
}

/** GET /api/admin/riders/requests-history */
export async function fetchRiderRequestsHistory(params?: {
  status?: string;
  fleet?: string;
  riderId?: string;
  q?: string;
}): Promise<RiderRequestsHistoryResponse> {
  const q = new URLSearchParams();
  if (params?.status) q.set("status", params.status);
  if (params?.fleet) q.set("fleet", params.fleet);
  if (params?.riderId) q.set("riderId", params.riderId);
  if (params?.q) q.set("q", params.q);
  const qs = q.toString();
  return await apiGetJson<RiderRequestsHistoryResponse>(`/api/admin/riders/requests-history${qs ? `?${qs}` : ""}`);
}

/** POST /api/admin/riders/{id}/block */
export async function blockRider(id: string, reason: string) {
  return apiPostJson<{ id: string; status: string }>(`/api/admin/riders/${encodeURIComponent(id)}/block`, { reason });
}

/** POST /api/admin/riders/{id}/unblock */
export async function unblockRider(id: string) {
  return apiPostJson<{ id: string; status: string }>(`/api/admin/riders/${encodeURIComponent(id)}/unblock`, {});
}

/** POST /api/admin/riders/{id}/change-request/approve | reject */
export async function decideRiderChangeRequest(id: string, decision: "approve" | "reject", reason?: string) {
  return apiPostJson<{ ok: boolean; riderId: string }>(
    `/api/admin/riders/${encodeURIComponent(id)}/change-request/${decision}`,
    decision === "reject" ? { reason: reason || "Rejected by Admin" } : {},
  );
}

/** POST /api/admin/riders/{id}/approve|reject|suspend|activate */
export async function setRiderStatus(
  id: string,
  action: "approve" | "reject" | "suspend" | "activate",
  reason?: string,
  rejectedDocuments?: string[]
) {
  return apiPostJson<{ id: string; status: string } | null>(
    `/api/admin/riders/${encodeURIComponent(id)}/${action}`,
    { reason, rejectedDocuments }
  );
}

/** POST /api/admin/riders/{id}/wallet/adjust */
export async function adjustRiderWallet(
  id: string,
  amount: number,
  reason: string,
  isCodSettlement = false,
  type: "credit" | "debit" = "credit",
) {
  return apiPostJson<{ ok: boolean; newBalance: number; newCodCash: number }>(`/api/admin/riders/${encodeURIComponent(id)}/wallet/adjust`, {
    amount,
    reason,
    isCodSettlement,
    type,
  });
}

/** POST /api/admin/riders/{id}/notify */
export async function sendRiderNotification(id: string, title: string, body: string) {
  return apiPostJson<{ ok: boolean; sent: boolean }>(`/api/admin/riders/${encodeURIComponent(id)}/notify`, { title, body });
}

/** POST /api/admin/riders/{id}/logout-sessions */
export async function logoutRiderSessions(id: string) {
  return apiPostJson<{ ok: boolean; invalidated: boolean }>(`/api/admin/riders/${encodeURIComponent(id)}/logout-sessions`, {});
}

/** PUT /api/admin/riders/{id} — edit rider profile, vehicle, and bank details */
export async function updateRider(id: string, payload: Record<string, unknown>) {
  return apiPutJson<Record<string, unknown>>(`/api/admin/riders/${encodeURIComponent(id)}`, payload);
}

/** DELETE /api/admin/riders/{id} — permanently remove rider */
export async function deleteRider(id: string) {
  return apiDeleteJson<{ ok: boolean; deleted: string }>(`/api/admin/riders/${encodeURIComponent(id)}`);
}

/** POST /api/admin/riders/{id}/notes — append internal audit note */
export async function addRiderNote(id: string, note: string) {
  return apiPostJson<{ id: string; note: string; author: string; at: string }>(
    `/api/admin/riders/${encodeURIComponent(id)}/notes`,
    { note }
  );
}

/** POST /api/admin/riders/{id}/resend-agreement — resend Zomato-style contract review & signing invitation */
export async function resendRiderAgreement(id: string) {
  return apiPostJson<{ ok: boolean; message: string }>(
    `/api/admin/riders/${encodeURIComponent(id)}/resend-agreement`,
    {}
  );
}

/** GET/POST /api/admin/customers/* — live customers from the shared backend. */
import { apiGetJson, apiPostJson } from "@/api/core/transport";

export type CustomersTimeframe =
  | "today"
  | "yesterday"
  | "7d"
  | "30d"
  | "this_month"
  | "all"
  | "custom";

export interface CustomersFilters {
  timeframe: CustomersTimeframe;
  dateFrom?: string;
  dateTo?: string;
  segment: string;
  status: string;
  city: string;
  sortBy: "newest" | "active" | "spend" | "orders" | "name";
  q: string;
}

export const DEFAULT_CUSTOMERS_FILTERS: CustomersFilters = {
  timeframe: "all",
  dateFrom: "",
  dateTo: "",
  segment: "all",
  status: "all",
  city: "all",
  sortBy: "newest",
  q: "",
};

export type AdminCustomer = {
  id: string;
  name: string;
  phone: string;
  email: string;
  city: string;
  zone: string;
  orders: number;
  completedOrders: number;
  cancelledOrders: number;
  spend: string;
  spendRaw: number;
  discountClaimed?: number;
  wallet: string;
  walletRaw: number;
  loyaltyPoints: number;
  loyaltyLevel: string;
  membership: string;
  hasActiveMembership?: boolean;
  joined: string;
  istDate?: string;
  registrationTimestamp: string;
  lastActive: string;
  lastLoginTimestamp: string;
  lastOrder: string;
  lastOrderTimestamp?: string;
  isVip: boolean;
  isRepeat?: boolean;
  isDormant?: boolean;
  isToday?: boolean;
  status: "Active" | "Suspended" | "Blocked";
  tags: string[];
  addressCount: number;
  primaryAddress: string;
  deviceInfo: string;
  kycStatus?: string;
  photo?: string;
  avatar?: string;
};

function toAdminCustomer(row: any): AdminCustomer {
  const rawStatus = String(row.status || "active").toLowerCase();
  const spendNum = typeof row.spend === "number" ? row.spend : (row.spendRaw || 0);
  const walletNum = typeof row.walletBalance === "number" ? row.walletBalance : (row.walletRaw || 0);
  const realPhoto = row.photo || row.avatar || row.profilePhoto || row.image || row.profilePicture || "";
  const normStatus: AdminCustomer["status"] =
    rawStatus === "blocked" ? "Blocked" : rawStatus === "suspended" ? "Suspended" : "Active";
  return {
    id: String(row.id || row._id || ""),
    name: row.name || "QuickPress Customer",
    phone: row.phone || "—",
    email: row.email || "—",
    city: row.city || "",
    zone: row.zone || "Operational Zone",
    orders: Number(row.orders || 0),
    completedOrders: Number(row.completedOrders || 0),
    cancelledOrders: Number(row.cancelledOrders || 0),
    spend: `₹${spendNum.toLocaleString("en-IN")}`,
    spendRaw: spendNum,
    discountClaimed: Number(row.discountClaimed || 0),
    wallet: `₹${walletNum.toLocaleString("en-IN")}`,
    walletRaw: walletNum,
    loyaltyPoints: Number(row.loyaltyPoints || 0),
    loyaltyLevel: row.loyaltyLevel || "Bronze Tier",
    membership: typeof row.membership === "object" && row.membership !== null ? (row.membership.plan || (row.isVip ? "Gold VIP" : "Standard")) : (row.membership || (row.isVip ? "Gold VIP" : "Standard")),
    joined: row.registrationDate || (row.registrationTimestamp ? String(row.registrationTimestamp).slice(0, 10) : "—"),
    registrationTimestamp: row.registrationTimestamp || row.registrationDate || row.createdAt || row.created_at || row.registered_at || "",
    lastActive: row.lastActive || (row.lastLoginTimestamp ? String(row.lastLoginTimestamp).slice(0, 10) : "—"),
    lastLoginTimestamp: row.lastLoginTimestamp || row.lastActive || row.lastLoginAt || row.last_login_at || row.updatedAt || row.updated_at || row.registrationTimestamp || "",
    lastOrder: row.lastOrder || "—",
    lastOrderTimestamp: row.lastOrderTimestamp,
    isVip: Boolean(row.isVip || spendNum >= 500),
    status: normStatus,
    tags: Array.isArray(row.tags) ? row.tags : (row.city ? ["Customer", row.city] : ["Customer"]),
    addressCount: Number(row.addressCount || (row.addresses ? row.addresses.length : 1)),
    primaryAddress: row.primaryAddress || (row.city ? `${row.city}` : "—"),
    deviceInfo: row.deviceInfo || "Mobile App (Android/iOS)",
    photo: realPhoto,
    avatar: realPhoto,
  };
}

export async function fetchCustomers(page: number = 1, pageSize: number = 100): Promise<AdminCustomer[]> {
  try {
    const first = await apiGetJson<any>(`/api/admin/customers?page=${page}&pageSize=${pageSize}`);
    let items: any[] = [];
    if (Array.isArray(first)) {
      items = first;
    } else if (first && Array.isArray(first.items)) {
      items = [...first.items];
      const total = typeof first.total === "number" ? first.total : items.length;
      const ps = typeof first.pageSize === "number" ? first.pageSize : 100;
      const pages = Math.ceil(total / ps);
      if (pages > 1) {
        const pagePromises: Promise<any>[] = [];
        for (let p = 2; p <= pages; p += 1) {
          pagePromises.push(
            apiGetJson<any>(`/api/admin/customers?page=${p}&pageSize=${ps}`).catch(() => null)
          );
        }
        const results = await Promise.all(pagePromises);
        for (const next of results) {
          if (next && Array.isArray(next.items)) items = items.concat(next.items);
          else if (Array.isArray(next)) items = items.concat(next);
        }
      }
    }
    return items.map(toAdminCustomer);
  } catch {
    return [];
  }
}

export type CustomerStats = {
  totalCustomers: number;
  activeCustomers: number;
  blockedCustomers: number;
  newCustomersToday: number;
  newCustomersThisWeek: number;
  newCustomersThisMonth: number;
  repeatCustomers: number;
  inactiveCustomers: number;
  vipCustomers: number;
  membershipCustomers: number;
  totalRevenue: number;
  totalOrders: number;
  averageOrderValue: number;
};

export interface CustomersCommandDataset {
  ok: boolean;
  todayIst: string;
  filtersApplied: CustomersFilters;
  summary: {
    totalCustomers: number;
    allTimeTotal: number;
    activeCount: number;
    suspendedCount: number;
    blockedCount: number;
    blockedOrSuspendedCount: number;
    todayCount: number;
    vipCount: number;
    repeatCount: number;
    repeatRate: number;
    dormantCount: number;
    highSpendCount: number;
    totalGmv: number;
    totalOrders: number;
    aov: number;
  };
  charts: {
    dailySeries: Array<{ date: string; signups: number; orders: number; revenue: number }>;
    segmentDistribution: Array<{ label: string; value: number }>;
    cityDistribution: Array<{ label: string; value: number }>;
  };
  items: AdminCustomer[];
  facets: {
    cities: string[];
  };
}

export interface CustomersKpiDrilldownResponse {
  ok: boolean;
  kpiKey: string;
  meta: {
    title: string;
    formula: string;
    isCount: boolean;
  };
  todayIst: string;
  filtersApplied: CustomersFilters;
  headlineValue: number;
  headlineLabel: string;
  isCountHeadline: boolean;
  subStats: Array<{ label: string; value: string | number }>;
  summaryGroups: Array<{ group: string; count: number; amount: number }>;
  dayBreakdown: Array<{ date: string; count: number; amount: number }>;
  cityBreakdown: Array<{ group: string; count: number; amount: number }>;
  rows: AdminCustomer[];
  facets: {
    cities: string[];
  };
}

export type Customer360Data = {
  profile: AdminCustomer;
  overview: {
    firstOrder: string;
    lastOrder: string;
    firstLoginAt: string;
    lastLoginAt: string;
    totalOrders: number;
    completedOrders: number;
    cancelledOrders: number;
    totalSpent: number;
    totalDiscountClaimed: number;
    couponDiscountTotal: number;
    memberDiscountTotal: number;
    discountOrdersCount: number;
    totalRefunded: number;
    averageOrderValue: number;
    favoriteService: string;
    favoritePartner: string;
    clv: number;
    walletBalance: number;
    loyaltyPoints: number;
    loyaltyLevel: string;
    membership: string;
    referralCode: string;
    referralEarnings: number;
    referredCount: number;
  };
  orders: Array<{
    id: string;
    code?: string;
    service?: string;
    placedOn?: string;
    total?: string;
    amount?: number;
    discount?: number;
    couponCode?: string;
    paymentStatus?: string;
    status: string;
    partner?: string;
    address?: string;
  }>;
  wallet: {
    balance: number;
    totalCashback: number;
    totalRefund: number;
    referralRewards: number;
    ledger: Array<{
      _id?: string;
      id?: string;
      type: string;
      amount: number;
      balanceBefore?: number;
      balanceAfter?: number;
      reason?: string;
      createdAt: string;
      adminId?: string;
    }>;
  };
  loyalty: {
    points: number;
    availablePoints: number;
    pendingPoints?: number;
    level: string;
    nextLevel: string;
    progressPercent: number;
    ledger?: Array<{
      id: string;
      action: string;
      points: number;
      newPoints: number;
      reason: string;
      actor: string;
      createdAt: string;
    }>;
  };
  membership: {
    plan: string;
    startDate: string;
    expiryDate: string;
    status: string;
    benefits: string[];
  };
  kyc?: {
    kycStatus: string;
    phoneVerified: boolean;
    emailVerified: boolean;
    dpdpConsent: boolean;
    idType: string;
    idNumber: string;
    gstin: string;
    kycNotes: string;
    verifiedAt: string;
    verifiedBy: string;
  };
  addresses: Array<{
    id: string;
    type?: string;
    label?: string;
    fullAddress?: string;
    formatted?: string;
    city: string;
    pincode: string;
    landmark?: string;
    isDefault?: boolean;
  }>;
  refunds?: Array<{
    _id?: string;
    id?: string;
    refundNumber?: string;
    orderId?: string;
    amount: number;
    method: string;
    reason?: string;
    status: string;
    createdAt: string;
  }>;
  notices?: Array<{
    id?: string;
    _id?: string;
    title: string;
    message: string;
    severity: string;
    author: string;
    createdAt: string;
  }>;
  communications?: Array<{
    id: string;
    channel: string;
    title: string;
    message: string;
    deliveryStatus: string;
    sentBy: string;
    createdAt: string;
  }>;
  reviews?: Array<Record<string, any>>;
  support: Array<{
    id: string;
    subject: string;
    status: string;
    createdAt: string;
    priority?: string;
  }>;
  notes: Array<{ id: string; note: string; author: string; at: string }>;
  tags: string[];
  activity: Array<{ date: string; event: string; source: string; icon?: string }>;
  security: {
    status: string;
    statusReason?: string;
    registrationDate: string;
    registrationTimestamp: string;
    lastLoginTimestamp: string;
    deviceInfo: string;
    ipAddress: string;
    activeSessions: number;
    loginHistory: Array<{
      device: string;
      ip: string;
      at: string;
      location?: string;
      action?: string;
    }>;
  };
};

function buildCustomerQuery(filters: Partial<CustomersFilters>, extra?: Record<string, string | number | undefined>) {
  const sp = new URLSearchParams();
  if (filters.timeframe) sp.set("timeframe", filters.timeframe);
  if (filters.dateFrom) sp.set("date_from", filters.dateFrom);
  if (filters.dateTo) sp.set("date_to", filters.dateTo);
  if (filters.segment && filters.segment !== "all") sp.set("segment", filters.segment);
  if (filters.status && filters.status !== "all") sp.set("status", filters.status);
  if (filters.city && filters.city !== "all") sp.set("city", filters.city);
  if (filters.sortBy) sp.set("sort_by", filters.sortBy);
  if (filters.q && filters.q.trim()) sp.set("q", filters.q.trim());
  if (extra) {
    Object.entries(extra).forEach(([k, v]) => {
      if (v !== undefined && v !== "") sp.set(k, String(v));
    });
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export async function fetchCustomersCommand(
  filters: CustomersFilters
): Promise<CustomersCommandDataset> {
  return await apiGetJson<CustomersCommandDataset>(
    `/api/admin/customers/command${buildCustomerQuery(filters)}`
  );
}

export async function fetchCustomersKpiDetail(
  kpiKey: string,
  filters: CustomersFilters,
  qOverride?: string,
  limit = 300
): Promise<CustomersKpiDrilldownResponse> {
  const merged = qOverride !== undefined ? { ...filters, q: qOverride } : filters;
  return await apiGetJson<CustomersKpiDrilldownResponse>(
    `/api/admin/customers/kpi/${encodeURIComponent(kpiKey)}${buildCustomerQuery(merged, { limit })}`
  );
}

export async function fetchCustomerStats(): Promise<CustomerStats> {
  try {
    return await apiGetJson<CustomerStats>("/api/admin/customers/stats");
  } catch {
    return {
      totalCustomers: 0,
      activeCustomers: 0,
      blockedCustomers: 0,
      newCustomersToday: 0,
      newCustomersThisWeek: 0,
      newCustomersThisMonth: 0,
      repeatCustomers: 0,
      inactiveCustomers: 0,
      vipCustomers: 0,
      membershipCustomers: 0,
      totalRevenue: 0,
      totalOrders: 0,
      averageOrderValue: 0,
    };
  }
}

export async function fetchCustomer360(id: string): Promise<Customer360Data> {
  return await apiGetJson<Customer360Data>(`/api/admin/customers/${encodeURIComponent(id)}/360`);
}

export async function adjustCustomerWallet(id: string, amount: number, reason: string) {
  return await apiPostJson<{ ok: boolean; newBalance: number }>(
    `/api/admin/customers/${encodeURIComponent(id)}/wallet/adjust`,
    { amount, reason }
  );
}

export async function adjustCustomerLoyalty(id: string, points: number, reason: string) {
  return await apiPostJson<{ ok: boolean; newPoints: number; level?: string }>(
    `/api/admin/customers/${encodeURIComponent(id)}/loyalty/adjust`,
    { points, reason }
  );
}

export async function addCustomerNote(id: string, note: string) {
  return await apiPostJson<{ id: string; note: string; author: string; at: string }>(
    `/api/admin/customers/${encodeURIComponent(id)}/notes`,
    { note }
  );
}

export async function postCustomerNotice(
  id: string,
  payload: { title: string; message: string; severity?: string; sendPush?: boolean }
) {
  return await apiPostJson<{ ok: boolean; fcmDeliveredCount: number }>(
    `/api/admin/customers/${encodeURIComponent(id)}/notices`,
    payload
  );
}

export async function updateCustomerKyc(
  id: string,
  payload: {
    kycStatus?: string;
    idType?: string;
    idNumber?: string;
    gstin?: string;
    kycNotes?: string;
    emailVerified?: boolean;
    phoneVerified?: boolean;
  }
) {
  return await apiPostJson<{ ok: boolean }>(
    `/api/admin/customers/${encodeURIComponent(id)}/kyc`,
    payload
  );
}

export async function updateCustomerTags(id: string, tags: string[]) {
  return await apiPostJson<{ ok: boolean; tags: string[] }>(
    `/api/admin/customers/${encodeURIComponent(id)}/tags`,
    { tags }
  );
}

export async function sendCustomerNotification(id: string, title: string, body: string) {
  return await apiPostJson<{ ok: boolean; sent: boolean; inAppSaved?: boolean; fcmDeliveredCount?: number }>(
    `/api/admin/customers/${encodeURIComponent(id)}/send-notification`,
    { title, body }
  );
}

export async function sendCustomerWhatsapp(
  id: string,
  payload: { message: string; title?: string; phone?: string }
) {
  return await apiPostJson<{ ok: boolean; phone: string; messageId?: string }>(
    `/api/admin/customers/${encodeURIComponent(id)}/send-whatsapp`,
    payload
  );
}

export async function sendCustomerEmail(
  id: string,
  payload: { subject: string; message: string; email?: string }
) {
  return await apiPostJson<{ ok: boolean; email: string }>(
    `/api/admin/customers/${encodeURIComponent(id)}/send-email`,
    payload
  );
}

export async function issueCustomerRefund(
  id: string,
  payload: { orderId: string; amount: number; method: string; reason: string; notes?: string; sendPush?: boolean }
) {
  return await apiPostJson<{ ok: boolean; refund: Record<string, any> }>(
    `/api/admin/customers/${encodeURIComponent(id)}/refund`,
    payload
  );
}

export async function exportCustomerHistory(id: string) {
  return await apiGetJson<Record<string, any>>(
    `/api/admin/customers/${encodeURIComponent(id)}/export-history`
  );
}

export async function logoutCustomerSessions(id: string) {
  return await apiPostJson<{ ok: boolean; invalidated: boolean }>(
    `/api/admin/customers/${encodeURIComponent(id)}/logout-sessions`,
    {}
  );
}

export async function setCustomerBlocked(id: string, blocked: boolean, reason?: string) {
  return await apiPostJson<{ ok: boolean; id: string; status?: string }>(
    `/api/admin/customers/${encodeURIComponent(id)}/${blocked ? "block" : "unblock"}`,
    blocked && reason ? { reason } : {}
  );
}

export async function suspendCustomer(id: string, reason: string) {
  return await apiPostJson<{ ok: boolean; id: string; status: string }>(
    `/api/admin/customers/${encodeURIComponent(id)}/suspend`,
    { reason }
  );
}

export async function activateCustomer(id: string) {
  return await apiPostJson<{ ok: boolean; id: string; status: string }>(
    `/api/admin/customers/${encodeURIComponent(id)}/activate`,
    {}
  );
}

/**
 * Admin Delivery Kits API — Command analytics, KPI drilldowns, status transitions,
 * EMI installment collection, WhatsApp dispatch & live Rider pricing configuration.
 */

import { apiGetJson, apiPatchJson, apiPostJson, apiPutJson } from "@/api/core/transport";

export interface DeliveryKitPricing {
  totalKitPrice: number;
  paymentType: "FULL_PAYMENT" | "PART_PAYMENT";
  amountPaid: number;
  remainingBalance: number;
  upfrontPaid: number;
  installmentWeeklyDeduction: number;
  installmentWeeks?: number;
  installmentsRecovered: number;
  fullySettled: boolean;
}

export interface DeliveryKitShippingAddress {
  recipientName?: string;
  receiverName?: string;
  recipientPhone?: string;
  receiverPhone?: string;
  addressLine?: string;
  landmark?: string;
  city?: string;
  state?: string;
  pincode?: string;
  formattedAddress?: string;
  [key: string]: any;
}

export interface DeliveryKitPayment {
  gateway: string;
  status: "PAID" | "PARTIALLY_PAID" | "UNPAID";
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  paidAt?: string;
  lastInstallmentAt?: string;
  lastInstallmentMode?: string;
  testMode?: boolean;
  signatureVerified: boolean;
}

export interface DeliveryKitFulfillment {
  status: "PENDING_DISPATCH" | "PACKED" | "DISPATCHED" | "DELIVERED" | "CANCELLED" | string;
  rawStatus?: string;
  courierName?: string;
  trackingNumber?: string;
  packedAt?: string;
  dispatchedAt?: string;
  dispatchedBy?: string;
  deliveredAt?: string;
  deliveredBy?: string;
  cancelledAt?: string;
  cancelledBy?: string;
  notes?: string;
}

export interface DeliveryKitEmiInstallment {
  weekNumber: number;
  dueDate: string;
  amount: number;
  status: "PAID" | "DUE_THIS_WEEK" | "OVERDUE" | "UPCOMING";
  unpaidAmount: number;
}

export interface AdminDeliveryKitOrder {
  _id: string;
  id: string;
  riderPhone: string;
  riderName: string;
  riderId: string;
  captainCode?: string;
  city: string;
  kitId: string;
  kitName: string;
  tshirtSize: string;
  deliveryPreference: "home_delivery" | "hub_pickup" | string;
  shippingAddress?: DeliveryKitShippingAddress;
  formattedAddress?: string;
  pricing: DeliveryKitPricing;
  payment: DeliveryKitPayment;
  fulfillment: DeliveryKitFulfillment;
  normalizedStatus?: string;
  isTestMode?: boolean;
  waivedAmount?: number;
  dueThisWeekAmount?: number;
  overdueAmount?: number;
  weeklyRunRate?: number;
  paidInstallmentsCount?: number;
  totalInstallmentsCount?: number;
  nextDueDate?: string;
  emiSchedule?: DeliveryKitEmiInstallment[];
  statusHistory?: Array<{
    id: string;
    fromStatus: string;
    toStatus: string;
    courierName?: string;
    trackingNumber?: string;
    notes?: string;
    actor: string;
    at: string;
  }>;
  paymentHistory?: Array<{
    id: string;
    amount: number;
    mode: string;
    reference?: string;
    note?: string;
    collectedBy: string;
    balanceAfter: number;
    at: string;
  }>;
  whatsappDefaultText?: string;
  whatsappUrl?: string;
  createdYmd?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryKitPackageConfig {
  id: string;
  name: string;
  totalPrice: number;
  allowPartPayment: boolean;
  partPaymentTotalPrice: number;
  partPaymentUpfront: number;
  remainingBalance?: number;
  deductionWeekly: number;
  deductionWeeks: number;
  active: boolean;
}

export interface DeliveryKitPricingConfig {
  ok?: boolean;
  enabled: boolean;
  mandatoryForOnboarding: boolean;
  items: string[];
  standardKit: DeliveryKitPackageConfig;
  proKit: DeliveryKitPackageConfig;
}

export type DeliveryKitsTimeframe = "today" | "yesterday" | "7d" | "30d" | "this_month" | "all";

export type DeliveryKitsFilters = {
  timeframe: DeliveryKitsTimeframe;
  dateFrom?: string;
  dateTo?: string;
  city: string;
  paymentType: string;
  fulfillmentStatus: string;
  kitId: string;
  q: string;
};

export const DEFAULT_DELIVERY_KITS_FILTERS: DeliveryKitsFilters = {
  timeframe: "all",
  dateFrom: "",
  dateTo: "",
  city: "all",
  paymentType: "all",
  fulfillmentStatus: "all",
  kitId: "all",
  q: "",
};

export interface DeliveryKitsCommandDataset {
  ok: boolean;
  filtersApplied: Record<string, string>;
  thisWeekRange: {
    startYmd: string;
    endYmd: string;
    label: string;
  };
  summary: {
    totalOrders: number;
    uniqueRidersCount: number;
    emiOrdersCount: number;
    fullPaymentOrdersCount: number;
    pendingBalanceCount: number;
    weeklyDueRidersCount: number;
    totalKitAmount: number;
    totalReceived: number;
    totalReceivable: number;
    waivedTestAmount: number;
    weeklyEmiDueThisWeek: number;
    weeklyEmiRunRate: number;
    overdueEmiAmount: number;
    collectionPct: number;
    pendingDispatchCount: number;
    packedCount: number;
    dispatchedCount: number;
    deliveredCount: number;
    cancelledCount: number;
  };
  charts: {
    dailyTrend: Array<{ date: string; orders: number; revenue: number; receivable: number; billed: number }>;
    cityBreakdown: Array<{
      city: string;
      orders: number;
      emiCount: number;
      fullCount: number;
      received: number;
      receivable: number;
      billed: number;
      weeklyDue: number;
    }>;
    paymentSplit: Array<{ label: string; value: number; amount: number }>;
    fulfillmentBreakdown: Array<{ label: string; value: number }>;
  };
  items: AdminDeliveryKitOrder[];
  pricingConfig: DeliveryKitPricingConfig;
  facets: {
    cities: string[];
    kitPackages: Array<{ id: string; name: string }>;
  };
}

export interface DeliveryKitsKpiDrilldownResponse {
  ok: boolean;
  kpiKey: string;
  meta: { title: string; formula: string; isCount: boolean };
  filtersApplied: Record<string, string>;
  thisWeekRange: { startYmd: string; endYmd: string; label: string };
  headlineValue: number;
  headlineLabel: string;
  isCountHeadline: boolean;
  subStats: Array<{ label: string; value: string | number }>;
  summaryGroups: Array<{ group: string; count: number; amount: number }>;
  dayBreakdown: Array<{ date: string; count: number; amount: number }>;
  cityBreakdown: Array<{ group: string; count: number; amount: number }>;
  rows: Array<any>;
  facets: DeliveryKitsCommandDataset["facets"];
}

export interface DeliveryKitsStats {
  ok: boolean;
  totalOrders: number;
  pendingDispatch: number;
  packed?: number;
  dispatched: number;
  delivered: number;
  cancelled?: number;
  emiOrdersCount?: number;
  fullPaymentOrdersCount?: number;
  totalKitAmount?: number;
  totalRevenueCollected: number;
  outstandingInstallments: number;
  weeklyEmiDueThisWeek?: number;
  weeklyEmiRunRate?: number;
  currency: string;
}

function buildKitParams(
  filters?: Partial<DeliveryKitsFilters>,
  extra?: Record<string, string | number | undefined>
): string {
  const q = new URLSearchParams();
  if (filters?.timeframe) q.set("timeframe", filters.timeframe);
  if (filters?.dateFrom) q.set("dateFrom", filters.dateFrom);
  if (filters?.dateTo) q.set("dateTo", filters.dateTo);
  if (filters?.city && filters.city !== "all") q.set("city", filters.city);
  if (filters?.paymentType && filters.paymentType !== "all") q.set("paymentType", filters.paymentType);
  if (filters?.fulfillmentStatus && filters.fulfillmentStatus !== "all") {
    q.set("fulfillmentStatus", filters.fulfillmentStatus);
  }
  if (filters?.kitId && filters.kitId !== "all") q.set("kitId", filters.kitId);
  if (filters?.q && filters.q.trim()) q.set("q", filters.q.trim());
  for (const [k, v] of Object.entries(extra || {})) {
    if (v !== undefined && v !== "") q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

export async function fetchDeliveryKitsCommand(
  filters?: Partial<DeliveryKitsFilters>
): Promise<DeliveryKitsCommandDataset> {
  return apiGetJson<DeliveryKitsCommandDataset>(
    `/api/admin/delivery-kits/command${buildKitParams(filters)}`
  );
}

export async function fetchDeliveryKitsKpiDetail(
  kpiKey: string,
  filters?: Partial<DeliveryKitsFilters>,
  search?: string,
  limit: number = 300
): Promise<DeliveryKitsKpiDrilldownResponse> {
  return apiGetJson<DeliveryKitsKpiDrilldownResponse>(
    `/api/admin/delivery-kits/kpi/${encodeURIComponent(kpiKey)}${buildKitParams(filters, { search, limit })}`
  );
}

export async function fetchDeliveryKitPricing(): Promise<DeliveryKitPricingConfig> {
  return apiGetJson<DeliveryKitPricingConfig>("/api/admin/delivery-kits/pricing");
}

export async function updateDeliveryKitPricing(
  payload: DeliveryKitPricingConfig & { reason?: string }
): Promise<{ ok: boolean; deliveryKit: DeliveryKitPricingConfig }> {
  return apiPutJson<{ ok: boolean; deliveryKit: DeliveryKitPricingConfig }>(
    "/api/admin/delivery-kits/pricing",
    payload
  );
}

export async function updateDeliveryKitStatus(
  kitOrderId: string,
  payload: {
    status: string;
    courierName?: string;
    trackingNumber?: string;
    deliveredBy?: string;
    notes?: string;
  }
): Promise<{ ok: boolean; message: string; kitOrder: AdminDeliveryKitOrder }> {
  return apiPatchJson<{ ok: boolean; message: string; kitOrder: AdminDeliveryKitOrder }>(
    `/api/admin/delivery-kits/${encodeURIComponent(kitOrderId)}/status`,
    payload
  );
}

export async function recordDeliveryKitPayment(
  kitOrderId: string,
  payload: {
    amount: number;
    mode: string;
    reference?: string;
    note?: string;
    sendWhatsapp?: boolean;
  }
): Promise<{ ok: boolean; message: string; kitOrder: AdminDeliveryKitOrder }> {
  return apiPostJson<{ ok: boolean; message: string; kitOrder: AdminDeliveryKitOrder }>(
    `/api/admin/delivery-kits/${encodeURIComponent(kitOrderId)}/record-payment`,
    payload
  );
}

export async function sendDeliveryKitWhatsapp(
  kitOrderId: string,
  payload: { message: string; title?: string }
): Promise<{ ok: boolean; messageId: string; phone: string }> {
  return apiPostJson<{ ok: boolean; messageId: string; phone: string }>(
    `/api/admin/delivery-kits/${encodeURIComponent(kitOrderId)}/send-whatsapp`,
    payload
  );
}

export async function createManualDeliveryKitOrder(payload: {
  riderPhone: string;
  riderName: string;
  city: string;
  kitId: string;
  paymentType: string;
  tshirtSize: string;
  amountPaid: number;
  totalKitPrice?: number;
  installmentWeeks?: number;
  weeklyDeduction?: number;
  paymentMode: string;
  fulfillmentStatus: string;
  addressLine?: string;
  landmark?: string;
  pincode?: string;
  notes?: string;
}): Promise<{ ok: boolean; kitOrder: AdminDeliveryKitOrder }> {
  return apiPostJson<{ ok: boolean; kitOrder: AdminDeliveryKitOrder }>(
    "/api/admin/delivery-kits/manual-order",
    payload
  );
}

export async function fetchDeliveryKitsStats(): Promise<DeliveryKitsStats> {
  return apiGetJson<DeliveryKitsStats>("/api/admin/delivery-kits/stats");
}

export async function fetchDeliveryKits(
  statusFilter?: string,
  search?: string,
  limit: number = 50
): Promise<{ ok: boolean; items: AdminDeliveryKitOrder[]; total: number }> {
  const params: Record<string, any> = { limit };
  if (statusFilter && statusFilter !== "ALL") params["status"] = statusFilter;
  if (search && search.trim()) params["search"] = search.trim();
  return apiGetJson<{ ok: boolean; items: AdminDeliveryKitOrder[]; total: number }>(
    "/api/admin/delivery-kits",
    { params }
  );
}

export async function dispatchDeliveryKit(
  kitOrderId: string,
  payload: {
    courierName: string;
    trackingNumber: string;
    notes?: string;
  }
): Promise<{ ok: boolean; message: string; kitOrder: AdminDeliveryKitOrder }> {
  return apiPatchJson<{ ok: boolean; message: string; kitOrder: AdminDeliveryKitOrder }>(
    `/api/admin/delivery-kits/${encodeURIComponent(kitOrderId)}/dispatch`,
    payload
  );
}

export async function markDeliveryKitDelivered(
  kitOrderId: string,
  payload: {
    deliveredBy?: string;
    notes?: string;
  }
): Promise<{ ok: boolean; message: string; kitOrder: AdminDeliveryKitOrder }> {
  return apiPatchJson<{ ok: boolean; message: string; kitOrder: AdminDeliveryKitOrder }>(
    `/api/admin/delivery-kits/${encodeURIComponent(kitOrderId)}/deliver`,
    payload
  );
}

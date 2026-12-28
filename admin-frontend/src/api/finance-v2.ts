/**
 * Fresh QuickPress Finance V2/V3 API Client
 */
import { apiDeleteJson, apiGetJson, apiPostJson, apiPutJson } from "@/api/core/transport";

export interface FinanceV2Filters {
  timeframe: "today" | "yesterday" | "7d" | "30d" | "this_month" | "all";
  dateFrom?: string | undefined;
  dateTo?: string | undefined;
  city: string;
  area?: string | undefined;
  pincode?: string | undefined;
  partnerTrack: "all" | "independent" | "regional_chain" | "franchise_collab" | "own_fleet";
  paymentMode: "all" | "online" | "cod" | "wallet";
  partnerId?: string | undefined;
  riderId?: string | undefined;
}

export type FinanceKpiKey =
  | "revenue"
  | "profit"
  | "received"
  | "orders"
  | "cash_bank"
  | "partner_payout"
  | "rider_payout"
  | "tax"
  | "membership"
  | "discount"
  | "coupon"
  | "refer"
  | "refund";

export interface FinanceKpiCardData {
  key: FinanceKpiKey;
  label: string;
  amount?: number;
  count?: number;
  subtext: string;
  [k: string]: any;
}

export interface FinanceAreaRow {
  city: string;
  area: string;
  pincode: string;
  orders: number;
  delivered: number;
  customerEarned: number;
  partnerPayout: number;
  riderPayout: number;
  quickpressTax: number;
  partnerTaxPassThrough: number;
  tcsTds: number;
  discount: number;
  refund: number;
  profit: number;
}

export interface FinanceOrderAuditRow {
  orderId: string;
  orderCode: string;
  date: string;
  city: string;
  area: string;
  pincode: string;
  status: string;
  isRealized: boolean;
  paymentMode: string;
  paymentRef: string;
  customerName: string;
  partnerName: string;
  riderName: string;
  isGstRegisteredPartner: boolean;
  usesOwnRiders: boolean;
  itemsSubtotal: number;
  deliveryFee: number;
  platformFee: number;
  laundryGst: number;
  deliveryGst: number;
  platformFeeGst: number;
  discountTotal: number;
  couponDiscount: number;
  memberDiscount: number;
  instantDiscount: number;
  customerPaid: number;
  platformCommission: number;
  commissionRatePct: number;
  commissionGst: number;
  tcs: number;
  tds: number;
  partnerNetPayout: number;
  partnerSettledAmount: number;
  partnerPendingAmount: number;
  partnerUtr: string;
  riderNetPayout: number;
  riderSettledAmount: number;
  riderPendingAmount: number;
  riderUtr: string;
  quickpressServiceGst: number;
  partnerPassThroughGst: number;
  quickpressTaxHeld: number;
  gatewayFee: number;
  deliverySubsidy: number;
  platformNetMargin: number;
  componentMargin: number;
  snapshotVariance: number;
  reconciliationVariance: number;
  isBalanced: boolean;
}

export interface FinanceOrderAuditSummary {
  totalCustomerPaid: number;
  totalPartnerPayout: number;
  totalRiderPayout: number;
  totalQuickpressTaxHeld: number;
  totalPartnerPassThroughGst: number;
  totalGatewayFee: number;
  totalPlatformNetMargin: number;
  totalVariance: number;
  balancedOrdersCount: number;
  unbalancedOrdersCount: number;
}

export interface FinanceOverviewResponse {
  ok: boolean;
  filtersApplied: Record<string, any>;
  availableCities: string[];
  availableAreas: string[];
  availablePincodes: string[];
  availablePartners: Array<{ id: string; name: string }>;
  availableRiders: Array<{ id: string; name: string }>;
  kpis: Record<FinanceKpiKey, FinanceKpiCardData>;
  dayWise: Array<{
    date: string;
    orders: number;
    realizedOrders: number;
    revenue: number;
    received: number;
    partnerPayout: number;
    riderPayout: number;
    discount: number;
    tax: number;
    refund: number;
    expenses: number;
    profit: number;
  }>;
  cityWise: Array<{
    city: string;
    orders: number;
    delivered: number;
    revenue: number;
    partnerPayout: number;
    riderPayout: number;
    discount: number;
    refund: number;
    profit: number;
  }>;
  areaWise: FinanceAreaRow[];
  orderAuditSummary: FinanceOrderAuditSummary;
}

export interface FinanceOrderAuditResponse {
  ok: boolean;
  filtersApplied: Record<string, any>;
  availableCities: string[];
  availableAreas: string[];
  availablePincodes: string[];
  availablePartners: Array<{ id: string; name: string }>;
  availableRiders: Array<{ id: string; name: string }>;
  summary: FinanceOrderAuditSummary;
  rows: FinanceOrderAuditRow[];
  totalRows: number;
}

export interface FinanceDrilldownGroup {
  name: string;
  city?: string;
  orders: number;
  settled?: number;
  pending?: number;
  gmv?: number;
  total: number;
}

export interface FinanceDrilldownRow {
  id?: string;
  orderId?: string | null;
  orderCode?: string;
  partnerId?: string;
  riderId?: string;
  [k: string]: any;
}

export interface FinanceDrilldownResponse {
  ok: boolean;
  kpiKey: FinanceKpiKey;
  title: string;
  headlineValue: number;
  totalAccruedValue?: number;
  pendingValue?: number;
  settledValue?: number;
  isCountHeadline: boolean;
  subtext: string;
  formulaText: string;
  components: Array<{
    label: string;
    amount: number;
    isCount?: boolean;
    tone: "positive" | "negative" | "neutral";
  }>;
  summaryGroups: FinanceDrilldownGroup[];
  dayBreakdown: Array<{ date: string; count: number; amount: number }>;
  cityBreakdown: Array<{ city: string; count: number; amount: number }>;
  columns: Array<{ key: string; label: string }>;
  rows: FinanceDrilldownRow[];
  totalRows: number;
  filtersApplied: Record<string, any>;
}

export interface FinanceSimulateQuote {
  itemsSubtotal: number;
  platformFee: number;
  customerDeliveryFee: number;
  deliverySubsidy: number;
  totalGst: number;
  customerPayable: number;
  settlement?: {
    platformCommission: number;
    commissionRate: number;
    commissionGst: number;
    partnerNetShare: number;
    riderNetEarnings: number;
    platformNetRevenue: number;
    tdsDeduction: number;
    tcsDeduction: number;
  };
}

function buildFilterQuery(filters: Partial<FinanceV2Filters>, extra?: Record<string, string | number | boolean>) {
  const params = new URLSearchParams();
  if (filters.timeframe) params.set("timeframe", filters.timeframe);
  if (filters.dateFrom) params.set("date_from", filters.dateFrom);
  if (filters.dateTo) params.set("date_to", filters.dateTo);
  if (filters.city) params.set("city", filters.city);
  if (filters.area && filters.area !== "all") params.set("area", filters.area);
  if (filters.pincode && filters.pincode !== "all") params.set("pincode", filters.pincode);
  if (filters.partnerTrack) params.set("partner_track", filters.partnerTrack);
  if (filters.paymentMode) params.set("payment_mode", filters.paymentMode);
  if (filters.partnerId && filters.partnerId !== "all") params.set("partner_id", filters.partnerId);
  if (filters.riderId && filters.riderId !== "all") params.set("rider_id", filters.riderId);
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      if (v !== undefined && v !== null && String(v) !== "") params.set(k, String(v));
    }
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export async function fetchFinanceV2Overview(filters: FinanceV2Filters): Promise<FinanceOverviewResponse> {
  return apiGetJson<FinanceOverviewResponse>(`/api/finance-v2/overview${buildFilterQuery(filters)}`);
}

export async function fetchFinanceV2OrderAudit(
  filters: FinanceV2Filters,
  search = "",
  onlyUnbalanced = false,
  limit = 300
): Promise<FinanceOrderAuditResponse> {
  return apiGetJson<FinanceOrderAuditResponse>(
    `/api/finance-v2/order-audit${buildFilterQuery(filters, {
      search,
      only_unbalanced: onlyUnbalanced,
      limit,
    })}`
  );
}

export async function fetchFinanceV2KpiDetail(
  kpiKey: FinanceKpiKey,
  filters: FinanceV2Filters,
  search = "",
  limit = 250
): Promise<FinanceDrilldownResponse> {
  return apiGetJson<FinanceDrilldownResponse>(
    `/api/finance-v2/kpi/${encodeURIComponent(kpiKey)}${buildFilterQuery(filters, { search, limit })}`
  );
}

export async function fetchFinanceV2Rules(): Promise<{ ok: boolean; rules: Record<string, any>; auditLogs: any[] }> {
  return apiGetJson("/api/finance-v2/rules");
}

export async function saveFinanceV2Rules(rules: Record<string, any>, reason: string) {
  return apiPutJson("/api/finance-v2/rules", { rules, reason });
}

export async function simulateFinanceV2Split(payload: {
  itemsSubtotal: number;
  distanceKm: number;
  couponDiscount: number;
  isExpress: boolean;
  isMember: boolean;
  partnerType: "independent" | "regional_chain" | "franchise_collab";
  isGstRegistered: boolean;
  usesOwnRiders: boolean;
  customCommissionPct?: number;
}) {
  return apiPostJson<{ ok: boolean; quote: FinanceSimulateQuote }>("/api/finance-v2/rules/simulate", payload);
}

export async function fetchFinanceV2Payouts(filters: FinanceV2Filters) {
  return apiGetJson<any>(`/api/finance-v2/payouts${buildFilterQuery(filters)}`);
}

export async function disburseFinanceV2Payout(payload: {
  entityId: string;
  entityType: "partner" | "rider";
  amount: number;
  utr: string;
  mode: string;
  notes?: string;
}) {
  return apiPostJson<any>("/api/finance-v2/payouts/disburse", payload);
}

export async function addFinanceV2BankAccount(payload: {
  bankName: string;
  accountNumber: string;
  accountType: string;
  branch: string;
  ifsc: string;
  balance: number;
  primary?: boolean;
}) {
  return apiPostJson<any>("/api/finance-v2/bank-accounts", payload);
}

export async function deleteFinanceV2BankAccount(accountId: string) {
  return apiDeleteJson<any>(`/api/finance-v2/bank-accounts/${encodeURIComponent(accountId)}`);
}

export async function fetchFinanceV2ExpensesAndTax(filters: FinanceV2Filters) {
  return apiGetJson<any>(`/api/finance-v2/expenses-and-tax${buildFilterQuery(filters)}`);
}

export async function addFinanceV2Expense(payload: {
  title: string;
  category: string;
  baseAmount: number;
  gstRate: number;
  itcEligible: boolean;
  city?: string;
  date?: string;
  vendor?: string;
}) {
  return apiPostJson<any>("/api/finance-v2/expenses", payload);
}

export async function deleteFinanceV2Expense(expenseId: string) {
  return apiDeleteJson<any>(`/api/finance-v2/expenses/${encodeURIComponent(expenseId)}`);
}

export async function addFinanceV2Challan(payload: {
  cpin: string;
  taxPeriod: string;
  paymentDate: string;
  cgstPaid: number;
  sgstPaid: number;
  igstPaid: number;
}) {
  return apiPostJson<any>("/api/finance-v2/tax/challans", payload);
}

export async function deleteFinanceV2Challan(challanId: string) {
  return apiDeleteJson<any>(`/api/finance-v2/tax/challans/${encodeURIComponent(challanId)}`);
}

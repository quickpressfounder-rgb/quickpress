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
  | "net_profit"
  | "received"
  | "orders"
  | "cash_bank"
  | "partner_payout"
  | "rider_payout"
  | "today_payouts"
  | "tax"
  | "cod_vault"
  | "membership"
  | "discount"
  | "coupon"
  | "extra_discount"
  | "other_discount"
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
  couponDiscount?: number;
  extraDiscount?: number;
  otherDiscount?: number;
  discount: number;
  refund: number;
  grossProfit?: number;
  profit: number;
  netProfit?: number;
}

export interface FinanceGlobalTransaction {
  txId: string;
  timestamp: string;
  ymd: string;
  sourceApp: string;
  eventType: string;
  title: string;
  direction: "credit" | "debit" | "payout" | "tax" | "refund";
  amount: number;
  paymentMode: string;
  status: string;
  entityType: string;
  entityId: string;
  orderId: string;
  orderCode: string;
  partnerId: string;
  riderId: string;
  customerId: string;
  actorName: string;
  counterpartyName: string;
  city: string;
  area: string;
  pincode: string;
  reference: string;
}

export interface FinanceBankInfo {
  accountHolder: string;
  bankName: string;
  accountNumberMasked: string;
  ifsc: string;
  upiId: string;
  verified: boolean;
}

export interface FinancePartnerRosterRow {
  partnerId: string;
  partnerKey: string;
  businessName: string;
  ownerName: string;
  phone: string;
  city: string;
  area: string;
  pincode: string;
  gstRegistrationType: string;
  gstin: string;
  isGstRegistered: boolean;
  usesOwnRiders: boolean;
  track: string;
  bankDetails: FinanceBankInfo;
  orderCount: number;
  grossRevenue: number;
  commissionDeducted: number;
  commissionGst: number;
  tdsDeducted: number;
  tcsDeducted: number;
  laundryGst: number;
  bonusAmount: number;
  totalEarned: number;
  settledAmount: number;
  netPayable: number;
  maturedPayable: number;
  dueStrictlyToday?: number;
  overdueBacklog?: number;
  accruingPayable: number;
  nextUnlockDate: string;
  cycleDays: number;
  maturedOrderIds: string[];
  dueStrictlyTodayOrderIds?: string[];
  overdueOrderIds?: string[];
  queuePayableAmount?: number;
  queueOrderIds?: string[];
  status: string;
  utr: string;
  paidAt: string;
  walletBalance: number;
  hasActivity: boolean;
}

export interface FinanceRiderRosterRow {
  riderId: string;
  riderKey: string;
  riderName: string;
  phone: string;
  city: string;
  vehicle: string;
  usesOwnFleet: boolean;
  isUnassignedPlaceholder?: boolean;
  bankDetails: FinanceBankInfo;
  tripCount: number;
  baseFare: number;
  distanceSurge: number;
  tips: number;
  bonusAmount: number;
  totalEarned: number;
  settledAmount: number;
  netPayable: number;
  maturedPayable: number;
  dueStrictlyToday?: number;
  overdueBacklog?: number;
  accruingPayable: number;
  nextUnlockDate: string;
  cycleDays: number;
  maturedOrderIds: string[];
  dueStrictlyTodayOrderIds?: string[];
  overdueOrderIds?: string[];
  queuePayableAmount?: number;
  queueOrderIds?: string[];
  codCollected: number;
  codDeposited: number;
  codPendingCash: number;
  codLastDepositAt: string;
  codLastDepositRef: string;
  codHoldWarning: boolean;
  status: string;
  utr: string;
  paidAt: string;
  walletBalance: number;
  hasActivity: boolean;
}

export interface FinanceCodDepositEvent {
  id: string;
  riderId: string;
  riderKey: string;
  riderName: string;
  city: string;
  amount: number;
  mode: string;
  reference: string;
  status: string;
  isVerified: boolean;
  verifiedBy: string;
  notes: string;
  ymd: string;
  createdAt: string;
  source: string;
}

export interface FinanceRiderCodSummary {
  riderId: string;
  riderKey: string;
  riderName: string;
  phone: string;
  city: string;
  ordersCount: number;
  collected: number;
  deposited: number;
  pendingCashInHand: number;
  profileCashInHand: number;
  depositsCount: number;
  lastDepositAt: string;
  lastDepositRef: string;
  lastDepositMode: string;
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
  isRefunded?: boolean;
  refundAmount?: number;
  refundReason?: string;
  partnerMatured?: boolean;
  partnerUnlockDate?: string;
  riderMatured?: boolean;
  riderUnlockDate?: string;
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
  extraDiscount?: number;
  otherDiscount?: number;
  waivedSurgeAmount?: number;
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
  platformGrossMargin?: number;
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
  todayYmd?: string;
  partnerCycleDays?: number;
  riderCycleDays?: number;
  filtersApplied: Record<string, any>;
  availableCities: string[];
  availableAreas: string[];
  availablePincodes: string[];
  availablePartners: Array<{ id: string; name: string }>;
  availableRiders: Array<{ id: string; name: string }>;
  kpis: Record<FinanceKpiKey, FinanceKpiCardData>;
  pnlWaterfall?: Array<{
    key: string;
    label: string;
    category: string;
    amount: number;
    pctOfRevenue?: number;
    tone: string;
  }>;
  dayWise: Array<{
    date: string;
    orders: number;
    realizedOrders: number;
    revenue: number;
    received: number;
    partnerPayout: number;
    riderPayout: number;
    couponDiscount?: number;
    extraDiscount?: number;
    otherDiscount?: number;
    discount: number;
    membershipNet?: number;
    tax: number;
    refund: number;
    expenses: number;
    grossProfit?: number;
    profit: number;
    netProfit?: number;
  }>;
  cityWise: Array<{
    city: string;
    orders: number;
    delivered: number;
    revenue: number;
    partnerPayout: number;
    riderPayout: number;
    couponDiscount?: number;
    extraDiscount?: number;
    otherDiscount?: number;
    discount: number;
    refund: number;
    grossProfit?: number;
    profit: number;
    netProfit?: number;
  }>;
  areaWise: FinanceAreaRow[];
  orderAuditSummary: FinanceOrderAuditSummary;
  globalTransactions?: FinanceGlobalTransaction[];
}

export interface FinanceTodayPayoutsResponse {
  ok: boolean;
  scope?: "strict_today" | "all_matured";
  todayYmd: string;
  partnerCycleDays: number;
  riderCycleDays: number;
  filtersApplied: Record<string, any>;
  availableCities: string[];
  availableAreas: string[];
  availablePincodes: string[];
  summary: {
    scope?: "strict_today" | "all_matured";
    totalDueToday: number;
    partnerDueToday: number;
    riderDueToday: number;
    partnersDueCount: number;
    ridersDueCount: number;
    strictTodayAmount?: number;
    strictTodayPartnerDue?: number;
    strictTodayRiderDue?: number;
    strictTodayPartnerCount?: number;
    strictTodayRiderCount?: number;
    overdueBacklogAmount?: number;
    overduePartnerAmount?: number;
    overdueRiderAmount?: number;
    overduePartnerCount?: number;
    overdueRiderCount?: number;
    unassignedAccrualAmount?: number;
    partnerAccruing: number;
    riderAccruing: number;
    settledTodayAmount: number;
    settledTodayCount: number;
  };
  partnersDue: FinancePartnerRosterRow[];
  partnersAccruing: FinancePartnerRosterRow[];
  ridersDue: FinanceRiderRosterRow[];
  ridersAccruing: FinanceRiderRosterRow[];
  settledToday: Array<{
    id: string;
    entityId: string;
    entityType: string;
    name: string;
    amount: number;
    utr: string;
    mode: string;
    paidAt: string;
  }>;
}

export interface FinancePartnerDetailResponse {
  ok: boolean;
  partner: FinancePartnerRosterRow;
  partnerCycleDays: number;
  orders: Array<{
    orderId: string;
    orderCode: string;
    date: string;
    maturityDate: string;
    unlockDate: string;
    matured: boolean;
    status: string;
    isRealized: boolean;
    isRefunded: boolean;
    refundAmount: number;
    paymentMode: string;
    customerName: string;
    area: string;
    pincode: string;
    itemsSubtotal: number;
    customerPaid: number;
    commission: number;
    commissionGst: number;
    tcs: number;
    tds: number;
    partnerNetPayout: number;
    settledAmount: number;
    pendingAmount: number;
    settled: boolean;
    utr: string;
  }>;
  disbursals: Array<{
    id: string;
    amount: number;
    utr: string;
    mode: string;
    notes: string;
    status: string;
    paidAt: string;
    paidBy: string;
    orderIds: string[];
  }>;
  walletTransactions: FinanceGlobalTransaction[];
}

export interface FinanceRiderDetailResponse {
  ok: boolean;
  rider: FinanceRiderRosterRow;
  riderCycleDays: number;
  trips: Array<{
    orderId: string;
    orderCode: string;
    date: string;
    maturityDate: string;
    unlockDate: string;
    matured: boolean;
    status: string;
    isRealized: boolean;
    paymentMode: string;
    customerName: string;
    partnerName: string;
    area: string;
    pincode: string;
    customerPaid: number;
    riderNetPayout: number;
    settledAmount: number;
    pendingAmount: number;
    settled: boolean;
    utr: string;
  }>;
  codCollections: Array<{
    id: string;
    orderId: string;
    orderCode: string;
    ymd: string;
    collected: number;
    deposited: number;
    pending: number;
    status: string;
    utr: string;
  }>;
  codDeposits: FinanceCodDepositEvent[];
  disbursals: Array<{
    id: string;
    amount: number;
    utr: string;
    mode: string;
    notes: string;
    status: string;
    paidAt: string;
    paidBy: string;
    orderIds: string[];
  }>;
}

export interface FinanceGlobalTransactionsResponse {
  ok: boolean;
  filtersApplied: Record<string, any>;
  sourceCounts: Record<string, number>;
  rows: FinanceGlobalTransaction[];
  totalRows: number;
}

export interface FinanceScopeDetailResponse {
  ok: boolean;
  filtersApplied: Record<string, any>;
  kpis: Record<FinanceKpiKey, FinanceKpiCardData>;
  orderAuditSummary: FinanceOrderAuditSummary;
  orders: FinanceOrderAuditRow[];
  partners: FinancePartnerRosterRow[];
  riders: FinanceRiderRosterRow[];
  codDeposits: FinanceCodDepositEvent[];
  transactions: FinanceGlobalTransaction[];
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

export interface TaxRulesCategoryOverride {
  id: string;
  category: string;
  gstRate: number;
  sacCode: string;
  active: boolean;
}

export interface TaxRulesPayload {
  gst: Record<string, any>;
  registeredTax: Record<string, any>;
  unregisteredTax: Record<string, any>;
  complianceControls: Record<string, any>;
}

export interface TaxSimulationResult {
  ok: boolean;
  supplyType: "INTRA_STATE_CGST_SGST" | "INTER_STATE_IGST";
  placeOfSupply: string;
  originState: string;
  quickpressGstin: string;
  sacCodeApplied: string;
  compositionBlockedWarning?: string | null;
  fyThresholdStatus: string;
  riderTdsPreview: {
    enabled: boolean;
    section: string;
    tdsAmount: number;
    netRiderPayable: number;
  };
  sec34CreditNote?: {
    section: string;
    reversedCustomerTotal: number;
    reversedLaundryGst: number;
    reversedPlatformServiceGst: number;
    reversedCommissionGst: number;
    reversedTcsSec52: number;
    tds194OAdjustment: string;
  } | null;
  breakdown: Record<string, any>;
}

export async function saveFinanceV2Rules(rules: Record<string, any>, reason: string) {
  return apiPutJson("/api/finance-v2/rules", { rules, reason });
}

export async function fetchFinanceV2TaxRules(): Promise<{
  ok: boolean;
  taxRules: TaxRulesPayload;
  auditLogs: any[];
}> {
  return apiGetJson("/api/finance-v2/tax-rules");
}

export async function saveFinanceV2TaxRules(taxRules: TaxRulesPayload, reason: string) {
  return apiPutJson<{ ok: boolean; taxRules: TaxRulesPayload; auditLogId?: string }>(
    "/api/finance-v2/tax-rules",
    { taxRules, reason }
  );
}

export async function simulateFinanceV2Tax(payload: {
  itemsSubtotal: number;
  deliveryFee: number;
  platformFee: number;
  discountAmount: number;
  commissionPercent: number;
  customerState: string;
  partnerState: string;
  gstRegistrationType: "regular" | "unregistered" | "composition";
  hasValidPan: boolean;
  entityType: "individual_huf" | "company_llp_firm";
  fyCumulativeGmv: number;
  categorySacCode: string;
  riderPayout: number;
  isRefundCreditNote: boolean;
}) {
  return apiPostJson<TaxSimulationResult>("/api/finance-v2/tax-rules/simulate", payload);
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
  customCommissionPct?: number | undefined;
}) {
  return apiPostJson<{ ok: boolean; quote: FinanceSimulateQuote }>("/api/finance-v2/rules/simulate", payload);
}

export async function fetchFinanceV2Payouts(filters: FinanceV2Filters) {
  return apiGetJson<any>(`/api/finance-v2/payouts${buildFilterQuery(filters)}`);
}

export async function fetchFinanceV2TodayPayouts(
  filters: FinanceV2Filters,
  scope: "strict_today" | "all_matured" = "strict_today"
): Promise<FinanceTodayPayoutsResponse> {
  return apiGetJson<FinanceTodayPayoutsResponse>(
    `/api/finance-v2/today-payouts${buildFilterQuery(filters, { scope })}`
  );
}

export async function fetchFinanceV2PartnerDetail(
  partnerId: string,
  filters: Partial<FinanceV2Filters> = {}
): Promise<FinancePartnerDetailResponse> {
  return apiGetJson<FinancePartnerDetailResponse>(
    `/api/finance-v2/partner/${encodeURIComponent(partnerId)}${buildFilterQuery(filters)}`
  );
}

export async function fetchFinanceV2RiderDetail(
  riderId: string,
  filters: Partial<FinanceV2Filters> = {}
): Promise<FinanceRiderDetailResponse> {
  return apiGetJson<FinanceRiderDetailResponse>(
    `/api/finance-v2/rider/${encodeURIComponent(riderId)}${buildFilterQuery(filters)}`
  );
}

export async function fetchFinanceV2Transactions(
  filters: FinanceV2Filters,
  sourceApp = "all",
  search = "",
  limit = 250
): Promise<FinanceGlobalTransactionsResponse> {
  return apiGetJson<FinanceGlobalTransactionsResponse>(
    `/api/finance-v2/transactions${buildFilterQuery(filters, {
      source_app: sourceApp,
      search,
      limit,
    })}`
  );
}

export async function fetchFinanceV2ScopeDetail(
  filters: Partial<FinanceV2Filters>
): Promise<FinanceScopeDetailResponse> {
  return apiGetJson<FinanceScopeDetailResponse>(
    `/api/finance-v2/scope-detail${buildFilterQuery(filters)}`
  );
}

export async function recordFinanceV2CodDeposit(payload: {
  riderId: string;
  amount: number;
  mode: string;
  reference?: string;
  notes?: string;
}) {
  return apiPostJson<any>("/api/finance-v2/cod/record-deposit", payload);
}

export async function disburseFinanceV2Payout(payload: {
  entityId: string;
  entityType: "partner" | "rider";
  amount: number;
  utr: string;
  mode: string;
  notes?: string;
  orderIds?: string[];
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

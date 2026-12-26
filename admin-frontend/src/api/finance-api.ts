/**
 * Finance Engine API client for QuickPress Admin Console.
 */

import { apiGetJson, apiPostJson, apiPutJson, apiPatchJson, apiDeleteJson } from "@/api/core/transport";

export interface FinancialRules {
  pricing: {
    platformFee: number;
    handlingFee: number;
    minimumOrderValue: number;
    expressMultiplier: number;
    surgeMultiplier: number;
  };
  gst: {
    enabled?: boolean;
    pricingMode?: "exclusive" | "inclusive" | string;
    sacCode?: string;
    defaultSacCode?: string;
    laundryGstRate: number;
    unregisteredLaundryGstRate?: number;
    registeredLaundryGstRate?: number;
    platformGstRate: number;
    deliveryGstRate: number;
    commissionGstRate?: number;
    cgstRate?: number;
    sgstRate?: number;
    igstRate?: number;
    defaultState: string;
    quickpressGstin: string;
    tcsRate: number;
    registeredTcsRate?: number;
    unregisteredTcsRate?: number;
    tdsRate: number;
    tdsNoPanRate?: number;
    enableIndividual5LakhExemption?: boolean;
    categoryTaxOverrides?: Array<{ id: string; category: string; gstRate: number; active: boolean }>;
  };
  collab?: {
    franchiseCollab?: {
      defaultCommissionPercent?: number;
      minCommissionPercent?: number;
      maxCommissionPercent?: number;
      washMov?: number;
      dryCleanExpressMov?: number;
      defaultSubsidyOwner?: "partner" | "platform" | string;
      requireVerifiedNoc?: boolean;
    };
    regionalChain?: {
      defaultCommissionPercent?: number;
      minCommissionPercent?: number;
      maxCommissionPercent?: number;
      mov?: number;
      defaultSubsidyOwner?: "partner" | "platform" | string;
    };
    independent?: {
      standardMov?: number;
      steamWaveMov?: number;
      defaultSubsidyOwner?: "partner" | "platform" | string;
    };
  };
  partner?: {
    onboardingFee?: number;
  };
  commission: {
    partnerPayoutPercent?: number;
    platformCommissionPercent?: number;
    partnerCommissionType?: "tier" | "percentage" | "fixed" | string;
    partnerCommissionPercent?: number;
    fixedAmountPerOrder?: number;
    riderCommissionRate?: number;
    riderFixedFeePerTrip?: number;
    platformCommissionRate?: number;
    introCommissionEnabled?: boolean;
    introCommissionRate?: number;
    introMaxOrders?: number;
    standardRate: number;
    silverRate: number;
    goldRate: number;
    silverThreshold: number;
    goldThreshold: number;
    captainCommissionRate: number;
    partnerOverrides?: Record<string, { rate: number; reason?: string; setAt?: string }>;
    categoryOverrides?: Array<{ id: string; category: string; rate: number; active: boolean }>;
    cityAreaOverrides?: Array<{ id: string; city: string; area: string; rate: number; active: boolean }>;
  };
  delivery: {
    baseFee: number;
    baseDistanceKm: number;
    perKmRate: number;
    minimumDeliveryFee?: number;
    expressDeliveryFee?: number;
    slabs: Array<{ minKm: number; maxKm: number; fee: number }>;
    freeDeliveryThreshold: number;
    marginProtectionEnabled?: boolean;
    targetPlatformProfit?: number;
    plusFreeDeliveryMinOrder?: number;
    plusFreeDeliveryBaseMaxKm?: number;
    plusFreeDelivery8KmMinOrder?: number;
    plusFreeDeliveryMaxKm?: number;
    plusMonthlyFreeDeliveryCap?: number;
    plusDiscountMinOrder?: number;
    subsidyFundingSource: "QUICKPRESS_FUNDED" | "PARTNER_FUNDED" | "SHARED_FUNDED";
    nightSurge: number;
    rainSurge: number;
    rushHourSurge?: number;
    cityAreaPricing?: Array<{
      id: string;
      city: string;
      area: string;
      baseFee: number;
      perKmRate: number;
      minFee: number;
      minimumOrderValue?: number;
      freeDeliveryThreshold?: number;
      targetPlatformProfit?: number;
      expressDeliveryFee?: number;
      rainSurge?: number;
      nightSurge?: number;
      partnerCommissionPercent?: number;
      riderBasePay?: number;
      riderPerKmRate?: number;
      minimumFloor?: number;
      active: boolean;
    }>;
  };
  cancellation: Record<
    string,
    { cancellationFee: number; refundPct: number; allowCancel: boolean; notes?: string }
  >;
  incentives: {
    candyCrushLevels?: Array<{
      level: number;
      title: string;
      target: number;
      reward: number;
      badge?: string;
      flavor?: string;
      description?: string;
      color?: string;
      gradient?: string;
    }>;
    riderDaily: Array<{ trips: number; reward: number }>;
    riderWeeklyStreak: { trips: number; reward: number };
    partnerVolume: Array<{ orders: number; reward: number }>;
    expressBonus?: number;
    rainBonus?: number;
    peakBonus?: number;
  };
  lateFee: {
    gracePeriodMinutes: number;
    slabs: Array<{ minDelayMin: number; maxDelayMin: number; fee: number }>;
    classification: string;
  };
  penalties: Record<string, number>;
  settlement: {
    cycle: string;
    payoutDay: string;
    autoApproveMaxAmount: number;
    gatewayFeePercent?: number;
    requirePanTcs: boolean;
    tcsRate: number;
    tdsRate?: number;
    minSettlementPayout: number;
    partnerSharePercent?: number;
    platformSharePercent?: number;
    adjustmentRules?: string;
  };
  partnerSettlement?: {
    cycle: string;
    payoutDay: string;
    minSettlementPayout: number;
    minWithdrawal: number;
    autoApproveMaxAmount: number;
    partnerSharePercent: number;
    platformSharePercent: number;
    tcsRate: number;
    tdsRate: number;
    tdsNoPanRate?: number;
    commissionGstRate?: number;
    adjustmentRules: string;
    registered?: {
      cycle: string;
      payoutDay: string;
      holdDays: number;
      minPayout: number;
      defaultCommissionPercent: number;
      passThroughItemGst: boolean;
      itemGstRate: number;
      tcsRate: number;
      tdsRate: number;
      tdsNoPanRate: number;
      commissionGstRate: number;
      commissionGstItcEligible: boolean;
      deductCodInSettlement: boolean;
      ruleSummary?: string;
    };
    unregistered?: {
      cycle: string;
      payoutDay: string;
      holdDays: number;
      minPayout: number;
      defaultCommissionPercent: number;
      passThroughItemGst: boolean;
      itemGstRate: number;
      tcsRate: number;
      tdsRate: number;
      tdsNoPanRate: number;
      enable5LakhExemption?: boolean;
      commissionGstRate: number;
      commissionGstItcEligible: boolean;
      fyAlertThreshold?: number;
      fyBlockLimit?: number;
      deductCodInSettlement: boolean;
      ruleSummary?: string;
    };
    newStoreReserve?: {
      enabled: boolean;
      reservePercent: number;
      holdDays: number;
      applyForFirstOrders: number;
      minCompletedOrdersToUnlock: number;
    };
  };
  codFloat?: {
    maxCodLimit: number;
    warningThresholdPercent: number;
    autoBlockDispatchEnabled: boolean;
    settlementAutoRecoveryEnabled: boolean;
    depositGraceHours: number;
  };
  slaEscalation?: {
    storeAcceptTimeoutMinutes: number;
    autoReassignOnTimeout: boolean;
    timeoutActionMode: "warn_only" | "auto_fine" | "reassign_and_fine";
    readyHandoverSlaHours: number;
    expressReadySlaHours: number;
    autoDeductLatePenaltyInSettlement: boolean;
    maxUnpenalizedRejectionsPerMonth: number;
  };
  ownFleet?: {
    paidDeliveryPartnerPassThroughPercent: number;
    freeDeliveryMaxSubsidyCapInr: number;
    commissionAppliesOnDeliveryFee: boolean;
    autoDeductCodCollectedByOwnRider: boolean;
  };
  servicePricing?: Array<{
    id: string;
    serviceName: string;
    category: string;
    city: string;
    area: string;
    basePrice: number;
    unit: string;
    additionalUnitPrice: number;
    minQuantity: number;
    expressPrice: number;
    effectiveFrom: string;
    effectiveUntil: string;
    status: string;
    active: boolean;
  }>;
  fees?: {
    platformFee: number;
    platformFeeType: string;
    handlingFee: number;
    handlingFeeType: string;
    handlingFeeEnabled?: boolean;
    convenienceFee: number;
    convenienceFeeType: string;
    packagingFee: number;
    packagingFeeType: string;
    packagingFeeEnabled?: boolean;
    serviceCharge: number;
    serviceChargeType: string;
    otherFees?: Array<{ id: string; name: string; type: string; value: number; active: boolean }>;
  };
  surge?: {
    enabled: boolean;
    rainSurgeFee: number;
    peakSurgeFee: number;
    surgeFee?: number;
    etaDelayMinutes?: number;
    surgeReason: string;
  };
  discount?: {
    minOrderValue: number;
    firstOrderDiscountPercent: number;
    firstOrderMaxDiscount: number;
    couponFundingSource?: "QUICKPRESS_FUNDED" | "PARTNER_FUNDED" | "SHARED_SPLIT";
    platformCouponSharePercent?: number;
    maxPromoDiscountCapPerOrder?: number;
    collabMaxPromoDiscountCap?: number;
    referralRewardSponsor?: "QUICKPRESS_FUNDED" | "SHARED_SPLIT";
    coupons: Array<{
      id: string;
      code: string;
      title: string;
      type: "flat" | "percent";
      discount: number;
      maxDiscount: number;
      minOrderValue: number;
      firstOrderOnly: boolean;
      citySpecific?: string;
      usageLimit: number;
      usedCount?: number;
      startDate: string;
      endDate: string;
      active: boolean;
    }>;
  };
  riderPayout?: {
    singleRiderMode?: boolean;
    roundTripBaseFare?: number;
    roundTripBaseDistanceKm?: number;
    roundTripExtraKmRate?: number;
    roundTripMinFare?: number;
    optOutPickupSharePercent?: number;
    optOutDeliverySharePercent?: number;
    basePay: number;
    baseDistanceKm: number;
    perKmRate: number;
    waitingRatePerMin?: number;
    freeWaitingMinutes?: number;
    minimumFloor?: number;
    maximumCap?: number;
    pickupEarning?: number;
    deliveryEarning?: number;
    peakIncentive?: number;
    expressBonus: number;
    lateNightEnabled?: boolean;
    lateNightStartTime?: string;
    lateNightEndTime?: string;
    nightSurge: number;
    rainSurge: number;
    captainCommissionRate: number;
    orderCountIncentives?: Array<{ trips: number; reward: number }>;
    dailyTargets?: Array<{ targetTrips: number; bonus: number }>;
    bonusRules?: string;
  };
  expressPickup?: {
    enabled: boolean;
    fee: number;
    partnerSharePercent: number;
    riderSharePercent: number;
  };
  versioning?: {
    version: string;
    status: string;
    effectiveFrom: string;
    effectiveUntil: string;
    scheduledAt?: string | null;
    versionHistory?: any[];
  };
}

export interface FinancialSummaryMetrics {
  totalOrders: number;
  grossMerchandiseValue: number;
  customerCollections: number;
  quickpressCommission: number;
  totalGstCollected: number;
  deliverySubsidies: number;
  partnerPayables: number;
  riderPayables: number;
  refundsDisbursed: number;
  quickpressNetRevenue: number;
  currency: string;
}

export interface FinancialLedgerEntry {
  _id: string;
  transactionId: string;
  orderId: string;
  userId?: string;
  partnerId?: string;
  riderId?: string;
  transactionType: string;
  credit: number;
  debit: number;
  amount: number;
  reference: string;
  timestamp: string;
  createdBy: string;
  metadata?: Record<string, any>;
}

export interface OrderFinancialObject {
  _id: string;
  orderId: string;
  customerId: string;
  partnerId?: string;
  riderId?: string;
  partnerTier?: string;
  commissionRate?: number;
  laundryServiceAmount: number;
  actualDeliveryFee: number;
  customerDeliveryFee: number;
  deliverySubsidy: number;
  deliverySubsidySource?: string;
  platformFee: number;
  handlingFee: number;
  surgeFee: number;
  couponDiscount: number;
  grossOrderValue: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalGst: number;
  customerPayable: number;
  quickpressCommission: number;
  tcsAmount: number;
  partnerSettlement: number;
  deliverySettlement: number;
  quickpressRevenue: number;
  quickpressExpense: number;
  quickpressNetRevenue: number;
  paymentStatus: string;
  refundStatus: string;
  settlementStatus: string;
  createdAt: string;
  updatedAt: string;
}

export interface SettlementBatch {
  _id: string;
  cycleId: string;
  startDate: string;
  endDate: string;
  totalOrders: number;
  partnerCount: number;
  riderCount: number;
  totalPartnerPayable: number;
  totalRiderPayable: number;
  status: "GENERATED" | "APPROVED" | "PAID";
  partners: Array<any>;
  riders: Array<any>;
  generatedAt: string;
  approvedBy?: string;
  approvedAt?: string;
  payoutReference?: string;
  paidBy?: string;
  paidAt?: string;
}

export interface FinancialAuditLog {
  _id: string;
  adminId: string;
  action: string;
  oldRules: any;
  newRules: any;
  reason: string;
  effectiveFrom: string;
  effectiveUntil: string;
  timestamp: string;
}

// --------------------------------------------------------------------------
// API Functions
// --------------------------------------------------------------------------

export async function fetchFinancialRules(): Promise<FinancialRules> {
  const res = await apiGetJson<{ ok: boolean; rules: FinancialRules }>("/api/finance-engine/rules");
  return res.rules;
}

export async function updateFinancialRules(
  rules: Partial<FinancialRules>,
  reason: string = "Admin Control Update",
  effectiveFrom?: string,
  effectiveUntil?: string,
): Promise<{ ok: boolean; rules: FinancialRules; auditLogId: string }> {
  return await apiPutJson<{ ok: boolean; rules: FinancialRules; auditLogId: string }>(
    "/api/finance-engine/rules",
    { rules, reason, effectiveFrom, effectiveUntil },
  );
}

export async function fetchFinancialSummary(): Promise<FinancialSummaryMetrics> {
  const res = await apiGetJson<{ ok: boolean; metrics: FinancialSummaryMetrics }>(
    "/api/finance-engine/reports/summary",
  );
  return res.metrics;
}

export async function fetchOrderFinancials(
  orderId: string,
): Promise<{ financials: OrderFinancialObject; ledger: FinancialLedgerEntry[]; totalLedgerEntries: number }> {
  return await apiGetJson<{
    financials: OrderFinancialObject;
    ledger: FinancialLedgerEntry[];
    totalLedgerEntries: number;
  }>(`/api/finance-engine/orders/${encodeURIComponent(orderId)}/financials`);
}

export interface PartnerCommissionSummary {
  partnerId: string;
  businessName: string;
  ownerName: string;
  phone: string;
  city?: string;
  partnerType?: "independent" | "regional_chain" | "franchise_collab" | string;
  parentBrandName?: string | null;
  usesOwnRiders?: boolean;
  deliverySubsidyOwner?: string;
  minimumOrderValue?: number;
  orderCount: number;
  monthlyOrders?: number;
  currentTier: string;
  tier?: string;
  standardRatePct: number;
  customCommissionPct: number | null;
  effectiveCommissionPct: number;
  isCustomOverride?: boolean;
  overrideReason?: string;
  overrideSetAt?: string;
  bankDetails?: {
    accountNumber?: string;
    ifsc?: string;
    bankName?: string;
    accountHolderName?: string;
    upiId?: string;
  };
}

export interface SettlementBatchStatement {
  batchId: string;
  cycleId: string;
  startDate: string;
  endDate: string;
  status: string;
  generatedAt: string;
  approvedAt?: string;
  paidAt?: string;
  payoutReference?: string;
  summary: {
    partnerCount: number;
    riderCount: number;
    totalPartnerGross: number;
    totalPartnerCommission: number;
    totalPartnerTds: number;
    totalPartnerTcs: number;
    totalPartnerGstOnCommission: number;
    totalPartnerPayable: number;
    totalRiderGross: number;
    totalRiderCommission: number;
    totalRiderTds: number;
    totalRiderBonus: number;
    totalRiderPayable: number;
    grandTotalPayable: number;
  };
  partners: Array<{
    partnerId: string;
    name?: string;
    orderCount: number;
    grossOrderAmount: number;
    commissionRate: number;
    commissionAmount: number;
    tcsAmount: number;
    tdsAmount: number;
    gstOnCommission: number;
    netPayable: number;
    bankAccount?: string;
    ifsc?: string;
    status: string;
  }>;
  riders: Array<{
    riderId: string;
    name?: string;
    tripCount: number;
    grossEarnings: number;
    commissionDeduction: number;
    bonusAmount: number;
    tdsDeduction: number;
    netPayable: number;
    upiId?: string;
    bankAccount?: string;
    status: string;
  }>;
}

export async function fetchSettlementBatches(): Promise<SettlementBatch[]> {
  const res = await apiGetJson<{ ok: boolean; batches: SettlementBatch[] }>(
    "/api/finance-engine/settlements",
  );
  return res.batches || [];
}

export async function generateSettlementBatch(params?: {
  startDate?: string;
  endDate?: string;
  partnerId?: string;
  riderId?: string;
  cycleType?: string;
}): Promise<SettlementBatch> {
  const res = await apiPostJson<{ ok: boolean; batch: SettlementBatch }>(
    "/api/finance-engine/settlements/generate",
    params || {},
  );
  return res.batch;
}

export async function approveSettlementBatch(batchId: string): Promise<{ ok: boolean }> {
  return await apiPostJson<{ ok: boolean }>(
    `/api/finance-engine/settlements/${encodeURIComponent(batchId)}/approve`,
    {},
  );
}

export async function payoutSettlementBatch(
  batchId: string,
  payoutReference?: string,
): Promise<{ ok: boolean; payoutReference: string; postedJournalEntries?: number }> {
  return await apiPostJson<{ ok: boolean; payoutReference: string; postedJournalEntries?: number }>(
    `/api/finance-engine/settlements/${encodeURIComponent(batchId)}/payout`,
    { payoutReference },
  );
}

export async function fetchSettlementBatchStatement(batchId: string): Promise<SettlementBatchStatement> {
  const res = await apiGetJson<{ ok: boolean; statement: SettlementBatchStatement }>(
    `/api/finance-engine/settlements/${encodeURIComponent(batchId)}/statement`,
  );
  return res.statement;
}

export async function fetchPartnerCommissionsList(): Promise<PartnerCommissionSummary[]> {
  const res = await apiGetJson<{ ok: boolean; partners: PartnerCommissionSummary[] }>(
    "/api/finance-engine/partner-commissions",
  );
  return res.partners || [];
}

export async function updatePartnerCustomCommission(
  partnerId: string,
  ratePct: number,
  reason: string = "Admin Override",
): Promise<{ ok: boolean; partnerId: string; ratePct: number; reason: string }> {
  return await apiPutJson<{ ok: boolean; partnerId: string; ratePct: number; reason: string }>(
    `/api/finance-engine/partner-commissions/${encodeURIComponent(partnerId)}`,
    { ratePct, reason },
  );
}

export async function removePartnerCustomCommission(
  partnerId: string,
): Promise<{ ok: boolean; message: string }> {
  return await apiDeleteJson<{ ok: boolean; message: string }>(
    `/api/finance-engine/partner-commissions/${encodeURIComponent(partnerId)}`,
  );
}

export async function fetchAuditLogs(limit: number = 50): Promise<FinancialAuditLog[]> {
  const res = await apiGetJson<{ ok: boolean; logs: FinancialAuditLog[] }>(
    `/api/finance-engine/audit-logs?limit=${limit}`,
  );
  return res.logs || [];
}

export async function applyPenalty(payload: {
  partnerId?: string;
  riderId?: string;
  orderId?: string;
  penaltyType: string;
  amount?: number;
  reason?: string;
}): Promise<{ ok: boolean; penalty: any }> {
  return await apiPostJson<{ ok: boolean; penalty: any }>(
    "/api/finance-engine/penalties/apply",
    payload,
  );
}

export async function processRefund(payload: {
  orderId: string;
  amount: number;
  reason: string;
  refundType?: string;
  refundAttribution?: "partner_fault" | "platform_goodwill";
}): Promise<{ ok: boolean; refundAmount: number; totalRefunded: number; refundStatus: string; refundAttribution?: string }> {
  return await apiPostJson<{
    ok: boolean;
    refundAmount: number;
    totalRefunded: number;
    refundStatus: string;
    refundAttribution?: string;
  }>("/api/finance-engine/refunds/create", payload);
}

export type PodOptOutRow = {
  podId: string;
  city: string;
  totalOrders: number;
  optOutCount: number;
  captainOptOutRatePct: number;
  thresholdPct: number;
  alertTriggered: boolean;
  recommendedAction: string;
};

export async function getPodOptOutRates(thresholdPct = 15.0): Promise<{
  ok: boolean;
  thresholdPct: number;
  pods: PodOptOutRow[];
  alertsCount: number;
  alerts: PodOptOutRow[];
}> {
  return await apiGetJson(`/api/finance-engine/analytics/pod-opt-out-rates?thresholdPct=${encodeURIComponent(thresholdPct)}`);
}

export type LoyaltyRewardMode = "random_range" | "order_percent" | "fixed";
export type LoyaltyIssueTrigger = "on_order_placed" | "on_delivered";
export type LoyaltyUnlockPolicy =
  | "prepaid_instant_cod_on_delivery"
  | "after_delivery"
  | "instant_with_cancel_clawback";

export interface LoyaltyCampaignConfig {
  campaignId: string;
  title: string;
  description: string;
  isActive: boolean;
  totalBudgetRupees: number;
  targetOrdersCount: number;
  pointsPerRupee: number;
  minPointsPerCard: number;
  maxPointsPerCard: number;
  rewardMode: LoyaltyRewardMode;
  orderRewardPercent: number;
  fixedPointsPerCard: number;
  minOrderValueRupees: number;
  minRedeemPoints: number;
  issueTrigger: LoyaltyIssueTrigger;
  unlockPolicy: LoyaltyUnlockPolicy;
  spentBudgetRupees: number;
  committedBudgetRupees: number;
  totalCardsIssued: number;
  totalCardsScratched: number;
  totalPointsAwarded: number;
  totalPointsRedeemed: number;
  remainingBudgetRupees: number;
  avgPointsPerCard: number;
  conversionRateLabel?: string;
}

export async function fetchLoyaltyCampaignConfig(): Promise<LoyaltyCampaignConfig> {
  const res = await apiGetJson<{ ok: boolean; config: LoyaltyCampaignConfig }>(
    "/api/loyalty/admin/config",
  );
  return res.config;
}

export async function updateLoyaltyCampaignConfig(
  payload: Partial<LoyaltyCampaignConfig>,
): Promise<LoyaltyCampaignConfig> {
  const res = await apiPutJson<{ ok: boolean; config: LoyaltyCampaignConfig }>(
    "/api/loyalty/admin/config",
    payload,
  );
  return res.config;
}

// ============================================================================
// PHASE 1: GENERAL LEDGER & PERIOD GOVERNANCE
// ============================================================================
export interface GeneralLedgerLine {
  id: string;
  batch_id: string;
  line_number: number;
  posting_date: string;
  transaction_date: string;
  accounting_period: string;
  account_code: number;
  account_name: string;
  account_type: "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE";
  debit: number;
  credit: number;
  currency: string;
  reference_type: string;
  reference_id: string;
  party_type?: string;
  party_id?: string;
  description: string;
  is_reversal: boolean;
  reversal_of_id?: string;
  metadata?: Record<string, any>;
  created_by: string;
}

export interface ChartOfAccountItem {
  account_code: number;
  account_name: string;
  account_type: string;
  total_debit: number;
  total_credit: number;
  net_balance: number;
}

export async function fetchGeneralLedger(params?: Record<string, any>): Promise<{
  ok: boolean;
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  entries: GeneralLedgerLine[];
}> {
  return await apiGetJson("/api/finance-ledger", params ? { params } : undefined);
}

export async function fetchChartOfAccounts(period?: string): Promise<{
  ok: boolean;
  accountingPeriod: string;
  isBalanced: boolean;
  totalDebit: number;
  totalCredit: number;
  variance: number;
  accounts: ChartOfAccountItem[];
}> {
  return await apiGetJson("/api/finance-ledger/chart-of-accounts", period ? { params: { accounting_period: period } } : undefined);
}

export async function fetchAccountingPeriods(): Promise<{
  ok: boolean;
  periods: Array<{
    period: string;
    status: "OPEN" | "LOCKED";
    locked_by?: string;
    locked_at?: string;
    closing_notes?: string;
  }>;
}> {
  return await apiGetJson("/api/finance-ledger/periods");
}

export async function lockAccountingPeriod(period: string, notes: string): Promise<any> {
  return await apiPostJson(`/api/finance-ledger/periods/${period}/lock`, { notes });
}

export async function unlockAccountingPeriod(period: string, reason: string): Promise<any> {
  return await apiPostJson(`/api/finance-ledger/periods/${period}/unlock`, { reason });
}

export async function postLedgerReversal(entryId: string, reason: string): Promise<any> {
  return await apiPostJson("/api/finance-ledger/reversal", { entryId, reason });
}

export async function fetchEntityLedgerTrail(referenceType: string, referenceId: string): Promise<{
  ok: boolean;
  referenceType: string;
  referenceId: string;
  count: number;
  totalDebits: number;
  totalCredits: number;
  isBalanced: boolean;
  entries: GeneralLedgerLine[];
}> {
  return await apiGetJson(`/api/finance-ledger/reference/${referenceType}/${referenceId}`);
}

// ============================================================================
// PHASE 2: COD MANAGEMENT & RIDER RISK
// ============================================================================
export interface CodCollectionRecord {
  id: string;
  order_id: string;
  customer_id: string;
  rider_id: string;
  partner_id: string;
  order_amount: number;
  collected_amount: number;
  deposited_amount: number;
  pending_amount: number;
  collected_at: string;
  deposit_deadline: string;
  status: "CASH_COLLECTED" | "DEPOSITED" | "PARTIALLY_DEPOSITED" | "VERIFIED" | "DISPUTED" | "OVERDUE";
  deposit_id?: string;
  bank_utr?: string;
  verified_by?: string;
  verified_at?: string;
  notes?: string;
}

export async function fetchCodMetrics(): Promise<{
  ok: boolean;
  metrics: {
    total_cod_orders: number;
    total_cod_collected: number;
    total_deposited_verified: number;
    total_outstanding: number;
    total_overdue: number;
    overdue_orders_count: number;
    overdue_riders_count: number;
    pending_verifications_count: number;
  };
  activeRules: {
    max_holding_limit: number;
    overdue_hours: number;
  };
}> {
  return await apiGetJson("/api/cod/metrics");
}

export async function fetchCodCollections(params?: Record<string, any>): Promise<{
  ok: boolean;
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  collections: CodCollectionRecord[];
}> {
  return await apiGetJson("/api/cod/collections", params ? { params } : undefined);
}

export async function verifyCodDeposit(depositId: string, notes?: string): Promise<any> {
  return await apiPostJson(`/api/cod/deposit/${depositId}/verify`, { notes });
}

export async function fetchOverdueRiders(): Promise<{
  ok: boolean;
  count: number;
  overdueRiders: Array<{
    rider_id: string;
    rider_name: string;
    rider_phone: string;
    city: string;
    total_overdue_amount: number;
    orders_count: number;
    oldest_collection_time: string;
    order_ids: string[];
  }>;
}> {
  return await apiGetJson("/api/cod/overdue-riders");
}

export async function updateCodRules(payload: { maxHoldingLimit: number; overdueHours: number }): Promise<any> {
  return await apiPostJson("/api/cod/rules", payload);
}

// ============================================================================
// PHASE 3: GLOBAL FINANCE SEARCH & RECONCILIATION & ANOMALIES
// ============================================================================
export interface GlobalSearchResult {
  query: string;
  detectedType: string;
  totalMatches: number;
  users: any[];
  orders: any[];
  payments: any[];
  invoices: any[];
  settlements: any[];
  ledgerEntries: any[];
  codRecords: any[];
}

export async function performGlobalFinanceSearch(q: string): Promise<GlobalSearchResult> {
  return await apiGetJson("/api/finance-search", { params: { q } });
}

export async function fetchCustomerFinancialProfile(customerId: string): Promise<any> {
  return await apiGetJson(`/api/finance-search/customer/${customerId}/profile`);
}

export async function fetchReconciliationSummary(): Promise<{
  ok: boolean;
  summary: {
    total_runs: number;
    matched_count: number;
    mismatch_count: number;
    resolved_count: number;
    total_unresolved_variance: number;
    match_rate_percentage: number;
  };
}> {
  return await apiGetJson("/api/reconciliation/summary");
}

export async function fetchTreasuryHealth(): Promise<{
  ok: boolean;
  status: "HEALTHY" | "VARIANCE_DETECTED";
  mathematicallyReconciled: boolean;
  totalOrdersAudited: number;
  totalInflow: number;
  totalDisposition: number;
  netTreasuryVariance: number;
  currency: string;
  integrityScorePercentage: number;
  flaggedDiscrepanciesCount: number;
  flaggedDiscrepancies: Array<any>;
  auditedAt: string;
  policy: string;
}> {
  return await apiGetJson("/api/reconciliation/treasury-health");
}

export async function fetchReconciliationRuns(params?: Record<string, any>): Promise<{
  ok: boolean;
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  runs: Array<{
    id: string;
    recon_type: string;
    external_source: string;
    external_reference: string;
    internal_reference: string;
    external_amount: number;
    internal_amount: number;
    variance: number;
    status: string;
    discrepancy_reason: string;
    created_at: string;
  }>;
}> {
  return await apiGetJson("/api/reconciliation/runs", params ? { params } : undefined);
}

export async function resolveReconciliationRun(runId: string, notes: string): Promise<any> {
  return await apiPostJson(`/api/reconciliation/runs/${runId}/resolve`, { notes });
}

export interface AnomalyItem {
  id: string;
  type: string;
  title: string;
  description: string;
  severity: "CRITICAL_RED" | "WARNING_AMBER" | "INFO_BLUE";
  count: number;
  total_impact_amount: number;
  action_url: string;
  action_label: string;
  riderId?: string;
  riderName?: string;
  riderPhone?: string;
  orderId?: string;
  orderCode?: string;
  stage?: string;
  bypassType?: string;
  distanceMeters?: number;
  allowedRadiusMeters?: number;
  rideCountExcluded?: boolean;
  createdAt?: string;
}

export async function fetchAttentionRequiredAnomalies(): Promise<{
  ok: boolean;
  threatLevel: "GREEN_HEALTHY" | "AMBER_WARNING" | "RED_CRITICAL";
  totalActiveExceptions: number;
  criticalCount: number;
  warningCount: number;
  anomalies: AnomalyItem[];
  geofenceAlerts?: AnomalyItem[];
  generatedAt: string;
}> {
  return await apiGetJson("/api/finance-anomalies/attention-required");
}

export async function fetchGeofenceAlerts(): Promise<{
  ok: boolean;
  alerts: AnomalyItem[];
  count: number;
  generatedAt: string;
}> {
  return await apiGetJson("/api/finance-anomalies/geofence-alerts");
}

export async function resolveAnomalyAlert(anomalyId: string): Promise<{ ok: boolean; id: string; status: string }> {
  return await apiPostJson(`/api/finance-anomalies/${encodeURIComponent(anomalyId)}/resolve`, {});
}

// ============================================================================
// PHASE 4: UNIT ECONOMICS & DYNAMIC MEMBERSHIP FINANCE
// ============================================================================
export async function fetchUnitEconomicsSummary(): Promise<{
  ok: boolean;
  margins: {
    total_orders: number;
    total_gross_gmv: number;
    total_net_gmv: number;
    total_cm1: number;
    blended_cm1_pct: number;
    total_cm2: number;
    blended_cm2_pct: number;
    profitable_orders_count: number;
    profitable_orders_pct: number;
  };
}> {
  return await apiGetJson("/api/unit-economics/summary");
}

export async function fetchCityProfitabilityHeatmap(): Promise<{
  ok: boolean;
  cityHeatmap: Array<{
    city: string;
    orders_count: number;
    gross_gmv: number;
    net_gmv: number;
    total_cm1: number;
    cm1_margin_pct: number;
    total_cm2: number;
    cm2_margin_pct: number;
    is_cash_flow_positive: boolean;
  }>;
}> {
  return await apiGetJson("/api/unit-economics/profitability/cities");
}

export async function fetchServiceProfitabilityComparison(): Promise<{
  ok: boolean;
  serviceComparison: Array<{
    service_category: string;
    orders_count: number;
    gross_gmv: number;
    net_gmv: number;
    total_cm1: number;
    cm1_margin_pct: number;
    total_cm2: number;
    cm2_margin_pct: number;
  }>;
}> {
  return await apiGetJson("/api/unit-economics/profitability/services");
}

export async function fetchMembershipMetrics(): Promise<{
  ok: boolean;
  metrics: {
    total_active_members: number;
    mrr: number;
    arr: number;
    churn_rate_percentage: number;
    total_upfront_cash_collected: number;
    total_subscriptions_count: number;
  };
}> {
  return await apiGetJson("/api/membership-finance/metrics");
}

export async function fetchMembershipPlans(): Promise<{
  ok: boolean;
  plans: any[];
}> {
  return await apiGetJson("/api/membership-finance/plans");
}

export async function createMembershipPlan(payload: any): Promise<any> {
  return await apiPostJson("/api/membership-finance/plans", payload);
}

export async function updateMembershipPlan(planId: string, payload: any): Promise<any> {
  return await apiPutJson(`/api/membership-finance/plans/${planId}`, payload);
}

export async function toggleMembershipPlan(planId: string, isActive: boolean): Promise<any> {
  return await apiPostJson(`/api/membership-finance/plans/${planId}/toggle`, { isActive });
}

export async function fetchActiveMembers(params?: Record<string, any>): Promise<{
  ok: boolean;
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  members: Array<{
    subscription_id: string;
    user_id: string;
    customer_name: string;
    customer_phone: string;
    plan_id: string;
    billing_cycle: string;
    amount_paid: number;
    started_at: string;
    expires_at: string;
    days_remaining: number;
    is_expiring_soon: boolean;
    orders_count: number;
    total_spend: number;
  }>;
}> {
  return await apiGetJson("/api/membership-finance/members", params ? { params } : undefined);
}

// --------------------------------------------------------------------------
// BUSINESS EXPENSES & REAL NET PROFIT REPORTING
// --------------------------------------------------------------------------

export interface BusinessExpense {
  id: string;
  title: string;
  category: "MARKETING" | "SERVERS_TECH" | "PACKAGING" | "STAFF_OFFICE" | "LOGISTICS" | "MISC" | string;
  amount: number;
  date: string;
  paymentMode: "UPI" | "BANK_TRANSFER" | "CARD" | "CASH" | string;
  status: "PAID" | "PENDING_APPROVAL" | string;
  notes?: string;
  addedBy?: string;
  createdAt?: string;
}

export interface NetProfitReport {
  ok: boolean;
  totalOrders: number;
  currency: string;
  inflows: {
    grossGmv: number;
    label: string;
  };
  outflows: {
    partnerPayouts: number;
    riderPayouts: number;
    taxesAndGst: number;
    gatewayCharges: number;
    totalDirectCosts: number;
    operatingExpenses: number;
    totalOutflows: number;
  };
  profitability: {
    grossProfit: number;
    grossMarginPct: number;
    realNetProfit: number;
    netProfitMarginPct: number;
    isProfitable: boolean;
  };
  opexBreakdown: Record<string, number>;
  waterfallPer100: {
    customerInflow: number;
    partnerShare: number;
    riderShare: number;
    taxesAndGst: number;
    gatewayFees: number;
    operatingExpenses: number;
    netProfitInHand: number;
  };
}

export async function fetchExpenses(category?: string): Promise<{
  ok: boolean;
  expenses: BusinessExpense[];
  totalCount: number;
  totalOpex: number;
  byCategory: Record<string, number>;
}> {
  return await apiGetJson("/api/finance-engine/expenses", category && category !== "ALL" ? { params: { category } } : undefined);
}

export async function createExpense(payload: Partial<BusinessExpense>): Promise<{
  ok: boolean;
  expense: BusinessExpense;
}> {
  return await apiPostJson("/api/finance-engine/expenses", payload);
}

export async function deleteExpense(expenseId: string): Promise<{
  ok: boolean;
  deletedId: string;
}> {
  return await apiPostJson(`/api/finance-engine/expenses/${expenseId}/delete`, {});
}

export async function fetchNetProfitReport(): Promise<NetProfitReport> {
  return await apiGetJson("/api/finance-engine/net-profit-report");
}

// --------------------------------------------------------------------------
// PHASE 1: CUSTOMER FINANCE 360 & ORDER FINANCIAL 360
// --------------------------------------------------------------------------

export interface CustomerFinance360 {
  ok: boolean;
  customer: {
    userId: string;
    name: string;
    phone: string;
    email: string;
    createdAt?: string;
  };
  metrics: {
    lifetimeSpent: number;
    totalOrders: number;
    completedOrders: number;
    cancelledOrders: number;
    totalRefunds: number;
    walletBalance: number;
    averageOrderValue: number;
  };
  orders: Array<{
    id: string;
    orderNumber?: string;
    totalAmount: number;
    paymentStatus: string;
    status: string;
    createdAt: string;
    city?: string;
  }>;
  payments: Array<{
    id: string;
    orderId?: string;
    amount: number;
    gateway: string;
    status: string;
    method?: string;
    transactionId?: string;
    createdAt: string;
  }>;
  walletTransactions: Array<{
    id: string;
    type: "CREDIT" | "DEBIT" | string;
    amount: number;
    balanceAfter: number;
    description: string;
    createdAt: string;
  }>;
  timeline: Array<{
    timestamp: string;
    type: string;
    title: string;
    description: string;
    amount?: number;
    status?: string;
  }>;
}

export async function fetchCustomerFinance360(identifier: string): Promise<CustomerFinance360> {
  return await apiGetJson(`/api/finance-engine/customer-360/${encodeURIComponent(identifier)}`);
}

export interface OrderFinancial360 {
  ok: boolean;
  orderId: string;
  summary: {
    customerPaid: number;
    serviceTotal: number;
    deliveryFee: number;
    gstTotal: number;
    partnerShare: number;
    riderShare: number;
    platformCommission: number;
    gatewayFee: number;
    netMargin: number;
    netMarginPct: number;
    settlementStatus: string;
  };
  details: any;
  timeline: Array<{
    timestamp: string;
    stage: string;
    action: string;
    amount?: number;
    notes?: string;
  }>;
}

export async function fetchOrderFinancial360(orderId: string): Promise<OrderFinancial360> {
  return await apiGetJson(`/api/finance-engine/orders/${encodeURIComponent(orderId)}/financial-360`);
}

// --------------------------------------------------------------------------
// PHASE 2: ADVANCED GAAP ACCOUNTING STATEMENTS & AGING
// --------------------------------------------------------------------------

export interface AccountingStatementsResponse {
  ok: boolean;
  period: string;
  pnl: {
    gmv: number;
    partnerPayouts: number;
    riderPayouts: number;
    grossProfit: number;
    operatingExpenses: number;
    netProfit: number;
    marginPercent: number;
    ebitda: number;
    directExpenses: number;
  };
  balanceSheet: {
    assets: {
      currentAssets: {
        cashAndBank: number;
        customerReceivables: number;
        gatewayInTransit: number;
        totalCurrentAssets: number;
      };
      nonCurrentAssets: {
        securityDeposits: number;
        totalNonCurrentAssets: number;
      };
      totalAssets: number;
    };
    liabilities: {
      currentLiabilities: {
        partnerPayables: number;
        riderPayables: number;
        taxPayables: number;
        totalCurrentLiabilities: number;
      };
      totalLiabilities: number;
    };
    equity: {
      retainedEarnings: number;
      totalEquity: number;
    };
    isBalanced: boolean;
  };
  cashFlow: {
    operatingCashFlow: {
      customerCollections: number;
      partnerDisbursements: number;
      riderDisbursements: number;
      netOperatingCash: number;
    };
    netCashGenerated: number;
  };
  aging: {
    arBuckets: Record<string, number>;
    apBuckets: Record<string, number>;
    totalReceivables: number;
    totalPayables: number;
  };
}

export async function fetchAccountingStatements(period?: string): Promise<AccountingStatementsResponse> {
  return await apiGetJson("/api/finance-engine/accounting/statements", period ? { params: { period } } : undefined);
}

// --------------------------------------------------------------------------
// PHASE 2: PROFITABILITY ANALYTICS (CITY, SERVICE, RIDER)
// --------------------------------------------------------------------------

export interface ProfitabilityAnalyticsResponse {
  ok: boolean;
  cityProfitability: Array<{
    city: string;
    orderCount: number;
    gmv: number;
    netProfit: number;
    marginPct: number;
    status: string;
  }>;
  serviceProfitability: Array<{
    serviceCategory: string;
    orderCount: number;
    gmv: number;
    grossMargin: number;
    netMarginPct: number;
  }>;
  riderCostAnalysis: {
    totalDeliveryFeesCollected: number;
    totalRiderPayouts: number;
    deliverySubsidyBurn: number;
    avgCostPerDelivery: number;
  };
}

export async function fetchProfitabilityAnalytics(period?: string): Promise<ProfitabilityAnalyticsResponse> {
  return await apiGetJson("/api/finance-engine/profitability", period ? { params: { period } } : undefined);
}

// --------------------------------------------------------------------------
// PHASE 2 & 4: TAX COMPLIANCE CENTER
// --------------------------------------------------------------------------

export interface TaxCenterResponse {
  ok: boolean;
  gstin: string;
  pan: string;
  legalEntity: string;
  jurisdiction: string;
  taxSummary: {
    grossTaxableSales: number;
    laundryTaxableSales: number;
    deliveryTaxableSales: number;
    platformTaxableSales: number;
    cgstCollected: number;
    sgstCollected: number;
    igstCollected: number;
    totalGstCollected: number;
    gstSec95Payable: number;
    gstPassedToRegisteredPartners: number;
    tcs194O: number;
    tcsSection52: number;
    tds194C: number;
    netTaxPayable: number;
    registeredPartnersCount: number;
    unregisteredPartnersCount: number;
    // 4 Key KPIs
    todayCollectedTax?: number;
    todayTaxableSales?: number;
    todayOrdersCount?: number;
    todayCgst?: number;
    todaySgst?: number;
    platformTaxCollected?: number;
    platformConvenienceTax?: number;
    deliveryLogisticsTax?: number;
    partnerGstTotal?: number;
    partnerGstRegistered?: number;
    partnerGstSec95?: number;
    totalWithholdings?: number;
    // Challans & ITC Balance Offset
    grossTaxLiability?: number;
    totalEligibleItc?: number;
    liabilityAfterItc?: number;
    totalChallansPaid?: number;
    netBalanceDue?: number;
    excessChallanCredit?: number;
    isPeriodFullyPaid?: boolean;
    totalOpex?: number;
    totalGstPaidOnOpex?: number;
  };
  todayOrdersList?: Array<{
    orderId: string;
    orderCode: string;
    customerName: string;
    partnerName: string;
    date: string;
    taxableValue: number;
    laundryValue: number;
    deliveryFee: number;
    platformFee: number;
    cgst: number;
    sgst: number;
    totalGst: number;
    status: string;
  }>;
  platformTaxOrders?: Array<{
    orderId: string;
    date: string;
    platformFee: number;
    platformGst: number;
    deliveryFee: number;
    deliveryGst: number;
    totalPlatformGst: number;
    sacCodes: string;
    statutoryObligation: string;
  }>;
  partnerGstList?: Array<{
    partnerId: string;
    businessName: string;
    gstin: string;
    isRegistered: boolean;
    city: string;
    orderCount: number;
    laundryTaxable: number;
    laundryGst: number;
    remittedBy: string;
    taxClassification: string;
  }>;
  tdsTcsList?: Array<{
    partnerId: string;
    businessName: string;
    pan: string;
    gstin: string;
    taxableSupplies: number;
    section52Tcs: number;
    section194OTds: number;
    tcsForm: string;
    tdsForm: string;
    complianceStatus: string;
  }>;
  challansList?: Array<{
    id: string;
    cpin: string;
    cin: string;
    taxPeriod: string;
    paymentDate: string;
    cgstPaid: number;
    sgstPaid: number;
    igstPaid: number;
    cessPaid?: number;
    interestFee?: number;
    totalChallanAmount: number;
    bankName: string;
    bankBsrc?: string;
    paymentMode: string;
    status: string;
    notes?: string;
  }>;
  expensesList?: Array<{
    id: string;
    title: string;
    vendorName: string;
    vendorGstin?: string;
    invoiceNumber: string;
    invoiceDate: string;
    category: string;
    baseAmount: number;
    gstRate: number;
    cgst: number;
    sgst: number;
    igst: number;
    taxAmount: number;
    amount: number;
    itcEligible: boolean;
    itcStatus: string;
    paymentMode: string;
    status: string;
    notes?: string;
  }>;
  gstr3bLedger?: Array<{
    sacCode: string;
    natureOfSupply: string;
    taxableValue: number;
    cgst: number;
    sgst: number;
    totalTax: number;
    remittedBy: string;
  }>;
  gstr8TcsLedger?: Array<{
    partnerId: string;
    businessName: string;
    gstin: string;
    city: string;
    taxableSupplies: number;
    cgstTcs: number;
    sgstTcs: number;
    totalTcs: number;
    status: string;
  }>;
  b2bInvoicesLedger?: Array<{
    invoiceNo: string;
    date: string;
    partnerName: string;
    partnerGstin: string;
    baseCommission: number;
    gstAmount: number;
    totalInvoiceValue: number;
    itcEligibility: string;
  }>;
  threeWayInvoicesSample?: Array<{
    orderId: string;
    date: string;
    customerName: string;
    partnerName: string;
    partnerGstin: string | null;
    isPartnerRegistered: boolean;
    partnerInvoiceNo: string;
    laundryAmount: number;
    laundryGst: number;
    riderName: string;
    riderReceiptNo: string;
    deliveryFee: number;
    deliveryGst: number;
    platformInvoiceNo: string;
    platformFee: number;
    platformGst: number;
    grandTotal: number;
  }>;
  complianceCalendar: Array<{
    period: string;
    dueDate: string;
    status: string;
    statutoryForm: string;
    description: string;
    frequency?: string;
  }>;
}

export async function fetchTaxCenter(): Promise<TaxCenterResponse> {
  return await apiGetJson("/api/finance-engine/tax-center");
}

export async function recordTaxChallan(payload: {
  taxPeriod: string;
  cpin: string;
  cin: string;
  paymentDate: string;
  cgstPaid: number;
  sgstPaid: number;
  igstPaid: number;
  cessPaid?: number;
  interestFee?: number;
  totalChallanAmount?: number;
  bankName: string;
  bankBsrc?: string;
  paymentMode?: string;
  notes?: string;
}): Promise<{ ok: boolean; challan: any }> {
  return await apiPostJson("/api/finance-engine/tax-challans", payload);
}

export async function deleteTaxChallan(challanId: string): Promise<{ ok: boolean; deletedId: string }> {
  return await apiPostJson(`/api/finance-engine/tax-challans/${challanId}/delete`, {});
}

export async function generateGstr1Report(period?: string): Promise<{
  ok: boolean;
  reportType: string;
  period: string;
  legalEntity: string;
  gstin: string;
  jsonSchema: any;
  csvData: string;
  generatedAt: string;
}> {
  const url = period ? `/api/finance-engine/reports/gstr1?period=${period}` : "/api/finance-engine/reports/gstr1";
  return await apiGetJson(url);
}

export async function generateGstr3bReport(period?: string): Promise<{
  ok: boolean;
  reportType: string;
  period: string;
  legalEntity: string;
  gstin: string;
  jsonSchema: any;
  csvData: string;
  generatedAt: string;
}> {
  const url = period ? `/api/finance-engine/reports/gstr3b?period=${period}` : "/api/finance-engine/reports/gstr3b";
  return await apiGetJson(url);
}

export async function generateGstr8Report(period?: string): Promise<{
  ok: boolean;
  reportType: string;
  period: string;
  legalEntity: string;
  gstin: string;
  rows: any[];
  totalTaxableSupplies: number;
  totalTcsPayable: number;
  csvData: string;
  generatedAt: string;
}> {
  const url = period ? `/api/finance-engine/reports/gstr8?period=${encodeURIComponent(period)}` : "/api/finance-engine/reports/gstr8";
  return await apiGetJson(url);
}

export async function generateForm26qReport(period?: string): Promise<{
  ok: boolean;
  reportType: string;
  period: string;
  legalEntity: string;
  deductorPan: string;
  rows: any[];
  totalGrossCredited: number;
  totalTdsPayable: number;
  csvData: string;
  generatedAt: string;
}> {
  const url = period ? `/api/finance-engine/reports/form26q?period=${encodeURIComponent(period)}` : "/api/finance-engine/reports/form26q";
  return await apiGetJson(url);
}

export interface BusinessExpense {
  id: string;
  title: string;
  vendorName: string;
  vendorGstin?: string;
  invoiceNumber: string;
  invoiceDate: string;
  category: string;
  baseAmount: number;
  gstRate: number;
  cgst: number;
  sgst: number;
  igst: number;
  taxAmount: number;
  amount: number;
  itcEligible: boolean;
  itcStatus: string;
  paymentMode: string;
  status: string;
  notes?: string;
  addedBy?: string;
  date: string;
  createdAt?: string;
}

export interface ExpensesResponse {
  ok: boolean;
  expenses: BusinessExpense[];
  totalCount: number;
  totalOpex: number;
  totalBaseAmount: number;
  totalGstPaid: number;
  totalEligibleItc: number;
  byCategory: Record<string, number>;
  itcByCategory: Record<string, number>;
}

export async function fetchBusinessExpenses(category?: string, limit: number = 200): Promise<ExpensesResponse> {
  const params = new URLSearchParams();
  if (category && category !== "ALL") params.append("category", category);
  params.append("limit", limit.toString());
  return await apiGetJson(`/api/finance-engine/expenses?${params.toString()}`);
}

export async function addBusinessExpense(payload: {
  title?: string;
  vendorName: string;
  vendorGstin?: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  category: string;
  baseAmount?: number;
  gstRate?: number;
  amount?: number;
  itcEligible?: boolean;
  paymentMode?: string;
  notes?: string;
}): Promise<{ ok: boolean; expense: BusinessExpense }> {
  return await apiPostJson("/api/finance-engine/expenses", payload);
}

export async function deleteBusinessExpense(expenseId: string): Promise<{ ok: boolean; deletedId: string }> {
  return await apiPostJson(`/api/finance-engine/expenses/${expenseId}/delete`, {});
}

export interface CustomerDepositsSummaryResponse {
  ok: boolean;
  summary: {
    totalCustomerDeposits: number;
    totalWalletBalanceOutstanding: number;
    totalWalletConsumedInOrders: number;
    totalPromoCreditsOutstanding: number;
    totalCustomerWalletsCount: number;
    averageWalletBalance: number;
    activeDepositorsRatio: string;
  };
  customerLedger: Array<{
    userId: string;
    customerName: string;
    customerPhone: string;
    customerEmail: string;
    walletBalance: number;
    rewardBalance: number;
    membershipCredits: number;
    totalDeposits: number;
    totalSpent: number;
    txnCount: number;
    status: string;
    lastActive: string;
  }>;
  recentTransactions: Array<{
    id: string;
    userId: string;
    customerName: string;
    customerPhone: string;
    kind: string;
    direction: "credit" | "debit";
    amount: number;
    balanceAfter: number;
    method: string;
    status: string;
    date: string;
    description: string;
  }>;
}

export async function fetchCustomerDepositsSummary(): Promise<CustomerDepositsSummaryResponse> {
  return await apiGetJson("/api/finance-engine/customer-deposits/summary");
}

export async function fetchCustomerWalletHistory(userId: string): Promise<{
  ok: boolean;
  customer?: any;
  transactions: Array<any>;
}> {
  return await apiGetJson(`/api/finance-engine/customer-deposits/history/${userId}`);
}

// --------------------------------------------------------------------------
// PHASE 4: TREASURY CENTER, BANK ACCOUNTS & LIQUIDITY
// --------------------------------------------------------------------------

export interface TreasuryCenterResponse {
  ok: boolean;
  bankAccounts: Array<{
    id: string;
    bankName: string;
    accountNumber: string;
    accountType: string;
    ifsc: string;
    currentBalance: number;
    status: string;
    currency: string;
  }>;
  liquidity: {
    totalBankBalance: number;
    gatewayInTransit: number;
    codFloat: number;
    totalLiquidity: number;
    reserveTarget: number;
    reserveCoveragePct: number;
    status: string;
  };
  forecastTimeline: Array<{
    day: string;
    projectedInflow: number;
    projectedOutflow: number;
    netCash: number;
    projectedBalance: number;
  }>;
}

export async function fetchTreasuryCenter(): Promise<TreasuryCenterResponse> {
  return await apiGetJson("/api/finance-engine/treasury");
}

export async function addBankAccount(payload: {
  bankName: string;
  accountNumber: string;
  accountType: string;
  ifsc: string;
  currentBalance?: number;
}): Promise<any> {
  return await apiPostJson("/api/finance-engine/treasury/bank-accounts", payload);
}

// --------------------------------------------------------------------------
// PHASE 1 & 3: MAKER-CHECKER APPROVALS CENTER & PERIOD CLOSING
// --------------------------------------------------------------------------

export interface ApprovalRequest {
  id: string;
  type: string;
  amount: number;
  requestedBy: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reason: string;
  createdAt: string;
  metadata?: any;
  approvedBy?: string;
  actionReason?: string;
  resolvedAt?: string;
}

export interface ApprovalsCenterResponse {
  ok: boolean;
  approvals: ApprovalRequest[];
  total: number;
}

export async function fetchApprovalsCenter(status?: string): Promise<ApprovalsCenterResponse> {
  return await apiGetJson("/api/finance-engine/approvals", status && status !== "ALL" ? { params: { status } } : undefined);
}

export async function submitApprovalRequest(payload: {
  type: string;
  amount: number;
  reason: string;
  metadata?: any;
}): Promise<any> {
  return await apiPostJson("/api/finance-engine/approvals/request", payload);
}

export async function processApprovalAction(requestId: string, action: "APPROVE" | "REJECT", reason: string): Promise<any> {
  return await apiPostJson(`/api/finance-engine/approvals/${requestId}/action`, { action, reason });
}

export interface FinancialPeriodsResponse {
  ok: boolean;
  periods: Array<{
    periodId: string;
    name: string;
    isLocked: boolean;
    lockedAt?: string;
    lockedBy?: string;
    notes?: string;
  }>;
}

export async function fetchFinancialPeriods(): Promise<FinancialPeriodsResponse> {
  return await apiGetJson("/api/finance-engine/periods");
}

export async function closeFinancialPeriod(periodId: string, notes?: string): Promise<any> {
  return await apiPostJson(`/api/finance-engine/periods/${periodId}/close`, { notes });
}

// --------------------------------------------------------------------------
// PHASE 3: AI FINANCE ASSISTANT & COMMERCIAL SCENARIO SIMULATOR
// --------------------------------------------------------------------------

export interface AiAssistantResponse {
  ok: boolean;
  query: string;
  answer: string;
  metrics: Record<string, any>;
  source: string;
  timestamp: string;
}

export async function queryAiFinanceAssistant(query: string): Promise<AiAssistantResponse> {
  return await apiPostJson("/api/finance-engine/ai-assistant", { query });
}

export interface ScenarioSimulationResponse {
  ok: boolean;
  simulatedParameters: Record<string, any>;
  projectedFinancials: {
    projectedGmv: number;
    projectedNetProfit: number;
    projectedMarginPct: number;
    deltaVsCurrent: number;
    variancePercentage: number;
  };
}

export async function simulateCommercialScenario(params: {
  commissionRate?: number;
  deliveryFeePerKm?: number;
  monthlyOrderGrowthPct?: number;
  platformFee?: number;
}): Promise<ScenarioSimulationResponse> {
  return await apiPostJson("/api/finance-engine/simulate-scenario", params);
}

// --------------------------------------------------------------------------
// PAYOUTS & DISBURSALS COMMAND CENTER
// --------------------------------------------------------------------------

export interface PayoutBankDetails {
  accountHolder: string;
  bankName: string;
  accountNumberMasked: string;
  ifsc: string;
  upiId?: string;
  verified: boolean;
}

export interface PartnerPayoutRecord {
  partnerId: string;
  businessName: string;
  ownerName: string;
  phone: string;
  city: string;
  area: string;
  tier: string;
  partnerType?: "independent" | "regional_chain" | "franchise_collab" | string;
  parentBrandName?: string | null;
  bankDetails: PayoutBankDetails;
  orderCount: number;
  grossRevenue: number;
  commissionDeducted: number;
  commissionRatePct?: number;
  tdsDeducted: number;
  tdsRatePct?: number;
  bonusAmount: number;
  netPayable: number;
  status: "DUE_TODAY" | "CYCLE_ACTIVE" | "SETTLED" | "PENDING";
  utr?: string | null;
  paidAt?: string | null;
  cycleDueToday: boolean;
  gstRegistrationType?: "regular" | "unregistered" | string;
  entityType?: "individual_huf" | "company_llp_firm" | string;
  pan?: string | null;
  panValid?: boolean;
  isGstRegistered?: boolean;
  gstin?: string | null;
  taxStatus?: "REGISTERED_GST" | "UNREGISTERED_EXEMPT";
  laundryGst?: number;
  commissionGst?: number;
  tcsDeducted?: number;
  tcsRatePct?: number;
  itcEligible?: boolean;
  payoutCycle?: string;
  deliveryFleetMode?: string;
  usesOwnRiders?: boolean;
  deliverySubsidyOwner?: "partner" | "platform" | string;
  ownFleetDeliveryPayout?: number;
  codCashOffset?: number;
  fyGmv?: number;
  gstThresholdAlertLevel?: string;
}

export interface RiderPayoutRecord {
  riderId: string;
  riderName: string;
  phone: string;
  city: string;
  vehicle: string;
  bankDetails: PayoutBankDetails;
  tripCount: number;
  baseFare: number;
  distanceSurge: number;
  tips: number;
  bonusAmount: number;
  netPayable: number;
  status: "DUE_TODAY" | "CYCLE_ACTIVE" | "SETTLED" | "PENDING";
  utr?: string | null;
  paidAt?: string | null;
  cycleDueToday: boolean;
}

export interface CustomerCompensationRecord {
  _id?: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  orderId?: string;
  amount: number;
  reason: string;
  mode: string;
  utr?: string;
  issuedBy: string;
  createdAt: string;
}

export interface PayoutsOverviewResponse {
  ok: boolean;
  kpis: {
    totalDisbursedCycle: number;
    pendingPartnerPayables: number;
    pendingRiderPayables: number;
    dueTodayAmount: number;
    dueTodayCount: number;
    totalBonusDisbursed: number;
    totalCompensations: number;
  };
  cycle: {
    cycleId: string;
    startDate: string;
    endDate: string;
    payoutDay: string;
    isPayoutDay: boolean;
    dueTodayPartnersCount: number;
    dueTodayRidersCount: number;
  };
  gstRulesSummary?: {
    registered: Record<string, any>;
    unregistered: Record<string, any>;
    deliveryGstRatePct: number;
  };
  partners: PartnerPayoutRecord[];
  riders: RiderPayoutRecord[];
  batches: SettlementBatch[];
  compensations: CustomerCompensationRecord[];
}

export async function fetchPayoutsOverview(): Promise<PayoutsOverviewResponse> {
  return await apiGetJson<PayoutsOverviewResponse>("/api/finance-engine/payouts/overview");
}

export async function disburseEntityPayout(payload: {
  entityId: string;
  entityType: "partner" | "rider";
  amount: number;
  utr: string;
  mode?: string;
  notes?: string;
}): Promise<{ ok: boolean; utr: string; status: string }> {
  return await apiPostJson("/api/finance-engine/payouts/disburse", payload);
}

export async function bulkDisbursePayouts(payload: {
  items: Array<{ entityId: string; entityType: string; amount: number }>;
  utr: string;
  mode?: string;
}): Promise<{ ok: boolean; disbursedCount: number; totalDisbursed: number; utr: string }> {
  return await apiPostJson("/api/finance-engine/payouts/bulk-disburse", payload);
}

export async function addBonusIncentive(payload: {
  targetType: "partner" | "rider" | "bulk_city";
  targetId?: string;
  city?: string;
  amount: number;
  title: string;
  reason: string;
}): Promise<{ ok: boolean; bonus: any }> {
  return await apiPostJson("/api/finance-engine/payouts/bonus-incentive", payload);
}

export async function issueCustomerCompensation(payload: {
  customerId: string;
  customerName: string;
  customerPhone: string;
  orderId?: string;
  amount: number;
  reason: string;
  mode?: "WALLET_CREDIT" | "BANK_TRANSFER";
  utr?: string;
}): Promise<{ ok: boolean; compensation: any }> {
  return await apiPostJson("/api/finance-engine/payouts/customer-compensation", payload);
}

// --------------------------------------------------------------------------
// MESSAGE QUEUE & DISTRIBUTED TELEMETRY APM
// --------------------------------------------------------------------------

export interface QueueHealthStats {
  is_running?: boolean;
  worker_running?: boolean;
  workers_count?: number;
  queue_depth?: number;
  processed_count?: number;
  failed_count?: number;
  active_tasks_count?: number;
  total_processed?: number;
  total_failed?: number;
  redis_connected?: boolean;
  redis_available?: boolean;
  redis_host?: string;
  redis_telemetry?: Record<string, string | number>;
  last_task?: string | null;
}

export async function fetchQueueHealth(): Promise<{ status: string; queue: QueueHealthStats }> {
  return await apiGetJson<{ status: string; queue: QueueHealthStats }>("/api/health/queue");
}

// --------------------------------------------------------------------------
// ZOMATO-STYLE RATING INCENTIVE & COMMISSION MODIFIER RULES
// --------------------------------------------------------------------------

export interface RatingIncentiveConfig {
  enabled: boolean;
  minReviewsForEstablished: number;
  bayesianPriorRating: number;
  bayesianPriorWeight: number;
  platinumMinRating: number;
  platinumMinTrips: number;
  platinumPerTripBonus: number;
  goldMinRating: number;
  goldMinTrips: number;
  goldPerTripBonus: number;
  silverMinRating: number;
  criticalMaxRating: number;
  lowRatingMinTrips: number;
  lowRatingCommissionRate: number;
  lowRatingHoldWave0: boolean;
  fiveStarInstantBonus: number;
  partnerSuperMinRating: number;
  partnerSuperMinReviews: number;
  partnerSuperCommissionDiscountPct: number;
  partnerSuperQualityBonusPerOrder: number;
  partnerLowMaxRating: number;
  partnerLowCommissionSurchargePct: number;
  updatedAt?: string;
}

export async function fetchRatingIncentiveConfig(): Promise<{
  ok: boolean;
  config: RatingIncentiveConfig;
}> {
  return await apiGetJson<{ ok: boolean; config: RatingIncentiveConfig }>(
    "/api/admin/rating-incentives/config"
  );
}

export async function updateRatingIncentiveConfig(
  patch: Partial<RatingIncentiveConfig>
): Promise<{ ok: boolean; config: RatingIncentiveConfig }> {
  return await apiPatchJson<{ ok: boolean; config: RatingIncentiveConfig }>(
    "/api/admin/rating-incentives/config",
    patch
  );
}



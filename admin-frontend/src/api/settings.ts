/**
 * Master Platform & Business Settings API Client
 *
 * GET/PUT /api/admin/settings — Centralized platform configuration engine
 */
import { apiGetJson, apiPutJson, apiPostJson } from "@/api/core/transport";

export type PlatformSettings = {
  platformName: string;
  tagline?: string;
  supportEmail: string;
  supportPhone: string;
  defaultCity: string;
  currency: string;
  operatingHours?: string;
};

export type BusinessSettings = {
  legalName: string;
  gstin: string;
  address: string;
  payoutCycle: string;
  minimumOrderValue: string | number;
  deliveryFee: string | number;
  freeDeliveryAbove?: string | number;
  handlingFee: string | number;
  partnerRegistrationEnabled?: boolean;
  maintenanceMode?: boolean;
  maintenanceMessage?: string;
};

export type IntegrationSettings = {
  paymentGateway: string;
  paymentKeyId: string;
  paymentSecret?: string;
  firebaseProject: string;
  googleMapsKey: string;
  smsProvider: string;
  smsSenderId: string;
};

export type FinanceSettings = {
  gstPercent: string;
  serviceTax: string;
  defaultCommission: string;
  riderCommission: string;
};

export type SurgeSettings = {
  enabled: boolean;
  rainSurgeFee: number | string;
  peakSurgeFee: number | string;
  etaDelayMinutes: number | string;
  surgeReason?: string;
};

export type SlotSettings = {
  slotDurationHours: number | string;
  maxOrdersPerSlot: number | string;
  express24hMultiplier: number | string;
  standard48hMultiplier: number | string;
  economy72hMultiplier: number | string;
  leadTimeHours: number | string;
};

export type ReferralSettings = {
  enabled: boolean;
  refereeReward: number | string;
  referrerReward: number | string;
  maxWalletUsagePercent: number | string;
  minOrderValueForReferral?: number | string;
};

export type ComplianceSettings = {
  sacCode: string;
  invoicePrefix: string;
  tdsRate: string;
  cgstPercent: string;
  sgstPercent: string;
  igstPercent: string;
};

export type SafetySettings = {
  highValueThreshold: number | string;
  maxCancellationStrikes: number | string;
  mockGpsGuard: boolean;
  autoLockoutHours: number | string;
};

export type ScopeOption = {
  id: string;
  cityId?: string;
  name: string;
  state?: string;
  type: "global" | "city" | "area";
  tier?: string;
  status?: string;
  hasOverride?: boolean;
  deliveryFee?: number;
  minOrderValue?: number;
  zones?: string[];
};

export type DispatchSettings = {
  autoDispatchEnabled: boolean;
  geofenceRadiusMeters: number;
  geofenceStrictEnforcement: boolean;
  searchRadiusKm: number;
  captainTimeoutSeconds: number;
  maxActiveRidesPerCaptain?: number;
};

export type OmniChannelSettings = {
  whatsappEnabled: boolean;
  smsEnabled: boolean;
  orderConfirmedWhatsapp?: boolean;
  captainAssignedWhatsapp?: boolean;
  clothesInspectedWhatsapp?: boolean;
  outForDeliveryWhatsapp?: boolean;
  orderDeliveredWhatsapp?: boolean;
  deliveryOtpSms?: boolean;
};

export type DirectorEntry = {
  name: string;
  din: string;
};

export type CompanyLegalSettings = {
  brandName: string;
  tagline: string;
  legalName: string;
  entityType?: string;
  incorporationDate?: string;
  cin: string;
  pan: string;
  gstin: string;
  gstRegistrationType?: string;
  tan?: string;
  sacCode?: string;
  udyamNumber?: string;
  dpiitNumber?: string;
  shopEstNumber?: string;
  trademarkNumber?: string;
  jurisdictionCity?: string;
  registeredAddress: string;
  operatingAddress: string;
  officePincode?: string;
  supportEmail: string;
  corporateEmail: string;
  legalEmail: string;
  billingEmail?: string;
  supportPhone: string;
  tollFreePhone: string;
  whatsappNumber?: string;
  supportHours?: string;
  grievanceOfficerName: string;
  grievanceOfficerEmail?: string;
  grievanceOfficerPhone: string;
  grievanceOfficerDesignation?: string;
  grievanceSlaText?: string;
  nodalOfficerName?: string;
  nodalOfficerEmail?: string;
  nodalOfficerPhone?: string;
  dpoEmail?: string;
  directors?: DirectorEntry[];
  authorizedSignatoryName: string;
  authorizedSignatoryDesignation: string;
  digitalSignatureUrl?: string;
  companySealUrl?: string;
  bankAccountName?: string;
  bankName?: string;
  bankAccountNumber?: string;
  bankIfsc?: string;
  bankBranch?: string;
  corporateUpiId?: string;
  invoicePrefix?: string;
  invoiceTerms?: string;
  invoiceFooterNote?: string;
  state: string;
  stateCode: string;
  websiteUrl: string;
  privacyPolicyUrl: string;
  termsUrl: string;
  grievanceUrl: string;
  refundPolicyUrl: string;
  coiDocUrl?: string;
  gstCertDocUrl?: string;
  panCardDocUrl?: string;
  tanDocUrl?: string;
  msmeDocUrl?: string;
  dpiitDocUrl?: string;
  shopEstDocUrl?: string;
  cancelledChequeDocUrl?: string;
  documentExpiries?: Record<string, string>;
  riderAgreement?: string;
  partnerAgreement?: string;
  termsAndConditions?: string;
  privacyPolicy?: string;
  refundPolicy?: string;
  garmentCarePolicy?: string;
  cookiePolicy?: string;
  legalUpdatedAt?: string;
};

export type AdminSettings = {
  _scope?: "global" | "city" | "area";
  _cityId?: string | null;
  _cityName?: string | null;
  _isOverridden?: boolean;
  company: CompanyLegalSettings;
  platform: PlatformSettings;
  business: BusinessSettings;
  integrations: IntegrationSettings;
  finance: FinanceSettings;
  surge: SurgeSettings;
  slots: SlotSettings;
  referral: ReferralSettings;
  compliance: ComplianceSettings;
  safety: SafetySettings;
  dispatch?: DispatchSettings;
  omniChannel?: OmniChannelSettings;
};

export type SecurityEvent = {
  _id?: string;
  eventType: string;
  clientIp: string;
  userAgent?: string;
  failedCount?: number;
  lockedUntil?: number | null;
  adminId?: string;
  timestamp: string;
};

export type ActiveLockout = {
  _id: string;
  ip: string;
  failedCount: number;
  lockedUntil: number;
  lastAttemptAt: string;
};

export type SecurityEventsResponse = {
  ok: boolean;
  events: SecurityEvent[];
  activeLockouts: ActiveLockout[];
};

const DEFAULTS: AdminSettings = {
  _scope: "global",
  _cityId: null,
  _isOverridden: false,
  company: {
    brandName: "QuickPress",
    tagline: "Hyperlocal On-Demand Laundry & Garment Care Platform",
    legalName: "QUICKPRESS TECHNOLOGIES PRIVATE LIMITED",
    entityType: "Private Limited Company",
    incorporationDate: "2026-01-15",
    cin: "U96010UW2026PTC259787",
    pan: "AABCQ3390H",
    gstin: "09AABCQ3390H1ZA",
    gstRegistrationType: "Regular",
    tan: "AGRQ10114G",
    sacCode: "9997",
    udyamNumber: "",
    dpiitNumber: "",
    shopEstNumber: "",
    trademarkNumber: "",
    jurisdictionCity: "Kasganj, Uttar Pradesh",
    registeredAddress: "",
    operatingAddress: "",
    officePincode: "207123",
    supportEmail: "official.quickpress@gmail.com",
    corporateEmail: "info@withquickpress.com",
    legalEmail: "official.quickpress@gmail.com",
    billingEmail: "info@withquickpress.com",
    supportPhone: "+91 9258730561",
    tollFreePhone: "+91 9258730561",
    whatsappNumber: "+91 9258730561",
    supportHours: "Mon–Sun · 08:00 AM – 10:00 PM IST",
    grievanceOfficerName: "Himanshu Pal",
    grievanceOfficerEmail: "official.quickpress@gmail.com",
    grievanceOfficerPhone: "+91 9258730561",
    grievanceOfficerDesignation: "Grievance Redressal Officer",
    grievanceSlaText: "Acknowledge within 48 hours · Resolve within 30 days",
    nodalOfficerName: "Himanshu Pal",
    nodalOfficerEmail: "info@withquickpress.com",
    nodalOfficerPhone: "+91 9258730561",
    dpoEmail: "official.quickpress@gmail.com",
    directors: [
      { name: "Dhani Ram", din: "" },
      { name: "Saroj Kumari", din: "" },
    ],
    authorizedSignatoryName: "Himanshu Pal",
    authorizedSignatoryDesignation: "Founder & Director",
    digitalSignatureUrl: "/images/authorized_signature.png",
    companySealUrl: "",
    bankAccountName: "QUICKPRESS TECHNOLOGIES PRIVATE LIMITED",
    bankName: "",
    bankAccountNumber: "",
    bankIfsc: "",
    bankBranch: "",
    corporateUpiId: "",
    invoicePrefix: "QP/26-27/",
    invoiceTerms: "Net 7 Days",
    invoiceFooterNote: "This is a computer-generated GST tax invoice issued under Section 31 of CGST Act, 2017.",
    state: "Uttar Pradesh",
    stateCode: "09",
    websiteUrl: "https://withquickpress.com",
    privacyPolicyUrl: "https://withquickpress.com/legal/privacy-policy",
    termsUrl: "https://withquickpress.com/legal/terms-of-service",
    grievanceUrl: "https://withquickpress.com/legal/grievance-redressal",
    refundPolicyUrl: "https://withquickpress.com/legal/cancellation-refund-policy",
    coiDocUrl: "",
    gstCertDocUrl: "",
    panCardDocUrl: "",
    tanDocUrl: "",
    msmeDocUrl: "",
    dpiitDocUrl: "",
    shopEstDocUrl: "",
    cancelledChequeDocUrl: "",
    documentExpiries: {},
    riderAgreement: "",
    partnerAgreement: "",
    termsAndConditions: "",
    privacyPolicy: "",
    refundPolicy: "",
    garmentCarePolicy: "",
    cookiePolicy: "",
    legalUpdatedAt: "",
  },
  platform: {
    platformName: "QuickPress",
    tagline: "Hyperlocal On-Demand Laundry & Garment Care Platform",
    supportEmail: "official.quickpress@gmail.com",
    supportPhone: "+91 90000 00000",
    defaultCity: "",
    currency: "INR (₹)",
    operatingHours: "08:00 AM - 09:00 PM (Mon-Sun)",
  },
  business: {
    legalName: "QuickPress Logistics & Laundry Private Limited",
    gstin: "09AAAAA0000A1Z5",
    address: "QuickPress Central Operations Hub",
    payoutCycle: "Weekly on Monday",
    minimumOrderValue: "99",
    deliveryFee: "29",
    freeDeliveryAbove: "499",
    handlingFee: "15",
    partnerRegistrationEnabled: true,
    maintenanceMode: false,
    maintenanceMessage: "QuickPress is undergoing routine cloud maintenance. We will be back online shortly!",
  },
  integrations: {
    paymentGateway: "Razorpay Live / UPI Instant",
    paymentKeyId: (import.meta.env["VITE_RAZORPAY_KEY_ID"] as string | undefined) || "",
    paymentSecret: "",
    firebaseProject: (import.meta.env["VITE_FIREBASE_PROJECT_ID"] as string | undefined) || "",
    googleMapsKey: (import.meta.env["VITE_GOOGLE_MAPS_API_KEY"] as string | undefined) ? "Configured via env" : "",
    smsProvider: "Fast2SMS / MSG91",
    smsSenderId: "QKPRES",
  },
  finance: {
    gstPercent: "5%",
    serviceTax: "0%",
    defaultCommission: "18%",
    riderCommission: "100% of Delivery Fee + ₹25 Peak Bonus",
  },
  surge: {
    enabled: false,
    rainSurgeFee: "25",
    peakSurgeFee: "15",
    etaDelayMinutes: "20",
    surgeReason: "Monsoon Rain & High Rush Surge",
  },
  slots: {
    slotDurationHours: "2",
    maxOrdersPerSlot: "15",
    express24hMultiplier: "1.5",
    standard48hMultiplier: "1.0",
    economy72hMultiplier: "0.9",
    leadTimeHours: "2",
  },
  referral: {
    enabled: true,
    refereeReward: "100",
    referrerReward: "150",
    maxWalletUsagePercent: "35",
    minOrderValueForReferral: "199",
  },
  compliance: {
    sacCode: "9997",
    invoicePrefix: "QP/2026-27/",
    tdsRate: "0.1% (PAN) / 5% (No PAN)",
    cgstPercent: "9%",
    sgstPercent: "9%",
    igstPercent: "18%",
  },
  safety: {
    highValueThreshold: "2000",
    maxCancellationStrikes: "3",
    mockGpsGuard: true,
    autoLockoutHours: "24",
  },
};

export async function fetchSettingsScopes(): Promise<ScopeOption[]> {
  try {
    const scopes = await apiGetJson<ScopeOption[]>("/api/admin/settings/scopes");
    if (Array.isArray(scopes) && scopes.length > 0) return scopes;
  } catch {
    // fallback defaults
  }
  return [
    { id: "global", cityId: "global", name: "Global Platform Defaults (Nationwide)", type: "global", state: "All India", status: "Active" },
    { id: "city-default", cityId: "city-default", name: "Operating City Hub", type: "city", state: "Uttar Pradesh", tier: "Tier-2", status: "Live" },
    { id: "city-delhi", cityId: "city-delhi", name: "Delhi NCR", type: "city", state: "Delhi", tier: "Tier-1", status: "Live" },
    { id: "city-mumbai", cityId: "city-mumbai", name: "Mumbai", type: "city", state: "Maharashtra", tier: "Tier-1", status: "Live" },
  ];
}

export async function fetchSettings(scope: string = "global", cityId?: string): Promise<AdminSettings> {
  try {
    const query = new URLSearchParams();
    if (scope && scope !== "global") query.set("scope", scope);
    if (cityId && cityId !== "global") query.set("cityId", cityId);

    const url = query.toString() ? `/api/admin/settings?${query.toString()}` : "/api/admin/settings";
    const doc = await apiGetJson<Record<string, any>>(url);
    const merged = structuredClone(DEFAULTS);

    merged._scope = (doc["_scope"] as AdminSettings["_scope"]) || (scope === "city" ? "city" : "global");
    merged._cityId = doc["_cityId"] || cityId || null;
    merged._cityName = doc["_cityName"] || null;
    merged._isOverridden = Boolean(doc["_isOverridden"]);

    if (doc["company"]) Object.assign(merged.company, doc["company"]);
    if (doc["platform"]) Object.assign(merged.platform, doc["platform"]);
    if (doc["business"]) Object.assign(merged.business, doc["business"]);
    if (doc["integrations"]) Object.assign(merged.integrations, doc["integrations"]);
    if (doc["finance"]) Object.assign(merged.finance, doc["finance"]);
    if (doc["surge"]) Object.assign(merged.surge, doc["surge"]);
    if (doc["slots"]) Object.assign(merged.slots, doc["slots"]);
    if (doc["referral"]) Object.assign(merged.referral, doc["referral"]);
    if (doc["compliance"]) Object.assign(merged.compliance, doc["compliance"]);
    if (doc["safety"]) Object.assign(merged.safety, doc["safety"]);

    if (doc["minimumOrderValue"] !== undefined) merged.business.minimumOrderValue = String(doc["minimumOrderValue"]);
    if (doc["deliveryFee"] !== undefined) merged.business.deliveryFee = String(doc["deliveryFee"]);
    if (doc["handlingFee"] !== undefined) merged.business.handlingFee = String(doc["handlingFee"]);
    if (doc["gstPercent"] !== undefined) merged.finance.gstPercent = `${doc["gstPercent"]}%`;
    if (doc["platformCommissionRate"] !== undefined) merged.finance.defaultCommission = `${doc["platformCommissionRate"]}%`;

    return merged;
  } catch {
    return DEFAULTS;
  }
}

export async function saveSettings(payload: { settings: AdminSettings; scope?: string; cityId?: string }): Promise<AdminSettings> {
  const scope = payload.scope || (payload.cityId && payload.cityId !== "global" ? "city" : "global");
  const cityId = payload.cityId;

  const query = new URLSearchParams();
  if (scope && scope !== "global") query.set("scope", scope);
  if (cityId && cityId !== "global") query.set("cityId", cityId);

  const url = query.toString() ? `/api/admin/settings?${query.toString()}` : "/api/admin/settings";
  return await apiPutJson<AdminSettings>(url, payload.settings);
}

export async function fetchCompanyProfile(): Promise<CompanyLegalSettings> {
  try {
    const res = await apiGetJson<CompanyLegalSettings>("/api/admin/settings/company-profile");
    return { ...DEFAULTS.company, ...res };
  } catch {
    const full = await fetchSettings("global");
    return full.company;
  }
}

export async function saveCompanyProfile(profile: CompanyLegalSettings): Promise<CompanyLegalSettings> {
  try {
    return await apiPutJson<CompanyLegalSettings>("/api/admin/settings/company-profile", profile);
  } catch {
    const full = await fetchSettings("global");
    full.company = profile;
    await saveSettings({ settings: full, scope: "global" });
    return profile;
  }
}

export async function uploadCompanyLegalAsset(input: {
  fileData: string;
  kind: string;
}): Promise<{ ok: boolean; url: string; kind: string }> {
  return await apiPostJson<{ ok: boolean; url: string; kind: string }>(
    "/api/admin/settings/upload-asset",
    input
  );
}

export async function fetchSecurityEvents(): Promise<SecurityEventsResponse> {
  return await apiGetJson<SecurityEventsResponse>("/api/admin/security/events");
}

export async function changeAdminPin(currentPin: string, newPin: string) {
  return await apiPostJson<{ ok: boolean; message: string }>("/api/admin/security/change-pin", {
    currentPin,
    newPin,
  });
}

export async function unlockClientIp(ip: string) {
  return await apiPostJson<{ ok: boolean; message: string }>("/api/admin/security/unlock-ip", { ip });
}

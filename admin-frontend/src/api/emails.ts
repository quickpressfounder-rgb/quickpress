/**
 * QuickPress Email Hub & Surveillance Console API Client
 */

import { apiGetJson, apiPostJson, apiPutJson, apiDeleteJson } from "./core/transport";
import type { AreaNotificationStat, MessagingActivityLog, MessagingRecipient } from "./notifications";

export type EmailLog = {
  id: string;
  _id?: string;
  recipient: string;
  recipientName: string;
  cc?: string[] | string;
  audience: "customer" | "partner" | "rider" | "admin" | string;
  category: "order" | "finance" | "onboarding" | "security" | "alert" | "manual" | string;
  emailType?: string;
  city?: string;
  pincode?: string;
  segment?: string;
  subject: string;
  htmlBody: string;
  plainText?: string;
  status: "sent" | "failed" | string;
  method: "smtp" | "resend" | string;
  sender: string;
  sentByName?: string;
  sentByEmail?: string;
  sentByRole?: string;
  errorMessage?: string;
  metadata?: Record<string, any>;
  isReply?: boolean;
  replyToId?: string;
  hasAttachment?: boolean;
  attachmentName?: string;
  opened?: boolean;
  openCount?: number;
  firstOpenedAt?: string;
  lastOpenedAt?: string;
  clicked?: boolean;
  clickCount?: number;
  lastClickedAt?: string;
  clicks?: Array<{ url: string; timestamp?: string; clickedAt?: string; ip?: string; userAgent?: string }>;
  createdAt: string;
};

export type EmailStats = {
  total: number;
  sent: number;
  failed: number;
  todaySent: number;
  successRate: number;
  totalOpens: number;
  openRate: number;
  totalClicks: number;
  clickRate: number;
  byAudience: {
    customer: number;
    partner: number;
    rider: number;
    admin: number;
  };
  byCategory: {
    order: number;
    finance: number;
    onboarding: number;
    security: number;
    alert: number;
    manual: number;
  };
  gateway?: string;
  senderEmail?: string;
  rateLimits?: {
    activeBuckets: Array<{
      key: string;
      action: string;
      count: number;
      maxAllowed: number;
      remainingSec: number;
    }>;
    totalTracked: number;
    storage: string;
    enforced: boolean;
  };
};

export type EmailTemplate = {
  id: string;
  name: string;
  audience: string;
  category: string;
  badgeLabel: string;
  headline: string;
  subheadline: string;
  subject: string;
  couponCode?: string;
  primaryColor?: string;
  accentColor?: string;
  footerNote?: string;
  bodyContent?: string;
  isCustomized?: boolean;
  updatedAt?: string;
};

export type EmailCampaign = {
  id: string;
  title: string;
  audience: string;
  audiences?: string[];
  emailType?: string;
  city?: string;
  pincode?: string;
  customerType?: string;
  subject: string;
  message: string;
  couponCode?: string;
  sentByName?: string;
  sentByEmail?: string;
  status: "queued" | "sending" | "completed" | "failed" | string;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  openCount: number;
  clickCount: number;
  createdAt: string;
  completedAt?: string;
};

export type EmailsCommandDataset = {
  ok: boolean;
  todayIst: string;
  summary: {
    todaySent: number;
    customerEmails: number;
    partnerEmails: number;
    riderEmails: number;
    noticesAndAgreements: number;
    totalLogs: number;
    sentCount: number;
    failedCount: number;
    openRate: number;
    clickRate: number;
    directoryCounts: { customers: number; partners: number; riders: number };
  };
  items: EmailLog[];
  campaigns: EmailCampaign[];
  activityLogs: MessagingActivityLog[];
  areaStats: AreaNotificationStat[];
  facets: { cities: string[]; pincodes: string[] };
};

export async function fetchEmailsCommand(params?: {
  timeframe?: string;
  dateFrom?: string;
  dateTo?: string;
  audience?: string;
  category?: string;
  status?: string;
  q?: string;
}): Promise<EmailsCommandDataset> {
  const sp = new URLSearchParams();
  if (params?.timeframe) sp.set("timeframe", params.timeframe);
  if (params?.dateFrom) sp.set("date_from", params.dateFrom);
  if (params?.dateTo) sp.set("date_to", params.dateTo);
  if (params?.audience && params.audience !== "all") sp.set("audience", params.audience);
  if (params?.category && params.category !== "all") sp.set("category", params.category);
  if (params?.status && params.status !== "all") sp.set("status", params.status);
  if (params?.q?.trim()) sp.set("q", params.q.trim());
  const qs = sp.toString();
  return await apiGetJson<EmailsCommandDataset>(`/api/admin/emails/command${qs ? `?${qs}` : ""}`);
}

export async function searchEmailRecipients(params?: {
  audience?: string;
  city?: string;
  pincode?: string;
  area?: string;
  customerType?: string;
  partnerType?: string;
  riderType?: string;
  q?: string;
  limit?: number;
}): Promise<{
  items: MessagingRecipient[];
  totalMatched: number;
  roleCounts: Record<string, number>;
  facets: { cities: string[]; pincodes: string[] };
}> {
  const sp = new URLSearchParams();
  if (params?.audience) sp.set("audience", params.audience);
  if (params?.city) sp.set("city", params.city);
  if (params?.pincode) sp.set("pincode", params.pincode);
  if (params?.area) sp.set("area", params.area);
  if (params?.customerType) sp.set("customer_type", params.customerType);
  if (params?.partnerType) sp.set("partner_type", params.partnerType);
  if (params?.riderType) sp.set("rider_type", params.riderType);
  if (params?.q?.trim()) sp.set("q", params.q.trim());
  if (params?.limit) sp.set("limit", String(params.limit));
  const qs = sp.toString();
  return await apiGetJson(`/api/admin/emails/recipients/search${qs ? `?${qs}` : ""}`);
}

export async function bulkSendEmails(payload: {
  audience: string;
  audiences?: string[];
  recipientIds?: string[];
  explicitEmails?: string[];
  city?: string;
  pincode?: string;
  area?: string;
  customerType?: string;
  partnerType?: string;
  riderType?: string;
  emailType: string;
  category?: string;
  subject: string;
  message: string;
  couponCode?: string;
  ctaText?: string;
  ctaUrl?: string;
  cc?: string;
}): Promise<{ ok: boolean; total: number; matchedTotal: number; sent: number; failed: number; sentByName?: string }> {
  return await apiPostJson("/api/admin/emails/bulk-send", payload);
}

export type EmailFilters = {
  audience?: string;
  category?: string;
  status?: string;
  search?: string;
};

export async function fetchEmails(filters?: EmailFilters): Promise<EmailLog[]> {
  try {
    const params: Record<string, string> = {};
    const aud = filters ? filters["audience"] : undefined;
    const cat = filters ? filters["category"] : undefined;
    const st = filters ? filters["status"] : undefined;
    const search = filters ? filters["search"] : undefined;

    if (aud && aud !== "all") params["audience"] = aud;
    if (cat && cat !== "all") params["category"] = cat;
    if (st && st !== "all") params["status"] = st;
    if (search?.trim()) params["search"] = search.trim();

    const data = await apiGetJson<{ items: EmailLog[]; count: number }>("/api/admin/emails", {
      params,
    });
    return data?.items || [];
  } catch (error) {
    console.error("fetchEmails error:", error);
    return [];
  }
}

export async function fetchEmailStats(): Promise<EmailStats> {
  try {
    return await apiGetJson<EmailStats>("/api/admin/emails/stats");
  } catch (error) {
    console.error("fetchEmailStats error:", error);
    return {
      total: 0,
      sent: 0,
      failed: 0,
      todaySent: 0,
      successRate: 100,
      totalOpens: 0,
      openRate: 0,
      totalClicks: 0,
      clickRate: 0,
      byAudience: { customer: 0, partner: 0, rider: 0, admin: 0 },
      byCategory: { order: 0, finance: 0, onboarding: 0, security: 0, alert: 0, manual: 0 },
    };
  }
}

export async function fetchEmailDetail(emailId: string): Promise<EmailLog | null> {
  try {
    return await apiGetJson<EmailLog>(`/api/admin/emails/${emailId}`);
  } catch (error) {
    console.error(`fetchEmailDetail error for ${emailId}:`, error);
    return null;
  }
}

export async function fetchEmailThread(emailId: string): Promise<EmailLog[]> {
  try {
    const res = await apiGetJson<{ items: EmailLog[]; count: number }>(`/api/admin/emails/${emailId}/thread`);
    return res?.items || [];
  } catch (error) {
    console.error(`fetchEmailThread error for ${emailId}:`, error);
    return [];
  }
}

export async function sendCustomEmail(payload: {
  to: string;
  recipient_name?: string | undefined;
  cc?: string | undefined;
  subject: string;
  message: string;
  audience: string;
  category: string;
  emailType?: string | undefined;
  couponCode?: string | undefined;
  ctaText?: string | undefined;
  ctaUrl?: string | undefined;
  city?: string | undefined;
  pincode?: string | undefined;
}): Promise<{ ok: boolean; emailId?: string; error?: string }> {
  return await apiPostJson<{ ok: boolean; emailId?: string; error?: string }>(
    "/api/admin/emails/send",
    payload
  );
}

export async function replyToEmail(
  emailId: string,
  payload: { message: string; subject?: string | undefined; cc?: string | undefined }
): Promise<{ ok: boolean; emailId?: string; error?: string }> {
  return await apiPostJson<{ ok: boolean; emailId?: string; error?: string }>(
    `/api/admin/emails/${emailId}/reply`,
    payload
  );
}

export async function resendEmail(emailId: string): Promise<{ ok: boolean; error?: string }> {
  return await apiPostJson<{ ok: boolean; error?: string }>(
    `/api/admin/emails/${emailId}/resend`,
    {}
  );
}

export async function deleteEmail(emailId: string): Promise<{ ok: boolean; emailId?: string; error?: string }> {
  return await apiDeleteJson<{ ok: boolean; emailId?: string; error?: string }>(`/api/admin/emails/${emailId}`);
}

// ============================================================================
// TEMPLATE STUDIO API
// ============================================================================
export async function fetchTemplates(): Promise<EmailTemplate[]> {
  try {
    const res = await apiGetJson<{ items: EmailTemplate[]; count: number }>("/api/admin/emails/templates");
    return res?.items || [];
  } catch (error) {
    console.error("fetchTemplates error:", error);
    return [];
  }
}

export async function updateTemplate(
  templateId: string,
  payload: Partial<EmailTemplate>
): Promise<{ ok: boolean; template?: EmailTemplate; error?: string }> {
  return await apiPutJson<{ ok: boolean; template?: EmailTemplate; error?: string }>(
    `/api/admin/emails/templates/${templateId}`,
    payload
  );
}

export async function previewTemplate(
  templateId: string,
  payload?: Partial<EmailTemplate>
): Promise<{ ok: boolean; html: string; subject: string }> {
  return await apiPostJson<{ ok: boolean; html: string; subject: string }>(
    `/api/admin/emails/templates/${templateId}/preview`,
    payload || {}
  );
}

export async function resetTemplate(
  templateId: string
): Promise<{ ok: boolean; template?: EmailTemplate }> {
  return await apiPostJson<{ ok: boolean; template?: EmailTemplate }>(
    `/api/admin/emails/templates/${templateId}/reset`,
    {}
  );
}

// ============================================================================
// BULK MARKETING CAMPAIGNS API
// ============================================================================
export async function fetchCampaigns(): Promise<EmailCampaign[]> {
  try {
    const res = await apiGetJson<{ items: EmailCampaign[]; count: number }>("/api/admin/emails/campaigns");
    return res?.items || [];
  } catch (error) {
    console.error("fetchCampaigns error:", error);
    return [];
  }
}

export async function createCampaign(payload: {
  title: string;
  audience: string;
  audiences?: string[];
  recipientIds?: string[];
  emailType?: string;
  customerType?: string;
  partnerType?: string;
  riderType?: string;
  subject: string;
  message: string;
  couponCode?: string | undefined;
  ctaText?: string | undefined;
  ctaUrl?: string | undefined;
  city?: string | undefined;
  pincode?: string | undefined;
  area?: string | undefined;
}): Promise<{ ok: boolean; campaignId: string; totalRecipients: number; sentByName?: string; message: string }> {
  return await apiPostJson<{ ok: boolean; campaignId: string; totalRecipients: number; sentByName?: string; message: string }>(
    "/api/admin/emails/campaigns",
    payload
  );
}

// ============================================================================
// MERCHANT SLA FRANCHISE AGREEMENTS API
// ============================================================================

export type MerchantAgreementRecord = {
  id: string;
  agreementId: string;
  role?: "partner" | "rider" | string;
  partnerId: string;
  businessName: string;
  ownerName: string;
  email: string;
  phone?: string;
  city?: string;
  state?: string;
  status: "digitally_executed" | "dispatched_pending" | "not_dispatched";
  isAccepted: boolean;
  signedAt?: string;
  hasSignature: boolean;
  signatureUrl?: string | null;
  signatoryName: string;
  companyLegalName: string;
  lastDispatchedAt?: string;
  dispatchStatus: string;
  dispatchMethod: string;
  ccEmail: string;
  version: string;
  pdfAvailable: boolean;
};

export type MerchantAgreementsResponse = {
  items: MerchantAgreementRecord[];
  count: number;
  stats: {
    totalAgreements: number;
    acceptedCount: number;
    pendingCount: number;
    acceptanceRate: number;
    gateway: string;
    cc: string;
    signatory: string;
    legalName?: string;
  };
};

export type DispatchAgreementPayload = {
  partnerId?: string;
  email: string;
  businessName: string;
  ownerName: string;
  phone?: string;
  city?: string;
  state?: string;
  address?: string;
  pan?: string;
  aadhaar?: string;
  gstin?: string;
  accountNumber?: string;
  ifsc?: string;
  bankName?: string;
  customMessage?: string;
};

export async function fetchMerchantAgreements(params?: {
  search?: string;
  status?: string;
  role?: string;
}): Promise<MerchantAgreementsResponse> {
  try {
    const query = new URLSearchParams();
    if (params?.search) query.set("search", params.search);
    if (params?.status) query.set("status", params.status);
    if (params?.role && params.role !== "all") query.set("role", params.role);
    const qStr = query.toString();
    const res = await apiGetJson<MerchantAgreementsResponse>(
      `/api/admin/emails/agreements${qStr ? `?${qStr}` : ""}`
    );
    return res || {
      items: [],
      count: 0,
      stats: {
        totalAgreements: 0,
        acceptedCount: 0,
        pendingCount: 0,
        acceptanceRate: 0,
        gateway: "Hostinger Business API",
        cc: "official.quickpress@gmail.com",
        signatory: "Himanshu Pal",
      },
    };
  } catch (err) {
    console.error("fetchMerchantAgreements error:", err);
    return {
      items: [],
      count: 0,
      stats: {
        totalAgreements: 0,
        acceptedCount: 0,
        pendingCount: 0,
        acceptanceRate: 0,
        gateway: "Hostinger Business API",
        cc: "official.quickpress@gmail.com",
        signatory: "Himanshu Pal",
      },
    };
  }
}

export async function dispatchMerchantAgreement(payload: DispatchAgreementPayload): Promise<{
  ok: boolean;
  agreementId: string;
  email: string;
  message: string;
  method?: string;
  cc?: string;
}> {
  return await apiPostJson<{
    ok: boolean;
    agreementId: string;
    email: string;
    message: string;
    method?: string;
    cc?: string;
  }>("/api/admin/emails/agreements/send", payload);
}

export async function resendMerchantAgreement(agreementId: string): Promise<{
  ok: boolean;
  agreementId: string;
  email: string;
  message: string;
}> {
  return await apiPostJson<{
    ok: boolean;
    agreementId: string;
    email: string;
    message: string;
  }>(`/api/admin/emails/agreements/${agreementId}/resend`, {});
}

export function getAgreementPdfUrl(agreementId: string): string {
  return `/api/admin/emails/agreements/${agreementId}/pdf`;
}



import { apiGetJson, apiPatchJson, apiDeleteJson } from "@/api/core/transport";

export type LeadCategoryId =
  | "all"
  | "contact_support"
  | "partner_onboarding"
  | "rider_onboarding"
  | "b2b"
  | "careers"
  | "investor"
  | "consultation"
  | "fraud_report"
  | "waitlist"
  | "app_download";

export interface UnifiedLeadRecord {
  id: string;
  sourceCollection: string;
  category: Exclude<LeadCategoryId, "all">;
  categoryLabel: string;
  subCategory: string;
  fullName: string;
  phone: string;
  email: string;
  city: string;
  subject: string;
  message: string;
  isConsultation: boolean;
  consentAccepted: boolean;
  status: string;
  adminNotes: string;
  rawData: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface UnifiedLeadsResponse {
  leads: UnifiedLeadRecord[];
  total: number;
  filteredTotal: number;
  categoryCounts: Record<string, number>;
  categories: Array<{ id: string; label: string; count: number }>;
}

export interface CookieConsentRecord {
  id: string;
  _id?: string;
  essential: boolean;
  functional: boolean;
  analytics: boolean;
  consentStatus: string;
  policyVersion: string;
  sourceUrl: string;
  createdAt: string;
}

export interface CookieConsentListResponse {
  consents: CookieConsentRecord[];
  summary: {
    total: number;
    acceptedAll: number;
    rejectedNonEssential: number;
    customPreferences: number;
    analyticsOptInRate: number;
  };
}

export async function fetchUnifiedAdminLeads(params: {
  category?: string;
  status?: string;
  search?: string;
}): Promise<UnifiedLeadsResponse> {
  const sp = new URLSearchParams();
  if (params.category && params.category !== "all") sp.set("category", params.category);
  if (params.status && params.status !== "all") sp.set("status", params.status);
  if (params.search && params.search.trim()) sp.set("search", params.search.trim());
  const q = sp.toString() ? `?${sp.toString()}` : "";
  return await apiGetJson<UnifiedLeadsResponse>(`/api/admin/leads${q}`);
}

export async function updateAdminLead(
  sourceCollection: string,
  leadId: string,
  payload: { status?: string; adminNotes?: string }
) {
  return await apiPatchJson(`/api/admin/leads/${encodeURIComponent(sourceCollection)}/${encodeURIComponent(leadId)}`, payload);
}

export async function deleteAdminLead(sourceCollection: string, leadId: string) {
  return await apiDeleteJson(`/api/admin/leads/${encodeURIComponent(sourceCollection)}/${encodeURIComponent(leadId)}`);
}

export async function fetchAdminCookieConsents(): Promise<CookieConsentListResponse> {
  return await apiGetJson<CookieConsentListResponse>("/api/admin/cookie-consents");
}


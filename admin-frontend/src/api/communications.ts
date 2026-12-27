import { apiGetJson, apiPostJson } from "@/api/core/transport";
import type { MessagingRecipient } from "@/api/notifications";
import type { CommunicationRoleKey } from "@/lib/communication-desks";

export type CommunicationChannelFilter =
  | "all"
  | "push"
  | "whatsapp"
  | "sms"
  | "wa_sms"
  | "email";

export type TrackerItem = {
  id: string;
  emailId?: string;
  channel: "push" | "whatsapp" | "sms" | "email";
  category: string;
  title: string;
  messagePreview: string;
  targetSummary: string;
  recipientSamples: string[];
  sentCount: number;
  deliveredCount: number;
  failedCount: number;
  openCount: number;
  clickCount: number;
  status: string;
  sentByName: string;
  sentByEmail: string;
  city?: string;
  createdAt: string;
};

export type CommunicationDeskResponse = {
  ok: boolean;
  role: CommunicationRoleKey;
  todayIst: string;
  summary: {
    todaySent: number;
    todayPush: number;
    todayWaSms: number;
    todayEmails: number;
    pushSent: number;
    waSmsSent: number;
    emailSent: number;
    deliveredCount: number;
    failedCount: number;
    deliveryRate: number;
    reachableProfiles: number;
    totalProfiles: number;
    phoneReachable: number;
    emailReachable: number;
    trackerCount: number;
  };
  recipients: MessagingRecipient[];
  trackerItems: TrackerItem[];
  facets: { cities: string[]; pincodes: string[] };
};

export type CommunicationKpiDetailResponse = {
  ok: boolean;
  role: CommunicationRoleKey;
  kpiKey: string;
  meta: { title: string; formula: string; isCount: boolean };
  todayIst: string;
  headlineValue: number;
  isCountHeadline: boolean;
  summary: CommunicationDeskResponse["summary"];
  rows: Array<Record<string, any>>;
  facets: { cities: string[]; pincodes: string[] };
};

export async function fetchCommunicationDesk(
  role: CommunicationRoleKey,
  params?: {
    timeframe?: string;
    dateFrom?: string;
    dateTo?: string;
    city?: string;
    pincode?: string;
    segment?: string;
    channel?: string;
    status?: string;
    q?: string;
  }
): Promise<CommunicationDeskResponse> {
  const sp = new URLSearchParams();
  if (params?.timeframe) sp.set("timeframe", params.timeframe);
  if (params?.dateFrom) sp.set("date_from", params.dateFrom);
  if (params?.dateTo) sp.set("date_to", params.dateTo);
  if (params?.city && params.city !== "all") sp.set("city", params.city);
  if (params?.pincode && params.pincode !== "all") sp.set("pincode", params.pincode);
  if (params?.segment && params.segment !== "all") sp.set("segment", params.segment);
  if (params?.channel && params.channel !== "all") sp.set("channel", params.channel);
  if (params?.status && params.status !== "all") sp.set("status", params.status);
  if (params?.q?.trim()) sp.set("q", params.q.trim());
  const qs = sp.toString();
  return await apiGetJson<CommunicationDeskResponse>(
    `/api/admin/communications/desk/${encodeURIComponent(role)}${qs ? `?${qs}` : ""}`
  );
}

export async function fetchCommunicationKpiDetail(
  role: CommunicationRoleKey,
  kpiKey: string,
  params?: {
    timeframe?: string;
    dateFrom?: string;
    dateTo?: string;
    city?: string;
    pincode?: string;
    segment?: string;
    q?: string;
  }
): Promise<CommunicationKpiDetailResponse> {
  const sp = new URLSearchParams();
  if (params?.timeframe) sp.set("timeframe", params.timeframe);
  if (params?.dateFrom) sp.set("date_from", params.dateFrom);
  if (params?.dateTo) sp.set("date_to", params.dateTo);
  if (params?.city && params.city !== "all") sp.set("city", params.city);
  if (params?.pincode && params.pincode !== "all") sp.set("pincode", params.pincode);
  if (params?.segment && params.segment !== "all") sp.set("segment", params.segment);
  if (params?.q?.trim()) sp.set("q", params.q.trim());
  const qs = sp.toString();
  return await apiGetJson<CommunicationKpiDetailResponse>(
    `/api/admin/communications/desk/${encodeURIComponent(role)}/kpi/${encodeURIComponent(kpiKey)}${qs ? `?${qs}` : ""}`
  );
}

export async function sendRoleCommunication(
  role: CommunicationRoleKey,
  payload: {
    channel: "push" | "whatsapp" | "sms" | "email";
    mode: "individual" | "bulk";
    recipientIds?: string[];
    city?: string;
    pincode?: string;
    segment?: string;
    q?: string;
    messageType?: string;
    title?: string;
    subject?: string;
    body: string;
    couponCode?: string;
    ctaUrl?: string;
    cc?: string;
  }
): Promise<{
  ok: boolean;
  role: string;
  channel: string;
  total: number;
  sent: number;
  failed: number;
  sentByName?: string;
}> {
  return await apiPostJson(
    `/api/admin/communications/desk/${encodeURIComponent(role)}/send`,
    payload
  );
}


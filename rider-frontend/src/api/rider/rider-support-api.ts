import { apiGetJson, apiPostJson } from "../core/transport";

export const CAPTAIN_HELPLINE_PHONE = "+91 9258730561";
export const CAPTAIN_SUPPORT_EMAIL = "official.quickpress@gmail.com";
export const CAPTAIN_SUPPORT_EMAIL_OFFICIAL = "official.quickpress@gmail.com";
export const CAPTAIN_EMERGENCY_SOS = "112";

export interface CaptainSlideItem {
  id: number;
  badge: string;
  title: string;
  subtitle: string;
  highlight: string;
  color: string;
}

export interface CaptainGuidelineItem {
  title: string;
  desc: string;
}

export interface CaptainGuidelinesResponse {
  ok: boolean;
  platformName: string;
  slides: CaptainSlideItem[];
  guidelines: CaptainGuidelineItem[];
}

export interface CaptainSupportResponse {
  ok: boolean;
  helplinePhone: string;
  supportEmail: string;
  whatsappUrl: string;
  emergencySosNumber: string;
  workingHours: string;
  hubAddress: string;
}

export interface PublicLegalDoc {
  slug: string;
  title: string;
  currentVersion: string;
  effectiveDate: string;
  summary: string;
  content: string;
  publishedAt?: string;
  publishedBy?: string;
}

export type TicketCategory =
  | "order"
  | "trip"
  | "payment"
  | "wallet"
  | "store-partner"
  | "customer-issue"
  | "vehicle-kyc"
  | "app-glitch"
  | "general";

export interface TicketLocation {
  lat: number;
  lng: number;
  address?: string | null;
}

export interface SupportTicketMessage {
  id: string;
  ticketId: string;
  author: "customer" | "support" | "system" | "rider";
  authorName: string;
  body: string;
  attachmentName?: string | null;
  attachmentUrl?: string | null;
  photos?: string[];
  location?: TicketLocation | null;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  ticketNumber: string;
  category: TicketCategory | string;
  categoryLabel?: string;
  subject: string;
  description: string;
  priority?: "low" | "medium" | "high" | "urgent";
  status: "open" | "in-progress" | "awaiting-customer" | "resolved" | "closed";
  orderId?: string | null;
  orderNumber?: string | null;
  attachmentName?: string | null;
  attachmentUrl?: string | null;
  photos?: string[];
  location?: TicketLocation | null;
  messageCount?: number;
  createdAt: string;
  updatedAt?: string | null;
  resolvedAt?: string | null;
  csatRating?: number | null;
  csatFeedback?: string | null;
  diagnosticSnapshot?: Record<string, unknown> | null;
  messages?: SupportTicketMessage[];
}

export interface RiderDiagnosticAction {
  id: string;
  label: string;
  kind: "self_serve" | "escalate" | "navigate" | "phone" | "photo_claim";
  variant?: "primary" | "secondary" | "danger";
  actionKey?: string | null;
  targetPath?: string | null;
  requiresPhoto?: boolean;
}

export interface RiderQuickDiagnoseResult {
  issueType: string;
  orderId?: string | null;
  orderNumber?: string | null;
  headline: string;
  summary: string;
  severity: "info" | "warning" | "urgent";
  facts: { label: string; value: string }[];
  canSelfResolve: boolean;
  requiresPhoto: boolean;
  suggestedCategory: string;
  suggestedPriority: string;
  quickReplies: string[];
  actions: RiderDiagnosticAction[];
  snapshot: Record<string, unknown>;
}

export interface RiderSelfServeResult {
  ok: boolean;
  actionKey: string;
  title: string;
  message: string;
  resolved: boolean;
  data?: Record<string, unknown>;
}

export interface CreateTicketPayload {
  category: string;
  subject: string;
  description?: string;
  orderId?: string | null;
  attachmentName?: string | null;
  attachmentUrl?: string | null;
  photos?: string[];
  location?: TicketLocation | null;
  callbackRequested?: boolean;
  priority?: string;
  diagnosticSnapshot?: Record<string, unknown>;
}

/** GET /api/rider/guidelines — Dynamic guidelines and SOP from Admin Settings */
export async function fetchCaptainGuidelines(): Promise<CaptainGuidelinesResponse> {
  try {
    return await apiGetJson<CaptainGuidelinesResponse>("/api/rider/guidelines");
  } catch (e) {
    return {
      ok: true,
      platformName: "QuickPress Logistics",
      slides: [
        {
          id: 1,
          badge: "0% COMMISSION",
          title: "Zero Commission, 100% Earnings",
          subtitle:
            "All trip fares and customer tips go straight to your wallet. Zero platform commission deductions!",
          highlight: "Daily Direct Bank Payouts",
          color: "emerald",
        },
        {
          id: 2,
          badge: "SMART DISPATCH",
          title: "Live Ride & Delivery Dispatches",
          subtitle:
            "Receive instant orders on your mobile with live GPS tracking directly in your work zone.",
          highlight: "High Demand Work Zones",
          color: "amber",
        },
        {
          id: 3,
          badge: "FULL FLEXIBILITY",
          title: "Flexible Working Hours",
          subtitle:
            "Work whenever you want. Turn ON DUTY and start earning on your own schedule.",
          highlight: "Be Your Own Boss",
          color: "blue",
        },
      ],
      guidelines: [
        {
          title: "1. Customer Doorstep Pickup",
          desc: "Reach customer doorstep on time. Count garments and enter 6-digit Customer Pickup OTP.",
        },
        {
          title: "2. Store Drop & Washing Handover",
          desc: "Safely drop garments at partner store. Swipe 'Arrival to Store & Handover'.",
        },
        {
          title: "3. Store Drop Opt-Out Choice",
          desc: "If leaving trip after drop, select opt-out to collect 75% net pickup payout.",
        },
        {
          title: "4. Partner Dispatch OTP & Ready Delivery",
          desc: "Pick ready garments from partner store using Partner Dispatch OTP.",
        },
        {
          title: "5. Customer Delivery OTP & Instant Payout",
          desc: "Deliver clean garments, enter Customer Delivery OTP, and receive instant 100% payout.",
        },
      ],
    };
  }
}

/** GET /api/rider/support — 24/7 Support helpline & emergency channels from Admin Settings */
export async function fetchCaptainSupport(): Promise<CaptainSupportResponse> {
  try {
    return await apiGetJson<CaptainSupportResponse>("/api/rider/support");
  } catch (e) {
    return {
      ok: true,
      helplinePhone: CAPTAIN_HELPLINE_PHONE,
      supportEmail: CAPTAIN_SUPPORT_EMAIL,
      whatsappUrl: "https://wa.me/919258730561?text=Hello%20QuickPress%20Support,%20I%20am%20a%20Captain%20and%20need%20help",
      emergencySosNumber: CAPTAIN_EMERGENCY_SOS,
      workingHours: "24 Hours · 7 Days a Week (24/7)",
      hubAddress: "Ground Floor, Nagla Baini, Kasganj, Uttar Pradesh 207123",
    };
  }
}

/** GET /api/public/legal/{slug} — Official legal compliance doc */
export async function fetchPublicLegalDoc(slug: string): Promise<PublicLegalDoc> {
  return await apiGetJson<PublicLegalDoc>(`/api/public/legal/${slug}`, {
    anonymous: true,
  });
}

/** POST /api/help/tickets — Raise official support ticket */
export async function createCaptainSupportTicket(
  payload: CreateTicketPayload
): Promise<SupportTicket> {
  return await apiPostJson<SupportTicket>("/api/help/tickets", payload);
}

/** GET /api/help/tickets — Fetch tickets */
export async function fetchCaptainSupportTickets(): Promise<{
  items: SupportTicket[];
  total: number;
}> {
  return await apiGetJson<{ items: SupportTicket[]; total: number }>(
    "/api/help/tickets"
  );
}

/** GET /api/help/tickets/{ticket_id} — Fetch single ticket with full messages */
export async function fetchCaptainSupportTicket(ticketId: string): Promise<SupportTicket> {
  return await apiGetJson<SupportTicket>(`/api/help/tickets/${ticketId}`);
}

/** POST /api/help/tickets/{ticket_id}/reply — Reply to an existing ticket */
export async function replyCaptainSupportTicket(
  ticketId: string,
  payload: {
    body?: string;
    attachmentName?: string | null;
    attachmentUrl?: string | null;
    photos?: string[];
    location?: TicketLocation | null;
  }
): Promise<SupportTicket> {
  return await apiPostJson<SupportTicket>(`/api/help/tickets/${ticketId}/reply`, payload);
}

/** POST /api/help/upload — Upload ticket attachment photo */
export async function uploadSupportPhoto(
  base64Data: string
): Promise<{ url: string; field: string }> {
  return await apiPostJson<{ url: string; field: string }>("/api/help/upload", {
    image: base64Data,
  });
}

/** POST /api/help/quick-diagnose — Live Captain trip, COD & wallet check */
export async function quickDiagnoseRiderIssue(params: {
  issueType: string;
  orderId?: string | null | undefined;
  orderNumber?: string | null | undefined;
}): Promise<RiderQuickDiagnoseResult> {
  return await apiPostJson<RiderQuickDiagnoseResult>("/api/help/quick-diagnose", {
    role: "rider",
    issueType: params.issueType,
    ...(params.orderId ? { orderId: params.orderId } : {}),
    ...(params.orderNumber ? { orderNumber: params.orderNumber } : {}),
  });
}

/** POST /api/help/self-serve — Timestamped unreachable checkpoint */
export async function executeRiderSelfServe(params: {
  actionKey: string;
  orderId?: string | null | undefined;
  reason?: string | undefined;
}): Promise<RiderSelfServeResult> {
  return await apiPostJson<RiderSelfServeResult>("/api/help/self-serve", {
    role: "rider",
    actionKey: params.actionKey,
    ...(params.orderId ? { orderId: params.orderId } : {}),
    ...(params.reason ? { reason: params.reason } : {}),
  });
}

/** POST /api/help/tickets/{ticketId}/resolve — Mark resolved & save CSAT rating */
export async function resolveCaptainSupportTicket(
  ticketId: string,
  payload: { rating?: number; feedback?: string; resolutionNote?: string },
): Promise<SupportTicket> {
  return await apiPostJson<SupportTicket>(
    `/api/help/tickets/${encodeURIComponent(ticketId)}/resolve`,
    payload,
  );
}

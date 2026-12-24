import { apiGetJson, apiPostJson } from "../core/transport";

export type TicketCategory =
  | "order_issue"
  | "payout_finance"
  | "delivery_captain"
  | "garment_damage"
  | "store_operations"
  | "dispatch"
  | "customer-issue"
  | "payout"
  | "other";

export type TicketStatus = "open" | "in-progress" | "in_review" | "resolved" | "closed";

export type TicketPriority = "low" | "normal" | "medium" | "high" | "urgent";

export interface PartnerTicketReply {
  _id?: string;
  id?: string;
  author: string;
  role: string;
  body: string;
  attachmentUrl?: string | null;
  photos?: string[];
  at: string;
}

export interface SupportTicket {
  id: string;
  ticketNumber?: string;
  partnerId?: string;
  category: TicketCategory;
  categoryLabel: string;
  orderId?: string;
  orderCode?: string;
  subject: string;
  description: string;
  status: TicketStatus;
  priority: TicketPriority;
  photos?: string[];
  attachmentUrl?: string | null;
  replies?: PartnerTicketReply[];
  resolvedAt?: string | null;
  csatRating?: number | null;
  csatFeedback?: string | null;
  diagnosticSnapshot?: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
  supportReply?: string;
  supportRepliedAt?: string;
}

export interface PartnerDiagnosticAction {
  id: string;
  label: string;
  kind: "self_serve" | "escalate" | "navigate" | "phone" | "photo_claim";
  variant?: "primary" | "secondary" | "danger";
  actionKey?: string | null;
  targetPath?: string | null;
  requiresPhoto?: boolean;
}

export interface PartnerQuickDiagnoseResult {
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
  actions: PartnerDiagnosticAction[];
  snapshot: Record<string, unknown>;
}

export interface PartnerSelfServeResult {
  ok: boolean;
  actionKey: string;
  title: string;
  message: string;
  resolved: boolean;
  data?: Record<string, unknown>;
}

export interface OrderHelpTopic {
  id: string;
  issueKey: string;
  category: TicketCategory;
  title: string;
  shortDesc: string;
  suggestedAction: string;
  defaultPriority: TicketPriority;
  requiresPhoto?: boolean;
}

export const ORDER_HELP_TOPICS: OrderHelpTopic[] = [
  {
    id: "captain_delayed",
    issueKey: "rider_delay",
    category: "delivery_captain",
    title: "Captain Delayed / No Rider Assigned",
    shortDesc: "Pickup or delivery captain has not arrived or search is still pending.",
    suggestedAction: "Re-trigger flash dispatch broadcast to ping nearby online captains immediately.",
    defaultPriority: "urgent",
  },
  {
    id: "customer_unreachable",
    issueKey: "customer_unreachable",
    category: "customer-issue",
    title: "Customer Unreachable / OTP Pending",
    shortDesc: "Customer is not answering calls during pickup confirmation or bag return.",
    suggestedAction: "Record a timestamped unreachable checkpoint to protect your store SLA.",
    defaultPriority: "high",
  },
  {
    id: "item_discrepancy",
    issueKey: "weight_discrepancy",
    category: "garment_damage",
    title: "Garment Count / Item Discrepancy",
    shortDesc: "Clothes inside bag differ from order checklist or item is missing before wash.",
    suggestedAction: "Pause wash and upload bag photo so support documents proof immediately.",
    defaultPriority: "high",
    requiresPhoto: true,
  },
  {
    id: "damage_stain",
    issueKey: "garment_damage",
    category: "garment_damage",
    title: "Pre-Existing Stain / Fabric Risk",
    shortDesc: "Garment arrived torn, bleeding color, or with stubborn chemical stains.",
    suggestedAction: "Upload clear counter photo to protect your store against unfair claims.",
    defaultPriority: "high",
    requiresPhoto: true,
  },
  {
    id: "payout_query",
    issueKey: "payout_settlement",
    category: "payout_finance",
    title: "Settlement / Order Payout Check",
    shortDesc: "Check store wallet balance, TDS/commission breakdown, or weekly bank transfer.",
    suggestedAction: "Review real-time wallet balance and verified bank payout status.",
    defaultPriority: "normal",
  },
];

const STORAGE_KEY = "qp_partner_support_tickets_v3";

function loadLocalTickets(): SupportTicket[] {
  if (typeof window === "undefined") return [];
  try {
    localStorage.removeItem("qp_partner_support_tickets_v1");
    localStorage.removeItem("qp_partner_support_tickets_v2");
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalTickets(tickets: SupportTicket[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tickets || []));
  } catch (err) {
    console.error("Failed to save local support tickets", err);
  }
}

export async function fetchPartnerTickets(): Promise<SupportTicket[]> {
  try {
    const remote = await apiGetJson<SupportTicket[]>("/api/partner/tickets");
    if (Array.isArray(remote)) {
      saveLocalTickets(remote);
      return remote;
    }
  } catch {
    // Fallback to cached list
  }
  return loadLocalTickets();
}

export async function fetchPartnerTicketDetail(ticketId: string): Promise<SupportTicket> {
  return apiGetJson<SupportTicket>(`/api/partner/tickets/${encodeURIComponent(ticketId)}`);
}

export async function uploadPartnerSupportPhoto(dataUrlOrHttpUrl: string): Promise<string> {
  const res = await apiPostJson<{ url: string }>("/api/partner/tickets/upload", {
    image: dataUrlOrHttpUrl,
  });
  return res.url;
}

export async function quickDiagnosePartnerIssue(params: {
  issueType: string;
  orderId?: string | null | undefined;
  orderNumber?: string | null | undefined;
}): Promise<PartnerQuickDiagnoseResult> {
  return apiPostJson<PartnerQuickDiagnoseResult>("/api/help/quick-diagnose", {
    role: "partner",
    issueType: params.issueType,
    ...(params.orderId ? { orderId: params.orderId } : {}),
    ...(params.orderNumber ? { orderNumber: params.orderNumber } : {}),
  });
}

export async function executePartnerSelfServe(params: {
  actionKey: string;
  orderId?: string | null | undefined;
  reason?: string | undefined;
}): Promise<PartnerSelfServeResult> {
  return apiPostJson<PartnerSelfServeResult>("/api/help/self-serve", {
    role: "partner",
    actionKey: params.actionKey,
    ...(params.orderId ? { orderId: params.orderId } : {}),
    ...(params.reason ? { reason: params.reason } : {}),
  });
}

export async function createPartnerTicket(payload: {
  category: TicketCategory;
  categoryLabel: string;
  orderCode?: string;
  orderId?: string;
  subject: string;
  description: string;
  priority: TicketPriority;
  photos?: string[];
  attachmentUrl?: string;
  diagnosticSnapshot?: Record<string, unknown>;
}): Promise<SupportTicket> {
  const res = await apiPostJson<{ ok: boolean; ticket: SupportTicket }>("/api/partner/tickets", {
    category: payload.category,
    categoryLabel: payload.categoryLabel,
    ...(payload.orderCode ? { orderCode: payload.orderCode } : {}),
    ...(payload.orderId ? { orderId: payload.orderId } : {}),
    subject: payload.subject.trim(),
    description: payload.description.trim(),
    priority: payload.priority,
    ...(payload.photos?.length ? { photos: payload.photos } : {}),
    ...(payload.attachmentUrl ? { attachmentUrl: payload.attachmentUrl } : {}),
    ...(payload.diagnosticSnapshot ? { diagnosticSnapshot: payload.diagnosticSnapshot } : {}),
  });
  const saved = res?.ticket;
  if (!saved?.id) {
    throw new Error("Could not save support ticket");
  }
  const current = loadLocalTickets();
  saveLocalTickets([saved, ...current.filter((t) => t.id !== saved.id)]);
  return saved;
}

export async function replyPartnerTicket(
  ticketId: string,
  payload: { body: string; attachmentUrl?: string; photos?: string[] },
): Promise<PartnerTicketReply> {
  const res = await apiPostJson<{ ok: boolean; message: PartnerTicketReply }>(
    `/api/partner/tickets/${encodeURIComponent(ticketId)}/reply`,
    payload,
  );
  return res.message;
}

export async function resolvePartnerTicket(
  ticketId: string,
  payload: { rating?: number; feedback?: string },
): Promise<SupportTicket> {
  const res = await apiPostJson<{ ok: boolean; ticket: SupportTicket }>(
    `/api/partner/tickets/${encodeURIComponent(ticketId)}/resolve`,
    payload,
  );
  return res.ticket;
}

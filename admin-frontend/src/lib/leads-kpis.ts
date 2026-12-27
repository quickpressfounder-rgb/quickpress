import {
  CalendarClock,
  CheckCircle2,
  Clock3,
  Inbox,
  RefreshCw,
  XCircle,
} from "lucide-react";

export type LeadsKpiKey =
  | "today_leads"
  | "total_leads"
  | "pending_leads"
  | "in_progress_leads"
  | "success_leads"
  | "rejected_closed";

export interface LeadsKpiMeta {
  key: LeadsKpiKey;
  label: string;
  shortLabel: string;
  icon: typeof Inbox;
}

export const LEADS_KPI_LIST: LeadsKpiMeta[] = [
  {
    key: "today_leads",
    label: "Today's Leads",
    shortLabel: "Today Leads",
    icon: CalendarClock,
  },
  {
    key: "total_leads",
    label: "Total Inbound Leads",
    shortLabel: "Total Leads",
    icon: Inbox,
  },
  {
    key: "pending_leads",
    label: "Pending Action Queue",
    shortLabel: "Pending",
    icon: Clock3,
  },
  {
    key: "in_progress_leads",
    label: "In Follow-Up / Active",
    shortLabel: "In Follow-Up",
    icon: RefreshCw,
  },
  {
    key: "success_leads",
    label: "Success & Converted",
    shortLabel: "Success",
    icon: CheckCircle2,
  },
  {
    key: "rejected_closed",
    label: "Dismissed / Closed",
    shortLabel: "Closed",
    icon: XCircle,
  },
];

export const VALID_LEADS_KPI_KEYS = new Set<string>(
  LEADS_KPI_LIST.map((item) => item.key)
);

export const LEAD_CATEGORY_META: Array<{
  id: string;
  label: string;
}> = [
  { id: "all", label: "All Forms" },
  { id: "partner_onboarding", label: "Partner Onboarding" },
  { id: "rider_onboarding", label: "Captain / Rider" },
  { id: "b2b", label: "B2B Enterprise" },
  { id: "contact_support", label: "Contact & Support" },
  { id: "consultation", label: "Consultations" },
  { id: "direct_lead", label: "Direct / Call" },
  { id: "fraud_report", label: "Fraud Reports" },
  { id: "careers", label: "Careers & Jobs" },
  { id: "investor", label: "Investor Relations" },
  { id: "waitlist", label: "Area Waitlist" },
  { id: "app_download", label: "App Link Requests" },
];

export const LEAD_STATUS_OPTIONS: Array<{
  value: string;
  label: string;
  bucket: "pending" | "in_progress" | "success" | "closed";
}> = [
  { value: "new", label: "New (Pending)", bucket: "pending" },
  { value: "pending", label: "Pending", bucket: "pending" },
  { value: "received", label: "Received", bucket: "pending" },
  { value: "new_inquiry", label: "New Inquiry", bucket: "pending" },
  { value: "in_review", label: "In Review", bucket: "in_progress" },
  { value: "contacted", label: "Contacted", bucket: "in_progress" },
  { value: "callback_scheduled", label: "Callback Scheduled", bucket: "in_progress" },
  { value: "trial_scheduled", label: "Trial Scheduled", bucket: "in_progress" },
  { value: "investigating", label: "Investigating", bucket: "in_progress" },
  { value: "follow_up", label: "Follow-Up", bucket: "in_progress" },
  { value: "converted", label: "Converted (Success)", bucket: "success" },
  { value: "onboarded", label: "Onboarded (Success)", bucket: "success" },
  { value: "contract_active", label: "Contract Active", bucket: "success" },
  { value: "resolved", label: "Resolved (Success)", bucket: "success" },
  { value: "verified", label: "Verified", bucket: "success" },
  { value: "hired", label: "Hired", bucket: "success" },
  { value: "sent", label: "Sent", bucket: "success" },
  { value: "closed", label: "Closed", bucket: "closed" },
  { value: "dismissed", label: "Dismissed", bucket: "closed" },
  { value: "rejected", label: "Rejected", bucket: "closed" },
  { value: "spam", label: "Spam", bucket: "closed" },
];

export const LEAD_PRIORITY_OPTIONS = [
  { value: "urgent", label: "Urgent" },
  { value: "high", label: "High" },
  { value: "normal", label: "Normal" },
  { value: "low", label: "Low" },
] as const;

export function formatLeadStatusLabel(status?: string): string {
  return String(status || "new")
    .trim()
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function mapLeadBucketToPillStatus(bucket?: string): string {
  if (bucket === "success") return "COMPLETED";
  if (bucket === "in_progress") return "ACTIVE";
  if (bucket === "closed") return "FAILED";
  return "PENDING";
}

export function formatLeadDateTime(value?: string): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function toTelUri(rawPhone?: string): string | null {
  const clean = String(rawPhone || "").replace(/[^\d+]/g, "");
  return clean.length >= 7 ? `tel:${clean}` : null;
}

export function toWhatsAppUrl(rawPhone?: string, prefillText?: string): string | null {
  const digits = String(rawPhone || "").replace(/\D/g, "");
  if (digits.length < 10) return null;
  const intlDigits = digits.length === 10 ? `91${digits}` : digits;
  const msg = prefillText ? `?text=${encodeURIComponent(prefillText)}` : "";
  return `https://wa.me/${intlDigits}${msg}`;
}


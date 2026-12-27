import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  Inbox,
  IndianRupee,
  LifeBuoy,
  Scale,
  ShieldCheck,
  Truck,
  Users,
} from "lucide-react";

export type SupportDeskKey = "customer" | "partner" | "fleet" | "legal";

export type SupportKpiKey =
  | "today_queries"
  | "pending_queries"
  | "solved_queries"
  | "escalated_queries"
  | "total_queries"
  | "compensation_or_sla";

export interface SupportDeskMeta {
  key: SupportDeskKey;
  label: string;
  shortLabel: string;
  rolePayload: "Customer" | "Partner" | "Rider" | "Legal";
  to: `/support/${SupportDeskKey}`;
  icon: typeof Users;
  categories: string[];
}

export const SUPPORT_DESKS: SupportDeskMeta[] = [
  {
    key: "customer",
    label: "Customer Support",
    shortLabel: "Customer Support",
    rolePayload: "Customer",
    to: "/support/customer",
    icon: Users,
    categories: [
      "Order Related",
      "Wash & Quality Issue",
      "Missing / Wrong Garment",
      "Pickup / Delivery Delay",
      "Refund Related",
      "Payment & Payout",
      "General Issue",
    ],
  },
  {
    key: "partner",
    label: "Partner Support",
    shortLabel: "Partner Support",
    rolePayload: "Partner",
    to: "/support/partner",
    icon: Building2,
    categories: [
      "Store Operations",
      "Payout & Settlement",
      "Rider Dispatch & Pickup",
      "Store KYC & Bank",
      "Catalog & Rate Card",
      "App Issue / Technical Bug",
    ],
  },
  {
    key: "fleet",
    label: "Fleet Support",
    shortLabel: "Fleet Support",
    rolePayload: "Rider",
    to: "/support/fleet",
    icon: Truck,
    categories: [
      "Delivery / Dispatch",
      "Live Trip / Dispatch",
      "Store Partner Delay/Refusal",
      "Customer Issue / Unreachable",
      "COD Float & Cash",
      "Vehicle / KYC / Documents",
      "Payout & Settlement",
      "App Issue / Technical Bug",
    ],
  },
  {
    key: "legal",
    label: "Legal Support",
    shortLabel: "Legal Support",
    rolePayload: "Legal",
    to: "/support/legal",
    icon: Scale,
    categories: [
      "Fraud & Vigilance",
      "DPDP Section 12",
      "Consumer Grievance",
      "Legal Notice",
      "Partner/Fleet Contract Dispute",
      "GST / Statutory Compliance",
    ],
  },
];

export const VALID_SUPPORT_DESKS = new Set<string>(SUPPORT_DESKS.map((d) => d.key));

export function getSupportDeskMeta(desk?: string): SupportDeskMeta {
  const low = String(desk || "customer").toLowerCase();
  if (low === "rider" || low === "fleet") return SUPPORT_DESKS[2]!;
  if (low === "partner") return SUPPORT_DESKS[1]!;
  if (low === "legal") return SUPPORT_DESKS[3]!;
  return SUPPORT_DESKS[0]!;
}

export interface SupportKpiMeta {
  key: SupportKpiKey;
  label: string;
  shortLabel: string;
  icon: typeof Inbox;
  isCount: boolean;
}

export const SUPPORT_KPI_LIST: SupportKpiMeta[] = [
  {
    key: "today_queries",
    label: "Today Queries (IST)",
    shortLabel: "Today Queries",
    icon: LifeBuoy,
    isCount: true,
  },
  {
    key: "pending_queries",
    label: "Pending & In Progress",
    shortLabel: "Pending Queue",
    icon: Clock,
    isCount: true,
  },
  {
    key: "solved_queries",
    label: "Solved & Closed",
    shortLabel: "Solved Queries",
    icon: CheckCircle2,
    isCount: true,
  },
  {
    key: "escalated_queries",
    label: "Escalated / Urgent",
    shortLabel: "Escalated",
    icon: AlertTriangle,
    isCount: true,
  },
  {
    key: "total_queries",
    label: "Total Desk Queries",
    shortLabel: "Total Queries",
    icon: Inbox,
    isCount: true,
  },
  {
    key: "compensation_or_sla",
    label: "Wallet Credits / SLA",
    shortLabel: "Comp / SLA",
    icon: IndianRupee,
    isCount: false,
  },
];

export const VALID_SUPPORT_KPI_KEYS = new Set<string>(SUPPORT_KPI_LIST.map((k) => k.key));

export const LEGAL_CASE_TYPES = [
  "Consumer Grievance",
  "Fraud & Vigilance",
  "DPDP Section 12",
  "Legal Notice",
  "Partner/Fleet Contract Dispute",
  "GST / Statutory Compliance",
];

export const RESOLUTION_REASONS = [
  "Query Answered & Resolved",
  "Full Refund Credited to Wallet",
  "Goodwill Compensation Disbursed",
  "Garment Replaced / Re-cleaned",
  "Pickup / Delivery Route Rescheduled",
  "Store Partner Actioned / Reconciled",
  "Captain Trip & Float Reconciled",
  "Statutory Legal / DPDP Notice Closed",
  "Fraud Verified & Account Restricted",
  "False Claim / Duplicate Closed",
];

export function formatSupportDateTime(ts?: string): string {
  if (!ts) return "—";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts).slice(0, 16).replace("T", " ");
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function toSupportTelUri(rawPhone?: string): string | null {
  const clean = String(rawPhone || "").replace(/[^\d+]/g, "");
  return clean.length >= 7 ? `tel:${clean}` : null;
}

export function toSupportWaUrl(rawPhone?: string, prefill?: string): string | null {
  const digits = String(rawPhone || "").replace(/\D/g, "");
  if (digits.length < 10) return null;
  const intl = digits.length === 10 ? `91${digits}` : digits;
  const msg = prefill ? `?text=${encodeURIComponent(prefill)}` : "";
  return `https://wa.me/${intl}${msg}`;
}

export { ShieldCheck };


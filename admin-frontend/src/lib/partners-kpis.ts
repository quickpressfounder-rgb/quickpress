import {
  AlertTriangle,
  Building2,
  ClipboardCheck,
  IndianRupee,
  TrendingUp,
  Wallet,
} from "lucide-react";

export type PartnersKpiKey =
  | "total_partners"
  | "partner_gmv"
  | "partner_lifetime_payout"
  | "partner_today_earnings"
  | "partner_requests_queue"
  | "partner_sla_compliance";

export interface PartnersKpiMeta {
  key: PartnersKpiKey;
  label: string;
  shortLabel: string;
  description: string;
  icon: typeof Building2;
  isCount?: boolean;
}

export const PARTNERS_KPI_LIST: PartnersKpiMeta[] = [
  {
    key: "total_partners",
    label: "Total Partner Stores",
    shortLabel: "Partner Stores",
    description: "Active, pending, online & suspended store hubs across territory network",
    icon: Building2,
    isCount: true,
  },
  {
    key: "partner_gmv",
    label: "Reconciled Partner GMV",
    shortLabel: "Store GMV",
    description: "Realized non-cancelled, non-refunded sales across scoped partner stores",
    icon: IndianRupee,
    isCount: false,
  },
  {
    key: "partner_lifetime_payout",
    label: "Lifetime Partner Net Payout",
    shortLabel: "Lifetime Payout",
    description: "Cumulative net store earnings, settled transfers & pending payouts",
    icon: Wallet,
    isCount: false,
  },
  {
    key: "partner_today_earnings",
    label: "Today's Partner Earnings",
    shortLabel: "Today Earnings",
    description: "IST today net earnings, order count & live daily partner velocity",
    icon: TrendingUp,
    isCount: false,
  },
  {
    key: "partner_requests_queue",
    label: "Approvals & Request Box",
    shortLabel: "Requests & History",
    description: "Pending store onboarding, KYC/Bank/PAN/Service requests & approval audit trail",
    icon: ClipboardCheck,
    isCount: true,
  },
  {
    key: "partner_sla_compliance",
    label: "GST Threshold & SLA Watch",
    shortLabel: "GST & SLA Watch",
    description: "Unregistered ₹15L-₹20L GST alerts, open complaints & store compliance risks",
    icon: AlertTriangle,
    isCount: true,
  },
];

export const VALID_PARTNERS_KPI_KEYS = new Set<string>(PARTNERS_KPI_LIST.map((k) => k.key));

export const PARTNER_REJECTION_PRESETS = [
  "Clear Storefront Logo / Facade Banner photo is missing or blurry. Please upload clear photos.",
  "GSTIN number is unverified or trade name does not match business documents.",
  "PAN card number missing, invalid, or mismatch with owner profile (required by Sec 194-O).",
  "Bank account details / Cancelled cheque unreadable or incorrect IFSC code.",
  "Trade / Shop & Establishment license expired or illegible.",
  "Store address or pin code is outside currently serviceable areas.",
  "Catalog pricing / service categories incomplete or require adjustment.",
];

export function formatInr(v: number): string {
  const num = Number(v || 0);
  const abs = Math.abs(num);
  return `${num < 0 ? "-" : ""}₹${abs.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export function formatPartnerTrack(track?: string): string {
  const t = String(track || "independent").toLowerCase();
  if (t === "franchise_collab") return "Collab Store";
  if (t === "regional_chain") return "Regional Chain";
  return "Independent";
}

export function formatGstModeLabel(gstType?: string): string {
  const g = String(gstType || "unregistered").toLowerCase();
  if (g === "regular") return "GSTIN 18% · 0.5% TCS";
  return "Unreg <₹20L · 0%";
}


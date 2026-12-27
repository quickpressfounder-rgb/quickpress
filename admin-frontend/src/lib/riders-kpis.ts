import {
  AlertTriangle,
  Bike,
  ClipboardCheck,
  IndianRupee,
  Route,
  TrendingUp,
} from "lucide-react";

export type RidersKpiKey =
  | "total_riders"
  | "rider_trips_completed"
  | "rider_lifetime_payout"
  | "rider_today_earnings"
  | "rider_requests_queue"
  | "rider_cod_sla_compliance";

export interface RidersKpiMeta {
  key: RidersKpiKey;
  label: string;
  shortLabel: string;
  description: string;
  icon: typeof Bike;
  isCount?: boolean;
}

export const RIDERS_KPI_LIST: RidersKpiMeta[] = [
  {
    key: "total_riders",
    label: "Total Fleet & Store Riders",
    shortLabel: "Fleet Roster",
    description: "QuickPress Captains & Partner Own-Fleet Store Staff across active, online & pending",
    icon: Bike,
    isCount: true,
  },
  {
    key: "rider_trips_completed",
    label: "Trips & Delivery Volume",
    shortLabel: "Trips Covered",
    description: "Reconciled completed deliveries, pickup/drop legs & total distance covered",
    icon: Route,
    isCount: true,
  },
  {
    key: "rider_lifetime_payout",
    label: "Lifetime Rider Net Payout",
    shortLabel: "Lifetime Payout",
    description: "Captain earnings, settled bank payouts vs pending balance (Own-Fleet ₹0)",
    icon: IndianRupee,
    isCount: false,
  },
  {
    key: "rider_today_earnings",
    label: "Today's Earnings & COD Float",
    shortLabel: "Today & COD Float",
    description: "IST Today trips, captain payouts & current COD cash-in-hand custody",
    icon: TrendingUp,
    isCount: false,
  },
  {
    key: "rider_requests_queue",
    label: "Approvals & Request Box",
    shortLabel: "Requests & History",
    description: "Onboarding KYC, locked plate/bank change requests, Own-Fleet additions & audit log",
    icon: ClipboardCheck,
    isCount: true,
  },
  {
    key: "rider_cod_sla_compliance",
    label: "COD Limit, Tickets & SLA Watch",
    shortLabel: "COD & SLA Watch",
    description: "COD limit breaches, open support tickets, suspended/blocked & SLA deductions",
    icon: AlertTriangle,
    isCount: true,
  },
];

export const VALID_RIDERS_KPI_KEYS = new Set<string>(RIDERS_KPI_LIST.map((k) => k.key));

export const RIDER_REJECTION_PRESETS = [
  { id: "dl_invalid", label: "Driving License (DL) Invalid, Expired or Unclear", docId: "dl" },
  { id: "rc_invalid", label: "Vehicle RC Details Mismatch or Blurry Document", docId: "rc" },
  { id: "aadhaar_blurry", label: "Aadhaar Card Photo or Details Unreadable", docId: "aadhaar" },
  { id: "pan_invalid", label: "PAN Card Verification Failed", docId: "pan" },
  { id: "bank_mismatch", label: "Bank Account Passbook / Cheque Details Mismatch", docId: "bank" },
  { id: "selfie_mismatch", label: "Live Profile Selfie Does Not Match ID Proof", docId: "selfie" },
  { id: "agreement_missing", label: "Captain Agreement & E-Signature Missing / Incomplete", docId: "agreement" },
  { id: "custom", label: "Other Administrative / Regulatory Reason (Custom Note)", docId: "" },
];

export const REJECTABLE_RIDER_DOCS = [
  { id: "dl", label: "Driving License (DL)" },
  { id: "rc", label: "Vehicle RC Certificate" },
  { id: "aadhaar", label: "Aadhaar Card" },
  { id: "pan", label: "PAN Card" },
  { id: "bank", label: "Bank Passbook / Cheque" },
  { id: "selfie", label: "Live Profile Selfie Photo" },
  { id: "agreement", label: "Captain Agreement & Signature" },
];

export function formatRiderInr(v: number): string {
  const num = Number(v || 0);
  const abs = Math.abs(num);
  return `${num < 0 ? "-" : ""}₹${abs.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export function formatRiderFleetType(riderType?: string): string {
  return String(riderType || "").toLowerCase() === "partner_own_fleet"
    ? "Partner Own Fleet"
    : "QuickPress Captain";
}

export function formatRiderLiveState(liveState?: string): string {
  const s = String(liveState || "Offline");
  if (s === "On delivery") return "On Delivery";
  if (s === "Online") return "Online";
  return "Offline";
}


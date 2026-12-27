import {
  CalendarClock,
  CreditCard,
  IndianRupee,
  Package,
  TrendingUp,
  Wallet,
} from "lucide-react";

export type DeliveryKitsKpiKey =
  | "total_kits"
  | "emi_vs_full"
  | "weekly_emi_due"
  | "total_kit_amount"
  | "total_received"
  | "total_receivable";

export interface DeliveryKitsKpiMeta {
  key: DeliveryKitsKpiKey;
  label: string;
  shortLabel: string;
  description: string;
  icon: typeof Package;
  isCount?: boolean;
}

export const DELIVERY_KITS_KPI_LIST: DeliveryKitsKpiMeta[] = [
  {
    key: "total_kits",
    label: "Riders With Delivery Kit",
    shortLabel: "Total Kit Riders",
    description: "Total kit orders placed by captains across EMI & Full Payment plans",
    icon: Package,
    isCount: true,
  },
  {
    key: "emi_vs_full",
    label: "EMI vs Full Payment Split",
    shortLabel: "EMI vs Full Buyers",
    description: "Split between captains paying weekly EMI installments vs one-time Full Payment",
    icon: CreditCard,
    isCount: true,
  },
  {
    key: "weekly_emi_due",
    label: "This Week EMI Collectible",
    shortLabel: "This Week EMI Due",
    description: "Weekly installment recovery due in the active IST Monday–Sunday window",
    icon: CalendarClock,
    isCount: false,
  },
  {
    key: "total_kit_amount",
    label: "Total Kit Billed Value",
    shortLabel: "Total Kit Amount",
    description: "Cumulative billed value across Standard & Pro Captain Delivery Kits",
    icon: IndianRupee,
    isCount: false,
  },
  {
    key: "total_received",
    label: "Total Amount Received",
    shortLabel: "Total Received",
    description: "Cash received via Full Payments, EMI down-payments & weekly installments",
    icon: TrendingUp,
    isCount: false,
  },
  {
    key: "total_receivable",
    label: "Pending Kit Receivable",
    shortLabel: "Total Receivable",
    description: "Remaining unpaid EMI balance pending recovery from captains",
    icon: Wallet,
    isCount: false,
  },
];

export const VALID_DELIVERY_KITS_KPI_KEYS = new Set<string>(
  DELIVERY_KITS_KPI_LIST.map((k) => k.key)
);

export const KIT_FULFILLMENT_STATUSES = [
  { value: "PENDING_DISPATCH", label: "Pending Dispatch" },
  { value: "PACKED", label: "Packed / Ready" },
  { value: "DISPATCHED", label: "Dispatched / Transit" },
  { value: "DELIVERED", label: "Delivered / Handed Over" },
  { value: "CANCELLED", label: "Cancelled" },
] as const;

export function formatKitInr(v: number): string {
  const num = Number(v || 0);
  const abs = Math.abs(num);
  return `${num < 0 ? "-" : ""}₹${abs.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export function formatKitStatusLabel(st?: string): string {
  const clean = String(st || "PENDING_DISPATCH").toUpperCase();
  if (clean === "PENDING_DISPATCH") return "Pending Dispatch";
  if (clean === "PACKED") return "Packed / Ready";
  if (clean === "DISPATCHED") return "Dispatched";
  if (clean === "DELIVERED" || clean === "TEST_APPROVED") return "Delivered";
  if (clean === "CANCELLED") return "Cancelled";
  return clean.replace(/_/g, " ");
}

export async function copyTextSafely(text: string): Promise<boolean> {
  if (!text.trim()) return false;
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fallback below */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function openDirectWhatsApp(phone: string, text: string): boolean {
  const digits = String(phone || "").replace(/\D/g, "");
  const clean10 = digits.length >= 10 ? digits.slice(-10) : digits;
  if (clean10.length < 10) return false;
  const url = `https://wa.me/91${clean10}?text=${encodeURIComponent(text)}`;
  window.open(url, "_blank", "noopener,noreferrer");
  return true;
}


import {
  Crown,
  IndianRupee,
  RefreshCw,
  ShieldAlert,
  UserPlus,
  Users,
} from "lucide-react";

export type CustomersKpiKey =
  | "total_customers"
  | "today_customers"
  | "vip_customers"
  | "repeat_customers"
  | "customer_gmv"
  | "blocked_suspended";

export interface CustomersKpiMeta {
  key: CustomersKpiKey;
  label: string;
  shortLabel: string;
  icon: typeof Users;
  isCount: boolean;
}

export const CUSTOMERS_KPI_LIST: CustomersKpiMeta[] = [
  {
    key: "total_customers",
    label: "Total Customer Accounts",
    shortLabel: "Total Customers",
    icon: Users,
    isCount: true,
  },
  {
    key: "today_customers",
    label: "Today Signups & Active",
    shortLabel: "Today Signups",
    icon: UserPlus,
    isCount: true,
  },
  {
    key: "vip_customers",
    label: "VIP & Quick+ Members",
    shortLabel: "VIP Customers",
    icon: Crown,
    isCount: true,
  },
  {
    key: "repeat_customers",
    label: "Repeat Buyers (2+)",
    shortLabel: "Repeat Buyers",
    icon: RefreshCw,
    isCount: true,
  },
  {
    key: "customer_gmv",
    label: "Customer Lifetime GMV",
    shortLabel: "Total GMV",
    icon: IndianRupee,
    isCount: false,
  },
  {
    key: "blocked_suspended",
    label: "Suspended, Blocked & Dormant",
    shortLabel: "Risk & Suspended",
    icon: ShieldAlert,
    isCount: true,
  },
];

export const VALID_CUSTOMERS_KPI_KEYS = new Set<string>(
  CUSTOMERS_KPI_LIST.map((k) => k.key)
);

export function formatCustDateTime(ts?: string): string {
  if (!ts) return "—";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts).slice(0, 16).replace("T", " ");
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function toCustomerTelUri(rawPhone?: string): string | null {
  const clean = String(rawPhone || "").replace(/[^\d+]/g, "");
  return clean.length >= 7 ? `tel:${clean}` : null;
}

export function toCustomerWaUrl(rawPhone?: string, prefill?: string): string | null {
  const digits = String(rawPhone || "").replace(/\D/g, "");
  if (digits.length < 10) return null;
  const intl = digits.length === 10 ? `91${digits}` : digits;
  const msg = prefill ? `?text=${encodeURIComponent(prefill)}` : "";
  return `https://wa.me/${intl}${msg}`;
}

export function downloadCustomerFullHistoryBundle(historyData: Record<string, any>) {
  const prof = historyData["profile"] || {};
  const ov = historyData["overview"] || {};
  const orders: any[] = historyData["orders"] || [];
  const walletLedger: any[] = historyData["wallet"]?.ledger || [];
  const loyaltyLedger: any[] = historyData["loyalty"]?.ledger || [];
  const refunds: any[] = historyData["refunds"] || [];
  const notices: any[] = historyData["notices"] || [];
  const comms: any[] = historyData["communications"] || [];
  const addresses: any[] = historyData["addresses"] || [];

  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines: string[] = [
    ["SECTION", "FIELD_1", "FIELD_2", "FIELD_3", "FIELD_4", "FIELD_5", "FIELD_6"].join(","),
    ["PROFILE", prof["id"], prof["name"], prof["phone"], prof["email"], prof["city"], prof["status"]].map(esc).join(","),
    ["OVERVIEW", `Total Orders: ${ov["totalOrders"] ?? 0}`, `Total Spend: ${ov["totalSpent"] ?? 0}`, `Discounts Claimed: ${ov["totalDiscountClaimed"] ?? 0}`, `Wallet Balance: ${ov["walletBalance"] ?? 0}`, `Loyalty Pts: ${ov["loyaltyPoints"] ?? 0}`, `Refunded: ${ov["totalRefunded"] ?? 0}`].map(esc).join(","),
    ...addresses.map((a) => ["ADDRESS", a["type"], a["fullAddress"], a["city"], a["pincode"], a["landmark"], a["isDefault"] ? "Default" : ""].map(esc).join(",")),
    ...orders.map((o) => ["ORDER", o["code"] || o["id"], o["placedOn"], o["service"], o["partner"], o["total"] || o["amount"], `${o["status"]} | Discount ${o["discount"] ?? 0}`].map(esc).join(",")),
    ...walletLedger.map((w) => ["WALLET", w["createdAt"], w["type"], w["amount"], w["balanceAfter"], w["reason"], w["status"]].map(esc).join(",")),
    ...loyaltyLedger.map((l) => ["LOYALTY", l["createdAt"], l["action"], l["points"], l["newPoints"], l["reason"], l["actor"]].map(esc).join(",")),
    ...refunds.map((r) => ["REFUND", r["refundNumber"] || r["id"], r["orderId"], r["amount"], r["method"], r["status"], r["reason"]].map(esc).join(",")),
    ...notices.map((n) => ["NOTICE", n["createdAt"], n["severity"], n["title"], n["message"], n["author"], ""].map(esc).join(",")),
    ...comms.map((c) => ["MESSAGE", c["createdAt"], c["channel"], c["title"], c["message"], c["deliveryStatus"], c["sentBy"]].map(esc).join(",")),
  ];

  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const safeName = String(prof["name"] || "customer").replace(/\s+/g, "_");
  a.href = url;
  a.download = `QuickPress_${safeName}_Full_History_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}


import {
  BadgePercent,
  Banknote,
  Building2,
  CalendarCheck2,
  Coins,
  Gift,
  IndianRupee,
  Landmark,
  Layers,
  Receipt,
  RotateCcw,
  ShoppingBag,
  Tag,
  TrendingUp,
  Truck,
  Users,
  Vault,
} from "lucide-react";
import type { FinanceKpiKey } from "@/api/finance-v2";

// Exact 18 KPI cards arranged as 3 symmetric rows of 6 (6-6-6 grid on wide viewports, 3-3 on medium)
export const KPI_LIST: Array<{
  key: FinanceKpiKey;
  label: string;
  icon: any;
  isCount?: boolean;
}> = [
  // Row 1: Revenue, Gross vs Net Profit, Cash & Orders
  { key: "revenue", label: "Total Revenue", icon: IndianRupee },
  { key: "profit", label: "Gross Profit", icon: TrendingUp },
  { key: "net_profit", label: "Net Profit", icon: Coins },
  { key: "received", label: "Total Received", icon: Banknote },
  { key: "orders", label: "Total Orders", icon: ShoppingBag, isCount: true },
  { key: "cash_bank", label: "Cash & Bank", icon: Landmark },
  // Row 2: Payables, Matured Today, Tax, Vault & Refunds
  { key: "partner_payout", label: "Partner Payout", icon: Building2 },
  { key: "rider_payout", label: "Rider Payout", icon: Truck },
  { key: "today_payouts", label: "Today Payouts Due", icon: CalendarCheck2 },
  { key: "tax", label: "Total Tax", icon: Receipt },
  { key: "cod_vault", label: "COD Vault Pending", icon: Vault },
  { key: "refund", label: "Total Refund", icon: RotateCcw },
  // Row 3: Membership P&L, Discounts Breakdown & Referrals
  { key: "membership", label: "Membership P&L", icon: Users },
  { key: "discount", label: "Total Discounts", icon: BadgePercent },
  { key: "coupon", label: "Coupon Discount", icon: Tag },
  { key: "extra_discount", label: "Extra Discount", icon: BadgePercent },
  { key: "other_discount", label: "Other Disc & Subsidies", icon: Layers },
  { key: "refer", label: "Total Refer", icon: Gift },
];

export function formatInr(n: number | undefined): string {
  const val = Number(n || 0);
  const abs = Math.abs(val).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  return val < 0 ? `-₹${abs}` : `₹${abs}`;
}

export function formatExactInr(n: number | undefined): string {
  const val = Number(n || 0);
  const abs = Math.abs(val).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return val < 0 ? `-₹${abs}` : `₹${abs}`;
}

export function downloadFinanceCsv(
  fileName: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
) {
  if (!rows.length) return;
  const csvLines = [
    headers.map((h) => `"${String(h).replace(/"/g, '""')}"`).join(","),
    ...rows.map((row) =>
      row
        .map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`)
        .join(",")
    ),
  ];
  const blob = new Blob([csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

import {
  Banknote,
  Building2,
  Coins,
  Landmark,
  Receipt,
  RotateCcw,
  ShoppingBag,
  TrendingUp,
  Truck,
} from "lucide-react";

export type DashboardKpiKey =
  | "revenue"
  | "profit"
  | "net_profit"
  | "received"
  | "cash_bank"
  | "orders"
  | "fleet_stores"
  | "payouts"
  | "tax"
  | "refund";

export interface DashboardKpiMeta {
  key: DashboardKpiKey;
  label: string;
  shortLabel: string;
  description: string;
  icon: any;
  isCount?: boolean;
}

export const DASHBOARD_KPI_LIST: DashboardKpiMeta[] = [
  {
    key: "revenue",
    label: "Realized Revenue (GMV)",
    shortLabel: "Revenue",
    description: "Paid non-cancelled order revenue & verified Quick+ memberships",
    icon: Coins,
  },
  {
    key: "net_profit",
    label: "Net Business Profit",
    shortLabel: "Net Profit",
    description: "Bottom-line margin after payouts, coupons, extra/other discounts, referrals, PG fees & opex",
    icon: TrendingUp,
  },
  {
    key: "profit",
    label: "Gross Operating Profit",
    shortLabel: "Gross Profit",
    description: "Core order take + membership revenue ex-GST before promo & opex deductions",
    icon: TrendingUp,
  },
  {
    key: "received",
    label: "Total Money Received",
    shortLabel: "Received",
    description: "Actual cash, UPI/Razorpay gateway & wallet inflows collected",
    icon: Banknote,
  },
  {
    key: "cash_bank",
    label: "Cash & Bank Liquidity",
    shortLabel: "Cash & Bank",
    description: "Corporate bank accounts, gateway escrow & fleet cash float in hand",
    icon: Landmark,
  },
  {
    key: "orders",
    label: "Orders & Fulfillment",
    shortLabel: "Orders",
    description: "Scoped order throughput across live, delivered & cancelled states",
    icon: ShoppingBag,
    isCount: true,
  },
  {
    key: "fleet_stores",
    label: "Captains & Stores Ready",
    shortLabel: "Fleet & Stores",
    description: "Live captain availability, active vehicles & laundromat hubs",
    icon: Truck,
    isCount: true,
  },
  {
    key: "payouts",
    label: "Partner & Captain Payouts",
    shortLabel: "Payouts",
    description: "Store partner & delivery pilot earnings settled vs pending",
    icon: Building2,
  },
  {
    key: "tax",
    label: "GST, TCS & TDS Liability",
    shortLabel: "GST & Tax",
    description: "Output GST split, Sec 52 TCS, Sec 194-O TDS & paid challans",
    icon: Receipt,
  },
  {
    key: "refund",
    label: "Paid Refunds & Discounts",
    shortLabel: "Refunds",
    description: "Completed customer refunds, promo vouchers & discount burn",
    icon: RotateCcw,
  },
];

export const VALID_DASHBOARD_KPI_KEYS = new Set<string>(
  DASHBOARD_KPI_LIST.map((k) => k.key)
);


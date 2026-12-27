import {
  Activity,
  AlertTriangle,
  Banknote,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Truck,
  Users,
} from "lucide-react";

export type CrmKpiKey =
  | "accounts"
  | "territory_gmv"
  | "net_margin"
  | "active_fleet"
  | "churn_risk"
  | "refund_disputes"
  | "pending_kyc"
  | "cod_exposure";

export interface CrmKpiMeta {
  key: CrmKpiKey;
  label: string;
  shortLabel: string;
  description: string;
  icon: any;
  isCount?: boolean;
}

export const CRM_KPI_LIST: CrmKpiMeta[] = [
  {
    key: "accounts",
    label: "Total Managed Accounts",
    shortLabel: "Accounts",
    description: "Customers, Partner Stores & Captains across selected territory & status",
    icon: Users,
    isCount: true,
  },
  {
    key: "territory_gmv",
    label: "Reconciled Territory GMV",
    shortLabel: "Territory GMV",
    description: "Paid non-cancelled order GMV synced directly with Finance Engine",
    icon: TrendingUp,
  },
  {
    key: "net_margin",
    label: "Net Territory Contribution",
    shortLabel: "Net Margin",
    description: "Platform commission & fee net of subsidies, promos & opex",
    icon: Activity,
  },
  {
    key: "active_fleet",
    label: "Live Fleet & Store Readiness",
    shortLabel: "Fleet & Stores",
    description: "Online captains, delivery runs, and open partner hubs",
    icon: Truck,
    isCount: true,
  },
  {
    key: "churn_risk",
    label: "At-Risk & Churn Queue",
    shortLabel: "Churn Risk",
    description: "Customers dormant >= 14 days or zero-order signups for win-back",
    icon: AlertTriangle,
    isCount: true,
  },
  {
    key: "refund_disputes",
    label: "Refunds, Tickets & Escalations",
    shortLabel: "Refunds & Disputes",
    description: "Paid refunds, open support tickets & low mutual ratings",
    icon: ShieldAlert,
  },
  {
    key: "pending_kyc",
    label: "Onboarding & KYC Queue",
    shortLabel: "Pending KYC",
    description: "Partner stores & captains pending KYC, PAN/Bank, NOC or dryer check",
    icon: ShieldCheck,
    isCount: true,
  },
  {
    key: "cod_exposure",
    label: "COD Float & Wallet Exposure",
    shortLabel: "COD & Wallets",
    description: "Captain cash-in-hand + pending settlements + customer wallets",
    icon: Banknote,
  },
];

export const VALID_CRM_KPI_KEYS = new Set<string>(CRM_KPI_LIST.map((k) => k.key));


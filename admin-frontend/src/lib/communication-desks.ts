import {
  Bell,
  Building2,
  CheckCircle2,
  Mail,
  MessageSquare,
  Send,
  Truck,
  Users,
} from "lucide-react";

export type CommunicationRoleKey = "customer" | "partner" | "rider";

export type CommunicationKpiKey =
  | "today_sent"
  | "push_messages"
  | "wa_sms_messages"
  | "email_messages"
  | "delivery_health"
  | "reachable_profiles";

export interface CommunicationRoleMeta {
  key: CommunicationRoleKey;
  label: string;
  shortLabel: string;
  recipientNoun: string;
  to: `/notifications/${CommunicationRoleKey}`;
  icon: typeof Users;
  segmentOptions: Array<{ value: string; label: string }>;
}

export const COMMUNICATION_DESKS: CommunicationRoleMeta[] = [
  {
    key: "customer",
    label: "Customer Messaging & Email",
    shortLabel: "Customers",
    recipientNoun: "Customer",
    to: "/notifications/customer",
    icon: Users,
    segmentOptions: [
      { value: "all", label: "All Customers" },
      { value: "first_time", label: "First-Time (1 Order)" },
      { value: "zero_orders", label: "Zero-Order Signups" },
      { value: "repeat_customers", label: "Repeat (2+ Orders)" },
      { value: "vip", label: "VIP Members" },
      { value: "dormant", label: "Dormant (30d+)" },
    ],
  },
  {
    key: "partner",
    label: "Partner Messaging & Email",
    shortLabel: "Partners",
    recipientNoun: "Partner",
    to: "/notifications/partner",
    icon: Building2,
    segmentOptions: [
      { value: "all", label: "All Partners" },
      { value: "active", label: "Active Stores" },
      { value: "pending_kyc", label: "Pending KYC" },
      { value: "own_fleet", label: "Own Fleet Stores" },
      { value: "qp_fleet", label: "QuickPress Fleet" },
    ],
  },
  {
    key: "rider",
    label: "Rider Messaging & Email",
    shortLabel: "Riders",
    recipientNoun: "Rider",
    to: "/notifications/rider",
    icon: Truck,
    segmentOptions: [
      { value: "all", label: "All Riders" },
      { value: "active", label: "Active Duty" },
      { value: "online", label: "Online Now" },
      { value: "captain", label: "QuickPress Captains" },
      { value: "own_fleet", label: "Own-Fleet Staff" },
      { value: "pending_kyc", label: "Pending KYC" },
      { value: "cod_alert", label: "COD Cash Float > ₹0" },
    ],
  },
];

export const VALID_COMMUNICATION_ROLES = new Set<string>([
  "customer",
  "partner",
  "rider",
]);

export function getCommunicationRoleMeta(raw?: string): CommunicationRoleMeta {
  const low = String(raw || "customer").toLowerCase();
  const normalized = low === "fleet" ? "rider" : low;
  return (
    COMMUNICATION_DESKS.find((d) => d.key === normalized) ||
    COMMUNICATION_DESKS[0]!
  );
}

export const COMMUNICATION_KPI_LIST: Array<{
  key: CommunicationKpiKey;
  label: string;
  shortLabel: string;
  icon: typeof Send;
  isCount: boolean;
}> = [
  { key: "today_sent", label: "Today Sent", shortLabel: "Today Sent", icon: Send, isCount: true },
  { key: "push_messages", label: "Push Alerts", shortLabel: "Push Alerts", icon: Bell, isCount: true },
  { key: "wa_sms_messages", label: "WhatsApp & SMS", shortLabel: "WA / SMS", icon: MessageSquare, isCount: true },
  { key: "email_messages", label: "Emails Sent", shortLabel: "Emails Sent", icon: Mail, isCount: true },
  { key: "delivery_health", label: "Delivery Health", shortLabel: "Delivery Rate", icon: CheckCircle2, isCount: false },
  { key: "reachable_profiles", label: "Verified Profiles", shortLabel: "Reachable", icon: Users, isCount: true },
];


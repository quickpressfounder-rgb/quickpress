import {
  Activity,
  AlertTriangle,
  Banknote,
  CheckCircle2,
  IndianRupee,
  RotateCcw,
  ShoppingBag,
  XCircle,
} from "lucide-react";

import type { AdminOrder } from "../api/orders";

export type OrdersKpiKey =
  | "total_orders"
  | "gross_gmv"
  | "delivered"
  | "in_flight"
  | "sla_watch"
  | "cod_pending"
  | "cancelled"
  | "refunds";

export interface OrdersKpiMeta {
  key: OrdersKpiKey;
  label: string;
  shortLabel: string;
  description: string;
  icon: any;
  isCount?: boolean;
}

export const ORDERS_KPI_LIST: OrdersKpiMeta[] = [
  {
    key: "total_orders",
    label: "Total Platform Orders",
    shortLabel: "All Orders",
    description: "Complete non-synthetic order book in current filter scope",
    icon: ShoppingBag,
    isCount: true,
  },
  {
    key: "gross_gmv",
    label: "Realized Sales GMV",
    shortLabel: "Sales GMV",
    description: "Non-cancelled, paid/COD-realized order value & AOV",
    icon: IndianRupee,
  },
  {
    key: "delivered",
    label: "Delivered Fulfillment",
    shortLabel: "Delivered",
    description: "Completed doorstep deliveries & fulfillment completion %",
    icon: CheckCircle2,
    isCount: true,
  },
  {
    key: "in_flight",
    label: "In-Flight Pipeline",
    shortLabel: "In-Flight",
    description: "Live orders in pickup, store wash/ironing & delivery dispatch",
    icon: Activity,
    isCount: true,
  },
  {
    key: "sla_watch",
    label: "SLA & Stuck Radar",
    shortLabel: "SLA Radar",
    description: "Pending acceptance >5m, unassigned rider, reassignment, custody or defect alert",
    icon: AlertTriangle,
    isCount: true,
  },
  {
    key: "cod_pending",
    label: "COD Unpaid Exposure",
    shortLabel: "COD Pending",
    description: "Active or delivered COD orders awaiting payment confirmation",
    icon: Banknote,
  },
  {
    key: "cancelled",
    label: "Cancelled Orders",
    shortLabel: "Cancelled",
    description: "Orders cancelled by customer, store timeout, or no-rider",
    icon: XCircle,
    isCount: true,
  },
  {
    key: "refunds",
    label: "Refund Cases",
    shortLabel: "Refunds",
    description: "Approved credit-note & gateway refunds across territory",
    icon: RotateCcw,
  },
];

export const VALID_ORDERS_KPI_KEYS = new Set<string>(ORDERS_KPI_LIST.map((k) => k.key));

export const PIPELINE_STAGES = [
  { id: 1, label: "Order Created" },
  { id: 2, label: "Partner Accepted" },
  { id: 3, label: "Ride 1 (Pickup)" },
  { id: 4, label: "Picked Up" },
  { id: 5, label: "Processing (Wash)" },
  { id: 6, label: "Order Ready" },
  { id: 7, label: "Ride 2 (Delivery)" },
  { id: 8, label: "Out for Delivery" },
  { id: 9, label: "Delivered" },
  { id: 10, label: "Cancelled" },
  { id: 11, label: "Refunded" },
] as const;

export function parseOrderAmount(totalStr?: string | number): number {
  if (typeof totalStr === "number") return Number.isFinite(totalStr) ? totalStr : 0;
  if (!totalStr) return 0;
  const clean = String(totalStr).replace(/[^0-9.-]/g, "");
  const parsed = parseFloat(clean);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function isOrderRefunded(o: AdminOrder): boolean {
  const refSt = String(o.refundStatus || "").trim().toLowerCase();
  const rawSt = String(o.rawStatus || o.status || "").trim().toLowerCase();
  return (
    Boolean(o.financials?.isRefunded) ||
    o.status === "Refunded" ||
    rawSt === "refunded" ||
    o.payment === "Refunded" ||
    refSt.includes("refund") ||
    (typeof o.refundAmount === "number" && o.refundAmount > 0)
  );
}

export function getOrderStageId(orderOrStatus?: AdminOrder | string): number {
  if (!orderOrStatus) return 1;
  if (typeof orderOrStatus !== "string") {
    const o = orderOrStatus;
    if (isOrderRefunded(o)) return 11;
    const rawLower = String(o.rawStatus || o.status || "").toLowerCase().trim();
    if (["cancelled", "canceled", "rejected", "no_rider_found"].includes(rawLower)) return 10;
    return getOrderStageId(o.rawStatus || o.status);
  }

  const s = orderOrStatus.toLowerCase().trim();
  if (s === "refunded" || s.includes("refund")) return 11;
  if (s === "cancelled" || s === "canceled" || s === "rejected" || s === "no_rider_found" || s.includes("cancel")) return 10;
  if (s === "delivered" || s === "delivery_otp_verified") return 9;
  if (
    s === "out_for_delivery" ||
    s === "out for delivery" ||
    s === "dispatch_otp_verified" ||
    s === "arrived_at_customer" ||
    s === "delivery_otp_pending"
  ) {
    return 8;
  }
  if (
    s === "delivery_rider_assigning" ||
    s === "delivery_rider_assigned" ||
    s === "delivery_rider_accepted" ||
    s === "delivery_rider_reassigning" ||
    s === "delivery_reassignment_required" ||
    s === "delivery_failed" ||
    s === "delivery_rider_2_assigned" ||
    s === "handover_rider_assigned" ||
    s === "handover_otp_pending" ||
    s === "dispatch_otp_pending" ||
    s === "delivery assigned" ||
    (s.includes("delivery") &&
      (s.includes("assign") || s.includes("accept") || s.includes("reassign") || s.includes("fail")))
  ) {
    return 7;
  }
  if (
    s === "ready_for_delivery" ||
    s === "ready-for-delivery" ||
    s === "ready for delivery" ||
    s === "ready" ||
    s === "processing_completed" ||
    s === "completed"
  ) {
    return 6;
  }
  if (
    s === "processing" ||
    s === "processing_started" ||
    s === "in_wash" ||
    s === "washing" ||
    s === "dry_cleaning" ||
    s === "ironing" ||
    s === "sorting" ||
    s === "drying" ||
    s === "quality_check" ||
    s === "packed" ||
    s === "store_processing" ||
    s.includes("processing") ||
    s.includes("wash") ||
    s.includes("iron") ||
    s.includes("cleaning")
  ) {
    return 5;
  }
  if (
    s === "picked_up" ||
    s === "picked up" ||
    s === "pickup_otp_verified" ||
    s === "pickup_confirmed" ||
    s === "in_transit_to_store" ||
    s === "at_partner" ||
    s === "at_store" ||
    s === "dropped_at_partner" ||
    s === "arrived_store" ||
    s === "store_drop_confirmed" ||
    s.includes("picked_up") ||
    s.includes("at_partner") ||
    s.includes("at_store") ||
    s.includes("store_drop")
  ) {
    return 4;
  }
  if (
    s === "rider_searching" ||
    s === "pickup_rider_assigning" ||
    s === "rider_pickup_assigning" ||
    s === "pickup_assigning" ||
    s === "pickup_rider_assigned" ||
    s === "rider_assigned" ||
    s === "pickup assigned" ||
    s === "pickup_rider_accepted" ||
    s === "rider_accepted" ||
    s === "arrived_pickup" ||
    s === "pickup_otp_pending" ||
    (s.includes("pickup") && (s.includes("assign") || s.includes("accept") || s.includes("arrived") || s.includes("otp")))
  ) {
    return 3;
  }
  if (s === "partner_accepted" || s === "accepted" || s === "store_accepted" || s.includes("partner_accept")) {
    return 2;
  }
  return 1;
}

const CANONICAL_ORDER_STATUS_MAP: Record<string, string> = {
  pending: "pending_partner_acceptance",
  placed: "placed",
  pending_partner_acceptance: "pending_partner_acceptance",
  accepted: "partner_accepted",
  partner_accepted: "partner_accepted",
  "pickup assigned": "pickup_rider_assigned",
  pickup_rider_assigned: "pickup_rider_assigned",
  rider_assigned: "pickup_rider_assigned",
  "picked up": "picked_up",
  picked_up: "picked_up",
  at_partner: "at_partner",
  at_store: "at_partner",
  store_drop_confirmed: "store_drop_confirmed",
  processing: "processing",
  in_wash: "processing",
  "ready for delivery": "ready_for_delivery",
  ready_for_delivery: "ready_for_delivery",
  ready: "ready_for_delivery",
  processing_completed: "ready_for_delivery",
  completed: "ready_for_delivery",
  "delivery assigned": "ready_for_delivery",
  delivery_rider_assigned: "ready_for_delivery",
  delivery_rider_reassigning: "ready_for_delivery",
  delivery_reassignment_required: "ready_for_delivery",
  dispatch_otp_pending: "ready_for_delivery",
  "out for delivery": "out_for_delivery",
  out_for_delivery: "out_for_delivery",
  delivery_otp_pending: "delivery_otp_pending",
  delivered: "delivered",
  cancelled: "cancelled",
};

export function toCanonicalOrderStatus(status?: string): string {
  const key = String(status || "").toLowerCase().trim();
  return CANONICAL_ORDER_STATUS_MAP[key] || key || "out_for_delivery";
}

export function parseOrderDate(dateStr?: string): Date | null {
  if (!dateStr) return null;
  const clean = dateStr.trim();
  if (!clean) return null;
  const lower = clean.toLowerCase();
  const now = new Date();
  if (lower.includes("today") || lower.includes("min") || lower.includes("hour") || lower.includes("just")) {
    return now;
  }
  if (lower.includes("yesterday")) {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    return y;
  }
  const d = new Date(clean.includes("T") ? clean : clean.length === 10 ? `${clean}T00:00:00` : clean);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function toLocalYmd(dateStr?: string): string {
  const d = parseOrderDate(dateStr);
  if (d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  return (dateStr || "").slice(0, 10);
}

export function matchesOrderDateRange(
  dateStr: string | undefined,
  range: "today" | "yesterday" | "7d" | "30d" | "this_month" | "all"
): boolean {
  if (range === "all") return true;
  if (!dateStr) return false;
  const clean = dateStr.trim();
  if (!clean) return false;
  const lower = clean.toLowerCase();
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const endOfToday = startOfToday + 86400000;
  const startOfYesterday = startOfToday - 86400000;

  if (lower.includes("today") || lower.includes("min") || lower.includes("hour") || lower.includes("just")) {
    return range === "today" || range === "7d" || range === "30d" || range === "this_month";
  }
  if (lower.includes("yesterday")) {
    return range === "yesterday" || range === "7d" || range === "30d" || range === "this_month";
  }
  const d = new Date(clean.includes("T") ? clean : clean.length === 10 ? `${clean}T00:00:00` : clean);
  if (Number.isNaN(d.getTime())) return false;
  const orderTime = d.getTime();
  if (range === "today") return orderTime >= startOfToday && orderTime < endOfToday;
  if (range === "yesterday") return orderTime >= startOfYesterday && orderTime < startOfToday;
  if (range === "7d") return orderTime >= startOfToday - 7 * 86400000;
  if (range === "30d") return orderTime >= startOfToday - 30 * 86400000;
  if (range === "this_month") {
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  }
  return true;
}

export function matchesOrderService(serviceName: string | undefined, filter: string): boolean {
  if (filter === "all") return true;
  const s = (serviceName || "").toLowerCase();
  const f = filter.toLowerCase();
  if (f === "wash") return s.includes("wash") || s.includes("fold") || s.includes("laundry");
  if (f === "dry") return s.includes("dry");
  if (f === "iron") return s.includes("iron") || s.includes("steam") || s.includes("press");
  if (f === "shoe") return s.includes("shoe") || s.includes("sneaker");
  return s.includes(f);
}

export function computeClientSlaFlags(o: AdminOrder): {
  isSlaAtRisk: boolean;
  needsRider: boolean;
  codPending: boolean;
  reason: string;
} {
  const stageId = getOrderStageId(o);
  const rawSt = String(o.rawStatus || "").toLowerCase();
  const isOwnFleet = Boolean(o.financials?.usesOwnRiders);
  const unassigned = (!o.rider || o.rider === "Unassigned") && !isOwnFleet;
  const isReassigning =
    rawSt === "delivery_rider_reassigning" || rawSt === "delivery_reassignment_required";
  const needsRider =
    stageId >= 1 &&
    stageId <= 8 &&
    (isReassigning || stageId === 1 || stageId === 2 || ((stageId === 3 || stageId === 7) && unassigned));
  const codPending =
    o.payment === "COD" &&
    !Boolean(o.paymentReceived || o.financials?.paymentReceived) &&
    stageId !== 10 &&
    stageId !== 11;
  const codOverdue = codPending && (stageId === 8 || stageId === 9);
  const hasDefect = Boolean(o.hasDefectsReported);
  const hasSlaFlag = Boolean(o.slaBreached);

  const reasons: string[] = [];
  if (isReassigning) reasons.push("Rider reassignment");
  else if (stageId === 1) reasons.push("Awaiting store accept");
  else if (needsRider) reasons.push("Unassigned pilot");
  if (codOverdue) reasons.push("COD unpaid");
  if (hasDefect) reasons.push("Defect alert");
  if (hasSlaFlag) reasons.push("SLA breached");

  return {
    isSlaAtRisk: reasons.length > 0,
    needsRider,
    codPending,
    reason: reasons[0] || "",
  };
}


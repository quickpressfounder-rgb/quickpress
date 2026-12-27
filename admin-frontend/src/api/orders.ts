/**
 * GET/POST /api/admin/orders/* — live orders from the shared QuickPress backend.
 *
 * Row shapes are unchanged; only the data source moved from local fixtures to
 * the shared API layer, so every admin order screen renders the same lifecycle
 * the customer, partner and rider apps are driving.
 */
import type { Order } from "@/shared/types";
import { ORDER_STATUS_LABEL } from "@/shared/types/order";
import { apiGetJson, apiPostJson } from "@/api/core/transport";
import { apiBaseUrl } from "./customer/api/config";
import { readToken } from "./core/session-store";

export type OrderStatus =
  | "Pending"
  | "Accepted"
  | "Pickup Assigned"
  | "Picked up"
  | "Processing"
  | "Ready for delivery"
  | "Delivery Assigned"
  | "Out for delivery"
  | "Delivered"
  | "Cancelled"
  | "Refunded";

export type AdminOrderFinancials = {
  grandTotal: number;
  itemsSubtotal: number;
  platformCommission: number;
  commissionRatePct: number;
  platformFee: number;
  gstAmount: number;
  deliveryFee: number;
  partnerPayout: number;
  riderPayout: number;
  deliverySubsidy: number;
  gatewayFee: number;
  netRevenue: number;
  usesOwnRiders: boolean;
  paymentReceived?: boolean;
  isCancelled?: boolean;
  isRefunded?: boolean;
  isRealizedRevenue?: boolean;
};

export type OrdersTimeframe = "today" | "yesterday" | "7d" | "30d" | "this_month" | "all";

export interface OrdersFilters {
  timeframe: OrdersTimeframe;
  dateFrom?: string;
  dateTo?: string;
  city: string;
  service: string;
  fleetTrack: string;
  paymentMode: string;
  q: string;
}

export const DEFAULT_ORDERS_FILTERS: OrdersFilters = {
  timeframe: "all",
  dateFrom: "",
  dateTo: "",
  city: "all",
  service: "all",
  fleetTrack: "all",
  paymentMode: "all",
  q: "",
};

export interface OrdersKpiDrilldownResponse {
  ok: boolean;
  kpiKey: string;
  title: string;
  headlineValue: number;
  isCountHeadline: boolean;
  formulaText: string;
  components: Array<{
    label: string;
    amount: number;
    isCount?: boolean;
    tone: "positive" | "negative" | "neutral";
  }>;
  summaryGroups: Array<{ name: string; count?: number; total: number }>;
  dayBreakdown: Array<{ date: string; count: number; amount: number }>;
  cityBreakdown: Array<{ city: string; count: number; amount: number }>;
  columns: Array<{ key: string; label: string }>;
  rows: Array<Record<string, any>>;
  totalRows: number;
}

const RAW_STATUS_SERVICE_BLACKLIST = new Set([
  "placed",
  "pending",
  "pending_partner_acceptance",
  "new",
  "order_created",
  "partner_accepted",
  "accepted",
  "store_accepted",
  "rider_searching",
  "pickup_rider_assigning",
  "rider_pickup_assigning",
  "pickup_assigning",
  "pickup_rider_assigned",
  "rider_assigned",
  "pickup_rider_accepted",
  "rider_accepted",
  "arrived_pickup",
  "pickup_otp_pending",
  "picked_up",
  "picked up",
  "pickup_otp_verified",
  "pickup_confirmed",
  "in_transit_to_store",
  "at_partner",
  "at_store",
  "dropped_at_partner",
  "arrived_store",
  "store_drop_confirmed",
  "intake_verified",
  "processing",
  "processing_started",
  "in_wash",
  "store_processing",
  "ready",
  "ready_for_delivery",
  "ready-for-delivery",
  "ready for delivery",
  "processing_completed",
  "completed",
  "delivery_rider_assigning",
  "delivery_rider_assigned",
  "delivery_rider_accepted",
  "delivery_rider_reassigning",
  "delivery_reassignment_required",
  "delivery_failed",
  "delivery_rider_2_assigned",
  "handover_rider_assigned",
  "handover_otp_pending",
  "dispatch_otp_pending",
  "out_for_delivery",
  "out for delivery",
  "dispatch_otp_verified",
  "arrived_at_customer",
  "delivery_otp_pending",
  "delivered",
  "delivery_otp_verified",
  "cancelled",
  "canceled",
  "rejected",
  "no_rider_found",
  "refunded",
]);

function sanitizeServiceName(candidates: Array<any>, fallback = "Standard Laundry"): string {
  for (const cand of candidates) {
    const s = String(cand || "").trim();
    if (!s) continue;
    if (RAW_STATUS_SERVICE_BLACKLIST.has(s.toLowerCase())) continue;
    return s;
  }
  return fallback;
}

export type AdminOrder = {
  id: string;
  code?: string;
  userId?: string;
  partnerId?: string;
  riderId?: string;
  customer: string;
  phone: string;
  service: string;
  city: string;
  partner: string;
  rider: string;
  partnerTrack?: string;
  fleetTrack?: string;
  ownRiderStaff?: { id?: string; name?: string; phone?: string; assignedAt?: string } | null;
  status: OrderStatus;
  rawStatus?: string;
  payment: "Paid" | "COD" | "Refunded";
  paymentMode?: string;
  paymentStatus?: string;
  paymentReceived?: boolean;
  placedAt: string;
  total: string;
  cancellationReason?: string;
  cancelledBy?: string;
  slaBreached?: boolean | string;
  autoCancelled?: boolean;
  refundStatus?: string;
  refundAmount?: number;
  refundDate?: string;
  isReassigned?: boolean;
  reassignment?: any;
  custody?: string;
  hasDefectsReported?: boolean;
  bagTag?: string;
  garmentVerification?: {
    doorstepPickup?: {
      verified: boolean;
      verifiedAt: string;
      verifiedBy: string;
      bagTag?: string;
      piecesPickedUp: number;
      expectedPieces: number;
      hasDiscrepancy: boolean;
      notes?: string;
      bagPhotoUrl?: string;
      customerConfirmed: boolean;
    };
    partnerIntake?: {
      verified: boolean;
      verifiedAt: string;
      verifiedBy: string;
      bagTagReceived?: string;
      piecesReceived: number;
      doorstepPieces?: number;
      hasDiscrepancy: boolean;
      discrepancyType?: string;
      notes?: string;
      custodyAccepted: boolean;
      intakeStatus: "verified" | "discrepancy";
    };
    custodyStatus?: string;
  };
  doorstepPiecesVerified?: boolean;
  distanceKm?: number;
  transactionId?: string;
  settlementStatus?: string;
  financials?: AdminOrderFinancials;
};

export type DefectType =
  | "stain"
  | "torn_or_cut"
  | "broken_button"
  | "color_bleed_risk"
  | "burn_mark"
  | "missing_accessory"
  | "other";

export type CustomerDefectStatus = "pending" | "proceed_wash" | "return_unwashed";

export type GarmentDefect = {
  defect_id: string;
  order_id: string;
  order_code?: string;
  item_name: string;
  defect_type: DefectType;
  photo_url: string;
  description?: string;
  reported_by_id: string;
  reported_by_role?: string;
  reported_by_name?: string;
  reported_at: string;
  customer_status: CustomerDefectStatus;
  customer_note?: string;
  customer_responded_at?: string | null;
  admin_override_status?: string | null;
  admin_override_notes?: string | null;
};

type AdminOrderRow = {
  id: string;
  code: string;
  userId?: string;
  partnerId?: string;
  riderId?: string;
  customer: string;
  partner: string;
  rider: string;
  partnerTrack?: string;
  fleetTrack?: string;
  ownRiderStaff?: { id?: string; name?: string; phone?: string; assignedAt?: string } | null;
  status: keyof typeof ORDER_STATUS_LABEL;
  statusLabel: string;
  service?: string;
  amount: number;
  placedOn: string;
  city: string;
  paymentMode: "online" | "cod" | "cash" | string;
  paymentStatus?: string;
  paymentReceived?: boolean;
  cancellationReason?: string;
  cancelledBy?: string;
  slaBreached?: boolean | string;
  autoCancelled?: boolean;
  refundStatus?: string;
  refundAmount?: number;
  refundDate?: string;
  isReassigned?: boolean;
  reassignment?: any;
  custody?: string;
  bagTag?: string;
  garmentVerification?: any;
  doorstepPiecesVerified?: boolean;
  hasDefectsReported?: boolean;
  distanceKm?: number;
  transactionId?: string;
  settlementStatus?: string;
  totals?: Record<string, any>;
  financials?: AdminOrderFinancials;
};

const money = (value: number) => `₹${value.toLocaleString("en-IN")}`;

/** Lifecycle status → the label this console displays. */
const STATUS_LABEL: Record<string, OrderStatus> = {
  placed: "Pending",
  pending: "Pending",
  new: "Pending",
  order_created: "Pending",
  pending_partner_acceptance: "Pending",
  partner_accepted: "Accepted",
  accepted: "Accepted",
  store_accepted: "Accepted",
  rider_searching: "Accepted",
  pickup_rider_assigning: "Pickup Assigned",
  rider_pickup_assigning: "Pickup Assigned",
  pickup_assigning: "Pickup Assigned",
  pickup_rider_assigned: "Pickup Assigned",
  rider_assigned: "Pickup Assigned",
  pickup_rider_accepted: "Pickup Assigned",
  rider_accepted: "Pickup Assigned",
  arrived_pickup: "Pickup Assigned",
  pickup_otp_pending: "Pickup Assigned",
  picked_up: "Picked up",
  pickup_otp_verified: "Picked up",
  pickup_confirmed: "Picked up",
  in_transit_to_store: "Picked up",
  at_partner: "Picked up",
  at_store: "Picked up",
  dropped_at_partner: "Picked up",
  arrived_store: "Picked up",
  store_drop_confirmed: "Picked up",
  processing: "Processing",
  processing_started: "Processing",
  in_wash: "Processing",
  washing: "Processing",
  dry_cleaning: "Processing",
  ironing: "Processing",
  sorting: "Processing",
  drying: "Processing",
  quality_check: "Processing",
  packed: "Processing",
  store_processing: "Processing",
  ready_for_delivery: "Ready for delivery",
  "ready-for-delivery": "Ready for delivery",
  ready: "Ready for delivery",
  processing_completed: "Ready for delivery",
  completed: "Ready for delivery",
  delivery_rider_assigning: "Delivery Assigned",
  delivery_rider_assigned: "Delivery Assigned",
  delivery_rider_accepted: "Delivery Assigned",
  delivery_rider_reassigning: "Delivery Assigned",
  delivery_reassignment_required: "Delivery Assigned",
  delivery_failed: "Delivery Assigned",
  delivery_rider_2_assigned: "Delivery Assigned",
  handover_rider_assigned: "Delivery Assigned",
  handover_otp_pending: "Delivery Assigned",
  dispatch_otp_pending: "Delivery Assigned",
  out_for_delivery: "Out for delivery",
  dispatch_otp_verified: "Out for delivery",
  arrived_at_customer: "Out for delivery",
  delivery_otp_pending: "Out for delivery",
  delivered: "Delivered",
  delivery_otp_verified: "Delivered",
  cancelled: "Cancelled",
  canceled: "Cancelled",
  rejected: "Cancelled",
  no_rider_found: "Cancelled",
  refunded: "Refunded",
};

function toAdminOrder(row: AdminOrderRow): AdminOrder {
    const rawStatusLower = String(row.status || "").trim().toLowerCase();
    const rawPayStLower = String(row.paymentStatus || "").trim().toLowerCase();
    const rawRefSt = String(row.refundStatus || "").trim().toLowerCase();
    const isCancelledStatus = ["cancelled", "canceled", "rejected", "no_rider_found"].includes(rawStatusLower);
    const isRefunded =
      Boolean(row.financials?.isRefunded) ||
      rawStatusLower === "refunded" ||
      rawPayStLower === "refunded" ||
      rawRefSt.includes("refund") ||
      (rawRefSt === "completed" && !["delivered", "completed"].includes(rawStatusLower)) ||
      (Boolean(row.refundAmount) && (row.refundAmount ?? 0) > 0);
    const payModeLower = String(row.paymentMode || "cod").trim().toLowerCase();
    const isCodMode = payModeLower === "cod" || payModeLower === "cash" || payModeLower === "cash_on_delivery";
    const isPaymentReceived =
      !isCancelledStatus &&
      !isRefunded &&
      Boolean(
        row.paymentReceived ??
          row.financials?.paymentReceived ??
          ["paid", "completed", "captured", "settled", "collected", "success"].includes(rawPayStLower)
      );
    const numericAmount = Number(row.amount ?? row.totals?.['grandTotal'] ?? row.financials?.grandTotal ?? 0) || 0;

  return {
    id: row.code,
    code: row.code,
    ...(row.userId !== undefined ? { userId: row.userId } : {}),
    ...(row.partnerId !== undefined ? { partnerId: row.partnerId } : {}),
    ...(row.riderId !== undefined ? { riderId: row.riderId } : {}),
    customer: row.customer,
    phone: "",
    service: sanitizeServiceName([row.service], "Standard Laundry"),
    city: row.city,
    partner: row.partner,
    rider: row.rider,
    ...(row.partnerTrack !== undefined ? { partnerTrack: row.partnerTrack } : {}),
    ...(row.fleetTrack !== undefined ? { fleetTrack: row.fleetTrack } : {}),
    ...(row.ownRiderStaff !== undefined ? { ownRiderStaff: row.ownRiderStaff } : {}),
    status: isRefunded ? "Refunded" : isCancelledStatus ? "Cancelled" : (STATUS_LABEL[rawStatusLower] ?? "Pending"),
    rawStatus: row.status,
    payment: isRefunded ? "Refunded" : isCodMode ? "COD" : "Paid",
    ...(row.paymentMode !== undefined ? { paymentMode: row.paymentMode } : {}),
    ...(row.paymentStatus !== undefined ? { paymentStatus: row.paymentStatus } : {}),
    paymentReceived: isPaymentReceived,
    placedAt: row.placedOn,
    total: money(numericAmount),
    ...(row.cancellationReason !== undefined ? { cancellationReason: row.cancellationReason } : {}),
    ...(row.cancelledBy !== undefined ? { cancelledBy: row.cancelledBy } : {}),
    ...(row.slaBreached !== undefined ? { slaBreached: row.slaBreached } : {}),
    ...(row.autoCancelled !== undefined ? { autoCancelled: row.autoCancelled } : {}),
    ...(row.refundStatus !== undefined ? { refundStatus: row.refundStatus } : {}),
    ...(row.refundAmount !== undefined ? { refundAmount: row.refundAmount } : {}),
    ...(row.refundDate !== undefined ? { refundDate: row.refundDate } : {}),
    ...(row.isReassigned !== undefined ? { isReassigned: row.isReassigned } : {}),
    ...(row.reassignment !== undefined ? { reassignment: row.reassignment } : {}),
    ...(row.custody !== undefined ? { custody: row.custody } : {}),
    ...(row.bagTag !== undefined ? { bagTag: row.bagTag } : {}),
    ...(row.garmentVerification !== undefined ? { garmentVerification: row.garmentVerification } : {}),
    ...(row.doorstepPiecesVerified !== undefined ? { doorstepPiecesVerified: row.doorstepPiecesVerified } : {}),
    ...(row.distanceKm !== undefined ? { distanceKm: row.distanceKm } : {}),
    ...(row.transactionId !== undefined ? { transactionId: row.transactionId } : {}),
    ...(row.settlementStatus !== undefined ? { settlementStatus: row.settlementStatus } : {}),
    hasDefectsReported: Boolean(row.hasDefectsReported || (row as any).garmentDefects?.length > 0 || (row as any).garment_defects?.length > 0),
    ...(row.financials ? { financials: row.financials } : {}),
  };
}

/** GET /api/admin/orders */
export async function fetchOrders(): Promise<AdminOrder[]> {
  const rows = await apiGetJson<AdminOrderRow[]>("/api/admin/orders");
  return rows.map(toAdminOrder);
}

export type OrderDetail = AdminOrder & {
  items: { name: string; service?: string; qty: number; unitPrice?: string; price: string; lineTotalNum?: number }[];
  timeline: { label: string; at: string; done: boolean }[];
  address: string;
  slot: string;
  reassignment?: {
    requested?: boolean;
    requestedAt?: string;
    originalRiderId?: string;
    reason?: string;
    remarks?: string;
    custody?: string;
    dispatchOtp?: string;
    handoverOtp?: string;
    pickupLegPayout?: number;
    deliveryLegPayout?: number;
    handoverCompleted?: boolean;
    assignedTransferRiderId?: string;
    storeLocation?: {
      name?: string;
      address?: string;
      lat?: number;
      lng?: number;
    };
  } | null;
  rides?: any[];
  settlement?: any;
  custody?: string;
  rider1?: {
    id: string;
    name: string;
    phone: string;
    vehicle: string;
    plate?: string;
    payout?: number;
  } | null;
  rider2?: {
    id: string;
    name: string;
    phone: string;
    vehicle: string;
    plate?: string;
    payout?: number;
  } | null;
  dispatchOtp?: string;
  pickupOtp?: string;
  deliveryOtp?: string;
  isReassigned?: boolean;
  continuousRideStatus?: string;
  partnerData?: {
    id?: string;
    name?: string;
    phone?: string;
    address?: string;
    city?: string;
    lat?: number | null;
    lng?: number | null;
    partnerType?: string;
    deliveryFleetMode?: string;
  } | null;
  customerCoords?: { lat: number; lng: number } | null;
  slaFlags?: Record<string, any> | null;
  riderLedger?: any[];
  riderData?: {
    id?: string;
    name?: string;
    phone?: string;
    vehicle?: string;
    plate?: string;
  } | null;
  distanceKm?: number;
  rawTotals?: {
    subtotal?: number;
    deliveryFee?: number;
    platformFee?: number;
    tax?: number;
    discount?: number;
    grandTotal?: number;
  };
  auditTrail?: any[];
  reviews360?: any;
  garmentDefects?: GarmentDefect[];
  hasDefectsReported?: boolean;
  financials?: AdminOrderFinancials;
};

export const STATUS_RANK: Record<string, number> = {
  placed: 1,
  pending: 1,
  Pending: 1,
  pending_partner_acceptance: 1,
  new: 1,
  order_created: 1,
  partner_accepted: 2,
  accepted: 2,
  Accepted: 2,
  store_accepted: 2,
  rider_searching: 2,
  pickup_rider_assigning: 2,
  rider_pickup_assigning: 2,
  pickup_assigning: 2,
  pickup_rider_assigned: 2,
  rider_assigned: 2,
  "Pickup Assigned": 2,
  pickup_rider_accepted: 2,
  rider_accepted: 2,
  arrived_pickup: 2,
  pickup_otp_pending: 2,
  picked_up: 3,
  "Picked up": 3,
  pickup_otp_verified: 3,
  pickup_confirmed: 3,
  in_transit_to_store: 3,
  at_partner: 3,
  at_store: 3,
  dropped_at_partner: 3,
  arrived_store: 3,
  store_drop_confirmed: 3,
  processing: 4,
  Processing: 4,
  processing_started: 4,
  in_wash: 4,
  "In wash": 4,
  washing: 4,
  dry_cleaning: 4,
  ironing: 4,
  sorting: 4,
  drying: 4,
  quality_check: 4,
  packed: 4,
  store_processing: 4,
  ready_for_delivery: 5,
  "ready-for-delivery": 5,
  "Ready for delivery": 5,
  processing_completed: 5,
  completed: 5,
  ready: 5,
  delivery_rider_assigning: 5,
  delivery_rider_assigned: 5,
  "Delivery Assigned": 5,
  delivery_rider_accepted: 5,
  delivery_rider_reassigning: 5,
  delivery_reassignment_required: 5,
  delivery_failed: 5,
  delivery_rider_2_assigned: 5,
  handover_rider_assigned: 5,
  handover_otp_pending: 5,
  dispatch_otp_pending: 5,
  out_for_delivery: 5,
  dispatch_otp_verified: 5,
  arrived_at_customer: 5,
  "Out for delivery": 5,
  delivery_otp_pending: 5,
  delivered: 6,
  delivery_otp_verified: 6,
  Delivered: 6,
  cancelled: 99,
  canceled: 99,
  rejected: 99,
  no_rider_found: 99,
  Cancelled: 99,
  refunded: 100,
  Refunded: 100,
};

/** GET /api/admin/orders/{id} */
export async function fetchOrder(id: string): Promise<OrderDetail> {
  const order = await apiGetJson<any>(`/api/admin/orders/${id}`);
  const time = (iso?: string) => {
    if (!iso) return "—";
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return "—";
      return d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
    } catch {
      return "—";
    }
  };

  const norm = (s?: string) => String(s || "").toLowerCase().trim();
  const currentRawStatus = norm(order.status);
  const currentRank = STATUS_RANK[order.status] ?? STATUS_RANK[currentRawStatus] ?? 1;
  const isCancelled = currentRawStatus === "cancelled" || Boolean(order.cancelledAt);

  const createdAt = order.createdAt || order.placedAt || order.placedOn;

  const STAGES_CONFIG: {
    label: string;
    stageRank: number;
    statuses: string[];
    fallbackTime?: string;
    timestampKeys?: string[];
  }[] = [
    {
      label: "Order placed",
      stageRank: 1,
      statuses: ["placed", "pending", "pending_partner_acceptance", "new", "order_created"],
      fallbackTime: createdAt,
      timestampKeys: ["createdAt", "placedAt"],
    },
    {
      label: "Partner accepted",
      stageRank: 2,
      statuses: ["partner_accepted", "accepted", "store_accepted", "rider_searching"],
      timestampKeys: ["acceptedAt", "partnerAcceptedAt"],
    },
    {
      label: "Rider assigned",
      stageRank: 2,
      statuses: [
        "pickup_rider_assigning",
        "rider_pickup_assigning",
        "pickup_assigning",
        "pickup_rider_assigned",
        "rider_assigned",
        "rider_searching",
        "pickup_rider_accepted",
        "rider_accepted",
        "arrived_pickup",
        "pickup_otp_pending",
      ],
      timestampKeys: ["riderAssignedAt", "pickupRiderAssignedAt", "arrivedAtPickupAt"],
    },
    {
      label: "Picked up",
      stageRank: 3,
      statuses: [
        "picked_up",
        "pickup_otp_verified",
        "pickup_confirmed",
        "in_transit_to_store",
        "at_partner",
        "at_store",
        "dropped_at_partner",
        "arrived_store",
        "store_drop_confirmed",
      ],
      timestampKeys: ["pickedUpAt", "pickupCompletedAt", "droppedAtPartnerAt", "droppedAtStoreAt"],
    },
    {
      label: "In Processing",
      stageRank: 4,
      statuses: [
        "processing",
        "processing_started",
        "washing",
        "ironing",
        "dry_cleaning",
        "in_wash",
        "sorting",
        "drying",
        "quality_check",
        "packed",
        "store_processing",
      ],
      timestampKeys: ["processingStartedAt", "intakeVerifiedAt"],
    },
    {
      label: "Processing completed",
      stageRank: 5,
      statuses: [
        "ready_for_delivery",
        "ready-for-delivery",
        "ready",
        "processing_completed",
        "completed",
        "delivery_rider_assigning",
        "delivery_rider_reassigning",
        "delivery_reassignment_required",
        "delivery_failed",
        "delivery_rider_assigned",
        "delivery_rider_accepted",
        "delivery_rider_2_assigned",
        "handover_rider_assigned",
        "handover_otp_pending",
        "dispatch_otp_pending",
      ],
      timestampKeys: ["readyAt", "completedAt", "processingCompletedAt"],
    },
    {
      label: "Out for delivery",
      stageRank: 5,
      statuses: [
        "out_for_delivery",
        "dispatch_otp_verified",
        "arrived_at_customer",
        "delivery_otp_pending",
      ],
      timestampKeys: ["outForDeliveryAt", "dispatchedAt", "arrivedAtCustomerAt"],
    },
    {
      label: "Delivered",
      stageRank: 6,
      statuses: ["delivered", "delivery_otp_verified"],
      timestampKeys: ["deliveredAt"],
    },
  ];

  const events: any[] = Array.isArray(order.events) ? order.events : [];
  const backendTimeline: any[] = Array.isArray(order.timeline) ? order.timeline : [];

  let lastKnownTime = createdAt ? time(createdAt) : "—";

  const timeline = STAGES_CONFIG.map((stage, idx) => {
    // 1. Check matching event in events audit log
    const matchedEvent = events.find((item: any) =>
      stage.statuses.includes(norm(item?.status))
    );

    // 2. Check matching stage in backend timeline
    const bStep = backendTimeline.find(
      (s: any) =>
        stage.statuses.includes(norm(s?.id)) ||
        norm(s?.label) === norm(stage.label)
    );

    // 3. Stage 0 is ALWAYS done for an existing order
    const isFirstStage = idx === 0;

    // 4. Milestone done evaluation with forward progression (stageRank 5 only marks "Processing completed" done, not "Out for delivery" unless dispatched!)
    const isOutForDeliveryStage = stage.label === "Out for delivery";
    const hasDispatched = [
      "out_for_delivery",
      "dispatch_otp_verified",
      "arrived_at_customer",
      "delivery_otp_pending",
      "delivered",
      "delivery_otp_verified",
    ].includes(currentRawStatus) || Boolean(order.dispatchedAt || order.outForDeliveryAt);

    let done = Boolean(matchedEvent) || Boolean(bStep?.done);
    if (isOutForDeliveryStage && !hasDispatched && currentRawStatus !== "delivered") {
      done = false;
    } else if (!done && !isCancelled) {
      if (isFirstStage) {
        done = true;
      } else if (currentRank >= stage.stageRank) {
        done = !isOutForDeliveryStage || hasDispatched;
      }
    }

    // Special case: "Rider assigned" is done if rider details or ride exists
    if (stage.label === "Rider assigned" && (order.rider?.id || (order.rider && order.rider !== "Unassigned") || order.assignedRiderId)) {
      done = true;
    }

    // 5. Compute formatted time string
    let directTs: string | undefined;
    for (const k of stage.timestampKeys || []) {
      if (order[k]) {
        directTs = order[k];
        break;
      }
    }
    let atStr = "—";
    if (matchedEvent?.at) {
      atStr = time(matchedEvent.at);
    } else if (bStep?.at || bStep?.time) {
      atStr = time(bStep.at || bStep.time);
    } else if (done && directTs) {
      atStr = time(directTs);
    } else if (done) {
      if (isFirstStage && createdAt) {
        atStr = time(createdAt);
      } else {
        atStr = lastKnownTime !== "—" ? lastKnownTime : "—";
      }
    }

    if (atStr !== "—") {
      lastKnownTime = atStr;
    }

    return {
      label: stage.label,
      at: atStr,
      done,
    };
  });

  // If order is cancelled, append cancelled milestone
  if (isCancelled) {
    const cancelEvt = events.find((e: any) => norm(e?.status) === "cancelled");
    const cancelTime = cancelEvt?.at || order.cancelledAt || order.updatedAt;
    const reason =
      order.cancellationReason ||
      order.cancelledReason ||
      order.refundReason ||
      "Order Cancelled";
    timeline.push({
      label: `Cancelled (${reason})`,
      at: cancelTime ? time(cancelTime) : "—",
      done: true,
    });
  }

  const cancReason =
    order.cancellationReason ||
    order.cancelledReason ||
    order.refundReason ||
    order.meta?.reason ||
    "";

  const itemsArr: any[] = Array.isArray(order.items) ? order.items : [];
  const firstItem = itemsArr[0] && typeof itemsArr[0] === "object" ? itemsArr[0] : {};
  const resolvedService = sanitizeServiceName(
    [order.serviceLabel, order.serviceName, order.service, firstItem.serviceName, firstItem.service],
    "Standard Laundry"
  );

  return {
    ...toAdminOrder({
      id: order.id || order._id,
      code: order.code,
      userId: order.userId || order.user_id || order.customer?.id || "",
      partnerId: order.partnerData?.id || order.partnerId || order.partner?.id || "",
      riderId: order.rider1?.id || order.riderId || order.rider?.id || "",
      customer: order.customer?.name || order.customerName || "Customer",
      partner: order.partnerData?.name || order.partner?.name || "QuickPress Partner",
      rider: order.ownRiderStaff?.name
        ? `${order.ownRiderStaff.name} (Own Fleet)`
        : order.rider1?.name ?? order.rider?.name ?? order.deliveryRider?.name ?? "Unassigned",
      ...(order.partnerTrack !== undefined ? { partnerTrack: order.partnerTrack } : {}),
      ...(order.fleetTrack !== undefined ? { fleetTrack: order.fleetTrack } : {}),
      ...(order.ownRiderStaff !== undefined ? { ownRiderStaff: order.ownRiderStaff } : {}),
      status: order.status,
      statusLabel: ORDER_STATUS_LABEL[order.status as keyof typeof ORDER_STATUS_LABEL] ?? order.status,
      service: resolvedService,
      amount: order.financials?.grandTotal ?? order.totals?.grandTotal ?? order.pricing?.total ?? 0,
      placedOn: new Date(order.createdAt || Date.now()).toLocaleDateString("en-CA"),
      city: order.partner?.city || order.address?.city || "",
      paymentMode: order.payment?.mode || order.payment?.method || order.paymentMode || "online",
      paymentStatus: order.paymentStatus || order.payment?.status,
      paymentReceived: order.paymentReceived ?? order.financials?.paymentReceived,
      cancellationReason: cancReason,
      cancelledBy: order.cancelledBy,
      slaBreached: order.slaBreached,
      autoCancelled: order.autoCancelled,
      refundStatus: order.payment?.refundStatus || order.paymentStatus || order.refundStatus,
      refundAmount: order.refundAmount,
      refundDate: order.refundDate,
      isReassigned: Boolean(order.reassignment || order.isReassigned),
      reassignment: order.reassignment,
      custody: order.custody,
      bagTag: order.bagTag || order.garmentVerification?.doorstepPickup?.bagTag || order.garmentVerification?.partnerIntake?.bagTagReceived,
      garmentVerification: order.garmentVerification,
      doorstepPiecesVerified: order.doorstepPiecesVerified,
      distanceKm: Number(order.distanceKm ?? order.distance ?? order.routing?.distanceKm ?? 0),
      transactionId: order.transactionId,
      settlementStatus: order.settlementStatus || order.settlement?.status,
      totals: order.totals,
      financials: order.financials,
    }),
    phone: order.customer?.phone || order.customerPhone || "",
    service: resolvedService,
    address:
      order.address?.formatted ||
      [
        order.address?.line || order.address?.street || order.address?.addressLine,
        order.address?.area,
        order.address?.city,
        order.address?.pincode || order.address?.zip,
      ]
        .filter(Boolean)
        .join(", "),
    slot:
      order.pickup?.slot || order.pickupSlot || order.slot
        ? `${order.pickup?.date ? `${order.pickup.date} · ` : ""}${order.pickup?.slot || order.pickupSlot || order.slot}`
        : "",
    cancellationReason: cancReason,
    cancelledBy: order.cancelledBy,
    slaBreached: order.slaBreached,
    autoCancelled: order.autoCancelled,
    refundStatus: order.payment?.refundStatus || order.paymentStatus || order.refundStatus,
    refundAmount: order.refundAmount,
    refundDate: order.refundDate,
    reassignment: order.reassignment || null,
    rides: order.rides || [],
    settlement: order.settlement || null,
    custody: order.custody || "customer",
    rider1: order.rider1 || null,
    rider2: order.rider2 || null,
    dispatchOtp:
      order.dispatchOtp ||
      (typeof order.otp?.dispatch === "object" ? order.otp?.dispatch?.code : order.otp?.dispatch) ||
      order.reassignment?.dispatchOtp ||
      "",
    pickupOtp:
      order.pickupOtp ||
      (typeof order.otp?.pickup === "object" ? order.otp?.pickup?.code : order.otp?.pickup) ||
      "",
    deliveryOtp:
      order.deliveryOtp ||
      (typeof order.otp?.delivery === "object" ? order.otp?.delivery?.code : order.otp?.delivery) ||
      "",
    isReassigned: Boolean(order.reassignment || order.isReassigned),
    ...(order.continuousRideStatus !== undefined ? { continuousRideStatus: order.continuousRideStatus } : {}),
    items: itemsArr.map((item: any) => {
      const qty = Number(item.qty ?? item.quantity ?? 1) || 1;
      const unitNum = Number(item.price ?? item.unitPrice ?? 0) || 0;
      const lineTotal = Number(item.total ?? item.lineTotal ?? qty * unitNum) || 0;
      const itemSvc = sanitizeServiceName([item.serviceName, item.service], resolvedService);
      return {
        name: item.name || item.title || "Laundry Garment",
        service: itemSvc,
        qty,
        unitPrice: unitNum > 0 ? money(unitNum) : "—",
        price: money(lineTotal),
        lineTotalNum: lineTotal,
      };
    }),
    timeline,
    partnerData: {
      id: order.partnerData?.id || order.partnerId || order.partner?.id || "",
      name: order.partnerData?.name || order.partner?.name || order.partnerName || "Partner Laundry Hub",
      phone: order.partnerData?.phone || order.partner?.phone || order.partnerPhone || "",
      address: order.partnerData?.address || order.partner?.address || "",
      city: order.partnerData?.city || order.partner?.city || order.city || "",
      lat: order.partnerData?.lat ?? null,
      lng: order.partnerData?.lng ?? null,
      partnerType: order.partnerData?.partnerType || order.partnerTrack || "independent",
      deliveryFleetMode: order.partnerData?.deliveryFleetMode || "quickpress_fleet",
    },
    customerCoords: order.customerCoords || null,
    slaFlags: order.slaFlags || null,
    riderLedger: Array.isArray(order.riderLedger) ? order.riderLedger : [],
    riderData: {
      id: order.riderId || order.rider?.id || "",
      name: order.rider?.name || (typeof order.rider === "string" ? order.rider : "Unassigned"),
      phone: order.rider?.phone || order.riderPhone || "",
      vehicle: order.rider?.vehicle || "Delivery Vehicle",
      plate: order.rider?.plate || "",
    },
    distanceKm: Number(order.distanceKm ?? order.distance ?? order.routing?.distanceKm ?? 0),
    rawTotals: {
      subtotal: Number(
        order.totals?.itemsTotal ??
          order.totals?.subtotal ??
          order.pricing?.subtotal ??
          order.financials?.itemsSubtotal ??
          0
      ),
      deliveryFee: Number(
        order.totals?.deliveryFee ??
          order.totals?.delivery ??
          order.pricing?.deliveryFee ??
          order.financials?.deliveryFee ??
          0
      ),
      platformFee: Number(
        order.totals?.handling ??
          order.totals?.platformFee ??
          order.pricing?.platformFee ??
          order.financials?.platformFee ??
          0
      ),
      tax: Number(
        order.totals?.gst ??
          order.totals?.tax ??
          order.pricing?.tax ??
          order.financials?.gstAmount ??
          0
      ),
      discount: Number(order.totals?.discount ?? order.pricing?.discount ?? 0),
      grandTotal: Number(
        order.totals?.grandTotal ?? order.pricing?.total ?? order.financials?.grandTotal ?? 0
      ),
    },
    auditTrail: order.auditTrail || order.events || [],
    reviews360: order.reviews360 || null,
    garmentDefects: Array.isArray(order.garmentDefects)
      ? order.garmentDefects
      : Array.isArray(order.garment_defects)
      ? order.garment_defects
      : [],
    hasDefectsReported: Boolean(
      order.hasDefectsReported ||
      (order.garmentDefects && order.garmentDefects.length > 0) ||
      (order.garment_defects && order.garment_defects.length > 0)
    ),
  };
}

/** POST /api/admin/orders/{id}/assign-partner */
export async function assignPartner(orderId: string, partnerId: string) {
  await apiPostJson(`/api/admin/orders/${orderId}/assign-partner`, { partnerId });
  return { ok: true as const, orderId, partnerId };
}
/** POST /api/admin/orders/{id}/assign-rider */
export async function assignRider(orderId: string, riderId: string) {
  await apiPostJson(`/api/admin/orders/${orderId}/assign-rider`, { riderId });
  return { ok: true as const, orderId, riderId };
}
/** POST /api/admin/orders/{id}/status or /api/admin/orders/{id}/cancel */
export async function changeOrderStatus(
  orderId: string,
  status: string,
  reason?: string,
  paymentOptions?: {
    markPaymentPaid?: boolean;
    paymentMethod?: string;
    collectedBy?: string;
    transactionRef?: string;
  }
) {
  if (status === "Cancelled" || status === "cancelled") {
    await apiPostJson(`/api/admin/orders/${orderId}/cancel`, { reason: reason || "Cancelled by admin" });
  } else {
    await apiPostJson(`/api/admin/orders/${orderId}/status`, {
      status,
      reason: reason || `Updated to ${status} by admin`,
      ...(paymentOptions?.markPaymentPaid !== undefined ? { markPaymentPaid: paymentOptions.markPaymentPaid } : {}),
      ...(paymentOptions?.paymentMethod ? { paymentMethod: paymentOptions.paymentMethod } : {}),
      ...(paymentOptions?.collectedBy ? { collectedBy: paymentOptions.collectedBy } : {}),
      ...(paymentOptions?.transactionRef ? { transactionRef: paymentOptions.transactionRef } : {}),
    });
  }
  return { ok: true as const, orderId, status };
}

/** POST /api/admin/orders/{id}/mark-payment-paid */
export async function markOrderPaymentPaid(
  orderId: string,
  payload: {
    paymentMethod?: "cash" | "upi";
    collectedBy?: "rider" | "partner" | "admin";
    transactionRef?: string;
    reason?: string;
  }
) {
  const res = await apiPostJson<any>(`/api/admin/orders/${orderId}/mark-payment-paid`, {
    paymentMethod: payload.paymentMethod || "cash",
    collectedBy: payload.collectedBy || "rider",
    ...(payload.transactionRef ? { transactionRef: payload.transactionRef } : {}),
    ...(payload.reason ? { reason: payload.reason } : {}),
  });
  return { ok: true as const, orderId, row: res };
}

/** Fetch full GST Tax Invoice JSON for an order */
export async function fetchOrderInvoice(orderId: string): Promise<any> {
  try {
    return await apiGetJson<any>(`/api/admin/orders/${orderId}/invoice`);
  } catch {
    return await apiGetJson<any>(`/api/orders/${orderId}/invoice`);
  }
}

/** Get pre-authorized direct URL to stream 3-page Tax Invoice PDF */
export function getOrderInvoicePdfUrl(orderId: string): string {
  const token = readToken();
  const base = apiBaseUrl();
  const cleanId = encodeURIComponent(orderId);
  return `${base}/api/orders/${cleanId}/invoice/pdf${token ? `?token=${encodeURIComponent(token)}` : ""}`;
}

/** Directly trigger a native client-side PDF file download via Blob for Admin */
export async function downloadOrderInvoicePdfBlob(orderId: string, customFileName?: string): Promise<string> {
  const token = readToken();
  const base = apiBaseUrl();
  const cleanId = encodeURIComponent(orderId);
  let url = `${base}/api/admin/orders/${cleanId}/invoice/pdf`;
  let response = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    url = `${base}/api/orders/${cleanId}/invoice/pdf${token ? `?token=${encodeURIComponent(token)}` : ""}`;
    response = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  }
  if (!response.ok) {
    throw new Error(`Failed to download Tax Invoice PDF (HTTP ${response.status})`);
  }
  const blob = await response.blob();
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = blobUrl;
  const fileName = customFileName || `QuickPress-Tax-Invoice-${orderId.replace(/\//g, "-")}.pdf`;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
  return fileName;
}

/** View Tax Invoice PDF in a new window/tab */
export async function viewOrderInvoicePdf(orderId: string): Promise<void> {
  const token = readToken();
  const base = apiBaseUrl();
  const cleanId = encodeURIComponent(orderId);
  try {
    const url = `${base}/api/admin/orders/${cleanId}/invoice/pdf`;
    const response = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (response.ok) {
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl, "_blank", "noopener");
      return;
    }
  } catch {
    // fallback
  }
  const fallbackUrl = `${base}/api/orders/${cleanId}/invoice/pdf${token ? `?token=${encodeURIComponent(token)}` : ""}`;
  window.open(fallbackUrl, "_blank", "noopener");
}

/** Backward-compatible alias for downloadInvoice */
export async function downloadInvoice(orderId?: string, orderCode?: string): Promise<string> {
  if (!orderId) {
    throw new Error("Order ID is required to download invoice.");
  }
  return await downloadOrderInvoicePdfBlob(orderId, orderCode ? `QuickPress-Tax-Invoice-${orderCode}.pdf` : undefined);
}

export type OrderRefundPayload = {
  amount: number;
  reason?: string;
  refundAttribution?: "partner_fault" | "platform_goodwill";
  sudoToken?: string;
};

export type OrderRefundResponse = {
  ok: boolean;
  requiresDualControl?: boolean;
  status: string;
  orderId?: string;
  amount?: number;
  refundAttribution?: string;
  creditNote?: unknown;
  ticket?: unknown;
  message: string;
};

/** POST /api/admin/orders/{id}/refund — Issue Finance-authorized order refund. */
export async function refundOrder(
  orderId: string,
  payload: OrderRefundPayload
): Promise<OrderRefundResponse> {
  const { sudoToken, ...body } = payload;
  return await apiPostJson<OrderRefundResponse>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/refund`,
    body,
    sudoToken ? { headers: { "X-Sudo-Token": sudoToken } } : {}
  );
}

/**
 * POST /api/admin/orders/{id}/defects/{defectId}/override
 * Admin QC dispute resolution override.
 */
export async function overrideGarmentDefect(
  orderId: string,
  defectId: string,
  payload: { override_status: "proceed_wash" | "return_unwashed"; override_notes: string }
): Promise<GarmentDefect> {
  return await apiPostJson<GarmentDefect>(
    `/api/admin/orders/${orderId}/defects/${defectId}/override`,
    payload
  );
}

/**
 * GET /api/orders/{id}/defects
 */
export async function fetchOrderDefects(orderId: string): Promise<GarmentDefect[]> {
  try {
    return await apiGetJson<GarmentDefect[]>(`/api/orders/${orderId}/defects`);
  } catch {
    return [];
  }
}

export async function fetchOrdersKpiDetail(
  kpiKey: string,
  filters: Partial<OrdersFilters>,
  search = "",
  limit = 300
): Promise<OrdersKpiDrilldownResponse> {
  const sp = new URLSearchParams();
  if (filters.timeframe && filters.timeframe !== "all") sp.set("timeframe", filters.timeframe);
  if (filters.dateFrom) sp.set("date_from", filters.dateFrom);
  if (filters.dateTo) sp.set("date_to", filters.dateTo);
  if (filters.city && filters.city !== "all") sp.set("city", filters.city);
  if (filters.service && filters.service !== "all") sp.set("service", filters.service);
  if (filters.fleetTrack && filters.fleetTrack !== "all") sp.set("fleet_track", filters.fleetTrack);
  if (filters.paymentMode && filters.paymentMode !== "all") sp.set("payment_mode", filters.paymentMode);
  if (search.trim()) sp.set("search", search.trim());
  sp.set("limit", String(limit));
  const qs = sp.toString();
  return apiGetJson<OrdersKpiDrilldownResponse>(`/api/admin/orders/kpi/${encodeURIComponent(kpiKey)}${qs ? `?${qs}` : ""}`);
}

export async function fetchOrderRiderLedger(orderId: string): Promise<any[]> {
  try {
    const res = await apiGetJson<{ orderId: string; entries: any[] }>(
      `/api/admin/orders/${encodeURIComponent(orderId)}/rider-ledger`
    );
    return res.entries || [];
  } catch {
    return [];
  }
}

export async function addOrderNote(orderId: string, note: string): Promise<{ ok: boolean; auditTrail: any[] }> {
  return apiPostJson(`/api/admin/orders/${encodeURIComponent(orderId)}/note`, { note });
}

export async function notifyOrderParty(
  orderId: string,
  payload: { target: "customer" | "partner" | "rider"; channel: "whatsapp" | "push"; title: string; message: string }
): Promise<{ ok: boolean; deliveryStatus: string; error?: string; auditTrail: any[] }> {
  return apiPostJson(`/api/admin/orders/${encodeURIComponent(orderId)}/notify`, payload);
}

export async function bulkAutoDispatchOrders(orderIds: string[]): Promise<{
  ok: boolean;
  dispatchedCount: number;
  dispatched: string[];
  skipped: Array<{ orderId: string; reason: string }>;
}> {
  return apiPostJson("/api/admin/orders/bulk-dispatch", { orderIds });
}
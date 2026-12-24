/**
 * Canonical QuickPress order contract.
 *
 * This is the ONE order model every application (customer, partner, rider,
 * admin) agrees on. Each app has its own view type tuned to its screens; those
 * are derived from this model by the mappers in `@backend/mock/mappers`, never
 * duplicated.
 *
 * When the real FastAPI backend lands, these are the response bodies the API
 * must return — nothing in the UI changes.
 */

/** The complete order lifecycle, in progression order. */
export type OrderLifecycleStatus =
  | "placed"
  | "pending_partner_acceptance"
  | "partner_accepted"
  | "rider_pickup_assigning"
  | "rider_searching"
  | "pickup_rider_assigned"
  | "rider_assigned"
  | "rider_going_to_pickup"
  | "pickup_rider_accepted"
  | "rider_accepted"
  | "pickup_otp_pending"
  | "pickup_otp_verified"
  | "picked_up"
  | "in_transit_to_store"
  | "at_store"
  | "at_partner"
  | "store_drop_confirmed"
  | "processing_started"
  | "processing"
  | "sorting"
  | "washing"
  | "drying"
  | "dry_cleaning"
  | "ironing"
  | "quality_check"
  | "packed"
  | "processing_completed"
  | "ready_for_delivery"
  | "ready"
  | "completed"
  | "delivery_rider_assigning"
  | "delivery_rider_assigned"
  | "delivery_rider_2_assigned"
  | "delivery_rider_accepted"
  | "dispatch_otp_pending"
  | "dispatch_otp_verified"
  | "out_for_delivery"
  | "delivery_otp_pending"
  | "delivery_otp_verified"
  | "delivery_failed"
  | "delivery_rider_reassigning"
  | "delivery_reassignment_required"
  | "handover_rider_assigned"
  | "handover_otp_pending"
  | "pickup_failed"
  | "customer_unavailable"
  | "store_rejected"
  | "processing_hold"
  | "quality_issue"
  | "delivered"
  | "cancelled"
  | "payment_failed"
  | "refund_pending"
  | "refunded";

export const ORDER_LIFECYCLE: OrderLifecycleStatus[] = [
  "placed",
  "partner_accepted",
  "pickup_rider_assigned",
  "pickup_rider_accepted",
  "picked_up",
  "at_store",
  "processing",
  "ready_for_delivery",
  "delivery_rider_assigned",
  "delivery_rider_accepted",
  "out_for_delivery",
  "delivered",
];

export const ORDER_STATUS_LABEL: Record<string, string> = {
  placed: "Order placed",
  pending_partner_acceptance: "Order placed",
  pending: "Order placed",
  new: "Order placed",
  partner_accepted: "Partner accepted",
  accepted: "Partner accepted",
  rider_pickup_assigning: "Assigning pickup rider",
  rider_searching: "Searching for pickup rider",
  searching: "Searching for pickup rider",
  rider_rejected: "Rider rejected offer",
  rider_timeout: "Rider offer timed out",
  pickup_rider_assigned: "Pickup rider assigned",
  rider_assigned: "Pickup rider assigned",
  rider_going_to_pickup: "Rider heading to pickup",
  pickup_rider_accepted: "Pickup rider accepted",
  rider_accepted: "Pickup rider accepted",
  pickup_otp_pending: "Pickup OTP verification",
  pickup_pending: "Waiting for pickup",
  pickup_otp_verified: "Pickup OTP verified",
  picked_up: "Picked up",
  picked: "Picked up",
  in_transit_to_store: "In transit to store",
  at_store: "Reached store",
  at_partner: "Reached store",
  "at-partner": "Reached store",
  "at-store": "Reached store",
  store_drop_confirmed: "Store received clothes",
  processing_started: "In processing",
  processing: "In cleaning",
  sorting: "Sorting garments",
  washing: "Washing & deep clean",
  drying: "Drying cycle",
  dry_cleaning: "Dry cleaning fabric care",
  ironing: "Steam ironing & pressing",
  quality_check: "Quality control inspection",
  packed: "Garments packed",
  processing_completed: "Processing completed",
  ready_for_delivery: "Ready for delivery",
  ready: "Ready for delivery",
  completed: "Ready for delivery",
  "ready-for-delivery": "Out for delivery",
  delivery_rider_assigning: "Assigning delivery rider",
  delivery_rider_assigned: "Delivery rider assigned",
  delivery_rider_2_assigned: "Replacement delivery rider assigned",
  delivery_rider_accepted: "Delivery rider accepted",
  dispatch_otp_pending: "Store dispatch OTP verification",
  dispatch_otp_verified: "Store dispatch verified",
  out_for_delivery: "Out for delivery",
  delivery_otp_pending: "Delivery OTP verification",
  delivery_otp_verified: "Delivery OTP verified",
  delivery_failed: "Delivery incomplete – reassigning",
  delivery_rider_reassigning: "Auto-reassigning delivery rider",
  delivery_reassignment_required: "Delivery pending – reassignment required",
  handover_rider_assigned: "Transfer captain assigned",
  handover_otp_pending: "Handover OTP verification",
  pickup_failed: "Pickup unsuccessful",
  customer_unavailable: "Customer unavailable",
  store_rejected: "Store rejected order",
  processing_hold: "Processing on hold",
  quality_issue: "Quality review pending",
  delivered: "Delivered",
  cancelled: "Cancelled",
  payment_failed: "Payment failed",
  refund_pending: "Refund pending",
  refunded: "Refunded",
};

const CANONICAL_STATUS_ALIASES: Record<string, OrderLifecycleStatus> = {
  pending: "placed",
  new: "placed",
  pending_partner_acceptance: "placed",
  order_created: "placed",
  order_placed: "placed",
  accepted: "partner_accepted",
  searching: "rider_searching",
  rider_assigned: "pickup_rider_assigned",
  rider_accepted: "pickup_rider_accepted",
  picked: "picked_up",
  "at-partner": "at_store",
  "at-store": "at_store",
  at_partner: "at_store",
  processing_started: "processing",
  in_wash: "washing",
  ready: "ready_for_delivery",
  "ready-for-delivery": "out_for_delivery",
};

export function normalizeOrderStatus(
  rawStatus?: string | null,
  canonicalStatus?: string | null,
): string {
  const candidate = String(canonicalStatus || rawStatus || "placed")
    .trim()
    .toLowerCase();
  if (!candidate) return "placed";
  return CANONICAL_STATUS_ALIASES[candidate] || candidate;
}

export function getUnifiedStatusLabel(
  rawStatus?: string | null,
  canonicalStatus?: string | null,
  backendLabel?: string | null,
): string {
  if (backendLabel && backendLabel.trim()) return backendLabel.trim();
  const rawLower = String(canonicalStatus || rawStatus || "").trim().toLowerCase();
  if (rawLower && ORDER_STATUS_LABEL[rawLower]) return ORDER_STATUS_LABEL[rawLower];
  const norm = normalizeOrderStatus(rawStatus, canonicalStatus);
  return (
    ORDER_STATUS_LABEL[norm] ||
    norm
      .replace(/[_-]+/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

export type ZomatoOperationalStage =
  | "preparing"
  | "ready"
  | "out_for_delivery"
  | "delivered"
  | "cancelled";

export function getZomatoStageForStatus(
  rawStatus?: string | null,
  canonicalStatus?: string | null,
): ZomatoOperationalStage {
  const norm = normalizeOrderStatus(rawStatus, canonicalStatus);
  if (
    [
      "cancelled",
      "store_rejected",
      "pickup_failed",
      "customer_unavailable",
      "payment_failed",
      "refund_pending",
      "refunded",
    ].includes(norm)
  ) {
    return "cancelled";
  }
  if (["delivered", "delivery_otp_verified"].includes(norm)) {
    return "delivered";
  }
  if (
    [
      "out_for_delivery",
      "delivery_otp_pending",
      "dispatch_otp_verified",
      "delivery_failed",
      "delivery_rider_reassigning",
      "delivery_reassignment_required",
    ].includes(norm)
  ) {
    return "out_for_delivery";
  }
  if (
    [
      "packed",
      "processing_completed",
      "ready_for_delivery",
      "ready",
      "completed",
      "delivery_rider_assigning",
      "delivery_rider_assigned",
      "delivery_rider_2_assigned",
      "delivery_rider_accepted",
      "dispatch_otp_pending",
    ].includes(norm)
  ) {
    return "ready";
  }
  return "preparing";
}

export function orderStageIndex(status: OrderLifecycleStatus): number {
  const norm = normalizeOrderStatus(status) as OrderLifecycleStatus;
  const index = ORDER_LIFECYCLE.indexOf(norm);
  return index < 0 ? 0 : index;
}

export function isOrderAfter(
  status: OrderLifecycleStatus,
  reference: OrderLifecycleStatus,
): boolean {
  if (normalizeOrderStatus(status) === "cancelled") return false;
  return orderStageIndex(status) >= orderStageIndex(reference);
}

export type OrderParty = {
  id: string;
  name: string;
  phone: string;
};

export type OrderRiderParty = OrderParty & {
  vehicle: string;
  plate: string;
  rating: number;
  trips: string;
  latitude?: number;
  longitude?: number;
  lat?: number;
  lng?: number;
  heading?: number;
  speed?: number;
};

export type OrderPartnerParty = OrderParty & {
  image: string;
  city: string;
  latitude?: number;
  longitude?: number;
  lat?: number;
  lng?: number;
};

export type OrderLine = {
  id: string;
  name: string;
  qty: number;
  price: number;
  partnerId?: string;
  partnerName?: string;
  categoryName?: string;
  unit?: string;
};

export type OrderAddress = {
  label: string;
  line: string;
  city: string;
  phone: string;
  latitude?: number;
  longitude?: number;
  lat?: number;
  lng?: number;
};

export type OrderTotals = {
  itemsTotal: number;
  pickup: number;
  delivery: number;
  handling: number;
  gst: number;
  discount: number;
  grandTotal: number;
};

export type OrderEvent = {
  id: string;
  status: OrderLifecycleStatus;
  label: string;
  /** ISO timestamp. */
  at: string;
  /** Which app/actor moved the order forward. */
  actor: "customer" | "partner" | "rider" | "admin" | "system";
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

/** The single shared order entity. */
export type Order = {
  id: string;
  code: string;
  status: OrderLifecycleStatus;
  canonicalStatus?: string;
  statusLabel?: string;
  zomatoStage?: ZomatoOperationalStage;
  createdAt: string;
  updatedAt: string;
  customer: OrderParty;
  partner: OrderPartnerParty;
  rider: OrderRiderParty | null;
  serviceLabel: string;
  items: OrderLine[];
  totals: OrderTotals;
  address: OrderAddress;
  pickup: { date: string; slot: string; express: boolean };
  delivery: { date: string; slot: string };
  payment: { mode: "online" | "cod" | "wallet"; label: string; note: string; paid: boolean };
  /** OTPs the rider collects at pickup and at delivery. */
  otp: { pickup: string; delivery: string };
  events: OrderEvent[];
  cancelledReason: string | null;
  splitGroupId?: string | null;
  siblingOrderIds?: string[];
  partnerIndex?: number | null;
  partnerCount?: number | null;
  deliveryFleetMode?: string;
  usesOwnRiders?: boolean;
  garmentDefects?: GarmentDefect[];
  hasDefectsReported?: boolean;
  riderLocation?: {
    lat: number;
    lng: number;
    latitude?: number;
    longitude?: number;
    heading?: number;
    speed?: number;
    updatedAt?: string;
  } | null;
};

export type PlaceOrderPayload = {
  /** Optional: the backend resolves it from the bearer token when omitted. */
  customerId?: string;
  partnerId?: string;
  partnerName?: string;
  items: OrderLine[];
  addressId?: string;
  address?: OrderAddress;
  pickup: { date: string; slot: string; express: boolean };
  delivery?: { date: string; slot: string };
  payment: {
    mode: "online" | "cod" | "wallet";
    label: string;
    note?: string;
    paymentId?: string;
    gatewayPaymentId?: string;
  };
  totals?: Partial<OrderTotals>;
  serviceLabel?: string;
  couponCode?: string;
  isExpress?: boolean;
  expressFee?: number;
};
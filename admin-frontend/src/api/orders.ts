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

export type AdminOrder = {
  id: string;
  code?: string;
  customer: string;
  phone: string;
  service: string;
  city: string;
  partner: string;
  rider: string;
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
  customer: string;
  partner: string;
  rider: string;
  status: keyof typeof ORDER_STATUS_LABEL;
  statusLabel: string;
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
  hasDefectsReported?: boolean;
  financials?: AdminOrderFinancials;
};

const money = (value: number) => `₹${value.toLocaleString("en-IN")}`;

/** Lifecycle status → the label this console displays. */
const STATUS_LABEL: Record<string, OrderStatus> = {
  placed: "Pending",
  pending_partner_acceptance: "Pending",
  partner_accepted: "Accepted",
  rider_searching: "Accepted",
  pickup_rider_assigned: "Pickup Assigned",
  rider_assigned: "Pickup Assigned",
  pickup_rider_accepted: "Pickup Assigned",
  rider_accepted: "Pickup Assigned",
  pickup_otp_pending: "Pickup Assigned",
  picked_up: "Picked up",
  at_partner: "Picked up",
  processing: "Processing",
  washing: "Processing",
  dry_cleaning: "Processing",
  ironing: "Processing",
  ready_for_delivery: "Ready for delivery",
  ready: "Ready for delivery",
  completed: "Ready for delivery",
  delivery_rider_assigned: "Delivery Assigned",
  delivery_rider_accepted: "Delivery Assigned",
  dispatch_otp_pending: "Delivery Assigned",
  out_for_delivery: "Out for delivery",
  delivery_otp_pending: "Out for delivery",
  delivered: "Delivered",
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

  return {
    id: row.code,
    code: row.code,
    customer: row.customer,
    phone: "",
    service: row.statusLabel,
    city: row.city,
    partner: row.partner,
    rider: row.rider,
    status: isRefunded ? "Refunded" : (STATUS_LABEL[rawStatusLower] ?? "Pending"),
    rawStatus: row.status,
    payment: isRefunded ? "Refunded" : isCodMode ? "COD" : "Paid",
    ...(row.paymentMode !== undefined ? { paymentMode: row.paymentMode } : {}),
    ...(row.paymentStatus !== undefined ? { paymentStatus: row.paymentStatus } : {}),
    paymentReceived: isPaymentReceived,
    placedAt: row.placedOn,
    total: money(row.amount),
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
  items: { name: string; qty: number; price: string }[];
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
  partnerData?: {
    id?: string;
    name?: string;
    phone?: string;
    address?: string;
    city?: string;
  } | null;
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
  rider_searching: 2,
  pickup_rider_assigned: 2,
  rider_assigned: 2,
  "Pickup Assigned": 2,
  pickup_rider_accepted: 2,
  rider_accepted: 2,
  pickup_otp_pending: 2,
  picked_up: 3,
  "Picked up": 3,
  at_partner: 3,
  dropped_at_partner: 3,
  processing: 4,
  Processing: 4,
  in_wash: 4,
  "In wash": 4,
  washing: 4,
  dry_cleaning: 4,
  ironing: 4,
  ready_for_delivery: 5,
  "Ready for delivery": 5,
  completed: 5,
  ready: 5,
  delivery_rider_assigned: 5,
  "Delivery Assigned": 5,
  delivery_rider_accepted: 5,
  dispatch_otp_pending: 5,
  out_for_delivery: 5,
  "Out for delivery": 5,
  delivery_otp_pending: 5,
  delivered: 6,
  Delivered: 6,
  cancelled: 99,
  Cancelled: 99,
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
  }[] = [
    {
      label: "Order placed",
      stageRank: 1,
      statuses: ["placed", "pending", "pending_partner_acceptance", "new", "order_created"],
      fallbackTime: createdAt,
    },
    {
      label: "Partner accepted",
      stageRank: 2,
      statuses: ["partner_accepted", "accepted", "store_accepted"],
    },
    {
      label: "Rider assigned",
      stageRank: 2,
      statuses: [
        "pickup_rider_assigned",
        "rider_assigned",
        "rider_searching",
        "pickup_rider_accepted",
        "rider_accepted",
        "pickup_otp_pending",
      ],
    },
    {
      label: "Picked up",
      stageRank: 3,
      statuses: ["picked_up", "at_partner", "dropped_at_partner"],
    },
    {
      label: "In Processing",
      stageRank: 4,
      statuses: ["processing", "washing", "ironing", "dry_cleaning", "in_wash"],
    },
    {
      label: "Processing completed",
      stageRank: 5,
      statuses: ["ready_for_delivery", "ready", "completed"],
    },
    {
      label: "Out for delivery",
      stageRank: 5,
      statuses: ["out_for_delivery", "delivery_rider_assigned", "delivery_rider_accepted", "delivery_otp_pending"],
    },
    {
      label: "Delivered",
      stageRank: 6,
      statuses: ["delivered"],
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

    // 4. Milestone done evaluation with forward progression
    let done = Boolean(matchedEvent) || Boolean(bStep?.done);
    if (!done && !isCancelled) {
      if (isFirstStage) {
        done = true;
      } else if (currentRank >= stage.stageRank) {
        done = true;
      }
    }

    // Special case: "Rider assigned" is done if rider details or ride exists
    if (stage.label === "Rider assigned" && (order.rider?.id || (order.rider && order.rider !== "Unassigned") || order.assignedRiderId)) {
      done = true;
    }

    // 5. Compute formatted time string
    let atStr = "—";
    if (matchedEvent?.at) {
      atStr = time(matchedEvent.at);
    } else if (bStep?.at || bStep?.time) {
      atStr = time(bStep.at || bStep.time);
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

  return {
    ...toAdminOrder({
      id: order.id || order._id,
      code: order.code,
      customer: order.customer?.name || order.customerName || "Customer",
      partner: order.partner?.name || "QuickPress Partner",
      rider: order.rider?.name ?? "Unassigned",
      status: order.status,
      statusLabel: ORDER_STATUS_LABEL[order.status as keyof typeof ORDER_STATUS_LABEL] ?? order.status,
      amount: order.totals?.grandTotal || order.pricing?.total || 0,
      placedOn: new Date(order.createdAt || Date.now()).toLocaleDateString("en-CA"),
      city: order.partner?.city || order.address?.city || "",
      paymentMode: order.payment?.mode || order.payment?.method || "online",
      cancellationReason: cancReason,
      cancelledBy: order.cancelledBy,
      slaBreached: order.slaBreached,
      autoCancelled: order.autoCancelled,
      refundStatus: order.payment?.refundStatus || order.paymentStatus,
      refundAmount: order.refundAmount,
      refundDate: order.refundDate,
      isReassigned: Boolean(order.reassignment || order.isReassigned),
      reassignment: order.reassignment,
      custody: order.custody,
    }),
    phone: order.customer?.phone || order.customerPhone || "",
    service: order.serviceLabel || "Laundry Service",
    address: `${order.address?.line || order.address?.street || ""}, ${order.address?.city || ""}`,
    slot: `${order.pickup?.date || "Today"} · ${order.pickup?.slot || order.slot || ""}`,
    cancellationReason: cancReason,
    cancelledBy: order.cancelledBy,
    slaBreached: order.slaBreached,
    autoCancelled: order.autoCancelled,
    refundStatus: order.payment?.refundStatus || order.paymentStatus,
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
    items: (order.items || []).map((item: any) => ({
      name: item.name,
      qty: item.qty || item.quantity || 1,
      price: money((item.qty || item.quantity || 1) * (item.price || 0)),
    })),
    timeline,
    partnerData: {
      id: order.partnerId || order.partner?.id || "",
      name: order.partner?.name || order.partnerName || "Partner Laundry Hub",
      phone: order.partner?.phone || order.partnerPhone || "",
      address: order.partner?.address || "",
      city: order.partner?.city || order.city || "",
    },
    riderData: {
      id: order.riderId || order.rider?.id || "",
      name: order.rider?.name || (typeof order.rider === "string" ? order.rider : "Unassigned"),
      phone: order.rider?.phone || order.riderPhone || "",
      vehicle: order.rider?.vehicle || "Delivery Vehicle",
      plate: order.rider?.plate || "",
    },
    distanceKm: order.distanceKm || order.distance || order.routing?.distanceKm || 3.8,
    rawTotals: {
      subtotal: order.totals?.subtotal || order.pricing?.subtotal || 220,
      deliveryFee: order.totals?.deliveryFee || order.pricing?.deliveryFee || 40,
      tax: order.totals?.tax || order.pricing?.tax || 18,
      discount: order.totals?.discount || order.pricing?.discount || 0,
      grandTotal: order.totals?.grandTotal || order.pricing?.total || 278,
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
export async function changeOrderStatus(orderId: string, status: string, reason?: string) {
  if (status === "Cancelled" || status === "cancelled") {
    await apiPostJson(`/api/admin/orders/${orderId}/cancel`, { reason: reason || "Cancelled by admin" });
  } else {
    await apiPostJson(`/api/admin/orders/${orderId}/status`, { status, reason: reason || `Updated to ${status} by admin` });
  }
  return { ok: true as const, orderId, status };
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
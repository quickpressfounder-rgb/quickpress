import {
  BadgeCheck,
  Bike,
  CheckCircle2,
  FileText,
  Info,
  PackageCheck,
  Shirt,
  Truck,
  WashingMachine,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import type { OrderStage } from "../../data/partner-orders-mock";

export type OrderActionId =
  | "accept"
  | "reject"
  | "confirm_handover"
  | "start_pickup"
  | "picked_up"
  | "start_washing"
  | "washing_complete"
  | "start_ironing"
  | "mark_ready"
  | "assign_rider"
  | "mark_delivered"
  | "view_invoice"
  | "view_reason";

export type OrderAction = {
  id: OrderActionId;
  label: string;
  icon: LucideIcon;
  intent: "primary" | "secondary" | "danger";
  /** Stage the order moves to when the action succeeds (null = UI only). */
  nextStage: OrderStage | null;
  timelineLabel?: string;
};

/** True ONLY once Captain has reached the Partner store and initiated garment drop-off. */
export function hasRiderHandedOverToStore(order: any): boolean {
  if (!order) return false;
  const rawStatus = String(order.canonicalStatus || order.status || "").toLowerCase().trim();
  const custody = String(order.custody || "").toLowerCase().trim();
  return Boolean(
    order.stage === "at_partner" ||
      rawStatus === "at_partner" ||
      rawStatus === "at_store" ||
      rawStatus === "store_received" ||
      rawStatus === "store_drop_confirmed" ||
      order.riderHandoverInitiated === true ||
      Boolean(order.droppedAtPartnerAt || order.droppedAtStoreAt || order.receivedAtStoreAt) ||
      custody === "partner" ||
      custody === "partner_store"
  );
}

/** True once Partner store has physically confirmed receiving garments from Captain. */
export function isOrderHandoverConfirmed(order: any, confirmedHandoverIds?: Set<string>): boolean {
  if (!order) return false;
  const rawStatus = String(order.canonicalStatus || order.status || "").toLowerCase().trim();
  return Boolean(
    order.partnerHandoverConfirmed ||
      (order.id && confirmedHandoverIds?.has(order.id)) ||
      (order.code && confirmedHandoverIds?.has(order.code)) ||
      rawStatus === "store_received" ||
      Boolean(order.processingStartedAt)
  );
}

/** Remaining processing seconds derived from expectedReadyAt / estimatedReadyAt. */
export function computeRemainingProcessingSeconds(order: any): number {
  const readyAt = order?.expectedReadyAt || order?.estimatedReadyAt;
  if (readyAt) {
    const parsed = new Date(readyAt).getTime();
    if (Number.isFinite(parsed)) {
      return Math.max(0, Math.floor((parsed - Date.now()) / 1000));
    }
  }
  const mins = Number(order?.processingEstimateMinutes || order?.prepTimeMinutes || 120);
  return Math.max(0, mins * 60);
}

/**
 * Stage → available partner actions. Pure data so the same map drives both
 * the compact card actions and the full order details action bar.
 */
export function getOrderActions(
  stage: OrderStage,
  isDryClean = false,
  partnerHandoverConfirmed = false,
): OrderAction[] {
  switch (stage) {
    case "new":
      return [
        {
          id: "accept",
          label: "Accept Order",
          icon: CheckCircle2,
          intent: "primary",
          nextStage: "accepted",
          timelineLabel: "Accepted by store",
        },
        { id: "reject", label: "Reject", icon: X, intent: "danger", nextStage: "cancelled" },
      ];
    case "accepted":
    case "pickup_pending":
      // Clothes are being picked up by Captain. Strictly NO processing action until clothes reach store!
      return [];
    case "at_partner":
      if (!partnerHandoverConfirmed) {
        return [
          {
            id: "confirm_handover",
            label: "Confirm Handover from Captain",
            icon: PackageCheck,
            intent: "primary",
            nextStage: "at_partner",
            timelineLabel: "Handover confirmed by store",
          },
        ];
      }
      return [
        {
          id: "start_washing",
          label: isDryClean ? "Start Dry Cleaning" : "Start Washing & Processing",
          icon: WashingMachine,
          intent: "primary",
          nextStage: "washing",
          timelineLabel: "Processing started",
        },
      ];
    case "washing":
    case "dry_cleaning":
    case "ironing":
      return [
        {
          id: "mark_ready",
          label: "Process Complete / Ready for Delivery",
          icon: BadgeCheck,
          intent: "primary",
          nextStage: "ready",
          timelineLabel: "Ready for delivery",
        },
      ];
    case "ready":
      return [];
    case "completed":
      return [
        { id: "view_invoice", label: "View Invoice", icon: FileText, intent: "secondary", nextStage: null },
      ];
    case "cancelled":
      return [
        { id: "view_reason", label: "View Reason", icon: Info, intent: "secondary", nextStage: null },
      ];
    default:
      return [];
  }
}

export const ACTION_INTENT_CLASS: Record<OrderAction["intent"], string> = {
  primary:
    "bg-primary text-primary-foreground shadow-cta hover:brightness-[1.03] disabled:opacity-70",
  secondary:
    "border border-border bg-card text-foreground hover:border-primary/60 disabled:opacity-70",
  danger:
    "border border-destructive/30 bg-destructive/5 text-destructive hover:bg-destructive/10 disabled:opacity-70",
};

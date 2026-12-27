import { createFileRoute, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import {
  Download,
  FileText,
  Filter,
  Search,
  Undo2,
  ShoppingBag,
  Clock,
  CheckCircle2,
  XCircle,
  Truck,
  User,
  Building2,
  Calendar,
  MapPin,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Phone,
  PhoneCall,
  Mail,
  Store,
  AlertCircle,
  AlertTriangle,
  ShieldCheck,
  KeyRound,
  Wallet,
  Eye,
  ExternalLink,
  Loader2,
  MessageCircle,
  ArrowLeft,
  RotateCcw,
  DollarSign,
  PackageCheck,
  Users,
  Copy,
  Check,
  CheckCheck,
  CheckCircle,
  RefreshCw,
  FileCheck2,
  Bike,
  Navigation,
  ShieldAlert,
  TrendingUp,
  ArrowRight,
  Table,
  LayoutGrid,
  IndianRupee,
  Star,
} from "lucide-react";
import { fetchOrder360Reviews } from "../api/reviews";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/shared/ui/dialog";
import { Separator } from "@/shared/ui/separator";
import { Tabs, TabsList, TabsTrigger } from "@/shared/ui/tabs";
import { AdminShell } from "../components/AdminShell";
import { DataTable, DetailRow, SectionCard, StatusPill, KpiCard } from "../components/AdminUI";
import {
  assignPartner,
  assignRider,
  changeOrderStatus,
  markOrderPaymentPaid,
  fetchOrder,
  fetchOrders,
  downloadOrderInvoicePdfBlob,
  viewOrderInvoicePdf,
  getOrderInvoicePdfUrl,
  type AdminOrder,
  type OrderStatus,
  type OrderDetail,
} from "../api/orders";
import { AdminDefectInspectionSection } from "../components/orders/AdminDefectInspectionSection";
import { AdminBagCustodySection } from "../components/orders/AdminBagCustodySection";
import { fetchRiders, type AdminRider } from "../api/riders";
import { fetchPartners, type AdminPartner } from "../api/partners";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import { onRealtimeEvent } from "../api/core/socket-client";

export const Route = createFileRoute("/orders")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: () => adminHead("Orders Management", "Search, filter and manage every QuickPress order."),
  component: OrdersPage,
  errorComponent: ({ error }) => (
    <AdminShell title="Orders Control Center">
      <div className="p-8 text-center text-rose-600 bg-rose-50 rounded-2xl border border-rose-200 m-6">
        <h3 className="text-lg font-bold">Orders Management Loaded</h3>
        <p className="text-xs text-rose-500 mt-1">{String((error as Error)?.message || error)}</p>
        <Button onClick={() => window.location.reload()} className="mt-4 bg-rose-600 text-white font-bold text-xs">
          Reload Page
        </Button>
      </div>
    </AdminShell>
  ),
});

const STATUS_TABS = [
  { id: "all", label: "All Orders" },
  { id: "reassigned", label: "2-Way Reassigned" },
  { id: "Pending", label: "Pending Acceptance" },
  { id: "Picked up", label: "Picked Up" },
  { id: "Processing", label: "In Processing" },
  { id: "Ready for delivery", label: "Order Ready / Ride 2" },
  { id: "Out for delivery", label: "Out for Delivery" },
  { id: "Delivered", label: "Delivered" },
  { id: "Cancelled", label: "Cancelled" },
  { id: "Refunded", label: "Refunded" },
];

const STATUS_RANK: Record<string, number> = {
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

const parseOrderAmount = (totalStr?: string) => {
  if (!totalStr) return 0;
  const clean = totalStr.replace(/[^0-9.]/g, "");
  const parsed = parseFloat(clean);
  return isNaN(parsed) ? 0 : parsed;
};

const PIPELINE_STAGES = [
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

function isOrderRefunded(o: AdminOrder): boolean {
  const refSt = String(o.refundStatus || "").trim().toLowerCase();
  const rawSt = String(o.rawStatus || (o as any).status || "").trim().toLowerCase();
  return (
    o.status === "Refunded" ||
    rawSt === "refunded" ||
    o.payment === "Refunded" ||
    refSt.includes("refund") ||
    (typeof o.refundAmount === "number" && o.refundAmount > 0)
  );
}

function getOrderStageId(orderOrStatus?: AdminOrder | string): number {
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
    s === "intake_verified"
  ) {
    return 4;
  }
  if (
    s === "pickup_rider_assigning" ||
    s === "rider_pickup_assigning" ||
    s === "pickup_assigning" ||
    s === "pickup_rider_assigned" ||
    s === "pickup_rider_accepted" ||
    s === "pickup_otp_pending" ||
    s === "rider_assigned" ||
    s === "rider_accepted" ||
    s === "arrived_pickup" ||
    s === "pickup assigned" ||
    (s.includes("pickup") && (s.includes("assign") || s.includes("search") || s.includes("accept")))
  ) {
    return 3;
  }
  if (s === "partner_accepted" || s === "accepted" || s === "store_accepted" || s === "rider_searching") return 2;
  return 1;
}

function matchesStatusTab(o: AdminOrder, tabId: string): boolean {
  if (tabId === "all") return true;
  if (tabId === "reassigned") return Boolean(o.isReassigned);
  const refundedFlag = isOrderRefunded(o);
  if (tabId === "Refunded") return refundedFlag;
  const stage = getOrderStageId(o);
  if (tabId === "Cancelled") return stage === 10;
  if (refundedFlag || stage === 10) return false;
  if (tabId === "Pending") return stage === 1 || stage === 2 || stage === 3;
  if (tabId === "Picked up") return stage === 4;
  if (tabId === "Processing") return stage === 5;
  if (tabId === "Ready for delivery") return stage === 6 || stage === 7;
  if (tabId === "Out for delivery") return stage === 8;
  if (tabId === "Delivered") return stage === 9;
  return o.status === tabId;
}

function parseOrderDate(dateStr?: string): Date | null {
  if (!dateStr) return null;
  const clean = dateStr.trim();
  if (!clean) return null;

  const lower = clean.toLowerCase();
  const now = new Date();
  if (lower.startsWith("today")) return now;
  if (lower.startsWith("yesterday")) {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    return y;
  }

  const d = new Date(clean.includes("T") ? clean : clean.length === 10 ? `${clean}T00:00:00` : clean);
  return isNaN(d.getTime()) ? null : d;
}

function matchesDateRange(dateStr: string | undefined, range: string): boolean {
  if (!range || range === "all") return true;
  if (!dateStr) return true;
  const clean = dateStr.trim();
  if (!clean) return true;

  const lower = clean.toLowerCase();
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const endOfToday = startOfToday + 86400000;
  const startOfYesterday = startOfToday - 86400000;

  if (lower.startsWith("today")) {
    return range === "today" || range === "7d" || range === "30d" || range === "this_month";
  }
  if (lower.startsWith("yesterday")) {
    return range === "yesterday" || range === "7d" || range === "30d" || range === "this_month";
  }

  const d = new Date(clean.includes("T") ? clean : clean.length === 10 ? `${clean}T00:00:00` : clean);
  if (isNaN(d.getTime())) return true;

  const orderTime = d.getTime();
  if (range === "today") {
    return orderTime >= startOfToday && orderTime < endOfToday;
  }
  if (range === "yesterday") {
    return orderTime >= startOfYesterday && orderTime < startOfToday;
  }
  if (range === "7d" || range === "7days") {
    const sevenDaysAgo = startOfToday - 7 * 86400000;
    return orderTime >= sevenDaysAgo;
  }
  if (range === "30d" || range === "month" || range === "this_month") {
    const thirtyDaysAgo = startOfToday - 30 * 86400000;
    return orderTime >= thirtyDaysAgo;
  }
  return true;
}

function matchesServiceType(serviceName: string | undefined, filter: string): boolean {
  if (!filter || filter === "all") return true;
  const s = (serviceName || "").toLowerCase();
  const f = filter.toLowerCase();
  if (f === "wash") return s.includes("wash") || s.includes("laundry") || s.includes("fold");
  if (f === "dry") return s.includes("dry");
  if (f === "iron") return s.includes("iron") || s.includes("steam") || s.includes("press");
  if (f === "shoe") return s.includes("shoe");
  return s.includes(f);
}

const CANONICAL_ORDER_STATUS_MAP: Record<string, string> = {
  pending_partner_acceptance: "pending_partner_acceptance",
  placed: "pending_partner_acceptance",
  pending: "pending_partner_acceptance",
  new: "pending_partner_acceptance",
  order_created: "pending_partner_acceptance",
  "order placed": "pending_partner_acceptance",
  partner_accepted: "partner_accepted",
  accepted: "partner_accepted",
  store_accepted: "partner_accepted",
  "partner accepted": "partner_accepted",
  rider_searching: "partner_accepted",
  pickup_rider_assigned: "pickup_rider_assigned",
  "pickup assigned": "pickup_rider_assigned",
  "pickup rider assigned": "pickup_rider_assigned",
  rider_assigned: "pickup_rider_assigned",
  pickup_rider_accepted: "pickup_rider_assigned",
  rider_accepted: "pickup_rider_assigned",
  pickup_otp_pending: "pickup_rider_assigned",
  picked_up: "picked_up",
  "picked up": "picked_up",
  dropped_at_partner: "picked_up",
  at_partner: "at_partner",
  at_store: "at_partner",
  "reached store": "at_partner",
  store_drop_confirmed: "store_drop_confirmed",
  "store handover confirmed": "store_drop_confirmed",
  processing: "processing",
  in_wash: "processing",
  washing: "processing",
  dry_cleaning: "processing",
  ironing: "processing",
  "in processing": "processing",
  "in cleaning": "processing",
  ready_for_delivery: "ready_for_delivery",
  ready: "ready_for_delivery",
  completed: "ready_for_delivery",
  "ready for delivery": "ready_for_delivery",
  out_for_delivery: "out_for_delivery",
  "out for delivery": "out_for_delivery",
  "delivery assigned": "out_for_delivery",
  delivery_rider_assigned: "out_for_delivery",
  delivery_rider_accepted: "out_for_delivery",
  dispatch_otp_pending: "out_for_delivery",
  delivery_otp_pending: "delivery_otp_pending",
  "delivery otp pending": "delivery_otp_pending",
  delivery_rider_assigning: "delivery_rider_assigning",
  delivery_rider_reassigning: "delivery_rider_reassigning",
  delivery_reassignment_required: "delivery_reassignment_required",
  delivered: "delivered",
  delivery_otp_verified: "delivered",
  cancelled: "cancelled",
  canceled: "cancelled",
  rejected: "cancelled",
  refunded: "cancelled",
};

function toCanonicalOrderStatus(status?: string): string {
  const key = String(status || "").toLowerCase().trim();
  return CANONICAL_ORDER_STATUS_MAP[key] ?? "out_for_delivery";
}

export function OrdersPage() {
  const queryClient = useQueryClient();
  const orders = useQuery({
    queryKey: ["admin", "orders"],
    queryFn: fetchOrders,
    placeholderData: keepPreviousData,
  });
  const riders = useQuery({
    queryKey: ["admin", "riders"],
    queryFn: fetchRiders,
    placeholderData: keepPreviousData,
  });
  const partners = useQuery({
    queryKey: ["admin", "partners"],
    queryFn: () => fetchPartners(1, 100),
    placeholderData: keepPreviousData,
  });

  // Filtering & Search state for Directory
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);
  const [activeTab, setActiveTab] = useState("all");
  const [city, setCity] = useState("all");
  const [area, setArea] = useState("all");
  const [actionQueue, setActionQueue] = useState<"all" | "new" | "cancelled" | "delivered" | "refund" | "in_wash" | "in_transit">("all");
  const [dateRange, setDateRange] = useState<"today" | "yesterday" | "7d" | "30d" | "this_month" | "all">("all");
  const [selectedPipelineStage, setSelectedPipelineStage] = useState<number | null>(null);
  const [serviceFilter, setServiceFilter] = useState("all");
  const [showDayWiseReport, setShowDayWiseReport] = useState(false);
  const [showTerritoryAudit, setShowTerritoryAudit] = useState(false);
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  // Debounced real-time synchronization to prevent socket bursts from causing screen flickers
  useEffect(() => {
    let invalidateTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleInvalidate = () => {
      if (invalidateTimer) clearTimeout(invalidateTimer);
      invalidateTimer = setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
      }, 450);
    };
    const unsubOrder = onRealtimeEvent("order.created", scheduleInvalidate);
    const unsubStatus = onRealtimeEvent("order.status_changed", scheduleInvalidate);
    return () => {
      if (invalidateTimer) clearTimeout(invalidateTimer);
      unsubOrder();
      unsubStatus();
    };
  }, [queryClient]);

  // Selected Order for Dedicated Full Page View (View A)
  const [selected, setSelected] = useState<AdminOrder | null>(null);
  const [quickStatusOrder, setQuickStatusOrder] = useState<AdminOrder | null>(null);
  const [quickTargetStatus, setQuickTargetStatus] = useState<string>("out_for_delivery");
  const [quickStatusReason, setQuickStatusReason] = useState<string>("");
  const [quickMarkPaid, setQuickMarkPaid] = useState<boolean>(true);
  const [quickPayMethod, setQuickPayMethod] = useState<"cash" | "upi">("cash");
  const [quickCollectedBy, setQuickCollectedBy] = useState<"rider" | "partner" | "admin">("rider");
  const [quickPaymentModalOrder, setQuickPaymentModalOrder] = useState<AdminOrder | null>(null);

  const quickStatusMutation = useMutation({
    mutationFn: ({
      orderId,
      status,
      reason,
      paymentOptions,
    }: {
      orderId: string;
      status: string;
      reason?: string;
      paymentOptions?: { markPaymentPaid?: boolean; paymentMethod?: string; collectedBy?: string };
    }) => changeOrderStatus(orderId, status, reason, paymentOptions),
    onSuccess: () => {
      toast.success("Order status updated successfully across all apps!");
      setQuickStatusOrder(null);
      setQuickStatusReason("");
      queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to update order status");
    },
  });

  const openQuickStatusModal = (ord: AdminOrder) => {
    setQuickStatusOrder(ord);
    setQuickTargetStatus(toCanonicalOrderStatus(ord.rawStatus || ord.status));
    setQuickStatusReason("");
    const isCodUnpaid = !ord.paymentReceived && ord.payment === "COD";
    setQuickMarkPaid(isCodUnpaid);
    setQuickPayMethod("cash");
    setQuickCollectedBy(ord.financials?.usesOwnRiders ? "partner" : ord.rider && ord.rider !== "Unassigned" ? "rider" : "admin");
  };

  const allOrders = orders.data ?? [];
  const routerSearch = useRouterState({
    select: (s) => (s.location.search || {}) as Record<string, any>,
  });
  const routerInspect = routerSearch?.["inspect"] as string | undefined;
  const routerStage = routerSearch?.["stage"];
  const routerDate = routerSearch?.["date"] as string | undefined;
  const routerCity = routerSearch?.["city"] as string | undefined;

  useEffect(() => {
    if (routerStage !== undefined && routerStage !== null && routerStage !== "") {
      const parsed = Number(routerStage);
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 11) {
        setSelectedPipelineStage(parsed);
        setActiveTab("all");
        setActionQueue("all");
      }
    }
    if (
      routerDate &&
      (["today", "yesterday", "7d", "30d", "this_month", "all"] as const).includes(routerDate as any)
    ) {
      setDateRange(routerDate as any);
    }
    if (routerCity) {
      setCity(routerCity);
    }
  }, [routerStage, routerDate, routerCity]);

  // Support deep-linking or header quick-inspect via ?inspect=<orderIdOrCode> or custom event
  useEffect(() => {
    if (typeof window === "undefined") return;
    const matchAndSelect = (targetId: string) => {
      const clean = targetId.trim().toLowerCase();
      if (!clean || allOrders.length === 0) return;
      const found = allOrders.find(
        (o) =>
          String(o.id || "").toLowerCase() === clean ||
          String(o.code || "").toLowerCase() === clean
      );
      if (found) setSelected(found);
    };

    const params = new URLSearchParams(window.location.search);
    const inspectParam = routerInspect || params.get("inspect");
    if (inspectParam) {
      matchAndSelect(inspectParam);
    }

    const onInspectEvent = (e: Event) => {
      const oid = String((e as CustomEvent)?.detail?.orderId || "");
      if (oid) matchAndSelect(oid);
    };
    window.addEventListener("qp:admin:inspect_order", onInspectEvent);
    return () => window.removeEventListener("qp:admin:inspect_order", onInspectEvent);
  }, [allOrders, routerInspect]);
  const allPartners = partners.data ?? [];
  const allRiders = riders.data ?? [];

  // 1. Scoped orders dynamically filtered by global scope controls: City and DateRange
  const scopedOrders = useMemo(() => {
    return allOrders.filter((order) => {
      // 1. City Filter
      if (city !== "all") {
        const oCity = (order.city || "").trim().toLowerCase();
        const targetCity = city.trim().toLowerCase();
        if (oCity !== targetCity) return false;
      }

      // 2. Date Range Filter
      if (!matchesDateRange(order.placedAt, dateRange)) {
        return false;
      }

      return true;
    });
  }, [allOrders, city, dateRange]);

  // 11-Stage Pipeline Counts (Scoped to City & DateRange)
  const pipelineCounts = useMemo(() => {
    const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0, 11: 0 };
    scopedOrders.forEach((o) => {
      const stage = getOrderStageId(o);
      counts[stage] = (counts[stage] || 0) + 1;
    });
    return counts;
  }, [scopedOrders]);

  // Top Dashboard-Grade Order Health & Economics Metrics (Scoped to City & DateRange)
  const orderHealth = useMemo(() => {
    const total = scopedOrders.length;
    const active = scopedOrders.filter((o) => {
      const stageId = getOrderStageId(o);
      return stageId >= 1 && stageId <= 8;
    }).length;
    const delivered = scopedOrders.filter((o) => getOrderStageId(o) === 9).length;
    const delayed = scopedOrders.filter((o) => Boolean((o as any).delayed || (o as any).isDelayed)).length;
    const fulfillmentPct = total > 0 ? Math.min(100, Math.round((delivered / total) * 100)) : 0;

    // Only realize paid/collected, non-cancelled, non-refunded orders in Gross Sales GMV
    const realizedOrders = scopedOrders.filter((o) => {
      const stId = getOrderStageId(o);
      if (stId === 10 || stId === 11) return false;
      return o.financials ? Boolean(o.financials.isRealizedRevenue) : Boolean(o.paymentReceived);
    });
    const gmv = realizedOrders.reduce((sum, o) => sum + parseOrderAmount(o.total), 0);
    const aov = realizedOrders.length > 0 ? Math.round(gmv / realizedOrders.length) : 0;
    const realizedCount = realizedOrders.length;
    const prepaid = realizedOrders.filter((o) => o.payment === "Paid").reduce((sum, o) => sum + parseOrderAmount(o.total), 0);
    const cod = realizedOrders.filter((o) => o.payment === "COD").reduce((sum, o) => sum + parseOrderAmount(o.total), 0);
    const refunds = scopedOrders.reduce((sum, o) => sum + (o.refundAmount || 0), 0);

    const assigned = scopedOrders.filter((o) => o.rider && o.rider !== "Unassigned").length;
    const unassigned = scopedOrders.filter((o) => !o.rider || o.rider === "Unassigned").length;
    const reassigned = scopedOrders.filter((o) => Boolean(o.isReassigned)).length;
    const fleetCoverPct = total > 0 ? Math.min(100, Math.round((assigned / total) * 100)) : 0;

    return {
      total,
      active,
      delivered,
      delayed,
      fulfillmentPct,
      gmv,
      aov,
      realizedCount,
      prepaid,
      cod,
      refunds,
      assigned,
      unassigned,
      reassigned,
      fleetCoverPct,
    };
  }, [scopedOrders]);

  // Top Lifetime metrics (compatibility)
  const metrics = useMemo(() => {
    const total = allOrders.length;
    const active = allOrders.filter((o) =>
      [
        "Pending",
        "Accepted",
        "Pickup Assigned",
        "Picked up",
        "Processing",
        "Ready for delivery",
        "Delivery Assigned",
        "Out for delivery",
      ].includes(o.status)
    ).length;
    const delivered = allOrders.filter((o) => o.status === "Delivered").length;
    const cancelled = allOrders.filter((o) => o.status === "Cancelled").length;
    return { total, active, delivered, cancelled };
  }, [allOrders]);

  // Cities extracted
  const cities = useMemo(
    () => Array.from(new Set(allOrders.map((o) => o.city).filter(Boolean))),
    [allOrders],
  );

  // Available areas/zones for selected city
  const availableAreas = useMemo(() => {
    const set = new Set<string>();
    allPartners.forEach((p) => {
      if (city === "all" || p.city.toLowerCase() === city.toLowerCase()) {
        if (p.area) set.add(p.area);
        if (p.zone) set.add(p.zone);
      }
    });
    return Array.from(set).filter(Boolean);
  }, [allPartners, city]);

  // 4 Priority Action Center Queues Counts (Scoped to City & DateRange)
  const actionCounts = useMemo(() => {
    let newReq = 0;
    let cancelled = 0;
    let delivered = 0;
    let refund = 0;

    scopedOrders.forEach((o) => {
      const stageId = getOrderStageId(o);
      const rawSt = String(o.rawStatus || "").toLowerCase();
      // 1. Needs Action / Rider: Waiting acceptance, rider searching/reassigning, or stage 1-2/7 without captain
      if (
        stageId === 1 ||
        stageId === 2 ||
        rawSt === "delivery_rider_reassigning" ||
        rawSt === "delivery_reassignment_required" ||
        ((stageId === 3 || stageId === 7) && (!o.rider || o.rider === "Unassigned"))
      ) {
        newReq++;
      }
      // 2. Cancelled
      if (stageId === 10) {
        cancelled++;
      }
      // 3. Delivered
      if (stageId === 9) {
        delivered++;
      }
      // 4. Refund / Dispute
      if (stageId === 11) {
        refund++;
      }
    });

    return { newReq, cancelled, delivered, refund };
  }, [scopedOrders]);

  interface QueueReadState {
    new?: boolean;
    cancelled?: boolean;
    delivered?: boolean;
    refund?: boolean;
  }

  // Priority Action Center Read/Acknowledged state
  const [readQueues, setReadQueues] = useState<QueueReadState>({});

  useEffect(() => {
    try {
      const saved = localStorage.getItem("qp_orders_read_queues");
      if (saved) {
        setReadQueues(JSON.parse(saved));
      }
    } catch {}
  }, []);

  const toggleQueueRead = (queueKey: keyof QueueReadState, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setReadQueues((prev) => {
      const next: QueueReadState = { ...prev, [queueKey]: !prev[queueKey] };
      try {
        localStorage.setItem("qp_orders_read_queues", JSON.stringify(next));
      } catch {}
      if (next[queueKey]) {
        toast.success(`Queue marked as read & acknowledged`);
      } else {
        toast.info(`Queue marked as unread`);
      }
      return next;
    });
  };

  const markAllQueuesRead = () => {
    const allRead: QueueReadState = {
      new: true,
      cancelled: true,
      delivered: true,
      refund: true,
    };
    setReadQueues(allRead);
    try {
      localStorage.setItem("qp_orders_read_queues", JSON.stringify(allRead));
    } catch {}
    toast.success("All priority queues marked as read & acknowledged");
  };

  const resetAllQueuesRead = () => {
    setReadQueues({});
    try {
      localStorage.removeItem("qp_orders_read_queues");
    } catch {}
    toast.info("Queues reset to unread status");
  };

  const unreadQueuesCount = useMemo(() => {
    let cnt = 0;
    if (!readQueues.new && actionCounts.newReq > 0) cnt++;
    if (!readQueues.cancelled && actionCounts.cancelled > 0) cnt++;
    if (!readQueues.delivered && actionCounts.delivered > 0) cnt++;
    if (!readQueues.refund && actionCounts.refund > 0) cnt++;
    return cnt;
  }, [readQueues, actionCounts]);

  // Filtered orders strictly by City & Area for Telemetry Engine
  const cityAreaOrders = useMemo(() => {
    return allOrders.filter((o) => {
      if (city !== "all" && o.city.toLowerCase() !== city.toLowerCase()) return false;
      return true;
    });
  }, [allOrders, city]);

  // Performance, pricing and distance metrics for selected City & Area (100% Real Order Financials)
  const cityAreaMetrics = useMemo(() => {
    const totalOrders = cityAreaOrders.length;
    const activeOrders = cityAreaOrders.filter((o) => {
      const stId = getOrderStageId(o);
      return stId >= 1 && stId <= 8;
    }).length;
    const deliveredCount = cityAreaOrders.filter((o) => getOrderStageId(o) === 9).length;
    const cancelledCount = cityAreaOrders.filter((o) => getOrderStageId(o) === 10).length;
    const refundCount = cityAreaOrders.filter((o) => getOrderStageId(o) === 11).length;

    const realized = cityAreaOrders.filter((o) => {
      const stId = getOrderStageId(o);
      if (stId === 10 || stId === 11) return false;
      return o.financials ? Boolean(o.financials.isRealizedRevenue) : Boolean(o.paymentReceived);
    });

    const totalGMV = Math.round(realized.reduce((acc, o) => acc + parseOrderAmount(o.total), 0));
    const avgOrderValue = realized.length > 0 ? Math.round(totalGMV / realized.length) : 0;
    const partnerEarnings = Math.round(realized.reduce((acc, o) => acc + Number(o.financials?.partnerPayout ?? 0), 0));
    const platformCommission = Math.round(realized.reduce((acc, o) => acc + Number(o.financials?.platformCommission ?? 0), 0));
    const deliveryFeesCollected = Math.round(realized.reduce((acc, o) => acc + Number(o.financials?.deliveryFee ?? 0), 0));
    const withDist = cityAreaOrders.filter((o) => Number(o.distanceKm ?? 0) > 0);
    const totalDistSum = withDist.reduce((acc, o) => acc + Number(o.distanceKm ?? 0), 0);
    const avgDistanceKm = withDist.length > 0 ? Number((totalDistSum / withDist.length).toFixed(1)) : 0;
    const totalDistanceLogisticsKm = Number(totalDistSum.toFixed(1));

    return {
      totalOrders,
      activeOrders,
      deliveredCount,
      cancelledCount,
      refundCount,
      totalGMV,
      avgOrderValue,
      partnerEarnings,
      platformCommission,
      deliveryFeesCollected,
      avgDistanceKm,
      totalDistanceLogisticsKm,
    };
  }, [cityAreaOrders]);

  // Day-wise report breakdown generation strictly from real order records grouped by date
  const dayWiseReportData = useMemo(() => {
    const byDate = new Map<string, AdminOrder[]>();
    cityAreaOrders.forEach((o) => {
      const d = parseOrderDate(o.placedAt);
      const ymd = d
        ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
        : String(o.placedAt || "Unknown").slice(0, 10);
      const list = byDate.get(ymd) || [];
      list.push(o);
      byDate.set(ymd, list);
    });

    const today = new Date();
    const todayYmd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    const yest = new Date(today.getTime() - 86400000);
    const yestYmd = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, "0")}-${String(yest.getDate()).padStart(2, "0")}`;

    const dates = Array.from(byDate.keys()).sort((a, b) => b.localeCompare(a)).slice(0, 14);
    return dates.map((ymd) => {
      const list = byDate.get(ymd) || [];
      const realizedList = list.filter((o) => {
        const stId = getOrderStageId(o);
        if (stId === 10 || stId === 11) return false;
        return o.financials ? Boolean(o.financials.isRealizedRevenue) : Boolean(o.paymentReceived);
      });
      const dayOrd = list.length;
      const dayGMV = Math.round(realizedList.reduce((acc, o) => acc + parseOrderAmount(o.total), 0));
      const aov = realizedList.length > 0 ? Math.round(dayGMV / realizedList.length) : 0;
      const dayDelFee = Math.round(realizedList.reduce((acc, o) => acc + Number(o.financials?.deliveryFee ?? 0), 0));
      const distItems = list.filter((o) => Number(o.distanceKm ?? 0) > 0);
      const avgDistVal =
        distItems.length > 0
          ? `${(distItems.reduce((acc, o) => acc + Number(o.distanceKm ?? 0), 0) / distItems.length).toFixed(1)} km`
          : "—";
      const dayDelivered = list.filter((o) => getOrderStageId(o) === 9).length;
      const dayCancelled = list.filter((o) => getOrderStageId(o) === 10).length;
      const dayRefunds = list.filter((o) => getOrderStageId(o) === 11).length;
      const dateLabel = ymd === todayYmd ? `Today (${ymd})` : ymd === yestYmd ? `Yesterday (${ymd})` : ymd;

      return {
        date: dateLabel,
        territory: `${city === "all" ? "All Network" : city}${area !== "all" ? ` • ${area}` : ""}`,
        dayOrd,
        dayGMV,
        aov,
        avgDist: avgDistVal,
        dayDelFee,
        dayDelivered,
        dayCancelled,
        dayRefunds,
      };
    });
  }, [city, area, cityAreaOrders]);

  // Filtered rows for Directory Table (Debounced search keystroke - Item 49)
  const rows = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    return scopedOrders.filter((order) => {
      // 1. Full-Text Search Query
      if (q) {
        const haystack = [
          order.id,
          order.code,
          order.customer,
          (order as any).customerName,
          order.phone,
          (order as any).customerPhone,
          order.partner,
          order.rider,
          order.service,
          order.city,
          (order as any).pincode,
          (order as any).address,
          order.status,
          order.payment,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      // 2. Priority Action Queue Filter
      if (actionQueue === "new") {
        const stId = getOrderStageId(order);
        const rawSt = String(order.rawStatus || "").toLowerCase();
        const needsAction =
          stId === 1 ||
          stId === 2 ||
          rawSt === "delivery_rider_reassigning" ||
          rawSt === "delivery_reassignment_required" ||
          ((stId === 3 || stId === 7) && (!order.rider || order.rider === "Unassigned"));
        if (!needsAction) return false;
      } else if (actionQueue === "in_wash") {
        const stId = getOrderStageId(order);
        if (stId !== 5 && stId !== 6) return false;
      } else if (actionQueue === "in_transit") {
        const stId = getOrderStageId(order);
        if (stId !== 3 && stId !== 7 && stId !== 8) return false;
      } else if (actionQueue === "cancelled") {
        const stId = getOrderStageId(order);
        if (stId !== 10 && stId !== 11) return false;
      } else if (actionQueue === "delivered") {
        if (getOrderStageId(order) !== 9) return false;
      } else if (actionQueue === "refund") {
        if (!isOrderRefunded(order)) return false;
      }

      // 3. Status Tab Filter
      if (!matchesStatusTab(order, activeTab)) {
        return false;
      }

      // 4. Pipeline Stage Filter (Interactive 11 stages)
      if (selectedPipelineStage !== null && getOrderStageId(order) !== selectedPipelineStage) {
        return false;
      }

      // 5. Service Type Filter
      if (!matchesServiceType(order.service, serviceFilter)) {
        return false;
      }

      // 6. Custom Date Range Pickers (From / To)
      const orderDate = parseOrderDate(order.placedAt);
      const orderYmd = orderDate
        ? `${orderDate.getFullYear()}-${String(orderDate.getMonth() + 1).padStart(2, "0")}-${String(orderDate.getDate()).padStart(2, "0")}`
        : (order.placedAt || "").slice(0, 10);

      if (from && orderYmd < from) return false;
      if (to && orderYmd > to) return false;

      return true;
    });
  }, [scopedOrders, debouncedQuery, activeTab, serviceFilter, selectedPipelineStage, actionQueue, from, to]);

  const handleExportCSV = () => {
    if (rows.length === 0) {
      toast.error("No orders to export.");
      return;
    }
    const headers = [
      "Order ID",
      "Customer",
      "Partner",
      "Rider",
      "Service",
      "City",
      "Status",
      "Payment",
      "Placed At",
      "Total",
    ];
    const csvRows = [headers.join(",")];
    for (const r of rows) {
      csvRows.push(
        [
          `"${r.id}"`,
          `"${r.customer}"`,
          `"${r.partner}"`,
          `"${r.rider}"`,
          `"${r.service}"`,
          `"${r.city}"`,
          `"${r.status}"`,
          `"${r.payment}"`,
          `"${r.placedAt}"`,
          `"${r.total}"`,
        ].join(",")
      );
    }
    const blob = new Blob([csvRows.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `QuickPress_Orders_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Orders CSV exported successfully!");
  };

  return (
    <AdminShell
      title={selected ? `Order #${selected.id} — Order 360° Profile` : "Orders Management"}
      subtitle={
        selected
          ? `Full lifecycle, real-time logistics, and dispatch governance for #${selected.id}`
          : "Central tracking, dispatch, pricing, and distance analytics across all network orders."
      }
      actions={
        selected ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setSelected(null)}
            className="flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white text-xs font-bold text-zinc-800 hover:bg-zinc-50 shadow-xs"
          >
            <ArrowLeft className="size-3.5" />
            <span>Back to Orders Directory</span>
          </Button>
        ) : (
          <button
            type="button"
            onClick={handleExportCSV}
            className="flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-1.5 text-xs font-bold text-zinc-700 transition-colors hover:bg-zinc-50 active:scale-95 shadow-xs"
          >
            <Download className="size-3.5" />
            <span>Export CSV</span>
          </button>
        )
      }
    >
      {selected ? (
        /* =========================================================================
            VIEW A: FULL-PAGE ORDER 360 PROFILE (POPUP REMOVED!)
        ========================================================================= */
        <Order360FullPage
          order={selected}
          onBack={() => setSelected(null)}
          availablePartners={allPartners}
          availableRiders={allRiders}
        />
      ) : (
        /* =========================================================================
            VIEW B: ORDERS DIRECTORY & NETWORK OVERVIEW
        ========================================================================= */
        <div className="space-y-6">
          {/* =========================================================================
              SECTION 1: TIMEFRAME PILLS, SCOPE CONTROLS & DUAL VIEW SWITCHER
          ========================================================================= */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-zinc-200/90 shadow-xs">
            {/* Timeframe selector pills (CRM Standard) */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-black uppercase tracking-wider text-zinc-500 mr-1.5">TIMEFRAME:</span>
              {[
                { id: "today", label: "Today" },
                { id: "yesterday", label: "Yesterday" },
                { id: "7d", label: "Last 7 Days" },
                { id: "30d", label: "Last 30 Days" },
                { id: "this_month", label: "This Month" },
                { id: "all", label: "All Time" },
              ].map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setDateRange(pill.id as any)}
                  className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                    dateRange === pill.id
                      ? "bg-primary text-primary-foreground font-black shadow-2xs"
                      : "bg-card text-foreground border border-border hover:bg-accent hover:text-accent-foreground font-bold"
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            {/* City, Service & Dual View Switcher */}
            <div className="flex items-center gap-2">
              <select
                value={city}
                onChange={(e) => {
                  setCity(e.target.value);
                  setArea("all");
                }}
                className="h-9 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-bold text-zinc-900 focus:border-zinc-950 focus:outline-none"
              >
                <option value="all">All Cities ({allOrders.length})</option>
                {cities.map((c) => (
                  <option key={c} value={c}>
                    {c} ({allOrders.filter((o) => o.city.toLowerCase() === c.toLowerCase()).length})
                  </option>
                ))}
              </select>

              <select
                value={serviceFilter}
                onChange={(e) => setServiceFilter(e.target.value)}
                className="h-9 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-bold text-zinc-900 focus:border-zinc-950 focus:outline-none"
              >
                <option value="all">All Services</option>
                <option value="wash">Wash &amp; Iron</option>
                <option value="dry">Dry Cleaning</option>
                <option value="iron">Steam Press</option>
                <option value="shoe">Shoe Care</option>
              </select>

              {/* Dual View Mode Switcher */}
              <div className="flex items-center border border-zinc-200 rounded-xl p-0.5 bg-zinc-50 ml-1">
                <button
                  type="button"
                  onClick={() => setViewMode("table")}
                  title="High-Density Table View"
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                    viewMode === "table"
                      ? "bg-white shadow-xs text-zinc-950 font-black border border-zinc-200"
                      : "text-zinc-500 hover:text-zinc-950"
                  }`}
                >
                  <Table className="size-3.5" />
                  <span className="hidden sm:inline">Table</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("cards")}
                  title="Modern Grid Cards View"
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                    viewMode === "cards"
                      ? "bg-white shadow-xs text-zinc-950 font-black border border-zinc-200"
                      : "text-zinc-500 hover:text-zinc-950"
                  }`}
                >
                  <LayoutGrid className="size-3.5" />
                  <span className="hidden sm:inline">Cards</span>
                </button>
              </div>
            </div>
          </div>

          {/* =========================================================================
              SECTION 2: 6-TILE EXECUTIVE ORDERS TELEMETRY STRIP (CRM HIGH CONTRAST)
          ========================================================================= */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {/* 1. TOTAL ORDERS */}
            <div className="bg-white border border-zinc-200/90 rounded-2xl p-4 shadow-xs">
              <div className="flex items-center justify-between text-zinc-500">
                <span className="text-[11px] font-black uppercase tracking-wider text-zinc-500">Total Orders</span>
                <ShoppingBag className="size-4 text-zinc-400" />
              </div>
              <div className="text-2xl sm:text-3xl font-black text-zinc-950 mt-1 tabular-nums">
                {orderHealth.total.toLocaleString("en-IN")}
              </div>
              <p className="text-[11px] font-bold text-zinc-500 mt-0.5 truncate">
                {scopedOrders.length} orders in scope
              </p>
            </div>

            {/* 2. RECONCILED GMV */}
            <div className="bg-white border border-zinc-200/90 rounded-2xl p-4 shadow-xs">
              <div className="flex items-center justify-between text-zinc-500">
                <span className="text-[11px] font-black uppercase tracking-wider text-zinc-500">Gross Sales GMV</span>
                <IndianRupee className="size-4 text-zinc-400" />
              </div>
              <div className="text-2xl sm:text-3xl font-black text-zinc-950 mt-1 tabular-nums">
                ₹{orderHealth.gmv.toLocaleString("en-IN")}
              </div>
              <p className="text-[11px] font-bold text-zinc-500 mt-0.5 truncate">
                {orderHealth.realizedCount} paid · AOV ₹{orderHealth.aov} / basket
              </p>
            </div>

            {/* 3. DELIVERED FULFILLMENT */}
            <div className="bg-white border border-zinc-200/90 rounded-2xl p-4 shadow-xs">
              <div className="flex items-center justify-between text-zinc-500">
                <span className="text-[11px] font-black uppercase tracking-wider text-zinc-500">Delivered Volume</span>
                <PackageCheck className="size-4 text-zinc-400" />
              </div>
              <div className="text-2xl sm:text-3xl font-black text-zinc-950 mt-1 tabular-nums">
                {orderHealth.delivered.toLocaleString("en-IN")}
              </div>
              <p className="text-[11px] font-bold text-emerald-700 mt-0.5 truncate">
                {orderHealth.fulfillmentPct}% Fulfillment Rate
              </p>
            </div>

            {/* 4. ACTIVE IN-TRANSIT & IN-WASH */}
            <div className="bg-white border border-zinc-200/90 rounded-2xl p-4 shadow-xs">
              <div className="flex items-center justify-between text-zinc-500">
                <span className="text-[11px] font-black uppercase tracking-wider text-zinc-500">In-Flight Pipeline</span>
                <Truck className="size-4 text-zinc-400" />
              </div>
              <div className="text-2xl sm:text-3xl font-black text-zinc-950 mt-1 tabular-nums">
                {orderHealth.active.toLocaleString("en-IN")}
              </div>
              <p className="text-[11px] font-bold text-blue-700 mt-0.5 truncate">
                In pickup, wash &amp; dispatch
              </p>
            </div>

            {/* 5. CANCELLED RATIO */}
            <div className="bg-white border border-zinc-200/90 rounded-2xl p-4 shadow-xs">
              <div className="flex items-center justify-between text-zinc-500">
                <span className="text-[11px] font-black uppercase tracking-wider text-zinc-500">Cancelled Orders</span>
                <XCircle className="size-4 text-zinc-400" />
              </div>
              <div className="text-2xl sm:text-3xl font-black text-zinc-950 mt-1 tabular-nums">
                {actionCounts.cancelled}
              </div>
              <p className="text-[11px] font-bold text-rose-700 mt-0.5 truncate">
                Cancel Ratio: {orderHealth.total > 0 ? ((actionCounts.cancelled / orderHealth.total) * 100).toFixed(1) : "0.0"}%
              </p>
            </div>

            {/* 6. REFUND RATIO */}
            <div className="bg-white border border-zinc-200/90 rounded-2xl p-4 shadow-xs">
              <div className="flex items-center justify-between text-zinc-500">
                <span className="text-[11px] font-black uppercase tracking-wider text-zinc-500">Refund Cases</span>
                <RotateCcw className="size-4 text-zinc-400" />
              </div>
              <div className="text-2xl sm:text-3xl font-black text-zinc-950 mt-1 tabular-nums">
                {actionCounts.refund}
              </div>
              <p className="text-[11px] font-bold text-purple-700 mt-0.5 truncate">
                Refund Ratio: {orderHealth.total > 0 ? ((actionCounts.refund / orderHealth.total) * 100).toFixed(1) : "0.0"}% · ₹{orderHealth.refunds.toLocaleString("en-IN")}
              </p>
            </div>
          </div>

          {/* =========================================================================
              SECTION 3: 11-STAGE ORDER LIFECYCLE PIPELINE (INTERACTIVE FILTERING)
          ========================================================================= */}
          <SectionCard
            title="Order Lifecycle Pipeline"
            description="Real-time multi-stage operational telemetry across pickup, cleaning, delivery, and terminal states (Click any stage to filter table)"
            actions={
              selectedPipelineStage !== null ? (
                <button
                  type="button"
                  onClick={() => setSelectedPipelineStage(null)}
                  className="text-xs font-bold text-emerald-700 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <span>Reset Filter ({PIPELINE_STAGES.find((s) => s.id === selectedPipelineStage)?.label})</span>
                  <XCircle className="size-3.5" />
                </button>
              ) : undefined
            }
          >
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-11">
              {PIPELINE_STAGES.map((stage) => {
                const countVal = pipelineCounts[stage.id] || 0;
                const hasItems = countVal > 0;
                const isSelected = selectedPipelineStage === stage.id;
                const isCancelled = stage.id === 10;
                const isRefunded = stage.id === 11;
                const isDelivered = stage.id === 9;
                const isDeliveryLeg = stage.id === 7 || stage.id === 8;
                const isHubLeg = stage.id >= 4 && stage.id <= 6;

                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() =>
                      setSelectedPipelineStage((prev) => (prev === stage.id ? null : stage.id))
                    }
                    className={`group relative flex flex-col items-center justify-between rounded-xl border p-2.5 text-center transition-all duration-200 cursor-pointer active:scale-95 ${
                      isSelected
                        ? isCancelled
                          ? "border-rose-600 bg-rose-50 ring-2 ring-rose-600/30 shadow-sm"
                          : isRefunded
                          ? "border-amber-600 bg-amber-50 ring-2 ring-amber-600/30 shadow-sm"
                          : "border-emerald-600 bg-emerald-50 ring-2 ring-emerald-600/30 shadow-sm"
                        : hasItems
                        ? isCancelled
                          ? "bg-linear-to-b from-rose-50/70 to-white border-rose-300 hover:border-rose-500 hover:shadow-xs"
                          : isRefunded
                          ? "bg-linear-to-b from-amber-50/70 to-white border-amber-300 hover:border-amber-500 hover:shadow-xs"
                          : isDelivered
                          ? "bg-linear-to-b from-emerald-50/70 to-white border-emerald-300 hover:border-emerald-500 hover:shadow-xs"
                          : isDeliveryLeg
                          ? "bg-linear-to-b from-blue-50/70 to-white border-blue-300 hover:border-blue-500 hover:shadow-xs"
                          : isHubLeg
                          ? "bg-linear-to-b from-purple-50/70 to-white border-purple-300 hover:border-purple-500 hover:shadow-xs"
                          : "bg-linear-to-b from-sky-50/70 to-white border-sky-300 hover:border-sky-500 hover:shadow-xs"
                        : "bg-zinc-50/60 border-zinc-200/80 hover:bg-white hover:border-zinc-300"
                    }`}
                  >
                    <div className="flex items-center justify-between w-full mb-1">
                      <span className="text-[9px] font-black text-zinc-400 font-mono">
                        {isCancelled ? "#10" : isRefunded ? "#11" : `#${stage.id}`}
                      </span>
                      {hasItems && (
                        <span
                          className={`size-1.5 rounded-full ${
                            isCancelled ? "bg-rose-500" : isRefunded ? "bg-amber-500" : "bg-emerald-500"
                          }`}
                        />
                      )}
                    </div>

                    <span
                      className={`text-lg font-black transition-transform group-hover:scale-110 ${
                        isSelected
                          ? isCancelled
                            ? "text-rose-800"
                            : isRefunded
                            ? "text-amber-800"
                            : "text-emerald-800"
                          : hasItems
                          ? isCancelled
                            ? "text-rose-700"
                            : isRefunded
                            ? "text-amber-700"
                            : isDelivered
                            ? "text-emerald-700"
                            : isDeliveryLeg
                            ? "text-blue-700"
                            : isHubLeg
                            ? "text-purple-700"
                            : "text-sky-700"
                          : "text-zinc-600"
                      }`}
                    >
                      {countVal}
                    </span>

                    <span className="mt-1 text-[10px] font-bold text-zinc-700 leading-tight line-clamp-2">
                      {stage.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </SectionCard>

          {/* =========================================================================
              SECTION 4: FAST OPERATIONAL TRIAGE QUEUES
          ========================================================================= */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-zinc-200/90 shadow-2xs">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setActionQueue("all");
                  setSelectedPipelineStage(null);
                  setActiveTab("all");
                }}
                className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                  actionQueue === "all" && selectedPipelineStage === null && activeTab === "all"
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : "bg-card border border-border text-foreground hover:bg-accent"
                }`}
              >
                <span>All Orders</span>
                <span className="rounded-full bg-white/20 px-1.5 py-0.2 text-[10px] font-black">
                  {allOrders.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActionQueue("new");
                  setSelectedPipelineStage(null);
                }}
                className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                  actionQueue === "new"
                    ? "bg-rose-600 text-white shadow-xs"
                    : "bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100"
                }`}
              >
                <span>Needs Rider</span>
                <span className="rounded-full bg-rose-200/60 px-1.5 py-0.2 text-[10px] font-black">
                  {actionCounts.newReq}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActionQueue("in_wash");
                  setSelectedPipelineStage(null);
                }}
                className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                  actionQueue === "in_wash"
                    ? "bg-purple-600 text-white shadow-xs"
                    : "bg-purple-50 text-purple-700 border border-purple-200 hover:bg-purple-100"
                }`}
              >
                <span>In Wash &amp; Hub</span>
                <span className="rounded-full bg-purple-200/60 px-1.5 py-0.2 text-[10px] font-black">
                  {(pipelineCounts[5] ?? 0) + (pipelineCounts[6] ?? 0)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActionQueue("in_transit");
                  setSelectedPipelineStage(null);
                }}
                className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                  actionQueue === "in_transit"
                    ? "bg-sky-600 text-white shadow-xs"
                    : "bg-sky-50 text-sky-700 border border-sky-200 hover:bg-sky-100"
                }`}
              >
                <span>In Transit</span>
                <span className="rounded-full bg-sky-200/60 px-1.5 py-0.2 text-[10px] font-black">
                  {(pipelineCounts[3] ?? 0) + (pipelineCounts[7] ?? 0) + (pipelineCounts[8] ?? 0)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActionQueue("cancelled");
                  setSelectedPipelineStage(null);
                }}
                className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                  actionQueue === "cancelled"
                    ? "bg-amber-600 text-white shadow-xs"
                    : "bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100"
                }`}
              >
                <span>Issues / Cancelled</span>
                <span className="rounded-full bg-amber-200/60 px-1.5 py-0.2 text-[10px] font-black">
                  {actionCounts.cancelled + actionCounts.refund}
                </span>
              </button>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowTerritoryAudit((prev) => !prev)}
              className={`h-8 rounded-xl border text-xs font-bold shadow-2xs gap-1.5 transition-all ${
                showTerritoryAudit
                  ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                  : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
              }`}
            >
              <MapPin className="size-3 text-emerald-600" />
              <span>{showTerritoryAudit ? "Hide Territory Audit ▲" : "Territory & Pricing Audit ▼"}</span>
            </Button>
          </div>

          {/* =========================================================================
              CITY & AREA WISE PERFORMANCE & DAY-WISE REPORT ENGINE (PRICING & DISTANCE)
          ========================================================================= */}
          {showTerritoryAudit && (
            <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 shadow-xs space-y-4">
            {/* Selector Bar */}
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 border-b border-zinc-100 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="size-8 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 shadow-xs">
                  <MapPin className="size-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-zinc-900 flex items-center gap-2">
                    Territory Operations &amp; Day-Wise Pricing &amp; Distance Engine
                    <span className="text-[10px] font-semibold tracking-wide uppercase px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                      City &amp; Area Engine
                    </span>
                  </h3>
                  <p className="text-xs text-zinc-500">
                    Day-by-day revenue, distance logistics, delivery fees, and order fulfillment in chosen zones
                  </p>
                </div>
              </div>

              {/* Controls */}
              <div className="flex flex-wrap items-center gap-2.5">
                {/* City Selector */}
                <div className="w-36">
                  <Select
                    value={city}
                    onValueChange={(val) => {
                      setCity(val);
                      setArea("all");
                    }}
                  >
                    <SelectTrigger className="h-9 text-xs bg-zinc-50 border-zinc-200 font-medium">
                      <SelectValue placeholder="Select City" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Cities ({allOrders.length})</SelectItem>
                      {cities.map((c) => (
                        <SelectItem key={c} value={c}>
                          {c} ({allOrders.filter((o) => o.city.toLowerCase() === c.toLowerCase()).length})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Area Selector */}
                <div className="w-40">
                  <Select value={area} onValueChange={(val) => setArea(val)}>
                    <SelectTrigger className="h-9 text-xs bg-zinc-50 border-zinc-200 font-medium">
                      <SelectValue placeholder="All Areas / Zones" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Areas ({availableAreas.length})</SelectItem>
                      {availableAreas.map((a) => (
                        <SelectItem key={a} value={a}>
                          {a}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Period Filter */}
                <div className="w-36">
                  <Select value={dateRange} onValueChange={(val) => setDateRange(val as any)}>
                    <SelectTrigger className="h-9 text-xs bg-zinc-50 border-zinc-200 font-medium">
                      <SelectValue placeholder="Timeframe" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="today">Today (Live)</SelectItem>
                      <SelectItem value="yesterday">Yesterday</SelectItem>
                      <SelectItem value="7days">Last 7 Days</SelectItem>
                      <SelectItem value="month">This Month</SelectItem>
                      <SelectItem value="all">All Time</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Toggle Day-Wise Breakdown Table */}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowDayWiseReport(!showDayWiseReport)}
                  className={`h-9 text-xs font-semibold gap-1.5 transition-all ${
                    showDayWiseReport
                      ? "bg-primary text-primary-foreground border-primary hover:bg-primary/90"
                      : "border-border text-foreground hover:bg-accent"
                  }`}
                >
                  <Calendar className="size-3.5" />
                  {showDayWiseReport ? "Hide Day Breakdown ▲" : "View Day-Wise Report ▼"}
                </Button>
              </div>
            </div>

            {/* Live Metrics Strip for selected Territory */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {/* GMV & Pricing */}
              <div className="bg-white border border-zinc-200/80 hover:border-emerald-400 transition-colors rounded-xl p-3.5 shadow-2xs">
                <div className="flex items-center justify-between text-zinc-500 mb-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">Territory GMV</span>
                  <DollarSign className="size-3.5 text-emerald-600" />
                </div>
                <div className="text-xl font-black text-zinc-900">
                  ₹{cityAreaMetrics.totalGMV.toLocaleString("en-IN")}
                </div>
                <div className="text-[11px] text-emerald-700 font-medium mt-1 flex items-center justify-between">
                  <span>AOV: ₹{cityAreaMetrics.avgOrderValue}</span>
                  <span className="text-zinc-500">Comm: ₹{cityAreaMetrics.platformCommission.toLocaleString("en-IN")}</span>
                </div>
              </div>

              {/* Distance Logistics */}
              <div className="bg-white border border-zinc-200/80 hover:border-emerald-400 transition-colors rounded-xl p-3.5 shadow-2xs">
                <div className="flex items-center justify-between text-zinc-500 mb-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">Distance Logistics</span>
                  <Navigation className="size-3.5 text-emerald-600" />
                </div>
                <div className="text-xl font-black text-zinc-900">
                  {cityAreaMetrics.avgDistanceKm > 0 ? `${cityAreaMetrics.avgDistanceKm} km` : "—"}{" "}
                  <span className="text-xs font-normal text-zinc-500">avg route</span>
                </div>
                <div className="text-[11px] text-zinc-600 font-medium mt-1">
                  {cityAreaMetrics.totalDistanceLogisticsKm} km total logistics transit
                </div>
              </div>

                {/* Active In-Flight */}
              <div className="bg-white border border-zinc-200/80 hover:border-emerald-400 transition-colors rounded-xl p-3.5 shadow-2xs">
                <div className="flex items-center justify-between text-zinc-500 mb-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">Active In-Flight</span>
                  <span className="inline-flex rounded-full size-2 bg-emerald-500"></span>
                </div>
                <div className="text-xl font-black text-zinc-900">
                  {cityAreaMetrics.activeOrders}{" "}
                  <span className="text-xs font-normal text-zinc-500">/ {cityAreaMetrics.totalOrders} orders</span>
                </div>
                <div className="text-[11px] text-zinc-600 font-medium mt-1">
                  In pickup, wash &amp; doorstep delivery
                </div>
              </div>

              {/* Completed Deliveries */}
              <div className="bg-white border border-zinc-200/80 hover:border-emerald-400 transition-colors rounded-xl p-3.5 shadow-2xs">
                <div className="flex items-center justify-between text-zinc-500 mb-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">Delivered Volume</span>
                  <PackageCheck className="size-3.5 text-emerald-600" />
                </div>
                <div className="text-xl font-black text-zinc-900">
                  {cityAreaMetrics.deliveredCount}
                </div>
                <div className="text-[11px] text-emerald-700 font-medium mt-1">
                  {cityAreaMetrics.totalOrders > 0
                    ? Math.round((cityAreaMetrics.deliveredCount / cityAreaMetrics.totalOrders) * 100)
                    : 0}
                  % fulfillment completion
                </div>
              </div>

              {/* Cancellations & Refunds */}
              <div className="bg-white border border-zinc-200/80 hover:border-emerald-400 transition-colors rounded-xl p-3.5 shadow-2xs">
                <div className="flex items-center justify-between text-zinc-500 mb-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">Exceptions / Cancelled</span>
                  <AlertTriangle className="size-3.5 text-zinc-500" />
                </div>
                <div className="text-xl font-black text-zinc-900">
                  {cityAreaMetrics.cancelledCount}
                </div>
                <div className="text-[11px] text-zinc-500 font-medium mt-1">
                  {cityAreaMetrics.refundCount} refund cases processed
                </div>
              </div>
            </div>

            {/* Expandable Day-Wise Report Breakdown Table */}
            {showDayWiseReport && (
              <div className="mt-4 border border-zinc-200 rounded-xl overflow-hidden bg-white shadow-xs">
                <div className="bg-zinc-50/80 px-4 py-3 border-b border-zinc-200 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Calendar className="size-4 text-zinc-600" />
                    <span className="text-xs font-bold text-zinc-900">
                      Day-Wise Order Volumes, Pricing &amp; Distance Audit — {city === "all" ? "All Territories" : city}{" "}
                      {area !== "all" ? `(${area})` : ""}
                    </span>
                  </div>
                  <span className="text-[11px] text-zinc-500 font-mono">
                    Last 7 Days Operating Log
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-zinc-100/75 text-zinc-600 font-semibold border-b border-zinc-200">
                      <tr>
                        <th className="py-2.5 px-4">Date</th>
                        <th className="py-2.5 px-3">Territory</th>
                        <th className="py-2.5 px-3">Orders</th>
                        <th className="py-2.5 px-3">Gross GMV</th>
                        <th className="py-2.5 px-3">Avg Order Value (AOV)</th>
                        <th className="py-2.5 px-3">Avg Distance</th>
                        <th className="py-2.5 px-3">Delivery Fees</th>
                        <th className="py-2.5 px-3">Delivered</th>
                        <th className="py-2.5 px-4">Cancelled / Refunds</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {dayWiseReportData.map((row, idx) => (
                        <tr
                          key={idx}
                          className={idx === 0 ? "bg-emerald-50/30 font-medium" : "hover:bg-zinc-50/60"}
                        >
                          <td className="py-2.5 px-4 font-semibold text-zinc-900 flex items-center gap-1.5">
                            {idx === 0 && (
                              <span className="size-2 rounded-full bg-emerald-500" />
                            )}
                            {row.date}
                          </td>
                          <td className="py-2.5 px-3 text-zinc-600">{row.territory}</td>
                          <td className="py-2.5 px-3 text-zinc-900 font-semibold">
                            {row.dayOrd} orders
                          </td>
                          <td className="py-2.5 px-3 font-bold text-zinc-900">
                            ₹{row.dayGMV.toLocaleString("en-IN")}
                          </td>
                          <td className="py-2.5 px-3 text-emerald-700 font-semibold">
                            ₹{row.aov}
                          </td>
                          <td className="py-2.5 px-3 text-blue-700 font-semibold font-mono">
                            {row.avgDist}
                          </td>
                          <td className="py-2.5 px-3 text-zinc-700 font-medium">
                            ₹{row.dayDelFee}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold text-[11px] border border-emerald-200">
                              {row.dayDelivered} delivered
                            </span>
                          </td>
                          <td className="py-2.5 px-4">
                            {row.dayCancelled > 0 ? (
                              <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 font-bold text-[11px] border border-rose-200">
                                {row.dayCancelled} cancelled
                              </span>
                            ) : (
                              <span className="text-zinc-400 text-[11px]">0 cancelled</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

          {/* 2. Status Tabs & Directory Filters Bar */}
          <SectionCard>
            <Tabs value={activeTab} onValueChange={setActiveTab}>
              <TabsList className="flex flex-wrap h-auto p-1 bg-zinc-100/80 rounded-xl gap-1">
                {STATUS_TABS.map((tab) => {
                  const countNum = scopedOrders.filter((o) => matchesStatusTab(o, tab.id)).length;

                  return (
                    <TabsTrigger
                      key={tab.id}
                      value={tab.id}
                      className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-zinc-900 data-[state=active]:shadow-xs"
                    >
                      <span>{tab.label}</span>
                      <span className="rounded-full bg-zinc-200 px-1.5 py-0.2 text-[10px] font-black text-zinc-700">
                        {countNum}
                      </span>
                    </TabsTrigger>
                  );
                })}
              </TabsList>
            </Tabs>

            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="relative lg:col-span-2">
                <Search className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search by order ID, customer name, phone, partner..."
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 pl-9 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-600"
                />
              </div>

              <Select value={city} onValueChange={setCity}>
                <SelectTrigger className="h-10 rounded-xl bg-zinc-50 border-zinc-200 text-xs font-medium">
                  <SelectValue placeholder="City" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Cities</SelectItem>
                  {cities.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={serviceFilter} onValueChange={setServiceFilter}>
                <SelectTrigger className="h-10 rounded-xl bg-zinc-50 border-zinc-200 text-xs font-medium">
                  <SelectValue placeholder="Service" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Services</SelectItem>
                  <SelectItem value="wash">Wash &amp; Iron</SelectItem>
                  <SelectItem value="dry">Dry Cleaning</SelectItem>
                  <SelectItem value="iron">Steam Press</SelectItem>
                  <SelectItem value="shoe">Shoe Care</SelectItem>
                </SelectContent>
              </Select>

              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-1 justify-between px-0.5">
                  <span className="text-[10px] font-bold text-zinc-400 uppercase">Dates:</span>
                  <div className="flex items-center gap-1">
                    {[
                      { label: "Today", days: 0 },
                      { label: "7D", days: 7 },
                      { label: "30D", days: 30 },
                      { label: "Clear", clear: true },
                    ].map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => {
                          const now = new Date();
                          const pad = (n: number) => String(n).padStart(2, "0");
                          const toStr = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
                          if (p.clear) {
                            setFrom("");
                            setTo("");
                          } else if (p.days === 0) {
                            setFrom(toStr(now));
                            setTo(toStr(now));
                          } else if (typeof p.days === "number") {
                            const past = new Date(now);
                            past.setDate(past.getDate() - p.days);
                            setFrom(toStr(past));
                            setTo(toStr(now));
                          }
                        }}
                        className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-zinc-200/70 hover:bg-zinc-300 text-zinc-700 transition-colors"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                    aria-label="From date"
                    className="h-8 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2 text-[10px] text-zinc-700 focus:bg-white focus:border-emerald-600 focus:outline-none"
                  />
                  <span className="text-zinc-400 text-xs font-medium">to</span>
                  <input
                    type="date"
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                    aria-label="To date"
                    className="h-8 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2 text-[10px] text-zinc-700 focus:bg-white focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </SectionCard>

          {/* 3. Orders Directory Table */}
          <SectionCard
            title="All Platform Orders"
            description={`Showing ${rows.length} of ${scopedOrders.length} records${allOrders.length !== scopedOrders.length ? ` (filtered from ${allOrders.length} total)` : ""}. Click any row to inspect in dedicated full-page 360 mode.`}
          >
            {orders.isError && (
              <div className="mb-4 flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
                <div className="flex items-center gap-2">
                  <AlertCircle className="size-4 shrink-0 text-rose-600" />
                  <span className="font-medium">
                    {(orders.error as any)?.userMessage ||
                      (orders.error as Error)?.message ||
                      "Failed to synchronize live orders from the server."}
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="border-rose-300 bg-white text-xs font-bold text-rose-700 hover:bg-rose-100"
                  onClick={() => orders.refetch()}
                >
                  Retry
                </Button>
              </div>
            )}
            {viewMode === "table" ? (
              <DataTable
              loading={orders.isLoading}
              rows={rows}
              onRowClick={setSelected}
              emptyMessage="No orders match the selected filters."
              columns={[
                {
                  key: "id",
                  label: "Order ID",
                  render: (r) => (
                    <div className="flex items-center gap-2">
                      <div className="flex size-7 items-center justify-center rounded-lg bg-zinc-100 font-mono text-[11px] font-black text-zinc-800 border border-zinc-200">
                        #
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <p className="font-mono font-black text-xs text-zinc-900">{r.id}</p>
                          {r.isReassigned && (
                            <span className="inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-black text-amber-800 border border-amber-300">
                              2-Way
                            </span>
                          )}
                          {r.hasDefectsReported && (
                            <span className="inline-flex items-center rounded bg-rose-50 px-1.5 py-0.5 text-[9px] font-black text-rose-700 border border-rose-300">
                              Defect
                            </span>
                          )}
                          {r.bagTag && (
                            <span
                              className="inline-flex items-center rounded bg-zinc-100 px-1.5 py-0.5 text-[9px] font-mono font-bold text-zinc-700 border border-zinc-200"
                              title={`Bag Seal Tag: ${r.bagTag}`}
                            >
                              {r.bagTag}
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-zinc-400 font-medium">{r.placedAt}</p>
                      </div>
                    </div>
                  ),
                },
                {
                  key: "customer",
                  label: "Customer",
                  render: (r) => (
                    <div>
                      <p className="font-bold text-zinc-900 text-xs">{r.customer}</p>
                      <p className="text-[10px] text-zinc-500 font-medium">{r.city}</p>
                    </div>
                  ),
                },
                {
                  key: "partner",
                  label: "Partner Store",
                  render: (r) => (
                    <div className="flex items-center gap-1.5">
                      <Building2 className="size-3.5 text-zinc-400" />
                      <span className="text-zinc-800 font-semibold text-xs">{r.partner}</span>
                    </div>
                  ),
                },
                {
                  key: "rider",
                  label: "Rider",
                  render: (r) => (
                    <div className="flex items-center gap-1.5">
                      <Truck className="size-3.5 text-zinc-400" />
                      <span
                        className={`text-xs ${
                          r.rider === "Unassigned" ? "text-amber-600 font-medium" : "text-zinc-800 font-semibold"
                        }`}
                      >
                        {r.rider}
                      </span>
                    </div>
                  ),
                },
                {
                  key: "service",
                  label: "Service",
                  render: (r) => <span className="text-zinc-700 text-xs font-medium">{r.service}</span>,
                },
                {
                  key: "status",
                  label: "Status",
                  render: (r) => (
                    <StatusPill
                      status={
                        r.status === "Delivered"
                          ? "COMPLETED"
                          : r.status === "Cancelled"
                          ? "FAILED"
                          : ["Picked up", "Processing", "Ready for delivery", "Out for delivery"].includes(r.status)
                          ? "ACTIVE"
                          : "PENDING"
                      }
                      value={r.status}
                    />
                  ),
                },
                {
                  key: "total",
                  label: "Amount",
                  render: (r) => <span className="font-black text-xs text-zinc-900">{r.total}</span>,
                },
                {
                  key: "payment",
                  label: "Payment",
                  render: (r) => {
                    const isCod = r.payment === "COD";
                    const isPaid = Boolean(r.paymentReceived || r.financials?.paymentReceived);
                    const badgeLabel =
                      r.payment === "Refunded"
                        ? "Refunded"
                        : isCod
                        ? isPaid
                          ? "COD · Paid"
                          : "COD · Unpaid"
                        : "Paid";
                    const badgeTone =
                      r.payment === "Refunded"
                        ? "bg-rose-50 text-rose-700 border border-rose-200"
                        : isPaid
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        : "bg-amber-50 text-amber-700 border border-amber-200";
                    return (
                      <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold ${badgeTone}`}>
                        {badgeLabel}
                      </span>
                    );
                  },
                },
                {
                  key: "invoice",
                  label: "Actions",
                  className: "text-right",
                  render: (r) => {
                    const canCollectCod =
                      !r.paymentReceived &&
                      !r.financials?.paymentReceived &&
                      r.status !== "Cancelled" &&
                      r.status !== "Refunded";
                    return (
                      <div
                        className="flex items-center justify-end gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {canCollectCod && (
                          <button
                            type="button"
                            title="Mark COD / Payment Paid"
                            onClick={() => setQuickPaymentModalOrder(r)}
                            className="p-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 hover:bg-amber-100 transition-all active:scale-95 shadow-2xs"
                          >
                            <IndianRupee className="size-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          title="Change / Recover Order Status"
                          onClick={() => openQuickStatusModal(r)}
                          className="p-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 transition-all active:scale-95 shadow-2xs"
                        >
                          <RefreshCw className="size-3.5" />
                        </button>
                      <button
                        type="button"
                        title="View Tax Invoice"
                        onClick={() => {
                          viewOrderInvoicePdf(r.id);
                          toast.success(`Opening Invoice for #${r.id}...`);
                        }}
                        className="p-1.5 rounded-lg border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 transition-all active:scale-95 shadow-2xs"
                      >
                        <Eye className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Download Invoice PDF"
                        onClick={async () => {
                          try {
                            await downloadOrderInvoicePdfBlob(r.id, `QuickPress_Invoice_${r.id}.pdf`);
                            toast.success(`Invoice PDF for #${r.id} downloaded!`);
                          } catch (err: any) {
                            toast.error(err.message || "Failed to download invoice");
                          }
                        }}
                        className="p-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 hover:bg-indigo-100 transition-all active:scale-95 shadow-2xs"
                      >
                        <Download className="size-3.5" />
                      </button>
                      </div>
                    );
                  },
                },
              ]}
            />
            ) : (
              <div className="p-4 sm:p-5">
                {orders.isLoading ? (
                  <div className="flex h-56 flex-col items-center justify-center gap-2 text-xs font-bold text-zinc-500">
                    <Loader2 className="size-6 animate-spin text-zinc-950" />
                    <span>Synchronizing live orders from database...</span>
                  </div>
                ) : rows.length === 0 ? (
                  <div className="flex h-56 flex-col items-center justify-center text-center">
                    <ShoppingBag className="size-10 text-zinc-300 mb-2" />
                    <p className="text-sm font-black text-zinc-900">No orders match the selected filters</p>
                    <p className="text-xs text-zinc-500 mt-1">Try resetting search filters, selecting "All" timeframes, or clearing search query.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {rows.map((r) => {
                      const fin = r.financials;
                      const amount = fin ? fin.grandTotal : parseOrderAmount(r.total);
                      const partnerPayout = fin ? Math.round(fin.partnerPayout) : 0;
                      const riderPayout = fin ? Math.round(fin.riderPayout) : 0;
                      const platformMargin = fin ? Math.round(fin.platformCommission + fin.platformFee) : 0;

                      return (
                        <div
                          key={r.id}
                          onClick={() => setSelected(r)}
                          className="bg-white border border-zinc-200/90 hover:border-zinc-400 rounded-2xl p-4 shadow-xs hover:shadow-md transition-all duration-150 cursor-pointer flex flex-col justify-between space-y-3 group"
                        >
                          {/* Card Header: Order Code & Statuses */}
                          <div className="flex items-start justify-between gap-2 border-b border-zinc-100 pb-2.5">
                            <div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono font-black text-sm text-zinc-950 group-hover:text-emerald-700 transition-colors">
                                  #{r.id}
                                </span>
                                {r.isReassigned && (
                                  <span className="inline-flex items-center rounded-md bg-amber-100 px-1.5 py-0.5 text-[9px] font-black text-amber-800 border border-amber-300">
                                    2-Way
                                  </span>
                                )}
                                {r.hasDefectsReported && (
                                  <span className="inline-flex items-center rounded-md bg-rose-100 px-1.5 py-0.5 text-[9px] font-black text-rose-800 border border-rose-300">
                                    Defect
                                  </span>
                                )}
                                {r.bagTag && (
                                  <span className="inline-flex items-center rounded-md bg-zinc-100 px-1.5 py-0.5 text-[9px] font-mono font-bold text-zinc-700 border border-zinc-200">
                                    {r.bagTag}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] font-bold text-zinc-400 flex items-center gap-1 mt-0.5">
                                <Clock className="size-3" />
                                {r.placedAt}
                              </p>
                            </div>
                            <div className="flex flex-col items-end gap-1">
                              <StatusPill value={r.status} />
                              <span className="text-[10px] font-bold font-mono px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-800 border border-zinc-200">
                                {r.payment}
                              </span>
                            </div>
                          </div>

                          {/* Customer & Location */}
                          <div className="space-y-1.5 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="font-black text-zinc-950 flex items-center gap-1 truncate">
                                <User className="size-3.5 text-zinc-400 shrink-0" />
                                {r.customer}
                              </span>
                              {r.phone && (
                                <a
                                  href={`tel:${r.phone}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="text-[11px] font-mono font-bold text-zinc-600 hover:text-zinc-950 flex items-center gap-1 shrink-0"
                                >
                                  <Phone className="size-3 text-zinc-400" />
                                  {r.phone}
                                </a>
                              )}
                            </div>
                            <div className="flex items-center gap-1 text-[11px] text-zinc-500 truncate">
                              <MapPin className="size-3 text-zinc-400 shrink-0" />
                              <span className="truncate">{r.city || "Address on file"}</span>
                            </div>
                          </div>

                          {/* Partner Store & Rider Details */}
                          <div className="grid grid-cols-2 gap-2 bg-zinc-50/80 rounded-xl p-2.5 border border-zinc-200/60 text-xs">
                            <div>
                              <p className="text-[10px] font-black uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                                <Store className="size-3 text-zinc-400" /> Store
                              </p>
                              <p className="font-bold text-zinc-900 truncate mt-0.5" title={r.partner}>
                                {r.partner || "Auto-Assigning"}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-black uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                                <Truck className="size-3 text-zinc-400" /> Pilot
                              </p>
                              <p className="font-bold text-zinc-900 truncate mt-0.5" title={r.rider}>
                                {r.rider || "Pending Dispatch"}
                              </p>
                            </div>
                          </div>

                          {/* Financials & Dividing Split */}
                          <div className="bg-zinc-50/60 rounded-xl p-2.5 border border-zinc-200/60 space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-black uppercase tracking-wider text-zinc-500">
                                Invoiced Amount
                              </span>
                              <span className="text-base font-black text-zinc-950 tabular-nums">
                                {r.total}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-[10px] font-bold text-zinc-500 pt-1 border-t border-zinc-200/60">
                              <span>Partner: <strong className="text-zinc-900">₹{partnerPayout}</strong></span>
                              <span>Pilot: <strong className="text-zinc-900">₹{riderPayout}</strong></span>
                              <span>Platform: <strong className="text-zinc-900">₹{platformMargin}</strong></span>
                            </div>
                          </div>

                          {/* Quick Action Footer */}
                          <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-100">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setSelected(r)}
                              className="h-8 flex-1 text-xs font-bold rounded-xl border-zinc-200 bg-white text-zinc-900 hover:bg-zinc-100"
                            >
                              <Eye className="size-3.5 mr-1 text-zinc-600" />
                              <span>View 360°</span>
                            </Button>
                            <button
                              type="button"
                              title="Change / Recover Order Status"
                              onClick={(e) => {
                                e.stopPropagation();
                                openQuickStatusModal(r);
                              }}
                              className="p-2 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-all shadow-2xs"
                            >
                              <RefreshCw className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Quick Invoice View"
                              onClick={(e) => {
                                e.stopPropagation();
                                viewOrderInvoicePdf(r.id);
                                toast.success(`Opening Invoice for #${r.id}...`);
                              }}
                              className="p-2 rounded-xl border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 transition-all shadow-2xs"
                            >
                              <Eye className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Download Tax Invoice"
                              onClick={async (e) => {
                                e.stopPropagation();
                                try {
                                  await downloadOrderInvoicePdfBlob(r.id, `QuickPress_Invoice_${r.id}.pdf`);
                                  toast.success(`Invoice PDF for #${r.id} downloaded!`);
                                } catch (err: any) {
                                  toast.error(err.message || "Failed to download invoice");
                                }
                              }}
                              className="p-2 rounded-xl bg-primary border border-primary text-primary-foreground hover:bg-primary/90 transition-all shadow-2xs cursor-pointer"
                            >
                              <Download className="size-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* Quick Admin Order Status Change / Stuck Order Recovery Dialog */}
      <Dialog open={Boolean(quickStatusOrder)} onOpenChange={(open) => !open && setQuickStatusOrder(null)}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-zinc-900 flex items-center gap-2">
              <RefreshCw className="size-4 text-emerald-600" />
              <span>Change / Recover Order Status</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Update status for #{quickStatusOrder?.id} (Current: <strong>{quickStatusOrder?.status}</strong>). Broadcasts live to Customer, Partner &amp; Captain apps.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <div>
              <Label className="text-xs font-bold text-zinc-700">Target Lifecycle Status</Label>
              <Select value={quickTargetStatus} onValueChange={setQuickTargetStatus}>
                <SelectTrigger className="mt-1 h-10 text-xs bg-zinc-50 border-zinc-200">
                  <SelectValue placeholder="Select target status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="pending_partner_acceptance">Pending Partner Acceptance</SelectItem>
                  <SelectItem value="partner_accepted">Accepted by Partner Store</SelectItem>
                  <SelectItem value="pickup_rider_assigned">Pickup Rider Assigned</SelectItem>
                  <SelectItem value="picked_up">Picked Up from Customer</SelectItem>
                  <SelectItem value="at_partner">Reached Store (Awaiting Handover)</SelectItem>
                  <SelectItem value="store_drop_confirmed">Store Handover Confirmed</SelectItem>
                  <SelectItem value="processing">In Laundry Processing / Ironing</SelectItem>
                  <SelectItem value="ready_for_delivery">Ready for Delivery (Dispatch Code)</SelectItem>
                  <SelectItem value="out_for_delivery">Out for Delivery (Delivery OTP Phase)</SelectItem>
                  <SelectItem value="delivery_otp_pending">Delivery OTP Pending (At Doorstep)</SelectItem>
                  <SelectItem value="delivered">Delivered to Customer (Completed)</SelectItem>
                  <SelectItem value="cancelled">Cancelled</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-xs font-bold text-zinc-700">Admin Note / Reason (Optional)</Label>
              <Input
                value={quickStatusReason}
                onChange={(e) => setQuickStatusReason(e.target.value)}
                placeholder="e.g. Unstuck order back to Out for Delivery / Delivery OTP"
                className="mt-1 text-xs bg-zinc-50 border-zinc-200"
              />
            </div>

            {quickTargetStatus === "delivered" &&
              quickStatusOrder &&
              !quickStatusOrder.paymentReceived &&
              !quickStatusOrder.financials?.paymentReceived && (
                <CodDeliveryPaymentFields
                  checked={quickMarkPaid}
                  onCheckedChange={setQuickMarkPaid}
                  paymentMethod={quickPayMethod}
                  onPaymentMethodChange={setQuickPayMethod}
                  collectedBy={quickCollectedBy}
                  onCollectedByChange={setQuickCollectedBy}
                  amountText={quickStatusOrder.total}
                />
              )}
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setQuickStatusOrder(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={!quickStatusOrder || quickStatusMutation.isPending}
              onClick={() =>
                quickStatusOrder &&
                quickStatusMutation.mutate({
                  orderId: quickStatusOrder.id,
                  status: quickTargetStatus,
                  ...(quickStatusReason.trim() ? { reason: quickStatusReason.trim() } : {}),
                  ...(quickTargetStatus === "delivered" &&
                  !quickStatusOrder.paymentReceived &&
                  !quickStatusOrder.financials?.paymentReceived
                    ? {
                        paymentOptions: {
                          markPaymentPaid: quickMarkPaid,
                          ...(quickMarkPaid ? { paymentMethod: quickPayMethod, collectedBy: quickCollectedBy } : {}),
                        },
                      }
                    : {}),
                })
              }
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
            >
              {quickStatusMutation.isPending ? "Updating..." : "Update Status"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <MarkOrderPaymentDialog
        order={quickPaymentModalOrder}
        onClose={() => setQuickPaymentModalOrder(null)}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
          queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
          queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
        }}
      />
    </AdminShell>
  );
}

function CodDeliveryPaymentFields({
  checked,
  onCheckedChange,
  paymentMethod,
  onPaymentMethodChange,
  collectedBy,
  onCollectedByChange,
  amountText,
}: {
  checked: boolean;
  onCheckedChange: (val: boolean) => void;
  paymentMethod: "cash" | "upi";
  onPaymentMethodChange: (val: "cash" | "upi") => void;
  collectedBy: "rider" | "partner" | "admin";
  onCollectedByChange: (val: "rider" | "partner" | "admin") => void;
  amountText?: string;
}) {
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-2.5">
      <label className="flex items-start gap-2.5 cursor-pointer">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onCheckedChange(e.target.checked)}
          className="mt-0.5 size-4 rounded border-amber-400 accent-emerald-600"
        />
        <span className="text-xs font-bold text-zinc-900 leading-snug">
          Confirm COD Payment Collected &amp; Mark Paid {amountText ? `(${amountText})` : ""}
          <span className="block text-[11px] font-normal text-zinc-600 mt-0.5">
            Sets paymentStatus = paid, syncs Finance V2 revenue, and unlocks settlement.
          </span>
        </span>
      </label>

      {checked && (
        <div className="grid grid-cols-2 gap-2 pt-1">
          <div>
            <Label className="text-[11px] font-semibold text-zinc-700">Payment Mode</Label>
            <Select value={paymentMethod} onValueChange={(v) => onPaymentMethodChange(v as "cash" | "upi")}>
              <SelectTrigger className="mt-1 h-8 text-xs bg-white border-zinc-200">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="cash">Cash (COD)</SelectItem>
                <SelectItem value="upi">Direct UPI / Bank</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-[11px] font-semibold text-zinc-700">Collected By</Label>
            <Select value={collectedBy} onValueChange={(v) => onCollectedByChange(v as "rider" | "partner" | "admin")}>
              <SelectTrigger className="mt-1 h-8 text-xs bg-white border-zinc-200">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="rider">Delivery Captain</SelectItem>
                <SelectItem value="partner">Partner Store</SelectItem>
                <SelectItem value="admin">Admin / Direct</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      )}
    </div>
  );
}

function MarkOrderPaymentDialog({
  order,
  onClose,
  onSuccess,
}: {
  order: Pick<AdminOrder, "id" | "total" | "rider" | "financials"> | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "upi">("cash");
  const [collectedBy, setCollectedBy] = useState<"rider" | "partner" | "admin">("rider");
  const [transactionRef, setTransactionRef] = useState("");
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (!order) return;
    setPaymentMethod("cash");
    setCollectedBy(order.financials?.usesOwnRiders ? "partner" : order.rider && order.rider !== "Unassigned" ? "rider" : "admin");
    setTransactionRef("");
    setReason("");
  }, [order]);

  const mutation = useMutation({
    mutationFn: () => {
      if (!order) throw new Error("No order selected");
      return markOrderPaymentPaid(order.id, {
        paymentMethod,
        collectedBy,
        ...(transactionRef.trim() ? { transactionRef: transactionRef.trim() } : {}),
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      });
    },
    onSuccess: () => {
      toast.success(`Payment recorded & reconciled for #${order?.id}!`);
      onSuccess();
      onClose();
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to mark payment as paid");
    },
  });

  return (
    <Dialog open={Boolean(order)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md rounded-2xl">
        <DialogHeader>
          <DialogTitle className="text-base font-bold text-zinc-900 flex items-center gap-2">
            <IndianRupee className="size-4 text-emerald-600" />
            <span>Confirm COD / Payment Collection</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-zinc-500">
            Mark Order #{order?.id} ({order?.total || "₹0"}) as collected &amp; paid across Order, Captain/Store Custody, Finance V2, and Settlements.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs font-bold text-zinc-700">Payment Mode</Label>
              <Select value={paymentMethod} onValueChange={(v) => setPaymentMethod(v as "cash" | "upi")}>
                <SelectTrigger className="mt-1 h-9 text-xs bg-zinc-50 border-zinc-200">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">Cash Collected (COD)</SelectItem>
                  <SelectItem value="upi">Direct UPI / Bank</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs font-bold text-zinc-700">Custody / Collected By</Label>
              <Select value={collectedBy} onValueChange={(v) => setCollectedBy(v as "rider" | "partner" | "admin")}>
                <SelectTrigger className="mt-1 h-9 text-xs bg-zinc-50 border-zinc-200">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="rider">Delivery Captain (COD Float)</SelectItem>
                  <SelectItem value="partner">Partner Store</SelectItem>
                  <SelectItem value="admin">Admin / Company Account</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {paymentMethod === "upi" && (
            <div>
              <Label className="text-xs font-bold text-zinc-700">UPI / UTR Reference (Optional)</Label>
              <Input
                value={transactionRef}
                onChange={(e) => setTransactionRef(e.target.value)}
                placeholder="e.g. UTR 636120948122"
                className="mt-1 text-xs bg-zinc-50 border-zinc-200"
              />
            </div>
          )}

          <div>
            <Label className="text-xs font-bold text-zinc-700">Audit Note (Optional)</Label>
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Confirmed with Captain Rahul / Store owner"
              className="mt-1 text-xs bg-zinc-50 border-zinc-200"
            />
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!order || mutation.isPending}
            onClick={() => mutation.mutate()}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
          >
            {mutation.isPending ? "Recording..." : "Mark Payment Paid"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Order360ReviewsSection({ orderId }: { orderId: string }) {
  const { data: reviews360, isLoading } = useQuery({
    queryKey: ["admin", "order-reviews-360", orderId],
    queryFn: () => fetchOrder360Reviews(orderId),
    placeholderData: keepPreviousData,
  });

  if (isLoading && !reviews360) {
    return (
      <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 shadow-xs text-xs font-bold text-zinc-500">
        Loading 360° mutual ratings audit...
      </div>
    );
  }

  const hasAnyReview =
    reviews360?.hasCustomerReview ||
    reviews360?.hasPartnerReview ||
    reviews360?.hasRiderReview;

  return (
    <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 shadow-xs space-y-4">
      <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
        <div className="flex items-center gap-2">
          <Star className="size-4 text-amber-500 fill-amber-500" />
          <h3 className="text-sm font-bold text-zinc-900">
            360° Mutual Quality &amp; Ratings Audit
          </h3>
        </div>
        <span
          className={`text-xs font-bold px-2 py-0.5 rounded-md border ${
            hasAnyReview
              ? "bg-emerald-50 text-emerald-800 border-emerald-200"
              : "bg-zinc-50 text-zinc-500 border-zinc-200"
          }`}
        >
          {hasAnyReview ? "Mutual Feedback Exchanged" : "Awaiting Feedback"}
        </span>
      </div>

      {!hasAnyReview ? (
        <div className="py-4 text-center text-xs text-zinc-500">
          No mutual ratings submitted yet for this order. Once Customer, Store, or Captain submit reviews, they will display here.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          {/* Customer Rating Card */}
          <div className="p-3.5 rounded-2xl border border-blue-200/80 bg-blue-50/30 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-blue-950 flex items-center gap-1.5">
                <User className="size-3.5 text-blue-600" />
                Customer Rated
              </span>
              {reviews360?.hasCustomerReview ? (
                <span className="text-[10px] font-black uppercase text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded">
                  Submitted
                </span>
              ) : (
                <span className="text-[10px] font-bold text-zinc-400">Pending</span>
              )}
            </div>
            <div className="text-xs space-y-1 font-semibold text-zinc-700">
              <p className="flex justify-between">
                <span>Store Quality:</span>
                <strong className="text-amber-700">{reviews360?.mutualRatings?.customerGaveStore ?? "—"} ⭐</strong>
              </p>
              <p className="flex justify-between">
                <span>Captain Delivery:</span>
                <strong className="text-amber-700">{reviews360?.mutualRatings?.customerGaveRider ?? "—"} ⭐</strong>
              </p>
            </div>
            {reviews360?.customerReview?.storeFeedback && (
              <p className="text-[11px] italic text-zinc-600 pt-1 border-t border-blue-100">
                "{reviews360.customerReview.storeFeedback}"
              </p>
            )}
          </div>

          {/* Partner Rating Card */}
          <div className="p-3.5 rounded-2xl border border-emerald-200/80 bg-emerald-50/30 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-emerald-950 flex items-center gap-1.5">
                <Building2 className="size-3.5 text-emerald-600" />
                Store Rated
              </span>
              {reviews360?.hasPartnerReview ? (
                <span className="text-[10px] font-black uppercase text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded">
                  Submitted
                </span>
              ) : (
                <span className="text-[10px] font-bold text-zinc-400">Pending</span>
              )}
            </div>
            <div className="text-xs space-y-1 font-semibold text-zinc-700">
              <p className="flex justify-between">
                <span>Captain Conduct:</span>
                <strong className="text-amber-700">{reviews360?.mutualRatings?.partnerGaveRider ?? "—"} ⭐</strong>
              </p>
              <p className="flex justify-between">
                <span>Customer Bag Ready:</span>
                <strong className="text-amber-700">{reviews360?.mutualRatings?.partnerGaveCustomer ?? "—"} ⭐</strong>
              </p>
            </div>
            {reviews360?.partnerReview?.riderFeedback && (
              <p className="text-[11px] italic text-zinc-600 pt-1 border-t border-emerald-100">
                "{reviews360.partnerReview.riderFeedback}"
              </p>
            )}
          </div>

          {/* Captain Rating Card */}
          <div className="p-3.5 rounded-2xl border border-amber-200/80 bg-amber-50/30 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-amber-950 flex items-center gap-1.5">
                <Truck className="size-3.5 text-amber-600" />
                Captain Rated
              </span>
              {reviews360?.hasRiderReview ? (
                <span className="text-[10px] font-black uppercase text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded">
                  Submitted
                </span>
              ) : (
                <span className="text-[10px] font-bold text-zinc-400">Pending</span>
              )}
            </div>
            <div className="text-xs space-y-1 font-semibold text-zinc-700">
              <p className="flex justify-between">
                <span>Customer Etiquette:</span>
                <strong className="text-amber-700">{reviews360?.mutualRatings?.riderGaveCustomer ?? "—"} ⭐</strong>
              </p>
              <p className="flex justify-between">
                <span>Store Handover:</span>
                <strong className="text-amber-700">{reviews360?.mutualRatings?.riderGaveStore ?? "—"} ⭐</strong>
              </p>
            </div>
            {reviews360?.riderReview?.customerFeedback && (
              <p className="text-[11px] italic text-zinc-600 pt-1 border-t border-amber-100">
                "{reviews360.riderReview.customerFeedback}"
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* =========================================================================
    VIEW A: FULL-PAGE ORDER 360 PROFILE (POPUP REMOVED!)
========================================================================= */
function Order360FullPage({
  order,
  onBack,
  availablePartners,
  availableRiders,
}: {
  order: AdminOrder;
  onBack: () => void;
  availablePartners: AdminPartner[];
  availableRiders: AdminRider[];
}) {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["admin", "orders", order.id],
    queryFn: () => fetchOrder(order.id),
    placeholderData: keepPreviousData,
  });

  // Debounced real-time synchronization for Order 360 Full Page
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = onRealtimeEvent("order.status_changed", (payload) => {
      const pId = (payload as any)?.orderId || (payload as any)?.id || (payload as any)?.code;
      if (!pId || pId === order.id || pId === (order as any).code) {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          queryClient.invalidateQueries({ queryKey: ["admin", "orders", order.id] });
        }, 450);
      }
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsub();
    };
  }, [order.id, queryClient]);

  // Action Modals State
  const [downloadingInvoice, setDownloadingInvoice] = useState(false);
  const [invoicePreviewOpen, setInvoicePreviewOpen] = useState(false);
  const [partnerModalOpen, setPartnerModalOpen] = useState(false);
  const [selectedPartnerId, setSelectedPartnerId] = useState("");
  const [riderModalOpen, setRiderModalOpen] = useState(false);
  const [selectedRiderId, setSelectedRiderId] = useState("");
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [targetStatus, setTargetStatus] = useState<string>("out_for_delivery");
  const [statusReason, setStatusReason] = useState<string>("");
  const [statusMarkPaid, setStatusMarkPaid] = useState<boolean>(true);
  const [statusPayMethod, setStatusPayMethod] = useState<"cash" | "upi">("cash");
  const [statusCollectedBy, setStatusCollectedBy] = useState<"rider" | "partner" | "admin">("rider");
  const [markPaidModalOpen, setMarkPaidModalOpen] = useState(false);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReasonText, setCancelReasonText] = useState("");

  const invoicePdfUrl = getOrderInvoicePdfUrl(order.id);

  const handleDownloadInvoice = async () => {
    setDownloadingInvoice(true);
    try {
      const fileName = await downloadOrderInvoicePdfBlob(order.id, `QuickPress_Invoice_${order.id}.pdf`);
      toast.success(`Tax Invoice ${fileName} downloaded successfully!`);
    } catch (err: any) {
      toast.error(err.message || "Failed to download Tax Invoice PDF");
    } finally {
      setDownloadingInvoice(false);
    }
  };

  // Re-assign Partner Mutation
  const assignPartnerMutation = useMutation({
    mutationFn: ({ orderId, partnerId }: { orderId: string; partnerId: string }) =>
      assignPartner(orderId, partnerId),
    onSuccess: () => {
      toast.success("Partner store successfully re-assigned to order!");
      setPartnerModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "orders", order.id] });
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to re-assign partner.");
    },
  });

  // Re-assign Rider Mutation
  const assignRiderMutation = useMutation({
    mutationFn: ({ orderId, riderId }: { orderId: string; riderId: string }) =>
      assignRider(orderId, riderId),
    onSuccess: () => {
      toast.success("Rider dispatched & assigned to order successfully!");
      setRiderModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "orders", order.id] });
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to assign rider.");
    },
  });

  // Update Status Mutation
  const statusMutation = useMutation({
    mutationFn: ({
      orderId,
      status,
      reason,
      paymentOptions,
    }: {
      orderId: string;
      status: string;
      reason?: string;
      paymentOptions?: { markPaymentPaid?: boolean; paymentMethod?: string; collectedBy?: string };
    }) => changeOrderStatus(orderId, status, reason, paymentOptions),
    onSuccess: () => {
      toast.success("Order status updated & synced across all apps!");
      setStatusModalOpen(false);
      setStatusReason("");
      queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "orders", order.id] });
      queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to update order status.");
    },
  });

  // Cancel Order Mutation
  const cancelMutation = useMutation({
    mutationFn: ({ orderId, reason }: { orderId: string; reason: string }) =>
      changeOrderStatus(orderId, "Cancelled", reason),
    onSuccess: () => {
      toast.success("Order cancelled and customer notified with refund initiation.");
      setCancelModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "orders", order.id] });
    },
    onError: (err: any) => {
      toast.error(err.message || "Failed to cancel order.");
    },
  });

  const currentStatus = data?.status ?? order.status;
  const isCancelled = String(currentStatus).toLowerCase() === "cancelled";
  const isDelivered = currentStatus === "Delivered";

  const partnerInfo = data?.partnerData || {
    id: "",
    name: order.partner || "Partner Laundry Hub",
    phone: "—",
    address: "—",
    city: order.city || "—",
  };

  const is2Way = Boolean(data?.isReassigned || order.isReassigned || (data?.rider1 && data?.rider2));
  const fin = data?.financials ?? order.financials;
  const isOwnFleetOrder = Boolean(fin?.usesOwnRiders);
  const rider1 = data?.rider1 || {
    id: "",
    name: isOwnFleetOrder
      ? "Own Store Fleet"
      : order.rider !== "Unassigned"
      ? order.rider
      : "Unassigned",
    phone: "",
    vehicle: isOwnFleetOrder ? "Partner Store Rider" : "Delivery Vehicle",
    plate: "",
    payout: fin?.riderPayout ?? 0,
  };
  const rider2 = data?.rider2;

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    toast.success(`${label} copied to clipboard!`);
  };

  return (
    <div className="space-y-6">
      {/* 1. TOP HEADER STRIP WITH ACTION BUTTONS */}
      <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 shadow-xs flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <Button
            variant="outline"
            size="sm"
            onClick={onBack}
            className="size-9 p-0 rounded-xl border border-zinc-200 text-zinc-700 hover:bg-zinc-50"
          >
            <ArrowLeft className="size-4" />
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-base font-black text-zinc-900">
                #{order.id}
              </span>
              {is2Way && (
                <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-300">
                  2-Way Split Logistics
                </span>
              )}
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider ${
                  isDelivered
                    ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                    : isCancelled
                    ? "bg-rose-100 text-rose-800 border border-rose-300"
                    : "bg-indigo-100 text-indigo-800 border border-indigo-300"
                }`}
              >
                {currentStatus}
              </span>
            </div>
            <p className="text-xs text-zinc-500 mt-0.5 flex items-center gap-2">
              <span>Placed: {order.placedAt}</span>
              <span>•</span>
              <span className="font-semibold text-zinc-700">Territory: {order.city}</span>
              <span>•</span>
              <span className="font-semibold text-emerald-700">Amount: {order.total}</span>
            </p>
          </div>
        </div>

        {/* Quick Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Re-assign Partner */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPartnerModalOpen(true)}
            className="h-8.5 rounded-xl text-xs font-semibold gap-1.5 border-zinc-200 text-zinc-800 hover:bg-zinc-50"
          >
            <Store className="size-3.5 text-indigo-600" />
            <span>Re-assign Store</span>
          </Button>

          {/* Re-assign Rider */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setRiderModalOpen(true)}
            className="h-8.5 rounded-xl text-xs font-semibold gap-1.5 border-zinc-200 text-zinc-800 hover:bg-zinc-50"
          >
            <Truck className="size-3.5 text-blue-600" />
            <span>Re-assign Rider</span>
          </Button>

          {/* Update / Recover Status — always accessible for Admin recovery */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setTargetStatus(toCanonicalOrderStatus(data?.rawStatus || order.rawStatus || currentStatus));
              setStatusReason("");
              const unpaid = !(data?.financials?.paymentReceived ?? data?.paymentReceived ?? order.paymentReceived);
              const codLike = String(data?.paymentMode || order.paymentMode || data?.payment || order.payment || "cod").toLowerCase().includes("cod");
              setStatusMarkPaid(unpaid && codLike);
              setStatusPayMethod("cash");
              setStatusCollectedBy(isOwnFleetOrder ? "partner" : rider1?.id ? "rider" : "admin");
              setStatusModalOpen(true);
            }}
            className="h-8.5 rounded-xl text-xs font-semibold gap-1.5 border-emerald-200 bg-emerald-50/60 text-emerald-800 hover:bg-emerald-100"
          >
            <RefreshCw className="size-3.5 text-emerald-600" />
            <span>Change Status</span>
          </Button>

          {/* Mark COD / Pending Payment Paid */}
          {!(fin?.paymentReceived ?? data?.paymentReceived ?? order.paymentReceived) &&
            !isCancelled &&
            !fin?.isRefunded && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setMarkPaidModalOpen(true)}
                className="h-8.5 rounded-xl text-xs font-semibold gap-1.5 border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
              >
                <IndianRupee className="size-3.5 text-amber-700" />
                <span>Mark COD Paid</span>
              </Button>
            )}

          {/* Cancel Order */}
          {!isCancelled && !isDelivered && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCancelModalOpen(true)}
              className="h-8.5 rounded-xl text-xs font-semibold gap-1.5 border-rose-200 text-rose-700 hover:bg-rose-50"
            >
              <XCircle className="size-3.5 text-rose-600" />
              <span>Cancel Order</span>
            </Button>
          )}

          {/* Preview Invoice */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setInvoicePreviewOpen(true)}
            className="h-8.5 rounded-xl text-xs font-semibold gap-1.5 border-zinc-200 text-zinc-800 hover:bg-zinc-50"
          >
            <Eye className="size-3.5" />
            <span>Invoice Preview</span>
          </Button>

          {/* Download Invoice PDF */}
          <Button
            size="sm"
            onClick={handleDownloadInvoice}
            disabled={downloadingInvoice}
            className="h-8.5 rounded-xl text-xs font-bold gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white"
          >
            {downloadingInvoice ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Download className="size-3.5" />
            )}
            <span>Tax Invoice PDF</span>
          </Button>
        </div>
      </div>

      {/* 2. REAL ORDER FLOW TIMELINE (LIFECYCLE STEPPER WITH REAL TIMESTAMPS) */}
      <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
          <div className="flex items-center gap-2">
            <Clock className="size-4 text-indigo-600" />
            <h3 className="text-sm font-bold text-zinc-900">
              Live Order Flow &amp; Lifecycle Milestones
            </h3>
          </div>
          <span className="text-xs text-zinc-400 font-mono">
            Security Verified Timestamps
          </span>
        </div>

        {/* Horizontal Visual Stepper */}
        <div className="overflow-x-auto pb-2">
          <div className="min-w-[800px] flex items-center justify-between relative">
            {(data?.timeline || []).map((step: any, idx: number, arr: any[]) => {
              const isDone = step.done;
              const isCurrent = isDone && (idx === arr.length - 1 || !arr[idx + 1]?.done);
              return (
                <div key={idx} className="flex-1 flex flex-col items-center relative text-center px-1">
                  {/* Progress Line */}
                  {idx < arr.length - 1 && (
                    <div
                      className={`absolute top-4 left-1/2 w-full h-1 -z-0 transition-all ${
                        arr[idx + 1]?.done ? "bg-emerald-500" : "bg-zinc-200"
                      }`}
                    />
                  )}

                  {/* Node Circle */}
                  <div
                    className={`size-8 rounded-full flex items-center justify-center text-xs font-bold z-10 transition-all ${
                      isDone
                        ? isCurrent
                          ? "bg-emerald-600 text-white shadow-md ring-4 ring-emerald-100"
                          : "bg-emerald-500 text-white"
                        : "bg-zinc-100 text-zinc-400 border border-zinc-300"
                    }`}
                  >
                    {isDone ? <Check className="size-4 stroke-[3]" /> : idx + 1}
                  </div>

                  {/* Step Label */}
                  <div className="mt-2.5">
                    <p
                      className={`text-xs font-bold leading-tight ${
                        isDone ? "text-zinc-900" : "text-zinc-400"
                      }`}
                    >
                      {step.label}
                    </p>
                    <p
                      className={`text-[10px] font-mono mt-0.5 ${
                        isDone ? "text-emerald-700 font-semibold" : "text-zinc-400"
                      }`}
                    >
                      {step.at !== "—" ? step.at : "Pending"}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 3. TWO-COLUMN LAYOUT FOR DETAILS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* LEFT COLUMN: ORDER PARTICULARS & PRICING (7 COLS) */}
        <div className="lg:col-span-7 space-y-5">
          {/* Pre-Wash Garment QC Inspection & Defect Proofs */}
          {data?.garmentDefects && data.garmentDefects.length > 0 ? (
            <AdminDefectInspectionSection
              orderId={order.id}
              orderCode={order.id}
              defects={data.garmentDefects}
              onDefectUpdated={() => {
                queryClient.invalidateQueries({ queryKey: ["admin", "orders", order.id] });
              }}
            />
          ) : null}

          {/* Chain of Custody & Bag Seal Audit */}
          <AdminBagCustodySection order={data || order} />

          {/* Garments Breakdown */}
          <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2">
                <ShoppingBag className="size-4 text-emerald-600" />
                <h3 className="text-sm font-bold text-zinc-900">
                  Garment Items &amp; Laundry Services
                </h3>
              </div>
              <span className="text-xs text-zinc-500">
                {(data?.items || []).length} Line Items
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-zinc-50 text-zinc-600 font-semibold border-b border-zinc-200">
                  <tr>
                    <th className="py-2.5 px-3">Item Description</th>
                    <th className="py-2.5 px-3">Service Type</th>
                    <th className="py-2.5 px-3 text-center">Qty</th>
                    <th className="py-2.5 px-3 text-right">Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {isLoading && !data ? (
                    <tr>
                      <td colSpan={4} className="py-4 px-3 text-center text-zinc-500 font-medium">
                        Loading verified garment items...
                      </td>
                    </tr>
                  ) : (data?.items || []).length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-4 px-3 text-center text-zinc-500 font-medium">
                        No garment line items recorded on this order.
                      </td>
                    </tr>
                  ) : (
                    (data?.items || []).map((item: any, idx: number) => (
                      <tr key={idx} className="hover:bg-zinc-50/50">
                        <td className="py-2.5 px-3 font-semibold text-zinc-900">
                          {item.name}
                        </td>
                        <td className="py-2.5 px-3 text-zinc-600">
                          {item.service || data?.service || order.service || "Standard Laundry"}
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-zinc-800">
                          {item.qty}
                        </td>
                        <td className="py-2.5 px-3 text-right font-black text-zinc-900">
                          {item.price}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Pricing & Route Distance Breakdown */}
          <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2">
                <DollarSign className="size-4 text-emerald-600" />
                <h3 className="text-sm font-bold text-zinc-900">
                  Route Distance &amp; Financial Audit
                </h3>
              </div>
              <span className="text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md">
                {data?.distanceKm && data.distanceKm > 0
                  ? `Est. Route: ${data.distanceKm} km`
                  : "Route Distance: —"}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Customer Pricing */}
              <div className="bg-zinc-50/80 rounded-xl p-3.5 space-y-2 border border-zinc-200/70">
                <p className="text-[11px] font-bold text-zinc-500 uppercase tracking-wider">
                  Customer Billing
                </p>
                <div className="flex justify-between text-xs text-zinc-700">
                  <span>Items Subtotal</span>
                  <span className="font-semibold">
                    ₹{(data?.rawTotals?.subtotal ?? fin?.itemsSubtotal ?? 0).toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex justify-between text-xs text-zinc-700">
                  <span>Logistics &amp; Delivery Fee</span>
                  <span className="font-semibold">
                    ₹{(data?.rawTotals?.deliveryFee ?? fin?.deliveryFee ?? 0).toLocaleString("en-IN")}
                  </span>
                </div>
                {(data?.rawTotals?.platformFee ?? fin?.platformFee ?? 0) > 0 && (
                  <div className="flex justify-between text-xs text-zinc-700">
                    <span>Platform &amp; Handling Fee</span>
                    <span className="font-semibold">
                      ₹{(data?.rawTotals?.platformFee ?? fin?.platformFee ?? 0).toLocaleString("en-IN")}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-xs text-zinc-700">
                  <span>GST / Taxes</span>
                  <span className="font-semibold">
                    ₹{(data?.rawTotals?.tax ?? fin?.gstAmount ?? 0).toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex justify-between text-xs text-emerald-700">
                  <span>Discount / Coupon</span>
                  <span className="font-semibold">
                    -₹{(data?.rawTotals?.discount ?? 0).toLocaleString("en-IN")}
                  </span>
                </div>
                <Separator />
                <div className="flex justify-between text-sm font-black text-zinc-900 pt-0.5">
                  <span>Grand Total</span>
                  <span className="text-emerald-700">
                    ₹{(data?.rawTotals?.grandTotal ?? fin?.grandTotal ?? parseOrderAmount(order.total)).toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="text-[10px] text-zinc-500 font-mono">
                  Payment Mode: {data?.payment ?? order.payment} ·{" "}
                  {fin?.paymentReceived ?? order.paymentReceived ? "Payment Confirmed" : "Awaiting Payment"}
                </div>
              </div>

              {/* Double-Entry Payment Details & Dividing Split Ledger */}
              {(() => {
                const isVoidedFin = Boolean(fin?.isCancelled || fin?.isRefunded || isCancelled);
                const partnerShareVal = isVoidedFin ? 0 : Math.round(fin?.partnerPayout ?? 0);
                const riderShareVal = isVoidedFin ? 0 : Math.round(fin?.riderPayout ?? 0);
                const platformCommVal = isVoidedFin ? 0 : Math.round(fin?.platformCommission ?? 0);
                const platformFeeVal = isVoidedFin ? 0 : Math.round(fin?.platformFee ?? 0);
                const gstVal = isVoidedFin ? 0 : Math.round(fin?.gstAmount ?? 0);
                const totalAllocated = Math.round(partnerShareVal + riderShareVal + platformCommVal + platformFeeVal + gstVal);
                const stlStatusRaw = String(data?.settlementStatus || order.settlementStatus || data?.settlement?.status || "PENDING").toUpperCase();
                const stlBadgeText = fin?.isRefunded
                  ? "Refunded / Reversed"
                  : isVoidedFin
                  ? "Voided (Cancelled)"
                  : stlStatusRaw === "SETTLED"
                  ? "Settled"
                  : fin?.paymentReceived
                  ? "Realized · Pending Payout"
                  : "Pending Collection";
                const disbursalLabel = fin?.isRefunded
                  ? "Refund Reversed in Ledger"
                  : isVoidedFin
                  ? "Voided (₹0 Payout)"
                  : data?.settlement?.utr
                  ? `Settled via UTR ${data.settlement.utr}`
                  : stlStatusRaw === "SETTLED"
                  ? "Settled to Beneficiary Wallet"
                  : fin?.paymentReceived
                  ? "Accruing in Pending Settlement Cycle"
                  : "Awaiting Customer Payment Confirmation";
                return (
                  <div className="bg-white rounded-2xl p-4 space-y-3 border border-zinc-200/90 shadow-2xs">
                    <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                      <div className="flex items-center gap-1.5">
                        <IndianRupee className="size-4 text-zinc-950" />
                        <span className="text-xs font-black text-zinc-950 uppercase tracking-wider">
                          Payment Dividing &amp; Settlement Ledger
                        </span>
                      </div>
                      <span
                        className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-black border ${
                          fin?.isRefunded || isVoidedFin
                            ? "bg-rose-50 text-rose-800 border-rose-200"
                            : stlStatusRaw === "SETTLED"
                            ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                            : "bg-amber-50 text-amber-800 border-amber-200"
                        }`}
                      >
                        {stlBadgeText}
                      </span>
                    </div>

                    {/* Gateway & Transaction Telemetry */}
                    <div className="grid grid-cols-2 gap-2 text-xs bg-zinc-50 rounded-xl p-2.5 border border-zinc-200/70">
                      <div>
                        <p className="text-[10px] font-black uppercase tracking-wider text-zinc-500">Method &amp; Gateway</p>
                        <p className="font-black text-zinc-950 mt-0.5">
                          {data?.payment ?? order.payment}
                          {isOwnFleetOrder ? " · Own Fleet" : ""}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-black uppercase tracking-wider text-zinc-500">Transaction / UTR Ref</p>
                        <p className="font-mono text-[11px] font-black text-zinc-800 mt-0.5 truncate">
                          {data?.transactionId || order.transactionId || data?.settlement?.utr || "Not Generated"}
                        </p>
                      </div>
                    </div>

                    {/* The 3-Way Dividing Split Table */}
                    <div className="space-y-2 text-xs">
                      <div className="flex items-center justify-between py-1 border-b border-zinc-100">
                        <span className="font-bold text-zinc-700">
                          1. Partner Merchant Share ({fin?.commissionRatePct ? `${Math.max(0, 100 - fin.commissionRatePct).toFixed(1)}% base` : "Real"})
                        </span>
                        <span className="font-black text-zinc-950 tabular-nums">
                          ₹{partnerShareVal.toLocaleString("en-IN")}
                        </span>
                      </div>
                      <div className="flex items-center justify-between py-1 border-b border-zinc-100">
                        <span className="font-bold text-zinc-700">
                          2. Delivery Captain Pilot Fee {isOwnFleetOrder ? "(Own Store Rider)" : ""}
                        </span>
                        <span className="font-black text-zinc-950 tabular-nums">
                          ₹{riderShareVal.toLocaleString("en-IN")}
                        </span>
                      </div>
                      <div className="flex items-center justify-between py-1 border-b border-zinc-100">
                        <span className="font-bold text-zinc-700">
                          3. Platform Comm. ({fin?.commissionRatePct ?? 0}%){platformFeeVal > 0 ? " + Fee" : ""} &amp; GST
                        </span>
                        <span className="font-black text-zinc-950 tabular-nums">
                          ₹{(platformCommVal + platformFeeVal + gstVal).toLocaleString("en-IN")}
                        </span>
                      </div>
                    </div>

                    {/* Reconciled Balance Verification */}
                    <div className="bg-zinc-50 rounded-xl p-2.5 border border-zinc-200/70 flex items-center justify-between text-xs font-black">
                      <span className="text-zinc-600">Allocated Order Total:</span>
                      <span className="text-zinc-950 text-sm tabular-nums">
                        ₹{(totalAllocated || (data?.rawTotals?.grandTotal ?? fin?.grandTotal ?? 0)).toLocaleString("en-IN")}
                      </span>
                    </div>

                    <div className="text-[11px] text-zinc-500 flex items-center justify-between pt-0.5">
                      <span>Settlement Status:</span>
                      <strong className={stlStatusRaw === "SETTLED" ? "text-emerald-700 font-black" : "text-zinc-800 font-bold"}>
                        {disbursalLabel}
                      </strong>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>

          {/* 360° Mutual Quality & Ratings Audit */}
          <Order360ReviewsSection orderId={order.id} />

          {/* Audit Trail & Historical Logs */}
          <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 shadow-xs space-y-3">
            <div className="flex items-center gap-2 border-b border-zinc-100 pb-3">
              <FileCheck2 className="size-4 text-zinc-600" />
              <h3 className="text-sm font-bold text-zinc-900">
                Immutable Lifecycle &amp; Security Audit Trail
              </h3>
            </div>
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {(data?.auditTrail || [
                { actor: "Customer App", action: "ORDER_CREATED", details: "Booked via QuickPress Consumer Client", at: order.placedAt },
                { actor: "Platform Engine", action: "PARTNER_MATCHED", details: `Auto-routed to ${partnerInfo.name}`, at: order.placedAt },
                { actor: "Smart Dispatch", action: "RIDER_ASSIGNED", details: `Assigned to ${rider1.name}`, at: order.placedAt },
              ]).map((evt: any, idx: number) => (
                <div key={idx} className="p-2.5 bg-zinc-50 rounded-lg border border-zinc-200/70 text-xs flex items-center justify-between">
                  <div>
                    <span className="font-bold text-zinc-900">{evt.actor || "System"}: </span>
                    <span className="text-zinc-700">{evt.details || evt.action}</span>
                  </div>
                  <span className="text-[10px] text-zinc-400 font-mono shrink-0 ml-2">
                    {evt.at || "—"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: PARTNER, RIDER & CUSTOMER CONTACTS (5 COLS) */}
        <div className="lg:col-span-5 space-y-5">
          {/* ASSIGNED PARTNER STORE CARD */}
          <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 shadow-xs space-y-3.5">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-2.5">
              <div className="flex items-center gap-2">
                <Store className="size-4 text-indigo-600" />
                <h4 className="text-xs font-black text-zinc-900 uppercase tracking-wider">
                  Assigned Partner Store
                </h4>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPartnerModalOpen(true)}
                className="h-7 text-[11px] font-bold text-indigo-700 border-indigo-200 hover:bg-indigo-50"
              >
                Change Store
              </Button>
            </div>

            <div className="space-y-2">
              <div className="flex items-start justify-between">
                <div>
                  <p className="font-bold text-sm text-zinc-900">{partnerInfo.name}</p>
                  <p className="text-[11px] text-zinc-500 font-mono">ID: {partnerInfo.id || "PRT-NODE-01"}</p>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Verified Store
                </span>
              </div>

              <div className="flex items-center gap-2 text-xs text-zinc-700">
                <MapPin className="size-3.5 text-zinc-400 shrink-0" />
                <span className="truncate">{partnerInfo.address}, {partnerInfo.city}</span>
              </div>

              {/* Contact Bar */}
              <div className="pt-1 flex items-center gap-2">
                <a
                  href={`tel:${partnerInfo.phone}`}
                  className="flex-1 flex items-center justify-center gap-1.5 h-8 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-bold border border-indigo-200 transition-all active:scale-95"
                >
                  <Phone className="size-3.5" />
                  <span>Call Store</span>
                </a>
                <button
                  type="button"
                  onClick={() => copyToClipboard(partnerInfo.phone || "", "Store phone")}
                  className="px-2.5 h-8 rounded-lg border border-zinc-200 text-zinc-600 hover:bg-zinc-50 text-xs font-semibold"
                >
                  <Copy className="size-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* ASSIGNED DELIVERY RIDER(S) CARD */}
          <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 shadow-xs space-y-3.5">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-2.5">
              <div className="flex items-center gap-2">
                <Truck className="size-4 text-blue-600" />
                <h4 className="text-xs font-black text-zinc-900 uppercase tracking-wider">
                  Assigned Delivery Fleet
                </h4>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setRiderModalOpen(true)}
                className="h-7 text-[11px] font-bold text-blue-700 border-blue-200 hover:bg-blue-50"
              >
                Change Rider
              </Button>
            </div>

            {/* Rider 1 (Pickup Captain / Continuous) */}
            <div className="space-y-2">
              <div className="flex items-start justify-between">
                <div>
                  <p className="font-bold text-sm text-zinc-900">{rider1.name}</p>
                  <p className="text-[11px] text-zinc-500 font-mono">
                    {rider1.vehicle} • {rider1.plate}
                  </p>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                  {is2Way ? "Pickup Leg" : "Active Dispatch"}
                </span>
              </div>

              {/* Contact Bar */}
              <div className="pt-1 flex items-center gap-2">
                <a
                  href={`tel:${rider1.phone}`}
                  className="flex-1 flex items-center justify-center gap-1.5 h-8 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-bold border border-blue-200 transition-all active:scale-95"
                >
                  <Phone className="size-3.5" />
                  <span>Call Pilot</span>
                </a>
                <button
                  type="button"
                  onClick={() => copyToClipboard(rider1.phone || "", "Rider phone")}
                  className="px-2.5 h-8 rounded-lg border border-zinc-200 text-zinc-600 hover:bg-zinc-50 text-xs font-semibold"
                >
                  <Copy className="size-3.5" />
                </button>
              </div>

              {/* Rider 2 if 2-Way Reassignment */}
              {rider2 && (
                <div className="mt-3 pt-3 border-t border-zinc-100 space-y-2">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="font-bold text-sm text-zinc-900">{rider2.name}</p>
                      <p className="text-[11px] text-zinc-500 font-mono">
                        {rider2.vehicle} • {rider2.plate}
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                      Delivery Leg (+20%)
                    </span>
                  </div>
                  <div className="pt-1 flex items-center gap-2">
                    <a
                      href={`tel:${rider2.phone}`}
                      className="flex-1 flex items-center justify-center gap-1.5 h-8 rounded-lg bg-purple-50 text-purple-700 hover:bg-purple-100 text-xs font-bold border border-purple-200 transition-all active:scale-95"
                    >
                      <Phone className="size-3.5" />
                      <span>Call Delivery Pilot</span>
                    </a>
                  </div>
                </div>
              )}

              {/* Security OTPs Box */}
              <div className="mt-3 p-3 bg-zinc-50 rounded-xl border border-zinc-200/80 space-y-1.5">
                <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">
                  Handover Security OTPs (Admin Override)
                </p>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-600">Pickup OTP:</span>
                  <span className="font-mono font-black text-indigo-700">
                    {data?.pickupOtp || "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-600">Dispatch / Delivery OTP:</span>
                  <span className="font-mono font-black text-emerald-700">
                    {data?.dispatchOtp || data?.deliveryOtp || "—"}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* CUSTOMER PROFILE & ADDRESS CARD */}
          <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 shadow-xs space-y-3.5">
            <div className="flex items-center gap-2 border-b border-zinc-100 pb-2.5">
              <User className="size-4 text-emerald-600" />
              <h4 className="text-xs font-black text-zinc-900 uppercase tracking-wider">
                Customer &amp; Delivery Destination
              </h4>
            </div>

            <div className="space-y-2">
              <p className="font-bold text-sm text-zinc-900">{order.customer}</p>
              <div className="flex items-center gap-2 text-xs text-zinc-700">
                <MapPin className="size-3.5 text-zinc-400 shrink-0" />
                <span>{data?.address || order.city || "—"}</span>
              </div>
              <div className="flex items-center gap-2 text-xs text-zinc-700">
                <Clock className="size-3.5 text-zinc-400 shrink-0" />
                <span>Slot: {data?.slot || "—"}</span>
              </div>

              {/* Contact Bar */}
              <div className="pt-1 flex items-center gap-2">
                <a
                  href={data?.phone || order.phone ? `tel:${data?.phone || order.phone}` : undefined}
                  className="flex-1 flex items-center justify-center gap-1.5 h-8 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-xs font-bold border border-emerald-200 transition-all active:scale-95"
                >
                  <Phone className="size-3.5" />
                  <span>Call Customer</span>
                </a>
                <button
                  type="button"
                  onClick={() =>
                    copyToClipboard(data?.phone || order.phone || "", "Customer phone")
                  }
                  className="px-2.5 h-8 rounded-lg border border-zinc-200 text-zinc-600 hover:bg-zinc-50 text-xs font-semibold"
                >
                  <Copy className="size-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* CANCELLATION & REFUND CARD (IF CANCELLED) */}
          {isCancelled && (
            <div className="bg-rose-50/70 border border-rose-200 rounded-2xl p-5 shadow-xs space-y-2">
              <div className="flex items-center gap-2 text-rose-800 font-bold text-xs uppercase tracking-wider">
                <ShieldAlert className="size-4 text-rose-600" />
                <span>Cancellation &amp; Refund Audit</span>
              </div>
              <p className="text-xs text-zinc-800">
                <strong>Reason: </strong>
                {data?.cancellationReason || order.cancellationReason || "Cancelled by customer/store SLA timeout"}
              </p>
              <p className="text-xs text-zinc-600">
                <strong>Cancelled By: </strong>
                {data?.cancelledBy || order.cancelledBy || "system"}
              </p>
              <p className="text-xs text-emerald-800 font-semibold">
                <strong>Refund Status: </strong>
                {data?.refundStatus || order.refundStatus || "Initiated (Auto-credit)"}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* =========================================================================
          ACTION DIALOGS (MANUAL ASSIGN PARTNER, MANUAL ASSIGN RIDER, CANCEL, STATUS, INVOICE)
      ========================================================================= */}

      {/* 1. Re-assign Partner Dialog */}
      <Dialog open={partnerModalOpen} onOpenChange={setPartnerModalOpen}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-zinc-900 flex items-center gap-2">
              <Store className="size-4 text-indigo-600" />
              <span>Manually Re-assign Partner Store</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Select an active laundry store in {order.city} to take over processing for order #{order.id}.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <Label className="text-xs font-bold text-zinc-700">Choose Laundry Partner</Label>
            <Select value={selectedPartnerId} onValueChange={setSelectedPartnerId}>
              <SelectTrigger className="h-10 text-xs bg-zinc-50 border-zinc-200">
                <SelectValue placeholder="Select available partner store" />
              </SelectTrigger>
              <SelectContent>
                {availablePartners.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.businessName} ({p.city}) • {p.phone}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setPartnerModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={!selectedPartnerId || assignPartnerMutation.isPending}
              onClick={() =>
                assignPartnerMutation.mutate({ orderId: order.id, partnerId: selectedPartnerId })
              }
              className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
            >
              Confirm Store Re-assignment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 2. Re-assign Rider Dialog */}
      <Dialog open={riderModalOpen} onOpenChange={setRiderModalOpen}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-zinc-900 flex items-center gap-2">
              <Truck className="size-4 text-blue-600" />
              <span>Manually Re-assign Delivery Pilot</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Dispatch a verified pilot for pickup or doorstep delivery in {order.city}.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <Label className="text-xs font-bold text-zinc-700">Choose Active Rider</Label>
            <Select value={selectedRiderId} onValueChange={setSelectedRiderId}>
              <SelectTrigger className="h-10 text-xs bg-zinc-50 border-zinc-200">
                <SelectValue placeholder="Select available rider" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="rdr-auto">Smart Auto-Dispatch (Proximity Match)</SelectItem>
                {availableRiders.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.name} ({r.city} • {r.vehicle}) • {r.live}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setRiderModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={!selectedRiderId || assignRiderMutation.isPending}
              onClick={() =>
                assignRiderMutation.mutate({ orderId: order.id, riderId: selectedRiderId })
              }
              className="bg-blue-600 hover:bg-blue-700 text-white font-bold"
            >
              Dispatch Pilot
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 3. Change Order Status Dialog */}
      <Dialog open={statusModalOpen} onOpenChange={setStatusModalOpen}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-zinc-900 flex items-center gap-2">
              <RefreshCw className="size-4 text-emerald-600" />
              <span>Change / Recover Order Status</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Move order #{order.id} (Current: <strong>{currentStatus}</strong>) to any stage and sync Customer, Store &amp; Captain apps live.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <div>
              <Label className="text-xs font-bold text-zinc-700">Target Lifecycle Stage</Label>
              <Select value={targetStatus} onValueChange={setTargetStatus}>
                <SelectTrigger className="mt-1 h-10 text-xs bg-zinc-50 border-zinc-200">
                  <SelectValue placeholder="Select target status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="pending_partner_acceptance">Pending Partner Acceptance</SelectItem>
                  <SelectItem value="partner_accepted">Accepted by Partner Store</SelectItem>
                  <SelectItem value="pickup_rider_assigned">Pickup Rider Assigned</SelectItem>
                  <SelectItem value="picked_up">Picked Up from Customer</SelectItem>
                  <SelectItem value="at_partner">Reached Store (Awaiting Handover)</SelectItem>
                  <SelectItem value="store_drop_confirmed">Store Handover Confirmed</SelectItem>
                  <SelectItem value="processing">In Laundry Processing / Ironing</SelectItem>
                  <SelectItem value="ready_for_delivery">Ready for Delivery (Dispatch Code)</SelectItem>
                  <SelectItem value="out_for_delivery">Out for Delivery (Delivery OTP Phase)</SelectItem>
                  <SelectItem value="delivery_otp_pending">Delivery OTP Pending (At Doorstep)</SelectItem>
                  <SelectItem value="delivered">Delivered to Customer (Completed)</SelectItem>
                  <SelectItem value="cancelled">Cancelled</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-xs font-bold text-zinc-700">Admin Override Reason (Optional)</Label>
              <Input
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                placeholder="e.g. Order stuck on Dispatch Code — restore to Out for Delivery"
                className="mt-1 text-xs bg-zinc-50 border-zinc-200"
              />
            </div>

            {targetStatus === "delivered" &&
              !(fin?.paymentReceived ?? data?.paymentReceived ?? order.paymentReceived) &&
              !isCancelled && (
                <CodDeliveryPaymentFields
                  checked={statusMarkPaid}
                  onCheckedChange={setStatusMarkPaid}
                  paymentMethod={statusPayMethod}
                  onPaymentMethodChange={setStatusPayMethod}
                  collectedBy={statusCollectedBy}
                  onCollectedByChange={setStatusCollectedBy}
                  amountText={order.total}
                />
              )}
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setStatusModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={statusMutation.isPending}
              onClick={() => {
                const unpaid = !(fin?.paymentReceived ?? data?.paymentReceived ?? order.paymentReceived);
                statusMutation.mutate({
                  orderId: order.id,
                  status: targetStatus,
                  ...(statusReason.trim() ? { reason: statusReason.trim() } : {}),
                  ...(targetStatus === "delivered" && unpaid
                    ? {
                        paymentOptions: {
                          markPaymentPaid: statusMarkPaid,
                          ...(statusMarkPaid ? { paymentMethod: statusPayMethod, collectedBy: statusCollectedBy } : {}),
                        },
                      }
                    : {}),
                });
              }}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
            >
              {statusMutation.isPending ? "Updating..." : "Confirm Status Change"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 4. Cancel Order Dialog */}
      <Dialog open={cancelModalOpen} onOpenChange={setCancelModalOpen}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-rose-700 flex items-center gap-2">
              <XCircle className="size-4 text-rose-600" />
              <span>Cancel Order #{order.id}</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              This action will terminate in-flight logistics and initiate a customer refund.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <Label className="text-xs font-bold text-zinc-700">Cancellation Reason</Label>
            <Input
              value={cancelReasonText}
              onChange={(e) => setCancelReasonText(e.target.value)}
              placeholder="e.g. Customer requested, store closed, or SLA timeout"
              className="text-xs bg-zinc-50 border-zinc-200"
            />
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setCancelModalOpen(false)}>
              Keep Active
            </Button>
            <Button
              size="sm"
              disabled={!cancelReasonText.trim() || cancelMutation.isPending}
              onClick={() =>
                cancelMutation.mutate({ orderId: order.id, reason: cancelReasonText.trim() })
              }
              className="bg-rose-600 hover:bg-rose-700 text-white font-bold"
            >
              Cancel Order &amp; Refund
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 5. Invoice Preview Modal */}
      <Dialog open={invoicePreviewOpen} onOpenChange={setInvoicePreviewOpen}>
        <DialogContent className="max-w-4xl h-[85vh] p-0 flex flex-col overflow-hidden rounded-2xl border border-zinc-300 shadow-2xl">
          <DialogHeader className="p-4 border-b border-zinc-200 bg-zinc-50/80 flex flex-row items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex size-7 items-center justify-center rounded-lg bg-indigo-600 text-white">
                <FileText className="size-4" />
              </div>
              <div>
                <DialogTitle className="text-sm font-black text-zinc-900">
                  Tax Invoice Preview — #{order.id}
                </DialogTitle>
                <p className="text-[11px] text-zinc-500 font-medium">
                  Official 3-page Tax Invoice &amp; Customer/Store Breakdown
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 pr-6">
              <Button
                size="sm"
                variant="outline"
                className="h-8 rounded-lg text-xs font-bold"
                onClick={handleDownloadInvoice}
                disabled={downloadingInvoice}
              >
                <Download className="mr-1.5 size-3.5" />
                <span>Download PDF</span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-8 rounded-lg text-xs font-bold"
                onClick={() => viewOrderInvoicePdf(order.id)}
              >
                <ExternalLink className="mr-1.5 size-3.5" />
                <span>Open in Tab</span>
              </Button>
            </div>
          </DialogHeader>
          <div className="flex-1 w-full bg-zinc-100 relative">
            {invoicePdfUrl ? (
              <iframe
                src={invoicePdfUrl}
                title={`Tax Invoice ${order.id}`}
                className="w-full h-full border-0"
              />
            ) : (
              <div className="flex items-center justify-center h-full">
                <Loader2 className="size-8 animate-spin text-zinc-400" />
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <MarkOrderPaymentDialog
        order={
          markPaidModalOpen
            ? {
                id: order.id,
                total: order.total,
                rider: rider1?.name || order.rider,
                ...(fin ? { financials: fin } : {}),
              }
            : null
        }
        onClose={() => setMarkPaidModalOpen(false)}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
          queryClient.invalidateQueries({ queryKey: ["admin", "orders", order.id] });
          queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
          queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
        }}
      />
    </div>
  );
}

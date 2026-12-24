import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Headphones,
  HelpCircle,
  Loader2,
  MapPin,
  Maximize2,
  MessageCircle,
  Minimize2,
  Navigation,
  Package,
  Phone,
  Receipt,
  RotateCcw,
  ShieldCheck,
  Star,
  Truck,
  X,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { apiGetJson } from "@/api/core/transport";
import { fetchBanners, type Banner } from "@/api/customer/services/banner-service";
import { ZomatoRatingBadge } from "@/components/common/ZomatoRatingBadge";
import { useCustomerOrderRealtime } from "@/shared/hooks/use-customer-realtime";
import { GoogleMapView, type MapPoint } from "@/shared/ui/google-map";
import { LiveDeliveryMap } from "@/components/map/LiveDeliveryMap";
import { playOrderBellNotificationSound } from "@/lib/order-success-sound";

import { TrackingSkeleton } from "@/components/order/OrderSkeleton";
import {
  CANCEL_REASONS,
  cancelOrderWithReason,
  fetchActiveOrders,
  fetchMyOrders,
  fetchOrderDetail,
  fetchTracking,
  toTracking,
  updateOrderDeliveryPreferences,
  type OrderDetail,
  type TrackingData,
} from "@/api/customer/order-api";
import { CustomerDefectConsentCard } from "@/components/orders/CustomerDefectConsentCard";
import { fetchOrderDefects } from "@/api/customer/defect-api";
import { downloadOrderInvoicePdfBlob } from "@/api/customer/invoice-api";
import { useAuthGuard } from "@/hooks/useAuthGuard";
import { formatOrderTime } from "@/shared/utils/order-mappers";
import { ScratchCard } from "@/components/rewards/ScratchCard";
import { RedeemPointsModal } from "@/components/rewards/RedeemPointsModal";
import {
  fetchLoyaltyDashboard,
  fetchOrderScratchCard,
  scratchLoyaltyCard,
  type LoyaltyScratchCard,
} from "@/api/customer/loyalty-api";

export const Route = createFileRoute("/track/$orderId")({
  head: () => ({
    meta: [
      { title: "Live Order Tracking — Follow Your QuickPress Laundry" },
      {
        name: "description",
        content:
          "Track your QuickPress laundry live: rider location, pickup status, cleaning progress, quality check and delivery ETA in real time.",
      },
      { property: "og:title", content: "Live Order Tracking — Follow Your QuickPress Laundry" },
      {
        property: "og:description",
        content:
          "Live rider ETA, pickup, cleaning and delivery milestones for your QuickPress laundry order.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: TrackOrderScreen,
});

function LiveOrderSlaTracker({ detail }: { detail: any }) {
  const status = (detail?.status || "").toLowerCase();
  const isOwnFleet = Boolean(detail?.usesOwnRiders || detail?.deliveryFleetMode === "partner_own_fleet");
  const isPartnerPending = ["placed", "pending_partner_acceptance", "new", "order_created"].includes(status);
  const isRiderPending =
    !isOwnFleet &&
    ["partner_accepted", "rider_searching", "pickup_rider_assigned", "rider_assigned"].includes(status) &&
    (!detail?.rider?.name ||
      detail?.rider?.name === "Rider not assigned yet" ||
      detail?.rider?.name === "Assigning rider" ||
      !detail?.rider?.assigned);
  const isCancelled = status === "cancelled" || status === "no_rider_found" || status === "expired";

  const [remaining, setRemaining] = useState<number>(0);

  useEffect(() => {
    if (!isPartnerPending && !isRiderPending) return;

    const computeDiff = () => {
      const now = Date.now();
      if (isPartnerPending) {
        const rawPlaced = detail?.placedAt || detail?.createdAt;
        const parsedBase = rawPlaced ? new Date(rawPlaced).getTime() : now;
        const base = Number.isFinite(parsedBase) ? parsedBase : now;
        const rawDeadline = detail?.partnerAcceptDeadline;
        const parsedDeadline = rawDeadline ? new Date(rawDeadline).getTime() : NaN;
        const target = Number.isFinite(parsedDeadline) ? parsedDeadline : base + 2 * 60 * 1000;
        const diff = Math.floor((target - now) / 1000);
        return Number.isFinite(diff) ? Math.max(0, diff) : 0;
      }
      if (isRiderPending) {
        const rawBase = detail?.partnerAcceptedAt || detail?.riderDispatchStartedAt || detail?.updatedAt;
        const parsedBase = rawBase ? new Date(rawBase).getTime() : now;
        const base = Number.isFinite(parsedBase) ? parsedBase : now;
        const rawDeadline = detail?.riderAcceptDeadline;
        const parsedDeadline = rawDeadline ? new Date(rawDeadline).getTime() : NaN;
        const target = Number.isFinite(parsedDeadline) ? parsedDeadline : base + 2 * 60 * 1000;
        const diff = Math.floor((target - now) / 1000);
        return Number.isFinite(diff) ? Math.max(0, diff) : 0;
      }
      return 0;
    };

    setRemaining(computeDiff());
    const interval = setInterval(() => {
      setRemaining(computeDiff());
    }, 1000);

    return () => clearInterval(interval);
  }, [
    detail?.placedAt,
    detail?.createdAt,
    detail?.partnerAcceptDeadline,
    detail?.partnerAcceptedAt,
    detail?.riderDispatchStartedAt,
    detail?.updatedAt,
    detail?.riderAcceptDeadline,
    isPartnerPending,
    isRiderPending,
  ]);

  if (isCancelled) {
    const reason = detail?.cancellationReason || detail?.cancelledReason || "";
    const isSlaBreach =
      reason.toLowerCase().includes("sla") ||
      reason.toLowerCase().includes("auto-cancelled") ||
      detail?.autoCancelled;
    if (isSlaBreach) {
      return (
        <div className="mt-4 rounded-3xl border-2 border-rose-500/40 bg-rose-500/10 p-5 shadow-xs">
          <div className="flex items-center gap-2.5">
            <span className="flex size-7 items-center justify-center rounded-xl bg-rose-600 text-white font-black text-xs shrink-0">
              ✕
            </span>
            <p className="text-xs font-black text-rose-950 dark:text-rose-200">
              Order Auto-Cancelled (SLA Guarantee)
            </p>
          </div>
          <p className="mt-2 text-xs text-rose-800 dark:text-rose-300 leading-relaxed font-medium">
            {reason || "The response SLA window for this order expired, so it was automatically cancelled."}
          </p>
          <div className="mt-3.5 rounded-2xl bg-white/90 dark:bg-zinc-900/90 p-3 text-[11.5px] font-bold text-emerald-800 dark:text-emerald-300 border border-emerald-300/60 flex items-center gap-2">
            
            <span>Full refund has been credited back to your QuickPress Wallet / Payment method.</span>
          </div>
        </div>
      );
    }
    return null;
  }

  if (isPartnerPending) {
    const rawVal = Number(remaining);
    const safeRemaining = Number.isFinite(rawVal) && rawVal > 0 ? Math.floor(rawVal) : 0;
    const mins = Math.max(0, Math.floor(safeRemaining / 60));
    const secs = Math.max(0, safeRemaining % 60);
    const formatted = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    const isUrgent = safeRemaining <= 60;

    return (
      <div
        className={`mt-4 rounded-3xl border p-4.5 transition-all shadow-xs ${isUrgent
            ? "border-rose-400/90 bg-rose-500/10 ring-1 ring-rose-400"
            : "border-amber-400/80 bg-amber-500/10"
          }`}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className={`size-4.5 ${isUrgent ? "text-rose-600" : "text-amber-600"}`} />
            <span className="text-xs font-black tracking-wide text-amber-950 dark:text-amber-100">
              Store Acceptance Guarantee
            </span>
          </div>
          <span
            className={`font-mono text-xs font-black rounded-xl px-2.5 py-1 ${isUrgent ? "bg-rose-600 text-white" : "bg-amber-600 text-white"
              }`}
          >
            {formatted}
          </span>
        </div>
        <p className="mt-2 text-[11.5px] font-medium text-amber-900/85 dark:text-amber-200/85 leading-relaxed">
          Store is reviewing your laundry items. If not accepted within 3 minutes, it will be automatically cancelled and refunded immediately.
        </p>
      </div>
    );
  }

  if (isRiderPending) {
    const rawVal = Number(remaining);
    const safeRemaining = Number.isFinite(rawVal) && rawVal > 0 ? Math.floor(rawVal) : 0;
    const mins = Math.max(0, Math.floor(safeRemaining / 60));
    const secs = Math.max(0, safeRemaining % 60);
    const formatted = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    const isUrgent = safeRemaining <= 30;

    return (
      <div
        className={`mt-4 rounded-3xl border p-4.5 transition-all shadow-xs ${isUrgent
            ? "border-rose-400/90 bg-rose-500/10 ring-1 ring-rose-400"
            : "border-sky-400/80 bg-sky-500/10"
          }`}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className={`size-4.5 ${isUrgent ? "text-rose-600" : "text-sky-600"}`} />
            <span className="text-xs font-black tracking-wide text-sky-950 dark:text-sky-100">
              Delivery Captain Dispatch Window
            </span>
          </div>
          <span
            className={`font-mono text-xs font-black rounded-xl px-2.5 py-1 ${isUrgent ? "bg-rose-600 text-white" : "bg-sky-600 text-white"
              }`}
          >
            {formatted}
          </span>
        </div>
        <p className="mt-2 text-[11.5px] font-medium text-sky-900/85 dark:text-sky-200/85 leading-relaxed">
          Store accepted! Finding the nearest available delivery captain. If not confirmed within 2 minutes, order is automatically cancelled & refunded.
        </p>
      </div>
    );
  }

  return null;
}

function TrackOrderScreen() {
  useAuthGuard();
  const { orderId } = Route.useParams();
  const navigate = useNavigate();
  const [tracking, setTracking] = useState<TrackingData | null>(null);
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [eta, setEta] = useState(0);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState<string>(CANCEL_REASONS[0]);
  const [cancelling, setCancelling] = useState(false);
  const [mapViewMode, setMapViewMode] = useState<"default" | "expanded" | "minimized">("default");
  const [trackingBanners, setTrackingBanners] = useState<Banner[]>([]);
  const [adDismissed, setAdDismissed] = useState(false);
  const [selectedInstructions, setSelectedInstructions] = useState<string[]>([]);
  const [selectedTip, setSelectedTip] = useState<number>(0);
  const [savingPref, setSavingPref] = useState(false);
  const [activeOrders, setActiveOrders] = useState<OrderDetail[]>([]);
  const [siblingOrders, setSiblingOrders] = useState<OrderDetail[]>([]);
  const [deviceLocation, setDeviceLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [polledRiderLoc, setPolledRiderLoc] = useState<{
    lat: number;
    lng: number;
    heading?: number;
    speed?: number;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [orderCard, setOrderCard] = useState<LoyaltyScratchCard | null>(null);
  const [plusSavingsBanner, setPlusSavingsBanner] = useState<string | null>(null);
  const [pointsPerRupee, setPointsPerRupee] = useState(10);
  const [availablePoints, setAvailablePoints] = useState(0);
  const [isRedeemOpen, setIsRedeemOpen] = useState(false);

  // Load post-order scratch card & loyalty balance
  useEffect(() => {
    let alive = true;
    void fetchOrderScratchCard(orderId)
      .then((res) => {
        if (!alive) return;
        if (res.card) setOrderCard(res.card);
        if (res.plusSavingsBanner) setPlusSavingsBanner(res.plusSavingsBanner);
        if (res.pointsPerRupee) setPointsPerRupee(res.pointsPerRupee);
      })
      .catch(() => {});
    void fetchLoyaltyDashboard()
      .then((dash) => {
        if (!alive) return;
        setAvailablePoints(dash.pointsBalance || 0);
        if (dash.pointsPerRupee) setPointsPerRupee(dash.pointsPerRupee);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [orderId]);

  const handleScratchOrderCard = async () => {
    if (!orderCard) return;
    try {
      const res = await scratchLoyaltyCard(orderCard.id);
      if (res.ok) {
        setOrderCard(res.card);
        setAvailablePoints(res.totalPointsBalance);
        toast.success(
          `Won ${res.pointsAwarded} Loyalty Points (₹${res.worthRupees.toFixed(2)})`,
          {
            description: res.unlockedForRedemption
              ? "Ready to convert into real Wallet Cash."
              : "Unlocks for Wallet Cash conversion once your order is delivered.",
          },
        );
      }
    } catch (err: any) {
      toast.error(err?.message || "Could not reveal scratch card.");
    }
  };

  // Capture real-time customer GPS location for live map if address coordinates are missing
  useEffect(() => {
    void fetchBanners()
      .then((res) => {
        if (Array.isArray(res) && res.length > 0) {
          setTrackingBanners(res);
        }
      })
      .catch(() => {});

    if (typeof navigator !== "undefined" && "geolocation" in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setDeviceLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        },
        () => { },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
      );
    }
  }, []);

  // Polling fallback to keep rider location updated even if WebSocket is disconnected
  useEffect(() => {
    const riderId = detail?.rider?.id;
    const status = (detail?.status || "").toLowerCase();
    const isActivePhase = [
      "pickup_rider_assigned",
      "rider_assigned",
      "pickup_rider_accepted",
      "rider_accepted",
      "picked_up",
      "in_transit_store",
      "delivery_rider_assigned",
      "delivery_rider_accepted",
      "out_for_delivery",
    ].includes(status);

    if (!riderId || !isActivePhase) return;

    let alive = true;
    const fetchLoc = async () => {
      try {
        const data = await apiGetJson<any>(`/api/maps/live/rider/${riderId}`);
        if (alive && data && data.latitude && data.longitude) {
          setPolledRiderLoc({
            lat: Number(data.latitude),
            lng: Number(data.longitude),
            ...(data.heading !== undefined ? { heading: Number(data.heading) } : {}),
            ...(data.speedKmph !== undefined ? { speed: Number(data.speedKmph) } : {}),
          });
          if (data.etaMinutes !== undefined && data.etaMinutes !== null && !Number.isNaN(Number(data.etaMinutes))) {
            setEta(Math.max(0, Math.round(Number(data.etaMinutes))));
          }
        }
      } catch {
        // Silently ignore background poll errors
      }
    };

    void fetchLoc();
    const timer = setInterval(fetchLoc, 5000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [detail?.rider?.id, detail?.status]);

  /* GET /api/orders/{id} + /tracking — initial/realtime fetch + 20s fallback poll while active */
  const isTerminalStatus = ["delivered", "completed", "cancelled", "canceled", "refunded", "no_rider_found", "expired"].includes(
    (detail?.status || "").toLowerCase(),
  );

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();

    const load = async (initial: boolean) => {
      if (initial) setLoading(true);
      try {
        const next = await fetchOrderDetail(orderId, { signal: controller.signal, forceRefresh: !initial });
        if (!alive) return;
        if (!next.garmentDefects || next.garmentDefects.length === 0) {
          try {
            const defs = await fetchOrderDefects(orderId);
            if (defs && defs.length > 0 && alive) {
              next.garmentDefects = defs;
              next.hasDefectsReported = true;
            }
          } catch { }
        }
        setDetail(next);
        if (Array.isArray(next.deliveryInstructions)) {
          setSelectedInstructions(next.deliveryInstructions);
        }
        if (typeof next.tipAmount === "number") {
          setSelectedTip(next.tipAmount);
        }
        const live = toTracking(next as any);
        setTracking(live);
        setEta(live.etaMinutes);
        setError(null);
      } catch (err: any) {
        if (alive && initial) {
          setError(err?.message || "Order not found in database. Check your order number or place a new order.");
          fetchActiveOrders({ signal: controller.signal })
            .then((actives) => {
              if (alive && actives.length > 0) setActiveOrders(actives);
            })
            .catch(() => { });
        }
      } finally {
        if (alive && initial) {
          setLoading(false);
        }
      }
    };

    void load(true);
    return () => {
      alive = false;
      controller.abort();
    };
  }, [orderId, reloadKey]);

  const siblingIdsKey = (detail?.siblingOrderIds || []).join(",");
  useEffect(() => {
    const ids = detail?.siblingOrderIds || [];
    if (ids.length <= 1) {
      setSiblingOrders([]);
      return;
    }
    let alive = true;
    void Promise.all(
      ids.map((id) => fetchOrderDetail(id).catch(() => null)),
    ).then((loaded) => {
      if (!alive) return;
      const valid = loaded.filter((o): o is OrderDetail => Boolean(o));
      if (valid.length > 1) setSiblingOrders(valid);
    });
    return () => {
      alive = false;
    };
  }, [siblingIdsKey]);

  useEffect(() => {
    if (isTerminalStatus) return;
    const timer = window.setInterval(() => {
      void fetchOrderDetail(orderId, { forceRefresh: true })
        .then((next) => {
          setDetail(next);
          const liveState = toTracking(next as any);
          setTracking(liveState);
          setEta(liveState.etaMinutes);
          setError(null);
        })
        .catch(() => undefined);
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [orderId, isTerminalStatus]);

  /* Sprint 5.5 — Socket.IO push. Order lifecycle events refresh the timeline
     instantly; the 20s poll above stays as an offline/fallback safety net. */
  const orderCode = (detail as any)?.code || (detail as any)?.orderCode || "";
  const customerId = (detail as any)?.customer?.id || (detail as any)?.customerId || "";
  const live = useCustomerOrderRealtime(orderId, customerId, orderCode);
  useEffect(() => {
    if (live.etaMinutes !== null) setEta(live.etaMinutes);
  }, [live.etaMinutes]);

  useEffect(() => {
    if (!live.lastEvent) return;
    if (live.etaMinutes !== null) setEta(live.etaMinutes);
    playOrderBellNotificationSound();
    setReloadKey((key) => key + 1);
  }, [live.lastEvent]);

  const steps = detail?.timeline ?? tracking?.steps ?? [];
  const stageIndex = detail?.stageIndex ?? tracking?.stageIndex ?? 0;
  const cancelled = detail?.cancelled ?? (detail?.status === "cancelled" || (detail?.status as string) === "refund_pending" || (detail?.status as string) === "refunded") ?? false;
  const cancellable = detail?.cancellable ?? false;

  useEffect(() => {
    if ((!cancellable || cancelled) && cancelOpen) {
      setCancelOpen(false);
    }
  }, [cancellable, cancelled, cancelOpen]);

  const progress = useMemo(
    () => (steps.length ? ((stageIndex + 1) / steps.length) * 100 : 0),
    [steps.length, stageIndex],
  );

  const current = steps[Math.min(stageIndex, Math.max(steps.length - 1, 0))];

  /** POST /api/orders/{id}/cancel — reason is mandatory. */
  const doCancel = async () => {
    setCancelling(true);
    try {
      const next = await cancelOrderWithReason(orderId, cancelReason);
      setDetail(next);
      setCancelOpen(false);
    } catch (err: any) {
      const msg = String(err?.message || err?.detail || "");
      setCancelOpen(false);
      setReloadKey((k) => k + 1);
      setError(
        msg.toLowerCase().includes("picked up")
          ? "Order has already been picked up and can no longer be cancelled."
          : msg || "Cancellation failed. Please try again."
      );
    } finally {
      setCancelling(false);
    }
  };

  const toggleDeliveryInstruction = async (label: string) => {
    if (cancelled || savingPref) return;
    const prev = selectedInstructions;
    const next = prev.includes(label)
      ? prev.filter((x) => x !== label)
      : [...prev, label];
    setSelectedInstructions(next);
    setSavingPref(true);
    try {
      await updateOrderDeliveryPreferences(orderId, { deliveryInstructions: next });
      toast.success("Delivery instructions updated");
    } catch {
      setSelectedInstructions(prev);
      toast.error("Couldn't save instruction. Please try again.");
    } finally {
      setSavingPref(false);
    }
  };

  const selectCaptainTip = async (amount: number) => {
    if (cancelled || savingPref) return;
    const prev = selectedTip;
    const next = prev === amount ? 0 : amount;
    setSelectedTip(next);
    setSavingPref(true);
    try {
      await updateOrderDeliveryPreferences(orderId, { tipAmount: next });
      toast.success(next > 0 ? `₹${next} captain tip added` : "Tip removed");
    } catch {
      setSelectedTip(prev);
      toast.error("Couldn't update tip. Please try again.");
    } finally {
      setSavingPref(false);
    }
  };

  return (
    <main className="relative min-h-screen overflow-x-hidden bg-[#f4f6f8] dark:bg-zinc-950 scroll-smooth">
      <div className="relative mx-auto w-full max-w-md">
        {/* Blinkit Signature Dark Green Sticky Header */}
        <header
          className={`sticky top-0 z-30 mx-auto w-full max-w-md px-4 pb-4 pt-[max(0.875rem,calc(env(safe-area-inset-top,0px)+0.5rem))] text-white transition-colors ${
            cancelled ? "bg-rose-700" : "bg-[#0c831f]"
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              aria-label="Go back"
              onClick={() => {
                if (window.history.length > 1) {
                  window.history.back();
                } else {
                  navigate({ to: "/home" });
                }
              }}
              className="flex size-9 shrink-0 items-center justify-center rounded-full border border-white/25 bg-white/15 text-white transition-colors hover:bg-white/25 active:scale-[0.94]"
            >
              <ArrowLeft className="size-4.5" />
            </button>
            <button
              type="button"
              onClick={() => void navigate({ to: "/help" })}
              className="flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-white/30 bg-white/15 px-3 text-xs font-bold text-white transition-colors hover:bg-white/25"
            >
              <HelpCircle className="size-3.5" />
              <span>Help</span>
            </button>
          </div>

          <div className="mt-2.5 text-center">
            <p className="truncate text-xs font-semibold text-white/90">
              Order #{detail?.code || orderId} · {cancelled ? "Order Cancelled" : (current?.label || "Processing")}
            </p>
            <h1 key={cancelled ? "cancelled" : eta} className="mt-0.5 text-[22px] font-extrabold tracking-tight text-white">
              {cancelled
                ? "Order Cancelled"
                : detail?.status === "delivered"
                  ? "Order Delivered"
                  : eta > 0
                    ? `Arriving in ${eta} min`
                    : (current?.label || "Tracking live")}
            </h1>
            <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold text-white">
              <span className={`size-1.5 rounded-full ${cancelled ? "bg-rose-200" : "bg-emerald-300"}`} />
              <span className="truncate max-w-[260px]">
                {cancelled
                  ? ((detail as any)?.cancellationReason || detail?.cancelledReason || "Refund processed")
                  : (tracking?.liveNote || "On time · Live updates active")}
              </span>
            </div>
          </div>

          <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/20">
            <div
              className="h-full bg-white transition-all duration-700 ease-out"
              style={{ width: cancelled ? "100%" : `${progress}%` }}
            />
          </div>
        </header>

        {error || (!loading && !detail) ? (
          <div className="px-5 pt-6">
            <div className="card-soft border border-border px-5 py-10 text-center">
              <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
                <XCircle className="size-6" />
              </span>
              <p className="mt-4 text-base font-black text-foreground">Order #{orderId} Not Found</p>
              <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                Database me is order number ka koi record nahi mila. Kripya naya order place karein ya number check karein.
              </p>
              <div className="mt-6 flex flex-col gap-2.5">
                {activeOrders.length > 0 && activeOrders[0] ? (
                  <div className="rounded-2xl border border-primary/30 bg-primary/5 p-4 text-left">
                    <p className="text-[11px] font-black uppercase tracking-wider text-primary">
                      Active Order Found
                    </p>
                    <p className="mt-1 text-xs text-foreground">
                      Aapka ek active order chal raha hai: <strong>#{activeOrders[0]?.code || activeOrders[0]?.id}</strong> ({activeOrders[0]?.statusLabel})
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        const targetId = activeOrders[0]?.id || activeOrders[0]?.code;
                        if (targetId) {
                          navigate({
                            to: "/track/$orderId",
                            params: { orderId: targetId },
                          });
                        }
                      }}
                      className="mt-3 w-full rounded-xl bg-primary py-2.5 text-center text-xs font-bold text-primary-foreground shadow-sm hover:brightness-105 active:scale-[0.98]"
                    >
                      Track Order #{activeOrders[0]?.code || activeOrders[0]?.id} ➔
                    </button>
                  </div>
                ) : null}
                <button
                  type="button"
                  onClick={() => setReloadKey((key) => key + 1)}
                  className="rounded-2xl border border-border bg-card px-6 py-3 text-xs font-bold text-foreground transition-all hover:bg-accent active:scale-[0.97]"
                >
                  Retry Search ↻
                </button>
                <button
                  type="button"
                  onClick={() => navigate({ to: "/home" })}
                  className="rounded-full bg-gradient-to-r from-brand-green to-primary px-6 py-3.5 text-sm font-black tracking-tight text-background shadow-cta transition-transform duration-300 active:scale-[0.96]"
                >
                  Go to Home & Place Order ➔
                </button>
              </div>
            </div>
          </div>
        ) : loading && !detail ? (
          <>
            <TrackingSkeleton />
          </>
        ) : tracking ? (
          <div className="pb-28">
            {siblingOrders.length > 1 && (
              <div className="border-b border-border bg-white px-3.5 py-2.5">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500 mb-2">
                  Split Checkout · {siblingOrders.length} Store Orders
                </p>
                <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                  {siblingOrders.map((sib, idx) => {
                    const isCurrent = sib.id === detail?.id || sib.code === detail?.code;
                    return (
                      <button
                        key={sib.id}
                        type="button"
                        onClick={() => {
                          if (!isCurrent) {
                            void navigate({
                              to: "/track/$orderId",
                              params: { orderId: sib.id },
                            });
                          }
                        }}
                        className={`shrink-0 rounded-xl border px-3 py-1.5 text-left transition-colors cursor-pointer ${
                          isCurrent
                            ? "border-[#059669] bg-emerald-50 text-emerald-950"
                            : "border-zinc-200 bg-zinc-50/70 text-zinc-700 hover:bg-zinc-100"
                        }`}
                      >
                        <p className="text-[11px] font-extrabold leading-tight truncate max-w-[150px]">
                          {idx + 1}. {sib.partner?.name || "Store"}
                        </p>
                        <p className="text-[10px] font-semibold text-zinc-500 mt-0.5 tabular-nums">
                          #{sib.code || sib.id} · ₹{sib.totals?.grandTotal ?? 0}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {/* Edge-to-Edge Live Blinkit-Style Map (Expand / Compact / Minimize) */}
            {mapViewMode !== "minimized" ? (
              <section className="relative border-b border-border bg-muted">
                <div className={`relative transition-all duration-300 ${mapViewMode === "expanded" ? "h-[340px]" : "h-56"}`}>
                  {(() => {
                    const riderLat = live?.riderLocation?.lat ?? polledRiderLoc?.lat ?? Number((detail as any)?.riderLocation?.lat ?? (detail as any)?.riderLocation?.latitude ?? (detail?.rider as any)?.location?.latitude ?? (detail?.rider as any)?.latitude);
                    const riderLng = live?.riderLocation?.lng ?? polledRiderLoc?.lng ?? Number((detail as any)?.riderLocation?.lng ?? (detail as any)?.riderLocation?.longitude ?? (detail?.rider as any)?.location?.longitude ?? (detail?.rider as any)?.longitude);
                    const hasRiderLocation = Boolean(riderLat && riderLng && !isNaN(riderLat) && !isNaN(riderLng));

                    const partnerLat = Number((detail?.partner as any)?.latitude ?? (detail?.partner as any)?.lat ?? (detail?.partner as any)?.location?.latitude);
                    const partnerLng = Number((detail?.partner as any)?.longitude ?? (detail?.partner as any)?.lng ?? (detail?.partner as any)?.location?.longitude);
                    const hasPartnerLocation = Boolean(partnerLat && partnerLng && !isNaN(partnerLat) && !isNaN(partnerLng));

                    const custLat = Number((detail?.address as any)?.latitude ?? (detail?.address as any)?.lat);
                    const custLng = Number((detail?.address as any)?.longitude ?? (detail?.address as any)?.lng);
                    const hasCustLocation = Boolean(custLat && custLng && !isNaN(custLat) && !isNaN(custLng));

                    const effectiveCustLat = hasCustLocation ? custLat : (deviceLocation?.lat ?? partnerLat ?? 28.5355);
                    const effectiveCustLng = hasCustLocation ? custLng : (deviceLocation?.lng ?? partnerLng ?? 77.3910);

                    const riderHeading = live?.riderLocation?.heading ?? polledRiderLoc?.heading ?? (detail as any)?.riderLocation?.heading ?? (detail?.rider as any)?.heading;

                    const riderCoord = hasRiderLocation
                      ? {
                        lat: riderLat,
                        lng: riderLng,
                        heading: riderHeading,
                        label: "Delivery Captain (Live)",
                      }
                      : null;

                    const partnerCoord = hasPartnerLocation
                      ? { lat: partnerLat, lng: partnerLng, label: (detail?.partner as any)?.name || "QuickPress Store" }
                      : null;

                    const custCoord = {
                      lat: effectiveCustLat,
                      lng: effectiveCustLng,
                      label: "Your Delivery Location",
                      sublabel: (detail?.address as any)?.street || (detail?.address as any)?.line || "Doorstep Delivery",
                    };

                    const rawStatus = (detail?.status || "").toLowerCase();
                    const isHeadingToStore = rawStatus === "picked_up" || rawStatus === "in_transit_store" || rawStatus === "heading_to_store";
                    const isDeliveryPhase = rawStatus.includes("delivery") || stageIndex >= 3;
                    const activeDestination = isHeadingToStore ? (partnerCoord || custCoord) : custCoord;
                    const phaseMode = isDeliveryPhase ? "delivery" : "pickup";

                    return (
                      <LiveDeliveryMap
                        riderLocation={riderCoord}
                        destinationLocation={activeDestination}
                        storeLocation={partnerCoord}
                        phase={phaseMode}
                        heightClassName={mapViewMode === "expanded" ? "h-[340px]" : "h-56"}
                        showControls={false}
                      />
                    );
                  })()}
                </div>

                {/* Floating Expand & Minimize Controls */}
                <div className="pointer-events-auto absolute right-3 top-3 z-10 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setMapViewMode((prev) => (prev === "expanded" ? "default" : "expanded"))
                    }
                    className="flex h-8 items-center gap-1.5 rounded-full border border-zinc-200/80 bg-white/95 px-3 text-[11px] font-bold text-zinc-900 shadow-sm transition-colors hover:bg-white"
                  >
                    {mapViewMode === "expanded" ? (
                      <>
                        <Minimize2 className="size-3.5" />
                        <span>Compact</span>
                      </>
                    ) : (
                      <>
                        <Maximize2 className="size-3.5" />
                        <span>Expand</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMapViewMode("minimized")}
                    className="flex h-8 items-center gap-1.5 rounded-full border border-zinc-200/80 bg-white/95 px-3 text-[11px] font-bold text-zinc-900 shadow-sm transition-colors hover:bg-white"
                  >
                    <Minimize2 className="size-3.5" />
                    <span>Minimize</span>
                  </button>
                </div>
              </section>
            ) : (
              <div className="flex items-center justify-between gap-3 border-b border-border bg-white px-4 py-2.5 dark:bg-zinc-900">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-foreground">Live delivery map hidden</p>
                  <p className="text-[11px] text-muted-foreground">
                    {cancelled ? "Order cancelled" : `${eta} min ETA · Tap to view live route`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMapViewMode("default")}
                  className="shrink-0 rounded-xl border border-[#bbf7d0] bg-[#eefaf0] px-3 py-1.5 text-[11px] font-bold text-[#0c831f]"
                >
                  Show Map
                </button>
              </div>
            )}

            <div className="space-y-3 px-3.5 pt-3">
              {/* Targeted Promo / Ad Banner Slot */}
              {!adDismissed ? (() => {
                const activeAd = trackingBanners[0];
                const adTitle = activeAd?.title || "Save ₹49 on every pickup";
                const adSubtitle = activeAd?.subtitle || "Free express wash & ₹0 delivery with Quick+";
                const adCta = activeAd?.cta || "Explore";
                const adHref = activeAd?.redirectUrl || "/membership";
                return (
                  <div className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3">
                    {activeAd?.image ? (
                      <img
                        src={activeAd.image}
                        alt={adTitle}
                        className="size-12 shrink-0 rounded-xl object-cover border border-border/60"
                      />
                    ) : (
                      <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-[#0c831f] text-sm font-extrabold text-white">
                        Q+
                      </div>
                    )}
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        if (adHref.startsWith("http")) {
                          window.open(adHref, "_blank", "noopener,noreferrer");
                        } else {
                          void navigate({ to: adHref as any });
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          void navigate({ to: (adHref.startsWith("http") ? "/membership" : adHref) as any });
                        }
                      }}
                      className="min-w-0 flex-1 cursor-pointer"
                    >
                      <p className="text-[9.5px] font-bold uppercase tracking-wider text-muted-foreground">
                        {activeAd?.eyebrow || "QuickPress Offer"}
                      </p>
                      <p className="truncate text-[13px] font-bold text-foreground">{adTitle}</p>
                      <p className="truncate text-[11px] text-muted-foreground">{adSubtitle}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (adHref.startsWith("http")) {
                          window.open(adHref, "_blank", "noopener,noreferrer");
                        } else {
                          void navigate({ to: adHref as any });
                        }
                      }}
                      className="shrink-0 rounded-xl border border-[#bbf7d0] bg-[#eefaf0] px-3 py-1.5 text-[11px] font-bold text-[#0c831f]"
                    >
                      {adCta}
                    </button>
                    <button
                      type="button"
                      aria-label="Dismiss promotion"
                      onClick={() => setAdDismissed(true)}
                      className="flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                );
              })() : null}

              {/* Live Order SLA Guarantee Tracker */}
              <LiveOrderSlaTracker detail={detail} />

            {/* Pre-Wash Garment Inspection & Customer Digital Consent */}
            {detail?.garmentDefects && detail.garmentDefects.length > 0 ? (
              <CustomerDefectConsentCard
                orderId={detail.id}
                orderCode={detail.code}
                defects={detail.garmentDefects}
                onDefectUpdated={(updated) => {
                  setDetail((prev) => {
                    if (!prev) return prev;
                    const nextDefects = (prev.garmentDefects || []).map((d) =>
                      d.defect_id === updated.defect_id ? updated : d,
                    );
                    return {
                      ...prev,
                      garmentDefects: nextDefects,
                    };
                  });
                }}
              />
            ) : null}

            {/* Delivery Reassignment Notification Card */}
            {["delivery_reassignment_required", "handover_rider_assigned"].includes(
              (detail?.status || "").toLowerCase()
            ) && (
                <section className="mt-4">
                  <div className="rounded-3xl border-2 border-amber-400 bg-amber-50/90 p-4.5 shadow-sm dark:bg-amber-950/40 dark:border-amber-500">
                    <div className="flex items-center gap-2.5">
                      <span className="flex size-9 items-center justify-center rounded-2xl bg-amber-500 text-white shadow-xs">
                        <Truck className="size-5" />
                      </span>
                      <div>
                        <h4 className="text-xs font-black uppercase tracking-wider text-amber-950 dark:text-amber-200">
                          Delivery Partner Reassigned
                        </h4>
                        <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                          Emergency Handover in Progress
                        </p>
                      </div>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-amber-900/90 dark:text-amber-200/90">
                      Your previous delivery partner encountered a vehicle or emergency issue. A nearby QuickPress Captain has been prioritized to take over custody of your laundry to ensure safe and timely doorstep delivery.
                    </p>
                  </div>
                </section>
              )}

            {/* Real OTP Display Card */}
            {(() => {
              const currentStatus = (detail?.status || "").toLowerCase();
              const isPickupPending =
                [
                  "pending_partner_acceptance",
                  "placed",
                  "partner_accepted",
                  "rider_searching",
                  "pickup_rider_assigned",
                  "rider_assigned",
                  "rider_going_to_pickup",
                  "pickup_rider_accepted",
                  "rider_accepted",
                  "arrived_pickup",
                  "pickup_otp_pending",
                ].includes(currentStatus) && Boolean(detail?.otp?.pickup);
              const isDeliveryPending =
                [
                  "out_for_delivery",
                  "dispatch_otp_verified",
                  "delivery_otp_pending",
                  "arrived_at_customer",
                ].includes(currentStatus) && Boolean(detail?.otp?.delivery);

              if (isPickupPending && detail?.otp?.pickup) {
                return (
                  <section className="mt-6">
                    <div className="relative overflow-hidden rounded-3xl border-2 border-emerald-500/30 bg-gradient-to-br from-emerald-500/10 via-emerald-500/5 to-transparent p-5 shadow-sm">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[13px] font-bold text-foreground">Pickup Verification OTP</p>
                          <p className="text-[11.5px] text-muted-foreground">Share with captain at pickup</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {detail.otp.pickup.split("").map((digit, idx) => (
                            <span
                              key={idx}
                              className="flex h-9.5 w-8.5 items-center justify-center rounded-lg border border-border bg-muted/50 font-mono text-base font-extrabold text-foreground"
                            >
                              {digit}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </section>
                );
              }

              if (isDeliveryPending && detail?.otp?.delivery) {
                return (
                  <section className="mt-6">
                    <div className="relative overflow-hidden rounded-3xl border-2 border-blue-500/30 bg-gradient-to-br from-blue-500/10 via-blue-500/5 to-transparent p-5 shadow-sm">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[13px] font-bold text-foreground">Delivery Verification OTP</p>
                          <p className="text-[11.5px] text-muted-foreground">Share with captain at handover</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {detail.otp.delivery.split("").map((digit, idx) => (
                            <span
                              key={idx}
                              className="flex h-9.5 w-8.5 items-center justify-center rounded-lg border border-border bg-muted/50 font-mono text-base font-extrabold text-foreground"
                            >
                              {digit}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </section>
                );
              }

              return null;
            })()}

            {/* Rider card */}
            <section className="mt-6">
              <SectionHeading title="Your rider" />
              {(() => {
                const rName = detail?.rider?.name || tracking?.rider?.name;
                const isAssigned = Boolean(
                  detail?.rider?.assigned ||
                  (rName &&
                    rName !== "Rider not assigned yet" &&
                    rName !== "Assigning rider" &&
                    rName !== "Assigning" &&
                    !rName.toLowerCase().includes("not assigned") &&
                    !rName.toLowerCase().includes("assigning"))
                );

                if (!isAssigned) {
                  const isOwnFleet = Boolean(detail?.usesOwnRiders || detail?.deliveryFleetMode === "partner_own_fleet");
                  return (
                    <div className="rounded-2xl border border-border bg-card p-3.5">
                      <div className="flex items-center gap-3">
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-border bg-muted text-[#0c831f]">
                          <Navigation className="size-4.5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[13.5px] font-bold text-foreground">
                            {isOwnFleet
                              ? "Store's Own Delivery Fleet"
                              : "Finding nearest delivery captain"}
                          </p>
                          <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                            {isOwnFleet
                              ? `Assigned and fulfilled directly by ${detail?.partner?.name || "the store"}`
                              : "Assigning an available partner rider near pickup · usually 1–3 min"}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                }

                const rawAvatar = detail?.rider?.avatar || (tracking?.rider as any)?.avatar || "";
                const isOwnFleet = Boolean(detail?.usesOwnRiders || detail?.deliveryFleetMode === "partner_own_fleet");
                const assignedRider = {
                  name: rName || (isOwnFleet ? "Store Delivery Staff" : "Delivery Captain"),
                  avatar: rawAvatar,
                  vehicle: detail?.rider?.vehicle || tracking?.rider?.vehicle || (isOwnFleet ? "Store Fleet" : "QuickPress Fleet"),
                  plate: detail?.rider?.plate || tracking?.rider?.plate || "—",
                  rating: Number(detail?.rider?.rating ?? tracking?.rider?.rating ?? 5.0),
                  trips: isOwnFleet
                    ? "Store Delivery Staff"
                    : (detail?.rider?.trips || tracking?.rider?.trips)
                      ? `${detail?.rider?.trips || tracking?.rider?.trips} deliveries`
                      : "Verified Captain",
                  phone: String(detail?.rider?.phone || tracking?.rider?.phone || ""),
                };

                return (
                  <div className="rounded-2xl border border-border bg-card p-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        {assignedRider.avatar ? (
                          <div className="relative size-11 shrink-0 overflow-hidden rounded-full border border-border bg-muted">
                            <img
                              src={assignedRider.avatar}
                              alt={assignedRider.name}
                              className="size-full object-cover"
                              onError={(e) => {
                                (e.currentTarget as HTMLElement).style.display = "none";
                                const fallback = (e.currentTarget.parentElement as HTMLElement)?.querySelector(".avatar-fallback");
                                if (fallback) (fallback as HTMLElement).classList.remove("hidden");
                              }}
                            />
                            <span className="avatar-fallback hidden size-full items-center justify-center bg-muted text-sm font-bold text-foreground">
                              {assignedRider.name.charAt(0)}
                            </span>
                          </div>
                        ) : (
                          <span className="flex size-11 shrink-0 items-center justify-center rounded-full border border-border bg-muted text-sm font-bold text-foreground">
                            {assignedRider.name.charAt(0)}
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-[14px] font-bold text-foreground">
                              {assignedRider.name}
                            </p>
                            <BadgeCheck className="size-3.5 shrink-0 text-[#0c831f]" />
                          </div>
                          <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground">
                            {assignedRider.rating > 0 ? `${assignedRider.rating.toFixed(1)} rating` : "Captain"}{" "}
                            {assignedRider.plate && assignedRider.plate !== "—" ? `· ${assignedRider.plate}` : ""}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <a
                          href={
                            assignedRider.phone
                              ? `https://wa.me/${assignedRider.phone.replace(/\D/g, "")}?text=${encodeURIComponent(
                                `Hi ${assignedRider.name}, I am reaching out regarding my QuickPress Order #${detail?.code || orderId}.`
                              )}`
                              : "#"
                          }
                          target="_blank"
                          rel="noreferrer"
                          aria-label="Message captain"
                          className="flex size-9.5 items-center justify-center rounded-full border border-border bg-background text-foreground transition-colors hover:bg-muted"
                        >
                          <MessageCircle className="size-4" />
                        </a>
                        <a
                          href={assignedRider.phone ? `tel:${assignedRider.phone.replace(/[^0-9+]/g, "")}` : "#"}
                          aria-label="Call captain"
                          className="flex size-9.5 items-center justify-center rounded-full bg-[#0c831f] text-white transition-colors hover:bg-[#096617]"
                        >
                          <Phone className="size-4" />
                        </a>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </section>

            {/* Interactive Blinkit Delivery Instructions & Quick Tip */}
            {!cancelled ? (
              <>
                <section>
                  <div className="rounded-2xl border border-border bg-card p-3.5">
                    <p className="text-[13px] font-bold text-foreground">Delivery instructions</p>
                    <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                      Share quick drop-off notes with your captain
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {[
                        "Avoid ringing bell",
                        "Leave at door",
                        "Drop with security",
                        "Call on arrival",
                      ].map((label) => {
                        const active = selectedInstructions.includes(label);
                        return (
                          <button
                            key={label}
                            type="button"
                            disabled={savingPref}
                            onClick={() => void toggleDeliveryInstruction(label)}
                            className={`rounded-xl border px-3 py-1.5 text-[11.5px] transition-colors ${
                              active
                                ? "border-[#0c831f] bg-[#eefaf0] font-bold text-[#096617]"
                                : "border-border bg-background font-semibold text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </section>

                <section>
                  <div className="rounded-2xl border border-border bg-card p-3.5">
                    <p className="text-[13px] font-bold text-foreground">Tip your delivery captain</p>
                    <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                      100% of your tip goes directly to your captain
                    </p>
                    <div className="mt-2.5 grid grid-cols-4 gap-2">
                      {[10, 20, 30, 50].map((amt) => {
                        const active = selectedTip === amt;
                        return (
                          <button
                            key={amt}
                            type="button"
                            disabled={savingPref}
                            onClick={() => void selectCaptainTip(amt)}
                            className={`h-9 rounded-xl border text-xs font-bold transition-colors ${
                              active
                                ? "border-[#0c831f] bg-[#eefaf0] text-[#096617]"
                                : "border-border bg-background text-foreground hover:border-foreground/30"
                            }`}
                          >
                            ₹{amt}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </section>
              </>
            ) : null}

            {/* Rate & Review Card for Delivered Orders (Navigates to Dedicated Full Page) */}
            {stageIndex >= 3 || detail?.status === "delivered" ? (
              <section className="mt-6">
                <div className="rounded-2xl border border-border bg-card p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-muted text-foreground">
                        <Star className="size-4.5" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13px] font-bold text-foreground">
                          Rate your order
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          Rate {tracking.storeName} &amp; your delivery captain
                        </p>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void navigate({
                        to: "/rate/$orderId",
                        params: { orderId },
                        search: {
                          storeName: tracking.storeName,
                          riderName: detail?.rider?.name || tracking.rider?.name,
                          code: detail?.code || orderId,
                          ...(selectedTip > 0 ? { tipAmount: selectedTip } : {}),
                        },
                      })
                    }
                    className="mt-3.5 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-zinc-950 text-xs font-bold text-white transition-all hover:bg-zinc-800 active:scale-[0.985] dark:bg-white dark:text-zinc-950"
                  >
                    <Star className="size-3.5" />
                    <span>Write a Review</span>
                  </button>
                </div>
              </section>
            ) : null}

            {/* Real Order Details: Items & Laundry Breakdown */}
            {detail?.items && detail.items.length > 0 ? (
              <section className="mt-8">
                <SectionHeading
                  title={`Order items (${detail.items.reduce((s, it) => s + (it.qty || 1), 0)})`}
                />
                <div className="card-soft mt-3 divide-y divide-border border border-border">
                  {detail.items.map((item, idx) => (
                    <div
                      key={item.id ? `${item.id}-${idx}` : `item-${idx}`}
                      className="flex items-center justify-between p-3.5 text-xs"
                    >
                      <div className="min-w-0 flex-1 pr-3">
                        <p className="font-bold text-foreground truncate">{item.name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          Qty: {item.qty} × ₹{item.price}
                        </p>
                      </div>
                      <span className="shrink-0 font-bold text-foreground">
                        ₹{(item.qty || 1) * (item.price || 0)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {/* Real Bill Summary */}
            {detail?.totals ? (
              <section className="mt-6">
                <SectionHeading title="Bill summary" />
                <div className="card-soft mt-3 border border-border p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>Items total</span>
                    <span className="font-semibold text-foreground">₹{detail.totals.itemsTotal ?? 0}</span>
                  </div>
                  {(detail.totals.pickup ?? 0) > 0 ? (
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span>Pickup fee</span>
                      <span className="font-semibold text-foreground">₹{detail.totals.pickup}</span>
                    </div>
                  ) : null}
                  {(detail.totals.delivery ?? 0) > 0 ? (
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span>Delivery fee</span>
                      <span className="font-semibold text-foreground">₹{detail.totals.delivery}</span>
                    </div>
                  ) : null}
                  {(detail.totals.handling ?? 0) > 0 ? (
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span>Handling fee</span>
                      <span className="font-semibold text-foreground">₹{detail.totals.handling}</span>
                    </div>
                  ) : null}
                  {(detail.totals.gst ?? 0) > 0 ? (
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span>Taxes & GST</span>
                      <span className="font-semibold text-foreground">₹{detail.totals.gst}</span>
                    </div>
                  ) : null}
                  {(detail.totals.discount ?? 0) > 0 ? (
                    <div className="flex items-center justify-between text-brand-green font-medium">
                      <span>Discount</span>
                      <span>-₹{detail.totals.discount}</span>
                    </div>
                  ) : null}
                  {(detail.totals as any).couponDiscount && (detail.totals as any).couponDiscount > 0 ? (
                    <div className="flex items-center justify-between text-brand-green font-medium">
                      <span>Coupon discount</span>
                      <span>-₹{(detail.totals as any).couponDiscount}</span>
                    </div>
                  ) : null}

                  <div className="border-t border-border pt-2.5 mt-2 flex items-center justify-between font-black text-sm text-foreground">
                    <span>Total Amount</span>
                    <span className="text-brand-green font-black text-base">₹{detail.totals.grandTotal ?? 0}</span>
                  </div>

                  {detail.payment ? (
                    <div className="mt-2.5 pt-2.5 border-t border-dashed border-border flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-muted-foreground">Payment:</span>
                        <span className="text-xs font-bold text-foreground">{detail.payment.label || "QuickPress"}</span>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider ${detail.payment.paid
                            ? "bg-brand-green/10 text-brand-green border border-brand-green/20"
                            : "bg-amber-500/10 text-amber-600 border border-amber-500/20"
                          }`}
                      >
                        {detail.payment.paid ? "Paid" : "Pay on delivery"}
                      </span>
                    </div>
                  ) : null}

                  {/* Tax Invoice View & Direct PDF Download — available after delivery */}
                  {detail.status !== "cancelled" ? (
                    <div className="mt-3 pt-2.5 border-t border-dashed border-border flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground min-w-0">
                        <FileText className="size-3.5 shrink-0 text-brand-green" />
                        <span className="truncate">Official Tax Invoice</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {(detail.status === "delivered" || detail.status === "completed") ? (
                          <button
                            type="button"
                            onClick={() => {
                              const invKey = detail.code || orderId;
                              void downloadOrderInvoicePdfBlob(invKey, `QuickPress-${invKey}.pdf`)
                                .then(() => toast.success("Invoice PDF downloaded!"))
                                .catch((err) => toast.error(err instanceof Error ? err.message : "Could not download PDF"));
                            }}
                            className="inline-flex items-center gap-1 rounded-xl bg-[#05AC5F] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#048A4C] active:scale-95 transition-all shadow-xs"
                          >
                            <Download className="size-3.5" />
                            <span>PDF</span>
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => {
                            const invKey = detail.code || orderId;
                            void navigate({
                              to: "/invoices/$invoiceId",
                              params: { invoiceId: invKey },
                            });
                          }}
                          className="inline-flex items-center gap-1 rounded-xl bg-brand-green/10 px-3 py-1.5 text-xs font-black text-brand-green hover:bg-brand-green/20 active:scale-95 transition-all shadow-xs"
                        >
                          <Receipt className="size-3.5" />
                          <span>View Bill</span>
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              </section>
            ) : null}



            {/* Post-Order Loyalty Scratch Card OR QuickPress Plus Positive Savings Pill */}
            {orderCard && !cancelled ? (
              <section className="mt-6">
                <div className="flex items-center justify-between gap-2">
                  <SectionHeading title="Order reward" />
                  {availablePoints > 0 && (
                    <button
                      type="button"
                      onClick={() => setIsRedeemOpen(true)}
                      className="text-xs font-bold text-[#059669] hover:underline cursor-pointer"
                    >
                      Convert {availablePoints} pts
                    </button>
                  )}
                </div>
                <div className="mt-3">
                  <ScratchCard
                    reward={orderCard.reward}
                    caption={orderCard.caption}
                    isScratched={orderCard.scratched}
                    unlockedForRedemption={orderCard.unlockedForRedemption}
                    onRevealed={handleScratchOrderCard}
                  />
                </div>
              </section>
            ) : plusSavingsBanner && !cancelled ? (
              <section className="mt-6">
                <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-900 shadow-xs">
                  <BadgeCheck className="size-5 shrink-0 text-emerald-600" />
                  <p className="text-xs font-extrabold tracking-tight">{plusSavingsBanner}</p>
                </div>
              </section>
            ) : null}

            {/* Pickup & Delivery Schedule */}
            {detail?.pickup || detail?.delivery ? (
              <section className="mt-6">
                <SectionHeading title="Scheduled time slots" />
                <div className="card-soft mt-3 grid grid-cols-2 gap-2.5 border border-border p-3.5">
                  <div className="rounded-2xl bg-muted/50 p-3">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Pickup Slot
                    </p>
                    <p className="mt-1 text-xs font-black text-foreground">
                      {detail.pickup?.date || "Today"}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {detail.pickup?.slot || "Standard Slot"}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-muted/50 p-3">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Delivery Est.
                    </p>
                    <p className="mt-1 text-xs font-black text-foreground">
                      {detail.delivery?.date || "Scheduled"}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {detail.delivery?.slot || "Standard Slot"}
                    </p>
                  </div>
                </div>
              </section>
            ) : null}

            {/* Delivery address */}
            <section className="mt-6">
              <SectionHeading title="Delivery address" />
              <div className="card-soft mt-3 flex items-start gap-3 border border-border p-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-muted text-foreground">
                  <MapPin className="size-4" />
                </span>
                <p className="min-w-0 flex-1 text-[11px] leading-relaxed text-muted-foreground">
                  {tracking.address}
                </p>
              </div>
            </section>

            {/* Partner + support */}
            <section className="mt-6 space-y-2.5">
              <div className="card-soft flex items-center gap-3 border border-border p-3">
                <img
                  src={tracking.storeImage}
                  alt={`${tracking.storeName} storefront`}
                  loading="lazy"
                  className="size-12 shrink-0 rounded-2xl object-cover"
                  decoding="async"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-foreground">{tracking.storeName}</p>
                  <p className="text-[11px] text-muted-foreground">Handling your order</p>
                </div>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </div>

              <button
                type="button"
                onClick={() => void navigate({ to: "/help" })}
                className="card-soft flex w-full items-center gap-3 border border-border p-4 text-left transition-all duration-300 hover:border-primary/60 active:scale-[0.985]"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-muted text-foreground">
                  <Headphones className="size-4" />
                </span>
                <p className="min-w-0 flex-1 text-sm font-bold text-foreground">Need help?</p>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </button>

              {cancelled ? (
                <div className="card-soft flex items-center gap-3 border border-border p-4">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
                    <XCircle className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-destructive">Order cancelled</p>
                    {detail?.cancelledReason ? (
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {detail.cancelledReason}
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : cancellable ? (
                <div className="card-soft border border-border p-4">
                  <button
                    type="button"
                    onClick={() => setCancelOpen((open) => !open)}
                    className="flex w-full items-center gap-3 text-left transition-all duration-300 active:scale-[0.985]"
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
                      <XCircle className="size-4" />
                    </span>
                    <p className="min-w-0 flex-1 text-sm font-bold text-destructive">
                      Cancel order
                    </p>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  </button>

                  {cancelOpen ? (
                    <div className="mt-4 border-t border-border pt-4">
                      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                        Why are you cancelling?
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {CANCEL_REASONS.map((reason) => (
                          <button
                            key={reason}
                            type="button"
                            onClick={() => setCancelReason(reason)}
                            aria-pressed={cancelReason === reason}
                            className={`rounded-full px-3 py-2 text-[11px] font-bold tracking-tight transition-all duration-300 active:scale-[0.95] ${cancelReason === reason
                                ? "bg-primary/15 text-brand-dark"
                                : "bg-muted text-muted-foreground hover:text-foreground"
                              }`}
                          >
                            {reason}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => void doCancel()}
                        disabled={cancelling}
                        className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-3xl bg-destructive text-xs font-bold text-background transition-all duration-300 active:scale-[0.97] disabled:opacity-60"
                      >
                        {cancelling ? <Loader2 className="size-4 animate-spin" /> : null}
                        Confirm cancellation
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="card-soft flex items-start gap-3 border border-border p-4">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                    <XCircle className="size-4" />
                  </span>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    This order can no longer be cancelled — your laundry is already with the
                    partner. Contact support for help.
                  </p>
                </div>
              )}

              <div className="card-soft flex items-start gap-3 border border-border p-4">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-brand-dark">
                  <ShieldCheck className="size-4" />
                </span>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  Every QuickPress order is insured under our fabric care guarantee.
                </p>
              </div>
            </section>
            </div>
          </div>
        ) : null}
      </div>

      {/* Sticky bottom bar */}
      {tracking && current ? (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-white/95 dark:bg-zinc-950/95 backdrop-blur-md">
          <div className="mx-auto flex w-full max-w-md items-center justify-between gap-3 px-4 pb-[max(0.875rem,calc(env(safe-area-inset-bottom,0px)+0.5rem))] pt-2.5">
            <div className="min-w-0">
              <p className="truncate text-[13px] font-bold leading-tight text-foreground">
                {cancelled ? "Order Cancelled" : `Arriving in ${eta} min`}
              </p>
              <p className="text-[11px] text-muted-foreground">Order #{detail?.code || orderId}</p>
            </div>
            <Link
              to="/history"
              className="flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-zinc-950 px-4 text-xs font-bold text-white transition-colors hover:bg-zinc-800 dark:bg-white dark:text-zinc-950"
            >
              My Orders
            </Link>
          </div>
        </div>
      ) : null}
      {/* Loyalty Points to Wallet Cash Converter Modal */}
      <RedeemPointsModal
        isOpen={isRedeemOpen}
        onClose={() => setIsRedeemOpen(false)}
        currentPoints={availablePoints}
        pointsPerRupee={pointsPerRupee}
        onRedeemSuccess={(_redeemed, _credited, remainingPoints) => {
          setAvailablePoints(remainingPoints);
        }}
      />
    </main>
  );
}

function SectionHeading({ title }: { title: string }) {
  return <h2 className="text-base font-bold tracking-tight text-foreground">{title}</h2>;
}

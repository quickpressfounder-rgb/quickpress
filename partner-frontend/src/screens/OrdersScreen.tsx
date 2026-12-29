import { useNavigate } from "@tanstack/react-router";
import {
  Bell,
  Check,
  CheckCircle2,
  Eye,
  History,
  IndianRupee,
  Package,
  Plus,
  QrCode,
  Search,
  Volume2,
  VolumeX,
  X,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Toaster } from "@/shared/ui/sonner";
import { canDrawOverlays, canUseFullScreenIntent } from "../lib/merchant-device-opt";
import { partnerRoutes } from "../navigation/partner-routes";
import { usePartnerContext } from "../context/PartnerContext";
import {
  matchesQuery,
  sortOrders,
  usePartnerOrders,
} from "../context/PartnerOrdersContext";
import { useOrderActionHandler } from "../hooks/use-order-action-handler";
import {
  hasRiderHandedOverToStore,
  isOrderHandoverConfirmed,
  type OrderActionId,
} from "../components/orders/order-actions";
import {
  STAGE_LABEL,
  formatOrderPlacedTime,
  type ManagedOrder,
  type OrderStage,
} from "../data/partner-orders-mock";
import {
  fetchDashboardSummary,
  getCachedDashboardSummary,
} from "../api/partner/partner-dashboard-api";
import { fetchEarnings } from "../api/partner/partner-earnings-api";
import { fetchPartnerAnalytics } from "../api/partner/partner-analytics-api";
import {
  fetchPartnerProfile,
  fetchPartnerUnreadCount,
  getCachedPartnerProfile,
  getCleanPartnerName,
} from "../api/partner/partner-profile-api";
import { PartnerLayout } from "../components/layout/PartnerLayout";
import { PartnerOnlineToggle } from "../components/layout/PartnerOnlineToggle";
import { OrderCard, OrderStatusBadge } from "../components/orders/OrderCard";
import { CardHandoverOtpInput } from "../components/orders/OrderQuickTools";
import { OwnFleetOrderModal, type OwnFleetModalMode } from "../components/orders/OwnFleetOrderModal";
import { ScanBagTagModal } from "../components/dashboard/ScanBagTagModal";
import {
  playPartnerOrderAcceptedTone,
  playPartnerOrderChime,
} from "../lib/partner-order-alert-sound";
import { inr } from "../lib/currency";
import { useLanguage } from "../lib/i18n";

type StageFilter =
  | "new"
  | "accepted"
  | "handover"
  | "processing"
  | "ready"
  | "out_for_delivery"
  | "completed";

const STAGE_PILLS: { id: StageFilter; label: string }[] = [
  { id: "new", label: "New" },
  { id: "accepted", label: "Accepted" },
  { id: "handover", label: "Handover" },
  { id: "processing", label: "Processing" },
  { id: "ready", label: "Ready" },
  { id: "out_for_delivery", label: "Out for Delivery" },
  { id: "completed", label: "Delivered" },
];

const ACTIVE_PROCESSING_STAGES = new Set<OrderStage>([
  "processing",
  "washing",
  "dry_cleaning",
  "ironing",
]);

function matchesStagePill(
  order: ManagedOrder,
  tab: StageFilter,
  confirmedHandoverIds?: Set<string>
): boolean {
  const handoverConfirmed = isOrderHandoverConfirmed(order, confirmedHandoverIds);
  if (tab === "accepted") {
    return (
      order.stage === "accepted" ||
      order.stage === "pickup_pending" ||
      order.stage === "picked"
    );
  }
  if (tab === "handover") {
    return order.stage === "at_partner" && !handoverConfirmed;
  }
  if (tab === "processing") {
    return (
      ACTIVE_PROCESSING_STAGES.has(order.stage) ||
      (order.stage === "at_partner" && handoverConfirmed)
    );
  }
  if (tab === "ready") {
    return order.stage === "ready" || (order.stage as string) === "ready_for_delivery";
  }
  if (tab === "out_for_delivery") {
    return (
      order.stage === "out_for_delivery" ||
      (order.stage as string) === "dispatch_otp_verified"
    );
  }
  if (tab === "completed") {
    return (
      order.stage === "completed" ||
      (order.stage as string) === "delivered" ||
      (order.stage as string) === "delivery_otp_verified"
    );
  }
  return order.stage === tab;
}

export function OrdersScreen() {
  const navigate = useNavigate();
  const { session, isOnline } = usePartnerContext();
  const {
    orders,
    isLoading,
    isAlarmMuted,
    toggleAlarmMute,
    verifyDispatchOtp,
    confirmedHandoverIds,
    ownFleetPickup,
    ownFleetOutForDelivery,
    ownFleetDeliver,
  } = usePartnerOrders();

  const [needsAutoOpenPerm, setNeedsAutoOpenPerm] = useState(false);
  useEffect(() => {
    const checkPerms = () => {
      const hasNative =
        typeof window !== "undefined" && Boolean((window as any).QuickPressNativeBridge);
      setNeedsAutoOpenPerm(hasNative && (!canDrawOverlays() || !canUseFullScreenIntent()));
    };
    checkPerms();
    window.addEventListener("focus", checkPerms);
    return () => window.removeEventListener("focus", checkPerms);
  }, []);

  const { handleAction, sheetNode, overlay, busy } = useOrderActionHandler();

  const cachedProfile = useMemo(getCachedPartnerProfile, []);
  const cachedSummary = useMemo(getCachedDashboardSummary, []);

  const [shopName, setShopName] = useState<string>(() =>
    getCleanPartnerName(
      [
        cachedProfile?.businessName,
        cachedProfile?.ownerName,
        (cachedProfile as any)?.name,
        session?.businessName,
        session?.ownerName,
      ],
      "QuickPress Partner"
    )
  );
  const [shopLogo, setShopLogo] = useState<string>(() => {
    const p = cachedProfile as any;
    const s = session as any;
    return String(
      p?.logo ||
      p?.logoUrl ||
      p?.storeImage ||
      p?.image ||
      p?.documents?.store_logo ||
      s?.logo ||
      s?.logoUrl ||
      s?.storeImage ||
      ""
    );
  });
  const { t } = useLanguage();
  const [logoFailed, setLogoFailed] = useState(false);
  const [todayEarnings, setTodayEarnings] = useState<number>(
    Number(cachedSummary?.todayEarnings || 0)
  );
  const [monthlyAnalytics, setMonthlyAnalytics] = useState<{
    totalOrders: number;
    completedOrders: number;
  } | null>(null);
  const [unreadCount, setUnreadCount] = useState<number>(0);

  const [query, setQuery] = useState("");
  const [activeTab, setActiveTab] = useState<StageFilter>(() => {
    if (typeof window !== "undefined") {
      const tab = new URLSearchParams(window.location.search).get("tab");
      if (
        tab === "new" ||
        tab === "accepted" ||
        tab === "handover" ||
        tab === "processing" ||
        tab === "ready" ||
        tab === "out_for_delivery" ||
        tab === "completed"
      ) {
        return tab;
      }
    }
    return "new";
  });
  const [showScanModal, setShowScanModal] = useState(false);
  const [dispatchModalOrder, setDispatchModalOrder] = useState<ManagedOrder | null>(null);
  const [ownFleetModal, setOwnFleetModal] = useState<{
    order: ManagedOrder;
    mode: OwnFleetModalMode;
  } | null>(null);

  // Sync live KPIs & profile metadata
  const loadMetrics = useCallback(async () => {
    try {
      const [summaryRes, earningsRes, profileRes, unreadRes, analyticsRes] = await Promise.allSettled([
        fetchDashboardSummary(),
        fetchEarnings(),
        fetchPartnerProfile(),
        fetchPartnerUnreadCount(),
        fetchPartnerAnalytics("30d"),
      ]);

      if (summaryRes.status === "fulfilled" && summaryRes.value) {
        const val = Number(summaryRes.value.todayEarnings ?? 0);
        if (Number.isFinite(val) && val >= 0) {
          setTodayEarnings(val);
        }
      }
      if (earningsRes.status === "fulfilled" && earningsRes.value) {
        const eVal = Number((earningsRes.value as any).todayEarnings ?? 0);
        if (Number.isFinite(eVal) && eVal > 0) {
          setTodayEarnings(eVal);
        }
      }
      if (profileRes.status === "fulfilled" && profileRes.value) {
        const p = profileRes.value as any;
        const name = getCleanPartnerName(
          [p.businessName, p.ownerName, p.name, p.storeName],
          ""
        );
        if (name) setShopName(name);
        const foundLogo = String(
          p.logo ||
          p.logoUrl ||
          p.storeImage ||
          p.image ||
          p.shopLogo ||
          p.documents?.store_logo ||
          ""
        );
        if (foundLogo) {
          setShopLogo(foundLogo);
          setLogoFailed(false);
        }
      }
      if (unreadRes.status === "fulfilled") {
        setUnreadCount(Number(unreadRes.value || 0));
      }
      if (analyticsRes.status === "fulfilled" && analyticsRes.value) {
        setMonthlyAnalytics({
          totalOrders: Number(analyticsRes.value.totalOrders || 0),
          completedOrders: Number(analyticsRes.value.completedOrders || 0),
        });
      }
    } catch {
      // Non-fatal background metrics refresh
    }
  }, []);

  useEffect(() => {
    void loadMetrics();
  }, [loadMetrics, orders.length]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onNewOrder = () => void loadMetrics();
    const onProfileUpdated = (e: any) => {
      const updated = e?.detail;
      if (!updated) return;
      const found = String(
        updated.logo || updated.logoUrl || updated.storeImage || updated.image || ""
      );
      if (found) {
        setShopLogo(found);
        setLogoFailed(false);
      }
    };
    const onOpenOrdersTab = () => {
      setActiveTab("new");
      setQuery("");
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
      void loadMetrics();
    };
    window.addEventListener("qp:partner:new_order", onNewOrder);
    window.addEventListener("qp:partner:open_orders_tab", onOpenOrdersTab);
    window.addEventListener("qp:partner-profile-updated", onProfileUpdated);
    return () => {
      window.removeEventListener("qp:partner:new_order", onNewOrder);
      window.removeEventListener("qp:partner:open_orders_tab", onOpenOrdersTab);
      window.removeEventListener("qp:partner-profile-updated", onProfileUpdated);
    };
  }, [loadMetrics]);

  // Tab counts computed live from real orders using the exact same predicate as list rows
  const stageCounts = useMemo(() => {
    const counts: Record<StageFilter, number> = {
      new: 0,
      accepted: 0,
      handover: 0,
      processing: 0,
      ready: 0,
      out_for_delivery: 0,
      completed: 0,
    };
    for (const order of orders) {
      for (const pill of STAGE_PILLS) {
        if (matchesStagePill(order, pill.id, confirmedHandoverIds)) {
          counts[pill.id] += 1;
          break;
        }
      }
    }
    return counts;
  }, [orders, confirmedHandoverIds]);

  const activeQueueCount = useMemo(
    () =>
      orders.filter(
        (o) => o.stage !== "completed" && o.stage !== "cancelled" && o.stage !== "refunded"
      ).length,
    [orders]
  );

  const monthlyStats = useMemo(() => {
    const now = new Date();
    const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const monthOrders = orders.filter((o) => {
      const raw = (o as any).placedAtRaw || o.placedAt || (o as any).createdAt || "";
      if (!raw) return false;
      const d = new Date(raw);
      if (!Number.isNaN(d.getTime())) {
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
        return key === monthPrefix;
      }
      return String(raw).slice(0, 7) === monthPrefix;
    });
    const localCompleted = monthOrders.filter(
      (o) => o.stage === "completed" || (o.stage as string) === "delivered"
    ).length;
    const totalOrders = Math.max(monthOrders.length, monthlyAnalytics?.totalOrders ?? 0);
    const completedOrders = Math.max(localCompleted, monthlyAnalytics?.completedOrders ?? 0);
    const completionPct =
      totalOrders > 0 ? Math.min(100, Math.round((completedOrders / totalOrders) * 100)) : 0;
    return { totalOrders, completedOrders, completionPct };
  }, [orders, monthlyAnalytics]);

  // Filtered & sorted order feed
  const filteredOrders = useMemo(() => {
    const matched = orders.filter(
      (o) => matchesStagePill(o, activeTab, confirmedHandoverIds) && matchesQuery(o, query)
    );
    return sortOrders(matched, "latest");
  }, [orders, activeTab, query, confirmedHandoverIds]);

  const handleWrappedAction = useCallback(
    (order: ManagedOrder, action: OrderActionId) => {
      if (action === "accept") {
        playPartnerOrderAcceptedTone();
      }
      handleAction(order, action);
    },
    [handleAction]
  );

  const handleToggleSound = () => {
    const willUnmute = isAlarmMuted;
    toggleAlarmMute();
    if (willUnmute) {
      playPartnerOrderChime();
      toast.success("Order alerts unmuted");
    } else {
      toast.info("Order alerts muted");
    }
  };

  return (
    <PartnerLayout
      activeTab="orders"
      title={shopName}
      subtitle="Live Order Console"
      searchQuery={query}
      onSearchChange={setQuery}
    >
      <div className="min-h-full bg-[#FAFAFA] pb-16">
        {/* Clean Minimalist Sticky Header (Mobile & Tablet; Desktop sits cleanly below TopBar) */}
        <header className="sticky top-0 md:top-14 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md">
          <div className="app-header-safe mx-auto max-w-6xl px-4 pb-3 md:pt-3.5 md:px-6">
            <div className="flex items-center justify-between gap-3">
              {/* Left: Partner Shop Laundry Photo & Storefront Identity */}
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50">
                  <img
                    src={shopLogo && !logoFailed ? shopLogo : "/images/services/wash-fold.jpg"}
                    alt={shopName}
                    onError={() => {
                      if (!logoFailed) setLogoFailed(true);
                    }}
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <h1 className="text-sm font-bold tracking-tight text-zinc-950 truncate">
                    {shopName}
                  </h1>
                  <p className="text-[11px] font-medium text-zinc-500">
                    {isOnline ? "Accepting orders" : "Store paused"} ·{" "}
                    <span className="tabular-nums">{activeQueueCount} active</span>
                  </p>
                </div>
              </div>

              {/* Right: Status Toggle + Bell */}
              <div className="flex items-center gap-2 shrink-0">
                <PartnerOnlineToggle showScheduleHint />

                <button
                  type="button"
                  onClick={() => navigate({ to: partnerRoutes.notifications })}
                  aria-label="Notifications"
                  className="relative flex size-8.5 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900 transition-colors cursor-pointer"
                >
                  <Bell className="size-4" />
                  {unreadCount > 0 ? (
                    <span className="absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full bg-rose-600 text-[9px] font-bold text-white tabular-nums">
                      {unreadCount > 9 ? "9+" : unreadCount}
                    </span>
                  ) : null}
                </button>
              </div>
            </div>

            {/* Clean Blank Search Bar (Zero text/placeholder inside box) */}
            <div className="relative mt-3 md:hidden">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
              <input
                id="partner-order-search-input"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder=""
                aria-label="Search orders"
                className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50/70 focus:bg-white pl-10 pr-9 text-xs font-semibold text-zinc-950 focus:border-zinc-900 focus:outline-hidden transition-all"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800 cursor-pointer"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>
          </div>
        </header>

        {/* Main Workspace Container */}
        <div className="mx-auto max-w-6xl px-4 pt-4 md:px-6 space-y-4">
          {/* Clean Executive KPI Strip (100% Real Aggregated Data) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Today's Payout */}
            <button
              type="button"
              onClick={() => navigate({ to: partnerRoutes.earnings })}
              className="rounded-2xl border border-zinc-200 bg-white p-3.5 text-left hover:border-zinc-300 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-zinc-500">{t("Today's Payout", "Today's Payout")}</span>
                <IndianRupee className="size-3.5 text-zinc-400" />
              </div>
              <p className="mt-1.5 text-xl font-bold tracking-tight text-zinc-950 tabular-nums">
                {inr(todayEarnings)}
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-emerald-700">
                {t("View settlements →", "View settlements →")}
              </p>
            </button>

            {/* Monthly Queue / Orders */}
            <button
              type="button"
              onClick={() => navigate({ to: partnerRoutes.analytics })}
              className="rounded-2xl border border-zinc-200 bg-white p-3.5 text-left hover:border-zinc-300 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-zinc-500">
                  {t("Orders This Month", "Orders This Month")}
                </span>
                <span className="text-[11px] font-semibold text-zinc-500 tabular-nums">
                  {monthlyStats.completedOrders} {t("completed", "completed")}
                </span>
              </div>
              <p className="mt-1.5 text-xl font-bold tracking-tight text-zinc-950 tabular-nums">
                {monthlyStats.totalOrders}
              </p>
              <div className="mt-1.5 h-1.5 w-full rounded-full bg-zinc-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-zinc-900 transition-all duration-500"
                  style={{ width: `${monthlyStats.completionPct}%` }}
                />
              </div>
            </button>

            {/* Desktop Card 3: Incoming New */}
            <button
              type="button"
              onClick={() => setActiveTab("new")}
              className="hidden lg:block rounded-2xl border border-zinc-200 bg-white p-3.5 text-left hover:border-zinc-300 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-zinc-500">{t("New Requests", "New Requests")}</span>
                <Zap className={`size-3.5 ${stageCounts.new > 0 ? "text-amber-600" : "text-zinc-400"}`} />
              </div>
              <p className="mt-1.5 text-xl font-bold tracking-tight text-zinc-950 tabular-nums">
                {stageCounts.new}
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-zinc-500">
                {stageCounts.new > 0 ? t("Awaiting acceptance", "Awaiting acceptance") : t("Queue clear", "Queue clear")}
              </p>
            </button>

            {/* Desktop Card 4: Ready for Dispatch */}
            <button
              type="button"
              onClick={() => setActiveTab("ready")}
              className="hidden lg:block rounded-2xl border border-zinc-200 bg-white p-3.5 text-left hover:border-zinc-300 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-zinc-500">{t("Ready Dispatch", "Ready Dispatch")}</span>
                <Package className="size-3.5 text-zinc-400" />
              </div>
              <p className="mt-1.5 text-xl font-bold tracking-tight text-zinc-950 tabular-nums">
                {stageCounts.ready}
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-zinc-500">
                {stageCounts.completed} {t("completed overall", "completed overall")}
              </p>
            </button>
          </div>

          {/* Streamlined Utility Action Row */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => setShowScanModal(true)}
                className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 px-3 py-2 text-xs font-semibold text-white transition-all active:scale-95 cursor-pointer"
              >
                <QrCode className="size-3.5" />
                {t("Scan Bag QR", "Scan Bag QR")}
              </button>

              <button
                type="button"
                onClick={handleToggleSound}
                className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-all active:scale-95 cursor-pointer ${isAlarmMuted
                  ? "border-zinc-200 bg-zinc-100 text-zinc-600"
                  : "border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-800"
                  }`}
              >
                {isAlarmMuted ? (
                  <VolumeX className="size-3.5 text-zinc-500" />
                ) : (
                  <Volume2 className="size-3.5 text-emerald-600" />
                )}
                {isAlarmMuted ? t("Sound Muted", "Sound Muted") : t("Alerts On", "Alerts On")}
              </button>

              <button
                type="button"
                onClick={() => navigate({ to: partnerRoutes.analytics })}
                className="shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 px-3 py-2 text-xs font-semibold text-zinc-700 transition-all active:scale-95 cursor-pointer"
              >
                <History className="size-3.5 text-zinc-500" />
                {t("Analytics", "Analytics")}
              </button>

              {needsAutoOpenPerm ? (
                <button
                  type="button"
                  onClick={() => navigate({ to: partnerRoutes.permissions })}
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 px-3 py-2 text-xs font-bold text-amber-900 transition-all active:scale-95 cursor-pointer"
                >
                  <Bell className="size-3.5 text-amber-700" />
                  {t("Enable Auto-Open", "Enable Auto-Open")}
                </button>
              ) : null}
            </div>

            {/* Desktop Clean Blank Search Box */}
            <div className="hidden md:block relative w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder=""
                aria-label="Search orders"
                className="h-9 w-full rounded-xl border border-zinc-200 bg-white pl-8.5 pr-8 text-xs font-semibold text-zinc-950 focus:border-zinc-900 focus:outline-hidden transition-all"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800 cursor-pointer"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>
          </div>

          {/* Crisp Stage Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {STAGE_PILLS.map((pill) => {
              const selected = activeTab === pill.id;
              const count = stageCounts[pill.id];
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setActiveTab(pill.id)}
                  className={`shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${selected
                    ? "border-zinc-900 bg-zinc-900 text-white"
                    : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-zinc-950"
                    }`}
                >
                  <span>{t(pill.label, pill.label)}</span>
                  {count > 0 ? (
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold tabular-nums ${selected
                        ? "bg-white/20 text-white"
                        : pill.id === "new"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-zinc-100 text-zinc-700"
                        }`}
                    >
                      {count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* Orders List / Empty States */}
          {isLoading && orders.length === 0 ? (
            <div className="space-y-3">
              {[1, 2, 3].map((item) => (
                <div
                  key={item}
                  className="h-28 rounded-2xl border border-zinc-200 bg-white animate-pulse"
                />
              ))}
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="rounded-2xl border border-zinc-200 bg-white px-6 py-12 text-center">
              <div className="mx-auto flex size-11 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-500">
                <Package className="size-5" />
              </div>
              <p className="mt-3 text-sm font-bold text-zinc-950">
                {query
                  ? t("No matching orders found", "No matching orders found")
                  : `${t("No", "No")} ${t(STAGE_PILLS.find((p) => p.id === activeTab)?.label || "New", STAGE_PILLS.find((p) => p.id === activeTab)?.label || "New")} ${t("Orders", "orders")}`}
              </p>
              {query || activeTab !== "new" ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setActiveTab("new");
                  }}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 px-3.5 py-2 text-xs font-semibold text-zinc-800 cursor-pointer"
                >
                  Reset View
                </button>
              ) : null}
            </div>
          ) : (
            <>
              {/* Mobile & Tablet Crisp Card Stream */}
              <div className="space-y-3 md:hidden">
                {filteredOrders.map((order, idx) => (
                  <OrderCard
                    key={order.id}
                    order={order}
                    index={idx}
                    busyAction={busy?.orderId === order.id ? busy.actionId : null}
                    onAction={handleWrappedAction}
                  />
                ))}
              </div>

              {/* Desktop Clean Table Matrix */}
              <div className="hidden md:block overflow-hidden rounded-2xl border border-zinc-200 bg-white">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-100 bg-zinc-50/70 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      <th className="py-3 pl-4 pr-3">Order & Customer</th>
                      <th className="py-3 px-3">Placed</th>
                      <th className="py-3 px-3">Garments & Service</th>
                      <th className="py-3 px-3">Stage</th>
                      <th className="py-3 px-3 text-right">Amount</th>
                      <th className="py-3 pl-3 pr-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 text-xs">
                    {filteredOrders.map((order) => {
                      const placed = formatOrderPlacedTime(order.placedAt);
                      const riderHandedOver = hasRiderHandedOverToStore(order);
                      const handoverConfirmed = isOrderHandoverConfirmed(order, confirmedHandoverIds);
                      const isProcessing =
                        ACTIVE_PROCESSING_STAGES.has(order.stage) ||
                        (order.stage === "at_partner" && handoverConfirmed);
                      const isWaitingHandover =
                        !isProcessing &&
                        order.stage !== "ready" &&
                        (order.stage as string) !== "ready_for_delivery" &&
                        order.stage !== "out_for_delivery" &&
                        !handoverConfirmed &&
                        riderHandedOver;
                      const isReadyToWash = false;
                      const isOwnFleet = Boolean(
                        order.usesOwnRiders || order.deliveryFleetMode === "partner_own_fleet"
                      );
                      const isAwaitingCaptainPickup =
                        !isProcessing &&
                        !handoverConfirmed &&
                        !riderHandedOver &&
                        (order.stage === "accepted" || order.stage === "pickup_pending" || order.stage === "picked");

                      return (
                        <tr
                          key={order.id}
                          onClick={() =>
                            navigate({ to: partnerRoutes.orderDetails, params: { orderId: order.id } })
                          }
                          className="group hover:bg-zinc-50/80 transition-colors cursor-pointer"
                        >
                          <td className="py-3.5 pl-4 pr-3">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-zinc-950 tabular-nums">
                                #{order.code}
                              </span>
                              {order.isExpress ? (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                  Express
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-0.5 font-medium text-zinc-600 truncate max-w-[200px]">
                              {order.customerName || "QuickPress Customer"}
                            </p>
                          </td>

                          <td className="py-3.5 px-3 text-zinc-500 tabular-nums whitespace-nowrap">
                            <div className="font-medium text-zinc-700">{placed.time}</div>
                            <div className="text-[11px]">{placed.relative}</div>
                          </td>

                          <td className="py-3.5 px-3 text-zinc-700">
                            <div className="font-semibold text-zinc-900">
                              {order.itemCount || order.items?.length || 1} pcs
                            </div>
                            <div className="text-[11px] text-zinc-500 truncate max-w-[180px]">
                              {order.services?.join(", ") || "Laundry Care"}
                            </div>
                          </td>

                          <td className="py-3.5 px-3">
                            <OrderStatusBadge order={order} />
                          </td>

                          <td className="py-3.5 px-3 text-right font-bold text-zinc-950 tabular-nums whitespace-nowrap">
                            {inr(order.amount)}
                          </td>

                          <td
                            className="py-3.5 pl-3 pr-4 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {order.stage === "new" ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy?.orderId === order.id}
                                    onClick={() => handleWrappedAction(order, "reject")}
                                    className="rounded-lg border border-rose-200 bg-white hover:bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-600 cursor-pointer"
                                  >
                                    Decline
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy?.orderId === order.id}
                                    onClick={() => handleWrappedAction(order, "accept")}
                                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-700 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                                  >
                                    <Check className="size-3" />
                                    Accept
                                  </button>
                                </>
                              ) : order.stage === "cancelled" || (order.stage as string) === "refunded" ? (
                                <button
                                  type="button"
                                  onClick={() => handleWrappedAction(order, "view_reason")}
                                  className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-700 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                                >
                                  Cancelled
                                </button>
                              ) : order.stage === "completed" || (order.stage as string) === "delivered" ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    navigate({ to: partnerRoutes.orderDetails, params: { orderId: order.id } })
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                                >
                                  Delivered ✓
                                </button>
                              ) : isWaitingHandover ? (
                                <button
                                  type="button"
                                  disabled={busy?.orderId === order.id}
                                  onClick={() => {
                                    handleWrappedAction(order, "confirm_handover");
                                  }}
                                  className="rounded-lg bg-zinc-900 hover:bg-zinc-800 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                                >
                                  Handover
                                </button>
                              ) : isAwaitingCaptainPickup ? (
                                isOwnFleet ? (
                                  <button
                                    type="button"
                                    disabled={busy?.orderId === order.id}
                                    onClick={() => setOwnFleetModal({ order, mode: "pickup" })}
                                    className="rounded-lg bg-zinc-950 hover:bg-zinc-800 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                                  >
                                    Verify Pickup
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      navigate({ to: partnerRoutes.orderDetails, params: { orderId: order.id } })
                                    }
                                    className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-600 cursor-pointer"
                                  >
                                    Awaiting Drop
                                  </button>
                                )
                              ) : isReadyToWash ? (
                                <button
                                  type="button"
                                  disabled={busy?.orderId === order.id}
                                  onClick={() => handleWrappedAction(order, "start_washing")}
                                  className="rounded-lg bg-blue-600 hover:bg-blue-700 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                                >
                                  Start Wash
                                </button>
                              ) : isProcessing ? (
                                <button
                                  type="button"
                                  disabled={busy?.orderId === order.id}
                                  onClick={() => handleWrappedAction(order, "mark_ready")}
                                  className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                                >
                                  Mark Ready
                                </button>
                              ) : order.stage === "ready" || (order.stage as string) === "ready_for_delivery" ? (
                                isOwnFleet ? (
                                  <button
                                    type="button"
                                    disabled={busy?.orderId === order.id}
                                    onClick={() => setOwnFleetModal({ order, mode: "dispatch" })}
                                    className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                                  >
                                    Send Store Rider
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={busy?.orderId === order.id}
                                    onClick={() => setDispatchModalOrder(order)}
                                    className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                                  >
                                    Dispatch Code
                                  </button>
                                )
                              ) : order.stage === "out_for_delivery" || (order.stage as string) === "dispatch_otp_verified" ? (
                                isOwnFleet ? (
                                  <button
                                    type="button"
                                    disabled={busy?.orderId === order.id}
                                    onClick={() => setOwnFleetModal({ order, mode: "deliver" })}
                                    className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                                  >
                                    Deliver (OTP)
                                  </button>
                                ) : (
                                  <span className="text-[11px] font-semibold text-blue-700">
                                    In Transit
                                  </span>
                                )
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    navigate({ to: partnerRoutes.orderDetails, params: { orderId: order.id } })
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-700 cursor-pointer"
                                >
                                  <Eye className="size-3" />
                                  View
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      {/* New orders ring via PartnerOrdersProvider and are accepted/declined directly in this queue */}

      {/* Bag QR Scanner Modal (Live Camera) */}
      {showScanModal ? (
        <ScanBagTagModal
          orders={orders}
          onClose={() => setShowScanModal(false)}
          onSelectOrder={(orderId) => {
            setShowScanModal(false);
            void navigate({ to: partnerRoutes.orderDetails, params: { orderId } });
          }}
        />
      ) : null}

      {/* Dispatch Code Entry Modal for Ready Orders */}
      {dispatchModalOrder ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => setDispatchModalOrder(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-zinc-950">
                  {t("Handover to Delivery Captain")}
                </h3>
                <p className="text-xs text-zinc-500">
                  #{dispatchModalOrder.code || dispatchModalOrder.id.slice(-6)} · {dispatchModalOrder.customerName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDispatchModalOrder(null)}
                className="flex size-8 items-center justify-center rounded-full bg-zinc-100 text-zinc-700 hover:bg-zinc-200 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
            <CardHandoverOtpInput
              orderId={dispatchModalOrder.id}
              orderCode={dispatchModalOrder.code}
              onVerifyOtp={async (orderId, otp) => {
                await verifyDispatchOtp(orderId, otp);
                setDispatchModalOrder(null);
              }}
            />
          </div>
        </div>
      ) : null}

      {ownFleetModal ? (
        <OwnFleetOrderModal
          isOpen={Boolean(ownFleetModal)}
          mode={ownFleetModal.mode}
          orderId={ownFleetModal.order.id}
          orderCode={ownFleetModal.order.code}
          customerName={ownFleetModal.order.customerName}
          paymentMode={ownFleetModal.order.paymentMode}
          amount={ownFleetModal.order.amount}
          initialRiderName={ownFleetModal.order.assignedRider || undefined}
          onClose={() => setOwnFleetModal(null)}
          onConfirmPickup={async (id, payload) => {
            await ownFleetPickup(id, payload);
          }}
          onConfirmDispatch={async (id, payload) => {
            await ownFleetOutForDelivery(id, payload);
          }}
          onConfirmDeliver={async (id, payload) => {
            await ownFleetDeliver(id, payload);
          }}
        />
      ) : null}

      {sheetNode}
      {overlay}
      <Toaster />
    </PartnerLayout>
  );
}

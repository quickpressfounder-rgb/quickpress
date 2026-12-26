import { Link, useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  BarChart2,
  Bell,
  Bike,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  DollarSign,
  FileCheck2,
  FileText,
  Gift,
  Headphones,
  HelpCircle,
  History,
  Layers,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  Package,
  Phone,
  PhoneCall,
  PowerOff,
  QrCode,
  Radio,
  Receipt,
  ReceiptText,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sliders,
  Sparkles,
  Star,
  Store,
  TrendingUp,
  UserCheck,
  Users,
  Volume2,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { partnerRoutes } from "../../navigation/partner-routes";
import { fetchDashboardSummary, getCachedDashboardSummary } from "../../api/partner/partner-dashboard-api";
import { fetchEarnings } from "../../api/partner/partner-earnings-api";
import { fetchPartnerProfile, fetchPartnerUnreadCount, getCachedPartnerProfile, getCleanPartnerName, isStoreStatusNotification } from "../../api/partner/partner-profile-api";
import { fetchOperationsConfig, updateOperationsConfig } from "../../api/partner/partner-operations-api";
import { subscribePartnerNotifications } from "../../lib/partner-socket";
import { usePartnerContext } from "../../context/PartnerContext";
import { usePartnerOrders } from "../../context/PartnerOrdersContext";
import { useOrderActionHandler } from "../../hooks/use-order-action-handler";
import type { ManagedOrder } from "../../data/partner-orders-mock";
import { getPartnerOrderStatusLabel, formatOrderPlacedTime } from "../../data/partner-orders-mock";
import { getZomatoStageForStatus } from "@/shared/types/order";
import { OrderTimeline } from "../orders/OrderTimeline";
import { QuickMerchantToolsBar } from "./QuickMerchantToolsBar";
import {
  GarmentSummaryChips,
  OrderSlaAcceptanceTimer,
  DirectContactActions,
  CardHandoverOtpInput,
  PrintBagTagButton,
} from "../orders/OrderQuickTools";
import { StoreStatusConfirmModal } from "./StoreStatusConfirmModal";
import { OwnFleetOrderModal, type OwnFleetModalMode } from "../orders/OwnFleetOrderModal";
import { DailyAnalyticsSection } from "./DashboardInsights";
import { useLanguage } from "@/lib/i18n";
import { dispatchPartnerTutorial } from "../tutorial/PartnerSpotlightTour";

function getStageTimelineIndex(stage: string): number {
  switch (stage) {
    case "new":
      return 0; // Placed
    case "accepted":
    case "pickup_pending":
      return 1; // Accepted
    case "picked":
    case "picked_up":
    case "in_transit_to_store":
    case "pickup_rider_assigned":
    case "pickup_rider_accepted":
      return 2; // Pickup
    case "at_partner":
    case "washing":
    case "dry_cleaning":
    case "ironing":
    case "processing":
      return 3; // Cleaning
    case "ready":
    case "delivery_rider_assigned":
    case "delivery_rider_accepted":
    case "out_for_delivery":
      return 4; // Ready
    case "delivered":
    case "completed":
      return 5; // Delivered
    default:
      return 0;
  }
}

function getDisplayCustomerName(name?: string): string {
  if (!name) return "QuickPress Customer";
  const trimmed = name.trim();
  const digitsOnly = trimmed.replace(/\D/g, "");
  const isPhone = /^[+\d\s\-()]+$/.test(trimmed) && digitsOnly.length >= 10;
  if (isPhone || (trimmed.toLowerCase().includes("customer") && digitsOnly.length >= 10)) {
    return "QuickPress Customer";
  }
  return trimmed;
}

function getCustomerInitials(name?: string): string {
  const cleanName = getDisplayCustomerName(name);
  const parts = cleanName.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0]}${parts[1]![0]}`.toUpperCase();
  }
  return (cleanName[0] || "C").toUpperCase();
}

type ZomatoKitchenStageTab = "preparing" | "handover" | "ready" | "out_for_delivery" | "scheduled" | "completed" | "cancelled";

export function ZomatoHubView() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { session, isOnline, pauseMode, countdownLabel, setOnline, signOut } = usePartnerContext();
  const cachedProfile = useMemo(getCachedPartnerProfile, []);
  const cachedSummary = useMemo(getCachedDashboardSummary, []);

  const {
    orders,
    refresh: refreshOrders,
    verifyDispatchOtp,
    ownFleetPickup,
    ownFleetOutForDelivery,
    ownFleetDeliver,
  } = usePartnerOrders();
  const { handleAction, sheetNode, overlay } = useOrderActionHandler();

  // Mode state: "orders" (Live Kitchen Order Station) vs "hub" (Business Hub & Analytics)
  const [activeMode, setActiveMode] = useState<"orders" | "hub">(() => {
    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search);
      const param = urlParams.get("mode");
      if (param === "hub" || param === "orders") return param;
      const stored = window.localStorage.getItem("qp_partner_mode");
      if (stored === "hub" || stored === "orders") return stored;
    }
    return "orders";
  });

  const [activeStageTab, setActiveStageTab] = useState<ZomatoKitchenStageTab>("preparing");
  const [showExploreMoreDrawer, setShowExploreMoreDrawer] = useState(false);
  const [showStatusConfirmModal, setShowStatusConfirmModal] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [isRushHour, setIsRushHour] = useState(false);
  const [ownFleetModal, setOwnFleetModal] = useState<{
    order: ManagedOrder;
    mode: OwnFleetModalMode;
  } | null>(null);

  const [shopName, setShopName] = useState(() => {
    const cached = getCachedPartnerProfile();
    return getCleanPartnerName([
      cached?.businessName,
      cached?.ownerName,
      cached?.name,
      session?.businessName,
      session?.ownerName,
      (session as any)?.account?.ownerName,
      (session as any)?.account?.name,
    ], "QuickPress Partner");
  });

  const [shopLogo, setShopLogo] = useState<string>(() => {
    const cached = getCachedPartnerProfile();
    return (
      cached?.logo ||
      cached?.logoUrl ||
      cached?.storeImage ||
      cached?.image ||
      (session as any)?.storeImage ||
      (session as any)?.logoUrl ||
      (session as any)?.logo ||
      ""
    );
  });

  const [locationName, setLocationName] = useState(() =>
    cachedProfile?.city || session?.city || "Kasganj"
  );
  const [todayEarnings, setTodayEarnings] = useState(() => cachedSummary?.todayEarnings ?? 0);
  const [earningsData, setEarningsData] = useState<any>(null);
  const [selectedManageOrder, setSelectedManageOrder] = useState<ManagedOrder | null>(null);
  const [hubDispatchOtp, setHubDispatchOtp] = useState("");
  const [isVerifyingHubDispatch, setIsVerifyingHubDispatch] = useState(false);
  const [expandedItemsOrderIds, setExpandedItemsOrderIds] = useState<Record<string, boolean>>({});
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [overviewTimeframe, setOverviewTimeframe] = useState<"today" | "yesterday" | "week" | "month" | "all">("today");

  // Mode switch handler with micro toast
  const handleSwitchMode = (nextMode: "orders" | "hub") => {
    setActiveMode(nextMode);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("qp_partner_mode", nextMode);
    }
    if (nextMode === "hub") {
      toast.info(t("Switching to Business Hub...", "Switching to Business Hub..."), { duration: 1200 });
    } else {
      toast.info(t("Switching to Orders...", "Switching to Orders..."), { duration: 1200 });
    }
  };

  // Sync profile details
  useEffect(() => {
    const cleanSessionName = getCleanPartnerName([
      session?.businessName,
      session?.ownerName,
      (session as any)?.account?.ownerName,
      (session as any)?.account?.name,
    ], "");
    if (cleanSessionName) setShopName(cleanSessionName);
    if (session?.city) setLocationName(session.city);
  }, [session?.businessName, session?.ownerName, session?.city]);

  useEffect(() => {
    let alive = true;
    Promise.all([
      fetchPartnerProfile().catch(() => null),
      fetchDashboardSummary().catch(() => null),
      fetchEarnings().catch(() => null),
    ]).then(([profile, summary, earnings]) => {
      if (!alive) return;
      if (profile) {
        const fresh = getCleanPartnerName([
          profile.businessName,
          profile.ownerName,
          profile.name,
          profile.storeName,
        ], "");
        if (fresh) setShopName(fresh);
        if (profile.city) setLocationName(profile.city);
        const foundLogo = profile.storeImage || profile.logoUrl || profile.logo || profile.image;
        if (foundLogo) setShopLogo(foundLogo);
      }
      if (summary) setTodayEarnings(summary.todayEarnings);
      if (earnings) setEarningsData(earnings);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Notifications
  useEffect(() => {
    let mounted = true;
    void fetchPartnerUnreadCount().then((cnt) => {
      if (mounted) setUnreadCount(cnt);
    });
    void fetchOperationsConfig()
      .then((ops) => {
        if (mounted && typeof ops?.rushHour === "boolean") setIsRushHour(ops.rushHour);
      })
      .catch(() => {});
    const unsub = subscribePartnerNotifications((incoming) => {
      if (isStoreStatusNotification(incoming)) return;
      if (mounted) setUnreadCount((prev) => prev + 1);
    });
    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  // Toggle online/offline with full pause duration/mode persistence
  const handleConfirmStatusChange = (options?: {
    reason?: string;
    durationMinutes?: number;
    pauseMode?: "timed" | "manual" | "closing_today";
  }) => {
    const nextState = !isOnline;
    setShowStatusConfirmModal(false);
    void setOnline(nextState, nextState ? undefined : options);
    toast.success(
      nextState
        ? t(
            "Store is now ONLINE! Ready to receive laundry orders.",
            "Store is now ONLINE! Ready to receive laundry orders."
          )
        : options?.durationMinutes
          ? t(
              "Store paused for {minutes} minutes.",
              { minutes: options.durationMinutes },
              "Store paused for {minutes} minutes."
            )
          : t(
              "Store is now OFFLINE until you switch Live.",
              "Store is now OFFLINE until you switch Live."
            )
    );
  };

  // Calculate 100% Real Interactive Overview Metrics based on selected timeframe
  const overviewMetrics = useMemo(() => {
    const now = new Date();
    const getLocalDateStr = (d: Date) => {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    };
    const todayStr = getLocalDateStr(now);

    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = getLocalDateStr(yesterday);

    const parseOrderDate = (o: any): string => {
      const raw = o.placedAt || o.createdAt || (o as any).placedAtRaw || "";
      if (!raw) return "";
      try {
        const d = new Date(raw);
        if (!isNaN(d.getTime())) return getLocalDateStr(d);
      } catch {}
      return String(raw).slice(0, 10);
    };

    const timeframeOrders = orders.filter((o) => {
      const dateStr = parseOrderDate(o);
      if (overviewTimeframe === "today") return Boolean(dateStr && dateStr === todayStr);
      if (overviewTimeframe === "yesterday") return Boolean(dateStr && dateStr === yesterdayStr);
      if (overviewTimeframe === "week") {
        const t = new Date(o.placedAt || (o as any).createdAt || "").getTime();
        return !isNaN(t) && (now.getTime() - t) <= 7 * 86400000;
      }
      if (overviewTimeframe === "month") {
        const currentMonthStr = todayStr.slice(0, 7);
        return Boolean(dateStr && dateStr.startsWith(currentMonthStr));
      }
      return true; // all
    });

    const deliveredOrders = timeframeOrders.filter(
      (o) => o.status === "delivered" || (o as any).stage === "completed"
    );

    const sales = deliveredOrders.reduce(
      (sum, o) => sum + (o.amount || (o as any).totalPrice || (o as any).totalAmount || 0),
      0
    );

    const newOrders = timeframeOrders.filter(
      (o) => o.status === "new" || (o as any).stage === "new" || o.status === "placed" || o.status === "pending"
    ).length;
    const accepted = timeframeOrders.filter(
      (o) => o.status === "accepted" || (o as any).stage === "accepted" || (o as any).stage === "pickup_pending" || o.status === "at_partner"
    ).length;
    const inWash = timeframeOrders.filter((o) =>
      ["washing", "dry_cleaning", "ironing", "processing"].includes(o.status as string) ||
      ["washing", "dry_cleaning", "ironing"].includes((o as any).stage as string)
    ).length;
    const ready = timeframeOrders.filter(
      (o) => o.status === "ready" || (o as any).stage === "ready" || o.status === "ready_for_delivery"
    ).length;

    let title = t("TODAY'S OVERVIEW", "TODAY'S OVERVIEW");
    if (overviewTimeframe === "yesterday") title = t("YESTERDAY'S OVERVIEW", "YESTERDAY'S OVERVIEW");
    if (overviewTimeframe === "week") title = t("THIS WEEK'S OVERVIEW", "THIS WEEK'S OVERVIEW");
    if (overviewTimeframe === "month") title = t("THIS MONTH'S OVERVIEW", "THIS MONTH'S OVERVIEW");
    if (overviewTimeframe === "all") title = t("ALL-TIME OVERVIEW", "ALL-TIME OVERVIEW");

    return {
      title,
      sales: overviewTimeframe === "today" && todayEarnings !== undefined && orders.length === 0 ? todayEarnings : sales,
      totalOrders: timeframeOrders.length,
      newOrders,
      accepted,
      inWash,
      ready,
    };
  }, [orders, overviewTimeframe, todayEarnings, t]);

  // Stage categorization matching Zomato Restaurant Partner App
  const stageCounts = useMemo(() => {
    let preparing = 0;
    let handover = 0;
    let ready = 0;
    let outForDelivery = 0;
    let scheduled = 0;
    let completed = 0;
    let cancelled = 0;

    for (const o of orders) {
      const s = ((o.canonicalStatus || (o as any).status || o.stage || "") as string).toLowerCase();
      const isSched = Boolean((o as any).isScheduled || o.pickupTime?.toLowerCase().includes("tomorrow"));
      const zStage = getZomatoStageForStatus(o.status || o.stage, o.canonicalStatus);

      if (zStage === "cancelled" || Boolean(o.cancelReason)) {
        cancelled++;
      } else if (isSched) {
        scheduled++;
      } else if (zStage === "preparing") {
        preparing++;
        if (o.stage === "at_partner" && !Boolean((o as any).partnerHandoverConfirmed)) {
          handover++;
        }
      } else if (zStage === "ready") {
        ready++;
      } else if (zStage === "out_for_delivery" || ["delivery_assigned", "dispatch"].includes(s)) {
        outForDelivery++;
      } else if (zStage === "delivered" || s === "completed") {
        completed++;
      }
    }

    return { preparing, handover, ready, outForDelivery, scheduled, completed, cancelled };
  }, [orders]);

  const activeOrdersCount = useMemo(() => {
    return orders.filter(
      (o) => o.stage !== "completed" && String(o.stage) !== "delivered" && o.stage !== "cancelled"
    ).length;
  }, [orders]);

  // Orders displayed according to current stage tab & search
  const displayedOrders = useMemo(() => {
    let list = orders.filter((o) => {
      const s = ((o.canonicalStatus || (o as any).status || o.stage || "") as string).toLowerCase();
      const isSched = Boolean((o as any).isScheduled || o.pickupTime?.toLowerCase().includes("tomorrow"));
      const zStage = getZomatoStageForStatus(o.status || o.stage, o.canonicalStatus);

      if (activeStageTab === "scheduled") return isSched;
      if (isSched) return false;

      if (activeStageTab === "handover") {
        return (
          o.stage === "at_partner" &&
          !Boolean((o as any).partnerHandoverConfirmed) &&
          !Boolean(o.cancelReason)
        );
      }
      if (activeStageTab === "preparing") {
        return zStage === "preparing" && !Boolean(o.cancelReason);
      }
      if (activeStageTab === "ready") {
        return zStage === "ready" && !Boolean(o.cancelReason);
      }
      if (activeStageTab === "out_for_delivery") {
        return (zStage === "out_for_delivery" || ["delivery_assigned", "dispatch"].includes(s)) && !Boolean(o.cancelReason);
      }
      if (activeStageTab === "cancelled") {
        return zStage === "cancelled" || Boolean(o.cancelReason);
      }
      if (zStage === "cancelled" || Boolean(o.cancelReason)) {
        return false;
      }
      if (activeStageTab === "completed") {
        return zStage === "delivered" || s === "completed";
      }
      return true;
    });

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (o) =>
          o.code?.toLowerCase().includes(q) ||
          o.customerName?.toLowerCase().includes(q) ||
          o.customerPhone?.toLowerCase().includes(q)
      );
    }

    return [...list].sort((a, b) => {
      const timeA = new Date(a.placedAt || 0).getTime();
      const timeB = new Date(b.placedAt || 0).getTime();
      if (!isNaN(timeA) && !isNaN(timeB) && timeA !== timeB) {
        return timeB - timeA;
      }
      return (a.placedMinutesAgo ?? 0) - (b.placedMinutesAgo ?? 0);
    });
  }, [orders, activeStageTab, searchQuery]);

  const toggleItemsExpanded = (orderId: string) => {
    setExpandedItemsOrderIds((prev) => ({ ...prev, [orderId]: !prev[orderId] }));
  };

  const handleHubVerifyDispatch = async () => {
    if (!selectedManageOrder) return;
    const cleanOtp = hubDispatchOtp.trim();
    if (cleanOtp.length !== 4) {
      toast.error(
        t(
          "Please enter the complete 4-digit Dispatch OTP communicated by the Captain.",
          "Please enter the complete 4-digit Dispatch OTP communicated by the Captain."
        )
      );
      return;
    }
    setIsVerifyingHubDispatch(true);
    try {
      await verifyDispatchOtp(selectedManageOrder.id, cleanOtp);
      toast.success(
        t(
          "✓ Dispatch OTP Verified! Package handed over to Delivery Captain.",
          "✓ Dispatch OTP Verified! Package handed over to Delivery Captain."
        )
      );
      setHubDispatchOtp("");
      setSelectedManageOrder(null);
    } catch (err: any) {
      toast.error(
        err?.message ||
          t(
            "Invalid Dispatch OTP! Please ask the Captain for their 4-digit code.",
            "Invalid Dispatch OTP! Please ask the Captain for their 4-digit code."
          )
      );
    } finally {
      setIsVerifyingHubDispatch(false);
    }
  };

  const handleLogout = () => {
    signOut();
    void navigate({ to: partnerRoutes.auth, replace: true });
  };

  return (
    <div className="min-h-screen bg-white pb-24 text-black select-none">
      {/* ========================================================================= */}
      {/* 1. TOP HEADER: Exact Pure Minimalist Zomato Header                        */}
      {/* ========================================================================= */}
      <header className="sticky top-0 z-30 bg-white border-b border-zinc-200 px-4 pb-2.5 transition-all app-header-safe">
        <div className="flex items-center justify-between gap-2.5">
          {/* Store Logo & Details */}
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <Link
              to={partnerRoutes.shop}
              title={t("Shop Profile & Photos", "Shop Profile & Photos")}
              className="relative shrink-0 active:scale-95 transition-transform"
            >
              <div className="size-11 rounded-2xl overflow-hidden border border-zinc-200 bg-zinc-50 flex items-center justify-center">
                {shopLogo ? (
                  <img
                    src={shopLogo}
                    alt={shopName}
                    className="size-full object-cover"
                    onError={() => setShopLogo("")}
                  />
                ) : (
                  <Store className="size-5 text-zinc-800" />
                )}
              </div>
              {/* Online status steady dot */}
              <span
                className={`absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-white ${
                  isOnline ? "bg-emerald-500" : "bg-zinc-400"
                }`}
              />
            </Link>

            <div className="min-w-0 flex-1">
              <h1 className="truncate text-base font-black tracking-tight text-black leading-tight">
                {shopName}
              </h1>
              <p className="flex items-center gap-1 text-[11px] font-bold text-zinc-600 truncate mt-0.5">
                <span>
                  {locationName} {t("Locality", "Locality")}
                </span>
                <ChevronRight className="size-3 text-zinc-400 shrink-0" />
              </p>
            </div>
          </div>

          {/* Right Action Controls: Online Pill, Search, Bag, Hamburger Menu */}
          <div className="flex items-center gap-1.5 shrink-0">
            {/* Online / Offline Switch Toggle */}
            <button
              type="button"
              role="switch"
              aria-checked={isOnline}
              data-tour="partner-online-toggle"
              onClick={() => setShowStatusConfirmModal(true)}
              className={`flex items-center gap-1.5 rounded-full pl-1.5 pr-2.5 py-1 text-xs font-black transition-all active:scale-95 cursor-pointer shadow-xs border ${
                isOnline
                  ? "bg-emerald-50 text-emerald-950 border-emerald-500"
                  : "bg-zinc-100 text-zinc-700 border-zinc-300"
              }`}
              title={
                isOnline
                  ? t("Switch Store Offline", "Switch Store Offline")
                  : t("Switch Store Online", "Switch Store Online")
              }
            >
              <span
                className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 ${
                  isOnline ? "bg-emerald-600" : "bg-zinc-400"
                }`}
              >
                <span
                  className={`size-3 rounded-full bg-white shadow-xs transition-transform duration-200 ${
                    isOnline ? "translate-x-3" : "translate-x-0"
                  }`}
                />
              </span>
              <span>{isOnline ? t("Online", "Online") : t("Offline", "Offline")}</span>
              {!isOnline && pauseMode === "timed" && countdownLabel ? (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-white px-1.5 py-0.5 text-[10px] font-bold text-rose-700 border border-rose-200 tabular-nums">
                  <Clock className="size-2.5" />
                  {countdownLabel}
                </span>
              ) : null}
            </button>

            {/* Search Icon */}
            <button
              type="button"
              onClick={() => setShowSearchBar((prev) => !prev)}
              title={t("Search orders", "Search orders")}
              className="flex size-9 items-center justify-center rounded-xl bg-white border border-zinc-200 text-black hover:border-zinc-400 active:scale-95 transition-all cursor-pointer"
            >
              <Search className="size-4" />
            </button>

            {/* Notification / Bag Icon */}
            {activeMode === "hub" ? (
              <Link
                to={partnerRoutes.notifications}
                title={t("Notifications", "Notifications")}
                className="relative flex size-9 items-center justify-center rounded-xl bg-white border border-zinc-200 text-black hover:border-zinc-400 active:scale-95 transition-all"
              >
                <Bell className="size-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex min-w-4 h-4 px-1 items-center justify-center rounded-full bg-rose-500 text-[9px] font-black text-white ring-2 ring-white">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => handleSwitchMode("hub")}
                title={t("Active Orders Bag", "Active Orders Bag")}
                className="relative flex size-9 items-center justify-center rounded-xl bg-white border border-zinc-200 text-black hover:border-zinc-400 active:scale-95 transition-all"
              >
                <ShoppingBag className="size-4" />
                {activeOrdersCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex min-w-4 h-4 px-1 items-center justify-center rounded-full bg-black text-[9px] font-black text-white ring-2 ring-white">
                    {activeOrdersCount > 9 ? "9+" : activeOrdersCount}
                  </span>
                )}
              </button>
            )}

            {/* Hamburger Menu  -> Opens Explore More Sheet */}
            <button
              type="button"
              onClick={() => setShowExploreMoreDrawer(true)}
              title={t("Explore More / Settings", "Explore More / Settings")}
              className="flex size-9 items-center justify-center rounded-xl bg-white border border-zinc-200 text-black hover:border-zinc-400 active:scale-95 transition-all cursor-pointer"
            >
              <Menu className="size-4" />
            </button>
          </div>
        </div>

        {/* Optional Search Bar Input */}
        {showSearchBar && (
          <div className="mt-2.5 flex items-center gap-2 animate-in fade-in slide-in-from-top-1 duration-150">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-2.5 size-4 text-zinc-400" />
              <input
                type="text"
                placeholder=""
                aria-label={t("Search orders", "Search orders")}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 bg-zinc-50 pl-9 pr-3 py-1.5 text-xs font-bold text-black focus:border-black focus:outline-none focus:bg-white"
              />
            </div>
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="text-xs font-black text-zinc-500 hover:text-black"
              >
                {t("Clear", "Clear")}
              </button>
            )}
          </div>
        )}

        {/* Top Mode Segment Switcher: Orders Station vs Business Hub */}
        <div
          data-tour="partner-mode-switch"
          className="mt-2.5 flex items-center p-1 rounded-xl bg-zinc-100 border border-zinc-200"
        >
          <button
            type="button"
            onClick={() => handleSwitchMode("orders")}
            className={`flex-1 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer text-center ${
              activeMode === "orders"
                ? "bg-black text-white shadow-xs"
                : "text-zinc-600 hover:text-black"
            }`}
          >
            {t("Orders Station", "Orders Station")} ({activeOrdersCount})
          </button>
          <button
            type="button"
            onClick={() => handleSwitchMode("hub")}
            className={`flex-1 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer text-center ${
              activeMode === "hub"
                ? "bg-black text-white shadow-xs"
                : "text-zinc-600 hover:text-black"
            }`}
          >
            {t("Business Hub", "Business Hub")}
          </button>
        </div>

        {/* Canonical Zomato Stage Pills (Only in Orders Mode) */}
        {activeMode === "orders" && (
          <div className="no-scrollbar mt-2.5 flex items-center gap-2 overflow-x-auto pb-0.5">
            {[
              { id: "preparing" as const, label: t("Preparing", "Preparing"), count: stageCounts.preparing },
              { id: "handover" as const, label: t("Handover", "Handover"), count: stageCounts.handover },
              { id: "ready" as const, label: t("Ready", "Ready"), count: stageCounts.ready },
              {
                id: "out_for_delivery" as const,
                label: t("Out for delivery", "Out for delivery"),
                count: stageCounts.outForDelivery,
              },
              { id: "scheduled" as const, label: t("Scheduled", "Scheduled"), count: stageCounts.scheduled },
              { id: "completed" as const, label: t("Completed", "Completed"), count: stageCounts.completed },
              { id: "cancelled" as const, label: t("Cancelled", "Cancelled"), count: stageCounts.cancelled },
            ].map((tab) => {
              const isActive = activeStageTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveStageTab(tab.id)}
                  className={`shrink-0 flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition-all active:scale-95 cursor-pointer ${
                    isActive
                      ? "bg-zinc-950 text-white font-black shadow-xs border border-zinc-900"
                      : "border border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-black"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[9px] font-black ${
                      isActive ? "bg-zinc-800 text-white" : "bg-zinc-100 text-zinc-700"
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* Quick Merchant Tools: Counter POS, Bag Tag Scanner, Rain Mode */}
      <div className="px-4 pt-3 bg-white">
        <QuickMerchantToolsBar
          orders={orders}
          onOrderCreated={() => {
            void refreshOrders();
          }}
          onSelectOrder={(orderId) => {
            navigate({ to: partnerRoutes.orderDetails, params: { orderId } });
          }}
        />
      </div>

      {/* ========================================================================= */}
      {/* 2. MODE 1: OPERATIONAL KITCHEN / ORDER QUEUE MODE                         */}
      {/* ========================================================================= */}
      {activeMode === "orders" && (() => {
        const stageTabLabel =
          activeStageTab === "preparing"
            ? "Preparing"
            : activeStageTab === "ready"
              ? "Ready"
              : activeStageTab === "out_for_delivery"
                ? "Out for delivery"
                : activeStageTab === "scheduled"
                  ? "Scheduled"
                  : activeStageTab === "completed"
                    ? "Completed"
                    : "Cancelled";
        return (
        <div className="space-y-4 px-4 pt-3 bg-white">
          {/* Header indicator */}
          <div className="flex items-center justify-between">
            <h2 className="text-base font-black tracking-tight text-black capitalize">
              {t(stageTabLabel, stageTabLabel)} {t("Orders", "Orders")} ({displayedOrders.length})
            </h2>
            <button
              type="button"
              onClick={() => void refreshOrders()}
              className="text-xs font-bold text-zinc-500 hover:text-black flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="size-3.5" />
              <span>{t("Refresh", "Refresh")}</span>
            </button>
          </div>

          {/* Orders List / Empty State */}
          <div className="space-y-3">
            {displayedOrders.length === 0 ? (
              <div className="rounded-2xl border border-zinc-200 bg-white p-10 text-center shadow-xs space-y-4">
                <div
                  className={`mx-auto size-16 flex items-center justify-center rounded-2xl ${
                    isOnline
                      ? "bg-zinc-100 border border-zinc-200 text-zinc-700"
                      : "bg-zinc-100 border border-zinc-200 text-zinc-500"
                  }`}
                >
                  {isOnline ? (
                    <Store className="size-8 stroke-[1.5]" />
                  ) : (
                    <PowerOff className="size-8 stroke-[1.5]" />
                  )}
                </div>
                <div>
                  <h4 className="text-base font-black text-black">
                    {isOnline
                      ? activeStageTab === "preparing"
                        ? t("Waiting for new orders", "Waiting for new orders")
                        : t(
                            'No orders in "{stage}"',
                            { stage: t(stageTabLabel, stageTabLabel) },
                            'No orders in "{stage}"'
                          )
                      : pauseMode === "timed" && countdownLabel
                        ? t("Store on Timed Break", "Store on Timed Break")
                        : pauseMode === "closing_today"
                          ? t("Closed for Today", "Closed for Today")
                          : t("Manual Hold — Store Offline", "Manual Hold — Store Offline")}
                  </h4>
                  {!isOnline && pauseMode === "timed" && countdownLabel ? (
                    <div className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-black text-rose-700 tabular-nums">
                      <Clock className="size-3.5" />
                      <span>
                        {t("Auto-resumes in", "Auto-resumes in")} {countdownLabel}
                      </span>
                    </div>
                  ) : null}
                  <p className="mt-1.5 text-xs font-medium text-zinc-600 max-w-xs mx-auto leading-relaxed">
                    {isOnline
                      ? t(
                          "New customer laundry orders in {location} will appear here.",
                          { location: locationName },
                          "New customer laundry orders in {location} will appear here."
                        )
                      : pauseMode === "timed" && countdownLabel
                        ? t(
                            "Countdown stays active and will automatically bring your store back Live.",
                            "Countdown stays active and will automatically bring your store back Live."
                          )
                        : pauseMode === "closing_today"
                          ? t(
                              "Store stays offline until your next scheduled opening.",
                              "Store stays offline until your next scheduled opening."
                            )
                          : t(
                              "Never auto-opens — stays paused until you switch Live.",
                              "Never auto-opens — stays paused until you switch Live."
                            )}
                  </p>
                  {!isOnline && (
                    <button
                      type="button"
                      onClick={() => setShowStatusConfirmModal(true)}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 px-5 py-2.5 text-xs font-black text-white shadow-xs active:scale-95 transition-all cursor-pointer"
                    >
                      <Radio className="size-3.5" />
                      <span>{t("Switch Store Online", "Switch Store Online")}</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              displayedOrders.map((order) => {
                const stepIdx = getStageTimelineIndex(order.canonicalStatus || order.status || order.stage);
                const isNew = order.stage === "new";
                const placedInfo = formatOrderPlacedTime(
                  (order as any).placedAt || (order as any).placedAtRaw || order.placedAt
                );
                const rawCustomerName = getDisplayCustomerName(order.customerName);
                const displayCustomerName =
                  rawCustomerName === "QuickPress Customer"
                    ? t("QuickPress Customer", "QuickPress Customer")
                    : rawCustomerName;
                const stageLabelText = getPartnerOrderStatusLabel(order);

                return (
                  <div
                    key={order.id}
                    onClick={(e) => {
                      const target = e.target as HTMLElement;
                      if (target.closest("button, a, input")) return;
                      navigate({ to: partnerRoutes.orderDetails, params: { orderId: order.id } });
                    }}
                    className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5 shadow-xs transition-all hover:border-zinc-400 cursor-pointer space-y-3.5"
                  >
                    {/* Top Bar: Order Code + Tag + Services + Status Pill */}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="inline-flex items-center rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs font-black text-zinc-950 tracking-wide shadow-2xs">
                          #{order.code}
                        </span>
                        {isNew && (
                          <OrderSlaAcceptanceTimer
                            placedAt={(order as any).placedAt || (order as any).placedAtRaw}
                            deadline={(order as any).partnerAcceptDeadline}
                            isNew={isNew}
                          />
                        )}
                        <PrintBagTagButton order={order} />
                        {order.services && order.services.length > 0 ? (
                          <span className="truncate rounded-lg bg-zinc-100 border border-zinc-200 px-2 py-0.5 text-[11px] font-bold text-zinc-800">
                            {order.services.join(", ")}
                          </span>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-black uppercase tracking-wider bg-zinc-100 text-black border border-zinc-200">
                          <span
                            className={`size-1.5 rounded-full ${
                              isNew ? "bg-amber-500" : "bg-black"
                            }`}
                          />
                          {t(stageLabelText, stageLabelText)}
                        </span>
                      </div>
                    </div>

                    {/* Order Arrival Time Strip */}
                    <div className="flex items-center justify-between rounded-xl bg-zinc-50 border border-zinc-200 px-3 py-2 text-xs">
                      <div className="flex items-center gap-2">
                        <div className="size-6 rounded-lg bg-black flex items-center justify-center text-white shrink-0">
                          <Clock className="size-3.5" />
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-zinc-500 text-[11px] uppercase tracking-wider">
                            {t("Arrived:", "Arrived:")}
                          </span>
                          <span className="font-black text-black text-[12px] tracking-tight">
                            {placedInfo.time}
                          </span>
                          <span className="text-zinc-400 text-[11px]">•</span>
                          <span className="font-semibold text-zinc-700 text-[11px]">
                            {placedInfo.date}
                          </span>
                        </div>
                      </div>
                      <span className="rounded-md bg-white border border-zinc-200 px-2 py-0.5 text-[10px] font-black text-black">
                        {placedInfo.relative}
                      </span>
                    </div>

                    {/* Customer Info & Direct Call Action */}
                    <div className="flex items-center justify-between gap-3 rounded-xl bg-zinc-50/70 p-3 border border-zinc-200 flex-wrap">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-zinc-950 text-white font-black text-xs shadow-xs">
                          {getCustomerInitials(order.customerName)}
                        </div>
                        <div className="min-w-0">
                          <h4 className="text-sm font-black text-black truncate">
                            {displayCustomerName}
                          </h4>
                          <p className="text-[11px] font-bold text-black flex items-center gap-1.5">
                            <span className="text-black font-black">
                              {order.customerRating && order.customerRating > 0 ? order.customerRating.toFixed(1) : "5.0"}
                            </span>
                            <span>•</span>
                            <span>
                              {order.customerOrders
                                ? `${order.customerOrders} ${t("orders", "orders")}`
                                : t("Verified Customer", "Verified Customer")}
                            </span>
                          </p>
                        </div>
                      </div>

                      <DirectContactActions
                        customerName={order.customerName}
                        customerPhone={order.customerPhone}
                        orderCode={order.code}
                        riderName={order.assignedRider?.name || (order as any).rider?.name}
                        riderPhone={order.assignedRider?.phone || (order as any).rider?.phone}
                      />
                    </div>

                    {/* Visual Garment Summary Chips */}
                    <div className="rounded-xl bg-white p-2.5 border border-zinc-200 space-y-1">
                      <div className="flex items-center justify-between text-[10px] font-black uppercase text-black tracking-wider">
                        <span>{t("Garments Summary", "Garments Summary")}</span>
                        <span className="text-zinc-500 font-bold">
                          {order.itemCount} {t("pieces", "pieces")}
                        </span>
                      </div>
                      <GarmentSummaryChips
                        items={order.items}
                        itemCount={order.itemCount}
                        services={order.services}
                      />
                    </div>

                    {/* Order Details & Pure Order Price (Strict: No Deductions Shown!) */}
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <button
                        type="button"
                        onClick={() => toggleItemsExpanded(order.id)}
                        className={`rounded-xl p-2 border transition-all cursor-pointer text-center flex flex-col items-center justify-center group ${
                          expandedItemsOrderIds[order.id]
                            ? "bg-zinc-100 border-zinc-400 text-black shadow-xs"
                            : "bg-white border-zinc-200 hover:bg-zinc-50 text-black"
                        }`}
                        title={t("Click to view item details", "Click to view item details")}
                      >
                        <div className="flex items-center gap-1 text-[10px] font-bold uppercase text-zinc-500">
                          <ReceiptText className="size-3 text-zinc-500" />
                          <span>{t("Items", "Items")}</span>
                          <ChevronDown
                            className={`size-3 transition-transform duration-200 ${
                              expandedItemsOrderIds[order.id] ? "rotate-180" : ""
                            }`}
                          />
                        </div>
                        <p className="text-xs font-black mt-0.5 text-black">
                          {order.itemCount} {t("items", "items")}
                        </p>
                      </button>

                      {/* Pure Order Price: Full Order Value (No commission / deductions) */}
                      <div className="rounded-xl bg-white p-2 border border-zinc-200">
                        <p className="text-[10px] font-bold uppercase text-zinc-500">
                          {t("Order Price", "Order Price")}
                        </p>
                        <p className="text-xs font-black text-black mt-0.5">₹{order.amount}</p>
                      </div>

                      <div className="rounded-xl bg-white p-2 border border-zinc-200">
                        <p className="text-[10px] font-bold uppercase text-zinc-500">
                          {t("Schedule", "Schedule")}
                        </p>
                        <p className="text-xs font-black text-black mt-0.5 truncate">
                          {order.pickupTime || order.deliveryEta || t("15-30 mins", "15-30 mins")}
                        </p>
                      </div>
                    </div>

                    {/* Expandable Items Breakdown */}
                    {expandedItemsOrderIds[order.id] && (
                      <div className="rounded-xl bg-zinc-50 border border-zinc-200 p-3 space-y-2 animate-in fade-in duration-150">
                        <div className="flex items-center justify-between pb-1.5 border-b border-zinc-200 text-[11px] font-black uppercase tracking-wider text-black">
                          <span className="flex items-center gap-1.5 text-black">
                            <ReceiptText className="size-3.5" />
                            {t("Items Breakdown", "Items Breakdown")}
                          </span>
                          <span className="text-[10px] font-bold text-zinc-500">
                            {order.items?.length || 0} {t("items", "items")}
                          </span>
                        </div>

                        {(!order.items || order.items.length === 0) ? (
                          <div className="py-2.5 text-center text-xs text-black font-medium bg-white rounded-lg border border-zinc-200">
                            {t("Standard Laundry Service", "Standard Laundry Service")} ·{" "}
                            {t("Total:", "Total:")} ₹{order.amount}
                          </div>
                        ) : (
                          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                            {order.items.map((item, idx) => (
                              <div
                                key={item.id || idx}
                                className="flex items-center justify-between py-1.5 px-2.5 rounded-lg bg-white border border-zinc-200 text-xs shadow-xs"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-zinc-100 text-[10px] font-black text-black border border-zinc-200">
                                    {item.qty || 1}×
                                  </span>
                                  <div className="min-w-0">
                                    <p className="font-black truncate text-black">{item.name}</p>
                                    {item.service && (
                                      <p className="text-[10px] text-zinc-500 capitalize">{item.service}</p>
                                    )}
                                  </div>
                                </div>
                                <div className="text-right shrink-0 font-black text-black pl-2">
                                  <span>₹{(item.qty || 1) * (item.price || 0)}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="flex items-center justify-between pt-2 border-t border-zinc-200 text-xs font-black text-black">
                          <span className="text-zinc-600 uppercase text-[10px] tracking-wider">
                            {t("Order Value", "Order Value")}
                          </span>
                          <span className="text-sm font-black text-black">₹{order.amount}</span>
                        </div>
                      </div>
                    )}

                    {/* Timeline */}
                    <div className="rounded-xl bg-zinc-50/60 p-3 border border-zinc-200">
                      <div className="flex items-center justify-between text-[9px] font-black uppercase">
                        {[
                          { key: "placed", label: t("Placed", "Placed") },
                          { key: "accepted", label: t("Accepted", "Accepted") },
                          { key: "pickup", label: t("Pickup", "Pickup") },
                          {
                            key: "cleaning",
                            label:
                              order.stage === "at_partner" && !Boolean((order as any).partnerHandoverConfirmed)
                                ? t("Handover", "Handover")
                                : t("Cleaning", "Cleaning"),
                          },
                          { key: "ready", label: t("Ready", "Ready") },
                        ].map((step, idx) => {
                          const isDone = idx < stepIdx;
                          const isCurrent = idx === stepIdx;
                          return (
                            <div key={step.key} className="flex flex-1 flex-col items-center relative">
                              {idx > 0 && (
                                <div
                                  className={`absolute top-2.5 -left-1/2 w-full h-[2px] -z-0 transition-colors ${
                                    idx <= stepIdx ? "bg-black" : "bg-zinc-200"
                                  }`}
                                />
                              )}
                              <div
                                className={`relative z-10 flex size-5 items-center justify-center rounded-full text-[10px] font-black transition-all ${
                                  isCurrent
                                    ? "border-2 border-black bg-white text-black font-black"
                                    : isDone
                                      ? "bg-black text-white"
                                      : "bg-zinc-200 text-zinc-500"
                                }`}
                              >
                                {isDone ? "✓" : isCurrent ? "✓" : idx + 1}
                              </div>
                              <span
                                className={`mt-1.5 text-[9px] tracking-tight ${
                                  isCurrent
                                    ? "text-black font-black"
                                    : isDone
                                      ? "text-black font-bold"
                                      : "text-zinc-500 font-semibold"
                                }`}
                              >
                                {step.label}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Ready state OTP input (QuickPress Captain orders only; Own-Fleet uses Send Store Rider modal) */}
                    {order.stage === "ready" &&
                      !(order.usesOwnRiders || order.deliveryFleetMode === "partner_own_fleet") && (
                      <CardHandoverOtpInput
                        orderId={order.id}
                        orderCode={order.code}
                        onVerifyOtp={verifyDispatchOtp}
                      />
                    )}

                    {/* Action Buttons */}
                    <div className="flex items-center gap-2.5 pt-1.5 border-t border-zinc-100">
                      <button
                        type="button"
                        onClick={() =>
                          navigate({
                            to: partnerRoutes.orderDetails,
                            params: { orderId: order.id },
                          })
                        }
                        className="flex-1 flex items-center justify-center gap-1.5 rounded-full border border-zinc-200 bg-white hover:bg-zinc-50 py-2.5 px-3 text-xs font-bold text-black active:scale-95 shadow-xs transition-all cursor-pointer"
                      >
                        <FileText className="size-3.5 text-zinc-500" />
                        <span>{t("Order Details", "Order Details")}</span>
                      </button>

                      {isNew ? (
                        <div className="flex-1 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleAction(order, "reject")}
                            className="flex items-center justify-center gap-1 rounded-full border border-rose-200 bg-rose-50 hover:bg-rose-100 py-2.5 px-3.5 text-xs font-bold text-rose-700 active:scale-95 transition-all cursor-pointer shadow-xs"
                          >
                            <X className="size-3.5" />
                            <span>{t("Reject", "Reject")}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAction(order, "accept")}
                            className="flex-1 flex items-center justify-center gap-1.5 rounded-full bg-blue-600 hover:bg-blue-700 py-2.5 px-3 text-xs font-black text-white active:scale-95 shadow-xs transition-all cursor-pointer"
                          >
                            <Check className="size-3.5" />
                            <span>{t("Accept", "Accept")}</span>
                          </button>
                        </div>
                      ) : order.stage === "cancelled" || (order.stage as string) === "refunded" || Boolean(order.cancelReason) ? (
                        <button
                          type="button"
                          onClick={() => handleAction(order, "view_reason")}
                          className="flex-1 flex items-center justify-center gap-1.5 rounded-full bg-rose-600 hover:bg-rose-700 py-2.5 px-3 text-xs font-black text-white active:scale-95 shadow-xs transition-all cursor-pointer"
                        >
                          <span>{t("Cancelled", "Cancelled")}</span>
                        </button>
                      ) : order.stage === "completed" || (order.stage as string) === "delivered" ? (
                        <button
                          type="button"
                          onClick={() =>
                            navigate({
                              to: partnerRoutes.orderDetails,
                              params: { orderId: order.id },
                            })
                          }
                          className="flex-1 flex items-center justify-center gap-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 py-2.5 px-3 text-xs font-black text-white active:scale-95 shadow-xs transition-all cursor-pointer"
                        >
                          <Check className="size-3.5" />
                          <span>{t("Delivered ✓", "Delivered ✓")}</span>
                        </button>
                      ) : order.stage === "accepted" || order.stage === "pickup_pending" ? (
                        (order.usesOwnRiders || order.deliveryFleetMode === "partner_own_fleet") ? (
                          <button
                            type="button"
                            onClick={() => setOwnFleetModal({ order, mode: "pickup" })}
                            className="flex-1 flex items-center justify-center gap-1.5 rounded-full bg-zinc-950 hover:bg-zinc-800 py-2.5 px-3 text-xs font-black text-white active:scale-95 shadow-xs transition-all cursor-pointer"
                          >
                            <ShieldCheck className="size-3.5" />
                            <span>{t("Verify Pickup (OTP)", "Verify Pickup (OTP)")}</span>
                            <ArrowRight className="size-3.5" />
                          </button>
                        ) : (
                          <div className="flex-1 flex items-center justify-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 py-2.5 px-3 text-xs font-bold text-zinc-800 shadow-xs">
                            <Bike className="size-3.5 text-zinc-700" />
                            <span>{t("Clothes En Route", "Clothes En Route")}</span>
                          </div>
                        )
                      ) : order.stage === "at_partner" ? (
                        !Boolean((order as any).partnerHandoverConfirmed) ? (
                          <button
                            type="button"
                            onClick={() => handleAction(order, "confirm_handover")}
                            className="flex-1 flex items-center justify-center gap-1.5 rounded-full bg-[#05AC5F] hover:bg-[#048A4C] py-2.5 px-3 text-xs font-black text-white active:scale-95 shadow-xs transition-all cursor-pointer"
                          >
                            <ShieldCheck className="size-3.5" />
                            <span>{t("Confirm Handover", "Confirm Handover")}</span>
                            <ArrowRight className="size-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleAction(order, "start_washing")}
                            className="flex-1 flex items-center justify-center gap-1.5 rounded-full bg-black hover:bg-zinc-800 py-2.5 px-3 text-xs font-black text-white active:scale-95 shadow-xs transition-all cursor-pointer"
                          >
                            <span>{t("Start Cleaning", "Start Cleaning")}</span>
                            <ArrowRight className="size-3.5" />
                          </button>
                        )
                      ) : order.stage === "washing" || order.stage === "dry_cleaning" || order.stage === "ironing" ? (
                        <button
                          type="button"
                          onClick={() => handleAction(order, "mark_ready")}
                          className="flex-1 flex items-center justify-center gap-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 py-2.5 px-3 text-xs font-black text-white active:scale-95 shadow-xs transition-all cursor-pointer"
                        >
                          <span>{t("Mark Ready ✓", "Mark Ready ✓")}</span>
                          <ArrowRight className="size-3.5" />
                        </button>
                      ) : order.stage === "ready" ? (
                        (order.usesOwnRiders || order.deliveryFleetMode === "partner_own_fleet") ? (
                          <button
                            type="button"
                            onClick={() => setOwnFleetModal({ order, mode: "dispatch" })}
                            className="flex-1 flex items-center justify-center gap-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 py-2.5 px-3 text-xs font-black text-white active:scale-95 shadow-xs transition-all cursor-pointer"
                          >
                            <Bike className="size-4" />
                            <span>{t("Send Store Rider", "Send Store Rider")}</span>
                            <ArrowRight className="size-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedManageOrder(order);
                              setHubDispatchOtp("");
                            }}
                            className="flex-1 flex items-center justify-center gap-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 py-2.5 px-3 text-xs font-black text-white active:scale-95 shadow-xs transition-all cursor-pointer"
                          >
                            <ShieldCheck className="size-4" />
                            <span>{t("Handover (OTP)", "Handover (OTP)")}</span>
                            <ArrowRight className="size-3.5" />
                          </button>
                        )
                      ) : (order.usesOwnRiders || order.deliveryFleetMode === "partner_own_fleet") &&
                        (order.stage === "out_for_delivery" || (order.stage as string) === "dispatch_otp_verified") ? (
                        <button
                          type="button"
                          onClick={() => setOwnFleetModal({ order, mode: "deliver" })}
                          className="flex-1 flex items-center justify-center gap-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 py-2.5 px-3 text-xs font-black text-white active:scale-95 shadow-xs transition-all cursor-pointer"
                        >
                          <CheckCircle2 className="size-4" />
                          <span>{t("Deliver (OTP)", "Deliver (OTP)")}</span>
                          <ArrowRight className="size-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            navigate({
                              to: partnerRoutes.orderDetails,
                              params: { orderId: order.id },
                            })
                          }
                          className="flex-1 flex items-center justify-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 py-2.5 px-3 text-xs font-black text-zinc-950 active:scale-95 shadow-xs transition-all cursor-pointer"
                        >
                          <span>{t("Manage Order", "Manage Order")}</span>
                          <ArrowRight className="size-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* 3. MODE 2: BUSINESS HUB & FINANCE MODE                                    */}
      {/* ========================================================================= */}
      {activeMode === "hub" && (
        <div className="space-y-4 px-4 pt-3 bg-white">
          {/* Today's Overview Card: Flat Crisp Pure White Card with Date Filter Pills */}
          <div className="relative overflow-hidden rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-zinc-100">
              <div>
                <p className="text-[11px] font-black uppercase tracking-wider text-black">
                  {overviewMetrics.title}
                </p>
                <div className="mt-1 flex items-baseline gap-2">
                  <h3 className="text-3xl font-black tracking-tight text-black">
                    ₹{overviewMetrics.sales.toLocaleString("en-IN")}
                  </h3>
                  <span className="text-xs font-bold text-black">
                    {t("Total Sales", "Total Sales")}
                  </span>
                </div>
              </div>

              {/* Date Filter Pills */}
              <div className="flex items-center gap-1 bg-zinc-100 p-1 rounded-xl border border-zinc-200 self-start sm:self-auto overflow-x-auto max-w-full no-scrollbar">
                {(["today", "yesterday", "week", "month", "all"] as const).map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => setOverviewTimeframe(tf)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-black transition-all cursor-pointer whitespace-nowrap ${
                      overviewTimeframe === tf
                        ? "bg-black text-white shadow-xs"
                        : "text-zinc-600 hover:text-black"
                    }`}
                  >
                    {tf === "today"
                      ? t("Today", "Today")
                      : tf === "yesterday"
                        ? t("Yesterday", "Yesterday")
                        : tf === "week"
                          ? t("Week", "Week")
                          : tf === "month"
                            ? t("Month", "Month")
                            : t("All Time", "All Time")}
                  </button>
                ))}
              </div>
            </div>

            {/* Total Orders Strip */}
            <div className="mt-3 flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-500">
                {t("Orders during selected period", "Orders during selected period")}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-3 py-1 text-xs font-black text-black border border-zinc-200 shadow-xs">
                {overviewMetrics.totalOrders} {t("Total Orders", "Total Orders")}
              </span>
            </div>

            {/* Order Flow Progress: Flat 4-Column Divided Grid */}
            <div className="mt-3 grid grid-cols-4 rounded-xl border border-zinc-200 bg-zinc-50/60 divide-x divide-zinc-200 overflow-hidden text-center">
              <div className="py-2.5 px-1">
                <p className="text-[10px] font-black uppercase text-black tracking-wider">
                  {t("NEW", "NEW")}
                </p>
                <p className="mt-0.5 text-lg font-black text-black">{overviewMetrics.newOrders}</p>
              </div>
              <div className="py-2.5 px-1">
                <p className="text-[10px] font-black uppercase text-black tracking-wider">
                  {t("ACCEPTED", "ACCEPTED")}
                </p>
                <p className="mt-0.5 text-lg font-black text-black">{overviewMetrics.accepted}</p>
              </div>
              <div className="py-2.5 px-1">
                <p className="text-[10px] font-black uppercase text-black tracking-wider">
                  {t("IN WASH", "IN WASH")}
                </p>
                <p className="mt-0.5 text-lg font-black text-black">{overviewMetrics.inWash}</p>
              </div>
              <div className="py-2.5 px-1">
                <p className="text-[10px] font-black uppercase text-black tracking-wider">
                  {t("READY", "READY")}
                </p>
                <p className="mt-0.5 text-lg font-black text-black">{overviewMetrics.ready}</p>
              </div>
            </div>
          </div>

          {/* Quick Shortcuts Grid (Clean 6 Tiles matching Zomato Hub) */}
          <div>
            <h3 className="px-1 text-xs font-black uppercase tracking-wider text-black mb-2">
              {t("Business Operations", "Business Operations")}
            </h3>
            <div className="grid grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => navigate({ to: partnerRoutes.earnings })}
                className="flex flex-col items-center justify-center rounded-2xl border border-zinc-200 bg-white p-3 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
              >
                <div className="flex size-10 items-center justify-center rounded-xl bg-zinc-100 text-black">
                  <DollarSign className="size-5" />
                </div>
                <p className="mt-1.5 text-[11px] font-black text-black">
                  {t("Weekly Payouts", "Weekly Payouts")}
                </p>
              </button>

              <button
                type="button"
                onClick={() => navigate({ to: partnerRoutes.services })}
                className="flex flex-col items-center justify-center rounded-2xl border border-zinc-200 bg-white p-3 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
              >
                <div className="flex size-10 items-center justify-center rounded-xl bg-zinc-100 text-black">
                  <Package className="size-5" />
                </div>
                <p className="mt-1.5 text-[11px] font-black text-black">
                  {t("Services & Menu", "Services & Menu")}
                </p>
              </button>

              <button
                type="button"
                onClick={() => navigate({ to: partnerRoutes.reviews })}
                className="flex flex-col items-center justify-center rounded-2xl border border-zinc-200 bg-white p-3 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
              >
                <div className="flex size-10 items-center justify-center rounded-xl bg-zinc-100 text-black">
                  <Star className="size-5" />
                </div>
                <p className="mt-1.5 text-[11px] font-black text-black">
                  {t("Reviews & Ratings", "Reviews & Ratings")}
                </p>
              </button>

              <button
                type="button"
                onClick={() => navigate({ to: partnerRoutes.analytics })}
                className="flex flex-col items-center justify-center rounded-2xl border border-zinc-200 bg-white p-3 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
              >
                <div className="flex size-10 items-center justify-center rounded-xl bg-zinc-100 text-black">
                  <TrendingUp className="size-5" />
                </div>
                <p className="mt-1.5 text-[11px] font-black text-black">
                  {t("Insights & Growth", "Insights & Growth")}
                </p>
              </button>

              <button
                type="button"
                onClick={() => navigate({ to: partnerRoutes.settings })}
                className="flex flex-col items-center justify-center rounded-2xl border border-zinc-200 bg-white p-3 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
              >
                <div className="flex size-10 items-center justify-center rounded-xl bg-zinc-100 text-black">
                  <Clock className="size-5" />
                </div>
                <p className="mt-1.5 text-[11px] font-black text-black">
                  {t("Store Timings", "Store Timings")}
                </p>
              </button>

              <button
                type="button"
                onClick={() => navigate({ to: partnerRoutes.help })}
                className="flex flex-col items-center justify-center rounded-2xl border border-zinc-200 bg-white p-3 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
              >
                <div className="flex size-10 items-center justify-center rounded-xl bg-zinc-100 text-black">
                  <Headphones className="size-5" />
                </div>
                <p className="mt-1.5 text-[11px] font-black text-black">
                  {t("Help & Support", "Help & Support")}
                </p>
              </button>
            </div>
          </div>

          {/* Daily Analytics Performance */}
          <DailyAnalyticsSection orders={orders} earnings={earningsData} />
        </div>
      )}

      {/* ========================================================================= */}
      {/* 4. EXPLORE MORE DRAWER (Exact 1:1 Match of Video 01:09)                   */}
      {/* ========================================================================= */}
      {showExploreMoreDrawer && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <div
            onClick={() => setShowExploreMoreDrawer(false)}
            className="absolute inset-0 bg-black/60 backdrop-blur-xs transition-opacity"
          />
          <div className="relative w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-zinc-200 bg-white p-5 shadow-2xl animate-in slide-in-from-bottom duration-250">
            {/* Drawer Header */}
            <div className="flex items-center justify-between pb-3 border-b border-zinc-200">
              <h3 className="text-base font-black text-black tracking-tight">
                {t("Explore More", "Explore More")}
              </h3>
              <button
                type="button"
                onClick={() => setShowExploreMoreDrawer(false)}
                aria-label={t("Close", "Close")}
                className="flex size-8 items-center justify-center rounded-full bg-zinc-100 text-zinc-600 hover:text-black active:scale-95 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            {/* Profile Section */}
            <div className="mt-4 flex items-center justify-between rounded-2xl border border-zinc-200 bg-zinc-50 p-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="size-12 rounded-2xl overflow-hidden border border-zinc-300 bg-white flex items-center justify-center shrink-0">
                  {shopLogo ? (
                    <img src={shopLogo} alt={shopName} className="size-full object-cover" />
                  ) : (
                    <Store className="size-6 text-zinc-800" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h4 className="text-sm font-black text-black truncate">{shopName}</h4>
                    <span className="rounded bg-black px-1.5 py-0.2 text-[9px] font-black text-white shrink-0">
                      {t("OWNER", "OWNER")}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-zinc-600 truncate mt-0.5">
                    {session?.ownerName || t("Merchant Partner", "Merchant Partner")} •{" "}
                    {session?.phone || "+91 95484 21376"}
                  </p>
                </div>
              </div>

              <span
                className={`size-2.5 rounded-full shrink-0 ring-4 ring-white ${
                  isOnline ? "bg-emerald-500" : "bg-zinc-400"
                }`}
              />
            </div>

            {/* 5 Organized Category Grids */}
            <div className="mt-5 space-y-5">
              {/* Category 1: Manage Outlet */}
              <div>
                <p className="px-1 text-xs font-black uppercase tracking-wider text-zinc-500">
                  {t("Manage Outlet", "Manage Outlet")}
                </p>
                <div className="mt-2 grid grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowExploreMoreDrawer(false);
                      navigate({ to: partnerRoutes.shop });
                    }}
                    className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white p-2.5 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
                  >
                    <Store className="size-5 text-black" />
                    <span className="mt-1.5 text-[10px] font-bold text-black leading-tight">
                      {t("Outlet info", "Outlet info")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExploreMoreDrawer(false);
                      navigate({ to: partnerRoutes.settings });
                    }}
                    className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white p-2.5 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
                  >
                    <Clock className="size-5 text-black" />
                    <span className="mt-1.5 text-[10px] font-bold text-black leading-tight">
                      {t("Timings", "Timings")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExploreMoreDrawer(false);
                      navigate({ to: partnerRoutes.settings });
                    }}
                    className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white p-2.5 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
                  >
                    <Phone className="size-5 text-black" />
                    <span className="mt-1.5 text-[10px] font-bold text-black leading-tight">
                      {t("Phones", "Phones")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExploreMoreDrawer(false);
                      navigate({ to: partnerRoutes.settings });
                    }}
                    className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white p-2.5 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
                  >
                    <Users className="size-5 text-black" />
                    <span className="mt-1.5 text-[10px] font-bold text-black leading-tight">
                      {t("Staff", "Staff")}
                    </span>
                  </button>
                </div>
              </div>

              {/* Category 2: Settings */}
              <div>
                <p className="px-1 text-xs font-black uppercase tracking-wider text-zinc-500">
                  {t("Settings", "Settings")}
                </p>
                <div className="mt-2 grid grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowExploreMoreDrawer(false);
                      navigate({ to: partnerRoutes.settings });
                    }}
                    className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white p-2.5 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
                  >
                    <Sliders className="size-5 text-black" />
                    <span className="mt-1.5 text-[10px] font-bold text-black leading-tight">
                      {t("Settings", "Settings")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExploreMoreDrawer(false);
                      navigate({ to: partnerRoutes.settings });
                    }}
                    className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white p-2.5 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
                  >
                    <Bell className="size-5 text-black" />
                    <span className="mt-1.5 text-[10px] font-bold text-black leading-tight">
                      {t("Alerts", "Alerts")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExploreMoreDrawer(false);
                      navigate({ to: partnerRoutes.settings });
                    }}
                    className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white p-2.5 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
                  >
                    <MapPin className="size-5 text-black" />
                    <span className="mt-1.5 text-[10px] font-bold text-black leading-tight">
                      {t("Delivery", "Delivery")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const next = !isRushHour;
                      setIsRushHour(next);
                      try {
                        await updateOperationsConfig({ rushHour: next });
                        toast.success(
                          next
                            ? t("Rush Hour turned ON (+15 min buffer)", "Rush Hour turned ON (+15 min buffer)")
                            : t("Rush Hour turned OFF", "Rush Hour turned OFF")
                        );
                      } catch (err: any) {
                        setIsRushHour(!next);
                        toast.error(err?.message || t("Could not update Rush Hour setting", "Could not update Rush Hour setting"));
                      }
                    }}
                    className={`flex flex-col items-center justify-center rounded-xl border p-2.5 text-center shadow-xs active:scale-95 transition-transform cursor-pointer ${
                      isRushHour ? "bg-amber-50 border-amber-300 text-amber-900" : "bg-white border-zinc-200 text-black hover:bg-zinc-50"
                    }`}
                  >
                    <Zap className="size-5" />
                    <span className="mt-1.5 text-[10px] font-bold leading-tight">
                      {isRushHour ? t("Rush ON", "Rush ON") : t("Rush Hour", "Rush Hour")}
                    </span>
                  </button>
                </div>
              </div>

              {/* Category 3: Orders */}
              <div>
                <p className="px-1 text-xs font-black uppercase tracking-wider text-zinc-500">
                  {t("Orders", "Orders")}
                </p>
                <div className="mt-2 grid grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowExploreMoreDrawer(false);
                      navigate({ to: partnerRoutes.orders });
                    }}
                    className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white p-2.5 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
                  >
                    <History className="size-5 text-black" />
                    <span className="mt-1.5 text-[10px] font-bold text-black leading-tight">
                      {t("History", "History")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExploreMoreDrawer(false);
                      navigate({ to: partnerRoutes.help });
                    }}
                    className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white p-2.5 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
                  >
                    <AlertTriangle className="size-5 text-black" />
                    <span className="mt-1.5 text-[10px] font-bold text-black leading-tight">
                      {t("Complaints", "Complaints")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExploreMoreDrawer(false);
                      navigate({ to: partnerRoutes.reviews });
                    }}
                    className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white p-2.5 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
                  >
                    <Star className="size-5 text-black" />
                    <span className="mt-1.5 text-[10px] font-bold text-black leading-tight">
                      {t("Reviews", "Reviews")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExploreMoreDrawer(false);
                      navigate({ to: partnerRoutes.services });
                    }}
                    className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white p-2.5 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
                  >
                    <Package className="size-5 text-black" />
                    <span className="mt-1.5 text-[10px] font-bold text-black leading-tight">
                      {t("Rate Card", "Rate Card")}
                    </span>
                  </button>
                </div>
              </div>

              {/* Category 4: Help */}
              <div>
                <p className="px-1 text-xs font-black uppercase tracking-wider text-zinc-500">
                  {t("Help & Support", "Help & Support")}
                </p>
                <div className="mt-2 grid grid-cols-4 gap-2">
                  <a
                    href="tel:+919258730561"
                    className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white p-2.5 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
                  >
                    <Headphones className="size-5 text-black" />
                    <span className="mt-1.5 text-[10px] font-bold text-black leading-tight">
                      {t("Helpline", "Helpline")}
                    </span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExploreMoreDrawer(false);
                      navigate({ to: partnerRoutes.help });
                    }}
                    className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white p-2.5 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
                  >
                    <HelpCircle className="size-5 text-black" />
                    <span className="mt-1.5 text-[10px] font-bold text-black leading-tight">
                      {t("Help Centre", "Help Centre")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExploreMoreDrawer(false);
                      dispatchPartnerTutorial("cards");
                    }}
                    className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white p-2.5 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
                  >
                    <BookOpen className="size-5 text-[#05AC5F]" />
                    <span className="mt-1.5 text-[10px] font-bold text-black leading-tight">
                      {t("Store Guide", "Store Guide")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExploreMoreDrawer(false);
                      navigate({ to: partnerRoutes.help });
                    }}
                    className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white p-2.5 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
                  >
                    <FileText className="size-5 text-black" />
                    <span className="mt-1.5 text-[10px] font-bold text-black leading-tight">
                      {t("Policies", "Policies")}
                    </span>
                  </button>
                </div>
              </div>

              {/* Category 5: Accounting */}
              <div>
                <p className="px-1 text-xs font-black uppercase tracking-wider text-zinc-500">
                  {t("Accounting & Payouts", "Accounting & Payouts")}
                </p>
                <div className="mt-2 grid grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowExploreMoreDrawer(false);
                      navigate({ to: partnerRoutes.earnings });
                    }}
                    className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white p-2.5 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
                  >
                    <Wallet className="size-5 text-black" />
                    <span className="mt-1.5 text-[10px] font-bold text-black leading-tight">
                      {t("Passbook", "Passbook")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExploreMoreDrawer(false);
                      navigate({ to: partnerRoutes.earnings });
                    }}
                    className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white p-2.5 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
                  >
                    <Receipt className="size-5 text-black" />
                    <span className="mt-1.5 text-[10px] font-bold text-black leading-tight">
                      {t("Invoices", "Invoices")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExploreMoreDrawer(false);
                      navigate({ to: partnerRoutes.kyc });
                    }}
                    className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white p-2.5 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
                  >
                    <FileCheck2 className="size-5 text-black" />
                    <span className="mt-1.5 text-[10px] font-bold text-black leading-tight">
                      {t("KYC Docs", "KYC Docs")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExploreMoreDrawer(false);
                      navigate({ to: partnerRoutes.earnings });
                    }}
                    className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white p-2.5 text-center shadow-xs active:scale-95 transition-transform cursor-pointer hover:bg-zinc-50"
                  >
                    <DollarSign className="size-5 text-black" />
                    <span className="mt-1.5 text-[10px] font-bold text-black leading-tight">
                      {t("Bank Details", "Bank Details")}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            {/* Red Log Out Button */}
            <div className="mt-6 pt-4 border-t border-zinc-200">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 hover:bg-rose-100 py-3 text-xs font-black text-rose-600 active:scale-95 transition-all cursor-pointer shadow-xs"
              >
                <LogOut className="size-4" />
                <span>{t("Log out", "Log out")}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 5. QUICK MANAGE ORDER POPUP MODAL (When clicking order or Handover OTP)   */}
      {/* ========================================================================= */}
      {selectedManageOrder && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div
            onClick={() => setSelectedManageOrder(null)}
            className="absolute inset-0 bg-black/50 backdrop-blur-xs transition-opacity"
          />
          <div className="relative w-full max-w-md rounded-t-3xl sm:rounded-3xl border border-zinc-200 bg-white p-5 shadow-xl animate-in slide-in-from-bottom duration-300">
            {/* Modal Header */}
            <div className="flex items-start justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-xs font-black text-zinc-950">
                    #{selectedManageOrder.code}
                  </span>
                  <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[10px] font-black uppercase text-black border border-zinc-200">
                    {t(
                      getPartnerOrderStatusLabel(selectedManageOrder),
                      getPartnerOrderStatusLabel(selectedManageOrder)
                    )}
                  </span>
                </div>
                <h3 className="mt-1 text-base font-black text-black">
                  {selectedManageOrder.customerName}
                </h3>
                <p className="text-xs text-zinc-600 font-bold">
                  {selectedManageOrder.customerOrders
                    ? `${selectedManageOrder.customerOrders} ${t("orders placed", "orders placed")} · `
                    : ""}
                  {t("Verified Customer", "Verified Customer")}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSelectedManageOrder(null)}
                aria-label={t("Close", "Close")}
                className="flex size-8 items-center justify-center rounded-full bg-zinc-100 text-zinc-500 hover:text-black active:scale-95"
              >
                <X className="size-4" />
              </button>
            </div>

            {/* Booked Items Summary */}
            <div className="mt-4 rounded-xl bg-zinc-50 p-3.5 border border-zinc-200">
              <p className="text-[11px] font-black uppercase tracking-wider text-black">
                {t("Booked Items", "Booked Items")} ({selectedManageOrder.items.length})
              </p>
              <div className="mt-2 divide-y divide-zinc-200 text-xs font-bold text-black">
                {selectedManageOrder.items.map((item) => (
                  <div key={item.id} className="flex justify-between py-1.5 first:pt-0 last:pb-0">
                    <span>{item.qty}× {item.name}</span>
                    <span>₹{item.qty * item.price}</span>
                  </div>
                ))}
              </div>
              <div className="mt-2.5 flex justify-between border-t border-zinc-300 pt-2 text-xs font-black text-black">
                <span>{t("Order Total:", "Order Total:")}</span>
                <span className="text-black font-black">₹{selectedManageOrder.amount}</span>
              </div>
            </div>

            {/* Dispatch OTP Verification Card for Handover to Captain */}
            {(selectedManageOrder.stage === "ready" ||
              String(selectedManageOrder.stage) === "dispatch_otp_pending" ||
              selectedManageOrder.status === "ready_for_delivery") && (
              <div className="mt-4 rounded-xl border border-zinc-300 bg-zinc-50 p-4 shadow-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="flex size-7 items-center justify-center rounded-xl bg-black text-white shadow-xs">
                      <ShieldCheck className="size-4" />
                    </div>
                    <div>
                      <span className="text-[11px] font-black uppercase tracking-wider text-black block">
                        {t("Captain Handover Verification", "Captain Handover Verification")}
                      </span>
                      <span className="text-[10px] font-bold text-zinc-600">
                        {t(
                          "कैप्टन को कपड़े सौंपने हेतु ओटीपी दर्ज करें",
                          "कैप्टन को कपड़े सौंपने हेतु ओटीपी दर्ज करें"
                        )}
                      </span>
                    </div>
                  </div>
                  <span className="rounded-full bg-zinc-200 border border-zinc-300 px-2.5 py-0.5 text-[9px] font-black text-black">
                    {t("Mandatory OTP", "Mandatory OTP")}
                  </span>
                </div>

                <p className="mt-2 text-xs font-semibold text-zinc-800 leading-relaxed">
                  {t(
                    "Ask the arriving Delivery Captain for their",
                    "Ask the arriving Delivery Captain for their"
                  )}{" "}
                  <strong className="text-black font-black">
                    {t("4-digit Dispatch OTP", "4-digit Dispatch OTP")}
                  </strong>{" "}
                  {t("shown in their app:", "shown in their app:")}
                </p>

                {/* 4-Digit Numeric OTP Input + Handover Button */}
                <div className="mt-3 flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={4}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    placeholder={t("e.g. 5387", "e.g. 5387")}
                    value={hubDispatchOtp}
                    onChange={(e) => setHubDispatchOtp(e.target.value.replace(/\D/g, "").slice(0, 4))}
                    className="w-32 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-center font-mono text-lg font-black tracking-widest text-black placeholder:text-zinc-400 placeholder:text-xs placeholder:font-sans focus:border-black focus:outline-none focus:ring-2 focus:ring-black/10 shadow-xs"
                  />
                  <button
                    type="button"
                    disabled={hubDispatchOtp.trim().length !== 4 || isVerifyingHubDispatch}
                    onClick={handleHubVerifyDispatch}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-zinc-200 disabled:text-zinc-400 px-3.5 py-2.5 text-xs font-black text-white shadow-xs transition-all active:scale-95 cursor-pointer"
                  >
                    {isVerifyingHubDispatch ? (
                      <span className="inline-block size-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    ) : (
                      <CheckCircle2 className="size-4 stroke-[2.5]" />
                    )}
                    <span>{t("Verify & Handover ✓", "Verify & Handover ✓")}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Real Order Timeline */}
            <div className="mt-4 rounded-xl bg-zinc-50 p-4 border border-zinc-200">
              <p className="text-[11px] font-black uppercase tracking-wider text-black mb-3">
                {t("Order Timeline", "Order Timeline")}
              </p>
              <OrderTimeline order={selectedManageOrder} />
            </div>

            {/* Quick Actions */}
            <div className="mt-4 space-y-2">
              <button
                type="button"
                onClick={() => {
                  navigate({
                    to: partnerRoutes.orderDetails,
                    params: { orderId: selectedManageOrder.id },
                  });
                  setSelectedManageOrder(null);
                }}
                className="w-full rounded-xl bg-black hover:bg-zinc-800 py-3 text-xs font-black text-white shadow-xs active:scale-95 transition-all cursor-pointer"
              >
                {t("View Full Order Details →", "View Full Order Details →")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Online / Offline Confirmation Popup Modal */}
      <StoreStatusConfirmModal
        isOpen={showStatusConfirmModal}
        onClose={() => setShowStatusConfirmModal(false)}
        currentOnline={isOnline}
        onConfirm={handleConfirmStatusChange}
        isLoading={isUpdatingStatus}
      />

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

      {/* Action Sheets and Overlays */}
      {sheetNode}
      {overlay}
    </div>
  );
}

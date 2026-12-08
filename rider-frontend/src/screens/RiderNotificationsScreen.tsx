import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  BellOff,
  ChevronRight,
  IndianRupee,
  MessageSquare,
  Package,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  fetchRiderNotifications,
  markRiderNotificationRead,
  markAllRiderNotificationsRead,
} from "../api/rider/rider-notifications-api";
import { playArrivalChime, triggerHaptic } from "../lib/captain-audio";
import { subscribeRiderNotifications } from "../lib/rider-socket";
import { useLanguage } from "../lib/i18n";
import { RiderBottomNav } from "../components/RiderBottomNav";
import type { RiderNotification } from "../shared/types/rider";

type FilterTab = "all" | "orders" | "earnings" | "system";
type DateGroup = "Today" | "Yesterday" | "Earlier";

const cleanText = (str?: string) => {
  if (!str) return "";
  return str
    .replace(
      /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1FA00}-\u{1FAFF}\u{FE00}-\u{FE0F}]/gu,
      ""
    )
    .replace(/\s+/g, " ")
    .trim();
};

function classifyCategory(item: RiderNotification): Exclude<FilterTab, "all"> {
  const rk = (item.rawKind || "").toLowerCase();
  const txt = `${item.title || ""} ${item.body || ""}`.toLowerCase();

  if (
    item.kind === "payment" ||
    rk.includes("payout") ||
    rk.includes("settlement") ||
    rk.includes("wallet") ||
    rk.includes("bonus") ||
    rk.includes("incentive") ||
    rk.includes("cod") ||
    txt.includes("payout") ||
    txt.includes("wallet") ||
    txt.includes("settled") ||
    txt.includes("credited") ||
    txt.includes("withdrawal") ||
    txt.includes("incentive") ||
    txt.includes("bonus") ||
    txt.includes("surge") ||
    txt.includes("cod")
  ) {
    return "earnings";
  }

  if (
    item.kind === "new-order" ||
    item.kind === "pickup-reminder" ||
    item.kind === "delivery-reminder" ||
    Boolean(item.orderId) ||
    rk.includes("order") ||
    rk.includes("pickup") ||
    rk.includes("delivery") ||
    txt.includes("order") ||
    txt.includes("pickup") ||
    txt.includes("delivery") ||
    txt.includes("dispatch") ||
    txt.includes("handover") ||
    txt.includes("trip")
  ) {
    return "orders";
  }

  return "system";
}

function getDateGroup(item: RiderNotification): DateGroup {
  if (item.date) {
    const parsed = new Date(item.date);
    if (!Number.isNaN(parsed.getTime())) {
      const now = new Date();
      const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const startItem = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()).getTime();
      const diffDays = Math.round((startToday - startItem) / 86_400_000);
      if (diffDays === 0) return "Today";
      if (diffDays === 1) return "Yesterday";
      return "Earlier";
    }
  }
  const timeLower = (item.time || "").toLowerCase();
  if (timeLower.includes("yesterday")) return "Yesterday";
  if (
    timeLower.includes("ago") ||
    timeLower.includes("just now") ||
    timeLower.includes("recently") ||
    /\d{1,2}:\d{2}/.test(timeLower)
  ) {
    return "Today";
  }
  return "Earlier";
}

type RedirectMeta = {
  label: string;
  badgeText: string;
  isSupport?: boolean;
  go: (navigate: ReturnType<typeof useNavigate>, item: RiderNotification) => void;
};

function resolveNotificationTarget(
  item: RiderNotification,
  t: (key: string, fallback?: any) => string
): RedirectMeta {
  const rk = (item.rawKind || "").toLowerCase();
  const txt = `${item.title || ""} ${item.body || ""}`.toLowerCase();

  // Explicit route override from backend notification payload (safe internal path)
  if (
    item.route &&
    item.route.startsWith("/") &&
    !item.route.startsWith("//") &&
    !item.route.startsWith("/auth")
  ) {
    const targetPath = item.route;
    if (targetPath.startsWith("/help") || targetPath.startsWith("/support")) {
      return {
        label: t("Open Ticket Chat"),
        badgeText: t("Support"),
        isSupport: true,
        go: (navigate) => navigate({ to: "/help", search: { tab: "my-tickets" } }),
      };
    }
    if (targetPath.startsWith("/wallet")) {
      return {
        label: t("Open Wallet"),
        badgeText: t("Wallet"),
        go: (navigate) => navigate({ to: "/wallet" }),
      };
    }
    if (targetPath.startsWith("/incentives")) {
      return {
        label: t("View Incentives"),
        badgeText: t("Bonus"),
        go: (navigate) => navigate({ to: "/incentives" }),
      };
    }
    if (targetPath.startsWith("/orders")) {
      return {
        label: t("Open Order"),
        badgeText: item.orderId ? `#${String(item.orderId).slice(-6).toUpperCase()}` : t("Order"),
        go: (navigate) => navigate({ to: "/orders" }),
      };
    }
    return {
      label: t("Open Details"),
      badgeText: t("Update"),
      go: (navigate) => navigate({ to: targetPath as any }),
    };
  }

  // 1. Support / Help Tickets
  if (
    item.ticketId ||
    rk.includes("ticket") ||
    rk.includes("support") ||
    txt.includes("ticket") ||
    txt.includes("support") ||
    txt.includes("dispute") ||
    txt.includes("grievance") ||
    txt.includes("help")
  ) {
    return {
      label: t("Open Ticket Chat"),
      badgeText: item.ticketId ? `#${item.ticketId}` : t("Support Reply"),
      isSupport: true,
      go: (navigate) =>
        navigate({
          to: "/help",
          search: {
            tab: "my-tickets",
            ...(item.orderId ? { orderId: item.orderId } : {}),
          },
        }),
    };
  }

  // 2. Leaderboard & Incentives / Surge Bonus
  if (txt.includes("leaderboard") || txt.includes("rank")) {
    return {
      label: t("View Leaderboard"),
      badgeText: t("Leaderboard"),
      go: (navigate) => navigate({ to: "/leaderboard" }),
    };
  }
  if (
    rk.includes("incentive") ||
    rk.includes("bonus") ||
    rk.includes("surge") ||
    txt.includes("incentive") ||
    txt.includes("bonus") ||
    txt.includes("quest") ||
    txt.includes("surge") ||
    txt.includes("milestone")
  ) {
    return {
      label: t("View Incentives"),
      badgeText: t("Incentive"),
      go: (navigate) => navigate({ to: "/incentives" }),
    };
  }

  // 3. Payout / Settlement / Wallet / COD
  if (
    item.kind === "payment" ||
    rk.includes("payout") ||
    rk.includes("settlement") ||
    rk.includes("wallet") ||
    rk.includes("withdrawal") ||
    txt.includes("payout") ||
    txt.includes("wallet") ||
    txt.includes("settled") ||
    txt.includes("credited") ||
    txt.includes("withdrawal") ||
    txt.includes("cod")
  ) {
    return {
      label: t("View Wallet"),
      badgeText: t("Settlement"),
      go: (navigate) => navigate({ to: "/wallet" }),
    };
  }

  // 4. KYC / Verification / Agreement / Profile Changes
  if (txt.includes("agreement")) {
    return {
      label: t("View Agreement"),
      badgeText: t("Agreement"),
      go: (navigate) => navigate({ to: "/verification" }),
    };
  }
  if (
    rk.includes("kyc") ||
    rk.includes("verification") ||
    txt.includes("kyc") ||
    txt.includes("verification") ||
    txt.includes("document")
  ) {
    return {
      label: t("Check Verification"),
      badgeText: t("KYC"),
      go: (navigate) => navigate({ to: "/verification" }),
    };
  }
  if (txt.includes("bank") || txt.includes("profile") || txt.includes("change request")) {
    return {
      label: t("Open Profile"),
      badgeText: t("Profile"),
      go: (navigate) => navigate({ to: "/profile" }),
    };
  }

  // 5. Guidelines / Safety / SOP
  if (txt.includes("guideline") || txt.includes("sop") || txt.includes("policy") || txt.includes("safety")) {
    return {
      label: t("Read Guidelines"),
      badgeText: t("Safety & SOP"),
      go: (navigate) => navigate({ to: "/guidelines" }),
    };
  }

  // 6. Active Orders / Dispatch / Pickup / Delivery
  if (
    item.orderId ||
    item.kind === "new-order" ||
    item.kind === "pickup-reminder" ||
    item.kind === "delivery-reminder" ||
    txt.includes("order") ||
    txt.includes("pickup") ||
    txt.includes("delivery") ||
    txt.includes("dispatch") ||
    txt.includes("trip")
  ) {
    const isCompletedTrip = txt.includes("completed") && !txt.includes("pickup completed");
    return {
      label: isCompletedTrip ? t("View History") : t("Open Order"),
      badgeText: item.orderId ? `#${String(item.orderId).slice(-6).toUpperCase()}` : t("Dispatch"),
      go: (navigate) => navigate({ to: isCompletedTrip ? "/history" : "/orders" }),
    };
  }

  return {
    label: t("Go to Home"),
    badgeText: t("Account Update"),
    go: (navigate) => navigate({ to: "/dashboard" }),
  };
}

export const RiderNotificationsScreen: React.FC = () => {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const [notifications, setNotifications] = useState<RiderNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<FilterTab>("all");
  const [searchQuery, setSearchQuery] = useState("");

  const loadNotifications = useCallback(async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    else setRefreshing(true);
    try {
      const items = await fetchRiderNotifications();
      setNotifications(items);
    } catch (err) {
      console.warn("[RiderNotificationsScreen] Failed to fetch notifications:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  // Real-time Socket.IO subscription for live notification deliveries
  useEffect(() => {
    const unsub = subscribeRiderNotifications((notif) => {
      try {
        playArrivalChime();
        triggerHaptic(40);
        const title = cleanText(notif?.title) || t("New Notification");
        const desc = cleanText(notif?.message || notif?.description || notif?.body || "");
        toast.info(title, desc ? { description: desc } : undefined);
      } catch {}
      void loadNotifications(true);
    });

    return () => {
      unsub();
    };
  }, [loadNotifications, t]);

  const handleNotificationClick = async (item: RiderNotification) => {
    triggerHaptic(30);
    if (item.unread) {
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, unread: false } : n))
      );
      markRiderNotificationRead(item.id).catch(() => {});
    }

    const target = resolveNotificationTarget(item, t);
    target.go(navigate, item);
  };

  const handleMarkAllRead = async () => {
    triggerHaptic(40);
    setNotifications((prev) => prev.map((n) => ({ ...n, unread: false })));
    try {
      await markAllRiderNotificationsRead();
      toast.success(t("All notifications marked as read."));
    } catch {
      toast.error(t("Failed to mark all as read."));
    }
  };

  const unreadCount = useMemo(
    () => notifications.filter((n) => n.unread).length,
    [notifications]
  );

  const counts = useMemo(() => {
    const result = { all: notifications.length, orders: 0, earnings: 0, system: 0 };
    for (const item of notifications) {
      result[classifyCategory(item)] += 1;
    }
    return result;
  }, [notifications]);

  const filteredNotifications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notifications.filter((item) => {
      if (activeTab !== "all" && classifyCategory(item) !== activeTab) return false;
      if (q) {
        const hay = `${item.title} ${item.body} ${item.orderId || ""} ${item.ticketId || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [notifications, activeTab, searchQuery]);

  const groupedNotifications = useMemo(() => {
    const buckets: Record<DateGroup, RiderNotification[]> = {
      Today: [],
      Yesterday: [],
      Earlier: [],
    };
    for (const item of filteredNotifications) {
      buckets[getDateGroup(item)].push(item);
    }
    return (["Today", "Yesterday", "Earlier"] as DateGroup[])
      .map((label) => ({ label, items: buckets[label] }))
      .filter((group) => group.items.length > 0);
  }, [filteredNotifications]);

  return (
    <div className="relative flex flex-col w-full h-[100dvh] max-w-md mx-auto bg-white shadow-xl overflow-hidden text-zinc-950 select-none font-sans">
      {/* 1. Clean White Sticky Header */}
      <header
        className="sticky top-0 z-30 bg-white border-b border-zinc-100 shrink-0 select-none"
        style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 12px), 48px)" }}
      >
        <div className="flex items-center justify-between px-4 pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                if (window.history.length > 1) window.history.back();
                else navigate({ to: "/dashboard" });
              }}
              className="size-9 rounded-xl border border-zinc-200 bg-white text-zinc-900 hover:bg-zinc-50 flex items-center justify-center active:scale-95 transition-all cursor-pointer shrink-0"
              aria-label={t("common.back", "Back")}
            >
              <ArrowLeft className="size-4.5 stroke-[2.2]" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-[17px] font-extrabold tracking-tight text-zinc-950 truncate">
                  {t("Notifications")}
                </h1>
                {unreadCount > 0 ? (
                  <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-extrabold text-[#0c831f] tabular-nums">
                    {unreadCount} {t("Unread")}
                  </span>
                ) : null}
              </div>
              <p className="text-[11px] font-medium text-zinc-500 truncate">
                {t("Live order, wallet & support updates")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="text-[11px] font-bold text-zinc-900 border border-zinc-200 bg-white hover:bg-zinc-50 px-2.5 py-1.5 rounded-xl active:scale-95 transition-all cursor-pointer"
              >
                {t("Mark all read")}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                void loadNotifications(true);
              }}
              disabled={refreshing}
              className="size-9 rounded-xl border border-zinc-200 bg-white text-zinc-700 hover:text-zinc-950 hover:bg-zinc-50 flex items-center justify-center active:scale-95 transition-all cursor-pointer"
              title={t("Refresh Notifications")}
              aria-label={t("Refresh Notifications")}
            >
              <RefreshCw className={`size-4 ${refreshing ? "animate-spin text-zinc-950" : ""}`} />
            </button>
          </div>
        </div>

        {/* Search Input */}
        <div className="px-4 pb-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-zinc-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("Search order ID, payout or update...")}
              aria-label={t("Search notifications")}
              className="h-9.5 w-full rounded-xl border border-zinc-200 bg-zinc-50/70 focus:bg-white focus:border-zinc-950 pl-9 pr-8 text-xs font-semibold text-zinc-900 placeholder:text-zinc-400 outline-none transition-colors"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label={t("Clear search")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-zinc-400 hover:text-zinc-700 cursor-pointer"
              >
                <X className="size-3.5" />
              </button>
            ) : null}
          </div>
        </div>

        {/* Clean Vector Filter Pills */}
        <div className="flex items-center gap-1.5 px-4 pb-3 overflow-x-auto no-scrollbar">
          {[
            { id: "all" as const, label: t("All"), count: counts.all },
            { id: "orders" as const, label: t("Orders"), count: counts.orders },
            { id: "earnings" as const, label: t("Earnings"), count: counts.earnings },
            { id: "system" as const, label: t("System"), count: counts.system },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  setActiveTab(tab.id);
                }}
                className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-bold transition-all cursor-pointer active:scale-95 ${
                  active
                    ? "border-zinc-950 bg-zinc-950 text-white"
                    : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950"
                }`}
              >
                {tab.label} ({tab.count})
              </button>
            );
          })}
        </div>
      </header>

      {/* 2. Pure White Chronological Feed */}
      <div
        className="flex-1 overflow-y-auto bg-white px-4 pt-3"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 88px, 104px)" }}
      >
        {loading ? (
          <div className="py-16 flex flex-col items-center justify-center text-zinc-400 gap-3">
            <div className="size-6 border-2 border-zinc-900 border-t-transparent rounded-full animate-spin" />
            <span className="text-xs font-semibold text-zinc-500">
              {t("Connecting to notification pipeline...")}
            </span>
          </div>
        ) : groupedNotifications.length === 0 ? (
          <div className="py-16 px-4 flex flex-col items-center justify-center text-center space-y-3">
            <div className="size-12 rounded-2xl border border-zinc-200 bg-zinc-50 flex items-center justify-center text-zinc-400">
              <BellOff className="size-5 stroke-[1.8]" />
            </div>
            <div>
              <p className="text-sm font-extrabold text-zinc-950">
                {searchQuery
                  ? t("No matching notifications")
                  : t("No Notifications Available")}
              </p>
              <p className="text-xs text-zinc-500 max-w-xs mt-1 leading-relaxed">
                {searchQuery
                  ? t("Try clearing your search or switching notification tabs.")
                  : t("You are all caught up! Live delivery dispatches, surge bonuses, and wallet settlements will appear here.")}
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {groupedNotifications.map((group) => (
              <section key={group.label} className="space-y-2.5">
                <div className="flex items-center justify-between px-0.5">
                  <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-zinc-400">
                    {t(group.label)}
                  </span>
                  <span className="text-[10.5px] font-bold text-zinc-400 tabular-nums">
                    {group.items.length}
                  </span>
                </div>

                {group.items.map((item) => {
                  const category = classifyCategory(item);
                  const target = resolveNotificationTarget(item, t);

                  const iconBoxClass =
                    category === "orders"
                      ? "border-emerald-200 bg-emerald-50 text-[#0c831f]"
                      : category === "earnings"
                      ? "border-amber-200 bg-amber-50 text-amber-700"
                      : target.isSupport
                      ? "border-blue-200 bg-blue-50 text-blue-700"
                      : "border-zinc-200 bg-zinc-50 text-zinc-700";

                  const badgeClass =
                    category === "orders"
                      ? "border-emerald-200 bg-emerald-50 text-[#0c831f]"
                      : category === "earnings"
                      ? "border-amber-200 bg-amber-50 text-amber-800"
                      : "border-zinc-200 bg-zinc-50 text-zinc-700";

                  return (
                    <article
                      key={item.id}
                      onClick={() => void handleNotificationClick(item)}
                      className={`relative rounded-2xl border p-3.5 flex items-start gap-3 transition-all cursor-pointer active:scale-[0.99] ${
                        item.unread
                          ? "border-emerald-200 bg-[#fcfffd] shadow-2xs"
                          : "border-zinc-200/90 bg-white hover:border-zinc-300"
                      }`}
                    >
                      {item.unread && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-3.5 bottom-3.5 w-[3px] rounded-r-full bg-[#0c831f]"
                        />
                      )}

                      <div
                        className={`size-9.5 rounded-xl border flex items-center justify-center shrink-0 ${iconBoxClass}`}
                      >
                        {category === "orders" ? (
                          <Package className="size-4" />
                        ) : category === "earnings" ? (
                          <IndianRupee className="size-4" />
                        ) : target.isSupport ? (
                          <MessageSquare className="size-4" />
                        ) : (
                          <ShieldCheck className="size-4" />
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <h2
                            className={`text-[13px] tracking-tight leading-snug ${
                              item.unread ? "font-extrabold text-zinc-950" : "font-bold text-zinc-900"
                            }`}
                          >
                            {cleanText(item.title)}
                          </h2>
                          <span className="text-[10.5px] font-semibold text-zinc-400 tabular-nums shrink-0 mt-0.5">
                            {item.time}
                          </span>
                        </div>

                        {cleanText(item.body) ? (
                          <p className="text-xs text-zinc-500 mt-1 leading-relaxed break-words">
                            {cleanText(item.body)}
                          </p>
                        ) : null}

                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold ${badgeClass}`}
                          >
                            {target.badgeText}
                          </span>

                          <span className="inline-flex items-center gap-0.5 text-[11px] font-extrabold text-zinc-950">
                            <span>{target.label}</span>
                            <ChevronRight className="size-3.5 text-zinc-500" />
                          </span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </section>
            ))}
          </div>
        )}
      </div>

      {/* 3. Original Bottom Navbar Kept Intact */}
      <RiderBottomNav active="dashboard" />
    </div>
  );
};

import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  BellOff,
  ChevronRight,
  RefreshCw,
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

const cleanText = (str?: string) => {
  if (!str) return "";
  return str
    .replace(
      /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1FA00}-\u{1FAFF}\u{FE00}-\u{FE0F}]/gu,
      ""
    )
    .trim();
};

export const RiderNotificationsScreen: React.FC = () => {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const [notifications, setNotifications] = useState<RiderNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<FilterTab>("all");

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

  // Initial load
  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  // Real-time Socket.IO subscription for instant live notification deliveries
  useEffect(() => {
    const unsub = subscribeRiderNotifications((notif) => {
      console.log("[RiderNotificationsScreen] Realtime notification received:", notif);
      try {
        playArrivalChime();
        triggerHaptic(40);
        const title = notif?.title || t("New Notification");
        const desc = notif?.message || notif?.description || notif?.body || "";
        toast.info(title, { description: desc });
      } catch {}
      void loadNotifications(true);
    });

    return () => {
      unsub();
    };
  }, [loadNotifications, t]);

  // Mark single notification read & open deep-link
  const handleNotificationClick = async (item: RiderNotification) => {
    triggerHaptic(30);
    if (item.unread) {
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, unread: false } : n))
      );
      markRiderNotificationRead(item.id).catch(() => {});
    }

    const txt = `${item.title || ""} ${item.message || ""}`.toLowerCase();
    if (item.orderId || item.kind === "new-order" || item.kind === "pickup-reminder" || item.kind === "delivery-reminder") {
      navigate({ to: "/orders" });
    } else if (item.kind === "payment" || txt.includes("payout") || txt.includes("wallet") || txt.includes("cod")) {
      navigate({ to: "/wallet" });
    } else if (txt.includes("incentive") || txt.includes("bonus") || txt.includes("quest") || txt.includes("leaderboard")) {
      navigate({ to: "/incentives" });
    } else if (txt.includes("ticket") || txt.includes("support") || txt.includes("help")) {
      navigate({ to: "/help", search: { tab: "my-tickets" } as any });
    } else if (txt.includes("guideline") || txt.includes("sop") || txt.includes("policy")) {
      navigate({ to: "/guidelines" });
    } else if (txt.includes("kyc") || txt.includes("verification") || txt.includes("agreement")) {
      navigate({ to: "/verification" });
    }
  };

  // Mark all notifications as read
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

  const unreadCount = notifications.filter((n) => n.unread).length;

  // Filter based on active tab
  const filteredNotifications = notifications.filter((item) => {
    if (activeTab === "orders") {
      return (
        item.kind === "new-order" ||
        item.kind === "pickup-reminder" ||
        item.kind === "delivery-reminder" ||
        item.title.toLowerCase().includes("order") ||
        item.title.toLowerCase().includes("pickup") ||
        item.title.toLowerCase().includes("delivery")
      );
    }
    if (activeTab === "earnings") {
      return (
        item.kind === "payment" ||
        item.title.toLowerCase().includes("payout") ||
        item.title.toLowerCase().includes("wallet") ||
        item.title.toLowerCase().includes("settled") ||
        item.title.toLowerCase().includes("surge")
      );
    }
    if (activeTab === "system") {
      return (
        item.kind === "system" ||
        item.title.toLowerCase().includes("welcome") ||
        item.title.toLowerCase().includes("guidelines") ||
        item.title.toLowerCase().includes("verified") ||
        item.title.toLowerCase().includes("safety")
      );
    }
    return true;
  });

  return (
    <div className="relative flex flex-col w-full h-[100dvh] max-w-md mx-auto bg-white shadow-xl overflow-hidden text-zinc-800 select-none font-sans">
      {/* 1. Classic Minimal Header (Zero Big Icons, Crisp Typography) */}
      <header
        className="sticky top-0 z-30 bg-white border-b border-zinc-200/80 shrink-0 select-none"
        style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 12px), 48px)" }}
      >
        <div className="flex items-center justify-between px-4 pb-2.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                if (window.history.length > 1) window.history.back();
                else navigate({ to: "/dashboard" });
              }}
              className="size-8 rounded-lg text-zinc-900 hover:bg-zinc-100 flex items-center justify-center active:scale-95 transition-all cursor-pointer"
              aria-label={t("common.back", "Back")}
            >
              <ArrowLeft className="size-4.5 text-zinc-950 stroke-[2.2]" />
            </button>
            <h1 className="text-[17px] font-extrabold tracking-tight text-zinc-950">
              {t("Notifications")}
            </h1>
          </div>

          <div className="flex items-center gap-1">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="text-xs font-bold text-zinc-600 hover:text-zinc-950 px-2.5 py-1 rounded-lg hover:bg-zinc-100 active:scale-95 transition-all cursor-pointer"
              >
                {t("Mark all read")}
              </button>
            )}

            <button
              type="button"
              onClick={() => loadNotifications(true)}
              disabled={refreshing}
              className="size-8 rounded-lg text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 flex items-center justify-center active:scale-95 transition-all cursor-pointer"
              title={t("Refresh Notifications")}
              aria-label={t("Refresh Notifications")}
            >
              <RefreshCw className={`size-4 ${refreshing ? "animate-spin text-zinc-900" : ""}`} />
            </button>
          </div>
        </div>

        {/* Clean Classic 4 Underline Sub-Tabs */}
        <div className="grid grid-cols-4 text-center text-xs px-2">
          {[
            { id: "all", label: t("All") },
            { id: "orders", label: t("Orders") },
            { id: "earnings", label: t("Earnings") },
            { id: "system", label: t("System") },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  setActiveTab(tab.id as FilterTab);
                }}
                className={`py-2.5 relative cursor-pointer transition-colors ${
                  active ? "text-zinc-950 font-extrabold" : "text-zinc-500 hover:text-zinc-800 font-semibold"
                }`}
              >
                <span>{tab.label}</span>
                {active && (
                  <span className="absolute bottom-0 inset-x-4 h-[2px] bg-zinc-950 rounded-full" />
                )}
              </button>
            );
          })}
        </div>
      </header>

      {/* 2. Classic Chronological Notifications Feed (Zero Large Icon Boxes) */}
      <div
        className="flex-1 overflow-y-auto bg-white"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 84px, 100px)" }}
      >
        {loading ? (
          <div className="p-12 flex flex-col items-center justify-center text-zinc-400 gap-3">
            <div className="size-6 border-2 border-zinc-900 border-t-transparent rounded-full animate-spin" />
            <span className="text-xs font-semibold text-zinc-500">{t("Connecting to notification pipeline...")}</span>
          </div>
        ) : filteredNotifications.length === 0 ? (
          <div className="p-12 flex flex-col items-center justify-center text-center space-y-2.5">
            <BellOff className="size-6 text-zinc-400 stroke-[1.8]" />
            <div>
              <p className="text-sm font-extrabold text-zinc-900">{t("No Notifications Available")}</p>
              <p className="text-xs text-zinc-500 max-w-xs mt-1">
                {t("You are all caught up! Live delivery dispatches, surge bonuses, and wallet settlements will appear here.")}
              </p>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-zinc-100">
            {filteredNotifications.map((item) => (
              <article
                key={item.id}
                onClick={() => handleNotificationClick(item)}
                className={`px-4 py-3.5 flex items-start gap-3 transition-colors cursor-pointer hover:bg-zinc-50 ${
                  item.unread ? "bg-[#F4F8FF]/60" : "bg-white"
                }`}
              >
                {/* Classic Minimal Dot Indicator (Unread Blue vs Read Slate) */}
                <span
                  className={`size-2 rounded-full mt-1.5 shrink-0 ${
                    item.unread ? "bg-blue-600" : "bg-zinc-200"
                  }`}
                  aria-label={item.unread ? t("Unread") : undefined}
                />

                {/* Content */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <h2
                      className={`text-[13px] tracking-tight truncate ${
                        item.unread ? "font-extrabold text-zinc-950" : "font-bold text-zinc-800"
                      }`}
                    >
                      {cleanText(item.title)}
                    </h2>
                    <span className="text-[11px] font-medium text-zinc-400 tabular-nums shrink-0">
                      {item.time}
                    </span>
                  </div>

                  <p className="text-xs text-zinc-600 mt-0.5 leading-relaxed break-words">
                    {cleanText(item.body)}
                  </p>

                  {(item.orderId || item.kind === "payment") && (
                    <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-blue-700 mt-1.5">
                      <span>{item.orderId ? t("View Order") : t("View Wallet")}</span>
                      <ChevronRight className="size-3" />
                    </span>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* 3. Bottom Nav */}
      <RiderBottomNav active="dashboard" />
    </div>
  );
};

import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  BellOff,
  CheckCheck,
  ChevronRight,
  Gift,
  PackageCheck,
  TriangleAlert,
  Wallet,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import {
  fetchPartnerNotifications,
  isStoreStatusNotification,
  markNotificationsRead,
  markSingleNotificationRead,
  toPartnerNotification,
} from "@/api/partner/partner-profile-api";
import type { PartnerNotification } from "@/shared/types/partner";
import { Toaster } from "@/shared/ui/sonner";
import { PullToRefresh } from "../components/dashboard/PullToRefresh";
import { PartnerLayout } from "../components/layout/PartnerLayout";
import { PartnerListSkeleton } from "../components/PartnerSkeletons";
import { usePartnerResource } from "../hooks/use-partner-resource";
import { useLanguage } from "../lib/i18n";
import { subscribePartnerNotifications } from "../lib/partner-socket";
import { partnerRoutes } from "../navigation/partner-routes";

function formatNotificationTime(
  rawTime: string | undefined,
  t: (key: string, fallback?: string) => string,
  formatLocaleDate: (value: Date | string | number, options?: Intl.DateTimeFormatOptions) => string,
): string {
  if (!rawTime) return t("Just now", "Just now");
  try {
    const d = new Date(rawTime);
    if (isNaN(d.getTime())) return rawTime;
    const diffMs = Date.now() - d.getTime();
    if (diffMs < 0) return t("Just now", "Just now");
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHour = Math.floor(diffMin / 60);
    const diffDays = Math.floor(diffHour / 24);

    if (diffSec < 45) return t("Just now", "Just now");
    if (diffMin < 60) return `${diffMin}${t("m ago", "m ago")}`;
    if (diffHour < 24) return `${diffHour}${t("h ago", "h ago")}`;
    if (diffDays === 1) return t("Yesterday", "Yesterday");
    if (diffDays < 7) return `${diffDays}${t("d ago", "d ago")}`;

    return formatLocaleDate(d, {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return rawTime;
  }
}

type FilterKind = "all" | "order" | "payout" | "alert" | "promo";

const KIND_META: Record<
  PartnerNotification["kind"],
  {
    icon: typeof PackageCheck;
    label: string;
    iconClass: string;
  }
> = {
  order: {
    icon: PackageCheck,
    label: "Order",
    iconClass: "bg-[#F4F7FF] text-[#0055FF]",
  },
  payout: {
    icon: Wallet,
    label: "Payout",
    iconClass: "bg-emerald-50 text-emerald-700",
  },
  alert: {
    icon: TriangleAlert,
    label: "Alert",
    iconClass: "bg-amber-50 text-amber-700",
  },
  promo: {
    icon: Gift,
    label: "Offer",
    iconClass: "bg-[#F6F7F9] text-zinc-700",
  },
};

export function NotificationsScreen() {
  const { t, formatLocaleDate } = useLanguage();
  const navigate = useNavigate();
  const { data: items, setData, reload } = usePartnerResource(fetchPartnerNotifications);
  const [selectedFilter, setSelectedFilter] = useState<FilterKind>("all");

  useEffect(() => {
    try {
      const cacheKey = "qp_resource_fetchPartnerNotifications";
      const raw = window.localStorage.getItem(cacheKey);
      if (raw && !Array.isArray(JSON.parse(raw))) {
        window.localStorage.removeItem(cacheKey);
      }
    } catch { }
  }, []);

  const safeItems = useMemo<PartnerNotification[]>(() => {
    let rawList: PartnerNotification[] = [];
    if (Array.isArray(items)) rawList = items;
    else if (items && typeof items === "object") {
      const anyItems = items as {
        items?: PartnerNotification[];
        notifications?: PartnerNotification[];
        data?: PartnerNotification[];
      };
      if (Array.isArray(anyItems.items)) rawList = anyItems.items;
      else if (Array.isArray(anyItems.notifications)) rawList = anyItems.notifications;
      else if (Array.isArray(anyItems.data)) rawList = anyItems.data;
    }
    return rawList.filter((item) => !isStoreStatusNotification(item));
  }, [items]);

  useEffect(() => {
    const unsub = subscribePartnerNotifications((incoming) => {
      try {
        if (isStoreStatusNotification(incoming)) return;
        const parsed = toPartnerNotification(incoming);
        if (isStoreStatusNotification(parsed)) return;
        setData((prev) => {
          const currentList = Array.isArray(prev) ? prev : [];
          if (currentList.some((n) => n.id === parsed.id)) return currentList;
          return [parsed, ...currentList];
        });
      } catch (err) {
        console.warn("[NotificationsScreen] Error handling incoming notification:", err);
      }
    });
    return unsub;
  }, [setData]);

  const unreadCount = useMemo(
    () => safeItems.filter((i) => !i.read).length,
    [safeItems],
  );

  const filteredItems = useMemo(() => {
    if (selectedFilter === "all") return safeItems;
    return safeItems.filter((i) => i.kind === selectedFilter);
  }, [safeItems, selectedFilter]);

  const handleReadAll = async () => {
    if (unreadCount === 0 || safeItems.length === 0) {
      toast.info(t("All notifications are already read", "All notifications are already read"));
      return;
    }
    const snapshot = safeItems;
    setData(safeItems.map((item) => ({ ...item, read: true })));
    try {
      await markNotificationsRead();
      toast.success(t("All notifications marked as read", "All notifications marked as read"));
    } catch {
      setData(snapshot);
      toast.error(t("Failed to mark notifications read", "Failed to mark notifications read"));
    }
  };

  const handleNotificationClick = async (item: PartnerNotification) => {
    if (!item.read) {
      const snapshot = safeItems;
      setData(safeItems.map((entry) => (entry.id === item.id ? { ...entry, read: true } : entry)));
      try {
        await markSingleNotificationRead(item.id);
      } catch (e) {
        setData(snapshot);
        console.warn("Failed to mark single notification read:", e);
      }
    }
    const lowerTitle = item.title.toLowerCase();
    const lowerBody = (item.body || "").toLowerCase();
    const text = `${lowerTitle} ${lowerBody}`;
    if (item.orderId) {
      void navigate({
        to: partnerRoutes.orderDetails,
        params: { orderId: item.orderId },
      });
    } else if (item.kind === "order" || lowerTitle.includes("order") || lowerTitle.includes("pickup")) {
      void navigate({ to: partnerRoutes.orders });
    } else if (
      item.kind === "payout" ||
      lowerTitle.includes("payout") ||
      lowerTitle.includes("settl") ||
      lowerTitle.includes("wallet")
    ) {
      void navigate({ to: partnerRoutes.earnings });
    } else if (text.includes("review") || text.includes("rating")) {
      void navigate({ to: partnerRoutes.reviews });
    } else if (text.includes("service") || text.includes("rate card") || text.includes("catalog")) {
      void navigate({ to: partnerRoutes.services });
    } else if (text.includes("ticket") || text.includes("support")) {
      void navigate({ to: partnerRoutes.help });
    } else if (
      text.includes("kyc") ||
      text.includes("profile") ||
      text.includes("approval") ||
      text.includes("bank") ||
      text.includes("store")
    ) {
      void navigate({ to: partnerRoutes.shop });
    }
  };

  const handleGoBack = () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      void navigate({ to: partnerRoutes.dashboard });
    }
  };

  return (
    <PartnerLayout
      activeTab="dashboard"
      title={t("Notifications", "Notifications")}
      subtitle={
        unreadCount > 0
          ? `${unreadCount} ${t("unread", "unread")}`
          : t("All caught up", "All caught up")
      }
    >
      <div className="min-h-full bg-[#F6F7F9] pb-24 md:pb-12 text-zinc-950">
        {/* Sticky Clean Header */}
        <header className="sticky top-0 md:top-14 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md app-header-safe">
          <div className="mx-auto max-w-4xl px-4 sm:px-6">
            <div className="flex h-14 items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={handleGoBack}
                  aria-label={t("Back", "Back")}
                  className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-[#F6F7F9] text-zinc-900 hover:bg-zinc-100 active:scale-95 transition-all cursor-pointer"
                >
                  <ArrowLeft className="size-4" />
                </button>
                <div className="min-w-0">
                  <h1 className="text-[15px] sm:text-base font-extrabold tracking-tight text-zinc-950 truncate">
                    {t("Notifications", "Notifications")}
                  </h1>
                  <p className="text-[11px] font-semibold text-zinc-500 tabular-nums truncate">
                    {unreadCount > 0
                      ? `${unreadCount} ${t("unread updates", "unread updates")}`
                      : t("All caught up", "All caught up")}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleReadAll()}
                disabled={unreadCount === 0}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11.5px] font-bold transition-colors shrink-0 ${unreadCount > 0
                  ? "bg-[#F4F7FF] text-[#0055FF] hover:bg-[#EBF1FF] cursor-pointer"
                  : "bg-[#F6F7F9] text-zinc-400 cursor-not-allowed"
                  }`}
              >
                <CheckCheck className="size-3.5" />
                <span>{t("Mark read", "Mark read")}</span>
              </button>
            </div>

            {/* Clean Single-Row Filter Strip */}
            <nav className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-2.5 pt-0.5">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "order", label: "Orders" },
                  { id: "payout", label: "Payouts" },
                  { id: "alert", label: "Alerts" },
                  { id: "promo", label: "Offers" },
                ] as const
              ).map((tab) => {
                const isActive = selectedFilter === tab.id;
                const count =
                  tab.id === "all"
                    ? safeItems.length
                    : safeItems.filter((i) => i.kind === tab.id).length;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSelectedFilter(tab.id)}
                    className={`shrink-0 rounded-full px-3.5 py-1.5 text-[11.5px] font-bold transition-all cursor-pointer tabular-nums ${isActive
                      ? "bg-[#0055FF] text-white shadow-[0_3px_10px_-2px_rgba(0,85,255,0.35)]"
                      : "bg-[#F6F7F9] text-zinc-600 hover:text-zinc-950 hover:bg-zinc-200/60"
                      }`}
                  >
                    {t(tab.label, tab.label)}
                    {count > 0 ? ` · ${count}` : ""}
                  </button>
                );
              })}
            </nav>
          </div>
        </header>

        {/* Main Notifications Feed */}
        <div className="mx-auto w-full max-w-4xl px-4 py-4 sm:px-6 sm:py-6">
          <PullToRefresh onRefresh={async () => { await reload(); }}>
            {!items ? (
              <PartnerListSkeleton />
            ) : filteredItems.length === 0 ? (
              <div className="rounded-[20px] border border-zinc-200/90 bg-white p-10 text-center space-y-2">
                <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-[#F6F7F9] text-zinc-400">
                  <BellOff className="size-5" />
                </div>
                <h3 className="text-sm font-extrabold text-zinc-950">
                  {t("No notifications here", "No notifications here")}
                </h3>
                <p className="mx-auto max-w-xs text-xs font-medium text-zinc-500">
                  {selectedFilter === "all"
                    ? t(
                      "Order bookings, payout settlements, and account alerts will appear here.",
                      "Order bookings, payout settlements, and account alerts will appear here.",
                    )
                    : t(
                      "No notifications in this category right now.",
                      "No notifications in this category right now.",
                    )}
                </p>
                {selectedFilter !== "all" && (
                  <button
                    type="button"
                    onClick={() => setSelectedFilter("all")}
                    className="mt-2 inline-flex rounded-xl bg-[#0055FF] px-4 py-2 text-xs font-bold text-white cursor-pointer"
                  >
                    {t("View all", "View all")}
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-hidden rounded-[20px] border border-zinc-200/90 bg-white divide-y divide-zinc-100">
                {filteredItems.map((item) => {
                  const meta = KIND_META[item.kind] || KIND_META.alert;
                  const Icon = meta.icon;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => void handleNotificationClick(item)}
                      className={`group flex w-full items-start gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-zinc-50/80 cursor-pointer ${!item.read ? "bg-[#F4F7FF]/45" : "bg-white"
                        }`}
                    >
                      <span
                        className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${meta.iconClass}`}
                      >
                        <Icon className="size-4.5" strokeWidth={2.2} />
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-zinc-500">
                            {t(meta.label, meta.label)}
                          </span>
                          <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-400 tabular-nums">
                            {!item.read && (
                              <span
                                className="size-2 rounded-full bg-[#0055FF]"
                                aria-label="Unread"
                              />
                            )}
                            <span>{formatNotificationTime(item.time, t, formatLocaleDate)}</span>
                          </div>
                        </div>

                        <h4
                          className={`mt-0.5 text-[13.5px] leading-snug tracking-tight ${!item.read ? "font-extrabold text-zinc-950" : "font-bold text-zinc-800"
                            }`}
                        >
                          {item.title}
                        </h4>

                        {item.body && (
                          <p className="mt-0.5 text-xs font-medium text-zinc-500 leading-relaxed line-clamp-2">
                            {item.body}
                          </p>
                        )}
                      </div>

                      <ChevronRight className="size-4 shrink-0 self-center text-zinc-300 group-hover:text-zinc-600 transition-colors" />
                    </button>
                  );
                })}
              </div>
            )}
          </PullToRefresh>
        </div>
      </div>

      <Toaster />
    </PartnerLayout>
  );
}

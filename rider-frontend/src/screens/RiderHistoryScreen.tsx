import { useNavigate } from "@tanstack/react-router";
import React, { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Bike, CheckCircle2, Clock, Headphones, RefreshCw, RotateCw, XCircle } from "lucide-react";
import { toast } from "sonner";
import { fetchRiderHistory } from "../api/rider/rider-orders-api";
import type { RiderHistoryEntry } from "../shared/types/rider";
import { triggerHaptic } from "../lib/captain-audio";
import { subscribeRiderOrders, subscribeRiderWallet } from "../lib/rider-socket";
import { RiderBottomNav } from "../components/RiderBottomNav";
import { CaptainTripDetailView } from "../components/history/CaptainTripDetailView";
import { CaptainSupportModal } from "../components/support/CaptainSupportModal";
import { useLanguage } from "../lib/i18n";

export function RiderHistoryScreen() {
  const { t } = useLanguage();
  const navigate = useNavigate();

  const [orders, setOrders] = useState<RiderHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedTrip, setSelectedTrip] = useState<RiderHistoryEntry | null>(null);
  const [isHelpOpen, setIsHelpOpen] = useState(false);

  const getLocalDateIso = (input?: string | Date) => {
    const d = input instanceof Date ? input : input ? new Date(input) : new Date();
    if (Number.isNaN(d.getTime())) return String(input || "").slice(0, 10);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  };

  const [period, setPeriod] = useState<"day" | "week" | "month" | "all">("week");
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalDateIso());
  const [statusFilter, setStatusFilter] = useState<"all" | "completed" | "processing" | "cancelled" | "missed">("all");

  const loadHistory = async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);

      const res = await fetchRiderHistory();
      setOrders(res || []);
      if (isRefresh) {
        triggerHaptic(30);
        toast.success(t("Order history updated!"));
      }
    } catch {
      toast.error(t("Could not load trip history"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadHistory(false);
    const onRefresh = () => void loadHistory(false);
    const unsubOrders = subscribeRiderOrders(onRefresh);
    const unsubWallet = subscribeRiderWallet(onRefresh);
    return () => {
      unsubOrders();
      unsubWallet();
    };
  }, []);

  const carouselDates = useMemo(() => {
    const list: Array<{ iso: string; dayName: string; dayNum: number; isToday: boolean }> = [];
    const today = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const iso = getLocalDateIso(d);
      const dayName = d.toLocaleDateString("en-IN", { weekday: "short" });
      list.push({
        iso,
        dayName: i === 0 ? t("Today") : dayName,
        dayNum: d.getDate(),
        isToday: i === 0,
      });
    }
    return list;
  }, [t]);

  const periodOrders = useMemo(() => {
    return orders.filter((o) => {
      if (period === "day") {
        if (!o.date) return true;
        return getLocalDateIso(o.date) === selectedDate;
      }
      if (period === "week") {
        if (!o.date) return true;
        const oTime = new Date(o.date).getTime();
        if (Number.isNaN(oTime)) return true;
        const diffDays = (Date.now() - oTime) / (1000 * 60 * 60 * 24);
        return diffDays <= 7;
      }
      if (period === "month") {
        if (!o.date) return true;
        const oTime = new Date(o.date).getTime();
        if (Number.isNaN(oTime)) return true;
        const diffDays = (Date.now() - oTime) / (1000 * 60 * 60 * 24);
        return diffDays <= 30;
      }
      return true;
    });
  }, [orders, period, selectedDate]);

  const statusCounts = useMemo(() => {
    const counts = { all: 0, completed: 0, processing: 0, cancelled: 0, missed: 0, excluded: 0 };
    for (const o of periodOrders) {
      if (o.outcome === "excluded") {
        counts.excluded += 1;
        continue;
      }
      counts.all += 1;
      if (o.outcome === "completed") counts.completed += 1;
      else if (o.outcome === "processing") counts.processing += 1;
      else if (o.outcome === "cancelled") counts.cancelled += 1;
      else if (o.outcome === "missed") counts.missed += 1;
    }
    return counts;
  }, [periodOrders]);

  const filteredOrders = useMemo(() => {
    if (statusFilter === "all") return periodOrders.filter((o) => o.outcome !== "excluded");
    return periodOrders.filter((o) => o.outcome === statusFilter);
  }, [periodOrders, statusFilter]);

  const completedOrdersCount = useMemo(() => {
    return periodOrders.filter((o) => o.outcome === "completed").length;
  }, [periodOrders]);

  const orderEarnings = useMemo(() => {
    return periodOrders
      .filter((o) => o.outcome === "completed" || (o.outcome === "processing" && Number(o.amount) > 0))
      .reduce((sum, o) => sum + (Number(o.amount) || 0), 0);
  }, [periodOrders]);

  const formatDate = (isoStr?: string) => {
    if (!isoStr) return t("Recent Trip");
    try {
      const d = new Date(isoStr);
      if (isNaN(d.getTime())) return isoStr;
      return d.toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return isoStr;
    }
  };

  if (selectedTrip) {
    return (
      <>
        <CaptainTripDetailView
          trip={selectedTrip}
          onBack={() => {
            triggerHaptic(20);
            setSelectedTrip(null);
          }}
        />
        <RiderBottomNav active="orders" />
      </>
    );
  }

  return (
    <div className="relative flex flex-col w-full h-[100dvh] max-w-md mx-auto bg-[#F8F9FA] shadow-xl overflow-hidden text-zinc-900 select-none font-sans">
      {/* Header */}
      <header
        className="sticky top-0 z-30 bg-white border-b border-zinc-200/70 shadow-2xs shrink-0 select-none"
        style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 12px), 48px)" }}
      >
        <div className="flex items-center justify-between px-4 pb-2.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                if (typeof window !== "undefined" && window.history.length > 1) {
                  window.history.back();
                } else {
                  navigate({ to: "/wallet" });
                }
              }}
              className="w-8 h-8 -ml-1 text-zinc-900 hover:bg-zinc-100 rounded-xl flex items-center justify-center active:scale-95 transition-all cursor-pointer"
              aria-label={t("Back")}
            >
              <ArrowLeft className="size-5 text-zinc-950 stroke-[2.2]" />
            </button>
            <h1 className="text-lg font-extrabold tracking-tight text-zinc-950">
              {t("Trip History")}
            </h1>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-xs font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full tabular-nums">
              {completedOrdersCount} {t("Trips")} · ₹{orderEarnings.toFixed(0)}
            </span>

            <button
              type="button"
              onClick={() => void loadHistory(true)}
              disabled={refreshing}
              className="inline-flex items-center justify-center size-8 rounded-full border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 cursor-pointer"
              aria-label={t("Refresh")}
            >
              <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin text-emerald-600" : ""}`} />
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                setIsHelpOpen(true);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-bold text-zinc-800 cursor-pointer"
              aria-label={t("Help")}
            >
              <Headphones className="size-3.5 text-zinc-700" />
            </button>
          </div>
        </div>

        {/* Period Pills */}
        <div className="px-4 pb-2.5 flex items-center gap-1.5 text-xs font-bold">
          {(["day", "week", "month", "all"] as const).map((p) => {
            const active = period === p;
            const label = p === "day" ? t("Day") : p === "week" ? t("Week") : p === "month" ? t("Month") : t("All");
            return (
              <button
                key={p}
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  setPeriod(p);
                }}
                className={`px-3.5 py-1.5 rounded-full transition-all cursor-pointer ${active
                  ? "bg-zinc-950 text-white font-extrabold"
                  : "bg-zinc-100 text-zinc-600 hover:text-zinc-900"
                  }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Body */}
      <div
        className="flex-1 overflow-y-auto space-y-3 p-4 bg-[#F8F9FA]"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 84px, 100px)" }}
      >
        {/* 7-Day Date Carousel */}
        {period === "day" && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
            {carouselDates.map((item) => {
              const isSelected = item.iso === selectedDate;
              return (
                <button
                  key={item.iso}
                  type="button"
                  onClick={() => {
                    triggerHaptic(20);
                    setSelectedDate(item.iso);
                  }}
                  className={`shrink-0 px-3 py-1.5 rounded-full text-xs transition-all cursor-pointer ${isSelected
                    ? "bg-[#104423] text-white font-extrabold"
                    : "bg-white border border-zinc-200 text-zinc-600 font-bold"
                    }`}
                >
                  {item.dayName} {item.dayNum}
                </button>
              );
            })}
          </div>
        )}

        {/* 2-Column Summary Strip */}
        <div className="bg-white rounded-2xl border border-zinc-200/80 shadow-2xs p-4 grid grid-cols-2 divide-x divide-zinc-100 text-center">
          <div className="px-2 space-y-0.5">
            <h3 className="font-mono tabular-nums text-2xl font-extrabold text-zinc-950">
              {completedOrdersCount}
            </h3>
            <p className="text-[11px] font-semibold text-zinc-500">{t("Completed Orders")}</p>
          </div>
          <div className="px-2 space-y-0.5">
            <h3 className="font-mono tabular-nums text-2xl font-extrabold text-emerald-700">
              ₹{orderEarnings.toFixed(0)}
            </h3>
            <p className="text-[11px] font-semibold text-zinc-500">{t("Order Earnings")}</p>
          </div>
        </div>

        {/* Status Filter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {[
            { id: "all", label: `${t("All")} (${statusCounts.all})` },
            { id: "completed", label: `${t("Completed")} (${statusCounts.completed})` },
            { id: "processing", label: `${t("In Process")} (${statusCounts.processing})` },
            { id: "cancelled", label: `${t("Cancelled")} (${statusCounts.cancelled})` },
            { id: "missed", label: `${t("Missed")} (${statusCounts.missed})` },
          ].map((chip) => {
            const active = statusFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => {
                  triggerHaptic(20);
                  setStatusFilter(chip.id as any);
                }}
                className={`px-3.5 py-1.5 rounded-full text-xs shrink-0 transition-all cursor-pointer font-bold ${active
                  ? "bg-[#E8F0FE] text-blue-900 border border-[#D2E3FC] font-extrabold"
                  : "bg-white text-zinc-600 border border-zinc-200 hover:bg-zinc-50"
                  }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        {/* Trip Cards */}
        {loading && filteredOrders.length === 0 ? (
          <div className="p-8 bg-white rounded-2xl border border-zinc-200/80 text-center space-y-2 shadow-2xs my-2">
            <RotateCw className="size-6 animate-spin text-emerald-600 mx-auto" />
            <p className="text-xs font-bold text-zinc-600">{t("Loading trip history...")}</p>
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="p-8 bg-white rounded-2xl border border-zinc-200/80 text-center space-y-2.5 shadow-2xs my-2">
            <div className="size-12 rounded-full bg-zinc-100 flex items-center justify-center mx-auto text-zinc-500">
              <Bike className="size-6 text-zinc-700" />
            </div>
            <p className="text-sm font-extrabold text-zinc-900">
              {statusFilter === "all"
                ? t("No trips found in this period")
                : t("No {status} orders in this period", {
                    status:
                      statusFilter === "completed"
                        ? t("Completed")
                        : statusFilter === "processing"
                          ? t("In Process")
                          : statusFilter === "cancelled"
                            ? t("Cancelled")
                            : t("Missed"),
                  })}
            </p>
            <p className="text-xs text-zinc-500 font-medium max-w-xs mx-auto">
              {t("Orders completed in your service zone will appear here with fare receipts.")}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredOrders.map((order) => (
              <button
                key={order.id}
                type="button"
                onClick={() => {
                  triggerHaptic(25);
                  setSelectedTrip(order);
                }}
                className="w-full text-left p-3.5 rounded-2xl border border-zinc-200/80 bg-white shadow-2xs hover:bg-zinc-50 active:scale-99 transition-all cursor-pointer space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-xs font-extrabold text-zinc-950">
                      #{order.code || order.id.slice(-6).toUpperCase()}
                    </span>
                    <span
                      className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full flex items-center gap-1 ${order.outcome === "completed"
                        ? "bg-emerald-50 text-emerald-700"
                        : order.outcome === "processing"
                          ? "bg-blue-50 text-blue-700"
                          : order.outcome === "missed"
                            ? "bg-amber-50 text-amber-700"
                            : "bg-rose-50 text-rose-700"
                        }`}
                    >
                      {order.outcome === "completed" ? (
                        <CheckCircle2 className="size-3" />
                      ) : order.outcome === "processing" ? (
                        <RotateCw className="size-3 animate-spin" />
                      ) : order.outcome === "missed" ? (
                        <Clock className="size-3" />
                      ) : (
                        <XCircle className="size-3" />
                      )}
                      <span>
                        {order.outcome === "completed"
                          ? order.rideType === "Pickup Leg"
                            ? t("Pickup Done")
                            : t("Completed")
                          : order.outcome === "processing"
                            ? order.pickupLegSettled
                              ? t("At Store · Washing")
                              : t("In Process")
                            : order.outcome === "missed"
                              ? t("Missed")
                              : t("Cancelled")}
                      </span>
                    </span>
                    {order.rideType && (
                      <span className="text-[10px] font-semibold text-zinc-500 bg-zinc-100 px-2 py-0.5 rounded-full truncate">
                        {t(order.rideType)}
                      </span>
                    )}
                  </div>

                  <span className="font-mono tabular-nums text-sm font-extrabold text-zinc-950 shrink-0">
                    {Number(order.amount || 0) > 0
                      ? `+₹${Number(order.amount || 0).toFixed(0)}`
                      : "₹0"}
                  </span>
                </div>

                <p className="text-xs font-semibold text-zinc-600 truncate">
                  <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 mr-1.5" />
                  {order.partnerName || t("Partner Store")} → {order.customerName || t("Customer")}
                </p>

                <div className="flex items-center justify-between text-[11px] text-zinc-400 font-semibold pt-2 border-t border-zinc-100">
                  <span className="tabular-nums truncate pr-2">
                    {formatDate(order.date)}
                    {Number(order.distanceKm || 0) > 0 ? ` · ${order.distanceKm} ${t("km")}` : ""}
                    {order.rating && Number(order.rating) > 0 ? ` · ★ ${Number(order.rating).toFixed(1)}` : ""}
                    {order.paymentType ? ` · ${t(order.paymentType)}` : ""}
                  </span>
                  <span className="text-blue-700 font-extrabold shrink-0">{t("Full Detail →")}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      <RiderBottomNav active="orders" />

      {/* LIVE CAPTAIN SUPPORT MODAL */}
      <CaptainSupportModal
        isOpen={isHelpOpen}
        onClose={() => setIsHelpOpen(false)}
      />
    </div>
  );
}

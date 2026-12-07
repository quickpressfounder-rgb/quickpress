import { useNavigate } from "@tanstack/react-router";
import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Bike,
  CheckCircle2,
  ChevronRight,
  Clock,
  Headphones,
  MessageSquare,
  PhoneCall,
  RotateCw,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { fetchRiderHistory } from "../api/rider/rider-orders-api";
import type { RiderHistoryEntry } from "../shared/types/rider";
import { triggerHaptic } from "../lib/captain-audio";
import { RiderBottomNav } from "../components/RiderBottomNav";
import { CaptainTripDetailView } from "../components/history/CaptainTripDetailView";
import { useLanguage } from "../lib/i18n";

export function RiderHistoryScreen() {
  const { t } = useLanguage();
  const navigate = useNavigate();

  const [orders, setOrders] = useState<RiderHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedTrip, setSelectedTrip] = useState<RiderHistoryEntry | null>(null);
  const [isHelpOpen, setIsHelpOpen] = useState(false);

  const [period, setPeriod] = useState<"day" | "week" | "month">("day");
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    return new Date().toISOString().split("T")[0];
  });
  const [statusFilter, setStatusFilter] = useState<"completed" | "processing" | "cancelled" | "missed">("completed");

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
    loadHistory();
  }, []);

  const carouselDates = useMemo(() => {
    const list: Array<{ iso: string; dayName: string; dayNum: number; isToday: boolean }> = [];
    const today = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const iso = d.toISOString().split("T")[0];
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

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (statusFilter === "completed" && o.outcome !== "completed") return false;
      if (statusFilter === "cancelled" && o.outcome !== "cancelled") return false;
      if (statusFilter === "missed" && o.outcome !== "missed") return false;
      if (statusFilter === "processing" && o.outcome !== "processing") return false;

      if (period === "day") {
        if (!o.date) return true;
        return o.date.split("T")[0] === selectedDate;
      }
      if (period === "week") {
        if (!o.date) return true;
        const oTime = new Date(o.date).getTime();
        const diffDays = (Date.now() - oTime) / (1000 * 60 * 60 * 24);
        return diffDays <= 7;
      }
      if (period === "month") {
        if (!o.date) return true;
        const oTime = new Date(o.date).getTime();
        const diffDays = (Date.now() - oTime) / (1000 * 60 * 60 * 24);
        return diffDays <= 30;
      }

      return true;
    });
  }, [orders, period, selectedDate, statusFilter]);

  const completedOrdersCount = useMemo(() => {
    return orders.filter((o) => {
      if (o.outcome !== "completed") return false;
      if (period === "day") {
        return !o.date || o.date.split("T")[0] === selectedDate;
      }
      return true;
    }).length;
  }, [orders, period, selectedDate]);

  const orderEarnings = useMemo(() => {
    return orders
      .filter((o) => {
        if (o.outcome !== "completed") return false;
        if (period === "day") {
          return !o.date || o.date.split("T")[0] === selectedDate;
        }
        return true;
      })
      .reduce((sum, o) => sum + (Number(o.amount) || 0), 0);
  }, [orders, period, selectedDate]);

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
              onClick={() => navigate({ to: "/wallet" })}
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
              onClick={() => {
                triggerHaptic(20);
                setIsHelpOpen(true);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-bold text-zinc-800 cursor-pointer"
            >
              <Headphones className="size-3.5 text-zinc-700" />
            </button>

            <button
              type="button"
              onClick={() => loadHistory(true)}
              disabled={refreshing || loading}
              className="p-2 text-zinc-800 hover:bg-zinc-100 rounded-xl active:scale-90 transition-all cursor-pointer"
              title={t("Refresh")}
            >
              <RotateCw className={`size-4 ${refreshing || loading ? "animate-spin text-emerald-600" : ""}`} />
            </button>
          </div>
        </div>

        {/* Period Pills */}
        <div className="px-4 pb-2.5 flex items-center gap-1.5 text-xs font-bold">
          {(["day", "week", "month"] as const).map((p) => {
            const active = period === p;
            const label = p === "day" ? t("Day") : p === "week" ? t("Week") : t("Month");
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
            { id: "completed", label: t("Completed") },
            { id: "processing", label: t("In Process") },
            { id: "cancelled", label: t("Cancelled") },
            { id: "missed", label: t("Missed") },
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
        {filteredOrders.length === 0 ? (
          <div className="p-8 bg-white rounded-2xl border border-zinc-200/80 text-center space-y-2.5 shadow-2xs my-2">
            <div className="size-12 rounded-full bg-zinc-100 flex items-center justify-center mx-auto text-zinc-500">
              <Bike className="size-6 text-zinc-700" />
            </div>
            <p className="text-sm font-extrabold text-zinc-900">
              {t("No {status} orders on this day", {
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
              {t("Orders completed in your Kasganj service zone will appear here with fare receipts.")}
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
                          ? t("Completed")
                          : order.outcome === "processing"
                            ? t("In Process")
                            : order.outcome === "missed"
                              ? t("Missed")
                              : t("Cancelled")}
                      </span>
                    </span>
                  </div>

                  <span className="font-mono tabular-nums text-sm font-extrabold text-zinc-950 shrink-0">
                    +₹{Number(order.amount || 0).toFixed(0)}
                  </span>
                </div>

                <p className="text-xs font-semibold text-zinc-600 truncate">
                  <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 mr-1.5" />
                  {order.partnerName || t("Partner Store")} → {order.customerName || t("Customer")}
                </p>

                <div className="flex items-center justify-between text-[11px] text-zinc-400 font-semibold pt-2 border-t border-zinc-100">
                  <span className="tabular-nums truncate pr-2">
                    {formatDate(order.date)} · {order.distanceKm || 0} {t("km")} ·{" "}
                    {order.paymentType ? t(order.paymentType) : t("Online")}
                  </span>
                  <span className="text-blue-700 font-extrabold shrink-0">{t("Full Detail →")}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      <RiderBottomNav active="orders" />

      {isHelpOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl border border-zinc-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100">
              <div className="flex items-center gap-2">
                <div className="size-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center border border-emerald-200">
                  <Headphones className="size-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-zinc-950">{t("Captain Support Desk")}</h3>
                  <p className="text-[11px] text-zinc-500 font-medium">{t("Order History & Fare Discrepancy Assistance")}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsHelpOpen(false)}
                className="p-1.5 text-zinc-500 hover:text-zinc-900 rounded-full hover:bg-zinc-100 cursor-pointer"
                aria-label={t("Close")}
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="space-y-2.5">
              <a
                href="tel:1800-QUICKPRESS"
                className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-zinc-50 hover:bg-zinc-100 border border-zinc-200/80 transition-all text-left"
              >
                <div className="flex items-center gap-3">
                  <PhoneCall className="size-5 text-emerald-600" />
                  <div>
                    <p className="text-xs font-extrabold text-zinc-900">{t("Call Toll-Free Helpline")}</p>
                    <p className="text-[10px] text-zinc-500 font-medium">{t("Direct line to Fleet Support Executive")}</p>
                  </div>
                </div>
                <ChevronRight className="size-4 text-zinc-400" />
              </a>

              <a
                href="https://wa.me/917906998218?text=Hello%20QuickPress%20Support,%20I%20have%20a%20query%20about%20my%20order%20history"
                target="_blank"
                rel="noreferrer"
                className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-zinc-50 hover:bg-zinc-100 border border-zinc-200/80 transition-all text-left"
              >
                <div className="flex items-center gap-3">
                  <div className="size-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center border border-emerald-200 shrink-0">
                    <MessageSquare className="size-4" />
                  </div>
                  <div>
                    <p className="text-xs font-extrabold text-zinc-900">{t("WhatsApp Captain Desk")}</p>
                    <p className="text-[10px] text-zinc-500 font-medium">{t("Chat instantly with dispatch team")}</p>
                  </div>
                </div>
                <ChevronRight className="size-4 text-zinc-400" />
              </a>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic(20);
                  setIsHelpOpen(false);
                  navigate({ to: "/help", search: { tab: "ticket", category: "trip" } as any });
                }}
                className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-[#E8F0FE] hover:bg-blue-100/80 border border-[#D2E3FC] transition-all text-left cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <div className="size-8 rounded-xl bg-white text-blue-700 flex items-center justify-center border border-[#D2E3FC] shrink-0">
                    <Headphones className="size-4" />
                  </div>
                  <div>
                    <p className="text-xs font-extrabold text-zinc-950">{t("Raise Trip Support Ticket")}</p>
                    <p className="text-[10px] text-blue-900/75 font-medium">{t("Report issue & chat with Admin desk")}</p>
                  </div>
                </div>
                <ChevronRight className="size-4 text-blue-700" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setIsHelpOpen(false)}
              className="w-full h-11 rounded-2xl bg-zinc-950 hover:bg-zinc-800 text-white font-extrabold text-xs active:scale-95 transition-all cursor-pointer"
            >
              {t("Close")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

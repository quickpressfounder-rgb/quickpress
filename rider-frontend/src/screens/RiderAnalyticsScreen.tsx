import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Clock,
  Compass,
  Headphones,
  History,
  RefreshCw,
  ShieldCheck,
  Star,
  Target,
  TrendingUp,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  fetchRiderAnalyticsSummary,
  type RiderAnalyticsSummary,
} from "../api/rider/rider-analytics-api";
import { useRiderContext } from "../context/RiderContext";
import { triggerHaptic } from "../lib/captain-audio";
import { subscribeRiderOrders, subscribeRiderWallet } from "../lib/rider-socket";
import { RiderBottomNav } from "../components/RiderBottomNav";
import { useLanguage } from "../lib/i18n";

type AnalyticsPeriod = "today" | "week" | "month" | "all";
const GOAL_STORAGE_KEY = "qp_captain_daily_goal";

export function RiderAnalyticsScreen() {
  const navigate = useNavigate();
  const { session } = useRiderContext();
  const { t } = useLanguage();
  const isOwnFleetStaff = Boolean(
    session?.isOwnFleetStaff ||
      String(session?.riderType || "").toLowerCase() === "partner_own_fleet"
  );

  const [period, setPeriod] = useState<AnalyticsPeriod>("today");
  const [summary, setSummary] = useState<RiderAnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [chartMetric, setChartMetric] = useState<"earnings" | "orders" | "distanceKm">(
    () => (isOwnFleetStaff ? "orders" : "earnings")
  );
  const [selectedTrendIdx, setSelectedTrendIdx] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dailyGoal, setDailyGoal] = useState<number>(() => {
    if (typeof window === "undefined") return 800;
    const saved = Number(localStorage.getItem(GOAL_STORAGE_KEY) || 800);
    return Number.isFinite(saved) && saved >= 200 ? saved : 800;
  });
  const [isGoalModalOpen, setIsGoalModalOpen] = useState(false);
  const [customGoalInput, setCustomGoalInput] = useState("");

  useEffect(() => {
    if (isOwnFleetStaff && chartMetric === "earnings") {
      setChartMetric("orders");
    }
  }, [isOwnFleetStaff, chartMetric]);

  const loadData = useCallback(
    async (isRefresh = false, targetPeriod = period) => {
      try {
        if (isRefresh) setRefreshing(true);
        else setLoading(true);
        setErrorMsg(null);

        const res = await fetchRiderAnalyticsSummary(targetPeriod);
        if (res) {
          setSummary(res);
          if (Array.isArray(res.trends) && res.trends.length > 0) {
            let bestIdx = res.trends.length - 1;
            res.trends.forEach((pt, idx) => {
              const curVal =
                chartMetric === "orders"
                  ? pt.orders
                  : chartMetric === "distanceKm"
                  ? pt.distanceKm
                  : pt.earnings;
              const bestPt = res.trends[bestIdx];
              const bestVal = bestPt
                ? chartMetric === "orders"
                  ? bestPt.orders
                  : chartMetric === "distanceKm"
                  ? bestPt.distanceKm
                  : bestPt.earnings
                : -1;
              if (curVal > bestVal) bestIdx = idx;
            });
            setSelectedTrendIdx(bestIdx);
          }
        }
        if (isRefresh) {
          triggerHaptic(25);
          toast.success(t("Analytics updated"));
        }
      } catch (err: any) {
        setErrorMsg(err?.message || t("Could not load analytics. Please retry."));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [period, t, chartMetric]
  );

  useEffect(() => {
    void loadData(false, period);
  }, [period]);

  useEffect(() => {
    const refreshSilent = () => void loadData(false, period);
    const unsubOrders = subscribeRiderOrders(refreshSilent);
    const unsubWallet = subscribeRiderWallet(refreshSilent);
    return () => {
      unsubOrders();
      unsubWallet();
    };
  }, [period, loadData]);

  const handlePeriodChange = (newPeriod: AnalyticsPeriod) => {
    triggerHaptic(15);
    setPeriod(newPeriod);
  };

  const handleSaveGoal = (amt: number) => {
    const clean = Math.max(200, Math.min(10000, Math.round(amt)));
    triggerHaptic(20);
    setDailyGoal(clean);
    try {
      localStorage.setItem(GOAL_STORAGE_KEY, String(clean));
    } catch {}
    setIsGoalModalOpen(false);
    toast.success(t("Daily goal updated!"));
  };

  const periodLabels: Record<AnalyticsPeriod, string> = {
    today: t("Today"),
    week: t("7 Days"),
    month: t("30 Days"),
    all: t("All Time"),
  };

  const totalEarnings = summary?.totalEarnings ?? 0;
  const tripsCompleted = summary?.tripsCompleted ?? 0;
  const inProcessTrips = summary?.inProcessTrips ?? 0;
  const tripsCancelled = summary?.tripsCancelled ?? 0;
  const tripsMissed = summary?.tripsMissed ?? 0;
  const offersAccepted = summary?.offersAccepted ?? 0;
  const offersTotal = summary?.offersTotal ?? 0;
  const completionRate = summary?.completionRate ?? 0;
  const acceptanceRate = summary?.acceptanceRate ?? 0;
  const onTimeRate = summary?.onTimeRate ?? 0;
  const totalDistanceKm = summary?.totalDistanceKm ?? 0;
  const avgDeliveryMinutes = summary?.avgDeliveryMinutes ?? 0;
  const customerRating = summary?.customerRating ?? 0;
  const totalReviews = summary?.totalReviews ?? 0;
  const breakdown = summary?.breakdown ?? {
    baseFare: 0,
    distancePay: 0,
    surgeBonus: 0,
    questBonus: 0,
    qualityBonus: 0,
    tipAmount: 0,
  };
  const trends = summary?.trends ?? [];

  const yieldPerKm = totalDistanceKm > 0 ? totalEarnings / totalDistanceKm : 0;
  const avgPerTrip = tripsCompleted > 0 ? totalEarnings / tripsCompleted : 0;

  const grossMixTotal =
    breakdown.baseFare +
    breakdown.distancePay +
    breakdown.surgeBonus +
    breakdown.questBonus +
    breakdown.qualityBonus +
    breakdown.tipAmount;

  const pctBase = grossMixTotal > 0 ? Math.round((breakdown.baseFare / grossMixTotal) * 100) : 0;
  const pctDist = grossMixTotal > 0 ? Math.round((breakdown.distancePay / grossMixTotal) * 100) : 0;
  const pctSurge = grossMixTotal > 0 ? Math.round((breakdown.surgeBonus / grossMixTotal) * 100) : 0;
  const pctBonus =
    grossMixTotal > 0 ? Math.max(0, 100 - pctBase - pctDist - pctSurge) : 0;

  const selectedPoint = trends[selectedTrendIdx] || trends[trends.length - 1] || null;
  const goalProgress = Math.min(100, Math.round((totalEarnings / Math.max(1, dailyGoal)) * 100));

  const trendMaxVal = Math.max(
    0,
    ...trends.map((p) =>
      chartMetric === "orders"
        ? p.orders
        : chartMetric === "distanceKm"
        ? p.distanceKm
        : p.earnings
    )
  );

  return (
    <div className="relative flex flex-col w-full min-h-[100dvh] max-w-md mx-auto bg-[#F9FAFC] text-[#0C0C0C] select-none font-sans pb-28">
      {/* Sticky Daylight Header */}
      <header
        className="sticky top-0 z-40 bg-white border-b border-[#DDE5ED] shrink-0"
        style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 12px), 44px)" }}
      >
        <div className="flex items-center justify-between px-4 pb-3 gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                if (typeof window !== "undefined" && window.history.length > 1) {
                  window.history.back();
                } else {
                  navigate({ to: "/dashboard" });
                }
              }}
              className="w-9 h-9 -ml-1 text-[#0C0C0C] hover:bg-neutral-100 rounded-xl flex items-center justify-center active:scale-95 transition-all cursor-pointer shrink-0"
              aria-label={t("Back to Dashboard")}
            >
              <ArrowLeft className="size-5 stroke-[2.2]" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base font-extrabold tracking-tight text-[#0C0C0C] truncate">
                {t("Performance & Analytics")}
              </h1>
              <p className="text-[11px] font-medium text-neutral-500 truncate">
                {isOwnFleetStaff
                  ? session?.employerPartnerName || t("Store Fleet Operations")
                  : t("Live payout & delivery record")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isOwnFleetStaff && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  setCustomGoalInput(String(dailyGoal));
                  setIsGoalModalOpen(true);
                }}
                className="px-2.5 h-8 rounded-lg border border-[#DDE5ED] bg-[#F9FAFC] hover:bg-neutral-100 text-[11px] font-bold text-[#0C0C0C] cursor-pointer"
              >
                {t("Goal")} ₹{dailyGoal}
              </button>
            )}

            <button
              type="button"
              onClick={() => void loadData(true, period)}
              disabled={refreshing}
              className="w-8 h-8 rounded-lg border border-[#DDE5ED] bg-white hover:bg-neutral-50 text-neutral-700 flex items-center justify-center cursor-pointer"
              aria-label={t("Refresh Analytics")}
            >
              <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin text-[#05AC5F]" : ""}`} />
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                navigate({ to: "/help" });
              }}
              className="w-8 h-8 rounded-lg border border-[#DDE5ED] bg-white hover:bg-neutral-50 text-neutral-700 flex items-center justify-center cursor-pointer"
              aria-label={t("Help")}
            >
              <Headphones className="size-3.5" />
            </button>
          </div>
        </div>

        {/* Hairline Period Segment Bar */}
        <div className="px-4 pb-2.5 grid grid-cols-4 gap-1.5 text-xs font-bold">
          {(["today", "week", "month", "all"] as AnalyticsPeriod[]).map((p) => {
            const active = period === p;
            return (
              <button
                key={p}
                type="button"
                onClick={() => handlePeriodChange(p)}
                className={`py-2 rounded-xl transition-all cursor-pointer ${
                  active
                    ? "bg-[#0C0C0C] text-white font-extrabold"
                    : "bg-[#F9FAFC] border border-[#DDE5ED] text-neutral-600 hover:text-[#0C0C0C]"
                }`}
              >
                {periodLabels[p]}
              </button>
            );
          })}
        </div>
      </header>

      <main className="px-4 pt-3.5 space-y-3">
        {errorMsg && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-rose-800">
            <span className="flex items-center gap-2 font-semibold">
              <AlertCircle className="size-4 shrink-0" />
              {errorMsg}
            </span>
            <button
              type="button"
              onClick={() => void loadData(true, period)}
              className="font-extrabold underline shrink-0 cursor-pointer"
            >
              {t("Retry")}
            </button>
          </div>
        )}

        {/* 1. Primary Summary Card */}
        <section className="bg-white border border-[#DDE5ED] rounded-2xl p-4 space-y-3.5">
          {loading && !summary ? (
            <div className="space-y-3 animate-pulse">
              <div className="h-4 w-28 bg-neutral-100 rounded" />
              <div className="h-8 w-36 bg-neutral-100 rounded" />
              <div className="h-12 bg-neutral-100 rounded-xl" />
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold text-neutral-500 uppercase tracking-wider">
                    {isOwnFleetStaff ? t("Completed Deliveries") : `${periodLabels[period]} ${t("Earnings")}`}
                  </p>
                  <p className="text-3xl font-extrabold text-[#0C0C0C] tracking-tight mt-0.5 tabular-nums">
                    {isOwnFleetStaff
                      ? tripsCompleted
                      : `₹${totalEarnings.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`}
                  </p>
                  <p className="text-xs font-semibold text-neutral-600 mt-1 tabular-nums">
                    <span className="text-[#048A4C] font-bold">
                      {tripsCompleted} {t("Completed")}
                    </span>
                    {inProcessTrips > 0 ? ` · ${inProcessTrips} ${t("In Process")}` : ""}
                    {tripsCancelled > 0 ? ` · ${tripsCancelled} ${t("Cancelled")}` : ""}
                    {tripsMissed > 0 ? ` · ${tripsMissed} ${t("Missed")}` : ""}
                  </p>
                </div>

                {!isOwnFleetStaff && period === "today" && (
                  <div className="text-right shrink-0">
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full border border-[#DDE5ED] bg-[#F9FAFC] text-[11px] font-extrabold text-[#048A4C] tabular-nums">
                      {goalProgress}% {t("of Goal")}
                    </span>
                  </div>
                )}
              </div>

              {!isOwnFleetStaff && period === "today" && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-[11px] font-semibold text-neutral-500 tabular-nums">
                    <span>{t("Daily Target")}</span>
                    <span>
                      ₹{Math.round(totalEarnings).toLocaleString("en-IN")} / ₹{dailyGoal.toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-[#F1F5F9] overflow-hidden">
                    <div
                      className="h-full bg-[#05AC5F] rounded-full transition-all duration-500"
                      style={{ width: `${goalProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {/* 3-Column Metrics Strip */}
              <div className="grid grid-cols-3 divide-x divide-[#DDE5ED] rounded-xl border border-[#DDE5ED] bg-[#F9FAFC] py-2.5 text-center">
                <div className="px-2">
                  <p className="text-[10px] font-semibold text-neutral-500">
                    {isOwnFleetStaff ? t("On-Time Rate") : t("Avg / Trip")}
                  </p>
                  <p className="text-xs font-extrabold text-[#0C0C0C] mt-0.5 tabular-nums">
                    {isOwnFleetStaff ? `${onTimeRate.toFixed(0)}%` : `₹${avgPerTrip.toFixed(0)}`}
                  </p>
                </div>
                <div className="px-2">
                  <p className="text-[10px] font-semibold text-neutral-500">
                    {isOwnFleetStaff ? t("Avg Speed") : t("Per KM Yield")}
                  </p>
                  <p className="text-xs font-extrabold text-[#048A4C] mt-0.5 tabular-nums">
                    {isOwnFleetStaff
                      ? avgDeliveryMinutes > 0
                        ? `${avgDeliveryMinutes.toFixed(0)} min`
                        : "—"
                      : totalDistanceKm > 0
                      ? `₹${yieldPerKm.toFixed(1)}/km`
                      : "—"}
                  </p>
                </div>
                <div className="px-2">
                  <p className="text-[10px] font-semibold text-neutral-500">{t("Distance")}</p>
                  <p className="text-xs font-extrabold text-[#0C0C0C] mt-0.5 tabular-nums">
                    {totalDistanceKm.toFixed(1)} km
                  </p>
                </div>
              </div>
            </>
          )}
        </section>

        {/* Live In-Process Banner if active pickup/wash legs exist */}
        {inProcessTrips > 0 && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              navigate({ to: "/history" });
            }}
            className="w-full bg-white border border-[#DDE5ED] rounded-2xl p-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F9FAFC] active:scale-[0.99] transition cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="size-8 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
                <Clock className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-[#0C0C0C]">
                  {t("{count} Active / In-Wash Trips", { count: inProcessTrips })}
                </p>
                <p className="text-[11px] font-medium text-neutral-500 truncate">
                  {t("Open Trip History to track pickup & return settlement")}
                </p>
              </div>
            </div>
            <ChevronRight className="size-4 text-neutral-400 shrink-0" />
          </button>
        )}

        {/* 2. Trend Bar Chart */}
        <section className="bg-white border border-[#DDE5ED] rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-xs font-extrabold text-[#0C0C0C] flex items-center gap-1.5">
                <TrendingUp className="size-3.5 text-[#05AC5F] shrink-0" />
                <span>{period === "today" ? t("Today by Shift Window") : t("Activity Breakdown")}</span>
              </h2>
              {selectedPoint && (
                <p className="text-[11px] font-semibold text-[#048A4C] truncate mt-0.5 tabular-nums">
                  {selectedPoint.label} ·{" "}
                  {!isOwnFleetStaff ? `₹${Math.round(selectedPoint.earnings)} · ` : ""}
                  {selectedPoint.orders} {t("Trips")} · {selectedPoint.distanceKm.toFixed(1)} km
                </p>
              )}
            </div>

            <div className="flex items-center p-0.5 bg-[#F9FAFC] border border-[#DDE5ED] rounded-xl text-[10px] font-bold shrink-0">
              {!isOwnFleetStaff && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    setChartMetric("earnings");
                  }}
                  className={`px-2 py-1 rounded-lg cursor-pointer transition ${
                    chartMetric === "earnings"
                      ? "bg-[#0C0C0C] text-white"
                      : "text-neutral-600 hover:text-[#0C0C0C]"
                  }`}
                >
                  ₹ Pay
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  setChartMetric("orders");
                }}
                className={`px-2 py-1 rounded-lg cursor-pointer transition ${
                  chartMetric === "orders"
                    ? "bg-[#0C0C0C] text-white"
                    : "text-neutral-600 hover:text-[#0C0C0C]"
                }`}
              >
                {t("Trips")}
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  setChartMetric("distanceKm");
                }}
                className={`px-2 py-1 rounded-lg cursor-pointer transition ${
                  chartMetric === "distanceKm"
                    ? "bg-[#0C0C0C] text-white"
                    : "text-neutral-600 hover:text-[#0C0C0C]"
                }`}
              >
                KM
              </button>
            </div>
          </div>

          {trends.length === 0 || trendMaxVal <= 0 ? (
            <div className="py-7 text-center text-xs text-neutral-500 font-medium border border-dashed border-[#DDE5ED] rounded-xl bg-[#F9FAFC]">
              {t("Complete deliveries in this period to view live activity bars.")}
            </div>
          ) : (
            <div className="grid grid-flow-col auto-cols-fr gap-2 items-end h-32 pt-2 pb-1">
              {trends.map((item, idx) => {
                const val =
                  chartMetric === "orders"
                    ? item.orders
                    : chartMetric === "distanceKm"
                    ? item.distanceKm
                    : item.earnings;
                const heightPercent =
                  val > 0 ? Math.min(100, Math.max(14, (val / trendMaxVal) * 100)) : 6;
                const isSelected = idx === selectedTrendIdx;

                const valueText =
                  chartMetric === "earnings"
                    ? item.earnings > 0
                      ? `₹${Math.round(item.earnings)}`
                      : "0"
                    : chartMetric === "orders"
                    ? String(item.orders)
                    : item.distanceKm > 0
                    ? `${item.distanceKm.toFixed(1)}`
                    : "0";

                return (
                  <button
                    key={`${item.date}-${idx}`}
                    type="button"
                    onClick={() => {
                      triggerHaptic(15);
                      setSelectedTrendIdx(idx);
                    }}
                    className="flex flex-col items-center gap-1.5 h-full justify-end cursor-pointer"
                  >
                    <span
                      className={`text-[10px] tabular-nums truncate ${
                        isSelected ? "font-extrabold text-[#0C0C0C]" : "font-medium text-neutral-500"
                      }`}
                    >
                      {valueText}
                    </span>
                    <div
                      style={{ height: `${heightPercent}%` }}
                      className={`w-full max-w-[34px] rounded-t-lg transition-all ${
                        isSelected
                          ? "bg-[#05AC5F]"
                          : val > 0
                          ? "bg-neutral-300 hover:bg-neutral-400"
                          : "bg-neutral-100"
                      }`}
                    />
                    <span
                      className={`text-[10px] truncate ${
                        isSelected ? "font-extrabold text-[#0C0C0C]" : "font-medium text-neutral-500"
                      }`}
                    >
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* 3. Live Reliability & Quality Grid (100% Real Data) */}
        <section className="grid grid-cols-2 gap-2.5">
          <div className="p-3.5 bg-white rounded-2xl border border-[#DDE5ED] space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-neutral-500">{t("Acceptance Rate")}</span>
              <Target className="size-3.5 text-neutral-400" />
            </div>
            <p className="text-xl font-extrabold text-[#0C0C0C] tabular-nums">
              {offersTotal > 0 ? `${acceptanceRate.toFixed(1)}%` : "—"}
            </p>
            <p className="text-[11px] text-neutral-500 font-medium tabular-nums">
              {offersTotal > 0
                ? t("{accepted} of {total} offers", { accepted: offersAccepted, total: offersTotal })
                : t("No offers recorded yet")}
            </p>
          </div>

          <div className="p-3.5 bg-white rounded-2xl border border-[#DDE5ED] space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-neutral-500">{t("Completion Rate")}</span>
              <CheckCircle2 className="size-3.5 text-[#05AC5F]" />
            </div>
            <p className="text-xl font-extrabold text-[#0C0C0C] tabular-nums">
              {tripsCompleted + tripsCancelled > 0 ? `${completionRate.toFixed(1)}%` : "—"}
            </p>
            <p className="text-[11px] text-neutral-500 font-medium tabular-nums">
              {tripsCompleted + tripsCancelled > 0
                ? t("{done} done · {cancelled} cancelled", { done: tripsCompleted, cancelled: tripsCancelled })
                : t("No finished trips yet")}
            </p>
          </div>

          <div className="p-3.5 bg-white rounded-2xl border border-[#DDE5ED] space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-neutral-500">{t("Avg Trip Duration")}</span>
              <Clock className="size-3.5 text-neutral-400" />
            </div>
            <p className="text-xl font-extrabold text-[#0C0C0C] tabular-nums">
              {avgDeliveryMinutes > 0 ? `${avgDeliveryMinutes.toFixed(0)} min` : "—"}
            </p>
            <p className="text-[11px] text-neutral-500 font-medium tabular-nums">
              {avgDeliveryMinutes > 0
                ? t("{pct}% within 45 min SLA", { pct: onTimeRate.toFixed(0) })
                : t("Measured from pickup to drop")}
            </p>
          </div>

          <div className="p-3.5 bg-white rounded-2xl border border-[#DDE5ED] space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-neutral-500">{t("Customer Rating")}</span>
              <Star className="size-3.5 fill-amber-500 text-amber-500" />
            </div>
            <p className="text-xl font-extrabold text-[#0C0C0C] tabular-nums">
              {totalReviews > 0 ? `${customerRating.toFixed(1)} ★` : t("New")}
            </p>
            <p className="text-[11px] text-neutral-500 font-medium tabular-nums">
              {totalReviews > 0
                ? t("{count} verified ratings", { count: totalReviews })
                : t("Awaiting first review")}
            </p>
          </div>
        </section>

        {/* 4. Earnings Breakdown (Reconciled with Wallet Ledger) */}
        {!isOwnFleetStaff && (
          <section className="bg-white rounded-2xl border border-[#DDE5ED] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold text-[#0C0C0C]">{t("Earnings Breakdown")}</h3>
              <span className="text-[11px] font-bold text-[#048A4C]">{t("0% Commission")}</span>
            </div>

            <div className="w-full h-2 rounded-full overflow-hidden flex gap-0.5 bg-[#F1F5F9]">
              <div className="bg-[#0C0C0C] h-full" style={{ width: `${pctBase}%` }} />
              <div className="bg-neutral-500 h-full" style={{ width: `${pctDist}%` }} />
              <div className="bg-amber-500 h-full" style={{ width: `${pctSurge}%` }} />
              <div className="bg-[#05AC5F] h-full" style={{ width: `${pctBonus}%` }} />
            </div>

            <div className="space-y-2 text-xs pt-0.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 font-medium text-neutral-600">
                  <span className="w-2 h-2 rounded-full bg-[#0C0C0C]" />
                  <span>{t("Base Delivery & Pickup Fares")}</span>
                </span>
                <span className="font-bold text-[#0C0C0C] tabular-nums">
                  ₹{breakdown.baseFare.toFixed(2)}
                </span>
              </div>

              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 font-medium text-neutral-600">
                  <span className="w-2 h-2 rounded-full bg-neutral-500" />
                  <span>{t("Distance Pay")}</span>
                </span>
                <span className="font-bold text-[#0C0C0C] tabular-nums">
                  ₹{breakdown.distancePay.toFixed(2)}
                </span>
              </div>

              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 font-medium text-neutral-600">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  <span>{t("Peak & Express Surge Pay")}</span>
                </span>
                <span className="font-bold text-[#0C0C0C] tabular-nums">
                  +₹{breakdown.surgeBonus.toFixed(2)}
                </span>
              </div>

              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 font-medium text-neutral-600">
                  <span className="w-2 h-2 rounded-full bg-[#05AC5F]" />
                  <span>{t("Quest & Quality Bonuses")}</span>
                </span>
                <span className="font-bold text-[#048A4C] tabular-nums">
                  +₹{(breakdown.questBonus + breakdown.qualityBonus).toFixed(2)}
                </span>
              </div>

              {breakdown.tipAmount > 0 && (
                <div className="flex items-center justify-between">
                  <span className="font-medium text-neutral-600">{t("Customer Tips (100% yours)")}</span>
                  <span className="font-bold text-[#048A4C] tabular-nums">
                    +₹{breakdown.tipAmount.toFixed(2)}
                  </span>
                </div>
              )}

              <div className="pt-2.5 border-t border-[#DDE5ED] flex items-center justify-between text-[#048A4C] font-bold">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="size-4" />
                  <span>{t("Platform Fee Deducted")}</span>
                </span>
                <span className="tabular-nums">₹0.00</span>
              </div>
            </div>
          </section>
        )}

        {/* 5. Navigation Shortcuts */}
        <section className="grid grid-cols-1 gap-2">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              navigate({ to: "/history" });
            }}
            className="w-full h-11 rounded-2xl bg-white border border-[#DDE5ED] hover:bg-neutral-50 text-[#0C0C0C] font-bold text-xs flex items-center justify-between px-4 cursor-pointer transition"
          >
            <span className="flex items-center gap-2">
              <History className="size-4 text-neutral-600" />
              <span>{t("Open Complete Trip History")}</span>
            </span>
            <ChevronRight className="size-4 text-neutral-400" />
          </button>

          {!isOwnFleetStaff && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                navigate({ to: "/incentives" });
              }}
              className="w-full h-11 rounded-2xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-extrabold text-xs flex items-center justify-between px-4 cursor-pointer transition"
            >
              <span className="flex items-center gap-2">
                <Compass className="size-4" />
                <span>{t("View Live Daily Incentives")}</span>
              </span>
              <ChevronRight className="size-4" />
            </button>
          )}
        </section>
      </main>

      <RiderBottomNav active="dashboard" />

      {/* Daily Goal Sheet */}
      {isGoalModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4"
          onClick={() => setIsGoalModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 border border-[#DDE5ED] shadow-2xl space-y-4"
            style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom, 0px))" }}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#DDE5ED]">
              <h3 className="text-sm font-extrabold text-[#0C0C0C]">{t("Set Daily Earning Target")}</h3>
              <button
                type="button"
                onClick={() => setIsGoalModalOpen(false)}
                className="w-8 h-8 rounded-full bg-[#F9FAFC] border border-[#DDE5ED] flex items-center justify-center text-neutral-700 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs font-extrabold">
              {[600, 800, 1200].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => handleSaveGoal(amt)}
                  className={`py-3 rounded-xl border cursor-pointer transition tabular-nums ${
                    dailyGoal === amt
                      ? "bg-[#05AC5F] text-white border-[#05AC5F]"
                      : "bg-[#F9FAFC] text-[#0C0C0C] border-[#DDE5ED] hover:border-neutral-300"
                  }`}
                >
                  ₹{amt.toLocaleString("en-IN")}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="number"
                min={200}
                max={10000}
                step={50}
                value={customGoalInput}
                onChange={(e) => setCustomGoalInput(e.target.value)}
                placeholder={t("Custom amount (₹)")}
                className="flex-1 h-11 px-3.5 rounded-xl border border-[#DDE5ED] bg-[#F9FAFC] text-sm font-bold text-[#0C0C0C] focus:bg-white focus:border-[#05AC5F] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleSaveGoal(Number(customGoalInput) || dailyGoal)}
                className="h-11 px-5 rounded-xl bg-[#0C0C0C] text-white text-xs font-extrabold cursor-pointer shrink-0"
              >
                {t("Save")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

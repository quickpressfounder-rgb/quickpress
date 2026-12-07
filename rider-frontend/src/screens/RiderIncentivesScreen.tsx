import { useNavigate } from "@tanstack/react-router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Clock,
  Compass,
  Headphones,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trophy,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import {
  fetchRiderIncentives,
  claimRiderIncentive,
  type RiderIncentivesResponse,
} from "../api/rider/rider-incentives-api";
import { RiderBottomNav } from "../components/RiderBottomNav";
import { triggerHaptic, playSuccessChime, speakText } from "../lib/captain-audio";
import { useLanguage } from "../lib/i18n";

type TabKey = "milestones" | "quests" | "streak" | "calculator";

interface MilestoneLevel {
  level: number;
  title: string;
  target: number;
  reward: number;
  description: string;
}

const DEFAULT_MILESTONE_LEVELS: MilestoneLevel[] = [
  {
    level: 1,
    title: "Level 1: Starter Target",
    target: 1,
    reward: 25.0,
    description: "Complete 1st delivery today to activate daily bonus streak",
  },
  {
    level: 2,
    title: "Level 2: City Cruiser",
    target: 3,
    reward: 60.0,
    description: "3 completed deliveries across Kasganj market hub",
  },
  {
    level: 3,
    title: "Level 3: Speedster Milestone",
    target: 5,
    reward: 120.0,
    description: "5 deliveries! Qualifies for speed and fuel cash bonus",
  },
  {
    level: 4,
    title: "Level 4: Express Milestone",
    target: 8,
    reward: 200.0,
    description: "8 deliveries completed with on-time delivery guarantee",
  },
  {
    level: 5,
    title: "Level 5: Master Champion",
    target: 12,
    reward: 350.0,
    description: "12 deliveries! Elite captain jackpot with weekly bonus multiplier",
  },
];

export function RiderIncentivesScreen() {
  const navigate = useNavigate();
  const { t } = useLanguage();

  const [activeTab, setActiveTab] = useState<TabKey>("milestones");
  const [data, setData] = useState<RiderIncentivesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [claimingLevel, setClaimingLevel] = useState<number | null>(null);

  // Pro Income Simulator State
  const [calcTrips, setCalcTrips] = useState<number>(10);
  const [calcDaysPerWeek, setCalcDaysPerWeek] = useState<number>(6);
  const [includeSurge, setIncludeSurge] = useState<boolean>(true);
  const [timeLeft, setTimeLeft] = useState<string>("");

  useEffect(() => {
    const updateCountdown = () => {
      const now = new Date();
      const endOfDay = new Date();
      endOfDay.setHours(23, 59, 59, 999);
      const diffMs = Math.max(0, endOfDay.getTime() - now.getTime());
      const hours = Math.floor(diffMs / (1000 * 60 * 60));
      const mins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
      const secs = Math.floor((diffMs % (1000 * 60)) / 1000);
      setTimeLeft(
        `${String(hours).padStart(2, "0")}h ${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`
      );
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, []);

  const loadData = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);

      const res = await fetchRiderIncentives();
      if (res) {
        setData(res);
        try {
          localStorage.setItem("qp_cached_incentives", JSON.stringify(res));
        } catch {}
      }
    } catch {
      try {
        const raw = localStorage.getItem("qp_cached_incentives");
        if (raw) setData(JSON.parse(raw));
      } catch {}
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleClaimMilestone = async (level: number) => {
    try {
      setClaimingLevel(level);
      triggerHaptic([40, 60, 100]);
      const res = await claimRiderIncentive(level);
      if (res && (res.ok || (res as any).success)) {
        const rewardAmt = res.reward || (res as any).claimedAmount || 50;
        playSuccessChime();
        speakText(t("Milestone claimed. ₹{amount} added to your wallet.", { amount: rewardAmt }));
        toast.success(t("Milestone Claimed! ₹{amount} credited to wallet", { amount: rewardAmt }));
        await loadData(true);
      } else {
        toast.error(res?.message || t("Milestone not yet completed"));
      }
    } catch (err: any) {
      toast.error(err?.message || t("Could not claim milestone incentive"));
    } finally {
      setClaimingLevel(null);
    }
  };

  const calculatedEarnings = useMemo(() => {
    const trips = Math.max(0, calcTrips);
    const avgFarePerTrip = 45;
    const baseFare = trips * avgFarePerTrip;

    let milestoneBonus = 0;
    if (trips >= 15) milestoneBonus = 450;
    else if (trips >= 12) milestoneBonus = 350;
    else if (trips >= 8) milestoneBonus = 200;
    else if (trips >= 5) milestoneBonus = 120;
    else if (trips >= 3) milestoneBonus = 60;
    else if (trips >= 1) milestoneBonus = 25;

    const surgeAndQuests = includeSurge ? Math.round(baseFare * 0.2) : 0;
    const dailyTotal = baseFare + milestoneBonus + surgeAndQuests;
    const weeklyTotal = Math.round(dailyTotal * calcDaysPerWeek);
    const monthlyTotal = Math.round(weeklyTotal * 4.33);
    const effectivePerTrip = trips > 0 ? Math.round(dailyTotal / trips) : 0;

    return {
      trips,
      baseFare,
      milestoneBonus,
      surgeAndQuests,
      total: dailyTotal,
      weeklyTotal,
      monthlyTotal,
      effectivePerTrip,
    };
  }, [calcTrips, calcDaysPerWeek, includeSurge]);

  const completedToday = Number(data?.completedToday ?? 0);
  const totalIncentives = Number(data?.totalIncentivesEarnedToday ?? 0);
  const quests = data?.specialQuests ?? [];
  const surgeZones = data?.surgeZones ?? [];
  const weeklyStreak = data?.weeklyStreak;

  const activeMilestones = useMemo(() => {
    if (data?.candyCrushLevels && data.candyCrushLevels.length > 0) {
      return data.candyCrushLevels.map((lvl) => ({
        level: lvl.level,
        title: lvl.title || `Level ${lvl.level}`,
        target: lvl.target,
        reward: lvl.reward,
        description: lvl.description,
        isClaimed: lvl.isClaimed,
        isClaimable: lvl.isClaimable,
        progress: lvl.progress,
        progressPercent: lvl.progressPercent,
      }));
    }
    return DEFAULT_MILESTONE_LEVELS.map((lvl) => {
      const progress = Math.min(completedToday, lvl.target);
      const progressPercent = Math.min(100, Math.round((progress / lvl.target) * 100));
      return {
        ...lvl,
        isClaimed: false,
        isClaimable: completedToday >= lvl.target,
        progress,
        progressPercent,
      };
    });
  }, [data?.candyCrushLevels, completedToday]);

  const maxTarget = activeMilestones[activeMilestones.length - 1]?.target || 12;
  const masterPercent = Math.min(100, Math.round((completedToday / maxTarget) * 100));

  return (
    <div className="flex flex-col w-full min-h-[100dvh] max-w-md mx-auto bg-[#F8F9FA] text-zinc-900 select-none font-sans pb-28">
      {/* 1. CLEAN RAPIDO + CLASSIC HEADER */}
      <header
        className="sticky top-0 z-40 bg-white border-b border-zinc-200/70 shadow-2xs shrink-0"
        style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 12px), 48px)" }}
      >
        <div className="flex items-center justify-between px-4 pb-2.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                navigate({ to: "/dashboard" });
              }}
              className="w-8 h-8 -ml-1 text-zinc-900 hover:bg-zinc-100 rounded-xl flex items-center justify-center active:scale-95 transition-all cursor-pointer"
              aria-label={t("Back to Dashboard")}
            >
              <ArrowLeft className="size-5 stroke-[2.2]" />
            </button>
            <div>
              <h1 className="text-lg font-extrabold tracking-tight text-zinc-950">
                {t("incentives.title", "Incentives & Targets")}
              </h1>
              <p className="text-[11px] font-semibold text-amber-700 flex items-center gap-1 tabular-nums">
                <Clock className="size-3" />
                <span>{t("Resets in: {time}", { time: timeLeft || "--:--" })}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                navigate({ to: "/help" });
              }}
              className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-bold text-zinc-800 hover:bg-zinc-50 cursor-pointer"
            >
              <Headphones className="size-3.5 text-zinc-700" />
              <span>{t("Help")}</span>
            </button>

            <button
              type="button"
              onClick={() => loadData(true)}
              disabled={loading || refreshing}
              className="p-2 text-zinc-900 hover:bg-zinc-100 rounded-xl active:scale-95 transition-all cursor-pointer"
              title={t("Refresh Incentives")}
              aria-label={t("Refresh Incentives")}
            >
              <RefreshCw
                className={`size-4 ${loading || refreshing ? "animate-spin text-emerald-600" : ""}`}
              />
            </button>
          </div>
        </div>

        {/* 4 Crisp Pill Sub-Tabs */}
        <div className="px-4 pb-2.5 grid grid-cols-4 gap-1 text-[11px] font-extrabold">
          {[
            { id: "milestones", label: t("Milestones") },
            { id: "quests", label: t("Quests") },
            { id: "streak", label: t("Streak") },
            { id: "calculator", label: t("Calculator") },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  setActiveTab(tab.id as TabKey);
                }}
                className={`py-1.5 px-1 rounded-xl truncate transition-all cursor-pointer ${
                  active
                    ? "bg-zinc-950 text-white"
                    : "bg-zinc-100 text-zinc-600 hover:text-zinc-900"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* 2. BODY */}
      <main className="px-4 pt-3.5 space-y-3.5">
        {/* 2.1 SKY-BLUE MASTER TARGET PROGRESS HERO */}
        <div className="bg-[#E8F0FE] border border-[#D2E3FC] rounded-3xl p-4 space-y-3 shadow-2xs">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-extrabold text-blue-900/75 uppercase tracking-wider">
                {t("Completed Orders")}
              </p>
              <p className="text-2xl font-extrabold text-zinc-950 mt-0.5 tabular-nums">
                {completedToday}{" "}
                <span className="text-sm font-bold text-blue-950/70">/ {maxTarget} {t("Trips")}</span>
              </p>
            </div>

            <div className="text-right">
              <p className="text-[11px] font-extrabold text-blue-900/75 uppercase tracking-wider">
                {t("Bonus Unlocked")}
              </p>
              <p className="text-xl font-extrabold text-emerald-700 mt-0.5 tabular-nums">
                +₹{totalIncentives.toFixed(0)}
              </p>
            </div>
          </div>

          <div className="space-y-2 pt-0.5">
            <div className="w-full h-2.5 rounded-full bg-white border border-[#D2E3FC] overflow-hidden">
              <div
                className="h-full bg-zinc-950 rounded-full transition-all duration-500"
                style={{ width: `${masterPercent}%` }}
              />
            </div>

            <div className="grid grid-cols-5 text-center text-[10px] font-extrabold tabular-nums">
              {activeMilestones.slice(0, 5).map((m) => {
                const hit = completedToday >= m.target;
                return (
                  <span
                    key={m.level}
                    className={hit ? "text-emerald-700" : "text-blue-950/60"}
                  >
                    {m.target}T (₹{m.reward.toFixed(0)}){hit ? " ✓" : ""}
                  </span>
                );
              })}
            </div>
          </div>
        </div>

        {/* Ready to Claim Alert */}
        {(data?.totalClaimableIncentives ?? 0) > 0 && (
          <div className="p-3.5 rounded-2xl bg-white border-2 border-[#FFC107] shadow-2xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex size-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700 shrink-0">
                <Award className="size-5" />
              </div>
              <div className="min-w-0">
                <h4 className="text-xs font-extrabold text-zinc-950">
                  {t("₹{amount} Ready to Claim", {
                    amount: Number(data?.totalClaimableIncentives).toFixed(0),
                  })}
                </h4>
                <p className="text-[11px] text-zinc-500 truncate">
                  {t("Tap below to instantly credit bonus to your wallet")}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab("milestones")}
              className="px-3.5 py-2 rounded-xl bg-[#FFC107] text-zinc-950 text-xs font-extrabold shrink-0 cursor-pointer"
            >
              {t("Claim")}
            </button>
          </div>
        )}

        {/* TAB 1: DAILY MILESTONE TARGETS */}
        {activeTab === "milestones" && (
          <div className="space-y-2.5">
            {activeMilestones.map((m) => {
              const isReached = completedToday >= m.target;
              const progress = Math.min(completedToday, m.target);
              const percent = Math.min(100, Math.round((progress / Math.max(1, m.target)) * 100));

              return (
                <div
                  key={m.level}
                  className={`p-4 bg-white rounded-2xl shadow-2xs space-y-2.5 ${
                    isReached && !m.isClaimed
                      ? "border-2 border-[#FFC107]"
                      : "border border-zinc-200/80"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-3">
                      <div
                        className={`flex size-9 items-center justify-center rounded-xl shrink-0 font-extrabold text-xs ${
                          isReached
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : "bg-[#F8F9FA] text-zinc-700 border border-zinc-200"
                        }`}
                      >
                        {isReached ? <CheckCircle2 className="size-4 text-emerald-600" /> : m.level}
                      </div>

                      <div>
                        <h4 className="text-xs font-extrabold text-zinc-950 leading-tight">
                          {t(m.title)}
                        </h4>
                        <p className="text-[11px] text-zinc-500 mt-0.5 font-medium">
                          {t(m.description)}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="text-sm font-extrabold text-emerald-700 tabular-nums">
                        +₹{Number(m.reward).toFixed(0)}
                      </span>
                      <p className="text-[10px] font-semibold text-zinc-500 mt-0.5 tabular-nums">
                        {m.target} {m.target === 1 ? t("Trip") : t("Trips")}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-500 tabular-nums">
                      <span>{t("Progress: {progress}/{target} orders", { progress, target: m.target })}</span>
                      <span className="text-zinc-950 font-extrabold">{percent}%</span>
                    </div>
                    <div className="w-full h-2 bg-zinc-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          isReached ? "bg-emerald-500" : "bg-zinc-950"
                        }`}
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-0.5">
                    <span className="text-[11px] font-semibold text-zinc-500">
                      {isReached
                        ? t("Milestone Unlocked")
                        : t("{count} more to unlock", { count: Math.max(0, m.target - progress) })}
                    </span>

                    {isReached ? (
                      m.isClaimed ? (
                        <span className="text-xs font-extrabold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full border border-emerald-200">
                          {t("Claimed ✓")}
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={claimingLevel === m.level}
                          onClick={() => handleClaimMilestone(m.level)}
                          className="px-4 py-1.5 rounded-xl bg-[#FFC107] hover:bg-[#FBBF24] text-zinc-950 text-xs font-extrabold active:scale-95 transition cursor-pointer"
                        >
                          {claimingLevel === m.level
                            ? t("Claiming...")
                            : t("Claim ₹{reward}", { reward: m.reward })}
                        </button>
                      )
                    ) : (
                      <span className="flex items-center gap-1 text-xs font-bold text-zinc-400">
                        <Lock className="size-3" />
                        <span>{t("Locked")}</span>
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* TAB 2: FLASH QUESTS & SURGE ZONES */}
        {activeTab === "quests" && (
          <div className="space-y-3">
            {quests.length === 0 ? (
              <div className="p-8 bg-white rounded-2xl border border-zinc-200/80 text-center space-y-2">
                <Zap className="size-6 text-amber-500 mx-auto" />
                <p className="text-xs font-extrabold text-zinc-900">{t("No Active Flash Quests Right Now")}</p>
                <p className="text-[11px] text-zinc-500">{t("New surge quests unlock during peak hours.")}</p>
              </div>
            ) : (
              quests.map((q) => (
                <div key={q.id} className="p-4 bg-white rounded-2xl border border-zinc-200/80 shadow-2xs space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <div className="flex size-9 items-center justify-center rounded-xl bg-amber-50 text-amber-700 shrink-0">
                        <Zap className="size-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h4 className="text-xs font-extrabold text-zinc-950">{q.title}</h4>
                          {q.tag && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-700">
                              {q.tag}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-500 mt-0.5">{q.desc}</p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="text-sm font-extrabold text-emerald-700 tabular-nums">
                        +₹{Number(q.reward || 0).toFixed(0)}
                      </span>
                      <p className="text-[10px] font-semibold text-zinc-500 mt-0.5">{q.expiresIn}</p>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-zinc-100 flex items-center justify-between text-[11px]">
                    <span className="text-zinc-600 font-medium tabular-nums">
                      {t("Status:")} <strong className="text-zinc-950">{q.progress}/{q.target}</strong> {t("trips")}
                    </span>
                    {q.completed ? (
                      <span className="text-[10px] font-extrabold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                        {t("incentives.completed", "Completed")} ✓
                      </span>
                    ) : (
                      <span className="text-[10px] font-extrabold text-zinc-700 bg-zinc-100 px-2 py-0.5 rounded-full">
                        {t("In Progress")}
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}

            {surgeZones.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between px-1">
                  <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
                    {t("Kasganj Surge Zones")}
                  </h3>
                  <span className="text-[10px] font-extrabold text-emerald-700">{t("LIVE DEMAND")}</span>
                </div>
                {surgeZones.map((z) => (
                  <div
                    key={z.id}
                    className="p-3.5 bg-white rounded-2xl border border-zinc-200/80 shadow-2xs flex items-center justify-between"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="text-xs font-extrabold text-zinc-950">{z.name}</h4>
                        {z.isActive && (
                          <span className="text-[10px] font-extrabold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                            {z.multiplier}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-zinc-500 mt-0.5">
                        {z.activeTiming} · {z.demandLevel}
                      </p>
                    </div>
                    <span className="text-xs font-extrabold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-xl tabular-nums">
                      {t("+₹{bonus}/trip", { bonus: Number(z.bonusPerTrip || 0).toFixed(0) })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: WEEKLY STREAK */}
        {activeTab === "streak" && (
          <div className="space-y-3">
            <div className="p-4 rounded-2xl bg-white border border-zinc-200/80 shadow-2xs space-y-3">
              <div className="flex items-start justify-between">
                <div>
                  <span className="text-[10px] font-extrabold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                    {t("Weekly 6-Day Duty Streak")}
                  </span>
                  <p className="text-2xl font-extrabold text-zinc-950 mt-1.5 tabular-nums">
                    {weeklyStreak?.completedDays ?? 0} / {weeklyStreak?.targetDays ?? 6} {t("Days")}
                  </p>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    {t("Complete 6 duty days this week to unlock ₹500 Mega Reward")}
                  </p>
                </div>

                <div className="size-11 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
                  <Trophy className="size-5 text-amber-600" />
                </div>
              </div>

              <div className="grid grid-cols-7 gap-1.5 pt-1">
                {(weeklyStreak?.days ?? []).map((d, i) => (
                  <div
                    key={i}
                    className={`flex flex-col items-center justify-center py-2 px-1 rounded-xl text-center border ${
                      d.met
                        ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                        : d.isToday
                        ? "bg-zinc-950 text-white border-zinc-950"
                        : "bg-[#F8F9FA] text-zinc-400 border-zinc-200/70"
                    }`}
                  >
                    <span className="text-[10px] font-extrabold uppercase">{d.day}</span>
                    <div className="mt-1">
                      {d.met ? (
                        <CheckCircle2 className="size-3.5 text-emerald-600 mx-auto" />
                      ) : (
                        <span className="text-[11px] font-bold tabular-nums">{d.trips || "-"}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-4 bg-white rounded-2xl border border-zinc-200/80 shadow-2xs space-y-2">
              <h4 className="text-xs font-extrabold text-zinc-950 flex items-center gap-1.5">
                <ShieldCheck className="size-4 text-emerald-600" />
                <span>{t("Streak Rules & Eligibility")}</span>
              </h4>
              <ul className="text-[11px] text-zinc-600 space-y-1.5 list-disc pl-4 font-medium">
                <li>{t("Complete minimum 5 deliveries on any 6 days in a week.")}</li>
                <li>{t("Streak week runs from Monday 00:00 AM to Sunday 11:59 PM.")}</li>
                <li>{t("₹500 bonus is auto-credited to your settlement wallet.")}</li>
              </ul>
            </div>
          </div>
        )}

        {/* TAB 4: PRO EARNINGS SIMULATOR */}
        {activeTab === "calculator" && (
          <div className="p-4 rounded-2xl bg-white border border-zinc-200/80 shadow-2xs space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-zinc-950">{t("Daily Earnings Simulator")}</h3>
              <span className="px-2.5 py-1 rounded-full bg-zinc-950 text-white text-xs font-extrabold tabular-nums">
                {t("{count} Rides", { count: calcTrips })}
              </span>
            </div>

            {/* Daily Trips Control */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-zinc-600">
                <span>{t("Deliveries Planned Today:")}</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(15);
                      setCalcTrips((p) => Math.max(1, p - 1));
                    }}
                    className="size-7 rounded-lg bg-zinc-100 hover:bg-zinc-200 flex items-center justify-center cursor-pointer"
                  >
                    <Minus className="size-3.5" />
                  </button>
                  <span className="w-8 text-center font-extrabold text-zinc-950 tabular-nums">{calcTrips}</span>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(15);
                      setCalcTrips((p) => Math.min(25, p + 1));
                    }}
                    className="size-7 rounded-lg bg-zinc-100 hover:bg-zinc-200 flex items-center justify-center cursor-pointer"
                  >
                    <Plus className="size-3.5" />
                  </button>
                </div>
              </div>

              <input
                type="range"
                min={1}
                max={25}
                value={calcTrips}
                onChange={(e) => setCalcTrips(Number(e.target.value))}
                className="w-full accent-zinc-950 cursor-pointer"
              />
            </div>

            {/* Days / Week */}
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-bold text-zinc-600 tabular-nums">
                <span>{t("Working Days / Week")}</span>
                <span className="text-zinc-950 font-extrabold">{calcDaysPerWeek} {t("Days")}</span>
              </div>
              <input
                type="range"
                min={3}
                max={7}
                value={calcDaysPerWeek}
                onChange={(e) => setCalcDaysPerWeek(Number(e.target.value))}
                className="w-full accent-zinc-950 cursor-pointer"
              />
            </div>

            {/* Peak Surge Switch */}
            <label className="flex items-center justify-between p-3 rounded-xl bg-[#F8F9FA] border border-zinc-200/70 text-xs font-bold cursor-pointer">
              <span>{t("Include Peak Surge Slots (+20%)")}</span>
              <input
                type="checkbox"
                checked={includeSurge}
                onChange={(e) => setIncludeSurge(e.target.checked)}
                className="size-4 accent-zinc-950"
              />
            </label>

            {/* Output Tiles */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="bg-[#F8F9FA] rounded-2xl p-3 border border-zinc-200/70">
                <p className="text-[10px] font-bold text-zinc-500 uppercase">{t("Total Take-Home Pay")}</p>
                <p className="text-xl font-extrabold text-zinc-950 mt-0.5 tabular-nums">
                  ₹{calculatedEarnings.total.toLocaleString("en-IN")}
                </p>
              </div>
              <div className="bg-[#E8F0FE] rounded-2xl p-3 border border-[#D2E3FC]">
                <p className="text-[10px] font-bold text-blue-900/75 uppercase">{t("Monthly Potential")}</p>
                <p className="text-xl font-extrabold text-emerald-700 mt-0.5 tabular-nums">
                  ₹{calculatedEarnings.monthlyTotal.toLocaleString("en-IN")}
                </p>
              </div>
            </div>

            <div className="p-3 bg-[#F8F9FA] rounded-xl border border-zinc-200/60 space-y-1.5 text-xs">
              <div className="flex justify-between text-zinc-600 tabular-nums">
                <span>{t("Base Delivery Fares")}</span>
                <span className="font-bold text-zinc-950">₹{calculatedEarnings.baseFare}</span>
              </div>
              <div className="flex justify-between text-zinc-600 tabular-nums">
                <span>{t("Daily Milestone Target Bonus")}</span>
                <span className="font-bold text-emerald-700">+₹{calculatedEarnings.milestoneBonus}</span>
              </div>
              <div className="flex justify-between text-zinc-600 tabular-nums">
                <span>{t("Peak Rush & Surge Quests")}</span>
                <span className="font-bold text-amber-700">+₹{calculatedEarnings.surgeAndQuests}</span>
              </div>
            </div>
          </div>
        )}

        {/* Go Online CTA */}
        <button
          type="button"
          onClick={() => {
            triggerHaptic(30);
            navigate({ to: "/dashboard" });
          }}
          className="w-full h-12 rounded-2xl bg-[#FFC107] hover:bg-[#FBBF24] text-zinc-950 font-extrabold text-sm flex items-center justify-center gap-2 active:scale-98 transition-all cursor-pointer"
        >
          <Compass className="size-4" />
          <span>{t("Go Online & Complete Today's Target")}</span>
        </button>
      </main>

      <RiderBottomNav active="dashboard" />
    </div>
  );
}

import { useNavigate } from "@tanstack/react-router";
import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  ChevronRight,
  Crown,
  Headphones,
  MapPin,
  RefreshCw,
  Star,
  Trophy,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  fetchCityLeaderboard,
  type LeaderboardCaptain,
  type LeaderboardPeriod,
  type LeaderboardResponse,
} from "../api/rider/rider-leaderboard-api";
import { useRiderContext } from "../context/RiderContext";
import { RiderBottomNav } from "../components/RiderBottomNav";
import { CaptainSupportModal } from "../components/support/CaptainSupportModal";
import { triggerHaptic } from "../lib/captain-audio";
import { useLanguage } from "../lib/i18n";

export function RiderLeaderboardScreen() {
  const navigate = useNavigate();
  const { session } = useRiderContext();
  const { t } = useLanguage();

  const [period, setPeriod] = useState<LeaderboardPeriod>("today");
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isPrizeModalOpen, setIsPrizeModalOpen] = useState(false);
  const [compareTarget, setCompareTarget] = useState<LeaderboardCaptain | null>(null);

  const captainCity = (session as any)?.city || "";

  const loadData = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);

      try {
        const res = await fetchCityLeaderboard(period, captainCity);
        setData(res);
        if (isRefresh) {
          triggerHaptic();
          toast.success(t("leaderboard.synced") || "Leaderboard Updated");
        }
      } catch {
        toast.error(t("Failed to load leaderboard"));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [period, captainCity, t]
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  const myRank = data?.myRank;
  const topThree = data?.topThree || [];
  const leaderboard = data?.leaderboard || [];
  const prizes = data?.prizes || [];

  const rank1 = topThree.find((c) => c.rank === 1);
  const rank2 = topThree.find((c) => c.rank === 2);
  const rank3 = topThree.find((c) => c.rank === 3);

  const myTripsCount = Number(myRank?.trips ?? 0);
  const gapTrips = Number(myRank?.gapToNextRank ?? 0);
  const gapProgress = Math.min(
    100,
    gapTrips <= 0 ? 100 : Math.max(15, Math.round((myTripsCount / (myTripsCount + gapTrips)) * 100))
  );

  return (
    <div className="relative flex flex-col w-full h-[100dvh] max-w-md mx-auto bg-[#F8F9FA] shadow-xl overflow-hidden text-zinc-900 select-none font-sans">
      {/* 1. CLEAN RAPIDO + CLASSIC HEADER */}
      <header
        className="sticky top-0 z-30 bg-white border-b border-zinc-200/70 shadow-2xs shrink-0 select-none"
        style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 12px), 48px)" }}
      >
        <div className="flex items-center justify-between px-4 pb-2.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate({ to: "/dashboard" })}
              className="w-8 h-8 -ml-1 text-zinc-900 hover:bg-zinc-100 rounded-xl flex items-center justify-center active:scale-95 transition-all cursor-pointer"
              aria-label={t("common.back", "Back")}
            >
              <ArrowLeft className="size-5 text-zinc-950 stroke-[2.2]" />
            </button>
            <div>
              <h1 className="text-lg font-extrabold tracking-tight text-zinc-950">
                {t("nav.leaderboard") || "Leaderboard"}
              </h1>
              <p className="text-[11px] font-semibold text-zinc-500 flex items-center gap-1">
                <MapPin className="size-3 text-amber-500" />
                <span>
                  {data?.city || captainCity
                    ? t("{city} Hub · Real Captains", { city: data?.city || captainCity })
                    : t("Active City Fleet · Real Captains")}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                setIsPrizeModalOpen(true);
              }}
              className="px-2.5 py-1.5 rounded-full border border-zinc-200 bg-white hover:bg-zinc-50 text-[11px] font-extrabold text-zinc-800 cursor-pointer"
            >
              {t("Prize Rules")}
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                setIsHelpOpen(true);
              }}
              className="p-2 text-zinc-700 hover:bg-zinc-100 rounded-xl cursor-pointer"
              aria-label={t("Help")}
            >
              <Headphones className="size-4" />
            </button>

            <button
              type="button"
              onClick={() => loadData(true)}
              disabled={refreshing || loading}
              className="p-2 text-zinc-900 hover:bg-zinc-100 rounded-xl active:scale-95 transition-all cursor-pointer"
              title={t("Refresh Leaderboard")}
              aria-label={t("Refresh Leaderboard")}
            >
              <RefreshCw
                className={`size-4 ${refreshing || loading ? "animate-spin text-emerald-600" : ""}`}
              />
            </button>
          </div>
        </div>

        {/* 3 Clean Pill Sub-Tabs */}
        <div className="px-4 pb-2.5 grid grid-cols-3 gap-1.5 text-xs font-extrabold">
          {[
            { id: "today", label: t("leaderboard.today", "Today") },
            { id: "weekly", label: t("This Week") },
            { id: "all_time", label: t("leaderboard.allTime", "All Time") },
          ].map((tab) => {
            const active = period === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  setPeriod(tab.id as LeaderboardPeriod);
                }}
                className={`py-1.5 rounded-xl transition-all cursor-pointer ${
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
      <div
        className="flex-1 overflow-y-auto space-y-3.5 p-4 bg-[#F8F9FA]"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 84px, 100px)" }}
      >
        {/* 2.1 SKY-BLUE CURRENT RANK & PODIUM GAP HERO */}
        <div className="bg-[#E8F0FE] border border-[#D2E3FC] rounded-3xl p-4 space-y-3 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-12 h-12 rounded-2xl bg-zinc-950 text-white text-lg font-extrabold flex items-center justify-center shrink-0 tabular-nums">
                #{myRank?.rank ?? 1}
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold text-blue-900/75 uppercase tracking-wider">
                  {t("Your Current City Ranking")}
                </p>
                <h2 className="text-base font-extrabold text-zinc-950 truncate">
                  {session?.fullName || t("You")}
                </h2>
              </div>
            </div>

            <div className="text-right shrink-0">
              <p className="text-base font-extrabold text-emerald-700 tabular-nums">
                {t("{count} Rides", { count: myTripsCount })}
              </p>
              <p className="text-[11px] font-bold text-zinc-700 tabular-nums">
                ₹{Number(myRank?.earnings ?? 0).toFixed(0)}
              </p>
            </div>
          </div>

          <div className="bg-white/95 rounded-2xl p-2.5 border border-[#D2E3FC] space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold text-zinc-700 truncate pr-2">
                {myRank?.bonusStatus ||
                  (gapTrips > 0
                    ? `${gapTrips} ${t("Trips")} ${t("Gap to Next")}`
                    : t("Complete rides to climb the podium!"))}
              </span>
              <span className="font-extrabold text-blue-900 tabular-nums shrink-0">{gapProgress}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-zinc-100 overflow-hidden">
              <div
                className="h-full bg-zinc-950 rounded-full transition-all duration-500"
                style={{ width: `${gapProgress}%` }}
              />
            </div>
          </div>
        </div>

        {/* 2.2 OLYMPIC TOP-3 PODIUM */}
        {topThree.length > 0 ? (
          <div className="p-4 bg-white rounded-2xl border border-zinc-200/80 shadow-2xs space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-zinc-100">
              <div className="flex items-center gap-1.5">
                <Crown className="size-4 text-amber-500" />
                <h3 className="text-xs font-extrabold text-zinc-950">{t("City Podium Champions")}</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsPrizeModalOpen(true)}
                className="text-[11px] text-emerald-700 font-extrabold bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200 cursor-pointer"
              >
                {t("leaderboard.prizePool", "Weekly Prize Pool")}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-2 items-end text-center">
              {/* Rank 2 */}
              {rank2 ? (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    setCompareTarget(rank2);
                  }}
                  className="flex flex-col items-center space-y-1 cursor-pointer active:scale-97 transition-transform"
                >
                  <div className="size-11 rounded-full bg-zinc-100 border-2 border-zinc-300 text-zinc-800 font-extrabold flex items-center justify-center text-xs overflow-hidden">
                    {(rank2 as any).photoUrl ? (
                      <img src={(rank2 as any).photoUrl} alt={rank2.name} className="size-full object-cover" />
                    ) : (
                      rank2.avatar || "2"
                    )}
                  </div>
                  <p className="text-xs font-extrabold text-zinc-900 truncate max-w-[85px]">
                    {rank2.name.replace(" (You)", "")}
                  </p>
                  <span className="text-[10px] font-bold text-emerald-700 tabular-nums">
                    {t("{count} Trips", { count: rank2.trips })}
                  </span>
                  <div className="w-full h-14 bg-zinc-100 rounded-t-2xl flex flex-col items-center justify-center border-t-2 border-zinc-300 p-1">
                    <span className="text-xs font-extrabold tabular-nums">#2</span>
                    <span className="text-[10px] font-bold text-zinc-700 truncate max-w-full px-1">
                      {rank2.reward || prizes[1]?.reward || t("Silver Podium")}
                    </span>
                  </div>
                </button>
              ) : (
                <div className="h-14 bg-zinc-50 rounded-t-2xl border border-dashed border-zinc-200 flex items-center justify-center text-[10px] text-zinc-400">
                  {t("Rank #{rank}", { rank: 2 })}
                </div>
              )}

              {/* Rank 1 */}
              {rank1 ? (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    setCompareTarget(rank1);
                  }}
                  className="flex flex-col items-center space-y-1 cursor-pointer active:scale-97 transition-transform"
                >
                  <Crown className="size-4 text-amber-500" />
                  <div className="size-14 rounded-full bg-amber-100 border-2 border-amber-400 text-amber-950 font-extrabold flex items-center justify-center text-sm overflow-hidden">
                    {(rank1 as any).photoUrl ? (
                      <img src={(rank1 as any).photoUrl} alt={rank1.name} className="size-full object-cover" />
                    ) : (
                      rank1.avatar || "1"
                    )}
                  </div>
                  <p className="text-xs font-extrabold text-zinc-950 truncate max-w-[95px]">
                    {rank1.name.replace(" (You)", "")}
                  </p>
                  <span className="text-[10px] font-extrabold text-emerald-700 tabular-nums">
                    {t("{count} Trips", { count: rank1.trips })}
                  </span>
                  <div className="w-full h-20 bg-amber-50 rounded-t-2xl flex flex-col items-center justify-center border-t-2 border-amber-400 p-1">
                    <span className="text-xs font-extrabold text-zinc-950 tabular-nums">#1</span>
                    <span className="text-[10px] font-extrabold text-amber-900 truncate max-w-full px-1">
                      {rank1.reward || prizes[0]?.reward || t("Gold Podium")}
                    </span>
                  </div>
                </button>
              ) : (
                <div className="h-20 bg-amber-50/50 rounded-t-2xl border border-dashed border-amber-200 flex items-center justify-center text-[10px] text-amber-600 font-bold">
                  {t("Rank #{rank}", { rank: 1 })}
                </div>
              )}

              {/* Rank 3 */}
              {rank3 ? (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    setCompareTarget(rank3);
                  }}
                  className="flex flex-col items-center space-y-1 cursor-pointer active:scale-97 transition-transform"
                >
                  <div className="size-11 rounded-full bg-orange-50 border-2 border-orange-300 text-orange-900 font-extrabold flex items-center justify-center text-xs overflow-hidden">
                    {(rank3 as any).photoUrl ? (
                      <img src={(rank3 as any).photoUrl} alt={rank3.name} className="size-full object-cover" />
                    ) : (
                      rank3.avatar || "3"
                    )}
                  </div>
                  <p className="text-xs font-extrabold text-zinc-900 truncate max-w-[85px]">
                    {rank3.name.replace(" (You)", "")}
                  </p>
                  <span className="text-[10px] font-bold text-emerald-700 tabular-nums">
                    {t("{count} Trips", { count: rank3.trips })}
                  </span>
                  <div className="w-full h-12 bg-orange-50/70 rounded-t-2xl flex flex-col items-center justify-center border-t-2 border-orange-300 p-1">
                    <span className="text-xs font-extrabold tabular-nums">#3</span>
                    <span className="text-[10px] font-bold text-orange-900 truncate max-w-full px-1">
                      {rank3.reward || prizes[2]?.reward || t("Bronze Podium")}
                    </span>
                  </div>
                </button>
              ) : (
                <div className="h-12 bg-zinc-50 rounded-t-2xl border border-dashed border-zinc-200 flex items-center justify-center text-[10px] text-zinc-400">
                  {t("Rank #{rank}", { rank: 3 })}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="p-8 bg-white rounded-2xl border border-zinc-200/80 text-center space-y-2">
            <Trophy className="size-9 text-amber-500 mx-auto" />
            <p className="text-xs font-extrabold text-zinc-900">
              {t("No delivery records yet for this period")}
            </p>
            <p className="text-[11px] text-zinc-500 max-w-xs mx-auto">
              {t("Complete trips today to claim your position on your city podium!")}
            </p>
          </div>
        )}

        {/* 2.3 ALL RANKED CAPTAINS LIST (Tap any Captain to compare Head-to-Head!) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-[11px] font-extrabold text-zinc-500 uppercase tracking-wider">
              {t("All Ranked City Captains ({count})", { count: leaderboard.length })}
            </h3>
            <span className="text-[11px] font-bold text-zinc-400">{t("Tap any row to compare")}</span>
          </div>

          {leaderboard.length === 0 ? (
            <div className="p-6 bg-white rounded-2xl border border-zinc-200/80 text-center text-xs text-zinc-400 font-semibold shadow-2xs">
              {t("Start delivering to appear on the city rank board!")}
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-zinc-200/80 shadow-2xs overflow-hidden divide-y divide-zinc-100">
              {leaderboard.map((captain, idx) => {
                const rank = captain.rank || idx + 1;
                const isMe = captain.isMe || captain.id === session?.riderId;

                return (
                  <button
                    key={captain.id || idx}
                    type="button"
                    onClick={() => {
                      triggerHaptic(15);
                      if (!isMe) setCompareTarget(captain);
                    }}
                    className={`w-full px-3.5 py-3 text-left transition-colors flex items-center justify-between cursor-pointer ${
                      isMe ? "bg-[#E8F0FE]/60" : "hover:bg-zinc-50"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`size-8 rounded-xl font-extrabold text-xs flex items-center justify-center shrink-0 tabular-nums ${
                          rank === 1
                            ? "bg-amber-400 text-zinc-950"
                            : rank === 2
                            ? "bg-zinc-200 text-zinc-900"
                            : rank === 3
                            ? "bg-orange-100 text-orange-900"
                            : "bg-zinc-100 text-zinc-700"
                        }`}
                      >
                        #{rank}
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-extrabold text-zinc-950 truncate">
                            {captain.name}
                          </p>
                          {isMe && (
                            <span className="text-[10px] font-extrabold px-1.5 py-0.5 bg-blue-100 text-blue-900 rounded">
                              {t("You")}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-zinc-500 font-semibold">
                          <span className="flex items-center gap-0.5 text-amber-600 font-bold tabular-nums">
                            <Star className="size-3 fill-amber-400 text-amber-400" />
                            {captain.rating?.toFixed(1) || "4.9"}
                          </span>
                          <span>·</span>
                          <span className="truncate">{captain.city || captainCity}</span>
                          {captain.badge && (
                            <>
                              <span>·</span>
                              <span className="truncate">{captain.badge}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0 pl-2">
                      <p className="text-xs font-extrabold text-zinc-950 tabular-nums">
                        {t("{count} Trips", { count: captain.trips })}
                      </p>
                      <p className="text-[11px] text-emerald-700 font-bold tabular-nums">
                        ₹{Number(captain.earnings || 0).toFixed(0)}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Clean Weekly Prize Rules Link Row */}
        <button
          type="button"
          onClick={() => setIsPrizeModalOpen(true)}
          className="w-full p-3.5 rounded-2xl bg-white border border-zinc-200/80 shadow-2xs flex items-center justify-between text-left hover:bg-zinc-50 cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="size-9 rounded-xl bg-amber-50 text-amber-700 border border-amber-200 flex items-center justify-center shrink-0">
              <Trophy className="size-4" />
            </div>
            <div className="min-w-0">
              <h4 className="text-xs font-extrabold text-zinc-950">{t("Weekly ₹1,000 Prize Pool")}</h4>
              <p className="text-[11px] text-zinc-500 truncate">
                {t("Top 3 Captains win cash prizes directly into wallet every Sunday")}
              </p>
            </div>
          </div>
          <ChevronRight className="size-4 text-zinc-400 shrink-0" />
        </button>
      </div>

      <RiderBottomNav active="dashboard" />

      <CaptainSupportModal isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} />

      {/* CAPTAIN HEAD-TO-HEAD COMPARE SHEET */}
      {compareTarget && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl border border-zinc-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100">
              <div>
                <h3 className="text-base font-extrabold text-zinc-950">
                  {t("You vs {name}", { name: compareTarget.name })}
                </h3>
                <p className="text-[11px] text-zinc-500 font-medium">
                  {t("Head-to-Head Hub Comparison")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCompareTarget(null)}
                className="p-1.5 text-zinc-500 hover:text-zinc-900 rounded-full hover:bg-zinc-100 cursor-pointer"
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="bg-[#F8F9FA] rounded-2xl p-3.5 border border-zinc-200/80 space-y-2.5 text-xs">
              <div className="grid grid-cols-3 font-extrabold text-zinc-400 text-[10px] uppercase">
                <span>{t("Metric")}</span>
                <span className="text-center text-blue-800">{t("You")} (#{myRank?.rank ?? 1})</span>
                <span className="text-right text-zinc-900 truncate">
                  #{compareTarget.rank || "-"} {compareTarget.name.split(" ")[0]}
                </span>
              </div>

              <div className="grid grid-cols-3 pt-2 border-t border-zinc-200/60 tabular-nums">
                <span className="text-zinc-600 font-semibold">{t("Completed Trips")}</span>
                <span className="text-center font-extrabold">{myTripsCount}</span>
                <span className="text-right font-extrabold text-emerald-700">{compareTarget.trips}</span>
              </div>

              <div className="grid grid-cols-3 pt-2 border-t border-zinc-200/60 tabular-nums">
                <span className="text-zinc-600 font-semibold">{t("Estimated Pay")}</span>
                <span className="text-center font-extrabold">₹{Number(myRank?.earnings ?? 0).toFixed(0)}</span>
                <span className="text-right font-extrabold text-zinc-950">
                  ₹{Number(compareTarget.earnings ?? 0).toFixed(0)}
                </span>
              </div>

              <div className="grid grid-cols-3 pt-2 border-t border-zinc-200/60 tabular-nums">
                <span className="text-zinc-600 font-semibold">{t("Customer Rating")}</span>
                <span className="text-center font-extrabold">{Number(myRank?.rating ?? 5.0).toFixed(1)} ★</span>
                <span className="text-right font-extrabold text-amber-600">
                  {Number(compareTarget.rating ?? 4.9).toFixed(1)} ★
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setCompareTarget(null)}
              className="w-full h-11 rounded-2xl bg-zinc-950 hover:bg-zinc-800 text-white font-extrabold text-xs cursor-pointer"
            >
              {t("Close")}
            </button>
          </div>
        </div>
      )}

      {/* PRIZE POOL RULES MODAL */}
      {isPrizeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl border border-zinc-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100">
              <h3 className="text-base font-extrabold text-zinc-950">{t("Weekly ₹1,000 Prize Pool")}</h3>
              <button
                type="button"
                onClick={() => setIsPrizeModalOpen(false)}
                className="p-1.5 text-zinc-500 hover:text-zinc-900 rounded-full hover:bg-zinc-100 cursor-pointer"
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="bg-[#F8F9FA] rounded-2xl p-3.5 border border-zinc-200/80 space-y-2 text-xs">
              {prizes.length > 0 ? (
                prizes.map((p, idx) => (
                  <div key={idx} className="flex items-center justify-between py-1">
                    <span className="font-bold text-zinc-800">{p.place}</span>
                    <span className="font-extrabold text-emerald-700">{p.reward}</span>
                  </div>
                ))
              ) : (
                <p className="text-center text-zinc-500 py-2 font-medium">
                  {t("Live prize slabs will appear here when city contests are active.")}
                </p>
              )}
              <p className="text-[11px] text-zinc-500 pt-2 border-t border-zinc-200">
                {t("Top ranked Captains win cash prizes directly into wallet")}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setIsPrizeModalOpen(false)}
              className="w-full h-11 rounded-2xl bg-zinc-950 hover:bg-zinc-800 text-white font-extrabold text-xs cursor-pointer"
            >
              {t("Got it")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

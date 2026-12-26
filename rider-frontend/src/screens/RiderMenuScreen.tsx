import { useNavigate } from "@tanstack/react-router";
import React, { useEffect, useState, useMemo } from "react";
import {
  ArrowLeft,
  BarChart3,
  Bike,
  BookOpen,
  ChevronRight,
  Gift,
  Headphones,
  History,
  Languages,
  LogOut,
  ShieldCheck,
  Star,
  Tag,
  TrendingUp,
  Trophy,
  Volume2,
  VolumeX,
} from "lucide-react";
import { toast } from "sonner";
import { useRiderContext } from "../context/RiderContext";
import { fetchRiderProfile, resolveRiderPhotoUrl, type RiderProfileDetail } from "../api/rider/rider-profile-api";
import { fetchRiderWallet, type RiderWalletDetail } from "../api/rider/rider-wallet-api";
import { fetchRiderOffers, fetchRiderOrders } from "../api/rider/rider-orders-api";
import { fetchRiderAnalyticsSummary, type RiderAnalyticsSummary } from "../api/rider/rider-analytics-api";
import { fetchRiderIncentives, type RiderIncentivesResponse } from "../api/rider/rider-incentives-api";
import { fetchRiderReferralHub } from "../api/rider/rider-referral-api";
import { useLanguage } from "../lib/i18n";
import { triggerHaptic, playOrderAlertSound, stopOrderAlertSound } from "../lib/captain-audio";
import { startBackgroundOrderRing, stopBackgroundOrderRing, hasCompletedCaptainPermissions } from "../lib/captain-device-opt";
import { formatCaptainId } from "../lib/format-ids";
import { CaptainRateCardModal } from "../components/home/CaptainRateCardModal";
import { CaptainReferralModal } from "../components/layout/CaptainReferralModal";
import { CaptainGuidelinesModal } from "../components/support/CaptainGuidelinesModal";
import { RiderBottomNav } from "../components/RiderBottomNav";
import {
  CAPTAIN_TUTORIAL_LAUNCH_KEY,
  CaptainTutorialCardsModal,
} from "../components/tutorial/CaptainSpotlightTour";

export function RiderMenuScreen() {
  const navigate = useNavigate();
  const { session, signOut } = useRiderContext();
  const { t, selectedLanguageObj } = useLanguage();

  const [loading, setLoading] = useState(false);
  const [profile, setProfile] = useState<Partial<RiderProfileDetail> | null>(null);
  const [wallet, setWallet] = useState<Partial<RiderWalletDetail> | null>(null);
  const [analytics, setAnalytics] = useState<RiderAnalyticsSummary | null>(null);
  const [incentives, setIncentives] = useState<RiderIncentivesResponse | null>(null);
  const [pendingOrdersCount, setPendingOrdersCount] = useState<number>(0);
  const [activeTripsCount, setActiveTripsCount] = useState<number>(0);
  const [referralReward, setReferralReward] = useState<number | null>(null);
  const [isTestingSound, setIsTestingSound] = useState(false);
  const [permissionsGranted, setPermissionsGranted] = useState(true);
  const [menuAvatarFailed, setMenuAvatarFailed] = useState(false);
  const [livePhotoOverride, setLivePhotoOverride] = useState<string>("");

  // Modals
  const [isRateCardOpen, setIsRateCardOpen] = useState(false);
  const [isReferralOpen, setIsReferralOpen] = useState(false);
  const [isGuidelinesOpen, setIsGuidelinesOpen] = useState(false);
  const [isTutorialOpen, setIsTutorialOpen] = useState(false);
  const [isLanguageOpen, setIsLanguageOpen] = useState(false);

  // Load initial cached values for instant 0ms hydration
  useEffect(() => {
    try {
      const cachedProfile = localStorage.getItem("qp_rider_profile_cache");
      if (cachedProfile) setProfile(JSON.parse(cachedProfile));

      const cachedName = localStorage.getItem("qp_rider_name") || localStorage.getItem("qp_rider_government_name");
      const cachedPhone = localStorage.getItem("qp_rider_phone");
      const cachedId = localStorage.getItem("qp_rider_id");
      if (cachedName || cachedPhone || cachedId) {
        setProfile((prev) => {
          const resolvedPhone = cachedPhone || prev?.phone;
          const resolvedId = cachedId || prev?.id;
          return {
            ...prev,
            name: cachedName || prev?.name || "Captain",
            ...(resolvedPhone ? { phone: resolvedPhone } : {}),
            ...(resolvedId ? { id: resolvedId } : {}),
          };
        });
      }

      const cachedEarnings = localStorage.getItem("qp_today_earnings");
      const cachedBalance = localStorage.getItem("qp_wallet_balance");
      if (cachedEarnings || cachedBalance) {
        setWallet({
          todayEarned: cachedEarnings ? parseFloat(cachedEarnings) || 0 : 0,
          balance: cachedBalance ? parseFloat(cachedBalance) || 0 : 0,
          lifetimeEarnings: 0,
        });
      }

      setPermissionsGranted(hasCompletedCaptainPermissions());
    } catch { }
  }, []);

  const loadData = async (showToast = false) => {
    setLoading(true);
    if (showToast) triggerHaptic(20);
    try {
      const [profData, wallData, offers, refHub, analyticsRes, incRes, ordersRes] = await Promise.allSettled([
        fetchRiderProfile(),
        fetchRiderWallet(),
        fetchRiderOffers(),
        fetchRiderReferralHub(),
        fetchRiderAnalyticsSummary("today"),
        fetchRiderIncentives(),
        fetchRiderOrders(),
      ]);

      let anyFailed = false;
      if (profData.status === "fulfilled" && profData.value) {
        setProfile(profData.value);
        localStorage.setItem("qp_rider_profile_cache", JSON.stringify(profData.value));
      } else {
        anyFailed = true;
      }
      if (wallData.status === "fulfilled" && wallData.value) {
        setWallet(wallData.value);
        try {
          localStorage.setItem("qp_wallet_balance", String(wallData.value.balance ?? 0));
          localStorage.setItem("qp_today_earnings", String(wallData.value.todayEarned ?? 0));
        } catch { }
      } else {
        anyFailed = true;
      }
      if (offers.status === "fulfilled" && Array.isArray(offers.value)) {
        setPendingOrdersCount(offers.value.length);
      }
      if (refHub.status === "fulfilled" && refHub.value?.activeRule?.referrerReward) {
        setReferralReward(Number(refHub.value.activeRule.referrerReward));
      }
      if (analyticsRes.status === "fulfilled" && analyticsRes.value) {
        setAnalytics(analyticsRes.value);
      }
      if (incRes.status === "fulfilled" && incRes.value) {
        setIncentives(incRes.value);
      }
      if (ordersRes.status === "fulfilled" && Array.isArray(ordersRes.value)) {
        const liveActive = ordersRes.value.filter((o: any) => {
          const s = String(o?.canonicalStatus || o?.status || "").toLowerCase();
          return !["delivered", "completed", "cancelled", "rejected", "missed"].includes(s);
        }).length;
        setActiveTripsCount(liveActive);
      }
      setPermissionsGranted(hasCompletedCaptainPermissions());
      if (showToast) {
        if (anyFailed) toast.error(t("Some live metrics could not refresh"));
        else toast.success(t("Menu updated with live data"));
      }
    } catch {
      if (showToast) toast.error(t("Network sync error, showing offline cache"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData(false);
    const onFocus = () => {
      if (document.visibilityState === "visible") {
        void loadData(false);
      }
    };
    const onPhotoUpdated = (e: Event) => {
      const nextUrl = resolveRiderPhotoUrl((e as CustomEvent)?.detail?.url);
      if (nextUrl) {
        setLivePhotoOverride(nextUrl);
        setMenuAvatarFailed(false);
      }
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("qp:rider_photo_updated", onPhotoUpdated);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("qp:rider_photo_updated", onPhotoUpdated);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, []);

  // Clean up test sound on unmount
  useEffect(() => {
    return () => {
      stopOrderAlertSound();
      stopBackgroundOrderRing();
    };
  }, []);

  const handleToggleSoundTest = () => {
    if (isTestingSound) {
      stopOrderAlertSound();
      stopBackgroundOrderRing();
      setIsTestingSound(false);
      toast.info(t("Order siren stopped"));
    } else {
      triggerHaptic([100, 50, 100]);
      playOrderAlertSound();
      const hubCity = profile?.city || t("Service Hub");
      startBackgroundOrderRing("SIREN-TEST", t("Live Alert"), t("Dispatch Sound Check"), hubCity);
      setIsTestingSound(true);
      toast.success(t("Playing High-Priority Order Alarm Ringtone & Vibration"), {
        description: t("Checking emergency sound channels & lockscreen alert"),
      });
    }
  };

  const handleLogout = () => {
    triggerHaptic(30);
    if (window.confirm(t("Are you sure you want to log out of QuickPress Captain?"))) {
      signOut();
      toast.success(t("Logged out successfully"));
      navigate({ to: "/auth", replace: true });
    }
  };

  const captainName =
    profile?.name ||
    session?.fullName ||
    (typeof window !== "undefined" ? localStorage.getItem("qp_rider_name") : null) ||
    t("Captain");

  const captainId =
    profile?.id ||
    (session as any)?.riderId ||
    session?.userId ||
    (typeof window !== "undefined" ? localStorage.getItem("qp_rider_id") : null) ||
    "";
  const captainPhone = profile?.phone || session?.phone || "";
  const photoUrl = resolveRiderPhotoUrl(
    livePhotoOverride ||
      profile?.profilePhoto ||
      profile?.photoUrl ||
      profile?.selfieUrl ||
      profile?.photo ||
      profile?.avatar ||
      (typeof window !== "undefined" ? localStorage.getItem("qp_rider_profile_photo") : "")
  );

  const todayEarnedNum = Math.max(Number(wallet?.todayEarned ?? 0), Number(analytics?.totalEarnings ?? 0));
  const todayEarned = todayEarnedNum.toFixed(0);
  const walletBalance = Number(wallet?.balance ?? 0).toFixed(2);
  const isOwnFleetStaff = Boolean(
    session?.riderType === "partner_own_fleet" ||
    session?.isOwnFleetStaff ||
    profile?.riderType === "partner_own_fleet" ||
    wallet?.isOwnFleetStaff ||
    wallet?.riderType === "partner_own_fleet"
  );
  const employerPartnerName = String(
    profile?.employerPartnerName ||
    wallet?.employerPartnerName ||
    session?.employerPartnerName ||
    ""
  );
  const shopCashHeld = Number(wallet?.shopCashCollectedToday ?? 0).toFixed(0);
  const todayTripsCount = Number(analytics?.tripsCompleted ?? incentives?.completedToday ?? 0);
  const completionRatePct = Math.round(Number(analytics?.completionRate ?? 100));
  const todayBonusAmt = Math.round(Number(incentives?.totalIncentivesEarnedToday ?? 0));
  const claimableBonusAmt = Math.round(Number(incentives?.totalClaimableIncentives ?? 0));
  const totalOpenTripsCount = Math.max(pendingOrdersCount, activeTripsCount);
  const lifetimeTotal = Number(wallet?.lifetimeEarnings ?? 0).toFixed(2);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 select-none font-sans pb-28">
      {/* 1. CLEAN EXPERT TOP HEADER */}
      <header
        className="sticky top-0 z-40 bg-white border-b border-slate-100 px-4 pb-3"
        style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 12px), 48px)" }}
      >
        <div className="mx-auto max-w-lg flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                navigate({ to: "/dashboard" });
              }}
              className="flex size-9 items-center justify-center rounded-full bg-slate-100 hover:bg-slate-200/70 text-slate-900 active:scale-95 transition cursor-pointer"
              aria-label={t("Back to Dashboard")}
            >
              <ArrowLeft className="size-4.5 stroke-[2.2]" />
            </button>
            <h1 className="text-base font-bold tracking-tight text-slate-950">
              {t("Menu")}
            </h1>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                navigate({ to: "/help" });
              }}
              className="flex items-center gap-1.5 rounded-full bg-slate-100 hover:bg-slate-200/70 px-3 h-8.5 text-xs font-semibold text-slate-800 active:scale-95 transition cursor-pointer"
            >
              <Headphones className="size-3.5 text-slate-600" />
              <span>{t("Help")}</span>
            </button>
          </div>
        </div>
      </header>

      {/* 2. MAIN SCROLLABLE CONTENT */}
      <main className="mx-auto max-w-lg px-4 pt-4 space-y-4">
        {/* CAPTAIN PROFILE BANNER (Pure White, Zero Ticks, Zero Badges) */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            triggerHaptic(20);
            navigate({ to: "/profile" });
          }}
          className="w-full flex items-center justify-between p-3.5 bg-white rounded-2xl border border-slate-200/90 hover:bg-slate-50 active:scale-[0.99] transition-all cursor-pointer text-left"
        >
          <div className="flex items-center gap-3 min-w-0">
            {photoUrl && !menuAvatarFailed ? (
              <img
                src={photoUrl}
                alt={captainName}
                onError={() => setMenuAvatarFailed(true)}
                className="size-12 rounded-full object-cover border border-emerald-200 shrink-0 bg-slate-100"
              />
            ) : (
              <div className="flex size-12 items-center justify-center rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-sm shrink-0">
                {captainName.slice(0, 2).toUpperCase()}
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="text-sm font-bold text-slate-950 truncate leading-tight">
                  {captainName}
                </h2>
                {typeof profile?.rating === "number" && profile.rating > 0 && (
                  <span className="text-xs font-semibold text-amber-600 inline-flex items-center gap-0.5 shrink-0">
                    <Star className="size-3 fill-amber-500 text-amber-500" />
                    {Number(profile.rating).toFixed(1)}
                  </span>
                )}
              </div>

              <p className="text-xs font-mono text-slate-500 mt-0.5 truncate">
                {isOwnFleetStaff
                  ? `${t("Store Staff")}${employerPartnerName ? ` · ${employerPartnerName}` : ""}${captainPhone ? ` · ${captainPhone}` : ""}`
                  : captainId
                    ? `${formatCaptainId(captainId)}${captainPhone ? ` · ${captainPhone}` : ""}`
                    : captainPhone}
              </p>
            </div>
          </div>

          <ChevronRight className="size-4 text-slate-400 shrink-0" />
        </div>

        {/* DUAL FINANCE CARDS (Clean Emerald & White · Text-Only Dark) */}
        {isOwnFleetStaff ? (
          <div className="grid grid-cols-2 gap-2.5">
            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                triggerHaptic(20);
                navigate({ to: "/wallet" });
              }}
              className="p-3.5 bg-emerald-50/70 hover:bg-emerald-50 rounded-2xl border border-emerald-200 active:scale-[0.98] transition cursor-pointer text-left"
            >
              <p className="text-xs font-medium text-slate-600">{t("Shop Cash Held")}</p>
              <p className="text-lg font-bold font-mono text-slate-950 mt-0.5 tabular-nums">₹{shopCashHeld}</p>
              <span className="text-xs font-semibold text-emerald-700 mt-1 inline-flex items-center gap-0.5">
                {t("View Log")} <ChevronRight className="size-3" />
              </span>
            </div>

            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                triggerHaptic(20);
                navigate({ to: "/orders" });
              }}
              className="p-3.5 bg-white hover:bg-slate-50 rounded-2xl border border-slate-200/90 active:scale-[0.98] transition cursor-pointer text-left"
            >
              <p className="text-xs font-medium text-slate-600">{t("Today's Deliveries")}</p>
              <p className="text-lg font-bold font-mono text-slate-950 mt-0.5 tabular-nums">{todayTripsCount}</p>
              <span className="text-xs font-semibold text-slate-700 mt-1 inline-flex items-center gap-0.5">
                {employerPartnerName || t("Store Queue")} <ChevronRight className="size-3" />
              </span>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                triggerHaptic(20);
                navigate({ to: "/wallet" });
              }}
              className="p-3.5 bg-emerald-50/70 hover:bg-emerald-50 rounded-2xl border border-emerald-200 active:scale-[0.98] transition cursor-pointer text-left"
            >
              <p className="text-xs font-medium text-slate-600">{t("dash.todayEarnings", "Today's Earnings")}</p>
              <p className="text-lg font-bold font-mono text-slate-950 mt-0.5 tabular-nums">₹{todayEarned}</p>
              <span className="text-xs font-semibold text-emerald-700 mt-1 inline-flex items-center gap-0.5">
                {t("Details")} <ChevronRight className="size-3" />
              </span>
            </div>

            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                triggerHaptic(20);
                navigate({ to: "/wallet" });
              }}
              className="p-3.5 bg-white hover:bg-slate-50 rounded-2xl border border-slate-200/90 active:scale-[0.98] transition cursor-pointer text-left"
            >
              <p className="text-xs font-medium text-slate-600">{t("Wallet Balance")}</p>
              <p className="text-lg font-bold font-mono text-slate-950 mt-0.5 tabular-nums">₹{walletBalance}</p>
              <span className="text-xs font-semibold text-slate-700 mt-1 inline-flex items-center gap-0.5">
                {t("Withdraw")} <ChevronRight className="size-3" />
              </span>
            </div>
          </div>
        )}

        {/* LIVE PERFORMANCE KPI STRIP */}
        <div className={`grid ${isOwnFleetStaff ? "grid-cols-2" : "grid-cols-3"} gap-2`}>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              navigate({ to: "/history" });
            }}
            className="p-3 bg-white hover:bg-slate-50 rounded-2xl border border-slate-200/90 text-left cursor-pointer active:scale-[0.98] transition"
          >
            <p className="text-[11px] font-medium text-slate-500">{t("Today's Trips")}</p>
            <p className="text-base font-bold font-mono text-slate-950 mt-0.5 tabular-nums">
              {todayTripsCount}
            </p>
            <p className="text-[10px] font-semibold text-emerald-700 mt-0.5 tabular-nums">
              {totalOpenTripsCount > 0 ? `${totalOpenTripsCount} ${t("Live")}` : t("Completed")}
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              navigate({ to: "/analytics" });
            }}
            className="p-3 bg-white hover:bg-slate-50 rounded-2xl border border-slate-200/90 text-left cursor-pointer active:scale-[0.98] transition"
          >
            <p className="text-[11px] font-medium text-slate-500">{t("Completion")}</p>
            <p className="text-base font-bold font-mono text-slate-950 mt-0.5 tabular-nums">
              {completionRatePct}%
            </p>
            <p className="text-[10px] font-semibold text-slate-600 mt-0.5 tabular-nums">
              {analytics && analytics.totalReviews > 0
                ? `★ ${Number(analytics.customerRating).toFixed(1)}`
                : profile?.rating && Number(profile.rating) > 0 && Number(analytics?.tripsCompleted ?? profile?.totalTrips ?? 0) > 0
                  ? `★ ${Number(profile.rating).toFixed(1)}`
                  : t("New Captain")}
            </p>
          </button>

          {!isOwnFleetStaff && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                navigate({ to: "/incentives" });
              }}
              className="p-3 bg-white hover:bg-slate-50 rounded-2xl border border-slate-200/90 text-left cursor-pointer active:scale-[0.98] transition"
            >
              <p className="text-[11px] font-medium text-slate-500">{t("Bonus Today")}</p>
              <p className="text-base font-bold font-mono text-emerald-700 mt-0.5 tabular-nums">
                ₹{todayBonusAmt}
              </p>
              <p className="text-[10px] font-semibold text-amber-700 mt-0.5 tabular-nums">
                {claimableBonusAmt > 0 ? `₹${claimableBonusAmt} ${t("Claim")}` : t("Incentives")}
              </p>
            </button>
          )}
        </div>

        {/* SECTION 1: WORK & EARNINGS (Monochrome Circular Stroke Icons · Zero Badges) */}
        <div className="space-y-1.5">
          <p className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
            {isOwnFleetStaff ? t("Work & Deliveries") : t("Work & Earnings")}
          </p>
          <div className="bg-white rounded-2xl border border-slate-200/90 divide-y divide-slate-100 overflow-hidden">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                navigate({ to: "/orders" });
              }}
              className="w-full flex items-center justify-between px-3.5 py-3 hover:bg-slate-50 active:bg-slate-100 transition cursor-pointer text-left"
            >
              <div className="flex items-center gap-3">
                <div className="flex size-8 items-center justify-center rounded-full bg-slate-50 border border-slate-200 text-slate-700">
                  <Bike className="size-4" />
                </div>
                <span className="text-xs font-semibold text-slate-950">{t("All Trips")}</span>
              </div>
              <div className="flex items-center gap-1.5">
                {totalOpenTripsCount > 0 && (
                  <span className="text-xs font-semibold text-emerald-700 tabular-nums">
                    {t("{count} Active", { count: totalOpenTripsCount })}
                  </span>
                )}
                <ChevronRight className="size-4 text-slate-400" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                navigate({ to: "/history" });
              }}
              className="w-full flex items-center justify-between px-3.5 py-3 hover:bg-slate-50 active:bg-slate-100 transition cursor-pointer text-left"
            >
              <div className="flex items-center gap-3">
                <div className="flex size-8 items-center justify-center rounded-full bg-slate-50 border border-slate-200 text-slate-700">
                  <History className="size-4" />
                </div>
                <span className="text-xs font-semibold text-slate-950">{t("Trip History & Receipts")}</span>
              </div>
              <ChevronRight className="size-4 text-slate-400" />
            </button>

            {!isOwnFleetStaff && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(20);
                    navigate({ to: "/incentives" });
                  }}
                  className="w-full flex items-center justify-between px-3.5 py-3 hover:bg-slate-50 active:bg-slate-100 transition cursor-pointer text-left"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex size-8 items-center justify-center rounded-full bg-slate-50 border border-slate-200 text-slate-700">
                      <TrendingUp className="size-4" />
                    </div>
                    <span className="text-xs font-semibold text-slate-950">{t("Incentives & Bonuses")}</span>
                  </div>
                  <ChevronRight className="size-4 text-slate-400" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(20);
                    setIsRateCardOpen(true);
                  }}
                  className="w-full flex items-center justify-between px-3.5 py-3 hover:bg-slate-50 active:bg-slate-100 transition cursor-pointer text-left"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex size-8 items-center justify-center rounded-full bg-slate-50 border border-slate-200 text-slate-700">
                      <Tag className="size-4" />
                    </div>
                    <span className="text-xs font-semibold text-slate-950">{t("Rate Card")}</span>
                  </div>
                  <ChevronRight className="size-4 text-slate-400" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                navigate({ to: "/analytics" });
              }}
              className="w-full flex items-center justify-between px-3.5 py-3 hover:bg-slate-50 active:bg-slate-100 transition cursor-pointer text-left"
            >
              <div className="flex items-center gap-3">
                <div className="flex size-8 items-center justify-center rounded-full bg-slate-50 border border-slate-200 text-slate-700">
                  <BarChart3 className="size-4" />
                </div>
                <span className="text-xs font-semibold text-slate-950">{t("Performance & Analytics")}</span>
              </div>
              <ChevronRight className="size-4 text-slate-400" />
            </button>

            {!isOwnFleetStaff && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(20);
                    navigate({ to: "/leaderboard" });
                  }}
                  className="w-full flex items-center justify-between px-3.5 py-3 hover:bg-slate-50 active:bg-slate-100 transition cursor-pointer text-left"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex size-8 items-center justify-center rounded-full bg-slate-50 border border-slate-200 text-slate-700">
                      <Trophy className="size-4" />
                    </div>
                    <span className="text-xs font-semibold text-slate-950">{t("leaderboard.title", "City Leaderboard")}</span>
                  </div>
                  <ChevronRight className="size-4 text-slate-400" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* SECTION 2: CAPTAIN & SETTINGS */}
        <div className="space-y-1.5">
          <p className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
            {isOwnFleetStaff ? t("Staff & Settings") : t("Captain & Settings")}
          </p>
          <div className="bg-white rounded-2xl border border-slate-200/90 divide-y divide-slate-100 overflow-hidden">
            {!isOwnFleetStaff && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(20);
                  setIsReferralOpen(true);
                }}
                className="w-full flex items-center justify-between px-3.5 py-3 hover:bg-slate-50 active:bg-slate-100 transition cursor-pointer text-left"
              >
                <div className="flex items-center gap-3">
                  <div className="flex size-8 items-center justify-center rounded-full bg-slate-50 border border-slate-200 text-slate-700">
                    <Gift className="size-4" />
                  </div>
                  <span className="text-xs font-semibold text-slate-950">{t("Refer Captain & Earn")}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {referralReward && referralReward > 0 && (
                    <span className="text-xs font-semibold text-slate-600 tabular-nums">
                      ₹{referralReward}
                    </span>
                  )}
                  <ChevronRight className="size-4 text-slate-400" />
                </div>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                navigate({ to: "/permissions" });
              }}
              className="w-full flex items-center justify-between px-3.5 py-3 hover:bg-slate-50 active:bg-slate-100 transition cursor-pointer text-left"
            >
              <div className="flex items-center gap-3">
                <div className="flex size-8 items-center justify-center rounded-full bg-slate-50 border border-slate-200 text-slate-700">
                  <ShieldCheck className="size-4" />
                </div>
                <span className="text-xs font-semibold text-slate-950">{t("Duty Permissions")}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className={`text-xs font-semibold ${permissionsGranted ? "text-emerald-700" : "text-amber-600"}`}>
                  {permissionsGranted ? t("Active") : t("Action Needed")}
                </span>
                <ChevronRight className="size-4 text-slate-400" />
              </div>
            </button>

            <div className="w-full flex items-center justify-between px-3.5 py-3">
              <div className="flex items-center gap-3">
                <div
                  className={`flex size-8 items-center justify-center rounded-full border transition-colors ${isTestingSound
                    ? "bg-rose-50 border-rose-200 text-rose-600"
                    : "bg-slate-50 border-slate-200 text-slate-700"
                    }`}
                >
                  {isTestingSound ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
                </div>
                <span className="text-xs font-semibold text-slate-950">{t("Order Alert Siren")}</span>
              </div>
              <button
                type="button"
                onClick={handleToggleSoundTest}
                className={`px-3 py-1 rounded-full border text-xs font-bold transition active:scale-95 cursor-pointer ${isTestingSound
                  ? "bg-rose-50 border-rose-200 text-rose-700"
                  : "bg-emerald-50 border-emerald-200 text-emerald-800"
                  }`}
              >
                {isTestingSound ? t("Stop Siren") : t("Test Sound")}
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                setIsTutorialOpen(true);
              }}
              className="w-full flex items-center justify-between px-3.5 py-3 hover:bg-slate-50 active:bg-slate-100 transition cursor-pointer text-left"
            >
              <div className="flex items-center gap-3">
                <div className="flex size-8 items-center justify-center rounded-full bg-[#ECFDF3] border border-[#DDE5ED] text-[#05AC5F]">
                  <BookOpen className="size-4" />
                </div>
                <span className="text-xs font-semibold text-slate-950">{t("Interactive Duty Tutorial")}</span>
              </div>
              <ChevronRight className="size-4 text-slate-400" />
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                navigate({ to: "/help" });
              }}
              className="w-full flex items-center justify-between px-3.5 py-3 hover:bg-slate-50 active:bg-slate-100 transition cursor-pointer text-left"
            >
              <div className="flex items-center gap-3">
                <div className="flex size-8 items-center justify-center rounded-full bg-slate-50 border border-slate-200 text-slate-900">
                  <Headphones className="size-4" />
                </div>
                <div>
                  <span className="text-xs font-extrabold text-slate-950 block">{t("24x7 Captain Support")}</span>
                  <span className="text-[11px] font-bold text-slate-700 block">{t("Raise tickets & live support chat")}</span>
                </div>
              </div>
              <ChevronRight className="size-4 text-slate-700" />
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                setIsGuidelinesOpen(true);
              }}
              className="w-full flex items-center justify-between px-3.5 py-3 hover:bg-slate-50 active:bg-slate-100 transition cursor-pointer text-left"
            >
              <div className="flex items-center gap-3">
                <div className="flex size-8 items-center justify-center rounded-full bg-slate-50 border border-slate-200 text-slate-900">
                  <BookOpen className="size-4" />
                </div>
                <div>
                  <span className="text-xs font-extrabold text-slate-950 block">{t("Captain Guidelines & SOPs")}</span>
                  <span className="text-[11px] font-bold text-slate-700 block">{t("Delivery standards & compliance rules")}</span>
                </div>
              </div>
              <ChevronRight className="size-4 text-slate-700" />
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                navigate({ to: "/language" });
              }}
              className="w-full flex items-center justify-between px-3.5 py-3 hover:bg-slate-50 active:bg-slate-100 transition cursor-pointer text-left"
            >
              <div className="flex items-center gap-3">
                <div className="flex size-8 items-center justify-center rounded-full bg-slate-50 border border-slate-200 text-slate-900">
                  <Languages className="size-4" />
                </div>
                <span className="text-xs font-extrabold text-slate-950">{t("App Language")}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span data-no-i18n className="text-xs text-slate-900 font-extrabold truncate">
                  {selectedLanguageObj ? selectedLanguageObj.nativeName : "English"}
                </span>
                <ChevronRight className="size-4 text-slate-700" />
              </div>
            </button>
          </div>
        </div>

        {/* CLEAN OUTLINED SIGN OUT BUTTON */}
        <button
          type="button"
          onClick={handleLogout}
          className="w-full h-11 rounded-2xl bg-white border border-rose-200 text-rose-700 font-semibold text-xs flex items-center justify-center gap-2 hover:bg-rose-50 active:scale-[0.99] transition cursor-pointer"
        >
          <LogOut className="size-4" />
          <span>{t("Sign Out")}</span>
        </button>

        {/* APP HUB FOOTER */}
        <div className="text-center pt-1 pb-4">
          <p className="text-xs font-medium text-slate-400">
            {profile?.city
              ? t("QuickPress Captain • {city} Service Hub", { city: profile.city })
              : t("QuickPress Captain Partner Fleet")}
          </p>
        </div>
      </main>

      {/* 3. BOTTOM NAVIGATION (Screenshot Match: Home + Trips active/inactive pill) */}
      <RiderBottomNav active="dashboard" ordersBadgeCount={pendingOrdersCount} />

      {/* 4. MODALS */}
      <CaptainRateCardModal
        isOpen={isRateCardOpen}
        onClose={() => setIsRateCardOpen(false)}
      />
      <CaptainReferralModal
        isOpen={isReferralOpen}
        onClose={() => setIsReferralOpen(false)}
      />
      <CaptainGuidelinesModal
        isOpen={isGuidelinesOpen}
        onClose={() => setIsGuidelinesOpen(false)}
      />
      <CaptainTutorialCardsModal
        isOpen={isTutorialOpen}
        onClose={() => setIsTutorialOpen(false)}
        onStartLiveTour={() => {
          setIsTutorialOpen(false);
          try {
            window.sessionStorage.setItem(CAPTAIN_TUTORIAL_LAUNCH_KEY, "spotlight");
          } catch {
            // ignore storage errors
          }
          navigate({ to: "/dashboard" });
        }}
      />
    </div>
  );
}

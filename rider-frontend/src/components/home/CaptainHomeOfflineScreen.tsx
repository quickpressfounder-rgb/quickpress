import React, { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Bike, ChevronRight, Gift, Headphones, Languages, Wallet } from "lucide-react";
import { triggerHaptic } from "../../lib/captain-audio";
import { useLanguage } from "../../lib/i18n";
import { CaptainStoryModal } from "./CaptainStoryModal";
import { CaptainStoryStrip } from "./CaptainStoryStrip";
import { SwipeSlider } from "../ui/SwipeSlider";
import {
  fetchRiderStories,
  type RiderStoryItem,
} from "../../api/rider/promotions-api";
import { fetchRiderReferralHub } from "../../api/rider/rider-referral-api";

interface CaptainHomeOfflineScreenProps {
  todayEarnings: number;
  todayDeliveries: number;
  walletBalance?: number;
  captainName?: string;
  loading?: boolean;
  onGoOnline: () => void;
  onOpenWorkZoneInfo?: () => void;
  onOpenReferralModal?: () => void;
  onOpenRateCard?: () => void;
  isOwnFleetStaff?: boolean;
  employerPartnerName?: string;
  shopCashCollected?: number;
}

export const CaptainHomeOfflineScreen: React.FC<CaptainHomeOfflineScreenProps> = ({
  todayEarnings = 0,
  todayDeliveries = 0,
  walletBalance = 0,
  captainName = "Captain",
  loading = false,
  onGoOnline,
  onOpenReferralModal,
  onOpenRateCard,
  isOwnFleetStaff = false,
  employerPartnerName = "",
  shopCashCollected = 0,
}) => {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const [isDrawerExpanded, setIsDrawerExpanded] = useState(false);
  const [isStoryModalOpen, setIsStoryModalOpen] = useState(false);
  const [storyModalIndex, setStoryModalIndex] = useState(0);
  const [stories, setStories] = useState<RiderStoryItem[]>([]);
  const [referralReward, setReferralReward] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    fetchRiderStories()
      .then((res) => {
        if (active && Array.isArray(res)) setStories(res);
      })
      .catch(() => {});
    fetchRiderReferralHub()
      .then((hub) => {
        if (active && hub?.activeRule?.enabled !== false && hub?.activeRule?.referrerReward) {
          setReferralReward(Number(hub.activeRule.referrerReward));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? t("Good Morning") : hour < 17 ? t("Good Afternoon") : t("Good Evening");

  const rawFirstName = captainName.split(" ")[0] || "Captain";
  const firstName = rawFirstName === "Captain" ? t("Captain") : rawFirstName;

  // Swipe / Scroll gesture support for bottom sheet drawer
  const drawerTouchStartYRef = React.useRef<number | null>(null);
  const drawerTouchEndYRef = React.useRef<number | null>(null);

  const handleDrawerTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touch) return;
    drawerTouchStartYRef.current = touch.clientY;
    drawerTouchEndYRef.current = touch.clientY;
  };

  const handleDrawerTouchMove = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touch) return;
    drawerTouchEndYRef.current = touch.clientY;
  };

  const handleDrawerTouchEnd = () => {
    if (drawerTouchStartYRef.current === null || drawerTouchEndYRef.current === null) return;
    const deltaY = drawerTouchEndYRef.current - drawerTouchStartYRef.current;
    if (deltaY < -35 && !isDrawerExpanded) {
      triggerHaptic(20);
      setIsDrawerExpanded(true);
    } else if (deltaY > 35 && isDrawerExpanded) {
      triggerHaptic(20);
      setIsDrawerExpanded(false);
    }
    drawerTouchStartYRef.current = null;
    drawerTouchEndYRef.current = null;
  };

  const handleDrawerWheel = (e: React.WheelEvent) => {
    if (e.deltaY < -15 && !isDrawerExpanded) {
      setIsDrawerExpanded(true);
    } else if (e.deltaY > 15 && isDrawerExpanded) {
      setIsDrawerExpanded(false);
    }
  };

  return (
    <div className="relative flex flex-col flex-1 w-full h-full bg-[#F8FAFC] text-slate-900 select-none overflow-y-auto font-sans pb-24">
      {/* 1. Clean Hero Section + Swipe to Go Online */}
      <div className="flex-1 flex flex-col items-center justify-center px-5 pt-4 pb-5 text-center space-y-5">
        <div className="flex flex-col items-center space-y-2.5">
          <div className="size-16 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700">
            <Bike className="size-8 stroke-[1.9]" />
          </div>

          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-500">
              {t("Hi {name}", { name: firstName })}
            </p>
            <h1 className="text-2xl font-bold text-slate-950 tracking-tight">
              {greeting}
            </h1>
            {isOwnFleetStaff && (
              <p className="text-xs font-semibold text-emerald-700">
                {t("Store Delivery Staff")} · {employerPartnerName || t("Partner Store")}
              </p>
            )}
            <p className="text-xs font-medium text-slate-500">
              {isOwnFleetStaff
                ? t("Today: {trips} trips • ₹{cash} Cash Held", {
                    trips: todayDeliveries,
                    cash: Number(shopCashCollected || 0).toFixed(0),
                  })
                : t("Today: {trips} trips • ₹{earned}", {
                    trips: todayDeliveries,
                    earned: Number(todayEarnings || 0).toFixed(0),
                  })}
            </p>
          </div>
        </div>

        {/* Interactive Swipe to Go Online */}
        <div data-tour="captain-go-online" className="w-full max-w-xs pt-1">
          <SwipeSlider
            variant="green"
            label={loading ? t("Going Online...") : t("Swipe to Go Online")}
            doneLabel={t("Online")}
            disabled={loading}
            onComplete={onGoOnline}
          />
          <p className="text-[11px] font-medium text-slate-400 mt-2">
            {isOwnFleetStaff
              ? t("Receive pickup & delivery tasks from {store}", {
                  store: employerPartnerName || t("your Partner Store"),
                })
              : t("Start receiving nearby pickup & delivery trips")}
          </p>
        </div>
      </div>

      {/* 2. Clean Bottom Sheet Card (Stories + Real Finance & Quick Actions) */}
      <div
        onTouchStart={handleDrawerTouchStart}
        onTouchMove={handleDrawerTouchMove}
        onTouchEnd={handleDrawerTouchEnd}
        onWheel={handleDrawerWheel}
        className="mx-4 mb-2 rounded-3xl bg-white border border-slate-200/80 shadow-xs p-4 space-y-3.5"
      >
        {stories.length > 0 && (
          <>
            <CaptainStoryStrip
              stories={stories}
              onSelectStory={(sIdx) => {
                triggerHaptic(25);
                setStoryModalIndex(sIdx);
                setIsStoryModalOpen(true);
              }}
            />
            <div className="w-full h-px bg-slate-100" />
          </>
        )}

        {/* 2-Column Live Finance Strip */}
        <div className="grid grid-cols-2 gap-2.5">
          {isOwnFleetStaff ? (
            <>
              <button
                type="button"
                data-tour="captain-wallet"
                onClick={() => {
                  triggerHaptic(20);
                  navigate({ to: "/wallet" });
                }}
                className="p-3 rounded-2xl bg-emerald-50/60 border border-emerald-200 text-left active:scale-[0.98] transition cursor-pointer"
              >
                <div className="flex items-center justify-between text-emerald-700 mb-1">
                  <span className="text-[11px] font-semibold text-slate-600">{t("Shop Cash Held")}</span>
                  <Wallet className="size-3.5" />
                </div>
                <p className="text-base font-bold text-slate-950 font-mono tabular-nums">
                  ₹{Number(shopCashCollected || 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic(20);
                  navigate({ to: "/orders" });
                }}
                className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-left active:scale-[0.98] transition cursor-pointer"
              >
                <div className="flex items-center justify-between text-slate-600 mb-1">
                  <span className="text-[11px] font-semibold text-slate-600">{t("Store Queue")}</span>
                  <ChevronRight className="size-3.5 text-slate-400" />
                </div>
                <p className="text-sm font-bold text-slate-950">{t("View Tasks")}</p>
                <p className="text-[11px] text-slate-500 mt-0.5 truncate">{employerPartnerName || t("Own Fleet")}</p>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                data-tour="captain-wallet"
                onClick={() => {
                  triggerHaptic(20);
                  navigate({ to: "/wallet" });
                }}
                className="p-3 rounded-2xl bg-emerald-50/60 border border-emerald-200 text-left active:scale-[0.98] transition cursor-pointer"
              >
                <div className="flex items-center justify-between text-emerald-700 mb-1">
                  <span className="text-[11px] font-semibold text-slate-600">{t("Wallet Balance")}</span>
                  <Wallet className="size-3.5" />
                </div>
                <p className="text-base font-bold text-slate-950 font-mono tabular-nums">
                  ₹{Number(walletBalance || 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic(20);
                  if (onOpenRateCard) onOpenRateCard();
                  else navigate({ to: "/wallet" });
                }}
                className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-left active:scale-[0.98] transition cursor-pointer"
              >
                <div className="flex items-center justify-between text-slate-600 mb-1">
                  <span className="text-[11px] font-semibold text-slate-600">{t("Rate Card")}</span>
                  <ChevronRight className="size-3.5 text-slate-400" />
                </div>
                <p className="text-sm font-bold text-slate-950">{t("View Rates")}</p>
                <p className="text-[11px] text-slate-500 mt-0.5">{t("Base + Bonus")}</p>
              </button>
            </>
          )}
        </div>

        {/* Quick Actions: Language + Refer & Earn + Help */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(20);
              navigate({ to: "/language" });
            }}
            className="flex items-center justify-center gap-1.5 px-3.5 h-12 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200 active:scale-95 transition-all cursor-pointer shrink-0"
            aria-label={t("Change Language")}
          >
            <Languages className="size-4 text-slate-700" />
            <span className="text-xs font-bold text-slate-800">आ / A</span>
          </button>

          {!isOwnFleetStaff ? (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                onOpenReferralModal?.();
              }}
              className="flex items-center gap-2.5 px-3.5 h-12 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200 active:scale-95 transition-all cursor-pointer flex-1 min-w-0"
              aria-label={t("Refer & Earn")}
            >
              <div className="size-8 rounded-full bg-white border border-slate-200 text-emerald-700 flex items-center justify-center shrink-0">
                <Gift className="size-4" />
              </div>
              <div className="text-left min-w-0">
                <p className="text-xs font-bold text-slate-950 truncate">{t("Refer & Earn")}</p>
                <p className="text-[11px] text-slate-500 font-medium truncate tabular-nums">
                  {referralReward && referralReward > 0
                    ? t("Earn ₹{amount} per Captain", { amount: referralReward })
                    : t("Invite Captains & Earn")}
                </p>
              </div>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                navigate({ to: "/orders" });
              }}
              className="flex items-center gap-2.5 px-3.5 h-12 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200 active:scale-95 transition-all cursor-pointer flex-1 min-w-0"
            >
              <div className="size-8 rounded-full bg-white border border-slate-200 text-emerald-700 flex items-center justify-center shrink-0">
                <Bike className="size-4" />
              </div>
              <div className="text-left min-w-0">
                <p className="text-xs font-bold text-slate-950 truncate">{t("My Store Orders")}</p>
                <p className="text-[11px] text-slate-500 font-medium truncate">
                  {employerPartnerName || t("View Pickups & Deliveries")}
                </p>
              </div>
            </button>
          )}

          <button
            type="button"
            data-tour="captain-help"
            onClick={() => {
              triggerHaptic(20);
              navigate({ to: "/help" });
            }}
            className="flex items-center justify-center size-12 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 active:scale-95 transition-all cursor-pointer shrink-0"
            aria-label={t("Captain Help")}
            title={t("Captain Help")}
          >
            <Headphones className="size-4.5" />
          </button>
        </div>
      </div>

      {/* Story View Modal */}
      <CaptainStoryModal
        isOpen={isStoryModalOpen}
        onClose={() => setIsStoryModalOpen(false)}
        stories={stories}
        initialIndex={storyModalIndex}
      />
    </div>
  );
};


import React, { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Gift, Headphones, Sparkles } from "lucide-react";
import { triggerHaptic } from "../../lib/captain-audio";
import { useLanguage } from "../../lib/i18n";
import { CaptainStoryModal } from "./CaptainStoryModal";
import { CaptainStoryStrip } from "./CaptainStoryStrip";
import {
  fetchRiderStories,
  type RiderStoryItem,
} from "../../api/rider/promotions-api";
import { fetchRiderReferralHub } from "../../api/rider/rider-referral-api";

interface CaptainHomeOfflineScreenProps {
  todayEarnings: number;
  todayDeliveries: number;
  captainName?: string;
  onGoOnline: () => void;
  onOpenWorkZoneInfo?: () => void;
  onOpenReferralModal?: () => void;
  onOpenRateCard?: () => void;
}

export const CaptainHomeOfflineScreen: React.FC<CaptainHomeOfflineScreenProps> = ({
  todayEarnings = 0,
  todayDeliveries = 0,
  captainName = "Captain",
  onGoOnline,
  onOpenReferralModal,
  onOpenRateCard,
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
    drawerTouchStartYRef.current = e.touches[0].clientY;
    drawerTouchEndYRef.current = e.touches[0].clientY;
  };

  const handleDrawerTouchMove = (e: React.TouchEvent) => {
    drawerTouchEndYRef.current = e.touches[0].clientY;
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
    <div className="relative flex flex-col flex-1 w-full h-full bg-white text-zinc-900 select-none overflow-hidden font-sans">
      {/* Tiny Left-Edge Orange Tab (Matches Rapido Screenshot) */}
      <div className="absolute left-0 top-3 w-1.5 h-7 bg-amber-500 rounded-r-full shadow-2xs z-10" />

      {/* 1. Center Greeting Area (Matches Screenshot) */}
      <div className="flex-1 flex flex-col items-center justify-center -mt-16 px-6 text-center">
        {/* Hand Holding Smartphone Graphic with Yellow Dots */}
        <div className="relative mb-3 flex items-center justify-center">
          <svg width="120" height="110" viewBox="0 0 120 110" fill="none" xmlns="http://www.w3.org/2000/svg">
            {/* Floating Yellow Circles */}
            <circle cx="26" cy="38" r="3.2" fill="#FCD34D" />
            <circle cx="48" cy="18" r="3.5" fill="#FCD34D" />
            <circle cx="62" cy="8" r="3.2" fill="#FCD34D" />
            <circle cx="76" cy="18" r="3.5" fill="#FCD34D" />
            <circle cx="98" cy="36" r="3.2" fill="#FCD34D" />

            {/* Soft Light-Blue Background Cloud */}
            <path
              d="M44 48 C38 48 34 52 34 58 C30 59 26 63 26 68 C26 74 31 78 37 78 L85 78 C91 78 96 74 96 68 C96 63 92 59 88 58 C88 50 81 44 73 44 C70 44 67 45 64 47 C60 41 53 37 46 37 C45 37 44.5 37.1 44 37.3 Z"
              fill="#EEF5FF"
            />

            {/* Phone Body */}
            <rect x="42" y="24" width="36" height="66" rx="7" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.5" />
            {/* Phone Screen */}
            <rect x="44.5" y="26.5" width="31" height="61" rx="5" fill="#F8FAFC" />
            {/* Speaker Bar & Camera */}
            <rect x="56" y="28.5" width="8" height="1.5" rx="0.75" fill="#CBD5E1" />
            <circle cx="53" cy="29.2" r="0.75" fill="#94A3B8" />

            {/* Screen UI elements */}
            <rect x="50" y="38" width="20" height="9" rx="4.5" fill="#E2E8F0" />
            <circle cx="55" cy="42.5" r="3" fill="#10B981" />
            <rect x="48" y="52" width="24" height="2" rx="1" fill="#E2E8F0" />
            <rect x="50" y="56" width="20" height="2" rx="1" fill="#E2E8F0" />

            {/* Left Hand Holding Phone from Below */}
            {/* Arm & Wrist */}
            <path d="M40 92 L40 102 L52 102 L52 92 Z" fill="#FDBA74" />
            {/* Watch Band & Clasp */}
            <rect x="37" y="85" width="16" height="7" rx="1.5" fill="#18181B" />
            <rect x="42" y="86" width="6" height="5" rx="0.5" fill="#E2E8F0" />
            {/* Left Thumb holding side */}
            <path d="M37 66 C35 62 42 60 43 66 L43 76 C41 81 37 81 37 76 Z" fill="#FDBA74" />

            {/* Right Hand / Arm with Index Finger Tapping Screen */}
            <path
              d="M74 102 L69 88 L63 76 L55 52 C54 48 58 46 60 49 L65 60 L70 70 L77 84 L84 102 Z"
              fill="#FDBA74"
            />
            {/* Curled Fingers on Right Palm */}
            <path d="M64 64 C68 64 70 67 69 71 C68 74 65 74 63 71 Z" fill="#FCA579" />
            <path d="M68 69 C71 69 73 72 72 75 C71 78 68 78 66 75 Z" fill="#FCA579" />

            {/* Tap Ripple Effect on Screen */}
            <circle cx="56" cy="51" r="3" fill="#60A5FA" opacity="0.35" />
            <circle cx="56" cy="51" r="6" stroke="#93C5FD" strokeWidth="1" opacity="0.4" />
          </svg>
        </div>

        {/* Text Heading (Matches Smooth Rapido Hierarchy) */}
        <h2 className="text-[15px] font-medium text-zinc-600 tracking-tight">
          {t("Hi {name}", { name: firstName })}
        </h2>
        <h1 className="text-[22px] font-extrabold text-zinc-950 tracking-tight mt-0.5">
          {greeting}
        </h1>
      </div>

      {/* 2. Bottom Drawer with Stories, Divider & Quick Actions */}
      <div
        onTouchStart={handleDrawerTouchStart}
        onTouchMove={handleDrawerTouchMove}
        onTouchEnd={handleDrawerTouchEnd}
        onWheel={handleDrawerWheel}
        className={`absolute left-0 right-0 bottom-0 z-30 pointer-events-auto transition-all duration-300 ease-in-out select-none bg-white rounded-t-[28px] border-t border-zinc-200/80 shadow-[0_-8px_30px_rgba(0,0,0,0.08)] flex flex-col ${
          isDrawerExpanded ? "h-[76vh] overflow-y-auto pb-24" : "h-[268px] overflow-hidden pb-16"
        } pt-1.5`}
      >
        {/* Double-Chevron Up/Down Drag Handle (Gesture only: Scroll up to open, Scroll down to close) */}
        <div
          className="w-full flex justify-center pt-2 pb-1 text-zinc-400 select-none pointer-events-none"
          aria-label={t("Drawer Handle")}
        >
          {isDrawerExpanded ? (
            <svg width="22" height="12" viewBox="0 0 22 12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="4 1 11 6 18 1" />
              <polyline points="4 6 11 11 18 6" />
            </svg>
          ) : (
            <svg width="22" height="12" viewBox="0 0 22 12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="4 6 11 1 18 6" />
              <polyline points="4 11 11 6 18 11" />
            </svg>
          )}
        </div>

        {/* Dynamic Story / Highlight Bubbles Row (only rendered when live promotions exist) */}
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
            <div className="w-full h-px bg-zinc-100 my-2" />
          </>
        )}

        {/* Real Today Activity Pill */}
        <div className="px-4 pt-1 pb-2 flex items-center justify-between text-[11px] font-bold text-zinc-600">
          <span>
            {t("Today: {trips} trips • ₹{earned}", {
              trips: todayDeliveries,
              earned: Number(todayEarnings || 0).toFixed(0),
            })}
          </span>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(20);
              onGoOnline();
            }}
            className="text-emerald-700 font-black cursor-pointer hover:underline"
          >
            {t("Go ON DUTY")} →
          </button>
        </div>

        {/* Quick Actions Header & Card */}
        <div className="px-4 pb-2">
          <p className="text-[13px] font-bold text-zinc-800 mb-2">{t("Quick actions")}</p>

          {/* Change Language Rounded Card & Refer & Earn Card */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                navigate({ to: "/language" });
              }}
              className="flex items-center justify-center w-[86px] h-[52px] rounded-[18px] bg-[#F4F6F8] hover:bg-zinc-200/70 active:scale-95 transition-all cursor-pointer border border-zinc-200/60 shrink-0"
              aria-label={t("Change Language")}
            >
              <span className="text-[17px] font-bold text-[#38BDF8]">आ</span>
              <span className="text-[19px] font-extrabold text-[#1D4ED8] -ml-0.5">A</span>
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                onOpenReferralModal?.();
              }}
              className="flex items-center gap-3 px-3.5 h-[52px] rounded-[18px] bg-[#F4F6F8] hover:bg-zinc-200/70 active:scale-95 transition-all cursor-pointer border border-zinc-200/60 flex-1 min-w-0"
              aria-label={t("Refer & Earn")}
            >
              <div className="size-8 rounded-xl bg-zinc-900 text-white flex items-center justify-center shrink-0">
                <Gift className="w-4 h-4" />
              </div>
              <div className="text-left min-w-0">
                <p className="text-xs font-extrabold text-zinc-900 truncate">{t("Refer & Earn")}</p>
                <p className="text-[10px] text-zinc-500 font-medium truncate tabular-nums">
                  {referralReward && referralReward > 0
                    ? t("Earn ₹{amount} per Captain", { amount: referralReward })
                    : t("Invite Captains & Earn Rewards")}
                </p>
              </div>
            </button>
          </div>

          {/* Expanded Drawer Additional Features (Shown when Swiped Up) */}
          {isDrawerExpanded && (
            <div className="pt-4 space-y-4 animate-in fade-in duration-200">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(20);
                    if (onOpenRateCard) {
                      onOpenRateCard();
                    } else {
                      navigate({ to: "/wallet" });
                    }
                  }}
                  className="flex items-center gap-3 p-3 rounded-2xl border border-zinc-200/80 bg-zinc-50 hover:bg-zinc-100 active:scale-95 transition-all cursor-pointer text-left"
                >
                  <div className="size-9 rounded-xl bg-amber-100 flex items-center justify-center text-amber-700 font-bold text-sm">
                    ₹
                  </div>
                  <div>
                    <p className="text-xs font-bold text-zinc-900">{t("Rate Card")}</p>
                    <p className="text-[10px] text-zinc-500">{t("View payout rates")}</p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(20);
                    navigate({ to: "/help" });
                  }}
                  className="flex items-center gap-3 p-3 rounded-2xl border border-zinc-200/80 bg-zinc-50 hover:bg-zinc-100 active:scale-95 transition-all cursor-pointer text-left"
                >
                  <div className="size-9 rounded-xl bg-blue-100 flex items-center justify-center text-blue-700 font-bold text-sm">
                    <Headphones className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-zinc-900">{t("Captain Help")}</p>
                    <p className="text-[10px] text-zinc-500">{t("24x7 Priority Support")}</p>
                  </div>
                </button>
              </div>

              {/* Proudly Made in India Skyline Artwork */}
              <div className="pt-4 pb-6 text-center select-none flex flex-col items-center">
                <div className="flex items-center justify-center gap-1 text-xs font-black text-zinc-800 mb-2">
                  <span>{t("Proudly made")}</span>
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span className="font-extrabold text-sm text-zinc-950">{t("in India")}</span>
                </div>

                <svg
                  className="w-full max-w-xs h-16 text-zinc-300 stroke-current opacity-80"
                  viewBox="0 0 320 60"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path d="M120 58 V35 H132 V58 M124 35 V24 H128 V35 M118 24 H134 V20 H118 Z" strokeWidth="1.5" />
                  <path d="M145 58 V18 M175 58 V18" strokeWidth="1.2" />
                  <path d="M152 58 V38 Q160 22 168 38 V58" strokeWidth="1.5" />
                  <path d="M160 22 V15" strokeWidth="1.5" />
                  <path d="M80 58 L85 15 H89 L94 58" strokeWidth="1.5" />
                  <path d="M82 45 H92 M84 32 H90 M85 20 H89" strokeWidth="1" />
                  <path d="M10 58 V42 H30 V46 H45 V42 H65 V58" strokeWidth="1.5" />
                  <path d="M220 58 V42 H240 V46 H255 V42 H275 V58" strokeWidth="1.5" />
                  <line x1="0" y1="58" x2="320" y2="58" strokeWidth="1.5" />
                </svg>
              </div>
            </div>
          )}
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

